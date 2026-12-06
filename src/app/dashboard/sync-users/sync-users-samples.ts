/**
 * Build-time samples for the users-sync skeletons.
 *
 * Skullet draws a skeleton by measuring markup, not by guessing boxes: it
 * renders the content it is *about to show*, hides it, and paints a bar for
 * every line of text and a block for every badge, image and control. So the
 * only way to land a bar exactly where a cell will be is to hand it a row
 * shaped exactly like `SyncUserListRow`.
 *
 * Hence the generator below: samples are derived from the same types the tRPC
 * endpoint returns rather than hand-written JSON, so a field added to a row
 * shows up here as a type error instead of a silently misplaced skeleton. The
 * seeded PRNG makes the "random" values identical in the server bundle and the
 * browser bundle — `Math.random()` here would hydrate a different skeleton on
 * every render, and an unstable sample also breaks skullet's own measurement
 * diffing.
 *
 * Everything is synthetic: names, national codes and phone numbers are
 * generated, never copied out of the HRS or contract databases.
 */
import type {
  PresenceTrendPoint,
  SummaryCount,
  SyncUsersListResponse,
} from "~/server/sync-users/service";
import type { SyncUserListRow } from "~/server/sync-users/types";

/** How many rows the table ghost renders — more than any viewport can show. */
const SAMPLE_ROW_COUNT = 40;

const FIRST_NAMES = [
  "علی",
  "زهرا",
  "محمد",
  "فاطمه",
  "رضا",
  "مریم",
  "حسین",
  "سارا",
  "امیر",
  "نگار",
  "مهدی",
  "الهام",
  "سعید",
  "نرگس",
  "حمید",
  "شیرین",
] as const;

const LAST_NAMES = [
  "احمدی",
  "محمدی",
  "حسینی",
  "کریمی",
  "رضایی",
  "موسوی",
  "شریفی",
  "نیک‌پور",
  "صادقی",
  "قاسمی",
  "جعفری",
  "مرادی",
  "کاظمی",
  "رحیمی",
] as const;

/** Roles taken from the HRS/RAMP mapping outputs, so widths look real. */
const ROLES = [
  "کارشناس پذیرش اسناد (پیشخوان)",
  "کارشناس ارزیاب اسناد بیمارستانی",
  "کارشناس ارزیاب اسناد پاراکلینیکی",
  "رئیس شعبه ارزیابی",
  "کارشناس بایگانی",
  "کارشناس ثبت اسناد خسارت",
  "کارشناس ناظر درمان",
  "کارشناس فنی پروژه ارزیاب خسارت",
  "کارشناس مسئول اجرایی",
  "کارشناس ارزیاب اسناد دارویی",
  "سفیر سلامت",
  "راننده",
] as const;

const PROVINCES = [
  "تهران",
  "اصفهان",
  "خراسان رضوی",
  "فارس",
  "آذربایجان شرقی",
  "خوزستان",
  "البرز",
  "مازندران",
  "گیلان",
  "کرمان",
  "قم",
  "یزد",
] as const;

/** Post-merge project labels: «جبران» is renamed to «ارزیابی» by the readers. */
const PROJECT_TYPES = ["ارزیابی", "پاره وقت", "پروژه ارزیابی خسارت"] as const;

const CONTRACT_TYPES = ["تمام وقت", "پرکیس", "مشاور"] as const;

const ROLE_TYPES = [
  "کارشناس",
  "کارشناس ارشد",
  "رئیس اداره",
  "مسئول شعبه",
] as const;

const UPLOAD_DATES = ["1404/09/12", "1404/08/21", "1404/07/30"] as const;

/**
 * Mulberry32: 32 bits of state and a handful of operations. Small enough to
 * ship, deterministic enough that two independently built bundles agree on
 * every sample value.
 */
function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(random: () => number, values: readonly T[]): T {
  return values[Math.floor(random() * values.length)]!;
}

function between(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}

