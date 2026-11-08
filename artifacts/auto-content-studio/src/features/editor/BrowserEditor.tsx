import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useLocation } from "wouter";
import { Download, ImagePlus, Mic, Music2, RotateCcw, Scissors, Sparkles, Upload, Video as VideoIcon } from "lucide-react";
import { takeEditorFile } from "./editor-file-transfer";
import { localCaption, VoiceCommandButton, type SpeechLanguage } from "./VoiceCommandTools";
import "./browser-editor.css";

type Aspect = "portrait" | "square" | "wide";
type SubtitleCue = { id: number; start: number; end: number; text: string };
type FFmpegRuntime = {
  on: (event: "progress", callback: (event: { progress?: number }) => void) => void;
  load: (options: { coreURL: string; wasmURL: string }) => Promise<void>;
  writeFile: (name: string, data: Uint8Array) => Promise<void>;
  exec: (args: string[]) => Promise<number>;
  readFile: (name: string) => Promise<Uint8Array | string>;
  deleteFile: (name: string) => Promise<void>;
};
type FFmpegConstructor = new () => FFmpegRuntime;
type ToBlobURL = (url: string, mimeType: string) => Promise<string>;

const aspectSize: Record<Aspect, [number, number]> = {
  portrait: [720, 1280],
  square: [1080, 1080],
  wide: [1280, 720],
};
const ffmpegImport = (url: string) => import(/* @vite-ignore */ url) as Promise<Record<string, unknown>>;
let ffmpegPromise: Promise<FFmpegRuntime> | null = null;

