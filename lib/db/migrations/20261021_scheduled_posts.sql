CREATE TABLE IF NOT EXISTS scheduled_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_piece_id uuid NOT NULL REFERENCES content_pieces(id) ON DELETE CASCADE,
  caption text NOT NULL,
  hashtags jsonb NOT NULL DEFAULT '[]'::jsonb,
  media_url text,
  platform text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'posted', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT scheduled_posts_user_content_platform_unique
    UNIQUE (user_id, content_piece_id, platform)
);

CREATE INDEX IF NOT EXISTS scheduled_posts_user_time_status_idx
  ON scheduled_posts (user_id, scheduled_at, status);

ALTER TABLE scheduled_posts ENABLE ROW LEVEL SECURITY;

CREATE POLICY scheduled_posts_select_own
  ON scheduled_posts FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY scheduled_posts_insert_own
  ON scheduled_posts FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY scheduled_posts_update_own
  ON scheduled_posts FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY scheduled_posts_delete_own
  ON scheduled_posts FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
