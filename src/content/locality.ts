/**
 * City facts that only one city has: where it sits on its clock, and which clocks its neighbours keep.
 *
 * Two cities on the same IANA zone answer every conversion with the same numbers, so their pair and place pages can
 * only differ in what is true of the city itself. Everything here is computed per city from its coordinates in the
 * generated place data and from the tz database through the engine (CLAUDE.md rule 1): the city's position against
 * mean solar time (15 degrees of longitude per hour), the nearest cities that keep a different clock and how far the
 * gap is in each part of the year, the nearest cities on the very same clock, and the zone's own record of offsets
 * since 1970. Nothing is prose written for a city.
 *
 * SERVER ONLY (reads the generated place data through entities.ts).
 */
import type { Side } from "@/engine/side";
import { diffMinutes, diffPeriods, type Period } from "@/engine/pair";
import {
  fmtClock,
  fmtDate,
  fmtDuration,
  fmtOffset,
  nextTransition,
  offsetMinutes,
  previousTransition,
  seasonalOffsets,
  transitionWall,
  transitionsInYear,
  wallTime,
} from "@/engine/tz";
import { PLACES, PLACE_BY_KEY, placeSide, type Place } from "@/engine/entities";

export interface LocalityLink {
  href: string;
  label: string;
}

export interface BoundaryRow {
  href: string;
  name: string;
  distance: string;
  direction: string;
  now: string;
  year: string;
}

export interface HistoryRow {
  span: string;
  text: string;
}

export interface Locality {
  name: string;
  tz: string;
  /** "49.05° N, 122.31° W" */
  coords: string;
  /** Where the city's clock stands against the sun, computed from its longitude. */
  solar: string;
  boundaryHeading: string;
  boundaryLead: string;
  boundary: BoundaryRow[];
  sameClockText: string;
  sameClock: LocalityLink[];
  historyHeading: string;
  historyLead: string;
  history: HistoryRow[];
}

const DAY = 86_400_000;
const EARTH_KM = 6371.0088;

const toRad = (d: number) => (d * Math.PI) / 180;

function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

/** The 8-point compass direction from `a` towards `b` (initial great-circle bearing). */
function bearing(a: { lat: number; lng: number }, b: { lat: number; lng: number }): string {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  const deg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(deg / 45) % 8];
}

function fmtKm(km: number): string {
  const k = km < 100 ? Math.round(km) : Math.round(km / 10) * 10;
  const mi = km < 100 ? Math.round(km * 0.621371) : Math.round((km * 0.621371) / 10) * 10;
  return `${k.toLocaleString("en-US")} km (${mi.toLocaleString("en-US")} mi)`;
}

