"use client";

/**
 * Filter bar that keeps controls in the header until the header runs out of room.
 *
 * The depo toolbar started with a single "فیلتر" button: every dimension lived in
 * a popover, so the common case (change the province, glance at activity) cost
 * two clicks. Rendering every control inline instead is not an option either —
 * the row also holds a date picker and the page actions, and on a laptop the
 * fields would overflow.
 *
 * So each filter is built twice: a compact control for the header and a labelled
 * one for the popover. This component measures the space actually left between
 * the fixed ends of the row (a `ResizeObserver` on the middle track, which is
 * `flex-1` and therefore independent of its own children) and mounts as many
 * compact controls as fit, preferring the order given. Everything past that point
 * moves into the popover — a filter is never mounted in both places.
 *
 * The overflow button only appears when something overflowed, so a wide screen
 * drops its popover entirely while a narrow one behaves like the old toolbar.
 * Showing the button shrinks the track, which can only *reduce* the inline count,
 * so the layout converges in one pass instead of oscillating.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cn } from "~/lib/utils";
import { ToolbarFilterPopover, ToolbarFilterSection } from "./filter-popover";

/** `useLayoutEffect` in the browser, `useEffect` on the server (no SSR warning). */
const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Gap between inline controls; mirrored by the `gap-2` on the track. */
export const INLINE_FILTER_GAP_PX = 8;

export type ResponsiveFilter = {
  key: string;
  /** Width this filter reserves in the header, in px (fixed, so it cannot jitter). */
  width: number;
  /** Compact control for the header; its placeholder is the only label. */
  inline: ReactNode;
  /** Full control for the popover, label included. */
  panel: ReactNode;
};

/**
 * How many of `filters`, in order, fit into `width` with `gap` between them.
 *
 * Pure and exported so the fit maths can be verified without a browser.
 */
export function fitFilterCount(
  filters: readonly { width: number }[],
  width: number,
  gap = INLINE_FILTER_GAP_PX,
): number {
  if (!(width > 0)) return 0;

  let used = 0;
  let count = 0;
  for (const filter of filters) {
    const next = used + (count > 0 ? gap : 0) + filter.width;
    if (next > width) break;
    used = next;
    count += 1;
  }
  return count;
}

type ResponsiveFilterBarProps = {
  /** Fixed control(s) before the filter row, e.g. the date picker. */
  leading?: ReactNode;
  /** Fixed controls after it: row count, reset, export. */
  trailing?: ReactNode;
  filters: ResponsiveFilter[];
  activeFilterCount: number;
  onClear?: () => void;
  overflowTitle?: string;
  popoverContentClassName?: string;
  className?: string;
};

export function ResponsiveFilterBar({
  leading,
  trailing,
  filters,
  activeFilterCount,
  onClear,
  overflowTitle = "فیلترها",
  popoverContentClassName,
  className,
}: ResponsiveFilterBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackWidth, setTrackWidth] = useState(0);

  // Measured in a layout effect so the first inline render commits before the
  // browser paints the hydrated markup — no flash of "all filters in the popover".
  useIsomorphicLayoutEffect(() => {
    const element = trackRef.current;
    if (!element) return;

    const measure = () => setTrackWidth(element.clientWidth);
    measure();

    // Both signals are subscribed on purpose. `ResizeObserver` is the precise
    // one (it also catches sibling-driven changes, e.g. a longer row count), but
    // it is delivered in the rendering step and browsers throttle that for
    // background tabs — a window whose viewport is resized while it is not in
    // front would otherwise keep the old fit. `resize` fires from the resize
    // itself, so the layout converges as soon as the window changes size.
    window.addEventListener("resize", measure);
    if (typeof ResizeObserver === "undefined") {
      return () => window.removeEventListener("resize", measure);
    }

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      window.removeEventListener("resize", measure);
      observer.disconnect();
    };
  }, []);

  const visibleCount = useMemo(
    () => fitFilterCount(filters, trackWidth),
    [filters, trackWidth],
  );
  const inlineFilters = filters.slice(0, visibleCount);
  const overflowFilters = filters.slice(visibleCount);

  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      {leading ? (
        <div className="flex shrink-0 items-center gap-2">{leading}</div>
      ) : null}

      {/* `flex-1` + `min-w-0`: the track absorbs whatever the fixed ends leave
          over, so its width is exactly the budget for the inline filters. */}
      <div
        ref={trackRef}
        className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden"
      >
        {inlineFilters.map((filter) => (
          <div
            key={filter.key}
            className="shrink-0"
            style={{ width: filter.width }}
          >
            {filter.inline}
          </div>
        ))}
      </div>

      {overflowFilters.length > 0 ? (
        <ToolbarFilterPopover
          activeFilterCount={activeFilterCount}
          onClear={onClear}
          contentClassName={popoverContentClassName}
        >
          <ToolbarFilterSection
            title={overflowTitle}
            // Two columns rather than the shared `auto-fill/200px` default: with
            // five overflow fields that default produced three narrow columns,
            // and the inputs were the complaint. Fewer, wider fields read better
            // than more, cramped ones.
            fieldsClassName="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2"
          >
            {overflowFilters.map((filter) => (
              <div key={filter.key} className="min-w-0">
                {filter.panel}
              </div>
            ))}
          </ToolbarFilterSection>
        </ToolbarFilterPopover>
      ) : null}

      {trailing ? (
        <div className="flex shrink-0 items-center gap-2">{trailing}</div>
      ) : null}
    </div>
  );
}
