import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import dates from "../seo/content-dates.json";
import { SCOPED, SUBFAMILIES } from "../scripts/content-dates.mjs";
import { parsePair } from "@/engine/entities";
import { buildPair, hasCountryClocks } from "@/content/pair";
import { contentDate, pairDatePage } from "@/seo/content-dates";

/**
 * GR-36 / manual 11.2 rule 6: lastmod, dateModified and the visible "Updated" line move only with a
 * significant change to a page's main content. On 26 Dec 2026 a per-clock table that 548 pair pages gained,
 * and data corrections that changed a few dozen pages, moved six whole families (6,516 sitemap URLs) to that
 * day. The scoped commits now date only the pages they changed; every other page keeps its family's date.
 */
const NOW = Date.UTC(2026, 11, 26, 12);
const D38 = "d38a897bb828da79de2d5a28dde8cb0fbb277fd5";
const B6A = "b6a11b04ad189154bd5efd2a29bd07911582ed36";
type Scope = { subfamilies?: string[]; pages?: string[] };
const scoped = SCOPED as Record<string, Scope>;

async function productionSitemap() {
  vi.resetModules();
  vi.stubEnv("SITE_ENV", "production");
  vi.stubEnv("SITE_URL", "https://timetozone.com");
  return import("@/seo/sitemap-data");
}
afterEach(() => vi.unstubAllEnvs());

