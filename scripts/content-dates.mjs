#!/usr/bin/env node
/**
 * seo/content-dates.json: the day each page family's content last changed,
 * read from git history. GR-36 / manual 11.2 rule 6: dateModified, the visible
 * "Updated" date and sitemap lastmod move only when the content does, and they
 * never come from the build or request clock.
 *
 *   node scripts/content-dates.mjs          rewrite seo/content-dates.json
 *   node scripts/content-dates.mjs --check  exit 1 if a recorded date is later
 *                                           than git supports (fabricated),
 *                                           warn if one lags behind git
 *
 * Every page in a family is computed from the same template, content builder,
 * engine and data, so a family is the unit a commit can change. A family's
 * date is the UTC day of the newest commit that touched any of its sources.
 * Uncommitted changes to a source count as today: run this before committing
 * content. Styling (globals.css), presentational blocks, the layout, tests and
 * scripts are not content and are not listed.
 *
 * A commit that changes a family's sources but nothing production renders (a template held behind
 * src/seo/template-flags.ts while it is off, a refactor) carries the trailer `Content-Dates: unchanged`
 * in its message; it is skipped here, so the dates keep meaning "what a reader sees changed". The commit
 * that flips the flag carries no such trailer, and that is the day pair and hour pages change.
 *
 * A commit that changes a family's sources but changes the main content of only some of its pages is
 * SCOPED (SCOPED below, keyed by its full sha): it does not date its families, and dates instead only the
 * sub-families and the exact paths it names. A sub-family (SUBFAMILIES) is a set of pages inside one family
 * that the code picks out (pair-multizone: the pair pages that render the per-clock table, see
 * src/seo/content-dates.ts). A page's date is the newest of its family's, its sub-family's and its own.
 * Why: on 26 Dec 2026 a per-clock table that 548 pair pages gained and data corrections that changed a few
 * dozen pages moved six whole families, 6,516 sitemap URLs, to that day (GR-36: lastmod moves only with a
 * significant change to main content). Scope a commit only after comparing the pages it renders before and
 * after; a change every page of the family shows dates the family as before.
 *
 * Why a committed file and not git at build time: CI checks out one commit and
 * Railway builds from a source snapshot, so the build has no usable history.
 * In a shallow clone `git log -1 -- <file>` answers with the clone boundary,
 * which is fake freshness again, so this refuses to run in one.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "seo", "content-dates.json");
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();

/** Inputs every computed page reads: the engine, the zone and entity data, the tzdata, the indexing gate. */
const COMMON = [
  "src/engine",
  "src/data/zones.ts",
  "src/data/keyword-map.csv",
  "src/data/pairs-tier1.json",
  "src/data/generated/countries.json",
  "src/data/generated/places.json",
  "src/data/generated/regions.json",
  "src/data/generated/keywords.json",
  "src/content/labels.ts",
  "src/seo/gate.ts",
  "src/seo/meta.ts",
  "vendor/icu-tz",
];
const TOOL = [...COMMON, "src/components/ToolPage.tsx"];
/** Template v2 of pair and hour pages: rendered only while src/seo/template-flags.ts is on. */
const FLAGGED = ["src/seo/template-flags.ts", "src/content/value.ts", "src/components/ValueBlocks.tsx", "src/content/locality.ts", "src/components/LocalityBlocks.tsx"];
const PLACE = [...COMMON, "src/components/PlaceView.tsx", "src/content/place.ts"];

export const FAMILIES = {
  home: [...TOOL, "src/app/page.tsx", "src/components/Converter.tsx", "src/content/nav.ts"],
  pair: [...COMMON, "src/app/[pair]/page.tsx", "src/components/PairView.tsx", "src/content/pair.ts", "src/components/Converter.tsx", ...FLAGGED],
  hour: [...COMMON, "src/app/[pair]/[hour]/page.tsx", "src/components/PairView.tsx", "src/content/pair.ts", "src/components/Converter.tsx", ...FLAGGED],
  // The place clock view and its city facts are only on /time/... pages, so a change to them dates this family alone.
  place: [...PLACE, "src/app/time/[...place]/page.tsx", "src/components/PlaceClockView.tsx", "src/content/locality.ts", "src/components/LocalityBlocks.tsx"],
  "multi-zone": [...PLACE, "src/data/zone-areas.ts", "src/app/time-zone/[place]/page.tsx"],
  zone: [...PLACE, "src/app/zones/[abbr]/page.tsx"],
  "dst-hub": [...COMMON, "src/app/daylight-saving-time/page.tsx", "src/content/dst.ts"],
  "dst-country": [...COMMON, "src/app/daylight-saving-time/[country]/page.tsx", "src/content/dst.ts"],
  "time-zones": [...COMMON, "src/app/time-zones/page.tsx"],
  "time-zone-map": [...TOOL, "src/app/time-zone-map/[[...region]]/page.tsx", "src/content/map.ts", "src/components/MapReadout.tsx", "src/app/map/[name]/route.ts"],
  "world-clock": [...TOOL, "src/app/world-clock/page.tsx", "src/components/tools/WorldClock.tsx"],
  "meeting-planner": [...TOOL, "src/app/meeting-planner/page.tsx", "src/components/tools/MeetingPlanner.tsx"],
  "what-time-zone-am-i-in": [...TOOL, "src/app/what-time-zone-am-i-in/page.tsx", "src/components/tools/SmallTools.tsx"],
  "military-time-converter": [...TOOL, "src/app/military-time-converter/page.tsx", "src/components/tools/SmallTools.tsx"],
  "unix-timestamp-converter": [...TOOL, "src/app/unix-timestamp-converter/page.tsx", "src/components/tools/SmallTools.tsx"],
  "time-calculator": [...TOOL, "src/app/time-calculator/page.tsx", "src/components/tools/SmallTools.tsx", "src/components/tools/ZoneDifference.tsx"],
  "time-unit-converter": [...TOOL, "src/app/time-unit-converter/page.tsx", "src/components/tools/SmallTools.tsx"],
  about: ["src/app/about/page.tsx"],
  "editorial-policy": ["src/app/editorial-policy/page.tsx"],
  contact: ["src/app/contact/page.tsx"],
  privacy: ["src/app/privacy/page.tsx"],
  terms: ["src/app/terms/page.tsx"],
};

