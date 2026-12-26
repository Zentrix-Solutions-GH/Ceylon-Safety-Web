// L-010: the moderation queue client. Actions are mocked at the "./actions" boundary.

import { render, screen, fireEvent, waitFor, within, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import * as React from "react";

import type { ModerationRow } from "@/types/comment";
import { t } from "@/messages/en";

const mockModerate = vi.fn();
const mockBulk = vi.fn();
const mockRefresh = vi.fn();

vi.mock("@/app/admin/comments/actions", () => ({
  moderateCommentAction: (input: unknown) => mockModerate(input),
  bulkRejectAction: (items: unknown) => mockBulk(items),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

import { CommentQueueClient } from "@/app/admin/comments/CommentQueueClient";

function makeRow(overrides: Partial<ModerationRow> = {}): ModerationRow {
  return {
    id: "id-1",
    body: "First body",
    status: "pending",
    contentType: "article",
    contentTitle: "Safety at Work",
    contentSlug: "safety-at-work",
    contentId: "content-1",
    writerDisplayName: "Alice",
    writerSuspended: false,
    createdAt: "2026-11-01T20:00:00+00:00",
    moderatorName: null,
    moderatedAt: null,
    ...overrides,
  };
}

const ALICE = makeRow();
const BOB = makeRow({ id: "id-2", body: "Second body", writerDisplayName: "Bob", contentType: "video", contentSlug: null });

const approveName = (name: string) => t("admin.comments.action.approve_aria", { name });
const rejectName = (name: string) => t("admin.comments.action.reject_aria", { name });
const deleteName = (name: string) => t("admin.comments.action.delete_aria", { name });
const restoreName = (name: string) => t("admin.comments.action.restore_aria", { name });
const selectName = (name: string) => t("admin.comments.select_comment", { name });
const button = (name: string) => screen.getByRole("button", { name });

async function click(el: HTMLElement) {
  await act(async () => {
    fireEvent.click(el);
  });
}

beforeEach(() => {
  mockModerate.mockReset();
  mockBulk.mockReset();
  mockRefresh.mockReset();
  mockModerate.mockResolvedValue({ ok: true });
  mockBulk.mockResolvedValue({ ok: true, rejected: [], skipped: [] });
});

describe("row contents", () => {
  it("shows body, writer, content, article link and Colombo date and time", () => {
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByText("First body")).toHaveClass("whitespace-pre-wrap", "[overflow-wrap:anywhere]");
    expect(within(first).getByText("Alice")).toBeInTheDocument();
    expect(within(first).getByText(t("admin.comments.on_article"), { exact: false })).toBeInTheDocument();
    expect(within(first).getByRole("link", { name: "Safety at Work" })).toHaveAttribute("href", "/articles/safety-at-work");
    // 20:00 UTC on 1 Nov is 01:30 on 2 Nov in Colombo.
    expect(within(first).getByText("2 Nov 2026, 01:30")).toHaveAttribute("datetime", ALICE.createdAt);
    expect(within(second).getByText(t("admin.comments.on_video"), { exact: false })).toBeInTheDocument();
    expect(within(second).queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows HTML in a body as text", () => {
    const body = "<img src=x onerror=alert(1)>";
    const { container } = render(<CommentQueueClient state="pending" comments={[makeRow({ body })]} />);
    expect(screen.getByText(body)).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("falls back for a deleted writer and deleted content, and shows the Suspended badge", () => {
    render(
      <CommentQueueClient
        state="pending"
        comments={[
          makeRow({ writerDisplayName: null, contentTitle: null, contentSlug: null, writerSuspended: true }),
          makeRow({ id: "id-2", contentType: "video", contentTitle: null, contentSlug: null }),
        ]}
      />,
    );
    expect(screen.getByText(t("admin.comments.deleted_user"))).toBeInTheDocument();
    expect(screen.getByText(t("admin.comments.writer_suspended"))).toBeInTheDocument();
    expect(screen.getByText(t("admin.comments.deleted_article"))).toBeInTheDocument();
    expect(screen.getByText(t("admin.comments.deleted_video"))).toBeInTheDocument();
    expect(button(approveName(t("admin.comments.deleted_user")))).toBeInTheDocument();
  });

  it("shows moderator and time on a decided row", () => {
    render(
      <CommentQueueClient
        state="approved"
        comments={[makeRow({ status: "approved", moderatorName: "Nimal", moderatedAt: "2026-11-03T04:00:00+00:00" })]}
      />,
    );
    expect(screen.getByText(t("admin.comments.decided_by", { name: "Nimal", time: "3 Nov 2026, 09:30" }))).toBeInTheDocument();
  });

  it("shows the empty state", () => {
    render(<CommentQueueClient state="pending" comments={[]} />);
    expect(screen.getByText(t("admin.comments.empty"))).toBeInTheDocument();
  });
});

describe("legal actions per status", () => {
  const all = [approveName("Alice"), rejectName("Alice"), deleteName("Alice"), restoreName("Alice")];
  it.each([
    ["pending", [approveName("Alice"), rejectName("Alice")]],
    ["approved", [rejectName("Alice"), deleteName("Alice")]],
    ["rejected", [restoreName("Alice")]],
  ] as const)("%s", (status, legal) => {
    render(<CommentQueueClient state={status} comments={[makeRow({ status })]} />);
    for (const name of all) {
      if ((legal as readonly string[]).includes(name)) expect(button(name)).toBeInTheDocument();
      else expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it.each(["approved", "rejected"] as const)("no checkboxes or bulk bar on the %s tab", (status) => {
    render(<CommentQueueClient state={status} comments={[makeRow({ status })]} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: t("admin.comments.action.bulk_reject") })).not.toBeInTheDocument();
  });
});

describe("single actions", () => {
  it.each([
    ["pending", approveName("Alice"), "approve", "admin.comments.success.approve"],
    ["pending", rejectName("Alice"), "reject", "admin.comments.success.reject"],
    ["rejected", restoreName("Alice"), "restore", "admin.comments.success.restore"],
  ] as const)("%s: %s calls the action, removes the row and refreshes", async (status, name, action, key) => {
    render(<CommentQueueClient state={status} comments={[makeRow({ status })]} />);
    await click(button(name));
    expect(mockModerate).toHaveBeenCalledWith({ id: "id-1", contentType: "article", action, fromStatus: status });
    expect(screen.queryByText("First body")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(t(key));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("delete: cancel calls nothing", async () => {
    render(<CommentQueueClient state="approved" comments={[makeRow({ status: "approved" })]} />);
    await click(button(deleteName("Alice")));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(t("admin.comments.confirm_delete_description", { name: "Alice" }));
    await click(within(dialog).getByRole("button", { name: t("admin.comments.confirm_delete_cancel") }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockModerate).not.toHaveBeenCalled();
    expect(screen.getByText("First body")).toBeInTheDocument();
  });

  it("delete: confirm deletes", async () => {
    render(<CommentQueueClient state="approved" comments={[makeRow({ status: "approved" })]} />);
    await click(button(deleteName("Alice")));
    expect(mockModerate).not.toHaveBeenCalled();
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: t("admin.comments.confirm_delete_confirm") }));
    expect(mockModerate).toHaveBeenCalledWith({ id: "id-1", contentType: "article", action: "delete", fromStatus: "approved" });
    expect(screen.queryByText("First body")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(t("admin.comments.success.delete"));
  });

  it.each([
    ["rate_limited", t("errors.rate_limited")],
    ["not_allowed", t("errors.not_allowed")],
    ["mfa_required", t("errors.mfa_required")],
    ["reauth_required", t("errors.reauth_required")],
    ["account_suspended", t("errors.account_suspended")],
    ["validation_failed", t("admin.comments.error_generic")],
    ["unknown", t("admin.comments.error_generic")],
  ])("%s keeps the row and alerts", async (code, sentence) => {
    mockModerate.mockResolvedValue({ ok: false, code });
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    expect(screen.getByRole("alert")).toHaveTextContent(sentence);
    expect(screen.getByText("First body")).toBeInTheDocument();
    expect(button(approveName("Alice"))).not.toHaveAttribute("aria-disabled");
    // "unknown" may have saved part of the change, so the list is fetched again.
    expect(mockRefresh).toHaveBeenCalledTimes(code === "unknown" ? 1 : 0);
    if (code === "mfa_required" || code === "reauth_required") {
      expect(screen.getByRole("alert")).not.toHaveTextContent(t("errors.not_allowed"));
    }
  });

  it.each([
    ["mfa_required", "/admin/mfa", t("admin.load_error.go_to_mfa")],
    ["reauth_required", "/sign-in?next=%2Fadmin%2Fcomments", t("admin.load_error.go_to_sign_in")],
  ])("%s offers a way forward", async (code, href, label) => {
    mockModerate.mockResolvedValue({ ok: false, code });
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    expect(screen.getByRole("link", { name: label })).toHaveAttribute("href", href);
  });

  it("a rejected promise keeps the row and alerts", async () => {
    mockModerate.mockRejectedValue(new Error("network"));
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(rejectName("Alice")));
    expect(screen.getByRole("alert")).toHaveTextContent(t("admin.comments.error_generic"));
    expect(screen.getByText("First body")).toBeInTheDocument();
    expect(button(rejectName("Alice"))).not.toHaveAttribute("aria-disabled");
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ ok: false, code: "validation_failed", reason: "already_done" }],
    [{ ok: false, code: "validation_failed", reason: "wrong_state" }],
    [{ ok: false, code: "not_found" }],
  ])("%o is already handled: row removed and refreshed", async (result) => {
    mockModerate.mockResolvedValue(result);
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    expect(screen.getByRole("status")).toHaveTextContent(t("admin.comments.already_handled"));
    expect(screen.queryByText("First body")).not.toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("purge_failed is treated as saved, with a warning", async () => {
    mockModerate.mockResolvedValue({ ok: false, code: "purge_failed" });
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    expect(screen.getByRole("status")).toHaveTextContent(t("errors.purge_failed"));
    expect(screen.queryByText("First body")).not.toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("disables the row while in flight and ignores a double click", async () => {
    let resolve!: (v: { ok: true }) => void;
    mockModerate.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    const approve = button(approveName("Alice"));
    // Both clicks inside one act: no re-render between them.
    act(() => {
      approve.click();
      approve.click();
    });
    expect(mockModerate).toHaveBeenCalledTimes(1);
    expect(approve).toHaveAttribute("aria-disabled", "true");
    expect(button(rejectName("Alice"))).toHaveAttribute("aria-disabled", "true");
    expect(button(approveName("Bob"))).not.toHaveAttribute("aria-disabled");
    await act(async () => resolve({ ok: true }));
    expect(screen.queryByText("First body")).not.toBeInTheDocument();
  });

  it("a list fetched before the last action does not bring its row back", async () => {
    const { rerender } = render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await click(button(approveName("Alice")));
    await click(button(approveName("Bob")));
    // The refresh of the first action: Alice is gone, Bob was still pending.
    rerender(<CommentQueueClient state="pending" comments={[{ ...BOB }]} />);
    expect(screen.queryByText("Second body")).not.toBeInTheDocument();
  });

  it("a row decided again by someone else is shown", async () => {
    const approved = makeRow({ status: "approved", moderatedAt: "2026-11-03T04:00:00+00:00" });
    const { rerender } = render(<CommentQueueClient state="approved" comments={[approved]} />);
    await click(button(rejectName("Alice")));
    // Restored before the refresh ran: the same comment with a newer decision.
    rerender(<CommentQueueClient state="approved" comments={[{ ...approved, moderatedAt: "2026-11-03T05:00:00+00:00" }]} />);
    expect(screen.getByText("First body")).toBeInTheDocument();
  });

  it("shows the refreshed list when the server props change", async () => {
    const { rerender } = render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    rerender(<CommentQueueClient state="pending" comments={[BOB]} />);
    expect(screen.getByText("Second body")).toBeInTheDocument();
    // A row the server still returns (moved back by someone else) is shown again.
    rerender(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    expect(screen.getByText("First body")).toBeInTheDocument();
  });
});

describe("bulk reject", () => {
  const bulkButton = () => button(t("admin.comments.action.bulk_reject"));
  const selectAll = () => screen.getByRole("checkbox", { name: t("admin.comments.bulk_select_all") });
  const selected = (n: number) => screen.getByText(t("admin.comments.selected_count", { count: String(n) }));

  it("select-all selects the visible rows; a partial skip reports both counts", async () => {
    mockBulk.mockResolvedValue({ ok: true, rejected: ["id-1"], skipped: ["id-2"] });
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    expect(bulkButton()).toBeDisabled();
    await click(selectAll());
    expect(selected(2)).toBeInTheDocument();
    await click(bulkButton());
    expect(mockBulk).toHaveBeenCalledWith([
      { id: "id-1", contentType: "article" },
      { id: "id-2", contentType: "video" },
    ]);
    expect(screen.getByRole("status")).toHaveTextContent(
      t("admin.comments.bulk_reject_success", { rejected: "1", skipped: "1" }),
    );
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it("sends only the ticked rows", async () => {
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await click(screen.getByRole("checkbox", { name: selectName("Bob") }));
    await click(bulkButton());
    expect(mockBulk).toHaveBeenCalledWith([{ id: "id-2", contentType: "video" }]);
  });

  it.each([
    ["failure", () => mockBulk.mockResolvedValue({ ok: false, code: "unknown" }), t("admin.comments.error_generic")],
    ["rate limit", () => mockBulk.mockResolvedValue({ ok: false, code: "rate_limited" }), t("errors.rate_limited")],
    ["throw", () => mockBulk.mockRejectedValue(new Error("network")), t("admin.comments.error_generic")],
  ])("%s keeps the rows and the selection", async (_label, arrange, sentence) => {
    arrange();
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await click(selectAll());
    await click(bulkButton());
    expect(screen.getByRole("alert")).toHaveTextContent(sentence);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(selected(2)).toBeInTheDocument();
    expect(bulkButton()).toBeEnabled();
  });

  it("purge_failed removes the rows with a warning", async () => {
    mockBulk.mockResolvedValue({ ok: false, code: "purge_failed" });
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(selectAll());
    await click(bulkButton());
    expect(screen.getByRole("status")).toHaveTextContent(t("errors.purge_failed"));
    expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("is disabled while running, together with the selected rows", async () => {
    let resolve!: (v: unknown) => void;
    mockBulk.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(selectAll());
    const bulk = bulkButton();
    act(() => {
      bulk.click();
      bulk.click();
    });
    expect(mockBulk).toHaveBeenCalledTimes(1);
    expect(bulk).toHaveAttribute("aria-disabled", "true");
    expect(button(approveName("Alice"))).toHaveAttribute("aria-disabled", "true");
    await act(async () => resolve({ ok: true, rejected: ["id-1"], skipped: [] }));
  });

  it("select-all selects every row on the page, with no client-side cap", async () => {
    const rows = Array.from({ length: 101 }, (_, i) => makeRow({ id: `id-${i}`, writerDisplayName: `W${i}` }));
    render(<CommentQueueClient state="pending" comments={rows} />);
    await click(selectAll());
    expect(selected(101)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: selectName("W100") })).toBeEnabled();
  });

  it("unticking a row and un-ticking select-all drop the selection", async () => {
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await click(selectAll());
    await click(screen.getByRole("checkbox", { name: selectName("Alice") }));
    expect(selected(1)).toBeInTheDocument();
    expect(selectAll()).not.toBeChecked();
    await click(selectAll());
    expect(selected(2)).toBeInTheDocument();
    await click(selectAll());
    expect(selected(0)).toBeInTheDocument();
    expect(bulkButton()).toBeDisabled();
  });

  it.each([
    ["unknown", () => mockBulk.mockResolvedValue({ ok: false, code: "unknown" }), 1],
    ["throw", () => mockBulk.mockRejectedValue(new Error("network")), 1],
    ["purge_failed", () => mockBulk.mockResolvedValue({ ok: false, code: "purge_failed" }), 1],
    ["rate_limited", () => mockBulk.mockResolvedValue({ ok: false, code: "rate_limited" }), 0],
  ])("%s refreshes %#", async (_label, arrange, times) => {
    arrange();
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(selectAll());
    await click(bulkButton());
    expect(mockRefresh).toHaveBeenCalledTimes(times);
  });
});

describe("an article and a video comment with the same id", () => {
  const VIDEO_TWIN = makeRow({ body: "Second body", writerDisplayName: "Bob", contentType: "video", contentSlug: null });

  it("acting on one keeps the other", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<CommentQueueClient state="pending" comments={[ALICE, VIDEO_TWIN]} />);
    await click(button(approveName("Alice")));
    expect(screen.queryByText("First body")).not.toBeInTheDocument();
    expect(screen.getByText("Second body")).toBeInTheDocument();
    expect(log).not.toHaveBeenCalled(); // no duplicate React keys
    log.mockRestore();
  });

  it("ticking one does not tick the other", async () => {
    render(<CommentQueueClient state="pending" comments={[ALICE, VIDEO_TWIN]} />);
    await click(screen.getByRole("checkbox", { name: selectName("Alice") }));
    expect(screen.getByRole("checkbox", { name: selectName("Bob") })).not.toBeChecked();
    await click(button(t("admin.comments.action.bulk_reject")));
    expect(mockBulk).toHaveBeenCalledWith([{ id: ALICE.id, contentType: "article" }]);
  });
});

it("select-all shows a partial state when only some rows are ticked, and then ticks the rest", async () => {
  render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
  const all = screen.getByRole("checkbox", { name: t("admin.comments.bulk_select_all") });
  await click(screen.getByRole("checkbox", { name: selectName("Alice") }));
  expect(all).toHaveAttribute("aria-checked", "mixed");
  expect(all.querySelector(".lucide-minus")).not.toBeNull();
  await click(all);
  expect(all).toBeChecked();
  expect(screen.getByRole("checkbox", { name: selectName("Bob") })).toBeChecked();
});

describe("video rows", () => {
  it.each([
    ["pending", approveName("Bob"), "approve"],
    ["pending", rejectName("Bob"), "reject"],
    ["rejected", restoreName("Bob"), "restore"],
    ["approved", deleteName("Bob"), "delete"],
  ] as const)("%s: %s sends contentType video", async (status, name, action) => {
    render(<CommentQueueClient state={status} comments={[{ ...BOB, status }]} />);
    await click(button(name));
    if (action === "delete") {
      await click(within(screen.getByRole("dialog")).getByRole("button", { name: t("admin.comments.confirm_delete_confirm") }));
    }
    expect(mockModerate).toHaveBeenCalledWith({ id: "id-2", contentType: "video", action, fromStatus: status });
  });
});

describe("invalid dates", () => {
  it("renders the row without a time instead of crashing", () => {
    const { container } = render(
      <CommentQueueClient
        state="approved"
        comments={[makeRow({ status: "approved", createdAt: "-infinity", moderatorName: "Nimal", moderatedAt: "-infinity" })]}
      />,
    );
    expect(screen.getByText("First body")).toBeInTheDocument();
    expect(container.querySelector("time")).toBeNull();
    expect(screen.queryByText(/Decided/)).not.toBeInTheDocument();
  });
});

describe("errors across retry and refresh", () => {
  it("a row error clears on retry", async () => {
    mockModerate.mockResolvedValueOnce({ ok: false, code: "rate_limited" });
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await click(button(approveName("Alice")));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a row error survives the refreshed list while the row is still listed", async () => {
    mockModerate.mockResolvedValue({ ok: false, code: "unknown" });
    const { rerender } = render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(button(approveName("Alice")));
    rerender(<CommentQueueClient state="pending" comments={[{ ...ALICE }]} />);
    expect(screen.getByRole("alert")).toHaveTextContent(t("admin.comments.error_generic"));
  });
});

describe("layout and scroll position", () => {
  it("wraps long unbroken text in the body, writer name and content title", () => {
    const long = `https://example.test/${"a".repeat(200)}`;
    render(
      <CommentQueueClient state="pending" comments={[makeRow({ body: long, writerDisplayName: "W", contentTitle: "Title" })]} />,
    );
    expect(screen.getByText(long)).toHaveClass("[overflow-wrap:anywhere]");
    expect(screen.getByText("W")).toHaveClass("[overflow-wrap:anywhere]");
    expect(screen.getByRole("link", { name: "Title" }).closest("p")).toHaveClass("[overflow-wrap:anywhere]");
  });

  it("keeps a visible notice on screen", async () => {
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    expect(screen.getByRole("status")).not.toHaveClass("sticky");
    await click(button(approveName("Alice")));
    expect(screen.getByRole("status")).toHaveClass("sticky", "top-0", "z-10", "bg-muted");
  });

  it("moves focus to the status message without scrolling", async () => {
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    const focus = vi.spyOn(screen.getByRole("status"), "focus");
    const approve = button(approveName("Alice"));
    approve.focus();
    await click(approve);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it("does not scroll when the closing dialog falls back to the status message", async () => {
    const rows = [makeRow({ status: "approved" })];
    const { rerender } = render(<CommentQueueClient state="approved" comments={rows} />);
    await click(button(deleteName("Alice")));
    // The row disappears from the list while the dialog is open.
    rerender(<CommentQueueClient state="approved" comments={[]} />);
    const focus = vi.spyOn(screen.getByRole("status", { hidden: true }), "focus");
    await click(within(screen.getByRole("dialog")).getByRole("button", { name: t("admin.comments.confirm_delete_cancel") }));
    await waitFor(() => expect(focus).toHaveBeenCalledWith({ preventScroll: true }));
  });
});

describe("messages are cleared only where they belong", () => {
  it("a bulk failure alert clears on retry", async () => {
    mockBulk.mockResolvedValueOnce({ ok: false, code: "rate_limited" });
    mockBulk.mockReturnValueOnce(new Promise(() => {}));
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await click(screen.getByRole("checkbox", { name: t("admin.comments.bulk_select_all") }));
    await click(button(t("admin.comments.action.bulk_reject")));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await click(button(t("admin.comments.action.bulk_reject")));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("retrying one row does not clear another row's error", async () => {
    mockModerate.mockResolvedValue({ ok: false, code: "rate_limited" });
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await click(button(approveName("Alice")));
    await click(button(approveName("Bob")));
    expect(screen.getAllByRole("alert")).toHaveLength(2);
    mockModerate.mockResolvedValue({ ok: true });
    await click(button(approveName("Alice")));
    const bob = screen.getByRole("listitem");
    expect(within(bob).getByRole("alert")).toHaveTextContent(t("errors.rate_limited"));
  });
});

describe("keyboard focus", () => {
  const press = async (el: HTMLElement) => {
    el.focus();
    await click(el);
  };
  const dialogButton = (name: string) => within(screen.getByRole("dialog")).getByRole("button", { name });
  const approvedRow = makeRow({ status: "approved" });

  it.each(["cancel", "escape"])("%s returns focus to the Delete button", async (how) => {
    render(<CommentQueueClient state="approved" comments={[approvedRow]} />);
    await press(button(deleteName("Alice")));
    if (how === "cancel") await click(dialogButton(t("admin.comments.confirm_delete_cancel")));
    else fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(button(deleteName("Alice"))).toHaveFocus());
  });

  it("moves to the status message after a single action", async () => {
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await press(button(approveName("Alice")));
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.getByRole("status")).toHaveAttribute("tabindex", "-1");
  });

  it("moves to the status message after a confirmed delete", async () => {
    render(<CommentQueueClient state="approved" comments={[approvedRow]} />);
    await press(button(deleteName("Alice")));
    await press(dialogButton(t("admin.comments.confirm_delete_confirm")));
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(screen.getByRole("status")).toHaveFocus();
  });

  it.each([[[ALICE]], [[ALICE, BOB]]])("moves to the status message after a bulk reject %#", async (rows) => {
    mockBulk.mockResolvedValue({ ok: true, rejected: ["id-1"], skipped: [] });
    render(<CommentQueueClient state="pending" comments={rows} />);
    await click(screen.getByRole("checkbox", { name: selectName("Alice") }));
    await press(button(t("admin.comments.action.bulk_reject")));
    expect(screen.getByRole("status")).toHaveFocus();
  });

  it("stays on the button after a failure", async () => {
    mockModerate.mockResolvedValue({ ok: false, code: "rate_limited" });
    render(<CommentQueueClient state="pending" comments={[ALICE]} />);
    await press(button(approveName("Alice")));
    expect(button(approveName("Alice"))).toHaveFocus();
  });

  it("returns to the Delete button after a failed delete", async () => {
    mockModerate.mockResolvedValue({ ok: false, code: "rate_limited" });
    render(<CommentQueueClient state="approved" comments={[approvedRow]} />);
    await press(button(deleteName("Alice")));
    await press(dialogButton(t("admin.comments.confirm_delete_confirm")));
    await waitFor(() => expect(button(deleteName("Alice"))).toHaveFocus());
  });

  it("moves to the status message when the refresh after a failure removes the row", async () => {
    mockModerate.mockResolvedValue({ ok: false, code: "unknown" });
    const { rerender } = render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await press(button(approveName("Alice")));
    rerender(<CommentQueueClient state="pending" comments={[BOB]} />);
    expect(screen.getByRole("status")).toHaveFocus();
  });

  it("does not steal focus when the user has moved elsewhere", async () => {
    let resolve!: (v: { ok: true }) => void;
    mockModerate.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<CommentQueueClient state="pending" comments={[ALICE, BOB]} />);
    await press(button(approveName("Alice")));
    button(approveName("Bob")).focus();
    await act(async () => resolve({ ok: true }));
    expect(button(approveName("Bob"))).toHaveFocus();
  });

  it("does not reopen the delete dialog while the row is busy", async () => {
    mockModerate.mockReturnValue(new Promise(() => {}));
    render(<CommentQueueClient state="approved" comments={[approvedRow]} />);
    await click(button(rejectName("Alice")));
    await click(button(deleteName("Alice")));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
