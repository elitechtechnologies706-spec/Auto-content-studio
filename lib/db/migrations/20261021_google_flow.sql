ALTER TABLE users
  ADD COLUMN IF NOT EXISTS google_flow_email text,
  ADD COLUMN IF NOT EXISTS google_flow_connected boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS flow_prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_prompt text NOT NULL,
  enhanced_prompt text NOT NULL,
  style text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS flow_prompts_user_created_idx
  ON flow_prompts (user_id, created_at DESC);

ALTER TABLE flow_prompts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS flow_prompts_select_own ON flow_prompts;
DROP POLICY IF EXISTS flow_prompts_insert_own ON flow_prompts;
DROP POLICY IF EXISTS flow_prompts_update_own ON flow_prompts;
DROP POLICY IF EXISTS flow_prompts_delete_own ON flow_prompts;

CREATE POLICY flow_prompts_select_own ON flow_prompts
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY flow_prompts_insert_own ON flow_prompts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY flow_prompts_update_own ON flow_prompts
  FOR UPDATE TO authenticated USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY flow_prompts_delete_own ON flow_prompts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
