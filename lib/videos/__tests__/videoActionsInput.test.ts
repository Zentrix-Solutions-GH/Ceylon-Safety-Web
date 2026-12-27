// L-011 — a server action can be called with anything.

import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk", videoPlaceholderKey: "placeholders/video.jpg" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));

import { requireStaff } from "@/lib/auth/server";
import {
  addVideoAction,
  updateVideoAction,
  publishVideoAction,
  setVideoStatusAction,
} from "@/lib/videos/actions/videoActions";

const actions: [string, (input: never) => Promise<unknown>][] = [
  ["addVideoAction", addVideoAction],
  ["updateVideoAction", updateVideoAction],
  ["publishVideoAction", publishVideoAction],
  ["setVideoStatusAction", setVideoStatusAction],
];
const inputs = [null, undefined, "nonsense"];

describe.each(actions)("%s", (_name, action) => {
  it.each(inputs)("refused caller with %j gets the auth code", async (input) => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "reauth_required" } as never);
    expect(await action(input as never)).toEqual({ ok: false, code: "reauth_required" });
  });

  it.each(inputs)("allowed caller with %j gets validation_failed", async (input) => {
    vi.mocked(requireStaff).mockResolvedValue({ ok: true, user: { id: "staff-1" } } as never);
    expect(await action(input as never)).toMatchObject({ ok: false, code: "validation_failed" });
  });
});
