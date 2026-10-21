CREATE TABLE IF NOT EXISTS plus_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'plus',
  stripe_status text NOT NULL DEFAULT 'inactive',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plus_waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'plus',
  status text NOT NULL DEFAULT 'waiting',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS paid_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_asset_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  campaign_name text NOT NULL,
  platform text NOT NULL,
  objective text NOT NULL,
  daily_budget_cents integer NOT NULL DEFAULT 500,
  location text NOT NULL DEFAULT '',
  target_audience text NOT NULL DEFAULT '',
  creative jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  clicks integer NOT NULL DEFAULT 0,
  spend_cents integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS paid_campaigns_user_created_idx
  ON paid_campaigns (user_id, created_at DESC);

ALTER TABLE plus_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE plus_waitlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE paid_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS plus_subscriptions_select_own ON plus_subscriptions;
DROP POLICY IF EXISTS plus_waitlist_select_own ON plus_waitlist;
DROP POLICY IF EXISTS plus_waitlist_insert_own ON plus_waitlist;
DROP POLICY IF EXISTS paid_campaigns_select_own ON paid_campaigns;
DROP POLICY IF EXISTS paid_campaigns_insert_own ON paid_campaigns;
DROP POLICY IF EXISTS paid_campaigns_update_own ON paid_campaigns;
DROP POLICY IF EXISTS paid_campaigns_delete_own ON paid_campaigns;

CREATE POLICY plus_subscriptions_select_own ON plus_subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY plus_waitlist_select_own ON plus_waitlist
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY plus_waitlist_insert_own ON plus_waitlist
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY paid_campaigns_select_own ON paid_campaigns
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY paid_campaigns_insert_own ON paid_campaigns
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY paid_campaigns_update_own ON paid_campaigns
  FOR UPDATE TO authenticated USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY paid_campaigns_delete_own ON paid_campaigns
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
