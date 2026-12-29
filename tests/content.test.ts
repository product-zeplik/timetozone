import { describe, expect, it } from "vitest";
import { COUNTRIES, PLACES, REGIONS, parsePair } from "@/engine/entities";
import { buildHour, buildPair } from "@/content/pair";
import { diffMinutes } from "@/engine/pair";
import { fmtDate, fmtOffset, nextTransition, offsetMinutes as offsetMinutesAt, seasonalOffsets, transitionWall, transitionsInYear, type Transition } from "@/engine/tz";
import { REGION_OFFSET_TOKEN, zoneRegion } from "@/content/labels";
import { abbrFor } from "@/engine/side";
import { buildMultiZone, buildPlace, buildZone, resolveMultiZone, resolvePlace, targetSide } from "@/content/place";
import { buildDstCountry, buildDstHub, resolveDstCountry } from "@/content/dst";
import { ZONE_BY_SLUG } from "@/data/zones";
import { clip, firstThatFits, title } from "@/seo/meta";

const JAN = Date.UTC(2027, 0, 15, 12);
const JUL = Date.UTC(2027, 6, 15, 12);
const dstDateText = (t: Transition) => fmtDate(transitionWall(t), true);

const pair = (slug: string) => {
  const p = parsePair(slug);
  if (!p) throw new Error(`no pair ${slug}`);
  return p;
};

describe("seo/meta", () => {
  it("title brands only when it fits in 60", () => {
    expect(title("Short")).toBe("Short | TimeToZone");
    const long = "A".repeat(55);
    expect(title(long)).toBe(long);
  });
  it("clip cuts at a word boundary", () => {
    const out = clip("one two three four five six seven eight nine ten", 20);
    expect(out.length).toBeLessThanOrEqual(20);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toContain("  ");
  });
  it("firstThatFits picks the first candidate within the limit", () => {
    expect(firstThatFits(["x".repeat(70), "short"], 60)).toBe("short");
  });
});

describe("buildPair", () => {
  const c = buildPair(pair("pst-to-est"), JAN);

  it("matches the docs/06 template", () => {
    expect(c.title).toBe("PST to EST Converter – Pacific Time to Eastern Time");
    expect(c.title.length).toBeLessThanOrEqual(60);
    expect(c.h1).toBe("PST to EST Converter");
    expect(c.answer).toBe("EST is 3 hours ahead of PST. 9:00 AM PST = 12:00 PM EST.");
  });
  it("description fits and leads with the conversion", () => {
    expect(c.description.length).toBeLessThanOrEqual(155);
    expect(c.description.startsWith("Convert PST to EST:")).toBe(true);
  });
  it("has 24 table rows and at least 6 FAQs", () => {
    expect(c.rows.length).toBe(24);
    expect(c.faqs.length).toBeGreaterThanOrEqual(6);
    for (const f of c.faqs) {
      expect(f.q.length).toBeGreaterThan(8);
      expect(f.a.length).toBeGreaterThan(8);
    }
  });
  it("PST to EST has a single difference period", () => {
    expect(c.diffConstant).toBe(true);
    expect(c.diffPeriodsList.length).toBe(1);
  });
  it("answers the PT/PST question", () => {
    expect(c.faqs.some((f) => f.q === "Is PT the same as PST?")).toBe(true);
  });
  it("links the reverse pair and the two sides", () => {
    expect(c.reverseHref).toBe("/est-to-pst");
    const hrefs = c.related.flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs).toContain("/zones/pst");
    expect(hrefs).toContain("/zones/est");
  });
  it("hour pairs link all 24 hours", () => {
    const group = c.related.find((g) => g.heading.endsWith("by hour"));
    expect(group?.items.length).toBe(24);
    expect(group?.items[9].href).toBe("/pst-to-est/9am");
  });
  it("EST to IST lists three difference periods", () => {
    const i = buildPair(pair("est-to-ist"), JAN);
    expect(i.diffConstant).toBe(false);
    expect(i.diffPeriodsList.length).toBe(3);
    expect(i.answer).toContain("10 hours 30 minutes");
  });
  // Engine task 1019: /israel-time-to-ist said "The gap changes 3 times in 2026 because the two sides switch to
  // daylight saving time on different dates": three periods are two changes, and India has no clock change.
  it("the gap changes as often as the periods say, on their dates, for the side that changes", () => {
    const at = Date.UTC(2026, 11, 29, 12);
    const il = buildPair(pair("israel-time-to-ist"), at);
    const faq = il.faqs[0].a;
    expect(faq).toContain("The gap changes twice in 2026, on 27 March and 25 October, because Israel Time changes its clocks and IST does not.");
    expect(il.diffLead).toContain("because Israel Time changes its clocks and IST does not");
    expect(il.diffLead).not.toContain("the two sides");
    const ce = buildPair(pair("cst-to-cet"), at);
    expect(ce.faqs[0].a).toContain(`changes ${ce.diffPeriodsList.length - 1} times in 2026`);
    expect(ce.faqs[0].a).toContain("because the two sides change their clocks on different dates");
    for (const slug of ["est-to-ist", "pst-to-gmt", "aest-to-est", "cet-to-ist"]) {
      const c = buildPair(pair(slug), at);
      if (c.diffConstant) continue;
      const n = c.diffPeriodsList.length - 1;
      expect(c.faqs[0].a, slug).toContain(n === 1 ? "changes once" : n === 2 ? "changes twice" : `changes ${n} times`);
    }
  });
  it("same-region pairs are a constant hour and explained", () => {
    const e = buildPair(pair("est-to-edt"), JAN);
    expect(e.diffConstant).toBe(true);
    expect(e.answer).toContain("1 hour");
  });
  it("explains when a page's zone name is not in force", () => {
    const w = buildPair(pair("est-to-bst"), JAN);
    expect(w.inForceNotes.join(" ")).toContain("BST");
    // in July the EST side is the one out of force, so the note is about EST
    const s = buildPair(pair("est-to-bst"), JUL);
    expect(s.inForceNotes.join(" ")).toContain("EDT");
    expect(s.inForceNotes.join(" ")).not.toContain("BST");
  });
  it("spelled-out zone slugs carry their code", () => {
    const p = buildPair(pair("est-to-philippine-time"), JAN);
    expect(p.B).toBe("Philippine Time (PHT)");
    expect(p.title).toContain("PHT");
  });
  it("place pairs work in both directions", () => {
    const a = buildPair(pair("india-time-to-est"), JAN);
    expect(a.h1).toBe("India Time to EST Converter");
    const b = buildPair(pair("london-time-to-new-york-time"), JAN);
    expect(b.h1).toBe("London Time to New York Time Converter");
  });
  it("marks working-hour rows", () => {
    expect(c.rows.filter((r) => r.biz).length).toBe(5);
  });
});

