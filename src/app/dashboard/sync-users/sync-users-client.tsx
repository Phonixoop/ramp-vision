/**
 * The v2 users-sync page.
 *
 * A READ-ONLY view of the merge the desktop app builds with
 * `FileScarpper → FormAddUsers → از دیتابیس`:
 *
 *   HRS personnel (AutoNetNNP + PresenceDB)
 * + Contract personnel (PERFORMANCE_CONTRACT, one upload batch)
 * = one combined list, HRS winning on national-code collisions.
 *
 * Nothing on this screen writes. There is no insert, update, delete, no saved
 * snapshot table, and the cache is in-process only — the page states plainly
 * that it is a live snapshot, not stored data.
 *
 * Paging, sorting and filtering all happen server-side over the full merged
 * set, so the KPI cards and charts describe every matching row while the grid
 * only ever holds one page.
 */
"use client";

import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import * as XLSX from "xlsx";
import { toast } from "sonner";

import { useUrlParams } from "~/hooks/use-url-params";
import type { SortState } from "~/components/motion/table";
import { ColumnsPopover } from "~/components/motion/columns-popover";
import { useColumnPreferences } from "~/components/motion/use-column-preferences";
import { api } from "~/trpc/react";
import { cn } from "~/lib/utils";
import { buildSyncUserColumns, DEFAULT_HIDDEN_COLUMNS } from "./columns";
import { SyncUsersToolbar } from "./components/sync-users-toolbar";
import { SyncUsersPagination } from "./components/sync-users-pagination";
import {
  SyncUsersAnalysisSection,
  SyncUsersTableSection,
} from "./sync-users-sections";
import {
  resolveSyncUsersUrlState,
  syncUsersActiveFilterCount,
  toSyncUsersQuery,
  type SyncUsersSearchParams,
  type SyncUsersUrlState,
} from "./sync-users-state";

/** Columns that must stay visible: row identity and source. */
const LOCKED_COLUMN_KEYS = ["source", "nameFamily"];
const LOCKED_COLUMNS = new Set<string>(LOCKED_COLUMN_KEYS);

const EXCEL_HEADERS: Record<string, string> = {
  source: "منبع",
  nameFamily: "نام و نام خانوادگی",
  nationalCode: "کد ملی",
  personnelCode: "کد پرسنلی",
  role: "سمت",
  cityName: "استان",
  projectType: "نوع پروژه",
  contractType: "نوع قرارداد",
  contractUploadDate: "تاریخ آپلود قرارداد",
  overTimeHour: "اضافه‌کار",
  chargedPresence: "حضور موظف",
  totalPresence: "کل حضور",
  totalLeave: "جمع مرخصی",
  phoneNumber: "تلفن",
};

function mountSearchParams(
  searchParams: URLSearchParams,
): SyncUsersSearchParams {
  const search: SyncUsersSearchParams = {};
  for (const [key, value] of searchParams.entries()) {
    (search as Record<string, string>)[key] = value;
  }
  return search;
}

/** `useSearchParams` is client-only, so the mount wrapper lives here. */
export function SyncUsersMount() {
  const searchParams = useSearchParams();
  return <SyncUsersClient searchParams={mountSearchParams(searchParams)} />;
}

