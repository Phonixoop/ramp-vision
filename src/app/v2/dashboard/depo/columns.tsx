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
import { toDepoRowCityLabel } from "~/utils/depo-cities";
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
 * `بازه گزارش` — the period a row's entry/capacity numbers belong to.
 *
 * A row's `Start_Date` is the day the depo *stock* was read from, not the
 * selected period: for a closed month the anchor lands on the 1st/2nd of the
 * next month. Labelling the row with that day made an آبان filter read as
 * «۱ آذر ۱۴۰۵» even though entries and capacity were summed over آبان. The
 * label therefore comes from the selection, and the snapshot day is shown as a
 * second line only when it falls outside that selection.
 */
function monthLabel(date: string): string | null {
  const [year, month] = date.split("/");
  const name = MONTH_NAMES_FA[Number(month) - 1];
  if (!year || !name) return null;
  return `${name} ${toPersianDigits(year)}`;
}

/** The selected period as text, or `null` when the URL has no usable dates. */
function reportPeriodLabel(
  period: "روزانه" | "هفتگی" | "ماهانه",
  dates: string[],
): string | null {
  const clean = dates.filter((date) => /^\d{4}\/\d{2}\/\d{2}$/.test(date));
  if (!clean.length) return null;

  if (period === "ماهانه") {
    const months = [...new Set(clean.map((date) => date.slice(0, 7)))].sort();
    const first = months[0]!;
    const last = months[months.length - 1]!;
    if (months.length === 1) return monthLabel(`${first}/01`);

    const firstLabel = monthLabel(`${first}/01`);
    const lastLabel = monthLabel(`${last}/01`);
    if (!firstLabel || !lastLabel) return null;

    // Same year: name it once («مهر تا آبان ۱۴۰۵») instead of twice.
    if (first.slice(0, 4) === last.slice(0, 4)) {
      const firstName = MONTH_NAMES_FA[Number(first.slice(5, 7)) - 1];
      if (firstName) return `${firstName} تا ${lastLabel}`;
    }
    return `${firstLabel} تا ${lastLabel}`;
  }

  const sorted = [...new Set(clean)].sort();
  if (sorted.length === 1) return formatJalaliDateFa(sorted[0]);
  return `${formatJalaliDateFa(sorted[0])} تا ${formatJalaliDateFa(sorted[sorted.length - 1])}`;
}

/** Whether `date` sits inside what the selected period covers. */
function isDateInPeriod(
  date: string,
  period: "روزانه" | "هفتگی" | "ماهانه",
  dates: string[],
): boolean {
  const clean = dates.filter((value) => /^\d{4}\/\d{2}\/\d{2}$/.test(value));
  if (!clean.length) return false;

  // Monthly groups by `YYYY/MM`; daily/weekly are inclusive day ranges.
  if (period === "ماهانه") {
    return clean.some((value) => value.slice(0, 7) === date.slice(0, 7));
  }

  const sorted = [...clean].sort();
  return date >= sorted[0]! && date <= sorted[sorted.length - 1]!;
}

function ReportPeriodCell({
  label,
  snapshotDate,
}: {
  label: string;
  /** Depo stock day, when it lies outside the selected period. */
  snapshotDate: string | null;
}) {
  const snapshotLabel = snapshotDate ? formatJalaliDateFa(snapshotDate) : null;

  return (
    <span
      className="flex flex-col items-start leading-4"
      title={
        snapshotLabel
          ? `ورودی و رسیدگی برای ${label} محاسبه شده‌اند؛ موجودی دپو از روز ${snapshotLabel} است.`
          : undefined
      }
    >
      <span className="tabular-nums text-primary/80">{label}</span>
      {snapshotLabel ? (
        <span className="text-[10px] text-primary/40">
          موجودی دپو: {snapshotLabel}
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
   * Selected period. A monthly row aggregates a whole month; the report column
   * labels it with the selection, never with the depo snapshot day.
   */
  period?: "روزانه" | "هفتگی" | "ماهانه";
  /** Dates currently selected in the toolbar (`YYYY/MM/DD`, Jalali). */
  dates?: string[];
  /**
   * `/depo/table`'s `depoDate` — the day the per-row depo stock was read from.
   * Shown under the report label when it falls outside the selection.
   */
  snapshotDate?: string | null;
};

export function buildDepoColumns({
  pageOffset = 0,
  coverage,
  onPickDay,
  coverageLoading = false,
  period = "روزانه",
  dates = [],
  snapshotDate = null,
}: BuildDepoColumnsOptions = {}): DepoColumn[] {
  const number = (value: number) => (
    <span className="tabular-nums">{num.format(value)}</span>
  );

  // Computed once: every row shares the same selected period, and the same depo
  // snapshot day. Rows falling back to their own `Start_Date` only happens when
  // the URL carries no valid dates (e.g. a hand-written link).
  const periodLabel = reportPeriodLabel(period, dates);
  const stockOutsideSelection =
    snapshotDate && !isDateInPeriod(snapshotDate, period, dates)
      ? snapshotDate
      : null;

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
      cell: (row) => (
        <span>{toDepoRowCityLabel(row.CityName)}</span>
      ),
      measureText: (row) => toDepoRowCityLabel(row.CityName),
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
      cell: (row) => {
        const label = periodLabel ?? formatJalaliDateFa(row.Start_Date);
        if (!label) return <span className="text-primary/30">—</span>;
        return (
          <ReportPeriodCell label={label} snapshotDate={stockOutsideSelection} />
        );
      },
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
