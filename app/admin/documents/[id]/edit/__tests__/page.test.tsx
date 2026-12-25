// L-008: /admin/documents/[id]/edit page — AC1, AC6, AC7, AC9

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// ─── Mocks ───────────────────────────────────────────────────────────────────

const mockRedirect = vi.fn();
const mockNotFound = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: (...args: unknown[]) => {
    mockRedirect(...args);
    throw new Error("NEXT_REDIRECT");
  },
  notFound: () => {
    mockNotFound();
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/admin/documents/test-id/edit",
}));

// Mock requireStaff per role (getDocument calls it internally — REAL getDocument runs)
const mockRequireStaff = vi.fn();
vi.mock("@/lib/auth/server", () => ({
  requireStaff: (...args: unknown[]) => mockRequireStaff(...args),
  requireSuperAdmin: vi.fn(),
}));

// Mock Supabase clients used by getDocument
const mockSingle = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceRoleClient: vi.fn(() => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            single: () => mockSingle(),
          }),
        }),
      }),
    }),
  })),
  createSupabaseServerClient: vi.fn(),
}));

// Mock listCategories
const mockListCategories = vi.fn();
vi.mock("@/lib/articles/listCategories", () => ({
  listCategories: (...args: unknown[]) => mockListCategories(...args),
}));

// Persistent mock references so vi.resetModules() does not lose them between tests.
const mockSetDocumentStatus = vi.fn();
const mockCountArticleRefs = vi.fn();
const mockChangeDocumentPrice = vi.fn();
const mockStartDocumentFileUpload = vi.fn();
const mockCompleteDocumentFileUpload = vi.fn();

// Mock server actions used by the real child components
vi.mock("@/lib/admin/actions/document-edit", () => ({
  setDocumentStatus: mockSetDocumentStatus,
  countArticleRefs: mockCountArticleRefs,
  changeDocumentPrice: mockChangeDocumentPrice,
  startDocumentFileUpload: mockStartDocumentFileUpload,
  completeDocumentFileUpload: mockCompleteDocumentFileUpload,
}));

vi.mock("@/lib/admin/actions/document-save", () => ({
  saveDocument: vi.fn().mockResolvedValue({ ok: false, code: "not_allowed" }),
}));

// Mock DocumentForm — the coordinator says it may stay stubbed
vi.mock("@/components/admin/DocumentForm", () => ({
  DocumentForm: () => <div data-testid="document-form">DocumentForm</div>,
}));

// Mock media upload hook
vi.mock("@/hooks/useMediaUpload", () => ({
  useMediaUpload: vi.fn(() => ({
    status: "idle" as const,
    errorCode: null,
    upload: vi.fn(),
    retry: vi.fn(),
  })),
}));

vi.mock("@/lib/media/publicUrl", () => ({
  publicUrl: (key: string) => `https://cdn.test.example.com/${key}`,
}));

vi.mock("@/lib/config", () => ({
  publicConfig: { appUrl: "http://localhost:3000" },
  serverConfig: { supportEmail: "support@example.com" },
}));

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const VALID_UUID = "aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaaaa";
const MALFORMED_ID = "not-a-uuid";

const MOCK_DOC_ROW = {
  id: VALID_UUID,
  title: "Fire Safety Checklist",
  slug: "fire-safety-checklist",
  doc_kind: "checklist",
  category_id: "11111111-1111-1111-8111-111111111111",
  price_cents: 150000,
  status: "draft",
  language_slots: [
    { language: "en", full: "ready", previews: ["ready", "missing", "missing"] },
    { language: "si", full: "ready", previews: ["ready", "missing", "missing"] },
    { language: "ta", full: "ready", previews: ["ready", "missing", "missing"] },
  ],
  updated_at: "2026-11-01T10:00:00Z",
  created_at: "2026-11-01T09:00:00Z",
  description: "A checklist.",
  cover_image_key: null,
  page_count: 10,
  preview_pages: 3,
  download_count: 0,
  purchase_count: 0,
  seo_title: null,
  seo_description: null,
  published_at: null,
  categories: { name: "Fire Safety" },
};

const CATEGORIES = [{ id: "11111111-1111-1111-8111-111111111111", name: "Fire Safety", slug: "fire-safety" }];

const STAFF_USER_BASE = {
  id: "u-staff",
  email: "staff@example.com",
  lastFullSignIn: new Date().toISOString(),
  hasTotpEnrolled: true,
  hasAuthenticatorLevel: true,
};

