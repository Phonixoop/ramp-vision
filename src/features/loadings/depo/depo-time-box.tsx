import React from "react";

/**
 * Placeholder for the "زمان اتمام دپو" pie card.
 *
 * Same fixed 200×200 plot and reserved legend band as `ChartPieLabel`, so the
 * card keeps its exact height while the estimate reloads. Sizing matters here
 * more than anywhere else: this card lives at the bottom of the page, and a
 * shorter skeleton would pull the document up under the user's cursor.
 */
export default function DepoTimeSkeletonLoading() {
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
