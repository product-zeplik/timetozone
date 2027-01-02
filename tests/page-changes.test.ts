import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ZONE_BY_SLUG } from "@/data/zones";
import { consolidatedLead } from "@/seo/consolidation";
import { dstCountries, isHourPair, isIndexedPair, staticPlacePaths } from "@/seo/gate";
import {
  DST_GUIDE_ANCHOR,
  DST_GUIDE_PATH,
  DST_GUIDE_ZONES,
  PAGE_REWRITE_PATHS,
  PAGE_SECTION_PATHS,
  pageRewrite,
  pageSection,
  type PageSection,
} from "@/content/page-changes";

/**
 * Engine page changes (src/content/page-changes.ts): one section per page, exactly as the engine's repo task worded
 * it, with every number from the engine. Pinned on 4 Dec 2026 with the vendored tzdata.
 */
const NOW = Date.UTC(2026, 11, 4, 12);
const M = "−"; // the site's Unicode minus in offsets

const EXPECTED: Record<string, { heading: string; text: string }> = {
  "/uk-time-to-ist": {
    heading: "What is 12 pm UK time in India?",
    text: "It is 5:30 pm in India in winter, when the UK uses Greenwich Mean Time (UTC+0), and 4:30 pm in summer, when the UK uses British Summer Time (UTC+1). India Standard Time (UTC+5:30) does not change during the year.",
  },
  "/nigeria-time-to-cst": {
    heading: "How many hours is Nigeria ahead of the US Central Time Zone?",
    text: "Nigeria uses West Africa Time (WAT, UTC+1) all year and does not change its clocks. It is 7 hours ahead of Central Standard Time (UTC−6) and 6 hours ahead of Central Daylight Time (UTC−5), so 9 am in Chicago is 4 pm in Lagos in winter and 3 pm in summer.",
  },
  "/germany-time-to-india-time": {
    heading: "What is 1:30 pm German time in India?",
    text: "It is 6 pm in India in winter: India Standard Time (UTC+5:30) is 4 hours 30 minutes ahead of Central European Time (UTC+1). In summer, when Germany uses CEST (UTC+2), the gap is 3 hours 30 minutes and 1:30 pm in Germany is 5 pm in India.",
  },
  "/gmt-to-germany-time": {
    heading: "What is 11 pm GMT in Germany?",
    text: "It is midnight (12 am) the next day in Germany in winter, when Germany uses CET (UTC+1), and 1 am the next day in summer, when Germany uses CEST (UTC+2). GMT itself never changes: it is UTC+0 all year.",
  },
  "/pst-to-brazil-time": {
    heading: "What is 7 am PST in Brazil?",
    text: "It is 12 pm (noon) in Brasília. Brasília Time (UTC−3) is 5 hours ahead of Pacific Standard Time (UTC−8). Brazil has not used daylight saving time since 2019, so when the US West Coast is on PDT the gap is 4 hours and 7 am PDT is 11 am in Brasília.",
  },
  "/pst-to-ist/12pm": {
    heading: "What is 3 pm PST in India?",
    text: "It is 4:30 am the next day in India. India Standard Time (UTC+5:30) is 13 hours 30 minutes ahead of Pacific Standard Time (UTC−8); India does not change its clocks, so when the US West Coast is on PDT (UTC−7) the gap is 12 hours 30 minutes and 3 pm PDT is 3:30 am IST the next day.",
  },
  "/germany-time-to-cst": {
    heading: "What is 12 pm CST in Germany?",
    text: "It is 7 pm in Germany. Central Standard Time (UTC−6) is 7 hours behind Central European Time (UTC+1); in the weeks when the US is already on daylight saving time and Europe is not, the gap is 6 hours and 12 pm CDT is 6 pm in Germany.",
  },
  "/pst-to-germany-time": {
    heading: "What is 6 pm PT in Germany?",
    text: "In winter it is 3 am the next day in Germany (PST is UTC−8, CET is UTC+1, a 9 hour gap). In summer, with PDT (UTC−7) and CEST (UTC+2), it is still 3 am the next day; only in the weeks the two regions change clocks on different dates is it 2 am the next day.",
  },
  "/pst-to-berlin-time": {
    heading: "What is 12 pm PST in Germany?",
    text: "It is 9 pm in Berlin. Germany is 9 hours ahead of Pacific Standard Time for most of the year, but only 8 hours ahead in the weeks when the US and Europe change their clocks on different dates: in 2027 from 14 March to 27 March and from 31 October to 6 November.",
  },
  "/utc-to-poland-time": {
    heading: "What is 13:00 to 15:00 UTC in Poland in November?",
    text: "It is 14:00 to 16:00 in Poland. From the last Sunday in October to the last Sunday in March, Poland uses Central European Time (CET, UTC+1), so you add one hour to UTC; in summer, Central European Summer Time (CEST, UTC+2) adds two.",
  },
  "/aest-to-melbourne-time": {
    heading: "Is AEDT the same as Melbourne time?",
    text: "Yes, until 4 Apr 2027. Melbourne keeps AEDT (UTC+11) now, so 7:00 PM AEDT is 7:00 PM in Melbourne, and any AEDT time you enter shows the same clock time in Melbourne. On 4 Apr 2027 at 03:00 local time Melbourne's clocks go back one hour to AEST (UTC+10); New South Wales changes on the same date, so the two still match.",
  },
  "/cst-to-ist/6am": {
    heading: "What is 6 AM CT in IST?",
    text: "It depends on which Central clock is in force. While Central Time is on CST (1 Nov 2026 to 14 Mar 2027), 6:00 AM CT is 5:30 PM IST the same day. While it is on CDT (14 Mar 2027 – 7 Nov 2027), 6:00 AM CT is 4:30 PM IST. India does not change its clocks, so only the Central side moves.",
  },
  "/kst-to-ireland-time": {
    heading: "What is 4:00 KST in Ireland?",
    text: "4:00 AM KST is 7:00 PM the previous day in Ireland, and 4:00 PM KST is 7:00 AM the same day in Ireland, while Ireland is on winter time (UTC+0, 9 hours behind KST). From 28 Mar 2027 Ireland's clocks go forward and the gap is 8 hours. Korea does not change its clocks.",
  },
  "/aest-to-germany-time": {
    heading: "What is 7 PM AEST in Germany?",
    text: "Right now Sydney is on AEDT and Germany on CET, 10 hours apart: 7:00 PM AEDT is 9:00 AM CET the same day, 4:00 PM AEDT is 6:00 AM CET, 12:00 PM AEDT is 2:00 AM CET, and 10:00 AM AEDT is midnight (12:00 AM CET). Before 10 AM in Sydney it is still the previous day in Germany: 9:00 AM AEDT is 11:00 PM CET (previous day). The gap changes to 9 hours on 28 Mar 2027 and to 8 hours on 4 Apr 2027.",
  },
  "/ist-to-spain-time": {
    heading: "What is 3 PM IST in Spain?",
    text: "3:00 PM IST is 10:30 AM in Spain (CET) right now, 4 hours 30 minutes behind India. The same rule gives 4:00 PM IST = 11:30 AM CET, 5:00 PM IST = 12:30 PM CET, 7:00 PM IST = 2:30 PM CET and 9:00 PM IST = 4:30 PM CET. From 28 Mar 2027 Spain moves to CEST and the gap is 3 hours 30 minutes; India does not change its clocks.",
  },
  "/cet-to-riyadh-time": {
    heading: "What is CET in KSA time?",
    text: "Saudi Arabia (KSA, Asia/Riyadh) is 2 hours ahead of CET right now and does not change its clocks: 9:00 AM CET is 11:00 AM in KSA, 11:00 AM CET is 1:00 PM, and 8:00 PM CET is 10:00 PM. From 28 Mar 2027 Europe moves to CEST and KSA is 1 hour ahead.",
  },
  "/brazil-time-to-india-time": {
    heading: "What is 9 AM Brazil time in IST?",
    text: "9:00 AM in Brasília time (BRT) is 5:30 PM IST the same day: India is 8 hours 30 minutes ahead all year, because neither country changes its clocks. 7:00 AM BRT is 3:30 PM IST, and 6:00 PM BRT is 2:30 AM IST the next day.",
  },
  "/india-time-to-saudi-arabia-time": {
    heading: "What is 12:30 PM KSA in India?",
    text: "12:30 PM in Saudi Arabia (KSA) is 3:00 PM IST, and 1:30 PM KSA is 4:00 PM IST: India is 2 hours 30 minutes ahead of Saudi Arabia all year, because neither country changes its clocks. The other way, 3:00 PM IST is 12:30 PM in KSA.",
  },
  "/ist-to-brisbane-time": {
    heading: "What is Brisbane time in IST?",
    text: "Subtract 4 hours 30 minutes from the Brisbane time: Brisbane (AEST, UTC+10) is 4 hours 30 minutes ahead of IST all year, because neither Queensland nor India changes its clocks. 1:30 PM in Brisbane is 9:00 AM IST, and 4:30 PM in Brisbane is 12:00 PM IST.",
  },
  "/pst-to-est/1am": {
    heading: "What is 1 PM PST in EST?",
    text: "1:00 PM Pacific Time is 4:00 PM Eastern Time. Pacific and Eastern time are 3 hours apart all year, because both switch to daylight saving time on the same dates, so 1:00 PM PDT is also 4:00 PM EDT.",
  },
  "/pst-to-us-time": {
    heading: "What is 2-3 PM PST in other US time zones?",
    text: "2:00 to 3:00 PM Pacific Time is 3:00 to 4:00 PM Mountain, 4:00 to 5:00 PM Central and 5:00 to 6:00 PM Eastern Time. Likewise 11:00 AM Pacific is 2:00 PM Eastern. The gaps stay the same in daylight saving time, except in Arizona, which keeps Mountain Standard Time all year.",
  },
  "/cet-to-indonesia-time": {
    heading: "What is 18:10 CET in Indonesia?",
    text: "In winter (CET, UTC+1), 18:10 CET is 00:10 the next day in Jakarta (WIB), 01:10 in Bali and Makassar (WITA) and 02:10 in Jayapura (WIT). In summer (CEST, UTC+2) each answer is one hour earlier: 23:10 WIB, 00:10 WITA, 01:10 WIT. The same rule gives 20:00 CET = 02:00 WIB the next day, and 13:00 CET = 19:00 WIB. Indonesia does not change its clocks.",
  },
  "/jst-to-berlin-time": {
    heading: "What time is 15:20 JST in Berlin?",
    text: "15:20 JST is 07:20 in Berlin from late October to late March (CET, 8 hours behind) and 08:20 from late March to late October (CEST, 7 hours behind), because Japan keeps UTC+9 all year while Germany moves its clocks. The same rule gives 12:00 JST = 04:00 CET or 05:00 CEST, and 18:30 JST = 10:30 CET or 11:30 CEST.",
  },
  "/daylight-saving-time/france": {
    heading: "When is France 5 hours ahead of New York instead of 6?",
    text: "France and the United States change their clocks on different Sundays. EU law starts summer time on the last Sunday in March and ends it on the last Sunday in October; US law starts it on the second Sunday of March and ends it on the first Sunday of November. In 2026 that gives two short gaps: from 8 to 28 March and from 25 to 31 October, Paris is 5 hours ahead of New York, not 6. Worked example: a 9:00 meeting in New York is 15:00 in Paris on 2 March 2026, 14:00 on 16 March 2026, and 15:00 again on 6 April 2026; in autumn it is 14:00 on 27 October 2026 and 15:00 on 3 November 2026.",
  },
};

