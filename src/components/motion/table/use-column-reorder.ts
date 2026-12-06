import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useMemo,
  useState,
} from "react";

import { capturePointer, releasePointer } from "~/components/motion/touch";
import type { HeaderCellRefs, TableColumn } from "./types";
import { isRtlElement } from "./utils";

/**
 * Column reordering by dragging a header grip.
 *
 * The drop index is computed from the pointer's x against each header's visual
 * midpoint, so it is direction-agnostic: whichever header the pointer is over
 * wins, and the dragged column is spliced next to it. In RTL the browser lays
 * the columns out right-to-left, and `columns` stays in logical order, so the
 * splice index is still the logical one.
 */
export function useColumnReorder<T>({
  columns,
  thRefs,
  columnOrder,
  onColumnOrderChange,
}: {
  columns: TableColumn<T>[];
  thRefs: HeaderCellRefs;
  /** Controlled order; when omitted the hook owns it. */
  columnOrder?: string[];
  onColumnOrderChange?: (keys: string[]) => void;
}) {
  const [internalOrder, setInternalOrder] = useState<string[]>(() =>
    columns.map((c) => c.key),
  );
  const order = columnOrder ?? internalOrder;
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  // Apply the current order, tolerating columns added/removed at runtime.
  const orderedColumns = useMemo(() => {
    const byKey = new Map(columns.map((c) => [c.key, c]));
    const resultKeys = order.filter((k) => byKey.has(k));
    const present = new Set(resultKeys);
    columns.forEach((column, i) => {
      if (present.has(column.key)) return;
      let at = resultKeys.length;
      if (i === 0) {
        at = 0;
      } else {
        const idx = resultKeys.indexOf(columns[i - 1]!.key);
        at = idx === -1 ? i : idx + 1;
      }
      resultKeys.splice(at, 0, column.key);
      present.add(column.key);
    });
    return resultKeys
      .map((k) => byKey.get(k))
      .filter((c): c is TableColumn<T> => c !== undefined);
  }, [order, columns]);

  /**
   * The logical index the dragged column would land on, from the pointer's x.
   * A header's *leading* half in reading order maps to "before it", so in RTL
   * the half that counts is the right one.
   */
  const dropIndexFor = useCallback(
    (clientX: number, rtl: boolean) => {
      for (let i = 0; i < orderedColumns.length; i++) {
        const rect =
          thRefs.current[orderedColumns[i]!.key]?.getBoundingClientRect();
        if (!rect) continue;
        const pastMidpoint = rtl
          ? clientX > rect.left + rect.width / 2
          : clientX < rect.left + rect.width / 2;
        if (pastMidpoint) return i;
      }
      return orderedColumns.length;
    },
    [orderedColumns, thRefs],
  );

  const startReorder = useCallback((key: string, e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragKey(key);
    capturePointer(e.currentTarget, e.pointerId);
  }, []);

  const moveReorder = useCallback(
    (e: ReactPointerEvent) => {
      if (!dragKey) return;
      const rtl = isRtlElement(e.currentTarget.parentElement);
      setDropIndex(dropIndexFor(e.clientX, rtl));
    },
    [dragKey, dropIndexFor],
  );

  const endReorder = useCallback(
    (e: ReactPointerEvent) => {
      releasePointer(e.currentTarget, e.pointerId);
      if (dragKey && dropIndex !== null) {
        const keys = orderedColumns.map((c) => c.key);
        const from = keys.indexOf(dragKey);
        if (from !== -1) {
          const without = keys.filter((_, i) => i !== from);
          let to = dropIndex;
          if (from < to) to--;
          without.splice(to, 0, dragKey);
          // Uncontrolled tables keep the order here; controlled ones only
          // report it, and the owner hands it back as `columnOrder`.
          if (columnOrder === undefined) setInternalOrder(without);
          onColumnOrderChange?.(without);
        }
      }
      setDragKey(null);
      setDropIndex(null);
    },
    [columnOrder, dragKey, dropIndex, orderedColumns, onColumnOrderChange],
  );

  return {
    orderedColumns,
    dragKey,
    dropIndex,
    startReorder,
    moveReorder,
    endReorder,
  };
}
