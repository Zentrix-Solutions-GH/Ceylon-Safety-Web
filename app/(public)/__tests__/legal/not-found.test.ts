import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/pages/server", () => ({
  getPage: vi.fn(),
}));

vi.mock("@/lib/content/render", () => ({
  renderArticleBody: vi.fn(() => null),
}));

const mockNotFound = vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); });
vi.mock("next/navigation", () => ({
  notFound: mockNotFound,
}));

import { getPage } from "@/lib/pages/server";

const mockGetPage = getPage as ReturnType<typeof vi.fn>;

describe("Legal pages — AC2: not found handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPage.mockResolvedValue({ type: "not_found" });
  });

  it("terms page calls notFound() when getPage returns not_found", async () => {
    const { default: Page } = await import("@/app/(public)/terms/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("privacy page calls notFound() when getPage returns not_found", async () => {
    const { default: Page } = await import("@/app/(public)/privacy/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("refund-policy page calls notFound() when getPage returns not_found", async () => {
    const { default: Page } = await import("@/app/(public)/refund-policy/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });

  it("disclaimer page calls notFound() when getPage returns not_found", async () => {
    const { default: Page } = await import("@/app/(public)/disclaimer/page");
    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });
});
