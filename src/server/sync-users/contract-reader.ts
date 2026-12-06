/**
 * Contract-personnel reader — exact parity with the desktop app.
 *
 * Reads `PERFORMANCE_CONTRACT.dbo.users_rasa` and one `users_rasa_info` upload
 * batch (`upload_date` day) over its own SELECT-only pool
 * (`CONTRACT_V1_DATABASE_URL`).
 *
 * Why V1 only: this repo's Prisma schema has no `UserRasa` / `PersonnelTerm`
 * models, so there is no V2 Prisma source to adapt. The requested default is
 * also V1 exact parity. A V2 adapter can be added behind the same
 * `ContractReader` interface once those models exist here.
 */
import sql from "mssql";

import { resolveContractProvince } from "./cities";
import { parseAdoConnectionString } from "./connection";
import { parseDbDate, toPersianDateString } from "./dates";
import { resolveRampRoles } from "./role-map";
import {
  containsNormalized,
  normalizeDbText,
  replaceArabicAndMore,
  tryNormalizeNationalCode,
} from "./text";
import type { SyncUserRow } from "./types";

const EXCLUDED_NATIONAL_CODE = "0011005769";

export type ContractLoadOptions = {
  /** Persian `YYYY/MM/DD` upload day; omit for the newest batch. */
  uploadDate?: string | null;
};

export type ContractReader = {
  isConfigured: () => boolean;
  loadUsers: (options?: ContractLoadOptions) => Promise<SyncUserRow[]>;
  /** Persian `YYYY/MM/DD` days, newest first. */
  availableUploadDates: () => Promise<string[]>;
};

const USERS_QUERY = `
SELECT national_code, name_family, province_name
FROM dbo.users_rasa`;

const INFO_QUERY = `
SELECT
    national_code,
    position_title,
    deployment_location,
    province_name,
    project_name,
    contract_type,
    contract_start_date,
    contract_end_date,
    contact_number,
    upload_date
FROM dbo.users_rasa_info`;

const UPLOAD_DATES_QUERY = `
SELECT DISTINCT upload_date
FROM dbo.users_rasa_info`;

type UserRow = {
  national_code: string | null;
  name_family: string | null;
  province_name: string | null;
};

type InfoRow = {
  national_code: string | null;
  position_title: string | null;
  deployment_location: string | null;
  province_name: string | null;
  project_name: string | null;
  contract_type: string | null;
  contract_start_date: Date | string | null;
  contract_end_date: Date | string | null;
  contact_number: string | null;
  upload_date: Date | string | null;
};

/** Keep only ارزیابی / جبران; جبران → ارزیابی. Null drops the row. */
export function normalizeContractProjectType(
  projectName: string | null | undefined,
): string | null {
  if (!projectName || !projectName.trim()) return null;

  const isNotJobran =
    containsNormalized(projectName, "غیر جبران") ||
    containsNormalized(projectName, "غير جبران");
  const isJobran = !isNotJobran && containsNormalized(projectName, "جبران");
  const isArzyabi = containsNormalized(projectName, "ارزیابی");

  if (!isJobran && !isArzyabi) return null;
  if (!isJobran) return normalizeDbText(projectName);

  const renamed = replaceArabicAndMore(projectName).replace(
    /جبران/gu,
    "ارزیابی",
  );
  return normalizeDbText(renamed);
}

/** Contract rows must be پرکیس or مشاور. */
export function isAllowedContractType(contractType: string): boolean {
  if (!contractType.trim()) return false;
  return (
    containsNormalized(contractType, "پرکیس") ||
    containsNormalized(contractType, "مشاور")
  );
}

/**
 * RAMP map first; `-` excludes the person; else raw deployment, else raw
 * position, else a single empty-role row.
 */
export function resolveContractRoles(
  positionTitle: string | null | undefined,
  deploymentLocation: string | null | undefined,
): string[] {
  const position = normalizeDbText(positionTitle);
  const deployment = normalizeDbText(deploymentLocation);

  const resolved = resolveRampRoles(position, deployment);
  if (resolved.source === "dash-excluded") return [];
  if (resolved.roles.length > 0) return resolved.roles;

  if (deployment) return [deployment];
  if (position) return [position];
  return [""];
}

function persianContractDate(value: unknown): string {
  return parseDbDate(value)?.persian ?? "";
}

function buildContractRow(input: {
  nationalCode: string;
  nameFamily: string;
  province: string;
  role: string;
  projectType: string;
  contractType: string;
  phoneNumber: string;
  contractStartDate: string;
  contractEndDate: string;
  contractUploadDate: string;
}): SyncUserRow {
  return {
    id: `Contract|${input.nationalCode}|${input.role}`,
    source: "Contract",
    nationalCode: input.nationalCode,
    nameFamily: input.nameFamily,
    personnelCode: "",
    phoneNumber: input.phoneNumber,
    role: input.role,
    roleType: "",
    contractType: input.contractType,
    projectType: input.projectType,
    cityName: input.province,
    contractStartDate: input.contractStartDate,
    contractEndDate: input.contractEndDate,
    contractUploadDate: input.contractUploadDate,
    presenceRef: null,
    overTimeHour: "00:00",
    chargedPresence: "00:00",
    totalPresence: "00:00",
    entitlementLeave: "00:00",
    sickLeave: "00:00",
    totalLeave: "00:00",
  };
}

export function contractV1IsConfigured(): boolean {
  return Boolean(process.env.CONTRACT_V1_DATABASE_URL?.trim());
}

