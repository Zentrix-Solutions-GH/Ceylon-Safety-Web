// L-022: the profile page hides self-deletion for staff, using the token's role
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { fakeAccessToken } from "../../helpers/access-token";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/components/profile/ProfileForm", () => ({
  ProfileForm: ({ isStaff }: { isStaff: boolean }) => <p>{isStaff ? "staff" : "not staff"}</p>,
}));

let claims: Record<string, unknown> = {};
vi.mock("@/lib/supabase/server", () => {
  const query = { select: () => query, eq: () => query, single: async () => ({ data: null }) };
  return {
    createSupabaseServerClient: async () => ({
      auth: {
        getUser: async () => ({ data: { user: { id: "u1", app_metadata: {}, identities: [] } } }),
        getSession: async () => ({
          data: { session: { access_token: fakeAccessToken({ sub: "u1", ...claims }) } },
        }),
      },
      from: () => query,
    }),
  };
});

import Page from "@/app/(customer)/profile/page";

describe("profile page", () => {
  it.each(["super_admin", "admin", "editor"])("treats %s as staff", async (role) => {
    claims = { user_role: role };
    render(await Page());
    expect(screen.getByText("staff")).toBeInTheDocument();
  });

  it("treats a customer as not staff", async () => {
    claims = { account_status: "active" };
    render(await Page());
    expect(screen.getByText("not staff")).toBeInTheDocument();
  });
});
