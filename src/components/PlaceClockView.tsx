import Link from "next/link";
import Converter from "./Converter";
import LiveClock from "./LiveClock";
import LiveTime from "./LiveTime";
import { Ad } from "./Ad";
import { contentDate, contentDateLabel } from "@/seo/content-dates";
import { Answer, Crumbs, Faq, JsonLd, LinkList, Updated } from "./Blocks";
import { graph, ld } from "@/seo/meta";
import type { PlaceContent } from "@/content/place";
import { DstSection, FactsTable, ZonesTable } from "./PlaceView";
import { LocalityBlocks } from "./LocalityBlocks";
import { PageSectionBlock, rewriteFaqs } from "./PageChanges";
import { pageRewrite } from "@/content/page-changes";
import type { Locality } from "@/content/locality";

/**
 * Place clock pages, /time/{country}[/{city|region}] (docs/06 D). Kept apart from the multi-zone and zone views in
 * PlaceView.tsx so a change to this template dates only the place family (scripts/content-dates.mjs, GR-36).
 */
export function PlaceView({ c, locality }: { c: PlaceContent; locality?: Locality | null }) {
  const faqs = rewriteFaqs(c.path, c.faqs);
  return (
    <>
      <Crumbs items={c.crumbs} />
      <h1>{c.h1}</h1>
      <Answer text={c.answer} />

      <LiveClock tz={c.names.primary} label={c.names.name} />

      {c.zoneRows.length > 1 ? (
        <ZonesTable rows={c.zoneRows} name={c.names.name} href={c.multiZoneHref} />
      ) : null}

      <section>
        <h2>Convert {c.names.name} time</h2>
        <Converter initial={c.converterSides} heading={`Convert ${c.names.name} time`} />
      </section>

      <Ad slot="place-1" lazy={false} />

      <FactsTable facts={c.zoneFacts} heading={`Time zone of ${c.names.name}`} />

      {locality ? <LocalityBlocks l={locality} history /> : null}

      {c.compareRows.length ? (
        <section>
          <h2>Time difference between {c.names.name} and other cities</h2>
          <div className="tablewrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">City</th>
                  <th scope="col">Difference</th>
                  <th scope="col">Local time</th>
                </tr>
              </thead>
              <tbody>
                {c.compareRows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row">
                      <Link href={r.href} prefetch={false}>
                        {r.label}
                      </Link>
                    </th>
                    <td>{r.diffText}</td>
                    <td className="t">
                      <LiveTime tz={r.tz} withDay />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <DstSection
        years={c.dstYears}
        name={c.names.name}
        observes={c.observesDst}
        offsetFallback={c.zoneFacts.find((f) => f.label === "UTC offset")?.value ?? "the same offset"}
        dstHref={c.dstHref}
        lead={c.dstLead}
        rewrite={(text) => pageRewrite(c.path, text)}
      />

      <PageSectionBlock path={c.path} />

      <Ad slot="place-2" />

      <Faq items={faqs} heading={`${c.names.name} time FAQ`} id="faq" />

      {c.children.map((g) => (
        <section key={g.heading}>
          <h2>{g.heading}</h2>
          <LinkList items={g.items} cols tight />
        </section>
      ))}

      <Updated date={contentDateLabel("place", { path: c.path })} />

      <JsonLd
        data={graph([
          ld.breadcrumbs(c.crumbs),
          ld.city({
            name: c.names.full,
            countryName: c.names.countryName,
            timeZone: c.names.primary,
            lat: c.lat,
            lng: c.lng,
            kind: c.jsonLdKind,
          }),
          ld.faqPage(faqs),
          ld.webPage(c.title, c.path, c.description, contentDate("place", { path: c.path })),
        ])}
      />
    </>
  );
}
