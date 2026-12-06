/**
 * Mirrors `FormAddUsers.MergeHrsAndContractUsers`:
 *
 * - HRS always wins. A Contract row whose normalized national code exists in
 *   HRS is skipped (and counted).
 * - One Contract person can expand to several rows (one per RAMP role), so the
 *   duplicate identity is `(national code, role)`.
 * - HRS rows are never dropped because of Contract.
 */
import type { MergeResult, SyncUserRow } from "./types";
import { tryNormalizeNationalCode } from "./text";

export function mergeHrsAndContract(
  hrsRows: SyncUserRow[],
  contractRows: SyncUserRow[],
): MergeResult {
  const hrsCodes = new Set<string>();
  for (const row of hrsRows) {
    const code = tryNormalizeNationalCode(row.nationalCode);
    if (code) hrsCodes.add(code);
  }

  const addedKeys = new Set<string>();
  const added: SyncUserRow[] = [];
  let skipped = 0;

  for (const row of contractRows) {
    const code = tryNormalizeNationalCode(row.nationalCode);
    if (!code) continue;

    if (hrsCodes.has(code)) {
      skipped += 1;
      continue;
    }

    const rowKey = `${code}\t${row.role}`;
    if (addedKeys.has(rowKey)) {
      skipped += 1;
      continue;
    }
    addedKeys.add(rowKey);
    added.push(row);
  }

  const rows = [...hrsRows, ...added];
  return {
    rows,
    summary: {
      hrsCount: hrsRows.length,
      contractAdded: added.length,
      contractSkipped: skipped,
      total: rows.length,
    },
  };
}

/** `HH:MM` (hours may exceed 24) → total minutes. */
export function clockToMinutes(clock: string | null | undefined): number {
  if (!clock) return 0;
  const [hours, minutes] = clock.split(":");
  const parsedHours = Number(hours);
  const parsedMinutes = Number(minutes);
  if (!Number.isFinite(parsedHours) || !Number.isFinite(parsedMinutes)) {
    return 0;
  }
  return parsedHours * 60 + parsedMinutes;
}

/** Minutes → `HH:MM`, matching `HrsPersonnelDbReader.FormatClock`. */
export function minutesToClock(totalMinutes: number): string {
  const safe = Math.max(0, Math.trunc(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