let v1Pool: sql.ConnectionPool | null = null;
let v1PoolPromise: Promise<sql.ConnectionPool> | null = null;

async function getPool(): Promise<sql.ConnectionPool> {
  if (v1Pool?.connected) return v1Pool;

  // Cached-but-dead pool: drop both the handle and the resolved promise, or the
  // getter below would return the dead pool forever.
  if (v1Pool && !v1Pool.connected) {
    v1Pool = null;
    v1PoolPromise = null;
  }

  const connectionString = process.env.CONTRACT_V1_DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "CONTRACT_V1_DATABASE_URL is not set. It must point at PERFORMANCE_CONTRACT " +
        "(read-only login recommended) for exact desktop parity.",
    );
  }

  if (!v1PoolPromise) {
    v1PoolPromise = new sql.ConnectionPool(
      parseAdoConnectionString(connectionString, "PERFORMANCE_CONTRACT"),
    )
      .connect()
      .then((pool) => {
        v1Pool = pool;
        return pool;
      })
      .catch((error) => {
        v1PoolPromise = null;
        v1Pool = null;
        throw error;
      });
  }

  return v1PoolPromise;
}

/**
 * Forget the cached pool so the next read reconnects. Mirrors
 * `resetHrsPool`; used by the page's «به‌روزرسانی» action and by tests.
 */
export async function resetContractPool(): Promise<void> {
  const pool = v1Pool;
  v1Pool = null;
  v1PoolPromise = null;
  if (pool) {
    try {
      await pool.close();
    } catch {
      // Already dead — nothing to release.
    }
  }
}

/** Alias kept for callers that only care about shutdown. */
export const closeContractPool = resetContractPool;

async function availableUploadDates(): Promise<string[]> {
  if (!contractV1IsConfigured()) return [];

  const pool = await getPool();
  const request = pool.request();
  request.timeout = 120_000;
  const result = await request.query<{ upload_date: Date | string | null }>(
    UPLOAD_DATES_QUERY,
  );

  const days = new Map<string, string>();
  for (const row of result.recordset ?? []) {
    const parsed = parseDbDate(row.upload_date);
    if (parsed) days.set(parsed.key, parsed.persian);
  }

  return [...days.entries()]
    .sort((left, right) => right[0].localeCompare(left[0]))
    .map(([, persian]) => persian);
}

async function loadUsers(
  options: ContractLoadOptions = {},
): Promise<SyncUserRow[]> {
  const pool = await getPool();

  const usersRequest = pool.request();
  usersRequest.timeout = 120_000;
  const usersResult = await usersRequest.query<UserRow>(USERS_QUERY);

  const infoRequest = pool.request();
  infoRequest.timeout = 120_000;
  const infoResult = await infoRequest.query<InfoRow>(INFO_QUERY);
  const infoRows = infoResult.recordset ?? [];

  // Pick one upload day in-process (SQL ORDER BY on Jalali text is unreliable):
  // the requested day, else the newest parseable day.
  const requestedKey = options.uploadDate
    ? parseDbDate(options.uploadDate)?.key ?? null
    : null;

  let newestKey: string | null = null;
  for (const row of infoRows) {
    const parsed = parseDbDate(row.upload_date);
    if (!parsed) continue;
    if (!newestKey || parsed.key > newestKey) newestKey = parsed.key;
  }

  const targetKey = requestedKey ?? newestKey;
  if (!targetKey) return [];

  // Only the chosen batch; first-seen wins on that day (matches desktop).
  const infoByNationalCode = new Map<string, InfoRow>();
  for (const row of infoRows) {
    const parsed = parseDbDate(row.upload_date);
    if (!parsed || parsed.key !== targetKey) continue;

    const code = tryNormalizeNationalCode(row.national_code);
    if (!code) continue;
    if (!infoByNationalCode.has(code)) infoByNationalCode.set(code, row);
  }

  const rows: SyncUserRow[] = [];

  for (const user of usersResult.recordset ?? []) {
    const nationalCode = tryNormalizeNationalCode(user.national_code);
    if (!nationalCode || nationalCode === EXCLUDED_NATIONAL_CODE) continue;

    const nameFamily = normalizeDbText(user.name_family);
    if (!nameFamily) continue;

    const info = infoByNationalCode.get(nationalCode);

    const provinceRaw =
      normalizeDbText(info?.province_name) ||
      normalizeDbText(user.province_name);
    const province = resolveContractProvince(provinceRaw);

    const projectType = normalizeContractProjectType(info?.project_name);
    if (!projectType) continue;

    const contractType = normalizeDbText(info?.contract_type);
    if (!isAllowedContractType(contractType)) continue;

    const uploadDate =
      parseDbDate(info?.upload_date)?.persian ??
      (targetKey
        ? toPersianDateString(new Date(`${targetKey}T00:00:00Z`))
        : "");
    const phoneNumber = info?.contact_number?.trim() ?? "";
    const start = persianContractDate(info?.contract_start_date);
    const end = persianContractDate(info?.contract_end_date);

    for (const role of resolveContractRoles(
      info?.position_title,
      info?.deployment_location,
    )) {
      rows.push(
        buildContractRow({
          nationalCode,
          nameFamily,
          province,
          role,
          projectType,
          contractType,
          phoneNumber,
          contractStartDate: start,
          contractEndDate: end,
          contractUploadDate: uploadDate,
        }),
      );
    }
  }

  return rows;
}

export function createContractReader(): ContractReader {
  return {
    isConfigured: contractV1IsConfigured,
    loadUsers,
    availableUploadDates,
  };
}
