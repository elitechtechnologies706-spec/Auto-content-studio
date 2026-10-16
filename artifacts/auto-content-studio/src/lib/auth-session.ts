import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

export const AUTH_SESSION_QUERY_KEY = ["supabase-auth-session"] as const;

export function useAuthSession() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!supabase) {
      queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, null);
      return;
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      queryClient.setQueryData<Session | null>(AUTH_SESSION_QUERY_KEY, session);
    });

    return () => subscription.unsubscribe();
  }, [queryClient]);

  return useQuery<Session | null>({
    queryKey: AUTH_SESSION_QUERY_KEY,
    queryFn: async () => {
      if (!supabase) return null;
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      return data.session;
    },
    staleTime: Infinity,
  });
}