describe("buildHour", () => {
  const h = buildHour(pair("pst-to-est"), 9, JAN);
  it("uses the searched form in the title", () => {
    expect(h.title.startsWith("9am PST to EST")).toBe(true);
    expect(h.title.length).toBeLessThanOrEqual(60);
  });
  it("uses the spaced form in the H1", () => {
    expect(h.h1).toBe("9 AM PST to EST");
  });
  it("answers with the numbers", () => {
    expect(h.answer).toBe("9:00 AM PST is 12:00 PM EST.");
  });
  it("labels noon and midnight", () => {
    expect(buildHour(pair("pst-to-est"), 12, JAN).h1).toBe("12 PM (noon) PST to EST");
    expect(buildHour(pair("pst-to-est"), 0, JAN).h1).toBe("12 AM (midnight) PST to EST");
  });
  it("shows four quarter-hour conversions and 8 other zones", () => {
    expect(h.quarters.length).toBe(4);
    expect(h.quarters[2]).toContain("9:30 AM PST");
    expect(h.otherRows.length).toBe(8);
  });
  it("links the previous and next hour", () => {
    expect(h.prevHref).toBe("/pst-to-est/8am");
    expect(h.nextHref).toBe("/pst-to-est/10am");
    expect(buildHour(pair("pst-to-est"), 0, JAN).prevHref).toBe("/pst-to-est/11pm");
  });
  it("descriptions differ between pairs that share a live abbreviation", () => {
    const bst = buildHour(pair("est-to-bst"), 9, JAN);
    const gmt = buildHour(pair("est-to-gmt"), 9, JAN);
    expect(bst.description).not.toBe(gmt.description);
  });
});

