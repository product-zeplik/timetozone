import Link from "next/link";
import Converter from "./Converter";
import { Ad } from "./Ad";
import { contentDate, contentDateLabel, pairDatePage } from "@/seo/content-dates";
import { Answer, Crumbs, Faq, JsonLd, Legend, LinkList, Related, Updated } from "./Blocks";
import { ExtensionCta } from "./ExtensionCta";
import { fmtClock, fmtDuration } from "@/engine/tz";
import { graph, ld } from "@/seo/meta";
import { zoneNote } from "@/content/labels";
import type { CountryClocks, HourContent, PairContent } from "@/content/pair";
import { directionPhrase, type Row } from "@/engine/pair";
import { HourValueBlocks, PairValueBlocks } from "./ValueBlocks";
import { TEMPLATE_V2_VERSION } from "@/seo/template-flags";
import { PageSectionBlock } from "./PageChanges";

const shiftText = (shift: number) => (shift === 1 ? "next day" : shift === -1 ? "previous day" : "");
const shiftMark = (shift: number) => (shift === 1 ? "+1" : shift === -1 ? "−1" : "");

/**
 * The 24-hour table as three blocks of eight rows rather than one 24-row
 * column. Each block is a real <table> with its own caption and `th scope`, so
 * featured snippets and screen readers still get proper table semantics, while
 * the section is a third of the height and eight rows scan at a glance.
 */
