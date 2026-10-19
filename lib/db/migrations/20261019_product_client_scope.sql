BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS client_id uuid
    REFERENCES public.clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS products_user_client_idx
  ON public.products(user_id, client_id);

COMMIT;
