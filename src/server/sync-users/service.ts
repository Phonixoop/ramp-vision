/**
 * Composes HRS + presence + Contract into one cached merged snapshot, then
 * derives every read model the page needs (rows, KPIs, chart buckets, options).
 *
 * Nothing here writes. The only side effect is an in-process TTL cache, keyed by
 * `(jalali year, jalali month, upload day)`.
 *
 * "Live snapshot, not saved data": each entry stores `syncedAt` so the page can
 * show when it was assembled, and the TTL keeps it fresh without a cron.
 */
import { provinceDisplayName } from "./cities";
import {
  closeContractPool,
  createContractReader,
  contractV1IsConfigured,
  resetContractPool,
} from "./contract-reader";
import { todayJalali } from "./dates";
import {
  hrsIsConfigured,
  loadHrsUsers,
  loadPresenceMonth,
  resetHrsPool,
} from "./hrs-reader";
import { clockToMinutes, mergeHrsAndContract } from "./merge";
import { roleMapDiagnostics } from "./role-map";
import type {
  MergeSummary,
  SourceFilter,
  SyncUserListRow,
  SyncUserRow,
} from "./types";

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 24;

/**
 * Bumped whenever the snapshot's *shape or display values* change (not when the
 * source data does — the TTL and refresh button cover that).
 *
 * The cache lives on `globalThis`, so it survives hot reloads: without this
 * version a snapshot built by older code keeps being served until its TTL
 * expires, and the page shows stale labels next to freshly compiled UI.
 *
 * v2: `cityName` is stored as the Persian province label.
 */
const SNAPSHOT_VERSION = 2;

export type SnapshotKey = {
  jalaliYear: number;
  jalaliMonth: number;
  contractUploadDate: string | null;
};

export type Snapshot = {
  key: SnapshotKey;
  rows: SyncUserRow[];
  summary: MergeSummary;
  syncedAt: string;
  durationMs: number;
  warnings: string[];
};

type CacheEntry = { expiresAt: number; value: Snapshot };

const globalForSyncUsers = globalThis as unknown as {
  __syncUsersCache?: Map<string, CacheEntry>;
  __syncUsersInFlight?: Map<string, Promise<Snapshot>>;
  __syncUsersVersion?: number;
};

const cache =
  globalForSyncUsers.__syncUsersCache ??
  (globalForSyncUsers.__syncUsersCache = new Map<string, CacheEntry>());
const inFlight =
  globalForSyncUsers.__syncUsersInFlight ??
  (globalForSyncUsers.__syncUsersInFlight = new Map());

// A hot reload keeps `globalThis`, so a snapshot built by the previous build is
// still sitting in `cache`. Drop the whole map when the version moves.
if (globalForSyncUsers.__syncUsersVersion !== SNAPSHOT_VERSION) {
  cache.clear();
  globalForSyncUsers.__syncUsersVersion = SNAPSHOT_VERSION;
}

function cacheKey(key: SnapshotKey): string {
  return [key.jalaliYear, key.jalaliMonth, key.contractUploadDate ?? "latest"].join(
    "|",
  );
}

function evictIfNeeded(): void {
  if (cache.size < MAX_CACHE_ENTRIES) return;
  const drop = Math.ceil(MAX_CACHE_ENTRIES / 4);
  let removed = 0;
  for (const key of cache.keys()) {
    cache.delete(key);
    if (++removed >= drop) break;
  }
}

/** Drop every cached snapshot (the page's «به‌روزرسانی» button). */
export function invalidateSyncUsersCache(): void {
  cache.clear();
}

/**
 * Full refresh: clear the snapshot cache *and* drop the external connection
 * pools, so a network blip or server restart is recovered without restarting
 * the app.
 */
export async function refreshSyncUsers(): Promise<void> {
  cache.clear();
  await Promise.all([resetHrsPool(), resetContractPool()]);
}

export function syncUsersDiagnostics(): {
  hrsConfigured: boolean;
  contractConfigured: boolean;
  roleMaps: ReturnType<typeof roleMapDiagnostics>;
  cachedSnapshots: number;
} {
  return {
    hrsConfigured: hrsIsConfigured(),
    contractConfigured: contractV1IsConfigured(),
    roleMaps: roleMapDiagnostics(),
    cachedSnapshots: cache.size,
  };
}

