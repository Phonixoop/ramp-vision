"use client";
import { Column } from "@tanstack/react-table";
import { SelectControlled } from "~/features/checkbox-list";
import { DepoData } from "../../types";
import { CityLevelTabs } from "~/features/city-level-tab";
import { TableFilterSkeleton } from "~/app/dashboard/personnels/components";
import { DepoTehranSubFilter } from "~/components/depo-city-filter";
import {
  DEPO_TEHRAN_SUB_CITIES,
  TEHRAN_PROVINCE_LABEL,
  collapseDepoCityLabels,
  expandDepoCitySelection,
  isDepoTehranCity,
  toEnglishDepoCity,
  type DepoTehranSubCity,
} from "~/utils/depo-cities";
import { memo, useCallback, useEffect, useMemo, useState } from "react";

interface CityNameFilterProps {
  column: Column<DepoData, string | number | null>;
  depo: any;
  /** Permission-scoped fallback while the table query is still loading. */
  fallbackCityNames?: string[];
  setDataFilters: (filters: any) => void;
}
const same = (a?: string[], b?: string[]) =>
  a === b ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((x, i) => x === b[i]));

function uniqueSorted(values: Iterable<unknown>) {
  return Array.from(
    new Set(
      Array.from(values)
        .map((v) => (v == null ? "" : String(v).trim()))
        .filter(Boolean),
    ),
  ).toSorted();
}

export const CityNameFilter = memo(function CityNameFilter({
  column,
  depo,
  fallbackCityNames = [],
  setDataFilters,
}: CityNameFilterProps) {
  const get = column.getFilterValue as () => string[] | undefined;
  const set = column.setFilterValue;
  const [tehranSubs, setTehranSubs] = useState<DepoTehranSubCity[]>([]);

  // The permission-scoped fallback is stable while server results narrow to the
  // selected cities, so prefer it for the option list. Otherwise selecting one
  // city would leave that city as the only option in the dropdown.
  const rawCityNames = useMemo(() => {
    const fallback = uniqueSorted(fallbackCityNames);
    if (fallback.length > 0) return fallback;

    const faceted = uniqueSorted(column.getFacetedUniqueValues().keys());
    if (faceted.length > 0) return faceted;

    return uniqueSorted(
      (depo?.data?.result ?? []).map((row: DepoData) => row.CityName),
    );
  }, [
    column.getFacetedUniqueValues(),
    depo?.data?.result,
    fallbackCityNames,
  ]);

  // The UI shows one Persian option per province: Tehran's five stored values
  // collapse into a single «تهران» entry.
  const cityNames = useMemo(
    () => collapseDepoCityLabels(rawCityNames),
    [rawCityNames],
  );

  const availableTehranSubCities = useMemo(() => {
    const present = new Set(rawCityNames.map(toEnglishDepoCity));
    for (const subCity of tehranSubs) present.add(subCity);
    return DEPO_TEHRAN_SUB_CITIES.filter((subCity) => present.has(subCity));
  }, [rawCityNames, tehranSubs]);

  const selectedCities = get() ?? [];
  const isTehranSelected = selectedCities.some(
    (city) => city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
  );

  const isLoading = Boolean(depo?.isLoading) && cityNames.length === 0;

  const applySelection = useCallback(
    (vals: string[], subs: DepoTehranSubCity[] = tehranSubs) => {
      const next = collapseDepoCityLabels(vals.filter(Boolean));
      const current = get() ?? [];
      if (!same(current, next)) set(next);

      const tehranSelected = next.some(
        (city) => city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
      );
      const expanded = expandDepoCitySelection(
        next,
        tehranSelected ? subs : [],
      );
      setDataFilters((prev: any) => ({
        ...prev,
        filter: {
          ...prev.filter,
          CityName: expanded,
        },
      }));
    },
    [get, set, tehranSubs, setDataFilters],
  );

  // Drop selections that are no longer in the table for the current period/filters.
  useEffect(() => {
    if (isLoading || cityNames.length === 0) return;
    const current = get() ?? [];
    if (current.length === 0) return;
    const next = current.filter((city) => cityNames.includes(city));
    if (!same(current, next)) {
      const stillHasTehran = next.some(
        (city) => city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
      );
      if (!stillHasTehran) setTehranSubs([]);
      applySelection(next, stillHasTehran ? tehranSubs : []);
    }
  }, [cityNames, isLoading, get, applySelection, tehranSubs]);

  return (
    <div className="flex w-full flex-col items-center justify-center gap-3 rounded-xl bg-secondary p-2">
      <span className="font-bold text-primary">استان</span>

      {isLoading ? (
        <TableFilterSkeleton />
      ) : (
        <>
          <CityLevelTabs
            initialCities={cityNames}
            column={column}
            onChange={(data) => {
              const next = collapseDepoCityLabels(data.values);
              const stillHasTehran = next.some(
                (city) =>
                  city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
              );
              if (!stillHasTehran) setTehranSubs([]);
              applySelection(next, stillHasTehran ? tehranSubs : []);
            }}
          />

          <SelectControlled
            withSelectAll
            list={cityNames}
            value={selectedCities}
            onChange={(selectedValues) => {
              const next = collapseDepoCityLabels(selectedValues);
              const stillHasTehran = next.some(
                (city) =>
                  city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
              );
              if (!stillHasTehran) setTehranSubs([]);
              applySelection(next, stillHasTehran ? tehranSubs : []);
            }}
          />

          {isTehranSelected ? (
            <DepoTehranSubFilter
              className="justify-center"
              availableSubCities={availableTehranSubCities}
              selectedSubCities={tehranSubs}
              onToggle={(subCity) => {
                const nextSubs = tehranSubs.includes(subCity)
                  ? tehranSubs.filter((city) => city !== subCity)
                  : [...tehranSubs, subCity];
                setTehranSubs(nextSubs);
                applySelection(selectedCities, nextSubs);
              }}
            />
          ) : null}
        </>
      )}
    </div>
  );
});
