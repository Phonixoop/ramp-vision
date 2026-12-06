/**
 * Persian city/province → English province, ported from the desktop app.
 *
 * Two layers, matching the originals:
 *
 * 1. `OrgChartCityResolver.ResolveCapitalPersian` — `LocationCityName` through
 *    the city→capital map, else the first known city found in `OrgChartName`
 *    (`ستاد` without `امور شعب` means Tehran).
 * 2. `DraftProvinceResolver.ResolveEnglishProvinceOrBest` — alias map built from
 *    `CITIES_DIC` + `ProvinceDictionary`, longest alias found in free text, then
 *    English; anything with "Tehran" collapses to exactly `Tehran`.
 */
import citiesJson from "./data/cities.json";
import {
  compactPersianText as compactPersian,
  replaceArabicAndMore as replaceArabic,
} from "./text";

type CitiesJson = {
  cities: Record<string, string>;
  provinceDictionary: Record<string, string[]>;
  cityToCapital: Record<string, string>;
};

const data = citiesJson as CitiesJson;
const CITIES_DIC = data.cities;
const PROVINCE_DICTIONARY = data.provinceDictionary;
const CITY_TO_CAPITAL = data.cityToCapital;

/** Compact comparison key: folded letters, zero-width marks and spaces dropped. */
function compact(value: string | null | undefined): string {
  return compactPersian(value);
}

/** Display normalization used by the desktop tools (ي→ی، ك→ک، آ→ا). */
function normalizePersian(value: string | null | undefined): string {
  return replaceArabic(value);
}

const CITIES_ENTRIES = Object.entries(CITIES_DIC);

const CITY_TO_CAPITAL_COMPACT = new Map<string, string>();
for (const [city, capital] of Object.entries(CITY_TO_CAPITAL)) {
  const key = compact(normalizePersian(city));
  const target = normalizePersian(capital);
  if (key && target) CITY_TO_CAPITAL_COMPACT.set(key, target);
}

/** Longest first, so «بندر عباس» wins over «عباس». */
const CITY_SEARCH_TERMS = [...CITY_TO_CAPITAL_COMPACT.entries()]
  .map(([needle, capital]) => ({ needle, capital }))
  .sort((left, right) => right.needle.length - left.needle.length);

function findBestCitiesDicPersianKey(
  provinceName: string | null | undefined,
): string {
  if (!provinceName || !provinceName.trim()) return provinceName ?? "";

  const target = compact(provinceName);

  for (const [city] of CITIES_ENTRIES) {
    if (compact(city) === target) return city;
  }

  for (const [city, english] of CITIES_ENTRIES) {
    if (
      english.toLocaleLowerCase() === provinceName.toLocaleLowerCase() ||
      compact(english) === target
    ) {
      return city;
    }
  }

  let best: { key: string; length: number } | null = null;
  for (const [city] of CITIES_ENTRIES) {
    const compactCity = compact(city);
    if (
      compact(provinceName).includes(compactCity) ||
      compactCity.includes(compact(provinceName))
    ) {
      if (!best || compactCity.length > best.length) {
        best = { key: city, length: compactCity.length };
      }
    }
  }
  if (best) return best.key;

  return provinceName.trim();
}

function isDistinctTehranSplitKey(citiesKey: string): boolean {
  const compactKey = compact(citiesKey);
  return (
    compactKey === compact("تهران جبران") ||
    compactKey === compact("تهران غیر جبران") ||
    compactKey === compact("تهران غير جبران")
  );
}

const ALIAS_TO_CITIES_DIC_KEY = (() => {
  const alias = new Map<string, string>();
  const tehranKey = findBestCitiesDicPersianKey("تهران");

  const add = (citiesKey: string, value: string | null | undefined) => {
    if (!value || !value.trim()) return;
    alias.set(compact(value), citiesKey);
  };

  for (const [citiesKey, english] of Object.entries(CITIES_DIC)) {
    const trimmedKey = citiesKey.trim();
    if (isDistinctTehranSplitKey(trimmedKey)) {
      add(trimmedKey, trimmedKey);
      add(trimmedKey, english);
      continue;
    }

    if (compact(trimmedKey).includes(compact("تهران"))) {
      add(tehranKey, trimmedKey);
    } else {
      add(trimmedKey, trimmedKey);
    }
  }

  for (const [province, aliases] of Object.entries(PROVINCE_DICTIONARY)) {
    const citiesKey = findBestCitiesDicPersianKey(province);
    add(citiesKey, province);
    for (const aliasName of aliases) add(citiesKey, aliasName);
  }

  // Province synonyms the desktop resolver adds explicitly.
  const provinceSynonyms: Array<[string, string[]]> = [
    ["اذربایجان شرقی", ["آذربایجان شرقی"]],
    ["اذربایجان غربی", ["آذربایجان غربی"]],
    ["چهار محال و بختیاری", ["چهارمحال بختیاری", "چهارمحال و بختیاری"]],
    ["کهگیلویه و بویر احمد", ["کهگیلویه"]],
  ];
  for (const [probe, synonyms] of provinceSynonyms) {
    const citiesKey = findBestCitiesDicPersianKey(probe);
    for (const synonym of synonyms) add(citiesKey, synonym);
  }

  return alias;
})();

