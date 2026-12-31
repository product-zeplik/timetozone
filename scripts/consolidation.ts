/**
 * Writes src/data/consolidation.json: the never-shown duplicate pair pages and the lead page each one points its
 * canonical at. Owner decision of 29 Nov 2026 (amends keep_all_pages only this far):
 *
 *   "Never-shown only: point duplicates that never had a Google impression at the lead page for their clock pair
 *    (canonical, out of the sitemap). Every page Google has ever shown stays indexed, so nothing that earned
 *    visibility is lost. Every URL stays live for visitors."
 *
 *   node scripts/with-tzdata.mjs npx vite-node --config vitest.config.mts scripts/consolidation.ts
 *
 * Input: data/gsc-pair-impressions.json (Search Console impressions per pair URL over every day the hub stores, plus
 * the backlinked paths). Refuses to write anything when that file is missing or says a source could not be read.
 *
 * Groups: every indexed pair (src/seo/gate.ts indexedPairs) keyed by the two clocks it converts, the IANA ids (and the
 * fixed offset of a same-region pair) of its two sides. Two pages in one group give the same numbers on every date.
 *
 * Lead of a group, first rule that decides:
 *   1. the member that owns keyword-map rows (data/keyword-map.csv, its own URL or its hour pages), most volume first;
 *   2. else the member with the most Search Console impressions, all stored days;
 *   3. else the canonical abbreviation pair: fewest place sides (zone 0, country 1, region 2, city 3 per side), then
 *      the larger cities, then the shorter slug, then alphabetical.
 * A member is consolidated (canonical -> lead, out of the sitemap, still 200 and index,follow) only when it is not
 * the lead and has no impression, no click and no backlink. Every other member keeps its self-canonical, and so does
 * every member that owns keyword-map rows of its own: the map names that URL for that query (docs/07, CLAUDE.md
 * rule 2), so a group with several owners keeps them all (cdt-to-est, london-time-to-new-york-time, uk-time-to-est...).
 *
 * Release (owner decision delegated 10 Dec 2026, taken 31 Dec 2026): a consolidated page that has since had any
 * Search Console impression or click leaves the list, so it is self-canonical and back in the sitemaps again (unless
 * src/data/sitemap-never-shown.json holds it, which it cannot: that list holds only never-shown pages). Input:
 * data/hub-consolidation-demand.json, the committed export of metrics.v_page_daily (impressions and clicks per path
 * over every stored day, with its as-of date and checksum); an alias path counts for the page it resolves to. It only
 * releases: leads are still ranked on data/gsc-pair-impressions.json alone, so no remaining page changes its lead.
 *
 * The list never grows: a page the committed src/data/consolidation.json does not hold is never added, whatever the
 * inputs say. A page released once stays out.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PLACE_BY_KEY, pairFromKeys, parsePair, type ParsedPair } from "@/engine/entities";
import type { Side } from "@/engine/side";
import { indexedPairs, KEYWORDS } from "@/seo/gate";

const ROOT = process.cwd();
const input = JSON.parse(readFileSync(join(ROOT, "data/gsc-pair-impressions.json"), "utf8")) as {
  source: string;
  from: string;
  to: string;
  readOn: string;
  ahrefsProject: number;
  ahrefsCoversExtraDays: boolean;
  backlinkedPaths: string[];
  pairPages: number;
  pairImpressions: number;
  impressions: Record<string, number>;
};
if (!input.impressions || !input.source || Object.keys(input.impressions).length !== input.pairPages) {
  console.error("consolidation: the impressions input is missing or incomplete; nothing written");
  process.exit(1);
}

const release = JSON.parse(readFileSync(join(ROOT, "data/hub-consolidation-demand.json"), "utf8")) as {
  source: string;
  site: string;
  readOn: string;
  from: string;
  to: string;
  dailyRows: number;
  checksum: string;
  totals: { impressions: number; clicks: number };
  paths: number;
  shown: Record<string, [number, number]>;
};
if (release.site !== "timetozone.com" || !release.readOn || !release.shown || Object.keys(release.shown).length !== release.paths) {
  console.error("consolidation: the hub demand export is missing or inconsistent; nothing written");
  process.exit(1);
}
const OUT = join(ROOT, "src/data/consolidation.json");
/** The committed list: a rerun only ever removes from it. */
const committed = existsSync(OUT)
  ? (JSON.parse(readFileSync(OUT, "utf8")) as { map: Record<string, string>; released?: Record<string, unknown> })
  : null;