describe("buildPlace", () => {
  it("London", () => {
    const t = resolvePlace(["uk", "london"]);
    expect(t).toBeTruthy();
    const c = buildPlace(t!, JAN);
    expect(c.h1).toBe("Current Time in London, United Kingdom");
    expect(c.title).toBe("Time in London, UK Now – Current Local Time | TimeToZone");
    expect(c.answer).toContain("GMT");
    expect(c.compareRows.length).toBe(10);
    expect(c.observesDst).toBe(true);
  });
  it("Texas has Central and Mountain", () => {
    const t = resolvePlace(["usa", "texas"]);
    const c = buildPlace(t!, JAN);
    expect(c.zoneRows.length).toBe(2);
    expect(c.zoneRows.map((r) => r.abbr).sort()).toEqual(["CST", "MST"]);
    expect(c.multiZoneHref).toBe("/time-zone/texas");
  });
  it("New York city and state do not collide", () => {
    const city = buildPlace(resolvePlace(["usa", "new-york"])!, JAN);
    const state = buildPlace(resolvePlace(["usa", "new-york-state"])!, JAN);
    expect(city.h1).not.toBe(state.h1);
    expect(city.title).not.toBe(state.title);
    expect(city.h1).toBe("Current Time in New York (NYC), United States");
  });
  it("India has no DST", () => {
    const c = buildPlace(resolvePlace(["india"])!, JAN);
    expect(c.observesDst).toBe(false);
    expect(c.answer).toContain("does not observe daylight saving time");
    expect(c.children.length).toBeGreaterThan(0);
  });
  it("unknown places resolve to null", () => {
    expect(resolvePlace(["narnia"])).toBeNull();
    expect(resolvePlace(["uk", "nowhere"])).toBeNull();
    expect(resolvePlace(["uk", "london", "extra"])).toBeNull();
  });
});

