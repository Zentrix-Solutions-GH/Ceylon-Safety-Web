// L-003: Admin Today page — urgency thresholds and queue sort order.
// Design doc: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-today-design.md §5.1, §6.
// NOTE: "../urgency" does not exist yet — this file is expected to fail to
// even resolve the module (red phase). Do not create app/admin/urgency.ts here.

import { describe, it, expect } from "vitest";
import { getUrgency, sortQueueLines } from "../urgency";

describe("getUrgency", () => {
  it("returns normal when oldest item is 23h59m old", () => {
    const oldestAt = new Date(Date.now() - (23 * 60 + 59) * 60_000).toISOString();
    expect(getUrgency(3, oldestAt)).toBe("normal");
  });

  it("returns warning at exactly 24h", () => {
    const oldestAt = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
    expect(getUrgency(3, oldestAt)).toBe("warning");
  });

  it("returns warning at 47h", () => {
    const oldestAt = new Date(Date.now() - 47 * 60 * 60_000).toISOString();
    expect(getUrgency(3, oldestAt)).toBe("warning");
  });

  it("returns overdue at exactly 48h", () => {
    const oldestAt = new Date(Date.now() - 48 * 60 * 60_000).toISOString();
    expect(getUrgency(3, oldestAt)).toBe("overdue");
  });

  it("returns normal when count is 0, even with an old oldestAt", () => {
    const oldestAt = new Date(Date.now() - 100 * 60 * 60_000).toISOString();
    expect(getUrgency(0, oldestAt)).toBe("normal");
  });

  it("returns normal when oldestAt is null", () => {
    expect(getUrgency(3, null)).toBe("normal");
  });
});

// ─── Sort order (design §6) ────────────────────────────────────────────────

interface QueueLineForSort {
  key: "comments" | "bankSlips" | "downloadRequests" | "ordersNeedingReview";
  count: number;
  oldestAt: string | null;
}

function hoursAgo(h: number): string {
  return new Date(Date.now() - h * 60 * 60_000).toISOString();
}

describe("sortQueueLines", () => {
  it("sorts oldest oldestAt first among present queues", () => {
    const lines: QueueLineForSort[] = [
      { key: "comments", count: 2, oldestAt: hoursAgo(5) },
      { key: "bankSlips", count: 1, oldestAt: hoursAgo(50) },
      { key: "downloadRequests", count: 3, oldestAt: hoursAgo(20) },
    ];
    const sorted = sortQueueLines(lines);
    expect(sorted.map((l) => l.key)).toEqual(["bankSlips", "downloadRequests", "comments"]);
  });

  it("sorts a count=0 queue last among queues regardless of oldestAt", () => {
    const lines: QueueLineForSort[] = [
      { key: "comments", count: 0, oldestAt: hoursAgo(100) },
      { key: "bankSlips", count: 1, oldestAt: hoursAgo(5) },
      { key: "downloadRequests", count: 2, oldestAt: hoursAgo(10) },
    ];
    const sorted = sortQueueLines(lines);
    expect(sorted.map((l) => l.key)).toEqual(["downloadRequests", "bankSlips", "comments"]);
  });

  it("keeps the fixed fallback order on ties (equal oldestAt)", () => {
    const same = hoursAgo(10);
    const lines: QueueLineForSort[] = [
      { key: "ordersNeedingReview", count: 1, oldestAt: same },
      { key: "downloadRequests", count: 1, oldestAt: same },
      { key: "bankSlips", count: 1, oldestAt: same },
      { key: "comments", count: 1, oldestAt: same },
    ];
    const sorted = sortQueueLines(lines);
    expect(sorted.map((l) => l.key)).toEqual([
      "comments",
      "bankSlips",
      "downloadRequests",
      "ordersNeedingReview",
    ]);
  });

  it("keeps the fixed fallback order when both oldestAt are null", () => {
    const lines: QueueLineForSort[] = [
      { key: "downloadRequests", count: 1, oldestAt: null },
      { key: "comments", count: 1, oldestAt: null },
    ];
    const sorted = sortQueueLines(lines);
    expect(sorted.map((l) => l.key)).toEqual(["comments", "downloadRequests"]);
  });

  it("uses fixed fallback order when one line has count>0 with oldestAt and another has count>0 with oldestAt null", () => {
    const lines: QueueLineForSort[] = [
      { key: "bankSlips", count: 1, oldestAt: hoursAgo(10) },
      { key: "comments", count: 1, oldestAt: null },
    ];
    const sorted = sortQueueLines(lines);
    // comments comes before bankSlips in the fixed order, so null-oldestAt should
    // fall back to fixed order, NOT sort by time against the line that has a timestamp.
    expect(sorted.map((l) => l.key)).toEqual(["comments", "bankSlips"]);
  });

  it("excludes absent (undefined) lines without breaking the sort of the rest", () => {
    const lines: Array<QueueLineForSort | undefined> = [
      undefined,
      { key: "bankSlips", count: 1, oldestAt: hoursAgo(30) },
      undefined,
      { key: "comments", count: 2, oldestAt: hoursAgo(5) },
    ];
    const sorted = sortQueueLines(lines);
    expect(sorted.map((l) => l.key)).toEqual(["bankSlips", "comments"]);
  });
});
