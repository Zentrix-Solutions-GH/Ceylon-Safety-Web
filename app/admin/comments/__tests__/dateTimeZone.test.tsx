// L-010: dates are shown in Sri Lanka time, whatever zone the server or browser is in.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

// Runs before the component builds its formatter: without an explicit timeZone it
// would get UTC, so this test does not depend on the zone of the machine running it.
vi.hoisted(() => {
  const Real = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (locales?: string, options?: Intl.DateTimeFormatOptions) {
    return new Real(locales, { timeZone: "UTC", ...options });
  } as unknown as typeof Intl.DateTimeFormat;
});

vi.mock("@/app/admin/comments/actions", () => ({ moderateCommentAction: vi.fn(), bulkRejectAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { CommentQueueClient } from "@/app/admin/comments/CommentQueueClient";

describe("comment dates", () => {
  it("are shown in Asia/Colombo", () => {
    render(
      <CommentQueueClient
        state="pending"
        comments={[
          {
            id: "id-1",
            body: "Body",
            status: "pending",
            contentType: "article",
            contentTitle: "Safety",
            contentSlug: "safety",
            contentId: "c1",
            writerDisplayName: "Alice",
            writerSuspended: false,
            createdAt: "2026-11-01T20:00:00+00:00",
            moderatorName: null,
            moderatedAt: null,
          },
        ]}
      />,
    );
    // 20:00 UTC on 1 Nov is 01:30 on 2 Nov in Colombo.
    expect(screen.getByText("2 Nov 2026, 01:30")).toBeInTheDocument();
  });
});
