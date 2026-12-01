"use client";
import { useCallback, useMemo, useState } from "react";
import {
  CheckIcon,
  DownloadCloudIcon,
  FileBarChart2,
  FileSpreadsheetIcon,
  FileTextIcon,
} from "lucide-react";
import * as XLSX from "xlsx";
import Modal from "~/ui/modals";
import Button from "~/ui/buttons";
import { cn } from "~/lib/utils";
import {
  getMonthNamesFromJOINED_date_strings,
  normalizeNationalCode,
} from "~/utils/personnel-performance";
import { CustomColumnDef } from "~/types/table";

interface PersonnelPerformanceExportProps {
  flatRows: any[];
  columns: CustomColumnDef<any, any>[];
  personnelPerformance: any;
  filters: any;
  toggleDistinctData: "Distincted" | "Pure";
  distincedData: any[];
}

type ExportHeader = { label: string; key: string };

/**
 * What the user downloads.
 *
 * `complete` is the exact export that shipped before this modal existed (the
 * whole result set, including rows the grid filters out); `filtered` is the
 * visible rows. Both are offered inside the modal so the two old buttons only
 * decide which one is preselected.
 */
type ExportScope = "complete" | "filtered";

type ExportFormat = "xlsx" | "csv";

/**
 * Columns that are noise in a spreadsheet export: `نوع سمت` repeats the full
 * role text that `سمت` already carries, and `تاریخ گزارش پرسنل` is the roster
 * snapshot date, which is a constant across the whole download.
 */
const DEFAULT_HIDDEN_KEYS = new Set(["RoleType", "DateInfo"]);

/** Row values with the two derived/formatting fixes the grid applies. */
function mapRows(
  rows: any[],
  getFormattedStartDate: (row: any) => string,
): Record<string, unknown>[] {
  return rows.map((row: any) => ({
    ...row,
    NationalCode: normalizeNationalCode(row.NationalCode),
    Start_Date: getFormattedStartDate(row),
  }));
}

function cellValue(key: string, value: unknown) {
  if (key === "NationalCode") return normalizeNationalCode(value);
  if (value == null) return "";
  return value as string | number | boolean;
}

