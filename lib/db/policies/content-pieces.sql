-- Direct authenticated clients may create only their own draft content.
-- The API server's Drizzle connection uses the postgres role and bypasses RLS;
-- user-facing access must still be scoped to auth.uid().
ALTER TABLE public.content_pieces ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS content_pieces_insert_own_draft ON public.content_pieces;

CREATE POLICY content_pieces_insert_own_draft
  ON public.content_pieces
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id AND status = 'DRAFT');
