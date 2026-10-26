import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Inbox,
  RefreshCw,
  RotateCcw,
  UserRound,
} from 'lucide-react';
import {
  getAdminSupportConversation,
  getAdminSupportConversations,
  getGetAdminSupportConversationQueryKey,
  getGetAdminSupportConversationsQueryKey,
  updateAdminSupportConversation,
} from '@workspace/api-client-react';
import type { AdminSupportConversationSummary } from '@workspace/api-client-react';

const request = { credentials: 'include' as RequestCredentials };

function dateTimeLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Time unavailable'
    : date.toLocaleString('en-UG', { timeZone: 'Africa/Kampala', dateStyle: 'medium', timeStyle: 'short' });
}

function identityLabel(conversation: AdminSupportConversationSummary) {
  return conversation.businessName || conversation.email || 'Client account';
}

export function AdminSupportInbox() {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const inbox = useQuery({
    queryKey: getGetAdminSupportConversationsQueryKey(),
    queryFn: () => getAdminSupportConversations(request),
    retry: false,
    refetchOnMount: 'always',
  });
  const selectedConversation = useQuery({
    queryKey: getGetAdminSupportConversationQueryKey(selectedId ?? ''),
    queryFn: () => getAdminSupportConversation(selectedId!, request),
    enabled: Boolean(selectedId),
    retry: false,
  });
  const updateStatus = useMutation({
    mutationFn: ({ conversationId, status }: { conversationId: string; status: 'open' | 'resolved' }) =>
      updateAdminSupportConversation(conversationId, { status }, request),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: getGetAdminSupportConversationsQueryKey() });
      void queryClient.invalidateQueries({ queryKey: getGetAdminSupportConversationQueryKey(variables.conversationId) });
    },
  });

  useEffect(() => {
    const conversations = inbox.data?.conversations ?? [];
    if (conversations.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !conversations.some((conversation) => conversation.id === selectedId)) {
      setSelectedId(conversations[0].id);
    }
  }, [inbox.data, selectedId]);

  const conversation = selectedConversation.data?.conversation;
  const messages = selectedConversation.data?.messages ?? [];

  return (
    <section className="admin-panel admin-support-inbox" aria-labelledby="admin-support-heading">
      <div className="admin-panel-head">
        <div>
          <span className="admin-kicker">CLIENT CARE</span>
          <h2 id="admin-support-heading">Support inbox</h2>
        </div>
        <button className="admin-icon-button" type="button" onClick={() => void inbox.refetch()} aria-label="Refresh support inbox">
          <RefreshCw size={15} />
        </button>
      </div>

      {inbox.isError && (
        <div className="admin-support-error" role="alert">
          <span>Support conversations could not be loaded.</span>
          <button type="button" onClick={() => void inbox.refetch()}><RotateCcw size={14} /> Retry</button>
        </div>
      )}
      {inbox.isLoading ? (
        <div className="admin-empty"><Inbox size={18} /><strong>Loading support conversations…</strong></div>
      ) : inbox.data?.conversations.length ? (
        <div className="admin-support-layout">
          <div className="admin-support-thread-list" aria-label="Client conversations">
            {inbox.data.conversations.map((item) => (
              <button
                type="button"
                className={`admin-support-thread${item.id === selectedId ? ' selected' : ''}`}
                key={item.id}
                onClick={() => setSelectedId(item.id)}
                aria-current={item.id === selectedId ? 'true' : undefined}
              >
                <span className="admin-support-thread-top">
                  <strong>{identityLabel(item)}</strong>
                  <span className={`admin-support-status admin-support-status-${item.status}`}>{item.status}</span>
                </span>
                <small>{item.email || 'No email on file'}</small>
                <span className="admin-support-preview">{item.lastMessage || 'No messages yet'}</span>
                <time dateTime={item.updatedAt}>{dateTimeLabel(item.updatedAt)}</time>
              </button>
            ))}
          </div>

          <div className="admin-support-thread-detail">
            {selectedConversation.isError ? (
              <div className="admin-support-error" role="alert">
                <span>That conversation could not be loaded.</span>
                <button type="button" onClick={() => void selectedConversation.refetch()}><RotateCcw size={14} /> Retry</button>
              </div>
            ) : selectedConversation.isLoading || !conversation ? (
              <div className="admin-empty"><Inbox size={18} /><strong>Loading conversation…</strong></div>
            ) : (
              <>
                <header className="admin-support-detail-head">
                  <div className="admin-support-client">
                    <span><UserRound size={16} /></span>
                    <div>
                      <strong>{identityLabel(conversation)}</strong>
                      <small>{conversation.email || 'No email on file'}</small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="admin-support-resolve"
                    disabled={updateStatus.isPending}
                    onClick={() => updateStatus.mutate({
                      conversationId: conversation.id,
                      status: conversation.status === 'open' ? 'resolved' : 'open',
                    })}
                  >
                    {conversation.status === 'open' ? <><CheckCircle2 size={14} /> Resolve</> : <><RotateCcw size={14} /> Reopen</>}
                  </button>
                </header>
                <div className="admin-support-transcript" aria-live="polite">
                  {messages.length ? messages.map((message) => (
                    <article className={`admin-support-message admin-support-message-${message.role}`} key={message.id}>
                      <div><strong>{message.role === 'user' ? 'Client' : 'AI support'}</strong><time dateTime={message.createdAt}>{dateTimeLabel(message.createdAt)}</time></div>
                      <p>{message.content}</p>
                    </article>
                  )) : <div className="admin-empty"><Inbox size={18} /><strong>No messages in this conversation</strong></div>}
                </div>
              </>
            )}
          </div>
        </div>
      ) : !inbox.isError ? (
        <div className="admin-empty"><Inbox size={19} /><strong>No support conversations yet</strong><span>Client messages will appear here after they contact support.</span></div>
      ) : null}
    </section>
  );
}