describe("buildMultiZone", () => {
  it("Texas", () => {
    const t = resolveMultiZone("texas");
    const c = buildMultiZone(t!, JAN);
    expect(c.h1).toBe("What Time Zone Is Texas?");
    expect(c.zoneRows.length).toBe(2);
    expect(c.title.length).toBeLessThanOrEqual(60);
  });
  it("Arizona names the Navajo Nation zone (America/Denver) and keeps out-of-state cities off the page", () => {
    const t = resolveMultiZone("arizona");
    const c = buildMultiZone(t!, JAN);
    expect(c.zoneRows.map((r) => r.tz)).toEqual(["America/Phoenix", "America/Denver"]);
    const navajo = c.zoneRows[1];
    expect(navajo.area?.label).toBe("Navajo Nation (America/Denver)");
    expect(navajo.area?.seasonal).toBe(
      "Mountain Standard Time (MST, UTC\u22127) in winter and Mountain Daylight Time (MDT, UTC\u22126) in summer"
    );
    expect(navajo.area?.places).toEqual(["Window Rock", "Tuba City", "Kayenta", "Chinle"]);
    expect(navajo.cities).toEqual([]);
    const text = JSON.stringify(c.zoneRows.map((r) => [r.cities, r.area?.places])) + JSON.stringify(c.faqs);
    for (const city of ["Denver", "Albuquerque", "El Paso", "Salt Lake City", "Aurora", "Colorado Springs"]) {
      expect(text).not.toContain(city);
    }
    expect(c.faqs.map((f) => f.a)).toEqual([
      "Most of Arizona uses Mountain Standard Time (MST, UTC\u22127) all year. The Navajo Nation in the northeast observes daylight saving time, so it is on MDT (UTC\u22126) from March to November.",
      "MST all year: Phoenix, Mesa, Tucson, Glendale (and the Hopi Reservation). MST/MDT with DST: the Navajo Nation (Window Rock, Tuba City, Kayenta).",
      "No. Arizona outside the Navajo Nation stays on MST all year; the Navajo Nation changes its clocks on the US DST dates, while the Hopi Reservation inside it does not.",
    ]);
    // The same text in July: the FAQ and the card name seasons, not the clock of the day.
    expect(buildMultiZone(t!, JUL).faqs).toEqual(c.faqs);
  });
  it("Arizona's title, answer, meta and DST section tell its two MST zones apart, from the engine", () => {
    const t = resolveMultiZone("arizona")!;
    const phoenix = seasonalOffsets("America/Phoenix", 2027);
    const denver = seasonalOffsets("America/Denver", 2027);
    expect(phoenix.dst).toBeNull();
    expect(denver.dst).not.toBeNull();
    const mst = abbrFor("America/Phoenix", JAN);
    const navajo = `${abbrFor("America/Denver", JAN)}/${abbrFor("America/Denver", JUL)}`;
    const navajoOffsets = `${fmtOffset(denver.std)}/${fmtOffset(denver.dst!)}`;
    const answers: string[] = [];
    for (const at of [JAN, JUL]) {
      const c = buildMultiZone(t, at);
      // The abbreviation list of the title names each abbreviation once.
      const list = c.title.replace(/ \| TimeToZone$/, "").split("? ")[1].split(", ");
      expect(new Set(list).size).toBe(list.length);
      expect(c.title).toBe("What Time Zone Is Arizona? MST, MDT | TimeToZone");
      expect(c.title.length).toBeLessThanOrEqual(60);
      expect(c.answer).not.toMatch(/MST \(UTC−7\), MST \(UTC−7\)/);
      expect(c.answer).toContain(`Most of Arizona stays on ${mst} (${fmtOffset(phoenix.std)}) all year and does not observe daylight saving time.`);
      expect(c.answer).toContain(`The Navajo Nation in the northeast follows ${navajo} (${navajoOffsets})`);
      expect(c.description).toContain(`(${mst}, ${navajo})`);
      // The DST section no longer says flatly that Arizona does not observe DST: it names the Navajo Nation and
      // lists that zone's computed clock changes.
      expect(c.dstLead).toContain("Most of Arizona does not observe daylight saving time");
      expect(c.dstLead).toContain("The Navajo Nation in the northeast does");
      const changes = c.dstYears.flatMap((y) => y.changes);
      expect(changes.length).toBe(4);
      const year = c.dstYears[0].year;
      const firstChange = transitionsInYear("America/Denver", year)[0];
      expect(changes[0].dateText).toBe(dstDateText(firstChange));
      expect(changes[0].text).toContain(`from ${abbrFor("America/Denver", JAN)} (${fmtOffset(denver.std)}) to ${abbrFor("America/Denver", JUL)} (${fmtOffset(denver.dst!)})`);
      answers.push(c.answer);
    }
    // The same answer in winter and summer.
    expect(answers[0]).toBe(answers[1]);
    expect(answers[0]).toBe(
      "Most of Arizona stays on MST (UTC−7) all year and does not observe daylight saving time. The Navajo Nation in the northeast follows MST/MDT (UTC−7/UTC−6): it is on MDT from March to November."
    );
  });
  it("zones that share an abbreviation are named by their seasons; distinct ones are not", () => {
    const tam = buildMultiZone(resolveMultiZone("tamaulipas")!, JAN);
    expect(tam.title).toBe("What Time Zone Is Tamaulipas? CST, CDT | TimeToZone");
    expect(tam.answer).toBe(
      "Tamaulipas uses 2 time zones: CST/CDT (UTC−6/UTC−5), CST (UTC−6 all year). Reynosa is on CST."
    );
    expect(tam.dstLead).toBeNull();
    const mexico = buildMultiZone(resolveMultiZone("mexico")!, JAN);
    expect(mexico.dstLead).toContain("The main time zone of Mexico, CST (America/Mexico_City), does not observe daylight saving time");
    for (const slug of ["texas", "florida", "indiana", "idaho"]) {
      const c = buildMultiZone(resolveMultiZone(slug)!, JAN);
      expect(c.answer).toMatch(new RegExp(`^${c.names.name} uses ${c.zoneRows.length} time zones: ${c.zoneRows.map((r) => `${r.abbr} \\(${r.offsetText}\\)`).join(", ")}\\.`));
      expect(c.dstLead).toBeNull();
    }
    expect(buildMultiZone(resolveMultiZone("texas")!, JAN).title).toBe("What Time Zone Is Texas? CST, MST | TimeToZone");
  });
  it("/time/usa/arizona says from the engine that most of Arizona has no DST and the Navajo Nation does", () => {
    const t = resolvePlace(["usa", "arizona"])!;
    const phoenix = seasonalOffsets("America/Phoenix", 2027);
    const denver = seasonalOffsets("America/Denver", 2027);
    const mst = abbrFor("America/Phoenix", JAN);
    const mdt = abbrFor("America/Denver", JUL);
    for (const at of [JAN, JUL]) {
      const c = buildPlace(t, at);
      expect(c.h1).toBe("Current Time in Arizona, United States");
      expect(c.title).toBe("Time in Arizona Now – Current Local Time | TimeToZone");
      const zones = c.faqs.find((f) => f.q === "What time zone is Arizona in?")!.a;
      expect(zones).toContain(`uses 2 time zones: ${mst}, ${abbrFor("America/Denver", JAN)}/${mdt}.`);
      expect(zones).not.toContain(`${mst}, ${mst}.`);
      const dst = c.faqs.find((f) => f.q === "Does Arizona observe daylight saving time?")!.a;
      expect(dst).not.toMatch(/^No\./);
      expect(dst).toContain(`Most of Arizona stays on ${mst} (${fmtOffset(phoenix.std)}) all year.`);
      expect(dst).toContain(`The Navajo Nation in the northeast observes daylight saving time`);
      expect(dst).toContain(`${mdt} (${fmtOffset(denver.dst!)})`);
      expect(dst).toContain("The Hopi Reservation inside it does not.");
      expect(c.description).toContain("No daylight saving time, except in the Navajo Nation.");
      expect(c.dstLead).toContain("The Navajo Nation in the northeast does");
      expect(c.dstYears.flatMap((y) => y.changes).length).toBe(4);
      expect(c.zoneRows[1].area?.label).toBe("Navajo Nation (America/Denver)");
      expect(c.zoneRows[1].cities).toEqual([]);
    }
  });
  it("zone rows list only cities the data places in the region", () => {
    for (const r of REGIONS.filter((x) => x.multiZone)) {
      const t = resolvePlace([r.countrySlug, r.slug]);
      if (!t) continue;
      const c = buildPlace(t, JAN);
      const own = new Set(
        PLACES.filter((p) => p.countrySlug === r.countrySlug && p.regionSlug === r.slug.replace(/-state$/, "")).map(
          (p) => `/time/${p.countrySlug}/${p.slug}`
        )
      );
      for (const row of c.zoneRows) for (const city of row.cities) expect(own.has(city.href), `${r.slug}: ${city.name}`).toBe(true);
    }
    const florida = buildMultiZone(resolveMultiZone("florida")!, JAN);
    expect(florida.zoneRows[0].cities[0].name).toBe("Miami");
    expect(florida.answer).toContain("Miami is on EST.");
    const texas = buildMultiZone(resolveMultiZone("texas")!, JAN);
    expect(texas.zoneRows.flatMap((x) => x.cities.map((y) => y.name))).not.toContain("Chicago");
  });
  it("the Navajo Nation zone changes on the US DST dates", () => {
    const days = (tz: string) =>
      transitionsInYear(tz, 2026).map((x) => {
        const w = transitionWall(x);
        return `${w.month}-${w.day}`;
      });
    expect(days("America/Denver")).toEqual(days("America/Chicago"));
    expect(days("America/Denver")).toEqual(days("America/New_York"));
    expect(transitionsInYear("America/Phoenix", 2026)).toEqual([]);
  });
  it("other multi-zone regions keep the generic rows and FAQ", () => {
    const c = buildMultiZone(resolveMultiZone("texas")!, JAN);
    expect(c.zoneRows.every((r) => r.area === undefined)).toBe(true);
    expect(c.faqs[0].a.startsWith("Texas spans 2 time zones")).toBe(true);
  });
  it("single-zone places are rejected", () => {
    expect(resolveMultiZone("france")).toBeNull();
    expect(resolveMultiZone("india")).toBeNull();
  });
  it("USA is accepted", () => {
    expect(resolveMultiZone("usa")).toBeTruthy();
  });
});

