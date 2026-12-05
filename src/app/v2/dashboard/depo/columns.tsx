/**
 * Table columns for the v2 depo page.
 *
 * Titles and order match `DepoColumns.tsx` in v1. The two derived columns are
 * computed per row here instead of in the browser over the full set:
 *
 * - `DepoCompletionTime` is `DepoCount / (Capicity - EntryCount)` — the same
 *   function `/charts` uses for the aggregate, applied row-wise.
 * - `DepoStatus` renders the completion ratio against the v1 semantics.
 *
 * Only the columns in `DEPO_SORTABLE` (`src/server/ramp-performance/depo.ts`)
 * are marked `sortable`: the server rejects anything else, so a clickable
 * `MyDepoCompletionTime` / `DepoStatus` header would silently do nothing.
 */
"use client";

import { cn } from "~/lib/utils";
import type { TableColumn } from "~/components/motion/table";
import type { DepoTableRow } from "~/server/ramp-performance/params";
import { formatJalaliDateFa, MONTH_NAMES_FA, toPersianDigits } from "~/utils/date-utils";
import {
  DepoCoverageCalendar,
  coverageKey,
  type ServiceDailyIndex,
} from "./components/depo-coverage";

const num = new Intl.NumberFormat("fa-IR");

/**
 * `calculateDepoCompleteTime` from `~/utils/date-utils`, reproduced for a row.
 *
 * The *sign* carries meaning in v1's status column: a negative ratio means depo
 * is growing faster than it is being worked off, zero means no depo, positive
 * means it is shrinking. Do not clamp it to zero.
 */
export function depoCompleteTime(row: DepoTableRow): number {
  if (row.DepoCount === 0) return 0;
  const remaining = row.Capicity - row.EntryCount;
  if (remaining === 0) return row.DepoCount;
  return row.DepoCount / remaining;
}

/** v1's three-way status, with the same wording and colours. */
function statusLabel(value: number): { label: string; tone: string } {
  if (value < 0) return { label: "دپو در حال افزایش است", tone: "text-red-400" };
  if (value === 0) return { label: "دپو صفر است", tone: "text-amber-400" };
  return { label: "دپو در حال کاهش است", tone: "text-emerald-400" };
}

/**
 * `بازه گزارش` — the actual date a row's numbers belong to.
 *
 * Every row carries `Start_Date` as a concrete day (`getDepoTable` sets it to
 * the snapshot day in monthly mode), so this column never invents a label: it
 * shows the real day and, for a month/week selection, says which month that day
 * belongs to. That is what prevents a monthly view from reading as "this month
 * has data" when the snapshot actually came from the last loaded day.
 */
function ReportPeriodCell({
  date,
  period,
}: {
  date: string | null | undefined;
  period: "روزانه" | "هفتگی" | "ماهانه";
}) {
  if (!date) return <span className="text-primary/30">—</span>;

  const formatted = formatJalaliDateFa(date);
  if (period === "روزانه") {
    return <span className="tabular-nums text-primary/80">{formatted}</span>;
  }

  const [year, month] = date.split("/");
  const monthName = MONTH_NAMES_FA[Number(month) - 1];
  const monthLabel =
    monthName && year ? `${monthName} ${toPersianDigits(year)}` : null;

  return (
    <span className="flex flex-col items-start leading-4">
      <span className="tabular-nums text-primary/80">{formatted}</span>
      {monthLabel ? (
        <span className="text-[10px] text-primary/40">
          {period === "هفتگی" ? "هفته در " : "ماه "}
          {monthLabel}
        </span>
      ) : null}
    </span>
  );
}

/** Columns whose header may be clicked; the rest render as plain headers. */
export type DepoColumnKey =
  | "rowNumber"
  | "CityName"
  | "ServiceName"
  | "ServiceDays"
  | "BillType"
  | "CaseType"
  | "ReportPeriod"
  | "DepoCount"
  | "EntryCount"
  | "Capicity"
  | "MyDepoCompletionTime"
  | "DepoStatus";

export type DepoColumn = TableColumn<DepoTableRow> & { key: DepoColumnKey };

