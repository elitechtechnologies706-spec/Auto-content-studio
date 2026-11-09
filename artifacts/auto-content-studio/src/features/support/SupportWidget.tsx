import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  askSupport,
  getSupportConversation,
  type SupportChatMessage,
} from '@workspace/api-client-react';
import { ArrowUpRight, Headphones, MessageCircle, RotateCcw, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useAuthSession } from '@/lib/auth-session';
import './support-widget.css';

const MAX_HISTORY = 12;
const MAX_LOCAL_HISTORY = 100;
const MAX_MESSAGE_LENGTH = 1200;
const LOCAL_HISTORY_KEY = 'studio_support_history';
const SUPPORT_WHATSAPP_NUMBER = '256773924299';

type SupportHistoryMessage = SupportChatMessage & {
  id: string;
  createdAt: string;
  deliveryStatus?: 'sent';
  syncStatus?: 'pending' | 'synced';
  justSent?: boolean;
};

type StoredSupportHistory = {
  ownerId: string;
  messages: SupportHistoryMessage[];
};

function getWhatsAppHandoffUrl(message: string) {
  const text = `Hello, I need help with Auto Content Studio:\n\n${message}`;
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

function createMessageId() {
  return globalThis.crypto?.randomUUID?.() ?? `support-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function readLocalHistory(ownerId: string): SupportHistoryMessage[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredSupportHistory | SupportHistoryMessage[];
    if (!Array.isArray(parsed) && parsed.ownerId !== ownerId) return [];
    const savedMessages = Array.isArray(parsed) ? parsed : parsed.messages;
    if (!Array.isArray(savedMessages)) return [];
    return savedMessages
      .filter((message) => (
        (message.role === 'user' || message.role === 'assistant')
        && typeof message.content === 'string'
      ))
      .slice(-MAX_LOCAL_HISTORY)
      .map((message) => ({
        ...message,
        createdAt: typeof message.createdAt === 'string' ? message.createdAt : new Date().toISOString(),
        justSent: false,
      }));
  } catch {
    return [];
  }
}

function saveLocalHistory(ownerId: string, messages: SupportHistoryMessage[]) {
  try {
    const stored: StoredSupportHistory = {
      ownerId,
      messages: messages.slice(-MAX_LOCAL_HISTORY),
    };
    window.localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(stored));
  } catch {
    // Restricted browser storage must not prevent the user from sending a message.
  }
}

function mergeHistory(
  remoteMessages: Array<{ role: 'user' | 'assistant'; content: string; createdAt?: string | Date }>,
  localMessages: SupportHistoryMessage[],
): SupportHistoryMessage[] {
  const merged: SupportHistoryMessage[] = remoteMessages.map((message) => ({
    id: createMessageId(),
    role: message.role,
    content: message.content,
    createdAt: message.createdAt ? new Date(message.createdAt).toISOString() : new Date().toISOString(),
    deliveryStatus: message.role === 'user' ? 'sent' : undefined,
    syncStatus: 'synced',
  }));
  const matchedRemote = new Set<number>();
  for (const message of localMessages) {
    const remoteMatch = merged.findIndex((remote, index) => (
      !matchedRemote.has(index) && remote.role === message.role && remote.content === message.content
    ));
    if (remoteMatch >= 0) {
      matchedRemote.add(remoteMatch);
      merged[remoteMatch] = { ...merged[remoteMatch], ...message, syncStatus: 'synced' };
    } else {
      merged.push(message);
    }
  }
  return merged
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(-MAX_LOCAL_HISTORY);
}

async function withTimeout<T>(request: (signal: AbortSignal) => Promise<T>, timeoutMs: number): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await request(controller.signal);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function SupportWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<SupportHistoryMessage[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [syncWarning, setSyncWarning] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<HTMLDivElement>(null);
  const syncInFlightRef = useRef(false);
  const session = useAuthSession();
  const { toast } = useToast();
  const userId = session.data?.user?.id;
  const ownerId = userId ?? 'anonymous';

  const loadRemoteHistory = useCallback(async () => {
    if (!userId) return null;
    return withTimeout(
      (signal) => getSupportConversation({ signal, credentials: 'include' }),
      3000,
    );
  }, [userId]);

  const addLocalAcknowledgement = useCallback(() => {
    const acknowledgement = 'Thanks, admin will reply within 24h.';
    setMessages((current) => {
      if (current.some((message) => message.role === 'assistant' && message.content === acknowledgement)) {
        return current;
      }
      const updated = [...current, {
        id: createMessageId(),
        role: 'assistant' as const,
        content: acknowledgement,
        createdAt: new Date().toISOString(),
      }].slice(-MAX_LOCAL_HISTORY);
      saveLocalHistory(ownerId, updated);
      return updated;
    });
  }, [ownerId]);

  const syncPendingMessages = useCallback(async (history: SupportHistoryMessage[]) => {
    if (!userId || syncInFlightRef.current) return;
    const pending = history.filter((message) => message.role === 'user' && message.syncStatus === 'pending');
    if (!pending.length) return;

    syncInFlightRef.current = true;
    const attemptedIds = new Set(pending.map((message) => message.id));
    let failed = false;
    for (const pendingMessage of pending) {
      const messageIndex = history.findIndex((message) => message.id === pendingMessage.id);
      const chatHistory: SupportChatMessage[] = history
        .slice(0, messageIndex + 1)
        .slice(-MAX_HISTORY)
        .map(({ role, content, clientMessageId }) => ({
          role,
          content,
          ...(clientMessageId ? { clientMessageId } : {}),
        }));
      try {
        const response = await askSupport({ messages: chatHistory }, { credentials: 'include' });
        setMessages((current) => {
          const updated = current.map((message) => (
            message.id === pendingMessage.id
              ? { ...message, syncStatus: 'synced' as const }
              : message
          ));
          if (response.reply?.trim()) {
            updated.push({
              id: createMessageId(),
              role: 'assistant',
              content: response.reply,
              createdAt: new Date().toISOString(),
              syncStatus: 'synced',
            });
          }
          const limited = updated.slice(-MAX_LOCAL_HISTORY);
          saveLocalHistory(ownerId, limited);
          return limited;
        });
      } catch {
        try {
          const conversation = await loadRemoteHistory();
          const existsRemotely = conversation?.messages.some((message) => (
            message.role === 'user' && message.content === pendingMessage.content
          ));
          if (existsRemotely) {
            setMessages((current) => {
              const updated = current.map((message) => (
                message.id === pendingMessage.id
                  ? { ...message, syncStatus: 'synced' as const }
                  : message
              ));
              saveLocalHistory(ownerId, updated);
              return updated;
            });
            addLocalAcknowledgement();
            continue;
          }
        } catch {
          // Keep the queued message in localStorage for the next online retry.
        }
        failed = true;
        break;
      }
    }
    syncInFlightRef.current = false;
    if (failed) {
      addLocalAcknowledgement();
      setSyncWarning(true);
      toast({ title: 'Saved locally, will sync when online' });
    } else {
      setSyncWarning(false);
    }

    // Include messages added while the current background sync was running.
    const newlyQueued = readLocalHistory(ownerId).filter((message) => (
      message.role === 'user'
      && message.syncStatus === 'pending'
      && !attemptedIds.has(message.id)
    ));
    if (newlyQueued.length) {
      window.setTimeout(() => void syncPendingMessages(readLocalHistory(ownerId)), 0);
    }
  }, [addLocalAcknowledgement, loadRemoteHistory, ownerId, toast, userId]);

  useEffect(() => {
    if (!isOpen) return;
    const localMessages = readLocalHistory(ownerId);
    setMessages(localMessages);
    setSyncWarning(false);
    if (session.isLoading || !userId) {
      setIsLoadingHistory(false);
      return;
    }

    let active = true;
    setIsLoadingHistory(true);
    void loadRemoteHistory().then((conversation) => {
      if (!active || !conversation) return;
      const merged = mergeHistory(conversation.messages, readLocalHistory(ownerId));
      setMessages(merged);
      saveLocalHistory(ownerId, merged);
      void syncPendingMessages(merged);
    }).catch(() => {
      // No login, a missing table, or an offline request all fall back to the local copy.
      if (active) setMessages(readLocalHistory(ownerId));
    }).finally(() => {
      if (active) setIsLoadingHistory(false);
    });

    return () => {
      active = false;
    };
  }, [isOpen, ownerId, userId, session.isLoading, loadRemoteHistory, syncPendingMessages]);

  useEffect(() => {
    const syncWhenOnline = () => {
      void syncPendingMessages(readLocalHistory(ownerId));
    };
    window.addEventListener('online', syncWhenOnline);
    return () => window.removeEventListener('online', syncWhenOnline);
  }, [ownerId, syncPendingMessages]);

  useEffect(() => {
    if (isOpen) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, messages, isLoadingHistory]);

  useEffect(() => {
    if (!isOpen) return;
    const closeOnOutsideTap = (event: PointerEvent) => {
      if (event.target instanceof Node && !widgetRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', closeOnOutsideTap);
    return () => document.removeEventListener('pointerdown', closeOnOutsideTap);
  }, [isOpen]);

  const retryHistory = async () => {
    const localMessages = readLocalHistory(ownerId);
    setMessages(localMessages);
    setSyncWarning(false);
    if (!userId) return;
    setIsLoadingHistory(true);
    try {
      const conversation = await loadRemoteHistory();
      if (conversation) {
        const merged = mergeHistory(conversation.messages, localMessages);
        setMessages(merged);
        saveLocalHistory(ownerId, merged);
        void syncPendingMessages(merged);
      }
    } catch {
      setMessages(readLocalHistory(ownerId));
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const sendMessage = (content: string) => {
    const cleanContent = content.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!cleanContent) return;

    const clientMessageId = createMessageId();
    const userMessage: SupportHistoryMessage = {
      id: clientMessageId,
      role: 'user',
      content: cleanContent,
      clientMessageId,
      createdAt: new Date().toISOString(),
      deliveryStatus: 'sent',
      syncStatus: 'pending',
      justSent: true,
    };
    const nextMessages = [...messages, userMessage].slice(-MAX_LOCAL_HISTORY);
    setMessages(nextMessages);
    setDraft('');
    saveLocalHistory(ownerId, nextMessages);
    setSyncWarning(false);

    if (!userId) {
      addLocalAcknowledgement();
      setSyncWarning(true);
      toast({ title: 'Saved locally, will sync when online' });
      return;
    }
    void syncPendingMessages(nextMessages);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    sendMessage(draft);
  };

  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user')?.content;

  return (
    <div className="support-widget" ref={widgetRef}>
      {isOpen && (
        <section className="support-panel" role="dialog" aria-modal="false" aria-labelledby="support-title">
          <header className="support-header">
            <span className="support-avatar" aria-hidden="true"><Headphones size={17} /></span>
            <div className="support-heading">
              <h2 id="support-title">Studio support</h2>
              <p>Saved for you and the support team</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="support-close"
              aria-label="Close support chat"
              onClick={() => setIsOpen(false)}
            >
              <X />
            </Button>
          </header>

          <div className="support-transcript" aria-live="polite" aria-relevant="additions text">
            {messages.length === 0 ? (
              <div className="support-welcome">
                <span className="support-welcome-mark"><MessageCircle size={18} /></span>
                <strong>What can we help with?</strong>
                <p>Ask about your workspace. Messages are saved and visible only to you and the support admin.</p>
                <p className="support-empty-state">No messages yet. Ask us anything - we reply within 24h.</p>
                {!session.isLoading && userId && (
                  <Button type="button" variant="outline" size="sm" className="support-retry" onClick={() => void retryHistory()}>
                    <RotateCcw size={14} /> Try again
                  </Button>
                )}
              </div>
            ) : (
              <div className="support-message-list">
                {messages.map((message, index) => (
                  <div className={`support-message support-message-${message.role}`} key={`${message.id}-${index}`}>
                    <span className="support-message-label">
                      {message.role === 'user' ? `You${message.justSent ? ' - Just now' : ''}` : 'Support'}
                    </span>
                    <p>{message.content}</p>
                    {message.role === 'user' && message.deliveryStatus === 'sent' && (
                      <span className="support-sent-status">Sent ✓</span>
                    )}
                  </div>
                ))}
              </div>
            )}

            {isLoadingHistory && messages.length === 0 && (
              <div className="support-history-loading" role="status">Checking saved messages…</div>
            )}
            {syncWarning && (
              <div className="support-sync-note" role="status">
                Saved locally, will sync when online
                {userId && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => void retryHistory()}>
                    <RotateCcw size={13} /> Try again
                  </Button>
                )}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {lastUserMessage && (
            <div className="support-handoff">
              <a href={getWhatsAppHandoffUrl(lastUserMessage)} target="_blank" rel="noopener noreferrer">
                Continue on WhatsApp <ArrowUpRight size={14} />
              </a>
              <span>WhatsApp opens with your last message. Tap Send there.</span>
            </div>
          )}

          <form className="support-composer" onSubmit={onSubmit}>
            <label className="support-sr-only" htmlFor="support-message">Your message</label>
            <textarea
              id="support-message"
              value={draft}
              onChange={(event) => setDraft(event.target.value.slice(0, MAX_MESSAGE_LENGTH))}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  if (draft.trim()) sendMessage(draft);
                }
              }}
              placeholder="Write a message..."
              rows={2}
              maxLength={MAX_MESSAGE_LENGTH}
            />
            <div className="support-composer-footer">
              <span>{draft.length}/{MAX_MESSAGE_LENGTH}</span>
              <Button type="submit" size="sm" aria-label="Send message" disabled={!draft.trim()}>
                Send <Send size={14} />
              </Button>
            </div>
          </form>
        </section>
      )}

      <Button
        type="button"
        className={`support-launcher${isOpen ? ' support-launcher-open' : ''}`}
        aria-label={isOpen ? 'Close support chat' : 'Open support chat'}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <X size={19} /> : <><MessageCircle size={19} /><span>Support</span></>}
      </Button>
    </div>
  );
}
