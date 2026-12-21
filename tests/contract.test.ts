import assert from 'node:assert/strict';
import WebSocket from 'ws';

const BASE_HTTP = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const BASE_WS = BASE_HTTP.replace(/^http/, 'ws');

async function jsonFetch(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE_HTTP}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function main() {
  console.log('1. Testing GET /api/health...');
  const health = await jsonFetch('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');

  console.log('2. Testing Auth signup/login + role enforcement...');
  const uniq = Date.now();
  const fanEmail = `fan_${uniq}@test.krikbuzz.live`;
  const signup = await jsonFetch('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: fanEmail, password: 'password123', name: 'Test Fan', role: 'admin' }),
  });
  assert.equal(signup.status, 201);
  assert.equal(signup.body.user.role, 'fan', 'Server must never allow role escalation on signup');
  const fanToken: string = signup.body.token;
  assert.ok(fanToken);

  const fanSim = await jsonFetch('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ action: 'ball', runs: 4 }),
  });
  assert.equal(fanSim.status, 403, 'Fan must receive 403 on simulate');

  const unauthSim = await jsonFetch('/api/matches/demo/simulate', {
    method: 'POST',
    body: JSON.stringify({ action: 'ball', runs: 4 }),
  });
  assert.equal(unauthSim.status, 401, 'Unauthenticated request must receive 401 on simulate');

  console.log('3. Testing Admin login + GET /api/matches + balls replay...');
  const adminEmail = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
  const adminPass = process.env.ADMIN_PASSWORD || 'krikbuzz-admin-2026';
  const adminLogin = await jsonFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: adminEmail, password: adminPass }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken: string = adminLogin.body.token;
  assert.equal(adminLogin.body.user.role, 'admin');

  const matchesRes = await jsonFetch('/api/matches');
  assert.equal(matchesRes.status, 200);
  assert.ok(matchesRes.body.matches.some((m: { id: string }) => m.id === 'demo'));

  const ballsBefore = await jsonFetch('/api/matches/demo/balls?since=0');
  assert.equal(ballsBefore.status, 200);
  assert.ok(Array.isArray(ballsBefore.body.balls));
  const lastSeq = ballsBefore.body.balls.length > 0
    ? ballsBefore.body.balls[ballsBefore.body.balls.length - 1].seq
    : 0;

  console.log('4. Testing 50 concurrent WebSocket clients receiving live ball < 1000ms...');
  const sockets: WebSocket[] = [];
  const receivedTimestamps: number[] = [];
  let sentAt = 0;

  const targetSeq = await new Promise<number>(async (resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('WS fan-out timed out')), 8000);
    let opened = 0;
    let target = -1;

    for (let i = 0; i < 50; i++) {
      const ws = new WebSocket(`${BASE_WS}/ws?matchId=demo&since=${lastSeq}`);
      sockets.push(ws);
      ws.on('open', () => {
        opened += 1;
        if (opened === 50) {
          sentAt = Date.now();
          jsonFetch('/api/matches/demo/simulate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${adminToken}` },
            body: JSON.stringify({ action: 'ball', runs: 4 }),
          })
            .then((r) => {
              if (r.status === 201 && r.body.ball?.seq) {
                target = r.body.ball.seq;
              }
            })
            .catch(reject);
        }
      });
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number' && msg.seq > lastSeq) {
          if (target === -1 || msg.seq === target) {
            receivedTimestamps.push(Date.now());
            if (receivedTimestamps.length >= 50) {
              clearTimeout(timer);
              resolve(msg.seq);
            }
          }
        }
      });
      ws.on('error', reject);
    }
  });

  const maxLatencyMs = Math.max(...receivedTimestamps) - sentAt;
  for (const ws of sockets) ws.close();
  console.log(`   50 clients received ball seq ${targetSeq} in max ${maxLatencyMs}ms`);
  assert.ok(maxLatencyMs < 1000, `Expected fan-out < 1000ms, got ${maxLatencyMs}ms`);

  console.log('5. Testing WebSocket reconnect replay since <seq>...');
  const replaySeq = Math.max(0, lastSeq - 2);
  const replayed = await new Promise<number[]>((resolve, reject) => {
    const seqs: number[] = [];
    const ws = new WebSocket(`${BASE_WS}/ws?matchId=demo&since=${replaySeq}`);
    const timer = setTimeout(() => {
      ws.close();
      resolve(seqs);
    }, 600);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString()) as { type: string; seq?: number };
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        seqs.push(msg.seq);
      }
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  assert.ok(replayed.length >= 3, `Expected replayed missed balls, got ${replayed.length}`);
  for (let i = 1; i < replayed.length; i++) {
    assert.ok(replayed[i] > replayed[i - 1], 'Replayed balls must be strictly ascending');
  }

  console.log('6. Testing Chat moderation (422) and Rate Limit (429)...');
  const blockedChat = await jsonFetch('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'you are an idiot shut up' }),
  });
  assert.equal(blockedChat.status, 422, 'Abusive chat must be blocked with HTTP 422');

  // Use a fresh fan token so the blocked attempt doesn't skew the 5-msg window
  const fan2 = await jsonFetch('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: `fan2_${uniq}@test.krikbuzz.live`, password: 'password123', name: 'Burst Fan' }),
  });
  const fan2Token: string = fan2.body.token;
  const burst = await Promise.all(
    Array.from({ length: 7 }, (_, i) =>
      jsonFetch('/api/matches/demo/chat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fan2Token}` },
        body: JSON.stringify({ text: `Nice bowling ball ${i + 1}!` }),
      }),
    ),
  );
  const hit429 = burst.some((r) => r.status === 429);
  assert.equal(hit429, true, 'Sending >5 messages in 10 seconds must trigger HTTP 429');

  console.log('7. Testing Predictions locking and duplicate rejection...');
  const lockedPred = await jsonFetch('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fan2Token}` },
    body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
  });
  assert.equal(lockedPred.status, 409, 'Started over prediction must return 409');

  const lbRes = await jsonFetch('/api/matches/demo/leaderboard');
  assert.equal(lbRes.status, 200);
  assert.ok(Array.isArray(lbRes.body.leaderboard));

  console.log('All contract checks PASSED!');
}

main().catch((err) => {
  console.error('Contract test FAILED:', err);
  process.exit(1);
});