/** Sub-families: name -> the family whose pages they are a subset of (membership is decided in src/seo/content-dates.ts). */
export const SUBFAMILIES = { "pair-multizone": "pair" };

/**
 * Commits whose change reached the main content of only some pages of the families they touch: the
 * sub-families and exact paths each one names, nothing else. Every other page of those families keeps
 * the date it had. Each list comes from rendering the pages before and after the commit (link lists,
 * link targets and the coverage footnote do not count; see the commit that added this map).
 */
export const SCOPED = {
  // Pair pages: the answer's example on every clock of a multi-offset country (the per-clock table, on 548
  // indexed pair pages). The only change every pair page shows is the table heading no longer doubling
  // "time" ("PST to Germany Time conversion table"), which is not a significant change.
  d38a897bb828da79de2d5a28dde8cb0fbb277fd5: { subfamilies: ["pair-multizone"] },
  // Data corrections (borrowed zones, misfiled Brazilian cities, Russian province names, "the US"): the pages
  // whose own facts changed (answer, description, title, zone list, zone table, FAQ answers, the place's own
  // clock, its same-clock sentence, a DST country's non-observing zones, a zone's countries). Pages that only
  // gained or lost a link in a list (sibling, nearby and boundary lists, the 301ed duplicates' links) and the
  // pair pages whose coverage footnote counts one IANA id fewer keep their date.
  b6a11b04ad189154bd5efd2a29bd07911582ed36: {
    subfamilies: ["pair-multizone"],
    pages: [
      "/daylight-saving-time/antarctica",
      "/daylight-saving-time/australia",
      "/time-zone/amazonas",
      "/time-zone/antarctica",
      "/time-zone/australia",
      "/time-zone/brazil",
      "/time/antarctica",
      "/time/australia",
      "/time/brazil",
      "/time/brazil/amapa",
      "/time/brazil/amazonas",
      "/time/brazil/belem",
      "/time/brazil/castanhal",
      "/time/brazil/macapa",
      "/time/brazil/manaus",
      "/time/brazil/maraba",
      "/time/brazil/natal",
      "/time/brazil/porto-velho",
      "/time/brazil/vila-velha",
      "/time/french-southern-territories",
      "/time/russia/maga-buryatdan",
      "/time/russia/moskovsskaya",
      "/time/suriname/paramaribo",
      "/time/vietnam",
      "/zones/gst",
      "/zones/pkt",
    ],
  },
};

// 29 Dec 2026: four fact corrections, each naming the pages whose main content it changed (link lists do not
// count), from rendering all 11,350 page contents before and after the commit at 29 Dec 2026 12:00 UTC. The
// lists run to thousands of pair pages, so each sits in seo/content-dates-scoped/<sha>.txt (one path per line).
const SCOPED_FILES = [
  // Zone pages: the daylight-saving statement comes from the engine (31 zone pages; WET/CLT's summer name on the
  // Portugal, Spain, Faroe and Chile pages, /time-zones and /time-zone-map).
  "851bdf58d142ddafa695878cc736421ce051256b",
  // Data: Ciudad Juarez on America/Ciudad_Juarez, Punta Arenas on America/Punta_Arenas (engine task 1025).
  "c78b0f726775b8fa2152b65278c8191c970ea30c",
  // Zone regions: British Columbia, Alberta and Manitoba keep one clock all year (engine tasks 1018, 1020-1022).
  "3bfba32e446b2dc46ad2f0a2ee2f3409948079dd",
  // Pair pages: the gap changes as often as the engine says, for the side that changes (engine task 1019).
  "320819225f729c1106b81aa153da5d95c9553305",
];
for (const sha of SCOPED_FILES) {
  const file = join(ROOT, "seo", "content-dates-scoped", `${sha}.txt`);
  const pages = readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
  SCOPED[sha] = { ...(SCOPED[sha] ?? {}), pages: [...(SCOPED[sha]?.pages ?? []), ...pages] };
}

