// Zod validation schemas for document admin actions (S-069) and public routes (S-071).

import { z } from "zod";

export const DOC_KINDS = ["checklist", "safety_sign", "toolbox_talk"] as const;
export const DOC_LANGUAGES = ["en", "si", "ta"] as const;

export const saveDocumentSchema = z.object({
  documentId: z.string().uuid().optional(),
  title: z
    .string()
    .min(1, "title is required")
    .max(200, "title must be at most 200 characters")
    .transform((v) => v.trim())
    .refine((v) => v.length > 0, { message: "title cannot be blank" }),
  description: z.string().max(2000, "description too long").nullable().optional(),
  docKind: z.enum(DOC_KINDS),
  categoryId: z.string().uuid("invalid category id"),
  pageCount: z.number().int().positive().nullable().optional(),
  previewPages: z.number().int().min(1).max(20).optional(),
  coverImageKey: z.string().max(500).nullable().optional(),
  seoTitle: z.string().max(150).nullable().optional(),
  seoDescription: z.string().max(300).nullable().optional(),
  priceLkr: z
    .number()
    .int("price must be a whole number of LKR")
    .positive("price must be above 0")
    .optional(),
  updatedAt: z.string().optional(),
});

export const changeDocumentPriceSchema = z.object({
  documentId: z.string().uuid(),
  newPriceLkr: z
    .number()
    .int("price must be a whole number of LKR")
    .positive("price must be above 0"),
  confirmedLargeChange: z.boolean().optional().default(false),
  authenticatorCode: z.string().optional(),
  // Optional optimistic-concurrency token. When present, the action checks that
  // it represents the same instant as the row's updated_at before proceeding.
  // Accepts both ISO-8601 "Z" form and the Postgres "+00:00" / microsecond form.
  updatedAt: z
    .string()
    .refine((v) => !isNaN(new Date(v).getTime()), { message: "updatedAt must be a valid date-time string" })
    .optional(),
});

// z.guid(), not uuid(): some seeded rows have IDs that Postgres accepts but strict RFC 4122 does not.
export const setDocumentStatusSchema = z.object({
  documentId: z.guid(),
  action: z.enum(["publish", "hide"]),
  updatedAt: z.string().refine((v) => !isNaN(new Date(v).getTime())),
});

// Shape only: startDocumentFileUpload checks the allowed kinds, languages and formats itself.
export const startUploadSchema = z.object({
  documentId: z.guid(),
  kind: z.string(),
  language: z.string(),
  sortOrder: z.number().int(),
  format: z.string(),
  sizeBytes: z.number().int().nonnegative(),
});

export type SaveDocumentSchemaInput = z.input<typeof saveDocumentSchema>;
export type ChangeDocumentPriceSchemaInput = z.input<typeof changeDocumentPriceSchema>;

// ── Public routes (S-071) ───────────────────────────────────────────────────

export const publicDocumentsQuerySchema = z.object({
  category: z.string().uuid("invalid category id").optional(),
  type: z.enum(DOC_KINDS).optional(),
  sort: z.enum(["newest", "popular"]).optional().default("newest"),
  page: z.coerce
    .number()
    .int()
    .min(1, "page must be at least 1")
    .optional()
    .default(1),
});

export const previewRouteSchema = z.object({
  documentId: z.string().uuid("invalid document id"),
  language: z.enum(DOC_LANGUAGES),
  // AC5: out-of-range page (< 1 or > 3) returns not_found (404), not validation_failed (400).
  // Range check is done in the route handler after validation.
  page: z.coerce.number().int().optional().default(1),
});

export const listDocumentPickerSchema = z.object({
  search: z.string().max(200).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
});
