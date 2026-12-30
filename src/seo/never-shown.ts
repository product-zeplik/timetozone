/**
 * Never-shown URLs kept out of the sitemaps (owner decision of 30 Dec 2026; src/data/sitemap-never-shown.json,
 * written by scripts/sitemap-never-shown.ts). A listed URL had no Search Console impression, no click, no pageview
 * and no backlink in all hub data. It stays exactly as it was for visitors and crawlers: 200, `index, follow`,
 * self-canonical and internally linked. Only the sitemaps leave it out. Never noindex, never a canonical elsewhere,
 * never a hub page control (keep_all_pages). SERVER ONLY.
 */
import data from "@/data/sitemap-never-shown.json";

const LISTED = new Set((data as { paths: string[] }).paths);

/** True for a path (`/time/usa/akron`) the sitemaps leave out. */
export function isNeverShown(path: string): boolean {
  return LISTED.has(path);
}

export const NEVER_SHOWN_AS_OF = (data as { asOf: string }).asOf;
