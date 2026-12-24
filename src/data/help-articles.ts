/** Help copy for Contact support. Portion sizes and daily limits match the app. */

export type HelpTopic = "Logging" | "Limits" | "Account" | "Billing";

export interface HelpFood {
  name: string;
  label: string;
  amount: string;
  estimate: string;
}

export type HelpBlock =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] }
  | { kind: "foods"; title: string; items: HelpFood[] }
  | { kind: "stats"; title: string; items: { value: string; label: string }[]; footnote?: string }
  | { kind: "tip"; text: string };

export interface HelpArticle {
  id: string;
  title: string;
  summary: string;
  topic: HelpTopic;
  minutes: number;
  blocks: HelpBlock[];
}

export const HELP_TOPIC_LABEL: Record<HelpTopic, string> = {
  Logging: "Logging & Foods",
  Limits: "Limits & Upgrades",
  Account: "Account & Profile",
  Billing: "Payments & Billing",
};

export const HELP_TOPICS: HelpTopic[] = ["Logging", "Limits", "Account", "Billing"];

export const HELP_ARTICLES: HelpArticle[] = [
  {
    id: "portions",
    title: "How portions and katoris are counted",
    summary: "A katori is about 150 g; calories depend on the food, not the bowl.",
    topic: "Logging",
    minutes: 1,
    blocks: [
      {
        kind: "foods",
        title: "One katori · about 150 g",
        items: [
          { name: "rice", label: "Rice", amount: "150 g", estimate: "195 kcal" },
          { name: "dal", label: "Dal", amount: "150 g", estimate: "138 kcal" },
          { name: "sabzi", label: "Sabzi", amount: "150 g", estimate: "117 kcal" },
          { name: "curd", label: "Curd", amount: "150 g", estimate: "90 kcal" },
        ],
      },
      { kind: "h", text: "Log the portion" },
      {
        kind: "ol",
        items: [
          "Name the food and amount: “1 katori dal” or “2 roti”.",
          "If the estimate looks off, check the portion size first.",
        ],
      },
      { kind: "tip", text: "Oil adds up quickly: 1 teaspoon is about 45 kcal." },
    ],
  },
  {
    id: "staples",
    title: "Roti, dosa, and idli sizes",
    summary: "These foods use fixed weights. The medium portions are shown below.",
    topic: "Logging",
    minutes: 1,
    blocks: [
      {
        kind: "foods",
        title: "Medium portions",
        items: [
          { name: "roti", label: "Roti", amount: "40 g", estimate: "112 kcal" },
          { name: "dosa", label: "Dosa", amount: "120 g", estimate: "204 kcal" },
          { name: "idli", label: "Idli", amount: "50 g", estimate: "75 kcal" },
        ],
      },
      { kind: "h", text: "Small · medium · large" },
      {
        kind: "ul",
        items: [
          "Roti: 30 · 40 · 50 g",
          "Dosa: 80 · 120 · 180 g",
          "Idli: 35 · 50 · 70 g",
        ],
      },
      {
        kind: "tip",
        text: "Other foods use about 70% of a usual serving for small and 135% for large.",
      },
    ],
  },
  {
    id: "missing",
    title: "What to do if a food is missing",
    summary: "Can’t find it? Send the dish and portion; log the closest match meanwhile.",
    topic: "Logging",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Request it" },
      {
        kind: "ol",
        items: [
          "Tap Contact support and choose Missing food.",
          "Enter the dish name and how you searched for it.",
          "Include the portion, such as “2 katori palak paneer”.",
        ],
      },
      { kind: "tip", text: "While you wait, log the closest match or its main ingredients." },
    ],
  },
  {
    id: "search",
    title: "How a logged line is read",
    summary: "We read the quantity first, then match the remaining words to food.",
    topic: "Logging",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Examples" },
      {
        kind: "ul",
        items: [
          "“2 roti and dal” logs two foods.",
          "“1 katori dal” logs one katori of dal.",
          "“Dal with 2 tsp oil” adds about 90 kcal for the oil.",
        ],
      },
      { kind: "tip", text: "No match? Report the food and include the exact line you typed." },
    ],
  },
  {
    id: "limits",
    title: "When daily free limits reset",
    summary: "Your free counts reset together at midnight UTC · 5:30 am IST.",
    topic: "Limits",
    minutes: 1,
    blocks: [
      {
        kind: "stats",
        title: "Your daily allowance",
        items: [
          { value: "30", label: "chats" },
          { value: "30", label: "voice notes" },
          { value: "15", label: "label photos" },
        ],
        footnote: "Resets at midnight UTC · 5:30 am IST",
      },
      { kind: "tip", text: "Manual meal logging is always free. The chat banner shows time until reset." },
    ],
  },
  {
    id: "counts",
    title: "What the free limits include",
    summary: "Chats, voice notes, and label photos each have a separate daily count.",
    topic: "Limits",
    minutes: 1,
    blocks: [
      {
        kind: "stats",
        title: "Daily free allowance",
        items: [
          { value: "30", label: "chats" },
          { value: "30", label: "voice notes" },
          { value: "15", label: "label photos" },
        ],
        footnote: "Each count is tracked separately.",
      },
      { kind: "h", text: "What uses a count" },
      {
        kind: "ul",
        items: [
          "Each message, recording, or label photo uses one.",
          "Meals you log manually don’t use these counts.",
        ],
      },
      { kind: "tip", text: "All three counts reset at midnight UTC · 5:30 am IST." },
    ],
  },
  {
    id: "reached",
    title: "The chat says today’s limit is used",
    summary: "Your saved food log is safe; only the used-up AI feature is paused.",
    topic: "Limits",
    minutes: 1,
    blocks: [
      { kind: "h", text: "What you can do" },
      {
        kind: "ul",
        items: [
          "Keep logging meals by hand.",
          "Check the chat notice for the reset countdown.",
        ],
      },
      { kind: "tip", text: "Free counts reset at midnight UTC · 5:30 am IST. Pro and Max aren’t available to buy yet." },
    ],
  },
  {
    id: "email",
    title: "The email on this account",
    summary: "Support replies to the sign-in email shown on your account.",
    topic: "Account",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Need to change it?" },
      {
        kind: "ol",
        items: [
          "Open Contact support → Account → Change email.",
          "Add the new address in your note.",
        ],
      },
    ],
  },
  {
    id: "signin",
    title: "Can’t sign in",
    summary: "Open Contact support → Account → Can’t sign in, then send these details.",
    topic: "Account",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Help us troubleshoot" },
      {
        kind: "ul",
        items: [
          "Your account email, if you’re signed out.",
          "Whether you use a code, password, or Google.",
          "The exact error message you see.",
        ],
      },
    ],
  },
  {
    id: "delete",
    title: "Delete your account",
    summary: "Send your request while signed in so support can identify the right account.",
    topic: "Account",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Before you send" },
      {
        kind: "ul",
        items: [
          "Open Contact support → Account → Delete account.",
          "Mention if you also want your food log removed.",
          "Support replies to confirm before anything is deleted.",
        ],
      },
    ],
  },
  {
    id: "pro",
    title: "Pro and Max are not for sale yet",
    summary: "Pro and Max are in preview; you can’t subscribe or be charged yet.",
    topic: "Billing",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Want to ask about plans?" },
      {
        kind: "ol",
        items: [
          "Open Contact support → Billing.",
          "Choose “Ask about Pro” or “I want to pay”.",
          "Send your question or feature request.",
        ],
      },
      { kind: "tip", text: "Plan cards are previews, not checkout." },
    ],
  },
  {
    id: "paying",
    title: "How to ask about paying",
    summary: "Payments aren’t open yet; there’s no order or refund to track.",
    topic: "Billing",
    minutes: 1,
    blocks: [
      { kind: "h", text: "Choose the right topic" },
      {
        kind: "ul",
        items: [
          "“I want to pay” — tell us you’re interested when plans open.",
          "“Ask about Pro” — ask what a plan includes.",
          "“Other” — anything else about billing.",
        ],
      },
      { kind: "tip", text: "A reply goes to the email on your account." },
    ],
  },
];

/** Shown first on the articles page, in this order. */
export const POPULAR_IDS = ["portions", "limits", "missing", "pro"] as const;

export const HELP_SHORTCUTS = [
  { id: "portions", label: "How counts work" },
  { id: "limits", label: "Free limit resets" },
  { id: "missing", label: "Missing food guide" },
] as const;

export function helpArticle(id: string): HelpArticle | undefined {
  return HELP_ARTICLES.find((item) => item.id === id);
}

export function topicCount(topic: HelpTopic): number {
  return HELP_ARTICLES.filter((item) => item.topic === topic).length;
}

export function articlePlain(article: HelpArticle): string {
  return article.blocks
    .map((block) => {
      if (block.kind === "p" || block.kind === "h") return block.text;
      if (block.kind === "tip") return block.text;
      if (block.kind === "foods") {
        return `${block.title} ${block.items.map((item) => `${item.label} ${item.amount} · ${item.estimate}`).join(" ")}`;
      }
      if (block.kind === "stats") {
        return `${block.title} ${block.items.map((item) => `${item.value} ${item.label}`).join(" ")} ${block.footnote ?? ""}`;
      }
      return block.items.join(" ");
    })
    .concat(article.summary)
    .join(" ");
}
