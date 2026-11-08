export type CompetitorPack = {
  gaps: string[];
  gap_note: string;
  unique_angle: string;
  better_hook: string;
  differentiation: string[];
  repurposed_posts: string[];
  evergreen_score: number;
  evergreen_reason: string;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const asText = (value: unknown) => typeof value === "string" ? value.trim() : "";
const asList = (value: unknown, count: number, fallback: string[]) => {
  const list = Array.isArray(value) ? value.map(asText).filter(Boolean) : [];
  const unique = [...new Set(list)];
  for (const item of fallback) {
    if (unique.length >= count) break;
    if (!unique.includes(item)) unique.push(item);
  }
  return unique.slice(0, count);
};

export function createCompetitorPack(topic: string): CompetitorPack {
  const subject = topic.trim() || "this topic";
  return {
    gaps: [
      "Check whether competitor posts explain the topic in plain language.",
      "Check whether they cite sources for specific claims.",
      "Check whether viewers get a clear next step.",
    ],
    gap_note: "These are research prompts, not claims about a named competitor.",
    unique_angle: `Explain ${subject} from the audience’s most common unanswered question.`,
    better_hook: `Before you decide what to think about ${subject}, check these three details.`,
    differentiation: [
      "Use verified information and link to its source.",
      "Show a practical example rather than making broad claims.",
      "Answer audience questions in a concise, accessible format.",
    ],
    repurposed_posts: [
      `${subject}: beginner overview`,
      `${subject}: one key question answered`,
      `${subject}: common misconception to verify`,
      `${subject}: step-by-step explainer`,
      `${subject}: short story or example`,
      `${subject}: FAQ carousel`,
      `${subject}: recap and next steps`,
    ],
    evergreen_score: 50,
    evergreen_reason: "Baseline estimate; no trend or engagement data is connected.",
  };
}

export function normalizeCompetitorPack(value: unknown, topic: string): CompetitorPack {
  const fallback = createCompetitorPack(topic);
  const root = asRecord(value);
  const score = Number(root.evergreen_score);
  return {
    gaps: asList(root.gaps, 3, fallback.gaps),
    gap_note: asText(root.gap_note) || fallback.gap_note,
    unique_angle: asText(root.unique_angle) || fallback.unique_angle,
    better_hook: asText(root.better_hook) || fallback.better_hook,
    differentiation: asList(root.differentiation, 3, fallback.differentiation),
    repurposed_posts: asList(root.repurposed_posts, 7, fallback.repurposed_posts),
    evergreen_score: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : fallback.evergreen_score,
    evergreen_reason: asText(root.evergreen_reason) || fallback.evergreen_reason,
  };
}
