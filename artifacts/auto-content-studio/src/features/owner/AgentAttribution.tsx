import { useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useAuthSession } from '@/lib/auth-session';

async function claimAgent(code: string) {
  const response = await fetch('/api/agents/claim', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(body.error || 'Referral attribution could not be saved.');
  return body;
}

export function AgentAttribution() {
  const session = useAuthSession();
  const claim = useMutation({ mutationFn: claimAgent });
  const attemptedForUser = useRef<string | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('agent');
    if (!code) return;
    try { window.localStorage.setItem('acs:agent-code', code.toUpperCase()); } catch { /* Optional attribution. */ }
  }, []);

  useEffect(() => {
    const userId = session.data?.user?.id;
    if (!userId || attemptedForUser.current === userId) return;
    let saved: string | null = null;
    try { saved = window.localStorage.getItem('acs:agent-code'); } catch { return; }
    if (!saved) return;
    attemptedForUser.current = userId;
    claim.mutate(saved, {
      onSuccess: () => {
        try { window.localStorage.removeItem('acs:agent-code'); } catch { /* Optional attribution. */ }
      },
    });
  }, [claim, session.data?.user?.id]);

  return null;
}
