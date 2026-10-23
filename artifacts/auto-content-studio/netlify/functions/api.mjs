import { handler as invokeApi } from "../../../api-server/dist/netlify.mjs";

export const config = { path: "/api/*" };

const RUNTIME_ENV_NAMES = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_KEY",
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "DATABASE_URL",
  "SUPABASE_DB_URL",
  "SESSION_SECRET",
  "JWT_SECRET",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
];
let hasLoggedRuntimeEnv = false;

function logRuntimeEnvPresence() {
  if (hasLoggedRuntimeEnv) return;
  const status = Object.fromEntries(
    RUNTIME_ENV_NAMES.map((name) => [name, process.env[name]?.trim() ? "FOUND" : "MISSING"]),
  );
  console.info("[netlify-api] runtime environment presence", status);
  hasLoggedRuntimeEnv = true;
}

function safeErrorDetails(error) {
  const message = error instanceof Error ? error.message : "Unknown failure";
  const code =
    error && typeof error === "object" && "code" in error
      ? String(error.code).slice(0, 40)
      : undefined;
  return {
    name: error instanceof Error ? error.name : "UnknownError",
    code,
    message: message
      .replace(/(?:https?|postgres(?:ql)?):\/\/[^\s"'<>]+/gi, "[redacted URL]")
      .replace(/\b(authorization|password|secret|token|apikey)\b(\s*[:=]\s*)[^\s,;]+/gi, "$1$2[redacted]")
      .slice(0, 240),
  };
}

function toQueryParams(searchParams) {
  const single = {};
  const multi = {};

  for (const [key, value] of searchParams) {
    (multi[key] ??= []).push(value);
    single[key] = value;
  }

  return { single, multi };
}

export default async function api(request, context = {}) {
  logRuntimeEnvPresence();
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers.entries());
  const { single, multi } = toQueryParams(url.searchParams);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody
    ? Buffer.from(await request.arrayBuffer()).toString("base64")
    : undefined;

  let result;
  try {
    result = await invokeApi(
      {
        path: url.pathname,
        httpMethod: request.method,
        headers,
        queryStringParameters: single,
        multiValueQueryStringParameters: multi,
        body,
        isBase64Encoded: hasBody,
        requestContext: {
          identity: {
            sourceIp: context.ip ?? headers["x-nf-client-connection-ip"],
          },
        },
      },
      context,
    );
  } catch (error) {
    console.error("[netlify-api] request handler threw", {
      path: url.pathname,
      method: request.method,
      ...safeErrorDetails(error),
    });
    return Response.json(
      { error: "Service temporarily unavailable. Please try again." },
      { status: 503 },
    );
  }

  const responseHeaders = new Headers();
  for (const [name, value] of Object.entries(result.headers ?? {})) {
    if (value !== undefined && value !== null) responseHeaders.set(name, String(value));
  }
  for (const [name, values] of Object.entries(result.multiValueHeaders ?? {})) {
    responseHeaders.delete(name);
    for (const value of values ?? []) responseHeaders.append(name, String(value));
  }

  const responseBody = result.body
    ? result.isBase64Encoded
      ? Buffer.from(result.body, "base64")
      : Buffer.from(result.body)
    : null;
  const noBody = result.statusCode === 204 || result.statusCode === 304;

  return new Response(noBody ? null : responseBody, {
    status: result.statusCode ?? 200,
    headers: responseHeaders,
  });
}
