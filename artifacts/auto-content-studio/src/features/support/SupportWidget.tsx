import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  getGetSupportConversationQueryKey,
  useAskSupport,
  useGetSupportConversation,
  type SupportChatMessage,
} from '@workspace/api-client-react';
import { ArrowUpRight, Headphones, MessageCircle, RotateCcw, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import './support-widget.css';

const MAX_HISTORY = 12;
const MAX_MESSAGE_LENGTH = 1200;
const SUPPORT_WHATSAPP_NUMBER = '256773924299';

function getWhatsAppHandoffUrl(message: string) {
  const text = `Hello, I need help with Auto Content Studio:\n\n${message}`;
  return `https://wa.me/${SUPPORT_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export function SupportWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [messages, setMessages] = useState<SupportChatMessage[]>([]);
  const [requestError, setRequestError] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const askSupport = useAskSupport({ request: { credentials: 'include' } });
  const savedConversation = useGetSupportConversation({
    query: {
      queryKey: getGetSupportConversationQueryKey(),
      enabled: isOpen,
      retry: false,
      refetchOnMount: 'always',
    },
    request: { credentials: 'include' },
  });

  useEffect(() => {
    if (savedConversation.data) {
      setMessages(savedConversation.data.messages.map(({ role, content }) => ({ role, content })));
    }
  }, [savedConversation.data]);

  useEffect(() => {
    if (isOpen) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [isOpen, messages, askSupport.isPending, savedConversation.isLoading]);

  const sendMessage = (content: string, clientMessageId: string = crypto.randomUUID()) => {
    const cleanContent = content.trim().slice(0, MAX_MESSAGE_LENGTH);
    if (!cleanContent || askSupport.isPending || savedConversation.isLoading) return;

    const priorMessages = messages.at(-1)?.role === 'user' && requestError
      ? messages.slice(0, -1)
      : messages;
    const nextMessages: SupportChatMessage[] = [
      ...priorMessages.slice(-(MAX_HISTORY - 1)),
      { role: 'user', content: cleanContent, clientMessageId },
    ];
    setMessages(nextMessages);
    setDraft('');
    setRequestError(false);

    askSupport.mutate(
      { data: { messages: nextMessages } },
      {
        onSuccess: (response) => {
          if (!response.reply?.trim()) {
            setRequestError(true);
            return;
          }
          const assistantReply: SupportChatMessage = { role: 'assistant', content: response.reply };
          setMessages((current) => [...current, assistantReply].slice(-MAX_HISTORY));
          void savedConversation.refetch();
        },
        onError: () => {
          setRequestError(true);
          void savedConversation.refetch();
        },
      },
    );
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    sendMessage(draft);
  };

  const retryLastMessage = () => {
    const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
    if (lastUserMessage) sendMessage(lastUserMessage.content, lastUserMessage.clientMessageId);
  };

  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user')?.content;

  return (
    <div className="support-widget">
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
              </div>
            ) : (
              <div className="support-message-list">
                {messages.map((message, index) => (
                  <div className={`support-message support-message-${message.role}`} key={`${index}-${message.role}`}>
                    <span className="support-message-label">{message.role === 'user' ? 'You' : 'Support'}</span>
                    <p>{message.content}</p>
                  </div>
                ))}
              </div>
            )}

            {savedConversation.isError && (
              <div className="support-error" role="alert">
                <p>Your saved support history could not be loaded.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void savedConversation.refetch()}>
                  <RotateCcw size={14} /> Try again
                </Button>
              </div>
            )}

            {askSupport.isPending && (
              <div className="support-message support-message-assistant support-pending" role="status" aria-label="Support is replying">
                <span className="support-message-label">Support</span>
                <span className="support-skeleton" />
                <span className="support-skeleton support-skeleton-short" />
              </div>
            )}

            {requestError && (
              <div className="support-error" role="alert">
                <p>Support is unavailable right now. Your message has not received a reply.</p>
                <Button type="button" variant="outline" size="sm" onClick={retryLastMessage} disabled={askSupport.isPending}>
                  <RotateCcw size={14} /> Try again
                </Button>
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
              placeholder="Write a message…"
              rows={2}
              maxLength={MAX_MESSAGE_LENGTH}
              disabled={askSupport.isPending || savedConversation.isLoading}
            />
            <div className="support-composer-footer">
              <span>{draft.length}/{MAX_MESSAGE_LENGTH}</span>
              <Button type="submit" size="sm" aria-label="Send message" disabled={!draft.trim() || askSupport.isPending || savedConversation.isLoading}>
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
