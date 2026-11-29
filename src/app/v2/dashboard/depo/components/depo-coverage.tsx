"use client";

/**
 * "Which days did this service name actually appear on?" for the depo table.
 *
 * The table collapses a monthly/weekly selection into one row per
 * (service, city, bill, case). That is intentional — it is the grain the depo
 * maths needs — but it also hides *when* the service had data, which is exactly
 * what you need when a service name shows up in the source for a few days and
 * a robot rule has to be added for it.
 *
 * So the range is expanded lazily: `/api/v2/depo/daily` returns one row per
 * (service, day) inside the same filters, and this cell renders
 *
 *   - the distinct day count, and
 *   - a per-month Jalali calendar in a popover, with a dot on every day that
 *     service produced data on.
 *
 * Clicking a day drills the whole page into that day (`period=روزانه`), so a
 * suspicious month can be inspected day by day without re-filtering by hand.
 */
import { useMemo, useState } from "react";
import moment, { type Moment } from "jalali-moment";
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/shadcn/popover";
import { cn } from "~/lib/utils";
import type { DepoDailyRow } from "~/server/ramp-performance/params";

const WEEKDAYS = ["شن", "یک", "دو", "سه", "چهار", "پنج", "جم"];

const MONTHS = [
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
] as const;

/** `fa-IR` grouping for the day counts shown in the cell. */
const num = new Intl.NumberFormat("fa-IR");
/** Years must never be grouped: `۱٬۴۰۴` is wrong, `۱۴۰۴` is right. */
const yearNum = new Intl.NumberFormat("fa-IR", { useGrouping: false });

/** Index of one service's daily rows, keyed by `jYYYY/MM/DD`. */
export type ServiceDailyIndex = {
  /** Every date the service appears on, inside the current filters. */
  dates: Set<string>;
  /** The per-day row, for the tooltip's entry/depo numbers. */
  byDate: Map<string, DepoDailyRow>;
  /** Distinct `YYYY/MM` months this service has data in, ascending. */
  months: string[];
};

/**
 * The days of a Jalali month plus the leading/trailing filler days.
 *
 * The `fa` locale is load-bearing: `startOf("week")` depends on it, and without
 * it the grid begins on Sunday while every header above it says Saturday.
 */
function getMonthDays(anchor: Moment): Moment[] {
  const startDay = anchor.clone().locale("fa").startOf("jMonth").startOf("week");
  const endDay = anchor.clone().locale("fa").endOf("jMonth").endOf("week");
  const date = startDay.clone().subtract(1, "day");
  const days: Moment[] = [];
  while (date.isBefore(endDay, "day")) {
    days.push(date.add(1, "day").clone());
  }
  return days;
}

/** The four dimension values a table row is keyed by, joined into one key. */
export function coverageKey(
  cityName: string,
  serviceName: string,
  billType?: string | null,
  caseType?: string | null,
): string {
  return [cityName, serviceName, billType ?? "", caseType ?? ""].join("|");
}

/**
 * Group `/depo/daily` rows by the same four dimensions the table groups by.
 *
 * The daily endpoint carries the full key so each row's calendar reflects *its
 * own* data. Grouping by service alone would make two rows of the same service
 * in different cities (or bill/case types) show an identical calendar even when
 * only one of them actually had data on a given day.
 */
export function buildServiceDailyIndex(
  rows: DepoDailyRow[] | undefined,
): Map<string, ServiceDailyIndex> {
  const index = new Map<string, ServiceDailyIndex>();

  for (const row of rows ?? []) {
    if (!row.Start_Date) continue;
    const key = coverageKey(row.CityName, row.ServiceName, row.BillType, row.CaseType);
    let entry = index.get(key);
    if (!entry) {
      entry = { dates: new Set(), byDate: new Map(), months: [] };
      index.set(key, entry);
    }
    entry.dates.add(row.Start_Date);
    entry.byDate.set(row.Start_Date, row);
  }

  for (const entry of index.values()) {
    entry.months = [...new Set([...entry.dates].map((date) => date.slice(0, 7)))].sort();
  }

  return index;
}

/**
 * "۵ آبان ۱۴۰۴" for a `jYYYY/MM/DD` string, falling back to the raw value when
 * the date does not parse (defensive: one bad row must not blank a cell).
 *
 * Digits are formatted with `fa-IR` by hand because moment's `jD`/`jYYYY` tokens
 * emit Latin digits, and every number on this page is Persian.
 */
function formatJalali(dateString: string): string {
  const parsed = moment(dateString, "jYYYY/jMM/jDD").locale("fa");
  if (!parsed.isValid()) return dateString;
  return `${num.format(parsed.jDate())} ${MONTHS[parsed.jMonth()]} ${yearNum.format(parsed.jYear())}`;
}