function makeStaffOk(role: string) {
  return { ok: true as const, user: { ...STAFF_USER_BASE, claimedRole: role } };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function renderPage(id = VALID_UUID) {
  const { default: Page } = await import("../page");
  const result = await Page({ params: Promise.resolve({ id }) });
  return render(result as React.ReactElement);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

// Raw Postgres timestamp with microseconds — the exact string getDocument passes through
const PG_UPDATED_AT = "2026-11-01T10:00:00.123456+00:00";

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  mockListCategories.mockResolvedValue(CATEGORIES);
  mockSingle.mockResolvedValue({ data: MOCK_DOC_ROW, error: null });
  // Safe defaults so non-AC6 tests continue to work
  mockSetDocumentStatus.mockResolvedValue({ ok: false, code: "not_allowed" });
  mockCountArticleRefs.mockResolvedValue({ ok: true, count: 0 });
  mockChangeDocumentPrice.mockResolvedValue({ ok: false, code: "not_allowed" });
  mockStartDocumentFileUpload.mockResolvedValue({ ok: false, code: "not_allowed" });
  mockCompleteDocumentFileUpload.mockResolvedValue({ ok: false, code: "not_allowed" });
});

// ─── AC1: all three controls present for super_admin ─────────────────────────

describe("EditDocumentPage — AC1: three controls rendered for super_admin", () => {
  it("renders Publish button, Change price button and Full file controls below the form", async () => {
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));

    await renderPage();

    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change price" })).toBeInTheDocument();
    // DocumentLanguageFiles shows "PowerPoint file" labels
    expect(screen.getAllByText("PowerPoint file").length).toBeGreaterThan(0);
    expect(mockRequireStaff).toHaveBeenCalledWith("documents.*");
  });
});

// ─── AC9: one test per role ───────────────────────────────────────────────────