function downloadXlsx(
  filename: string,
  headers: ExportHeader[],
  rows: Record<string, unknown>[],
) {
  const labels = headers.map((h) => h.label);
  const keys = headers.map((h) => h.key);
  const nationalCodeCol = keys.indexOf("NationalCode");

  const aoa: (string | number | boolean | null | undefined)[][] = [
    labels,
    ...rows.map((row) => keys.map((key) => cellValue(key, row[key]))),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  // Force national-code cells to Excel text so leading zeros are kept.
  if (nationalCodeCol >= 0) {
    const col = XLSX.utils.encode_col(nationalCodeCol);
    for (let rowIndex = 1; rowIndex < aoa.length; rowIndex++) {
      const cellRef = `${col}${rowIndex + 1}`;
      const cell = worksheet[cellRef];
      if (!cell) continue;
      const text = normalizeNationalCode(cell.v);
      cell.t = "s";
      cell.v = text;
      cell.w = text;
      cell.z = "@";
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "عملکرد پرسنل");
  XLSX.writeFile(workbook, filename);
}

/** RFC 4180 quoting; Excel needs the BOM to read Persian correctly. */
function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(
  filename: string,
  headers: ExportHeader[],
  rows: Record<string, unknown>[],
) {
  const lines = [
    headers.map((h) => csvCell(h.label)).join(","),
    ...rows.map((row) =>
      headers.map((h) => csvCell(cellValue(h.key, row[h.key]))).join(","),
    ),
  ];

  // BOM first: without it Excel renders Persian as mojibake.
  const blob = new Blob(["\uFEFF", lines.join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser a tick to start reading the blob before revoking it.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Small pill switch shared by the format and scope choices. */
function OptionPill({
  active,
  onClick,
  icon,
  children,
  hint,
}: {
  active: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs transition-colors",
        active
          ? "border-accent/60 bg-accent/15 text-primary"
          : "border-primary/15 bg-transparent text-primary/60 hover:border-primary/30 hover:text-primary",
      )}
    >
      {icon}
      <span className="whitespace-nowrap">{children}</span>
      {hint ? (
        <span className="text-[10px] tabular-nums opacity-60">({hint})</span>
      ) : null}
    </button>
  );
}

export function PersonnelPerformanceExport({
  flatRows,
  columns,
  personnelPerformance,
  filters,
  toggleDistinctData,
  distincedData,
}: PersonnelPerformanceExportProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [scope, setScope] = useState<ExportScope>("complete");
  const [format, setFormat] = useState<ExportFormat>("xlsx");

  const getFormattedStartDate = useCallback(
    (row: any) => {
      const periodType = personnelPerformance?.periodType;
      const startDateArray = filters?.filter?.Start_Date;

      if (periodType === "هفتگی") {
        if (!Array.isArray(startDateArray)) return "";
        return getMonthNamesFromJOINED_date_strings(
          startDateArray.join(","),
          periodType,
        );
      }

      if (periodType === "ماهانه") {
        const startDate = row?.Start_Date;
        if (!startDate) return "";
        return getMonthNamesFromJOINED_date_strings(startDate, periodType);
      }

      if (periodType === "روزانه") {
        if (!Array.isArray(startDateArray)) return "";
        return startDateArray.join(",");
      }

      return "";
    },
    [personnelPerformance?.periodType, filters?.filter?.Start_Date],
  );

  /** Every exportable column, in table order, with its Persian header. */
  const exportHeaders: ExportHeader[] = useMemo(
    () =>
      (columns ?? [])
        .map((item: any) => ({
          label: String(item.header ?? item.accessorKey ?? ""),
          key: String(item.accessorKey ?? ""),
        }))
        .filter((f) => f.key && f.key !== "Id"),
    [columns],
  );

  const defaultSelected = useMemo(
    () =>
      exportHeaders
        .filter((header) => !DEFAULT_HIDDEN_KEYS.has(header.key))
        .map((header) => header.key),
    [exportHeaders],
  );

  // `null` means "untouched": the defaults are also what a reset returns to, so
  // the selection survives the modal being closed and reopened.
  const [selected, setSelected] = useState<string[] | null>(null);
  const selectedKeys = selected ?? defaultSelected;
  const selectedSet = new Set(selectedKeys);

  // Raw sources only. Mapping them (national-code padding, period labels) is
  // deferred to the download itself — the pills only need the row *counts*, and
  // the complete set can be tens of thousands of rows.
  const completeRows: any[] = useMemo(
    () =>
      toggleDistinctData === "Distincted"
        ? (distincedData ?? [])
        : (personnelPerformance?.result ?? []),
    [toggleDistinctData, distincedData, personnelPerformance],
  );

  const filteredRows: any[] = useMemo(() => flatRows ?? [], [flatRows]);

  if (!personnelPerformance?.result?.length) return null;

  // Safety check for required data
  if (!personnelPerformance?.periodType || !filters?.filter) return null;

  const open = (nextScope: ExportScope) => {
    setScope(nextScope);
    setIsOpen(true);
  };

  const toggleKey = (key: string) =>
    setSelected((current) => {
      const base = current ?? defaultSelected;
      return base.includes(key)
        ? base.filter((value) => value !== key)
        : [...base, key];
    });

  const allSelected = exportHeaders.every((h) => selectedSet.has(h.key));

  const toggleAll = () =>
    setSelected(allSelected ? [] : exportHeaders.map((h) => h.key));

  const handleDownload = () => {
    const headers = exportHeaders.filter((h) => selectedSet.has(h.key));
    if (!headers.length) return;

    const rows = mapRows(
      scope === "complete" ? completeRows : filteredRows,
      getFormattedStartDate,
    );
    const suffix = scope === "complete" ? "" : " (فیلتر شده)";
    const base = `جزئیات عملکرد پرسنل${suffix}`;

    if (format === "csv") {
      downloadCsv(`${base}.csv`, headers, rows);
    } else {
      downloadXlsx(`${base}.xlsx`, headers, rows);
    }

    setIsOpen(false);
  };

  return (
    <div className="flex w-full flex-col items-center justify-center gap-5 rounded-2xl bg-secbuttn p-5 xl:flex-row">
      <FileBarChart2 className="stroke-accent" />

      <Button
        className="flex justify-center gap-1 rounded-3xl bg-emerald-300 text-xs font-semibold text-emerald-900"
        onClick={() => open("complete")}
      >
        <DownloadCloudIcon />
        دانلود دیتای کامل
      </Button>

      <Button
        className="font-bo font flex justify-center gap-1 rounded-3xl bg-amber-300 text-xs font-semibold text-amber-900"
        onClick={() => open("filtered")}
      >
        <DownloadCloudIcon />
        دانلود دیتای فیلتر شده
      </Button>

      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title="خروجی گرفتن"
        size="sm"
        center
        className="h-auto max-h-[90%] border-none bg-secbuttn"
      >
        <div dir="rtl" className="flex flex-col gap-5 p-4">
          <section className="flex flex-col gap-2">
            <p className="text-[11px] text-primary/55">قالب فایل</p>
            <div className="flex gap-2">
              <OptionPill
                active={format === "xlsx"}
                onClick={() => setFormat("xlsx")}
                icon={<FileSpreadsheetIcon className="size-3.5" />}
              >
                اکسل (xlsx)
              </OptionPill>
              <OptionPill
                active={format === "csv"}
                onClick={() => setFormat("csv")}
                icon={<FileTextIcon className="size-3.5" />}
              >
                CSV
              </OptionPill>
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <p className="text-[11px] text-primary/55">دیتای خروجی</p>
            <div className="flex gap-2">
              <OptionPill
                active={scope === "complete"}
                onClick={() => setScope("complete")}
                hint={completeRows.length.toLocaleString("fa-IR")}
              >
                کامل
              </OptionPill>
              <OptionPill
                active={scope === "filtered"}
                onClick={() => setScope("filtered")}
                hint={filteredRows.length.toLocaleString("fa-IR")}
              >
                فیلتر شده
              </OptionPill>
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-primary/55">
                ستون‌ها
                <span className="ms-1 tabular-nums text-primary/40">
                  {selectedKeys.length.toLocaleString("fa-IR")} از{" "}
                  {exportHeaders.length.toLocaleString("fa-IR")}
                </span>
              </p>
              <button
                type="button"
                onClick={toggleAll}
                className="text-[11px] text-accent/80 transition-colors hover:text-accent"
              >
                {allSelected ? "پاک کردن همه" : "انتخاب همه"}
              </button>
            </div>

            <div className="grid max-h-[42vh] grid-cols-1 gap-x-3 gap-y-0.5 overflow-y-auto rounded-lg border border-primary/10 p-2 sm:grid-cols-2">
              {exportHeaders.map((header) => {
                const checked = selectedSet.has(header.key);
                return (
                  // A real button (not a Radix checkbox inside a <label>) so a
                  // click on the row can never double-activate the control.
                  <button
                    key={header.key}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggleKey(header.key)}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-1.5 py-1.5 text-start text-xs transition-colors hover:bg-primary/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:[outline-color:rgb(var(--accent))]",
                      checked ? "text-primary/85" : "text-primary/40",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "grid size-4 shrink-0 place-content-center rounded-sm border transition-colors",
                        checked
                          ? "border-accent bg-accent text-secondary"
                          : "border-primary/30 text-transparent",
                      )}
                    >
                      <CheckIcon className="size-3" strokeWidth={3} />
                    </span>
                    <span className="truncate">{header.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="flex gap-3">
            <Button
              onClick={() => setIsOpen(false)}
              className="flex-1 border border-primary/20 bg-transparent text-primary hover:bg-primary/10"
            >
              انصراف
            </Button>
            <Button
              onClick={handleDownload}
              disabled={!selectedKeys.length}
              className={cn(
                "flex flex-1 gap-1",
                selectedKeys.length
                  ? "bg-accent text-primary hover:bg-accent/90"
                  : "cursor-not-allowed bg-muted text-muted-foreground",
              )}
            >
              <DownloadCloudIcon className="size-4" />
              دانلود
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
