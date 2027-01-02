/**
 * Engine page changes: one change set the content hub asked for on ONE page (an engine repo task of type
 * page_change or internal_links), judged by the engine 28 days after it ships (rulebook 11.1, 11.2 rules 2 and 3).
 *
 * Why a file of its own. Every page of a family is built from the same sources, and seo/content-dates.json dates a
 * family by its sources (scripts/content-dates.mjs). A change set that the engine scoped to one page must not move
 * the dateModified, the "Updated" line and the sitemap lastmod of the thousands of pages that did not change (GR-36),
 * so this file is deliberately NOT a content-dates source. The pages it changes keep their family date.
 *
 * Every number in a section comes from the engine at render time (offsets, abbreviations, conversions, clock-change
 * dates); the words around them are the ones the task gave. Each builder states the facts its sentences rest on and
 * returns null when the tz database no longer supports one (a zone that starts or stops daylight saving time), so a
 * section can disappear but never say something false. tests/page-changes.test.ts pins today's text.
 *
 * Never put the answer-first text, the title, the H1, the URL or the intro here: a section is added after the page's
 * own conversion text, and those stay as the template renders them. SERVER ONLY.
 */
import { sideFor } from "@/engine/entities";
import { diffPeriods, instantOf, wallOf, type Period } from "@/engine/pair";
import { abbrFor, type Side } from "@/engine/side";
import {
  fmtClock,
  fmtDate,
  fmtDuration,
  fmtOffset,
  fmtShift,
  genericZoneName,
  hourDisplay,
  isDst,
  nextTransition,
  offsetMinutes,
  previousTransition,
  seasonalOffsets,
  transitionWall,
  transitionsInYear,
  wallTime,
  zonedToUtc,
  type Transition,
} from "@/engine/tz";
import { ZONE_BY_SLUG } from "@/data/zones";

export interface PageSection {
  /** The question, rendered as the section's H2. */
  heading: string;
  /** The answer, one paragraph; it opens with the direct answer. */
  text: string;
  /** An optional table after the paragraph, when the task asks for one: column heads, then rows of cells. */
  table?: { caption: string; head: string[]; rows: string[][] };
}

/** One sentence the engine asked to replace on one page: `from` is the template's text today, `to` the task's. */
export interface PageRewrite {
  from: string;
  to: string;
}

/* ------------------------------------------------------------------ helpers */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ORDINALS = ["first", "second", "third", "fourth"];
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

function side(key: string): Side {
  const s = sideFor(key);
  if (!s) throw new Error(`page-changes: unknown side ${key}`);
  return s;
}

/** Winter (standard) and summer (daylight) offsets in minutes; summer equals winter for a zone without DST. */
function seasons(tz: string, year: number): { winter: number; summer: number; dst: boolean } {
  const { std, dst } = seasonalOffsets(tz, year);
  return { winter: std, summer: dst ?? std, dst: dst !== null };
}

/** Instants in the middle of the northern winter and summer of `year`. */
const midWinter = (year: number) => Date.UTC(year, 0, 15, 12);
const midSummer = (year: number) => Date.UTC(year, 6, 15, 12);

/** A wall time `h:m` at offset `fromOff`, read at offset `toOff`: the hour, minute and day shift (+1 next day). */
function shiftClock(h: number, m: number, fromOff: number, toOff: number): { h: number; m: number; day: number } {
  const total = h * 60 + m + (toOff - fromOff);
  const day = Math.floor(total / 1440);
  const rem = total - day * 1440;
  return { h: Math.floor(rem / 60), m: rem % 60, day };
}

