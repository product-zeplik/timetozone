import { HubRelatedGuides } from "@zeplik/seo-kit/server";
import { hubDaily, hubKit } from "@/seo/hub";
import { hubCopyFeature } from "@/seo/hub-copy";

/**
 * The related-guides block (seo-kit 0.1.13 <HubRelatedGuides>): the content
 * hub's published guides whose pillar is this page's manifest feature (the
 * same feature id as the hub copy slot), so the pillar links its spokes
 * (rulebook 5.4 rule 4, GR-28). Mounted right after <HubCopySlot> on every
 * template that carries the slot, and declared in the status document
 * (relatedGuides: ["*"]): the hub counts it as an internal link only because
 * of that declaration.
 *
 * The hub serves an empty list while the site's related_guides_block flag is
 * off or no guide about the feature is published, and then the block renders
 * NOTHING (no element, no whitespace), so it leaves every page byte-identical
 * until the hub lists a guide. A hub fault is the same empty block. With
 * guides it adds one section.zk-related-guides with an H2 and plain links:
 * never an H1, head tags, JSON-LD, a CTA or an ad.
 *
 * It reads through src/seo/hub.ts's 86400 s client, like the slot, so it never
 * changes a page's revalidate or Cache-Control; the webhook's
 * zeplik:related-guides:<id> tag and the page path show a new list at once.
 */
export function HubRelatedGuidesSlot({ path }: { path: string }) {
  const featureId = hubCopyFeature(path);
  if (!featureId || !hubKit || !hubDaily) return null;
  return <HubRelatedGuides kit={hubKit} featureId={featureId} hub={hubDaily} heading="Related guides" />;
}
