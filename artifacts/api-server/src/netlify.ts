import serverless from "serverless-http";
import app from "./app";

type NetlifyEvent = Record<string, unknown> & {
  path?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  requestContext?: Record<string, unknown> & {
    identity?: Record<string, unknown>;
  };
};

const invokeExpress = serverless(app, {
  binary: ["image/*", "video/*", "application/octet-stream"],
});

function expressPath(path: string | undefined): string {
  if (!path) return "/api";
  const functionPrefix = "/.netlify/functions/api";
  let route = path.startsWith(functionPrefix) ? path.slice(functionPrefix.length) : path;
  if (!route.startsWith("/api")) route = `/api${route.startsWith("/") ? route : `/${route}`}`;
  return route || "/api";
}

export async function handler(event: NetlifyEvent, context: Record<string, unknown>) {
  const headers = event.headers ?? {};
  const forwardedFor = headers["x-forwarded-for"] ?? headers["X-Forwarded-For"] ?? "";
  const sourceIp = headers["x-nf-client-connection-ip"] ??
    forwardedFor.split(",")[0]?.trim() ??
    "127.0.0.1";
  const requestContext = event.requestContext ?? {};

  return invokeExpress({
    ...event,
    version: undefined,
    path: expressPath(event.path),
    requestPath: undefined,
    requestContext: {
      ...requestContext,
      identity: {
        ...(requestContext.identity ?? {}),
        sourceIp,
      },
    },
  }, context);
}