/**
 * The engine tasks of 2 Jan 2027 (1018, 1019, 1020, 1040, 1042, 964, 965), pinned in the month they ship: each is the
 * task's text with every date, offset and clock time from the engine. The dated examples follow the calendar year of
 * the page, as the France section does.
 */
const NOW27 = Date.UTC(2027, 0, 2, 12);
const EXPECTED_2027: Record<string, PageSection> = {
  "/gmt-to-cet": {
    heading: "Does the sender mean GMT or UK time?",
    text: "In winter it makes no difference: on 15 January 2027, 9:00 AM GMT and 9:00 AM in London are both 10:00 AM in Berlin. In summer they are an hour apart. On 15 July 2027, 9:00 AM GMT is 11:00 AM in Berlin, but 9:00 AM in London is British Summer Time, so it is 10:00 AM in Berlin. The UK and the EU change their clocks at the same moment, on the last Sundays of March and October, so London stays 1 hour behind Berlin all year. If a summer invitation from the UK says GMT, ask whether it means the time in London.",
  },
  "/est-to-ist/11am": {
    heading: "What if a summer invitation says 11 AM EST?",
    text: "Check whether the sender means New York clock time or literal EST. In July, 11:00 AM in New York is EDT (UTC−4), which is 8:30 PM IST. Read literally, 11:00 AM EST (UTC−5) is 9:30 PM IST, one hour later. Most people who write EST in summer mean the clock in New York, so ask if it matters. A weekly 11:00 AM New York call moves in India, because India does not change its clocks: it is at 9:30 PM IST until 13 March 2027, at 8:30 PM IST from 14 March to 6 November 2027, and at 9:30 PM IST again from 7 November 2027.",
  },
  "/zones/ct": {
    heading: "Which places match Chicago only part of the year?",
    text: "Winnipeg, Mexico City and Regina do not change their clocks, so each matches Chicago in one season only. At 12:00 noon in Chicago on 15 January 2027 it is 12:00 noon in Mexico City and Regina and 1:00 PM in Winnipeg. At 12:00 noon in Chicago on 15 July 2027 it is 11:00 AM in Mexico City and Regina and 12:00 noon in Winnipeg. Manitoba has kept UTC−5 all year since its last clock change on 8 March 2026.",
    table: {
      caption: "When it is 12:00 noon in Chicago",
      head: ["Place", "15 January 2027", "15 July 2027"],
      rows: [
        ["Chicago", "12:00 noon", "12:00 noon"],
        ["Mexico City", "12:00 noon", "11:00 AM"],
        ["Regina", "12:00 noon", "11:00 AM"],
        ["Winnipeg", "1:00 PM", "12:00 noon"],
      ],
    },
  },
  "/israel-time-to-ist": {
    heading: "Which days do Israel and India both work?",
    text: "Monday to Thursday. Most businesses in Israel work Sunday to Thursday, and India's work week is Monday to Friday, so Sunday is a working day only in Israel and Friday mostly only in India. Counting 9 AM to 5 PM on both sides, the four shared days give 18 hours a week while Israel is on UTC+2 (4 hours 30 minutes a day) and 22 hours a week while it is on UTC+3 (5 hours 30 minutes a day). Public holidays are not counted.",
  },
  "/zones/cst": {
    heading: "When does CST start and end?",
    text: 'In the United States, CST runs from the first Sunday of November to the second Sunday of March, and the clocks change at 2:00 AM. This winter: 1 November 2026 to 14 March 2027, 19 weeks. Next winter: 7 November 2027 to 12 March 2028, 18 weeks. The winter after: 5 November 2028 to 11 March 2029, 18 weeks. For the rest of the year the same cities are on CDT, so a summer time written as "CST" is one hour off if it is read literally.',
    table: {
      caption: "CST in the United States, the next three winters",
      head: ["Winter", "CST starts", "CST ends", "Length"],
      rows: [
        ["This winter", "1 November 2026", "14 March 2027", "19 weeks"],
        ["Next winter", "7 November 2027", "12 March 2028", "18 weeks"],
        ["The winter after", "5 November 2028", "11 March 2029", "18 weeks"],
      ],
    },
  },
  "/time/australia/queensland": {
    heading: "When it is 12:00 noon in Queensland, what time is it elsewhere?",
    text: "On 15 January 2027: Sydney 1:00 PM, London 2:00 AM, New York 9:00 PM the day before, Los Angeles 6:00 PM the day before. On 15 July 2027: Sydney 12:00 noon, London 3:00 AM, New York 10:00 PM the day before, Los Angeles 7:00 PM the day before. Queensland's clock did not move between the two dates; the other four did.",
    table: {
      caption: "When it is 12:00 noon in Queensland",
      head: ["City", "15 January 2027", "15 July 2027"],
      rows: [
        ["Queensland", "12:00 noon", "12:00 noon"],
        ["Sydney", "1:00 PM", "12:00 noon"],
        ["London", "2:00 AM", "3:00 AM"],
        ["New York", "9:00 PM the day before", "10:00 PM the day before"],
        ["Los Angeles", "6:00 PM the day before", "7:00 PM the day before"],
      ],
    },
  },
  "/zones/et": {
    heading: "Is ET the same as EST?",
    text: 'Only in winter. ET means whatever the clocks in New York show: EST (UTC−5) in winter and EDT (UTC−4) in summer. Example: 12:00 noon ET on 15 January 2027 is 17:00 UTC, but 12:00 noon ET on 15 July 2027 is 16:00 UTC. Someone who reads a July meeting at "12:00 EST" literally, as UTC−5, joins one hour late. Write ET unless you mean the winter offset.',
  },
};

