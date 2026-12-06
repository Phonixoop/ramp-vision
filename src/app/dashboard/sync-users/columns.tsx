/**
 * Table columns for the users-sync page.
 *
 * Every row carries its source (HRS / Contract) as the first identifying
 * column, because that is the whole point of the screen: HRS wins the merge and
 * Contract-only people are the ones the desktop app adds on top.
 *
 * Sorting is server-side (`manualSorting` on the Table), and the sortable keys
 * here match `sortRows` in `~/server/sync-users/service.ts`.
 */
"use client";

import { cn } from "~/lib/utils";
import type { TableColumn } from "~/components/motion/table";
import type { SyncUserListRow } from "~/server/sync-users/types";

/** Persian digits, matching what every cell shows. */
function toPersianDigits(value: string): string {
  return value.replace(/\d/gu, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]!);
}

function SourceBadge({ source }: { source: SyncUserListRow["source"] }) {
  const isHrs = source === "HRS";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-medium",
        isHrs
          ? "bg-accent/12 text-accent"
          : "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400",
      )}
    >
      {isHrs ? "HRS" : "قرارداد"}
    </span>
  );
}

function ClockCell({ value }: { value: string }) {
  const isZero = value === "00:00";
  return (
    <span
      className={cn(
        "tabular-nums",
        isZero ? "text-primary/30" : "text-primary/80",
      )}
    >
      {toPersianDigits(value)}
    </span>
  );
}

export function buildSyncUserColumns(): TableColumn<SyncUserListRow>[] {
  const columns: TableColumn<SyncUserListRow>[] = [
    {
      key: "source",
      header: "منبع",
      width: "92px",
      sortable: true,
      cell: (row) => <SourceBadge source={row.source} />,
      sortValue: (row) => row.source,
      // The badge shows a Persian label, not the raw enum.
      measureText: (row) => (row.source === "HRS" ? "HRS" : "قرارداد"),
      // The badge's own `px-1.5` + `rounded-md` border.
      fitExtraWidth: 12,
    },
    {
      key: "nameFamily",
      header: "نام و نام خانوادگی",
      width: "1.4fr",
      sortable: true,
      cell: (row) => (
        <span className="block truncate text-primary/85">{row.nameFamily}</span>
      ),
      measureText: (row) => row.nameFamily,
    },
    {
      key: "nationalCode",
      header: "کد ملی",
      width: "118px",
      sortable: true,
      cell: (row) => (
        <span className="tabular-nums text-primary/70">{row.nationalCode}</span>
      ),
    },
    {
      key: "personnelCode",
      header: "کد پرسنلی",
      width: "100px",
      cell: (row) => (
        <span className="tabular-nums text-primary/60">
          {row.personnelCode || "—"}
        </span>
      ),
      measureText: (row) => row.personnelCode || "—",
    },
    {
      key: "role",
      header: "سمت",
      width: "1.5fr",
      sortable: true,
      cell: (row) => (
        <span className="block truncate text-primary/80" title={row.role}>
          {row.role || "—"}
        </span>
      ),
      measureText: (row) => row.role || "—",
    },
    {
      key: "cityName",
      header: "استان",
      width: "140px",
      sortable: true,
      cell: (row) => (
        <span className="text-primary/75">{row.cityName || "—"}</span>
      ),
      measureText: (row) => row.cityName || "—",
    },
    {
      key: "projectType",
      header: "نوع پروژه",
      width: "110px",
      sortable: true,
      cell: (row) => <span className="text-primary/75">{row.projectType}</span>,
    },
    {
      key: "contractType",
      header: "نوع قرارداد",
      width: "110px",
      cell: (row) => (
        <span className="text-primary/65">{row.contractType || "—"}</span>
      ),
      measureText: (row) => row.contractType || "—",
    },
    {
      key: "contractUploadDate",
      header: "تاریخ آپلود قرارداد",
      width: "130px",
      sortable: true,
      cell: (row) => (
        <span className="tabular-nums text-primary/60">
          {row.contractUploadDate || "—"}
        </span>
      ),
      measureText: (row) => row.contractUploadDate || "—",
    },
    {
      key: "overTimeHour",
      header: "اضافه‌کار",
      align: "end",
      width: "96px",
      sortable: true,
      cell: (row) => <ClockCell value={row.overTimeHour} />,
      measureText: (row) => toPersianDigits(row.overTimeHour),
    },
    {
      key: "chargedPresence",
      header: "حضور موظف",
      align: "end",
      width: "104px",
      sortable: true,
      cell: (row) => <ClockCell value={row.chargedPresence} />,
      measureText: (row) => toPersianDigits(row.chargedPresence),
    },
    {
      key: "totalPresence",
      header: "کل حضور",
      align: "end",
      width: "100px",
      sortable: true,
      cell: (row) => (
        <span className="font-medium tabular-nums text-primary/85">
          {toPersianDigits(row.totalPresence)}
        </span>
      ),
      measureText: (row) => toPersianDigits(row.totalPresence),
    },
    {
      key: "totalLeave",
      header: "جمع مرخصی",
      align: "end",
      width: "100px",
      cell: (row) => <ClockCell value={row.totalLeave} />,
      measureText: (row) => toPersianDigits(row.totalLeave),
    },
    {
      key: "phoneNumber",
      header: "تلفن",
      width: "120px",
      cell: (row) => (
        <span className="tabular-nums text-primary/55">
          {row.phoneNumber || "—"}
        </span>
      ),
      measureText: (row) => row.phoneNumber || "—",
    },
  ];

  return columns;
}

export const DEFAULT_HIDDEN_COLUMNS = [
  "personnelCode",
  "contractType",
  "totalLeave",
  "phoneNumber",
];