/** `HH:MM`, the clock shape `SyncUserRow` stores (hours may exceed 24). */
function clockOf(totalMinutes: number): string {
  const safe = Math.max(0, Math.trunc(totalMinutes));
  return `${pad(Math.floor(safe / 60))}:${pad(safe % 60)}`;
}

function phoneOf(random: () => number): string {
  const prefix = pick(random, ["0912", "0919", "0935", "0938", "0902"]);
  let rest = "";
  for (let index = 0; index < 7; index += 1) {
    rest += String(between(random, 0, 9));
  }
  return `${prefix}${rest}`;
}

/**
 * One synthetic merged row. Contract rows carry no presence totals (the real
 * reader leaves them at `00:00`), which is why the sample split uses one HRS
 * row per three contract-only rows.
 */
function createSampleRow(random: () => number, index: number): SyncUserListRow {
  const source = index % 4 === 3 ? "Contract" : "HRS";
  const isHrs = source === "HRS";
  const nationalCode = pad(
    2_000_000_000 + index * 1_234_567 + between(random, 0, 999),
    10,
  );
  const role = pick(random, ROLES);

  const overTimeMinutes = isHrs ? between(random, 0, 3_600) : 0;
  const chargedMinutes = isHrs ? between(random, 6_000, 14_000) : 0;
  const totalMinutes = overTimeMinutes + chargedMinutes;
  const entitlementLeave = isHrs ? between(random, 0, 3_600) : 0;
  const sickLeave = isHrs ? between(random, 0, 1_200) : 0;
  const totalLeave = entitlementLeave + sickLeave;

  const contractStartDate = isHrs
    ? ""
    : `1403/${pad(between(random, 1, 12))}/${pad(between(random, 1, 28))}`;
  const contractEndDate = isHrs
    ? ""
    : `1404/${pad(between(random, 1, 12))}/${pad(between(random, 1, 28))}`;

  return {
    id: `${source}|${nationalCode}|${role}`,
    source,
    nationalCode,
    nameFamily: `${pick(random, FIRST_NAMES)} ${pick(random, LAST_NAMES)}`,
    personnelCode: isHrs ? pad(between(random, 100_000, 999_999), 6) : "",
    phoneNumber: phoneOf(random),
    role,
    roleType: pick(random, ROLE_TYPES),
    contractType: pick(random, CONTRACT_TYPES),
    projectType: pick(random, PROJECT_TYPES),
    cityName: pick(random, PROVINCES),
    contractStartDate,
    contractEndDate,
    contractUploadDate: isHrs ? "" : pick(random, UPLOAD_DATES),
    presenceRef: isHrs ? between(random, 10_000, 99_999) : null,
    overTimeHour: clockOf(overTimeMinutes),
    chargedPresence: clockOf(chargedMinutes),
    totalPresence: clockOf(totalMinutes),
    entitlementLeave: clockOf(entitlementLeave),
    sickLeave: clockOf(sickLeave),
    totalLeave: clockOf(totalLeave),
    overTimeMinutes,
    chargedMinutes,
    totalMinutes,
  };
}

function counts(
  labels: readonly string[],
  values: readonly number[],
): SummaryCount[] {
  return labels.map((label, index) => ({ label, count: values[index] ?? 0 }));
}

/** A stable seed; change it and every sample row changes together. */
export const SAMPLE_SYNC_USER_ROWS: SyncUserListRow[] = Array.from(
  { length: SAMPLE_ROW_COUNT },
  (_, index) => createSampleRow(createRandom(0x5eed + index * 7919), index),
);

/**
 * The full `syncUsers.list` payload, so the KPI strip and the four chart cards
 * can be measured from the same sample the table uses. `total` is larger than
 * the row count on purpose: the real endpoint pages, and the KPIs describe the
 * whole filtered set.
 */
