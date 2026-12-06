/**
 * KPI strip + Bklit charts for the users-sync page.
 *
 * All numbers come from the same `syncUsers.list` response the table uses, so
 * the cards, charts and grid can never disagree: they are computed server-side
 * over the whole filtered set, and the table only holds one page.
 *
 * The charts are Bklit components vendored under `~/components/charts` (bar,
 * grid, axes, tooltip, pie). The repo intentionally ships no Bklit AreaChart,
 * so the six-month presence trend is a stacked bar chart: charged presence and
 * overtime stack to the same total the old area chart drew.
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar } from "~/components/charts/bar";
import { BarChart } from "~/components/charts/bar-chart";
import { BarXAxis } from "~/components/charts/bar-x-axis";
import { BarYAxis } from "~/components/charts/bar-y-axis";
import { Grid } from "~/components/charts/grid";
import {
  Legend,
  LegendItem,
  LegendLabel,
  LegendMarker,
  LegendValue,
} from "~/components/charts/legend";
import { PieCenter } from "~/components/charts/pie-center";
import { PieChart } from "~/components/charts/pie-chart";
import type { PieData } from "~/components/charts/pie-context";
import { PieSlice } from "~/components/charts/pie-slice";
import { ChartTooltip, TooltipContent } from "~/components/charts/tooltip";
import { YAxis } from "~/components/charts/y-axis";
import { cn } from "~/lib/utils";
import type {
  PresenceTrendPoint,
  SummaryCount,
  SyncUsersListResponse,
} from "~/server/sync-users/service";

const num = new Intl.NumberFormat("fa-IR");

const HRS_COLOR = "#820341";
const CONTRACT_COLOR = "#0f766e";
const SERIES_COLOR = "#820341";
const SECONDARY_SERIES = "#b07a2a";

const CHART_COLORS = [
  "#820341",
  "#0f766e",
  "#b07a2a",
  "#4c1d95",
  "#0369a1",
  "#9f1239",
  "#3f6212",
  "#7c2d12",
  "#1e3a8a",
  "#831843",
];

function minutesToHours(minutes: number): number {
  return Math.round((minutes / 60) * 10) / 10;
}

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/**
 * Skullet hint: draw this subtree as one solid block instead of measuring its
 * text. Charts are SVG, which skullet hides leaf-by-leaf and cannot turn into
 * bars, so a loading chart would otherwise be blank; this makes the skeleton
 * fill exactly the plot area the chart will occupy.
 */
const SKULLET_BLOCK = { "skullet-block": "" } as const;

function toFa(value: string | number): string {
  return String(value).replace(/\d/gu, (digit) => FA_DIGITS[Number(digit)]!);
}

/** `HH:MM` with every digit Persian — mixing fa thousands separators with
 * Latin minutes (`۵٬۷۰۶:29`) reads as a typo. */
function formatClock(minutes: number): string {
  const total = Math.max(0, Math.trunc(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return `${num.format(hours)}:${toFa(String(rest).padStart(2, "0"))}`;
}

/** Bklit's enter animations are decorative; honour the OS preference. */
function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduceMotion(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return reduceMotion;
}

export function KpiCard({
  title,
  value,
  hint,
  tone,
}: {
  title: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border-color/10 bg-fourth p-3">
      <p className="text-[11px] text-primary/50">{title}</p>
      <p className={cn("truncate text-lg font-semibold tabular-nums", tone)}>
        {value}
      </p>
      {hint ? (
        <p className="truncate text-[11px] leading-4 text-primary/35">{hint}</p>
      ) : null}
    </div>
  );
}

function ChartFrame({
  title,
  subtitle,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col rounded-xl border border-border-color/10 bg-fourth p-3",
        className,
      )}
    >
      <header className="mb-2 shrink-0">
        <h2 className="text-xs font-medium text-primary/75">{title}</h2>
        {subtitle ? (
          <p className="text-[11px] leading-4 text-primary/35">{subtitle}</p>
        ) : null}
      </header>
      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
}

/**
 * Fixed chart height. Charts sit in a capped analysis band above a virtualized
 * grid, so they must not be free to grow: every extra pixel here is a pixel the
 * table cannot use.
 */
const CHART_H_CLASS = "h-[172px]";

/** «آذر 1405» → «آذر» for a six-point x-axis. */
function shortMonth(value: string): string {
  return value.split(" ")[0] ?? "";
}

/** 130000 → «۱۳۰k» so the trend's y-axis stays inside a narrow card. */
function compactHours(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value) < 1000) return num.format(value);
  return `${num.format(Math.round(value / 1000))}k`;
}

type CategoryRow = { label: string; count: number };

/**
 * Six busiest provinces / roles.
 *
 * The full label stays the band-scale key: Bklit keys bars by category, so a
 * truncated category would collide for two names sharing a prefix. Long names
 * are cut by CSS in `BarYAxis` (which truncates at its column width) and the
 * tooltip shows the whole value.
 */
