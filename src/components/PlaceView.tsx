import Link from "next/link";
import Converter from "./Converter";
import LiveClock from "./LiveClock";
import LiveTime from "./LiveTime";
import { Ad } from "./Ad";
import { contentDate, contentDateLabel } from "@/seo/content-dates";
import { Answer, Crumbs, Faq, JsonLd, LinkList, Updated } from "./Blocks";
import { graph, ld } from "@/seo/meta";
import type { MultiZoneContent, ZoneContent } from "@/content/place";
import { DstGuideSentence, PageSectionBlock, rewriteFaqs } from "./PageChanges";

export function ZonesTable({
  rows,
  name,
  href,
}: {
  rows: MultiZoneContent["zoneRows"];
  name: string;
  href?: string | null;
}) {
  return (
    <section>
      <h2>Time zones in {name}</h2>
      <div className="tablewrap">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">Time zone</th>
              <th scope="col">Offset now</th>
              <th scope="col">Local time</th>
              <th scope="col">Main areas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.tz}>
                <th scope="row">
                  {r.area ? (
                    <>
                      {r.area.label}
                      <br />
                      <span className="small">{r.area.seasonal}</span>
                    </>
                  ) : (
                    <>
                      {r.longName} <span className="mono">({r.abbr})</span>
                    </>
                  )}
                </th>
                <td className="t">{r.offsetText}</td>
                <td className="t">
                  <LiveTime tz={r.tz} />
                </td>
                <td className="wide">
                  {r.area
                    ? r.area.places.join(", ")
                    : r.cities.length
                    ? r.cities.map((c, i) => (
                        <span key={c.href}>
                          {i > 0 ? ", " : ""}
                          <Link href={c.href} prefetch={false}>
                            {c.name}
                          </Link>
                        </span>
                      ))
                    : r.tz}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {href ? (
        <p>
          <Link href={href} prefetch={false}>
            More about the {name} time zones
          </Link>
          .
        </p>
      ) : null}
    </section>
  );
}

