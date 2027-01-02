import { describe, expect, it } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ZONES } from "@/data/zones";
import { buildPlace, buildZone, resolvePlace } from "@/content/place";
import { buildPair } from "@/content/pair";
import { indexedPairs, staticPlacePaths } from "@/seo/gate";
import { parsePair } from "@/engine/entities";
import { DstSection } from "@/components/PlaceView";

/**
 * Two template sentences corrected on 2 Jan 2027, site-wide:
 * - a place without daylight saving time said "The clocks stay on UTC+X all year, so conversions never shift", which
 *   is false on every page that compares it with a place that changes its clocks (its own table does);
 * - a zone whose name ends in "Time" read "the current Eastern Time time".
 * The pair FAQ's "so conversions never shift for daylight saving time" is kept only where neither side changes.
 */
// The components use the classic JSX runtime under vitest's esbuild.
(globalThis as { React?: typeof React }).React = React;

const JAN = Date.UTC(2027, 0, 2, 12);
const JUL = Date.UTC(2027, 6, 15, 12);

describe("places without daylight saving time", () => {
  const steadyPages = staticPlacePaths()
    .map((p) => ({ path: p, t: resolvePlace(p.slice("/time/".length).split("/")) }))
    .filter((x) => x.t)
    .map((x) => ({ path: x.path, c: buildPlace(x.t!, JAN) }))
    .filter((x) => !x.c.observesDst && !x.c.dstLead && !x.c.dstYears.length);

  it("finds them", () => {
    expect(steadyPages.length).toBeGreaterThan(10);
    expect(steadyPages.map((x) => x.path)).toContain("/time/japan");
  });

  it("never say that conversions never shift", () => {
    for (const { path, c } of steadyPages) {
      const html = renderToStaticMarkup(
        createElement(DstSection, {
          years: c.dstYears,
          name: c.names.name,
          observes: c.observesDst,
          offsetFallback: c.zoneFacts.find((f) => f.label === "UTC offset")?.value ?? "the same offset",
          dstHref: c.dstHref,
          lead: c.dstLead,
        })
      );
      expect(html, path).not.toMatch(/never shift/);
      expect(html, path).toMatch(/The gap to another place still changes when that place moves its own clocks\./);
      for (const f of c.faqs) expect(f.a, path).not.toMatch(/never shift/);
    }
  });
});

describe("zone pages", () => {
  it("never double the word time", () => {
    for (const z of ZONES) {
      for (const at of [JAN, JUL]) {
        const c = buildZone(z, at);
        const text = [c.answer, c.dstText, c.regionText, ...c.faqs.flatMap((f) => [f.q, f.a])].join(" ");
        expect(text, z.slug).not.toMatch(/\btime time\b/i);
      }
    }
    const et = buildZone(ZONES.find((z) => z.slug === "et")!, JAN);
    expect(et.faqs.map((f) => f.a).join(" ")).toContain("shows the current Eastern Time, updated every second.");
  });
});

describe("pair pages", () => {
  it("say conversions never shift only when neither side changes its clocks", () => {
    let checked = 0;
    // Every 25th indexed pair (building all of them takes minutes), plus pairs with one steady side and with two.
    const sample = [...indexedPairs()].filter((_, i) => i % 25 === 0);
    sample.push("israel-time-to-ist", "ist-to-est", "gmt-to-ist", "jst-to-kst", "ist-to-sgt");
    for (const slug of sample) {
      const p = parsePair(slug);
      if (!p) continue;
      const c = buildPair(p, JAN);
      const faqs = c.faqs.map((f) => f.a).join(" ");
      if (!/never shift/.test(faqs)) continue;
      checked++;
      const changing = c.faqs.filter((f) => /^Does .* change for daylight saving time\?$/.test(f.q) && f.a.startsWith("Yes."));
      expect(changing, slug).toEqual([]);
    }
    expect(checked).toBeGreaterThan(0);
  });
});
