"use client";

/**
 * Shared export flow for the dashboard tables.
 *
 * Every v1 table that offers a download used to ship its own copy of the same
 * thing: a `<CSVLink>` per button, headers derived from the column definitions,
 * and no say over which columns ended up in the file. This module replaces that
 * with one dialog that lets the user pick the columns, the format and (where a
 * page has both) the data set, plus a ready-made action bar that the pages mount
 * instead of hand-rolling a button pair.
 *
 * The two data sets are not an invention of this dialog — the tables really do
 * download different rows from each button: the "complete" one exports the whole
 * result set, the "filtered" one exports `flatRows`. Keeping both inside one
 * modal means a page with a single data set can simply omit `filtered`.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CheckIcon,
  DownloadCloudIcon,
  FileBarChart2,
  FileSpreadsheetIcon,
  FileTextIcon,
} from "lucide-react";
import * as XLSX from "xlsx";

import Button from "~/ui/buttons";
import Modal from "~/ui/modals";
import { cn } from "~/lib/utils";

export type ExportHeader = { label: string; key: string };

/** Which data set the user is downloading. */
export type ExportScope = "complete" | "filtered";

export type ExportFormat = "xlsx" | "csv";

/**
 * Row keys that must survive as text.
 *
 * `NationalCode` is the only one today: SQL Server hands it back as a number, so
 * the leading zero is gone unless it is padded back and pinned to a text cell.
 */
const TEXT_KEYS = new Set(["NationalCode"]);

function normalizeCode(value: unknown): string {
  if (value == null) return "";
  const raw = String(value).trim();
  if (!raw) return "";
  return /^\d+$/.test(raw) && raw.length < 10 ? raw.padStart(10, "0") : raw;
}

function cellValue(key: string, value: unknown) {
  if (TEXT_KEYS.has(key)) return normalizeCode(value);
  if (value == null) return "";
  return value as string | number | boolean;
}

