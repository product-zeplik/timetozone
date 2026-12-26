/**
 * Pair pages with a country side that keeps several UTC offsets (Canada, Australia, the US, Russia, ...):
 * the answer uses the country's main clock, and the table right under it works the same example out on
 * every clock the country keeps. DST-correct vectors for January and July 2027, each also checked against
 * an independent conversion with Intl in the target zone.
 */
import { describe, expect, it } from "vitest";
import { REGIONS, parsePair } from "@/engine/entities";
import { buildPair, type ClockRow, type CountryClocks } from "@/content/pair";

const JAN = Date.UTC(2027, 0, 15, 12);
const JUL = Date.UTC(2027, 6, 15, 12);

const pair = (slug: string) => {
  const p = parsePair(slug);
  if (!p) throw new Error(`no pair ${slug}`);
  return p;
};

/** "4:00 AM" for an instant in `tz`, computed without the engine. */
function intlClock(tz: string, ms: number): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hour12: true })
    .format(ms)
    .replace(/\u202f/g, " ");
}
/** The calendar day of an instant in `tz`, without the engine. */
function intlDay(tz: string, ms: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

function clocksOf(slug: string, now: number): CountryClocks {
  const c = buildPair(pair(slug), now);
  expect(c.countryClocks).toHaveLength(1);
  return c.countryClocks[0];
}
function rowOf(k: CountryClocks, region: string): ClockRow {
  const r = k.rows.find((x) => x.regions.some((g) => g.name === region));
  if (!r) throw new Error(`no row for ${region}: ${k.rows.map((x) => x.regions.map((g) => g.name).join("/")).join(" | ")}`);
  return r;
}
const tzOfRegion = (country: string, name: string) => {
  const r = REGIONS.find((x) => x.countrySlug === country && x.name === name);
  if (!r) throw new Error(`no region ${name}`);
  return r.primary;
};

describe("country clocks: Canada", () => {
  it("GMT to Canada Time, January 2027 (Canada standard time in the east)", () => {
    const k = clocksOf("gmt-to-canada-time", JAN);
    expect(k.side).toBe("to");
    expect(k.resultHeading).toBe("9:00 AM GMT is");
    expect(rowOf(k, "Newfoundland and Labrador").result).toBe("5:30 AM");
    expect(rowOf(k, "Newfoundland and Labrador").abbr).toBe("NST");
    expect(rowOf(k, "Nova Scotia").result).toBe("5:00 AM");
    expect(rowOf(k, "Nova Scotia").abbr).toBe("AST");
    const on = rowOf(k, "Ontario");
    expect(on.main).toBe(true);
    expect(on.result).toBe("4:00 AM");
    expect(on.abbr).toBe("EST");
    expect(on.season).toBe("UTC−4 from 14 Mar 2027");
    expect(rowOf(k, "Saskatchewan").result).toBe("3:00 AM");
    // From November 2026 Alberta keeps UTC−6 all year too (tzdata 2026f), so the two share one clock in 2027.
    expect(rowOf(k, "Saskatchewan")).toBe(rowOf(k, "Alberta"));
    expect(rowOf(k, "Saskatchewan").season).not.toMatch(/ from /);
    // tzdata 2026f (vendor/icu-tz): British Columbia stays on UTC−7 all year from November 2026.
    expect(rowOf(k, "British Columbia").result).toBe("2:00 AM");
    // Only the main clock is marked, and the answer's own example is on it.
    expect(k.rows.filter((r) => r.main)).toHaveLength(1);
    expect(buildPair(pair("gmt-to-canada-time"), JAN).answer).toContain("9:00 AM GMT = 4:00 AM EST");
  });

  it("GMT to Canada Time, July 2027 (daylight time in the east)", () => {
    const k = clocksOf("gmt-to-canada-time", JUL);
    expect(rowOf(k, "Newfoundland and Labrador").result).toBe("6:30 AM");
    expect(rowOf(k, "Newfoundland and Labrador").abbr).toBe("NDT");
    expect(rowOf(k, "Nova Scotia").result).toBe("6:00 AM");
    expect(rowOf(k, "Nova Scotia").abbr).toBe("ADT");
    expect(rowOf(k, "Ontario").result).toBe("5:00 AM");
    expect(rowOf(k, "Ontario").abbr).toBe("EDT");
    expect(rowOf(k, "Ontario").season).toBe("UTC−5 from 7 Nov 2027");
    expect(rowOf(k, "Saskatchewan").result).toBe("3:00 AM");
    expect(rowOf(k, "British Columbia").result).toBe("2:00 AM");
  });

  it("Canada Time to GMT: 9:00 AM local on each clock", () => {
    const jan = clocksOf("canada-time-to-gmt", JAN);
    expect(jan.side).toBe("from");
    expect(rowOf(jan, "Newfoundland and Labrador").result).toBe("12:30 PM GMT");
    expect(rowOf(jan, "Ontario").result).toBe("2:00 PM GMT");
    expect(rowOf(jan, "Saskatchewan").result).toBe("3:00 PM GMT");
    const jul = clocksOf("canada-time-to-gmt", JUL);
    expect(rowOf(jul, "Newfoundland and Labrador").result).toBe("11:30 AM GMT");
    expect(rowOf(jul, "Ontario").result).toBe("1:00 PM GMT");
    expect(rowOf(jul, "Saskatchewan").result).toBe("3:00 PM GMT");
  });

  it("every Canadian row agrees with Intl in the region's own zone", () => {
    for (const now of [JAN, JUL]) {
      const k = clocksOf("gmt-to-canada-time", now);
      const w = new Date(now);
      const instant = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate(), 9, 0); // 9:00 AM GMT
      for (const r of k.rows) {
        const tz = tzOfRegion("canada", r.regions[0].name);
        expect(r.result, `${r.regions[0].name} ${new Date(now).toISOString()}`).toBe(intlClock(tz, instant));
      }
      expect(k.rows.length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe("country clocks: Australia", () => {
  it("EST to Australia Time, January 2027 (southern summer)", () => {
    const k = clocksOf("est-to-australia-time", JAN);
    expect(k.resultHeading).toBe("9:00 AM EST is");
    const nsw = rowOf(k, "New South Wales");
    expect(nsw.main).toBe(true);
    expect([nsw.result, nsw.abbr, nsw.shift]).toEqual(["1:00 AM", "AEDT", 1]);
    expect(nsw.season).toBe("UTC+10 from 4 Apr 2027");
    expect([rowOf(k, "South Australia").result, rowOf(k, "South Australia").abbr, rowOf(k, "South Australia").shift]).toEqual(["12:30 AM", "ACDT", 1]);
    expect([rowOf(k, "Queensland").result, rowOf(k, "Queensland").shift]).toEqual(["12:00 AM", 1]);
    expect(rowOf(k, "Queensland").season).toBe("all year");
    expect([rowOf(k, "Northern Territory").result, rowOf(k, "Northern Territory").shift]).toEqual(["11:30 PM", 0]);
    expect([rowOf(k, "Western Australia").result, rowOf(k, "Western Australia").abbr, rowOf(k, "Western Australia").shift]).toEqual(["10:00 PM", "AWST", 0]);
    // The rows run east to west.
    const offsets = k.rows.map((r) => r.offsetText);
    expect(offsets[0]).toBe("UTC+11");
    expect(offsets[offsets.length - 1]).toBe("UTC+8");
  });

  it("EST to Australia Time, July 2027 (southern winter, EDT on the US side)", () => {
    const k = clocksOf("est-to-australia-time", JUL);
    expect(k.resultHeading).toBe("9:00 AM EDT is");
    expect([rowOf(k, "New South Wales").result, rowOf(k, "New South Wales").abbr, rowOf(k, "New South Wales").shift]).toEqual(["11:00 PM", "AEST", 0]);
    expect(rowOf(k, "South Australia").result).toBe("10:30 PM");
    expect(rowOf(k, "South Australia").abbr).toBe("ACST");
    // Queensland reads like New South Wales in July but keeps its own row: it never changes its clocks.
    expect(rowOf(k, "Queensland").result).toBe("11:00 PM");
    expect(rowOf(k, "Queensland")).not.toBe(rowOf(k, "New South Wales"));
    expect(rowOf(k, "Northern Territory").result).toBe("10:30 PM");
    expect(rowOf(k, "Western Australia").result).toBe("9:00 PM");
  });

  it("Australia Time to UTC and every row against Intl", () => {
    const k = clocksOf("australia-time-to-utc", JAN);
    expect(rowOf(k, "Western Australia").result).toBe("1:00 AM UTC");
    expect(rowOf(k, "New South Wales").result).toBe("10:00 PM UTC");
    expect(rowOf(k, "New South Wales").shift).toBe(-1);
    for (const now of [JAN, JUL]) {
      const kk = clocksOf("est-to-australia-time", now);
      const instant = buildPair(pair("est-to-australia-time"), now).rows[9].instant; // 9:00 AM on the EST side
      for (const r of kk.rows) {
        const tz = tzOfRegion("australia", r.regions[0].name);
        expect(r.result).toBe(intlClock(tz, instant));
        const shift = intlDay(tz, instant) > intlDay("America/New_York", instant) ? 1 : intlDay(tz, instant) < intlDay("America/New_York", instant) ? -1 : 0;
        expect(r.shift).toBe(shift);
      }
    }
  });
});

describe("pages without a multi-offset country side", () => {
  it("render no clocks table", () => {
    for (const slug of ["pst-to-est", "est-to-india-time", "pst-to-germany-time", "london-time-to-new-york-time"]) {
      expect(buildPair(pair(slug), JAN).countryClocks, slug).toEqual([]);
    }
  });
});

describe("conversion table heading", () => {
  it("does not say 'time' twice when the label already ends in Time", () => {
    expect(buildPair(pair("pst-to-germany-time"), JAN).tableHeading).toBe("PST to Germany Time conversion table");
    expect(buildPair(pair("gmt-to-canada-time"), JAN).tableHeading).toBe("GMT to Canada Time conversion table");
    expect(buildPair(pair("pst-to-est"), JAN).tableHeading).toBe("PST to EST time conversion table");
    expect(buildPair(pair("india-time-to-est"), JAN).tableHeading).toBe("India Time to EST time conversion table");
  });
});
