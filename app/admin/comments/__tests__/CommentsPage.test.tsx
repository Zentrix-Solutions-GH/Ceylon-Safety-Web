// L-010: Admin comments moderation page — tests

import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

// ─── matchMedia stub ──────────────────────────────────────────────────────────
Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

// ─── UI component mocks (keep compilation fast — test behaviour, not library) ─

vi.mock("@/components/ui/button", () => ({
  Button: ({ children, onClick, disabled, ...rest }: React.ComponentProps<"button">) =>
    React.createElement("button", { onClick, disabled, ...rest }, children),
}));
vi.mock("@/components/ui/badge", () => ({
  Badge: ({ children, ...rest }: React.ComponentProps<"span">) =>
    React.createElement("span", rest, children),
}));
vi.mock("@/components/ui/checkbox", () => ({
  Checkbox: ({ onCheckedChange, checked, ...rest }: { onCheckedChange?: () => void; checked?: boolean; [key: string]: unknown }) =>
    React.createElement("input", { type: "checkbox", checked, onChange: () => onCheckedChange?.(), ...rest }),
}));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }: { open?: boolean; children?: React.ReactNode }) =>
    open ? React.createElement(React.Fragment, null, children) : null,
  DialogContent: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", { role: "dialog" }, children),
  DialogHeader: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", null, children),
  DialogTitle: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("h2", null, children),
  DialogDescription: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("p", null, children),
  DialogFooter: ({ children }: { children?: React.ReactNode }) =>
    React.createElement("div", null, children),
  DialogClose: ({ children, asChild }: { children?: React.ReactNode; asChild?: boolean }) =>
    asChild ? React.createElement(React.Fragment, null, children) : React.createElement("button", null, children),
}));

// ─── Action mocks ──────────────────────────────────────────────────────────────

const mockModerateComment = vi.fn();
const mockBulkRejectComments = vi.fn();
const mockListComments = vi.fn();

vi.mock(
  "@/lib/engagement/actions/listCommentsForModeration",
  () => ({ listCommentsForModeration: (...args: unknown[]) => mockListComments(...args) })
);
vi.mock(
  "@/lib/engagement/actions/moderateComment",
  () => ({ moderateComment: (...args: unknown[]) => mockModerateComment(...args) })
);
vi.mock(
  "@/lib/engagement/actions/bulkRejectComments",
  () => ({ bulkRejectComments: (...args: unknown[]) => mockBulkRejectComments(...args) })
);
vi.mock("@/app/admin/comments/actions", () => ({
  moderateCommentAction: (commentId: unknown, action: unknown) => mockModerateComment(commentId, action),
  bulkRejectAction: (ids: unknown) => mockBulkRejectComments(ids),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: React.ReactNode; [key: string]: unknown }) =>
    React.createElement("a", { href, ...rest }, children),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/admin/comments",
  redirect: vi.fn(),
  notFound: vi.fn(),
}));
vi.mock("next/cache", () => ({ unstable_noStore: vi.fn() }));

// ─── Type ──────────────────────────────────────────────────────────────────────

interface ModerationRow {
  id: string;
  body: string;
  status: "pending" | "approved" | "rejected";
  contentType: "article" | "video";
  contentTitle: string;
  contentSlug: string;
  contentId: string;
  writerDisplayName: string;
  writerSuspended: boolean;
  createdAt: string;
  moderatorName: string | null;
  moderatedAt: string | null;
}

function makeRow(overrides: Partial<ModerationRow> = {}): ModerationRow {
  return {
    id: "00000000-0000-0000-0000-000000000001",
    body: "A pending comment body",
    status: "pending",
    contentType: "article",
    contentTitle: "Safety at Work",
    contentSlug: "safety-at-work",
    contentId: "00000000-0000-0000-0000-000000000099",
    writerDisplayName: "Alice",
    writerSuspended: false,
    createdAt: "2026-11-01T10:00:00Z",
    moderatorName: null,
    moderatedAt: null,
    ...overrides,
  };
}

// ─── Import after mocks ────────────────────────────────────────────────────────

import { CommentQueueClient } from "@/app/admin/comments/CommentQueueClient";

// ─── Render helper ─────────────────────────────────────────────────────────────

function renderQueue(comments: ModerationRow[]) {
  render(
    React.createElement(CommentQueueClient, {
      initialComments: comments,
      nextCursor: null,
      initialState: "pending",
    })
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockModerateComment.mockResolvedValue({ ok: true });
  mockBulkRejectComments.mockResolvedValue({ ok: true, rejected: [], skipped: [] });
});

// ─── Test 1 ───────────────────────────────────────────────────────────────────

describe("renders the pending comments queue", () => {
  it("shows comment body, author, content title, and date for each pending comment", () => {
    renderQueue([
      makeRow({ id: "id-1", body: "First comment body", writerDisplayName: "Bob", contentTitle: "Fire Safety" }),
      makeRow({ id: "id-2", body: "Second comment body", writerDisplayName: "Carol", contentTitle: "Chemical Hazards", contentType: "video", contentSlug: "" }),
    ]);

    expect(screen.getByText("First comment body")).toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();
    expect(screen.getByText("Fire Safety")).toBeInTheDocument();
    expect(screen.getByText("Second comment body")).toBeInTheDocument();
    expect(screen.getByText("Carol")).toBeInTheDocument();
    expect(screen.getByText("Chemical Hazards")).toBeInTheDocument();
  });
});

// ─── Test 2 ───────────────────────────────────────────────────────────────────

describe("shows full comment body", () => {
  it("renders all 500 characters without truncation", () => {
    const longBody = "A".repeat(500);
    renderQueue([makeRow({ body: longBody })]);
    expect(screen.getByText(longBody)).toBeInTheDocument();
  });
});

