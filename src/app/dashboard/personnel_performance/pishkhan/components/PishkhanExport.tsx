"use client";

/**
 * Export bar for the pishkhan personnel table.
 *
 * Same shape as the main personnel-performance table: `Start_Date` has to be
 * rendered as a period label rather than the stored Jalali date, and the two
 * metadata columns are excluded by default. The dialog and the writers live in
 * `~/features/export-dialog`.
 */
import { useCallback, useMemo } from "react";

import { ExportActionBar } from "~/features/export-dialog";
import { getMonthNamesFromJOINED_date_strings } from "~/utils/personnel-performance";
import type { CustomColumnDef } from "~/types/table";

interface PishkhanExportProps {
  columns: CustomColumnDef<any, any>[];
  rows: { complete: any[]; filtered?: any[] };
  periodType?: string;
  startDates?: string[];
}

const DEFAULT_EXCLUDED_KEYS = ["RoleType", "DateInfo"];

export function PishkhanExport({
  columns,
  rows,
  periodType,
  startDates,
}: PishkhanExportProps) {
  const mapRow = useCallback(
    (row: any) => {
      let Start_Date = "";

      if (periodType === "هفتگی") {
        Start_Date = getMonthNamesFromJOINED_date_strings(
          startDates?.join(",") || "",
          periodType,
        );
      } else if (periodType === "ماهانه") {
        Start_Date = getMonthNamesFromJOINED_date_strings(row.Start_Date, periodType);
      } else if (periodType === "روزانه") {
        Start_Date = startDates?.join(",") || "";
      }

      return { ...row, Start_Date };
    },
    [periodType, startDates],
  );

  const exportRows = useMemo(
    () => ({ complete: rows.complete ?? [], filtered: rows.filtered }),
    [rows],
  );

  return (
    <ExportActionBar
      columns={columns}
      rows={exportRows}
      fileBaseName="جزئیات عملکرد پرسنل"
      sheetName="عملکرد پرسنل"
      defaultExcludedKeys={DEFAULT_EXCLUDED_KEYS}
      mapRow={mapRow}
    />
  );
}
