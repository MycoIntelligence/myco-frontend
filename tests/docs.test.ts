import { describe, expect, it } from "vitest";
import {
  DOC_CATEGORIES,
  DOC_PAGES,
  extractToc,
  getDocNeighbors,
  getDocPage,
  searchDocs,
} from "@/src/marketing/docs/docs-content";

describe("Myco Developer Documentation", () => {
  it("resolves every sidebar category item to a valid doc page", () => {
    for (const category of DOC_CATEGORIES) {
      expect(category.items.length).toBeGreaterThan(0);
      for (const item of category.items) {
        const page = getDocPage(item.slug);
        expect(page, `Missing doc page for ${item.slug}`).toBeDefined();
        expect(page?.title).toBeTruthy();
      }
    }
  });

  it("includes the 9-step First-Time Onboarding Guide", () => {
    const onboarding = getDocPage("getting-started/onboarding");
    expect(onboarding).toBeDefined();
    const stepsBlock = onboarding?.blocks.find((b) => b.type === "steps");
    expect(stepsBlock?.type).toBe("steps");
    if (stepsBlock?.type === "steps") {
      expect(stepsBlock.items).toHaveLength(9);
    }
  });

  it("indexes full-text content including code blocks and env vars in searchDocs", () => {
    const oidcHits = searchDocs("id-token: write");
    expect(oidcHits.length).toBeGreaterThan(0);

    const vaultHits = searchDocs("MYCO_LLM_VAULT_MASTER_KEY");
    expect(vaultHits.length).toBeGreaterThan(0);
    expect(vaultHits.some((h) => h.slug === "getting-started/onboarding" || h.slug === "reference/env-vars")).toBe(true);
  });

  it("extracts headings and computes prev/next neighbors", () => {
    const first = DOC_PAGES[0];
    const toc = extractToc(first);
    expect(toc.length).toBeGreaterThan(0);

    const { prev, next } = getDocNeighbors(first.slug);
    expect(prev).toBeUndefined();
    expect(next).toBeDefined();
  });
});
