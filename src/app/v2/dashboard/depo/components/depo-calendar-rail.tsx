"use client";

/**
 * Month rail for the depo page, modelled on `PersonnelCalendarRail`.
 *
 * The personnel chart lets you pick a month and then *see* which days that month
 * actually has performance in. The depo table had no equivalent: in monthly mode
 * one row collapsed the whole month, so a service name that only existed for
 * three days looked identical to one present every day.
 *
 * This rail is that missing view. It reads the same `/depo/daily` rows the
 * coverage column uses, so it costs no extra request:
 *
 *   - a filled cell means "at least one service had data that day"
 *   - the dot row shows how many services had data on that day
 *   - the service selector narrows the calendar to a single service, which is
 *     the "is this service name only around for a few days?" question
 *   - clicking a day selects that day (daily period) for the whole page
 *
 * It is deliberately read-only about the period: the toolbar's calendar owns
 * the filter, this rail only drills in.
 */
import { useEffect, useMemo, useState } from "react";
import moment, { type Moment } from "jalali-moment";
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from "lucide-react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/beui";
import { LinearEmptyState } from "~/components/linear-shell";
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

const num = new Intl.NumberFormat("fa-IR");
/** Years must never be grouped: `۱٬۴۰۴` is wrong, `۱۴۰۴` is right. */
const yearNum = new Intl.NumberFormat("fa-IR", { useGrouping: false });

/**
 * Days of a Jalali month, padded to whole weeks so the grid never shifts.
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

type DayStats = {
  /** Distinct services with data on this day. */
  services: number;
  EntryCount: number;
  Capicity: number;
  DepoCount: number;
};

/**
 * Per-day totals, optionally restricted to one service.
 *
 * `service` is `null` for "all services", which is the default view: it answers
 * "which days does this range actually cover", the question that a monthly
 * aggregate cannot.
 */
function buildDayStats(
  rows: DepoDailyRow[] | undefined,
  service: string | null,
): Map<string, DayStats> {
  const stats = new Map<string, DayStats>();
  const seenServices = new Map<string, Set<string>>();

  for (const row of rows ?? []) {
    if (!row.Start_Date) continue;
    if (service && row.ServiceName !== service) continue;

    const entry = stats.get(row.Start_Date) ?? {
      services: 0,
      EntryCount: 0,
      Capicity: 0,
      DepoCount: 0,
    };
    entry.EntryCount += row.EntryCount;
    entry.Capicity += row.Capicity;
    entry.DepoCount += row.DepoCount;

    const services = seenServices.get(row.Start_Date) ?? new Set<string>();
    services.add(row.ServiceName);
    seenServices.set(row.Start_Date, services);
    entry.services = services.size;

    stats.set(row.Start_Date, entry);
  }

  return stats;
}