/** `9 pm`, `4:30 am`, `12 pm` (the task's spoken form). */
function clock(h: number, m: number): string {
  const ap = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? ":" + String(m).padStart(2, "0") : ""} ${ap}`;
}

/** `12 pm (noon)`, `midnight (12 am)`, else clock(). */
function clockNamed(h: number, m: number): string {
  if (h === 12 && m === 0) return "12 pm (noon)";
  if (h === 0 && m === 0) return "midnight (12 am)";
  return clock(h, m);
}

/** `14:00` */
const clock24 = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

const nextDay = (day: number) => (day === 1 ? " the next day" : day === -1 ? " the previous day" : "");

/** `one hour`, `two hours` for whole hours up to twelve; fmtDuration otherwise. */
function spelledHours(min: number): string {
  const a = Math.abs(min);
  if (a % 60 === 0 && a / 60 <= 12) return `${WORDS[a / 60]} ${a === 60 ? "hour" : "hours"}`;
  return fmtDuration(a);
}

/** `9 hour` as an adjective (`a 9 hour gap`); null when the gap is not a whole number of hours. */
const hourAdjective = (min: number) => (Math.abs(min) % 60 === 0 ? `${Math.abs(min) / 60} hour` : null);

/** `the last Sunday in October`: the rule a clock change follows, read from the change's local date. */
function ruleDay(tz: string, at: number): string {
  const w = wallTime(tz, at - 60_000);
  const daysInMonth = new Date(Date.UTC(w.year, w.month, 0)).getUTCDate();
  const nth = w.day + 7 > daysInMonth ? "last" : ORDINALS[Math.ceil(w.day / 7) - 1];
  const weekday = { Sun: "Sunday", Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday" }[w.weekday];
  return `the ${nth} ${weekday} in ${MONTHS[w.month - 1]}`;
}

/** The last year (from `year` back to 1970) in which `tz` changed its clocks, or null. */
function lastChangeYear(tz: string, year: number): number | null {
  for (let y = year; y >= 1970; y--) if (transitionsInYear(tz, y).length) return y;
  return null;
}

/**
 * The weeks in which `from` and `to` are not at their usual gap (the two regions change clocks on different dates),
 * in the first year from this one that still has such a week ahead of `now`.
 */
function offWeeks(from: Side, to: Side, now: number): { year: number; usual: number; odd: Period[] } | null {
  const y0 = wallOf(from, now).year;
  for (const year of [y0, y0 + 1]) {
    const periods = diffPeriods(from, to, year);
    const usual = periods[0].minutes;
    const odd = periods.filter((p) => p.minutes !== usual);
    if (odd.some((p) => p.end > now)) return { year, usual, odd };
  }
  return null;
}

const dayMonth = (p: Period, end: boolean) => {
  const w = end ? p.endWall : p.startWall;
  return `${w.day} ${MONTHS[w.month - 1]}`;
};


/** `9:00 AM`, `12:30 PM` (the engine's clock format) for a shifted sample time. */
const hm = (c: { h: number; m: number }) => fmtClock(c.h, c.m);

/** ` the next day` / ` the previous day`, else `same` (` the same day` where the task says it). */
const dayOr = (day: number, same = "") => nextDay(day) || same;

/** True when `tz` has no clock change in `year` or the year after. */
const steady = (tz: string, year: number) => !transitionsInYear(tz, year).length && !transitionsInYear(tz, year + 1).length;

/** `28 Mar 2027`: the date of a clock change on the calendar of the zone that changes. */
const changeDate = (t: Transition) => fmtDate(transitionWall(t));

/**
 * The next `count` changes of the gap between `a` and `b` (either side's clock change) after `now`, each with the
 * new gap in minutes (`b` ahead of `a` is positive) and the date on the changing side's calendar.
 */
function gapChanges(a: Side, b: Side, now: number, count: number): { date: string; gap: number }[] {
  const out: { date: string; gap: number }[] = [];
  const cursor = { a: now, b: now };
  let gap = offsetMinutes(b.tz, now) - offsetMinutes(a.tz, now);
  while (out.length < count) {
    const ta = nextTransition(a.tz, cursor.a);
    const tb = nextTransition(b.tz, cursor.b);
    const t = ta && (!tb || ta.at <= tb.at) ? ta : tb;
    if (!t) break;
    if (t === ta) cursor.a = t.at;
    else cursor.b = t.at;
    const next = offsetMinutes(b.tz, t.at) - offsetMinutes(a.tz, t.at);
    if (next !== gap) out.push({ date: changeDate(t), gap: next });
    gap = next;
  }
  return out;
}

/** `2:00 to 3:00 PM`, `11:00 AM to 12:00 PM`: a 12-hour range that says AM or PM once when both ends share it. */
function clockRange(a: { h: number; m: number }, b: { h: number; m: number }): string {
  const x = hm(a);
  const y = hm(b);
  return x.slice(-2) === y.slice(-2) ? `${x.slice(0, -3)} to ${y}` : `${x} to ${y}`;
}

/** True when `a` and `b` keep one gap all through `year` (both change clocks on the same dates, or neither does). */
const oneGap = (a: Side, b: Side, year: number) => diffPeriods(a, b, year).length === 1;

/* ------------------------------------------- helpers for the 2 Jan 2027 tasks */

const CHICAGO = "America/Chicago";
const NEW_YORK = "America/New_York";
const LONDON = "Europe/London";
const BERLIN = "Europe/Berlin";
const KOLKATA = "Asia/Kolkata";
const BRISBANE = "Australia/Brisbane";

/** `15 January 2027` */
const longDate = (y: number, mo: number, d: number) => `${d} ${MONTHS[mo - 1]} ${y}`;

/** `1:00 PM`, and `12:00 noon` where the task says it. */
const noonClock = (h: number, m: number) => (h === 12 && m === 0 ? "12:00 noon" : fmtClock(h, m));

/** The wall clock of `tz` at the instant that is `h:m` on `y-mo-d` in `fromTz`, with the day shift (-1, 0, +1). */
function clockAt(fromTz: string, y: number, mo: number, d: number, h: number, m: number, tz: string) {
  const at = zonedToUtc(fromTz, y, mo, d, h, m);
  const w = wallTime(tz, at);
  const day = Math.round((Date.UTC(w.year, w.month - 1, w.day) - Date.UTC(y, mo - 1, d)) / 86_400_000);
  return { h: w.hour, m: w.minute, day, at };
}

/** The overlap in minutes of 9 AM to 5 PM at two fixed offsets (minutes east of UTC). */
const workdayOverlap = (a: number, b: number) => Math.max(0, Math.min(1020 - a, 1020 - b) - Math.max(540 - a, 540 - b));

/** `the first Sunday of November` from ruleDay's `the first Sunday in November`. */
const ruleOf = (tz: string, at: number) => ruleDay(tz, at).replace(" in ", " of ");

/** The first day on which a daily `h:m` clock time in `tz` falls after the change `t`, as a UTC calendar date. */
function firstDayAfter(tz: string, t: Transition, h: number, m: number): { y: number; mo: number; d: number } {
  const w = transitionWall(t);
  const sameDay = zonedToUtc(tz, w.year, w.month, w.day, h, m) >= t.at;
  const x = new Date(Date.UTC(w.year, w.month - 1, w.day + (sameDay ? 0 : 1)));
  return { y: x.getUTCFullYear(), mo: x.getUTCMonth() + 1, d: x.getUTCDate() };
}

/** The calendar day before `x`. */
function dayBefore(x: { y: number; mo: number; d: number }): { y: number; mo: number; d: number } {
  const p = new Date(Date.UTC(x.y, x.mo - 1, x.d - 1));
  return { y: p.getUTCFullYear(), mo: p.getUTCMonth() + 1, d: p.getUTCDate() };
}

/* ----------------------------------------------------------------- sections */

type Builder = (now: number) => PageSection | null;

const SECTIONS: Record<string, Builder> = {
  // Engine task 347: '12pm uk time to ist' (position 9.82).
  "/uk-time-to-ist": (now) => {
    const uk = side("uk-time");
    const ist = side("ist");
    const year = wallOf(uk, now).year;
    const u = seasons(uk.tz, year);
    const i = seasons(ist.tz, year);
    if (!u.dst || i.dst) return null;
    const w = shiftClock(12, 0, u.winter, i.winter);
    const s = shiftClock(12, 0, u.summer, i.summer);
    return {
      heading: "What is 12 pm UK time in India?",
      text:
        `It is ${clock(w.h, w.m)}${nextDay(w.day)} in India in winter, when the UK uses Greenwich Mean Time (${fmtOffset(u.winter)}), ` +
        `and ${clock(s.h, s.m)}${nextDay(s.day)} in summer, when the UK uses British Summer Time (${fmtOffset(u.summer)}). ` +
        `India Standard Time (${fmtOffset(i.winter)}) does not change during the year.`,
    };
  },
  // Engine task 348: 'central time zone' on /nigeria-time-to-cst (position 7).
  "/nigeria-time-to-cst": (now) => {
    const ng = side("nigeria-time");
    const ct = side("cst");
    const year = wallOf(ng, now).year;
    const n = seasons(ng.tz, year);
    const c = seasons(ct.tz, year);
    if (n.dst || !c.dst) return null;
    const w = shiftClock(9, 0, c.winter, n.winter);
    const s = shiftClock(9, 0, c.summer, n.summer);
    return {
      heading: "How many hours is Nigeria ahead of the US Central Time Zone?",
      text:
        `Nigeria uses West Africa Time (${abbrFor(ng.tz, midWinter(year))}, ${fmtOffset(n.winter)}) all year and does not change its clocks. ` +
        `It is ${fmtDuration(n.winter - c.winter)} ahead of Central Standard Time (${fmtOffset(c.winter)}) and ${fmtDuration(n.summer - c.summer)} ahead of Central Daylight Time (${fmtOffset(c.summer)}), ` +
        `so 9 am in Chicago is ${clock(w.h, w.m)}${nextDay(w.day)} in Lagos in winter and ${clock(s.h, s.m)}${nextDay(s.day)} in summer.`,
    };
  },
  // Engine task 349: '1:30 pm german time to ist' (position 9.45).
  "/germany-time-to-india-time": (now) => {
    const de = side("germany-time");
    const india = side("india-time");
    const year = wallOf(de, now).year;
    const g = seasons(de.tz, year);
    const i = seasons(india.tz, year);
    if (!g.dst || i.dst) return null;
    const w = shiftClock(13, 30, g.winter, i.winter);
    const s = shiftClock(13, 30, g.summer, i.summer);
    return {
      heading: "What is 1:30 pm German time in India?",
      text:
        `It is ${clock(w.h, w.m)}${nextDay(w.day)} in India in winter: India Standard Time (${fmtOffset(i.winter)}) is ${fmtDuration(i.winter - g.winter)} ahead of Central European Time (${fmtOffset(g.winter)}). ` +
        `In summer, when Germany uses ${abbrFor(de.tz, midSummer(year))} (${fmtOffset(g.summer)}), the gap is ${fmtDuration(i.summer - g.summer)} and 1:30 pm in Germany is ${clock(s.h, s.m)}${nextDay(s.day)} in India.`,
    };
  },
  // Engine task 350: '11pm gmt to germany time' (position 9.63).
  "/gmt-to-germany-time": (now) => {
    const gmt = side("gmt");
    const de = side("germany-time");
    const year = wallOf(de, now).year;
    const z = seasons(gmt.tz, year);
    const g = seasons(de.tz, year);
    if (z.dst || !g.dst) return null;
    const w = shiftClock(23, 0, z.winter, g.winter);
    const s = shiftClock(23, 0, z.summer, g.summer);
    return {
      heading: "What is 11 pm GMT in Germany?",
      text:
        `It is ${clockNamed(w.h, w.m)}${nextDay(w.day)} in Germany in winter, when Germany uses ${abbrFor(de.tz, midWinter(year))} (${fmtOffset(g.winter)}), ` +
        `and ${clockNamed(s.h, s.m)}${nextDay(s.day)} in summer, when Germany uses ${abbrFor(de.tz, midSummer(year))} (${fmtOffset(g.summer)}). ` +
        `GMT itself never changes: it is ${fmtOffset(z.winter)} all year.`,
    };
  },
  // Engine task 351: '7 am pst' on /pst-to-brazil-time (position 11.29).
  "/pst-to-brazil-time": (now) => {
    const pt = side("pst");
    const br = side("brazil-time");
    const year = wallOf(pt, now).year;
    const p = seasons(pt.tz, year);
    const b = seasons(br.tz, year);
    const lastChange = lastChangeYear(br.tz, year);
    if (!p.dst || b.dst || lastChange === null) return null;
    const w = shiftClock(7, 0, p.winter, b.winter);
    const s = shiftClock(7, 0, p.summer, b.summer);
    return {
      heading: "What is 7 am PST in Brazil?",
      text:
        `It is ${clockNamed(w.h, w.m)}${nextDay(w.day)} in Brasília. Brasília Time (${fmtOffset(b.winter)}) is ${fmtDuration(b.winter - p.winter)} ahead of Pacific Standard Time (${fmtOffset(p.winter)}). ` +
        `Brazil has not used daylight saving time since ${lastChange}, so when the US West Coast is on ${abbrFor(pt.tz, midSummer(year))} the gap is ${fmtDuration(b.summer - p.summer)} and 7 am ${abbrFor(pt.tz, midSummer(year))} is ${clockNamed(s.h, s.m)}${nextDay(s.day)} in Brasília.`,
    };
  },
  // Engine task 352: '3pm pst to ist' on the 12 pm hour page (position 4.33).
  "/pst-to-ist/12pm": (now) => {
    const pt = side("pst");
    const ist = side("ist");
    const year = wallOf(pt, now).year;
    const p = seasons(pt.tz, year);
    const i = seasons(ist.tz, year);
    if (!p.dst || i.dst) return null;
    const pdt = abbrFor(pt.tz, midSummer(year));
    const w = shiftClock(15, 0, p.winter, i.winter);
    const s = shiftClock(15, 0, p.summer, i.summer);
    return {
      heading: "What is 3 pm PST in India?",
      text:
        `It is ${clock(w.h, w.m)}${nextDay(w.day)} in India. India Standard Time (${fmtOffset(i.winter)}) is ${fmtDuration(i.winter - p.winter)} ahead of Pacific Standard Time (${fmtOffset(p.winter)}); ` +
        `India does not change its clocks, so when the US West Coast is on ${pdt} (${fmtOffset(p.summer)}) the gap is ${fmtDuration(i.summer - p.summer)} and 3 pm ${pdt} is ${clock(s.h, s.m)} ${abbrFor(ist.tz, midSummer(year))}${nextDay(s.day)}.`,
    };
  },
  // Engine task 353: '12 pm cst in deutschland' on /germany-time-to-cst (position 9.5).
  "/germany-time-to-cst": (now) => {
    const de = side("germany-time");
    const ct = side("cst");
    const year = wallOf(de, now).year;
    const g = seasons(de.tz, year);
    const c = seasons(ct.tz, year);
    const weeks = offWeeks(ct, de, now);
    if (!g.dst || !c.dst || !weeks || !weeks.odd.length) return null;
    const odd = weeks.odd[0].minutes;
    // The off weeks are the ones where the US is on daylight saving time and Europe is not: CDT against CET.
    if (odd !== g.winter - c.summer) return null;
    const w = shiftClock(12, 0, c.winter, g.winter);
    const x = shiftClock(12, 0, c.summer, g.winter);
    return {
      heading: "What is 12 pm CST in Germany?",
      text:
        `It is ${clock(w.h, w.m)}${nextDay(w.day)} in Germany. Central Standard Time (${fmtOffset(c.winter)}) is ${fmtDuration(g.winter - c.winter)} behind Central European Time (${fmtOffset(g.winter)}); ` +
        `in the weeks when the US is already on daylight saving time and Europe is not, the gap is ${fmtDuration(odd)} and 12 pm ${abbrFor(ct.tz, midSummer(year))} is ${clock(x.h, x.m)}${nextDay(x.day)} in Germany.`,
    };
  },
  // Engine task 354: '6pm pt in germany' (position 10.32).
  "/pst-to-germany-time": (now) => {
    const pt = side("pst");
    const de = side("germany-time");
    const year = wallOf(pt, now).year;
    const p = seasons(pt.tz, year);
    const g = seasons(de.tz, year);
    const weeks = offWeeks(pt, de, now);
    if (!p.dst || !g.dst || !weeks || !weeks.odd.length) return null;
    const gapWinter = hourAdjective(g.winter - p.winter);
    if (!gapWinter) return null;
    const w = shiftClock(18, 0, p.winter, g.winter);
    const s = shiftClock(18, 0, p.summer, g.summer);
    const x = shiftClock(18, 0, 0, weeks.odd[0].minutes);
    const same = w.h === s.h && w.m === s.m && w.day === s.day;
    return {
      heading: "What is 6 pm PT in Germany?",
      text:
        `In winter it is ${clock(w.h, w.m)}${nextDay(w.day)} in Germany (PST is ${fmtOffset(p.winter)}, ${abbrFor(de.tz, midWinter(year))} is ${fmtOffset(g.winter)}, a ${gapWinter} gap). ` +
        `In summer, with ${abbrFor(pt.tz, midSummer(year))} (${fmtOffset(p.summer)}) and ${abbrFor(de.tz, midSummer(year))} (${fmtOffset(g.summer)}), it is ${same ? "still " : ""}${clock(s.h, s.m)}${nextDay(s.day)}; ` +
        `only in the weeks the two regions change clocks on different dates is it ${clock(x.h, x.m)}${nextDay(x.day)}.`,
    };
  },
  // Engine task 355: '12 pm pst in deutschland' on /pst-to-berlin-time (position 9.33).
  "/pst-to-berlin-time": (now) => {
    const pt = side("pst");
    const berlin = side("berlin-time");
    const year = wallOf(pt, now).year;
    const p = seasons(pt.tz, year);
    const b = seasons(berlin.tz, year);
    const weeks = offWeeks(pt, berlin, now);
    if (!p.dst || !b.dst || !weeks || !weeks.odd.length) return null;
    // "For most of the year": winter and summer give the same gap, and only the off weeks differ.
    if (b.winter - p.winter !== b.summer - p.summer || weeks.usual !== b.winter - p.winter) return null;
    const odd = weeks.odd[0].minutes;
    if (weeks.odd.some((o) => o.minutes !== odd)) return null;
    const w = shiftClock(12, 0, p.winter, b.winter);
    const ranges = weeks.odd.map((o) => `from ${dayMonth(o, false)} to ${dayMonth(o, true)}`).join(" and ");
    return {
      heading: "What is 12 pm PST in Germany?",
      text:
        `It is ${clock(w.h, w.m)}${nextDay(w.day)} in Berlin. Germany is ${fmtDuration(weeks.usual)} ahead of Pacific Standard Time for most of the year, ` +
        `but only ${fmtDuration(odd)} ahead in the weeks when the US and Europe change their clocks on different dates: in ${weeks.year} ${ranges}.`,
    };
  },
  // Engine task 356: 'november 12th between 13:00 utc and 15:00 utc' on /utc-to-poland-time (position 4.6).
  "/utc-to-poland-time": (now) => {
    const utc = side("utc");
    const pl = side("poland-time");
    const year = wallOf(pl, now).year;
    const u = seasons(utc.tz, year);
    const p = seasons(pl.tz, year);
    if (u.dst || !p.dst) return null;
    const nov = offsetMinutes(pl.tz, Date.UTC(year, 10, 12, 12)) - u.winter;
    const changes = transitionsInYear(pl.tz, year);
    const back = changes.find((t) => t.to < t.from);
    const forward = changes.find((t) => t.to > t.from);
    if (!back || !forward || nov !== p.winter - u.winter) return null;
    const a = shiftClock(13, 0, u.winter, u.winter + nov);
    const z = shiftClock(15, 0, u.winter, u.winter + nov);
    return {
      heading: "What is 13:00 to 15:00 UTC in Poland in November?",
      text:
        `It is ${clock24(a.h, a.m)} to ${clock24(z.h, z.m)} in Poland. From ${ruleDay(pl.tz, back.at)} to ${ruleDay(pl.tz, forward.at)}, ` +
        `Poland uses Central European Time (${abbrFor(pl.tz, midWinter(year))}, ${fmtOffset(p.winter)}), so you add ${spelledHours(p.winter - u.winter)} to UTC; ` +
        `in summer, Central European Summer Time (${abbrFor(pl.tz, midSummer(year))}, ${fmtOffset(p.summer)}) adds ${spelledHours(p.summer - u.summer).replace(/ hours?$/, "")}.`,
    };
  },
  // Engine task 422: '7pm aedt to melbourne time' and its sibling AEDT queries (positions 7 to 8).
  "/aest-to-melbourne-time": (now) => {
    const nsw = side("aest");
    const mel = side("melbourne-time");
    const off = offsetMinutes(mel.tz, now);
    // Only while Melbourne keeps daylight saving time and New South Wales shows the same clock.
    if (!isDst(mel.tz, now) || offsetMinutes(nsw.tz, now) !== off) return null;
    const back = nextTransition(mel.tz, now);
    const nswBack = nextTransition(nsw.tz, now);
    if (!back || !nswBack || back.to >= back.from) return null;
    if (changeDate(back) !== changeDate(nswBack) || nswBack.from !== back.from || nswBack.to !== back.to) return null;
    const dst = abbrFor(mel.tz, now);
    const std = abbrFor(mel.tz, back.at);
    const date = changeDate(back);
    const local = transitionWall(back);
    const x = shiftClock(19, 0, off, off);
    return {
      heading: `Is ${dst} the same as Melbourne time?`,
      text:
        `Yes, until ${date}. Melbourne keeps ${dst} (${fmtOffset(off)}) now, so ${fmtClock(19, 0)} ${dst} is ${hm(x)} in Melbourne, and any ${dst} time you enter shows the same clock time in Melbourne. ` +
        `On ${date} at ${fmtClock(local.hour, local.minute, false)} local time Melbourne's clocks go back ${fmtShift(back.from, back.to)} to ${std} (${fmtOffset(back.to)}); ` +
        `New South Wales changes on the same date, so the two still match.`,
    };
  },
  // Engine task 424: '6am ct' on the 6 am hour page (positions 7 to 10).
  "/cst-to-ist/6am": (now) => {
    const ct = side("cst");
    const ist = side("ist");
    const year = wallOf(ct, now).year;
    const c = seasons(ct.tz, year);
    if (!c.dst || !steady(ist.tz, year)) return null;
    const prev = previousTransition(ct.tz, now);
    const next = nextTransition(ct.tz, now);
    const after = next && nextTransition(ct.tz, next.at);
    if (!prev || !next || !after) return null;
    // The standard and the daylight period: the one in force now, and the one that follows it.
    const onStd = offsetMinutes(ct.tz, now) === c.winter;
    const [std, dst] = onStd ? [[prev, next], [next, after]] : [[next, after], [prev, next]];
    if (std[0].to !== c.winter || dst[0].to !== c.summer) return null;
    const i = offsetMinutes(ist.tz, now);
    const w = shiftClock(6, 0, c.winter, i);
    const s = shiftClock(6, 0, c.summer, i);
    const CT = genericZoneName(ct.tz, now);
    const IST = abbrFor(ist.tz, now);
    return {
      heading: `What is ${hourDisplay(6)} ${CT} in ${IST}?`,
      text:
        `It depends on which Central clock is in force. ` +
        `While Central Time is on ${abbrFor(ct.tz, std[0].at)} (${changeDate(std[0])} to ${changeDate(std[1])}), ${fmtClock(6, 0)} ${CT} is ${hm(w)} ${IST}${dayOr(w.day, " the same day")}. ` +
        `While it is on ${abbrFor(ct.tz, dst[0].at)} (${changeDate(dst[0])} – ${changeDate(dst[1])}), ${fmtClock(6, 0)} ${CT} is ${hm(s)} ${IST}${dayOr(s.day)}. ` +
        `India does not change its clocks, so only the Central side moves.`,
    };
  },
  // Engine task 425: '4:00 kst' on /kst-to-ireland-time (position 4).
  "/kst-to-ireland-time": (now) => {
    const kst = side("kst");
    const ie = side("ireland-time");
    const year = wallOf(ie, now).year;
    if (!steady(kst.tz, year) || !seasons(ie.tz, year).dst) return null;
    const k = offsetMinutes(kst.tz, now);
    const i = offsetMinutes(ie.tz, now);
    const change = nextTransition(ie.tz, now);
    if (!change || k - i <= 0 || k - change.to <= 0) return null;
    const KST = abbrFor(kst.tz, now);
    const a = shiftClock(4, 0, k, i);
    const b = shiftClock(16, 0, k, i);
    return {
      heading: `What is 4:00 ${KST} in Ireland?`,
      text:
        `${fmtClock(4, 0)} ${KST} is ${hm(a)}${dayOr(a.day, " the same day")} in Ireland, and ${fmtClock(16, 0)} ${KST} is ${hm(b)}${dayOr(b.day, " the same day")} in Ireland, ` +
        `while Ireland is on ${isDst(ie.tz, now) ? "summer" : "winter"} time (${fmtOffset(i)}, ${fmtDuration(k - i)} behind ${KST}). ` +
        `From ${changeDate(change)} Ireland's clocks go ${change.to > change.from ? "forward" : "back"} and the gap is ${fmtDuration(k - change.to)}. Korea does not change its clocks.`,
    };
  },
  // Engine task 426: '7pm aest to germany time' and its evening and morning siblings (positions 5.7 to 6.3).
  "/aest-to-germany-time": (now) => {
    const au = side("aest");
    const de = side("germany-time");
    const a = offsetMinutes(au.tz, now);
    const g = offsetMinutes(de.tz, now);
    const gap = a - g;
    // Sydney ahead by whole hours, so the hour `gap` in Sydney is midnight in Germany and the hour before it is the previous day.
    if (gap <= 0 || gap % 60 !== 0 || gap > 12 * 60) return null;
    const changes = gapChanges(de, au, now, 2);
    if (changes.length < 2) return null;
    const A = abbrFor(au.tz, now);
    const G = abbrFor(de.tz, now);
    const cut = gap / 60;
    const r = (h: number) => shiftClock(h, 0, a, g);
    const [r19, r16, r12, mid, prev] = [r(19), r(16), r(12), r(cut), r(cut - 1)];
    if ([r19, r16, r12, mid].some((x) => x.day !== 0) || prev.day !== -1) return null;
    return {
      heading: `What is ${hourDisplay(19)} ${au.label} in Germany?`,
      text:
        `Right now Sydney is on ${A} and Germany on ${G}, ${fmtDuration(gap)} apart: ${fmtClock(19, 0)} ${A} is ${hm(r19)} ${G} the same day, ` +
        `${fmtClock(16, 0)} ${A} is ${hm(r16)} ${G}, ${fmtClock(12, 0)} ${A} is ${hm(r12)} ${G}, and ${fmtClock(cut, 0)} ${A} is midnight (${hm(mid)} ${G}). ` +
        `Before ${hourDisplay(cut)} in Sydney it is still the previous day in Germany: ${fmtClock(cut - 1, 0)} ${A} is ${hm(prev)} ${G} (previous day). ` +
        `The gap changes to ${fmtDuration(changes[0].gap)} on ${changes[0].date} and to ${fmtDuration(changes[1].gap)} on ${changes[1].date}.`,
    };
  },
  // Engine task 427: '3 pm ist to spain time' and its afternoon siblings (positions 8.7 to 10.3).
  "/ist-to-spain-time": (now) => {
    const ist = side("ist");
    const es = side("spain-time");
    const year = wallOf(es, now).year;
    if (!steady(ist.tz, year)) return null;
    const i = offsetMinutes(ist.tz, now);
    const s = offsetMinutes(es.tz, now);
    const change = nextTransition(es.tz, now);
    if (!change || i - s <= 0 || i - change.to <= 0) return null;
    const IST = abbrFor(ist.tz, now);
    const S = abbrFor(es.tz, now);
    const r = (h: number) => {
      const x = shiftClock(h, 0, i, s);
      return `${hm(x)}${nextDay(x.day)}`;
    };
    const eq = (h: number) => `${fmtClock(h, 0)} ${IST} = ${r(h)} ${S}`;
    return {
      heading: `What is ${hourDisplay(15)} ${IST} in Spain?`,
      text:
        `${fmtClock(15, 0)} ${IST} is ${r(15)} in Spain (${S}) right now, ${fmtDuration(i - s)} behind India. ` +
        `The same rule gives ${eq(16)}, ${eq(17)}, ${eq(19)} and ${eq(21)}. ` +
        `From ${changeDate(change)} Spain moves to ${abbrFor(es.tz, change.at)} and the gap is ${fmtDuration(i - change.to)}; India does not change its clocks.`,
    };
  },
  // Engine task 428: 'cet to ksa' and 'cet to saudi time' (positions 7.4 to 8.6).
  "/cet-to-riyadh-time": (now) => {
    const cet = side("cet");
    const ksa = side("riyadh-time");
    const year = wallOf(ksa, now).year;
    if (!steady(ksa.tz, year)) return null;
    const c = offsetMinutes(cet.tz, now);
    const k = offsetMinutes(ksa.tz, now);
    const change = nextTransition(cet.tz, now);
    if (!change || k - c <= 0 || k - change.to <= 0) return null;
    const C = abbrFor(cet.tz, now);
    const r = (h: number) => {
      const x = shiftClock(h, 0, c, k);
      return `${hm(x)}${nextDay(x.day)}`;
    };
    return {
      heading: `What is ${cet.label} in KSA time?`,
      text:
        `Saudi Arabia (KSA, ${ksa.tz}) is ${fmtDuration(k - c)} ahead of ${C} right now and does not change its clocks: ` +
        `${fmtClock(9, 0)} ${C} is ${r(9)} in KSA, ${fmtClock(11, 0)} ${C} is ${r(11)}, and ${fmtClock(20, 0)} ${C} is ${r(20)}. ` +
        `From ${changeDate(change)} Europe moves to ${abbrFor(cet.tz, change.at)} and KSA is ${fmtDuration(k - change.to)} ahead.`,
    };
  },
  // Engine task 429: '9 am brazil time to ist' and its siblings (positions 8 to 9.3).
  "/brazil-time-to-india-time": (now) => {
    const br = side("brazil-time");
    const india = side("india-time");
    const year = wallOf(br, now).year;
    if (!steady(br.tz, year) || !steady(india.tz, year)) return null;
    const b = offsetMinutes(br.tz, now);
    const i = offsetMinutes(india.tz, now);
    if (i - b <= 0) return null;
    const B = abbrFor(br.tz, now);
    const I = abbrFor(india.tz, now);
    const [r9, r7, r18] = [9, 7, 18].map((h) => shiftClock(h, 0, b, i));
    return {
      heading: `What is ${hourDisplay(9)} Brazil time in ${I}?`,
      text:
        `${fmtClock(9, 0)} in Brasília time (${B}) is ${hm(r9)} ${I}${dayOr(r9.day, " the same day")}: India is ${fmtDuration(i - b)} ahead all year, because neither country changes its clocks. ` +
        `${fmtClock(7, 0)} ${B} is ${hm(r7)} ${I}${dayOr(r7.day)}, and ${fmtClock(18, 0)} ${B} is ${hm(r18)} ${I}${dayOr(r18.day)}.`,
    };
  },
  // Engine task 430: 'saudi arabia time' and 'X ksa' queries (positions 9.7 to 11).
  "/india-time-to-saudi-arabia-time": (now) => {
    const india = side("india-time");
    const sa = side("saudi-arabia-time");
    const year = wallOf(india, now).year;
    if (!steady(india.tz, year) || !steady(sa.tz, year)) return null;
    const i = offsetMinutes(india.tz, now);
    const k = offsetMinutes(sa.tz, now);
    if (i - k <= 0) return null;
    const I = abbrFor(india.tz, now);
    const a = shiftClock(12, 30, k, i);
    const b = shiftClock(13, 30, k, i);
    const back = shiftClock(15, 0, i, k);
    return {
      heading: `What is ${fmtClock(12, 30)} KSA in India?`,
      text:
        `${fmtClock(12, 30)} in Saudi Arabia (KSA) is ${hm(a)} ${I}${dayOr(a.day)}, and ${fmtClock(13, 30)} KSA is ${hm(b)} ${I}${dayOr(b.day)}: ` +
        `India is ${fmtDuration(i - k)} ahead of Saudi Arabia all year, because neither country changes its clocks. ` +
        `The other way, ${fmtClock(15, 0)} ${I} is ${hm(back)}${dayOr(back.day)} in KSA.`,
    };
  },
  // Engine task 431: 'brisbane time to ist' and its siblings (positions 9.8 to 10.3).
  "/ist-to-brisbane-time": (now) => {
    const ist = side("ist");
    const bne = side("brisbane-time");
    const year = wallOf(bne, now).year;
    if (!steady(ist.tz, year) || !steady(bne.tz, year)) return null;
    const i = offsetMinutes(ist.tz, now);
    const q = offsetMinutes(bne.tz, now);
    if (q - i <= 0) return null;
    const IST = abbrFor(ist.tz, now);
    const a = shiftClock(13, 30, q, i);
    const b = shiftClock(16, 30, q, i);
    return {
      heading: `What is Brisbane time in ${IST}?`,
      text:
        `Subtract ${fmtDuration(q - i)} from the Brisbane time: Brisbane (${abbrFor(bne.tz, now)}, ${fmtOffset(q)}) is ${fmtDuration(q - i)} ahead of ${IST} all year, ` +
        `because neither Queensland nor India changes its clocks. ${fmtClock(13, 30)} in Brisbane is ${hm(a)} ${IST}${dayOr(a.day)}, and ${fmtClock(16, 30)} in Brisbane is ${hm(b)} ${IST}${dayOr(b.day)}.`,
    };
  },
  // Engine task 799: '1pm pst to est' on the 1 am hour page (position 8.6).
  "/pst-to-est/1am": (now) => {
    const pt = side("pst");
    const et = side("est");
    const year = wallOf(pt, now).year;
    const p = seasons(pt.tz, year);
    const e = seasons(et.tz, year);
    const gap = e.winter - p.winter;
    // "3 hours apart all year": both observe daylight saving time, by the same amount, on the same dates.
    if (!p.dst || !e.dst || gap <= 0 || e.summer - p.summer !== gap || !oneGap(pt, et, year)) return null;
    const w = shiftClock(13, 0, p.winter, e.winter);
    const s = shiftClock(13, 0, p.summer, e.summer);
    const PST = abbrFor(pt.tz, midWinter(year));
    return {
      heading: `What is ${hourDisplay(13)} ${PST} in ${abbrFor(et.tz, midWinter(year))}?`,
      text:
        `${fmtClock(13, 0)} Pacific Time is ${hm(w)}${dayOr(w.day)} Eastern Time. Pacific and Eastern time are ${fmtDuration(gap)} apart all year, ` +
        `because both switch to daylight saving time on the same dates, so ${fmtClock(13, 0)} ${abbrFor(pt.tz, midSummer(year))} is also ${hm(s)} ${abbrFor(et.tz, midSummer(year))}${dayOr(s.day)}.`,
    };
  },
  // Engine task 801: Pacific time ranges ('2-3 pm pst' in other US zones) on /pst-to-us-time (positions 9 to 11).
  "/pst-to-us-time": (now) => {
    const pt = side("pst");
    const zones = [side("mst"), side("cst"), side("est")];
    const az = side("arizona-time");
    const year = wallOf(pt, now).year;
    const p = seasons(pt.tz, year);
    const az0 = seasons(az.tz, year);
    const mt = seasons(zones[0].tz, year);
    // "The gaps stay the same in daylight saving time": every zone moves with Pacific, on the same dates.
    if (!p.dst || !zones.every((z) => seasons(z.tz, year).dst && oneGap(pt, z, year))) return null;
    // "Except in Arizona, which keeps Mountain Standard Time all year".
    if (!steady(az.tz, year) || az0.winter !== mt.winter) return null;
    const at = (z: Side, h: number) => shiftClock(h, 0, p.winter, seasons(z.tz, year).winter);
    const [m, c, e] = zones.map((z) => [at(z, 14), at(z, 15)]);
    const e11 = at(zones[2], 11);
    if ([...m, ...c, ...e, e11].some((x) => x.day !== 0)) return null;
    return {
      heading: `What is ${hourDisplay(14).replace(/ [AP]M$/, "")}-${hourDisplay(15)} ${abbrFor(pt.tz, midWinter(year))} in other US time zones?`,
      text:
        `${clockRange({ h: 14, m: 0 }, { h: 15, m: 0 })} Pacific Time is ${clockRange(m[0], m[1])} Mountain, ${clockRange(c[0], c[1])} Central and ${clockRange(e[0], e[1])} Eastern Time. ` +
        `Likewise ${fmtClock(11, 0)} Pacific is ${hm(e11)} Eastern. The gaps stay the same in daylight saving time, except in Arizona, which keeps Mountain Standard Time all year.`,
    };
  },
  // Engine task 800: exact CET times ('18:10 cet in indonesia') on /cet-to-indonesia-time (positions 7.5 to 11).
  "/cet-to-indonesia-time": (now) => {
    const cet = side("cet");
    // Indonesia's three zones: WIB (Jakarta), WITA (Bali and Makassar), WIT (Jayapura).
    const wib = side("jakarta-time");
    const wita = side("bali-time");
    const wit = side("jayapura-time");
    const year = wallOf(cet, now).year;
    const c = seasons(cet.tz, year);
    if (!c.dst || ![wib, wita, wit].every((z) => steady(z.tz, year))) return null;
    const off = (z: Side) => offsetMinutes(z.tz, now);
    const t = (h: number, m: number, from: number, z: Side) => shiftClock(h, m, from, off(z));
    const fmt = (x: { h: number; m: number }) => clock24(x.h, x.m);
    const WIB = abbrFor(wib.tz, now);
    const CET = abbrFor(cet.tz, midWinter(year));
    const [w1, w2, w3] = [wib, wita, wit].map((z) => t(18, 10, c.winter, z));
    const [s1, s2, s3] = [wib, wita, wit].map((z) => t(18, 10, c.summer, z));
    const x = t(20, 0, c.winter, wib);
    const y = t(13, 0, c.winter, wib);
    return {
      heading: `What is 18:10 ${CET} in Indonesia?`,
      text:
        `In winter (${CET}, ${fmtOffset(c.winter)}), 18:10 ${CET} is ${fmt(w1)}${nextDay(w1.day)} in Jakarta (${WIB}), ${fmt(w2)} in Bali and Makassar (WITA) and ${fmt(w3)} in Jayapura (WIT). ` +
        `In summer (${abbrFor(cet.tz, midSummer(year))}, ${fmtOffset(c.summer)}) each answer is ${spelledHours(c.summer - c.winter)} earlier: ${fmt(s1)} ${WIB}, ${fmt(s2)} WITA, ${fmt(s3)} WIT. ` +
        `The same rule gives 20:00 ${CET} = ${fmt(x)} ${WIB}${nextDay(x.day)}, and 13:00 ${CET} = ${fmt(y)} ${WIB}${nextDay(y.day)}. Indonesia does not change its clocks.`,
    };
  },
  // Engine task 798: exact JST times ('15:20 jst in berlin') on /jst-to-berlin-time (positions 4 to 6.5).
  "/jst-to-berlin-time": (now) => {
    const jst = side("jst");
    const berlin = side("berlin-time");
    const year = wallOf(berlin, now).year;
    const b = seasons(berlin.tz, year);
    if (!b.dst || !steady(jst.tz, year)) return null;
    const j = offsetMinutes(jst.tz, now);
    const changes = transitionsInYear(berlin.tz, year);
    const forward = changes.find((t) => t.to > t.from);
    const back = changes.find((t) => t.to < t.from);
    if (!forward || !back || j - b.winter <= 0 || j - b.summer <= 0) return null;
    // "late March", "late October": both changes fall in the last week of their month.
    const late = (t: Transition) => {
      const w = transitionWall(t);
      const days = new Date(Date.UTC(w.year, w.month, 0)).getUTCDate();
      return w.day > days - 7 ? `late ${MONTHS[w.month - 1]}` : null;
    };
    const [spring, autumn] = [late(forward), late(back)];
    if (!spring || !autumn) return null;
    const JST = abbrFor(jst.tz, now);
    const CET = abbrFor(berlin.tz, midWinter(year));
    const CEST = abbrFor(berlin.tz, midSummer(year));
    const w = (h: number, m: number) => shiftClock(h, m, j, b.winter);
    const s = (h: number, m: number) => shiftClock(h, m, j, b.summer);
    const all = [w(15, 20), s(15, 20), w(12, 0), s(12, 0), w(18, 30), s(18, 30)];
    if (all.some((x) => x.day !== 0)) return null;
    const [w1, s1, w2, s2, w3, s3] = all.map((x) => clock24(x.h, x.m));
    return {
      heading: `What time is 15:20 ${JST} in Berlin?`,
      text:
        `15:20 ${JST} is ${w1} in Berlin from ${autumn} to ${spring} (${CET}, ${fmtDuration(j - b.winter)} behind) and ${s1} from ${spring} to ${autumn} (${CEST}, ${fmtDuration(j - b.summer)} behind), ` +
        `because Japan keeps ${fmtOffset(j)} all year while Germany moves its clocks. ` +
        `The same rule gives 12:00 ${JST} = ${w2} ${CET} or ${s2} ${CEST}, and 18:30 ${JST} = ${w3} ${CET} or ${s3} ${CEST}.`,
    };
  },
  // Engine task 615: the US and EU mismatch weeks on /daylight-saving-time/france (crawled, not indexed).
  "/daylight-saving-time/france": (now) => {
    const fr = side("france-time");
    const ny = side("new-york-time");
    const year = wallOf(fr, now).year;
    // New York to Paris through the year: usual gap, odd spring weeks, usual, odd autumn week, usual.
    const periods = diffPeriods(ny, fr, year);
    if (periods.length !== 5) return null;
    const usual = periods[0].minutes;
    const odd = periods[1].minutes;
    if (periods.some((p, i) => p.minutes !== (i % 2 ? odd : usual)) || odd >= usual || usual % 60 || odd % 60) return null;
    const euOn = transitionsInYear(fr.tz, year).find((t) => t.to > t.from);
    const euOff = transitionsInYear(fr.tz, year).find((t) => t.to < t.from);
    const usOn = transitionsInYear(ny.tz, year).find((t) => t.to > t.from);
    const usOff = transitionsInYear(ny.tz, year).find((t) => t.to < t.from);
    if (!euOn || !euOff || !usOn || !usOff) return null;
    const rules = [ruleDay(fr.tz, euOn.at), ruleDay(fr.tz, euOff.at), ruleDay(ny.tz, usOn.at), ruleDay(ny.tz, usOff.at)];
    if (!rules.every((r) => r.includes(" Sunday ")) || rules[0] === rules[2] || rules[1] === rules[3]) return null;
    const of = (r: string) => r.replace(" in ", " of ");
    const span = (p: Period) =>
      p.startWall.month === p.endWall.month
        ? `${p.startWall.day} to ${p.endWall.day} ${MONTHS[p.endWall.month - 1]}`
        : `${dayMonth(p, false)} to ${dayMonth(p, true)}`;
    // Worked example: a 9:00 meeting in New York on days before, inside and after each odd period.
    const day = (w: Period["startWall"], add: number) => {
      const d = new Date(Date.UTC(w.year, w.month - 1, w.day + add));
      return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() };
    };
    const meet = (x: { y: number; mo: number; d: number }) => {
      const at = instantOf(ny, x.y, x.mo, x.d, 9, 0);
      const p = wallOf(fr, at);
      return { text: clock24(p.hour, p.minute), date: `${x.d} ${MONTHS[x.mo - 1]} ${x.y}`, gap: offsetMinutes(fr.tz, at) - offsetMinutes(ny.tz, at) };
    };
    const ex = [
      meet(day(periods[1].startWall, -6)),
      meet(day(periods[1].startWall, 8)),
      meet(day(periods[2].startWall, 8)),
      meet(day(periods[3].startWall, 2)),
      meet(day(periods[4].startWall, 2)),
    ];
    if (ex.some((e, i) => e.gap !== (i === 1 || i === 3 ? odd : usual))) return null;
    return {
      heading: `When is France ${odd / 60} hours ahead of New York instead of ${usual / 60}?`,
      text:
        `France and the United States change their clocks on different Sundays. ` +
        `EU law starts summer time on ${rules[0]} and ends it on ${rules[1]}; US law starts it on ${of(rules[2])} and ends it on ${of(rules[3])}. ` +
        `In ${year} that gives two short gaps: from ${span(periods[1])} and from ${span(periods[3])}, Paris is ${odd / 60} hours ahead of New York, not ${usual / 60}. ` +
        `Worked example: a 9:00 meeting in New York is ${ex[0].text} in Paris on ${ex[0].date}, ${ex[1].text} on ${ex[1].date}, and ${ex[2].text} again on ${ex[2].date}; ` +
        `in autumn it is ${ex[3].text} on ${ex[3].date} and ${ex[4].text} on ${ex[4].date}.`,
    };
  },
  // Engine task 1042: GMT or UK clock time on /gmt-to-cet ('gmt to cet', position 29).
  "/gmt-to-cet": (now) => {
    const year = wallTime(LONDON, now).year;
    const lon = transitionsInYear(LONDON, year);
    const ber = transitionsInYear(BERLIN, year);
    // "The UK and the EU change their clocks at the same moment, on the last Sundays of March and October".
    if (lon.length !== 2 || ber.length !== 2 || lon.some((t, i) => t.at !== ber[i].at)) return null;
    const rules = lon.map((t) => ruleDay(LONDON, t.at));
    if (rules[0] !== "the last Sunday in March" || rules[1] !== "the last Sunday in October") return null;
    const gap = offsetMinutes(BERLIN, midWinter(year)) - offsetMinutes(LONDON, midWinter(year));
    if (gap <= 0 || offsetMinutes(BERLIN, midSummer(year)) - offsetMinutes(LONDON, midSummer(year)) !== gap) return null;
    // GMT never moves; London keeps it in winter only.
    if (offsetMinutes(LONDON, midWinter(year)) !== 0 || abbrFor(LONDON, midSummer(year)) !== "BST") return null;
    const berlinAt = (ms: number) => {
      const w = wallTime(BERLIN, ms);
      return { h: w.hour, m: w.minute };
    };
    const gmtJan = berlinAt(Date.UTC(year, 0, 15, 9));
    const lonJan = clockAt(LONDON, year, 1, 15, 9, 0, BERLIN);
    const gmtJul = berlinAt(Date.UTC(year, 6, 15, 9));
    const lonJul = clockAt(LONDON, year, 7, 15, 9, 0, BERLIN);
    if (gmtJan.h !== lonJan.h || gmtJan.m !== lonJan.m || (gmtJul.h - lonJul.h) * 60 + gmtJul.m - lonJul.m !== 60) return null;
    return {
      heading: "Does the sender mean GMT or UK time?",
      text:
        `In winter it makes no difference: on ${longDate(year, 1, 15)}, 9:00 AM GMT and 9:00 AM in London are both ${hm(gmtJan)} in Berlin. ` +
        `In summer they are an hour apart. On ${longDate(year, 7, 15)}, 9:00 AM GMT is ${hm(gmtJul)} in Berlin, but 9:00 AM in London is British Summer Time, so it is ${hm(lonJul)} in Berlin. ` +
        `The UK and the EU change their clocks at the same moment, on the last Sundays of March and October, so London stays ${fmtDuration(gap)} behind Berlin all year. ` +
        `If a summer invitation from the UK says GMT, ask whether it means the time in London.`,
    };
  },
  // Engine task 1040: the summer reading of '11 AM EST' on /est-to-ist/11am ('11am est', last seen at 9.7).
  "/est-to-ist/11am": (now) => {
    const year = wallTime(NEW_YORK, now).year;
    const n = seasons(NEW_YORK, year);
    if (!n.dst || !steady(KOLKATA, year)) return null;
    const EST = abbrFor(NEW_YORK, midWinter(year));
    const EDT = abbrFor(NEW_YORK, midSummer(year));
    if (EST !== "EST" || abbrFor(KOLKATA, now) !== "IST") return null;
    const ist = (ms: number) => {
      const w = wallTime(KOLKATA, ms);
      return fmtClock(w.hour, w.minute);
    };
    const july = clockAt(NEW_YORK, year, 7, 15, 11, 0, KOLKATA);
    const literal = ist(Date.UTC(year, 6, 15, 11) - n.winter * 60_000);
    // The weekly call: the next two clock changes in New York after today, and the IST time in each period.
    const t1 = nextTransition(NEW_YORK, now);
    const t2 = t1 ? nextTransition(NEW_YORK, t1.at) : null;
    if (!t1 || !t2) return null;
    const s1 = firstDayAfter(NEW_YORK, t1, 11, 0);
    const s2 = firstDayAfter(NEW_YORK, t2, 11, 0);
    const callOn = (x: { y: number; mo: number; d: number }) => ist(zonedToUtc(NEW_YORK, x.y, x.mo, x.d, 11, 0));
    const e1 = dayBefore(s1);
    const e2 = dayBefore(s2);
    const a = callOn(e1);
    const b = callOn(s1);
    if (callOn(e2) !== b || callOn(s2) !== a || a === b) return null;
    const span = `${s1.d} ${MONTHS[s1.mo - 1]}${s1.y === e2.y ? "" : ` ${s1.y}`} to ${longDate(e2.y, e2.mo, e2.d)}`;
    return {
      heading: "What if a summer invitation says 11 AM EST?",
      text:
        `Check whether the sender means New York clock time or literal EST. ` +
        `In July, 11:00 AM in New York is ${EDT} (${fmtOffset(n.summer)}), which is ${hm(july)} IST. ` +
        `Read literally, 11:00 AM EST (${fmtOffset(n.winter)}) is ${literal} IST, ${spelledHours(n.summer - n.winter)} later. ` +
        `Most people who write EST in summer mean the clock in New York, so ask if it matters. ` +
        `A weekly 11:00 AM New York call moves in India, because India does not change its clocks: ` +
        `it is at ${a} IST until ${longDate(e1.y, e1.mo, e1.d)}, at ${b} IST from ${span}, and at ${a} IST again from ${longDate(s2.y, s2.mo, s2.d)}.`,
    };
  },
  // Engine task 1020: the places that match Chicago only part of the year, on /zones/ct (Bing position 9).
  "/zones/ct": (now) => {
    const year = wallTime(CHICAGO, now).year;
    if (!seasons(CHICAGO, year).dst) return null;
    const places: [string, string][] = [
      ["Mexico City", "America/Mexico_City"],
      ["Regina", "America/Regina"],
      ["Winnipeg", "America/Winnipeg"],
    ];
    // "Winnipeg, Mexico City and Regina do not change their clocks".
    if (!places.every(([, tz]) => steady(tz, year))) return null;
    const at = (mo: number, tz: string) => clockAt(CHICAGO, year, mo, 15, 12, 0, tz);
    const rows = places.map(([name, tz]) => ({ name, jan: at(1, tz), jul: at(7, tz) }));
    // "each matches Chicago in one season only".
    const same = (c: { h: number; m: number; day: number }) => c.h === 12 && c.m === 0 && c.day === 0;
    if (!rows.every((r) => same(r.jan) !== same(r.jul))) return null;
    const [mx, rg, wp] = rows;
    if (hm(mx.jan) !== hm(rg.jan) || hm(mx.jul) !== hm(rg.jul) || rows.some((r) => r.jan.day || r.jul.day)) return null;
    // "Manitoba has kept <its offset> all year since its last clock change on <date>".
    const last = previousTransition("America/Winnipeg", now);
    if (!last) return null;
    const lw = transitionWall(last);
    const jan = longDate(year, 1, 15);
    const jul = longDate(year, 7, 15);
    return {
      heading: "Which places match Chicago only part of the year?",
      text:
        `Winnipeg, Mexico City and Regina do not change their clocks, so each matches Chicago in one season only. ` +
        `At 12:00 noon in Chicago on ${jan} it is ${noonClock(mx.jan.h, mx.jan.m)} in Mexico City and Regina and ${noonClock(wp.jan.h, wp.jan.m)} in Winnipeg. ` +
        `At 12:00 noon in Chicago on ${jul} it is ${noonClock(mx.jul.h, mx.jul.m)} in Mexico City and Regina and ${noonClock(wp.jul.h, wp.jul.m)} in Winnipeg. ` +
        `Manitoba has kept ${fmtOffset(offsetMinutes("America/Winnipeg", now))} all year since its last clock change on ${longDate(lw.year, lw.month, lw.day)}.`,
      table: {
        caption: "When it is 12:00 noon in Chicago",
        head: ["Place", jan, jul],
        rows: [["Chicago", "12:00 noon", "12:00 noon"], ...rows.map((r) => [r.name, noonClock(r.jan.h, r.jan.m), noonClock(r.jul.h, r.jul.m)])],
      },
    };
  },
  // Engine task 1019: the shared working days on /israel-time-to-ist (Bing position 9).
  "/israel-time-to-ist": (now) => {
    const il = side("israel-time");
    const year = wallOf(il, now).year;
    const i = seasons(il.tz, year);
    if (!i.dst || !steady(KOLKATA, year)) return null;
    const india = offsetMinutes(KOLKATA, now);
    const w = workdayOverlap(i.winter, india);
    const s = workdayOverlap(i.summer, india);
    if (!w || !s) return null;
    return {
      heading: "Which days do Israel and India both work?",
      text:
        `Monday to Thursday. Most businesses in Israel work Sunday to Thursday, and India's work week is Monday to Friday, ` +
        `so Sunday is a working day only in Israel and Friday mostly only in India. ` +
        `Counting 9 AM to 5 PM on both sides, the four shared days give ${fmtDuration(4 * w)} a week while Israel is on ${fmtOffset(i.winter)} (${fmtDuration(w)} a day) ` +
        `and ${fmtDuration(4 * s)} a week while it is on ${fmtOffset(i.summer)} (${fmtDuration(s)} a day). Public holidays are not counted.`,
    };
  },
  // Engine task 1018: when CST applies, on /zones/cst (Bing position 9).
  "/zones/cst": (now) => {
    // US Central: CST from the autumn change to the spring change. The next three such winters that have not ended.
    const y0 = wallTime(CHICAGO, now).year;
    const winters: { start: Transition; end: Transition }[] = [];
    for (let y = y0 - 1; y <= y0 + 3 && winters.length < 3; y++) {
      const back = transitionsInYear(CHICAGO, y).find((t) => t.to < t.from);
      const fwd = transitionsInYear(CHICAGO, y + 1).find((t) => t.to > t.from);
      if (!back || !fwd) return null;
      if (fwd.at > now) winters.push({ start: back, end: fwd });
    }
    if (winters.length < 3) return null;
    const backRule = ruleOf(CHICAGO, winters[0].start.at);
    const fwdRule = ruleOf(CHICAGO, winters[0].end.at);
    const all = winters.flatMap((x) => [x.start, x.end]);
    if (!winters.every((x) => ruleOf(CHICAGO, x.start.at) === backRule && ruleOf(CHICAGO, x.end.at) === fwdRule)) return null;
    const hour = transitionWall(all[0]);
    if (!all.every((t) => transitionWall(t).hour === hour.hour && transitionWall(t).minute === hour.minute)) return null;
    const CST = abbrFor(CHICAGO, winters[0].start.at + 60_000);
    const CDT = abbrFor(CHICAGO, winters[0].end.at + 60_000);
    const shift = winters[0].start.from - winters[0].start.to;
    const labels = winters[0].start.at <= now ? ["This winter", "Next winter", "The winter after"] : ["Next winter", "The winter after", "The winter after that"];
    const rows = winters.map((x, k) => {
      const a = transitionWall(x.start);
      const b = transitionWall(x.end);
      const days = (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000;
      return { label: labels[k], start: longDate(a.year, a.month, a.day), end: longDate(b.year, b.month, b.day), weeks: days / 7 };
    });
    if (rows.some((r) => !Number.isInteger(r.weeks))) return null;
    return {
      heading: `When does ${CST} start and end?`,
      text:
        `In the United States, ${CST} runs from ${backRule} to ${fwdRule}, and the clocks change at ${fmtClock(hour.hour, hour.minute)}. ` +
        rows.map((r) => `${r.label}: ${r.start} to ${r.end}, ${r.weeks} weeks.`).join(" ") +
        ` For the rest of the year the same cities are on ${CDT}, so a summer time written as "${CST}" is ${spelledHours(shift)} off if it is read literally.`,
      table: {
        caption: `${CST} in the United States, the next three winters`,
        head: ["Winter", `${CST} starts`, `${CST} ends`, "Length"],
        rows: rows.map((r) => [r.label, r.start, r.end, `${r.weeks} weeks`]),
      },
    };
  },
  // Engine task 965: dated examples on /time/australia/queensland (Bing position 9).
  "/time/australia/queensland": (now) => {
    const year = wallTime(BRISBANE, now).year;
    if (!steady(BRISBANE, year)) return null;
    const cities: [string, string][] = [
      ["Sydney", "Australia/Sydney"],
      ["London", LONDON],
      ["New York", NEW_YORK],
      ["Los Angeles", "America/Los_Angeles"],
    ];
    const at = (mo: number, tz: string) => clockAt(BRISBANE, year, mo, 15, 12, 0, tz);
    const rows = cities.map(([name, tz]) => ({ name, tz, jan: at(1, tz), jul: at(7, tz) }));
    // "Queensland's clock did not move between the two dates; the other four did."
    if (!rows.every((r) => offsetMinutes(r.tz, r.jan.at) !== offsetMinutes(r.tz, r.jul.at))) return null;
    const cell = (c: { h: number; m: number; day: number }) =>
      `${noonClock(c.h, c.m)}${c.day === -1 ? " the day before" : c.day === 1 ? " the day after" : ""}`;
    const line = (k: "jan" | "jul") => rows.map((r) => `${r.name} ${cell(r[k])}`).join(", ");
    const jan = longDate(year, 1, 15);
    const jul = longDate(year, 7, 15);
    return {
      heading: "When it is 12:00 noon in Queensland, what time is it elsewhere?",
      text: `On ${jan}: ${line("jan")}. On ${jul}: ${line("jul")}. Queensland's clock did not move between the two dates; the other four did.`,
      table: {
        caption: "When it is 12:00 noon in Queensland",
        head: ["City", jan, jul],
        rows: [["Queensland", "12:00 noon", "12:00 noon"], ...rows.map((r) => [r.name, cell(r.jan), cell(r.jul)])],
      },
    };
  },
  // Engine task 964: ET against EST, on /zones/et (Bing position 9).
  "/zones/et": (now) => {
    const year = wallTime(NEW_YORK, now).year;
    const n = seasons(NEW_YORK, year);
    if (!n.dst) return null;
    const EST = abbrFor(NEW_YORK, midWinter(year));
    const EDT = abbrFor(NEW_YORK, midSummer(year));
    const utc = (mo: number) => {
      const at = zonedToUtc(NEW_YORK, year, mo, 15, 12, 0);
      const d = new Date(at);
      return clock24(d.getUTCHours(), d.getUTCMinutes());
    };
    return {
      heading: `Is ET the same as ${EST}?`,
      text:
        `Only in winter. ET means whatever the clocks in New York show: ${EST} (${fmtOffset(n.winter)}) in winter and ${EDT} (${fmtOffset(n.summer)}) in summer. ` +
        `Example: 12:00 noon ET on ${longDate(year, 1, 15)} is ${utc(1)} UTC, but 12:00 noon ET on ${longDate(year, 7, 15)} is ${utc(7)} UTC. ` +
        `Someone who reads a July meeting at "12:00 ${EST}" literally, as ${fmtOffset(n.winter)}, joins ${spelledHours(n.summer - n.winter)} late. ` +
        `Write ET unless you mean the winter offset.`,
    };
  },
};