export function FactsTable({ facts, heading }: { facts: { label: string; value: string }[]; heading: string }) {
  return (
    <section>
      <h2>{heading}</h2>
      <div className="tablewrap">
        <table className="tbl">
          <tbody>
            {facts.map((f) => (
              <tr key={f.label}>
                <th scope="row">{f.label}</th>
                <td className="wide mono">{f.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function DstSection({
  years,
  name,
  observes,
  offsetFallback,
  dstHref,
  lead,
  rewrite,
}: {
  years: { year: number; changes: { dateText: string; text: string; direction: string }[] }[];
  name: string;
  observes: boolean;
  offsetFallback: string;
  dstHref?: string | null;
  /** Says which part of a multi-zone place changes its clocks when the main zone does not. */
  lead?: string | null;
  /** The page's sentence replacements (src/content/page-changes.ts), applied to the no-change sentence. */
  rewrite?: (text: string) => string;
}) {
  // The place keeps one offset, but every place it is compared with that moves its clocks still moves the gap, so
  // "conversions never shift" was false wherever the page compared it with such a place (corrected 2 Jan 2027).
  const steady = `${name} does not observe daylight saving time. The clocks stay on ${offsetFallback} all year. The gap to another place still changes when that place moves its own clocks.`;
  const changes = years.map((y) => (
    <div key={y.year}>
      <h3>{y.year}</h3>
      <ul>
        {y.changes.map((c, i) => (
          <li key={i}>
            <strong>{c.dateText}:</strong> {c.text}
          </li>
        ))}
      </ul>
    </div>
  ));
  return (
    <section>
      <h2>Daylight saving time in {name}</h2>
      {lead ? (
        <>
          <p>{lead}</p>
          {changes}
        </>
      ) : !observes || !years.length ? (
        <p>{rewrite ? rewrite(steady) : steady}</p>
      ) : (
        changes
      )}
      {dstHref ? (
        <p>
          <Link href={dstHref} prefetch={false}>
            Full daylight saving time schedule for {name}
          </Link>
          , including the rule each change follows.
        </p>
      ) : null}
    </section>
  );
}

export function MultiZoneView({ c }: { c: MultiZoneContent }) {
  return (
    <>
      <Crumbs items={c.crumbs} />
      <h1>{c.h1}</h1>
      <Answer text={c.answer} />

      <LiveClock tz={c.names.primary} label={`${c.names.name} — main zone`} />

      <ZonesTable rows={c.zoneRows} name={c.names.name} />

      <section>
        <h2>Convert {c.names.name} time</h2>
        <Converter initial={c.converterSides} heading={`Convert ${c.names.name} time`} />
      </section>

      <Ad slot="mz-1" lazy={false} />

      <FactsTable facts={c.zoneFacts} heading={`Main time zone of ${c.names.name}`} />

      <DstSection
        years={c.dstYears}
        name={c.names.name}
        observes={c.observesDst}
        offsetFallback={c.zoneFacts.find((f) => f.label === "UTC offset")?.value ?? "the same offset"}
        dstHref={c.dstHref}
        lead={c.dstLead}
      />

      {c.siblings.length ? (
        <section>
          <h2>Other places that span several time zones</h2>
          <LinkList items={c.siblings} cols tight />
        </section>
      ) : null}

      <Faq items={c.faqs} heading={`${c.names.name} time zone FAQ`} id="faq" />

      <p>
        <Link href={c.placeHref} prefetch={false}>
          Current time in {c.names.name}
        </Link>
      </p>

      <Updated date={contentDateLabel("multi-zone", { path: c.path })} />

      <JsonLd
        data={graph([
          ld.breadcrumbs(c.crumbs),
          ld.faqPage(c.faqs),
          ld.webPage(c.title, c.path, c.description, contentDate("multi-zone", { path: c.path })),
        ])}
      />
    </>
  );
}

/**
 * `whereExtra` and `conversionsExtra` are optional slots at the end of the "Where it is used" and
 * conversion sections, filled by src/app/zones/[abbr]/page.tsx (the zone family's own file), so a
 * zone-only line never re-dates the place pages that share this component. Absent, they render nothing.
 */
export function ZoneView({
  c,
  whereExtra,
  conversionsExtra,
}: {
  c: ZoneContent;
  whereExtra?: React.ReactNode;
  conversionsExtra?: React.ReactNode;
}) {
  const faqs = rewriteFaqs(c.path, c.faqs);
  return (
    <>
      <Crumbs items={c.crumbs} />
      <h1>{c.h1}</h1>
      <Answer text={c.answer} />
      {c.note ? <p className="note">{c.note}</p> : null}

      <LiveClock tz={c.zone.iana} label={c.zone.abbr} sub={c.offsetText} />
      {c.inForceNote ? <p className="note">{c.inForceNote}</p> : null}

      <section>
        <h2>Convert {c.zone.abbr}</h2>
        <Converter initial={c.converterSides} heading={`Convert ${c.zone.abbr}`} />
      </section>

      <Ad slot="zone-1" lazy={false} />

      <section>
        <h2>Where {c.zone.abbr} is used</h2>
        <p>{c.regionText}.</p>
        {c.countries.length ? (
          <>
            <h3 className="label">Countries on the same offsets</h3>
            <LinkList items={c.countries} cols tight />
          </>
        ) : null}
        {c.cities.length ? (
          <>
            <h3 className="label">Major cities on {c.zone.iana}</h3>
            <LinkList items={c.cities} cols tight />
          </>
        ) : null}
        {whereExtra}
      </section>

      <section>
        <h2>{c.dstHeading}</h2>
        <p>
          {c.dstText}
          <DstGuideSentence slug={c.slug} />
        </p>
      </section>

      <PageSectionBlock path={c.path} />

      {c.conversions.length ? (
        <section>
          <h2>Convert {c.zone.abbr} to other time zones</h2>
          <LinkList items={c.conversions} cols tight />
          {c.moreConversions.length ? (
            <details className="more">
              <summary>
                All {c.conversions.length + c.moreConversions.length} {c.zone.abbr} conversions
              </summary>
              <LinkList items={c.moreConversions} cols tight />
            </details>
          ) : null}
          {conversionsExtra}
        </section>
      ) : null}

      {c.siblingZones.length ? (
        <section>
          <h2>Other time zones</h2>
          <LinkList items={c.siblingZones} cols tight />
        </section>
      ) : null}

      <Faq items={faqs} heading={`${c.zone.abbr} FAQ`} id="faq" />

      <Updated date={contentDateLabel("zone", { path: c.path })} />

      <JsonLd
        data={graph([
          ld.breadcrumbs(c.crumbs),
          ld.faqPage(faqs),
          ld.webPage(c.title, c.path, c.description, contentDate("zone", { path: c.path })),
        ])}
      />
    </>
  );
}