export function findBestProvinceKey(raw: string | null | undefined): string {
  return findBestCitiesDicPersianKey(raw);
}

function tryResolveToCitiesDicPersianKey(
  rawProvince: string | null | undefined,
): string | null {
  if (!rawProvince || !rawProvince.trim()) return null;

  const target = compact(rawProvince);
  const aliased = ALIAS_TO_CITIES_DIC_KEY.get(target);
  if (aliased) return aliased;

  const best = findBestCitiesDicPersianKey(rawProvince);
  if (best in CITIES_DIC) return best;

  for (const [city] of CITIES_ENTRIES) {
    const compactCity = compact(city);
    if (target.includes(compactCity) || compactCity.includes(target)) {
      return city;
    }
  }

  return null;
}

function tryResolveToEnglish(
  rawProvince: string | null | undefined,
): string | null {
  const key = tryResolveToCitiesDicPersianKey(rawProvince);
  if (!key) return null;
  return CITIES_DIC[key] ?? null;
}

function resolveToEnglishOrBest(
  rawProvince: string | null | undefined,
): string {
  const english = tryResolveToEnglish(rawProvince);
  if (english) return english;

  const key = findBestCitiesDicPersianKey(rawProvince);
  return CITIES_DIC[key] ?? key;
}

function tryFindProvincePersianInText(
  text: string | null | undefined,
): string | null {
  if (!text || !text.trim()) return null;
  const compactText = compact(text);
  if (!compactText) return null;

  const hasTehran = compactText.includes(compact("تهران"));

  let bestProvince: string | null = null;
  let bestLength = -1;

  for (const [province, aliases] of Object.entries(PROVINCE_DICTIONARY)) {
    const candidates = [...aliases, province].filter(Boolean);
    for (const alias of candidates) {
      const compactAlias = compact(alias);
      if (!compactAlias || !compactText.includes(compactAlias)) continue;

      // «تهران مرکزی» must not resolve to استان مرکزی.
      if (hasTehran && compactAlias === compact("مرکزی")) continue;

      if (compactAlias.length > bestLength) {
        bestLength = compactAlias.length;
        bestProvince = province;
      }
    }
  }

  if (!bestProvince) return null;
  const key = findBestCitiesDicPersianKey(bestProvince);
  return key || null;
}

function normalizeTehranEnglish(english: string | null | undefined): string {
  if (!english) return "";
  return english.toLocaleLowerCase().includes("tehran") ? "Tehran" : english;
}

/**
 * `DraftProvinceResolver.ResolveEnglishProvinceOrBest`: alias → text → fuzzy,
 * then collapse anything Tehran-ish to `Tehran`.
 */
export function resolveEnglishProvinceOrBest(
  raw: string | null | undefined,
): string {
  if (!raw || !raw.trim()) return "";

  const direct = tryResolveToEnglish(raw);
  if (direct) return normalizeTehranEnglish(direct);

  const fromText = tryFindProvincePersianInText(raw);
  if (fromText) {
    const english = tryResolveToEnglish(fromText);
    if (english) return normalizeTehranEnglish(english);
  }

  return resolveToEnglishOrBest(raw);
}

function tryMapCityToCapital(
  rawCity: string | null | undefined,
): string | null {
  if (!rawCity || !rawCity.trim() || /^null$/iu.test(rawCity.trim())) {
    return null;
  }

  const normalized = normalizePersian(rawCity);
  const direct = CITY_TO_CAPITAL_COMPACT.get(compact(normalized));
  if (direct) return direct;

  const withoutParen = normalizePersian(stripParens(rawCity));
  if (withoutParen) {
    const parenMatch = CITY_TO_CAPITAL_COMPACT.get(compact(withoutParen));
    if (parenMatch) return parenMatch;
  }

  const target = compact(normalized);
  for (const term of CITY_SEARCH_TERMS) {
    if (
      target === term.needle ||
      target.includes(term.needle) ||
      term.needle.includes(target)
    ) {
      return term.capital;
    }
  }

  return null;
}