/** The section the engine asked for on `path` (`/uk-time-to-ist`, `/pst-to-ist/12pm`), or null. */
export function pageSection(path: string, now: number = Date.now()): PageSection | null {
  const build = SECTIONS[path];
  if (!build) return null;
  try {
    return build(now);
  } catch {
    return null;
  }
}

/** Paths that carry a section (tests). */
export const PAGE_SECTION_PATHS = (): string[] => Object.keys(SECTIONS);

/* ----------------------------------------------------------------- rewrites */

/**
 * Sentence replacements the engine asked for on one page (a page_change "before -> after"). Each builder computes
 * both sides from the engine, so a replacement applies only while the template still says exactly `from`, and the
 * new sentence states only what the tz database supports; it returns [] when it no longer does.
 */
const REWRITES: Record<string, (now: number) => PageRewrite[]> = {
  // Engine task 965 (changes 1 and 2): Queensland keeps one offset, but the places it is compared with do not.
  "/time/australia/queensland": (now) => {
    const year = wallTime(BRISBANE, now).year;
    if (!steady(BRISBANE, year)) return [];
    const q = offsetMinutes(BRISBANE, now);
    const ny = seasons(NEW_YORK, year);
    if (!ny.dst) return [];
    return [
      {
        from: `The clocks stay on ${fmtOffset(q)} all year, so conversions never shift.`,
        to: `The clocks stay on ${fmtOffset(q)} all year. The gap to another place still changes when that place moves its own clocks.`,
      },
      {
        from: `New York is ${fmtDuration(q - offsetMinutes(NEW_YORK, now))} behind Queensland.`,
        to: `New York is ${fmtDuration(q - ny.winter)} behind Queensland while the US is on standard time, and ${fmtDuration(q - ny.summer)} behind while it is on daylight saving time.`,
      },
    ];
  },
  // Engine task 964 (change 2): "the current Eastern Time time".
  "/zones/et": () => {
    const name = ZONE_BY_SLUG.get("et")?.name;
    if (!name || !name.endsWith(" Time")) return [];
    return [{ from: `shows the current ${name} time, updated every second.`, to: `shows the current ${name}, updated every second.` }];
  },
};