/** In July 2027 the two sections that count from today read the next periods. */
const JULY_2027: Record<string, string> = {
  "/zones/cst":
    'In the United States, CST runs from the first Sunday of November to the second Sunday of March, and the clocks change at 2:00 AM. Next winter: 7 November 2027 to 12 March 2028, 18 weeks. The winter after: 5 November 2028 to 11 March 2029, 18 weeks. The winter after that: 4 November 2029 to 10 March 2030, 18 weeks. For the rest of the year the same cities are on CDT, so a summer time written as "CST" is one hour off if it is read literally.',
  "/est-to-ist/11am":
    "Check whether the sender means New York clock time or literal EST. In July, 11:00 AM in New York is EDT (UTC−4), which is 8:30 PM IST. Read literally, 11:00 AM EST (UTC−5) is 9:30 PM IST, one hour later. Most people who write EST in summer mean the clock in New York, so ask if it matters. A weekly 11:00 AM New York call moves in India, because India does not change its clocks: it is at 8:30 PM IST until 6 November 2027, at 9:30 PM IST from 7 November 2027 to 11 March 2028, and at 8:30 PM IST again from 12 March 2028.",
};

/** The sentence replacements (before -> after) of the same tasks, on the template's text of 2 Jan 2027. */
const REWRITES_2027: [string, string, string][] = [
  [
    "/time/australia/queensland",
    "Queensland does not observe daylight saving time. The clocks stay on UTC+10 all year, so conversions never shift.",
    "Queensland does not observe daylight saving time. The clocks stay on UTC+10 all year. The gap to another place still changes when that place moves its own clocks.",
  ],
  [
    "/time/australia/queensland",
    "New York is 15 hours behind Queensland.",
    "New York is 15 hours behind Queensland while the US is on standard time, and 14 hours behind while it is on daylight saving time.",
  ],
  [
    "/zones/et",
    "ET is UTC−5. The live clock on this page shows the current Eastern Time time, updated every second.",
    "ET is UTC−5. The live clock on this page shows the current Eastern Time, updated every second.",
  ],
];