const utcDay = (unixSeconds) => new Date(unixSeconds * 1000).toISOString().slice(0, 10);

function familyDate(sources) {
  const existing = sources.filter((s) => existsSync(join(ROOT, s)));
  if (!existing.length) return null;
  const dirty = git("status", "--porcelain", "--", ...existing);
  if (dirty) return new Date().toISOString().slice(0, 10);
  // Newest commit that is not marked `Content-Dates: unchanged` (see the header) and is not scoped.
  const log = git("log", "--format=%H%x09%ct%x09%(trailers:key=Content-Dates,valueonly,separator=%x2C)", "--", ...existing);
  for (const line of log.split("\n")) {
    if (!line.trim()) continue;
    const [sha, ts, trailer = ""] = line.split("\t");
    if (/^\s*unchanged\b/i.test(trailer)) continue;
    if (sha in SCOPED) continue;
    return utcDay(Number(ts));
  }
  return null;
}

/** Sub-family and page dates: the UTC day of the newest scoped commit naming each. */
function scopedDates() {
  const subfamilies = {};
  const pages = {};
  const later = (map, key, day) => {
    if (!map[key] || map[key] < day) map[key] = day;
  };
  for (const [sha, scope] of Object.entries(SCOPED)) {
    let ts;
    try {
      ts = git("show", "-s", "--format=%ct", `${sha}^{commit}`);
    } catch {
      console.error(`content-dates: scoped commit ${sha} is not in this history`);
      process.exit(1);
    }
    const day = utcDay(Number(ts));
    for (const sub of scope.subfamilies ?? []) {
      if (!(sub in SUBFAMILIES)) {
        console.error(`content-dates: scoped commit ${sha} names unknown sub-family "${sub}"`);
        process.exit(1);
      }
      later(subfamilies, sub, day);
    }
    for (const path of scope.pages ?? []) {
      if (!/^\/[a-z0-9/-]*$/.test(path) || path.endsWith("/")) {
        console.error(`content-dates: scoped commit ${sha} names "${path}", not a site path`);
        process.exit(1);
      }
      later(pages, path, day);
    }
  }
  return { subfamilies, pages: Object.fromEntries(Object.entries(pages).sort(([a], [b]) => a.localeCompare(b))) };
}

function compute() {
  if (git("rev-parse", "--is-shallow-repository") === "true") {
    console.error("content-dates: shallow clone; run `git fetch --unshallow` first (a shallow log dates every page to the clone boundary)");
    process.exit(2);
  }
  const families = {};
  for (const [name, sources] of Object.entries(FAMILIES)) {
    const d = familyDate(sources);
    if (d) families[name] = d;
  }
  return { families, ...scopedDates() };
}

// Run only as a script: tests import SCOPED and SUBFAMILIES without rewriting the file.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const computed = compute();
  const { families } = computed;
  if (process.argv.includes("--check")) {
    const file = JSON.parse(readFileSync(OUT, "utf8"));
    const recorded = file.families;
    let bad = 0;
    for (const [name, d] of Object.entries(families)) {
      const r = recorded[name];
      if (!r) { console.error(`content-dates: family "${name}" missing from seo/content-dates.json`); bad++; }
      else if (r > d) { console.error(`content-dates: ${name} records ${r}, but git's newest change is ${d} (fabricated freshness)`); bad++; }
      else if (r < d) console.warn(`content-dates: ${name} records ${r}, git says ${d}; run npm run content-dates`);
    }
    for (const name of Object.keys(recorded)) if (!(name in families)) { console.error(`content-dates: unknown family "${name}"`); bad++; }
    // Sub-families and pages: exactly what the scoped commits name, never later than they were made.
    for (const kind of ["subfamilies", "pages"]) {
      const want = computed[kind];
      const have = file[kind] ?? {};
      for (const [key, d] of Object.entries(want)) {
        const r = have[key];
        if (!r) { console.error(`content-dates: ${kind} "${key}" missing from seo/content-dates.json`); bad++; }
        else if (r > d) { console.error(`content-dates: ${kind} "${key}" records ${r}, but its scoped commit is ${d} (fabricated freshness)`); bad++; }
        else if (r < d) console.warn(`content-dates: ${kind} "${key}" records ${r}, its scoped commit is ${d}; run npm run content-dates`);
      }
      for (const key of Object.keys(have)) if (!(key in want)) { console.error(`content-dates: ${kind} "${key}" is named by no scoped commit`); bad++; }
    }
    if (bad) process.exit(1);
    console.log(`content-dates: ${Object.keys(families).length} families, ${Object.keys(computed.subfamilies).length} sub-families and ${Object.keys(computed.pages).length} pages agree with git`);
  } else {
    const out = {
      $comment: "Generated by scripts/content-dates.mjs from git history. Do not edit by hand; run `npm run content-dates` before committing content.",
      families,
      subfamilies: computed.subfamilies,
      pages: computed.pages,
    };
    writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
    console.log(JSON.stringify(out, null, 2));
  }
}