function HoursGrid({ rows, A, B, date }: { rows: Row[]; A: string; B: string; date: string }) {
  const blocks = [rows.slice(0, 8), rows.slice(8, 16), rows.slice(16, 24)];
  return (
    <div className="hours">
      {blocks.map((block, i) => (
        <div className="block" key={i}>
          <table>
            <caption>
              {fmtClock(block[0].fromH, 0).replace(":00", "")} –{" "}
              {fmtClock(block[block.length - 1].fromH, 0).replace(":00", "")} {A}
            </caption>
            <thead>
              <tr>
                <th scope="col">{A}</th>
                <th scope="col">{B}</th>
              </tr>
            </thead>
            <tbody>
              {block.map((r, j) => (
                <tr key={j} className={`${r.biz ? "biz" : ""}${r.night ? " night" : ""}`}>
                  <th scope="row">{fmtClock(r.fromH, r.fromM)}</th>
                  <td>
                    {fmtClock(r.toH, r.toM)}
                    {r.shift ? (
                      <span className="roll" title={shiftText(r.shift)}>
                        {shiftMark(r.shift)}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="sr-only">
        Conversion table from {A} to {B} for {date}. A tick marks hours that fall between 9 AM and 5 PM in both
        places. +1 means the next day in {B}, −1 the previous day.
      </p>
    </div>
  );
}

/**
 * A country side with several UTC offsets: the answer's example on each of its clocks, straight after the
 * answer so a reader on a secondary clock (Vancouver, Halifax, Perth) is not left with the main clock's hour.
 */
function CountryClocksTable({ k }: { k: CountryClocks }) {
  return (
    <section className="flush clocks" aria-label={`${k.name} clocks`}>
      <p className="lead">{k.lead}</p>
      <div className="tablewrap">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">{k.areaHeading}</th>
              <th scope="col">{k.clockHeading}</th>
              <th scope="col">{k.resultHeading}</th>
            </tr>
          </thead>
          <tbody>
            {k.rows.map((r, i) => (
              <tr key={i}>
                <th scope="row" className="wide">
                  {(r.regions.length ? r.regions : r.cities).map((g, j) => (
                    <span key={g.href}>
                      {j ? ", " : ""}
                      <Link href={g.href} prefetch={false}>
                        {g.name}
                      </Link>
                    </span>
                  ))}
                  {r.moreRegions ? ` and ${r.moreRegions} more` : ""}
                  {r.main ? <span className="sub">Main clock, used in the answer</span> : null}
                </th>
                <td>
                  {r.abbr === r.offsetText ? r.offsetText : `${r.abbr} (${r.offsetText})`}
                  <span className="sub">{r.season}</span>
                </td>
                <td className="t">
                  {r.result}
                  {r.shift ? <span className="sub">{shiftText(r.shift)}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {k.unnamed.length ? (
        <p className="note">
          {k.unnamed.length === 1 ? "One more offset" : `${k.unnamed.length} more offsets`} in the IANA time zone
          data for {k.nameInSentence} ({k.unnamed.join("; ")}) {k.unnamed.length === 1 ? "covers" : "cover"} small areas with no
          city in our data:{" "}
          <Link href={k.zonesHref} prefetch={false}>
            see every {k.name} time zone
          </Link>
          .
        </p>
      ) : null}
    </section>
  );
}

export function PairView({ c }: { c: PairContent }) {
  const noteFrom = zoneNote(c.from);
  const noteTo = zoneNote(c.to);
  const notes = [noteFrom, noteTo, ...c.inForceNotes].filter(Boolean);

  return (
    <>
      <Crumbs items={c.crumbs} />
      <h1>{c.h1}</h1>
      <Answer text={c.answer} />
      {c.countryClocks.map((k) => (
        <CountryClocksTable key={k.side} k={k} />
      ))}

      <Converter initial={[c.from, c.to]} reverseHref={c.reverseHref} validUntil={c.validUntil} heading={c.h1} />

      <p>{c.intro1}</p>
      <p>{c.intro2}</p>
      {notes.length ? <p className="note">{notes.join(" ")}</p> : null}

      <Ad slot="pair-1" lazy={false} />

      <section>
        <h2 id="table">{c.tableHeading}</h2>
        <p className="lead">
          {c.A} to {c.B} on {c.tableDate}. {c.tableNote}
        </p>
        <HoursGrid rows={c.rows} A={c.A} B={c.B} date={c.tableDate} />
        <Legend />
      </section>

      <section>
        <h2>{c.howToHeading}</h2>
        {c.howTo.map((t, i) => (
          <p key={i}>{t}</p>
        ))}
      </section>

      <PageSectionBlock path={c.path} />

      <section>
        <h2>{c.diffHeading}</h2>
        <p>{c.diffLead}</p>
        {!c.diffConstant ? (
          <ul>
            {c.diffPeriodsList.map((p, i) => (
              <li key={i}>
                <strong>
                  {p.startText} – {p.endText}:
                </strong>{" "}
                {p.direction === "same"
                  ? `${c.B} and ${c.A} are on the same time.`
                  : `${c.B} is ${fmtDuration(p.minutes)} ${directionPhrase(p.minutes)} ${c.A}.`}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <Ad slot="pair-2" />

      <section>
        <h2>{c.dstHeading}</h2>
        <ul>
          {c.dstBullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      </section>

      <section>
        <h2>{c.meetingHeading}</h2>
        <p>{c.meetingText}</p>
        <p>
          <Link href="/meeting-planner" prefetch={false}>
            Plan a meeting across more time zones
          </Link>
          .
        </p>
      </section>

      {c.v2 ? (
        <div data-template-version={TEMPLATE_V2_VERSION}>
          <PairValueBlocks v={c.v2} />
        </div>
      ) : null}

      <Faq items={c.faqs} heading={c.faqHeading} id="faq" />

      <Ad slot="pair-3" />

      <Related groups={c.related} />

      <ExtensionCta />

      <Updated date={contentDateLabel("pair", pairDatePage(c))} />

      <JsonLd
        data={graph([
          ld.breadcrumbs(c.crumbs),
          ld.webApplication(`${c.A} to ${c.B} converter`, c.description, c.path),
          ld.faqPage(c.faqs.map((f) => ({ q: f.q, a: f.a }))),
          ld.webPage(c.title, c.path, c.description, contentDate("pair", pairDatePage(c))),
        ])}
      />
    </>
  );
}

export function HourView({ c }: { c: HourContent }) {
  return (
    <>
      <Crumbs items={c.crumbs} />
      <h1>{c.h1}</h1>
      <Answer text={c.answer} />
      <p>{c.lead}</p>

      <Converter initial={[c.from, c.to]} lockedMinutes={c.lockedMinutes} validUntil={c.validUntil} heading={c.h1} />

      <Ad slot="hour-1" lazy={false} />

      <div className="duo">
        <section className="flush">
          <h2>{c.otherHeading}</h2>
          <div className="tablewrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Time zone</th>
                  <th scope="col">
                    {c.display} {c.A} is
                  </th>
                </tr>
              </thead>
              <tbody>
                {c.otherRows.map((r) => (
                  <tr key={r.label}>
                    <th scope="row">
                      {r.href ? (
                        <Link href={r.href} prefetch={false}>
                          {r.label}
                        </Link>
                      ) : (
                        r.label
                      )}
                    </th>
                    <td className="t">
                      {r.time} {r.abbr}
                      {r.shift ? ` (${shiftText(r.shift)})` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="flush">
          <h2>{c.quarterHeading}</h2>
          <div className="tablewrap">
            <table className="tbl">
              <tbody>
                {c.quarters.map((q, i) => (
                  <tr key={i}>
                    <td className="t wide">{q}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <LinkList
              items={[
                { href: c.prevHref, label: "‹ Previous hour" },
                { href: `/${c.slug}`, label: `All ${c.A} to ${c.B} times` },
                { href: c.nextHref, label: "Next hour ›" },
              ]}
            />
          </div>
        </section>
      </div>

      <PageSectionBlock path={c.path} />

      {c.v2 ? (
        <div data-template-version={TEMPLATE_V2_VERSION}>
          <HourValueBlocks v={c.v2} />
        </div>
      ) : null}

      <Faq items={c.faqs} heading={c.faqHeading} id="faq" />

      <Ad slot="hour-2" />

      <Related groups={c.related} />

      <Updated date={contentDateLabel("hour")} />

      <JsonLd
        data={graph([
          ld.breadcrumbs(c.crumbs),
          ld.webApplication(c.h1, c.description, c.path),
          ld.faqPage(c.faqs.map((f) => ({ q: f.q, a: f.a }))),
          ld.webPage(c.title, c.path, c.description, contentDate("hour")),
        ])}
      />
    </>
  );
}