export type BuildDepoColumnsOptions = {
  /** Rows already shown on earlier pages; keeps row numbers absolute. */
  pageOffset?: number;
  /**
   * Daily coverage per service, when the range spans multiple days.
   *
   * `null`/`undefined` in daily mode hides the column: one row already *is* one
   * day, so a calendar over it would always show a single filled cell.
   */
  coverage?: Map<string, ServiceDailyIndex> | null;
  /** Called when a calendar day is picked; drills the page into that day. */
  onPickDay?: (dateString: string) => void;
  /** Daily rows still in flight, so cells can pulse instead of reading "—". */
  coverageLoading?: boolean;
  /**
   * Selected period. A monthly row aggregates a whole month but its
   * `Start_Date` is the *anchor day* the snapshot came from, so the report
   * column shows both and never claims a bare month name.
   */
  period?: "روزانه" | "هفتگی" | "ماهانه";
};

export function buildDepoColumns({
  pageOffset = 0,
  coverage,
  onPickDay,
  coverageLoading = false,
  period = "روزانه",
}: BuildDepoColumnsOptions = {}): DepoColumn[] {
  const number = (value: number) => (
    <span className="tabular-nums">{num.format(value)}</span>
  );

  return [
    {
      key: "rowNumber",
      header: "ردیف",
      width: "64px",
      align: "center",
      // Page-absolute: page 2 of 50 starts at 51. `index` is the row's position
      // within this page, so the number survives reordering and sorting.
      cell: (_row, index) => (
        <span className="tabular-nums text-primary/45">
          {num.format(pageOffset + index + 1)}
        </span>
      ),
    },
    {
      key: "CityName",
      header: "استان",
      width: "130px",
      sortable: true,
    },
    {
      key: "ServiceName",
      header: "نوع فعالیت",
      width: "200px",
      sortable: true,
    },
    // Only meaningful when the range spans several days (weekly/monthly): the
    // table collapses the range into one row, so this is the only place that
    // says *when* the service actually appeared.
    ...(coverage
      ? ([
          {
            key: "ServiceDays",
            header: "روزهای داده",
            width: "124px",
            align: "center",
            // Not sortable: the server sorts on the aggregated row columns and
            // would reject this key. Sorting by coverage is a client concern
            // over data the page does not hold in full.
            cell: (row: DepoTableRow) => (
              <DepoCoverageCalendar
                serviceName={row.ServiceName}
                entry={coverage.get(
                  coverageKey(
                    row.CityName,
                    row.ServiceName,
                    row.BillType,
                    row.CaseType,
                  ),
                )}
                loading={coverageLoading}
                onPickDay={(dateString) => onPickDay?.(dateString)}
              />
            ),
          } satisfies DepoColumn,
        ] as DepoColumn[])
      : []),
    {
      key: "BillType",
      header: "نوع صورت‌حساب",
      width: "160px",
      sortable: true,
    },
    {
      key: "CaseType",
      header: "نوع پرونده",
      width: "160px",
      sortable: true,
    },
    {
      key: "ReportPeriod",
      header: "بازه گزارش",
      width: "140px",
      // The server sorts on aggregated row columns only; this key is derived.
      cell: (row) => (
        <ReportPeriodCell date={row.Start_Date} period={period} />
      ),
    },
    {
      key: "DepoCount",
      header: "تعداد دپو",
      width: "110px",
      align: "center",
      sortable: true,
      cell: (row) => number(row.DepoCount),
    },
    {
      key: "EntryCount",
      header: "تعداد ورودی",
      width: "110px",
      align: "center",
      sortable: true,
      cell: (row) => number(row.EntryCount),
    },
    {
      key: "Capicity",
      header: "تعداد رسیدگی شده",
      width: "120px",
      align: "center",
      sortable: true,
      cell: (row) => number(row.Capicity),
    },
    {
      key: "MyDepoCompletionTime",
      header: "مدت زمان اتمام دپو",
      width: "140px",
      align: "center",
      cell: (row) => {
        const value = depoCompleteTime(row);
        return (
          <span className="tabular-nums">
            {Number.isFinite(value) ? value.toFixed(2) : "—"}
          </span>
        );
      },
    },
    {
      key: "DepoStatus",
      header: "وضعیت دپو",
      width: "150px",
      cell: (row) => {
        const { label, tone } = statusLabel(depoCompleteTime(row));
        return <span className={cn("text-xs font-medium", tone)}>{label}</span>;
      },
    },
  ];
}
