// L-022 review: a denied person lands on /admin, which every staff role can open
import { describe, it, expect, vi, beforeEach } from "vitest";

const mockRedirect = vi.fn((url: string): never => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => mockRedirect(url) }));

const mockRequireSuperAdmin = vi.fn();
vi.mock("@/lib/auth/server", () => ({ requireSuperAdmin: () => mockRequireSuperAdmin() }));
const mockListStaff = vi.fn();
vi.mock("@/lib/admin/actions/staff-roles", () => ({ listStaff: () => mockListStaff() }));
vi.mock("@/app/admin/staff/StaffPageClient", () => ({ StaffPageClient: () => null }));

import StaffPage from "@/app/admin/staff/page";

beforeEach(() => vi.clearAllMocks());

describe("/admin/staff", () => {
  it.each(["not_allowed", "reauth_required", "mfa_required"])("%s goes to /admin and loads nothing", async (code) => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: false, code });
    await expect(StaffPage()).rejects.toThrow("NEXT_REDIRECT:/admin");
    expect(mockRedirect.mock.calls).toEqual([["/admin"]]);
    expect(mockListStaff).not.toHaveBeenCalled();
  });

  it("Super Admin gets the page", async () => {
    mockRequireSuperAdmin.mockResolvedValue({ ok: true, user: { id: "u1" } });
    mockListStaff.mockResolvedValue({ ok: true, staff: [] });
    await StaffPage();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
