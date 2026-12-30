/**
 * Writes src/data/sitemap-never-shown.json: the URLs the sitemaps leave out because nobody has ever been shown them.
 * Owner decision of 30 Dec 2026 ("keep non-useful pages out of the sitemaps", approved in session 30 Dec 2026):
 *
 *   URLs that never had a Search Console impression, a click, a visit or a backlink leave the sitemaps. They stay
 *   live (200), index,follow, self-canonical and internally linked.
 *
 * Not noindex, not a URL removal, not a hub page control (keep_all_pages forbids those). Mirrors the 29 Nov 2026
 * consolidation (scripts/consolidation.ts), without the canonical.
 *
 *   node scripts/with-tzdata.mjs npx vite-node --config vitest.config.mts scripts/sitemap-never-shown.ts
 *
 * Input: data/hub-sitemap-demand.json, the committed export of the hub query at its stated date (`readOn`):
 * every URL in the live sitemaps with the day the hub first saw it, impressions + clicks + pageviews per path over
 * every stored day, and every page with a backlink. Refuses to write when the export is missing or inconsistent.
 *
 * A URL is listed only when ALL hold:
 *   - the hub saw it in the sitemaps at least 28 days before the export (a newer or unknown URL is never listed);
 *   - zero impressions, clicks and pageviews in the export, on its own path or on any alias that resolves to it;
 *   - no backlink;
 *   - it is still a row the code writes into a sitemap;
 *   - it is not exempt (EXEMPT below): keyword-map.csv and pairs-tier1.json URLs, /zones/*, tools and
 *     seo/manifest.json features, the homepage, top-level section and trust pages, /time-zone-map/*, hub sections.
 * The list may only shrink: a rerun refuses to add a path that the committed list does not already hold.
 *
 * It also rewrites this decision's downgrades in seo/seo-check.allow.json (rule 8.1-3.sitemap, one exact path per
 * listed URL), so seo-check reports these deliberate out-of-sitemap pages as warnings and still fails any other.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

process.env.SITE_ENV = "production";
process.env.SITE_URL = "https://timetozone.com";

const ROOT = process.cwd();
const OUT = join(ROOT, "src/data/sitemap-never-shown.json");
const DAY = 86_400_000;
const MIN_AGE_DAYS = 28;
/** The allowlist reason on every downgrade this script writes (and the key it rewrites them by). */
const NEVER_SHOWN_REASON =
  "owner decision 30 Dec 2026: never shown, clicked, visited or linked in all hub data, so out of the sitemaps; stays 200, index,follow, self-canonical (src/data/sitemap-never-shown.json)";

type Export = {
  source: string;
  site: string;
  readOn: string;
  demandFrom: string;
  demandTo: string;
  sitemapUrls: number;
  dailyRows: number;
  checksums: Record<string, string>;
  backlinkedPaths: string[];
  sitemapByFirstSeen: Record<string, string[]>;
  demand: Record<string, [number, number, number]>;
};

const input = JSON.parse(readFileSync(join(ROOT, "data/hub-sitemap-demand.json"), "utf8")) as Export;
const seen = new Map<string, string>();
for (const [day, paths] of Object.entries(input.sitemapByFirstSeen ?? {})) for (const p of paths) seen.set(p, day);
if (input.site !== "timetozone.com" || !input.readOn || !input.demand || !Array.isArray(input.backlinkedPaths) || seen.size !== input.sitemapUrls) {
  console.error("sitemap-never-shown: the hub export is missing or inconsistent; nothing written");
  process.exit(1);
}

const { parsePair } = await import("@/engine/entities");
const { exemptFromNeverShown } = await import("@/seo/never-shown-exempt");
const { codeSitemapEntries, SITEMAP_IDS } = await import("@/seo/sitemap-data");

/** The canonical path a demand path counts for: pair and hour aliases resolve to their canonical slug. */
const canonical = (path: string): string => {
  const m = /^\/([a-z0-9-]+-to-[a-z0-9-]+)(\/[a-z0-9]+)?$/.exec(path);
  if (!m) return path;
  const p = parsePair(m[1]);
  return p ? `/${p.slug}${m[2] ?? ""}` : path;
};

const shown = new Set<string>();
for (const [path, [imp, clicks, views]] of Object.entries(input.demand)) {
  if (imp + clicks + views <= 0) continue;
  shown.add(path);
  shown.add(canonical(path));
}
const backlinked = new Set(input.backlinkedPaths.flatMap((p) => [p, canonical(p)]));

