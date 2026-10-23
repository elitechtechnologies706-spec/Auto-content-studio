import { useState } from "react";

type CropMode = "portrait" | "square" | "original";
type FilterMode = "none" | "warm" | "mono" | "vivid";

type MediaEditorProps = {
  src: string;
  mediaType: string;
  durationSeconds: number | null;
  includeWhatsAppCard?: boolean;
  onCancel: () => void;
  onSave: (edited: Blob, mediaType: string) => Promise<void>;
};

const WHATSAPP_CARD_SECONDS = 3;

const FILTERS: Record<FilterMode, string> = {
  none: "none",
  warm: "sepia(.22) saturate(1.15)",
  mono: "grayscale(1)",
  vivid: "contrast(1.08) saturate(1.25)",
};

function canvasSize(sourceWidth: number, sourceHeight: number, crop: CropMode) {
  const sourceRatio = sourceWidth / sourceHeight;
  const ratio = crop === "portrait" ? 4 / 5 : crop === "square" ? 1 : sourceRatio;
  const width = Math.min(1080, Math.round(1080 * Math.min(1, ratio)));
  const height = Math.round(width / ratio);
  return { width, height, ratio };
}

function drawCropped(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  outputWidth: number,
  outputHeight: number,
  filter: string,
  overlayText: string,
) {
  const sourceRatio = sourceWidth / sourceHeight;
  const outputRatio = outputWidth / outputHeight;
  let sx = 0;
  let sy = 0;
  let sw = sourceWidth;
  let sh = sourceHeight;
  if (sourceRatio > outputRatio) {
    sw = sourceHeight * outputRatio;
    sx = (sourceWidth - sw) / 2;
  } else {
    sh = sourceWidth / outputRatio;
    sy = (sourceHeight - sh) / 2;
  }
  context.clearRect(0, 0, outputWidth, outputHeight);
  context.filter = filter;
  context.drawImage(source, sx, sy, sw, sh, 0, 0, outputWidth, outputHeight);
  context.filter = "none";
  if (overlayText.trim()) {
    const fontSize = Math.max(24, Math.round(outputWidth * 0.055));
    const lines = overlayText.trim().slice(0, 100).match(/.{1,28}(\s|$)/g)?.map((line) => line.trim()) ?? [overlayText.trim().slice(0, 28)];
    context.font = `700 ${fontSize}px sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "bottom";
    lines.slice(0, 2).reverse().forEach((line, index) => {
      const y = outputHeight - Math.round(outputHeight * 0.075) - index * Math.round(fontSize * 1.2);
      const textWidth = context.measureText(line).width;
      context.fillStyle = "rgba(15,15,15,.72)";
      context.fillRect((outputWidth - textWidth) / 2 - 14, y - fontSize - 8, textWidth + 28, fontSize + 16);
      context.fillStyle = "#fff";
      context.fillText(line, outputWidth / 2, y);
    });
  }
}

function waitForMediaEvent(media: HTMLMediaElement, event: "loadedmetadata" | "seeked") {
  return new Promise<void>((resolve, reject) => {
    const fail = () => reject(new Error("The selected media could not be opened in the editor."));
    media.addEventListener(event, () => resolve(), { once: true });
    media.addEventListener("error", fail, { once: true });
  });
}

export function MediaEditor({
  src,
  mediaType,
  durationSeconds,
  includeWhatsAppCard = false,
  onCancel,
  onSave,
}: MediaEditorProps) {
  const [crop, setCrop] = useState<CropMode>("portrait");
  const [filter, setFilter] = useState<FilterMode>("none");
  const [overlayText, setOverlayText] = useState("");
  const [muteAudio, setMuteAudio] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(durationSeconds ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const isVideo = mediaType.startsWith("video/");

  const saveImage = async () => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;
    await image.decode();
    const size = canvasSize(image.naturalWidth, image.naturalHeight, crop);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not start the image editor.");
    drawCropped(
      context,
      image,
      image.naturalWidth,
      image.naturalHeight,
      size.width,
      size.height,
      FILTERS[filter],
      overlayText,
    );
    const edited = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The edited image could not be created.")), "image/jpeg", 0.92);
    });
    await onSave(edited, "image/jpeg");
  };

  const saveVideo = async () => {
    if (typeof MediaRecorder === "undefined" || !HTMLCanvasElement.prototype.captureStream) {
      throw new Error("Video editing is not supported in this browser. The original video is unchanged.");
    }
    const video = document.createElement("video");
    video.src = src;
    video.crossOrigin = "anonymous";
    video.preload = "auto";
    video.playsInline = true;
    await waitForMediaEvent(video, "loadedmetadata");
    const start = Math.max(0, Math.min(trimStart, video.duration));
    const lastSourceFrame = includeWhatsAppCard
      ? Math.max(0.2, video.duration - WHATSAPP_CARD_SECONDS)
      : video.duration;
    const end = Math.max(start, Math.min(trimEnd || lastSourceFrame, lastSourceFrame));
    if (end - start < 0.2) throw new Error("Choose a video end time at least 0.2 seconds after the start.");
    const size = canvasSize(video.videoWidth, video.videoHeight, crop);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not start the video editor.");
    const canvasStream = canvas.captureStream(30);
    const videoWithStream = video as HTMLVideoElement & { captureStream?: () => MediaStream };
    const sourceStream = typeof videoWithStream.captureStream === "function" ? videoWithStream.captureStream() : null;
    if (!muteAudio) sourceStream?.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
    const mimeType = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw new Error("This browser cannot export an edited video. The original video is unchanged.");
    const recorder = new MediaRecorder(canvasStream, { mimeType });
    const chunks: BlobPart[] = [];
    const output = new Promise<Blob>((resolve, reject) => {
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size) chunks.push(event.data);
      });
      recorder.addEventListener("error", () => reject(new Error("The video editor could not export this file.")), { once: true });
      recorder.addEventListener("stop", () => {
        canvasStream.getTracks().forEach((track) => track.stop());
        sourceStream?.getTracks().forEach((track) => track.stop());
        const blob = new Blob(chunks, { type: mimeType });
        if (!blob.size) reject(new Error("The edited video is empty."));
        else resolve(blob);
      }, { once: true });
    });
    video.currentTime = start;
    await waitForMediaEvent(video, "seeked");
    recorder.start(250);
    await video.play();
    await new Promise<void>((resolve) => {
      const drawFrame = () => {
        if (video.currentTime >= end || video.ended) {
          video.pause();
          if (recorder.state !== "inactive") recorder.stop();
          resolve();
          return;
        }
        drawCropped(context, video, video.videoWidth, video.videoHeight, size.width, size.height, FILTERS[filter], overlayText);
        requestAnimationFrame(drawFrame);
      };
      drawFrame();
    });
    const edited = await output;
    await onSave(edited, "video/webm");
  };

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      if (isVideo) await saveVideo();
      else await saveImage();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The edit could not be saved. The original media is unchanged.");
    } finally {
      setSaving(false);
    }
  };

  return <div role="dialog" aria-modal="true" aria-labelledby="media-editor-title" data-testid="dialog-media-editor" style={{ position: "fixed", inset: 0, zIndex: 1000, display: "grid", placeItems: "center", overflowY: "auto", padding: 16, background: "rgba(0,0,0,.78)" }}>
    <section className="settings-card" style={{ width: "min(620px, 100%)", maxHeight: "calc(100vh - 32px)", overflowY: "auto" }}>
      <div className="panel-head"><h2 id="media-editor-title">Edit media</h2><button className="btn btn-quiet" type="button" onClick={onCancel} data-testid="button-close-media-editor">Close</button></div>
      <p className="subcopy">Edits are made in your browser. Your original upload stays unchanged unless the edited file finishes saving.</p>
       {isVideo ? <div className="setting-field full">
         <label>Trim video · {durationSeconds ? `${durationSeconds.toFixed(1)} seconds` : "duration detected in browser"}</label>
         {includeWhatsAppCard && <span className="setting-help">The current WhatsApp closing screen is excluded from the trim. A fresh one is added when you save.</span>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <div><label htmlFor="video-trim-start">Start (seconds)</label><input id="video-trim-start" className="field" type="number" min={0} step={0.1} value={trimStart} onChange={(event) => setTrimStart(Number(event.target.value))} data-testid="input-video-trim-start" /></div>
          <div><label htmlFor="video-trim-end">End (seconds)</label><input id="video-trim-end" className="field" type="number" min={0.2} step={0.1} value={trimEnd} onChange={(event) => setTrimEnd(Number(event.target.value))} data-testid="input-video-trim-end" /></div>
        </div>
         <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, color: "#dad8dc" }}>
           <input type="checkbox" checked={muteAudio} onChange={(event) => setMuteAudio(event.target.checked)} style={{ accentColor: "#FF6B00" }} data-testid="checkbox-mute-video-audio" />
           Mute original video audio
         </label>
      </div> : null}
      <div style={{ margin: "14px 0", maxHeight: 260, overflow: "hidden", borderRadius: 10, background: "var(--media-stage-bg)" }}>
        {isVideo ? <video src={src} controls playsInline style={{ width: "100%", maxHeight: 260, objectFit: "contain" }} /> : <img src={src} alt="Original media preview" style={{ width: "100%", maxHeight: 260, objectFit: "contain" }} />}
      </div>
      <div className="settings-fields">
        <div className="setting-field"><label htmlFor="media-crop-mode">Crop</label><select id="media-crop-mode" className="field" value={crop} onChange={(event) => setCrop(event.target.value as CropMode)} data-testid="select-media-crop"><option value="portrait">Portrait · 4:5</option><option value="square">Square</option><option value="original">Original ratio</option></select></div>
        <div className="setting-field"><label htmlFor="media-filter-mode">Filter</label><select id="media-filter-mode" className="field" value={filter} onChange={(event) => setFilter(event.target.value as FilterMode)} data-testid="select-media-filter"><option value="none">Original</option><option value="warm">Warm</option><option value="mono">Monochrome</option><option value="vivid">Vivid</option></select></div>
        <div className="setting-field full"><label htmlFor="media-overlay-text">Text overlay · optional</label><input id="media-overlay-text" className="field" value={overlayText} onChange={(event) => setOverlayText(event.target.value)} maxLength={100} placeholder="Add a short line to the media" data-testid="input-media-overlay-text" /></div>
      </div>
      {error && <div className="form-error" role="alert" data-testid="status-media-editor-error">{error}</div>}
      <div className="settings-actions" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-primary" type="button" onClick={() => void save()} disabled={saving} data-testid="button-save-media-edit">{saving ? "Saving edit…" : "Save edited media"}</button>
        <button className="btn btn-secondary" type="button" onClick={onCancel} data-testid="button-keep-original">Keep original</button>
      </div>
    </section>
  </div>;
}
