import { HubLink } from "@zeplik/seo-kit/server";
import { hubDaily, hubKit } from "@/seo/hub";
import { DST_GUIDE_ANCHOR, DST_GUIDE_PATH, DST_GUIDE_ZONES, pageRewrite, pageSection } from "@/content/page-changes";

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
      {s.table ? (
        <div className="tablewrap">
          <table className="tbl">
            <caption>{s.table.caption}</caption>
            <thead>
              <tr>
                {s.table.head.map((h, i) => (
                  <th key={i} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) =>
                    j === 0 ? (
                      <th key={j} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td key={j}>{cell}</td>
                    )
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

/** FAQ items with the sentence replacements the engine asked for on `path` (the same items feed the FAQ JSON-LD). */
export function rewriteFaqs<T extends { q: string; a: string }>(path: string, items: T[]): T[] {
  return items.map((f) => ({ ...f, a: pageRewrite(path, f.a) }));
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
      Read more in the guide to{" "}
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
