import { afterEach, describe, expect, it, vi } from "vitest";
import data from "@/data/consolidation.json";
import impressions from "../data/gsc-pair-impressions.json";
import { parsePair, pairFromKeys } from "@/engine/entities";
import { indexedPairs, keywordsFor } from "@/seo/gate";
import { consolidatedLead, isConsolidated } from "@/seo/consolidation";
import { isNeverShown } from "@/seo/never-shown";

/** Modules that read SITE_ENV at import, loaded as production. */
async function production() {
  vi.resetModules();
  vi.stubEnv("SITE_ENV", "production");
  vi.stubEnv("SITE_URL", "https://timetozone.com");
  return { meta: await import("@/seo/meta"), sitemap: await import("@/seo/sitemap-data") };
}
afterEach(() => vi.unstubAllEnvs());

/**
 * Owner decision of 29 Nov 2026: never-shown duplicate pair pages carry a canonical to the lead of their clock pair
 * and leave the sitemap; every page Google has shown keeps its own canonical. These pin that set.
 */
const MAP = (data as { map: Record<string, string> }).map;
const clocks = (slug: string) => {
  const at = slug.indexOf("-to-");
  const p = pairFromKeys(slug.slice(1, at), slug.slice(at + 4))!;
  return `${p.from.tz}|${p.from.fixed ?? ""}>${p.to.tz}|${p.to.fixed ?? ""}`;
};

describe("never-shown duplicates (owner decision, 29 Nov 2026)", () => {
  const shown = new Set(
    Object.keys((impressions as { impressions: Record<string, number> }).impressions)
      .map((s) => parsePair(s)?.slug)
      .filter(Boolean)
      .map((s) => `/${s}`)
  );

  it("never consolidates a page Google has shown, and keeps every keyword-map URL", () => {
    for (const path of Object.keys(MAP)) {
      expect(shown.has(path), path).toBe(false);
      expect(keywordsFor(path), path).toHaveLength(0);
    }
  });

  it("every lead is an indexed, self-canonical page on the same two clocks", () => {
    const indexed = indexedPairs();
    for (const [path, lead] of Object.entries(MAP)) {
      expect(indexed.has(path.slice(1)), path).toBe(true);
      expect(indexed.has(lead.slice(1)), lead).toBe(true);
      expect(MAP[lead], lead).toBeUndefined();
      expect(clocks(lead)).toBe(clocks(path));
    }
  });

  it("a consolidated page names its lead as canonical and stays index, follow; others stay self-canonical", async () => {
    const { pageMeta } = (await production()).meta;
    const path = Object.keys(MAP)[0];
    const lead = consolidatedLead(path)!;
    const m = pageMeta({ title: "t", description: "d", path, canonicalPath: lead });
    expect(m.alternates?.canonical).toBe(`https://timetozone.com${lead}`);
    expect(m.robots).toMatchObject({ index: true, follow: true });
    expect(pageMeta({ title: "t", description: "d", path: "/pst-to-est" }).alternates?.canonical).toBe("https://timetozone.com/pst-to-est");
    expect(isConsolidated("pst-to-est")).toBe(false);
  });

  it("the pair sitemap lists every indexed pair except the consolidated ones", async () => {
    const { codeSitemapEntries, sitemapEntries } = (await production()).sitemap;
    const code = codeSitemapEntries(1).map((e) => new URL(e.url).pathname);
    expect(code.length).toBe(indexedPairs().size - Object.keys(MAP).length);
    for (const p of code) expect(MAP[p]).toBeUndefined();
    // The file itself also leaves out the never-shown URLs (owner decision of 30 Dec 2026, src/seo/never-shown.ts).
    const rows = sitemapEntries(1).map((e) => new URL(e.url).pathname);
    expect(rows.length).toBe(code.filter((p) => !isNeverShown(p)).length);
    for (const p of rows) expect(MAP[p]).toBeUndefined();
  });
});
