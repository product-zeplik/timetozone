#!/usr/bin/env node
/**
 * Generates src/data/generated/{countries,regions,places,keywords,meta}.json
 * from countries-and-timezones + city-timezones + src/data/keyword-map.csv.
 *
 * Runs before every `next build`. See docs/03-data-model.md.
 */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ct from "countries-and-timezones";
import cityTimezones from "city-timezones";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");
const OUT = join(ROOT, "src", "data", "generated");
mkdirSync(OUT, { recursive: true });

const YEAR = new Date().getUTCFullYear();

/* ------------------------------------------------------------------ utils */

export function slugify(s) {
  return String(s)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[''`]/g, "")
    .replace(/&/g, "and")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Validate a zone by actually constructing a formatter.
 *  Intl.supportedValuesOf("timeZone") returns ICU legacy names
 *  (Asia/Calcutta, Europe/Kiev) and would silently drop India. docs/14 #1 */
const validCache = new Map();
function zoneIsValid(tz) {
  if (validCache.has(tz)) return validCache.get(tz);
  let ok = false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(0);
    ok = true;
  } catch {
    ok = false;
  }
  validCache.set(tz, ok);
  return ok;
}

/** Resolve a deprecated/alias IANA id to its modern name. */
function modernZone(tz) {
  const meta = ct.getTimezone(tz);
  const name = meta && meta.aliasOf ? meta.aliasOf : tz;
  return zoneIsValid(name) ? name : zoneIsValid(tz) ? tz : null;
}

const offCache = new Map();
function offsetMinutes(tz, ms) {
  const key = tz + "|" + ms;
  const hit = offCache.get(key);
  if (hit !== undefined) return hit;
  const s = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
    .formatToParts(ms)
    .find((p) => p.type === "timeZoneName").value;
  let v = 0;
  if (s !== "GMT") {
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(s);
    if (m) {
      const sign = m[1] === "-" ? -1 : 1;
      v = sign * (Number(m[2]) * 60 + Number(m[3] || 0));
    }
  }
  offCache.set(key, v);
  return v;
}

const JAN = Date.UTC(YEAR, 0, 15, 12);
const JUL = Date.UTC(YEAR, 6, 15, 12);
/** (January offset, July offset) signature; identifies a distinct clock. */
function signature(tz) {
  return offsetMinutes(tz, JAN) + ":" + offsetMinutes(tz, JUL);
}

/* ------------------------------------------------------------- city source */

/**
 * Rows of city-timezones that are corrupted copies of another row: the same city (same name, and the same
 * population except for Natal) filed under a province hundreds of kilometres away, on that province's clock.
 * The real row is in the dataset too, so the copy is dropped and the real one keeps the city's page. Each entry
 * must match exactly one row, or the build stops: a dataset update that fixes or moves one must be looked at.
 */
const CITY_DUPLICATES = [
  // Natal is the capital of Rio Grande do Norte (America/Fortaleza, -5.78, -35.24 in the same dataset);
  // this copy sits at -6.98, -60.27 in the Amazon forest on Manaus time.
  { iso2: "BR", city: "Natal", province: "Amazonas", timezone: "America/Manaus" },
  // Crato is in Ceará (America/Fortaleza); this copy has the identical population, in Amazonas on Manaus time.
  { iso2: "BR", city: "Crato", province: "Amazonas", timezone: "America/Manaus" },
  // Vila Velha is in Espírito Santo (America/Sao_Paulo); this copy has the identical population, in Amapá.
  { iso2: "BR", city: "Vila Velha", province: "Amapá", timezone: "America/Belem" },
];
const isDuplicateRow = (c) =>
  CITY_DUPLICATES.some(
    (d) => c.iso2 === d.iso2 && c.city_ascii === d.city && c.province === d.province && c.timezone === d.timezone
  );
for (const d of CITY_DUPLICATES) {
  const n = cityTimezones.cityMapping.filter(
    (c) => c && c.iso2 === d.iso2 && c.city_ascii === d.city && c.province === d.province && c.timezone === d.timezone
  ).length;
  if (n !== 1) throw new Error(`CITY_DUPLICATES: ${d.city}, ${d.province} matches ${n} rows, expected 1`);
}

/**
 * Rows of city-timezones filed on the zone their area used before tzdata gave it a zone of its own. The dataset
 * predates both zones, so the city kept its old clock's id. Each entry must match exactly one row, or the build
 * stops: a dataset update that fixes or moves one must be looked at.
 */
const CITY_ZONE_FIX = [
  // tzdata 2022g split America/Ciudad_Juarez from America/Ojinaga: on 2022-11-30 "the strip's western part,
  // represented by Ciudad Juárez, switches from -06 all year to -07/-06 with US DST rules, like El Paso, TX"
  // (tz NEWS). The dataset still files the city on America/Ojinaga, the strip's Central zone (CST/CDT), so
  // /time-zone/mexico listed it under CST at UTC−6 beside an America/Ciudad_Juarez row on MST.
  { iso2: "MX", city: "Ciudad Juarez", province: "Chihuahua", from: "America/Ojinaga", to: "America/Ciudad_Juarez" },
  // tzdata 2017a: "Chile's Region of Magallanes moves from -04/-03 to -03 year-round. Its clocks diverge from
  // America/Santiago starting 2017-05-13 at 23:00, hiving off a new zone America/Punta_Arenas" (tz NEWS). The
  // dataset files Punta Arenas on America/Santiago, so its page gave Santiago's clock changes.
  { iso2: "CL", city: "Punta Arenas", province: "Magallanes y Antártica Chilena", from: "America/Santiago", to: "America/Punta_Arenas" },
];
const zoneFix = (c) =>
  CITY_ZONE_FIX.find((d) => c.iso2 === d.iso2 && c.city_ascii === d.city && c.province === d.province && c.timezone === d.from);
for (const d of CITY_ZONE_FIX) {
  const n = cityTimezones.cityMapping.filter(
    (c) => c && c.iso2 === d.iso2 && c.city_ascii === d.city && c.province === d.province && c.timezone === d.from
  ).length;
  if (n !== 1) throw new Error(`CITY_ZONE_FIX: ${d.city}, ${d.province} matches ${n} rows, expected 1`);
}

/**
 * Province names that city-timezones (Natural Earth) carries corrupted. The display name comes from the
 * region's ISO 3166-2 entry; the slug stays the one the raw name gives, so no URL changes.
 */
const PROVINCE_NAME_FIX = {
  // ISO 3166-2 RU-MAG "Magadanskaja oblast'": the province of Magadan, Susuman, Palatka.
  "RU|Maga Buryatdan": "Magadan Oblast",
  // ISO 3166-2 RU-MOS "Moskovskaja oblast'": the province of Podolsk, Noginsk, Serpukhov.
  "RU|Moskovsskaya": "Moscow Oblast",
};
const provinceName = (iso2, province) => PROVINCE_NAME_FIX[iso2 + "|" + province] || province;

/** every city in the dataset, zones normalised to modern IANA ids */
const ALL_CITIES = cityTimezones.cityMapping
  .filter((c) => c && c.iso2 && c.timezone)
  .filter((c) => !isDuplicateRow(c))
  .map((c) => ({ ...c, timezone: modernZone(zoneFix(c)?.to ?? c.timezone) }))
  .filter((c) => c.timezone)
  .sort((a, b) => (b.pop || 0) - (a.pop || 0));

/** the cities that get their own page: population >= 100,000 */
const RAW_CITIES = ALL_CITIES.filter((c) => c.pop >= 100000);

/** city population summed per (iso2, tz) — used to pick a country's primary zone */
const popByCountryZone = new Map();
for (const c of ALL_CITIES) {
  const k = c.iso2 + "|" + c.timezone;
  popByCountryZone.set(k, (popByCountryZone.get(k) || 0) + (c.pop || 0));
}

/* ---------------------------------------------------------------- countries */

const NAME_OVERRIDE = {
  US: "United States",
  GB: "United Kingdom",
  CD: "DR Congo",
  TR: "Turkey",
  CZ: "Czech Republic",
};
const SLUG_OVERRIDE = {
  US: "usa",
  GB: "uk",
  AE: "uae",
  KR: "south-korea",
  KP: "north-korea",
  CD: "dr-congo",
  CG: "congo",
  TR: "turkey",
};
/** Short names used in titles and pair labels (docs/14 #9). */
const SHORT_NAME = { US: "USA", GB: "UK", AE: "UAE" };

const PRIMARY_OVERRIDE = {
  US: "America/New_York",
  CA: "America/Toronto",
  AU: "Australia/Sydney",
  RU: "Europe/Moscow",
  BR: "America/Sao_Paulo",
  MX: "America/Mexico_City",
  ID: "Asia/Jakarta",
  CN: "Asia/Shanghai",
  KZ: "Asia/Almaty",
  CL: "America/Santiago",
  AR: "America/Argentina/Buenos_Aires",
  ES: "Europe/Madrid",
  PT: "Europe/Lisbon",
  NZ: "Pacific/Auckland",
  EC: "America/Guayaquil",
  MN: "Asia/Ulaanbaatar",
  UA: "Europe/Kyiv",
  DE: "Europe/Berlin",
  MY: "Asia/Kuala_Lumpur",
  UZ: "Asia/Tashkent",
};
/** Treated as single-zone regardless of the zone list (docs/03). */
const FORCE_SINGLE = new Set(["CN", "AR", "DE", "MY", "UZ"]);

const RANKED = `IN US GB JP AU PH CA CN KR DE NG AE SG PK FR NZ IT ES MX BR KE IL TR TH ID ZA EG SA NL IE VN MY BD HK TW RU UA PL SE CH GH PT GR AR CO PE CL NP LK QA KW`.split(
  " "
);

/**
 * A country's zone list in countries-and-timezones comes from tzdata's zone1970.tab, whose rows list every
 * country whose clocks have agreed with a zone since 1970. That files Asia/Tokyo under Australia (the row
 * "JP,AU Asia/Tokyo Eyre Bird Observatory") and Asia/Bangkok under Vietnam ("north Vietnam"), so the
 * Australia page named Japan Standard Time. A zone whose home country (the row's first code) is another
 * country stays in a country's list only when the country names it with an IANA id of its own (a link such
 * as America/Atikokan in Canada for America/Panama, the one-country zone.tab assignment) or the city data
 * places cities of the country on it (Crimea on Europe/Simferopol in Ukraine). A country with no other zone
 * keeps what it has.
 */
const ALL_TZ = ct.getAllTimezones({ deprecated: true });
const ownLinks = new Map(); // "iso2|canonical zone" -> true when the country has its own IANA id for it
for (const t of Object.values(ALL_TZ)) {
  if (!t.aliasOf) continue;
  for (const iso of t.countries || []) ownLinks.set(iso + "|" + t.aliasOf, true);
}
const droppedZones = [];
function ownZones(iso2, zones) {
  const own = zones.filter((z) => {
    const home = ALL_TZ[z] && ALL_TZ[z].countries && ALL_TZ[z].countries[0];
    return !home || home === iso2 || ownLinks.has(iso2 + "|" + z) || popByCountryZone.has(iso2 + "|" + z);
  });
  if (!own.length) return zones;
  for (const z of zones) if (!own.includes(z)) droppedZones.push(`${iso2} ${z}`);
  return own;
}

const countries = [];
for (const raw of Object.values(ct.getAllCountries())) {
  const iso2 = raw.id;
  const zones = ownZones(iso2, [...new Set((raw.timezones || []).map(modernZone).filter(Boolean))]);
  if (!zones.length) continue; // HM: Heard Island, no zones

  const name = NAME_OVERRIDE[iso2] || raw.name;
  const slug = SLUG_OVERRIDE[iso2] || slugify(name);

  let primary = PRIMARY_OVERRIDE[iso2];
  if (!primary || !zones.includes(primary)) {
    primary = [...zones].sort(
      (a, b) =>
        (popByCountryZone.get(iso2 + "|" + b) || 0) - (popByCountryZone.get(iso2 + "|" + a) || 0) ||
        a.localeCompare(b)
    )[0];
  }

  const sigs = new Set(zones.map(signature));
  const multiZone = FORCE_SINGLE.has(iso2) ? false : sigs.size > 1;

  // zones ordered by city population, primary first
  const ordered = [...zones].sort(
    (a, b) =>
      (popByCountryZone.get(iso2 + "|" + b) || 0) - (popByCountryZone.get(iso2 + "|" + a) || 0) ||
      a.localeCompare(b)
  );
  const zonesOut = [primary, ...ordered.filter((z) => z !== primary)];

  const rank = RANKED.indexOf(iso2) === -1 ? 999 : RANKED.indexOf(iso2) + 1;

  countries.push({
    iso2,
    name,
    short: SHORT_NAME[iso2] || name,
    slug,
    zones: zonesOut,
    primary,
    multiZone,
    rank,
  });
}
countries.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
const countryBySlug = new Map(countries.map((c) => [c.slug, c]));
const countryByIso = new Map(countries.map((c) => [c.iso2, c]));

/* ------------------------------------------------------------------- cities */

/** Cities whose slug equals their country slug are covered by the country page. */
const cityRows = [];
const slugCountInCountry = new Map();
for (const c of RAW_CITIES) {
  const country = countryByIso.get(c.iso2);
  if (!country) continue;
  const base = slugify(c.city_ascii || c.city);
  if (!base) continue;
  if (base === country.slug) continue; // Singapore, Kuwait, Hong Kong...
  const k = c.iso2 + "|" + base;
  slugCountInCountry.set(k, (slugCountInCountry.get(k) || 0) + 1);
  cityRows.push({ raw: c, country, base });
}

const usedCitySlugInCountry = new Set();
const usedEntity = new Set();
const places = [];

for (const { raw, country, base } of cityRows) {
  // within-country duplicate -> suffix the province slug
  let slug = base;
  const dupKey = country.iso2 + "|" + base;
  if (slugCountInCountry.get(dupKey) > 1) {
    if (usedCitySlugInCountry.has(dupKey)) {
      const prov = slugify(raw.province || raw.state_ansi || "");
      slug = prov ? `${base}-${prov}` : base;
      let n = 2;
      while (usedCitySlugInCountry.has(country.iso2 + "|" + slug)) slug = `${base}-${prov}-${n++}`;
    }
  }
  usedCitySlugInCountry.add(country.iso2 + "|" + slug);

  // globally unique entity for pair URLs; the biggest city keeps the plain slug
  let entity = slug;
  if (usedEntity.has(entity)) entity = `${slug}-${country.slug}`;
  let n = 2;
  while (usedEntity.has(entity)) entity = `${slug}-${country.slug}-${n++}`;
  usedEntity.add(entity);

  places.push({
    name: raw.city_ascii || raw.city,
    slug,
    entity,
    iso2: country.iso2,
    countrySlug: country.slug,
    countryName: country.name,
    countryShort: country.short,
    region: raw.province ? provinceName(country.iso2, raw.province) : "",
    regionSlug: raw.province ? slugify(raw.province) : "",
    tz: raw.timezone,
    pop: raw.pop,
    lat: Math.round(raw.lat * 1e4) / 1e4,
    lng: Math.round(raw.lng * 1e4) / 1e4,
  });
}

/* ------------------------------------------------------------------ regions */

const REGION_COUNTRIES = ["US", "CA", "AU", "BR", "MX", "RU", "ID"];
/** Zone splits that city data misses (docs/03). */
const EXTRA_ZONES = {
  "US|Florida": ["America/Chicago"],
  "US|Tennessee": ["America/New_York", "America/Chicago"],
  "US|Kentucky": ["America/Chicago"],
  "US|Michigan": ["America/Chicago"],
  "US|Oregon": ["America/Boise"],
  "US|Idaho": ["America/Los_Angeles"],
  "US|Nebraska": ["America/Denver"],
  "US|Kansas": ["America/Denver"],
  "US|North Dakota": ["America/Denver"],
  "US|South Dakota": ["America/Denver"],
  "US|Alaska": ["America/Adak"],
  "US|Arizona": ["America/Denver"],
};

const regionAgg = new Map(); // "US|Texas" -> { iso2, name, zones: Map<tz, pop> }
for (const c of ALL_CITIES) {
  if (!REGION_COUNTRIES.includes(c.iso2) || !c.province) continue;
  const key = c.iso2 + "|" + c.province;
  let agg = regionAgg.get(key);
  if (!agg) regionAgg.set(key, (agg = { iso2: c.iso2, name: c.province, zones: new Map() }));
  agg.zones.set(c.timezone, (agg.zones.get(c.timezone) || 0) + (c.pop || 0));
}
for (const [key, extra] of Object.entries(EXTRA_ZONES)) {
  const agg = regionAgg.get(key);
  if (!agg) continue;
  for (const tz of extra) if (!agg.zones.has(tz)) agg.zones.set(tz, 0);
}

const regions = [];
for (const agg of regionAgg.values()) {
  const country = countryByIso.get(agg.iso2);
  if (!country) continue;
  const base = slugify(agg.name);
  if (!base) continue;

  // clash with a city slug in the same country -> "-state" + " State" (docs/14 #7)
  const clash = usedCitySlugInCountry.has(country.iso2 + "|" + base);
  const slug = clash ? `${base}-state` : base;
  const shown = provinceName(agg.iso2, agg.name); // the slug keeps the raw name: no URL changes
  const name = clash ? `${shown} State` : shown;

  let entity = slug;
  if (usedEntity.has(entity)) entity = `${slug}-${country.slug}`;
  let n = 2;
  while (usedEntity.has(entity)) entity = `${slug}-${country.slug}-${n++}`;
  usedEntity.add(entity);

  const zones = [...agg.zones.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map((e) => e[0]);
  const sigs = new Set(zones.map(signature));

  regions.push({
    iso2: country.iso2,
    countrySlug: country.slug,
    countryName: country.name,
    countryShort: country.short,
    name,
    rawName: agg.name,
    slug,
    entity,
    zones,
    primary: zones[0],
    multiZone: sigs.size > 1,
  });
}
regions.sort((a, b) => a.countrySlug.localeCompare(b.countrySlug) || a.name.localeCompare(b.name));

/* ----------------------------------------------------------------- keywords */

const csv = readFileSync(join(ROOT, "src", "data", "keyword-map.csv"), "utf8").replace(/\r/g, ""); // docs/14 #2
const lines = csv.split("\n").filter((l) => l.trim());
const header = lines.shift().split(",");
const idx = (n) => header.indexOf(n);
const keywords = lines.map((line) => {
  // no quoted commas in this file, but be safe
  const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").trim());
  const rawSlot = cells[idx("slot")] || "";
  return {
    keyword: cells[idx("keyword")],
    market: cells[idx("market")],
    volume: Number(cells[idx("volume")]) || 0,
    kd: cells[idx("kd")] === "" ? null : Number(cells[idx("kd")]),
    url: cells[idx("target_url")],
    slot: rawSlot,
    slotBase: rawSlot.split(/[\s(]/)[0].toLowerCase(),
  };
});

/* --------------------------------------------------------------------- write */

const meta = {
  builtAt: new Date().toISOString(),
  tzdata: process.versions.tz || "unknown",
  node: process.version,
  year: YEAR,
};

const write = (name, data) => {
  writeFileSync(join(OUT, name), JSON.stringify(data));
  return (JSON.stringify(data).length / 1024).toFixed(0);
};

const sizes = {
  countries: write("countries.json", countries),
  regions: write("regions.json", regions),
  places: write("places.json", places),
  keywords: write("keywords.json", keywords),
  meta: write("meta.json", meta),
};

const multiUS = regions
  .filter((r) => r.iso2 === "US" && r.multiZone)
  .map((r) => {
    const c = cityTimezones.cityMapping.find((x) => x.iso2 === "US" && x.province === r.rawName && x.state_ansi);
    return c ? c.state_ansi : r.slug;
  })
  .sort();

console.log(
  `${countries.length} countries, ${regions.length} regions, ${places.length} cities, ${keywords.length} keywords, tzdata ${meta.tzdata}`
);
console.log(`multi-zone US states: ${multiUS.join(" ")}`);
console.log(`zones dropped as another country's: ${droppedZones.join(", ") || "none"}`);
console.log(
  `sizes(KB): countries ${sizes.countries}, regions ${sizes.regions}, places ${sizes.places}, keywords ${sizes.keywords}`
);
