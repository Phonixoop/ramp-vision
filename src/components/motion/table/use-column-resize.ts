import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { capturePointer, releasePointer } from "~/components/motion/touch";
import { readColumnWidths, writeColumnWidths } from "./column-width-storage";
import type { HeaderCellRefs, TableColumn } from "./types";
import { isRtlElement } from "./utils";

/**
 * Column resizing that respects writing direction.
 *
 * The handle sits on the header's *inline-end* edge (visual right in LTR,
 * visual left in RTL), so the drag delta has the opposite sign in RTL: pulling
 * the handle toward the inline-start edge must *grow* the column. Detected once
 * per gesture from the header cell's computed `direction`, because `dir` can be
 * set on any ancestor and nothing here should have to know where.
 *
 * `widthsRef` mirrors the state so the pointer handlers — which run between
 * renders — always measure against the widths actually on screen.
 */
export function useColumnResize<T>({
  orderedColumns,
  thRefs,
  minColumnWidth,
  onColumnResize,
  storageKey,
}: {
  orderedColumns: TableColumn<T>[];
  thRefs: HeaderCellRefs;
  minColumnWidth: number;
  onColumnResize?: (key: string, width: number) => void;
  /** When set, widths are read from and written to localStorage. */
  storageKey?: string;
}) {
  const [widths, setWidths] = useState<Record<string, number>>({});
  const widthsRef = useRef<Record<string, number>>({});
  /**
   * Columns whose width the user chose (a drag, or a saved drag restored from
   * storage). Auto-fitted widths are deliberately not tracked here: they may
   * follow the data, while a chosen width must never be overwritten.
   */
  const manualKeysRef = useRef<Set<string>>(new Set());
  const resizeRef = useRef<{
    key: string;
    startX: number;
    startWidth: number;
    /** Width as of the last move, so `endResize` never reads stale state. */
    lastWidth: number;
    /** `-1` when the delta must be negated (RTL), `+1` in LTR. */
    sign: 1 | -1;
  } | null>(null);

  const commit = useCallback((next: Record<string, number>) => {
    widthsRef.current = next;
    setWidths(next);
  }, []);

  /**
   * Adopt saved widths on mount. Anything already committed wins, so this can
   * never undo a resize the user started before storage was read.
   *
   * The Table calls this hook before its own content-fit effect, so a saved
   * width is in `widthsRef` by the time fitting runs and is not overwritten by
   * a freshly measured one.
   */
  useEffect(() => {
    if (!storageKey) return;
    const saved = readColumnWidths(storageKey);
    if (!saved) return;
    for (const key of Object.keys(saved)) manualKeysRef.current.add(key);
    commit({ ...saved, ...widthsRef.current });
  }, [commit, storageKey]);

  /**
   * Apply content-fitted widths. Only auto columns are touched — a width the
   * user chose always wins.
   *
   * `mode: "exact"` sets the measured width (first fit, or a re-fit once the
   * real webfont has loaded), so a loose fallback-font measurement does not
   * stick. `mode: "grow"` only widens, which is what later pages use: a column
   * never shrinks under the user while they page through the grid, and long
   * values on a later page still stop being truncated.
   */
  const applyFittedWidths = useCallback(
    (fits: Record<string, number>, mode: "exact" | "grow" = "exact") => {
      const next = { ...widthsRef.current };
      let changed = false;
      for (const [key, fit] of Object.entries(fits)) {
        if (manualKeysRef.current.has(key)) continue;
        if (!Number.isFinite(fit)) continue;
        const width = Math.round(fit);
        const shouldSet =
          mode === "exact" ? next[key] !== width : (next[key] ?? 0) < width;
        if (shouldSet) {
          next[key] = width;
          changed = true;
        }
      }
      if (changed) commit(next);
    },
    [commit],
  );

  const startResize = useCallback(
    (key: string, e: ReactPointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Freeze every column to its current pixel width so resizing one only
      // moves the trailing filler, never the other columns. In RTL the widths
      // are the same numbers — only the delta's sign changes.
      const snapshot = { ...widthsRef.current };
      for (const column of orderedColumns) {
        if (snapshot[column.key] == null) {
          const measured =
            thRefs.current[column.key]?.getBoundingClientRect().width;
          snapshot[column.key] = measured
            ? Math.round(measured)
            : minColumnWidth;
        }
      }
      const startWidth = snapshot[key] ?? minColumnWidth;
      snapshot[key] = startWidth;
      commit(snapshot);

      resizeRef.current = {
        key,
        startX: e.clientX,
        startWidth,
        lastWidth: startWidth,
        sign: isRtlElement(e.currentTarget.parentElement) ? -1 : 1,
      };
      capturePointer(e.currentTarget, e.pointerId);
    },
    [commit, minColumnWidth, orderedColumns, thRefs],
  );

  const moveResize = useCallback(
    (e: ReactPointerEvent) => {
      const state = resizeRef.current;
      if (!state) return;
      // RTL: the handle moved left, so `clientX - startX` is negative and the
      // sign flips it positive — dragging the inline-end edge outward always
      // grows the column, in both directions.
      const delta = (e.clientX - state.startX) * state.sign;
      const width = Math.max(
        minColumnWidth,
        Math.round(state.startWidth + delta),
      );
      state.lastWidth = width;
      commit({ ...widthsRef.current, [state.key]: width });
    },
    [commit, minColumnWidth],
  );

  const endResize = useCallback(
    (e: ReactPointerEvent) => {
      const state = resizeRef.current;
      resizeRef.current = null;
      releasePointer(e.currentTarget, e.pointerId);
      if (state) {
        manualKeysRef.current.add(state.key);
        onColumnResize?.(state.key, state.lastWidth);
        // Persist at gesture end only: writing on every pointermove would hit
        // localStorage hundreds of times per drag. Only user-chosen widths are
        // saved, so auto-fit can keep following the data on later visits.
        if (storageKey) {
          const manual: Record<string, number> = {};
          for (const key of manualKeysRef.current) {
            const width = widthsRef.current[key];
            if (width != null) manual[key] = width;
          }
          writeColumnWidths(storageKey, manual);
        }
      }
    },
    [onColumnResize, storageKey],
  );

  return { widths, applyFittedWidths, startResize, moveResize, endResize };
}
