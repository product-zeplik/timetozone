/**
 * Content builders for pair pages (A/C) and hour pages (B). docs/06.
 * Every sentence is filled with values computed by the engine at render time.
 */
import { ZONES, ZONE_BY_SLUG } from "@/data/zones";
import type { Side } from "@/engine/side";
import { sideAbbr } from "@/engine/side";
import {
  aheadBehind,
  directionPhrase,
  bestCompromise,
  convertAt,
  diffMinutes,
  diffPeriods,
  dstInfo,
  offsetGroups,
  rowText,
  table24,
  wallOf,
  workOverlap,
  type Period,
  type Row,
} from "@/engine/pair";
import {
  fmtShift,
  fmtClock,
  fmtDate,
  fmtDuration,
  fmtOffset,
  hourDisplay,
  hourLabel,
  nextTransition,
  offsetMinutes,
  transitionsInYear,
} from "@/engine/tz";
import type { ParsedPair } from "@/engine/entities";
import { pairFromKeys } from "@/engine/entities";
import { hourPairs, isIndexedPair, pairsFrom, pairsTo, keywordsBySlot } from "@/seo/gate";
import { clip, firstThatFits, title as brandTitle } from "@/seo/meta";
import { familyName, pairLabelFromSides, regionText, tLabel, zoneNote, zoneRegion } from "./labels";
import type { FaqItem, RelatedGroup } from "@/components/Blocks";
import { templateV2 } from "@/seo/template-flags";
import { buildHourValue, buildPairValue, type HourValue, type PairValue } from "./value";
import { nearestCities, placeOfSide } from "./locality";
import { COUNTRY_BY_SLUG, PLACES, REGIONS, countryInSentence, countryLabel, type Country } from "@/engine/entities";

export interface PairContent {
  slug: string;
  path: string;
  indexed: boolean;
  inForceNotes: string[];
  from: Side;
  to: Side;
  A: string;
  B: string;
  title: string;
  description: string;
  h1: string;
  answer: string;
  crumbs: { name: string; path: string }[];
  intro1: string;
  intro2: string;
  tableHeading: string;
  tableNote: string;
  rows: Row[];
  tableDate: string;
  howToHeading: string;
  howTo: string[];
  diffHeading: string;
  diffConstant: boolean;
  diffLead: string;
  diffPeriodsList: Period[];
  dstHeading: string;
  dstBullets: string[];
  meetingHeading: string;
  meetingText: string;
  faqHeading: string;
  faqs: FaqItem[];
  related: RelatedGroup[];
  reverseHref: string | null;
  validUntil: number | null;
  isHourPair: boolean;
  diffMinutesNow: number;
  /**
   * One block per country side whose zones keep more than one UTC offset: the page's own example
   * conversion, worked out for every clock the country keeps (empty for every other pair).
   */
  countryClocks: CountryClocks[];
  /** Template v2 (src/seo/template-flags.ts): computed per-pair value blocks; null while the flag is off. */
  v2: PairValue | null;
}

export interface ClockRow {
  /** Regions (provinces, states) whose main zone keeps this clock, largest first. */
  regions: { name: string; href: string }[];
  moreRegions: number;
  /** The largest cities in the data on this clock, when no region names it. */
  cities: { name: string; href: string }[];
  abbr: string;
  offsetText: string;
  /** What the clock does next: "UTC−4 from 14 Mar 2027", "all year", "no clock change ahead". */
  season: string;
  /** The example's result on this clock: a time ("4:00 AM") or a time and the other side ("5:00 PM GMT"). */
  result: string;
  shift: number;
  /** The clock the page's answer uses. */
  main: boolean;
}

export interface CountryClocks {
  /** Which side of the pair the country is. */
  side: "from" | "to";
  name: string;
  /** The name inside a sentence, with its article where it takes one ("the US"). */
  nameInSentence: string;
  lead: string;
  areaHeading: string;
  clockHeading: string;
  resultHeading: string;
  rows: ClockRow[];
  /** Offsets the IANA data gives the country that no region or city in the data keeps, as text. */
  unnamed: string[];
  /** The country's time zones page (/time-zone/{slug}). */
  zonesHref: string;
}

const WORK_NOTE = "Today's date. Highlighted rows are 9 AM–5 PM in both places.";

const directionWord = directionPhrase;

function shiftWord(shift: number): string {
  return shift === 1 ? " (next day)" : shift === -1 ? " (previous day)" : "";
}

/** The next transition instant of either side, used by the client island. */
export function validUntilFor(from: Side, to: Side, now: number): number | null {
  const times: number[] = [];
  for (const s of [from, to]) {
    if (s.fixed != null) continue;
    const t = nextTransition(s.tz, now);
    if (t) times.push(t.at);
  }
  return times.length ? Math.min(...times) : null;
}

function crumbsFor(p: ParsedPair, label: string): { name: string; path: string }[] {
  const out: { name: string; path: string }[] = [{ name: "Home", path: "/" }];
  if (p.from.kind === "zone") {
    out.push({ name: "Time zones", path: "/time-zones" });
    if (p.from.href) out.push({ name: tLabel(p.from), path: p.from.href });
  } else if (p.from.href) {
    out.push({ name: "Current time", path: "/world-clock" });
    // A city or region sits under its country page, the hub that links every city of the country.
    const parts = p.from.href.split("/").filter(Boolean);
    const country = parts.length === 3 ? COUNTRY_BY_SLUG.get(parts[1]) : undefined;
    if (country) out.push({ name: country.short || country.name, path: `/time/${country.slug}` });
    out.push({ name: p.from.label, path: p.from.href });
  }
  out.push({ name: label, path: `/${p.slug}` });
  return out;
}