export function DepoCalendarRail({
  rows,
  services,
  dates,
  period,
  loading,
  onPickDay,
}: {
  rows: DepoDailyRow[] | undefined;
  /** The services present in the current filtered set, for the selector. */
  services: string[];
  /** Currently selected months (`jYYYY/MM/DD` of the first day of each). */
  dates: string[];
  period: "روزانه" | "هفتگی" | "ماهانه";
  loading?: boolean;
  onPickDay: (dateString: string) => void;
}) {
  const [service, setService] = useState<string>("");
  const [offset, setOffset] = useState(0);

  /**
   * Selected-range key. The rail's own month offset is a *navigation* state over
   * one range, so it has to snap back to the range's first month whenever the
   * range changes — otherwise the user switches to Mehr and the rail is still
   * showing Azar from the previous browsing.
   */
  const rangeKey = dates[0] ?? "";

  /**
   * The rail anchors on the first selected month. `dates` from the toolbar is
   * the list of month-first days in monthly mode, or the range ends in weekly
   * mode, so the first entry is always a sane anchor.
   */
  const anchor = useMemo(() => {
    const first = dates[0];
    const parsed = first ? moment(first, "jYYYY/jMM/jDD") : null;
    const base =
      parsed && parsed.isValid()
        ? parsed.clone().startOf("jMonth")
        : moment().locale("fa").startOf("jMonth");
    return base.add(offset, "jMonth");
    // `rangeKey` is listed so a new range re-derives the anchor; `offset` is a
    // deliberate *extra* delta layered on top of the range's own first month.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, offset]);

  const dayStats = useMemo(
    () => buildDayStats(rows, service || null),
    [rows, service],
  );

  const monthDays = useMemo(() => getMonthDays(anchor), [anchor]);
  const viewMonth = anchor.jMonth();
  const viewYear = anchor.jYear();

  /**
   * Services actually present in the range, not the full facet list. The rail's
   * service selector should only offer what has daily rows, otherwise picking a
   * service that had none in this range yields an empty calendar with no
   * explanation.
   */
  const availableServices = useMemo(() => {
    const present = new Set((rows ?? []).map((row) => row.ServiceName));
    const ordered = services.filter((name) => present.has(name));
    // Fall back to whatever arrived unsorted if the facets have not loaded yet.
    return ordered.length ? ordered : [...present].sort();
  }, [rows, services]);

  // A service selected here can vanish when the page's filters change; keeping
  // it selected would pin the rail to an empty calendar with no visible cause.
  useEffect(() => {
    if (!service) return;
    if (availableServices.includes(service)) return;
    setService("");
  }, [service, availableServices]);

  const coveredDays = monthDays.filter(
    (day) =>
      day.jMonth() === viewMonth && dayStats.has(day.format("jYYYY/jMM/jDD")),
  );

  const maxServices = Math.max(
    1,
    ...monthDays.map(
      (day) => dayStats.get(day.format("jYYYY/jMM/jDD"))?.services ?? 0,
    ),
  );

  const triggerClass =
    "h-8 min-w-0 rounded-lg border border-border-color/20 bg-third px-2 text-[11px] font-medium tabular-nums text-primary";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-fourth" dir="rtl">
      <div className="shrink-0 space-y-1 border-b border-border-color/10 p-3">
        <div className="flex items-center gap-1.5 text-sm font-medium text-primary">
          <CalendarDaysIcon className="size-4 text-primary/60" />
          تقویم داده‌ها
        </div>
        <p className="text-[11px] leading-4 text-primary/45">
          {period === "ماهانه"
            ? "کدام روزهای این ماه واقعاً داده دارند؛ کلیک روی روز، همان روز را نمایش می‌دهد."
            : "کدام روزهای این بازه واقعاً داده دارند؛ کلیک روی روز، همان روز را نمایش می‌دهد."}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="flex flex-col gap-3">
          <Select
            value={service || "__all__"}
            onValueChange={(value) => setService(value === "__all__" ? "" : value)}
          >
            <SelectTrigger aria-label="نوع فعالیت" className={triggerClass}>
              <SelectValue placeholder="همه فعالیت‌ها" />
            </SelectTrigger>
            <SelectContent className="border-border-color/20 bg-third text-primary">
              <SelectItem value="__all__" className="text-[11px]">
                همه فعالیت‌ها
              </SelectItem>
              {availableServices.map((name) => (
                <SelectItem key={name} value={name} className="text-[11px]">
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setOffset((value) => value + 1)}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border-color/20 bg-third text-primary/70 transition-colors hover:border-border-color/35 hover:text-primary"
              aria-label="ماه بعد"
            >
              <ChevronRightIcon className="size-4" />
            </button>

            <div className="min-w-0 flex-1 rounded-lg border border-border-color/20 bg-third px-2 py-1.5 text-center text-[11px] font-medium tabular-nums text-primary">
              {MONTHS[viewMonth]} {yearNum.format(viewYear)}
            </div>

            <button
              type="button"
              onClick={() => setOffset((value) => value - 1)}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-border-color/20 bg-third text-primary/70 transition-colors hover:border-border-color/35 hover:text-primary"
              aria-label="ماه قبل"
            >
              <ChevronLeftIcon className="size-4" />
            </button>
          </div>

          {loading ? (
            <div className="grid grid-cols-7 gap-0.5">
              {Array.from({ length: 35 }).map((_, index) => (
                <span
                  key={index}
                  className="min-h-9 animate-pulse rounded-lg bg-primary/5"
                />
              ))}
            </div>
          ) : !rows?.length ? (
            <LinearEmptyState
              icon={CalendarDaysIcon}
              title="داده روزانه‌ای نیست"
              description="برای این بازه ردیف روزانه‌ای ثبت نشده است. بازه را تغییر دهید یا فیلترها را بازتر کنید."
              className="py-6"
            />
          ) : (
            <>
              <div className="rounded-xl border border-border-color/15 bg-third/70 p-2">
                <div className="grid grid-cols-7 gap-0.5 text-center">
                  {WEEKDAYS.map((day) => (
                    <span
                      key={day}
                      className="pb-1 text-[11px] font-medium text-primary/70"
                    >
                      {day}
                    </span>
                  ))}

                  {monthDays.map((day) => {
                    const dateString = day.format("jYYYY/jMM/jDD");
                    const inMonth = day.jMonth() === viewMonth;
                    const stats = dayStats.get(dateString);
                    const canPick = inMonth && Boolean(stats);
                    // Intensity by how much of the selected scope was active;
                    // a day with one of five services should not read the same
                    // as a day with all five.
                    const ratio = stats ? stats.services / maxServices : 0;

                    return (
                      <button
                        key={dateString}
                        type="button"
                        disabled={!canPick}
                        onClick={() => onPickDay(dateString)}
                        title={
                          stats
                            ? `${num.format(stats.services)} فعالیت، ورودی ${num.format(stats.EntryCount)}، دپو ${num.format(stats.DepoCount)}`
                            : undefined
                        }
                        className={cn(
                          "relative flex min-h-9 flex-col items-center justify-center rounded-lg text-[11px] tabular-nums transition-colors",
                          inMonth ? "text-primary" : "text-primary/25",
                          canPick && "hover:bg-accent/15 hover:text-accent",
                          !inMonth && "cursor-default",
                        )}
                        style={
                          canPick
                            ? {
                                // Token is a `R, G, B` triple, so this needs no
                                // color-mix: intensity scales with how much of
                                // the selected scope had data that day.
                                backgroundColor: `rgba(var(--accent), ${(
                                  0.06 +
                                  ratio * 0.2
                                ).toFixed(3)})`,
                              }
                            : undefined
                        }
                      >
                        <span>{day.format("jD")}</span>
                        <span className="mt-0.5 flex h-1.5 items-center justify-center">
                          {stats ? (
                            <span className="size-1.5 rounded-full bg-accent" aria-hidden />
                          ) : (
                            <span className="size-1.5" aria-hidden />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-border-color/15 bg-third px-2.5 py-2 text-[11px] text-primary/70">
                <span className="tabular-nums font-medium text-primary">
                  {num.format(coveredDays.length)}
                </span>{" "}
                روز دارای داده در {MONTHS[viewMonth]}
                {service ? (
                  <>
                    {" "}
                    <span className="text-primary/45">— {service}</span>
                  </>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-[11px] text-primary/60">
                <span className="inline-flex items-center gap-1">
                  <span
                    className="size-2 rounded"
                    style={{ backgroundColor: "rgba(var(--accent), 0.08)" }}
                  />
                  داده کم
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    className="size-2 rounded"
                    style={{ backgroundColor: "rgba(var(--accent), 0.26)" }}
                  />
                  داده زیاد
                </span>
              </div>

              {period !== "روزانه" ? (
                <p className="text-[10px] leading-4 text-primary/40">
                  کلیک روی هر روز، بازه را به همان روز تغییر می‌دهد.
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
