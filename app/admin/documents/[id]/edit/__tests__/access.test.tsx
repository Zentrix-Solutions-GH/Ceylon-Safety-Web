// L-008 AC9: who can open the edit page, with the real requireStaff. Only the session and the
// database answers are faked; that admins and editors have documents.* is proved in supabase/tests/seed.test.sql.
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSession } from "@/__tests__/helpers/access-token";

const m = vi.hoisted(() => ({
  redirect: vi.fn(), user: null as Record<string, unknown> | null, role: null as string | null,
  aal: "aal2", status: "active", allowed: [] as string[], rpc: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => { m.redirect(to); throw new Error("NEXT_REDIRECT"); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/config", () => ({ publicConfig: { appUrl: "http://localhost:3000" }, serverConfig: {} }));
vi.mock("@/lib/audit", () => ({ writeDenied: vi.fn(), writeAuditRow: vi.fn() }));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: async () => [] }));
vi.mock("@/components/admin/DocumentForm", () => ({ DocumentForm: () => null }));
vi.mock("@/lib/admin/actions/document-edit", () => ({
  setDocumentStatus: vi.fn(), countArticleRefs: vi.fn(), changeDocumentPrice: vi.fn(),
  startDocumentFileUpload: vi.fn(), completeDocumentFileUpload: vi.fn(),
}));

const ID = "aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaaaa";
const DOC_ROW = {
  id: ID, title: "Fire Safety Checklist", slug: "fire", doc_kind: "checklist", category_id: ID, price_cents: 150000,
  status: "draft", language_slots: ["en", "si", "ta"].map((language) => ({ language, full: "ready", previews: ["ready", "ready", "ready"] })),
  updated_at: "2026-11-01T10:00:00Z", created_at: "2026-11-01T09:00:00Z", description: null, cover_image_key: null,
  page_count: 1, preview_pages: 3, download_count: 0, purchase_count: 0, seo_title: null, seo_description: null,
  published_at: null, categories: { name: "Fire" },
};

function rowFor(table: string) {
  if (table === "profiles") return { data: { id: "u1", status: m.status }, error: null };
  if (table === "user_roles") return m.role ? { data: { role: m.role }, error: null } : { data: null, error: { code: "PGRST116" } };
  return { data: DOC_ROW, error: null };
}
const from = (table: string) => {
  const chain = { select: () => chain, eq: () => chain, is: () => chain, single: async () => rowFor(table) };
  return chain;
};
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: m.user }, error: m.user ? null : { message: "no session" } }),
      getSession: async () => fakeSession(m.user as never),
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: m.aal }, error: null }) },
    },
    from,
    rpc: m.rpc,
  }),
  createSupabaseServiceRoleClient: () => ({ from }),
}));

import EditDocumentPage from "../page";

function signIn(role: string | null, hoursAgo = 1) {
  const timestamp = Math.floor(Date.now() / 1000) - hoursAgo * 3600;
  m.role = role;
  m.user = {
    id: "u1", email: "u1@example.com", app_metadata: {}, user_metadata: {}, aud: "authenticated",
    created_at: new Date().toISOString(), last_sign_in_at: new Date(timestamp * 1000).toISOString(),
    factors: [{ factor_type: "totp", status: "verified" }],
    amr: [{ method: "password", timestamp }, { method: "totp", timestamp }],
  };
}
const open = async () => render(await EditDocumentPage({ params: Promise.resolve({ id: ID }) }));
const controls = () => screen.queryAllByRole("button", { name: /^(Publish|Change price)$/ });

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m, { user: null, role: null, aal: "aal2", status: "active", allowed: ["documents.*"] });
  m.rpc.mockImplementation(async (_fn: string, args: { p_action: string }) => ({ data: m.allowed.includes(args.p_action), error: null }));
});

describe("document edit page access (AC9)", () => {
  it.each(["super_admin", "admin", "editor"])("%s gets the working controls", async (role) => {
    signIn(role);
    await open();
    expect(controls()).toHaveLength(2);
    expect(screen.getAllByText("PowerPoint file")).toHaveLength(3);
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("asks the database for documents.* and nothing else", async () => {
    signIn("editor");
    await open();
    expect(m.rpc.mock.calls).toEqual([["has_permission", { p_action: "documents.*" }]]);
  });

  it.each([
    ["a customer", () => signIn(null)],
    ["staff without documents.*", () => { signIn("editor"); m.allowed = ["articles.*"]; }],
    ["a suspended admin", () => { signIn("admin"); m.status = "suspended"; }],
  ])("%s is sent to /admin and sees nothing", async (_who, arrange) => {
    arrange();
    await expect(open()).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/admin");
    expect(controls()).toHaveLength(0);
  });

  it.each([
    ["signed out", () => {}, `/sign-in?next=${encodeURIComponent(`/admin/documents/${ID}/edit`)}`],
    ["staff signed in too long ago", () => signIn("admin", 13), `/sign-in?next=${encodeURIComponent(`/admin/documents/${ID}/edit`)}`],
    ["staff without the authenticator step", () => { signIn("admin"); m.aal = "aal1"; }, "/admin/mfa"],
    ["staff who never set up the authenticator", () => { signIn("admin"); m.user!.factors = []; }, "/admin/mfa"],
  ])("%s gets a way forward, not a denial", async (_who, arrange, href) => {
    arrange();
    await open();
    expect(screen.getByRole("link")).toHaveAttribute("href", href);
    expect(screen.queryByText(/permission/i)).not.toBeInTheDocument();
    expect(controls()).toHaveLength(0);
  });
});