/** The example sentence: 9:00 AM on today's date. */
function exampleAt(from: Side, to: Side, now: number, hour = 9): string {
  const w = wallOf(from, now);
  const c = convertAt(from, to, w.year, w.month, w.day, hour, 0);
  return `${fmtClock(c.fromH, c.fromM)} ${c.fromAbbr} = ${fmtClock(c.toH, c.toM)} ${c.toAbbr}${shiftWord(c.shift)}`;
}

function crossMidnightExample(from: Side, to: Side, now: number): string | null {
  const w = wallOf(from, now);
  for (const h of [22, 23, 21, 20, 1, 2, 0]) {
    const c = convertAt(from, to, w.year, w.month, w.day, h, 0);
    if (c.shift !== 0) {
      return `${fmtClock(c.fromH, c.fromM)} ${c.fromAbbr} = ${fmtClock(c.toH, c.toM)} ${c.toAbbr}${shiftWord(c.shift)}`;
    }
  }
  return null;
}

function meetingSentence(from: Side, to: Side, now: number, A: string, B: string): string {
  const ov = workOverlap(from, to, now);
  const abbrA = sideAbbr(from, now);
  const abbrB = sideAbbr(to, now);
  if (ov) {
    return `${A} and ${B} share ${fmtDuration(ov.minutes)} of the 9 AM–5 PM working day. Any time between ${fmtClock(
      Math.floor(ov.fromStart / 60),
      ov.fromStart % 60
    )} and ${fmtClock(Math.floor(ov.fromEnd / 60), ov.fromEnd % 60)} ${abbrA} lands between ${fmtClock(
      Math.floor((((ov.toStart % 1440) + 1440) % 1440) / 60),
      ov.toStart % 60
    )} and ${fmtClock(
      Math.floor((((ov.toEnd % 1440) + 1440) % 1440) / 60),
      ov.toEnd % 60
    )} ${abbrB}, inside working hours for both.`;
  }
  const c = bestCompromise(from, to, now);
  if (c) {
    return `${A} and ${B} have no shared 9 AM–5 PM window. The earliest slot that is reasonable on both sides is ${fmtClock(
      Math.floor(c.fromMin / 60),
      c.fromMin % 60
    )} ${abbrA}, which is ${fmtClock(Math.floor(c.toMin / 60), c.toMin % 60)} ${abbrB}.`;
  }
  return `${A} and ${B} are too far apart for a comfortable shared slot: one side is always outside 7 AM–10 PM. Pick a time that suits the people who need to be there live.`;
}

/** "the PST time" for a zone, "the time in Abbotsford" for a place ("the Abbotsford Time time" read badly). */
function timeOf(side: Side, label: string): string {
  return side.kind === "zone" ? `the ${label} time` : `the time in ${side.label}`;
}

/** Where a side's clock is used, from the data: a zone's region, a city's region and country, a country's main zone. */
function usedText(side: Side, label: string, fam: string): string {
  if (side.kind === "zone") return `${label} (${fam}) is used in ${regionText(side)}.`;
  const city = placeOfSide(side);
  if (city) {
    const where = [city.region, city.countryName].filter((x, i, a) => x && a.indexOf(x) === i).join(", ");
    return `${label} is the local time of ${city.name}${where ? `, ${where}` : ""}, which keeps the ${side.tz} clock.`;
  }
  if (side.kind === "country") {
    const parts = (side.href ?? "").split("/").filter(Boolean);
    const c = parts.length === 2 ? COUNTRY_BY_SLUG.get(parts[1]) : undefined;
    if (c && c.multiZone && c.zones.length > 1) return `${label} here is the main clock of ${side.long}, ${side.tz}, one of its ${c.zones.length} IANA time zones.`;
    return `${label} is the time across ${side.long}, which keeps the ${side.tz} clock.`;
  }
  return `${label} is the time in ${side.long}, which keeps the ${side.tz} clock.`;
}

/** The meeting answer in one sentence, when there is a shared 9 AM–5 PM window; null otherwise. */
function meetingFaq(from: Side, to: Side, now: number, A: string, B: string): string | null {
  const ov = workOverlap(from, to, now);
  if (!ov) return null;
  const clock = (m: number) => fmtClock(Math.floor((((m % 1440) + 1440) % 1440) / 60), ((m % 60) + 60) % 60);
  return `Any time from ${clock(ov.fromStart)} to ${clock(ov.fromEnd)} ${sideAbbr(from, now)}, the ${fmtDuration(ov.minutes)} of the 9 AM–5 PM working day that ${A} and ${B} share.`;
}

function dstBulletsFor(sides: Side[], now: number): string[] {
  return sides.map((s) => {
    const label = tLabel(s);
    const info = dstInfo(s, now);
    if (!info.observes || !info.next) {
      return `${label} does not observe daylight saving time; it stays on ${fmtOffset(
        s.fixed ?? offsetMinutes(s.tz, now)
      )} all year.`;
    }
    const n = info.next;
    return `${label} next changes on ${n.dateText}: clocks go ${n.direction} ${fmtShift(n.fromOffset, n.toOffset)} at ${n.localHour} local time, from ${n.fromAbbr} (${fmtOffset(
      n.fromOffset
    )}) to ${n.toAbbr} (${fmtOffset(n.toOffset)}).`;
  });
}