export async function getSnapshot(
  key: SnapshotKey,
  options: { force?: boolean } = {},
): Promise<Snapshot> {
  const id = cacheKey(key);
  const now = Date.now();

  if (!options.force) {
    const hit = cache.get(id);
    if (hit && hit.expiresAt > now) return hit.value;
  }

  const pending = inFlight.get(id);
  if (pending) return pending;

  const load = (async (): Promise<Snapshot> => {
    const startedAt = Date.now();
    const warnings: string[] = [];

    const hrs = await loadHrsUsers(key.jalaliYear, key.jalaliMonth);

    const contractReader = createContractReader();
    let contractRows: SyncUserRow[] = [];
    if (contractReader.isConfigured()) {
      contractRows = await contractReader.loadUsers({
        uploadDate: key.contractUploadDate,
      });
    } else {
      warnings.push(
        "CONTRACT_V1_DATABASE_URL is not set — showing HRS rows only.",
      );
    }

    const merged = mergeHrsAndContract(hrs.rows, contractRows);

    // The readers resolve provinces to the desktop tool's English names; this
    // page is Persian-only, so the snapshot stores the Persian label. Everything
    // downstream (table, chart facets, filter options, sort, export) then reads
    // one canonical string.
    const rows = merged.rows.map((row) => ({
      ...row,
      cityName: provinceDisplayName(row.cityName),
    }));

    const snapshot: Snapshot = {
      key,
      rows,
      summary: merged.summary,
      syncedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      warnings,
    };

    evictIfNeeded();
    cache.set(id, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      value: snapshot,
    });
    return snapshot;
  })().finally(() => {
    inFlight.delete(id);
  });

  inFlight.set(id, load);
  return load;
}

// ---------------------------------------------------------------------------
// Read models
// ---------------------------------------------------------------------------

export type SyncUsersListInput = {
  jalaliYear?: number;
  jalaliMonth?: number;
  contractUploadDate?: string | null;
  provinces?: string[] | null;
  roles?: string[] | null;
  projectTypes?: string[] | null;
  source?: SourceFilter;
  search?: string | null;
  page?: number;
  pageSize?: number;
  sort?: string | null;
  dir?: "asc" | "desc";
};

export type SummaryCount = { label: string; count: number };

export type SyncUsersListResponse = {
  rows: SyncUserListRow[];
  total: number;
  page: number;
  pageSize: number;
  syncedAt: string;
  durationMs: number;
  warnings: string[];
  summary: MergeSummary;
  sourceBreakdown: { HRS: number; Contract: number };
  totals: {
    overTimeMinutes: number;
    chargedMinutes: number;
    totalMinutes: number;
  };
  facets: {
    provinces: SummaryCount[];
    roles: SummaryCount[];
    projectTypes: SummaryCount[];
    sources: SummaryCount[];
  };
  contract: {
    uploadDate: string | null;
    availableUploadDates: string[];
    configured: boolean;
  };
};

/** `HH:MM` → minutes; unknown/garbage reads as 0 (same as the desktop math). */
function minutesOf(clock: string): number {
  return clockToMinutes(clock);
}

function normalizeSearch(search: string | null | undefined): string {
  if (!search) return "";
  return search.trim().toLocaleLowerCase();
}

function rowMatchesSearch(row: SyncUserRow, needle: string): boolean {
  if (!needle) return true;
  const haystack = [
    row.nameFamily,
    row.nationalCode,
    row.personnelCode,
    row.phoneNumber,
    row.role,
    row.roleType,
    row.cityName,
  ]
    .join(" ")
    .toLocaleLowerCase();
  return haystack.includes(needle);
}

function matchesAny(value: string, selected: string[] | null | undefined) {
  if (!selected?.length) return true;
  return selected.includes(value);
}

