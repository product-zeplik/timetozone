/**
 * Never-shown duplicate pair pages and their lead (owner decision of 29 Nov 2026; src/data/consolidation.json,
 * written by scripts/consolidation.ts). A consolidated URL stays 200, `index, follow` and linked for visitors; its
 * canonical names the lead page of its clock pair and it leaves the sitemaps. Never combined with noindex
 * (rulebook 8.2). SERVER ONLY.
 */
import data from "@/data/consolidation.json";

const MAP = (data as { map: Record<string, string> }).map;
const LEADS = new Set(Object.values(MAP));

/** The lead path (`/ist-to-est`) of a consolidated pair path (`/mumbai-time-to-est`), else null. */
export function consolidatedLead(path: string): string | null {
  return MAP[path] ?? null;
}

export function isConsolidated(slug: string): boolean {
  return MAP[`/${slug}`] !== undefined;
}

/** True for a page that other, consolidated pages point their canonical at. */
export function isLead(slug: string): boolean {
  return LEADS.has(`/${slug}`);
}

export const CONSOLIDATION_AS_OF = (data as { asOf: string }).asOf;
