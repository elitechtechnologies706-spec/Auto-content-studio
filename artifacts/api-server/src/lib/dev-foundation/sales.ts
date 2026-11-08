export type SalesPack = {
  framework: {
    hook: string;
    problem: string;
    agitate: string;
    solution: string;
    proof: string;
    offer: string;
    cta: string;
  };
  soft_sell: string;
  hard_sell: string;
  story_sell: string;
  objections: Array<{ objection: string; response: string }>;
  dm_script: string;
  follow_up: { day1: string; day3: string };
  whatsapp_cta: string;
  offer_placeholder: "[YOUR OFFER]";
  funnel: string[];
  upsell: string;
  cross_sell: string;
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

export function createSalesPack(topic: string): SalesPack {
  const subject = topic.trim() || "this topic";
  return {
    framework: {
      hook: `A clear look at ${subject}.`,
      problem: `Viewers may not yet know which details about ${subject} matter.`,
      agitate: "Without clear information, people may be unsure what to ask next.",
      solution: `Explain the verified details of ${subject} in simple steps.`,
      proof: "Add a real source, testimonial, or demonstration before making a proof claim.",
      offer: "[YOUR OFFER]",
      cta: "Ask a question or request more information.",
    },
    soft_sell: `If ${subject} is relevant to you, explore the details and ask us anything.`,
    hard_sell: `Interested in ${subject}? Review [YOUR OFFER] and contact us to discuss next steps.`,
    story_sell: `Start with the question that led you to ${subject}, share one verified detail, then invite viewers to learn more.`,
    objections: [
      { objection: "I need more information.", response: "Share the verified details and answer one question at a time." },
      { objection: "I am not sure it is right for me.", response: "Explain who it is intended for and who may need another option." },
      { objection: "I want to think about it.", response: "Offer a no-pressure way to follow up when they are ready." },
    ],
    dm_script: `Hi! Thanks for asking about ${subject}. What would you like to know? I can share confirmed details and [YOUR OFFER].`,
    follow_up: {
      day1: `Hi! Following up on your question about ${subject}. Would any additional information help?`,
      day3: `Hello again. If you are still considering ${subject}, I can answer questions or share the verified details.`,
    },
    whatsapp_cta: `Message us on WhatsApp to ask about ${subject}: [YOUR WHATSAPP LINK]`,
    offer_placeholder: "[YOUR OFFER]",
    funnel: ["Awareness: show the topic clearly.", "Interest: explain verified benefits and limitations.", "Consideration: answer questions and objections.", "Action: present [YOUR OFFER] and a clear next step.", "Follow-up: check in respectfully."],
    upsell: "Suggest a higher-tier option only when it matches the customer’s stated needs.",
    cross_sell: "Suggest a complementary product or service only when it is genuinely relevant.",
  };
}

export function normalizeSalesPack(value: unknown, topic: string): SalesPack {
  const fallback = createSalesPack(topic);
  const root = asRecord(value);
  const framework = asRecord(root.framework);
  const followUp = asRecord(root.follow_up);
  const objections = Array.isArray(root.objections) ? root.objections.map(asRecord) : [];
  const normalizedObjections = Array.from({ length: 3 }, (_, index) => ({
    objection: asText(objections[index]?.objection) || fallback.objections[index].objection,
    response: asText(objections[index]?.response) || fallback.objections[index].response,
  }));
  const placeholder = asText(root.offer_placeholder) === "[YOUR OFFER]" ? "[YOUR OFFER]" : "[YOUR OFFER]";
  return {
    framework: {
      hook: asText(framework.hook) || fallback.framework.hook,
      problem: asText(framework.problem) || fallback.framework.problem,
      agitate: asText(framework.agitate) || fallback.framework.agitate,
      solution: asText(framework.solution) || fallback.framework.solution,
      proof: asText(framework.proof) || fallback.framework.proof,
      offer: asText(framework.offer) || placeholder,
      cta: asText(framework.cta) || fallback.framework.cta,
    },
    soft_sell: asText(root.soft_sell) || fallback.soft_sell,
    hard_sell: asText(root.hard_sell) || fallback.hard_sell,
    story_sell: asText(root.story_sell) || fallback.story_sell,
    objections: normalizedObjections,
    dm_script: asText(root.dm_script) || fallback.dm_script,
    follow_up: {
      day1: asText(followUp.day1) || fallback.follow_up.day1,
      day3: asText(followUp.day3) || fallback.follow_up.day3,
    },
    whatsapp_cta: asText(root.whatsapp_cta) || fallback.whatsapp_cta,
    offer_placeholder: placeholder,
    funnel: asList(root.funnel, 5, fallback.funnel),
    upsell: asText(root.upsell) || fallback.upsell,
    cross_sell: asText(root.cross_sell) || fallback.cross_sell,
  };
}
