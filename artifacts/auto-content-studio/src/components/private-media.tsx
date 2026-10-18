import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "@/lib/supabase";

type MediaSourceState = {
  url: string | null;
  loading: boolean;
  error: string;
};

function parsePrivateAssetUrl(source: string) {
  try {
    const parsed = new URL(source, window.location.origin);
    const match = parsed.pathname.match(/\/api\/media-assets\/([0-9a-f-]{36})\/(content|thumbnail)$/i);
    return match
      ? { id: match[1], variant: match[2] as "content" | "thumbnail" }
      : null;
  } catch {
    return null;
  }
}

export function usePrivateMediaSource(
  source: string | null | undefined,
  refreshKey = 0,
): MediaSourceState {
  const [state, setState] = useState<MediaSourceState>({
    url: null,
    loading: false,
    error: "",
  });

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    const update = (next: MediaSourceState) => {
      if (!cancelled) setState(next);
    };
    if (!source) {
      setState({ url: null, loading: false, error: "" });
      return;
    }

    const privateAsset = parsePrivateAssetUrl(source);
    const needsProtectedFetch = Boolean(privateAsset) || source.startsWith("/api/storage/objects/uploads/");
    if (!needsProtectedFetch) {
      setState({ url: source, loading: false, error: "" });
      return;
    }

    update({ url: null, loading: true, error: "" });
    void (async () => {
      try {
        if (!supabase) throw new Error("Sign in to view private media.");
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        const accessToken = data.session?.access_token;
        if (!accessToken) throw new Error("Sign in to view private media.");

        if (privateAsset) {
          const response = await fetch(
            `/api/media-assets/${encodeURIComponent(privateAsset.id)}/signed-url?variant=${privateAsset.variant}`,
            {
              credentials: "include",
              headers: { Authorization: `Bearer ${accessToken}` },
              signal: AbortSignal.timeout(15_000),
            },
          );
          if (response.ok) {
            const result = await response.json() as { url?: string };
            if (!result.url) throw new Error("Private media URL was not returned.");
            update({ url: result.url, loading: false, error: "" });
            return;
          }
          if (response.status !== 409) {
            const result = await response.json().catch(() => ({})) as { error?: string };
            throw new Error(result.error || "Private media could not be loaded.");
          }
        }

        // Legacy app-storage assets still require an authenticated read. New Cloudinary
        // assets resolve to a signed CDN URL above, so their bytes bypass Netlify.
        const response = await fetch(source, {
          credentials: "include",
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(60_000),
        });
        if (!response.ok) throw new Error("Private media could not be loaded.");
        const blob = await response.blob();
        objectUrl = URL.createObjectURL(blob);
        update({ url: objectUrl, loading: false, error: "" });
      } catch (error) {
        update({
          url: null,
          loading: false,
          error: error instanceof Error ? error.message : "Private media could not be loaded.",
        });
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source, refreshKey]);

  return state;
}

export function PrivateMediaImage({
  src,
  alt,
  className,
  style,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const media = usePrivateMediaSource(src, retry);

  useEffect(() => setFailed(false), [src, retry]);

  if (!src || media.error || failed) {
    return <div className={`private-media-placeholder ${className || ""}`.trim()} style={style} role="status">
      <span>{!src ? "Image preview not available" : "Image could not be loaded."}</span>
      {src && <button type="button" onClick={() => { setFailed(false); setRetry((value) => value + 1); }} data-testid="button-retry-private-image">Retry</button>}
    </div>;
  }
  if (media.loading || !media.url) {
    return <div className={`private-media-placeholder ${className || ""}`.trim()} style={style} role="status">Loading private image…</div>;
  }
  return <img
    src={media.url}
    alt={alt}
    className={className}
    style={style}
    loading="lazy"
    decoding="async"
    onError={() => setFailed(true)}
  />;
}

export function PrivateVideoPreview({
  src,
  poster,
  title,
  className,
  style,
}: {
  src?: string | null;
  poster?: string | null;
  title: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [play, setPlay] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [playerLoading, setPlayerLoading] = useState(false);
  const media = usePrivateMediaSource(play ? src : null, retry);
  const posterMedia = usePrivateMediaSource(poster, retry);
  const label = title.replace(/[^a-z0-9]+/gi, "-").toLowerCase();

  useEffect(() => {
    setFailed(false);
    setPlay(false);
  }, [src]);

  if (!src || failed || (play && media.error)) {
    return <div className={`private-media-placeholder ${className || ""}`.trim()} style={style} role="status">
      <span>{!src ? "Video preview not available" : "Video could not be loaded."}</span>
      {src && <button type="button" onClick={() => { setPlay(false); setFailed(false); setRetry((value) => value + 1); }} data-testid={`video-retry-${label}`}>Retry</button>}
    </div>;
  }

  return <div className={`deferred-video ${className || ""}`.trim()} style={style}>
    {play && media.url ? <>
      <video
        src={media.url}
        poster={posterMedia.url || undefined}
        controls
        preload="none"
        muted
        playsInline
        autoPlay
        onLoadStart={() => setPlayerLoading(true)}
        onCanPlay={() => setPlayerLoading(false)}
        onError={() => { setPlayerLoading(false); setFailed(true); }}
        aria-label={`Video preview for ${title}`}
      />
      {(playerLoading || media.loading) && <span role="status">Loading video…</span>}
    </> : <button
      type="button"
      onClick={() => { setPlay(true); setPlayerLoading(true); }}
      aria-label={`Play video: ${title}`}
      data-testid={`video-play-${label}`}
    >
      {posterMedia.url
        ? <img src={posterMedia.url} alt="" loading="lazy" decoding="async" />
        : <span className="deferred-video-empty">{posterMedia.loading ? "Loading thumbnail…" : "Video preview"}</span>}
      <b>{media.loading ? "Loading…" : "Play"}</b>
    </button>}
  </div>;
}