/* ------------------------------------------------------ several clocks */

function countryOfSide(side: Side): Country | undefined {
  if (side.kind !== "country") return undefined;
  const parts = (side.href ?? "").split("/").filter(Boolean);
  return parts.length === 2 ? COUNTRY_BY_SLUG.get(parts[1]) : undefined;
}

/**
 * What a clock does next, from the engine: "UTC−4 from 14 Mar 2027", or "all year" for a zone that has not
 * changed within the last 400 days and will not within the next 400, or "no clock change ahead" for one
 * that changed this year and changes no more (the tz database's permanent-time switches).
 */
function seasonText(tz: string, ms: number): string {
  const clock: Side = { key: tz, kind: "city", label: tz, long: tz, tz };
  const info = dstInfo(clock, ms);
  if (info.next) return `${fmtOffset(info.next.toOffset)} from ${info.next.dateText}`;
  const y = new Date(ms).getUTCFullYear();
  const recent = [...transitionsInYear(tz, y - 1), ...transitionsInYear(tz, y)].some((t) => t.at <= ms && ms - t.at < 400 * 86_400_000);
  return recent ? "no clock change ahead" : "all year";
}

/** A region's cities sit under its slug without the "-state" suffix a name clash added (place.ts slugOfRegion). */
const regionCitySlug = (slug: string) => (slug.endsWith("-state") ? slug.slice(0, -6) : slug);

/**
 * The page's example conversion on every clock of a country side that keeps more than one UTC offset.
 * A country's answer can only use one of its clocks (its main zone), which leaves a reader in Vancouver or
 * Halifax with the wrong hour; this works the same 9:00 AM example out for each offset group, from the engine.
 * Groups are named by the regions whose main zone keeps them, else by the cities on them; a group the data
 * places no region or city on is counted and named by its offset only (in a note under the table).
 */
export function countryClocks(p: ParsedPair, which: "from" | "to", now: number): CountryClocks | null {
  const side = which === "from" ? p.from : p.to;
  const country = countryOfSide(side);
  if (!country || !country.multiZone || country.zones.length < 2) return null;
  const groups = offsetGroups([side.tz, ...country.zones], now);
  if (groups.length < 2) return null;

  const name = countryLabel(country);
  const nameIn = countryInSentence(country);
  const w = wallOf(p.from, now);
  const hour = 9;
  const regionPop = (slug: string) =>
    PLACES.reduce((n, q) => (q.countrySlug === country.slug && q.regionSlug === regionCitySlug(slug) ? n + q.pop : n), 0);
  const regions = REGIONS.filter((r) => r.countrySlug === country.slug)
    .map((r) => ({ r, pop: regionPop(r.slug) }))
    .sort((a, b) => b.pop - a.pop || a.r.name.localeCompare(b.r.name));
  const cities = PLACES.filter((q) => q.countrySlug === country.slug).sort((a, b) => b.pop - a.pop);

  const rows: (ClockRow & { offset: number; order: number })[] = [];
  const unnamed: { text: string; offset: number }[] = [];
  groups.forEach((g, order) => {
    const inGroup = new Set(g.tzs);
    const regs = regions.filter(({ r }) => inGroup.has(r.primary)).map(({ r }) => ({ name: r.name, href: `/time/${r.countrySlug}/${r.slug}` }));
    // Cities only where no region names the clock: a region is placed by its main zone, which the data gets
    // right, while a single city's zone is where the city data errs most (it filed copies of Natal, Crato and
    // Vila Velha in the wrong state; scripts/build-data.mjs drops those).
    const cits = regs.length
      ? []
      : cities.filter((q) => inGroup.has(q.tz)).slice(0, 3).map((q) => ({ name: q.name, href: `/time/${q.countrySlug}/${q.slug}` }));
    if (!regs.length && !cits.length) {
      const tz0 = g.tzs[0];
      unnamed.push({ text: `${fmtOffset(g.offset)}, ${seasonText(tz0, now)}`, offset: g.offset });
      return;
    }
    const tz = g.tzs[0];
    const clock: Side = { key: tz, kind: "city", label: tz, long: tz, tz };
    const c = which === "to" ? convertAt(p.from, clock, w.year, w.month, w.day, hour, 0) : convertAt(clock, p.to, w.year, w.month, w.day, hour, 0);
    const offset = offsetMinutes(tz, c.instant);
    const season = seasonText(tz, c.instant);
    rows.push({
      regions: regs.slice(0, 3),
      moreRegions: Math.max(0, regs.length - 3),
      cities: cits,
      abbr: which === "to" ? c.toAbbr : c.fromAbbr,
      offsetText: fmtOffset(offset),
      season,
      result: which === "to" ? fmtClock(c.toH, c.toM) : `${fmtClock(c.toH, c.toM)} ${c.toAbbr}`,
      shift: c.shift,
      main: inGroup.has(side.tz),
      offset,
      order,
    });
  });
  if (rows.length < 2) return null;
  // East to west, the way the country's clocks run; equal offsets keep the data's order (main zone first).
  rows.sort((a, b) => b.offset - a.offset || a.order - b.order);
  unnamed.sort((a, b) => b.offset - a.offset);

  const total = rows.length + unnamed.length;
  const date = fmtDate(w);
  const example = convertAt(p.from, p.to, w.year, w.month, w.day, hour, 0);
  const lead =
    which === "to"
      ? `The IANA time zone data lists ${total} different clocks for ${nameIn}. The answer above uses the main one; here is ${fmtClock(hour, 0)} ${example.fromAbbr} on ${date} on each of them:`
      : `The IANA time zone data lists ${total} different clocks for ${nameIn}. The answer above uses the main one; here is ${fmtClock(hour, 0)} local time on ${date} on each of them, in ${tLabel(p.to)}:`;
  return {
    side: which,
    name,
    nameInSentence: nameIn,
    lead,
    areaHeading: "Where",
    clockHeading: "Clock",
    resultHeading: which === "to" ? `${fmtClock(hour, 0)} ${example.fromAbbr} is` : `${fmtClock(hour, 0)} local is`,
    rows: rows.map(({ offset: _o, order: _r, ...r }) => r),
    unnamed: unnamed.map((u) => u.text),
    zonesHref: `/time-zone/${country.slug}`,
  };
}

