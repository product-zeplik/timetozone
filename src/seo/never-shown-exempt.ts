/**
 * The classes of URL that always stay in the sitemaps, whatever their demand (owner decision of 30 Dec 2026; see
 * scripts/sitemap-never-shown.ts and src/seo/never-shown.ts). Used by the generator and pinned by the tests.
 * SERVER ONLY.
 */
import tier1 from "@/data/pairs-tier1.json";
import manifest from "../../seo/manifest.json";
import { KEYWORDS } from "@/seo/gate";
import { TOOL_LINKS } from "@/content/nav";
import { sectionOf } from "@/seo/hub-sections";

const KEYWORD_URLS = new Set(KEYWORDS.map((k) => k.url));
const TIER1_URLS = new Set(
  (tier1 as { url: string; reverse?: string | null }[]).flatMap((p) => [p.url, p.reverse].filter((u): u is string => Boolean(u)))
);
const TOOLS = new Set(TOOL_LINKS.map((t) => t.href));
const FEATURES = new Set((manifest as { features: { path: string }[] }).features.map((f) => f.path));

/** Why a path is exempt (a short class name), or null when it may be listed. */
export function exemptFromNeverShown(path: string): string | null {
  if (KEYWORD_URLS.has(path)) return "keyword-map";
  if (TIER1_URLS.has(path)) return "pairs-tier1";
  if (path.startsWith("/zones/")) return "zones";
  if (TOOLS.has(path) || FEATURES.has(path)) return "tool-or-feature";
  if (sectionOf(path)) return "hub-section";
  if (path === "/time-zone-map" || path.startsWith("/time-zone-map/")) return "tool-or-feature";
  // The homepage and every single-segment page that is not a pair: tools, section indexes and trust pages
  // (about, contact, privacy, terms, editorial-policy).
  if (path === "/" || (/^\/[a-z0-9-]+$/.test(path) && !path.includes("-to-"))) return "home-section-or-trust";
  return null;
}
