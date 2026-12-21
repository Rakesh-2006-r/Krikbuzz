import { Mic, MicOff, Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';

interface AskEntry {
  id: string;
  question: string;
  answer?: string;
  note?: string;
  error?: string;
  pending?: boolean;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface AskMatchPanelProps {
  matchId: string;
}

const SUGGESTIONS = [
  'Who is the top scorer so far?',
  'Which bowler has the most wickets?',
  'What is the current run rate and extras?',
  'Who won the 1983 World Cup?',
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [entries, setEntries] = useState<AskEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setEntries([]);
  }, [matchId]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [entries.length]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const submitQuestion = async (raw: string) => {
    const q = raw.trim();
    if (q.length < 2 || loading) return;

    const id = `ask-${Date.now()}`;
    setEntries((prev) => [...prev, { id, question: q, pending: true }]);
    setQuestion('');
    setLoading(true);
    setVoiceNote(null);

    try {
      const res = await api.askMatch(matchId, q);
      setEntries((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, answer: res.answer, note: res.note, pending: false } : item,
        ),
      );
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to answer right now.';
      setEntries((prev) =>
        prev.map((item) => (item.id === id ? { ...item, error: msg, pending: false } : item)),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const toggleVoice = () => {
    setVoiceNote(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceNote('Voice input is not supported in this browser. Type your question instead.');
      return;
    }

    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setVoiceNote('Microphone could not hear a question. Try typing or check mic permission.');
    };
    rec.onend = () => {
      setListening(false);
    };
    recognitionRef.current = rec;
    try {
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      setVoiceNote('Could not start voice recognition.');
    }
  };

  return (
    <div className="flex flex-col h-[420px] sm:h-[440px]">
      <div className="flex items-center justify-between pb-3 border-b border-[#E1E4DF]">
        <h3 className="text-sm font-semibold text-[#111915]">Ask the match</h3>
        <span className="text-xs text-[#526059]">Grounded in live data only</span>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-4 pr-1" aria-live="polite">
        {entries.length === 0 ? (
          <div className="space-y-3 py-2">
            <p className="text-xs text-[#526059] leading-relaxed">
              Ask about scores, top performers, fall of wickets, or extras. Outside trivia is refused
              so numbers are never invented.
            </p>
            <div className="flex flex-col gap-1.5">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void submitQuestion(s)}
                  className="text-left text-xs px-3 py-2.5 rounded-lg border border-[#E1E4DF] text-[#111915] hover:bg-[#F4F5F2] transition-colors min-h-[40px]"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          entries.map((item) => (
            <div key={item.id} className="space-y-1.5">
              <p className="text-xs font-semibold text-[#0E1F19]">Q: {item.question}</p>
              {item.pending ? (
                <p className="text-xs text-[#526059] italic">Checking live match record…</p>
              ) : item.error ? (
                <p role="alert" className="text-xs text-[#B91C1C]">
                  {item.error}
                </p>
              ) : (
                <div className="space-y-1">
                  <p className="text-sm text-[#242F29] leading-relaxed bg-[#F4F5F2] px-3 py-2.5 rounded-lg">
                    {item.answer}
                  </p>
                  {item.note && (
                    <p className="text-[11px] text-[#526059] px-1">{item.note}</p>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={scrollEndRef} />
      </div>

      {voiceNote && (
        <p className="mb-2 text-xs text-[#92400E]" role="status">
          {voiceNote}
        </p>
      )}

      <form onSubmit={handleSubmit} className="pt-2 border-t border-[#E1E4DF] flex gap-2">
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the live match
        </label>
        <button
          type="button"
          onClick={toggleVoice}
          aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
          title={listening ? 'Stop listening' : 'Ask by voice'}
          className={`h-11 w-11 rounded-xl border inline-flex items-center justify-center shrink-0 transition-colors ${
            listening
              ? 'bg-[#B91C1C] border-[#B91C1C] text-white'
              : 'bg-white border-[#D4D9D2] text-[#111915] hover:bg-[#F1F3EE]'
          }`}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          maxLength={400}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Who is the top scorer?"
          className="flex-1 min-w-0 h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] placeholder:text-[#6B7A72] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
        />
        <button
          type="submit"
          disabled={loading}
          aria-label="Submit match question"
          className="h-11 px-4 rounded-xl bg-[#0E1F19] text-white text-sm font-medium hover:bg-[#162E25] disabled:opacity-60 transition-colors inline-flex items-center justify-center shrink-0"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
