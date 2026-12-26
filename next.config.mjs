import { fileURLToPath } from "node:url";
import { stableBuildId } from "./scripts/build-id.mjs";
import { fetchPrevious } from "./scripts/static-carry.mjs";

/**
 * Never let the edge store a React Server Components payload under a page URL.
 *
 * A request carrying `RSC: 1` gets the page's RSC payload (text/x-component)
 * instead of its HTML. Next marks that with `Vary: rsc, ...` and the ISR
 * `s-maxage=86400`, but Cloudflare's cache keys on the URL alone and ignores
 * Vary. So one `RSC: 1` request to a bare page URL put the payload in the edge
 * cache for a day, and every visitor and Googlebot after it got
 * text/x-component instead of the page. Measured live on 11 Dec 2026 on
 * throwaway ?cachecheck= URLs: MISS on the RSC request, then HIT
 * text/x-component for a plain request and for the Googlebot user agent.
 *
 * The router's own RSC fetches always carry the `_rsc` query parameter, so
 * they have their own cache key and stay cacheable as before. Only an RSC
 * request on the page URL itself (no `_rsc`) is the poisoning shape, and its
 * response is marked not storable: Cache-Control for any cache, and the
 * CDN-Cache-Control headers Cloudflare reads ahead of it. Middleware never
 * sets Cache-Control on a page response here, and Next keeps one that is
 * already set, so this header is the one that goes out.
 * tests/rsc-edge-cache.test.ts guards it.
 */
const RSC_ON_PAGE_URL = {
  source: "/:path*",
  has: [{ type: "header", key: "rsc" }],
  missing: [{ type: "query", key: "_rsc" }],
  headers: [
    { key: "Cache-Control", value: "private, no-store" },
    { key: "CDN-Cache-Control", value: "no-store" },
    { key: "Cloudflare-CDN-Cache-Control", value: "no-store" },
  ],
};

/**
 * HSTS (rulebook 8.2: one host, HTTPS with HSTS). Production only, so staging,
 * previews and local runs never pin a browser to HTTPS on their host. One year,
 * and deliberately without includeSubDomains or preload: those reach every
 * subdomain of timetozone.com and the preload list is hard to leave.
 * headers() is compiled at `next build`, where the Dockerfile sets SITE_ENV.
 * tests/hsts.test.ts guards it.
 */
export const HSTS_VALUE = "max-age=31536000";
function hstsHeaders() {
  return process.env.SITE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: HSTS_VALUE }] : [];
}

/** @type {import('next').NextConfig} */
const config = {
  output: "standalone",
  /**
   * Deploy skew: edge- and browser-cached HTML names the chunks of the build it
   * came from, and each deploy is a fresh image holding only its own
   * .next/static. Next calls this exactly once per `next build` (never in dev
   * or start), so it is where the build fetches the previous deploys' files the
   * live site still lists (scripts/static-carry.mjs; Railway production only,
   * fail-open). The Dockerfile merges them into the image.
   *
   * The id itself comes from the commit and the build inputs
   * (scripts/build-id.mjs), so two builds of one commit agree on it.
   */
  async generateBuildId() {
    await fetchPrevious(fileURLToPath(new URL(".", import.meta.url)));
    return stableBuildId();
  },
  poweredByHeader: false,
  reactStrictMode: true,
  trailingSlash: false,
  eslint: { ignoreDuringBuilds: true },
  cacheHandler: process.env.REDIS_URL ? new URL("./cache-handler.mjs", import.meta.url).pathname : undefined,
  cacheMaxMemorySize: process.env.REDIS_URL ? 0 : undefined,
  /**
   * Colloquial spellings of the daylight-saving slugs.
   *
   * CLAUDE.md rule 2: synonyms share a URL and spellings redirect. "Daylight
   * savings" is the spelling most people actually type -- it outweighs the
   * correct singular in the keyword map (422,000/mo for "daylight savings"
   * against 167,000 for "daylight saving time") -- but it was never a slug
   * here, so /daylight-savings-time was a hard 404 for anyone who typed or
   * linked the plural. Rule 6 says no soft-404s; a real 404 on the spelling
   * half the world uses is worse. These are 308s to the canonical singular,
   * so no second URL ever targets the same keyword.
   */
  async redirects() {
    const dst = "/daylight-saving-time";
    return [
      { source: "/daylight-savings-time", destination: dst, permanent: true },
      { source: "/daylight-savings", destination: dst, permanent: true },
      { source: "/daylight-savings-time/:country", destination: `${dst}/:country`, permanent: true },
      { source: "/daylight-savings/:country", destination: `${dst}/:country`, permanent: true },
      { source: "/dst", destination: dst, permanent: true },
      // Data corrections of 26 Dec 2026 (scripts/build-data.mjs). City pages of copies the city data filed
      // in the wrong state: the real city now holds the plain slug, so its suffixed page moves there.
      { source: "/time/brazil/natal-rio-grande-do-norte", destination: "/time/brazil/natal", statusCode: 301 },
      { source: "/time/brazil/vila-velha-espirito-santo", destination: "/time/brazil/vila-velha", statusCode: 301 },
      { source: "/time/brazil/crato-amazonas", destination: "/time/brazil/crato", statusCode: 301 },
      // Without the Crozet clock (Asia/Dubai, zone1970.tab only) the French Southern Territories keep one
      // offset, so the multi-zone page goes to the territory's time page.
      { source: "/time-zone/french-southern-territories", destination: "/time/french-southern-territories", statusCode: 301 },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), camera=(), microphone=()" },
          ...hstsHeaders(),
        ],
      },
      {
        source: "/icon.svg",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        // The deploy's asset index (scripts/static-carry.mjs), read by the next
        // build. Never cached: a stale copy would hide this deploy's chunks
        // from the build that follows it.
        source: "/static-assets.json",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
      {
        source: "/brand/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      RSC_ON_PAGE_URL,
    ];
  },
};

export default config;