describe("buildZone", () => {
  it("EST", () => {
    const c = buildZone(ZONE_BY_SLUG.get("est")!, JAN);
    expect(c.h1).toBe("Eastern Standard Time (EST)");
    expect(c.title).toBe("EST Time Now – Eastern Standard Time (UTC\u22125) | TimeToZone");
    expect(c.answer.split(/\s+/).length).toBeLessThanOrEqual(50);
    expect(c.answer).toContain("UTC−5");
    expect(c.conversions.length).toBeGreaterThan(8);
    expect(c.faqs.length).toBeGreaterThanOrEqual(4);
  });
  it("notes when a standard name is out of force", () => {
    expect(buildZone(ZONE_BY_SLUG.get("est")!, JUL).inForceNote).toContain("EDT");
    expect(buildZone(ZONE_BY_SLUG.get("est")!, JAN).inForceNote).toBeUndefined();
  });
  it("fixed zones say they never change", () => {
    const c = buildZone(ZONE_BY_SLUG.get("ist")!, JUL);
    expect(c.answer).toContain("does not change for daylight saving time");
  });
  it("generic zones describe the clocks", () => {
    const c = buildZone(ZONE_BY_SLUG.get("et")!, JAN);
    expect(c.answer).toContain("local time on the clocks");
  });
  it("every curated zone builds with a title within 60", () => {
    for (const z of ZONE_BY_SLUG.values()) {
      const c = buildZone(z, JAN);
      expect(c.title.length, z.slug).toBeLessThanOrEqual(60);
      expect(c.description.length, z.slug).toBeLessThanOrEqual(155);
      expect(c.h1.length, z.slug).toBeGreaterThan(3);
    }
  });

  // /zones/et and /zones/pt said "It does not change for daylight saving time." in their meta description: the
  // sentence followed the curated kind and the counterpart link, not the engine, so the generic names (ET, CT,
  // MT, PT) and the std zones without a counterpart (WET, CLT) said it, and every daylight zone said it "becomes"
  // its standard name "during daylight saving time". The statement is now asked of the engine, here too.
  const engineSeasons = (tz: string, at: number) => {
    const y = new Date(at).getUTCFullYear();
    const observes = transitionsInYear(tz, y).length > 0 && transitionsInYear(tz, y + 1).length > 0;
    return { observes, ...seasonalOffsets(tz, y) };
  };
  for (const [when, at] of [
    ["January", JAN],
    ["July", JUL],
    ["today", Date.now()],
  ] as const) {
    it(`every zone's daylight-saving statement matches the engine (${when})`, () => {
      for (const z of ZONE_BY_SLUG.values()) {
        const c = buildZone(z, at);
        const s = engineSeasons(z.iana, at);
        const never = /does not change for daylight saving time/;
        if (!s.observes) {
          expect(c.description, z.slug).toMatch(never);
          expect(c.dstText, z.slug).toMatch(never);
          if (z.kind !== "generic") expect(c.answer, z.slug).toMatch(never);
          continue;
        }
        expect(s.dst, z.slug).not.toBeNull();
        expect(c.description, z.slug).not.toMatch(never);
        expect(c.answer, z.slug).not.toMatch(never);
        expect(c.dstText, z.slug).not.toMatch(never);
        // Both offsets the clock moves between are named, in the meta and (but for a generic name) the answer.
        for (const off of [fmtOffset(s.std), fmtOffset(s.dst!)]) {
          expect(c.description, `${z.slug} ${off}`).toContain(off);
          if (z.kind !== "generic") expect(c.answer, `${z.slug} ${off}`).toContain(off);
        }
        // A daylight name is never said to "become" something during daylight saving time.
        if (z.kind === "dst") expect(c.description, z.slug).not.toMatch(/becomes \S+ \(UTC.+?\) during daylight/);
        // A generic name says which name and offset its clock shows in each season.
        if (z.kind === "generic") {
          expect(c.note, z.slug).toContain(fmtOffset(s.std));
          expect(c.note, z.slug).toContain(fmtOffset(s.dst!));
        }
        // A clock change goes between two names, never one name at two offsets ("from WET (UTC+0) to WET (UTC+1)").
        const m = /from (\S+) \((UTC\S*?)\) to (\S+) \((UTC\S*?)\)/.exec(c.dstText);
        expect(m, z.slug).not.toBeNull();
        if (m && m[2] !== m[4] && !m[1].startsWith("UTC")) expect(m[1], z.slug).not.toBe(m[3]);
      }
    });
  }

  it("a zone on its summer offset never shows its standard abbreviation (WET -> WEST, CLT -> CLST)", () => {
    for (const z of ZONE_BY_SLUG.values()) {
      const s = seasonalOffsets(z.iana, 2027);
      if (s.dst === null) continue;
      const stdAt = offsetMinutesAt(z.iana, JAN) === s.std ? JAN : JUL;
      const dstAt = stdAt === JAN ? JUL : JAN;
      expect(abbrFor(z.iana, dstAt), z.slug).not.toBe(abbrFor(z.iana, stdAt));
    }
    expect(abbrFor("Europe/Lisbon", JUL)).toBe("WEST");
    expect(abbrFor("America/Santiago", JAN)).toBe("CLST");
    expect(abbrFor("America/Santiago", JUL)).toBe("CLT");
  });

  it("a region's {offset:...} token names a clock that keeps one offset, and renders as that offset", () => {
    let tokens = 0;
    for (const z of ZONE_BY_SLUG.values()) {
      for (const segment of z.region.split(";")) {
        for (const m of segment.matchAll(REGION_OFFSET_TOKEN)) {
          tokens++;
          expect(segment, z.slug).toMatch(/all year/);
          expect(nextTransition(m[1], Date.now()), `${z.slug} ${m[1]}`).toBeNull();
        }
      }
      const text = zoneRegion(z);
      expect(text, z.slug).not.toMatch(/[{}]/);
      expect(buildZone(z, JAN).regionText, z.slug).toBe(zoneRegion(z, JAN));
    }
    expect(tokens).toBeGreaterThanOrEqual(3);
    expect(zoneRegion(ZONE_BY_SLUG.get("mt")!, JAN)).toContain("Alberta stays on UTC−6 all year");
    expect(zoneRegion(ZONE_BY_SLUG.get("pt")!, JAN)).toContain("most of British Columbia stays on UTC−7 all year");
  });

  // British Columbia (tz 2026b), Alberta (2026c) and Manitoba (2026e) made their 8 March 2026 spring forward their
  // last clock change. A North American zone that changes its clocks must not list them, or their cities, as
  // places on it, except in a clause that says they stay on one offset all year.
  it("North American zones that change their clocks do not list a Canadian province that stopped", () => {
    const stopped = REGIONS.filter(
      (r) => r.countrySlug === "canada" && transitionsInYear(r.primary, 2027).length === 0 && transitionsInYear(r.primary, 2025).length > 0
    );
    const stoppedTz = new Set(stopped.map((r) => r.primary));
    expect([...stoppedTz]).toEqual(expect.arrayContaining(["America/Winnipeg", "America/Edmonton", "America/Vancouver"]));
    const names = [
      ...stopped.map((r) => r.name),
      ...PLACES.filter((p) => p.countrySlug === "canada" && stoppedTz.has(p.tz)).map((p) => p.name),
    ];
    for (const z of ZONE_BY_SLUG.values()) {
      if (!z.iana.startsWith("America/") || transitionsInYear(z.iana, 2027).length === 0) continue;
      for (const segment of z.region.split(";")) {
        if (/all year/.test(segment)) continue;
        for (const n of names) expect(segment, `${z.slug}: ${n}`).not.toMatch(new RegExp(`\\b${n}\\b`));
      }
      if (z.kind === "dst") expect(z.region, z.slug).not.toMatch(/Canadian Pacific/);
    }
  });

  it("the difference between a zone and its counterpart is the engine's shift", () => {
    const c = buildZone(ZONE_BY_SLUG.get("gmt")!, JAN);
    const faq = c.faqs.find((f) => f.q === "What is the difference between GMT and BST?");
    expect(faq?.a).toContain("BST is one hour ahead of GMT");
  });
});

