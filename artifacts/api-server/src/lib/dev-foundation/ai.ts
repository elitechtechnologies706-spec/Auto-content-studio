export type GeneratedContent = {
  caption: string;
  topic: string;
  mode: "placeholder";
};

export function generateContent(topic: string): GeneratedContent {
  return {
    topic,
    caption: `Spotlight: ${topic}. Share what makes it useful, who it helps, and how people can learn more.`,
    mode: "placeholder",
  };
}
