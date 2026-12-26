// L-010: the real getSuperAdminIds / getSuperAdminIdsStrict against a failing user_roles query.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn() }));
vi.mock("@/lib/audit/index", () => ({ writeSessionStart: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(),
  createSupabaseServiceRoleClient: vi.fn(),
}));

import { createSupabaseServiceRoleClient } from "@/lib/supabase/server";
import { fakeSupabase, type Reply } from "./helpers/fakeSupabase";

const SA_ID = "7765b438-c85d-4489-8687-62317a39110f";
const ok: Reply = { data: [{ user_id: SA_ID }] };
const down: Reply = { data: null, error: { code: "XX000", message: "down" } };
let reply: Reply;

/** A fresh module, so each test starts with an empty cache. */
async function load() {
  vi.resetModules();
  const supabase = await import("@/lib/supabase/server");
  const fake = fakeSupabase(() => reply);
  vi.mocked(supabase.createSupabaseServiceRoleClient).mockReturnValue(fake.client as never);
  return { fake, ...(await import("@/lib/admin/today")) };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(createSupabaseServiceRoleClient).mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Super Admin ids when user_roles cannot be read", () => {
  it("cold cache: strict throws, the lenient one still returns []", async () => {
    reply = down;
    const { getSuperAdminIds, getSuperAdminIdsStrict } = await load();
    await expect(getSuperAdminIdsStrict()).rejects.toThrow();
    expect(await getSuperAdminIds()).toEqual([]);
    // the failure was not cached as "no Super Admins"
    await expect(getSuperAdminIdsStrict()).rejects.toThrow();
  });

  it.each([
    ["warm", 60_000],
    ["stale", 6 * 60_000],
  ])("%s cache: strict throws, the lenient one returns the cached ids", async (_name, elapsed) => {
    reply = ok;
    const { getSuperAdminIds, getSuperAdminIdsStrict } = await load();
    expect(await getSuperAdminIdsStrict()).toEqual([SA_ID]);
    reply = down;
    vi.advanceTimersByTime(elapsed);
    await expect(getSuperAdminIdsStrict()).rejects.toThrow();
    expect(await getSuperAdminIds()).toEqual([SA_ID]);
  });
});

describe("a Super Admin added while the ids are cached", () => {
  const NEW_ID = "0710bdf0-2da9-4544-96c4-309b9827cafb";

  it("strict sees them at once, and the cached counts follow", async () => {
    reply = ok;
    const { fake, getSuperAdminIds, getSuperAdminIdsStrict } = await load();
    await getSuperAdminIds();
    reply = { data: [{ user_id: SA_ID }, { user_id: NEW_ID }] };
    expect(await getSuperAdminIds()).toEqual([SA_ID]);
    expect(await getSuperAdminIdsStrict()).toEqual([SA_ID, NEW_ID]);
    expect(await getSuperAdminIds()).toEqual([SA_ID, NEW_ID]);
    expect(fake.queries.map((q) => [q.table, q.select, q.calls])).toEqual(
      Array(2).fill(["user_roles", "user_id", [["eq", "role", "super_admin"]]])
    );
  });
});
