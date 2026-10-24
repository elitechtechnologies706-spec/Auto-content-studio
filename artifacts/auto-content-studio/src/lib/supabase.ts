import { createClient } from "@supabase/supabase-js";

const clientEnv = import.meta.env as ImportMetaEnv & {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
};
const url =
  clientEnv.VITE_SUPABASE_URL?.trim() ||
  clientEnv.SUPABASE_URL?.trim() ||
  "";
const key =
  clientEnv.VITE_SUPABASE_ANON_KEY?.trim() ||
  clientEnv.SUPABASE_ANON_KEY?.trim() ||
  "";
const hasValidClientConfig = url.startsWith("https://") && key.length >= 100;

if (!hasValidClientConfig) {
  console.warn("Config missing");
}

const REMEMBER_ME_KEY = "acs:remember-me";
const REMEMBER_UNTIL_KEY = "acs:remember-until";
const AUTH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function browserStorage(name: "localStorage" | "sessionStorage"): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window[name];
  } catch {
    return null;
  }
}

function removePersistedSupabaseSessions(): void {
  const storage = browserStorage("localStorage");
  if (!storage) return;
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const storageKey = storage.key(index);
      if (storageKey?.startsWith("sb-") && storageKey.endsWith("-auth-token")) {
        storage.removeItem(storageKey);
      }
    }
  } catch {
    // Storage can be unavailable in private browsing; sign-in will report any actual auth error.
  }
}

function rememberMeEnabled(): boolean {
  try {
    return browserStorage("localStorage")?.getItem(REMEMBER_ME_KEY) === "true";
  } catch {
    return false;
  }
}

const sessionStorageAdapter = {
  getItem(storageKey: string): string | null {
    if (rememberMeEnabled()) {
      const persistent = browserStorage("localStorage");
      if (!persistent) return null;
      try {
        const expiry = Number(persistent.getItem(REMEMBER_UNTIL_KEY));
        if (!Number.isFinite(expiry) || expiry <= Date.now()) {
          persistent.removeItem(storageKey);
          persistent.removeItem(REMEMBER_UNTIL_KEY);
          persistent.removeItem(REMEMBER_ME_KEY);
          return null;
        }
        return persistent.getItem(storageKey);
      } catch {
        return null;
      }
    }
    removePersistedSupabaseSessions();
    return browserStorage("sessionStorage")?.getItem(storageKey) ?? null;
  },
  setItem(storageKey: string, value: string): void {
    const persistent = rememberMeEnabled();
    const target = browserStorage(persistent ? "localStorage" : "sessionStorage");
    const other = browserStorage(persistent ? "sessionStorage" : "localStorage");
    if (!target) return;
    try {
      other?.removeItem(storageKey);
      if (persistent) {
        const local = browserStorage("localStorage");
        if (local && !local.getItem(REMEMBER_UNTIL_KEY)) {
          local.setItem(REMEMBER_UNTIL_KEY, String(Date.now() + AUTH_TTL_MS));
        }
      } else {
        removePersistedSupabaseSessions();
      }
      target.setItem(storageKey, value);
    } catch {
      // Storage can be unavailable; Supabase will surface a sign-in error if persistence is required.
    }
  },
  removeItem(storageKey: string): void {
    browserStorage("localStorage")?.removeItem(storageKey);
    browserStorage("sessionStorage")?.removeItem(storageKey);
    browserStorage("localStorage")?.removeItem(REMEMBER_UNTIL_KEY);
  },
};

export function setRememberMePreference(remember: boolean): void {
  const local = browserStorage("localStorage");
  const session = browserStorage("sessionStorage");
  try {
    if (remember) {
      local?.setItem(REMEMBER_ME_KEY, "true");
      local?.removeItem(REMEMBER_UNTIL_KEY);
      removePersistedSupabaseSessions();
    } else {
      local?.removeItem(REMEMBER_ME_KEY);
      local?.removeItem(REMEMBER_UNTIL_KEY);
      removePersistedSupabaseSessions();
      // A previous session-only token should not survive if the user explicitly opts out.
      if (session) {
        for (let index = session.length - 1; index >= 0; index -= 1) {
          const storageKey = session.key(index);
          if (storageKey?.startsWith("sb-") && storageKey.endsWith("-auth-token")) {
            session.removeItem(storageKey);
          }
        }
      }
    }
  } catch {
    // Storage can be unavailable in private browsing.
  }
}

export function clearBrowserSessionStorage(): void {
  try {
    browserStorage("localStorage")?.clear();
    browserStorage("sessionStorage")?.clear();
  } catch {
    // Supabase sign-out and server-side logout still run when browser storage is unavailable.
  }
}

// Do not restore a stale localStorage session by default. Only the explicit,
// seven-day Remember me choice can opt into persistent browser storage.
if (!rememberMeEnabled()) removePersistedSupabaseSessions();

export const supabase =
  hasValidClientConfig
    ? createClient(url, key, {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: true,
          persistSession: true,
          storage: sessionStorageAdapter,
          flowType: "pkce",
        },
      })
    : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error(
      "Config missing. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Netlify, or use SUPABASE_URL and SUPABASE_ANON_KEY as fallbacks.",
    );
  }
  return supabase;
}
