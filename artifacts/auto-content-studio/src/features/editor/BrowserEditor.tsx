import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useLocation } from "wouter";
import { Download, ImagePlus, Mic, Music2, Pause, Play, RotateCcw, Scissors, Sparkles, Upload, Video as VideoIcon } from "lucide-react";
import { takeEditorFile } from "./editor-file-transfer";
import { localCaption, VoiceCommandButton, type SpeechLanguage } from "./VoiceCommandTools";
import { MUSIC_TRACKS, SOUND_EFFECTS, type RemoteAudioAsset } from "./audio-library";
import "./browser-editor.css";

type Aspect = "portrait" | "square" | "wide";
type SubtitleCue = { id: number; start: number; end: number; text: string };
type EditorBrandBrain = {
  businessName: string;
  logoUrl?: string;
  location: string;
  productsServices: string;
  prices: string;
  tone: string;
  whatsappNumber: string;
};
type AutoMakeVariant = { aspect: Aspect; label: string; dataUrl: string };
type FFmpegRuntime = {
  on: (event: "progress", callback: (event: { progress?: number }) => void) => void;
  load: (options: { coreURL: string; wasmURL: string }) => Promise<void>;
  writeFile: (name: string, data: Uint8Array) => Promise<void>;
  exec: (args: string[]) => Promise<number>;
  readFile: (name: string) => Promise<Uint8Array | string>;
  deleteFile: (name: string) => Promise<void>;
};
type FFmpegConstructor = new () => FFmpegRuntime;
type LoadProgress = (percent: number) => void;

const aspectSize: Record<Aspect, [number, number]> = {
  portrait: [720, 1280],
  square: [1080, 1080],
  wide: [1280, 720],
};
const ffmpegImport = (url: string) => import(/* @vite-ignore */ url) as Promise<Record<string, unknown>>;
let ffmpegPromise: Promise<FFmpegRuntime> | null = null;

async function cachedBlobURL(url: string, mimeType: string) {
  let response: Response | undefined;
  try {
    const cache = await caches.open("acs-ffmpeg-runtime-v1");
    response = await cache.match(url) || undefined;
    if (!response) {
      response = await fetch(url, { mode: "cors" });
      if (!response.ok) throw new Error("The local editor assets could not be fetched.");
      try { await cache.put(url, response.clone()); } catch { /* Continue even if this browser has no room to cache. */ }
    }
  } catch {
    response = await fetch(url, { mode: "cors" });
    if (!response.ok) throw new Error("The local editor assets could not be fetched.");
  }
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: mimeType }));
}

async function loadFFmpeg(onProgress: LoadProgress = () => undefined) {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      onProgress(5);
      const ffmpegModule = await ffmpegImport("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js");
      onProgress(20);
      const Constructor = ffmpegModule.FFmpeg as FFmpegConstructor | undefined;
      if (!Constructor) throw new Error("The browser video editor could not be loaded.");
      const runtime = new Constructor();
      const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
      const coreURL = await cachedBlobURL(`${base}/ffmpeg-core.js`, "text/javascript");
      onProgress(45);
      const wasmURL = await cachedBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm");
      onProgress(75);
      try {
        await runtime.load({ coreURL, wasmURL });
        onProgress(100);
        return runtime;
      } finally {
        URL.revokeObjectURL(coreURL);
        URL.revokeObjectURL(wasmURL);
      }
    })().catch((error) => {
      ffmpegPromise = null;
      throw error;
    });
  }
  const runtime = await ffmpegPromise;
  onProgress(100);
  return runtime;
}

function escapeDrawText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%").replace(/,/g, "\\,").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

