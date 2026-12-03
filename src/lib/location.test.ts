import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RECENT_LOCATION_WINDOW_MS,
  buildLocationKey,
  countPendingReportsAtLocation,
  countRecentIssuesAtLocation,
  formatLocationLabel,
} from "./location.ts";

describe("location normalization and admin priority metrics", () => {
  it("normalizes casing and spacing so matching locations group cleanly", () => {
    const a = buildLocationKey("  CCS Building ", "Lab  204");
    const b = buildLocationKey("ccs building", "lab 204");
    assert.equal(a, b);
    assert.equal(formatLocationLabel("CCS Building", "Lab 204"), "CCS Building — Lab 204");
  });

  it("counts distinct validated issues at a location over the past 30 days only", () => {
    const now = 1_800_000_000_000;
    const loc = buildLocationKey("Science Hall", "2F Restroom");
    const otherLoc = buildLocationKey("Science Hall", "3F Restroom");

    const issues = [
      { id: "issue-1", locationKey: loc, validatedAtMs: now - 2 * 24 * 60 * 60 * 1000 },
      { id: "issue-2", locationKey: loc, validatedAtMs: now - 15 * 24 * 60 * 60 * 1000 },
      // Older than 30 days — excluded
      { id: "issue-old", locationKey: loc, validatedAtMs: now - RECENT_LOCATION_WINDOW_MS - 1_000 },
      // Different room — excluded
      { id: "issue-other", locationKey: otherLoc, validatedAtMs: now - 1_000 },
    ];

    assert.equal(countRecentIssuesAtLocation(issues, loc, now), 2);
  });

  it("counts pending reports separately from approved reports", () => {
    const loc = buildLocationKey("Main Hall", "Room 101");
    const reports = [
      { status: "pending" as const, locationKey: loc },
      { status: "pending" as const, locationKey: loc },
      { status: "approved" as const, locationKey: loc },
    ];
    assert.equal(countPendingReportsAtLocation(reports, loc), 2);
  });
});
