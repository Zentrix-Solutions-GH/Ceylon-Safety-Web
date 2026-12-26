// S-053: EC6 — permission matrix for all video actions

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk", videoPlaceholderKey: "placeholders/video.jpg" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(),
}));
vi.mock("@/lib/audit/index", () => ({
  writeAuditRow: vi.fn(),
}));
vi.mock("@/lib/videos/thumbnailCopy", () => ({
  copyYouTubeThumbnail: vi.fn(),
}));
vi.mock("@/lib/cache/purge", () => ({
  purgeVideo: vi.fn(),
}));

import { requireStaff } from "@/lib/auth/server";
import { writeAuditRow } from "@/lib/audit/index";
import { addVideo } from "@/lib/videos/actions/addVideo";
import { updateVideo } from "@/lib/videos/actions/updateVideo";
import { setVideoStatus } from "@/lib/videos/actions/setVideoStatus";
import { listAdminVideos } from "@/lib/videos/actions/listAdminVideos";
import { getVideoForEdit } from "@/lib/videos/actions/getVideoForEdit";

const NOT_ALLOWED = { ok: false as const, code: "not_allowed" as const };
const CAT = "00000000-0000-4000-8000-000000000020";
const VID = "00000000-0000-4000-8000-000000000030";

beforeEach(() => {
  vi.mocked(requireStaff).mockResolvedValue(NOT_ALLOWED as never);
  vi.mocked(writeAuditRow).mockResolvedValue(undefined);
});

describe("EC6: caller without videos.* gets not_allowed", () => {
  it("addVideo returns not_allowed", async () => {
    const result = await addVideo({ youtubeLink: "https://youtu.be/dQw4w9WgXcQ", title: "T", categoryId: CAT });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });

  it("addVideo writes permission.denied audit row", async () => {
    await addVideo({ youtubeLink: "https://youtu.be/dQw4w9WgXcQ", title: "T", categoryId: CAT });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "permission.denied" }));
  });

  it("updateVideo returns not_allowed", async () => {
    const result = await updateVideo({ id: VID, title: "T", updatedAt: "2026-01-01T00:00:00Z" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });

  it("updateVideo writes permission.denied audit row", async () => {
    await updateVideo({ id: VID, title: "T", updatedAt: "2026-01-01T00:00:00Z" });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "permission.denied" }));
  });

  it("setVideoStatus returns not_allowed", async () => {
    const result = await setVideoStatus({ id: VID, action: "hide", updatedAt: "2026-01-01T00:00:00Z" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });

  it("setVideoStatus writes permission.denied audit row", async () => {
    await setVideoStatus({ id: VID, action: "hide", updatedAt: "2026-01-01T00:00:00Z" });
    expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "permission.denied" }));
  });

  it("listAdminVideos returns not_allowed", async () => {
    const result = await listAdminVideos({});
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("not_allowed");
  });
});

describe("L-011 B6: each refusal is returned as itself", () => {
  const UPDATED = "2026-12-25T13:13:43.567446+00:00";
  const actions: [string, () => Promise<{ ok: boolean; code?: string }>, boolean][] = [
    // name, call, is a write
    ["listAdminVideos", () => listAdminVideos({}), false],
    ["getVideoForEdit", () => getVideoForEdit(VID), false],
    ["addVideo", () => addVideo({ youtubeLink: "https://youtu.be/dQw4w9WgXcQ", title: "T", categoryId: CAT }), true],
    ["updateVideo", () => updateVideo({ id: VID, title: "T", updatedAt: UPDATED }), true],
    ["setVideoStatus", () => setVideoStatus({ id: VID, action: "hide", updatedAt: UPDATED }), true],
  ];
  const codes = ["not_allowed", "mfa_required", "reauth_required", "account_suspended"] as const;

  describe.each(actions)("%s", (_name, call, isWrite) => {
    it.each(codes)("returns %s", async (code) => {
      vi.mocked(writeAuditRow).mockClear();
      vi.mocked(requireStaff).mockResolvedValue({ ok: false, code } as never);
      expect(await call()).toEqual({ ok: false, code });

      if (isWrite) {
        expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ action: "permission.denied" }));
      } else if (code !== "not_allowed") {
        expect(writeAuditRow).not.toHaveBeenCalled();
      }
    });
  });
});

describe("L-011: every refused write is audited with its reason", () => {
  const UPDATED = "2026-12-25T13:13:43.567446+00:00";
  // [name, call with the given id, entity id expected for a valid video id]
  const writes: [string, (id: string) => Promise<unknown>, string][] = [
    ["addVideo", () => addVideo({ youtubeLink: "dQw4w9WgXcQ", title: "T", categoryId: CAT }), ""],
    ["updateVideo", (id) => updateVideo({ id, title: "T", updatedAt: UPDATED }), VID],
    ["setVideoStatus", (id) => setVideoStatus({ id, action: "hide", updatedAt: UPDATED }), VID],
  ];
  // What requireStaff really returns for each caller
  const callers = [
    ["signed out", "reauth_required"],
    ["customer without TOTP", "mfa_required"],
    ["customer with TOTP", "not_allowed"],
    ["suspended staff", "account_suspended"],
  ] as const;

  describe.each(writes)("%s", (_name, call, entityId) => {
    it.each(callers)("%s", async (_caller, code) => {
      vi.mocked(writeAuditRow).mockClear();
      vi.mocked(requireStaff).mockResolvedValue({ ok: false, code } as never);
      expect(await call(VID)).toEqual({ ok: false, code });
      expect(writeAuditRow).toHaveBeenCalledTimes(1);
      expect(writeAuditRow).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "permission.denied",
          entityType: "video",
          entityId,
          after: { permission: "videos.*", reason: code },
        })
      );
    });

    it("never records an id that is not a video id", async () => {
      vi.mocked(writeAuditRow).mockClear();
      vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "not_allowed" } as never);
      await call("someone@example.com");
      expect(writeAuditRow).toHaveBeenCalledWith(expect.objectContaining({ entityId: "" }));
    });
  });
});