/**
 * "۱–۵" when every date falls in one month, otherwise "۲ ماه".
 *
 * Deliberately compact: it sits *inside* a narrow table cell, next to the day
 * count, and the full "۱ تا ۵ آبان" phrasing is in the tooltip.
 */
export function compactSpanLabel(dates: Iterable<string>): string {
  const sorted = [...dates].sort();
  if (!sorted.length) return "";

  const months = new Set(sorted.map((date) => date.slice(0, 7)));
  if (months.size > 1) return `${num.format(months.size)} ماه`;

  const day = (dateString: string) => num.format(Number(dateString.slice(8, 10)));
  const first = day(sorted[0]!);
  const last = day(sorted[sorted.length - 1]!);
  return first === last ? first : `${first}–${last}`;
}

/**
 * "۱ تا ۱۵ آبان ۱۴۰۴" style spans for a set of dates.
 *
 * A service that only appears on scattered days is exactly the case worth
 * calling out, so contiguous days are merged into one span and the rest are
 * listed separately.
 */
export function describeDateSpans(dates: Iterable<string>): string {
  const sorted = [...dates].sort();
  if (!sorted.length) return "";

  const spans: { start: string; end: string }[] = [];
  for (const dateString of sorted) {
    const last = spans[spans.length - 1];
    if (!last) {
      spans.push({ start: dateString, end: dateString });
      continue;
    }
    const next = moment(last.end, "jYYYY/jMM/jDD").add(1, "day").format("jYYYY/jMM/jDD");
    if (next === dateString) last.end = dateString;
    else spans.push({ start: dateString, end: dateString });
  }

  return spans
    .map(({ start, end }) =>
      start === end
        ? formatJalali(start)
        : `${formatJalali(start)} تا ${formatJalali(end)}`,
    )
    .join("، ");
}

