import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/admin/list-users", () => ({ listUsers: vi.fn() }));
vi.mock("@/components/admin/UsersListClient", () => ({
  default: () => null,
}));

import AdminUsersPage from "@/app/admin/users/page";
import { listUsers } from "@/lib/admin/list-users";
import { notFound } from "next/navigation";

// ─── AC5: permission gate ────────────────────────────────────────────────────

describe("AC5: permission gate", () => {
  beforeEach(() => {
    vi.mocked(notFound).mockClear();
    vi.mocked(listUsers).mockReset();
  });

  it("calls notFound() when listUsers returns not_allowed", async () => {
    vi.mocked(listUsers).mockResolvedValue({ ok: false, code: "not_allowed" });
    await AdminUsersPage({ searchParams: Promise.resolve({}) }).catch(() => {});
    expect(vi.mocked(notFound)).toHaveBeenCalledOnce();
  });

  it("does NOT call notFound() on other errors", async () => {
    vi.mocked(listUsers).mockResolvedValue({ ok: false, code: "rate_limited" });
    await AdminUsersPage({ searchParams: Promise.resolve({}) }).catch(() => {});
    expect(vi.mocked(notFound)).not.toHaveBeenCalled();
  });
});
