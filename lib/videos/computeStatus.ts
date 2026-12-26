import type { VideoStatus } from "@/types/video";

export function computeStatus(row: {
  status: string;
  published_at: string | null;
}): VideoStatus | "scheduled" {
  if (row.status === "published" && row.published_at && new Date(row.published_at) > new Date()) {
    return "scheduled";
  }
  return row.status as VideoStatus;
}
