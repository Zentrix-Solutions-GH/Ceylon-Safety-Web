// L-010: every id Postgres accepts must pass, including the seeded ones without RFC
// version digits. z.string().uuid() refuses those; z.guid() does not.
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { saveAuthorSchema, setAuthorActiveSchema } from "@/lib/validation/author";
import { buyNowSchema, documentIdSchema } from "@/lib/validation/cart";
import {
  commentsQuerySchema,
  encodeCursor,
  likeBodySchema,
  likeQuerySchema,
  postCommentBodySchema,
} from "@/lib/validation/comment";
import {
  changeDocumentPriceSchema,
  previewRouteSchema,
  publicDocumentsQuerySchema,
  saveDocumentSchema,
} from "@/lib/validation/document";
import { addVideoSchema, setVideoStatusSchema, updateVideoSchema } from "@/lib/validation/video";

const SEEDED = "02000030-0000-0000-0000-000000000001";
const at = "2026-10-01T10:00:00Z";

type Case = [string, z.ZodType, (id: string) => unknown];
const cases: Case[] = [
  ["save author", saveAuthorSchema, (id) => ({ id, name: "A" })],
  ["set author active", setAuthorActiveSchema, (id) => ({ id, active: true, updatedAt: at })],
  ["cart document", documentIdSchema, (id) => id],
  ["buy now", buyNowSchema, (documentId) => ({ documentId, language: "en" })],
  ["post comment", postCommentBodySchema, (id) => ({ kind: "article", id, text: "Hi" })],
  ["like", likeBodySchema, (id) => ({ kind: "article", id })],
  ["like status", likeQuerySchema, (id) => ({ kind: "article", id })],
  ["comments page", commentsQuerySchema, (id) => ({ kind: "article", id, cursor: encodeCursor(at, id) })],
  ["comments cursor", commentsQuerySchema, (id) => ({ kind: "article", id: SEEDED, cursor: encodeCursor(at, id) })],
  ["save document", saveDocumentSchema, (id) => ({ documentId: id, title: "T", docKind: "checklist", categoryId: id })],
  ["document price", changeDocumentPriceSchema, (documentId) => ({ documentId, newPriceLkr: 100 })],
  ["documents by category", publicDocumentsQuerySchema, (category) => ({ category })],
  ["document preview", previewRouteSchema, (documentId) => ({ documentId, language: "en" })],
  ["add video", addVideoSchema, (id) => ({ youtubeLink: "x", title: "T", categoryId: id, customThumbnailMediaId: id })],
  ["update video", updateVideoSchema, (id) => ({ id, categoryId: id, customThumbnailMediaId: id, updatedAt: at })],
  ["video status", setVideoStatusSchema, (id) => ({ id, action: "hide", updatedAt: at })],
];

describe.each(cases)("%s", (_name, schema, input) => {
  it("accepts a seeded id", () => {
    expect(schema.safeParse(input(SEEDED)).success).toBe(true);
  });

  it.each(["not-a-uuid", "", `${SEEDED}),status.eq.x`, SEEDED.replaceAll("-", "")])("refuses %o", (id) => {
    expect(schema.safeParse(input(id)).success).toBe(false);
  });
});