const JUL = Date.UTC(2027, 6, 15, 12);

/**
 * The same sections in the northern summer of 2027: a section that says "right now" follows the season. null: the
 * section steps aside (Melbourne is on AEST then, so "Is AEDT the same as Melbourne time? Yes" would be false).
 * "same": a pair that never changes its clocks reads as in winter.
 */
const SUMMER: Record<string, string | null> = {
  "/aest-to-melbourne-time": null,
  "/cst-to-ist/6am":
    "It depends on which Central clock is in force. While Central Time is on CST (7 Nov 2027 to 12 Mar 2028), 6:00 AM CT is 5:30 PM IST the same day. While it is on CDT (14 Mar 2027 – 7 Nov 2027), 6:00 AM CT is 4:30 PM IST. India does not change its clocks, so only the Central side moves.",
  "/kst-to-ireland-time":
    "4:00 AM KST is 8:00 PM the previous day in Ireland, and 4:00 PM KST is 8:00 AM the same day in Ireland, while Ireland is on summer time (UTC+1, 8 hours behind KST). From 31 Oct 2027 Ireland's clocks go back and the gap is 9 hours. Korea does not change its clocks.",
  "/aest-to-germany-time":
    "Right now Sydney is on AEST and Germany on CEST, 8 hours apart: 7:00 PM AEST is 11:00 AM CEST the same day, 4:00 PM AEST is 8:00 AM CEST, 12:00 PM AEST is 4:00 AM CEST, and 8:00 AM AEST is midnight (12:00 AM CEST). Before 8 AM in Sydney it is still the previous day in Germany: 7:00 AM AEST is 11:00 PM CEST (previous day). The gap changes to 9 hours on 3 Oct 2027 and to 10 hours on 31 Oct 2027.",
  "/ist-to-spain-time":
    "3:00 PM IST is 11:30 AM in Spain (CEST) right now, 3 hours 30 minutes behind India. The same rule gives 4:00 PM IST = 12:30 PM CEST, 5:00 PM IST = 1:30 PM CEST, 7:00 PM IST = 3:30 PM CEST and 9:00 PM IST = 5:30 PM CEST. From 31 Oct 2027 Spain moves to CET and the gap is 4 hours 30 minutes; India does not change its clocks.",
  "/cet-to-riyadh-time":
    "Saudi Arabia (KSA, Asia/Riyadh) is 1 hour ahead of CEST right now and does not change its clocks: 9:00 AM CEST is 10:00 AM in KSA, 11:00 AM CEST is 12:00 PM, and 8:00 PM CEST is 9:00 PM. From 31 Oct 2027 Europe moves to CET and KSA is 2 hours ahead.",
  "/brazil-time-to-india-time": "same",
  "/india-time-to-saudi-arabia-time": "same",
  "/ist-to-brisbane-time": "same",
  "/pst-to-est/1am": "same",
  "/pst-to-us-time": "same",
  "/cet-to-indonesia-time": "same",
  "/jst-to-berlin-time": "same",
  // A new year: the section follows the calendar year of the page's own schedules.
  "/daylight-saving-time/france":
    "France and the United States change their clocks on different Sundays. EU law starts summer time on the last Sunday in March and ends it on the last Sunday in October; US law starts it on the second Sunday of March and ends it on the first Sunday of November. In 2027 that gives two short gaps: from 14 to 27 March and from 31 October to 6 November, Paris is 5 hours ahead of New York, not 6. Worked example: a 9:00 meeting in New York is 15:00 in Paris on 8 March 2027, 14:00 on 22 March 2027, and 15:00 again on 5 April 2027; in autumn it is 14:00 on 2 November 2027 and 15:00 on 9 November 2027.",
};

