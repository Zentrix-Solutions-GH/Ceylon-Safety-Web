// L-003: Admin Today page — urgency thresholds and queue sort order.
// Design doc: docs/superpowers/specs/2026-12-23-ceylonsafety-admin-today-design.md §5.1, §6.

export type Urgency = "normal" | "warning" | "overdue";

export function getUrgency(count: number, oldestAt: string | null): Urgency {
  if (count === 0 || oldestAt === null) return "normal";
  const hours = (Date.now() - new Date(oldestAt).getTime()) / 3_600_000;
  if (hours >= 48) return "overdue";
  if (hours >= 24) return "warning";
  return "normal";
}

interface SortableQueueLine {
  key: "comments" | "bankSlips" | "downloadRequests" | "ordersNeedingReview";
  count: number;
  oldestAt: string | null;
}

const FALLBACK_ORDER: Record<SortableQueueLine["key"], number> = {
  comments: 0,
  bankSlips: 1,
  downloadRequests: 2,
  ordersNeedingReview: 3,
};

export function sortQueueLines<T extends SortableQueueLine>(
  lines: Array<T | undefined>,
): T[] {
  const present = lines.filter((line): line is T => line != null);

  return [...present].sort((a, b) => {
    const aEmpty = a.count === 0;
    const bEmpty = b.count === 0;
    if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;

    if (!aEmpty) {
      const aTime = a.oldestAt === null ? null : new Date(a.oldestAt).getTime();
      const bTime = b.oldestAt === null ? null : new Date(b.oldestAt).getTime();
      if (aTime !== null && bTime !== null && aTime !== bTime) {
        return aTime - bTime;
      }
    }

    return FALLBACK_ORDER[a.key] - FALLBACK_ORDER[b.key];
  });
}