function toCategoryRows(items: SummaryCount[] | undefined): CategoryRow[] {
  return (items ?? []).slice(0, 6).map((item) => ({
    label: item.label,
    count: item.count,
  }));
}

/**
 * Horizontal Bklit bars: one row per category, so long Persian province and
 * role names stay readable. `BarYAxis` owns the category labels; the tooltip
 * repeats the untruncated label and the exact count.
 */
function CategoryBarsCard({
  title,
  subtitle,
  items,
  color,
  valueLabel,
}: {
  title: string;
  subtitle: string;
  items: SummaryCount[] | undefined;
  color: string;
  valueLabel: string;
}) {
  const reduceMotion = useReduceMotion();
  const rows = useMemo(() => toCategoryRows(items), [items]);

  return (
    <ChartFrame subtitle={subtitle} title={title}>
      {rows.length === 0 ? (
        <EmptyChart />
      ) : (
        <div
          aria-label={title}
          className={cn("w-full", CHART_H_CLASS)}
          dir="ltr"
          role="img"
          {...SKULLET_BLOCK}
        >
          <BarChart
            barGap={0.34}
            className="h-full w-full"
            data={rows}
            margin={{ top: 4, right: 10, bottom: 4, left: 88 }}
            orientation="horizontal"
            xDataKey="label"
          >
            <Grid
              fadeVertical
              horizontal={false}
              numTicksColumns={4}
              vertical
            />
            <Bar
              animate={!reduceMotion}
              dataKey="count"
              fill={color}
              lineCap={3}
              stroke={color}
            />
            <BarYAxis labelMaxWidth={76} />
            <ChartTooltip
              content={({ point }) => (
                <TooltipContent
                  rows={[
                    {
                      color,
                      label: valueLabel,
                      value: num.format(Number(point.count) || 0),
                    },
                  ]}
                  title={String(point.label ?? "")}
                />
              )}
              showCrosshair={false}
              showDatePill={false}
              showDots={false}
            />
          </BarChart>
        </div>
      )}
    </ChartFrame>
  );
}

type TrendRow = {
  shortLabel: string;
  label: string;
  charged: number;
  overtime: number;
  total: number;
};

/**
 * Six-month presence trend as stacked Bklit bars: charged presence + overtime
 * stack to the month's total, which is what the old area chart plotted.
 */
function PresenceTrendCard({
  trend,
}: {
  trend: PresenceTrendPoint[] | undefined;
}) {
  const reduceMotion = useReduceMotion();
  const rows = useMemo<TrendRow[]>(() => {
    const mapped = (trend ?? []).map((point) => {
      const charged = minutesToHours(point.chargedMinutes);
      const overtime = minutesToHours(point.overTimeMinutes);
      return {
        // Month names repeat across years; a 6-month window can't repeat one,
        // but fall back to the full label if it ever does so band keys stay
        // unique.
        shortLabel: shortMonth(point.label),
        label: point.label,
        charged,
        overtime,
        total: Math.round((charged + overtime) * 10) / 10,
      };
    });
    const counts = new Map<string, number>();
    for (const row of mapped) {
      counts.set(row.shortLabel, (counts.get(row.shortLabel) ?? 0) + 1);
    }
    return mapped.map((row) =>
      (counts.get(row.shortLabel) ?? 0) > 1
        ? { ...row, shortLabel: row.label }
        : row,
    );
  }, [trend]);

  return (
    <ChartFrame
      subtitle="ساعت — حضور موظف + اضافه‌کار"
      title="روند ۶ ماهه حضور HRS"
    >
      {rows.length === 0 ? (
        <EmptyChart />
      ) : (
        <div className={cn("flex flex-col", CHART_H_CLASS)}>
          <ul
            className="flex shrink-0 items-center justify-center gap-3 pb-0.5 text-[10px] text-primary/45"
            dir="rtl"
          >
            <li className="flex items-center gap-1">
              <span
                aria-hidden
                className="inline-block size-2 rounded-full"
                style={{ background: SERIES_COLOR }}
              />
              حضور موظف
            </li>
            <li className="flex items-center gap-1">
              <span
                aria-hidden
                className="inline-block size-2 rounded-full"
                style={{ background: SECONDARY_SERIES }}
              />
              اضافه‌کار
            </li>
          </ul>
          <div
            aria-label="روند حضور"
            className="min-h-0 flex-1"
            dir="ltr"
            role="img"
            {...SKULLET_BLOCK}
          >
            <BarChart
              barGap={0.34}
              className="h-full w-full"
              data={rows}
              margin={{ top: 4, right: 8, bottom: 30, left: 42 }}
              stacked
              stackGap={2}
              xDataKey="shortLabel"
            >
              <Grid fadeHorizontal horizontal numTicksRows={4} />
              <Bar
                animate={!reduceMotion}
                dataKey="charged"
                fill={SERIES_COLOR}
                lineCap={3}
                stackGap={2}
                stroke={SERIES_COLOR}
              />
              <Bar
                animate={!reduceMotion}
                dataKey="overtime"
                fill={SECONDARY_SERIES}
                lineCap={3}
                stackGap={2}
                stroke={SECONDARY_SERIES}
              />
              <YAxis formatValue={compactHours} numTicks={4} />
              <BarXAxis showAllLabels />
              <ChartTooltip
                content={({ point }) => (
                  <TooltipContent
                    rows={[
                      {
                        color: SERIES_COLOR,
                        label: "حضور موظف",
                        value: `${num.format(Number(point.charged) || 0)} ساعت`,
                      },
                      {
                        color: SECONDARY_SERIES,
                        label: "اضافه‌کار",
                        value: `${num.format(
                          Number(point.overtime) || 0,
                        )} ساعت`,
                      },
                      {
                        color: "var(--chart-foreground-muted)",
                        label: "جمع ماه",
                        value: `${num.format(Number(point.total) || 0)} ساعت`,
                      },
                    ]}
                    title={String(point.label ?? "")}
                  />
                )}
                showCrosshair={false}
                showDatePill={false}
                showDots={false}
              />
            </BarChart>
          </div>
        </div>
      )}
    </ChartFrame>
  );
}