// ─── Test 3 ───────────────────────────────────────────────────────────────────

describe("action buttons for pending comment", () => {
  it("shows Approve, Reject, and Delete buttons", () => {
    renderQueue([makeRow()]);
    expect(screen.getByRole("button", { name: /approve/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^reject$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^delete$/i })).toBeInTheDocument();
  });
});

// ─── Test 4 ───────────────────────────────────────────────────────────────────

describe("suspended writer badge", () => {
  it("shows a suspended indicator when writerSuspended is true", () => {
    renderQueue([makeRow({ writerSuspended: true, writerDisplayName: "Dave" })]);
    const suspended =
      screen.queryByText(/suspend/i) ??
      screen.queryByLabelText(/suspend/i) ??
      document.querySelector("[data-suspended]");
    expect(suspended).not.toBeNull();
  });
});

// ─── Test 5 & 6 ───────────────────────────────────────────────────────────────

describe("deleted content label", () => {
  it("shows 'Deleted article' when contentTitle is empty and contentType is 'article'", () => {
    renderQueue([makeRow({ contentTitle: "", contentType: "article", contentSlug: "" })]);
    expect(screen.getByText(/deleted article/i)).toBeInTheDocument();
  });

  it("shows 'Deleted video' when contentTitle is empty and contentType is 'video'", () => {
    renderQueue([makeRow({ contentTitle: "", contentType: "video", contentSlug: "" })]);
    expect(screen.getByText(/deleted video/i)).toBeInTheDocument();
  });
});

// ─── Test 7 ───────────────────────────────────────────────────────────────────

describe("Delete confirmation dialog", () => {
  it("shows a confirmation dialog when Delete is clicked, before calling any action", () => {
    renderQueue([makeRow()]);

    fireEvent.click(screen.getByRole("button", { name: /^delete$/i }));

    const dialog =
      screen.queryByRole("dialog") ??
      screen.queryByRole("alertdialog") ??
      screen.queryByText(/are you sure/i) ??
      screen.queryByText(/confirm/i);
    expect(dialog).not.toBeNull();
    expect(mockModerateComment).not.toHaveBeenCalled();
  });
});

// ─── Test 8 ───────────────────────────────────────────────────────────────────

describe("Approve button action", () => {
  it("calls moderateComment with correct commentId and action='approve'", async () => {
    const commentId = "00000000-0000-0000-0000-000000000042";
    renderQueue([makeRow({ id: commentId })]);

    fireEvent.click(screen.getByRole("button", { name: /approve/i }));

    await waitFor(() => {
      expect(mockModerateComment).toHaveBeenCalledWith(commentId, "approve");
    });
  });
});

// ─── Test 9 ───────────────────────────────────────────────────────────────────

describe("Reject button action", () => {
  it("calls moderateComment with correct commentId and action='reject'", async () => {
    const commentId = "00000000-0000-0000-0000-000000000043";
    renderQueue([makeRow({ id: commentId })]);

    fireEvent.click(screen.getByRole("button", { name: /^reject$/i }));

    await waitFor(() => {
      expect(mockModerateComment).toHaveBeenCalledWith(commentId, "reject");
    });
  });
});

// ─── Test 10 ──────────────────────────────────────────────────────────────────

describe("Bulk reject", () => {
  it("calls bulkRejectComments with both selected comment ids", async () => {
    const id1 = "00000000-0000-0000-0000-000000000011";
    const id2 = "00000000-0000-0000-0000-000000000022";
    renderQueue([
      makeRow({ id: id1, body: "Comment 1" }),
      makeRow({ id: id2, body: "Comment 2" }),
    ]);

    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(checkboxes[0]);
    fireEvent.click(checkboxes[1]);

    fireEvent.click(screen.getByRole("button", { name: /reject selected/i }));

    await waitFor(() => {
      expect(mockBulkRejectComments).toHaveBeenCalledWith(expect.arrayContaining([id1, id2]));
    });
  });
});

// ─── Test 11 ──────────────────────────────────────────────────────────────────

describe("empty queue", () => {
  it("shows empty-state text when no comments are returned", () => {
    renderQueue([]);
    const empty =
      screen.queryByText(/no comments/i) ??
      screen.queryByText(/queue is empty/i) ??
      screen.queryByText(/nothing/i) ??
      screen.queryByText(/all clear/i);
    expect(empty).not.toBeNull();
  });
});

// ─── Test 12 ──────────────────────────────────────────────────────────────────

describe("state filter tabs (AC7)", () => {
  it("renders Pending, Approved and Rejected links and marks the active one with aria-current=page", () => {
    render(
      React.createElement(CommentQueueClient, {
        initialComments: [],
        nextCursor: null,
        initialState: "approved",
      })
    );
    const pending = screen.getByRole("link", { name: "Pending" });
    const approved = screen.getByRole("link", { name: "Approved" });
    const rejected = screen.getByRole("link", { name: "Rejected" });

    expect(pending).toHaveAttribute("href", "?state=pending");
    expect(approved).toHaveAttribute("href", "?state=approved");
    expect(rejected).toHaveAttribute("href", "?state=rejected");
    expect(approved).toHaveAttribute("aria-current", "page");
    expect(pending).not.toHaveAttribute("aria-current");
    expect(rejected).not.toHaveAttribute("aria-current");
  });
});

// ─── Test 13 ──────────────────────────────────────────────────────────────────

describe("noindex metadata", () => {
  it("exports metadata with robots.index = false", async () => {
    const mod = await import("@/app/admin/comments/page");
    expect((mod as Record<string, unknown>).metadata).toBeDefined();
    expect(
      (mod as { metadata?: { robots?: { index?: boolean } } }).metadata?.robots?.index
    ).toBe(false);
  });
});
