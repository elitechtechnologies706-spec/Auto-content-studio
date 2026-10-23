export type SupabaseRestLogger = {
  info: (message: string) => unknown;
  warn: (message: string) => unknown;
};

export type SupabaseRestTable = "clients" | "media_assets";

export type DataReadDiagnostic = {
  source: "supabase_rest" | "postgres";
  code?: string;
  message: string;
};

function safeDiagnostic(
  source: DataReadDiagnostic["source"],
  error: unknown,
): DataReadDiagnostic {
  const errorObject = error && typeof error === "object"
    ? error as { name?: unknown; code?: unknown; message?: unknown }
    : null;
  let message = typeof errorObject?.message === "string"
    ? errorObject.message
    : "Request failed.";
  if (message.startsWith("Failed query:")) {
    const finalCause = message.lastIndexOf(": ");
    if (finalCause >= 0) message = message.slice(finalCause + 2);
  }
  message = message
    .replace(/(?:https?|postgres(?:ql)?):\/\/[^\s"'<>]+/gi, "[redacted URL]")
    .replace(/\b([A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|SERVICE[_ -]?ROLE[_ -]?KEY|SERVICE[_ -]?KEY|API[_ -]?KEY|AUTHORIZATION))\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi, "$1=[redacted]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[redacted value]")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 180);
  const rawCode = errorObject?.code;
  const code = typeof rawCode === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(rawCode)
    ? rawCode
    : typeof errorObject?.name === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(errorObject.name)
      ? errorObject.name
      : undefined;
  return { source, ...(code ? { code } : {}), message: message || "Request failed." };
}

export async function selectSupabaseRestRows(
  table: SupabaseRestTable,
  parameters: Record<string, string>,
  log: SupabaseRestLogger,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
  diagnostics: DataReadDiagnostic[] = [],
): Promise<Record<string, unknown>[] | null> {
  const supabaseUrl = env.SUPABASE_URL?.trim() ?? "";
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? "";
  log.info(`SUPABASE_URL ${supabaseUrl ? "FOUND" : "MISSING"}`);
  log.info(`SUPABASE_SERVICE_ROLE_KEY ${serviceRoleKey ? "FOUND" : "MISSING"}`);

  if (!supabaseUrl || !serviceRoleKey) {
    diagnostics.push({
      source: "supabase_rest",
      code: "MISSING_CONFIGURATION",
      message: `Missing ${[
        !supabaseUrl ? "SUPABASE_URL" : "",
        !serviceRoleKey ? "SUPABASE_SERVICE_ROLE_KEY" : "",
      ].filter(Boolean).join(" and ")}.`,
    });
    return null;
  }

  let endpoint: URL;
  try {
    endpoint = new URL(supabaseUrl);
    if (endpoint.protocol !== "https:") {
      diagnostics.push({
        source: "supabase_rest",
        code: "INVALID_SUPABASE_URL",
        message: "SUPABASE_URL must use HTTPS.",
      });
      return null;
    }
    endpoint.pathname = `/rest/v1/${table}`;
    endpoint.search = "";
    endpoint.hash = "";
  } catch (error) {
    diagnostics.push(safeDiagnostic("supabase_rest", error));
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
    if (!response.ok) {
      diagnostics.push({
        source: "supabase_rest",
        code: `HTTP_${response.status}`,
        message: `Supabase REST returned HTTP ${response.status}.`,
      });
      return null;
    }

    const rows: unknown = await response.json();
    if (
      !Array.isArray(rows) ||
      rows.some((row) => row === null || typeof row !== "object" || Array.isArray(row))
    ) {
      diagnostics.push({
        source: "supabase_rest",
        code: "INVALID_RESPONSE",
        message: "Supabase REST returned an unexpected response format.",
      });
      return null;
    }
    return rows as Record<string, unknown>[];
  } catch (error) {
    diagnostics.push(safeDiagnostic("supabase_rest", error));
    return null;
  }
}

export async function withSupabaseRestFallback<T>(
  restQuery: () => Promise<T | null>,
  postgresQuery: () => Promise<T>,
  log: SupabaseRestLogger,
  diagnostics: DataReadDiagnostic[] = [],
): Promise<T | null> {
  try {
    const result = await restQuery();
    if (result !== null) {
      log.info("REST_OK");
      return result;
    }
  } catch (error) {
    diagnostics.push(safeDiagnostic("supabase_rest", error));
  }
  log.warn("REST_FAILED");

  try {
    return await postgresQuery();
  } catch (error) {
    diagnostics.push(safeDiagnostic("postgres", error));
    log.warn("PG_FAILED");
    return null;
  }
}
