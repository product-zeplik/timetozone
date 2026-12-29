import { Ad } from "./Ad";
import { Answer, Crumbs, Faq, JsonLd, Updated } from "./Blocks";
import { graph, ld } from "@/seo/meta";
import type { FaqItem } from "./Blocks";
import { contentDate, contentDateLabel, type ContentFamily } from "@/seo/content-dates";
import { homeBreadcrumbs } from "@/seo/page-jsonld";
import { HubCopySlot } from "./HubCopySlot";
import { HubRelatedGuidesSlot } from "./HubRelatedGuidesSlot";

export interface ToolPageProps {
  h1: string;
  title: string;
  description: string;
  path: string;
  answer: React.ReactNode;
  crumbName: string;
  children: React.ReactNode; // the tool itself
  extra?: React.ReactNode;
  faqs: FaqItem[];
  faqHeading: string;
  /** Which entry of seo/content-dates.json dates this page (never the clock). */
  family: ContentFamily;
  adSlot?: string;
}

export function ToolPage({
  h1,
  title,
  description,
  path,
  answer,
  crumbName,
  children,
  extra,
  faqs,
  faqHeading,
  family,
  adSlot = "tool-1",
}: ToolPageProps) {
  const crumbs =
    path === "/"
      ? [{ name: "Home", path: "/" }]
      : [
          { name: "Home", path: "/" },
          { name: crumbName, path },
        ];
  return (
    <>
      {path === "/" ? null : <Crumbs items={crumbs} />}
      <h1>{h1}</h1>
      <Answer>{answer}</Answer>
      {children}
      <Ad slot={adSlot} lazy={false} />
      {extra}
      <Faq items={faqs} heading={faqHeading} id="faq" />
      {/* Hub copy for this page's manifest feature: renders nothing until the owner approves copy. */}
      <HubCopySlot path={path} />
      {/* The hub's published guides about this feature: renders nothing until the hub lists one. */}
      <HubRelatedGuidesSlot path={path} />
      <Updated date={contentDateLabel(family, { path })} />
      <JsonLd
        data={graph([
          ...(path === "/" ? [] : [ld.breadcrumbs(crumbs)]),
          ld.webApplication(h1, description, path),
          ld.faqPage(faqs),
          ld.webPage(title, path, description, contentDate(family, { path })),
        ])}
      />
      {/* The homepage is a tool page (seo/manifest.json): WebApplication + BreadcrumbList (manual 6). */}
      {path === "/" ? <JsonLd data={homeBreadcrumbs()} /> : null}
    </>
  );
}