/**
 * HRS vs contract-only split as a Bklit donut. Hovering a slice or its legend
 * row moves the page's one hover index, so centre value and legend stay in
 * sync; the project-type chips stay underneath as they were.
 */
function SourceSplitCard({
  data,
  projects,
}: {
  data: SyncUsersListResponse | undefined;
  projects: SummaryCount[];
}) {
  const reduceMotion = useReduceMotion();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const total = data?.total ?? 0;
  const pieData = useMemo<PieData[]>(() => {
    const hrs = data?.sourceBreakdown.HRS ?? 0;
    const contract = data?.sourceBreakdown.Contract ?? 0;
    return [
      { label: "HRS", value: hrs, color: HRS_COLOR },
      { label: "فقط قرارداد", value: contract, color: CONTRACT_COLOR },
    ].filter((item) => item.value > 0);
  }, [data?.sourceBreakdown.HRS, data?.sourceBreakdown.Contract]);

  const pieTotal = pieData.reduce((sum, item) => sum + item.value, 0);

  const legendItems = useMemo(
    () =>
      pieData.map((item) => ({
        label: item.label,
        value: item.value,
        color: item.color ?? HRS_COLOR,
        maxValue: pieTotal > 0 ? pieTotal : undefined,
      })),
    [pieData, pieTotal],
  );

  const visibleProjects = projects.slice(0, 4);
  const extraProjects = projects.length - visibleProjects.length;

  // Filtering can drop a slice (e.g. zero contract rows); a stale index would
  // then point past the array and leave the hover state stuck.
  useEffect(() => {
    setHoveredIndex((current) =>
      current !== null && current >= pieData.length ? null : current,
    );
  }, [pieData.length]);

  return (
    <ChartFrame subtitle="ترکیب فیلتر فعلی" title="منبع و نوع پروژه">
      {total === 0 || pieData.length === 0 ? (
        <EmptyChart />
      ) : (
        <div className={cn("flex flex-col gap-1.5", CHART_H_CLASS)}>
          <div className="flex min-h-0 flex-1 items-center gap-1">
            <div className="shrink-0" dir="ltr" {...SKULLET_BLOCK}>
              <PieChart
                cornerRadius={2}
                data={pieData}
                hoverOffset={6}
                hoveredIndex={hoveredIndex}
                innerRadius={42}
                onHoverChange={setHoveredIndex}
                padAngle={0.03}
                size={124}
              >
                {pieData.map((item, index) => (
                  <PieSlice
                    key={item.label}
                    animate={!reduceMotion}
                    hoverEffect={reduceMotion ? "none" : "grow"}
                    index={index}
                    showGlow={!reduceMotion}
                  />
                ))}
                <PieCenter defaultLabel="کل کاربران">
                  {({ value, label }) => (
                    <div className="flex flex-col items-center justify-center text-center">
                      <span className="text-sm font-semibold tabular-nums text-primary">
                        {num.format(value)}
                      </span>
                      <span className="max-w-full truncate text-[10px] text-primary/45">
                        {label}
                      </span>
                    </div>
                  )}
                </PieCenter>
              </PieChart>
            </div>

            {/* The row is LTR so the donut sits on the left; the legend itself
                switches back to RTL so its marker leads on the right. */}
            <div className="min-w-0 flex-1" dir="rtl">
              <Legend
                className="w-full gap-0.5"
                hoveredIndex={hoveredIndex}
                items={legendItems}
                onHoverChange={setHoveredIndex}
              >
                <LegendItem className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 px-1 py-0.5">
                  <LegendMarker className="size-2" />
                  <LegendLabel className="truncate text-[11px] font-normal" />
                  <LegendValue
                    className="text-[11px] tabular-nums"
                    formatPercentage={(percentage) =>
                      `${num.format(Math.round(percentage))}٪`
                    }
                    formatValue={(value) => num.format(value)}
                    showPercentage
                  />
                </LegendItem>
              </Legend>
            </div>
          </div>

          {visibleProjects.length > 0 ? (
            <div
              className="flex shrink-0 flex-wrap items-center gap-1 border-t border-border-color/10 pt-1.5"
              dir="rtl"
            >
              <span className="text-[10px] text-primary/35">نوع پروژه:</span>
              {visibleProjects.map((project, index) => (
                <span
                  key={project.label}
                  className="inline-flex items-center gap-1 rounded-md bg-primary/5 px-1.5 py-0.5 text-[10px] text-primary/70"
                >
                  <span
                    aria-hidden
                    className="inline-block size-1.5 rounded-full"
                    style={{
                      background: CHART_COLORS[index % CHART_COLORS.length],
                    }}
                  />
                  {project.label}
                  <span className="tabular-nums text-primary/45">
                    {num.format(project.count)}
                  </span>
                </span>
              ))}
              {extraProjects > 0 ? (
                <span className="text-[10px] text-primary/35">
                  +{num.format(extraProjects)}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </ChartFrame>
  );
}

export function SyncUsersKpis({
  data,
  trend,
}: {
  data: SyncUsersListResponse | undefined;
  trend: PresenceTrendPoint[] | undefined;
}) {
  const thisMonth = trend?.at(-1);

  const cards = [
    {
      title: "کل کاربران (همگام)",
      value: data ? num.format(data.total) : "—",
      hint: data
        ? `HRS ${num.format(data.summary.hrsCount)} + قرارداد ${num.format(
            data.summary.contractAdded,
          )}`
        : "در حال خواندن دو دیتابیس…",
    },
    {
      title: "ردیف‌های HRS",
      value: data ? num.format(data.summary.hrsCount) : "—",
      hint: "منبع: AutoNetNNP",
    },
    {
      title: "قرارداد افزوده‌شده",
      value: data ? num.format(data.summary.contractAdded) : "—",
      hint: "بدون هم‌کدی با HRS",
    },
    {
      title: "قرارداد تکراری (حذف‌شده)",
      value: data ? num.format(data.summary.contractSkipped) : "—",
      hint: "کد ملی موجود در HRS — HRS نگه داشته شد",
    },
    {
      title: "اضافه‌کار ماه",
      value: data ? formatClock(data.totals.overTimeMinutes) : "—",
      hint:
        thisMonth && trend
          ? `کل حضور ماه: ${formatClock(thisMonth.totalMinutes)}`
          : "جمع ساعتی HRS",
    },
    {
      title: "حضور موظف ماه",
      value: data ? formatClock(data.totals.chargedMinutes) : "—",
      hint: "جمع ShiftTime (دقیقه → ساعت)",
    },
  ];

  return (
    <div
      className={cn(
        // Six across from 1024px so the strip is one row and leaves height for
        // the grid; two/three columns only on genuinely narrow sheets.
        "grid shrink-0 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6",
      )}
    >
      {cards.map((card) => (
        <KpiCard key={card.title} {...card} />
      ))}
    </div>
  );
}

export function SyncUsersCharts({
  data,
  trend,
}: {
  data: SyncUsersListResponse | undefined;
  trend: PresenceTrendPoint[] | undefined;
}) {
  const projects = data?.facets.projectTypes ?? [];

  return (
    <div className="grid shrink-0 gap-2 md:grid-cols-2 xl:grid-cols-4">
      <CategoryBarsCard
        color={HRS_COLOR}
        items={data?.facets.provinces}
        subtitle="۶ استان پرتعداد در فیلتر فعلی"
        title="کاربران به تفکیک استان"
        valueLabel="نفر"
      />
      <CategoryBarsCard
        color={SECONDARY_SERIES}
        items={data?.facets.roles}
        subtitle="۶ سمت پرتعداد پس از نگاشت HRS و RAMP"
        title="سمت‌ها"
        valueLabel="نفر"
      />
      <PresenceTrendCard trend={trend} />
      <SourceSplitCard data={data} projects={projects} />
    </div>
  );
}

function EmptyChart() {
  return (
    <div
      className={cn(
        "flex items-center justify-center text-xs text-primary/35",
        CHART_H_CLASS,
      )}
    >
      داده‌ای برای این فیلتر نیست.
    </div>
  );
}
