import { z } from "zod";

export const documentLanguageSchema = z.enum(["en", "si", "ta"]);

export const documentIdSchema = z.guid();

export const buyNowSchema = z.object({
  documentId: z.guid(),
  language: documentLanguageSchema,
});

export const cartCalculateBodySchema = z.object({
  buyNow: buyNowSchema.optional(),
});
