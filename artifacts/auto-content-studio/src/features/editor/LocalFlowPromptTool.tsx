import { useRef, useState } from "react";
import { useLocation } from "wouter";
import { Check, Clipboard, ExternalLink, Upload } from "lucide-react";
import { sendFileToEditor } from "./editor-file-transfer";
import "./local-flow-tool.css";

type Tone = "Cinematic" | "Realistic" | "Product Ad";

function makePrompts(idea: string, selectedTone: Tone) {
  const subject = idea.trim();
  const common = `Create an 8-second vertical 9:16 video about: ${subject}. Keep the scene coherent and readable in a mobile frame.`;
  const cinematic = `${common} Cinematic treatment: slow, deliberate camera push-in with a gentle side-to-side drift, 35mm lens look, soft directional key light with practical ambient fill, layered depth, restrained color grade, clear natural sound design, and a confident documentary mood.`;
  const realistic = `${common} Realistic treatment: natural skin texture and proportions, authentic background details, available light, subtle handheld camera movement, realistic exposure and color, no plastic skin, no artificial glow, no exaggerated effects, and natural location sound.`;
  const product = `${common} Product-ad treatment: show the product clearly in the opening frame, visually communicate the benefit described in the idea, move from a clean detail shot to a useful in-context view, use soft controlled product lighting and a 50mm lens look, keep the background believable, add a short natural sound cue, and end with space for a concise call to action.`;
  const all: { tone: Tone; prompt: string }[] = [
    { tone: "Cinematic", prompt: cinematic },
    { tone: "Realistic", prompt: realistic },
    { tone: "Product Ad", prompt: product },
  ];
  return selectedTone === "Cinematic" ? [all[0], all[1], all[2]]
    : selectedTone === "Realistic" ? [all[1], all[0], all[2]]
      : [all[2], all[1], all[0]];
}

export function LocalFlowPromptTool() {
  const [, setLocation] = useLocation();
  const uploadRef = useRef<HTMLInputElement>(null);
  const [idea, setIdea] = useState("");
  const [tone, setTone] = useState<Tone>("Cinematic");
  const [prompts, setPrompts] = useState<{ tone: Tone; prompt: string }[]>([]);
  const [copied, setCopied] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const createPrompts = () => {
    if (idea.trim().length < 3) {
      setMessage("Enter a little more detail for the video scene.");
      return;
    }
    setMessage("Prompts were created locally. No AI or API was used.");
    setPrompts(makePrompts(idea, tone));
  };

  const copyPrompt = async (prompt: string, index: number) => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(index);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setMessage("Clipboard access is unavailable. Select the prompt text and copy it manually.");
    }
  };

  const uploadToEditor = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) {
      setMessage("Choose a video file to send to the Editor.");
      return;
    }
    sendFileToEditor(file);
    setLocation("/editor");
  };

  return <section className="settings-card local-flow-tool">
    <div className="panel-head"><div><span className="billing-kicker">LOCAL PROMPT BUILDER</span><h2>Prepare a Google Flow prompt</h2></div></div>
    <p className="setting-help">Prompt enhancement uses local templates only. Google Flow is a separate service; sign in there with your own Google account.</p>
    <div className="setting-field full">
      <label htmlFor="local-flow-idea">Describe your video scene</label>
      <textarea id="local-flow-idea" className="field local-flow-prompt" maxLength={1000} value={idea} onChange={(event) => setIdea(event.target.value)} placeholder="A baker glazing fresh cinnamon rolls in a bright neighborhood kitchen…" />
    </div>
    <div className="local-flow-options">
      <label className="setting-field">Tone<select className="field" value={tone} onChange={(event) => setTone(event.target.value as Tone)}><option>Cinematic</option><option>Realistic</option><option>Product Ad</option></select></label>
      <label className="setting-field">Duration<input className="field" readOnly value="8 seconds" /></label>
      <label className="setting-field">Ratio<input className="field" readOnly value="9:16" /></label>
    </div>
    <button type="button" className="btn btn-primary" onClick={createPrompts}>Enhance Prompt</button>
    {message && <p className="setting-help" role="status">{message}</p>}
    {prompts.length > 0 && <div className="local-flow-prompts">
      {prompts.map(({ tone: promptTone, prompt }, index) => <article className="local-flow-card" key={promptTone}>
        <h3>{promptTone}</h3><p>{prompt}</p>
        <div className="local-flow-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void copyPrompt(prompt, index)}>{copied === index ? <Check size={14} /> : <Clipboard size={14} />}{copied === index ? "Copied" : "Copy"}</button>
          <a className="btn btn-secondary" href="https://labs.google/fx/tools/flow" target="_blank" rel="noreferrer">Open in Flow <ExternalLink size={14} /></a>
        </div>
      </article>)}
    </div>}
    <div className="local-flow-instructions">
      <strong>1. Copy prompt · 2. Paste in Flow · 3. Download video · 4. Upload it here for a local realism check.</strong>
      <div className="local-flow-upload">
        <button type="button" className="btn btn-secondary" onClick={() => uploadRef.current?.click()}><Upload size={14} /> Upload Flow Video</button>
        <input ref={uploadRef} hidden type="file" accept="video/*" onChange={(event) => { uploadToEditor(event.target.files?.[0]); event.currentTarget.value = ""; }} />
        <span>Opens in the browser-based Editor; no upload to our server.</span>
      </div>
    </div>
  </section>;
}
