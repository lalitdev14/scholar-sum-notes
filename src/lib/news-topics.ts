/**
 * Topic of the class page's news banner: maps a class's subject / course code to a Google
 * News search query ("Foundations of Finance" → markets and economy news). Pure, so it runs
 * on the client and in tests.
 */

/** A news topic: what the banner says ("Topic: Finance") and what it searches for. */
export type NewsTopic = { label: string; query: string };

/** One headline as the server function returns it (text only, no HTML). */
export type NewsItem = {
  title: string;
  /** http(s) link to the article. */
  link: string;
  /** Publisher name, e.g. "Reuters" (empty when the feed doesn't say). */
  source: string;
  /** ISO date the item was published. */
  publishedAt: string;
};

type TopicRule = NewsTopic & {
  /** Course-code department prefixes (before the "-" / space), upper-case. */
  codes: string[];
  /** Whole words or word starts in the subject name, lower-case. */
  words: string[];
};

const RULES: TopicRule[] = [
  {
    label: "Finance",
    query: "stock market OR finance OR economy",
    codes: ["FINC", "FIN", "ACCT", "ECON", "BUSF"],
    words: [
      "financ",
      "accounting",
      "economic",
      "microeconomic",
      "macroeconomic",
      "econometric",
      "investment",
      "banking",
      "corporate finance",
      "valuation",
      "markets",
    ],
  },
  {
    label: "Technology",
    query: "technology OR artificial intelligence OR software",
    codes: ["CSCI", "CS", "DS", "CSE", "ECE", "INFO", "ITP", "CSUY", "CSGY"],
    words: [
      "computer",
      "algorithm",
      "programming",
      "software",
      "machine learning",
      "artificial intelligence",
      "data science",
      "data structure",
      "database",
      "deep learning",
      "computing",
      "cyber",
      "network",
    ],
  },
  {
    label: "Mathematics",
    query: "mathematics research",
    codes: ["MATH", "MA"],
    words: ["math", "calculus", "algebra", "geometry", "topology"],
  },
  {
    label: "Statistics",
    query: "statistics OR data analysis",
    codes: ["STAT", "STATS"],
    words: ["statistic", "probability"],
  },
  {
    label: "Psychology",
    query: "psychology research",
    codes: ["PSYCH", "PSY", "APSY"],
    words: ["psycholog", "cognitive", "behavior"],
  },
  {
    label: "Biology",
    query: "biology OR genetics research",
    codes: ["BIOL", "BIO"],
    words: ["biolog", "genetic", "molecular", "ecology", "neuroscience"],
  },
  {
    label: "Chemistry",
    query: "chemistry research",
    codes: ["CHEM"],
    words: ["chemi"],
  },
  {
    label: "Physics",
    query: "physics OR space research",
    codes: ["PHYS"],
    words: ["physic", "astronom", "quantum"],
  },
  {
    label: "Health",
    query: "health OR medicine",
    codes: ["MED", "NURS", "GPH", "NUTR"],
    words: ["health", "medic", "nursing", "nutrition", "public health"],
  },
  {
    label: "Marketing",
    query: "marketing OR advertising",
    codes: ["MKTG"],
    words: ["marketing", "advertising", "brand"],
  },
  {
    label: "Business",
    query: "business news",
    codes: ["MGMT", "BUSN", "BSPA", "ENTR"],
    words: ["management", "business", "strategy", "entrepreneur"],
  },
  {
    label: "Politics",
    query: "politics OR policy",
    codes: ["POL", "POLS", "PADM"],
    words: ["politic", "government", "policy", "international relations"],
  },
  {
    label: "Law",
    query: "law OR supreme court",
    codes: ["LAW", "LAWS"],
    words: ["law", "legal"],
  },
  {
    label: "Environment",
    query: "climate OR environment",
    codes: ["ENVST", "ENV"],
    words: ["environment", "climate", "sustainab"],
  },
  {
    label: "History",
    query: "history OR archaeology",
    codes: ["HIST"],
    words: ["history", "histori"],
  },
];

/** The department part of a course code: "CSCI-GA 1170" → "CSCI", "CS-GY 6033" → "CS". */
export function codeDepartment(code: string | null | undefined): string {
  const m = /^\s*([A-Za-z]+)/.exec(code ?? "");
  return m?.[1]?.toUpperCase() ?? "";
}

function hasWord(subject: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z])${escaped}`).test(subject);
}

/** Collapses whitespace and trims a free-text topic to at most 60 characters. */
export function cleanTopicText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 60).trim();
}

/**
 * The news topic for a class, from its course code first (FINC → Finance) and then words in
 * its subject ("Fundamental algorithms" → Technology). Anything else searches for the subject
 * name itself.
 */
export function topicForClass(subject: string | null | undefined, code?: string | null): NewsTopic {
  const dept = codeDepartment(code);
  if (dept) {
    const byCode = RULES.find((r) => r.codes.includes(dept));
    if (byCode) return { label: byCode.label, query: byCode.query };
  }
  const s = (subject ?? "").toLowerCase();
  const byWord = RULES.find((r) => r.words.some((w) => hasWord(s, w)));
  if (byWord) return { label: byWord.label, query: byWord.query };
  const name = cleanTopicText(subject ?? "");
  return name ? { label: name, query: name } : { label: "Education", query: "education" };
}

/**
 * A topic the student typed: a known label ("finance", "Tech") uses that topic's query;
 * anything else searches for the words themselves. Empty text gives null.
 */
export function topicFromText(text: string): NewsTopic | null {
  const t = cleanTopicText(text);
  if (!t) return null;
  const lower = t.toLowerCase();
  const known = RULES.find(
    (r) =>
      r.label.toLowerCase() === lower ||
      (lower.length >= 4 && r.label.toLowerCase().startsWith(lower)),
  );
  if (known) return { label: known.label, query: known.query };
  return { label: t, query: t };
}

/** The labels of the built-in topics (suggestions in the topic editor). */
export const TOPIC_LABELS: string[] = RULES.map((r) => r.label);

/** "now", "15m", "2h", "3d" between a published date and now (future dates read "now"). */
export function relativeAge(publishedAt: string | Date, now: number = Date.now()): string {
  const t = typeof publishedAt === "string" ? Date.parse(publishedAt) : publishedAt.getTime();
  if (!Number.isFinite(t)) return "";
  const mins = Math.floor((now - t) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/** localStorage key of the topic a student picked for a class. */
export const newsTopicKey = (classId: string) => `lectureloop:news-topic:${classId}`;
/** localStorage key set while the news banner is hidden for a class. */
export const newsHiddenKey = (classId: string) => `lectureloop:news-hidden:${classId}`;
