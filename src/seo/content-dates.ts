import dates from "../../seo/content-dates.json";
import { fmtDate } from "@/engine/tz";

/**
 * The day each page's content last changed, from git history
 * (seo/content-dates.json, written by scripts/content-dates.mjs).
 *
 * dateModified, the visible "Updated" line and sitemap lastmod all read this,
 * so they agree, and none of them reads the build or request clock (GR-36,
 * manual 11.2 rule 6). Before this they were "today" at render time: a daily
 * revalidate re-dated every page every day with nothing changed.
 *
 * A page's date is its family's, unless a commit that changed only some
 * pages of the family (SCOPED in scripts/content-dates.mjs) dated its
 * sub-family or its exact path later: then the newest of the three.
 */
export type ContentFamily = keyof typeof dates.families;
export type ContentSubfamily = keyof typeof dates.subfamilies;

const FAMILIES = dates.families as Record<ContentFamily, string>;
const SUBFAMILIES = dates.subfamilies as Record<ContentSubfamily, string>;
const PAGES = dates.pages as Record<string, string>;

/** Which page of a family: its path (exact, no trailing slash) and the sub-family it belongs to, if any. */
export interface ContentPage {
  path?: string;
  subfamily?: ContentSubfamily | null;
}

/** `YYYY-MM-DD`, the UTC day of the newest commit that changed this page's content. */
export function contentDate(family: ContentFamily, page: ContentPage = {}): string {
  let d = FAMILIES[family];
  const sub = page.subfamily ? SUBFAMILIES[page.subfamily] : undefined;
  if (sub && sub > d) d = sub;
  const own = page.path ? PAGES[page.path] : undefined;
  if (own && own > d) d = own;
  return d;
}

/** `12 November 2026`, the same form as fmtDate(w, true). */
export function contentDateLabel(family: ContentFamily, page: ContentPage = {}): string {
  const [year, month, day] = contentDate(family, page).split("-").map(Number);
  return fmtDate({ year, month, day } as Parameters<typeof fmtDate>[0], true);
}

/** The newest date across families (sitemap index lastmod). */
export function newestContentDate(families: ContentFamily[]): string {
  return families.map((f) => contentDate(f)).sort().at(-1)!;
}

/**
 * A pair page as content-dates sees it: its path, and sub-family pair-multizone when it renders the
 * per-clock table of a country side with several UTC offsets (src/content/pair.ts countryClocks).
 */
export function pairDatePage(c: { path: string; countryClocks: readonly unknown[] }): ContentPage {
  return { path: c.path, subfamily: c.countryClocks.length ? "pair-multizone" : null };
}
