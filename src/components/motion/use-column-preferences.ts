/**
 * Persisted column preferences for the motion / ReUI tables.
 *
 * Two independent pieces of state, because they answer different questions:
 *
 * - `order` is where every column sits, hidden ones included, so re-showing a
 *   column from the panel puts it back where the user left it.
 * - `hidden` is the explicit "don't show this" list. Storing *hidden* rather
 *   than the visible set means a column that only exists in some page states
 *   (depo's «روزهای داده» appears outside daily mode) is visible the first time
 *   it shows up instead of staying invisible because it could not have been in
 *   an older saved selection.
 *
 * Locked columns are a guard, not a preference: they are never hidden, whatever
 * storage says. Everything here is per-browser and namespaced per table; a
 * hidden column is not a data filter, so none of it belongs in the URL.
 */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

const STORAGE_PREFIX = "ramp-vision:table-columns:";

export type ColumnPreferenceState = {
  /** Every available key, in display order. May be empty on a first visit. */
  order: string[];
  /** Keys the user explicitly hid. Everything else is visible. */
  hidden: string[];
};

function storageKeyFor(key: string): string {
  return `${STORAGE_PREFIX}${key}`;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function readStored(key: string): ColumnPreferenceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKeyFor(key));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const candidate = parsed as Partial<ColumnPreferenceState>;
    return {
      order: stringList(candidate.order),
      hidden: stringList(candidate.hidden),
    };
  } catch {
    // Malformed JSON or storage blocked: fall back to the defaults.
    return null;
  }
}

function writeStored(key: string, state: ColumnPreferenceState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKeyFor(key), JSON.stringify(state));
  } catch {
    // Quota exceeded / private mode: the preference simply is not remembered.
  }
}

function dedupe(keys: string[]): string[] {
  return [...new Set(keys)];
}

/**
 * Full display order over the columns that exist right now, including hidden
 * ones. Stored keys win; a column the stored order has never seen is seated
 * after its nearest preceding default neighbour, so a newly appearing middle
 * column does not pop up at the far end.
 */
export function resolveColumnOrder(
  allKeys: string[],
  storedOrder: string[],
): string[] {
  const available = new Set(allKeys);
  const order = dedupe(storedOrder).filter((key) => available.has(key));
  const placed = new Set(order);

  for (const key of allKeys) {
    if (placed.has(key)) continue;
    const index = allKeys.indexOf(key);
    const previous = allKeys
      .slice(0, index)
      .reverse()
      .find((candidate) => placed.has(candidate));
    const at = previous === undefined ? 0 : order.indexOf(previous) + 1;
    order.splice(at, 0, key);
    placed.add(key);
  }

  return order;
}

/** Full order with the given visible keys first? No — see `applyVisibleOrder`. */

/**
 * Fold a caller's *visible* order (the motion table reports only rendered
 * columns) into a full order: hidden columns keep their position by staying
 * anchored after whichever preceding column is still around.
 */
export function applyVisibleOrder(
  fullOrder: string[],
  visibleOrder: string[],
  allKeys: string[],
): string[] {
  const available = new Set(allKeys);
  const visible = visibleOrder.filter((key) => available.has(key));
  const result = dedupe(visible);
  const visibleSet = new Set(result);

  for (const key of fullOrder) {
    if (!available.has(key) || visibleSet.has(key)) continue;
    const index = fullOrder.indexOf(key);
    const previous = fullOrder
      .slice(0, index)
      .reverse()
      .find((candidate) => result.includes(candidate));
    const at = previous === undefined ? 0 : result.indexOf(previous) + 1;
    result.splice(at, 0, key);
    visibleSet.add(key);
  }

  return resolveColumnOrder(allKeys, result);
}

export type ResolvedColumnState = {
  /** Every available key, in display order (hidden included). */
  order: string[];
  /** The subset the table should render, in order. */
  visibleKeys: string[];
};

export function resolveColumnState(
  allKeys: string[],
  state: ColumnPreferenceState,
  lockedKeys: readonly string[] = [],
): ResolvedColumnState {
  const locked = new Set(lockedKeys);
  const order = resolveColumnOrder(allKeys, state.order);
  const available = new Set(order);
  const hidden = new Set(
    state.hidden.filter((key) => available.has(key) && !locked.has(key)),
  );
  return { order, visibleKeys: order.filter((key) => !hidden.has(key)) };
}

