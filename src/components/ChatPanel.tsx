import { Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import type { ChatMessage, PublicUser } from '../lib/types';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  user: PublicUser | null;
  onRequestAuth: () => void;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ChatPanel({ matchId, messages, user, onRequestAuth }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<'moderation' | 'rate' | 'general'>('general');
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!user) {
      onRequestAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) {
      setErrorKind('general');
      setErrorMsg('Write a message before sending.');
      return;
    }
    setSending(true);
    try {
      await api.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setErrorKind('moderation');
          setErrorMsg(`Blocked (422): ${err.message}`);
        } else if (err.status === 429) {
          setErrorKind('rate');
          setErrorMsg(`Slow down (429): ${err.message}`);
        } else {
          setErrorKind('general');
          setErrorMsg(err.message);
        }
      } else {
        setErrorKind('general');
        setErrorMsg('Failed to send message. Please try again.');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex flex-col h-[420px] sm:h-[440px]">
      <div className="flex items-center justify-between pb-3 border-b border-[#E1E4DF]">
        <h3 className="text-sm font-semibold text-[#111915]">Fan chat</h3>
        <span className="text-xs text-[#526059]">Moderated · 5 msgs / 10s</span>
      </div>

      <div
        className="flex-1 overflow-y-auto py-3 space-y-3 pr-1"
        aria-live="polite"
        aria-label="Fan chat messages"
      >
        {messages.length === 0 ? (
          <p className="text-xs text-[#526059] py-10 text-center">
            No messages yet. Start cheering for your team.
          </p>
        ) : (
          messages.map((msg) => {
            const isMine = user && msg.userId === user.id;
            const isAdmin = user?.role === 'admin';
            return (
              <div key={msg.id} className="group flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-baseline gap-2 text-xs">
                    <span
                      className={`font-semibold ${
                        isMine ? 'text-[#15803D]' : 'text-[#111915]'
                      }`}
                    >
                      {msg.userName}
                    </span>
                    {msg.userRole === 'admin' && (
                      <span className="text-[#B45309] font-medium">Admin</span>
                    )}
                    <span className="text-[#78877F] font-mono-num">{formatTime(msg.timestamp)}</span>
                  </div>
                  <p className="text-sm text-[#242F29] leading-snug break-words">{msg.text}</p>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => void api.deleteChatMessage(matchId, msg.id).catch(() => {})}
                    aria-label={`Remove message from ${msg.userName}`}
                    title="Remove message (Admin)"
                    className="p-1.5 rounded-lg text-[#991B1B]/70 hover:text-[#991B1B] hover:bg-[#FEF2F2] shrink-0 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {errorMsg && (
        <div
          role="alert"
          className={`mb-2 px-3 py-2 rounded-lg text-xs font-medium ${
            errorKind === 'moderation'
              ? 'bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]'
              : errorKind === 'rate'
                ? 'bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A]'
                : 'bg-[#F4F5F2] text-[#B91C1C]'
          }`}
        >
          {errorMsg}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="pt-2 border-t border-[#E1E4DF] flex gap-2">
        <label htmlFor="fan-chat-input" className="sr-only">
          Chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          value={text}
          maxLength={400}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Share your reaction…' : 'Sign in to join fan chat'}
          className="flex-1 min-w-0 h-11 px-3.5 text-sm bg-[#F4F5F2] border border-[#D4D9D2] rounded-xl text-[#111915] placeholder:text-[#6B7A72] focus:outline-none focus:ring-2 focus:ring-[#0E1F19]/25 focus:border-[#0E1F19]"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send chat message"
          className="h-11 px-4 rounded-xl bg-[#0E1F19] text-white text-sm font-medium hover:bg-[#162E25] disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-1.5 shrink-0"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </div>
  );
}
