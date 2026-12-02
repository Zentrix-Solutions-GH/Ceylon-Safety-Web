import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";

// jsdom matchMedia stub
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

const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ replace: mockReplace })),
  useSearchParams: vi.fn(() => new URLSearchParams()),
  usePathname: vi.fn(() => "/admin/users"),
}));

import UsersListClient from "@/components/admin/UsersListClient";
import type { UserListItem } from "@/types/user";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

function makeUser(overrides: Partial<UserListItem> = {}): UserListItem {
  return {
    id: "u1",
    displayName: "Alice Sample",
    email: "alice@example.com",
    joinedAt: "2026-01-15T08:00:00Z",
    status: "active",
    paidOrdersCount: 3,
    ...overrides,
  };
}

const DEFAULT_PROPS = {
  items: [makeUser()],
  total: 1,
  page: 1,
  search: "",
  error: undefined as string | undefined,
};

// ─── AC1: Table columns ───────────────────────────────────────────────────────

describe("AC1: table columns", () => {
  it("renders display name, email, joined, status, paid orders count", () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    expect(screen.getByText("Alice Sample")).toBeDefined();
    expect(screen.getByText("alice@example.com")).toBeDefined();
    expect(screen.getByText("active")).toBeDefined();
    expect(screen.getByText("3")).toBeDefined();
  });

  it("renders column headers", () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    expect(screen.getByText("Name")).toBeDefined();
    expect(screen.getByText("Email")).toBeDefined();
    expect(screen.getByText("Joined")).toBeDefined();
    expect(screen.getByText("Status")).toBeDefined();
    expect(screen.getByText("Paid orders")).toBeDefined();
  });

  it("renders 25-per-page pagination when total > 25", () => {
    const items = Array.from({ length: 25 }, (_, i) =>
      makeUser({ id: `u${i}`, displayName: `User ${i}`, email: `u${i}@x.com` })
    );
    render(<UsersListClient {...DEFAULT_PROPS} items={items} total={50} page={1} />);
    expect(screen.getByText("Next")).toBeDefined();
  });
});

// ─── AC2: Search box ──────────────────────────────────────────────────────────

describe("AC2: search box", () => {
  beforeEach(() => mockReplace.mockClear());

  it("renders a search input", () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    expect(screen.getByRole("searchbox")).toBeDefined();
  });

  it("shows hint when input is fewer than 3 characters", async () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const input = screen.getByRole("searchbox");
    await userEvent.type(input, "ab");
    expect(screen.getByText("Type at least 3 characters to search.")).toBeDefined();
  });

  it("does NOT call router.replace when fewer than 3 characters", async () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const input = screen.getByRole("searchbox");
    await userEvent.type(input, "ab");
    fireEvent.submit(input.closest("form")!);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("calls router.replace with ?search= when 3+ chars submitted", async () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const input = screen.getByRole("searchbox");
    await userEvent.type(input, "alice");
    fireEvent.submit(input.closest("form")!);
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining("search=alice")
    );
  });

  it("clears search and navigates when input is emptied and submitted", async () => {
    mockReplace.mockClear();
    render(<UsersListClient {...DEFAULT_PROPS} search="alice" />);
    const input = screen.getByRole<HTMLInputElement>("searchbox");
    await userEvent.clear(input);
    fireEvent.submit(input.closest("form")!);
    expect(mockReplace).toHaveBeenCalledWith(expect.stringContaining("page=1"));
    expect(mockReplace).not.toHaveBeenCalledWith(expect.stringContaining("search="));
  });

  it("reflects initial search prop in the input value", () => {
    render(<UsersListClient {...DEFAULT_PROPS} search="alice" />);
    const input = screen.getByRole<HTMLInputElement>("searchbox");
    expect(input.value).toBe("alice");
  });
});

// ─── AC3: Empty state and anonymised rows ─────────────────────────────────────