function sortCounts(map: Map<string, number>): SummaryCount[] {
  return [...map.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort(
      (left, right) =>
        right.count - left.count || left.label.localeCompare(right.label),
    );
}

export function filterRows(
  rows: SyncUserRow[],
  input: SyncUsersListInput,
): SyncUserRow[] {
  const needle = normalizeSearch(input.search);
  // Snapshots store Persian province labels. Running selections through the
  // same mapper keeps old links that still carry the desktop tool's English
  // names (`?provinces=Tehran`) working; Persian values pass through unchanged.
  const provinces = input.provinces
    ?.map((value) => provinceDisplayName(value.trim()))
    .filter(Boolean);
  const roles = input.roles?.map((value) => value.trim()).filter(Boolean);
  const projectTypes = input.projectTypes
    ?.map((value) => value.trim())
    .filter(Boolean);
  const source = input.source ?? "all";

  return rows.filter((row) => {
    if (source !== "all" && row.source !== source) return false;
    if (!matchesAny(row.cityName, provinces)) return false;
    if (!matchesAny(row.role, roles)) return false;
    if (!matchesAny(row.projectType, projectTypes)) return false;
    return rowMatchesSearch(row, needle);
  });
}

function toListRow(row: SyncUserRow): SyncUserListRow {
  const overTimeMinutes = minutesOf(row.overTimeHour);
  const chargedMinutes = minutesOf(row.chargedPresence);
  return {
    ...row,
    overTimeMinutes,
    chargedMinutes,
    totalMinutes: overTimeMinutes + chargedMinutes,
  };
}

/** Server-side sort keys; anything unknown falls back to source, then name. */
function sortRows(
  rows: SyncUserRow[],
  sort: string | null | undefined,
  dir: "asc" | "desc",
): SyncUserRow[] {
  const direction = dir === "desc" ? -1 : 1;
  const key = sort || "";

  const valueOf = (row: SyncUserRow): string | number => {
    switch (key) {
      case "source":
        return row.source;
      case "nationalCode":
        return row.nationalCode;
      case "nameFamily":
        return row.nameFamily;
      case "role":
        return row.role;
      case "cityName":
        return row.cityName;
      case "projectType":
        return row.projectType;
      case "contractUploadDate":
        return row.contractUploadDate;
      case "overTimeHour":
        return minutesOf(row.overTimeHour);
      case "chargedPresence":
        return minutesOf(row.chargedPresence);
      case "totalPresence":
        return minutesOf(row.totalPresence);
      default:
        return `${row.source}|${row.nameFamily}`;
    }
  };

  return [...rows].sort((left, right) => {
    const a = valueOf(left);
    const b = valueOf(right);
    if (typeof a === "number" && typeof b === "number") {
      return (a - b) * direction;
    }
    return String(a).localeCompare(String(b), "fa") * direction;
  });
}

export async function listSyncUsers(
  input: SyncUsersListInput,
): Promise<SyncUsersListResponse> {
  const today = todayJalali();
  const jalaliYear = input.jalaliYear ?? today.year;
  const jalaliMonth = input.jalaliMonth ?? today.month;
  const contractUploadDate = input.contractUploadDate ?? null;

  const snapshot = await getSnapshot({
    jalaliYear,
    jalaliMonth,
    contractUploadDate,
  });

  const reader = createContractReader();
  const availableUploadDates = reader.isConfigured()
    ? await reader.availableUploadDates()
    : [];

  const filtered = filterRows(snapshot.rows, input);

  const provinces = new Map<string, number>();
  const roles = new Map<string, number>();
  const projectTypes = new Map<string, number>();
  const sources = new Map<string, number>();
  for (const row of filtered) {
    provinces.set(row.cityName, (provinces.get(row.cityName) ?? 0) + 1);
    roles.set(row.role, (roles.get(row.role) ?? 0) + 1);
    projectTypes.set(row.projectType, (projectTypes.get(row.projectType) ?? 0) + 1);
    sources.set(row.source, (sources.get(row.source) ?? 0) + 1);
  }

  const sorted = sortRows(filtered, input.sort, input.dir ?? "asc");

  const pageSize = Math.min(Math.max(input.pageSize ?? 50, 1), 500);
  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(input.page ?? 1, 1), totalPages);
  const offset = (page - 1) * pageSize;

  const pageRows = sorted.slice(offset, offset + pageSize).map(toListRow);

  let overTimeMinutes = 0;
  let chargedMinutes = 0;
  for (const row of filtered) {
    overTimeMinutes += minutesOf(row.overTimeHour);
    chargedMinutes += minutesOf(row.chargedPresence);
  }

  return {
    rows: pageRows,
    total,
    page,
    pageSize,
    syncedAt: snapshot.syncedAt,
    durationMs: snapshot.durationMs,
    warnings: snapshot.warnings,
    summary: snapshot.summary,
    sourceBreakdown: {
      HRS: sources.get("HRS") ?? 0,
      Contract: sources.get("Contract") ?? 0,
    },
    totals: {
      overTimeMinutes,
      chargedMinutes,
      totalMinutes: overTimeMinutes + chargedMinutes,
    },
    facets: {
      provinces: sortCounts(provinces),
      roles: sortCounts(roles),
      projectTypes: sortCounts(projectTypes),
      sources: sortCounts(sources),
    },
    contract: {
      uploadDate: contractUploadDate,
      availableUploadDates,
      configured: reader.isConfigured(),
    },
  };
}

