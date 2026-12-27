// @vitest-environment node
// L-011: the admin video queries against a real database, through PostgREST. The unit
// tests use a stand-in, so only this file proves that the embeds, filters, escaping and
// version check mean what we think.
//
// Skipped unless VIDEOS_DB_URL and VIDEOS_DB_KEY are set. It creates its own rows and
// removes them. To run, with the values that `supabase status` prints:
//   VIDEOS_DB_URL=<API URL> VIDEOS_DB_KEY=<service role key> \
//     npx vitest run lib/videos/__tests__/videos.db.test.ts

import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const URL = process.env.VIDEOS_DB_URL;
const KEY = process.env.VIDEOS_DB_KEY;
const db = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/config", () => ({ serverConfig: {}, publicConfig: {} }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceRoleClient: () => db.client }));
vi.mock("@/lib/auth/server", () => ({
  requireStaff: vi.fn(async () => ({ ok: true, user: { id: "staff-1", claimedRole: "admin" } })),
}));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn(async () => undefined) }));
vi.mock("@/lib/cache/purge", () => ({ purgeVideo: vi.fn(async () => ({ ok: true })) }));

import { listAdminVideos } from "@/lib/videos/actions/listAdminVideos";
import { getVideoForEdit } from "@/lib/videos/actions/getVideoForEdit";
import { updateVideo } from "@/lib/videos/actions/updateVideo";
import { setVideoStatus } from "@/lib/videos/actions/setVideoStatus";

const PAST = "2020-01-01T00:00:00Z";
const FUTURE = "2099-01-01T00:00:00Z";

