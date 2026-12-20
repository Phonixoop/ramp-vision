/**
 * Filter toolbar for the v2 depo page.
 *
 * Same primitives as the v2 table and chart pages. Filters write straight into
 * URL state so the page stays shareable and the three endpoints
 * (`/table`, `/charts`, `/estimate`) always receive one identical query.
 *
 * Layout: `ResponsiveFilterBar` keeps the common dimension filters in the header
 * while there is room and moves the rest into the popover as the window narrows.
 * Each filter is declared once (label, options, width) and rendered in both
 * places, so a filter can never drift out of sync between header and popover.
 */
"use client";

import { useMemo } from "react";
import { RotateCcwIcon } from "lucide-react";
import CalendarButton from "~/features/persian-calendar-picker/calendar-button";
import {
  ResponsiveFilterBar,
  type ResponsiveFilter,
} from "~/components/linear-shell";
import { SelectControlled } from "~/features/checkbox-list";
import { cn } from "~/lib/utils";
import { DepoTehranSubFilter } from "~/components/depo-city-filter";
import {
  DEPO_TEHRAN_SUB_CITIES,
  TEHRAN_PROVINCE_LABEL,
  collapseDepoCityLabels,
  isDepoTehranCity,
  toEnglishDepoCity,
  type DepoTehranSubCity,
} from "~/utils/depo-cities";
import type { DepoUrlState } from "../depo-state";

const ACTION_BTN =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-border-color/15 px-2.5 text-xs text-primary/70 transition-colors hover:bg-primary/5 hover:text-primary";

const PERIOD_OPTIONS = ["روزانه", "هفتگی", "ماهانه"] as const;

const CALENDAR_PERIOD = {
  روزانه: "daily",
  هفتگی: "weekly",
  ماهانه: "monthly",
} as const;

/**
 * Inline header widths, in px. Fixed so the row cannot jitter while resizing.
 *
 * These are slot widths, and a slot holds more than the combobox: the shared
 * select renders a 38px icon-only "select all" button beside it (plus padding).
 * Budgeting only the combobox is what left every header field reading ~106px
 * wide, so each multi-select slot carries `SELECT_ALL_PX` on top of its text
 * allowance. `دوره` is single-select and needs no allowance.
 */
const SELECT_ALL_PX = 46;

const FIELD_WIDTH = {
  period: 116,
  city: 132 + SELECT_ALL_PX,
  service: 172 + SELECT_ALL_PX,
  bill: 152 + SELECT_ALL_PX,
  case: 152 + SELECT_ALL_PX,
} as const;

type DepoToolbarProps = {
  state: DepoUrlState;
  cities: string[];
  services: string[];
  billTypes: string[];
  caseTypes: string[];
  optionsLoading: boolean;
  activeFilters: number;
  total: number;
  onFilterChange: (patch: Partial<DepoUrlState>) => void;
  onReset: () => void;
};

/**
 * One select, rendered as a compact header control and a labelled popover field.
 *
 * `inline` omits the label and relies on the placeholder, which is what keeps the
 * header at a single row; `panel` matches the stacked fields the popover used.
 * A plain factory, not a hook — it is called while building the filter list.
 */
function selectFilter({
  label,
  width,
  options,
  values,
  loading,
  onChange,
  singleSelect,
}: {
  label: string;
  width: number;
  options: string[];
  values: string[];
  loading?: boolean;
  onChange: (next: string[]) => void;
  singleSelect?: boolean;
}): ResponsiveFilter {
  // `fullWidth` because both placements hand this control a deliberate width:
  // the header slot below, or the popover's column. Without it the trigger keeps
  // its old 300px cap, which is what made the popover inputs read as narrow.
  const select = (
    <SelectControlled
      list={options}
      value={values}
      onChange={onChange}
      title={label}
      withSelectAll={!singleSelect}
      singleSelect={singleSelect}
      itemsPerPage={50}
      fullWidth
      className={cn("w-full", loading && "pointer-events-none opacity-60")}
    />
  );

  return {
    key: label,
    width,
    inline: select,
    panel: (
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-[11px] text-primary/60">{label}</p>
        {select}
      </div>
    ),
  };
}