const split = (slug: string): ParsedPair | null => {
  const at = slug.indexOf("-to-");
  return at < 0 ? null : pairFromKeys(slug.slice(0, at), slug.slice(at + 4));
};
const clockKey = (s: Side) => `${s.tz}|${s.fixed ?? ""}`;

// Impressions per canonical pair slug (an alias Google showed counts for the page it redirects to).
const shown = new Map<string, number>();
for (const [path, n] of Object.entries(input.impressions)) {
  const p = parsePair(path);
  if (!p) continue;
  shown.set(p.slug, (shown.get(p.slug) ?? 0) + n);
}
// Impressions and clicks per canonical pair slug since the list was written (the release step above).
const shownSince = new Map<string, [number, number]>();
for (const [path, [imp, clicks]] of Object.entries(release.shown)) {
  if (imp + clicks <= 0) continue;
  // The pair page itself or an alias that redirects to it; hour pages (/a-to-b/9am) are pages of their own.
  const m = /^\/([a-z0-9-]+-to-[a-z0-9-]+)$/.exec(path);
  const p = m ? parsePair(m[1]) : null;
  if (!p) continue;
  const prev = shownSince.get(p.slug) ?? [0, 0];
  shownSince.set(p.slug, [prev[0] + imp, prev[1] + clicks]);
}
const backlinked = new Set(input.backlinkedPaths.map((p) => p.replace(/^\//, "")));

// Keyword volume a pair owns: its own URL and its hour pages.
const keywordVolume = new Map<string, number>();
for (const k of KEYWORDS) {
  const m = /^\/([a-z0-9-]+-to-[a-z0-9-]+)(?:\/[a-z0-9]+)?$/.exec(k.url);
  if (!m) continue;
  const p = parsePair(m[1]);
  if (p) keywordVolume.set(p.slug, (keywordVolume.get(p.slug) ?? 0) + k.volume);
}

const KIND_WEIGHT: Record<Side["kind"], number> = { zone: 0, country: 1, region: 2, city: 3 };
const popOf = (s: Side) => {
  if (s.kind !== "city" || !s.href) return 0;
  const parts = s.href.split("/").filter(Boolean);
  return PLACE_BY_KEY.get(`${parts[1]}/${parts[2]}`)?.pop ?? 0;
};

const groups = new Map<string, { slug: string; p: ParsedPair }[]>();
for (const slug of indexedPairs()) {
  const p = split(slug);
  if (!p) continue;
  const key = `${clockKey(p.from)}>${clockKey(p.to)}`;
  const g = groups.get(key);
  if (g) g.push({ slug, p });
  else groups.set(key, [{ slug, p }]);
}

const map: Record<string, string> = {};
const leadRule = { keyword: 0, impressions: 0, canonical: 0 };
let kept = 0;
let keptKeyword = 0;
let multi = 0;
let notAdded = 0;
const released: Record<string, { lead: string; impressions: number; clicks: number }> = {};
for (const members of groups.values()) {
  if (members.length < 2) continue;
  multi++;
  const ranked = [...members].sort((a, b) => {
    const kv = (keywordVolume.get(b.slug) ?? 0) - (keywordVolume.get(a.slug) ?? 0);
    if (kv) return kv;
    const im = (shown.get(b.slug) ?? 0) - (shown.get(a.slug) ?? 0);
    if (im) return im;
    const w = KIND_WEIGHT[a.p.from.kind] + KIND_WEIGHT[a.p.to.kind] - (KIND_WEIGHT[b.p.from.kind] + KIND_WEIGHT[b.p.to.kind]);
    if (w) return w;
    const pop = popOf(b.p.from) + popOf(b.p.to) - (popOf(a.p.from) + popOf(a.p.to));
    if (pop) return pop;
    return a.slug.length - b.slug.length || a.slug.localeCompare(b.slug);
  });
  const lead = ranked[0].slug;
  if (keywordVolume.get(lead)) leadRule.keyword++;
  else if (shown.get(lead)) leadRule.impressions++;
  else leadRule.canonical++;
  for (const m of members) {
    if (m.slug === lead) continue;
    if (keywordVolume.get(m.slug)) {
      keptKeyword++;
      continue;
    }
    if ((shown.get(m.slug) ?? 0) > 0 || backlinked.has(m.slug)) {
      kept++;
      continue;
    }
    if (committed?.released?.[`/${m.slug}`]) continue; // released earlier: stays released, its record carries over
    if (committed && !committed.map[`/${m.slug}`]) {
      notAdded++;
      continue;
    }
    const since = shownSince.get(m.slug);
    if (since) {
      released[`/${m.slug}`] = { lead: `/${lead}`, impressions: since[0], clicks: since[1] };
      continue;
    }
    map[`/${m.slug}`] = `/${lead}`;
  }
}

const sorted = Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
// Released by an earlier run stays released (the list never grows); this run's releases join them.
const releasedAll = { ...((committed?.released as typeof released | undefined) ?? {}), ...released };
for (const path of Object.keys(releasedAll)) if (sorted[path]) throw new Error(`consolidation: ${path} is both listed and released`);
const releasedSorted = Object.fromEntries(Object.entries(releasedAll).sort(([a], [b]) => a.localeCompare(b)));
const out = {
  $comment:
    "Generated by scripts/consolidation.ts; do not edit by hand. Owner decision of 29 Nov 2026: indexed pair pages that never had a Google impression, click or backlink and duplicate another page's answer (same two clocks) carry a canonical to the lead page of their group and leave the sitemaps; they stay 200, index,follow and linked. Lead: the member owning keyword-map.csv rows (most volume), else the most impressions over all stored days, else the canonical abbreviation pair (fewest place sides, larger cities, shorter slug). Every page with an impression, click or backlink, and every page that owns keyword-map rows, stays self-canonical and in the sitemap. Regenerate from fresh Search Console data before widening it; it never adds a page that has been shown. Release (owner decision delegated 10 Dec 2026, taken 31 Dec 2026): a listed page that has since had any Search Console impression or click (data/hub-consolidation-demand.json) leaves the map and is recorded under `released`; it is self-canonical and back in the sitemaps. The map never grows: a rerun only removes.",
  asOf: input.readOn,
  sources: {
    gsc: { source: input.source, from: input.from, to: input.to, pairPagesWithImpressions: input.pairPages, impressions: input.pairImpressions },
    ahrefs: { project: input.ahrefsProject, coversDaysTheHubLacks: input.ahrefsCoversExtraDays },
    backlinkedPaths: input.backlinkedPaths,
    release: {
      source: release.source,
      readOn: release.readOn,
      from: release.from,
      to: release.to,
      dailyRows: release.dailyRows,
      checksum: release.checksum,
    },
  },
  counts: {
    indexedPairs: indexedPairs().size,
    groups: groups.size,
    groupsWithDuplicates: multi,
    leadsByRule: leadRule,
    keptForImpressionsOrLinks: kept,
    keptForOwnKeywords: keptKeyword,
    releasedForLaterImpressions: Object.keys(releasedSorted).length,
    notAddedNeverGrows: notAdded,
    consolidated: Object.keys(sorted).length,
  },
  releasedAsOf: release.readOn,
  map: sorted,
  released: releasedSorted,
};
writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
console.log(JSON.stringify(out.counts, null, 1));
