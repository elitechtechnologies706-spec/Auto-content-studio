CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id uuid REFERENCES clients(id) ON DELETE SET NULL,
  buyer_name text NOT NULL,
  buyer_phone text,
  product text NOT NULL,
  amount_ugx integer NOT NULL CHECK (amount_ugx >= 0),
  method text NOT NULL DEFAULT 'MoMo' CHECK (method IN ('MoMo', 'Airtel', 'Cash')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'delivered')),
  follow_up_sent_at timestamptz,
  post_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_user_created_idx ON orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_client_created_idx ON orders (client_id, created_at DESC);

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS orders_select_own ON orders;
DROP POLICY IF EXISTS orders_insert_own ON orders;
DROP POLICY IF EXISTS orders_update_own ON orders;
DROP POLICY IF EXISTS orders_delete_own ON orders;
CREATE POLICY orders_select_own ON orders FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY orders_insert_own ON orders FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY orders_update_own ON orders FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY orders_delete_own ON orders FOR DELETE TO authenticated USING (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE orders TO authenticated;

ALTER TABLE analytics
  ADD COLUMN IF NOT EXISTS orders integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS revenue_ugx integer NOT NULL DEFAULT 0;
ALTER TABLE analytics ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS analytics_select_own ON analytics;
DROP POLICY IF EXISTS analytics_insert_own ON analytics;
DROP POLICY IF EXISTS analytics_update_own ON analytics;
CREATE POLICY analytics_select_own ON analytics FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY analytics_insert_own ON analytics FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY analytics_update_own ON analytics FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
GRANT SELECT, INSERT, UPDATE ON TABLE analytics TO authenticated;
