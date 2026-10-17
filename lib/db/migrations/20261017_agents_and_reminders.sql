BEGIN;

CREATE TABLE IF NOT EXISTS public.agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  commission_percent integer NOT NULL DEFAULT 20 CHECK (commission_percent BETWEEN 0 AND 100),
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS agents_user_unique ON public.agents(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS agents_code_unique ON public.agents(code);

CREATE TABLE IF NOT EXISTS public.agent_referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  agent_id uuid NOT NULL REFERENCES public.agents(id) ON DELETE CASCADE,
  client_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending',
  commission_usd_cents integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  earned_at timestamptz
);
ALTER TABLE public.agent_referrals ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES public.users(id) ON DELETE CASCADE;
UPDATE public.agent_referrals AS r SET user_id = a.user_id FROM public.agents AS a WHERE r.agent_id = a.id AND r.user_id IS NULL;
ALTER TABLE public.agent_referrals ALTER COLUMN user_id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS agent_referrals_client_unique ON public.agent_referrals(client_user_id);
CREATE INDEX IF NOT EXISTS agent_referrals_agent_status_idx ON public.agent_referrals(agent_id, status);

CREATE TABLE IF NOT EXISTS public.reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reminder_type text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'DEMO_READY',
  sent_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reminders_user_sent_idx ON public.reminders(user_id, sent_at DESC);

ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;

COMMIT;