export function SyncUsersClient({
  searchParams,
}: {
  searchParams: SyncUsersSearchParams;
}) {
  const { params, updateParams, resetParams } = useUrlParams<SyncUsersUrlState>(
    resolveSyncUsersUrlState(searchParams),
    { replace: true },
  );

  const query = useMemo(() => toSyncUsersQuery(params), [params]);
  const listQuery = api.syncUsers.list.useQuery(query);
  const optionsQuery = api.syncUsers.filterOptions.useQuery({
    jalaliYear: params.year,
    jalaliMonth: params.month,
  });
  const trendQuery = api.syncUsers.presenceTrend.useQuery({
    jalaliYear: params.year,
    jalaliMonth: params.month,
    months: 6,
  });
  const utils = api.useUtils();
  const refreshMutation = api.syncUsers.refresh.useMutation({
    onSuccess: async () => {
      await Promise.all([
        utils.syncUsers.list.invalidate(),
        utils.syncUsers.filterOptions.invalidate(),
        utils.syncUsers.presenceTrend.invalidate(),
      ]);
      toast.success("همگام‌سازی دوباره انجام شد");
    },
    onError: (error) => toast.error(error.message || "همگام‌سازی ناموفق بود"),
  });

  const total = listQuery.data?.total ?? 0;
  const options = optionsQuery.data;

  const allColumns = useMemo(() => buildSyncUserColumns(), []);

  /**
   * Column visibility + order, persisted per browser. Hiding a column is not a
   * filter, so none of it goes into the URL and shared links stay meaningful.
   * `DEFAULT_HIDDEN_COLUMNS` is the first-visit default; "restore default"
   * returns to it.
   */
  const allKeys = useMemo(
    () => allColumns.map((column) => column.key),
    [allColumns],
  );
  const columnPreferences = useColumnPreferences({
    storageKey: "sync-users",
    allKeys,
    lockedKeys: LOCKED_COLUMN_KEYS,
    defaultHidden: DEFAULT_HIDDEN_COLUMNS,
  });
  const { order: columnOrder, visibleKeys } = columnPreferences;

  const columns = useMemo(() => {
    const visible = new Set(visibleKeys);
    // Order comes from the table (`columnOrder`), so this only filters.
    return allColumns.filter((column) => visible.has(column.key));
  }, [allColumns, visibleKeys]);

  /**
   * Visible keys in the user's arrangement, for copy/export: a spreadsheet the
   * user downloads should have the columns in the order they see them, not in
   * definition order.
   */
  const orderedVisibleKeys = useMemo(() => {
    const byKey = new Map(columns.map((column) => [column.key, column]));
    return columnOrder
      .filter((key) => byKey.has(key))
      .concat(
        columns
          .map((column) => column.key)
          .filter((key) => !columnOrder.includes(key)),
      );
  }, [columns, columnOrder]);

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

  const sorting: SortState | null = params.sort
    ? { key: params.sort, direction: params.dir }
    : null;

  const handleFilterChange = useCallback(
    (patch: Partial<SyncUsersUrlState>) => updateParams(patch),
    [updateParams],
  );

  const handleSortChange = useCallback(
    (next: SortState | null) => {
      updateParams({
        sort: next?.key ?? "",
        dir: next?.direction ?? "asc",
        page: 1,
      });
    },
    [updateParams],
  );

  const activeFilters = syncUsersActiveFilterCount(params);

  const handleCopy = useCallback(async () => {
    try {
      const exported = await utils.syncUsers.exportRows.fetch(query);
      const visibleKeys = orderedVisibleKeys;
      const header = visibleKeys
        .map((key) => EXCEL_HEADERS[key] ?? key)
        .join("\t");
      const body = exported.rows
        .map((row) =>
          visibleKeys
            .map((key) => String((row as Record<string, unknown>)[key] ?? ""))
            .join("\t"),
        )
        .join("\n");
      await navigator.clipboard.writeText(`${header}\n${body}`);
      toast.success(
        `${exported.rows.length.toLocaleString("fa-IR")} ردیف کپی شد`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "کپی ناموفق بود");
    }
  }, [orderedVisibleKeys, query, utils]);

  const [exporting, setExporting] = useState(false);
  const handleExport = useCallback(async () => {
    setExporting(true);
    try {
      const exported = await utils.syncUsers.exportRows.fetch(query);
      const visibleKeys = orderedVisibleKeys;
      const sheetRows = exported.rows.map((row) => {
        const record: Record<string, string | number> = {};
        for (const key of visibleKeys) {
          record[EXCEL_HEADERS[key] ?? key] = (row as Record<string, unknown>)[
            key
          ] as string | number;
        }
        return record;
      });

      const worksheet = XLSX.utils.json_to_sheet(sheetRows);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "UsersSync");
      XLSX.writeFile(
        workbook,
        `users-sync-${params.year}-${String(params.month).padStart(
          2,
          "0",
        )}.xlsx`,
      );
      toast.success(
        exported.truncated
          ? `${exported.rows.length.toLocaleString(
              "fa-IR",
            )} ردیف (سقف خروجی) ذخیره شد`
          : `${exported.rows.length.toLocaleString("fa-IR")} ردیف ذخیره شد`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "خروجی ناموفق بود");
    } finally {
      setExporting(false);
    }
  }, [orderedVisibleKeys, params.month, params.year, query, utils]);

  const warning = listQuery.data?.warnings?.[0];

  return (
    /*
     * The page itself never scrolls: the sheet is `overflow-hidden` and the only
     * scroll container is the content section below the toolbar. That keeps the
     * filter bar pinned and stops the outer chrome from moving.
     */
    <div dir="rtl" className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <SyncUsersToolbar
        state={params}
        provinces={options?.provinces ?? []}
        roles={options?.roles ?? []}
        projectTypes={options?.projectTypes ?? []}
        uploadDates={options?.availableUploadDates ?? []}
        optionsLoading={optionsQuery.isFetching}
        activeFilters={activeFilters}
        total={total}
        syncedAt={listQuery.data?.syncedAt ?? null}
        warning={warning}
        exporting={exporting}
        onFilterChange={handleFilterChange}
        onReset={resetParams}
        onRefresh={() => refreshMutation.mutate()}
        onCopy={handleCopy}
        onExport={handleExport}
      />

      {/*
       * The single scroll region: it takes the exact remaining height of the
       * sheet (`flex-1 min-h-0` under an `overflow-hidden` root) and scrolls its
       * own content, so the page itself never scrolls.
       */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {/*
         * Table block, exactly one scroll-viewport tall (`h-full`), so the grid
         * is what you see on arrival and the pager lands at the fold.
         *
         * `h-full` rather than `min-h-full`: the virtualized table inside is
         * `h-full` too, and a percentage height only resolves against a definite
         * parent height. With min-height the wrapper stayed auto-sized and the
         * grid grew to all 31 rows (1900px) instead of scrolling.
         * `shrink-0` stops the flex column from re-dividing the space.
         */}
        <div className="flex h-full shrink-0 flex-col gap-1 px-3 pb-2 pt-2">
          <div className="flex shrink-0 items-center justify-between gap-2">
            <p className="text-[11px] text-primary/40">
              نمای زنده از ادغام HRS و قرارداد — هیچ ردیفی ذخیره یا تغییر داده
              نمی‌شود. فیلترها روی کل فهرست سمت سرور اعمال می‌شوند.
            </p>
            <ColumnsPopover
              columns={columnOptions}
              order={columnOrder}
              visibleKeys={visibleKeys}
              onChange={columnPreferences.setColumnState}
              onReset={columnPreferences.reset}
            />
          </div>

          {/*
           * The grid itself lives in `SyncUsersTableSection`: skullet renders
           * this same table from sample rows while the query is in flight, so
           * every skeleton bar lands exactly where the real cell text will be.
           */}
          <SyncUsersTableSection
            columns={columns}
            columnOrder={columnOrder}
            onColumnOrderChange={columnPreferences.setVisibleKeys}
            data={listQuery.data}
            isError={listQuery.isError}
            onSortChange={handleSortChange}
            sort={sorting}
          />

          <SyncUsersPagination
            className="shrink-0"
            page={params.page}
            pageSize={params.pageSize}
            total={total}
            loading={listQuery.isFetching}
            onPageChange={(page) => updateParams({ page })}
            onPageSizeChange={(pageSize) => updateParams({ pageSize, page: 1 })}
          />
        </div>

        {/*
         * KPI cards + charts, below the grid — they scroll with the content
         * section, not the page. No nested scroller here: one scrollbar for the
         * whole content area.
         */}
        <div className="shrink-0 border-t border-border-color/10 bg-third/40 px-3 py-3">
          <SyncUsersAnalysisSection
            isError={listQuery.isError}
            list={listQuery.data}
            trend={trendQuery.data}
            trendError={trendQuery.isError}
          />
        </div>
      </div>

      {listQuery.isError ? (
        <p
          className={cn(
            "shrink-0 border-t border-border-color/10 px-3 py-2 text-xs text-red-500",
          )}
        >
          {listQuery.error.message ||
            "دریافت داده‌های همگام ناموفق بود. اتصال سرورهای HRS و قرارداد را بررسی کنید."}
        </p>
      ) : null}
    </div>
  );
}
