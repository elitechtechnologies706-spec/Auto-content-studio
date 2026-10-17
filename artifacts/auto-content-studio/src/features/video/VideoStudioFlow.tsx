import { Check, Film, Image, Scissors, SlidersHorizontal, Sparkles, Upload } from "lucide-react";
import "./video-studio-flow.css";

const stages = [
  { title: "Import", detail: "Upload or choose media", Icon: Upload },
  { title: "Enhance", detail: "Analyze and create a caption", Icon: Sparkles },
  { title: "Grade", detail: "Apply a visual filter", Icon: SlidersHorizontal },
  { title: "Audio", detail: "Trim or mute source audio", Icon: Film },
  { title: "Resize", detail: "Choose portrait, square, or original", Icon: Image },
  { title: "Export", detail: "Save a private edited copy", Icon: Scissors },
];

export function VideoStudioFlow({
  hasMedia,
  hasDraft,
  hasEditedMedia,
}: {
  hasMedia: boolean;
  hasDraft: boolean;
  hasEditedMedia: boolean;
}) {
  const current = !hasMedia ? 0 : !hasDraft ? 1 : !hasEditedMedia ? 2 : stages.length;
  const completedThrough = hasEditedMedia ? stages.length : hasDraft ? 1 : hasMedia ? 0 : -1;

  return (
    <section className="video-studio-flow" aria-label="Video editing pipeline">
      <div className="video-studio-flow-heading">
        <div>
          <span>VIDEO WORKFLOW</span>
          <h2>Prepare a post-ready video</h2>
        </div>
        <span className="video-studio-flow-status">
          {hasEditedMedia ? "Edited media saved" : hasMedia ? "Media loaded" : "Waiting for media"}
        </span>
      </div>
      <ol className="video-studio-flow-steps">
        {stages.map(({ title, detail, Icon }, index) => {
          const done = index <= completedThrough;
          const active = index === current;
          return (
            <li
              className={`video-studio-step${done ? " is-done" : ""}${active ? " is-current" : ""}`}
              key={title}
              aria-current={active ? "step" : undefined}
            >
              <span className="video-studio-step-icon">
                {done ? <Check size={13} /> : <Icon size={13} />}
              </span>
              <span className="video-studio-step-copy">
                <strong>{title}</strong>
                <small>{detail}</small>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="video-studio-flow-note">
        Use <strong>Edit media</strong> below for trim, crop, filter, text overlay, and source-audio controls. The original file is kept if an edit cannot be saved.
      </p>
    </section>
  );
}
