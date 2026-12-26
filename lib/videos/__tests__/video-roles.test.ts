// L-011: who may read and change videos. One test per role, through the REAL requireStaff.
// Only the Supabase clients and side effects are mocked. has_permission answers from
// PERMISSION_MAP, which permission-map.generated.test.sql keeps equal to role_permissions.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { PERMISSION_MAP } from "@/lib/auth/permissions";
import { fakeSession } from "../../../__tests__/helpers/access-token";

const caller = vi.hoisted(() => ({
  signedIn: true,
  role: null as string | null,
  status: "active",
  aal: "aal2",
  hasTotp: true,
}));
const mockRpc = vi.hoisted(() => vi.fn());
const mockVideoFrom = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk", videoPlaceholderKey: "placeholders/video.jpg" },
  publicConfig: {},
}));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn(), writeDenied: vi.fn() }));
vi.mock("@/lib/cache/purge", () => ({ purgeVideo: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/videos/thumbnailCopy", () => ({
  copyYouTubeThumbnail: vi.fn(async () => ({
    ok: true,
    thumbnailKey: "thumbnails/t.jpg",
    thumbnailSource: "youtube_copy",
  })),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(() => ({ from: mockVideoFrom })),
  createSupabaseServerClient: vi.fn(async () => ({
    auth: {
      getUser: async () =>
        caller.signedIn
          ? {
              data: {
                user: {
                  id: "u-1",
                  email: "person@example.com",
                  app_metadata: {},
                  user_metadata: {},
                  factors: caller.hasTotp ? [{ factor_type: "totp", status: "verified" }] : [],
                },
              },
              error: null,
            }
          : { data: { user: null }, error: { message: "no session" } },
      getSession: async () =>
        fakeSession({ id: "u-1", amr: [{ method: "password", timestamp: Math.floor(Date.now() / 1000) }] }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: caller.aal }, error: null }),
      },
    },
    from: (table: string) => {
      if (table === "profiles") return chain({ id: "u-1", status: caller.status });
      if (table === "user_roles") return chain(caller.role ? { role: caller.role } : null);
      throw new Error(`unexpected table ${table}`);
    },
    rpc: mockRpc,
  })),
}));

import { addVideo } from "@/lib/videos/actions/addVideo";
import { updateVideo } from "@/lib/videos/actions/updateVideo";
import { setVideoStatus } from "@/lib/videos/actions/setVideoStatus";
import { listAdminVideos } from "@/lib/videos/actions/listAdminVideos";
import { getVideoForEdit } from "@/lib/videos/actions/getVideoForEdit";

const VIDEO_ID = "00000000-0000-4000-8000-000000000030";
const CAT_ID = "00000000-0000-4000-8000-000000000020";
const UPDATED_AT = "2026-12-25T13:13:43.567446+00:00";
const ROW = {
  id: VIDEO_ID,
  youtube_id: "dQw4w9WgXcQ",
  title: "Test Video",
  description: null,
  category_id: CAT_ID,
  thumbnail_key: "thumbnails/t.jpg",
  thumbnail_source: "youtube_copy",
  locale: "en",
  status: "draft",
  published_at: null,
  updated_at: UPDATED_AT,
  created_at: UPDATED_AT,
};

/** A query chain that resolves to `row`; every builder method returns the chain. */
function chain(row: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "insert", "update", "eq", "is", "not", "order", "range"]) c[m] = () => c;
  c.single = c.maybeSingle = async () => ({ data: row, error: null });
  c.then = (resolve: (v: unknown) => unknown) =>
    Promise.resolve({ data: [row], count: 0, error: null }).then(resolve);
  return c;
}

function signInAs(role: string | null, overrides: Partial<typeof caller> = {}) {
  Object.assign(caller, { signedIn: true, status: "active", aal: "aal2", hasTotp: true, role }, overrides);
}

const status = (action: "publish" | "hide" | "unhide" | "delete") => () =>
  setVideoStatus({
    id: VIDEO_ID,
    action,
    updatedAt: UPDATED_AT,
    ...(action === "publish" ? { publishedAt: UPDATED_AT } : {}),
  });

const ACTIONS: [string, () => Promise<{ ok: boolean }>][] = [
  ["list", () => listAdminVideos({})],
  ["open for edit", () => getVideoForEdit(VIDEO_ID)],
  ["add", () => addVideo({ youtubeLink: "https://youtu.be/dQw4w9WgXcQ", title: "T", categoryId: CAT_ID })],
  ["update", () => updateVideo({ id: VIDEO_ID, title: "T", updatedAt: UPDATED_AT })],
  ["publish", status("publish")],
  ["hide", status("hide")],
  ["unhide", status("unhide")],
  ["delete", status("delete")],
];

beforeEach(() => {
  mockVideoFrom.mockReset().mockImplementation(() => chain(ROW));
  mockRpc.mockReset().mockImplementation(async (_fn: string, args: { p_action: string }) => ({
    data: PERMISSION_MAP[caller.role ?? ""]?.includes(args.p_action) ?? false,
    error: null,
  }));
});

describe.each(ACTIONS)("videos: %s, per role", (_name, act) => {
  it.each(["super_admin", "admin", "editor"])("%s succeeds", async (role) => {
    signInAs(role);
    expect((await act()).ok).toBe(true);
    // Super Admin passes without a lookup. The others hold many permissions, so
    // pin the one that was asked for.
    if (role !== "super_admin") {
      expect(mockRpc.mock.calls).toEqual([["has_permission", { p_action: "videos.*" }]]);
    }
  });

  it.each([
    ["customer with an authenticator app", null, {}, "not_allowed"],
    ["ordinary customer", null, { hasTotp: false, aal: "aal1" }, "mfa_required"],
    ["signed out", null, { signedIn: false }, "reauth_required"],
    ["editor without the authenticator step", "editor", { aal: "aal1" }, "mfa_required"],
    ["suspended editor", "editor", { status: "suspended" }, "account_suspended"],
  ])("%s is refused and no video is read or changed", async (_who, role, overrides, code) => {
    signInAs(role, overrides);
    expect(await act()).toEqual({ ok: false, code });
    expect(mockVideoFrom).not.toHaveBeenCalled();
  });
});
