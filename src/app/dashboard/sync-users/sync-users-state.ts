/**
 * URL ⇄ API mapping for the users-sync page.
 *
 * Every filter lives in the query string so a view is shareable, and the same
 * object feeds `syncUsers.list`, `filterOptions` and the export endpoint.
 */
"use client";

import moment from "jalali-moment";

/** Current Jalali year/month in Tehran — the page default. */
function todayJalali(): { year: number; month: number } {
  const now = moment().locale("fa");
  return { year: now.jYear(), month: now.jMonth() + 1 };
}

export type SyncUsersUrlState = {
  year: number;
  month: number;
  /** Persian upload day (`YYYY/MM/DD`); empty = newest batch. */
  uploadDate: string;
  provinces: string[];
  roles: string[];
  projectTypes: string[];
  source: "all" | "HRS" | "Contract";
  search: string;
  page: number;
  pageSize: number;
  sort: string;
  dir: "asc" | "desc";
};

export type SyncUsersSearchParams = {
  year?: string;
  month?: string;
  upload?: string;
  provinces?: string;
  roles?: string;
  projects?: string;
  source?: string;
  search?: string;
  page?: string;
  pageSize?: string;
  sort?: string;
  dir?: string;
};

export const PAGE_SIZE_OPTIONS = [25, 50, 100, 200, 500];
export const DEFAULT_PAGE_SIZE = 50;

function splitCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function clampInt(
  value: string | undefined,
  min: number,
  max: number,
  fallback: number,
) {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, min), max);
}

export function resolveSyncUsersUrlState(
  searchParams: SyncUsersSearchParams,
): SyncUsersUrlState {
  const today = todayJalali();
  const pageSize = clampInt(
    searchParams.pageSize,
    PAGE_SIZE_OPTIONS[0]!,
    500,
    DEFAULT_PAGE_SIZE,
  );

  return {
    year: clampInt(searchParams.year, 1300, 1600, today.year),
    month: clampInt(searchParams.month, 1, 12, today.month),
    uploadDate: searchParams.upload ?? "",
    provinces: splitCsv(searchParams.provinces),
    roles: splitCsv(searchParams.roles),
    projectTypes: splitCsv(searchParams.projects),
    source:
      searchParams.source === "HRS" || searchParams.source === "Contract"
        ? searchParams.source
        : "all",
    search: searchParams.search ?? "",
    page: clampInt(searchParams.page, 1, 1_000_000, 1),
    pageSize: PAGE_SIZE_OPTIONS.includes(pageSize)
      ? pageSize
      : DEFAULT_PAGE_SIZE,
    sort: searchParams.sort ?? "",
    dir: searchParams.dir === "desc" ? "desc" : "asc",
  };
}

export type SyncUsersQueryInput = {
  jalaliYear: number;
  jalaliMonth: number;
  contractUploadDate: string | null;
  provinces: string[];
  roles: string[];
  projectTypes: string[];
  source: "all" | "HRS" | "Contract";
  search: string | null;
  page: number;
  pageSize: number;
  sort: string | null;
  dir: "asc" | "desc";
};

/** One object for `list`, `exportRows` and the chart facets alike. */
export function toSyncUsersQuery(
  state: SyncUsersUrlState,
  options: { includePaging?: boolean } = {},
): SyncUsersQueryInput {
  return {
    jalaliYear: state.year,
    jalaliMonth: state.month,
    contractUploadDate: state.uploadDate || null,
    provinces: state.provinces,
    roles: state.roles,
    projectTypes: state.projectTypes,
    source: state.source,
    search: state.search.trim() || null,
    page: options.includePaging === false ? 1 : state.page,
    pageSize: options.includePaging === false ? 500 : state.pageSize,
    sort: state.sort || null,
    dir: state.dir,
  };
}

export function syncUsersActiveFilterCount(state: SyncUsersUrlState): number {
  let count = 0;
  if (state.provinces.length) count += 1;
  if (state.roles.length) count += 1;
  if (state.projectTypes.length) count += 1;
  if (state.source !== "all") count += 1;
  if (state.uploadDate) count += 1;
  if (state.search.trim()) count += 1;
  return count;
}

export const PERSIAN_MONTH_NAMES = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

export function formatMonthLabel(year: number, month: number): string {
  const name = PERSIAN_MONTH_NAMES[month - 1] ?? String(month);
  return `${name} ${year.toLocaleString("fa-IR")}`;
}
