/**
 * The two data surfaces of `/dashboard/sync-users`, rendered through skullet.
 *
 * Skullet measures real markup instead of guessing boxes: while a query is in
 * flight it renders the *same* component tree from `sync-users-samples.ts`,
 * hides it, and paints a bar over every measured line of text and block over
 * every badge and chart. That keeps each bone exactly where the row it belongs
 * to will land, and it means the loading and loaded states can never drift
 * apart: both come from this file.
 *
 * Both sections are also reused by the Suspense fallback in `page.tsx`, so the
 * first paint after navigation is already shaped like the finished sheet.
 */
"use client";

import { useMemo } from "react";
import { smart, type RevealSpec } from "skullet";
import { Skeleton, SkeletonBox, SkulletProvider } from "skullet/react";

import { Table } from "~/components/motion/table";
import type { SortState, TableColumn } from "~/components/motion/table";
import type {
  PresenceTrendPoint,
  SyncUsersListResponse,
} from "~/server/sync-users/service";
import type { SyncUserListRow } from "~/server/sync-users/types";
import { buildSyncUserColumns, DEFAULT_HIDDEN_COLUMNS } from "./columns";
import { SyncUsersCharts, SyncUsersKpis } from "./components/sync-users-charts";
import { SyncUsersPagination } from "./components/sync-users-pagination";
import {
  EMPTY_SYNC_USERS_RESPONSE,
  SAMPLE_SYNC_USERS_CHARTS,
  SAMPLE_SYNC_USERS_RESPONSE,
} from "./sync-users-samples";

/** Matches the live table; the ghost renders at the same row rhythm. */
const ROW_HEIGHT = 38;

/**
 * Viewport height handed to the *first* virtualizer pass only, so a grid
 * rendered without a live layout (server render, or the detached subtree
 * skullet measures) still draws its rows. The real page is a flex child, so
 * its actual height comes from CSS — this number never pins anything.
 */
const ESTIMATED_VIEWPORT_HEIGHT = 640;

const TABLE_LABELS = {
  resizeColumn: "تغییر عرض ستون {column}",
  reorderColumn: "جابه‌جایی ستون {column}",
  empty: "داده‌ای برای این فیلتر یافت نشد",
};

/**
 * How content replaces its skeleton: skullet's `smart` timing, with a blur on
 * the way in.
 *
 * `enter` is where each arriving piece starts from, layered on top of the
 * opacity fade. Spreading `smart` keeps its decisions — no skeleton at all for
 * a load under 150ms, a quick crossfade on refetch, small content in one piece,
 * rows and cards in sequence — and only adds the filter. `filter` is one of the
 * properties skullet accepts in `enter` because it never changes layout, and
 * the whole reveal is skipped under `prefers-reduced-motion`.
 */
const REVEAL: RevealSpec = {
  ...smart,
  enter: { filter: "blur(6px)" },
};

export function SyncUsersTableSection({
  data,
  isError,
  columns,
  columnOrder,
  onColumnOrderChange,
  sort,
  onSortChange,
}: {
  data: SyncUsersListResponse | undefined;
  isError: boolean;
  columns: TableColumn<SyncUserListRow>[];
  /** Full column order from the column panel; hidden keys are skipped. */
  columnOrder?: string[];
  onColumnOrderChange?: (keys: string[]) => void;
  sort: SortState | null;
  onSortChange: (next: SortState | null) => void;
}) {
  // A failed read has nothing left to wait for: hand the table an empty
  // response so it paints its own empty state instead of an endless skeleton.
  const skeletonData = isError ? EMPTY_SYNC_USERS_RESPONSE : data ?? null;

  return (
    <SkulletProvider reveal={REVEAL}>
      <div className="min-h-0 flex-1">
        <Skeleton
          // The sheet gives this box a definite height, so `skullet-fill` lets
          // the measured ghost stretch to it through plain CSS — the skeleton
          // then has exactly the grid's viewport on the server render too, with
          // no measurement pass or layout shift on the way in.
          // `overflow-hidden` clips the rows the virtualizer laid out past the
          // viewport (skullet's bone layer is `overflow: visible` by default).
          className="skullet-fill h-full overflow-hidden"
          data={skeletonData}
          id="sync-users-table"
          label="در حال خواندن فهرست کاربران"
          sample={SAMPLE_SYNC_USERS_RESPONSE}
        >
          {(response) => (
            <Table<SyncUserListRow>
              className="h-full rounded-xl"
              columns={columns}
              columnOrder={columnOrder}
              // The ghost scrolls inside the same flex viewport as the finished
              // grid, so the virtualizer renders the rows that will be visible.
              data={response.rows}
              emptyState={
                isError
                  ? "خواندن از دیتابیس‌ها ناموفق بود."
                  : "داده‌ای برای این فیلتر یافت نشد."
              }
              // Widths are a per-browser preference, so they live in
              // localStorage under this key instead of the URL: they survive
              // navigation/reload without making shared links opinionated.
              columnWidthsStorageKey="sync-users"
              // Start every column at the width of its longest visible value
              // (or its header) so nothing arrives truncated. The ghost fits to
              // the sample rows with this same flag, so the skeleton already
              // has the grid's widths and the reveal only ever grows a column.
              fitToContent
              getRowId={(row) => row.id}
              estimateViewportHeight={ESTIMATED_VIEWPORT_HEIGHT}
              labels={TABLE_LABELS}
              manualSorting
              minColumnWidth={64}
              onColumnOrderChange={onColumnOrderChange}
              onSortChange={onSortChange}
              overscan={12}
              reorderable
              resizable
              rowHeight={ROW_HEIGHT}
              sort={sort}
            />
          )}
        </Skeleton>
      </div>
    </SkulletProvider>
  );
}

