/**
 * Toolbar for the users-sync page.
 *
 * Page-level chrome per the v2 Linear shell: sticky top bar with the month
 * picker and search inline, everything else in the «فیلتر» popover, actions on
 * the `ms-auto` side. Nothing here writes — the only actions are refresh, copy
 * and export.
 */
"use client";

import { useMemo } from "react";
import {
  CopyIcon,
  DownloadIcon,
  InfoIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
} from "lucide-react";
import {
  ToolbarFilterField,
  ToolbarFilterPopover,
  ToolbarFilterSection,
} from "~/components/linear-shell";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/shadcn/select";
import { SelectControlled } from "~/features/checkbox-list";
import { cn } from "~/lib/utils";
import {
  formatMonthLabel,
  PERSIAN_MONTH_NAMES,
  type SyncUsersUrlState,
} from "../sync-users-state";

const ACTION_BTN =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-border-color/15 px-2.5 text-xs text-primary/70 transition-colors hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40";

const SOURCE_OPTIONS = ["همه", "HRS", "قرارداد"] as const;
const SOURCE_TO_STATE: Record<
  (typeof SOURCE_OPTIONS)[number],
  SyncUsersUrlState["source"]
> = {
  همه: "all",
  HRS: "HRS",
  قرارداد: "Contract",
};
const STATE_TO_SOURCE: Record<SyncUsersUrlState["source"], string> = {
  all: "همه",
  HRS: "HRS",
  Contract: "قرارداد",
};

export type SyncUsersToolbarProps = {
  state: SyncUsersUrlState;
  provinces: string[];
  roles: string[];
  projectTypes: string[];
  uploadDates: string[];
  optionsLoading: boolean;
  activeFilters: number;
  total: number;
  syncedAt: string | null;
  warning?: string;
  exporting: boolean;
  onFilterChange: (patch: Partial<SyncUsersUrlState>) => void;
  onReset: () => void;
  onRefresh: () => void;
  onCopy: () => void;
  onExport: () => void;
};

function MultiField({
  label,
  values,
  options,
  loading,
  onChange,
}: {
  label: string;
  values: string[];
  options: string[];
  loading?: boolean;
  onChange: (next: string[]) => void;
}) {
  // Keep a selected value visible even if the facet list has not arrived yet.
  const list = useMemo(
    () => Array.from(new Set([...values, ...options].filter(Boolean))),
    [options, values],
  );

  return (
    <ToolbarFilterField label={label}>
      <SelectControlled
        list={list}
        value={values}
        onChange={onChange}
        title={label}
        withSelectAll
        itemsPerPage={50}
        className={cn("w-full", loading && "pointer-events-none opacity-60")}
      />
    </ToolbarFilterField>
  );
}

const PICKER_TRIGGER =
  "h-8 w-[108px] shrink-0 rounded-md border border-border-color/15 bg-third px-2 text-xs text-primary/80";

/**
 * Month + year. A plain Radix `Select` rather than the shared multi-select:
 * the multi-select measures its trigger and replaces overflowing picks with a
 * "+N" counter, which in a ~90px trigger hides the chosen year entirely.
 */
