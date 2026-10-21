ALTER TABLE users
  ADD COLUMN IF NOT EXISTS posting_streak integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_posting_day text;

ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS referral_post_credits integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS analytics_cache (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  snapshot jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE analytics_cache ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analytics_cache_select_own ON analytics_cache;
DROP POLICY IF EXISTS analytics_cache_insert_own ON analytics_cache;
DROP POLICY IF EXISTS analytics_cache_update_own ON analytics_cache;
CREATE POLICY analytics_cache_select_own ON analytics_cache
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY analytics_cache_insert_own ON analytics_cache
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY analytics_cache_update_own ON analytics_cache
  FOR UPDATE TO authenticated USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS user_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_key text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_templates_user_created_idx
  ON user_templates (user_id, created_at DESC);
ALTER TABLE user_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_templates_select_own ON user_templates;
DROP POLICY IF EXISTS user_templates_insert_own ON user_templates;
DROP POLICY IF EXISTS user_templates_update_own ON user_templates;
DROP POLICY IF EXISTS user_templates_delete_own ON user_templates;
CREATE POLICY user_templates_select_own ON user_templates
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY user_templates_insert_own ON user_templates
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_templates_update_own ON user_templates
  FOR UPDATE TO authenticated USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_templates_delete_own ON user_templates
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
