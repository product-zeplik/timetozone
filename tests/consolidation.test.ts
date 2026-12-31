import { afterEach, describe, expect, it, vi } from "vitest";
import data from "@/data/consolidation.json";
import impressions from "../data/gsc-pair-impressions.json";
import demand from "../data/hub-consolidation-demand.json";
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

/**
 * Owner decision delegated 10 Dec 2026, taken 31 Dec 2026: a consolidated page that has since had any Search Console
 * impression or click leaves the list (scripts/consolidation.ts, data/hub-consolidation-demand.json), so it is
 * self-canonical and back in the sitemaps.
 */
describe("consolidated pages that have since been shown are released (31 Dec 2026)", () => {
  const RELEASED = (data as { released: Record<string, { lead: string; impressions: number; clicks: number }> }).released;
  const SHOWN = (demand as unknown as { shown: Record<string, [number, number]> }).shown;
  /** Impressions + clicks per canonical pair path, an alias counting for the page it resolves to. */
  const since = new Map<string, number>();
  for (const [path, [imp, clicks]] of Object.entries(SHOWN)) {
    const m = /^\/([a-z0-9-]+-to-[a-z0-9-]+)$/.exec(path);
    const p = m ? parsePair(m[1]) : null;
    if (p) since.set(`/${p.slug}`, (since.get(`/${p.slug}`) ?? 0) + imp + clicks);
  }

  it("the export is complete and consistent", () => {
    const d = demand as unknown as { site: string; paths: number; dailyRows: number; checksum: string; totals: { impressions: number; clicks: number } };
    expect(d.site).toBe("timetozone.com");
    expect(Object.keys(SHOWN)).toHaveLength(d.paths);
    expect(d.checksum).toMatch(/^[0-9a-f]{32}$/);
    const sum = Object.values(SHOWN).reduce((a, [i, c]) => [a[0] + i, a[1] + c], [0, 0]);
    expect(sum).toEqual([d.totals.impressions, d.totals.clicks]);
  });

  it("no page with an impression or click in the hub export is on the consolidation list", () => {
    for (const path of Object.keys(MAP)) expect(since.get(path) ?? 0, path).toBe(0);
  });

  it("every released page was shown, is off the list and is not a never-shown sitemap exclusion", () => {
    expect(Object.keys(RELEASED).length).toBeGreaterThan(0);
    for (const [path, r] of Object.entries(RELEASED)) {
      expect(since.get(path) ?? 0, path).toBeGreaterThan(0);
      expect(r.impressions + r.clicks, path).toBe(since.get(path));
      expect(MAP[path], path).toBeUndefined();
      expect(consolidatedLead(path), path).toBeNull();
      expect(isConsolidated(path.slice(1)), path).toBe(false);
      expect(isNeverShown(path), path).toBe(false);
      expect(indexedPairs().has(path.slice(1)), path).toBe(true);
    }
  });

  it("every released page is self-canonical, index, follow and in the pair sitemap", async () => {
    const { meta, sitemap } = await production();
    const rows = new Set(sitemap.sitemapEntries(1).map((e) => new URL(e.url).pathname));
    for (const path of Object.keys(RELEASED)) {
      const m = meta.pageMeta({ title: "t", description: "d", path, canonicalPath: consolidatedLead(path) ?? undefined });
      expect(m.alternates?.canonical, path).toBe(`https://timetozone.com${path}`);
      expect(m.robots, path).toMatchObject({ index: true, follow: true });
      expect(rows.has(path), path).toBe(true);
    }
  });
});
