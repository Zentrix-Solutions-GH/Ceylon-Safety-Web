// L-011: who gets past the real app/admin/layout.tsx, per role.

import * as React from "react";
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: m.redirect,
  usePathname: () => "/admin/videos",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/auth/server", () => ({ getCurrentUser: m.getCurrentUser }));
vi.mock("@/lib/auth/actions/sign-out", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => {
    throw new Error("no database in this test");
  }),
}));
vi.mock("@/app/admin/today-cache", () => ({ getAdminTodayCached: vi.fn(async () => ({ ok: false })) }));

import AdminLayout from "@/app/admin/layout";

const user = (claimedRole: string | null) => ({ id: "u-1", email: "person@example.com", claimedRole });
const open = () => AdminLayout({ children: <p>page content</p> });

beforeEach(() => vi.clearAllMocks());

describe("admin layout access, per role", () => {
  it.each(["super_admin", "admin", "editor"])("%s sees the page", async (role) => {
    m.getCurrentUser.mockResolvedValue(user(role));
    render(await open());
    expect(screen.getByText("page content")).toBeInTheDocument();
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it.each([
    ["signed-in customer", user(null)],
    ["a role that is not staff", user("customer")],
    ["signed out", null],
  ])("%s is sent to sign in", async (_who, current) => {
    m.getCurrentUser.mockResolvedValue(current);
    await expect(open()).rejects.toThrow(/^NEXT_REDIRECT:\/sign-in$/);
  });
});
