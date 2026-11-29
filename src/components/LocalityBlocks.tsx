import Link from "next/link";
import { LinkList } from "./Blocks";
import type { Locality } from "@/content/locality";

/**
 * A city's own clock facts (src/content/locality.ts): its position against mean solar time, the nearest cities on a
 * different clock, the nearest on the same one and, where asked for, the zone's offsets since 1970. Server component,
 * plain tables and lists only.
 */
export function LocalityBlocks({ l, history = false, links = true }: { l: Locality; history?: boolean; links?: boolean }) {
  return (
    <>
      <section>
        <h2>Where {l.name} sits on its clock</h2>
        <p>
          {l.name} lies at {l.coords} and keeps the {l.tz} clock. {l.solar}
        </p>
        <p>{l.sameClockText}</p>
        {links && l.sameClock.length > 1 ? <LinkList items={l.sameClock.slice(1)} /> : null}
      </section>

      {l.boundary.length ? (
        <section>
          <h2>{l.boundaryHeading}</h2>
          <p>{l.boundaryLead}</p>
          <div className="tablewrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">City</th>
                  <th scope="col">Distance</th>
                  <th scope="col">Clock today vs {l.name}</th>
                  <th scope="col">Through the year</th>
                </tr>
              </thead>
              <tbody>
                {l.boundary.map((r) => (
                  <tr key={r.href}>
                    <th scope="row">
                      <Link href={r.href} prefetch={false}>
                        {r.name}
                      </Link>
                    </th>
                    <td>
                      {r.distance} {r.direction}
                    </td>
                    <td>{r.now}</td>
                    <td className="wide">{r.year}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {history ? (
        <section>
          <h2>{l.historyHeading}</h2>
          <p>{l.historyLead}</p>
          {l.history.length ? (
            <ul>
              {l.history.map((h) => (
                <li key={h.span}>
                  <strong>{h.span}:</strong> {h.text}
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