/**
 * Whether a pair page renders the per-clock table (buildPair's countryClocks is not empty): the pages of
 * sub-family pair-multizone in seo/content-dates.json, so the sitemap dates them as the page does.
 */
export function hasCountryClocks(p: ParsedPair, now: number = Date.now()): boolean {
  return countryClocks(p, "from", now) !== null || countryClocks(p, "to", now) !== null;
}

/* ---------------------------------------------------------------- buildPair */

export function buildPair(p: ParsedPair, now: number = Date.now()): PairContent {
  const { from, to } = p;
  const A = tLabel(from);
  const B = tLabel(to);
  const path = `/${p.slug}`;
  const indexed = isIndexedPair(p.slug);

  const ab = aheadBehind(from, to, now);
  const abbrFrom = sideAbbr(from, now);
  const abbrTo = sideAbbr(to, now);
  const example = exampleAt(from, to, now);

  const fromWall = wallOf(from, now);
  const periods = diffPeriods(from, to, fromWall.year);
  const varies = periods.length > 1;
  const nowWord = varies ? " right now" : "";

  const famFrom = familyName(from);
  const famTo = familyName(to);

  // e.g. /est-to-bst in winter: the UK is on GMT, not BST. Say so.
  const inForceNotes: string[] = [];
  for (const s of [from, to]) {
    if (s.kind !== "zone" || s.fixed != null || !s.zoneSlug) continue;
    const z = ZONE_BY_SLUG.get(s.zoneSlug);
    if (!z || (z.kind !== "std" && z.kind !== "dst")) continue;
    const live = sideAbbr(s, now);
    if (live === z.abbr) continue;
    inForceNotes.push(
      `${z.abbr} (${z.name}) is not in force right now: ${zoneRegion(z, now).split(/[,;]| \(/)[0]} is currently on ${live}. This page uses whichever name applies on the date you pick, so the numbers below say ${live}.`
    );
  }

  const h1 = `${A} to ${B} Converter`;
  const longTitle = `${A} to ${B} Converter – ${famFrom} to ${famTo}`;
  const titleText = longTitle.length <= 60 ? brandTitle(longTitle) : brandTitle(`${A} to ${B} Converter`);

  const description = clip(
    `Convert ${A} to ${B}: ${ab.direction === "same" ? `${abbrTo} and ${abbrFrom} are on the same time` : `${abbrTo} is ${ab.duration} ${directionWord(ab.minutes)} ${abbrFrom}`}${nowWord}. ${example}. Live clocks, 24-hour table, DST dates and best meeting times.`,
    155
  );

  const answer =
    ab.direction === "same"
      ? `${abbrTo} and ${abbrFrom} are on the same time. ${example}.`
      : `${abbrTo} is ${ab.duration} ${directionWord(ab.minutes)} ${abbrFrom}. ${example}.`;

  const addSub = ab.minutes === 0 ? "add nothing to" : ab.minutes > 0 ? `add ${ab.duration} to` : `subtract ${ab.duration} from`;

  const intro1 =
    ab.direction === "same"
      ? `${abbrTo} and ${abbrFrom} are on the same time${varies ? " at the moment" : ""}. Converting ${A} to ${B} leaves the clock unchanged: ${example}.`
      : `${abbrTo} is ${ab.duration} ${directionWord(ab.minutes)} ${abbrFrom}${varies ? " at the moment" : ""}. To convert ${A} to ${B}, ${addSub} ${timeOf(from, A)}: ${example}.`;

  const synonyms = keywordsBySlot(path, "synonym").map((k) => k.keyword);
  const synonymTail = synonyms.length ? ` The same conversion is also searched as “${synonyms.slice(0, 2).join("” and “")}”.` : "";
  const intro2 = `${usedText(from, A, famFrom)} ${usedText(to, B, famTo)}${synonymTail}`;

  const rows = table24(from, to, now);
  const tableDate = fmtDate(fromWall);

  const howTo: string[] = [];
  howTo.push(
    ab.minutes === 0
      ? `${A} and ${B} show the same clock time, so no adjustment is needed.`
      : `${ab.minutes > 0 ? "Add" : "Subtract"} ${ab.duration} ${ab.minutes > 0 ? "to" : "from"} ${timeOf(from, A)} to get ${B}.`
  );
  howTo.push(`Example: ${example}.`);
  const cross = crossMidnightExample(from, to, now);
  if (cross) howTo.push(`Across midnight: ${cross}. The date changes, so always check the day as well as the hour.`);

  // How often, when and why the gap changes this year, from the periods and each side's clock changes: N periods
  // are N - 1 changes ("3 times" for two changes was the period count), and a side with no clock change of its
  // own (India) does not "switch to daylight saving time on different dates".
  const gapChanges = periods.slice(1).map((p) => fmtDate(p.startWall, true).replace(new RegExp(` ${fromWall.year}$`), ""));
  const gapCount = gapChanges.length === 1 ? "once" : gapChanges.length === 2 ? "twice" : `${gapChanges.length} times`;
  const gapDates =
    gapChanges.length > 1 ? `${gapChanges.slice(0, -1).join(", ")} and ${gapChanges[gapChanges.length - 1]}` : gapChanges[0] ?? "";
  const changesClock = (s: Side) => (s.fixed === undefined || s.fixed === null) && transitionsInYear(s.tz, fromWall.year).length > 0;
  const gapReason =
    changesClock(from) && changesClock(to)
      ? "the two sides change their clocks on different dates"
      : changesClock(from)
        ? `${A} changes its clocks and ${B} does not`
        : `${B} changes its clocks and ${A} does not`;

  const diffConstant = !varies;
  const diffLead = diffConstant
    ? `The time difference between ${A} and ${B} is ${fmtDuration(ab.minutes)} all year${
        ab.direction === "same" ? "" : ` – ${abbrTo} is ${directionWord(ab.minutes)} ${abbrFrom}`
      }.`
    : // Lead with the number even when it varies. A reader asking "what is the
      // time difference between X and Y" wants the figure, and a search or AI
      // answer lifts the first sentence; the caveat still follows immediately.
      `The time difference between ${A} and ${B} is ${ab.duration} right now${
        ab.direction === "same" ? "" : ` – ${abbrTo} is ${directionWord(ab.minutes)} ${abbrFrom}`
      }. It is not the same all year, because ${gapReason}. In ${fromWall.year} it works out like this:`;

  const dstBullets = dstBulletsFor([from, to], now);
  const meetingText = meetingSentence(from, to, now, A, B);

  /* ------------------------------------------------------------------- FAQ */

  const faqs: FaqItem[] = [];
  faqs.push({
    q: `What is the time difference between ${A} and ${B}?`,
    a: diffConstant
      ? `${
          ab.direction === "same"
            ? `${abbrTo} and ${abbrFrom} are on the same time all year.`
            : `${abbrTo} is ${ab.duration} ${directionWord(ab.minutes)} ${abbrFrom} all year.`
        } ${example}.`
      : `The time difference between ${A} and ${B} is ${ab.duration} right now – ${abbrTo} is ${directionWord(
          ab.minutes
        )} ${abbrFrom}. The gap changes ${gapCount} in ${fromWall.year}, on ${gapDates}, because ${gapReason}.`,
  });
  for (const hour of [9, 12]) {
    const w = wallOf(from, now);
    const c = convertAt(from, to, w.year, w.month, w.day, hour, 0);
    faqs.push({
      q: `What is ${hourDisplay(hour)}${hour === 12 ? " (noon)" : ""} ${A} in ${B}?`,
      a: `${fmtClock(c.fromH, c.fromM)} ${c.fromAbbr} is ${fmtClock(c.toH, c.toM)} ${c.toAbbr}${shiftWord(c.shift)}.`,
    });
  }
  faqs.push({
    q: `Is ${B} ahead of or behind ${A}?`,
    a:
      ab.direction === "same"
        ? `Neither. ${abbrTo} and ${abbrFrom} keep the same clock time.`
        : `${abbrTo} is ${ab.duration} ${directionWord(ab.minutes)} ${abbrFrom}, so it is ${
            ab.minutes > 0 ? "later" : "earlier"
          } in ${B} than in ${A}.`,
  });
  for (const s of [from, to]) {
    const label = tLabel(s);
    const info = dstInfo(s, now);
    // "so conversions never shift" is true only when the other side keeps one offset too (corrected 2 Jan 2027).
    const other = s === from ? to : from;
    const otherInfo = dstInfo(other, now);
    const otherLabel = tLabel(other);
    faqs.push({
      q: `Does ${label} change for daylight saving time?`,
      a: info.observes && info.next
        ? `Yes. ${label} next changes on ${info.next.dateText}, when clocks go ${info.next.direction} ${fmtShift(info.next.fromOffset, info.next.toOffset)} from ${info.next.fromAbbr} to ${info.next.toAbbr}.`
        : otherInfo.observes && otherInfo.next
          ? `No. ${label} stays on the same offset all year. The ${A} to ${B} conversion still shifts when ${otherLabel} changes its clocks.`
          : `No. ${label} stays on the same offset all year, so conversions never shift for daylight saving time.`,
    });
  }
  faqs.push({
    q: `What is the best time for a meeting between ${A} and ${B}?`,
    // The FAQ answer is the short form (docs/08 8.6: under 40 words); the section above gives both clocks in full.
    a: meetingFaq(from, to, now, A, B) ?? meetingText,
  });
  for (const s of [from, to]) {
    const z = s.kind === "zone" && s.zoneSlug ? ZONE_BY_SLUG.get(s.zoneSlug) : undefined;
    if (!z || s.fixed != null) continue;
    if (!["est", "pst", "cst", "mst"].includes(z.slug)) continue;
    const generic = ZONE_BY_SLUG.get(z.slug === "est" ? "et" : z.slug === "pst" ? "pt" : z.slug === "cst" ? "ct" : "mt");
    const dst = z.counterpart ? ZONE_BY_SLUG.get(z.counterpart) : undefined;
    if (!generic || !dst) continue;
    faqs.push({
      q: `Is ${generic.abbr} the same as ${z.abbr}?`,
      a: `${z.abbr} is the winter (standard) name of ${generic.name} (${generic.abbr}). From March to November the same clocks are called ${dst.abbr}. This converter always uses the one in force on the date you choose.`,
    });
  }

  /* --------------------------------------------------------------- related */

  const reverseSlug = `${p.toKey}-to-${p.fromKey}`;
  const reverseIndexed = isIndexedPair(reverseSlug);
  const reverseHref = reverseIndexed ? `/${reverseSlug}` : null;

  const label = (slug: string) => {
    const q = pairFromKeys(slug.slice(0, slug.indexOf("-to-")), slug.slice(slug.indexOf("-to-") + 4));
    return q ? pairLabelFromSides(q.from, q.to) : slug;
  };
  const toItems = (slugs: string[]) => slugs.map((s) => ({ href: `/${s}`, label: label(s) }));

  const fromGroup = toItems(pairsFrom(p.fromKey, 12, p.slug));
  const toGroup = toItems(pairsTo(p.toKey, 12, p.slug));
  const hourPair = hourPairs().includes(p.slug);
  const hourGroup = hourPair
    ? Array.from({ length: 24 }, (_, h) => ({ href: `${path}/${hourLabel(h)}`, label: `${hourDisplay(h)} ${A} to ${B}` }))
    : [];

  // Neighbouring cities on the same conversion (Abbotsford to BST beside Vancouver to BST and Seattle to BST): the
  // spokes of one place hub link each other, with the city named in every anchor.
  const nearGroups: RelatedGroup[] = [];
  const fromCity = placeOfSide(from);
  const toCity = placeOfSide(to);
  if (fromCity) {
    const items = nearestCities(fromCity, 40)
      .map((q) => `${q.entity}-time-to-${p.toKey}`)
      .filter((s) => s !== p.slug && isIndexedPair(s))
      .slice(0, toCity ? 4 : 8)
      .map((s) => ({ href: `/${s}`, label: label(s) }));
    if (items.length) nearGroups.push({ heading: `${B} from cities near ${fromCity.name}`, items, cols: true });
  }
  if (toCity) {
    const items = nearestCities(toCity, 40)
      .map((q) => `${p.fromKey}-to-${q.entity}-time`)
      .filter((s) => s !== p.slug && isIndexedPair(s))
      .slice(0, fromCity ? 4 : 8)
      .map((s) => ({ href: `/${s}`, label: label(s) }));
    if (items.length) nearGroups.push({ heading: `${A} to cities near ${toCity.name}`, items, cols: true });
  }

  const learnMore: { href: string; label: string }[] = [];
  for (const s of [from, to]) {
    if (s.href) learnMore.push({ href: s.href, label: s.kind === "zone" ? `${tLabel(s)} time zone` : `Current time in ${s.label}` });
  }
  for (const c of [fromCity, toCity]) {
    const country = c ? COUNTRY_BY_SLUG.get(c.countrySlug) : undefined;
    if (country && !learnMore.some((l) => l.href === `/time/${country.slug}`)) learnMore.push({ href: `/time/${country.slug}`, label: `Current time in ${country.short || country.name}` });
  }

  const related: RelatedGroup[] = [];
  if (reverseHref) {
    related.push({ heading: `Convert ${B} to ${A}`, items: [{ href: reverseHref, label: `${B} to ${A}` }], cols: true });
  }
  related.push(...nearGroups);
  if (fromGroup.length) related.push({ heading: `Convert ${A} to other time zones`, items: fromGroup, cols: true });
  if (toGroup.length) related.push({ heading: `Convert other time zones to ${B}`, items: toGroup, cols: true });
  if (hourGroup.length) related.push({ heading: `${A} to ${B} by hour`, items: hourGroup, cols: true });
  if (learnMore.length) related.push({ heading: "Learn more", items: learnMore, cols: true });

  return {
    slug: p.slug,
    path,
    indexed,
    inForceNotes,
    from,
    to,
    A,
    B,
    title: titleText,
    description,
    h1,
    answer,
    crumbs: crumbsFor(p, `${A} to ${B}`),
    intro1,
    intro2,
    // "PST to Germany Time conversion table", not "... Germany Time time conversion table".
    tableHeading: /\btime$/i.test(B) ? `${A} to ${B} conversion table` : `${A} to ${B} time conversion table`,
    tableNote: WORK_NOTE,
    rows,
    tableDate,
    howToHeading: `How to convert ${A} to ${B}`,
    howTo,
    diffHeading: `Time difference between ${A} and ${B}`,
    diffConstant,
    diffLead,
    diffPeriodsList: periods,
    dstHeading: `${A} and ${B} during daylight saving time`,
    dstBullets,
    meetingHeading: `Best time for a meeting between ${A} and ${B}`,
    meetingText,
    faqHeading: `${A} to ${B} FAQ`,
    faqs,
    related,
    reverseHref,
    validUntil: validUntilFor(from, to, now),
    isHourPair: hourPair,
    diffMinutesNow: ab.minutes,
    countryClocks: (["from", "to"] as const).map((w) => countryClocks(p, w, now)).filter((x): x is CountryClocks => x !== null),
    v2: templateV2() ? buildPairValue(p, now) : null,
  };
}

