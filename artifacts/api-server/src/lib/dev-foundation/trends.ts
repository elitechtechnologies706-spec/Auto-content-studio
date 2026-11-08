export type FAQ = { question: string; answer: string };
export type AeoPack = {
  direct_answer: string;
  faqs: FAQ[];
  people_also_ask: string[];
  headings: string[];
  bullets: string[];
};
export type SeoPack = {
  title: string;
  meta_description: string;
  primary_keywords: string[];
  long_tail_keywords: string[];
  blog_paragraph: string;
};
export type GeoPack = {
  citable_fact: string;
  expert_quote: string;
};
export type ViralPack = {
  score: number;
  score_reason: string;
  hooks: {
    curiosity: string;
    shock: string;
    story: string;
    question: string;
    controversial_safe: string;
  };
  trending_angles: string[];
  trending_hashtags: string[];
  emotion: string;
  fomo: string;
  best_posting_time: string;
  ctas: string[];
  comment_bait: string;
  share_bait: string;
  trend_data_note: string;
};

export type TrendsPack = { aeo: AeoPack; seo: SeoPack; geo: GeoPack; viral: ViralPack };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asTextList(value: unknown, count: number, fallback: string[]): string[] {
  const items = Array.isArray(value) ? value.map(asText).filter(Boolean) : [];
  const unique = [...new Set(items)];
  for (const item of fallback) {
    if (unique.length >= count) break;
    if (!unique.includes(item)) unique.push(item);
  }
  return unique.slice(0, count);
}

function wordList(value: string): string[] {
  return value.trim().split(/\s+/).filter(Boolean);
}

function fitWords(value: string, count: number, filler: string): string {
  const words = wordList(value);
  const fill = wordList(filler);
  if (words.length > count) return words.slice(0, count).join(" ");
  let index = 0;
  while (words.length < count) {
    words.push(fill[index % fill.length]);
    index += 1;
  }
  return words.join(" ");
}

function fitRange(value: string, min: number, max: number, filler: string): string {
  const words = wordList(value);
  if (words.length > max) return words.slice(0, max).join(" ");
  if (words.length < min) return fitWords(value, min, filler);
  return value.trim();
}

function localContent(topic: string): TrendsPack {
  const subject = topic.trim() || "this topic";
  const longTail = (prefix: string) => `${prefix} ${subject}`;
  return {
    aeo: {
      direct_answer: `This video introduces ${subject} and gives viewers a concise starting point for understanding it. It explains the central idea, highlights what is known, and invites people to explore further details. The topic may help viewers who want a quick overview before deciding which questions to ask or what information to look for next.`,
      faqs: [
        { question: `What is ${subject}?`, answer: `The video topic is ${subject}; add verified details here before publishing.` },
        { question: `Who may be interested in ${subject}?`, answer: `People exploring ${subject} may find this short overview useful.` },
        { question: `Where can viewers learn more about ${subject}?`, answer: `Use a trusted source or contact the business for confirmed information.` },
      ],
      people_also_ask: [
        `What should I know about ${subject}?`,
        `How does ${subject} work?`,
        `Who is ${subject} for?`,
        `What are the main benefits of ${subject}?`,
        `Where can I find reliable information about ${subject}?`,
      ],
      headings: [`What is ${subject}?`, "Key points to understand", "Where to learn more"],
      bullets: [
        `The video introduces ${subject}.`,
        "Confirm important details with a reliable source.",
        "Explain the intended audience clearly.",
        "Answer common questions in plain language.",
        "Add a source before publishing specific claims.",
      ],
    },
    seo: {
      title: `${subject}: a quick guide`,
      meta_description: `A clear introduction to ${subject}, with key questions, practical context, and ideas for learning more.`,
      primary_keywords: [subject, `${subject} guide`, `${subject} overview`, `${subject} tips`, `${subject} explained`],
      long_tail_keywords: [
        longTail("what to know about"),
        longTail("beginner guide to"),
        longTail("how to learn about"),
        longTail("questions to ask about"),
        longTail("simple explanation of"),
      ],
      blog_paragraph: `This short guide introduces ${subject} in clear, accessible language. Start by explaining what the topic means and why a viewer might want to understand it. Keep the description grounded in details that have been checked, and separate confirmed information from assumptions or opinions. A useful explanation can identify the main questions people ask, point out where more context is needed, and direct readers toward reliable sources. If the subject relates to a product or service, describe only its verified features and explain who may find those features relevant. Avoid promises, statistics, prices, or outcomes that have not been confirmed. Use headings to make the page easy to scan, add examples only when they are accurate, and provide a clear next step for readers who want more information. This approach gives people a practical starting point while leaving room for expert review and updated facts as new information becomes available.`,
    },
    geo: {
      citable_fact: `No external fact was supplied for “${subject}.” Add a verifiable fact and source before publishing.`,
      expert_quote: `“A clear explanation of ${subject} starts with verified details and answers the audience’s real questions.” — Suggested expert-style line; not attributed to a person.`,
    },
    viral: {
      score: 50,
      score_reason: "Baseline estimate only; no audience or performance data is connected.",
      hooks: {
        curiosity: `What should viewers notice first about ${subject}?`,
        shock: `A detail about ${subject} may surprise you—here is what to check.`,
        story: `A simple story about ${subject} begins with one useful question.`,
        question: `What do you wish you knew earlier about ${subject}?`,
        controversial_safe: `Is ${subject} more useful than people expect? Consider both sides.`,
      },
      trending_angles: [
        `A quick explainer about ${subject}`,
        `A verified myth-versus-fact check about ${subject}`,
        `A behind-the-scenes look at ${subject}`,
      ],
      trending_hashtags: ["#QuickTips", "#BehindTheScenes", "#LearnSomething"],
      emotion: "Curiosity",
      fomo: `Viewers may miss helpful context about ${subject} if they skip the explanation; avoid implying limited availability.`,
      best_posting_time: "Test 6–8 PM in your audience’s local time, then compare your own analytics.",
      ctas: ["Save this for later.", "Share your question in the comments.", "Follow for more clear explainers."],
      comment_bait: `What is the first question you have about ${subject}?`,
      share_bait: `Share this with someone who wants a clear introduction to ${subject}.`,
      trend_data_note: "These are AI-generated angles, not live trend measurements.",
    },
  };
}

