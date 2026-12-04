import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ZONE_BY_SLUG } from "@/data/zones";
import { isHourPair, isIndexedPair } from "@/seo/gate";
import { consolidatedLead } from "@/seo/consolidation";
import { DST_GUIDE_ANCHOR, DST_GUIDE_PATH, DST_GUIDE_ZONES, PAGE_SECTION_PATHS, pageSection } from "@/content/page-changes";

/**
 * Engine page changes (src/content/page-changes.ts): one section per page, exactly as the engine's repo task worded
 * it, with every number from the engine. Pinned on 4 Dec 2026 with the vendored tzdata.
 */
const NOW = Date.UTC(2026, 11, 4, 12);
const M = "−"; // the site's Unicode minus in offsets

const EXPECTED: Record<string, { heading: string; text: string }> = {};

describe("engine page sections", () => {
  it("every section is pinned here, and every pinned section renders", () => {
    expect(PAGE_SECTION_PATHS().sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const [path, want] of Object.entries(EXPECTED)) expect(pageSection(path, NOW), path).toEqual(want);
  });

  it("sits only on indexed, self-canonical pair and hour pages", () => {
    for (const path of PAGE_SECTION_PATHS()) {
      const [slug, hour] = path.slice(1).split("/");
      expect(isIndexedPair(slug), path).toBe(true);
      if (hour) expect(isHourPair(slug), path).toBe(true);
      else expect(consolidatedLead(path), path).toBeNull();
    }
  });

  it("renders nothing on any other page", () => {
    expect(pageSection("/pst-to-est", NOW)).toBeNull();
    expect(pageSection("/pst-to-est/9am", NOW)).toBeNull();
  });

  it("writes no offset by hand: the module has no literal UTC offset", () => {
    const src = readFileSync("src/content/page-changes.ts", "utf8");
    expect(src).not.toMatch(/UTC[+−-]\d/);
    expect(M).toBe("−");
  });
});

describe("the daylight saving guide link on zone pages", () => {
  it("names real zone pages and the guide's path and anchor", () => {
    for (const slug of DST_GUIDE_ZONES) expect(ZONE_BY_SLUG.has(slug), slug).toBe(true);
    expect(DST_GUIDE_PATH).toBe("/guides/daylight-saving-time-vs-standard-time");
    expect(DST_GUIDE_ANCHOR).toBe("daylight saving time vs standard time");
  });

  it("goes through seo-kit's HubLink, so it is plain text until the hub publishes the guide", () => {
    const src = readFileSync("src/components/PageChanges.tsx", "utf8");
    expect(src).toMatch(/from "@zeplik\/seo-kit\/server"/);
    expect(src).toMatch(/<HubLink kit=\{hubKit\}/);
    expect(readFileSync("src/components/PlaceView.tsx", "utf8")).toMatch(/<DstGuideSentence slug=\{c\.slug\} \/>/);
  });
});