const PARENTHETICAL = /\s*[(（][^)）]*[)）]/gu;
function stripParens(value: string): string {
  return value.replace(PARENTHETICAL, " ").trim();
}

/**
 * `OrgChartCityResolver.ResolveCapitalPersian`: LocationCityName first, then
 * known city names inside the org chart.
 */
export function resolveCapitalPersian(
  locationCityName: string | null | undefined,
  orgChartName: string | null | undefined,
): string {
  const fromLocation = tryMapCityToCapital(locationCityName);
  if (fromLocation) return fromLocation;

  const compactOrg = compact(orgChartName);
  if (compactOrg) {
    const setad = compact("ستاد");
    const omurShob = compact("امور شعب");
    if (compactOrg.includes(setad) && !compactOrg.includes(omurShob)) {
      return "تهران";
    }

    for (const term of CITY_SEARCH_TERMS) {
      if (term.needle && compactOrg.includes(term.needle)) {
        return term.capital;
      }
    }
  }

  return "";
}

const CITY_ENGLISH_EXTRAS = new Map<string, string>([
  [compact("بندرعباس"), "Bandar Abbas"],
  [compact("بندر عباس"), "Bandar Abbas"],
  [compact("خرم آباد"), "Khorramabad"],
  [compact("خرماباد"), "Khorramabad"],
  [compact("قم"), "Qom"],
  [compact("یزد"), "Yazd"],
]);

function englishCityName(capitalPersian: string): string {
  const normalized = normalizePersian(capitalPersian);
  const target = compact(normalized);

  for (const [city, english] of CITIES_ENTRIES) {
    if (compact(city) === target) return english;
  }

  return CITY_ENGLISH_EXTRAS.get(target) ?? normalized;
}

/**
 * HRS city resolution (mirrors `HrsPersonnelDbReader.ResolveEnglishProvince`):
 * capital from location/org chart, else longest province alias in the text.
 */
export function resolveHrsProvince(
  orgChartName: string | null | undefined,
  locationCityName: string | null | undefined,
): string {
  let persianPlace = resolveCapitalPersian(locationCityName, orgChartName);

  if (!persianPlace) {
    const fromOrg = tryFindProvincePersianInText(orgChartName);
    if (fromOrg) {
      persianPlace = fromOrg;
    } else {
      const fromLocation = tryFindProvincePersianInText(locationCityName);
      if (fromLocation) persianPlace = fromLocation;
    }
  }

  if (!persianPlace) return "";

  const english = tryResolveToEnglish(persianPlace);
  if (english) return normalizeTehranEnglish(english);
  return englishCityName(persianPlace);
}

/** Contract city resolution (mirrors `ContractPersonnelDbReader.ResolveEnglishCity`). */
export function resolveContractProvince(
  provincePersian: string | null | undefined,
): string {
  if (!provincePersian || !provincePersian.trim()) return "";
  const normalized = normalizePersian(stripParens(provincePersian));
  return resolveEnglishProvinceOrBest(normalized);
}

/**
 * English province → Persian label, inverted from `CITIES_DIC`.
 *
 * The resolvers above always answer in English because the desktop tool's
 * province values were English. Every surface of this page is Persian, so the
 * merge stores the Persian label instead; keeping the English values only as an
 * intermediate result means the table, charts, filter options, sorting
 * (`localeCompare(…, "fa")`) and exports all read the same string.
 */
const ENGLISH_TO_PERSIAN_CITY = new Map<string, string>();
for (const [persian, english] of Object.entries(CITIES_DIC)) {
  if (english && !ENGLISH_TO_PERSIAN_CITY.has(english)) {
    ENGLISH_TO_PERSIAN_CITY.set(english, persian.trim());
  }
}

/** Persian display label for a resolved (English) province; unknown values pass through. */
export function provinceDisplayName(value: string | null | undefined): string {
  const trimmed = value?.trim();
  if (!trimmed) return "";
  return ENGLISH_TO_PERSIAN_CITY.get(trimmed) ?? trimmed;
}