export function createTrendsPack(topic: string): TrendsPack {
  return localContent(topic);
}

export function normalizeTrendsPack(value: unknown, topic: string): TrendsPack {
  const fallback = localContent(topic);
  const root = asRecord(value);
  const aeo = asRecord(root.aeo);
  const seo = asRecord(root.seo);
  const geo = asRecord(root.geo);
  const viral = asRecord(root.viral);
  const hooks = asRecord(viral.hooks);
  const faqs = Array.isArray(aeo.faqs) ? aeo.faqs.map(asRecord) : [];
  const faqFallback = fallback.aeo.faqs;
  const normalizedFaqs = Array.from({ length: 3 }, (_, index) => ({
    question: asText(faqs[index]?.question) || faqFallback[index].question,
    answer: asText(faqs[index]?.answer) || faqFallback[index].answer,
  }));
  const directAnswer = fitRange(
    asText(aeo.direct_answer) || fallback.aeo.direct_answer,
    40,
    60,
    fallback.aeo.direct_answer,
  );
  const blogParagraph = fitWords(
    asText(seo.blog_paragraph) || fallback.seo.blog_paragraph,
    150,
    fallback.seo.blog_paragraph,
  );
  const title = (asText(seo.title) || fallback.seo.title).slice(0, 59);
  const metaDescription = (asText(seo.meta_description) || fallback.seo.meta_description).slice(0, 154);
  const numericScore = Number(viral.score);
  return {
    aeo: {
      direct_answer: directAnswer,
      faqs: normalizedFaqs,
      people_also_ask: asTextList(aeo.people_also_ask, 5, fallback.aeo.people_also_ask),
      headings: asTextList(aeo.headings, 3, fallback.aeo.headings),
      bullets: asTextList(aeo.bullets, 5, fallback.aeo.bullets),
    },
    seo: {
      title,
      meta_description: metaDescription,
      primary_keywords: asTextList(seo.primary_keywords, 5, fallback.seo.primary_keywords),
      long_tail_keywords: asTextList(seo.long_tail_keywords, 5, fallback.seo.long_tail_keywords),
      blog_paragraph: blogParagraph,
    },
    geo: {
      citable_fact: asText(geo.citable_fact) || fallback.geo.citable_fact,
      expert_quote: asText(geo.expert_quote) || fallback.geo.expert_quote,
    },
    viral: {
      score: Number.isFinite(numericScore) ? Math.max(0, Math.min(100, Math.round(numericScore))) : fallback.viral.score,
      score_reason: asText(viral.score_reason) || fallback.viral.score_reason,
      hooks: {
        curiosity: asText(hooks.curiosity) || fallback.viral.hooks.curiosity,
        shock: asText(hooks.shock) || fallback.viral.hooks.shock,
        story: asText(hooks.story) || fallback.viral.hooks.story,
        question: asText(hooks.question) || fallback.viral.hooks.question,
        controversial_safe: asText(hooks.controversial_safe) || fallback.viral.hooks.controversial_safe,
      },
      trending_angles: asTextList(viral.trending_angles, 3, fallback.viral.trending_angles),
      trending_hashtags: asTextList(viral.trending_hashtags, 3, fallback.viral.trending_hashtags),
      emotion: asText(viral.emotion) || fallback.viral.emotion,
      fomo: asText(viral.fomo) || fallback.viral.fomo,
      best_posting_time: asText(viral.best_posting_time) || fallback.viral.best_posting_time,
      ctas: asTextList(viral.ctas, 3, fallback.viral.ctas),
      comment_bait: asText(viral.comment_bait) || fallback.viral.comment_bait,
      share_bait: asText(viral.share_bait) || fallback.viral.share_bait,
      trend_data_note: asText(viral.trend_data_note) || fallback.viral.trend_data_note,
    },
  };
}
