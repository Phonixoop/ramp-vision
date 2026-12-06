/**
 * Role rewrites from the two embedded TSV maps used by the desktop app:
 *
 * - `RoleNameMap.Hrs.tsv` — HR `PostName` → standard post.
 * - `RoleNameMap.Ramp.tsv` — Contract (سمت + محل استقرار) → RAMP role(s),
 *   including 1→N expansions and `-` rows that exclude a person.
 *
 * Lookup keys fold Arabic letters and drop spaces/zero-width marks
 * (`roleKey`), matching `RoleNameMapper.BuildKey` exactly.
 */
import fs from "node:fs";
import path from "node:path";

import { normalizeDisplayLetters, roleKey, stripParenthetical } from "./text";

export type RoleMatchSource =
  | "none"
  | "mapping-table"
  | "suffix-removed"
  | "prefix-match"
  | "already-standard"
  | "dash-excluded";

export type RoleMatch = { role: string; source: RoleMatchSource };

const HRS_FILE = "RoleNameMap.Hrs.tsv";
const RAMP_FILE = "RoleNameMap.Ramp.tsv";

function candidateDataDirs(): string[] {
  return [
    process.env.SYNC_USERS_DATA_DIR,
    path.join(process.cwd(), "src", "server", "sync-users", "data"),
    path.join(process.cwd(), "..", "src", "server", "sync-users", "data"),
  ].filter((dir): dir is string => Boolean(dir));
}

function readMapFile(fileName: string): string {
  for (const dir of candidateDataDirs()) {
    const file = path.join(dir, fileName);
    try {
      if (fs.existsSync(file)) {
        return fs.readFileSync(file, "utf8").replace(/^\ufeff/u, "");
      }
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error(
    `Role map ${fileName} was not found. Expected it under ` +
      `src/server/sync-users/data (or set SYNC_USERS_DATA_DIR).`,
  );
}

function isLocationLikeRemainder(remainderKey: string): boolean {
  if (!remainderKey) return true;
  const first = remainderKey[0];
  if (first === "(" || first === "（") return true;
  return (
    remainderKey.startsWith("استان") ||
    remainderKey.startsWith("جنوب") ||
    remainderKey.startsWith("سیستان") ||
    remainderKey.startsWith("سيستان")
  );
}

type HrsMap = Map<string, string>;

function parseHrsMap(): HrsMap {
  const text = readMapFile(HRS_FILE);
  const map: HrsMap = new Map();

  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/u, "");
    if (!line || line.startsWith("#")) continue;

    const tab = line.indexOf("\t");
    if (tab <= 0 || tab === line.length - 1) continue;

    const key = roleKey(line.slice(0, tab));
    const target = normalizeDisplayLetters(line.slice(tab + 1).trim());
    if (!key || !target) continue;
    map.set(key, target);
  }

  return map;
}

type RampIndex = {
  byPositionAndDeployment: Map<string, string[]>;
  byDeploymentUnambiguous: Map<string, string[]>;
  dashComposites: Set<string>;
  rowCount: number;
};

function compositeKey(positionKey: string, deploymentKey: string): string {
  return `${positionKey}\t${deploymentKey}`;
}

function parseRampIndex(): RampIndex {
  const text = readMapFile(RAMP_FILE);
  const byPositionAndDeployment = new Map<string, string[]>();
  const byDeploymentThenPosition = new Map<string, Map<string, string[]>>();
  const dashComposites = new Set<string>();
  let rowCount = 0;

  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/u, "");
    if (!line || line.startsWith("#")) continue;

    const parts = line.split("\t");
    if (parts.length < 3) continue;

    const positionKey = roleKey(parts[0]);
    const deploymentKey = roleKey(parts[1]);
    const roleCell = parts[2]?.trim() ?? "";
    if (!deploymentKey || !roleCell) continue;

    if (roleCell === "-") {
      dashComposites.add(compositeKey(positionKey, deploymentKey));
      continue;
    }

    const role = normalizeDisplayLetters(roleCell);
    if (!role) continue;

    rowCount += 1;
    const composite = compositeKey(positionKey, deploymentKey);
    const existing = byPositionAndDeployment.get(composite) ?? [];
    if (!existing.some((candidate) => roleKey(candidate) === roleKey(role))) {
      existing.push(role);
    }
    byPositionAndDeployment.set(composite, existing);

    let perPosition = byDeploymentThenPosition.get(deploymentKey);
    if (!perPosition) {
      perPosition = new Map();
      byDeploymentThenPosition.set(deploymentKey, perPosition);
    }
    const positionRoles = perPosition.get(positionKey) ?? [];
    if (
      !positionRoles.some((candidate) => roleKey(candidate) === roleKey(role))
    ) {
      positionRoles.push(role);
    }
    perPosition.set(positionKey, positionRoles);
  }

  const byDeploymentUnambiguous = new Map<string, string[]>();
  for (const [deploymentKey, perPosition] of byDeploymentThenPosition) {
    let agreed: string[] | null = null;
    let conflict = false;

    for (const roleSet of perPosition.values()) {
      if (agreed === null) {
        agreed = [...roleSet];
        continue;
      }
      if (
        agreed.length !== roleSet.length ||
        agreed.map(roleKey).join("\u0000") !==
          roleSet.map(roleKey).join("\u0000")
      ) {
        conflict = true;
        break;
      }
    }

    if (!conflict && agreed && agreed.length > 0) {
      byDeploymentUnambiguous.set(deploymentKey, agreed);
    }
  }

  return {
    byPositionAndDeployment,
    byDeploymentUnambiguous,
    dashComposites,
    rowCount,
  };
}