/**
 * "pst" -> "PT". The generic abbreviation is how a large share of readers write
 * the zone, and /pt-to-est/1pm 308s here, so the hour pages have to say "PT"
 * somewhere or they answer a query they never name: "1pm pt to est" is 14,800
 * US searches a month against 14,800 for the PST spelling of the same hour.
 */
const GENERIC_ABBR = new Map<string, string>();
for (const z of ZONES) {
  if (z.kind === "generic" && z.pairAlias) GENERIC_ABBR.set(z.pairAlias, z.abbr);
}
function genericAbbr(s: Side): string | undefined {
  return s.zoneSlug ? GENERIC_ABBR.get(s.zoneSlug) : undefined;
}

/* ---------------------------------------------------------------- buildHour */

export interface HourContent {
  slug: string;
  path: string;
  hour: number;
  label: string; // "9am"
  display: string; // "9 AM"
  indexed: boolean;
  from: Side;
  to: Side;
  A: string;
  B: string;
  title: string;
  description: string;
  h1: string;
  answer: string;
  /**
   * Facts about this hour specifically, between the answer sentence and the
   * converter. Everything on an hour page from the converter down to the
   * first table was identical across all 24 siblings, so after the H1 and the
   * answer -- about fourteen words -- the next sixty were the same on every
   * one of them. That is the region a reader skims and a search engine weighs
   * when it decides which of two dozen near-identical URLs answers "5am pst
   * to est", and it was choosing wrong: the 12am page was being served for
   * 5am queries. These three facts are different on every hour page.
   */
  lead: string;
  crumbs: { name: string; path: string }[];
  otherHeading: string;
  otherRows: { href: string | null; label: string; time: string; abbr: string; shift: number }[];
  quarterHeading: string;
  quarters: string[];
  prevHref: string;
  nextHref: string;
  faqHeading: string;
  faqs: FaqItem[];
  related: RelatedGroup[];
  validUntil: number | null;
  lockedMinutes: number;
  /** Template v2 (src/seo/template-flags.ts): computed per-hour value blocks; null while the flag is off. */
  v2: HourValue | null;
}

