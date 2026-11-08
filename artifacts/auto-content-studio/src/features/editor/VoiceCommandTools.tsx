import { useState } from "react";
import { Link } from "wouter";
import { Mic, MicOff, Sparkles } from "lucide-react";

type SpeechAlternative = { transcript?: string };
type SpeechResult = ArrayLike<SpeechAlternative>;
type SpeechEvent = { results?: ArrayLike<SpeechResult> };
type SpeechRecognitionInstance = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

export type SpeechLanguage = "en-UG" | "lg-UG" | "sw-KE";

export function localCaption(topic: string) {
  const cleanTopic = topic.trim().replace(/[.!?]+$/, "");
  return {
    hook: `A closer look at ${cleanTopic} — here’s what makes it worth a pause.`,
    caption: `${cleanTopic} deserves a little more attention. Take a look, save this for later, and tell us what you think.`,
  };
}

export function VoiceCommandButton({
  onCommand,
  language,
  setLanguage,
  label = "Speak your idea",
}: {
  onCommand: (text: string) => void;
  language: SpeechLanguage;
  setLanguage: (language: SpeechLanguage) => void;
  label?: string;
}) {
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState("");
  const [manualText, setManualText] = useState("");

  const transcribe = () => {
    setNotice("");
    const speechWindow = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setNotice("Voice input is not supported here. Type your idea below instead.");
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = language;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) onCommand(transcript);
        else setNotice("No speech was detected. Try again or type your idea.");
      };
      recognition.onerror = () => setNotice("Microphone transcription was unavailable. You can type your idea instead.");
      recognition.onend = () => setListening(false);
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setNotice("Microphone access is unavailable. You can type your idea instead.");
    }
  };

  return <div className="local-voice-input">
    <div className="local-voice-actions">
      <button type="button" className="btn btn-secondary" onClick={transcribe} disabled={listening}>
        {listening ? <MicOff size={15} /> : <Mic size={15} />}
        {listening ? "Listening…" : label}
      </button>
      <label className="local-voice-language">Speech language
        <select className="field" value={language} onChange={(event) => setLanguage(event.target.value as SpeechLanguage)}>
          <option value="en-UG">English</option>
          <option value="lg-UG">Luganda</option>
          <option value="sw-KE">Swahili</option>
        </select>
      </label>
    </div>
    {notice && <p className="setting-help" role="status">{notice}</p>}
    {notice.includes("type your idea") && <div className="local-voice-manual">
      <input className="field" value={manualText} onChange={(event) => setManualText(event.target.value)} maxLength={500} placeholder="Type your video idea" />
      <button type="button" className="btn btn-secondary" disabled={!manualText.trim()} onClick={() => onCommand(manualText.trim())}>Use idea</button>
    </div>}
  </div>;
}

export function HomeVoiceCommandCard() {
  const [language, setLanguage] = useState<SpeechLanguage>("en-UG");
  const [draft, setDraft] = useState<{ topic: string; hook: string; caption: string } | null>(null);
  return <section className="local-voice-card" aria-label="Voice idea tool">
    <div className="local-voice-card-heading"><span className="local-voice-mark"><Mic size={16} /></span><div><strong>Speak an idea</strong><small>Voice input and a starter caption run in your browser.</small></div></div>
    <VoiceCommandButton language={language} setLanguage={setLanguage} onCommand={(topic) => setDraft({ topic, ...localCaption(topic) })} label="Use voice on Home" />
    {draft && <div className="local-voice-result" role="status">
      <strong>{draft.topic}</strong>
      <p>{draft.hook}</p>
      <p>{draft.caption}</p>
      <span><Sparkles size={13} /> Local starter copy — no AI service is called.</span>
      <Link className="btn btn-secondary" href="/create" onClick={() => {
        try {
          window.sessionStorage.setItem("acs:content-idea", JSON.stringify({
            topic: draft.topic,
            hook: draft.hook,
            captionIdea: draft.caption,
          }));
        } catch {
          // The destination still opens; the user can paste the spoken idea manually.
        }
      }}>Open Create Post</Link>
    </div>}
  </section>;
}
