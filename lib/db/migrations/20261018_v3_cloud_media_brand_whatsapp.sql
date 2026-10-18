BEGIN;

ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS niche text,
  ADD COLUMN IF NOT EXISTS services jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS brand_brain jsonb NOT NULL DEFAULT
    '{"summary":"","voice":"","audience":"","contentPillars":[],"guardrails":[]}'::jsonb,
  ADD COLUMN IF NOT EXISTS cloudinary_folder text;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS approval_whatsapp_number text;

ALTER TABLE public.media_assets
  ADD COLUMN IF NOT EXISTS client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS public_id text,
  ADD COLUMN IF NOT EXISTS folder text;

CREATE INDEX IF NOT EXISTS media_assets_user_client_idx
  ON public.media_assets(user_id, client_id);

CREATE TABLE IF NOT EXISTS public.whatsapp_approval_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  content_piece_id uuid NOT NULL REFERENCES public.content_pieces(id) ON DELETE CASCADE,
  recipient_phone text NOT NULL,
  outbound_message_id text,
  inbound_message_id text,
  status text NOT NULL DEFAULT 'pending',
  reply_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz
);

CREATE INDEX IF NOT EXISTS whatsapp_approval_user_post_idx
  ON public.whatsapp_approval_requests(user_id, content_piece_id);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_approval_outbound_message_unique
  ON public.whatsapp_approval_requests(outbound_message_id);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_approval_inbound_message_unique
  ON public.whatsapp_approval_requests(inbound_message_id);

ALTER TABLE public.whatsapp_approval_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whatsapp_approval_requests_owner_all
  ON public.whatsapp_approval_requests;
CREATE POLICY whatsapp_approval_requests_owner_all
  ON public.whatsapp_approval_requests
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

COMMIT;
