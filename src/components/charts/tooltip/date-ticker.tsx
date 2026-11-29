"use client";

import { motion, useSpring } from "motion/react";
import { memo, useMemo, useRef } from "react";

const TICKER_ITEM_HEIGHT = 24;
/** Full scroll stacks are skipped above this count — single label + instant updates. */
const COMPACT_TICKER_THRESHOLD = 60;

/**
 * `Month Day` shape produced by `shortDateFmt` (e.g. `Nov 12`).
 * Bar charts also feed category names through this ticker (e.g. Persian service
 * names), and those must not be split on their spaces.
 */
const DATE_LABEL_PATTERN = /^(\S+)\s+(\d{1,2})$/;

function parseDateLabel(label: string): { month: string; day: string } | null {
  const match = DATE_LABEL_PATTERN.exec(label.trim());
  if (!match?.[1] || !match[2]) {
    return null;
  }
  return { month: match[1], day: match[2] };
}

export interface DateTickerProps {
  currentIndex: number;
  labels: string[];
  visible: boolean;
}

/**
 * Whole-label pill. `dir="auto"` keeps RTL category names (Persian) in their
 * natural word order instead of inheriting the plot's `dir="ltr"`.
 */
const DateTickerSingle = memo(function DateTickerSingle({
  label,
}: {
  label: string;
}) {
  return (
    <div className="overflow-hidden rounded-full bg-zinc-900 px-4 py-1 text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
      <div className="flex h-6 items-center justify-center">
        <span className="whitespace-nowrap font-medium text-sm" dir="auto">
          {label}
        </span>
      </div>
    </div>
  );
});
DateTickerSingle.displayName = "DateTickerSingle";

interface ParsedDateLabel {
  month: string;
  day: string;
  key: string;
}

/**
 * Returns the split date labels, or `null` when the labels are not dates
 * (bar-chart category names, e.g. Persian service names).
 */
function parseDateLabels(labels: string[]): ParsedDateLabel[] | null {
  const parsed: ParsedDateLabel[] = [];
  for (const [index, label] of labels.entries()) {
    const parts = parseDateLabel(label);
    if (!parts) {
      return null;
    }
    parsed.push({ ...parts, key: `${label}::${index}` });
  }
  return parsed;
}

/** Scroll-stack pill for `Month Day` labels (time-series charts only). */
const DateTickerInner = memo(function DateTickerInner({
  currentIndex,
  parsedLabels,
}: {
  currentIndex: number;
  parsedLabels: ParsedDateLabel[];
}) {
  // Month segments: one entry per consecutive run (Jan → Feb → …), keyed by start index
  const monthSegments = useMemo(() => {
    const segments: { month: string; key: string; startIndex: number }[] = [];

    parsedLabels.forEach((label, index) => {
      const prev = segments.at(-1);
      if (!prev || prev.month !== label.month) {
        segments.push({
          month: label.month,
          key: `${label.month}-${index}`,
          startIndex: index,
        });
      }
    });

    return segments;
  }, [parsedLabels]);

  // Index into monthSegments for the current data point
  const currentMonthIndex = useMemo(() => {
    if (currentIndex < 0 || currentIndex >= parsedLabels.length) {
      return 0;
    }
    for (let i = monthSegments.length - 1; i >= 0; i--) {
      const segment = monthSegments[i];
      if (segment && segment.startIndex <= currentIndex) {
        return i;
      }
    }
    return 0;
  }, [currentIndex, parsedLabels.length, monthSegments]);

  // Track previous month index
  const prevMonthIndexRef = useRef(-1);

  // Animated Y offsets
  const dayY = useSpring(0, { stiffness: 400, damping: 35 });
  const monthY = useSpring(0, { stiffness: 400, damping: 35 });

  dayY.set(-currentIndex * TICKER_ITEM_HEIGHT);

  if (currentMonthIndex >= 0) {
    const isFirstRender = prevMonthIndexRef.current === -1;
    const monthChanged = prevMonthIndexRef.current !== currentMonthIndex;
    if (isFirstRender || monthChanged) {
      monthY.set(-currentMonthIndex * TICKER_ITEM_HEIGHT);
      prevMonthIndexRef.current = currentMonthIndex;
    }
  }

  return (
    <div className="overflow-hidden rounded-full bg-zinc-900 px-4 py-1 text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
      <div className="relative h-6 overflow-hidden">
        <div className="flex items-center justify-center gap-1">
          {/* Month stack */}
          <div className="relative h-6 overflow-hidden">
            <motion.div className="flex flex-col" style={{ y: monthY }}>
              {monthSegments.map((segment) => (
                <div
                  className="flex h-6 shrink-0 items-center justify-center"
                  key={segment.key}
                >
                  <span className="whitespace-nowrap font-medium text-sm">
                    {segment.month}
                  </span>
                </div>
              ))}
            </motion.div>
          </div>

          {/* Day stack */}
          <div className="relative h-6 overflow-hidden">
            <motion.div className="flex flex-col" style={{ y: dayY }}>
              {parsedLabels.map((label) => (
                <div
                  className="flex h-6 shrink-0 items-center justify-center"
                  key={label.key}
                >
                  <span className="whitespace-nowrap font-medium text-sm">
                    {label.day}
                  </span>
                </div>
              ))}
            </motion.div>
          </div>
        </div>
      </div>
    </div>
  );
});
DateTickerInner.displayName = "DateTickerInner";