export const SAMPLE_SYNC_USERS_RESPONSE: SyncUsersListResponse = {
  rows: SAMPLE_SYNC_USER_ROWS.map((row) => ({ ...row })),
  total: 482,
  page: 1,
  pageSize: 50,
  syncedAt: "2025-12-01T08:00:00.000Z",
  durationMs: 1_840,
  warnings: [] as string[],
  summary: {
    hrsCount: 402,
    contractAdded: 80,
    contractSkipped: 27,
    total: 482,
  },
  sourceBreakdown: { HRS: 402, Contract: 80 },
  totals: {
    overTimeMinutes: 12_840,
    chargedMinutes: 92_210,
    totalMinutes: 105_050,
  },
  facets: {
    provinces: counts(
      ["تهران", "اصفهان", "خراسان رضوی", "فارس", "آذربایجان شرقی", "خوزستان"],
      [128, 96, 74, 61, 48, 32],
    ),
    roles: counts(
      [
        "کارشناس پذیرش اسناد (پیشخوان)",
        "کارشناس ارزیاب اسناد بیمارستانی",
        "کارشناس بایگانی",
        "رئیس شعبه ارزیابی",
        "کارشناس ثبت اسناد خسارت",
        "کارشناس ناظر درمان",
      ],
      [110, 88, 70, 55, 40, 26],
    ),
    projectTypes: counts(
      ["ارزیابی", "پاره وقت", "پروژه ارزیابی خسارت"],
      [320, 122, 40],
    ),
    sources: counts(["HRS", "Contract"], [402, 80]),
  },
  contract: {
    uploadDate: "1404/09/12",
    availableUploadDates: [...UPLOAD_DATES],
    configured: true,
  },
} satisfies SyncUsersListResponse;

/**
 * Used when `listSyncUsers` fails: the table should fall through to its error
 * empty-state instead of keeping an infinite skeleton.
 */
export const EMPTY_SYNC_USERS_RESPONSE: SyncUsersListResponse = {
  ...SAMPLE_SYNC_USERS_RESPONSE,
  rows: [],
  total: 0,
  summary: { hrsCount: 0, contractAdded: 0, contractSkipped: 0, total: 0 },
  sourceBreakdown: { HRS: 0, Contract: 0 },
  totals: { overTimeMinutes: 0, chargedMinutes: 0, totalMinutes: 0 },
  facets: {
    provinces: [],
    roles: [],
    projectTypes: [],
    sources: [],
  },
  contract: {
    ...SAMPLE_SYNC_USERS_RESPONSE.contract,
    uploadDate: null,
  },
};

const TREND_MONTHS = ["مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"] as const;

/**
 * Six months of presence for the trend card. The chart plots charged presence
 * and overtime, so the sample keeps `totalMinutes` equal to their sum.
 */
export const SAMPLE_PRESENCE_TREND: PresenceTrendPoint[] = [
  { hrsRows: 381, overTimeMinutes: 8_940, chargedMinutes: 84_120 },
  { hrsRows: 388, overTimeMinutes: 9_720, chargedMinutes: 86_460 },
  { hrsRows: 392, overTimeMinutes: 10_380, chargedMinutes: 88_920 },
  { hrsRows: 397, overTimeMinutes: 11_100, chargedMinutes: 90_180 },
  { hrsRows: 400, overTimeMinutes: 11_880, chargedMinutes: 91_440 },
  { hrsRows: 402, overTimeMinutes: 12_840, chargedMinutes: 92_210 },
].map((point, index) => ({
  ...point,
  jalaliYear: 1404,
  jalaliMonth: index + 7,
  label: `${TREND_MONTHS[index]} ${1404}`,
  totalMinutes: point.overTimeMinutes + point.chargedMinutes,
}));

/**
 * The two queries the analysis band reads together: the list response (KPI
 * cards, source donut, facet bars) and the six-month presence trend. Grouping
 * them lets one skeleton cover the whole band, so it reveals as a unit instead
 * of the donut landing before the trend card.
 */
export const SAMPLE_SYNC_USERS_CHARTS = {
  list: SAMPLE_SYNC_USERS_RESPONSE,
  trend: [...SAMPLE_PRESENCE_TREND],
} satisfies { list: SyncUsersListResponse; trend: PresenceTrendPoint[] };
