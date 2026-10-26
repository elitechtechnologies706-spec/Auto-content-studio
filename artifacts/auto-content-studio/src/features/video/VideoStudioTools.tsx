import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Film, ImagePlus, Music2, Scissors, Sparkles, WandSparkles } from "lucide-react";
import {
  getListMediaAssetsQueryKey,
  listMediaAssets,
  useCreateImageMotionVideo,
  useCreateVideoVoiceover,
  useCutVideoIntoClips,
  useListMediaAssets,
  type MediaAssetItem,
} from "@workspace/api-client-react";

const request = { credentials: "include" as RequestCredentials };
const VOICES = [
  { id: "en-female", label: "English - Female" },
  { id: "en-male", label: "English - Male" },
  { id: "lg-female", label: "Luganda - Female" },
  { id: "lg-male", label: "Luganda - Male" },
  { id: "sw-female", label: "Swahili - Female" },
  { id: "sw-male", label: "Swahili - Male" },
] as const;

function mutationError(error: unknown) {
  return error instanceof Error ? error.message : "The video operation failed. Your original media is unchanged.";
}

function isPrivateVideo(url: string | null | undefined) {
  return Boolean(url?.startsWith("/api/storage/objects/uploads/"));
}

export function VideoStudioTools({
  mediaUrl,
  mediaType,
  defaultText = "",
  language = "en",
}: {
  mediaUrl?: string | null;
  mediaType?: string | null;
  defaultText?: string;
  language?: "en" | "lg" | "sw";
}) {
  const queryClient = useQueryClient();
  const assets = useListMediaAssets(undefined, {
    request,
    query: {
      queryKey: getListMediaAssetsQueryKey(),
      queryFn: async ({ signal }) => {
        try {
          return await listMediaAssets(undefined, { ...request, signal });
        } catch (loadError) {
          console.warn("Video Studio image library request failed; showing the empty state.", loadError);
          return [];
        }
      },
      retry: false,
    },
  });
  const voiceover = useCreateVideoVoiceover({
    request,
    mutation: {
      onSuccess: (data) => {
        setOutputUrl(data.mediaUrl);
        void queryClient.invalidateQueries({ queryKey: getListMediaAssetsQueryKey() });
      },
    },
  });
  const cut = useCutVideoIntoClips({
    request,
    mutation: { onSuccess: () => void queryClient.invalidateQueries({ queryKey: getListMediaAssetsQueryKey() }) },
  });
  const motion = useCreateImageMotionVideo({
    request,
    mutation: {
      onSuccess: (data) => {
        setOutputUrl(data.mediaUrl);
        setWatermarkNotice(data.watermarkType === "logo"
          ? "Your saved logo is overlaid throughout the video."
          : "No logo is saved yet. Your business name is overlaid on every frame instead.");
        void queryClient.invalidateQueries({ queryKey: getListMediaAssetsQueryKey() });
      },
    },
  });
  const [narration, setNarration] = useState("");
  const [voice, setVoice] = useState<(typeof VOICES)[number]["id"]>("en-female");
  const [addMusic, setAddMusic] = useState(false);
  const [segmentSeconds, setSegmentSeconds] = useState<15 | 30 | 60>(30);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [outputUrl, setOutputUrl] = useState("");
  const [watermarkNotice, setWatermarkNotice] = useState("");
  useEffect(() => {
    if (defaultText.trim()) setNarration(defaultText.trim());
  }, [defaultText]);
  useEffect(() => {
    setVoice(language === "lg" ? "lg-female" : language === "sw" ? "sw-female" : "en-female");
  }, [language]);
  const imageAssets = (assets.data ?? []).filter((asset: MediaAssetItem) => asset.mediaType.startsWith("image/"));
  const currentVideo = mediaUrl && isPrivateVideo(mediaUrl) && mediaType?.startsWith("video/") ? mediaUrl : "";
  const busy = voiceover.isPending || cut.isPending || motion.isPending;
  const error = voiceover.error || cut.error || motion.error;

  const toggleImage = (id: string) => setSelectedImages((current) => {
    if (current.includes(id)) return current.filter((item) => item !== id);
    return current.length < 5 ? [...current, id] : current;
  });

  return <section className="video-tools-card">
    <div className="video-tools-heading"><div><span className="billing-kicker">VIDEO STUDIO</span><h2>Voice, clips & image motion</h2></div><Film size={18} /></div>
    <p className="video-tools-intro">Make short branded videos with free Edge TTS and FFmpeg. Image motion uses pan/zoom and fades; it is not a generative-video model.</p>
    {error && <div className="billing-error" role="alert">{mutationError(error)}</div>}

    <div className="video-tool-block">
      <h3><WandSparkles size={15} /> Voiceover and original music</h3>
      <p>English, Luganda and Swahili voices are available. Luganda uses the English voice fallback when no native Luganda voice is available.</p>
      {defaultText.trim() && <button type="button" className="btn btn-secondary" onClick={() => setNarration(defaultText.trim())}>Use the generated {language === "lg" ? "Luganda" : language === "sw" ? "Swahili" : "English"} caption as narration</button>}
      <label>Narration <textarea value={narration} maxLength={3000} onChange={(event) => setNarration(event.target.value)} placeholder="Write the narration for this video…" rows={3} /></label>
      <div className="video-tool-controls">
        <label>Voice<select value={voice} onChange={(event) => setVoice(event.target.value as typeof voice)}>{VOICES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <label className="video-music-toggle"><input type="checkbox" checked={addMusic} onChange={(event) => setAddMusic(event.target.checked)} /><span><Music2 size={14} /> Add generated ambient bed</span></label>
      </div>
      <button type="button" disabled={busy || !currentVideo || !narration.trim()} onClick={() => voiceover.mutate({ data: { mediaUrl: currentVideo, text: narration, voice, addMusic } })}>
        {voiceover.isPending ? "Creating voiceover…" : "Create voiceover"}
      </button>
      {!currentVideo && <small>Select a privately uploaded video on the Create Post page first.</small>}
    </div>

    <div className="video-tool-block">
      <h3><Scissors size={15} /> Cut into short clips</h3>
      <p>Split the selected video into private clips; the source remains unchanged.</p>
      <div className="video-tool-controls">
        <label>Clip length<select value={segmentSeconds} onChange={(event) => setSegmentSeconds(Number(event.target.value) as 15 | 30 | 60)}><option value={15}>15 seconds</option><option value={30}>30 seconds</option><option value={60}>60 seconds</option></select></label>
        <button type="button" disabled={busy || !currentVideo} onClick={() => cut.mutate({ data: { mediaUrl: currentVideo, segmentSeconds } })}>
          {cut.isPending ? "Cutting video…" : "Create clips"}
        </button>
      </div>
      {cut.data?.clips.map((clip, index) => <a className="video-clip-link" href={clip.mediaUrl} key={`${clip.mediaUrl}-${index}`} target="_blank" rel="noreferrer">Clip {index + 1} · {clip.startSeconds}s · {clip.durationSeconds}s</a>)}
    </div>

    <div className="video-tool-block">
      <h3><ImagePlus size={15} /> Turn images into a 30-second motion video</h3>
      <p>Select 1–5 images. The rendered video has slow camera movement, fade transitions, and a logo overlay throughout; if no logo is saved, the business name is used.</p>
      {assets.isLoading ? <small>Loading your private image library…</small> : assets.isError ? <div className="video-image-library-error" role="status">
        <span>No images yet - upload your first image. Retry if you expected saved images.</span>
        <button type="button" onClick={() => void assets.refetch()}>Retry</button>
      </div> : imageAssets.length ? <div className="motion-image-list">
        {imageAssets.map((asset) => <label key={asset.id}><input type="checkbox" checked={selectedImages.includes(asset.id)} onChange={() => toggleImage(asset.id)} disabled={!selectedImages.includes(asset.id) && selectedImages.length >= 5} /><span>Image · {asset.id.slice(0, 8)}</span></label>)}
      </div> : <small>No images yet - upload your first image.</small>}
      <button type="button" disabled={busy || selectedImages.length < 1 || selectedImages.length > 5} onClick={() => {
        setWatermarkNotice("");
        motion.mutate({ data: { mediaAssetIds: selectedImages } });
      }}>{motion.isPending ? "Rendering 30-second video…" : "Create branded motion video"} <Sparkles size={14} /></button>
      {watermarkNotice && <small className="video-watermark-notice">{watermarkNotice}</small>}
    </div>

    {outputUrl && <div className="video-result">
      <strong>Latest private video</strong>
      <video src={outputUrl} controls playsInline preload="metadata" />
      <a href={outputUrl} target="_blank" rel="noreferrer">Open video</a>
    </div>}
  </section>;
}
