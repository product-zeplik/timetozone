import { afterEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import data from "@/data/sitemap-never-shown.json";
import hub from "../data/hub-sitemap-demand.json";
import tier1 from "@/data/pairs-tier1.json";
import manifest from "../seo/manifest.json";
import allow from "../seo/seo-check.allow.json";
import { ZONES } from "@/data/zones";
import { parsePair } from "@/engine/entities";
import { KEYWORDS } from "@/seo/gate";
import { TOOL_LINKS } from "@/content/nav";
import { HUB_SECTIONS } from "@/seo/hub-sections";
import { isNeverShown } from "@/seo/never-shown";
import { exemptFromNeverShown } from "@/seo/never-shown-exempt";

/**
 * Owner decision of 30 Dec 2026: URLs that never had a Search Console impression, a click, a pageview or a backlink
 * leave the sitemaps and stay 200, index,follow, self-canonical and linked (src/data/sitemap-never-shown.json,
 * written by scripts/sitemap-never-shown.ts from data/hub-sitemap-demand.json).
 */
const LISTED = (data as { paths: string[] }).paths;
const LISTED_SET = new Set(LISTED);
const EXPORT = hub as unknown as {
  readOn: string;
  backlinkedPaths: string[];
  sitemapByFirstSeen: Record<string, string[]>;
  demand: Record<string, [number, number, number]>;
};

async function production() {
  vi.resetModules();
  vi.stubEnv("SITE_ENV", "production");
  vi.stubEnv("SITE_URL", "https://timetozone.com");
  return { sitemap: await import("@/seo/sitemap-data"), meta: await import("@/seo/meta") };
}
afterEach(() => vi.unstubAllEnvs());

const canonical = (path: string) => {
  const m = /^\/([a-z0-9-]+-to-[a-z0-9-]+)(\/[a-z0-9]+)?$/.exec(path);
  const p = m ? parsePair(m[1]) : null;
  return p ? `/${p.slug}${m![2] ?? ""}` : path;
};

describe("never-shown URLs out of the sitemaps (owner decision, 30 Dec 2026)", () => {
  it("the list is sorted, unique, dated and sourced", () => {
    expect(LISTED.length).toBeGreaterThan(0);
    expect([...LISTED].sort()).toEqual(LISTED);
    expect(LISTED_SET.size).toBe(LISTED.length);
    expect((data as { asOf: string }).asOf).toBe(EXPORT.readOn);
    expect((data as { source: { export: string } }).source.export).toBe("data/hub-sitemap-demand.json");
  });

  it("never lists a URL with an impression, a click, a pageview or a backlink, or one seen under 28 days", () => {
    const shown = new Set<string>();
    for (const [path, v] of Object.entries(EXPORT.demand)) {
      if (v[0] + v[1] + v[2] > 0) {
        shown.add(path);
        shown.add(canonical(path));
      }
    }
    const backlinked = new Set(EXPORT.backlinkedPaths.flatMap((p) => [p, canonical(p)]));
    const firstSeen = new Map<string, string>();
    for (const [day, paths] of Object.entries(EXPORT.sitemapByFirstSeen)) for (const p of paths) firstSeen.set(p, day);
    const cutoff = new Date(Date.parse(`${EXPORT.readOn}T00:00:00Z`) - 28 * 86_400_000).toISOString().slice(0, 10);
    for (const path of LISTED) {
      expect(shown.has(path), path).toBe(false);
      expect(backlinked.has(path), path).toBe(false);
      expect(firstSeen.get(path), path).toBeDefined();
      expect(firstSeen.get(path)! <= cutoff, path).toBe(true);
    }
  });

  it("never lists an exempt URL", () => {
    for (const path of LISTED) expect(exemptFromNeverShown(path), path).toBeNull();
    const mustStay = [
      "/",
      ...KEYWORDS.map((k) => k.url),
      ...(tier1 as { url: string; reverse?: string | null }[]).flatMap((p) => [p.url, p.reverse ?? p.url]),
      ...ZONES.map((z) => `/zones/${z.slug}`),
      ...TOOL_LINKS.map((t) => t.href),
      ...(manifest as { features: { path: string }[] }).features.map((f) => f.path),
      "/time-zone-map/usa",
      "/about",
      "/contact",
      "/privacy",
      "/terms",
      "/editorial-policy",
      ...HUB_SECTIONS.flatMap((s) => [s.basePath, `${s.basePath}/any-slug`]),
    ];
    for (const path of mustStay) {
      expect(isNeverShown(path), path).toBe(false);
      expect(exemptFromNeverShown(path), path).not.toBeNull();
    }
  });

  it("every listed URL is a row the code writes, and no sitemap file lists it", async () => {
    const { codeSitemapEntries, sitemapEntries, SITEMAP_IDS } = (await production()).sitemap;
    const code = new Set(SITEMAP_IDS.flatMap((id) => codeSitemapEntries(id)).map((e) => new URL(e.url).pathname || "/"));
    for (const path of LISTED) expect(code.has(path), path).toBe(true);
    let total = 0;
    for (const id of SITEMAP_IDS) {
      const rows = sitemapEntries(id).map((e) => new URL(e.url).pathname || "/");
      expect(rows.length, `sitemap-${id}`).toBeGreaterThan(0);
      for (const p of rows) expect(LISTED_SET.has(p), p).toBe(false);
      expect(rows.length).toBe(codeSitemapEntries(id).length - codeSitemapEntries(id).filter((e) => LISTED_SET.has(new URL(e.url).pathname || "/")).length);
      total += rows.length;
    }
    expect(total).toBe(code.size - LISTED.length);
  });

  it("the sitemap response leaves the listed URLs out", async () => {
    const { sitemapResponse } = (await production()).sitemap;
    for (const id of [1, 4]) {
      const xml = await (await sitemapResponse(id)).text();
      const sample = LISTED.filter((p) => (id === 1 ? /^\/[a-z0-9-]+-to-[a-z0-9-]+$/.test(p) : p.split("/").length === 4)).slice(0, 25);
      expect(sample.length).toBeGreaterThan(0);
      for (const p of sample) expect(xml).not.toContain(`<loc>https://timetozone.com${p}</loc>`);
    }
  });

  it("a listed page stays index, follow and self-canonical: only the sitemap code reads the list", async () => {
    const { pageMeta } = (await production()).meta;
    for (const path of [LISTED.find((p) => p.includes("-to-") && !p.slice(1).includes("/")), LISTED.find((p) => p.startsWith("/time/"))]) {
      expect(path).toBeDefined();
      const m = pageMeta({ title: "t", description: "d", path: path! });
      expect(m.alternates?.canonical).toBe(`https://timetozone.com${path}`);
      expect(m.robots).toMatchObject({ index: true, follow: true });
    }
    // Nothing that renders a page (metadata, robots, canonical, links) may read the list.
    const readers: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx|mjs)$/.test(f) && /from "@\/seo\/never-shown"|sitemap-never-shown\.json/.test(readFileSync(p, "utf8"))) readers.push(p);
      }
    };
    walk("src");
    expect(readers.sort()).toEqual(["src/seo/never-shown.ts", "src/seo/sitemap-data.ts"]);
  });

  it("the pair, hour and place routes give a listed page its own canonical and index, follow", async () => {
    await production();
    const pair = await import("@/app/[pair]/page");
    const place = await import("@/app/time/[...place]/page");
    const slug = LISTED.find((p) => p.includes("-to-") && !p.slice(1).includes("/"))!.slice(1);
    const pm = await pair.generateMetadata({ params: Promise.resolve({ pair: slug }) } as never);
    expect(pm.alternates?.canonical).toBe(`https://timetozone.com/${slug}`);
    expect(pm.robots).toMatchObject({ index: true, follow: true });
    const city = LISTED.find((p) => p.split("/").length === 4)!;
    const cm = await place.generateMetadata({ params: Promise.resolve({ place: city.split("/").slice(2) }) } as never);
    expect(cm.alternates?.canonical).toBe(`https://timetozone.com${city}`);
    expect(cm.robots).toMatchObject({ index: true, follow: true });
  });

  it("seo-check downgrades 'in no sitemap' for exactly the listed URLs, and for nothing else", () => {
    const sitemapDowngrades = (allow as { downgrade: { rule: string; path: string; reason: string }[] }).downgrade.filter((d) => d.rule === "8.1-3.sitemap");
    expect(sitemapDowngrades.map((d) => d.path).sort()).toEqual(LISTED);
    for (const d of sitemapDowngrades) {
      expect(d.path.endsWith("*"), d.path).toBe(false);
      expect(d.reason).toMatch(/^owner decision 30 Dec 2026: .*src\/data\/sitemap-never-shown\.json\)$/);
    }
  });
});