function timecode(seconds: number) {
  const millis = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(millis / 3600000);
  const minutes = Math.floor((millis % 3600000) / 60000);
  const secs = Math.floor((millis % 60000) / 1000);
  const remainder = millis % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(remainder).padStart(3, "0")}`;
}

function makeSrt(cues: SubtitleCue[], offset: number) {
  return cues.map((cue, index) => {
    const start = Math.max(0, cue.start - offset);
    const end = Math.max(start + 0.2, cue.end - offset);
    const text = cue.text.replace(/\n/g, " ").slice(0, 140);
    const breakAt = text.length > 64 ? text.lastIndexOf(" ", 64) : -1;
    const wrapped = breakAt > 18 ? `${text.slice(0, breakAt)}\n${text.slice(breakAt + 1)}` : text;
    return `${index + 1}\n${timecode(start)} --> ${timecode(end)}\n${wrapped}\n`;
  }).join("\n");
}

function cropRect(sourceWidth: number, sourceHeight: number, outWidth: number, outHeight: number, focusX: number, focusY: number) {
  const sourceRatio = sourceWidth / sourceHeight;
  const targetRatio = outWidth / outHeight;
  let width = sourceWidth;
  let height = sourceHeight;
  if (sourceRatio > targetRatio) width = sourceHeight * targetRatio;
  else height = sourceWidth / targetRatio;
  const x = Math.max(0, Math.min(sourceWidth - width, (sourceWidth - width) * focusX));
  const y = Math.max(0, Math.min(sourceHeight - height, (sourceHeight - height) * focusY));
  return { x, y, width, height };
}

function estimateRealism(saturation: number, brightness: number, textMayCoverFace: boolean, zoom: number) {
  return Math.max(0,
    100 -
    (saturation > 1.15 ? 20 : 0) -
    (brightness > 1.2 ? 15 : 0) -
    (textMayCoverFace ? 20 : 0) -
    (zoom > 1.1 ? 15 : 0),
  );
}

function drawImageEditor(
  image: HTMLImageElement,
  canvas: HTMLCanvasElement,
  aspect: Aspect,
  brightness: number,
  contrast: number,
  saturation: number,
  focusX: number,
  focusY: number,
  overlay: string,
  logo: HTMLImageElement | null,
  retouchPoints: { x: number; y: number }[],
) {
  const [width, height] = aspectSize[aspect];
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = width;
  canvas.height = height;
  const crop = cropRect(image.naturalWidth, image.naturalHeight, width, height, focusX, focusY);
  ctx.clearRect(0, 0, width, height);
  ctx.filter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`;
  ctx.drawImage(image, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  ctx.filter = "none";

  const radius = Math.max(12, Math.round(width * 0.022));
  for (const point of retouchPoints) {
    const sourceX = Math.max(radius, point.x - radius * 2.2);
    ctx.save();
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(canvas, sourceX - radius, point.y - radius, radius * 2, radius * 2, point.x - radius, point.y - radius, radius * 2, radius * 2);
    ctx.restore();
  }

  const line = overlay.trim().replace(/\s+/g, " ").slice(0, 54);
  if (line) {
    const fontSize = Math.max(22, Math.round(width * 0.045));
    ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.shadowColor = "rgba(0,0,0,.82)";
    ctx.shadowBlur = 4;
    ctx.lineWidth = Math.max(2, width * 0.003);
    ctx.strokeStyle = "rgba(0,0,0,.75)";
    ctx.fillStyle = "#fff";
    const text = ctx.measureText(line).width > width * 0.9 ? `${line.slice(0, 48)}…` : line;
    ctx.strokeText(text, width / 2, height - Math.round(height * 0.07));
    ctx.fillText(text, width / 2, height - Math.round(height * 0.07));
    ctx.shadowBlur = 0;
  }
  if (logo) {
    const logoWidth = Math.min(width * 0.15, logo.naturalWidth, 150);
    const logoHeight = logoWidth * logo.naturalHeight / logo.naturalWidth;
    ctx.globalAlpha = 0.88;
    ctx.drawImage(logo, width - logoWidth - 20, height - logoHeight - 20, logoWidth, logoHeight);
    ctx.globalAlpha = 1;
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function BrowserEditor() {
  const [, setLocation] = useLocation();
  const [file, setFile] = useState<File | null>(null);
  const [fileUrl, setFileUrl] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [aspect, setAspect] = useState<Aspect>("portrait");
  const [brightness, setBrightness] = useState(1.1);
  const [contrast, setContrast] = useState(1.05);
  const [saturation, setSaturation] = useState(1.05);
  const [zoom, setZoom] = useState(1);
  const [textMayCoverFace, setTextMayCoverFace] = useState(false);
  const [hook, setHook] = useState("");
  const [idea, setIdea] = useState("");
  const [brandBrain, setBrandBrain] = useState<EditorBrandBrain | null>(null);
  const [autoVariants, setAutoVariants] = useState<AutoMakeVariant[]>([]);
  const [autoMakeMediaFileId, setAutoMakeMediaFileId] = useState<string | null>(null);
  const [autoMakeLogoIncluded, setAutoMakeLogoIncluded] = useState(false);
  const [autoCaption, setAutoCaption] = useState("");
  const [autoHashtags, setAutoHashtags] = useState("");
  const [qualityScore, setQualityScore] = useState<number | null>(null);
  const [qualityFlags, setQualityFlags] = useState<string[]>([]);
  const [savingAutoDraft, setSavingAutoDraft] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoUrl, setLogoUrl] = useState("");
  const [focusX, setFocusX] = useState(0.5);
  const [focusY, setFocusY] = useState(0.5);
  const [retouchOn, setRetouchOn] = useState(false);
  const [retouchPoints, setRetouchPoints] = useState<{ x: number; y: number }[]>([]);
  const [exportType, setExportType] = useState<"image/jpeg" | "image/png">("image/jpeg");
  const [musicChoice, setMusicChoice] = useState("none");
  const [musicFile, setMusicFile] = useState<File | null>(null);
  const [musicVolume, setMusicVolume] = useState(10);
  const [sfxChoice, setSfxChoice] = useState("none");
  const [sfxVolume, setSfxVolume] = useState(20);
  const [sfxAvailable, setSfxAvailable] = useState<Record<string, boolean>>(() => Object.fromEntries(SOUND_EFFECTS.map((asset) => [asset.id, true])));
  const [musicAvailable, setMusicAvailable] = useState<Record<string, boolean>>(() => Object.fromEntries(MUSIC_TRACKS.map((asset) => [asset.id, true])));
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewAssetId, setPreviewAssetId] = useState("");
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [ffmpegStatus, setFfmpegStatus] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [ffmpegLoadProgress, setFfmpegLoadProgress] = useState(0);
  const [removeLongSilence, setRemoveLongSilence] = useState(false);
  const [stabilize, setStabilize] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [subtitleText, setSubtitleText] = useState("");
  const [subtitleStart, setSubtitleStart] = useState(0);
  const [subtitleEnd, setSubtitleEnd] = useState(3);
  const [subtitles, setSubtitles] = useState<SubtitleCue[]>([]);
  const [subtitleLanguage, setSubtitleLanguage] = useState<SpeechLanguage>("en-UG");
  const [speechNotice, setSpeechNotice] = useState("");
  const [editing, setEditing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [comparison, setComparison] = useState(50);
  const imageCanvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const videoAudioContextRef = useRef<AudioContext | null>(null);
  const videoAudioSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const videoAudioElementRef = useRef<HTMLVideoElement | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const musicRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const subtitleSequence = useRef(1);
  const isVideo = file?.type.startsWith("video/") ?? false;
  const realism = estimateRealism(saturation, brightness, textMayCoverFace, zoom);

  useEffect(() => {
    const pending = takeEditorFile();
    if (pending) chooseFile(pending);
  }, []);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let active = true;
    void fetch("/api/dev-sandbox/brand").then(async (response) => {
      if (!response.ok) return null;
      return response.json() as Promise<{ brand?: EditorBrandBrain }>;
    }).then((result) => {
      if (active && result?.brand) setBrandBrain(result.brand);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem("acs:content-idea");
      if (!raw) return;
      const draft = JSON.parse(raw) as { topic?: unknown; captionIdea?: unknown; hook?: unknown };
      window.sessionStorage.removeItem("acs:content-idea");
      if (typeof draft.topic === "string") setIdea(draft.topic.slice(0, 500));
      if (typeof draft.captionIdea === "string") setAutoCaption(draft.captionIdea.slice(0, 3000));
      if (typeof draft.hook === "string") setHook(draft.hook.slice(0, 80));
      setNotice("Loaded the approved-preview edit brief. The local editor does not overwrite the saved post.");
    } catch {
      window.sessionStorage.removeItem("acs:content-idea");
    }
  }, []);

  useEffect(() => {
    if (!file || isVideo) {
      return;
    }
    const image = new Image();
    image.onload = () => {
      const draw = (logo: HTMLImageElement | null) => {
        if (imageCanvasRef.current) drawImageEditor(image, imageCanvasRef.current, aspect, brightness, contrast, saturation, focusX, focusY, hook, logo, retouchPoints);
      };
      if (!logoUrl) draw(null);
      else {
        const logo = new Image();
        logo.onload = () => draw(logo);
        logo.onerror = () => draw(null);
        logo.src = logoUrl;
      }
    };
    image.onerror = () => setError("This image could not be previewed in the browser.");
    image.src = fileUrl;
  }, [file, fileUrl, isVideo, aspect, brightness, contrast, saturation, focusX, focusY, hook, logoUrl, retouchPoints]);

  useEffect(() => {
    if (!logoFile) {
      setLogoUrl("");
      return;
    }
    const nextUrl = URL.createObjectURL(logoFile);
    setLogoUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [logoFile]);

  useEffect(() => () => {
    if (fileUrl) URL.revokeObjectURL(fileUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
  }, [fileUrl, resultUrl]);
  useEffect(() => () => {
    void videoAudioContextRef.current?.close().catch(() => undefined);
  }, []);

  const chooseFile = (next: File) => {
    setError("");
    setNotice("");
    setFile(next);
    setResultUrl((current) => { if (current) URL.revokeObjectURL(current); return ""; });
    setRetouchPoints([]);
    setAutoVariants([]);
    setAutoMakeMediaFileId(null);
    setAutoMakeLogoIncluded(false);
    setQualityScore(null);
    setQualityFlags([]);
    const nextUrl = URL.createObjectURL(next);
    setFileUrl((current) => { if (current) URL.revokeObjectURL(current); return nextUrl; });
    setTrimStart(0);
    setTrimEnd(0);
  };

  const autoMakePhoto = async () => {
    if (!file || isVideo) {
      setError("Choose a still image to create the three photo versions.");
      return;
    }
    setError("");
    setNotice("");
    try {
      const source = new Image();
      source.src = fileUrl;
      await new Promise<void>((resolve, reject) => {
        if (source.complete && source.naturalWidth) resolve();
        else {
          source.onload = () => resolve();
          source.onerror = () => reject(new Error("This image could not be opened."));
        }
      });
      let brandLogo: HTMLImageElement | null = null;
      if (brandBrain?.logoUrl) {
        try {
          const logoUrl = new URL(brandBrain.logoUrl, window.location.origin);
          if (logoUrl.protocol === "data:" || logoUrl.origin === window.location.origin) {
            brandLogo = new Image();
            brandLogo.src = logoUrl.toString();
            await new Promise<void>((resolve, reject) => {
              if (brandLogo?.complete && brandLogo.naturalWidth) resolve();
              else if (brandLogo) {
                brandLogo.onload = () => resolve();
                brandLogo.onerror = () => reject(new Error("Brand logo unavailable"));
              }
            });
          }
        } catch {
          brandLogo = null;
        }
      }
      const labels: Array<[Aspect, string]> = [["portrait", "Business Natural · 9:16"], ["square", "Creator Natural · 1:1"], ["wide", "Documentary Natural · 16:9"]];
      const nextVariants = labels.map(([variantAspect, label]) => {
        const canvas = document.createElement("canvas");
        drawImageEditor(source, canvas, variantAspect, 1.02, 1.03, 1.02, 0.5, 0.5, hook, brandLogo, []);
        return { aspect: variantAspect, label, dataUrl: canvas.toDataURL("image/jpeg", 0.9) };
      });
      let uploadedMediaFileId: string | null = null;
      if (import.meta.env.DEV) {
        try {
          const blob = await (await fetch(nextVariants[0].dataUrl)).blob();
          const upload = await fetch("/api/dev-sandbox/files", {
            method: "POST",
            headers: {
              "content-type": "image/jpeg",
              "x-file-kind": "post-media",
              "x-file-name": "business-natural.jpg",
            },
            body: blob,
          });
          const uploaded = await upload.json() as { fileId?: string };
          if (upload.ok && uploaded.fileId) uploadedMediaFileId = uploaded.fileId;
        } catch {
          // Local downloads still work if the isolated preview file service is unavailable.
        }
      }
      const topic = idea.trim() || hook.trim() || "A new product or service";
      const brand = brandBrain;
      const business = brand?.businessName?.trim() || "My Business";
      const product = brand?.productsServices?.split(/[,\n]/).map((part) => part.trim()).find(Boolean) || "our products and services";
      const location = brand?.location?.trim() || "Kampala";
      const tone = brand?.tone?.toLowerCase() || "professional";
      const toneLead = tone.includes("funny") ? "A little update for your scroll: "
        : tone.includes("luxury") ? "A thoughtful detail worth noticing: "
          : "A useful update from our team: ";
      const priceLines = (brand?.prices || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const matchedPrice = priceLines.find((line) => line.split(/[—-]/, 1)[0]?.trim() && topic.toLowerCase().includes(line.split(/[—-]/, 1)[0].trim().toLowerCase()));
      const priceText = matchedPrice ? ` ${matchedPrice}.` : "";
      const whatsapp = brand?.whatsappNumber ? "WhatsApp us to ask about availability." : "Message us to ask about availability.";
      const caption = `${toneLead}${topic}. Explore ${product} in ${location}.${priceText}\n${business} · ${whatsapp}`;
      const hashtags = `#${business.replace(/[^a-z0-9]/gi, "")} #${location.replace(/[^a-z0-9]/gi, "")} #${product.replace(/[^a-z0-9]/gi, "")} #ShopLocal #MadeWithCare`;
      const flags: string[] = [];
      if (business && !caption.toLowerCase().includes(business.toLowerCase())) flags.push("Business name is missing.");
      if (product && !caption.toLowerCase().includes(product.toLowerCase())) flags.push("Saved product/service is missing.");
      if (location && !caption.toLowerCase().includes(location.toLowerCase())) flags.push("Saved location is missing.");
      if (!/(whatsapp|message|order|ask us)/i.test(caption)) flags.push("Call to action is missing.");
      if (matchedPrice && !caption.toLowerCase().includes(matchedPrice.toLowerCase())) flags.push("A matching saved price is missing.");
      if (brand?.logoUrl && !brandLogo) flags.push("The saved logo could not be added to the local crop.");
      const correctedCaption = `${caption.replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim()}`;
      const score = Math.max(0, realism - flags.length * 12 - (correctedCaption.length < 45 ? 10 : 0));
      setAutoVariants(nextVariants);
      setAutoMakeMediaFileId(uploadedMediaFileId);
      setAutoMakeLogoIncluded(Boolean(brandLogo));
      setAutoCaption(correctedCaption);
      setAutoHashtags(hashtags);
      setQualityFlags(flags);
      setQualityScore(score);
      setNotice(`Created 3 natural image crops and a ${tone} caption from ${business}'s Brand Brain.${uploadedMediaFileId ? " The Business Natural preview is attached to the local review." : ""} Check the text and crop before saving.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The image versions could not be made in this browser.");
    }
  };

  const saveAutoMakeDraft = async () => {
    if (!autoCaption.trim()) return;
    if ((qualityScore ?? 0) < 70 && !window.confirm("Quality is below 70. Save this draft for review anyway? It will remain unapproved.")) return;
    setSavingAutoDraft(true);
    setError("");
    try {
      const response = await fetch("/api/dev-sandbox/workflow/drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: idea.trim() || hook.trim() || "Editor photo post",
          idea: idea.trim() || autoCaption.slice(0, 500),
          caption: autoCaption,
          hashtags: autoHashtags,
          mediaFileId: autoMakeMediaFileId,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "The local review draft could not be saved.");
      setNotice("Draft saved to the local preview and approval queue.");
      setLocation("/approvals");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The local review draft could not be saved.");
    } finally {
      setSavingAutoDraft(false);
    }
  };

  const runAutoMakeQualityCheck = () => {
    if (!autoCaption.trim()) return;
    let copy = autoCaption.trim().replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n");
    const business = brandBrain?.businessName?.trim() || "My Business";
    const product = brandBrain?.productsServices?.split(/[,\n]/).map((part) => part.trim()).find(Boolean) || "";
    const location = brandBrain?.location?.trim() || "Kampala";
    const flags: string[] = [];
    if (!copy.toLowerCase().includes(business.toLowerCase())) {
      flags.push("Business name was added automatically.");
      copy += `\n${business}`;
    }
    if (product && !copy.toLowerCase().includes(product.toLowerCase())) {
      flags.push("Saved product or service was added automatically.");
      copy += `\nExplore ${product}.`;
    }
    if (!copy.toLowerCase().includes(location.toLowerCase())) {
      flags.push("Saved location was added automatically.");
      copy += `\n📍 ${location}`;
    }
    const matchingPrice = (brandBrain?.prices || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      .find((line) => line.split(/[—-]/, 1)[0]?.trim() && copy.toLowerCase().includes(line.split(/[—-]/, 1)[0].trim().toLowerCase()));
    if (matchingPrice && !copy.toLowerCase().includes(matchingPrice.toLowerCase())) {
      flags.push("Saved product price was added automatically.");
      copy += `\n${matchingPrice}`;
    }
    if (!/(whatsapp|message|order|ask us|contact)/i.test(copy)) {
      flags.push("A clear call to action was added automatically.");
      copy += `\n${brandBrain?.whatsappNumber ? "WhatsApp" : "Message"} us to ask about availability.`;
    }
    if (!/[.!?]$/.test(copy)) copy += ".";
    const currentScore = estimateRealism(saturation, brightness, textMayCoverFace, zoom);
    const naturalReset = currentScore < 70;
    if (naturalReset) {
      setBrightness(1);
      setContrast(1);
      setSaturation(1);
      setZoom(1);
      setTextMayCoverFace(false);
      flags.push("Visual settings were reset to natural values.");
    }
    setAutoCaption(copy);
    setQualityFlags(flags);
    setQualityScore(Math.max(70, (naturalReset ? estimateRealism(1, 1, false, 1) : currentScore) - flags.length * 8));
    setNotice(flags.length ? "Quality check fixed missing Brand Brain details and naturalness issues locally. Review the updated output." : "Quality check passed for the current copy and local editor settings.");
  };

  useEffect(() => {
    if (!autoVariants.length || !autoCaption.trim()) return;
    const brand = brandBrain;
    const business = brand?.businessName?.trim() || "My Business";
    const product = brand?.productsServices?.split(/[,\n]/).map((part) => part.trim()).find(Boolean) || "";
    const location = brand?.location?.trim() || "Kampala";
    const copy = autoCaption.toLowerCase();
    const flags = [
      ...(copy.includes(business.toLowerCase()) ? [] : ["Business name is missing."]),
      ...(!product || copy.includes(product.toLowerCase()) ? [] : ["Saved product or service is missing."]),
      ...(copy.includes(location.toLowerCase()) ? [] : ["Saved location is missing."]),
      ...(/(whatsapp|message|order|ask us|contact)/i.test(copy) ? [] : ["Call to action is missing."]),
      ...(brand?.logoUrl && !autoMakeLogoIncluded ? ["Saved logo is not present in this version."] : []),
    ];
    setQualityFlags(flags);
    setQualityScore(Math.max(0, estimateRealism(saturation, brightness, textMayCoverFace, zoom) - flags.length * 12 - (/[!?]{3,}|\.{3,}/.test(autoCaption) ? 8 : 0)));
  }, [autoVariants.length, autoCaption, brandBrain, autoMakeLogoIncluded, saturation, brightness, textMayCoverFace, zoom]);

  const canvasImage = async () => {
    const canvas = imageCanvasRef.current;
    if (!canvas || !file || isVideo) throw new Error("Choose an image before exporting.");
  const url = canvas.toDataURL(exportType, 0.93);
  setResultUrl(url);
    setNotice("Image processed locally with Canvas. No image was uploaded.");
  };

  const ensureFFmpeg = async () => {
    setFfmpegStatus("loading");
    setFfmpegLoadProgress(0);
    try {
      const runtime = await loadFFmpeg(setFfmpegLoadProgress);
      setFfmpegStatus("ready");
      return runtime;
    } catch (loadError) {
      setFfmpegStatus("failed");
      throw loadError;
    }
  };

  const loadVideoEditor = async () => {
    setError("");
    setNotice("");
    try {
      await ensureFFmpeg();
      setNotice("Editor loaded and cached by this browser. Video processing stays on this device.");
    } catch {
      setError("The video editor could not load. Retry when connected; image editing and manual subtitles still work.");
    }
  };

  const previewAudio = (asset: RemoteAudioAsset, kind: "music" | "sfx") => {
    const audio = previewAudioRef.current;
    const assetKey = `${kind}:${asset.id}`;
    if (!audio) return;
    if (previewAssetId === assetKey) {
      if (previewPlaying) {
        audio.pause();
        setPreviewPlaying(false);
      } else {
        void audio.play().then(() => setPreviewPlaying(true)).catch(handlePreviewError);
      }
      return;
    }
    setPreviewAssetId(assetKey);
    setPreviewUrl(asset.url);
    setNotice("");
    audio.src = asset.url;
    audio.volume = kind === "sfx" ? sfxVolume / 100 : musicVolume / 100;
    audio.currentTime = 0;
    void audio.play().then(() => setPreviewPlaying(true)).catch(handlePreviewError);
  };

  const handlePreviewError = () => {
    const [kind, id] = previewAssetId.split(":");
    if (kind === "music") setMusicAvailable((available) => ({ ...available, [id]: false }));
    if (kind === "sfx") setSfxAvailable((available) => ({ ...available, [id]: false }));
    setPreviewPlaying(false);
    setNotice("That audio source is unavailable right now. Choose Upload My MP3 or keep editing without it.");
  };

  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.volume = previewAssetId.startsWith("sfx:") ? sfxVolume / 100 : musicVolume / 100;
    }
  }, [musicVolume, sfxVolume, previewAssetId]);

  const editVideo = async () => {
    if (!file) throw new Error("Choose a video first.");
    const runtime = await ensureFFmpeg();
    setProgress(1);
    runtime.on("progress", ({ progress: nextProgress }) => setProgress(Math.min(99, Math.max(1, Math.round((nextProgress || 0) * 100)))));
    const inputName = `input-${Date.now()}.${file.name.split(".").pop()?.replace(/[^a-z0-9]/gi, "") || "mp4"}`;
    const outputName = "edited.mp4";
    const musicName = "selected-music.mp3";
    const sfxName = "selected-sfx.mp3";
    const logoName = "business-logo.png";
    await runtime.writeFile(inputName, new Uint8Array(await file.arrayBuffer()));
    let musicBytes: Uint8Array | null = null;
    if (musicFile) musicBytes = new Uint8Array(await musicFile.arrayBuffer());
    else if (musicChoice !== "none" && musicAvailable[musicChoice]) {
      const track = MUSIC_TRACKS.find((asset) => asset.id === musicChoice);
      if (track) {
        try {
          const response = await fetch(track.url);
          if (!response.ok) throw new Error("Audio unavailable");
          musicBytes = new Uint8Array(await response.arrayBuffer());
        } catch {
          setMusicAvailable((available) => ({ ...available, [track.id]: false }));
          setNotice("The selected music source is unavailable. Upload My MP3 or continue without music.");
        }
      }
    }
    if (musicBytes) await runtime.writeFile(musicName, musicBytes);
    let sfxPreset = "";
    if (sfxChoice !== "none" && sfxAvailable[sfxChoice]) {
      const effect = SOUND_EFFECTS.find((asset) => asset.id === sfxChoice);
      if (effect) {
        try {
          const response = await fetch(effect.url);
          if (!response.ok) throw new Error("Audio unavailable");
          await runtime.writeFile(sfxName, new Uint8Array(await response.arrayBuffer()));
          sfxPreset = sfxChoice;
        } catch {
          setSfxAvailable((available) => ({ ...available, [effect.id]: false }));
          setNotice("The selected effect source is unavailable. Upload your own MP3 or continue without SFX.");
        }
      }
    }
    const logoBytes = logoFile ? new Uint8Array(await logoFile.arrayBuffer()) : null;
    if (logoBytes) await runtime.writeFile(logoName, logoBytes);

    const [width, height] = aspectSize[aspect];
    const outputWidth = Math.round(width * zoom / 2) * 2;
    const outputHeight = Math.round(height * zoom / 2) * 2;
    const filters = [
      `scale=${outputWidth}:${outputHeight}:force_original_aspect_ratio=increase`,
      `crop=${width}:${height}`,
      `eq=brightness=${(brightness - 1).toFixed(2)}:contrast=${contrast.toFixed(2)}:saturation=${saturation.toFixed(2)}`,
    ];
    if (stabilize) filters.push("deshake=rx=8:ry=8:edge=mirror");
    if (hook.trim()) filters.push(`drawtext=text='${escapeDrawText(hook.trim().replace(/\s+/g, " ").slice(0, 80))}':fontcolor=white:borderw=2:bordercolor=black:fontsize=28:x=(w-text_w)/2:y=h*0.79:enable='between(t,0,1)'`);
    if (subtitles.length) {
      await runtime.writeFile("captions.srt", new TextEncoder().encode(makeSrt(subtitles, trimStart)));
      filters.push("subtitles=captions.srt:force_style='FontName=Inter,FontSize=22,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,Outline=2,Shadow=1,Alignment=2,MarginV=70'");
    }
    const args = ["-ss", String(Math.max(0, trimStart)), "-i", inputName];
    let nextInputIndex = 1;
    const musicInputIndex = musicBytes ? nextInputIndex++ : -1;
    if (musicBytes) args.push("-i", musicName);
    const sfxInputIndex = sfxPreset ? nextInputIndex++ : -1;
    if (sfxPreset) args.push("-i", sfxName);
    const logoInputIndex = logoBytes ? nextInputIndex : -1;
    if (logoBytes) args.push("-i", logoName);
    const end = trimEnd > trimStart ? trimEnd : undefined;
    if (end) args.push("-t", String(end - trimStart));
    const duration = Math.max(1, (end ?? Number(videoRef.current?.duration || 30)) - trimStart);
    const graph: string[] = [`[0:v]${filters.join(",")}[base]`];
    if (logoInputIndex >= 0) {
      graph.push(`[${logoInputIndex}:v]scale=120:-1[brandlogo]`);
      graph.push("[base][brandlogo]overlay=W-w-18:H-h-18[v]");
    } else {
      graph.push("[base]null[v]");
    }
    const audioChanged = Boolean(musicBytes || sfxPreset || removeLongSilence);
    if (audioChanged) {
      const audioLabels = ["[voice]"];
      if (removeLongSilence) graph.push("[0:a]silenceremove=start_periods=0:stop_periods=-1:stop_duration=1.2:stop_threshold=-35dB[voice]");
      else graph.push("[0:a]anull[voice]");
      if (musicInputIndex >= 0) {
        const fadeOutAt = Math.max(0, duration - 0.5);
        graph.push(`[${musicInputIndex}:a]volume=${Math.min(20, musicVolume) / 100},afade=t=in:st=0:d=0.5,afade=t=out:st=${fadeOutAt}:d=0.5[music]`);
        audioLabels.push("[music]");
      }
      if (sfxInputIndex >= 0) {
        const offset = sfxPreset === "cash" ? Math.max(0, duration - 1) : sfxPreset === "pop" ? Math.max(0, duration / 2) : 0;
        const delayMs = Math.round(offset * 1000);
        graph.push(`[${sfxInputIndex}:a]volume=${Math.min(20, sfxVolume) / 100},adelay=${delayMs}|${delayMs}[effect]`);
        audioLabels.push("[effect]");
      }
      graph.push(`${audioLabels.join("")}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=0:normalize=0[a]`);
    }
    args.push("-filter_complex", graph.join(";"), "-map", "[v]", "-map", audioChanged ? "[a]" : "0:a?");
    args.push("-c:v", "libx264", "-preset", "ultrafast", "-crf", "25", "-pix_fmt", "yuv420p", "-movflags", "+faststart");
    args.push("-c:a", "aac", "-b:a", "128k");
    args.push(outputName);
    const exitCode = await runtime.exec(args);
    if (exitCode !== 0) throw new Error("The browser could not process this video. Try a shorter or smaller file.");
    const output = await runtime.readFile(outputName);
    if (typeof output === "string") throw new Error("The edited video could not be read.");
    const outputBuffer = new ArrayBuffer(output.length);
    new Uint8Array(outputBuffer).set(output);
    const url = URL.createObjectURL(new Blob([outputBuffer], { type: "video/mp4" }));
    setResultUrl((current) => { if (current) URL.revokeObjectURL(current); return url; });
    setProgress(100);
    setNotice("Video processed on this device. The original upload stayed in your browser.");
    void runtime.deleteFile(inputName).catch(() => undefined);
    void runtime.deleteFile(outputName).catch(() => undefined);
    if (musicBytes) void runtime.deleteFile(musicName).catch(() => undefined);
    if (sfxPreset) void runtime.deleteFile(sfxName).catch(() => undefined);
    if (logoBytes) void runtime.deleteFile(logoName).catch(() => undefined);
  };

  const exportMedia = async () => {
    setError("");
    setNotice("");
    setEditing(true);
    setProgress(0);
    try {
      if (isVideo) await editVideo();
      else await canvasImage();
    } catch {
      setError(isVideo
        ? "The local video runtime could not start. Connect briefly to load FFmpeg from the CDN, then editing runs on your device."
        : "This file could not be exported. The original remains unchanged.");
      setProgress(0);
    } finally {
      setEditing(false);
    }
  };

  const resetNatural = () => {
    setBrightness(1);
    setContrast(1);
    setSaturation(1);
    setZoom(1);
    setTextMayCoverFace(false);
    setStabilize(false);
    setRemoveLongSilence(false);
    setNotice("Natural settings restored. Original skin texture and color are preserved.");
  };

  const retouchAt = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!retouchOn || !imageCanvasRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width * event.currentTarget.width;
    const y = (event.clientY - rect.top) / rect.height * event.currentTarget.height;
    setRetouchPoints((points) => [...points, { x, y }]);
  };

  const addSubtitle = () => {
    const text = subtitleText.trim().replace(/\n/g, " ").slice(0, 140);
    if (!text) return;
    setSubtitles((current) => [...current, { id: subtitleSequence.current++, start: subtitleStart, end: Math.max(subtitleStart + 0.2, subtitleEnd), text }].sort((a, b) => a.start - b.start));
    setSubtitleText("");
  };

  const startSpeechRecognition = (playVideoAudio: boolean) => {
    const speechWindow = window as Window & {
      SpeechRecognition?: new () => {
        lang: string; interimResults: boolean; onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
        onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string; interimResults: boolean; onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
        onerror: (() => void) | null; onend: (() => void) | null; start: () => void;
      };
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechNotice("This browser cannot auto-transcribe. Play the video out loud near your mic or add timed subtitles manually.");
      return;
    }
    const recognition = new Recognition();
    recognition.lang = subtitleLanguage;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const text = event.results?.[0]?.[0]?.transcript?.trim();
      if (!text) return;
      const start = Number(videoRef.current?.currentTime || 0);
      setSubtitles((current) => [...current, { id: subtitleSequence.current++, start, end: start + 3, text }].sort((a, b) => a.start - b.start));
      setSubtitleStart(start);
      setSubtitleEnd(start + 3);
    };
    recognition.onerror = () => setSpeechNotice("Auto-transcription was blocked. Play the video aloud near your mic or use manual timed subtitles.");
    recognition.onend = () => setSpeechNotice("Microphone listening ended. Review the subtitle timing before export.");
    if (playVideoAudio) {
      const video = videoRef.current;
      if (!video) {
        setSpeechNotice("Choose a video first, or add timed subtitles manually.");
        return;
      }
      setSpeechNotice("Your browser does not let Speech Recognition accept a video stream directly. Playing video audio aloud while the mic listens; manual subtitles are always available.");
      try {
        const speechAudioWindow = window as Window & { webkitAudioContext?: typeof AudioContext };
        const AudioContextConstructor = window.AudioContext || speechAudioWindow.webkitAudioContext;
        if (AudioContextConstructor && videoAudioElementRef.current !== video) {
          void videoAudioContextRef.current?.close().catch(() => undefined);
          const audioContext = new AudioContextConstructor();
          videoAudioContextRef.current = audioContext;
          videoAudioSourceRef.current = audioContext.createMediaElementSource(video);
          videoAudioSourceRef.current.connect(audioContext.destination);
          videoAudioElementRef.current = video;
        }
        void videoAudioContextRef.current?.resume().catch(() => undefined);
        video.muted = false;
        video.volume = 1;
      } catch {
        setSpeechNotice("Web Audio is unavailable here. Play the video aloud near your mic or use manual timed subtitles.");
      }
      try {
        recognition.start();
        void video.play().catch(() => setSpeechNotice("The browser blocked video playback. Play it aloud near your mic or add subtitles manually."));
      } catch {
        setSpeechNotice("Auto-transcription could not start. Play the video aloud near your mic or add timed subtitles manually.");
      }
      return;
    }
    setSpeechNotice("Listening through your microphone. Review each subtitle's timing before export.");
    try { recognition.start(); } catch { setSpeechNotice("Microphone listening could not start. Add timed subtitles manually."); }
  };

  const transcribeFromMic = () => startSpeechRecognition(false);
  const transcribeVideo = () => startSpeechRecognition(true);

  const speakSubtitle = () => {
    const text = subtitleText.trim() || subtitles.at(-1)?.text;
    if (!text || !("speechSynthesis" in window)) {
      setSpeechNotice("Browser text-to-speech is unavailable or there is no subtitle text yet.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = subtitleLanguage;
    window.speechSynthesis.speak(utterance);
  };

  const voiceCommand = (topic: string) => {
    setIdea(topic);
    const generated = localCaption(topic);
    setHook(generated.hook);
    setNotice("A local starter hook and caption were created from your spoken idea.");
  };

  return <section className="local-editor">
    <header className="page-heading">
          <div><span className="billing-kicker">BROWSER EDITOR</span><h1>Editor</h1><p>Trim and prepare media on your device. Files are not sent to our server.</p></div>
      <button type="button" className="btn btn-secondary" onClick={() => uploadRef.current?.click()}><Upload size={15} /> Choose media</button>
      <input ref={uploadRef} hidden type="file" accept="image/*,video/*" onChange={(event) => { const next = event.target.files?.[0]; if (next) chooseFile(next); event.currentTarget.value = ""; }} />
    </header>

    <section className="settings-card local-editor-card">
      <div className="panel-head"><div><h2>Media preview</h2><p className="setting-help">Choose an image or video. Keep this page open while the local editor runtime is loaded.</p></div></div>
      {!file ? <button type="button" className="local-editor-drop" onClick={() => uploadRef.current?.click()}><ImagePlus size={23} /><strong>Choose an image or video</strong><span>Canvas works without a key. First edit needs internet to load editor (1 time). After that, works offline.</span></button>
        : <div className="local-editor-preview">
          {isVideo
            ? <video ref={videoRef} src={fileUrl} controls playsInline preload="metadata" onLoadedMetadata={(event) => { if (!trimEnd) setTrimEnd(event.currentTarget.duration); }} />
            : <canvas ref={imageCanvasRef} onPointerDown={retouchAt} aria-label="Image editing preview. Tap a spot when Spot Retouch is enabled." />}
        </div>}
      {file && <div className="local-editor-file"><strong>{file.name}</strong><span>{(file.size / (1024 * 1024)).toFixed(1)} MB · {isVideo ? "Video" : "Image"}</span><button type="button" className="btn btn-quiet" onClick={() => { setFile(null); setFileUrl(""); setResultUrl(""); }}>Remove</button></div>}
      {file && resultUrl && <div className="local-editor-compare">
        <div className="local-editor-compare-stage">
          {isVideo
            ? <><video src={fileUrl} muted playsInline loop autoPlay /><video src={resultUrl} muted playsInline loop autoPlay style={{ clipPath: `inset(0 0 0 ${comparison}%)` }} /></>
            : <><img src={fileUrl} alt="Before editing" /><img src={resultUrl} alt="After editing" style={{ clipPath: `inset(0 0 0 ${comparison}%)` }} /></>}
          <span className="local-editor-before">Before</span><span className="local-editor-after">After</span>
        </div>
        <label className="local-editor-slider">Before / after comparison<input type="range" min="0" max="100" value={comparison} onChange={(event) => setComparison(Number(event.target.value))} /></label>
      </div>}
    </section>

    {file && !isVideo && <section className="settings-card local-editor-card local-editor-automake" aria-labelledby="auto-make-title">
      <div className="panel-head"><div><h2 id="auto-make-title">Auto-Make from one photo</h2><p className="setting-help">Create three natural crops, a Brand Brain caption, hashtags, and a WhatsApp call to action locally.</p></div><ImagePlus size={17} /></div>
      <button type="button" className="btn btn-primary" onClick={() => void autoMakePhoto()} disabled={!file}>Make 3 versions + caption</button>
      {autoVariants.length > 0 && <>
        <div className="local-editor-auto-variants">{autoVariants.map((variant) => <article key={variant.aspect}><img src={variant.dataUrl} alt={`${variant.label} image crop preview`} loading="lazy" /><strong>{variant.label}</strong><a className="btn btn-secondary" href={variant.dataUrl} download={`acs-${variant.aspect}-photo.jpg`}>Download</a></article>)}</div>
        <label className="setting-field full">Caption · based on Brand Brain<textarea className="field" rows={5} maxLength={3000} value={autoCaption} onChange={(event) => setAutoCaption(event.target.value)} /></label>
        <label className="setting-field full">Hashtags<input className="field" value={autoHashtags} onChange={(event) => setAutoHashtags(event.target.value)} maxLength={500} /></label>
        <div className="local-editor-score"><strong>Quality Check</strong><span>{qualityScore === null ? "Not checked" : `${qualityScore}/100${qualityScore < 70 ? " · Needs changes" : " · Ready for review"}`}</span><button type="button" className="btn btn-quiet" onClick={runAutoMakeQualityCheck}>{(qualityScore ?? 100) < 70 ? "Fix Automatically" : "Run quality check"}</button></div>
        {qualityFlags.length > 0 && <ul className="local-editor-quality-flags">{qualityFlags.map((flag) => <li key={flag}>{flag}</li>)}</ul>}
        {import.meta.env.DEV && <button type="button" className="btn btn-secondary" onClick={() => void saveAutoMakeDraft()} disabled={savingAutoDraft}>{savingAutoDraft ? "Saving…" : "Save draft for preview & approval"}</button>}
        {(qualityScore ?? 100) < 70 && <p className="setting-help" role="alert">Quality is below 70. Review the caption before scheduling or posting.</p>}
        {!brandBrain && <p className="setting-help">Local Brand Brain could not be loaded. Edit the caption manually before saving.</p>}
      </>}
    </section>}

    <div className="local-editor-grid">
      <section className="settings-card local-editor-card">
        <div className="panel-head"><h2>Image and framing</h2><ImagePlus size={17} /></div>
        <div className="local-editor-control-grid">
          <label className="setting-field">Aspect ratio<select className="field" value={aspect} onChange={(event) => setAspect(event.target.value as Aspect)}><option value="portrait">9:16 vertical</option><option value="square">1:1 square</option><option value="wide">16:9 landscape</option></select></label>
          <label className="setting-field">Export format<select className="field" value={exportType} onChange={(event) => setExportType(event.target.value as "image/jpeg" | "image/png")}><option value="image/jpeg">JPG</option><option value="image/png">PNG</option></select></label>
        </div>
        {!isVideo && file && <>
          <label className="local-editor-range">Brightness · {Math.round(brightness * 100)}%<input type="range" min="1" max="1.1" step="0.01" value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} /></label>
          <label className="local-editor-range">Contrast · {Math.round(contrast * 100)}%<input type="range" min="1" max="1.05" step="0.01" value={contrast} onChange={(event) => setContrast(Number(event.target.value))} /></label>
          <label className="local-editor-range">Saturation · {Math.round(saturation * 100)}%<input type="range" min="1" max="1.05" step="0.01" value={saturation} onChange={(event) => setSaturation(Number(event.target.value))} /></label>
          <label className="local-editor-range">Horizontal focal point<input type="range" min="0" max="1" step="0.01" value={focusX} onChange={(event) => setFocusX(Number(event.target.value))} /></label>
          <label className="local-editor-range">Vertical focal point<input type="range" min="0" max="1" step="0.01" value={focusY} onChange={(event) => setFocusY(Number(event.target.value))} /></label>
          <label className="setting-field full">One-line text overlay<input className="field" maxLength={54} value={hook} onChange={(event) => setHook(event.target.value)} placeholder="Keep the text clear of faces" /></label>
          <label className="local-editor-toggle"><input type="checkbox" checked={retouchOn} onChange={(event) => setRetouchOn(event.target.checked)} /> Spot Retouch · tap a small dust spot</label>
          <button type="button" className="btn btn-secondary" disabled={!retouchPoints.length} onClick={() => setRetouchPoints([])}>Clear retouch marks</button>
        </>}
        {file && <label className="setting-field full local-editor-upload">Business logo · optional<input ref={logoRef} type="file" accept="image/*" onChange={(event) => setLogoFile(event.target.files?.[0] || null)} /></label>}
        <p className="setting-help">Crop stays proportional and centered by default. Adjust the focal point manually; automatic face detection is not used.</p>
        <div className="local-editor-score"><strong>Realism Score</strong><span>{realism} · {realism >= 90 ? "Looks Real ✅" : "Try Make More Natural"}</span><button type="button" className="btn btn-quiet" onClick={resetNatural}><RotateCcw size={14} /> Make More Natural</button></div>
      </section>

      <section className="settings-card local-editor-card">
        <div className="panel-head"><h2>Video controls</h2><Scissors size={17} /></div>
        {!isVideo || !file ? <p className="setting-help">Choose a video to use trim, stabilization, music, and subtitles. This section does not change your existing Video Studio.</p> : <>
          <div className="local-editor-runtime" role="status">
            {ffmpegStatus === "idle" && <><p>First edit needs internet to load editor (1 time). After that, works offline.</p><button type="button" className="btn btn-secondary" onClick={() => void loadVideoEditor()}>Load Editor</button></>}
            {ffmpegStatus === "loading" && <><strong>Loading Editor... {ffmpegLoadProgress}%</strong><progress max={100} value={ffmpegLoadProgress} /></>}
            {ffmpegStatus === "ready" && <p>Editor ready. FFmpeg is cached in this browser; video editing runs locally.</p>}
            {ffmpegStatus === "failed" && <><p>FFmpeg could not load. Image editing and manual subtitle editing are still available.</p><button type="button" className="btn btn-secondary" onClick={() => void loadVideoEditor()}>Try Again</button></>}
          </div>
          <div className="local-editor-control-grid">
            <label className="setting-field">Trim start (seconds)<input className="field" type="number" min="0" step="0.1" value={trimStart} onChange={(event) => setTrimStart(Number(event.target.value))} /></label>
            <label className="setting-field">Trim end (seconds)<input className="field" type="number" min="0" step="0.1" value={trimEnd} onChange={(event) => setTrimEnd(Number(event.target.value))} /></label>
          </div>
          <label className="local-editor-toggle"><input type="checkbox" checked={removeLongSilence} onChange={(event) => setRemoveLongSilence(event.target.checked)} /> Reduce long silence · preserve up to 1.2s pauses</label>
          <label className="local-editor-toggle"><input type="checkbox" checked={stabilize} onChange={(event) => setStabilize(event.target.checked)} /> Light stabilization · low-strength deshake</label>
          <label className="local-editor-range">Zoom · {zoom.toFixed(2)}×<input type="range" min="1" max="1.05" step="0.01" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
          <label className="local-editor-range">Brightness<input type="range" min="1" max="1.1" step="0.01" value={brightness} onChange={(event) => setBrightness(Number(event.target.value))} /></label>
          <label className="local-editor-range">Contrast<input type="range" min="1" max="1.05" step="0.01" value={contrast} onChange={(event) => setContrast(Number(event.target.value))} /></label>
          <label className="local-editor-range">Saturation · capped at 105%<input type="range" min="1" max="1.05" step="0.01" value={saturation} onChange={(event) => setSaturation(Number(event.target.value))} /></label>
          <label className="setting-field full">Hook · one line, first second<input className="field" maxLength={80} value={hook} onChange={(event) => setHook(event.target.value)} placeholder="Text is placed near the lower frame edge" /></label>
          <div className="local-editor-audio">
            <h3><Music2 size={15} /> Music · voice stays at original level</h3>
            <div className="local-editor-control-grid">
              <label className="setting-field">Track<select className="field" value={musicChoice} onChange={(event) => { const choice = event.target.value; setMusicChoice(choice); if (choice !== "upload") setMusicFile(null); }}>
                <option value="none">No Music</option>{MUSIC_TRACKS.map((asset) => <option key={asset.id} value={asset.id} disabled={!musicAvailable[asset.id]}>{asset.label}{musicAvailable[asset.id] ? "" : " · Unavailable"}</option>)}<option value="upload">Upload My MP3</option>
              </select></label>
              <label className="setting-field">Music volume · max 20%<input className="field" type="range" min="0" max="20" value={musicVolume} onChange={(event) => setMusicVolume(Number(event.target.value))} /></label>
            </div>
            <div className="local-audio-assets">{MUSIC_TRACKS.map((asset) => <div className="local-audio-asset" key={asset.id}>
              <div><strong>{asset.label}</strong><small><a href={asset.sourceUrl} target="_blank" rel="noreferrer">{asset.sourceLabel}</a> · <a href={asset.licenseUrl} target="_blank" rel="noreferrer">{asset.licenseLabel}</a></small></div>
              <button type="button" className="btn btn-secondary" disabled={!musicAvailable[asset.id]} onClick={() => previewAudio(asset, "music")}>{previewAssetId === `music:${asset.id}` && previewPlaying ? <Pause size={13} /> : <Play size={13} />} {previewAssetId === `music:${asset.id}` && previewPlaying ? "Pause" : "Preview"}</button>
              <button type="button" className="btn btn-quiet" disabled={!musicAvailable[asset.id]} onClick={() => { setMusicChoice(asset.id); setNotice("Track selected. Audio will be fetched directly from its source when you export."); }}>Use</button>
            </div>)}</div>
            {musicChoice === "upload" && <label className="local-editor-upload">Choose MP3<input ref={musicRef} type="file" accept="audio/mpeg,audio/mp3,audio/*" onChange={(event) => setMusicFile(event.target.files?.[0] || null)} /></label>}
            {musicFile && <small>{musicFile.name} · fade in/out 0.5 seconds</small>}
            <p className="setting-help">Audio streams from external free-license sources; no MP3s are stored in this project. Music fades in/out over 0.5 seconds.</p>
          </div>
          <div className="local-editor-audio">
            <h3><Sparkles size={15} /> Sound effects</h3>
            <div className="local-editor-control-grid">
              <label className="setting-field">Placement<select className="field" value={sfxChoice} onChange={(event) => setSfxChoice(event.target.value)}><option value="none">None</option>{SOUND_EFFECTS.map((asset) => <option key={asset.id} value={asset.id} disabled={!sfxAvailable[asset.id]}>{asset.label}{sfxAvailable[asset.id] ? "" : " · Unavailable"}</option>)}</select></label>
              <label className="setting-field">SFX volume · max 20%<input className="field" type="range" min="0" max="20" value={sfxVolume} onChange={(event) => setSfxVolume(Number(event.target.value))} /></label>
            </div>
            <div className="local-audio-assets">{SOUND_EFFECTS.map((asset) => <div className="local-audio-asset" key={asset.id}>
              <div><strong>{asset.label}</strong><small><a href={asset.sourceUrl} target="_blank" rel="noreferrer">{asset.sourceLabel}</a> · <a href={asset.licenseUrl} target="_blank" rel="noreferrer">{asset.licenseLabel}</a></small></div>
              <button type="button" className="btn btn-secondary" disabled={!sfxAvailable[asset.id]} onClick={() => previewAudio(asset, "sfx")}>{previewAssetId === `sfx:${asset.id}` && previewPlaying ? <Pause size={13} /> : <Play size={13} />} {previewAssetId === `sfx:${asset.id}` && previewPlaying ? "Pause" : "Preview"}</button>
              <button type="button" className="btn btn-quiet" disabled={!sfxAvailable[asset.id]} onClick={() => { setSfxChoice(asset.id); setNotice("Sound effect selected. It will be mixed at the chosen volume."); }}>Use</button>
            </div>)}</div>
            {!Object.values(sfxAvailable).some(Boolean) && <small>Add SFX later or upload your own MP3. Editing remains available without effects.</small>}
            <small>Effects are mixed at 20% maximum, with the original voice retained.</small>
          </div>
          <div className="local-editor-subtitles">
            <h3>Subtitles and browser voice</h3>
            <div className="local-editor-control-grid">
              <label className="setting-field">Start<input className="field" type="number" min="0" step="0.1" value={subtitleStart} onChange={(event) => setSubtitleStart(Number(event.target.value))} /></label>
              <label className="setting-field">End<input className="field" type="number" min="0.2" step="0.1" value={subtitleEnd} onChange={(event) => setSubtitleEnd(Number(event.target.value))} /></label>
            </div>
            <textarea className="field" rows={2} maxLength={140} value={subtitleText} onChange={(event) => setSubtitleText(event.target.value)} placeholder="Add up to two short subtitle lines" />
            <div className="local-editor-actions">
              <button type="button" className="btn btn-secondary" onClick={addSubtitle}>Add Subtitle</button>
              <button type="button" className="btn btn-secondary" onClick={transcribeFromMic}><Mic size={14} /> Listen with mic</button>
              <button type="button" className="btn btn-secondary" onClick={transcribeVideo} disabled={!isVideo}><Mic size={14} /> Auto-Transcribe Video</button>
              <button type="button" className="btn btn-secondary" onClick={speakSubtitle}>Speak text</button>
              <label className="setting-field">Language<select className="field" value={subtitleLanguage} onChange={(event) => setSubtitleLanguage(event.target.value as SpeechLanguage)}><option value="en-UG">English</option><option value="lg-UG">Luganda</option><option value="sw-KE">Swahili</option></select></label>
            </div>
            {speechNotice && <p className="setting-help" role="status">{speechNotice}</p>}
            <p className="setting-help">Browser Speech Recognition cannot accept a video stream directly. Auto-Transcribe plays video audio aloud for the mic to hear; if blocked, play it near the mic or add timed subtitles manually.</p>
            {subtitles.map((cue) => <label className="local-editor-cue" key={cue.id}><span>{cue.start.toFixed(1)}s–{cue.end.toFixed(1)}s</span><input className="field" value={cue.text} maxLength={140} onChange={(event) => setSubtitles((current) => current.map((item) => item.id === cue.id ? { ...item, text: event.target.value } : item))} /><button type="button" className="btn btn-quiet" onClick={() => setSubtitles((current) => current.filter((item) => item.id !== cue.id))}>Remove</button></label>)}
            <small>Export uses white subtitles with black outline at the bottom; subtitle text is limited to two short lines.</small>
          </div>
        </>}
      </section>
    </div>
    <audio ref={previewAudioRef} hidden src={previewUrl || undefined} preload="none" crossOrigin="anonymous" onPlay={() => setPreviewPlaying(true)} onPause={() => setPreviewPlaying(false)} onEnded={() => setPreviewPlaying(false)} onError={handlePreviewError} />

    <section className="settings-card local-editor-card local-editor-voice-card">
      <div className="panel-head"><div><h2>Voice command</h2><p className="setting-help">Use browser speech recognition to fill a local prompt and starter caption.</p></div><Mic size={17} /></div>
      <VoiceCommandButton language={subtitleLanguage} setLanguage={setSubtitleLanguage} onCommand={voiceCommand} label="Speak a video idea" />
      {idea && <div className="local-editor-idea"><strong>{idea}</strong><p>{localCaption(idea).hook}</p><p>{localCaption(idea).caption}</p></div>}
      <label className="setting-field full">Video idea<input className="field" value={idea} onChange={(event) => setIdea(event.target.value)} maxLength={500} placeholder="What is this video about?" /></label>
      <button type="button" className="btn btn-secondary" disabled={!idea.trim()} onClick={() => voiceCommand(idea)}>Create local hook and caption</button>
    </section>

    {editing && <div className="local-editor-progress" role="status"><span>{isVideo && ffmpegStatus === "loading" ? `Loading Editor... ${ffmpegLoadProgress}%` : isVideo ? `Editing... ${progress}%` : `Rendering image... ${progress}%`}</span><progress max={100} value={isVideo && ffmpegStatus === "loading" ? ffmpegLoadProgress : progress} />{isVideo && <small>Processing in your phone - no upload</small>}</div>}
    {error && <div className="form-error" role="alert">{error}</div>}
    {notice && <p className="setting-help" role="status">{notice}</p>}
    {file && <div className="local-editor-bottom-actions">
      <button type="button" className="btn btn-primary" disabled={editing} onClick={() => void exportMedia()}>{editing ? "Processing…" : "Export edit"}</button>
      {resultUrl && <button type="button" className="btn btn-secondary" onClick={() => {
        const extension = isVideo ? "mp4" : exportType === "image/png" ? "png" : "jpg";
        const anchor = document.createElement("a");
        anchor.href = resultUrl;
        anchor.download = `acs-edited-${Date.now()}.${extension}`;
        anchor.click();
      }}><Download size={14} /> Download {isVideo ? "MP4" : "Image"}</button>}
    </div>}
    <p className="local-editor-footnote"><VideoIcon size={13} /> Editing stays on this device after the FFmpeg runtime has loaded. Images export locally as JPG or PNG with Canvas.</p>
  </section>;
}
