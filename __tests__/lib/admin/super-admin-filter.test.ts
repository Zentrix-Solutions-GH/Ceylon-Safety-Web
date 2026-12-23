import { describe, it, expect, vi } from "vitest";

import { excludeSuperAdmins } from "@/lib/admin/super-admin-filter";

describe("excludeSuperAdmins", () => {
  it("adds a NOT IN filter on user_id", () => {
    const query = { not: vi.fn(() => "filtered") };
    expect(excludeSuperAdmins(query, ["a", "b"])).toBe("filtered");
    expect(query.not).toHaveBeenCalledWith("user_id", "in", "(a,b)");
  });

  it("leaves the query alone when there are no super admins", () => {
    const query = { not: vi.fn() };
    expect(excludeSuperAdmins(query, [])).toBe(query);
    expect(query.not).not.toHaveBeenCalled();
  });
});