function MonthGrid({
  monthKey,
  entry,
  onPickDay,
}: {
  monthKey: string;
  entry: ServiceDailyIndex;
  onPickDay: (dateString: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  // `monthKey` is `YYYY/MM`. Start from day 1 before moving the year/month, so a
  // month switch can never overflow through a short month and land one month on.
  const anchor = useMemo(() => {
    const [year, month] = monthKey.split("/").map(Number);
    return moment()
      .locale("fa")
      .startOf("jMonth")
      .jYear(year)
      .jMonth((month ?? 1) - 1)
      .startOf("jMonth")
      .add(offset, "jMonth");
  }, [monthKey, offset]);

  const days = useMemo(() => getMonthDays(anchor), [anchor]);
  const viewMonth = anchor.jMonth();
  const viewYear = anchor.jYear();

  const filled = days.filter(
    (day) => day.jMonth() === viewMonth && entry.dates.has(day.format("jYYYY/jMM/jDD")),
  ).length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => setOffset((value) => value + 1)}
          className="inline-flex size-7 items-center justify-center rounded-md text-primary/60 transition-colors hover:bg-primary/5 hover:text-primary"
          aria-label="ماه بعد"
        >
          <ChevronRightIcon className="size-3.5" />
        </button>

        <p className="text-[11px] font-medium tabular-nums text-primary">
          {MONTHS[viewMonth]} {num.format(viewYear)}
        </p>

        <button
          type="button"
          onClick={() => setOffset((value) => value - 1)}
          className="inline-flex size-7 items-center justify-center rounded-md text-primary/60 transition-colors hover:bg-primary/5 hover:text-primary"
          aria-label="ماه قبل"
        >
          <ChevronLeftIcon className="size-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((day) => (
          <span key={day} className="pb-0.5 text-[10px] font-medium text-primary/50">
            {day}
          </span>
        ))}

        {days.map((day) => {
          const dateString = day.format("jYYYY/jMM/jDD");
          const inMonth = day.jMonth() === viewMonth;
          const row = entry.byDate.get(dateString);
          const hasData = inMonth && Boolean(row);

          return (
            <button
              key={dateString}
              type="button"
              disabled={!hasData}
              onClick={() => onPickDay(dateString)}
              title={
                hasData && row
                  ? `${formatJalali(dateString)} — ورودی ${num.format(row.EntryCount)}، دپو ${num.format(row.DepoCount)}`
                  : formatJalali(dateString)
              }
              className={cn(
                "relative flex min-h-7 flex-col items-center justify-center rounded-md text-[10px] tabular-nums transition-colors",
                inMonth ? "text-primary" : "text-primary/20",
                hasData && "hover:bg-accent/15 hover:text-accent",
                hasData && "bg-primary/[0.045] font-medium",
                !hasData && "cursor-default",
              )}
            >
              <span>{day.format("jD")}</span>
              <span className="mt-0.5 flex h-1 items-center justify-center">
                {hasData ? (
                  <span className="size-1 rounded-full bg-accent" aria-hidden />
                ) : (
                  <span className="size-1" aria-hidden />
                )}
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-[10px] text-primary/40">
        {filled > 0
          ? `${num.format(filled)} روز دارای داده در این ماه`
          : "این ماه داده‌ای برای این فعالیت ندارد."}
      </p>
    </div>
  );
}

export function DepoCoverageCalendar({
  serviceName,
  entry,
  loading = false,
  onPickDay,
}: {
  serviceName: string;
  entry: ServiceDailyIndex | undefined;
  /** Daily rows still in flight: show a pulse instead of a misleading "—". */
  loading?: boolean;
  onPickDay: (dateString: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeMonth, setActiveMonth] = useState<string | null>(null);

  const months = entry?.months ?? [];
  const currentMonth = activeMonth && months.includes(activeMonth)
    ? activeMonth
    : months[0];
  const dates = entry?.dates ?? new Set<string>();
  const firstSpan = dates.size ? describeDateSpans(dates) : "";
  const compactSpan = dates.size ? compactSpanLabel(dates) : "";

  if (loading) {
    return (
      <span
        className="inline-block h-[26px] w-16 animate-pulse rounded-md bg-primary/10"
        aria-hidden
      />
    );
  }

  // Nothing to show *and* nothing to open: a dashed em dash reads as "this row
  // had no daily rows at all", which is itself the signal worth spotting.
  if (!months.length || !entry) {
    return (
      <span
        className="inline-flex h-[26px] items-center gap-1 rounded-md border border-dashed border-border-color/20 px-1.5 text-[10px] text-primary/35"
        title="در بازه فعلی داده روزانه‌ای برای این ردیف ثبت نشده است"
      >
        <CalendarDaysIcon className="size-3.5 shrink-0" />
        —
      </span>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          // The span is the fastest read ("only 3 days at the start of the
          // month"), so it is the native tooltip rather than something that
          // needs the popover opened.
          title={firstSpan || undefined}
          className={cn(
            "inline-flex h-[26px] max-w-full flex-col items-center justify-center rounded-md border border-border-color/15 px-1.5 leading-none text-primary/70 transition-colors",
            "hover:border-border-color/35 hover:bg-primary/5 hover:text-primary",
            "data-[state=open]:border-accent/40 data-[state=open]:text-accent",
          )}
          aria-label={
            dates.size
              ? `${num.format(dates.size)} روز دارای داده برای ${serviceName}`
              : `بدون داده روزانه برای ${serviceName}`
          }
        >
          {/* Two 10px lines fit the 38px row; one line would truncate the span. */}
          <span className="flex items-center gap-1 text-[10px] font-medium tabular-nums">
            <CalendarDaysIcon className="size-3 shrink-0" />
            {dates.size ? `${num.format(dates.size)} روز` : "—"}
          </span>
          {compactSpan ? (
            <span className="mt-0.5 text-[9px] tabular-nums text-primary/40">
              {compactSpan}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>

      {months.length > 0 ? (
        <PopoverContent
          align="start"
          sideOffset={6}
          className="w-[260px] border-border-color/15 bg-fourth p-2.5"
        >
          <div className="space-y-2">
            <div className="space-y-0.5">
              <p className="truncate text-[11px] font-medium text-primary">
                {serviceName}
              </p>
              <p className="text-[10px] leading-4 text-primary/40">
                روزهای دارای داده در بازه فعلی؛ با انتخاب یک روز، همان روز
                به‌صورت روزانه نمایش داده می‌شود.
              </p>
              {firstSpan ? (
                <p className="text-[10px] leading-4 text-primary/60">
                  {firstSpan}
                </p>
              ) : null}
            </div>

            {months.length > 1 ? (
              <div className="flex flex-wrap gap-1">
                {months.map((month) => {
                  const [year, monthNumber] = month.split("/").map(Number);
                  return (
                    <button
                      key={month}
                      type="button"
                      onClick={() => setActiveMonth(month)}
                      className={cn(
                        "rounded-md border border-border-color/15 px-1.5 py-0.5 text-[10px] tabular-nums transition-colors hover:bg-primary/5",
                        month === currentMonth
                          ? "border-accent/40 bg-accent/10 text-accent"
                          : "text-primary/60",
                      )}
                    >
                      {MONTHS[(monthNumber ?? 1) - 1]} {yearNum.format(year)}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {currentMonth ? (
              <MonthGrid
                key={currentMonth}
                monthKey={currentMonth}
                entry={entry!}
                onPickDay={(dateString) => {
                  setOpen(false);
                  onPickDay(dateString);
                }}
              />
            ) : null}
          </div>
        </PopoverContent>
      ) : null}
    </Popover>
  );
}
