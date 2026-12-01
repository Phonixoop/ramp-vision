"use client";

/**
 * Export bar for the personnel-performance table.
 *
 * The dialog, the column picker and the xlsx/CSV writers all live in
 * `~/features/export-dialog`; this file only supplies the page's data sets and
 * the two things that are specific to this table:
 *
 * 1. `Start_Date` is a raw Jalali date in the rows but should read as
 *    `آبان`/`هفته ۲ آبان`/a plain date depending on the selected period.
 * 2. `نوع سمت` and `تاریخ گزارش پرسنل` are off by default — the first repeats
 *    the full role text that `سمت` already carries, the second is one roster
 *    snapshot date, constant across the whole download.
 */
import { useCallback, useMemo } from "react";

import { ExportActionBar } from "~/features/export-dialog";
import {
  getMonthNamesFromJOINED_date_strings,
  normalizeNationalCode,
} from "~/utils/personnel-performance";
import type { CustomColumnDef } from "~/types/table";

interface PersonnelPerformanceExportProps {
  flatRows: any[];
  columns: CustomColumnDef<any, any>[];
  personnelPerformance: any;
  filters: any;
  toggleDistinctData: "Distincted" | "Pure";
  distincedData: any[];
}

const DEFAULT_EXCLUDED_KEYS = ["RoleType", "DateInfo"];

export function PersonnelPerformanceExport({
  flatRows,
  columns,
  personnelPerformance,
  filters,
  toggleDistinctData,
  distincedData,
}: PersonnelPerformanceExportProps) {
  const periodType = personnelPerformance?.periodType as string | undefined;
  const startDates = filters?.filter?.Start_Date as string[] | undefined;

  const mapRow = useCallback(
    (row: any) => {
      const formatStartDate = () => {
        if (periodType === "هفتگی") {
          if (!Array.isArray(startDates)) return "";
          return getMonthNamesFromJOINED_date_strings(
            startDates.join(","),
            periodType,
          );
        }

        if (periodType === "ماهانه") {
          const startDate = row?.Start_Date;
          if (!startDate) return "";
          return getMonthNamesFromJOINED_date_strings(startDate, periodType);
        }

        if (periodType === "روزانه") {
          if (!Array.isArray(startDates)) return "";
          return startDates.join(",");
        }

        return "";
      };

      return {
        ...row,
        NationalCode: normalizeNationalCode(row.NationalCode),
        Start_Date: formatStartDate(),
      };
    },
    [periodType, startDates],
  );

  const rows = useMemo(
    () => ({
      complete:
        toggleDistinctData === "Distincted"
          ? (distincedData ?? [])
          : (personnelPerformance?.result ?? []),
      filtered: flatRows ?? [],
    }),
    [toggleDistinctData, distincedData, personnelPerformance, flatRows],
  );

  if (!personnelPerformance?.result?.length) return null;
  if (!personnelPerformance?.periodType || !filters?.filter) return null;

  return (
    <ExportActionBar
      columns={columns}
      rows={rows}
      fileBaseName="جزئیات عملکرد پرسنل"
      sheetName="عملکرد پرسنل"
      defaultExcludedKeys={DEFAULT_EXCLUDED_KEYS}
      mapRow={mapRow}
    />
  );
}
