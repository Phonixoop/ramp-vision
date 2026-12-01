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
import { calculateDepoCompleteTime } from "~/utils/date-utils";
import type { CustomColumnDef } from "~/types/table";

interface DepoExportProps {
  columns: CustomColumnDef<any, string | number>[];
  data: any[];
  isLoading: boolean;
  flatRows?: any[];
}

const DEFAULT_EXCLUDED_KEYS = ["CaseType"];

function withDepoDerivedColumns(row: any) {
  const depo: number = calculateDepoCompleteTime(row);

  let depoStatus = "دپو در حال کاهش است";
  if (depo < 0) depoStatus = "دپو در حال افزایش است";
  else if (depo === 0) depoStatus = "دپو صفر است";

  return {
    ...row,
    MyDepoCompletionTime: depo.toFixed(2),
    DepoStatus: depoStatus,
  };
}

export function DepoExport({
  columns,
  data,
  isLoading,
  flatRows = [],
}: DepoExportProps) {
  const rows = useMemo(
    () => ({ complete: data ?? [], filtered: flatRows }),
    [data, flatRows],
  );

  if (isLoading || !data?.length) return null;

  return (
    <ExportActionBar
      columns={columns}
      rows={rows}
      fileBaseName="جزئیات عملکرد شعب"
      sheetName="عملکرد شعب"
      defaultExcludedKeys={DEFAULT_EXCLUDED_KEYS}
      mapRow={withDepoDerivedColumns}
    />
  );
}
