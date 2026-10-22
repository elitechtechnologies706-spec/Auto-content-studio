import { handler as invokeApi } from "../../../api-server/dist/netlify.mjs";

export const config = { path: "/api/*" };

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
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers.entries());
  const { single, multi } = toQueryParams(url.searchParams);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody
    ? Buffer.from(await request.arrayBuffer()).toString("base64")
    : undefined;

  const result = await invokeApi(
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