/** `text` with the replacements the engine asked for on `path`; `text` itself on every other page. */
export function pageRewrite(path: string, text: string, now: number = Date.now()): string {
  const build = REWRITES[path];
  if (!build) return text;
  let list: PageRewrite[];
  try {
    list = build(now);
  } catch {
    return text;
  }
  let out = text;
  for (const r of list) if (r.from && out.includes(r.from)) out = out.split(r.from).join(r.to);
  return out;
}

/** Paths that carry a rewrite (tests). */
export const PAGE_REWRITE_PATHS = (): string[] => Object.keys(REWRITES);

/* -------------------------------------------------------------------- links */

/**
 * Zone pages whose daylight saving paragraph links the hub guide /guides/daylight-saving-time-vs-standard-time with
 * the anchor "daylight saving time vs standard time" (engine repo tasks, link plan of that guide). The link goes
 * through seo-kit's HubLink: plain text until the hub publishes the guide, then the link.
 */
export const DST_GUIDE_PATH = "/guides/daylight-saving-time-vs-standard-time";
export const DST_GUIDE_ANCHOR = "daylight saving time vs standard time";
// Engine repo tasks 308 (/zones/ist), 309 (/zones/pst), 310 (/zones/awst) and 311 (/zones/sst).
export const DST_GUIDE_ZONES: ReadonlySet<string> = new Set<string>(["ist", "pst", "awst", "sst"]);