export type PresenceTrendPoint = {
  jalaliYear: number;
  jalaliMonth: number;
  label: string;
  hrsRows: number;
  overTimeMinutes: number;
  chargedMinutes: number;
  totalMinutes: number;
};

const PERSIAN_MONTH_LABELS = [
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

/**
 * HRS presence totals for the last `months` Jalali months ending at the selected
 * one. Presence belongs to HRS rows only (Contract rows carry `00:00`), so this
 * is the HRS headcount + hour trend.
 *
 * The months are fetched in parallel: they are independent SELECTs, and running
 * them sequentially made the first paint of the chart wait on six round-trips.
 */
export async function presenceTrend(
  jalaliYear: number,
  jalaliMonth: number,
  months: number,
): Promise<PresenceTrendPoint[]> {
  if (!hrsIsConfigured()) return [];

  const count = Math.min(Math.max(months, 1), 12);
  const targets: Array<{ year: number; month: number }> = [];

  for (let index = count - 1; index >= 0; index -= 1) {
    const zeroBased = jalaliYear * 12 + (jalaliMonth - 1) - index;
    const year = Math.floor(zeroBased / 12);
    targets.push({ year, month: zeroBased - year * 12 + 1 });
  }

  const perMonth = await Promise.all(
    targets.map((target) => loadPresenceMonth(target.year, target.month)),
  );

  return targets.map((target, index) => {
    const presence = perMonth[index]!;
    let overTimeMinutes = 0;
    let chargedMinutes = 0;
    for (const entry of presence.values()) {
      overTimeMinutes += minutesOf(entry.overTimeHour);
      chargedMinutes += minutesOf(entry.chargedPresence);
    }

    return {
      jalaliYear: target.year,
      jalaliMonth: target.month,
      label: `${PERSIAN_MONTH_LABELS[target.month - 1]} ${target.year}`,
      hrsRows: presence.size,
      overTimeMinutes,
      chargedMinutes,
      totalMinutes: overTimeMinutes + chargedMinutes,
    };
  });
}

export type SyncUsersFilterOptions = {
  provinces: string[];
  roles: string[];
  projectTypes: string[];
  availableUploadDates: string[];
  defaults: { jalaliYear: number; jalaliMonth: number };
  contractConfigured: boolean;
};

/**
 * Every filtered row (no paging) for CSV/Excel export and "copy all".
 * Capped so a mis-click cannot stream an unbounded payload.
 */
export async function exportSyncUsers(
  input: SyncUsersListInput,
): Promise<{
  rows: SyncUserListRow[];
  total: number;
  truncated: boolean;
  syncedAt: string;
}> {
  const today = todayJalali();
  const snapshot = await getSnapshot({
    jalaliYear: input.jalaliYear ?? today.year,
    jalaliMonth: input.jalaliMonth ?? today.month,
    contractUploadDate: input.contractUploadDate ?? null,
  });

  const filtered = filterRows(snapshot.rows, input);
  const sorted = sortRows(filtered, input.sort, input.dir ?? "asc");
  const limit = 5000;

  return {
    rows: sorted.slice(0, limit).map(toListRow),
    total: sorted.length,
    truncated: sorted.length > limit,
    syncedAt: snapshot.syncedAt,
  };
}

export async function filterOptions(
  input: { jalaliYear?: number; jalaliMonth?: number } = {},
): Promise<SyncUsersFilterOptions> {
  const today = todayJalali();
  const jalaliYear = input.jalaliYear ?? today.year;
  const jalaliMonth = input.jalaliMonth ?? today.month;

  const snapshot = await getSnapshot({
    jalaliYear,
    jalaliMonth,
    contractUploadDate: null,
  });

  const provinces = new Set<string>();
  const roles = new Set<string>();
  const projectTypes = new Set<string>();
  for (const row of snapshot.rows) {
    if (row.cityName) provinces.add(row.cityName);
    if (row.role) roles.add(row.role);
    if (row.projectType) projectTypes.add(row.projectType);
  }

  const reader = createContractReader();

  return {
    provinces: [...provinces].sort((left, right) => left.localeCompare(right)),
    roles: [...roles].sort((left, right) => left.localeCompare(right)),
    projectTypes: [...projectTypes].sort((left, right) =>
      left.localeCompare(right),
    ),
    availableUploadDates: reader.isConfigured()
      ? await reader.availableUploadDates()
      : [],
    defaults: { jalaliYear, jalaliMonth },
    contractConfigured: reader.isConfigured(),
  };
}