/** Sanitize a state emitted by the column panel or the table. */
export function normalizeColumnState(
  allKeys: string[],
  state: ColumnPreferenceState,
  lockedKeys: readonly string[] = [],
): ColumnPreferenceState {
  const locked = new Set(lockedKeys);
  const available = new Set(allKeys);
  const { order, visibleKeys } = resolveColumnState(
    allKeys,
    state,
    lockedKeys,
  );
  const hiddenNow = order.filter((key) => !visibleKeys.includes(key));
  // A preference for a column that is not rendered right now (depo's coverage
  // column outside monthly/weekly) is still a preference: keep it, so the
  // column comes back the way the user left it.
  const hiddenElsewhere = state.hidden.filter(
    (key) => !available.has(key) && !locked.has(key),
  );
  return { order, hidden: dedupe([...hiddenNow, ...hiddenElsewhere]) };
}

export type UseColumnPreferencesOptions = {
  /** localStorage namespace; omit to keep the preference in memory only. */
  storageKey?: string;
  /** Every column the table can currently render, in default order. */
  allKeys: string[];
  /** Columns the table must never hide. */
  lockedKeys?: string[];
  /**
   * Which columns start hidden on a first visit (nothing stored yet). The
   * table's own default, not a user choice — "show all" still reveals them.
   */
  defaultHidden?: string[];
};

export function useColumnPreferences({
  storageKey,
  allKeys,
  lockedKeys = [],
  defaultHidden = [],
}: UseColumnPreferencesOptions) {
  // The default is the pre-hydration state, so a page with hidden-by-default
  // columns renders them hidden on the server too and the grid never flashes
  // every column before adopting the preference.
  const [state, setState] = useState<ColumnPreferenceState>(() => ({
    order: [],
    hidden: defaultHidden,
  }));
  const [hydrated, setHydrated] = useState(false);
  const allKeysSignature = allKeys.join("\u0000");
  const lockedSignature = lockedKeys.join("\u0000");
  const defaultHiddenSignature = defaultHidden.join("\u0000");

  // Read once on mount (client-only); a stored preference wins over the
  // default above on the second pass.
  useEffect(() => {
    if (storageKey) {
      const stored = readStored(storageKey);
      if (stored) setState(stored);
    }
    setHydrated(true);
  }, [storageKey]);

  useEffect(() => {
    if (!hydrated || !storageKey) return;
    writeStored(storageKey, state);
  }, [hydrated, state, storageKey]);

  const resolved = useMemo(
    () => resolveColumnState(allKeys, state, lockedKeys),
    // The arrays are rebuilt each render; their contents are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allKeysSignature, state, lockedSignature],
  );

  /** Adopt a full `{ order, hidden }` state (the column panel's contract). */
  const setColumnState = useCallback(
    (next: ColumnPreferenceState) => {
      setState((prev) => {
        const available = new Set(allKeys);
        // The panel only knows the columns on screen; keep any preference for
        // one that is currently absent.
        const hidden = [
          ...next.hidden,
          ...prev.hidden.filter((key) => !available.has(key)),
        ];
        return normalizeColumnState(
          allKeys,
          { order: next.order, hidden },
          lockedKeys,
        );
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allKeysSignature, lockedSignature],
  );

  /**
   * Adopt the motion table's ordered list of *rendered* columns (a header
   * drag); hidden columns keep their anchored positions.
   */
  const setVisibleKeys = useCallback(
    (nextVisible: string[]) => {
      setState((prev) => {
        const available = new Set(allKeys);
        const current = resolveColumnState(allKeys, prev, lockedKeys);
        const order = applyVisibleOrder(
          current.order,
          nextVisible,
          allKeys,
        );
        return normalizeColumnState(
          allKeys,
          {
            order,
            hidden: [
              ...order.filter((key) => !nextVisible.includes(key)),
              // A key that is not on screen right now keeps its preference; an
              // available one is governed by `nextVisible` alone.
              ...prev.hidden.filter((key) => !available.has(key)),
            ],
          },
          lockedKeys,
        );
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allKeysSignature, lockedSignature],
  );

  const reset = useCallback(
    // "Restore default" means the table's default, which may hide columns.
    () => setState({ order: [], hidden: defaultHidden }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [defaultHiddenSignature],
  );

  return {
    order: resolved.order,
    visibleKeys: resolved.visibleKeys,
    setColumnState,
    setVisibleKeys,
    reset,
    hydrated,
  };
}
