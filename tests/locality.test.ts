import { describe, expect, it } from "vitest";
import { PLACE_BY_KEY, parsePair } from "@/engine/entities";
import { cityLocality } from "@/content/locality";
import { buildPair } from "@/content/pair";
import { offsetMinutes } from "@/engine/tz";

/**
 * City facts (src/content/locality.ts): two cities on one IANA zone answer every conversion with the same numbers, so
 * these are what tells their pages apart. Every value is computed from the city's coordinates and the tz database.
 */
const NOV = Date.UTC(2026, 10, 29, 12);
const city = (k: string) => {
  const p = PLACE_BY_KEY.get(k);
  if (!p) throw new Error(`no place ${k}`);
  return p;
};

describe("city locality", () => {
  it("same-zone siblings get their own coordinates, solar offset and neighbours", () => {
    const a = cityLocality(city("canada/abbotsford"), NOV);
    const k = cityLocality(city("canada/kelowna"), NOV);
    expect(a.tz).toBe(k.tz);
    expect(a.coords).not.toBe(k.coords);
    expect(a.solar).not.toBe(k.solar);
    expect(a.boundary[0].href).not.toBe(k.boundary[0].href);
    expect(a.sameClock.map((x) => x.href)).toContain("/time/canada/vancouver");
  });

  it("mean solar time comes from the longitude, 4 minutes per degree", () => {
    const l = cityLocality(city("uk/leeds"), NOV);
    // Leeds is at about 1.58 degrees W: mean solar time UTC-0:06, so GMT runs 6 minutes ahead of the sun.
    expect(l.solar).toMatch(/mean solar time in Leeds is UTC−0:06/);
    expect(l.solar).toMatch(/on UTC\+0 its clocks run 6 minutes ahead of the sun/);
  });

  it("the nearest clock change is a city whose clock differs from this one", () => {
    const p = city("canada/abbotsford");
    const l = cityLocality(p, NOV);
    expect(l.boundary.length).toBe(3);
    for (const r of l.boundary) {
      const q = PLACE_BY_KEY.get(r.href.replace("/time/", ""))!;
      // differs on at least one day of the year: here in winter (BC keeps UTC-7, Washington State is on UTC-8)
      const jan = Date.UTC(2027, 0, 15, 12);
      expect(offsetMinutes(q.tz, jan)).not.toBe(offsetMinutes(p.tz, jan));
    }
  });

  it("records the zone's offsets since 1970 (the British Standard Time experiment for London)", () => {
    const l = cityLocality(city("uk/leeds"), NOV);
    expect(l.history).toEqual(expect.arrayContaining([{ span: "1970 to 1971", text: "UTC+1 all year" }]));
  });

  it("a city pair page carries its city block and links the same conversion from neighbouring cities", () => {
    process.env.TTZ_TEMPLATE_V2 = "on";
    const c = buildPair(parsePair("abbotsford-time-to-bst")!, NOV);
    expect(c.v2!.locality.map((l) => l.name)).toEqual(["Abbotsford"]);
    const near = c.related.find((g) => g.heading === "BST from cities near Abbotsford");
    expect(near?.items.map((i) => i.href)).toContain("/vancouver-time-to-bst");
    expect(c.crumbs.map((x) => x.path)).toEqual(["/", "/world-clock", "/time/canada", "/time/canada/abbotsford", "/abbotsford-time-to-bst"]);
    expect(c.intro1).toMatch(/to the time in Abbotsford:/);
    delete process.env.TTZ_TEMPLATE_V2;
  });
});