describe("DST pages", () => {
  it("hub lists this year and next", () => {
    const c = buildDstHub(JAN);
    expect(c.year).toBe(2027);
    expect(c.blocks.length).toBe(2);
    expect(c.blocks[0].rows.length).toBeGreaterThan(4);
    expect(c.answer).toContain("2027");
    expect(c.countries.length).toBeGreaterThan(40);
  });
  it("USA country page has the right 2027 dates", () => {
    const country = resolveDstCountry("usa");
    const c = buildDstCountry(country!, JAN);
    expect(c.h1).toBe("Daylight Saving Time in the United States (2027–2028)");
    const all = c.schedules.flatMap((s) => s.years.flatMap((y) => y.changes));
    expect(all.some((ch) => ch.dateText === "14 March 2027")).toBe(true);
    expect(all.some((ch) => ch.dateText === "7 November 2027")).toBe(true);
    expect(c.nonObserving.length).toBeGreaterThan(0); // Arizona, Hawaii
  });
  it("UK rule text", () => {
    const c = buildDstCountry(resolveDstCountry("uk")!, JAN);
    const fwd = c.schedules[0].years[0].changes.find((ch) => ch.direction === "forward");
    expect(fwd?.rule).toBe("last Sunday in March");
  });
  it("countries without DST resolve to null", () => {
    expect(resolveDstCountry("india")).toBeNull();
    expect(resolveDstCountry("japan")).toBeNull();
  });
});

