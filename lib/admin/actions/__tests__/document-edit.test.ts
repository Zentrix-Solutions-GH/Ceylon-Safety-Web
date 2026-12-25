// L-008: the wrappers pass every argument through and return the action's own result.
import { describe, it, expect, vi, beforeEach } from "vitest";

const real = vi.hoisted(() => ({
  changeDocumentPrice: vi.fn(),
  startDocumentFileUpload: vi.fn(),
  completeDocumentFileUpload: vi.fn(),
  setDocumentStatus: vi.fn(),
  countArticleRefs: vi.fn(),
}));
vi.mock("../documents", () => real);

import * as wrappers from "../document-edit";

describe("document-edit action wrappers", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["changeDocumentPrice", [{ documentId: "d1", newPriceLkr: 2000, updatedAt: "2026-11-01T10:00:00Z" }]],
    ["startDocumentFileUpload", [{ documentId: "d1", kind: "full", language: "en", sortOrder: 0, format: "pptx", sizeBytes: 1 }]],
    ["completeDocumentFileUpload", ["f1"]],
    ["setDocumentStatus", ["d1", "publish", "2026-11-01T10:00:00Z"]],
    ["countArticleRefs", ["document", "d1"]],
  ] as const)("%s forwards its arguments and result", async (name, args) => {
    const result = { ok: false, code: "not_allowed" };
    real[name].mockResolvedValue(result);
    const wrapper = wrappers[name] as (...a: readonly unknown[]) => Promise<unknown>;
    await expect(wrapper(...args)).resolves.toBe(result);
    expect(real[name]).toHaveBeenCalledWith(...args);
  });
});
