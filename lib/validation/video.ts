import { z } from "zod";

// PostgREST returns timestamptz with an offset ("...567446+00:00"); it must reach
// the version filter unchanged, so accept it as is.
const dbTimestamp = z.string().datetime({ offset: true });

// guid, not uuid: any id the database holds (the dev seed ids are not RFC 4122).
export const videoId = z.guid();

export const addVideoSchema = z.object({
  youtubeLink: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  categoryId: z.string().uuid(),
  customThumbnailMediaId: z.string().uuid().nullable().optional(),
});

export const updateVideoSchema = z.object({
  id: videoId,
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  categoryId: z.string().uuid().optional(),
  customThumbnailMediaId: z.string().uuid().nullable().optional(),
  updatedAt: dbTimestamp,
});

export const setVideoStatusSchema = z.object({
  id: videoId,
  action: z.enum(["publish", "hide", "unhide", "delete"]),
  publishedAt: dbTimestamp.nullable().optional(),
  updatedAt: dbTimestamp,
});

export const listPickerItemsSchema = z.object({
  kind: z.literal("video"),
  search: z.string().max(100).optional(),
  page: z.number().int().min(1).optional(),
});

export const listAdminVideosSchema = z.object({
  status: z.enum(["draft", "published", "hidden", "scheduled"]).optional(),
  page: z.number().int().min(1).optional(),
  search: z.string().trim().max(100).optional(),
  categoryId: z.string().uuid().optional(),
  deleted: z.boolean().optional(),
});
