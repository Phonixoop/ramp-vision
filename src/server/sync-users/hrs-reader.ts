/**
 * Read-only HRS + presence reader over the AutoNetNNP server.
 *
 * The HRS server is a *different* SQL Server than this app's Prisma datasource,
 * so it gets its own singleton `mssql` pool keyed by `HRS_DATABASE_URL`. Only
 * `SELECT`s run here.
 *
 * Ports `HrsPersonnelDbReader`:
 *   WHERE ProvinceRef = '580' AND SDType = '1' AND Code LIKE '6%'
 *   PostName → standard role (unmapped rows dropped)
 *   project token from UnitName / OrgChartName → only جبران | پاره وقت
 *   ExtraTime = clock, ShiftTime = total minutes, AbsenceTime by TypeName.
 */
import sql from "mssql";

import { resolveHrsProvince } from "./cities";
import { parseAdoConnectionString } from "./connection";
import { minutesToClock } from "./merge";
import { tryGetStandardRole } from "./role-map";
import {
  containsNormalized,
  normalizeDbText,
  replaceArabicAndMore,
  stringifyPreservingZeros,
  tryNormalizeNationalCode,
} from "./text";
import type { SyncUserRow } from "./types";

export const HRS_EXCLUDED_NATIONAL_CODE = "0011005769";

const PERSONNEL_QUERY = `
SELECT
    Serial,
    FirstName,
    LastName,
    NationalNo,
    Code,
    MobileNo,
    PostName,
    JobTitle,
    ContractTypeName,
    OrgChartName,
    UnitName,
    LocationCityName
FROM [AutoNetNNP].[dbo].[vw_HRSPersonnel]
WHERE ProvinceRef = @ProvinceRef
  AND SDType = @SDType
  AND Code LIKE @CodePrefix`;

const PRESENCE_TOTALS_QUERY = `
SELECT
    PersonnelRef,
    ExtraTime,
    ShiftTime,
    AbsenceTime,
    TypeName
FROM [PresenceDB].[dbo].[vw_PersonnelAllMonthTimeTable]
WHERE [Year] = @Year
  AND [Month] = @Month`;

type HrsPersonnelRecord = {
  Serial: number | null;
  FirstName: string | null;
  LastName: string | null;
  NationalNo: string | null;
  Code: string | null;
  MobileNo: string | null;
  PostName: string | null;
  JobTitle: string | null;
  ContractTypeName: string | null;
  OrgChartName: string | null;
  UnitName: string | null;
  LocationCityName: string | null;
};

type PresenceRecord = {
  PersonnelRef: number | null;
  ExtraTime: string | null;
  ShiftTime: number | string | null;
  AbsenceTime: string | null;
  TypeName: string | null;
};

type PresenceTotals = {
  extraMinutes: number;
  shiftMinutes: number;
  entitlementLeaveMinutes: number;
  sickLeaveMinutes: number;
};

export type HrsPresenceRow = {
  personnelRef: number;
  overTimeHour: string;
  chargedPresence: string;
  totalPresence: string;
  entitlementLeave: string;
  sickLeave: string;
  totalLeave: string;
};

export function hrsIsConfigured(): boolean {
  return Boolean(process.env.HRS_DATABASE_URL?.trim());
}

let hrsPool: sql.ConnectionPool | null = null;
let hrsPoolPromise: Promise<sql.ConnectionPool> | null = null;

async function getHrsPool(): Promise<sql.ConnectionPool> {
  if (hrsPool?.connected) return hrsPool;

  // A pool exists but is no longer connected (network blip, server restart,
  // dev-server hot reload). Drop it — otherwise the already-resolved promise
  // below would keep handing back a dead pool forever.
  if (hrsPool && !hrsPool.connected) {
    hrsPool = null;
    hrsPoolPromise = null;
  }

  const connectionString = process.env.HRS_DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "HRS_DATABASE_URL is not set. Add it to .env (server-only) — it is the " +
        "HrsPersonnelDatabaseConnectionString from the desktop app.",
    );
  }

  if (!hrsPoolPromise) {
    hrsPoolPromise = new sql.ConnectionPool(
      parseAdoConnectionString(connectionString, "AutoNetNNP"),
    )
      .connect()
      .then((pool) => {
        hrsPool = pool;
        return pool;
      })
      .catch((error) => {
        hrsPoolPromise = null;
        hrsPool = null;
        throw error;
      });
  }

  return hrsPoolPromise;
}

/**
 * Forget the cached HRS pool so the next read reconnects. Used by the page's
 * «به‌روزرسانی» action: a cached-but-dead pool would otherwise keep failing
 * until the process restarts.
 */
export async function resetHrsPool(): Promise<void> {
  const pool = hrsPool;
  hrsPool = null;
  hrsPoolPromise = null;
  if (pool) {
    try {
      await pool.close();
    } catch {
      // Already dead — nothing to release.
    }
  }
}

function tryGetInt64(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  const parsed = Number(String(value).trim());
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null;
}