function MonthPicker({
  state,
  onChange,
}: {
  state: SyncUsersUrlState;
  onChange: (patch: Partial<SyncUsersUrlState>) => void;
}) {
  const years = useMemo(() => {
    const current = state.year;
    return [current - 1, current, current + 1];
  }, [state.year]);

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Select
        value={String(state.month)}
        onValueChange={(value) =>
          onChange({ month: Number.parseInt(value, 10), page: 1 })
        }
      >
        <SelectTrigger className={PICKER_TRIGGER} aria-label="ماه">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          dir="rtl"
          className="border-border-color/20 bg-fourth text-primary"
        >
          {PERSIAN_MONTH_NAMES.map((name, index) => (
            <SelectItem key={name} value={String(index + 1)}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select
        value={String(state.year)}
        onValueChange={(value) =>
          onChange({ year: Number.parseInt(value, 10), page: 1 })
        }
      >
        <SelectTrigger
          className={cn(PICKER_TRIGGER, "w-[88px]")}
          aria-label="سال"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          dir="rtl"
          className="border-border-color/20 bg-fourth text-primary"
        >
          {years.map((year) => (
            <SelectItem key={year} value={String(year)}>
              {year.toLocaleString("fa-IR", { useGrouping: false })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function SyncUsersToolbar({
  state,
  provinces,
  roles,
  projectTypes,
  uploadDates,
  optionsLoading,
  activeFilters,
  total,
  syncedAt,
  warning,
  exporting,
  onFilterChange,
  onReset,
  onRefresh,
  onCopy,
  onExport,
}: SyncUsersToolbarProps) {
  const uploadOptions = useMemo(
    () => ["آخرین آپلود", ...uploadDates],
    [uploadDates],
  );
  const uploadValue = state.uploadDate || "آخرین آپلود";

  return (
    <div
      dir="rtl"
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-color/10 bg-fourth px-3 py-2"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <h1 className="truncate text-sm font-semibold text-primary">
          کاربران همگام
        </h1>
        <span
          className="inline-flex size-4 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400"
          title="این صفحه یک نمای زنده از دیتابیس‌ها است؛ چیزی ذخیره یا تغییر داده نمی‌شود."
        >
          <InfoIcon className="size-2.5" aria-hidden />
        </span>
      </div>

      <div className="bg-border-color/15 mx-1 h-5 w-px shrink-0" aria-hidden />

      <MonthPicker state={state} onChange={onFilterChange} />

      <label className="flex h-8 w-[180px] shrink-0 items-center gap-2 rounded-md border border-border-color/15 bg-third px-2.5">
        <SearchIcon className="size-3.5 shrink-0 text-primary/35" />
        <input
          value={state.search}
          onChange={(event) =>
            onFilterChange({ search: event.target.value, page: 1 })
          }
          className="min-w-0 flex-1 bg-transparent text-xs text-primary outline-none placeholder:text-primary/30"
          aria-label="جستجو"
          placeholder="نام، کد ملی، سمت…"
        />
      </label>

      <ToolbarFilterPopover activeFilterCount={activeFilters} onClear={onReset}>
        <ToolbarFilterSection
          title="فیلترها"
          hint="همه فیلترها سمت سرور روی فهرست ادغام‌شده اعمال می‌شوند."
        >
          <ToolbarFilterField label="استان">
            <SelectControlled
              list={provinces}
              value={state.provinces}
              onChange={(next) => onFilterChange({ provinces: next, page: 1 })}
              title="استان"
              withSelectAll
              itemsPerPage={50}
              className="w-full"
            />
          </ToolbarFilterField>

          <ToolbarFilterField label="سمت">
            <SelectControlled
              list={roles}
              value={state.roles}
              onChange={(next) => onFilterChange({ roles: next, page: 1 })}
              title="سمت"
              withSelectAll
              itemsPerPage={50}
              className="w-full"
            />
          </ToolbarFilterField>

          <ToolbarFilterField label="نوع پروژه">
            <SelectControlled
              list={projectTypes}
              value={state.projectTypes}
              onChange={(next) =>
                onFilterChange({ projectTypes: next, page: 1 })
              }
              title="نوع پروژه"
              withSelectAll
              className="w-full"
            />
          </ToolbarFilterField>

          <ToolbarFilterField label="منبع">
            <SelectControlled
              list={[...SOURCE_OPTIONS]}
              value={[STATE_TO_SOURCE[state.source]]}
              onChange={(next) =>
                onFilterChange({
                  source:
                    SOURCE_TO_STATE[
                      (next[0] as (typeof SOURCE_OPTIONS)[number]) ?? "همه"
                    ],
                  page: 1,
                })
              }
              title="منبع"
              singleSelect
              className="w-full"
            />
          </ToolbarFilterField>

          <ToolbarFilterField label="تاریخ آپلود قرارداد">
            <SelectControlled
              list={uploadOptions}
              value={[uploadValue]}
              onChange={(next) =>
                onFilterChange({
                  uploadDate:
                    !next[0] || next[0] === "آخرین آپلود" ? "" : next[0],
                  page: 1,
                })
              }
              title="تاریخ آپلود قرارداد"
              singleSelect
              className={cn("w-full", optionsLoading && "opacity-60")}
            />
          </ToolbarFilterField>
        </ToolbarFilterSection>
      </ToolbarFilterPopover>

      <div className="ms-auto flex min-w-0 items-center gap-2">
        <div className="hidden min-w-0 flex-col items-end leading-4 lg:flex">
          <span className="text-[11px] tabular-nums text-primary/55">
            {total.toLocaleString("fa-IR")} ردیف —{" "}
            {formatMonthLabel(state.year, state.month)}
          </span>
          <span className="truncate text-[10px] text-primary/30">
            {syncedAt
              ? `آخرین همگام‌سازی: ${new Date(syncedAt).toLocaleTimeString(
                  "fa-IR",
                )}`
              : "در حال همگام‌سازی…"}
          </span>
        </div>
        {warning ? (
          <span
            className="max-w-[220px] truncate rounded-md bg-amber-500/10 px-2 py-1 text-[10px] text-amber-600 dark:text-amber-400"
            title={warning}
          >
            {warning}
          </span>
        ) : null}
        <span className="text-xs tabular-nums text-primary/50">
          {total.toLocaleString("fa-IR")} ردیف
        </span>
        <button type="button" className={ACTION_BTN} onClick={onRefresh}>
          <RefreshCwIcon className="size-3.5" />
          به‌روزرسانی
        </button>
        <button type="button" className={ACTION_BTN} onClick={onCopy}>
          <CopyIcon className="size-3.5" />
          کپی
        </button>
        <button
          type="button"
          className={ACTION_BTN}
          onClick={onExport}
          disabled={exporting}
        >
          <DownloadIcon
            className={cn("size-3.5", exporting && "animate-pulse")}
          />
          خروجی Excel
        </button>
        <button type="button" className={ACTION_BTN} onClick={onReset}>
          <RotateCcwIcon className="size-3.5" />
          بازنشانی
        </button>
      </div>
    </div>
  );
}
