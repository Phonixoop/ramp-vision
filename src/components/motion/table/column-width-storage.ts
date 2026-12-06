/**
 * Column-width persistence for the beui table.
 *
 * Widths live in the page as pixels the user dragged to, so they are a pure
 * client preference: no reason to round-trip them through the URL or the
 * server. The key is namespaced per table so two grids cannot collide.
 */

const STORAGE_PREFIX = "ramp-vision:table-column-widths:";

function storageKey(key: string): string {
  return `${STORAGE_PREFIX}${key}`;
}

/**
 * Saved widths for one table, or null when nothing valid was stored (first
 * visit, cleared storage, private mode). Unknown entries are dropped so a
 * renamed/removed column cannot resurrect a stale px value.
 */
export function readColumnWidths(key: string): Record<string, number> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(key));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const widths: Record<string, number> = {};
    for (const [columnKey, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value) && value > 0) {
        widths[columnKey] = Math.round(value);
      }
    }
    return Object.keys(widths).length > 0 ? widths : null;
  } catch {
    // Malformed JSON, or storage blocked by the browser: not worth a toast,
    // the table simply falls back to its declared widths.
    return null;
  }
}

/** Persist the full width map for one table. Failures are non-fatal. */
export function writeColumnWidths(
  key: string,
  widths: Record<string, number>,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(key), JSON.stringify(widths));
  } catch {
    // Quota exceeded / storage disabled — resizing still works for this
    // session, it just will not be remembered.
  }
}