describe("engine page sections", () => {
  it("every section is pinned here, and every pinned section renders", () => {
    expect(PAGE_SECTION_PATHS().sort()).toEqual([...Object.keys(EXPECTED), ...Object.keys(EXPECTED_2027)].sort());
    for (const [path, want] of Object.entries(EXPECTED)) expect(pageSection(path, NOW), path).toEqual(want);
    for (const [path, want] of Object.entries(EXPECTED_2027)) expect(pageSection(path, NOW27), path).toEqual(want);
  });

  it("the 2 Jan 2027 sections that count from today follow the date", () => {
    for (const [path, want] of Object.entries(JULY_2027)) expect(pageSection(path, JUL)?.text, path).toBe(want);
  });

  it("replaces only the sentences the engine named, on its page only", () => {
    expect([...new Set(REWRITES_2027.map(([p]) => p))].sort()).toEqual(PAGE_REWRITE_PATHS().sort());
    for (const [path, before, after] of REWRITES_2027) {
      expect(pageRewrite(path, before, NOW27), path).toBe(after);
      expect(pageRewrite("/time/australia/victoria", before, NOW27)).toBe(before);
    }
    // A sentence the template no longer says is left alone.
    expect(pageRewrite("/zones/et", "Some other sentence.", NOW27)).toBe("Some other sentence.");
  });

  it("sits only on indexed, self-canonical pair and hour pages, or on a DST country, zone or place page", () => {
    for (const path of PAGE_SECTION_PATHS()) {
      if (path.startsWith("/daylight-saving-time/")) {
        expect(dstCountries(), path).toContain(path.slice("/daylight-saving-time/".length));
        expect(readFileSync("src/app/daylight-saving-time/[country]/page.tsx", "utf8")).toMatch(/<PageSectionBlock path=\{c\.path\} \/>/);
        continue;
      }
      if (path.startsWith("/zones/")) {
        expect(ZONE_BY_SLUG.has(path.slice("/zones/".length)), path).toBe(true);
        expect(readFileSync("src/components/PlaceView.tsx", "utf8")).toMatch(/<PageSectionBlock path=\{c\.path\} \/>/);
        continue;
      }
      if (path.startsWith("/time/")) {
        expect(staticPlacePaths(), path).toContain(path);
        expect(readFileSync("src/components/PlaceClockView.tsx", "utf8")).toMatch(/<PageSectionBlock path=\{c\.path\} \/>/);
        continue;
      }
      const [slug, hour] = path.slice(1).split("/");
      expect(isIndexedPair(slug), path).toBe(true);
      if (hour) expect(isHourPair(slug), path).toBe(true);
      else expect(consolidatedLead(path), path).toBeNull();
    }
  });

  it("sections that say 'right now' follow the season", () => {
    for (const [path, want] of Object.entries(SUMMER)) {
      const got = pageSection(path, JUL);
      if (want === "same") expect(got, path).toEqual(pageSection(path, NOW));
      else expect(got?.text ?? null, path).toBe(want);
    }
  });

  it("renders nothing on any other page", () => {
    expect(pageSection("/pst-to-est", NOW)).toBeNull();
    expect(pageSection("/pst-to-est/9am", NOW)).toBeNull();
  });

  it("writes no offset by hand: the module has no literal UTC offset", () => {
    const src = readFileSync("src/content/page-changes.ts", "utf8");
    expect(src).not.toMatch(/UTC[+−-]\d/);
    expect(M).toBe("−");
  });
});

describe("the daylight saving guide link on zone pages", () => {
  it("names real zone pages and the guide's path and anchor", () => {
    for (const slug of DST_GUIDE_ZONES) expect(ZONE_BY_SLUG.has(slug), slug).toBe(true);
    expect([...DST_GUIDE_ZONES].sort()).toEqual(["awst", "ist", "pst", "sst"]);
    expect(DST_GUIDE_PATH).toBe("/guides/daylight-saving-time-vs-standard-time");
    expect(DST_GUIDE_ANCHOR).toBe("daylight saving time vs standard time");
  });

  it("goes through seo-kit's HubLink, so it is plain text until the hub publishes the guide", () => {
    const src = readFileSync("src/components/PageChanges.tsx", "utf8");
    expect(src).toMatch(/from "@zeplik\/seo-kit\/server"/);
    expect(src).toMatch(/<HubLink kit=\{hubKit\}/);
    expect(readFileSync("src/components/PlaceView.tsx", "utf8")).toMatch(/<DstGuideSentence slug=\{c\.slug\} \/>/);
  });
});
