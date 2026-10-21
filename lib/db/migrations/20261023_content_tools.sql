ALTER TABLE content_pieces
  ADD COLUMN IF NOT EXISTS viral_score integer,
  ADD COLUMN IF NOT EXISTS viral_score_factors jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE content_variants
  ADD COLUMN IF NOT EXISTS format text,
  ADD COLUMN IF NOT EXISTS platform text,
  ADD COLUMN IF NOT EXISTS hashtags jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  niche text NOT NULL,
  country text NOT NULL,
  topic text NOT NULL,
  hook text NOT NULL,
  caption_idea text NOT NULL,
  flow_prompt text NOT NULL,
  viral_score_estimate integer NOT NULL CHECK (viral_score_estimate BETWEEN 0 AND 100),
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'USED', 'DISMISSED')),
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ideas_user_created_idx ON ideas (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ideas_user_status_idx ON ideas (user_id, status);

CREATE TABLE IF NOT EXISTS audience_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_piece_id uuid NOT NULL REFERENCES content_pieces(id) ON DELETE CASCADE,
  simulated_viewers integer NOT NULL DEFAULT 100 CHECK (simulated_viewers = 100),
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  top_comments jsonb NOT NULL DEFAULT '[]'::jsonb,
  winning_hook text NOT NULL,
  recommendation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audience_tests_user_post_created_idx
  ON audience_tests (user_id, content_piece_id, created_at DESC);

ALTER TABLE ideas ENABLE ROW LEVEL SECURITY;
ALTER TABLE audience_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE content_variants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ideas_select_own ON ideas;
DROP POLICY IF EXISTS ideas_insert_own ON ideas;
DROP POLICY IF EXISTS ideas_update_own ON ideas;
DROP POLICY IF EXISTS ideas_delete_own ON ideas;
CREATE POLICY ideas_select_own ON ideas FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY ideas_insert_own ON ideas FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY ideas_update_own ON ideas FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY ideas_delete_own ON ideas FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS audience_tests_select_own ON audience_tests;
DROP POLICY IF EXISTS audience_tests_insert_own ON audience_tests;
CREATE POLICY audience_tests_select_own ON audience_tests FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY audience_tests_insert_own ON audience_tests FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS content_variants_select_own ON content_variants;
DROP POLICY IF EXISTS content_variants_insert_own ON content_variants;
DROP POLICY IF EXISTS content_variants_update_own ON content_variants;
DROP POLICY IF EXISTS content_variants_delete_own ON content_variants;
CREATE POLICY content_variants_select_own ON content_variants FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY content_variants_insert_own ON content_variants FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY content_variants_update_own ON content_variants FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY content_variants_delete_own ON content_variants FOR DELETE TO authenticated USING (auth.uid() = user_id);