/** `9`, `12` — the 12-hour number for quarter-hour headings. */
function h12(h: number): number {
  const hh = ((h % 24) + 24) % 24;
  return hh % 12 === 0 ? 12 : hh % 12;
}

const OTHER_ZONE_SLUGS = [
  "est",
  "cst",
  "mst",
  "pst",
  "utc",
  "gmt",
  "ist",
  "cet",
  "jst",
  "aest",
  "sgt",
  "philippine-time",
];

export function buildHour(p: ParsedPair, hour: number, now: number = Date.now()): HourContent {
  const { from, to } = p;
  const A = tLabel(from);
  const B = tLabel(to);
  const label = hourLabel(hour);
  const display = hourDisplay(hour);
  const path = `/${p.slug}/${label}`;
  const w = wallOf(from, now);
  const c = convertAt(from, to, w.year, w.month, w.day, hour, 0);
  const fromClock = fmtClock(c.fromH, c.fromM);
  const toClock = fmtClock(c.toH, c.toM);
  const shift = shiftWord(c.shift);
  const noonTag = hour === 12 ? " (noon)" : hour === 0 ? " (midnight)" : "";

  // The heading keeps the exact abbreviation for the date in question (PST or
  // PDT); the title restates the same conversion in the generic form, so one
  // string covers both "1pm pst to est" and "1pm pt to est" without claiming
  // anything different -- PT and ET move together, so the clock times are the
  // same either way. Zones with no generic form keep the exact abbreviation.
  const genFrom = genericAbbr(from) ?? c.fromAbbr;
  const genTo = genericAbbr(to) ?? c.toAbbr;
  const titleText = firstThatFits(
    [
      brandTitle(`${label} ${A} to ${B} – ${fromClock} ${genFrom} is ${toClock} ${genTo}`),
      `${label} ${A} to ${B} – ${fromClock} ${genFrom} is ${toClock} ${genTo}`,
      brandTitle(`${label} ${A} to ${B}`),
      `${label} ${A} to ${B}`,
    ],
    60
  );

  const otherRows = OTHER_ZONE_SLUGS.filter((s) => s !== p.fromKey && s !== p.toKey)
    .slice(0, 8)
    .map((slug) => {
      const q = pairFromKeys(p.fromKey, slug);
      if (!q) return null;
      const cc = convertAt(q.from, q.to, w.year, w.month, w.day, hour, 0);
      return {
        href: isIndexedPair(q.slug) ? `/${q.slug}` : null,
        label: tLabel(q.to),
        time: fmtClock(cc.toH, cc.toM),
        abbr: cc.toAbbr,
        shift: cc.shift,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const quarters = [0, 15, 30, 45].map((mi) => {
    const cq = convertAt(from, to, w.year, w.month, w.day, hour, mi);
    return rowText(cq);
  });

  const description = clip(
    `${display} ${A} to ${B}: ${fromClock} ${c.fromAbbr} is ${toClock} ${c.toAbbr}${shift}. Also see ${display} ${A} in ${otherRows
      .slice(0, 4)
      .map((r) => r.label)
      .join(", ")}, plus quarter-hour conversions.`,
    155
  );

  const faqs: FaqItem[] = [
    {
      q: `What is ${display} ${A} in ${B}?`,
      a: `${fromClock} ${c.fromAbbr} is ${toClock} ${c.toAbbr}${shift}.`,
    },
    {
      q: `Is ${display} ${A} the same day in ${B}?`,
      a:
        c.shift === 0
          ? `Yes. ${fromClock} ${c.fromAbbr} and ${toClock} ${c.toAbbr} fall on the same calendar day.`
          : `No. ${fromClock} ${c.fromAbbr} is ${toClock} ${c.toAbbr} on the ${c.shift === 1 ? "next" : "previous"} day.`,
    },
    {
      q: `What is ${display.replace(" ", ":30 ")} ${A} in ${B}?`,
      a: `${quarters[2]}.`,
    },
  ];

  // "1pm pt to est" and friends: the generic zone name for the same clocks.
  for (const s of [from, to]) {
    if (s.kind !== "zone" || !s.zoneSlug) continue;
    const generic = ZONE_BY_SLUG.get(
      { est: "et", pst: "pt", cst: "ct", mst: "mt" }[s.zoneSlug as "est" | "pst" | "cst" | "mst"] ?? ""
    );
    if (!generic) continue;
    faqs.push({
      q: `Is ${display} ${generic.abbr} the same as ${display} ${tLabel(s)}?`,
      a: `${generic.abbr} (${generic.name}) is the year-round name for these clocks, so ${display} ${generic.abbr} means ${display} ${sideAbbr(
        s,
        now
      )} on today's date. ${fromClock} ${c.fromAbbr} is ${toClock} ${c.toAbbr}${shift}.`,
    });
    break;
  }

  // Same date, same engine, same conversion as the answer above: the 24-hour
  // rendering of this hour, the half hour, and the same clock read the other
  // way round. All three carry the hour in forms the answer sentence does not
  // ("17:00", "5:30 PM"), which is also how people type the query.
  //
  // Each of the three states its own day shift rather than inheriting the
  // hour's. Reading PST to EST backwards, midnight EST is 9 PM PST on the
  // PREVIOUS day, and on a half-hour offset such as +5:30 the hour can land
  // on one day and the half hour on the next -- 18:00 is 23:30 the same day,
  // 18:30 is 00:00 the day after.
  const reverse = convertAt(to, from, w.year, w.month, w.day, hour, 0);
  const half = convertAt(from, to, w.year, w.month, w.day, hour, 30);
  const dayNote =
    c.shift === 0
      ? "the same calendar day"
      : c.shift === 1
        ? "the next calendar day"
        : "the previous calendar day";
  const lead =
    `In 24-hour time that is ${fmtClock(c.fromH, c.fromM, false)} ${c.fromAbbr} and ` +
    `${fmtClock(c.toH, c.toM, false)} ${c.toAbbr}, on ${dayNote}. ` +
    `Half past is ${fmtClock(half.fromH, half.fromM)} ${half.fromAbbr} = ` +
    `${fmtClock(half.toH, half.toM)} ${half.toAbbr}${shiftWord(half.shift)}. ` +
    `Read the other way, ${display} ${B} is ${fmtClock(reverse.toH, reverse.toM)} ${reverse.toAbbr}` +
    `${shiftWord(reverse.shift)}.`;

  const prev = (hour + 23) % 24;
  const next = (hour + 1) % 24;

  const parent = buildPair(p, now);
  const v2 = templateV2() ? buildHourValue(p, hour, now) : null;
  // Template v2: the parent pair lists all 24 hours and its own related blocks; an hour page links to its parent,
  // its reverse, the zone pages and the neighbouring hours only, so the 24 siblings stop sharing one long link block.
  const related: RelatedGroup[] = v2
    ? [
        { heading: `Nearby ${A} to ${B} times`, items: v2.neighbours, cols: true },
        { heading: `All ${A} to ${B} times`, items: [{ href: `/${p.slug}`, label: `${A} to ${B} converter and 24-hour table` }], cols: true },
        ...parent.related.filter((g) => g.heading.startsWith(`Convert ${B} to ${A}`) || g.heading === "Learn more"),
      ]
    : [
    {
      heading: `All ${A} to ${B} times`,
      items: Array.from({ length: 24 }, (_, h) => ({
        href: `/${p.slug}/${hourLabel(h)}`,
        label: `${hourDisplay(h)} ${A} to ${B}`,
      })),
      cols: true,
    },
    ...parent.related.filter((g) => !g.heading.endsWith("by hour")),
      ];

  return {
    slug: p.slug,
    path,
    hour,
    label,
    display,
    indexed: isIndexedPair(p.slug) && hourPairs().includes(p.slug),
    from,
    to,
    A,
    B,
    title: titleText,
    description,
    h1: `${display}${noonTag} ${A} to ${B}`,
    answer: `${fromClock} ${c.fromAbbr} is ${toClock} ${c.toAbbr}${shift}.`,
    lead,
    crumbs: [
      { name: "Home", path: "/" },
      { name: "Time zones", path: "/time-zones" },
      { name: `${A} to ${B}`, path: `/${p.slug}` },
      { name: `${display} ${A}`, path },
    ],
    otherHeading: `${display} ${A} in other time zones`,
    otherRows,
    quarterHeading: `Quarter hours: ${display}, ${h12(hour)}:15, ${h12(hour)}:30 and ${h12(hour)}:45 ${A}`,
    quarters,
    prevHref: `/${p.slug}/${hourLabel(prev)}`,
    nextHref: `/${p.slug}/${hourLabel(next)}`,
    faqHeading: `${display} ${A} to ${B} FAQ`,
    faqs,
    related,
    validUntil: validUntilFor(from, to, now),
    lockedMinutes: hour * 60,
    v2,
  };
}

export { zoneNote };