describe("EditDocumentPage — AC9: super_admin sees edit controls", () => {
  it("renders Publish, Change price, and file controls for super_admin", async () => {
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));

    await renderPage();

    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change price" })).toBeInTheDocument();
    expect(screen.getAllByText("PowerPoint file").length).toBeGreaterThan(0);
    expect(mockRequireStaff).toHaveBeenCalledWith("documents.*");
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("EditDocumentPage — AC9: admin sees edit controls", () => {
  it("renders Publish, Change price, and file controls for admin", async () => {
    mockRequireStaff.mockResolvedValue(makeStaffOk("admin"));

    await renderPage();

    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change price" })).toBeInTheDocument();
    expect(screen.getAllByText("PowerPoint file").length).toBeGreaterThan(0);
    expect(mockRequireStaff).toHaveBeenCalledWith("documents.*");
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("EditDocumentPage — AC9: editor sees edit controls", () => {
  it("renders Publish, Change price, and file controls for editor", async () => {
    mockRequireStaff.mockResolvedValue(makeStaffOk("editor"));

    await renderPage();

    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change price" })).toBeInTheDocument();
    expect(screen.getAllByText("PowerPoint file").length).toBeGreaterThan(0);
    expect(mockRequireStaff).toHaveBeenCalledWith("documents.*");
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("EditDocumentPage — AC9: customer gets clean redirect to /admin", () => {
  it("throws NEXT_REDIRECT to /admin for not_allowed, renders none of the three controls", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "not_allowed" });

    let thrownError: Error | undefined;
    try {
      await renderPage();
    } catch (err) {
      thrownError = err as Error;
    }

    expect(thrownError?.message).toBe("NEXT_REDIRECT");
    expect(mockRequireStaff).toHaveBeenCalledWith("documents.*");
    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change price" })).not.toBeInTheDocument();
  });
});

describe("EditDocumentPage — AC9: signed out gets clean redirect to /admin", () => {
  it("throws NEXT_REDIRECT to /admin for unauthenticated, renders none of the three controls", async () => {
    mockRequireStaff.mockResolvedValue({ ok: false, code: "unauthenticated" });

    let thrownError: Error | undefined;
    try {
      await renderPage();
    } catch (err) {
      thrownError = err as Error;
    }

    expect(thrownError?.message).toBe("NEXT_REDIRECT");
    expect(mockRequireStaff).toHaveBeenCalledWith("documents.*");
    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change price" })).not.toBeInTheDocument();
  });
});

// ─── not_found and malformed id ───────────────────────────────────────────────

describe("EditDocumentPage — malformed id gives notFound", () => {
  it("throws NEXT_NOT_FOUND for a non-UUID id, without calling redirect", async () => {
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));

    let thrownError: Error | undefined;
    try {
      await renderPage(MALFORMED_ID);
    } catch (err) {
      thrownError = err as Error;
    }

    expect(thrownError?.message).toBe("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("EditDocumentPage — not_found from DB gives notFound", () => {
  it("throws NEXT_NOT_FOUND when document does not exist in DB, without calling redirect", async () => {
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));
    mockSingle.mockResolvedValue({ data: null, error: { code: "PGRST116" } });

    let thrownError: Error | undefined;
    try {
      await renderPage();
    } catch (err) {
      thrownError = err as Error;
    }

    expect(thrownError?.message).toBe("NEXT_NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

// ─── AC6: updatedAt flows through from DB row to action calls ─────────────────

describe("EditDocumentPage — AC6: Publish receives the raw DB updated_at string", () => {
  it("setDocumentStatus is called with the document id, 'publish', and exactly the raw Postgres timestamp", async () => {
    const user = userEvent.setup();
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));
    // Use a row with the raw Postgres updated_at form (microseconds + timezone)
    mockSingle.mockResolvedValue({
      data: { ...MOCK_DOC_ROW, updated_at: PG_UPDATED_AT },
      error: null,
    });
    // Publish succeeds so the button does not block
    mockSetDocumentStatus.mockResolvedValue({
      ok: true,
      documentId: VALID_UUID,
      updatedAt: "2026-11-01T11:00:00.000000+00:00",
    });

    await renderPage();

    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() =>
      expect(mockSetDocumentStatus).toHaveBeenCalledWith(VALID_UUID, "publish", PG_UPDATED_AT)
    );
  });
});

describe("EditDocumentPage — AC6: Change price receives the raw DB updated_at string", () => {
  it("changeDocumentPrice is called with updatedAt exactly equal to the raw Postgres timestamp", async () => {
    const user = userEvent.setup();
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));
    mockSingle.mockResolvedValue({
      data: { ...MOCK_DOC_ROW, updated_at: PG_UPDATED_AT },
      error: null,
    });
    mockChangeDocumentPrice.mockResolvedValue({
      ok: true,
      documentId: VALID_UUID,
      newPriceCents: 200000,
      updatedAt: "2026-11-01T11:00:00.000000+00:00",
    });

    await renderPage();

    // Open dialog, fill price and MFA code, submit
    await user.click(screen.getByRole("button", { name: "Change price" }));
    await user.type(screen.getByPlaceholderText("Enter new price in LKR"), "2000");
    await user.type(screen.getByPlaceholderText("6-digit code"), "123456");
    await user.click(screen.getByRole("button", { name: "Confirm change" }));

    await waitFor(() =>
      expect(mockChangeDocumentPrice).toHaveBeenCalledWith(
        expect.objectContaining({ updatedAt: PG_UPDATED_AT })
      )
    );
  });
});

describe("EditDocumentPage — AC6: version_conflict from Publish shows canonical message, Publish still offered", () => {
  it("shows the version_conflict error and the Publish button is still present", async () => {
    const user = userEvent.setup();
    mockRequireStaff.mockResolvedValue(makeStaffOk("super_admin"));
    mockSetDocumentStatus.mockResolvedValue({ ok: false, code: "version_conflict" });

    await renderPage();

    await user.click(screen.getByRole("button", { name: "Publish" }));

    await waitFor(() =>
      expect(
        screen.getByText(
          "Someone else changed this while you were editing. Reload to see their changes. Your text is kept."
        )
      ).toBeInTheDocument()
    );

    // Publish is still offered — status did not change to published
    expect(screen.getByRole("button", { name: "Publish" })).toBeInTheDocument();
  });
});

// ─── AC7: /new page does not render the three controls ───────────────────────

describe("EditDocumentPage — AC7: /new renders none of the three controls", () => {
  it("new document page does not render Publish, Change price, or file controls", async () => {
    mockListCategories.mockResolvedValue(CATEGORIES);

    const { default: NewPage } = await import("../../../new/page");
    const result = await NewPage();
    render(result as React.ReactElement);

    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change price" })).not.toBeInTheDocument();
    expect(screen.queryByText("PowerPoint file")).not.toBeInTheDocument();
  });
});
