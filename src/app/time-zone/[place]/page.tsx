import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMultiZone, resolveMultiZone } from "@/content/place";
import { multiZoneEntities } from "@/seo/gate";
import { pageMeta } from "@/seo/meta";
import { MultiZoneView } from "@/components/PlaceView";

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

type Params = { params: Promise<{ place: string }> };

export function generateStaticParams() {
  return multiZoneEntities().map((e) => ({ place: e.slug }));
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { place } = await params;
  const t = resolveMultiZone(place);
  if (!t) return { title: "Not found" };
  const c = buildMultiZone(t);
  return pageMeta({ title: c.title, description: c.description, path: c.path });
}

export default async function MultiZonePage({ params }: Params) {
  const { place } = await params;
  const t = resolveMultiZone(place);
  if (!t) notFound();
  const now = Date.now();
  const c = buildMultiZone(t, now);
  return <MultiZoneView c={c} />;
}