export function downloadXlsx(
  filename: string,
  headers: ExportHeader[],
  rows: Record<string, unknown>[],
  sheetName = "Sheet1",
) {
  const labels = headers.map((h) => h.label);
  const keys = headers.map((h) => h.key);
  const textCols = keys
    .map((key, index) => (TEXT_KEYS.has(key) ? index : -1))
    .filter((index) => index >= 0);

  const aoa: (string | number | boolean | null | undefined)[][] = [
    labels,
    ...rows.map((row) => keys.map((key) => cellValue(key, row[key]))),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  // Pin text columns so Excel keeps leading zeros instead of re-parsing them.
  for (const columnIndex of textCols) {
    const col = XLSX.utils.encode_col(columnIndex);
    for (let rowIndex = 1; rowIndex < aoa.length; rowIndex++) {
      const cell = worksheet[`${col}${rowIndex + 1}`];
      if (!cell) continue;
      const text = normalizeCode(cell.v);
      cell.t = "s";
      cell.v = text;
      cell.w = text;
      cell.z = "@";
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  XLSX.writeFile(workbook, filename);
}

/** RFC 4180 quoting; Excel needs the BOM to read Persian correctly. */
function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function downloadCsv(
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
  // Let the browser start reading the blob before the URL is revoked.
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
  icon?: ReactNode;
  children: ReactNode;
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

export type ExportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Column order and Persian labels, usually derived from the table columns. */
  headers: ExportHeader[];
  /**
   * Raw rows per scope. Omit `filtered` on pages that only have one data set —
   * the scope pills are then hidden and `complete` is always used.
   */
  rows: { complete: unknown[]; filtered?: unknown[] };
  defaultScope?: ExportScope;
  defaultFormat?: ExportFormat;
  /**
   * Keys left unticked when the dialog first opens. Used for columns that only
   * repeat information or are constant across the whole download.
   */
  defaultExcludedKeys?: string[];
  /** Per-row shaping (period labels, computed columns) applied at download. */
  mapRow?: (row: any) => Record<string, unknown>;
  /** Filename without extension, e.g. `جزئیات عملکرد پرسنل`. */
  fileBaseName: string;
  sheetName?: string;
};

export function ExportDialog({
  open,
  onOpenChange,
  headers,
  rows,
  defaultScope = "complete",
  defaultFormat = "xlsx",
  defaultExcludedKeys,
  mapRow,
  fileBaseName,
  sheetName,
}: ExportDialogProps) {
  const [scope, setScope] = useState<ExportScope>(defaultScope);
  const [format, setFormat] = useState<ExportFormat>(defaultFormat);

  // The scope is initialised once, but which button opened the dialog decides
  // it, so follow the prop whenever the dialog opens. The format resets with it
  // so every open starts from the declared default (xlsx) rather than the last
  // choice.
  useEffect(() => {
    if (!open) return;
    setScope(defaultScope);
    setFormat(defaultFormat);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // `null` means "untouched": falling back to the defaults keeps the selection
  // stable across close/reopen without copying props into state on mount.
  const [selected, setSelected] = useState<string[] | null>(null);

  const excluded = useMemo(
    () => new Set(defaultExcludedKeys ?? []),
    [defaultExcludedKeys],
  );

  const defaultSelected = useMemo(
    () =>
      headers
        .filter((header) => !excluded.has(header.key))
        .map((header) => header.key),
    [headers, excluded],
  );

  const selectedKeys = selected ?? defaultSelected;
  const selectedSet = new Set(selectedKeys);

  const filteredCount = rows.filtered?.length;
  const hasTwoScopes = typeof filteredCount === "number";

  const toggleKey = (key: string) =>
    setSelected((current) => {
      const base = current ?? defaultSelected;
      return base.includes(key)
        ? base.filter((value) => value !== key)
        : [...base, key];
    });

  const allSelected = headers.every((h) => selectedSet.has(h.key));

  const toggleAll = () =>
    setSelected(allSelected ? [] : headers.map((h) => h.key));

  const handleDownload = () => {
    const active = headers.filter((h) => selectedSet.has(h.key));
    if (!active.length) return;

    const source = scope === "filtered" && hasTwoScopes ? rows.filtered! : rows.complete;
    const data = mapRow ? source.map(mapRow) : (source as Record<string, unknown>[]);

    const suffix = scope === "filtered" && hasTwoScopes ? " (فیلتر شده)" : "";
    const base = `${fileBaseName}${suffix}`;

    if (format === "csv") {
      downloadCsv(`${base}.csv`, active, data);
    } else {
      downloadXlsx(`${base}.xlsx`, active, data, sheetName);
    }

    onOpenChange(false);
  };

  return (
    <Modal
      isOpen={open}
      onClose={() => onOpenChange(false)}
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

        {hasTwoScopes ? (
          <section className="flex flex-col gap-2">
            <p className="text-[11px] text-primary/55">دیتای خروجی</p>
            <div className="flex gap-2">
              <OptionPill
                active={scope === "complete"}
                onClick={() => setScope("complete")}
                hint={rows.complete.length.toLocaleString("fa-IR")}
              >
                کامل
              </OptionPill>
              <OptionPill
                active={scope === "filtered"}
                onClick={() => setScope("filtered")}
                hint={filteredCount!.toLocaleString("fa-IR")}
              >
                فیلتر شده
              </OptionPill>
            </div>
          </section>
        ) : null}

        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-primary/55">
              ستون‌ها
              <span className="ms-1 tabular-nums text-primary/40">
                {selectedKeys.length.toLocaleString("fa-IR")} از{" "}
                {headers.length.toLocaleString("fa-IR")}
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
            {headers.map((header) => {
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
            onClick={() => onOpenChange(false)}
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
  );
}

/** Headers from a TanStack column list, skipping the positional `Id` column. */
export function headersFromColumns(
  columns: { header?: unknown; accessorKey?: unknown }[] | undefined | null,
): ExportHeader[] {
  return (columns ?? [])
    .map((item) => ({
      label: String(item.header ?? item.accessorKey ?? ""),
      key: String(item.accessorKey ?? ""),
    }))
    .filter((f) => f.key && f.key !== "Id");
}

export type ExportActionBarProps = {
  columns: { header?: unknown; accessorKey?: unknown }[] | undefined | null;
  rows: { complete: unknown[]; filtered?: unknown[] };
  fileBaseName: string;
  sheetName?: string;
  defaultExcludedKeys?: string[];
  mapRow?: (row: any) => Record<string, unknown>;
  /** Hide the whole bar (e.g. while the table has no rows yet). */
  hidden?: boolean;
  className?: string;
};

/**
 * The standard two-button download bar the v1 tables share, wired straight into
 * {@link ExportDialog}. Each button preselects the matching scope.
 */
export function ExportActionBar({
  columns,
  rows,
  fileBaseName,
  sheetName,
  defaultExcludedKeys,
  mapRow,
  hidden,
  className,
}: ExportActionBarProps) {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<ExportScope>("complete");

  const headers = useMemo(() => headersFromColumns(columns), [columns]);

  if (hidden) return null;

  const start = (nextScope: ExportScope) => {
    setScope(nextScope);
    setOpen(true);
  };

  return (
    <div
      className={cn(
        "flex w-full flex-col items-center justify-center gap-5 rounded-2xl bg-secbuttn p-5 xl:flex-row",
        className,
      )}
    >
      <FileBarChart2 className="stroke-accent" />

      <Button
        className="flex justify-center gap-1 rounded-3xl bg-emerald-300 text-xs font-semibold text-emerald-900"
        onClick={() => start("complete")}
      >
        <DownloadCloudIcon />
        دانلود دیتای کامل
      </Button>

      {typeof rows.filtered?.length === "number" ? (
        <Button
          className="flex justify-center gap-1 rounded-3xl bg-amber-300 text-xs font-semibold text-amber-900"
          onClick={() => start("filtered")}
        >
          <DownloadCloudIcon />
          دانلود دیتای فیلتر شده
        </Button>
      ) : null}

      <ExportDialog
        open={open}
        onOpenChange={setOpen}
        headers={headers}
        rows={rows}
        defaultScope={scope}
        defaultExcludedKeys={defaultExcludedKeys}
        mapRow={mapRow}
        fileBaseName={fileBaseName}
        sheetName={sheetName}
      />
    </div>
  );
}