describe("content dates: scoped commits date only the pages they changed", () => {
  it("the json records exactly the sub-families and pages the scoped commits name", () => {
    const pages = new Set(Object.values(scoped).flatMap((s) => s.pages ?? []));
    const subs = new Set(Object.values(scoped).flatMap((s) => s.subfamilies ?? []));
    expect(Object.keys(dates.pages).sort()).toEqual([...pages].sort());
    expect(Object.keys(dates.subfamilies).sort()).toEqual([...subs].sort());
    for (const sub of subs) expect(SUBFAMILIES).toHaveProperty(sub);
    expect(scoped[D38].subfamilies).toEqual(["pair-multizone"]);
    expect(scoped[B6A].pages).toContain("/time-zone/australia");
  });

  it("the families those commits touched keep the dates they had before them", () => {
    const f = dates.families as Record<string, string>;
    expect(f.pair).toBe("2026-11-29");
    expect(f.place).toBe("2026-11-29");
    expect(f["multi-zone"]).toBe("2026-11-22");
    expect(f.zone).toBe("2026-12-13");
    expect(f["dst-country"]).toBe("2026-11-23");
    expect(f["time-zones"]).toBe("2026-12-06");
  });

  it("the script skips a scoped commit for its families, and runs only when invoked", () => {
    const src = readFileSync("scripts/content-dates.mjs", "utf8");
    expect(src).toMatch(/if \(sha in SCOPED\) continue;/);
    expect(src).toMatch(/import\.meta\.url === pathToFileURL\(process\.argv\[1\]\)\.href/);
  });

  it("a page's date is the newest of its family's, its sub-family's and its own", () => {
    expect(contentDate("pair")).toBe("2026-11-29");
    expect(contentDate("pair", { path: "/utc-to-ist" })).toBe("2026-11-29");
    // 29 Dec 2026: /pst-to-est's "PST is used in" sentence lost Vancouver (commit 3bfba32).
    expect(contentDate("pair", { path: "/pst-to-est" })).toBe("2026-12-29");
    expect(contentDate("pair", { path: "/brazil-time-to-gmt", subfamily: "pair-multizone" })).toBe("2026-12-26");
    expect(contentDate("pair", { path: "/pst-to-us-time", subfamily: "pair-multizone" })).toBe("2026-12-29");
    expect(contentDate("multi-zone", { path: "/time-zone/australia" })).toBe("2026-12-26");
    expect(contentDate("multi-zone", { path: "/time-zone/canada" })).toBe("2026-11-22");
    expect(contentDate("place", { path: "/time/brazil/natal" })).toBe("2026-12-26");
    expect(contentDate("place", { path: "/time/brazil/crato" })).toBe("2026-11-29");
    expect(contentDate("zone", { path: "/zones/gst" })).toBe("2026-12-26");
    expect(contentDate("zone", { path: "/zones/jst" })).toBe("2026-12-13");
    expect(contentDate("zone", { path: "/zones/est" })).toBe("2026-12-29");
    // A later family date always wins over an older scoped one.
    expect(contentDate("home", { path: "/time/brazil/natal" })).toBe("2026-12-26");
  });

  it("a pair page is in pair-multizone exactly when it renders the per-clock table", () => {
    for (const slug of ["pst-to-us-time", "canada-time-to-gmt", "australia-time-to-uk-time", "pst-to-est", "est-to-india-time", "pst-to-germany-time"]) {
      const p = parsePair(slug)!;
      const c = buildPair(p, NOW);
      expect(hasCountryClocks(p, NOW), slug).toBe(c.countryClocks.length > 0);
      expect(pairDatePage(c).subfamily ?? null, slug).toBe(c.countryClocks.length ? "pair-multizone" : null);
    }
    expect(hasCountryClocks(parsePair("pst-to-us-time")!, NOW)).toBe(true);
    expect(hasCountryClocks(parsePair("pst-to-est")!, NOW)).toBe(false);
  });

  it("the sitemaps date 2026-12-26 only the multi-offset pair pages and the corrected pages", async () => {
    // Every row the code dates, including the never-shown URLs the sitemap files leave out (owner decision of
    // 30 Dec 2026, src/seo/never-shown.ts): those pages keep their dates, only the files skip them.
    const { codeSitemapEntries: sitemapEntries, SITEMAP_IDS } = await productionSitemap();
    const all = SITEMAP_IDS.flatMap((id) => sitemapEntries(id));
    const newest = all.filter((e) => e.lastModified === "2026-12-26").map((e) => new URL(e.url).pathname);
    const pairs = sitemapEntries(1);
    const named29 = (e: { url: string }) => (dates.pages as Record<string, string>)[new URL(e.url).pathname] === "2026-12-29";
    // The multi-offset pair pages: 2026-12-26, or 2026-12-29 where a 29 Dec correction names them.
    const multi = pairs.filter((e) => e.lastModified === "2026-12-26" || (named29(e) && hasCountryClocks(parsePair(new URL(e.url).pathname.slice(1))!, NOW)));
    // Every one of them renders the per-clock table; every other pair page keeps the family date.
    for (const e of multi) expect(hasCountryClocks(parsePair(new URL(e.url).pathname.slice(1))!, NOW), e.url).toBe(true);
    // The 29 Dec 2026 corrections date the pair pages they name (seo/content-dates-scoped); every other one keeps
    // the family date.
    for (const e of pairs) {
      if (e.lastModified === "2026-12-26") continue;
      const path = new URL(e.url).pathname;
      expect(e.lastModified, e.url).toBe((dates.pages as Record<string, string>)[path] === "2026-12-29" ? "2026-12-29" : "2026-11-29");
    }
    // 548 indexed pair pages carry the table; the never-shown duplicates among them are in no sitemap.
    expect(multi.length).toBeGreaterThan(300);
    expect(multi.length).toBeLessThanOrEqual(548);
    // Outside the pair file, only the listed pages (those still in a sitemap).
    const others = newest.filter((p) => !multi.some((e) => new URL(e.url).pathname === p));
    for (const p of others) expect(dates.pages, p).toHaveProperty(p);
    expect(others).toContain("/time-zone/australia");
    expect(others).toContain("/time/brazil/natal");
    expect(others).not.toContain("/time/brazil/crato");
    expect(newest.length).toBeLessThan(600);
  });

  it("the 29 Dec 2026 corrections date only the pages they name, and no family", async () => {
    // As above: the code's rows, never-shown URLs included.
    const { codeSitemapEntries: sitemapEntries, SITEMAP_IDS } = await productionSitemap();
    const all = SITEMAP_IDS.flatMap((id) => sitemapEntries(id));
    const dated = all.filter((e) => e.lastModified === "2026-12-29").map((e) => new URL(e.url).pathname);
    const named = new Set(Object.values(scoped).flatMap((s) => s.pages ?? []));
    for (const p of dated) expect(named.has(p), p).toBe(true);
    for (const p of ["/zones/et", "/zones/pt", "/time-zone/mexico", "/time/mexico/ciudad-juarez", "/israel-time-to-ist", "/zones/ct"])
      expect(dated, p).toContain(p);
    for (const d of Object.values(dates.families)) expect(d < "2026-12-29").toBe(true);
    expect(dated.length).toBeLessThan(7500);
  });
});
