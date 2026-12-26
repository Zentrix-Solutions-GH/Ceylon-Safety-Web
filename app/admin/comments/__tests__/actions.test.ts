// L-010: the server action wrappers hand their input to the lib functions unchanged.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mockModerate = vi.fn();
const mockBulk = vi.fn();

vi.mock("@/lib/engagement/actions/moderateComment", () => ({
  moderateComment: (input: unknown) => mockModerate(input),
}));
vi.mock("@/lib/engagement/actions/bulkRejectComments", () => ({
  bulkRejectComments: (items: unknown) => mockBulk(items),
}));

import { moderateCommentAction, bulkRejectAction } from "@/app/admin/comments/actions";

beforeEach(() => {
  mockModerate.mockReset();
  mockBulk.mockReset();
});

describe("comment actions", () => {
  it("moderateCommentAction passes its input on and returns the result", async () => {
    const input = { id: "id-1", contentType: "video", action: "approve", fromStatus: "pending" } as const;
    const result = { ok: false, code: "not_allowed" };
    mockModerate.mockResolvedValue(result);
    await expect(moderateCommentAction(input)).resolves.toBe(result);
    expect(mockModerate).toHaveBeenCalledWith(input);
  });

  it("bulkRejectAction passes its items on and returns the result", async () => {
    const items = [{ id: "id-1", contentType: "article" as const }];
    const result = { ok: true, rejected: ["id-1"], skipped: [] };
    mockBulk.mockResolvedValue(result);
    await expect(bulkRejectAction(items)).resolves.toBe(result);
    expect(mockBulk).toHaveBeenCalledWith(items);
  });
});
