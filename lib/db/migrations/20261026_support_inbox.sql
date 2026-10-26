CREATE TABLE IF NOT EXISTS support_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  last_message text NOT NULL DEFAULT '',
  last_message_role text CHECK (last_message_role IN ('user', 'assistant')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_conversations_status_updated_idx
  ON support_conversations (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1200),
  client_message_id text,
  reply_to_client_message_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_messages_conversation_created_idx
  ON support_messages (conversation_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS support_messages_client_message_unique
  ON support_messages (conversation_id, client_message_id);
CREATE UNIQUE INDEX IF NOT EXISTS support_messages_reply_unique
  ON support_messages (conversation_id, reply_to_client_message_id);

ALTER TABLE support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_conversations_select_own ON support_conversations;
CREATE POLICY support_conversations_select_own ON support_conversations
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS support_messages_select_own ON support_messages;
CREATE POLICY support_messages_select_own ON support_messages
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
