import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * No route may export `dynamicParams = false`.
 *
 * Production serves ISR entries from Redis (cache-handler.mjs), and Next never reads the build's prerendered HTML
 * through a custom cache handler. When a page's entry is missing -- the year-rollover revalidatePath("/", "layout")
 * deletes every tagged key, an entry expires, or Redis is reconnecting -- a `dynamicParams = false` route answers
 * the prerendered path with a 404 (Next's NoFallbackError), and Cloudflare stores that 404 for s-maxage. On
 * 1-2 Jan 2027, 36 of the 62 /zones pages, /time-zone-map and six /time-zone and /daylight-saving-time pages in the
 * sitemaps answered 404 that way. With `true`, a miss renders the page, and each route's own notFound() keeps an
 * unknown slug a real 404 (CLAUDE.md rule 6).
 */

function pages(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...pages(p));
    else if (/^(page|layout)\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

const ROUTES = pages(join(__dirname, "..", "src", "app"));

describe("dynamicParams", () => {
  it("finds the app routes", () => {
    expect(ROUTES.some((p) => p.includes(join("zones", "[abbr]")))).toBe(true);
  });

  it("no route exports dynamicParams = false", () => {
    const bad = ROUTES.filter((p) => /export\s+const\s+dynamicParams\s*=\s*false/.test(readFileSync(p, "utf8")));
    expect(bad).toEqual([]);
  });

  // The four routes that were `false` until 2 Jan 2027 (the hub routes answer their own 404 through seo-kit).
  const FORMER = ["zones/[abbr]", "time-zone/[place]", "daylight-saving-time/[country]", "time-zone-map/[[...region]]"];
  it.each(FORMER)("/%s renders on a miss and answers an unknown slug with notFound()", (route) => {
    const s = readFileSync(join(__dirname, "..", "src", "app", ...route.split("/"), "page.tsx"), "utf8");
    expect(s).toMatch(/export\s+const\s+dynamicParams\s*=\s*true/);
    expect(s).toMatch(/if \(![a-z]+\) notFound\(\);/);
  });
});