/** ExtraTime is clock text (`05:51`); returns minutes. */
function parseClockMinutes(value: unknown): number {
  if (value === null || value === undefined) return 0;

  const text = String(value).trim();
  if (!text || /^null$/iu.test(text)) return 0;

  const parts = text.split(":");
  if (parts.length >= 2) {
    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);
    const seconds = parts.length >= 3 ? Number(parts[2]) : 0;
    if (Number.isFinite(hours) && Number.isFinite(minutes)) {
      return hours * 60 + minutes + (Number.isFinite(seconds) ? seconds / 60 : 0);
    }
  }

  return 0;
}

/** ShiftTime is total minutes (`1`, `240`, `330`), but accept clock text too. */
function parseShiftMinutes(value: unknown): number {
  if (value === null || value === undefined) return 0;

  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  const text = String(value).trim();
  if (!text) return 0;
  if (text.includes(":")) return parseClockMinutes(text);

  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseAbsenceMinutes(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const text = String(value).trim();
  if (!text) return 0;
  return text.includes(":") ? parseClockMinutes(text) : parseShiftMinutes(value);
}

/**
 * Keeps only جبران / پاره وقت; renames جبران → ارزیابی. «غیر جبران» drops.
 * Returns null when the row must be dropped.
 */
function normalizeProjectTypeForAddUsers(
  projectType: string | null | undefined,
): string | null {
  if (!projectType || !projectType.trim()) return null;

  const isNotJobran =
    containsNormalized(projectType, "غیر جبران") ||
    containsNormalized(projectType, "غير جبران");
  const isJobran = !isNotJobran && containsNormalized(projectType, "جبران");
  const isPartTime = containsNormalized(projectType, "پاره وقت");

  if (!isJobran && !isPartTime) return null;
  if (!isJobran) return normalizeDbText(projectType);

  const renamed = replaceArabicAndMore(projectType).replace(
    /جبران/gu,
    "ارزیابی",
  );
  return normalizeDbText(renamed);
}

/** HRS-only: قراردادی → تمام وقت. */
function normalizeContractType(contractType: string | null | undefined): string {
  if (!contractType || !contractType.trim()) return "";
  if (!containsNormalized(contractType, "قراردادی")) {
    return normalizeDbText(contractType);
  }
  const renamed = replaceArabicAndMore(contractType).replace(
    /قراردادی/gu,
    "تمام وقت",
  );
  return normalizeDbText(renamed);
}

function extractProjectToken(text: string | null | undefined): string {
  if (!text || !text.trim()) return "";
  const normalized = normalizeDbText(text);
  if (!containsNormalized(normalized, "پروژه")) return "";
  return normalizeDbText(normalized.replace(/پروژه/gu, ""));
}

function extractProjectType(
  unitName: string | null | undefined,
  orgChartName: string | null | undefined,
): string {
  const fromUnit = extractProjectToken(unitName);
  if (fromUnit) return fromUnit;

  for (const part of (orgChartName ?? "").split("-")) {
    const token = extractProjectToken(part);
    if (token) return token;
  }

  return "";
}

async function loadPresenceTotals(
  pool: sql.ConnectionPool,
  jalaliYear: number,
  jalaliMonth: number,
): Promise<Map<number, PresenceTotals>> {
  const request = pool.request();
  request.input("Year", sql.Int, jalaliYear);
  request.input("Month", sql.Int, jalaliMonth);
  request.timeout = 120_000;

  const result = await request.query<PresenceRecord>(PRESENCE_TOTALS_QUERY);
  const sums = new Map<number, PresenceTotals>();

  for (const row of result.recordset ?? []) {
    const personnelRef = tryGetInt64(row.PersonnelRef);
    if (personnelRef === null) continue;

    let totals = sums.get(personnelRef);
    if (!totals) {
      totals = {
        extraMinutes: 0,
        shiftMinutes: 0,
        entitlementLeaveMinutes: 0,
        sickLeaveMinutes: 0,
      };
      sums.set(personnelRef, totals);
    }

    totals.extraMinutes += parseClockMinutes(row.ExtraTime);
    totals.shiftMinutes += parseShiftMinutes(row.ShiftTime);

    const absence = parseAbsenceMinutes(row.AbsenceTime);
    if (absence <= 0) continue;

    const typeName = normalizeDbText(row.TypeName);
    if (containsNormalized(typeName, "استحقاقی")) {
      totals.entitlementLeaveMinutes += absence;
    } else if (containsNormalized(typeName, "استعلاجی")) {
      totals.sickLeaveMinutes += absence;
    }
  }

  return sums;
}

export type HrsLoadResult = {
  rows: SyncUserRow[];
  /** Serial → presence clocks, for the month the rows were loaded for. */
  presenceBySerial: Map<number, HrsPresenceRow>;
};

/**
 * Loads HRS personnel for one Jalali month, applying every desktop filter.
 * Rows carry `00:00` presence until the presence totals are joined in.
 */
export async function loadHrsUsers(
  jalaliYear: number,
  jalaliMonth: number,
): Promise<HrsLoadResult> {
  const pool = await getHrsPool();

  const personnelRequest = pool.request();
  personnelRequest.input("ProvinceRef", sql.VarChar(10), "580");
  personnelRequest.input("SDType", sql.VarChar(10), "1");
  personnelRequest.input("CodePrefix", sql.VarChar(10), "6%");
  personnelRequest.timeout = 120_000;

  const personnelResult = await personnelRequest.query<HrsPersonnelRecord>(
    PERSONNEL_QUERY,
  );

  const rows: SyncUserRow[] = [];
  const serials: Array<{ row: SyncUserRow; serial: number }> = [];

  for (const record of personnelResult.recordset ?? []) {
    const nationalCodeRaw = stringifyPreservingZeros(record.NationalNo);
    if (!nationalCodeRaw.trim()) continue;

    const nationalCode =
      tryNormalizeNationalCode(nationalCodeRaw) ?? nationalCodeRaw.trim();
    if (nationalCode === HRS_EXCLUDED_NATIONAL_CODE) continue;

    const roleMatch = tryGetStandardRole(normalizeDbText(record.PostName));
    if (!roleMatch) continue;

    const firstName = normalizeDbText(record.FirstName);
    const lastName = normalizeDbText(record.LastName);
    const orgChartName = normalizeDbText(record.OrgChartName);
    const unitName = normalizeDbText(record.UnitName);
    const locationCityName = normalizeDbText(record.LocationCityName);

    const projectType = normalizeProjectTypeForAddUsers(
      extractProjectType(unitName, orgChartName),
    );
    if (!projectType) continue;

    const cityName = resolveHrsProvince(orgChartName, locationCityName);
    const serial = tryGetInt64(record.Serial);

    const row: SyncUserRow = {
      id: `HRS|${nationalCode}|${roleMatch.role}`,
      source: "HRS",
      nationalCode,
      nameFamily: normalizeDbText(`${firstName} ${lastName}`),
      personnelCode: stringifyPreservingZeros(record.Code),
      phoneNumber: stringifyPreservingZeros(record.MobileNo),
      role: roleMatch.role,
      roleType: normalizeDbText(record.JobTitle),
      contractType: normalizeContractType(record.ContractTypeName),
      projectType,
      cityName,
      contractStartDate: "",
      contractEndDate: "",
      contractUploadDate: "",
      presenceRef: serial,
      overTimeHour: "00:00",
      chargedPresence: "00:00",
      totalPresence: "00:00",
      entitlementLeave: "00:00",
      sickLeave: "00:00",
      totalLeave: "00:00",
    };

    rows.push(row);
    if (serial !== null) serials.push({ row, serial });
  }

  const totals = await loadPresenceTotals(pool, jalaliYear, jalaliMonth);
  const presenceBySerial = new Map<number, HrsPresenceRow>();

  for (const { row, serial } of serials) {
    const sum = totals.get(serial);
    const overTimeHour = minutesToClock(sum?.extraMinutes ?? 0);
    const chargedPresence = minutesToClock(sum?.shiftMinutes ?? 0);
    const totalPresence = minutesToClock(
      (sum?.extraMinutes ?? 0) + (sum?.shiftMinutes ?? 0),
    );
    const entitlementLeave = minutesToClock(sum?.entitlementLeaveMinutes ?? 0);
    const sickLeave = minutesToClock(sum?.sickLeaveMinutes ?? 0);
    const totalLeave = minutesToClock(
      (sum?.entitlementLeaveMinutes ?? 0) + (sum?.sickLeaveMinutes ?? 0),
    );

    row.overTimeHour = overTimeHour;
    row.chargedPresence = chargedPresence;
    row.totalPresence = totalPresence;
    row.entitlementLeave = entitlementLeave;
    row.sickLeave = sickLeave;
    row.totalLeave = totalLeave;

    if (!presenceBySerial.has(serial)) {
      presenceBySerial.set(serial, {
        personnelRef: serial,
        overTimeHour,
        chargedPresence,
        totalPresence,
        entitlementLeave,
        sickLeave,
        totalLeave,
      });
    }
  }

  return { rows, presenceBySerial };
}

/** Presence totals for a whole Jalali month, keyed by PersonnelRef. */
export async function loadPresenceMonth(
  jalaliYear: number,
  jalaliMonth: number,
): Promise<Map<number, HrsPresenceRow>> {
  const pool = await getHrsPool();
  const totals = await loadPresenceTotals(pool, jalaliYear, jalaliMonth);
  const result = new Map<number, HrsPresenceRow>();

  for (const [personnelRef, sum] of totals) {
    result.set(personnelRef, {
      personnelRef,
      overTimeHour: minutesToClock(sum.extraMinutes),
      chargedPresence: minutesToClock(sum.shiftMinutes),
      totalPresence: minutesToClock(sum.extraMinutes + sum.shiftMinutes),
      entitlementLeave: minutesToClock(sum.entitlementLeaveMinutes),
      sickLeave: minutesToClock(sum.sickLeaveMinutes),
      totalLeave: minutesToClock(
        sum.entitlementLeaveMinutes + sum.sickLeaveMinutes,
      ),
    });
  }

  return result;
}