/** Both queries the KPI strip and the four chart cards read. */
type AnalysisData = {
  list: SyncUsersListResponse;
  trend: PresenceTrendPoint[];
};

/**
 * KPI strip. Keyed on the list response only: the cards exist as soon as the
 * list lands, and the one hint that reads the trend (`thisMonth`) already has a
 * non-trend fallback, so it does not need to hold the whole strip back.
 */
function SyncUsersKpiSection({
  list,
  trend,
  isError,
}: {
  list: SyncUsersListResponse | undefined;
  trend: PresenceTrendPoint[] | undefined;
  isError: boolean;
}) {
  // A failed read would leave skullet waiting on `null` forever. Render the
  // strip directly instead: the cards show their «—» values above the page's
  // error line, rather than a skeleton that never resolves.
  if (isError) return <SyncUsersKpis data={undefined} trend={trend} />;

  return (
    <Skeleton
      data={list ?? null}
      id="sync-users-kpis"
      label="در حال خواندن خلاصه"
      sample={SAMPLE_SYNC_USERS_RESPONSE}
    >
      {(response) => (
        <SyncUsersKpis
          data={response}
          // While the list is in but the trend is not, the ghost must draw the
          // same fallback arrangement the real strip will use.
          trend={trend ?? []}
        />
      )}
    </Skeleton>
  );
}

/**
 * The four chart cards. Needs both queries because the trend card plots the
 * six-month series; when the trend fails, the cards still render and the trend
 * card falls back to its own empty state.
 */
function SyncUsersChartsSection({
  list,
  trend,
  isError,
  trendError,
}: {
  list: SyncUsersListResponse | undefined;
  trend: PresenceTrendPoint[] | undefined;
  isError: boolean;
  trendError: boolean;
}) {
  const data = useMemo<AnalysisData | null>(() => {
    if (!list) return null;
    if (trend) return { list, trend };
    if (trendError) return { list, trend: [] };
    return null;
  }, [list, trend, trendError]);

  // Same reason as the KPI strip: don't leave a skeleton up after a failure.
  if (isError) return <SyncUsersCharts data={undefined} trend={trend} />;

  return (
    <Skeleton
      data={data}
      id="sync-users-charts"
      label="در حال خواندن نمودارها"
      sample={SAMPLE_SYNC_USERS_CHARTS}
    >
      {(analysis) => (
        <SyncUsersCharts data={analysis.list} trend={analysis.trend} />
      )}
    </Skeleton>
  );
}

/** The analysis band: KPI strip over the chart grid. */
export function SyncUsersAnalysisSection({
  list,
  trend,
  isError,
  trendError,
}: {
  list: SyncUsersListResponse | undefined;
  trend: PresenceTrendPoint[] | undefined;
  isError: boolean;
  trendError: boolean;
}) {
  return (
    <SkulletProvider reveal={REVEAL}>
      <div className="flex flex-col gap-2">
        <SyncUsersKpiSection isError={isError} list={list} trend={trend} />
        <SyncUsersChartsSection
          isError={isError}
          list={list}
          trend={trend}
          trendError={trendError}
        />
      </div>
    </SkulletProvider>
  );
}

const FALLBACK_COLUMNS = buildSyncUserColumns().filter(
  (column) => !DEFAULT_HIDDEN_COLUMNS.includes(column.key),
);

const ignoreSortChange = () => undefined;

/**
 * Full-sheet fallback for the `useSearchParams` Suspense boundary: the same
 * measured skeleton the live sections show while their queries are in flight.
 */
export function SyncUsersPageSkeleton() {
  return (
    <div dir="rtl" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex h-[49px] shrink-0 items-center gap-2 border-b border-border-color/10 bg-fourth px-3 py-2">
        <SkeletonBox height={14} radius={4} width={90} />
        <SkeletonBox height={32} radius={6} width={210} />
        <SkeletonBox height={32} radius={6} width={180} />
        <span className="ms-auto flex items-center gap-2">
          <SkeletonBox height={12} radius={4} width={130} />
          <SkeletonBox height={28} radius={6} width={78} />
          <SkeletonBox height={28} radius={6} width={58} />
          <SkeletonBox height={28} radius={6} width={88} />
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex h-full shrink-0 flex-col gap-1 px-3 pb-2 pt-2">
          <div className="flex shrink-0 items-center justify-between gap-2 py-0.5">
            <SkeletonBox height={10} radius={4} width="42%" />
            <SkeletonBox height={24} radius={6} width={90} />
          </div>

          <SyncUsersTableSection
            columns={FALLBACK_COLUMNS}
            data={undefined}
            isError={false}
            onSortChange={ignoreSortChange}
            sort={null}
          />

          <div className="flex shrink-0 items-center justify-between px-1 py-2">
            <SkeletonBox height={12} radius={4} width={110} />
            <SkeletonBox height={24} radius={6} width={260} />
          </div>
        </div>

        <div className="shrink-0 border-t border-border-color/10 bg-third/40 px-3 py-3">
          <SyncUsersAnalysisSection
            isError={false}
            list={undefined}
            trend={undefined}
            trendError={false}
          />
        </div>
      </div>
    </div>
  );
}
