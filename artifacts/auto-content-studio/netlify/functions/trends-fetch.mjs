const KAMPALA_QUERY = "Kampala OR Uganda lang:en -is:retweet";

function json(statusCode, body) {
  return {
    statusCode,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  };
}

export const config = { schedule: "0 3 * * *" }; // 06:00 Africa/Kampala (UTC+3)

export async function handler() {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bearer = process.env.X_BEARER_TOKEN;

  if (!supabaseUrl || !serviceKey || !bearer) {
    return json(200, {
      status: "skipped",
      reason: "X trend lookup is not connected; no trend data was generated.",
    });
  }

  const xUrl = new URL("https://api.x.com/2/tweets/search/recent");
  xUrl.searchParams.set("query", KAMPALA_QUERY);
  xUrl.searchParams.set("max_results", "100");
  xUrl.searchParams.set("tweet.fields", "entities,created_at");

  const xResponse = await fetch(xUrl, {
    headers: { authorization: `Bearer ${bearer}` },
  });
  if (!xResponse.ok) {
    return json(502, { status: "error", reason: `X search returned HTTP ${xResponse.status}.` });
  }

  const payload = await xResponse.json();
  const tweets = Array.isArray(payload?.data) ? payload.data : [];
  const counts = new Map();
  for (const tweet of tweets) {
    const hashtags = Array.isArray(tweet?.entities?.hashtags) ? tweet.entities.hashtags : [];
    for (const hashtag of hashtags) {
      if (typeof hashtag?.tag !== "string") continue;
      const tag = `#${hashtag.tag.replace(/^#/, "")}`;
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }

  const candidates = [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, 12)
    .map(([tag, mentions]) => ({ tag, mentions }));

  if (tweets.length === 0 || candidates.length === 0) {
    return json(200, { status: "ok", captured: 0 });
  }

  const adminHeaders = {
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    "content-type": "application/json",
    prefer: "return=minimal",
  };
  const usersResponse = await fetch(`${supabaseUrl}/rest/v1/users?select=id`, {
    headers: adminHeaders,
  });
  if (!usersResponse.ok) {
    return json(502, { status: "error", reason: "Could not load user IDs for trend records." });
  }

  const users = await usersResponse.json();
  let saved = 0;
  for (const user of Array.isArray(users) ? users : []) {
    if (typeof user?.id !== "string") continue;
    const insertResponse = await fetch(`${supabaseUrl}/rest/v1/optimization_logs`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        user_id: user.id,
        action: "local_hashtag_candidates",
        rationale:
          "Candidate hashtags counted from recent public X posts matching Kampala/Uganda. These are not official trend rankings.",
        before_value: { source: "x_recent_search", query: KAMPALA_QUERY },
        after_value: {
          candidates,
          sample_count: tweets.length,
          retrieved_at: new Date().toISOString(),
        },
      }),
    });
    if (!insertResponse.ok) {
      return json(502, { status: "error", reason: "Could not save trend candidates." });
    }
    saved += 1;
  }

  return json(200, { status: "ok", saved, sampleCount: tweets.length });
}