async function loadFFmpeg() {
  if (!ffmpegPromise) {
    ffmpegPromise = (async () => {
      const [ffmpegModule, utilModule] = await Promise.all([
        ffmpegImport("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm/index.js"),
        ffmpegImport("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.2/dist/esm/index.js"),
      ]);
      const Constructor = ffmpegModule.FFmpeg as FFmpegConstructor | undefined;
      const toBlobURL = utilModule.toBlobURL as ToBlobURL | undefined;
      if (!Constructor || !toBlobURL) throw new Error("The browser video editor could not be loaded.");
      const runtime = new Constructor();
      const base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${base}/ffmpeg-core.js`, "text/javascript"),
        toBlobURL(`${base}/ffmpeg-core.wasm`, "application/wasm"),
      ]);
      await runtime.load({ coreURL, wasmURL });
      return runtime;
    })().catch((error) => {
      ffmpegPromise = null;
      throw error;
    });
  }
  return ffmpegPromise;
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
  const [sfxAvailable, setSfxAvailable] = useState<Record<string, boolean>>({});
  const [musicAvailable, setMusicAvailable] = useState<Record<string, boolean>>({});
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
  const uploadRef = useRef<HTMLInputElement>(null);
  const musicRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const subtitleSequence = useRef(1);
  const isVideo = file?.type.startsWith("video/") ?? false;
  const realism = estimateRealism(saturation, brightness, textMayCoverFace, zoom);

  useEffect(() => {
    const pending = takeEditorFile();
    if (pending) chooseFile(pending);
    void Promise.all([
      fetch("/music/inspiring.mp3", { method: "HEAD" }).then((response) => response.headers.get("content-type")?.startsWith("audio/") === true).catch(() => false),
      fetch("/music/afrobeat.mp3", { method: "HEAD" }).then((response) => response.headers.get("content-type")?.startsWith("audio/") === true).catch(() => false),
      fetch("/music/calm.mp3", { method: "HEAD" }).then((response) => response.headers.get("content-type")?.startsWith("audio/") === true).catch(() => false),
      fetch("/sfx/whoosh.mp3", { method: "HEAD" }).then((response) => response.headers.get("content-type")?.startsWith("audio/") === true).catch(() => false),
      fetch("/sfx/pop.mp3", { method: "HEAD" }).then((response) => response.headers.get("content-type")?.startsWith("audio/") === true).catch(() => false),
      fetch("/sfx/cash.mp3", { method: "HEAD" }).then((response) => response.headers.get("content-type")?.startsWith("audio/") === true).catch(() => false),
    ]).then(([inspiring, afrobeat, calm, whoosh, pop, cash]) => {
      setMusicAvailable({ inspiring, afrobeat, calm });
      setSfxAvailable({ whoosh, pop, cash });
    });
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

  const chooseFile = (next: File) => {
    setError("");
    setNotice("");
    setFile(next);
    setResultUrl((current) => { if (current) URL.revokeObjectURL(current); return ""; });
    setRetouchPoints([]);
    const nextUrl = URL.createObjectURL(next);
    setFileUrl((current) => { if (current) URL.revokeObjectURL(current); return nextUrl; });
    setTrimStart(0);
    setTrimEnd(0);
  };

  const canvasImage = async () => {
    const canvas = imageCanvasRef.current;
    if (!canvas || !file || isVideo) throw new Error("Choose an image before exporting.");
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Canvas export failed.")), exportType, 0.93));
    const url = URL.createObjectURL(blob);
    setResultUrl((current) => { if (current) URL.revokeObjectURL(current); return url; });
    setNotice("Image processed locally with Canvas. No image was uploaded.");
  };

  const editVideo = async () => {
    if (!file) throw new Error("Choose a video first.");
    setProgress(1);
    const runtime = await loadFFmpeg();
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
      const response = await fetch(`/music/${musicChoice}.mp3`);
      if (response.ok) musicBytes = new Uint8Array(await response.arrayBuffer());
    }
    if (musicBytes) await runtime.writeFile(musicName, musicBytes);
    let sfxPreset = "";
    if (sfxChoice !== "none" && sfxAvailable[sfxChoice]) {
      const response = await fetch(`/sfx/${sfxChoice}.mp3`);
      if (response.ok) {
        await runtime.writeFile(sfxName, new Uint8Array(await response.arrayBuffer()));
        sfxPreset = sfxChoice;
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
        graph.push(`[${sfxInputIndex}:a]volume=0.2,adelay=${delayMs}|${delayMs}[effect]`);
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

  const transcribeFromMic = () => {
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
      setSpeechNotice("Speech recognition is not supported in this browser. Add subtitle text and timing manually.");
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
    };
    recognition.onerror = () => setSpeechNotice("Microphone transcription failed. Enter subtitles manually.");
    recognition.onend = () => setSpeechNotice("Microphone listening ended. Review the subtitle timing before export.");
    setSpeechNotice("Playing the clip and listening through your microphone. This does not analyze the video file directly.");
    void videoRef.current?.play().catch(() => undefined);
    try { recognition.start(); } catch { setSpeechNotice("Microphone transcription could not start. Enter subtitles manually."); }
  };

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
      {!file ? <button type="button" className="local-editor-drop" onClick={() => uploadRef.current?.click()}><ImagePlus size={23} /><strong>Choose an image or video</strong><span>Canvas works without a key. FFmpeg.wasm loads from CDN the first time you edit video.</span></button>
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
              <label className="setting-field">Track<select className="field" value={musicChoice} onChange={(event) => {
                const choice = event.target.value;
                setMusicChoice(choice);
                if (choice !== "none" && !musicAvailable[choice]) setNotice("That track file is not bundled yet. Upload your licensed MP3 to use it.");
              }}><option value="none">No Music</option><option value="inspiring">Inspiring · Business{musicAvailable.inspiring ? "" : " · Add file"}</option><option value="afrobeat">Afrobeat · Creator{musicAvailable.afrobeat ? "" : " · Add file"}</option><option value="calm">Calm · Documentary / Church{musicAvailable.calm ? "" : " · Add file"}</option><option value="upload">Upload My MP3</option></select></label>
              <label className="setting-field">Music volume · max 20%<input className="field" type="range" min="0" max="20" value={musicVolume} onChange={(event) => setMusicVolume(Number(event.target.value))} /></label>
            </div>
            {musicChoice === "upload" && <label className="local-editor-upload">Choose MP3<input ref={musicRef} type="file" accept="audio/mpeg,audio/mp3,audio/*" onChange={(event) => setMusicFile(event.target.files?.[0] || null)} /></label>}
            {musicFile && <small>{musicFile.name} · fade in/out 0.5 seconds</small>}
            <p className="setting-help">Music: Pixabay (credit applies when using Pixabay tracks). Add licensed files under <code>/public/music</code> or upload your own MP3.</p>
          </div>
          <div className="local-editor-audio">
            <h3><Sparkles size={15} /> Sound effects</h3>
            <label className="setting-field">Placement<select className="field" value={sfxChoice} onChange={(event) => setSfxChoice(event.target.value)}><option value="none">None</option><option value="whoosh" disabled={!sfxAvailable.whoosh}>Whoosh at hook</option><option value="pop" disabled={!sfxAvailable.pop}>Pop at CTA</option><option value="cash" disabled={!sfxAvailable.cash}>Cash at sale outro</option></select></label>
            {!Object.values(sfxAvailable).some(Boolean) && <small>Add SFX later · place licensed files in <code>/public/sfx</code>.</small>}
            <small>SFX volume setting: 20% maximum; effects should not overlap speech.</small>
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
              <button type="button" className="btn btn-secondary" onClick={speakSubtitle}>Speak text</button>
              <label className="setting-field">Language<select className="field" value={subtitleLanguage} onChange={(event) => setSubtitleLanguage(event.target.value as SpeechLanguage)}><option value="en-UG">English</option><option value="lg-UG">Luganda</option><option value="sw-KE">Swahili</option></select></label>
            </div>
            {speechNotice && <p className="setting-help" role="status">{speechNotice}</p>}
            <p className="setting-help">Web Speech Recognition listens through your microphone, not directly from the video file. For best results, play the clip aloud or add subtitle text and timing manually.</p>
            {subtitles.map((cue) => <label className="local-editor-cue" key={cue.id}><span>{cue.start.toFixed(1)}s–{cue.end.toFixed(1)}s</span><input className="field" value={cue.text} maxLength={140} onChange={(event) => setSubtitles((current) => current.map((item) => item.id === cue.id ? { ...item, text: event.target.value } : item))} /><button type="button" className="btn btn-quiet" onClick={() => setSubtitles((current) => current.filter((item) => item.id !== cue.id))}>Remove</button></label>)}
            <small>Export uses white subtitles with black outline at the bottom; subtitle text is limited to two short lines.</small>
          </div>
        </>}
      </section>
    </div>

    <section className="settings-card local-editor-card local-editor-voice-card">
      <div className="panel-head"><div><h2>Voice command</h2><p className="setting-help">Use browser speech recognition to fill a local prompt and starter caption.</p></div><Mic size={17} /></div>
      <VoiceCommandButton language={subtitleLanguage} setLanguage={setSubtitleLanguage} onCommand={voiceCommand} label="Speak a video idea" />
      {idea && <div className="local-editor-idea"><strong>{idea}</strong><p>{localCaption(idea).hook}</p><p>{localCaption(idea).caption}</p></div>}
      <label className="setting-field full">Video idea<input className="field" value={idea} onChange={(event) => setIdea(event.target.value)} maxLength={500} placeholder="What is this video about?" /></label>
      <button type="button" className="btn btn-secondary" disabled={!idea.trim()} onClick={() => voiceCommand(idea)}>Create local hook and caption</button>
    </section>

    {editing && <div className="local-editor-progress" role="status"><span>{isVideo ? `Editing... ${progress}%` : `Rendering image... ${progress}%`}</span><progress max={100} value={progress} />{isVideo && <small>Processing in your phone - no upload</small>}</div>}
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
    <p className="local-editor-footnote"><VideoIcon size={13} /> Editing stays on this device after the FFmpeg runtime has loaded. Sharp server export is not configured on the static Netlify app; images use Canvas export.</p>
  </section>;
}
