export type DocCalloutVariant = "note" | "tip" | "warning" | "info";

export type DocStepItem = {
  title: string;
  description: string;
  code?: {
    language: string;
    filename?: string;
    content: string;
  };
  expectedResult?: string;
  commonError?: string;
};

export type DocTabItem = {
  label: string;
  description?: string;
  code?: {
    language: string;
    filename?: string;
    content: string;
  };
  bullets?: string[];
};

export type DocBlock =
  | { type: "paragraph"; text: string }
  | { type: "heading"; id: string; level: 2 | 3; text: string }
  | { type: "callout"; variant: DocCalloutVariant; title: string; text: string }
  | { type: "code"; language: string; filename?: string; code: string }
  | { type: "list"; ordered?: boolean; items: string[] }
  | { type: "steps"; items: DocStepItem[] }
  | { type: "tabs"; items: DocTabItem[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | {
      type: "video";
      title: string;
      description: string;
      durationLabel?: string;
      chapters?: Array<{ time: string; title: string }>;
      keySteps?: string[];
    }
  | {
      type: "screenshot";
      src: string;
      alt: string;
      caption: string;
    }
  | {
      type: "cards";
      items: Array<{ title: string; description: string; href: string; badge?: string }>;
    };

export type DocPage = {
  slug: string; // e.g. "getting-started/introduction"
  category: string;
  title: string;
  description: string;
  eyebrow?: string;
  readTime?: string;
  blocks: DocBlock[];
};

export type DocCategory = {
  id: string;
  title: string;
  description: string;
  items: Array<{
    slug: string;
    title: string;
    badge?: string;
  }>;
};

export type DocSearchHit = {
  slug: string;
  category: string;
  title: string;
  description: string;
  snippet: string;
};
