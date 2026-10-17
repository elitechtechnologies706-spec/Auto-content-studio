-- Add the lifetime-access fields expected by the subscription and admin flows.
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS lifetime_access BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS lifetime_granted_at TIMESTAMPTZ;

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS lifetime_granted_by UUID
  REFERENCES public.users(id) ON DELETE SET NULL;
