"use client";

import { arrIncludeExcat, commify } from "~/utils/util";
import { depoCityColumnFilter } from "~/utils/depo-cities";
import {
  calculateDepoCompleteTime,
  formatJalaliDateFa,
} from "~/utils/date-utils";
import { DepoData } from "../types";
import { CityNameFilter } from "~/app/dashboard/depo/components/filter-components/cityName";
import { ServiceNameFilter } from "~/app/dashboard/depo/components/filter-components/serviceName";
import { BillTypeFilter } from "~/app/dashboard/depo/components/filter-components/billType";
import { CaseTypeFilter } from "~/app/dashboard/depo/components/filter-components/caseType";
import { CustomColumnDef } from "~/types/table";
import { getSabtPieTotals } from "~/app/dashboard/depo/utils/sabt-pie-totals";

function sabtFooterTotal(
  table: { getFilteredRowModel: () => { rows: { original: DepoData }[] } },
  key: "entry" | "capacity" | "depo",
) {
  const rows = table.getFilteredRowModel().rows.map((row) => row.original);
  return commify(getSabtPieTotals(rows)[key]);
}

interface DepoColumnsProps {
  initialFilters: any;
  depo: any;
  filters: any;
  setDataFilters: (filters: any) => void;
  reportPeriod: string;
}

export function DepoColumns({
  initialFilters,
  depo,
  filters,
  setDataFilters,
  reportPeriod,
}: DepoColumnsProps): CustomColumnDef<DepoData, string | number | null>[] {
  return [
    {
      header: "ردیف",
      accessorKey: "Id",
      cell: ({ row }) => {
        return (
          <div className="w-full cursor-pointer rounded-full  px-2 py-2 text-primary">
            {row.index + 1}
          </div>
        );
      },
    },
    {
      header: "استان",
      accessorKey: "CityName",
      filterFn: (row, columnId, filterValue) =>
        depoCityColumnFilter(
          row as unknown as {
            original?: Record<string, unknown>;
            getValue?: (columnId: string) => unknown;
          },
          columnId,
          filterValue as string[] | undefined,
        ),
      Filter: ({ column }) => (
        <CityNameFilter
          column={column}
          depo={depo}
          fallbackCityNames={
            initialFilters?.data?.Cities?.map((a: any) => a.CityName) ?? []
          }
          setDataFilters={setDataFilters}
        />
      ),
    },
    {
      header: "نوع فعالیت",
      accessorKey: "ServiceName",
      filterFn: "arrIncludesSome",
      Filter: ({ column }) => (
        <ServiceNameFilter
          column={column}
          depo={depo}
          setDataFilters={setDataFilters}
        />
      ),
    },
    {
      header: "نوع صورتحساب",
      accessorKey: "BillType",
      filterFn: arrIncludeExcat,
      Filter: ({ column }) => (
        <BillTypeFilter
          column={column}
          depo={depo}
          setDataFilters={setDataFilters}
        />
      ),
    },
    {
      header: "نوع پرونده",
      accessorKey: "CaseType",
      filterFn: arrIncludeExcat,
      Filter: ({ column }) => (
        <CaseTypeFilter
          column={column}
          depo={depo}
          setDataFilters={setDataFilters}
        />
      ),
    },
    {
      header: "تعداد دپو",
      accessorKey: "DepoCount",
      cell: ({ row }) => <span>{commify(row.original.DepoCount)}</span>,
      footer: ({ table }) => sabtFooterTotal(table, "depo"),
    },
    {
      header: "تعداد ورودی",
      accessorKey: "EntryCount",
      cell: ({ row }) => <span>{commify(row.original.EntryCount)}</span>,
      footer: ({ table }) => sabtFooterTotal(table, "entry"),
    },
    {
      header: "تعداد رسیدگی شده",
      accessorKey: "Capicity",
      cell: ({ row }) => <span>{commify(row.original.Capicity)}</span>,
      footer: ({ table }) => sabtFooterTotal(table, "capacity"),
    },
    {
      header: "مدت زمان اتمام دپو",
      accessorKey: "MyDepoCompletionTime",
      cell: ({ row }) => {
        const data = row.original;
        const result: number = calculateDepoCompleteTime(data);

        return <span dir="ltr">{result.toFixed(2)}</span>;
      },
    },
    {
      header: "وضعیت دپو",
      accessorKey: "DepoStatus",
      cell: ({ row }) => {
        const data = row.original;
        const result = calculateDepoCompleteTime(data);

        if (result < 0)
          return <span className="text-red-400">دپو در حال افزایش است</span>;
        else if (result == 0)
          return <span className="text-amber-400">دپو صفر است</span>;
        else
          return <span className="text-emerald-400 ">دپو در حال کاهش است</span>;
      },
    },
    {
      header: "بازه گزارش",
      accessorKey: "Start_Date",
      filterFn: "arrIncludesSome",
      /**
       * Monthly rows are labelled with the month the user *picked*, but the router
       * falls back to the newest day in the table when that month has no data of
       * its own (`COALESCE(..., MAX(Start_Date))` in `depo.getAll`). The numbers
       * are real — they just belong to a different month — so the column has to
       * say which day they came from instead of repeating the selection.
       */
      cell: ({ row }) => {
        if (reportPeriod !== "ماهانه") {
          return <span className="tabular-nums">{row.original.Start_Date}</span>;
        }

        const snapshotDate: string | null = depo?.data?.snapshotDate ?? null;
        const isFallback: boolean = depo?.data?.snapshotOutsideSelection ?? false;

        // The selected month did load: the month name is accurate on its own, so
        // leave it plain. (The anchor day is the 2nd of the *next* month for a
        // closed month, so spelling it out here would read as the wrong month.)
        if (!isFallback) {
          return <span>{row.original.Start_Date}</span>;
        }

        // Selected month has no data: lead with the day that does.
        const actualDate = formatJalaliDateFa(snapshotDate);
        return (
          <span
            className="flex flex-col items-start leading-4"
            title={`«${row.original.Start_Date}» داده‌ای ندارد؛ اعداد این ردیف از ${actualDate} است`}
          >
            <span className="flex items-center gap-1 tabular-nums text-primary">
              <span
                className="size-1.5 shrink-0 rounded-full bg-amber-400"
                aria-hidden
              />
              {actualDate}
            </span>
            <span className="text-[10px] text-amber-500/90">
              به‌جای {row.original.Start_Date} (بدون داده)
            </span>
          </span>
        );
      },
    },
  ];
}
