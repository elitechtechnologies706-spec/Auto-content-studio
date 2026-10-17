import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchPlatformInsights, PlatformInsightsError } from "../src/lib/platform-insights.ts";

test("X insight fetching uses the connected account token and maps actual public metrics", async () => {
  const previousFetch = globalThis.fetch;
  let requestedUrl;
  let requestedAuthorization;
  globalThis.fetch = async (url, init) => {
    requestedUrl = String(url);
    requestedAuthorization = new Headers(init.headers).get("authorization");
    return new Response(JSON.stringify({
      data: {
        id: "post-123",
        public_metrics: { impression_count: 240, like_count: 14, reply_count: 3 },
      },
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const metrics = await fetchPlatformInsights({
      platform: "x",
      externalPostId: "post-123",
      accessToken: "account-scoped-token",
    });

    assert.equal(requestedUrl, "https://api.x.com/2/tweets/post-123?tweet.fields=public_metrics");
    assert.equal(requestedAuthorization, "Bearer account-scoped-token");
    assert.deepEqual(metrics, {
      reach: null,
      views: 240,
      likes: 14,
      comments: 3,
      unsupportedMetrics: ["reach"],
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Instagram reports metrics missing from the platform response as unsupported", async () => {
  const previousFetch = globalThis.fetch;
  let requestedUrl;
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({
      data: [
        { name: "reach", values: [{ value: 52 }] },
        { name: "likes", values: [{ value: 8 }] },
        { name: "comments", values: [{ value: 2 }] },
      ],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const metrics = await fetchPlatformInsights({
      platform: "instagram",
      externalPostId: "ig-post",
      accessToken: "account-token",
    });

    assert.match(requestedUrl, /\/ig-post\/insights\?metric=views%2Creach%2Clikes%2Ccomments$/);
    assert.deepEqual(metrics, {
      reach: 52,
      views: null,
      likes: 8,
      comments: 2,
      unsupportedMetrics: ["views"],
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("TikTok resolves its publish request to a video and reads the available engagement counts", async () => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), body: init.body });
    const body = requests.length === 1
      ? { data: { publicaly_available_post_id: ["video-456"] } }
      : { data: { videos: [{ id: "video-456", view_count: 431, like_count: 21, comment_count: 6 }] } };
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  };

  try {
    const metrics = await fetchPlatformInsights({
      platform: "tiktok",
      externalPostId: "publish-request-123",
      accessToken: "account-token",
    });

    assert.equal(requests.length, 2);
    assert.match(requests[0].url, /post\/publish\/status\/fetch/);
    assert.equal(requests[1].url, "https://open.tiktokapis.com/v2/video/query/?fields=id%2Cview_count%2Clike_count%2Ccomment_count");
    assert.deepEqual(JSON.parse(requests[1].body), { filters: { video_ids: ["video-456"] } });
    assert.deepEqual(metrics, {
      reach: null,
      views: 431,
      likes: 21,
      comments: 6,
      unsupportedMetrics: ["reach"],
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("provider authorization failures preserve only the HTTP status, not response details", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    error: { message: "account-token must never escape" },
  }), { status: 403, headers: { "content-type": "application/json" } });

  try {
    await assert.rejects(
      fetchPlatformInsights({
        platform: "x",
        externalPostId: "post-123",
        accessToken: "account-token",
      }),
      (error) => error instanceof PlatformInsightsError &&
        error.statusCode === 403 &&
        !error.message.includes("account-token"),
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});
