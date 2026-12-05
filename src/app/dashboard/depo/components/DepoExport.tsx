"use client";

/**
 * Export bar for the depo (branch performance) table.
 *
 * Previously two `<CSVLink>` components with no column choice and CSV only. The
 * dialog itself is shared (`~/features/export-dialog`); this file supplies the
 * depo-specific pieces: the two computed columns the table shows but the raw
 * rows do not carry (`مدت زمان اتمام دپو` and `وضعیت دپو`).
 *
 * `نوع پرونده` is off by default: it is empty for most rows in the current data
 * and crowds out the measures people actually export.
 */
import { useMemo } from "react";

import { ExportActionBar } from "~/features/export-dialog";
import {
  calculateDepoCompleteTime,
  formatJalaliDateFa,
} from "~/utils/date-utils";
import type { CustomColumnDef } from "~/types/table";

interface DepoExportProps {
  columns: CustomColumnDef<any, string | number>[];
  data: any[];
  isLoading: boolean;
  flatRows?: any[];
  /**
   * Monthly only: the day the snapshot numbers came from, and whether it fell
   * back to another month. Exported `Start_Date` is replaced with that real date
   * so a downloaded sheet never claims a month the source has no data for.
   */
  snapshotDate?: string | null;
  snapshotIsFallback?: boolean;
}

const DEFAULT_EXCLUDED_KEYS = ["CaseType"];

function withDepoDerivedColumns(
  row: any,
  snapshotDate?: string | null,
  snapshotIsFallback?: boolean,
) {
  const depo: number = calculateDepoCompleteTime(row);

  let depoStatus = "دپو در حال کاهش است";
  if (depo < 0) depoStatus = "دپو در حال افزایش است";
  else if (depo === 0) depoStatus = "دپو صفر است";

  const startDate =
    snapshotIsFallback && snapshotDate
      ? `${formatJalaliDateFa(snapshotDate)} (به‌جای ${row.Start_Date} بدون داده)`
      : row.Start_Date;
  return {
    ...row,
    Start_Date: startDate,
    MyDepoCompletionTime: depo.toFixed(2),
    DepoStatus: depoStatus,
  };
}

export function DepoExport({
  columns,
  data,
  isLoading,
  flatRows = [],
  snapshotDate,
  snapshotIsFallback,
}: DepoExportProps) {
  const rows = useMemo(
    () => ({ complete: data ?? [], filtered: flatRows }),
    [data, flatRows],
  );

  const mapRow = useMemo(
    () => (row: any) =>
      withDepoDerivedColumns(row, snapshotDate, snapshotIsFallback),
    [snapshotDate, snapshotIsFallback],
  );

  if (isLoading || !data?.length) return null;

  return (
    <ExportActionBar
      columns={columns}
      rows={rows}
      fileBaseName="جزئیات عملکرد شعب"
      sheetName="عملکرد شعب"
      defaultExcludedKeys={DEFAULT_EXCLUDED_KEYS}
      mapRow={mapRow}
    />
  );
}
