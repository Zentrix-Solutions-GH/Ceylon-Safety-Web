// @vitest-environment node
// L-010: a refused video or author action is audited without an actor. A made-up staff id
// breaks the actor_id foreign key where seed.sql was not run, and the row is lost.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn(), revalidateTag: vi.fn(), revalidatePath: vi.fn() }));
vi.mock("@/lib/config", () => ({
  serverConfig: { supabaseServiceRoleKey: "srk", videoPlaceholderKey: "placeholders/video.jpg" },
  publicConfig: { supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon" },
}));
const insert = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: () => ({ from: () => ({ insert }) }),
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/ratelimit", () => ({ checkAdminWriteLimit: vi.fn() }));
vi.mock("@/lib/videos/thumbnailCopy", () => ({ copyYouTubeThumbnail: vi.fn() }));
vi.mock("@/lib/media/validateMediaAsset", () => ({ validateMediaAsset: vi.fn() }));
vi.mock("@/lib/cache/purge", () => ({ purgeVideo: vi.fn() }));

import { requireStaff } from "@/lib/auth/server";
import { listAuthors } from "@/lib/authors/actions/listAuthors";
import { saveAuthor } from "@/lib/authors/actions/saveAuthor";
import { setAuthorActive } from "@/lib/authors/actions/setAuthorActive";
import { addVideo } from "@/lib/videos/actions/addVideo";
import { setVideoStatus } from "@/lib/videos/actions/setVideoStatus";
import { updateVideo } from "@/lib/videos/actions/updateVideo";

const ID = "00000000-0000-4000-8000-000000000010";
const AT = "2026-01-01T00:00:00Z";

beforeEach(() => {
  insert.mockReset().mockResolvedValue({ error: null });
  vi.mocked(requireStaff).mockResolvedValue({ ok: false, code: "not_allowed" } as never);
});

describe("refused actions are audited with no actor", () => {
  it.each<[string, () => Promise<unknown>]>([
    ["listAuthors", () => listAuthors({})],
    ["saveAuthor", () => saveAuthor({ name: "Eve" })],
    ["setAuthorActive", () => setAuthorActive({ id: ID, active: false, updatedAt: AT })],
    ["addVideo", () => addVideo({ youtubeLink: "https://youtu.be/dQw4w9WgXcQ", title: "T", categoryId: ID })],
    ["updateVideo", () => updateVideo({ id: ID, title: "T", updatedAt: AT })],
    ["setVideoStatus", () => setVideoStatus({ id: ID, action: "hide", updatedAt: AT })],
  ])("%s", async (_name, call) => {
    expect(await call()).toMatchObject({ ok: false, code: "not_allowed" });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ action: "permission.denied", actor_id: null }));
  });
});