const code = new Map<string, number>();
for (const id of SITEMAP_IDS) for (const e of codeSitemapEntries(id)) code.set(new URL(e.url).pathname || "/", id);

const cutoff = new Date(Date.parse(`${input.readOn}T00:00:00Z`) - MIN_AGE_DAYS * DAY).toISOString().slice(0, 10);
const listed: string[] = [];
const kept = { shown: 0, backlinked: 0, young: 0, notInCode: 0 };
const exempt: Record<string, number> = {};
for (const [path, firstSeen] of seen) {
  if (shown.has(path) || shown.has(canonical(path))) {
    kept.shown++;
    continue;
  }
  if (backlinked.has(path) || backlinked.has(canonical(path))) {
    kept.backlinked++;
    continue;
  }
  const why = exemptFromNeverShown(path);
  if (why) {
    exempt[why] = (exempt[why] ?? 0) + 1;
    continue;
  }
  if (firstSeen > cutoff) {
    kept.young++;
    continue;
  }
  if (!code.has(path)) {
    kept.notInCode++;
    continue;
  }
  listed.push(path);
}
listed.sort();

// The list only shrinks: a path the committed list does not hold is never added by a rerun.
if (existsSync(OUT)) {
  const before = new Set((JSON.parse(readFileSync(OUT, "utf8")) as { paths: string[] }).paths);
  const added = listed.filter((p) => !before.has(p));
  if (before.size && added.length) {
    console.error(`sitemap-never-shown: ${added.length} path(s) would be added (${added.slice(0, 5).join(", ")}...); the list only shrinks. Nothing written.`);
    process.exit(1);
  }
}

const bySitemap: Record<string, number> = {};
for (const p of listed) bySitemap[`sitemap-${code.get(p)}`] = (bySitemap[`sitemap-${code.get(p)}`] ?? 0) + 1;

const out = {
  $comment:
    "Generated by scripts/sitemap-never-shown.ts from data/hub-sitemap-demand.json; do not edit by hand. Owner decision of 30 Dec 2026 (\"keep non-useful pages out of the sitemaps\"): URLs that never had a Search Console impression, a click, a pageview or a backlink in all hub data leave the sitemaps. They stay 200, index,follow, self-canonical and internally linked; no noindex, no canonical elsewhere, no hub page control (keep_all_pages). Exempt and never listed: keyword-map.csv and pairs-tier1.json URLs, /zones/*, tools and seo/manifest.json features, the homepage, top-level section and trust pages, /time-zone-map/*, hub sections, URLs first seen in the sitemaps less than 28 days before the export, and backlinked URLs. The list only shrinks: regenerate from a fresh export and a page that has been shown since leaves it; nothing is ever added.",
  asOf: input.readOn,
  source: {
    export: "data/hub-sitemap-demand.json",
    hub: input.source,
    demandFrom: input.demandFrom,
    demandTo: input.demandTo,
    checksums: input.checksums,
    backlinkedPaths: input.backlinkedPaths,
    gsc16Months: "not read: the Search Console connector (Porter Metrics) holds timetozone.com only as a disconnected account whose first read would take one of the Porter plan's account slots; the site launched 7 Nov 2026 and the hub holds Search Console from 9 Nov 2026",
  },
  counts: {
    sitemapUrlsInExport: seen.size,
    keptShown: kept.shown,
    keptBacklinked: kept.backlinked,
    keptYoung: kept.young,
    notInCodeSitemaps: kept.notInCode,
    exempt,
    listed: listed.length,
    listedBySitemap: bySitemap,
  },
  paths: listed,
};
writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");

// seo-check (rule 8.1-3.sitemap) fails an indexable URL that is in no sitemap. These URLs are out of the sitemaps
// and indexable on purpose, so each one, by exact path, is downgraded to a warning with the decision as its reason.
// Any other indexable URL missing from the sitemaps still fails the crawl.
const ALLOW = join(ROOT, "seo/seo-check.allow.json");
const allow = JSON.parse(readFileSync(ALLOW, "utf8")) as { downgrade: { rule: string; path: string; reason: string }[] };
allow.downgrade = [
  ...allow.downgrade.filter((d) => !(d.rule === "8.1-3.sitemap" && d.reason === NEVER_SHOWN_REASON)),
  ...listed.map((path) => ({ rule: "8.1-3.sitemap", path, reason: NEVER_SHOWN_REASON })),
];
writeFileSync(ALLOW, JSON.stringify(allow, null, 1) + "\n");
console.log(JSON.stringify(out.counts, null, 1));
