import React from "react";

/**
 * Placeholder for a `ChartPieLabel` card.
 *
 * It has to match the real chart's box exactly, because `DepoSummary` swaps one
 * for the other on every filter change. The real component renders a fixed
 * 200×200 donor circle plus a legend band reserved with `min-h-[9.75rem]`, so a
 * short skeleton here would shrink the document and let the browser clamp
 * `window.scrollY` — which reads to the user as the page jumping.
 *
 * Dimensions are literal (`w-[200px]` / `min-h-[9.75rem]`) rather than imported
 * from the chart so this file stays dependency-free; keep them in sync with
 * `CHART_SIZE` / `LEGEND_MIN_HEIGHT_CLASS` in
 * `~/components/shadcn/charts/pie/pie-chart-label`.
 */
export default function DepoSkeletonLoading() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-3" aria-hidden>
      <div className="mx-auto flex h-[200px] w-[200px] shrink-0 animate-pulse items-center justify-center rounded-full bg-primary/5">
        <div className="size-[120px] rounded-full bg-secondary/60" />
      </div>

      <div className="min-h-[9.75rem] w-full animate-pulse space-y-2">
        <div className="h-4 w-full rounded bg-primary/5" />
        <div className="h-4 w-full rounded bg-primary/5" />
        <div className="h-4 w-2/3 rounded bg-primary/5" />
      </div>
    </div>
  );
}
