import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
// Next's own matcher for `has` / `missing`, the one its router runs on headers() rules.
import { matchHas } from "next/dist/shared/lib/router/utils/prepare-destination";
import config from "../next.config.mjs";

/**
 * The RSC payload of a page must never be storable at the edge under the page
 * URL (next.config.mjs, RSC_ON_PAGE_URL). Cloudflare keys on the URL and
 * ignores Vary: on 11 Dec 2026 one `RSC: 1` request to a bare page URL put
 * text/x-component in the edge cache for a day, served to every visitor and to
 * Googlebot after it.
 */

type Cond = { type: "header" | "query"; key: string; value?: string };
type Rule = { source: string; has?: Cond[]; missing?: Cond[]; headers: { key: string; value: string }[] };

async function rscRule(): Promise<Rule> {
  const rules = (await config.headers!()) as Rule[];
  const rule = rules.find((r) => r.has?.some((h) => h.type === "header" && h.key.toLowerCase() === "rsc"));
  if (!rule) throw new Error("next.config.mjs headers() has no rule for requests carrying the rsc header");
  return rule;
}

const matches = (rule: Rule, headers: Record<string, string>, query: Record<string, string>) =>
  matchHas({ headers } as never, query, rule.has, rule.missing) !== false;

describe("RSC payload on a page URL", () => {
  it("is marked not storable by any cache, Cloudflare included", async () => {
    const rule = await rscRule();
    expect(rule.source).toBe("/:path*");
    const h = Object.fromEntries(rule.headers.map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["cache-control"]).toMatch(/\bno-store\b/);
    expect(h["cache-control"]).toMatch(/\bprivate\b/);
    expect(h["cdn-cache-control"]).toBe("no-store");
    expect(h["cloudflare-cdn-cache-control"]).toBe("no-store");
  });

  it("applies to an RSC request without _rsc, and only to it", async () => {
    const rule = await rscRule();
    // The poisoning shape: RSC on the bare page URL (any other query string).
    expect(matches(rule, { rsc: "1" }, {})).toBe(true);
    expect(matches(rule, { rsc: "1", "next-router-prefetch": "1" }, { cachecheck: "x" })).toBe(true);
    // The router's own fetches carry _rsc: their own cache key, left cacheable.
    expect(matches(rule, { rsc: "1" }, { _rsc: "1abcd" })).toBe(false);
    // A page request keeps its edge caching.
    expect(matches(rule, {}, {})).toBe(false);
    expect(matches(rule, { "next-router-prefetch": "1" }, {})).toBe(false);
  });

  it("is not overridden by middleware: no page response gets a Cache-Control there", async () => {
    const { middleware } = await import("../src/middleware");
    for (const path of ["/", "/est-to-pst", "/world-clock"]) {
      const res = await middleware(new NextRequest(`https://timetozone.com${path}`, { headers: { host: "timetozone.com", rsc: "1" } }));
      expect(res.headers.get("cache-control"), path).toBeNull();
    }
  });
});
