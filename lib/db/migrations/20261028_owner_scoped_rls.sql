-- Close legacy permissive policies and enforce owner-level access for direct
-- Supabase clients. The API server uses its database connection and also checks
-- authenticated ownership on every route.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow all authenticated" ON public.users;
DROP POLICY IF EXISTS users_select_own ON public.users;
DROP POLICY IF EXISTS users_update_own ON public.users;
CREATE POLICY users_select_own ON public.users
  FOR SELECT TO authenticated USING (auth.uid() = id);
CREATE POLICY users_update_own ON public.users
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow all authenticated" ON public.clients;
DROP POLICY IF EXISTS "Admins can manage own clients" ON public.clients;
DROP POLICY IF EXISTS "Clients can view own client" ON public.clients;
DROP POLICY IF EXISTS clients_select_owner ON public.clients;
DROP POLICY IF EXISTS clients_insert_owner ON public.clients;
DROP POLICY IF EXISTS clients_update_owner ON public.clients;
DROP POLICY IF EXISTS clients_delete_owner ON public.clients;
CREATE POLICY clients_select_owner ON public.clients
  FOR SELECT TO authenticated USING (auth.uid() = user_id OR auth.uid() = client_user_id);
CREATE POLICY clients_insert_owner ON public.clients
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY clients_update_owner ON public.clients
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY clients_delete_owner ON public.clients
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.brand_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS brand_profiles_select_owner ON public.brand_profiles;
DROP POLICY IF EXISTS brand_profiles_insert_owner ON public.brand_profiles;
DROP POLICY IF EXISTS brand_profiles_update_owner ON public.brand_profiles;
DROP POLICY IF EXISTS brand_profiles_delete_owner ON public.brand_profiles;
CREATE POLICY brand_profiles_select_owner ON public.brand_profiles
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY brand_profiles_insert_owner ON public.brand_profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY brand_profiles_update_owner ON public.brand_profiles
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY brand_profiles_delete_owner ON public.brand_profiles
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.content_pieces ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS content_pieces_select_owner ON public.content_pieces;
DROP POLICY IF EXISTS content_pieces_insert_owner ON public.content_pieces;
DROP POLICY IF EXISTS content_pieces_update_owner ON public.content_pieces;
DROP POLICY IF EXISTS content_pieces_delete_owner ON public.content_pieces;
CREATE POLICY content_pieces_select_owner ON public.content_pieces
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY content_pieces_insert_owner ON public.content_pieces
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY content_pieces_update_owner ON public.content_pieces
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY content_pieces_delete_owner ON public.content_pieces
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS media_assets_select_owner ON public.media_assets;
DROP POLICY IF EXISTS media_assets_insert_owner ON public.media_assets;
DROP POLICY IF EXISTS media_assets_update_owner ON public.media_assets;
DROP POLICY IF EXISTS media_assets_delete_owner ON public.media_assets;
CREATE POLICY media_assets_select_owner ON public.media_assets
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY media_assets_insert_owner ON public.media_assets
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY media_assets_update_owner ON public.media_assets
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY media_assets_delete_owner ON public.media_assets
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS products_select_owner ON public.products;
DROP POLICY IF EXISTS products_insert_owner ON public.products;
DROP POLICY IF EXISTS products_update_owner ON public.products;
DROP POLICY IF EXISTS products_delete_owner ON public.products;
CREATE POLICY products_select_owner ON public.products
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY products_insert_owner ON public.products
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY products_update_owner ON public.products
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY products_delete_owner ON public.products
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow all authenticated" ON public.social_accounts;
DROP POLICY IF EXISTS social_accounts_select_owner ON public.social_accounts;
DROP POLICY IF EXISTS social_accounts_insert_owner ON public.social_accounts;
DROP POLICY IF EXISTS social_accounts_update_owner ON public.social_accounts;
DROP POLICY IF EXISTS social_accounts_delete_owner ON public.social_accounts;
CREATE POLICY social_accounts_select_owner ON public.social_accounts
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY social_accounts_insert_owner ON public.social_accounts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY social_accounts_update_owner ON public.social_accounts
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY social_accounts_delete_owner ON public.social_accounts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