describe("AC3: empty state and anonymised rows", () => {
  it("shows empty message when items is empty", () => {
    render(<UsersListClient {...DEFAULT_PROPS} items={[]} total={0} />);
    expect(screen.getByText("No user found with that name or email.")).toBeDefined();
  });

  it("shows 'Deleted user' for anonymised rows (status=deleted)", () => {
    const user = makeUser({ displayName: "Jane Doe", email: null, status: "deleted" });
    render(<UsersListClient {...DEFAULT_PROPS} items={[user]} />);
    expect(screen.getByText("Deleted user")).toBeDefined();
    expect(screen.queryByText("Jane Doe")).toBeNull();
  });

  it("does NOT show 'Deleted user' for an active user with blank display name", () => {
    const user = makeUser({ displayName: "", status: "active" });
    render(<UsersListClient {...DEFAULT_PROPS} items={[user]} />);
    expect(screen.queryByText("Deleted user")).toBeNull();
  });
});

// ─── AC4: rate_limited error ──────────────────────────────────────────────────

describe("AC4: rate_limited error", () => {
  it("shows the rate-limited message when error prop is rate_limited", () => {
    render(<UsersListClient {...DEFAULT_PROPS} items={[]} error="rate_limited" />);
    expect(
      screen.getByText("Too many actions in a short time. Please wait a minute.")
    ).toBeDefined();
  });
});

// ─── AC6: no action buttons ───────────────────────────────────────────────────

describe("AC6: no edit/suspend/delete buttons", () => {
  it("renders no button within each row", () => {
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const buttons = screen.queryAllByRole("button");
    // Only pagination buttons allowed; none should say Edit/Suspend/Delete
    for (const btn of buttons) {
      const label = btn.textContent ?? "";
      expect(label).not.toMatch(/edit|suspend|delete/i);
    }
  });
});

// ─── EC1: 2-character search ──────────────────────────────────────────────────

describe("EC1: 2-character search", () => {
  it("shows hint and makes no call for a 2-char input", async () => {
    mockReplace.mockClear();
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const input = screen.getByRole("searchbox");
    await userEvent.type(input, "ab");
    fireEvent.submit(input.closest("form")!);
    expect(screen.getByText("Type at least 3 characters to search.")).toBeDefined();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

// ─── EC2: Page beyond the last ────────────────────────────────────────────────

describe("EC2: page beyond last", () => {
  it("shows empty message when items is empty on page > 1", () => {
    render(<UsersListClient {...DEFAULT_PROPS} items={[]} total={0} page={5} />);
    expect(screen.getByText("No user found with that name or email.")).toBeDefined();
  });
});

// ─── EC4: search input longer than 30 characters ──────────────────────────────

describe("EC4: search too long", () => {
  it("shows validation error when error prop is validation_failed", () => {
    render(<UsersListClient {...DEFAULT_PROPS} items={[]} error="validation_failed" />);
    expect(screen.getByText("Search term is not valid.")).toBeDefined();
  });

  it("still calls router.replace for a 31-char input (server enforces the limit)", async () => {
    mockReplace.mockClear();
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const input = screen.getByRole("searchbox");
    await userEvent.type(input, "a".repeat(31));
    fireEvent.submit(input.closest("form")!);
    // Client does not block: request goes to server which returns validation_failed
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining("search=" + "a".repeat(31))
    );
  });
});

// ─── EC5: special character rejection ────────────────────────────────────────

describe("EC5: special characters in search", () => {
  it("shows validation error when backend returns validation_failed for bad chars", () => {
    render(<UsersListClient {...DEFAULT_PROPS} items={[]} error="validation_failed" />);
    expect(screen.getByText("Search term is not valid.")).toBeDefined();
  });

  it("still calls router.replace for input containing special chars (server enforces)", async () => {
    mockReplace.mockClear();
    render(<UsersListClient {...DEFAULT_PROPS} />);
    const input = screen.getByRole("searchbox");
    await userEvent.type(input, "foo,bar");
    fireEvent.submit(input.closest("form")!);
    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining("search=foo")
    );
  });
});