describe("every place page uses its own time zone", () => {
  // The side registry is keyed by slug and slugs collide across entity types.
  // The US state Georgia and the country Georgia both want "georgia-time";
  // the country claimed it, so /time/usa/georgia read "Georgia is on Eastern
  // Standard Time - UTC+4 (UTC-5) right now. Georgia does not observe
  // daylight saving time" -- abbreviation, DST verdict and next-change date
  // all computed for Tbilisi. Armenia in Colombia had the same problem with
  // Yerevan. Neither is visible in a diff, so it is asserted over the whole
  // data set rather than for the two names that happen to be known.
  it("no country, region or place borrows another entity's zone", () => {
    const wrong: string[] = [];
    for (const country of COUNTRIES) {
      const s = targetSide({ kind: "country", country } as never);
      if (s.tz !== country.primary) wrong.push(`country ${country.slug}: ${s.tz} != ${country.primary}`);
    }
    for (const region of REGIONS) {
      const s = targetSide({ kind: "region", region } as never);
      if (s.tz !== region.primary) wrong.push(`region ${region.countrySlug}/${region.slug}: ${s.tz} != ${region.primary}`);
    }
    for (const place of PLACES) {
      const s = targetSide({ kind: "place", place } as never);
      if (s.tz !== place.tz) wrong.push(`place ${place.countrySlug}/${place.slug}: ${s.tz} != ${place.tz}`);
    }
    expect(wrong).toEqual([]);
  });

  it("the abbreviation and the offset on a page describe the same zone", () => {
    // "Eastern Standard Time - UTC+4 (UTC-5)" was the shape of the bug: the
    // abbreviation came from the side, the offset from the entity's own zone.
    const wrong: string[] = [];
    for (const region of REGIONS.slice(0, 200)) {
      const t = resolvePlace([region.countrySlug, region.slug]);
      if (!t) continue;
      const c = buildPlace(t, JAN);
      const m = /– (UTC[+\u2212-][\d:]+) \((UTC[+\u2212-][\d:]+)\)/.exec(c.answer);
      if (m && m[1] !== m[2]) wrong.push(`${region.countrySlug}/${region.slug}: ${m[1]} vs ${m[2]}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe("hour pages are told apart from their siblings", () => {
  // Google was serving /pst-to-est/12am to people searching "5am pst to est".
  // Titles, H1s, canonicals and sibling anchors were all already correct and
  // distinct; what was not was the body, where the answer sentence was followed
  // by sixty words of converter chrome identical on all 24 pages.
  const SLUGS = ["pst-to-est", "est-to-ist", "ist-to-est", "pst-to-pkt"];

  it("all 24 hours of a pair carry a different lead", () => {
    for (const slug of SLUGS) {
      const p = pair(slug);
      const leads = new Set(Array.from({ length: 24 }, (_, h) => buildHour(p, h, JAN).lead));
      expect(leads.size, slug).toBe(24);
    }
  });

  it("the lead carries the hour in 24-hour form, which the answer never does", () => {
    const p = pair("pst-to-est");
    for (const [h, want] of [
      [0, "00:00"],
      [5, "05:00"],
      [12, "12:00"],
      [17, "17:00"],
      [23, "23:00"],
    ] as [number, string][]) {
      expect(buildHour(p, h, JAN).lead, `${h} lead`).toContain(want);
    }
    // And it is genuinely a form the answer does not already carry -- except at
    // noon, where the 12-hour clock also reads 12:00.
    for (const [h, want] of [
      [0, "00:00"],
      [5, "05:00"],
      [17, "17:00"],
      [23, "23:00"],
    ] as [number, string][]) {
      expect(buildHour(p, h, JAN).answer, `${h} answer`).not.toContain(want);
    }
  });

  // The half hour and the reverse direction each cross midnight on their own
  // schedule: reading PST to EST backwards, midnight EST is 9 PM PST the day
  // before, and on a +5:30 offset 18:00 lands on one day while 18:30 lands on
  // the next. A clause that inherits the hour's shift, or omits one, dates the
  // conversion wrongly. Checked against the offset arithmetic directly rather
  // than against the same shift bookkeeping that produced the sentence.
  it("every clause of the lead states its own day shift", () => {
    for (const slug of SLUGS) {
      const p = pair(slug);
      const diff = diffMinutes(p.from, p.to, JAN);
      const marker = (mins: number) => (mins < 0 ? "(previous day)" : mins >= 1440 ? "(next day)" : "");
      for (let h = 0; h < 24; h++) {
        const lead = buildHour(p, h, JAN).lead;
        const half = lead.slice(lead.indexOf("Half past"), lead.indexOf("Read the other way"));
        const rev = lead.slice(lead.indexOf("Read the other way"));
        const wantHalf = marker(h * 60 + 30 + diff);
        const wantRev = marker(h * 60 - diff);
        const shifted = (t: string) => t.includes("(next day)") || t.includes("(previous day)");
        expect(shifted(half), `${slug} ${h} half past: ${half}`).toBe(wantHalf !== "");
        expect(shifted(rev), `${slug} ${h} reverse: ${rev}`).toBe(wantRev !== "");
        if (wantHalf) expect(half, `${slug} ${h} half past`).toContain(wantHalf);
        if (wantRev) expect(rev, `${slug} ${h} reverse`).toContain(wantRev);
      }
    }
  });
});
