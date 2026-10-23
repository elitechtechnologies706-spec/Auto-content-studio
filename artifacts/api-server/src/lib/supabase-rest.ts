export type SupabaseRestLogger = {
  info: (message: string) => unknown;
  warn: (message: string) => unknown;
};

export type SupabaseRestTable = "clients" | "media_assets";

export async function selectSupabaseRestRows(
  table: SupabaseRestTable,
  parameters: Record<string, string>,
  log: SupabaseRestLogger,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<Record<string, unknown>[] | null> {
  const supabaseUrl = env.SUPABASE_URL?.trim() ?? "";
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  log.info(`SUPABASE_URL ${supabaseUrl ? "FOUND" : "MISSING"}`);
  log.info(`SUPABASE_SERVICE_ROLE_KEY ${serviceRoleKey ? "FOUND" : "MISSING"}`);

  if (!supabaseUrl || !serviceRoleKey) return null;

  let endpoint: URL;
  try {
    endpoint = new URL(supabaseUrl);
    if (endpoint.protocol !== "https:") return null;
    endpoint.pathname = `/rest/v1/${table}`;
    endpoint.search = "";
    endpoint.hash = "";
  } catch {
    return null;
  }

  endpoint.searchParams.set("select", "*");
  for (const [key, value] of Object.entries(parameters)) {
    endpoint.searchParams.set(key, value);
  }

  try {
    const response = await fetchImpl(endpoint, {
      method: "GET",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return null;

    const rows: unknown = await response.json();
    if (
      !Array.isArray(rows) ||
      rows.some((row) => row === null || typeof row !== "object" || Array.isArray(row))
    ) {
      return null;
    }
    return rows as Record<string, unknown>[];
  } catch {
    return null;
  }
}

export async function withSupabaseRestFallback<T>(
  postgresQuery: () => Promise<T>,
  restQuery: () => Promise<T | null>,
  log: SupabaseRestLogger,
): Promise<T | null> {
  try {
    return await postgresQuery();
  } catch {
    log.warn("PG_FAILED");
  }

  try {
    const result = await restQuery();
    if (result === null) {
      log.warn("REST_FAILED");
      return null;
    }
    log.info("REST_OK");
    return result;
  } catch {
    log.warn("REST_FAILED");
    return null;
  }
}
