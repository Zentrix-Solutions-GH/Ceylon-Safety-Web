// L-022: the loaders must report why staff were refused. "Sign in again" reported
// as not_allowed gave staff a 404 on pages they may open.
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireStaff = vi.fn();
const serviceClient = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/config", () => ({ publicConfig: {}, serverConfig: {} }));
vi.mock("@/lib/audit/index", () => ({ writeAuditRow: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({ requireStaff }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: serviceClient,
  createSupabaseServerClient: serviceClient,
}));

const ID = "11111111-1111-4111-8111-111111111111";
const LOADERS: [string, () => Promise<unknown>][] = [
  ["getOrdersList", async () => (await import("@/lib/admin/actions/orders")).getOrdersList({ page: 1 })],
  ["getOrderDetail", async () => (await import("@/lib/admin/actions/orders")).getOrderDetail(ID)],
  ["getBankTransferQueue", async () => (await import("@/lib/admin/actions/bank-transfers")).getBankTransferQueue()],
  ["getBankTransferDetail", async () => (await import("@/lib/admin/actions/bank-transfers")).getBankTransferDetail(ID)],
  ["getDownloadRequestQueue", async () => (await import("@/lib/admin/actions/download-requests")).getDownloadRequestQueue()],
  ["listDocuments", async () => (await import("@/lib/admin/actions/documents")).listDocuments()],
  ["getDocument", async () => (await import("@/lib/admin/actions/documents")).getDocument(ID)],
  ["listAuthors", async () => (await import("@/lib/authors/actions/listAuthors")).listAuthors({})],
  ["loadSettingsGroups", async () => (await import("@/lib/admin/actions/settings")).loadSettingsGroups()],
];

describe.each(LOADERS)("%s", (_name, load) => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["reauth_required", "reauth_required"],
    ["mfa_required", "mfa_required"],
    ["not_allowed", "not_allowed"],
    ["account_suspended", "not_allowed"],
    ["unknown", "unknown"],
  ])("reports %s as %s and reads nothing", async (refusal, code) => {
    requireStaff.mockResolvedValue({ ok: false, code: refusal });
    expect(await load()).toEqual({ ok: false, code });
    expect(serviceClient).not.toHaveBeenCalled();
  });
});