let hrsMapCache: HrsMap | null = null;
let prefixCandidatesCache: Array<{ key: string; role: string }> | null = null;
let rampIndexCache: RampIndex | null = null;

function hrsMap(): HrsMap {
  if (!hrsMapCache) hrsMapCache = parseHrsMap();
  return hrsMapCache;
}

function prefixCandidates(): Array<{ key: string; role: string }> {
  if (!prefixCandidatesCache) {
    const seenKeys = new Set<string>();
    const candidates: Array<{ key: string; role: string }> = [];

    for (const role of new Set(hrsMap().values())) {
      const key = roleKey(role);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      candidates.push({ key, role });
    }

    candidates.sort((left, right) => right.key.length - left.key.length);
    prefixCandidatesCache = candidates;
  }
  return prefixCandidatesCache;
}

function ramp(): RampIndex {
  if (!rampIndexCache) rampIndexCache = parseRampIndex();
  return rampIndexCache;
}

/** Standard roles = every HRS-map target, sorted (for diagnostics). */
export function standardRoles(): string[] {
  return [...new Set(hrsMap().values())].sort((left, right) =>
    left.localeCompare(right),
  );
}

/**
 * HR `PostName` → standard post. Order: exact key → strip parenthetical →
 * longest standard prefix when the tail looks like a city/branch suffix.
 */
export function tryGetStandardRole(
  rawRole: string | null | undefined,
): RoleMatch | null {
  const key = roleKey(rawRole);
  if (!key) return null;

  const map = hrsMap();
  const exact = map.get(key);
  if (exact) {
    return {
      role: exact,
      source: key === roleKey(exact) ? "already-standard" : "mapping-table",
    };
  }

  const stripped = roleKey(stripParenthetical(rawRole));
  if (stripped && stripped !== key) {
    const strippedMatch = map.get(stripped);
    if (strippedMatch) {
      return { role: strippedMatch, source: "suffix-removed" };
    }
  }

  for (const candidate of prefixCandidates()) {
    if (!key.startsWith(candidate.key)) continue;
    const remainder = key.slice(candidate.key.length);
    if (remainder.length === 0) {
      return { role: candidate.role, source: "already-standard" };
    }
    if (!isLocationLikeRemainder(remainder)) continue;
    return { role: candidate.role, source: "prefix-match" };
  }

  return null;
}

/** True when the RAMP map marks this سمت/محل استقرار with role `-`. */
export function isRampDashExcluded(
  positionTitle: string | null | undefined,
  deploymentLocation: string | null | undefined,
): boolean {
  const deployKey = roleKey(deploymentLocation);
  const positionKey = roleKey(positionTitle);
  if (!deployKey && !positionKey) return false;

  const dash = ramp().dashComposites;
  if (deployKey && dash.has(compositeKey(positionKey, deployKey))) return true;
  if (deployKey && dash.has(compositeKey("", deployKey))) return true;
  return false;
}

/**
 * Contract roles from the RAMP map. Prefers (position, deployment), then a
 * deployment that maps to exactly one role-set across all positions.
 */
export function resolveRampRoles(
  positionTitle: string | null | undefined,
  deploymentLocation: string | null | undefined,
): { roles: string[]; source: RoleMatchSource } {
  if (isRampDashExcluded(positionTitle, deploymentLocation)) {
    return { roles: [], source: "dash-excluded" };
  }

  const deployKey = roleKey(deploymentLocation);
  if (!deployKey) return { roles: [], source: "none" };

  const positionKey = roleKey(positionTitle);
  const index = ramp();

  if (positionKey) {
    const byBoth = index.byPositionAndDeployment.get(
      compositeKey(positionKey, deployKey),
    );
    if (byBoth && byBoth.length > 0) {
      return { roles: [...byBoth], source: "mapping-table" };
    }
  }

  const byDeployment = index.byDeploymentUnambiguous.get(deployKey);
  if (byDeployment && byDeployment.length > 0) {
    return { roles: [...byDeployment], source: "mapping-table" };
  }

  return { roles: [], source: "none" };
}

export function roleMapDiagnostics(): {
  hrsEntries: number;
  rampRows: number;
  standardRoles: number;
} {
  return {
    hrsEntries: hrsMap().size,
    rampRows: ramp().rowCount,
    standardRoles: standardRoles().length,
  };
}