describe.skipIf(!URL || !KEY)("admin videos against a real database", () => {
  const tag = randomUUID().slice(0, 8);
  const categoryId = randomUUID();
  const otherCategoryId = randomUUID();
  const videoIds: string[] = [];
  const articleIds: string[] = [];
  let client: SupabaseClient;

  async function insert(table: string, rows: object | object[]) {
    const { error } = await client.from(table).insert(rows);
    if (error) throw new Error(`${table}: ${error.message}`);
  }

  async function addVideo(title: string, over: Record<string, unknown> = {}) {
    const id = randomUUID();
    videoIds.push(id);
    await insert("videos", {
      id,
      youtube_id: id.replace(/-/g, "").slice(0, 11),
      title: `${tag} ${title}`,
      category_id: categoryId,
      thumbnail_key: "thumbnails/t.jpg",
      ...over,
    });
    return id;
  }

  async function addArticle(videoId: string, nodes: number, over: Record<string, unknown> = {}) {
    const id = randomUUID();
    articleIds.push(id);
    await insert("articles", { id, slug: `a-${id}`, title: `${tag} article`, ...over });
    await insert(
      "article_refs",
      Array.from({ length: nodes }, (_, i) => ({ article_id: id, node_id: `n${i}`, ref_type: "video", ref_id: videoId }))
    );
    return id;
  }

  /** Titles in the test category, without the tag. */
  async function titles(input: Parameters<typeof listAdminVideos>[0] = {}) {
    const result = await listAdminVideos({ categoryId, ...input });
    if (!result.ok) throw new Error(result.code);
    return result.videos.map((v) => v.title.replace(`${tag} `, ""));
  }

  beforeAll(async () => {
    client = createClient(URL!, KEY!, { auth: { persistSession: false } });
    db.client = client;
    await insert("categories", [
      { id: categoryId, name: `Videos ${tag}`, slug: `videos-${tag}` },
      { id: otherCategoryId, name: `Other ${tag}`, slug: `other-${tag}` },
    ]);
    await addVideo("draft 100% safe");
    await addVideo("published 1000 safe", { status: "published", published_at: PAST });
    await addVideo("scheduled a_b", { status: "published", published_at: FUTURE });
    await addVideo("hidden axb", { status: "hidden" });
    await addVideo("deleted", { deleted_at: PAST });
    await addVideo("elsewhere", { category_id: otherCategoryId });
  });

  afterAll(async () => {
    if (!client) return;
    // article_refs go with their articles
    for (const [table, ids] of [
      ["articles", articleIds],
      ["videos", videoIds],
      ["categories", [categoryId, otherCategoryId]],
    ] as const) {
      const { error } = await client.from(table).delete().in("id", [...ids]);
      if (error) throw new Error(`cleanup ${table}: ${error.message}`);
    }
  });

  it("lists live videos of the category, newest change first, with the category name", async () => {
    const result = await listAdminVideos({ categoryId });
    expect(result.ok && result.videos.map((v) => [v.title.replace(`${tag} `, ""), v.computedStatus, v.categoryName])).toEqual([
      ["hidden axb", "hidden", `Videos ${tag}`],
      ["scheduled a_b", "scheduled", `Videos ${tag}`],
      ["published 1000 safe", "published", `Videos ${tag}`],
      ["draft 100% safe", "draft", `Videos ${tag}`],
    ]);
  });

  it.each([
    [{ status: "draft" }, ["draft 100% safe"]],
    [{ status: "published" }, ["published 1000 safe"]],
    [{ status: "scheduled" }, ["scheduled a_b"]],
    [{ status: "hidden" }, ["hidden axb"]],
    [{ deleted: true }, ["deleted"]],
    [{ search: "SAFE" }, ["published 1000 safe", "draft 100% safe"]],
    [{ search: "100%" }, ["draft 100% safe"]],
    [{ search: "a_b" }, ["scheduled a_b"]],
    [{ search: "nothing like this" }, []],
  ] as [Parameters<typeof listAdminVideos>[0], string[]][])("filter %o", async (input, expected) => {
    expect(await titles(input)).toEqual(expected);
  });

  it("splits 26 videos into pages of 25 and 1 with no overlap", async () => {
    for (let i = 0; i < 26; i++) await addVideo(`page ${i}`, { category_id: otherCategoryId });
    const search = `${tag} page`;
    const first = await listAdminVideos({ categoryId: otherCategoryId, search });
    const second = await listAdminVideos({ categoryId: otherCategoryId, search, page: 2 });
    if (!first.ok || !second.ok) throw new Error("list failed");
    expect([first.videos.length, first.hasMore, second.videos.length, second.hasMore]).toEqual([25, true, 1, false]);
    expect(new Set([...first.videos, ...second.videos].map((v) => v.id)).size).toBe(26);
  });

  it("counts each live article that uses the video once", async () => {
    const id = await addVideo("used", { category_id: otherCategoryId });
    const other = await addVideo("used elsewhere", { category_id: otherCategoryId });
    await addArticle(id, 2);
    await addArticle(id, 1);
    await addArticle(id, 1, { deleted_at: PAST });
    await addArticle(other, 1);
    expect(await getVideoForEdit(id)).toMatchObject({ ok: true, video: { id }, articleCount: 2 });
    expect(await getVideoForEdit(videoIds[0])).toMatchObject({ ok: true, articleCount: 0 });
  });

  it("saves with the loaded version, then refuses the same version again", async () => {
    const id = await addVideo("edit me", { category_id: otherCategoryId });
    const loaded = await getVideoForEdit(id);
    if (!loaded.ok) throw new Error(loaded.code);
    const { updatedAt } = loaded.video;
    expect(await updateVideo({ id, title: `${tag} first`, updatedAt })).toMatchObject({ ok: true });
    expect(await updateVideo({ id, title: `${tag} second`, updatedAt })).toEqual({ ok: false, code: "version_conflict" });
    expect(await getVideoForEdit(id)).toMatchObject({ ok: true, video: { title: `${tag} first` } });
  });

  it("deletes with the loaded version; the video is then not_found", async () => {
    const id = await addVideo("delete me", { category_id: otherCategoryId });
    const loaded = await getVideoForEdit(id);
    if (!loaded.ok) throw new Error(loaded.code);
    const { updatedAt } = loaded.video;
    expect(await setVideoStatus({ id, action: "delete", updatedAt })).toMatchObject({ ok: true });
    expect(await getVideoForEdit(id)).toEqual({ ok: false, code: "not_found" });
    expect(await updateVideo({ id, title: "T", updatedAt })).toEqual({ ok: false, code: "not_found" });
  });
});