export function DepoToolbar({
  state,
  cities,
  services,
  billTypes,
  caseTypes,
  optionsLoading,
  activeFilters,
  total,
  onFilterChange,
  onReset,
}: DepoToolbarProps) {
  /**
   * Facet list plus whatever is already selected in that facet.
   *
   * The server scopes each list to the *other* filters, so a value can be
   * selected and still absent from its own list — e.g. `مستقیم` chosen first,
   * then a city where only `غیر مستقیم` exists. Dropping it would hide the
   * user's own selection from the menu they would go to in order to undo it.
   */
  const facetOptions = (facet: string[], selected: string[]) =>
    Array.from(new Set([...selected, ...facet].filter(Boolean)));

  // Server facets are raw English DB city names (`Tehran InDirect`, …).
  // Present one Persian list with a single «تهران» province option.
  const cityLabels = useMemo(
    () => collapseDepoCityLabels(facetOptions(cities, state.cities)),
    [cities, state.cities],
  );

  const isTehranSelected = state.cities.some(
    (city) => city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
  );

  const availableTehranSubCities = useMemo(() => {
    const present = new Set(cities.map((city) => toEnglishDepoCity(city)));
    for (const city of state.tehranSubs) present.add(toEnglishDepoCity(city));
    return DEPO_TEHRAN_SUB_CITIES.filter((subCity) => present.has(subCity));
  }, [cities, state.tehranSubs]);

  const selectedTehranSubCities = useMemo(
    () =>
      state.tehranSubs
        .map((city) => toEnglishDepoCity(city))
        .filter((city): city is DepoTehranSubCity =>
          (DEPO_TEHRAN_SUB_CITIES as readonly string[]).includes(city),
        ),
    [state.tehranSubs],
  );

  const filters = useMemo<ResponsiveFilter[]>(
    () => [
      selectFilter({
        label: "دوره",
        width: FIELD_WIDTH.period,
        options: [...PERIOD_OPTIONS],
        values: [state.period],
        singleSelect: true,
        onChange: (next) =>
          onFilterChange({
            period: (next[0] as DepoUrlState["period"]) ?? state.period,
            page: 1,
          }),
      }),
      selectFilter({
        label: "استان",
        width: FIELD_WIDTH.city,
        options: cityLabels,
        values: state.cities,
        loading: optionsLoading,
        onChange: (next) => {
          const tehranStillSelected = next.some(
            (city) => city === TEHRAN_PROVINCE_LABEL || isDepoTehranCity(city),
          );
          onFilterChange({
            cities: collapseDepoCityLabels(next),
            tehranSubs: tehranStillSelected ? state.tehranSubs : [],
            page: 1,
          });
        },
      }),
      selectFilter({
        label: "نوع فعالیت",
        width: FIELD_WIDTH.service,
        options: facetOptions(services, state.services),
        values: state.services,
        loading: optionsLoading,
        onChange: (next) => onFilterChange({ services: next, page: 1 }),
      }),
      selectFilter({
        label: "نوع صورت‌حساب",
        width: FIELD_WIDTH.bill,
        options: facetOptions(billTypes, state.billTypes),
        values: state.billTypes,
        loading: optionsLoading,
        onChange: (next) => onFilterChange({ billTypes: next, page: 1 }),
      }),
      selectFilter({
        label: "نوع پرونده",
        width: FIELD_WIDTH.case,
        options: facetOptions(caseTypes, state.caseTypes),
        values: state.caseTypes,
        loading: optionsLoading,
        onChange: (next) => onFilterChange({ caseTypes: next, page: 1 }),
      }),
    ],
    [
      cities,
      cityLabels,
      services,
      billTypes,
      caseTypes,
      optionsLoading,
      state.period,
      state.cities,
      state.tehranSubs,
      state.services,
      state.billTypes,
      state.caseTypes,
      onFilterChange,
    ],
  );

  return (
    <div
      dir="rtl"
      className="border-b border-border-color/10 bg-fourth px-3 py-2"
    >
      <ResponsiveFilterBar
        filters={filters}
        activeFilterCount={activeFilters}
        onClear={onReset}
        overflowTitle="فیلترها"
        popoverContentClassName="w-[min(760px,92vw)]"
        leading={
          <CalendarButton
            selectedDates={state.dates}
            periodType={CALENDAR_PERIOD[state.period]}
            buttonSize="sm"
            buttonVariant="outline"
            onSelect={({ reportPeriod, selectedDates }) => {
              const period =
                reportPeriod === "daily"
                  ? "روزانه"
                  : reportPeriod === "weekly"
                    ? "هفتگی"
                    : "ماهانه";
              onFilterChange({ period, dates: selectedDates, page: 1 });
            }}
          />
        }
        trailing={
          <>
            <span className="whitespace-nowrap text-xs tabular-nums text-primary/50">
              {total.toLocaleString("fa-IR")} ردیف
            </span>
            <button
              type="button"
              className={cn(ACTION_BTN, "whitespace-nowrap")}
              onClick={onReset}
            >
              <RotateCcwIcon className="size-3.5" />
              بازنشانی
            </button>
          </>
        }
      />
      {isTehranSelected ? (
        <DepoTehranSubFilter
          className="mt-2 border-t border-border-color/10 pt-2"
          availableSubCities={availableTehranSubCities}
          selectedSubCities={selectedTehranSubCities}
          onToggle={(subCity) => {
            const nextSubs = selectedTehranSubCities.includes(subCity)
              ? selectedTehranSubCities.filter((city) => city !== subCity)
              : [...selectedTehranSubCities, subCity];
            onFilterChange({ tehranSubs: nextSubs, page: 1 });
          }}
        />
      ) : null}
    </div>
  );
}