/**
 * Rolling stack for non-date labels (bar-chart categories: service names,
 * cities, …). Same spring roll as `DateTickerInner`, but each row holds the
 * whole label so Persian word order is never split/reversed.
 */
const DateTickerCategory = memo(function DateTickerCategory({
  currentIndex,
  labels,
}: Omit<DateTickerProps, "visible">) {
  const y = useSpring(0, { stiffness: 400, damping: 35 });

  y.set(-currentIndex * TICKER_ITEM_HEIGHT);

  return (
    <div className="overflow-hidden rounded-full bg-zinc-900 px-4 py-1 text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
      <div className="relative h-6 overflow-hidden">
        <motion.div className="flex flex-col" style={{ y }}>
          {labels.map((label, index) => (
            <div
              className="flex h-6 shrink-0 items-center justify-center"
              key={`${label}::${index}`}
            >
              <span className="whitespace-nowrap font-medium text-sm" dir="auto">
                {label}
              </span>
            </div>
          ))}
        </motion.div>
      </div>
    </div>
  );
});
DateTickerCategory.displayName = "DateTickerCategory";

const DateTickerResolved = memo(function DateTickerResolved({
  currentIndex,
  labels,
}: Omit<DateTickerProps, "visible">) {
  const parsedLabels = useMemo(() => parseDateLabels(labels), [labels]);

  // Very dense series: skip the long stack, just swap the label.
  if (labels.length > COMPACT_TICKER_THRESHOLD) {
    return <DateTickerSingle label={labels[currentIndex] ?? labels[0] ?? ""} />;
  }

  if (!parsedLabels) {
    return (
      <DateTickerCategory currentIndex={currentIndex} labels={labels} />
    );
  }

  return (
    <DateTickerInner currentIndex={currentIndex} parsedLabels={parsedLabels} />
  );
});
DateTickerResolved.displayName = "DateTickerResolved";

export function DateTicker({ currentIndex, labels, visible }: DateTickerProps) {
  // Only `Month Day` labels get the scroll-stack treatment; category labels
  // (service names, cities, …) are shown whole so RTL word order stays intact.
  if (!visible || labels.length === 0) {
    return null;
  }

  return <DateTickerResolved currentIndex={currentIndex} labels={labels} />;
}

DateTicker.displayName = "DateTicker";

export default DateTicker;
