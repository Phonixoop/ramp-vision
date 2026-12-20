/**
 * City labels and Tehran expansion for the depo dashboards.
 *
 * `depos.CityName` stores the Tehran province as five separate values
 * (`Tehran`, `Tehran Direct`, `Tehran InDirect`, `Tehran Jobran`,
 * `Tehran Not Jobran`). The API and permission layer keep those English names
 * because they are what the database filters on, while the UI treats Tehran as
 * one province: a single «تهران» option in the list and optional sub-filters
 * for its splits.
 *
 * These helpers are intentionally pure so both the v1 tRPC page and the v2
 * API-backed page share the same collapsing/expanding rules.
 */
import { TEHRAN_RELATED_CITIES } from "~/constants";
import { getEnglishToPersianCity, getPersianToEnglishCity } from "~/utils/util";

/**
 * The Tehran splits offered as sub-filters.
 *
 * The list is deliberately a subset of `TEHRAN_RELATED_CITIES`: the bare
 * `Tehran` value is the province total, not a split, so it is never a
 * sub-filter option. Every split that exists in `depos` has a label here,
 * including `Tehran Direct` (it stops appearing in recent months but remains
 * in older data).
 */
export const DEPO_TEHRAN_SUB_CITIES = [
  "Tehran Direct",
  "Tehran InDirect",
  "Tehran Jobran",
  "Tehran Not Jobran",
] as const;

export type DepoTehranSubCity = (typeof DEPO_TEHRAN_SUB_CITIES)[number];

export const DEPO_TEHRAN_SUB_CITY_LABELS: Record<DepoTehranSubCity, string> = {
  "Tehran Direct": "مستقیم",
  "Tehran InDirect": "غیر مستقیم",
  "Tehran Jobran": "جبران",
  "Tehran Not Jobran": "غیر جبران",
};

/** Persian labels in the order the sub-filter control presents them. */
export const DEPO_TEHRAN_SUB_CITY_LABEL_LIST = DEPO_TEHRAN_SUB_CITIES.map(
  (city) => DEPO_TEHRAN_SUB_CITY_LABELS[city],
);

/** The single province label used in city lists instead of five options. */
export const TEHRAN_PROVINCE_LABEL = "تهران";

/** Resolve English or Persian input to the canonical English database value. */
export function toEnglishDepoCity(cityName: string): string {
  return getPersianToEnglishCity(cityName);
}

export function isDepoTehranCity(cityName: string | null | undefined): boolean {
  if (!cityName) return false;
  const english = toEnglishDepoCity(cityName);
  return (TEHRAN_RELATED_CITIES as readonly string[]).includes(english);
}

/** Display label for a city in the depo filter lists. */
export function toDepoCityLabel(cityName: string): string {
  if (isDepoTehranCity(cityName)) return TEHRAN_PROVINCE_LABEL;
  const english = toEnglishDepoCity(cityName);
  return getEnglishToPersianCity(english) || cityName;
}

/** Persian label for one table row's city (does not collapse Tehran splits). */
export function toDepoRowCityLabel(cityName: string): string {
  const english = toEnglishDepoCity(cityName);
  return getEnglishToPersianCity(english) || cityName;
}

/**
 * Collapse Tehran's five stored values into one «تهران» option and translate
 * every other city to Persian. Duplicate labels are removed and sorted in
 * Persian alphabetical order so both depo pages show a stable list.
 */
export function collapseDepoCityLabels(cityNames: Iterable<string>): string[] {
  const labels = new Set<string>();
  for (const city of cityNames) {
    if (!city) continue;
    labels.add(toDepoCityLabel(String(city)));
  }
  return [...labels].toSorted((a, b) => a.localeCompare(b, "fa"));
}

/**
 * Expand a UI display selection back to database city names.
 *
 * - «تهران» with no sub-filter selected means every `TEHRAN_RELATED_CITIES`
 *   entry (including the base `Tehran` total).
 * - «تهران» with sub-filters selected means only those splits.
 * - Any non-Tehran display label maps back to its single English value.
 */