const fmtDeg = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? pos : neg}`;

/** The city behind a city side (`/time/{country}/{city}`), or null for zones, countries and regions. */
export function placeOfSide(side: Side): Place | null {
  if (side.kind !== "city" || !side.href) return null;
  const parts = side.href.split("/").filter(Boolean);
  return parts[0] === "time" && parts.length === 3 ? (PLACE_BY_KEY.get(`${parts[1]}/${parts[2]}`) ?? null) : null;
}

/* -------------------------------------------------------------- same clock? */

const clockCache = new Map<string, Period[]>();
const asSide = (tz: string): Side => ({ key: tz, kind: "zone", label: tz, long: tz, tz });

/** The difference periods between two IANA zones over `year` (memoised; two zones, one answer). */
function periodsBetween(a: string, b: string, year: number): Period[] {
  const key = `${a}|${b}|${year}`;
  let p = clockCache.get(key);
  if (!p) {
    p = diffPeriods(asSide(a), asSide(b), year);
    clockCache.set(key, p);
  }
  return p;
}

function sameClock(a: string, b: string, year: number): boolean {
  if (a === b) return true;
  const p = periodsBetween(a, b, year);
  return p.length === 1 && p[0].minutes === 0;
}

/* ------------------------------------------------------------------- solar */

/** Offsets the city's clock will show in the next 12 months, in the order they come. */
function offsetsAhead(tz: string, now: number): number[] {
  const out = [offsetMinutes(tz, now)];
  const year = new Date(now).getUTCFullYear();
  for (const y of [year, year + 1])
    for (const t of transitionsInYear(tz, y)) if (t.at > now && t.at - now <= 365 * DAY && !out.includes(t.to)) out.push(t.to);
  return out;
}

function solarText(p: Place, now: number): string {
  const mean = Math.round(p.lng * 4); // minutes from UTC: 15 degrees of longitude per hour
  const meanText = fmtOffset(mean);
  const parts = offsetsAhead(p.tz, now).map((off) => {
    const lead = off - mean;
    const noon = 720 + lead;
    const rel =
      Math.abs(lead) < 5
        ? `within ${Math.max(1, Math.abs(lead))} minute${Math.abs(lead) === 1 ? "" : "s"} of the sun`
        : `${fmtDuration(lead)} ${lead > 0 ? "ahead of" : "behind"} the sun`;
    return { off, text: `on ${fmtOffset(off)} its clocks run ${rel}, and mean solar noon falls at about ${fmtClock(Math.floor(((noon % 1440) + 1440) % 1440 / 60), ((noon % 60) + 60) % 60)}` };
  });
  const joined = parts.length === 1 ? parts[0].text : `${parts[0].text}; ${parts.slice(1).map((x) => x.text).join("; ")}`;
  return `At longitude ${fmtDeg(p.lng, "E", "W")}, mean solar time in ${p.name} is ${meanText}: ${joined}.`;
}

/* ---------------------------------------------------------------- history */

function signature(tz: string, year: number): string {
  const s = seasonalOffsets(tz, year);
  return `${s.std}|${s.dst ?? ""}`;
}

function describeSignature(sig: string): string {
  const [std, dst] = sig.split("|");
  return dst === ""
    ? `${fmtOffset(Number(std))} all year`
    : `${fmtOffset(Number(std))} in standard time, ${fmtOffset(Number(dst))} in daylight saving time`;
}

const HISTORY_FROM = 1970; // the tz database is reliable for every zone from 1970 on

function historyOf(tz: string, now: number): { lead: string; rows: HistoryRow[] } {
  const year = wallTime(tz, now).year;
  const runs: { from: number; to: number; sig: string }[] = [];
  for (let y = HISTORY_FROM; y <= year + 1; y++) {
    const sig = signature(tz, y);
    const last = runs[runs.length - 1];
    if (last && last.sig === sig) last.to = y;
    else runs.push({ from: y, to: y, sig });
  }
  const rows = runs
    .slice(-4)
    .reverse()
    .map((r) => ({
      span: r.to === year + 1 ? `${r.from} onward` : r.from === r.to ? `${r.from}` : `${r.from} to ${r.to}`,
      text: describeSignature(r.sig),
    }));
  const prev = previousTransition(tz, now);
  const next = nextTransition(tz, now);
  const nextIn400 = next && next.at - now <= 400 * DAY ? next : null;
  let lead: string;
  if (prev) {
    const w = transitionWall(prev);
    lead = `${tz} last changed its clocks on ${fmtDate(w, true)}, from ${fmtOffset(prev.from)} to ${fmtOffset(prev.to)}. ${
      nextIn400 ? `The next change is on ${fmtDate(transitionWall(nextIn400), true)}, to ${fmtOffset(nextIn400.to)}.` : "The tz database lists no further change."
    }`;
  } else {
    lead =
      runs.length === 1
        ? `${tz} has kept ${describeSignature(runs[0].sig)} every year since ${HISTORY_FROM}, as far back as the tz database is complete.`
        : `${tz} has not changed its clocks in the last three years, and the tz database lists no change ahead.`;
  }
  return { lead, rows: runs.length > 1 ? rows : [] };
}

/* -------------------------------------------------------------- neighbours */

function periodsText(periods: Period[], year: number): string {
  const phrase = (m: number) => (m === 0 ? "same time" : `${fmtDuration(m)} ${m > 0 ? "ahead" : "behind"}`);
  if (periods.length === 1) return `${phrase(periods[0].minutes)} all ${year}`;
  return periods.map((pp) => `${pp.startText} – ${pp.endText}: ${phrase(pp.minutes)}`).join("; ");
}

const localityCache = new Map<string, Locality>();

/** Everything about a city's clock that its same-zone siblings do not share. Memoised per city and day. */
export function cityLocality(p: Place, now: number): Locality {
  const year = wallTime(p.tz, now).year;
  const cacheKey = `${p.countrySlug}/${p.slug}|${Math.floor(now / DAY)}`;
  const hit = localityCache.get(cacheKey);
  if (hit) return hit;

  const self = placeSide(p);
  const byDistance = PLACES.filter((q) => q !== p)
    .map((q) => ({ q, km: distanceKm(p, q) }))
    .sort((a, b) => a.km - b.km);

  const boundary: BoundaryRow[] = [];
  const same: { q: Place; km: number }[] = [];
  for (const { q, km } of byDistance) {
    if (boundary.length >= 3 && same.length >= 6) break;
    if (sameClock(p.tz, q.tz, year)) {
      if (same.length < 6) same.push({ q, km });
      continue;
    }
    if (boundary.length >= 3) continue;
    const other = placeSide(q);
    const d = diffMinutes(self, other, now);
    const periods = periodsBetween(p.tz, q.tz, year);
    boundary.push({
      href: `/time/${q.countrySlug}/${q.slug}`,
      name: `${q.name}, ${q.countryShort}`,
      distance: fmtKm(km),
      direction: bearing(p, q),
      now: d === 0 ? "same time" : `${fmtDuration(d)} ${d > 0 ? "ahead" : "behind"}`,
      year: periodsText(periods, year),
    });
  }

  const nearest = same[0];
  const sameClockText = same.length
    ? `The nearest city in our list that keeps exactly the same clock as ${p.name} every day of ${year} is ${nearest.q.name}, ${nearest.q.countryShort}, ${fmtKm(nearest.km)} ${bearing(p, nearest.q)}${
        nearest.q.tz === p.tz ? `, also on ${p.tz}` : `, on ${nearest.q.tz}`
      }.`
    : `No other city in our list keeps exactly the same clock as ${p.name} every day of ${year}.`;

  const first = boundary[0];
  const hist = historyOf(p.tz, now);
  const out: Locality = {
    name: p.name,
    tz: p.tz,
    coords: `${fmtDeg(p.lat, "N", "S")}, ${fmtDeg(p.lng, "E", "W")}`,
    solar: solarText(p, now),
    boundaryHeading: `Nearest clock changes from ${p.name}`,
    boundaryLead: first
      ? `The closest city in our list on a different clock is ${first.name}, ${first.distance} ${first.direction} of ${p.name}. Crossing that way, this is how the clock moves:`
      : `Every city in our list keeps the same clock as ${p.name}.`,
    boundary,
    sameClockText,
    sameClock: same.map(({ q, km }) => ({ href: `/time/${q.countrySlug}/${q.slug}`, label: `${q.name}, ${q.countryShort} (${fmtKm(km).split(" (")[0]})` })),
    historyHeading: `${p.tz} offsets since ${HISTORY_FROM}`,
    historyLead: hist.lead,
    history: hist.rows,
  };
  localityCache.set(cacheKey, out);
  return out;
}

/** The cities nearest to `p` by great-circle distance, nearest first (links between neighbouring cities). */
export function nearestCities(p: Place, limit: number): Place[] {
  return PLACES.filter((q) => q !== p)
    .map((q) => ({ q, km: distanceKm(p, q) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit)
    .map((x) => x.q);
}
