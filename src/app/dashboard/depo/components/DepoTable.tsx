"use client";

import { useDeferredValue, useEffect, useMemo, useRef } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import { api } from "~/trpc/react";
import moment from "jalali-moment";
import { InfoIcon } from "lucide-react";

import Table from "~/features/table";
import { DepoTableProps } from "../types";
import { useDepo } from "../context";
import { DepoColumns } from "./DepoColumns";
import { DepoFilters } from "./DepoFilters";
import { DepoSummary } from "./DepoSummary";
import { DepoExport } from "./DepoExport";
import { formatJalaliDateFa } from "~/utils/date-utils";
import { CitiesPerformanceBarChart } from "~/features/cities-performance-chart/cities-performance-barchart";
import { FilterType as PersonnelFilterType } from "~/context/personnel-filter.context";
import { TableDataProvider } from "~/context/table-data.context";
import WorkDaysToggle from "~/features/work-days-toggle";
import WorkDaysToggleView from "~/features/work-days-toggle/view";

export function DepoTable({ sessionData }: DepoTableProps) {
  const { filters, setDataFilters, reportPeriod } = useDepo();
  const hasSetInitialCities = useRef(false);

  // API Queries
  const initialFilters = api.depo.getInitialFilters.useQuery(undefined, {
    enabled: sessionData?.user !== undefined,
    refetchOnWindowFocus: false,
  });

  const deferredFilter = useDeferredValue(filters);

  /**
   * `placeholderData: keepPreviousData` is what stops the page from jumping.
   *
   * Every filter change is a *new* query key, so without it `data` drops to
   * `undefined` for the whole round-trip: the table re-renders empty, the
   * summary swaps every chart for a short skeleton, and the export bar
   * unmounts. The document loses hundreds of pixels of height, the browser
   * clamps `window.scrollY` to the new maximum, and the viewport lands
   * somewhere the user never scrolled to.
   *
   * Keeping the previous page on screen means `isLoading` is only ever true
   * for the very first load, so layout height is stable while the request is
   * in flight and the scroll position survives.
   */
  const depo = api.depo.getAll.useQuery(deferredFilter, {
    enabled: sessionData?.user !== undefined && !initialFilters.isLoading,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });

  const depoEstimate = api.depo.getDepoEstimate.useQuery(deferredFilter, {
    enabled: sessionData?.user !== undefined && !initialFilters.isLoading,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });

  /** Monthly view is showing another month's last day instead of the selection. */
  const isSnapshotFallback =
    deferredFilter.periodType === "ماهانه" &&
    Boolean(depo.data?.snapshotOutsideSelection);

  useEffect(() => {
    if (initialFilters.data?.Cities && !hasSetInitialCities.current) {
      hasSetInitialCities.current = true;
      setDataFilters((prev) => ({
        ...prev,
        filter: {
          ...prev.filter,
          CityName: initialFilters.data.Cities.map((a) => a.CityName),
        },
      }));
    }
  }, [initialFilters.data?.Cities, setDataFilters]);

  const columns = useMemo(
    () =>
      DepoColumns({
        initialFilters,
        depo,
        filters,
        setDataFilters,
        reportPeriod,
      }),
    [
      depo.data,
      initialFilters.data,
      depo.isLoading,
      initialFilters.isLoading,
      filters,
      setDataFilters,
      reportPeriod,
    ],
  );

  return (
    <TableDataProvider>
      <div
        className="flex w-full min-w-0 max-w-full flex-col items-center justify-center gap-5 text-primary"
        dir="rtl"
      >
        <header className="flex w-full flex-col items-center gap-1 py-4 text-center">
          <h1 className="text-2xl font-bold tracking-tight text-primary">
            عملکرد شعبه ارزیابی
          </h1>
          <p className="text-sm text-primary-muted">
            خلاصه دپو، ورودی و رسیدگی بر اساس فیلترهای فعال
          </p>
        </header>

        {/*
          The monthly view falls back to the newest day in the table when the
          selected month has not loaded yet, so the rows are real but belong to
          another month. Say so once, above the grid, instead of letting every
          row read as if the selected month had data.
        */}
        {isSnapshotFallback ? (
          <div
            role="status"
            className="flex w-full items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/5 px-3 py-2 text-start text-xs leading-5 text-primary/70"
          >
            <InfoIcon className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <p>
              <span className="font-medium text-primary">
                برای این ماه داده‌ای بارگذاری نشده است.
              </span>{" "}
              اعداد جدول از{" "}
              <span className="font-medium tabular-nums text-primary">
                {formatJalaliDateFa(depo.data?.snapshotDate ?? "")}
              </span>{" "}
              (آخرین روز موجود در دیتابیس) آمده‌اند و به ماه انتخاب‌شده تعلق
              ندارند. ستون «بازه گزارش» نیز برای هر ردیف همان تاریخ را نشان
              می‌دهد.
            </p>
          </div>
        ) : null}

        <div className="relative flex w-full items-center justify-center rounded-lg py-5 text-center">
          <Table
            isLoading={depo.isLoading}
            data={depo.data?.result ?? []}
            columns={columns}
            renderInFilterView={() => (
              <DepoFilters
                initialFilters={initialFilters}
                depo={depo}
                columns={columns}
              />
            )}
            renderAfterFilterView={(flatRows) => (
              <DepoExport
                columns={columns}
                data={depo.data?.result ?? []}
                isLoading={depo.isLoading}
                flatRows={flatRows}
                snapshotDate={depo.data?.snapshotDate ?? null}
                snapshotIsFallback={depo.data?.snapshotOutsideSelection ?? false}
              />
            )}
            renderChild={(flatRows) => (
              <DepoSummary
                depo={depo}
                depoEstimate={depoEstimate}
                flatRows={flatRows}
              />
            )}
          />
        </div>
        <div className="flex w-full flex-col items-center justify-center gap-5 py-5">
          <div className="sticky top-20 z-30 flex items-center justify-center overflow-hidden rounded-full bg-secondary/80 p-3 ">
            <WorkDaysToggleView filters={filters} />
            <div
              className="absolute inset-0 -z-10"
              data-framer-name="Mask Pattern"
              style={{
                backgroundColor: "transparent",
                backgroundImage:
                  "radial-gradient(transparent 0.1px, rgba(var(--secondary),0.9) 1px)",
                backgroundSize: "3px 3px",
                // backdropFilter: "blur(3px)",
                maskImage:
                  "linear-gradient(rgb(0, 0, 0) 60%, rgba(0, 0, 0, 0) 100%)",
                WebkitMaskImage:
                  "linear-gradient(rgb(0, 0, 0) 60%, rgba(0, 0, 0, 0) 100%)", // For Safari compatibility
                opacity: 1,
              }}
            />
          </div>
          <CitiesPerformanceBarChart filters={filters} />
        </div>
      </div>
    </TableDataProvider>
  );
}