export function expandDepoCitySelection(
  displayCities: readonly string[],
  tehranSubCities: readonly string[] = [],
): string[] {
  const expanded = new Set<string>();

  for (const displayCity of displayCities) {
    if (!displayCity) continue;
    if (isDepoTehranCity(displayCity)) {
      if (tehranSubCities.length) {
        for (const subCity of tehranSubCities) {
          if (isDepoTehranCity(subCity)) expanded.add(toEnglishDepoCity(subCity));
        }
      } else {
        for (const relatedCity of TEHRAN_RELATED_CITIES) {
          expanded.add(relatedCity);
        }
      }
      continue;
    }

    const english = toEnglishDepoCity(displayCity);
    if (english) expanded.add(english);
  }

  return [...expanded];
}

/**
 * Which Tehran sub-filters a stored city selection implies.
 *
 * An empty array means "not narrowed to specific splits": either Tehran is not
 * selected at all, the whole Tehran family (including the base `Tehran` value)
 * is selected, or every split is selected. Callers use that distinction to
 * decide whether to show active sub-filter buttons.
 */
export function deriveDepoTehranSubCities(
  cityNames: readonly string[] | null | undefined,
): DepoTehranSubCity[] {
  if (!cityNames?.length) return [];

  const englishCities = cityNames.map((city) => toEnglishDepoCity(city));
  const relatedSelected = new Set(
    englishCities.filter((city) =>
      (TEHRAN_RELATED_CITIES as readonly string[]).includes(city),
    ),
  );
  if (!relatedSelected.size) return [];

  // A selection containing the base `Tehran` value represents the whole
  // province, including its splits — it is not narrowed to a subset.
  if (relatedSelected.has("Tehran")) return [];

  const selectedSubs = DEPO_TEHRAN_SUB_CITIES.filter((city) =>
    relatedSelected.has(city),
  );
  // Selecting every split is equivalent to selecting the whole province.
  if (selectedSubs.length === DEPO_TEHRAN_SUB_CITIES.length) return [];

  return [...selectedSubs];
}

/**
 * Expand a query's city values for the depo API.
 *
 * The API stores `Tehran` and its splits as separate values. A request for the
 * unified province (`cities=Tehran`, e.g. from an older shared link or a hand
 * written URL) therefore has to fan out to the whole Tehran family; requests
 * for a specific split stay exact.
 */
export function expandDepoCityRequest(
  cities: readonly string[] | null | undefined,
): string[] | undefined {
  if (!cities?.length) return undefined;

  const expanded = new Set<string>();
  for (const city of cities) {
    const english = toEnglishDepoCity(city);
    if (!english) continue;
    if (english === "Tehran") {
      for (const relatedCity of TEHRAN_RELATED_CITIES) expanded.add(relatedCity);
    } else {
      expanded.add(english);
    }
  }
  return [...expanded];
}

/** Convert a Persian sub-filter label back to its English city value. */
export function depoTehranSubCityFromLabel(label: string): DepoTehranSubCity | null {
  for (const city of DEPO_TEHRAN_SUB_CITIES) {
    if (DEPO_TEHRAN_SUB_CITY_LABELS[city] === label) return city;
  }
  return null;
}

/** Convert English sub-city values to the labels the control displays. */
export function depoTehranSubCityLabels(
  subCities: readonly string[],
): string[] {
  const labels: string[] = [];
  for (const city of subCities) {
    const english = toEnglishDepoCity(city) as DepoTehranSubCity;
    const label = DEPO_TEHRAN_SUB_CITY_LABELS[english];
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

/**
 * Client-side column filter for the v1 depo table.
 *
 * The table holds Persian display labels (`تهران غیر مستقیم` etc.) while the
 * filter control stores the collapsed label (`تهران`). Matching by exact
 * string equality therefore dropped every Tehran split as soon as the user
 * selected Tehran. Expanding the selected display labels gives the correct
 * comparison set (all Tehran-related values when no sub-filter is active).
 */
export function depoCityColumnFilter(
  row: { original?: Record<string, unknown>; getValue?: (columnId: string) => unknown },
  columnId: string,
  selectedLabels: string[] | undefined,
): boolean {
  if (!selectedLabels?.length) return true;

  const rawCity =
    row.original?.[columnId] ??
    (typeof row.getValue === "function" ? row.getValue(columnId) : undefined);
  if (rawCity == null) return false;

  const rowCityEnglish = toEnglishDepoCity(String(rawCity));
  return expandDepoCitySelection(selectedLabels).includes(rowCityEnglish);
}
