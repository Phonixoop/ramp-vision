/** Row shape produced by the HRS + Contract merge (a viewer-only model). */

export type SyncUserSource = "HRS" | "Contract";

export type SyncUserRow = {
  /** Stable row id for the table (#source + national code + role). */
  id: string;
  source: SyncUserSource;
  nationalCode: string;
  nameFamily: string;
  personnelCode: string;
  phoneNumber: string;
  role: string;
  roleType: string;
  contractType: string;
  projectType: string;
  /**
   * Persian province label (the readers resolve to English, then the snapshot
   * maps it back via `provinceDisplayName`). Empty when neither database
   * resolved a province.
   */
  cityName: string;
  contractStartDate: string;
  contractEndDate: string;
  /** Persian upload-batch day for Contract rows; empty for HRS. */
  contractUploadDate: string;
  /** HR Serial == PresenceDB PersonnelRef; null for Contract rows. */
  presenceRef: number | null;
  /** `HH:MM` clock strings, summed for the selected Jalali month. */
  overTimeHour: string;
  chargedPresence: string;
  totalPresence: string;
  entitlementLeave: string;
  sickLeave: string;
  totalLeave: string;
};

export type MergeSummary = {
  hrsCount: number;
  contractAdded: number;
  contractSkipped: number;
  total: number;
};

export type MergeResult = {
  rows: SyncUserRow[];
  summary: MergeSummary;
};

/** A row after filtering/paging, with clock minutes kept for footer sums. */
export type SyncUserListRow = SyncUserRow & {
  overTimeMinutes: number;
  chargedMinutes: number;
  totalMinutes: number;
};

export type SourceFilter = "all" | "HRS" | "Contract";
