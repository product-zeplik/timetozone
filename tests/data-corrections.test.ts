/**
 * Data corrections of 26 Dec 2026 (scripts/build-data.mjs): zones another country's tzdata row lent a
 * country, city rows the city data filed in the wrong state, corrupted province names, and the article a
 * country name takes inside a sentence.
 */
import { describe, expect, it } from "vitest";
import { COUNTRY_BY_ISO, PLACES, REGIONS, countryInSentence, parsePair } from "@/engine/entities";
import { buildPair } from "@/content/pair";

const country = (iso2: string) => {
  const c = COUNTRY_BY_ISO.get(iso2);
  if (!c) throw new Error(`no country ${iso2}`);
  return c;
};

describe("country zone lists", () => {
  it("Australia does not list Asia/Tokyo (zone1970.tab's Eyre Bird Observatory row)", () => {
    expect(country("AU").zones).not.toContain("Asia/Tokyo");
    expect(country("AU").zones).toContain("Australia/Eucla");
  });
  it("Vietnam, Antarctica and the French Southern Territories lose the zones lent by another country", () => {
    expect(country("VN").zones).toEqual(["Asia/Ho_Chi_Minh"]);
    expect(country("AQ").zones).not.toContain("Asia/Singapore");
    expect(country("TF").zones).toEqual(["Indian/Maldives"]);
  });
  it("zones a country names with its own IANA id, or keeps cities on, stay", () => {
    expect(country("CA").zones).toEqual(expect.arrayContaining(["America/Panama", "America/Phoenix", "America/Puerto_Rico"]));
    expect(country("MY").zones).toContain("Asia/Singapore");
    expect(country("UA").zones).toContain("Europe/Simferopol");
    expect(country("NL").zones).toEqual(["Europe/Brussels"]);
  });
});

describe("city rows filed in the wrong state", () => {
  it("Natal is in Rio Grande do Norte on America/Fortaleza", () => {
    const natal = PLACES.filter((p) => p.countrySlug === "brazil" && p.name === "Natal");
    expect(natal).toHaveLength(1);
    expect(natal[0]).toMatchObject({ slug: "natal", region: "Rio Grande do Norte", tz: "America/Fortaleza" });
  });
  it("Crato is in Ceará and Vila Velha in Espírito Santo, once each", () => {
    const one = (name: string) => PLACES.filter((p) => p.countrySlug === "brazil" && p.name === name);
    expect(one("Crato").map((p) => [p.slug, p.region, p.tz])).toEqual([["crato", "Ceará", "America/Fortaleza"]]);
    expect(one("Vila Velha").map((p) => [p.slug, p.region, p.tz])).toEqual([["vila-velha", "Espírito Santo", "America/Sao_Paulo"]]);
  });
  it("the old city entities redirect to the real city in pair URLs", () => {
    const p = parsePair("natal-rio-grande-do-norte-time-to-est");
    expect(p?.canonical).toBe(false);
    expect(p?.slug).toBe("natal-time-to-est");
  });
});

describe("province names", () => {
  it("Magadan Oblast keeps its URL", () => {
    const r = REGIONS.find((x) => x.countrySlug === "russia" && x.slug === "maga-buryatdan");
    expect(r?.name).toBe("Magadan Oblast");
    expect(REGIONS.some((x) => x.name === "Maga Buryatdan")).toBe(false);
  });
  it("Moscow Oblast keeps its URL", () => {
    expect(REGIONS.find((x) => x.countrySlug === "russia" && x.slug === "moskovsskaya")?.name).toBe("Moscow Oblast");
  });
});

describe("country names inside a sentence", () => {
  it("takes 'the' where the name needs one", () => {
    expect(countryInSentence(country("US"))).toBe("the US");
    expect(countryInSentence(country("GB"))).toBe("the UK");
    expect(countryInSentence(country("NL"))).toBe("the Netherlands");
    expect(countryInSentence(country("PH"))).toBe("the Philippines");
    expect(countryInSentence(country("CA"))).toBe("Canada");
  });
  it("the clocks table lead reads 'for the US'", () => {
    const p = parsePair("pst-to-us-time");
    if (!p) throw new Error("no pair");
    const k = buildPair(p, Date.UTC(2027, 0, 15, 12)).countryClocks[0];
    expect(k.lead).toContain("different clocks for the US.");
    expect(k.name).toBe("US");
  });
});
