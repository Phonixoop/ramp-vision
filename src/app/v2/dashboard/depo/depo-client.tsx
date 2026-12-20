/**
 * The v2 depo page.
 *
 * Four endpoints back this screen, each owning one concern:
 *
 * - `/depo/table`    — one page of rows; paging/sorting never re-derives cards
 * - `/depo/charts`   — KPI totals + per-service/per-city aggregates over the
 *                      whole filtered set
 * - `/depo/estimate` — the completion projection (v1's four queries in one)
 * - `/depo/daily`    — per-day rows behind a multi-day range, for the coverage
 *                      column and the calendar rail
 *
 * That last one exists because a monthly row collapses the whole month into one
 * line: it says how much depo a service had, never *which days* the service
 * name actually appeared on. Spotting a name that only exists for a few days —
 * the case where a robot rule needs adding — required opening the calendar day
 * by day. Now a row carries its own day coverage, and a rail shows the whole
 * range at a glance; clicking either drills the page into that single day.
 *
 * Filters live in the URL through `useUrlParams` and every endpoint receives
 * the identical query object, so a shared link reproduces the whole screen while
 * the grid only ever holds one page. This is what v1 could not do: it downloaded
 * every depo row to aggregate in the browser, which is why the monthly view was
 * effectively unusable.
 *
 * The table itself is the motion `Table` from `~/components/motion/table`:
 * virtualized, sortable, resizable and RTL-aware. It is client-side over the
 * page it is given, and runs with `manualSorting` so the server's `ORDER BY`
 * (and its tiebreakers) always wins.
 */
"use client";

import { useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";

import { useUrlParams } from "~/hooks/use-url-params";
import { Table } from "~/components/motion/table";
import type { SortState } from "~/components/motion/table";
import { ColumnsPopover } from "~/components/motion/columns-popover";
import { useColumnPreferences } from "~/components/motion/use-column-preferences";
import {
  useDepoCharts,
  useDepoDaily,
  useDepoEstimate,
  useDepoOptions,
  useDepoTable,
} from "../_lib/v2-api";
import type { DepoTableRow } from "~/server/ramp-performance/params";
import { buildDepoColumns } from "./columns";
import { buildServiceDailyIndex } from "./components/depo-coverage";
import { DepoCalendarRail } from "./components/depo-calendar-rail";
import { DepoPagination } from "./components/depo-pagination";
import { DepoCards } from "./components/depo-cards";
import { DepoToolbar } from "./components/depo-toolbar";
import {
  depoActiveFilterCount,
  resolveDepoUrlState,
  toDepoQuery,
  type DepoSearchParams,
  type DepoUrlState,
} from "./depo-state";

type DepoClientProps = {
  searchParams: DepoSearchParams;
};

/**
 * Reads the query string and hands it to `DepoClient` as plain props.
 *
 * This lives in the client module (and the page's Suspense boundary) because
 * `useSearchParams` is client-only. `layout.tsx` stays a server component so it
 * can hold the auth gate.
 */
export function DepoMount() {
  const searchParams = useSearchParams();
  const search: DepoSearchParams = {};
  for (const [key, value] of searchParams.entries()) {
    (search as Record<string, string>)[key] = value;
  }
  return <DepoClient searchParams={search} />;
}

/** A row's identity across pages: the grain `/depo/table` groups by. */
function depoRowId(row: DepoTableRow): string {
  return [
    row.CityName,
    row.ServiceName,
    row.BillType ?? "",
    row.CaseType ?? "",
  ].join("|");
}
/** Columns that must stay visible: the positional anchor. */
const LOCKED_COLUMN_KEYS = ["rowNumber"];
const LOCKED_COLUMNS = new Set<string>(LOCKED_COLUMN_KEYS);

export function DepoClient({ searchParams }: DepoClientProps) {
  const { params, updateParams, resetParams } = useUrlParams<DepoUrlState>(
    resolveDepoUrlState(searchParams),
    { replace: true, skipInitialSync: true },
  );

  const query = useMemo(() => toDepoQuery(params), [params]);

  const tableQuery = useDepoTable(query);
  const chartsQuery = useDepoCharts(query);
  const estimateQuery = useDepoEstimate(query);
  // Scoped to the active filters on purpose: a dropdown must not offer a value
  // the current selection cannot produce (see `getDepoOptions`).
  const optionsQuery = useDepoOptions(query);
  // A single day needs no expansion: the row already is that day. Monthly and
  // weekly collapse several days into one row, which is where the coverage
  // column earns its place.
  const showCoverage = params.period !== "روزانه";
  const dailyQuery = useDepoDaily(showCoverage ? query : null);

  const rows = tableQuery.data?.rows ?? [];
  const total = tableQuery.data?.total ?? 0;

  const coverage = useMemo(
    () => (showCoverage ? buildServiceDailyIndex(dailyQuery.data?.rows) : null),
    [showCoverage, dailyQuery.data?.rows],
  );

  /**
   * Drill the whole page into one day.
   *
   * Both the coverage column and the calendar rail call this, so a click means
   * the same thing everywhere: keep the dimension filters (city/service/bill/
   * case), switch to daily, select that one day, reset to page 1 because the
   * row count changes completely.
   */
  const handlePickDay = useCallback(
    (dateString: string) => {
      updateParams({ period: "روزانه", dates: [dateString], page: 1 });
    },
    [updateParams],
  );

  const allColumns = useMemo(
    // Row numbers stay absolute across pages: page 2 of 50 starts at 51.
    () =>
      buildDepoColumns({
        pageOffset: (params.page - 1) * params.pageSize,
        coverage,
        onPickDay: handlePickDay,
        coverageLoading: showCoverage && dailyQuery.isFetching,
        period: params.period,
        dates: params.dates,
        snapshotDate: tableQuery.data?.depoDate ?? null,
      }),
    [
      params.page,
      params.pageSize,
      params.period,
      params.dates,
      coverage,
      handlePickDay,
      showCoverage,
      dailyQuery.isFetching,
      tableQuery.data?.depoDate,
    ],
  );

  const sorting: SortState | null = params.sort
    ? { key: params.sort, direction: params.dir }
    : null;

  /**
   * Column visibility + order, persisted per browser.
   *
   * Kept off the URL on purpose: the previous grid kept it in component state
   * too, and hiding a column is not a filter — two links that differ only in
   * that would return the same rows. The popover owns both halves (a dragged
   * row moves the column), so the table gets the same list as `columnOrder`.
   */
  const allKeys = useMemo(
    () => allColumns.map((column) => column.key),
    [allColumns],
  );
  const columnPreferences = useColumnPreferences({
    storageKey: "v2-depo",
    allKeys,
    lockedKeys: LOCKED_COLUMN_KEYS,
  });
  const { order: columnOrder, visibleKeys } = columnPreferences;

  const columnOptions = useMemo(
    () =>
      allColumns.map((column) => ({
        key: column.key,
        label:
          typeof column.header === "string" ? column.header : column.key,
        locked: LOCKED_COLUMNS.has(column.key),
      })),
    [allColumns],
  );

  const columns = useMemo(() => {
    const visible = new Set(visibleKeys);
    // Order is not applied here: `Table` receives `columnOrder` and renders in
    // that order, so one source of truth sets both visibility and position.
    return allColumns.filter((column) => visible.has(column.key));
  }, [allColumns, visibleKeys]);

  const handleSortChange = useCallback(
    (next: SortState | null) => {
      // Cycle end (third click) clears the sort server-side, which falls back
      // to `CityName`; page resets either way because the order changed.
      updateParams({
        sort: next?.key ?? "",
        dir: next?.direction ?? "asc",
        page: 1,
      });
    },
    [updateParams],
  );

  const options = optionsQuery.data;
  const activeFilters = depoActiveFilterCount(params);

  const handleFilterChange = useCallback(
    (patch: Partial<DepoUrlState>) => updateParams(patch),
    [updateParams],
  );

  const initialLoading = tableQuery.isFetching && !tableQuery.data;

  return (
    <div dir="rtl" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <DepoToolbar
        state={params}
        cities={options?.cities ?? []}
        services={options?.services ?? []}
        billTypes={options?.billTypes ?? []}
        caseTypes={options?.caseTypes ?? []}
        optionsLoading={optionsQuery.isFetching}
        activeFilters={activeFilters}
        total={total}
        onFilterChange={handleFilterChange}
        onReset={resetParams}
      />

      {/* The table is the primary work surface: it gets the whole remaining
          height and scrolls internally, with the cards scroll-adjacent below.
          In multi-day modes a calendar rail sits beside it, so the range the
          table collapses into one row can still be read day by day. */}
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 pb-1 pt-1">
        <div className="flex min-h-0 flex-1 gap-2 overflow-hidden">
          {showCoverage ? (
            <aside className="hidden w-[268px] shrink-0 overflow-hidden rounded-xl border border-border-color/10 bg-fourth lg:flex lg:flex-col">
              <DepoCalendarRail
                rows={dailyQuery.data?.rows}
                services={options?.services ?? []}
                dates={params.dates}
                period={params.period}
                loading={dailyQuery.isFetching && !dailyQuery.data}
                onPickDay={handlePickDay}
              />
            </aside>
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <p className="text-[11px] text-primary/45">
                هر تغییر فیلتر در پایگاه داده محاسبه می‌شود؛ فقط یک صفحه از
                ردیف‌ها در مرورگر نگه داشته می‌شود.
                {showCoverage ? (
                  <>
                    {" "}
                    ستون «روزهای داده» نشان می‌دهد هر فعالیت در کدام روزهای بازه
                    داده داشته است؛ با کلیک روی یک روز، همان روز به‌صورت روزانه
                    نمایش داده می‌شود.
                  </>
                ) : null}
              </p>
              <ColumnsPopover
                columns={columnOptions}
                order={columnOrder}
                visibleKeys={visibleKeys}
                onChange={columnPreferences.setColumnState}
                onReset={columnPreferences.reset}
              />
            </div>

            <div className="min-h-0 flex-1">
              <Table<DepoTableRow>
                data={rows}
                columns={columns}
                columnOrder={columnOrder}
                getRowId={depoRowId}
                sort={sorting}
                onSortChange={handleSortChange}
                // The server owns the ORDER BY; re-sorting one page here would
                // silently disagree with the next page.
                manualSorting
                resizable
                minColumnWidth={72}
                // Reordering lives in the column preferences, so a header drag
                // (or the popover) writes the same order and paging keeps it:
                // the keys are stable, the order is persisted per browser. The
                // drop index is measured against each header's visual midpoint,
                // so it follows RTL column order.
                reorderable
                onColumnOrderChange={columnPreferences.setVisibleKeys}
                rowHeight={38}
                overscan={12}
                loading={initialLoading}
                skeletonRows={Math.min(params.pageSize, 12)}
                emptyState="داده‌ای برای این بازه یافت نشد"
                labels={{
                  resizeColumn: "تغییر عرض ستون {column}",
                  reorderColumn: "جابه‌جایی ستون {column}",
                  empty: "داده‌ای برای این بازه یافت نشد",
                }}
                // The wrapper paints the frame; the table fills it so the
                // header's sticky offset stays pinned to the scroll container.
                className="h-full rounded-xl"
              />
            </div>

            <DepoPagination
              className="shrink-0"
              page={params.page}
              pageSize={params.pageSize}
              total={total}
              loading={tableQuery.isFetching}
              onPageChange={(page) => updateParams({ page })}
              onPageSizeChange={(pageSize) =>
                updateParams({ pageSize, page: 1 })
              }
            />
          </div>
        </div>
      </div>

      {tableQuery.isError ? (
        <p className="border-t border-border-color/10 px-3 py-2 text-xs text-red-500">
          دریافت داده‌های دپو ناموفق بود.
        </p>
      ) : null}

      {/* Summary cards, under the table. `shrink-0` keeps them fully visible
          while the table above absorbs the remaining height. */}
      <div className="shrink-0 border-t border-border-color/10 bg-third/40 px-3 py-3">
        <DepoCards
          charts={chartsQuery.data}
          estimate={estimateQuery.data}
          loading={chartsQuery.isFetching || estimateQuery.isFetching}
        />
      </div>
    </div>
  );
}
