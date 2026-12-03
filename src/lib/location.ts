import type { FacilityIssue, FacilityReport } from "./types";

export const RECENT_LOCATION_WINDOW_DAYS = 30;
export const RECENT_LOCATION_WINDOW_MS =
  RECENT_LOCATION_WINDOW_DAYS * 24 * 60 * 60 * 1000;

export function normalizeLocationPart(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, "")
    .replace(/\s+/g, " ");
}

export function buildLocationKey(building: string, roomArea: string): string {
  const b = normalizeLocationPart(building);
  const r = normalizeLocationPart(roomArea);
  return `${b}::${r}`;
}

export function formatLocationLabel(building: string, roomArea: string): string {
  const b = building.trim();
  const r = roomArea.trim();
  if (b && r) return `${b} — ${r}`;
  return b || r || "Unspecified location";
}

/**
 * Count distinct validated issues at the given normalized location within
 * the past 30 days. Multiple reports about one issue count as one issue.
 */
export function countRecentIssuesAtLocation(
  issues: readonly Pick<FacilityIssue, "id" | "locationKey" | "validatedAtMs">[],
  locationKey: string,
  nowMs: number = Date.now(),
): number {
  const cutoff = nowMs - RECENT_LOCATION_WINDOW_MS;
  const seen = new Set<string>();
  for (const issue of issues) {
    if (issue.locationKey === locationKey && issue.validatedAtMs >= cutoff) {
      seen.add(issue.id);
    }
  }
  return seen.size;
}

/**
 * Count pending reports currently targeting a given normalized location.
 * Kept separate from validated distinct student counts on unresolved issues.
 */
export function countPendingReportsAtLocation(
  reports: readonly Pick<FacilityReport, "status" | "locationKey">[],
  locationKey: string,
): number {
  let count = 0;
  for (const report of reports) {
    if (report.status === "pending" && report.locationKey === locationKey) {
      count += 1;
    }
  }
  return count;
}

/**
 * Count distinct students with valid reports linked to an unresolved issue.
 */
export function countDistinctStudentsForIssue(
  issue: Pick<FacilityIssue, "approvedReporters" | "status">,
): number {
  if (issue.status !== "open") {
    return Object.keys(issue.approvedReporters).length;
  }
  return Object.keys(issue.approvedReporters).length;
}
