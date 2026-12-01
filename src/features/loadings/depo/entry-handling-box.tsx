import React from "react";

/**
 * Placeholder for the "ورودی و رسیدگی" pie cards.
 *
 * Mirrors `ChartPieLabel`'s fixed 200×200 plot plus its reserved legend band so
 * a filter reload does not change the card's height — a shorter skeleton
 * shrinks the document mid-load and the browser then clamps the scroll position,
 * which is the "page jumps" symptom on this screen.
 *
 * Keep the literals in sync with `CHART_SIZE` / `LEGEND_MIN_HEIGHT_CLASS` in
 * `~/components/shadcn/charts/pie/pie-chart-label`.
 */
export default function EntryHandlingSkeletonLoading() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-3" aria-hidden>
      <div className="mx-auto flex h-[200px] w-[200px] shrink-0 animate-pulse items-center justify-center rounded-full bg-primary/5">
        <div className="size-[120px] rounded-full bg-secondary/60" />
      </div>

      <div className="min-h-[9.75rem] w-full animate-pulse space-y-2">
        <div className="h-4 w-full rounded bg-primary/5" />
        <div className="h-4 w-full rounded bg-primary/5" />
        <div className="h-4 w-1/2 rounded bg-primary/5" />
      </div>
    </div>
  );
}
