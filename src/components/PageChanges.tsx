import { HubLink } from "@zeplik/seo-kit/server";
import { hubDaily, hubKit } from "@/seo/hub";
import { DST_GUIDE_ANCHOR, DST_GUIDE_PATH, DST_GUIDE_ZONES, pageSection } from "@/content/page-changes";

/**
 * Engine page changes (src/content/page-changes.ts): the one section the content hub asked for on a single page.
 * Renders nothing on every other page.
 */
export function PageSectionBlock({ path }: { path: string }) {
  const s = pageSection(path);
  if (!s) return null;
  return (
    <section data-page-change="section">
      <h2>{s.heading}</h2>
      <p>{s.text}</p>
    </section>
  );
}

/**
 * The link from a zone page's daylight saving paragraph to the hub guide on daylight saving time vs standard time,
 * on the zone pages the link plan names. seo-kit's HubLink renders the anchor as plain text until the hub publishes
 * the guide, so the page never links a 404 (seo-check 8.2-13). Renders nothing on other zone pages.
 */
export function DstGuideSentence({ slug }: { slug: string }) {
  if (!DST_GUIDE_ZONES.has(slug)) return null;
  return (
    <>
      {" "}
      For how the two differ, read{" "}
      {hubKit ? (
        <HubLink kit={hubKit} hub={hubDaily ?? undefined} href={DST_GUIDE_PATH}>
          {DST_GUIDE_ANCHOR}
        </HubLink>
      ) : (
        DST_GUIDE_ANCHOR
      )}
      .
    </>
  );
}
