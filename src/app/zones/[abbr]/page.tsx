import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ZONES, ZONE_BY_SLUG } from "@/data/zones";
import { buildZone } from "@/content/place";
import { pageMeta } from "@/seo/meta";
import { ZoneView } from "@/components/PlaceView";

export const revalidate = 86400;
/**
 * true, never false: with the Redis ISR cache (cache-handler.mjs), a path whose entry is missing -- deleted by a
 * revalidatePath("/", "layout"), expired, or unread while Redis reconnects -- is not read from the build's HTML.
 * Under `dynamicParams = false` Next then answers that prerendered page with a 404 (NoFallbackError), and
 * Cloudflare keeps the 404 for a day: 36 zone pages on 1 Jan 2027, after the year-rollover revalidation. With
 * true, the miss renders the page; an unknown slug still gets a real 404 from notFound() below.
 * tests/dynamic-params.test.ts guards it.
 */
export const dynamicParams = true;

type Params = { params: Promise<{ abbr: string }> };

export function generateStaticParams() {
  return ZONES.map((z) => ({ abbr: z.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { abbr } = await params;
  const z = ZONE_BY_SLUG.get(abbr);
  if (!z) return { title: "Not found" };
  const c = buildZone(z);
  return pageMeta({ title: c.title, description: c.description, path: c.path });
}

/** The six zones the US time zone map draws (src/content/map.ts): a zone on one of them is used by US states. */
const US_MAP_ZONES = new Set([
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
]);
/** The Unix epoch is defined in UTC, so the UTC and GMT pages are where a reader looking for it lands. */
const EPOCH_ZONES = new Set(["Etc/UTC", "Etc/GMT"]);

export default async function ZonePage({ params }: Params) {
  const { abbr } = await params;
  const z = ZONE_BY_SLUG.get(abbr);
  if (!z) notFound();
  const now = Date.now();
  const c = buildZone(z, now);
  // Contextual links to three tool pages Google had not discovered by 10 Dec 2026 (alert state_overdue):
  // each line says what the linked tool does for this zone, and nothing a zone page does not already cover.
  const whereExtra = (
    <>
      {US_MAP_ZONES.has(z.iana) ? (
        <p>
          In the United States, the{" "}
          <Link href="/time-zone-map/usa" prefetch={false}>
            US time zone map
          </Link>{" "}
          shows which zone each state uses.
        </p>
      ) : null}
      {EPOCH_ZONES.has(z.iana) ? (
        <p>
          Computers often store time as a{" "}
          <Link href="/unix-timestamp-converter" prefetch={false}>
            Unix timestamp
          </Link>
          : the number of seconds since 00:00:00 UTC on 1 January 1970.
        </p>
      ) : null}
    </>
  );
  const conversionsExtra = (
    <p>
      For a zone or city that is not listed, the{" "}
      <Link href="/time-calculator" prefetch={false}>
        time calculator
      </Link>{" "}
      gives its difference from {z.abbr} in hours and minutes.
    </p>
  );
  return <ZoneView c={c} whereExtra={whereExtra} conversionsExtra={conversionsExtra} />;
}
