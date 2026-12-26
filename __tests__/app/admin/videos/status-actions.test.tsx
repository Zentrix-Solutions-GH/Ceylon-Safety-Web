// L-011: publish / hide / unhide / delete on the edit page — A4.

import * as React from "react";
import { render, screen, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CATEGORIES, UPDATED_AT, makeVideo, staffOk } from "./fixtures";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  getVideoForEdit: vi.fn(),
  publishVideoAction: vi.fn(),
  setVideoStatusAction: vi.fn(),
  updateVideoAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  notFound: vi.fn(),
  useRouter: () => ({ push: m.push, replace: m.replace, refresh: m.refresh }),
  usePathname: () => "/admin/videos/vid-1/edit",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn(async () => staffOk()) }));
vi.mock("@/lib/videos/actions/getVideoForEdit", () => ({ getVideoForEdit: m.getVideoForEdit }));
vi.mock("@/lib/videos/actions/videoActions", () => ({
  addVideoAction: vi.fn(),
  updateVideoAction: m.updateVideoAction,
  publishVideoAction: m.publishVideoAction,
  setVideoStatusAction: m.setVideoStatusAction,
}));
// The real hook pulls server actions (and server config) into jsdom.
vi.mock("@/hooks/useMediaUpload", () => ({
  useMediaUpload: () => ({ status: "idle", errorCode: null, upload: vi.fn(), retry: vi.fn() }),
}));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: vi.fn(async () => CATEGORIES) }));

import EditPage from "@/app/admin/videos/[id]/edit/page";

type AnyPage = (props: unknown) => Promise<React.ReactNode>;

const VIDEO = makeVideo();
const STATES = {
  draft: { status: "draft", computedStatus: "draft" },
  published: { status: "published", computedStatus: "published" },
  hidden: { status: "hidden", computedStatus: "hidden" },
  scheduled: { status: "published", computedStatus: "scheduled" },
};

async function renderEdit(state: keyof typeof STATES = "draft", articleCount: number | null = 0) {
  m.getVideoForEdit.mockResolvedValue({ ok: true, video: makeVideo(STATES[state]), articleCount });
  const element = await (EditPage as unknown as AnyPage)({
    params: Promise.resolve({ id: VIDEO.id }),
    searchParams: Promise.resolve({}),
  });
  return render(<>{element}</>);
}

const button = (name: string) => screen.getByRole("button", { name });
const PURGE = /saved, but the site may show the old page/i;

async function openDelete(user: ReturnType<typeof userEvent.setup>) {
  await user.click(button("Delete"));
  return screen.getByRole("dialog", { name: /delete/i });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.publishVideoAction.mockResolvedValue({ ok: true, video: VIDEO });
  m.setVideoStatusAction.mockResolvedValue({ ok: true, video: VIDEO });
});

describe("buttons by status", () => {
  it.each([
    ["draft", "Publish"],
    ["published", "Hide"],
    ["hidden", "Unhide"],
    ["scheduled", "Hide"],
  ] as const)("%s shows %s and Delete only", async (state, shown) => {
    await renderEdit(state);
    expect(button(shown)).toBeInTheDocument();
    expect(button("Delete")).toBeInTheDocument();
    for (const other of ["Publish", "Hide", "Unhide"].filter((n) => n !== shown)) {
      expect(screen.queryByRole("button", { name: other })).not.toBeInTheDocument();
    }
  });
});

describe("status changes", () => {
  it("publish sends id and updatedAt only, then refreshes", async () => {
    const user = userEvent.setup();
    await renderEdit("draft");
    await user.click(button("Publish"));
    expect(m.publishVideoAction).toHaveBeenCalledWith({ id: VIDEO.id, updatedAt: UPDATED_AT });
    await waitFor(() => expect(m.refresh).toHaveBeenCalled());
  });

  it.each([
    ["published", "Hide", "hide"],
    ["hidden", "Unhide", "unhide"],
  ] as const)("%s: %s sends action %s, then refreshes", async (state, name, action) => {
    const user = userEvent.setup();
    await renderEdit(state);
    await user.click(button(name));
    expect(m.setVideoStatusAction).toHaveBeenCalledWith({ id: VIDEO.id, action, updatedAt: UPDATED_AT });
    await waitFor(() => expect(m.refresh).toHaveBeenCalled());
  });

  it.each([
    ["purge_failed", PURGE],
    ["version_conflict", /someone else changed this video/i],
    ["not_found", /this video no longer exists/i],
    ["unknown", /something went wrong/i],
  ])("%s: shows its message and refreshes", async (code, message) => {
    const user = userEvent.setup();
    m.setVideoStatusAction.mockResolvedValue({ ok: false, code });
    await renderEdit("published");
    await user.click(button("Hide"));
    expect(await screen.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(m.refresh).toHaveBeenCalled());
  });

  it("not_allowed: leaves for /admin", async () => {
    const user = userEvent.setup();
    m.setVideoStatusAction.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderEdit("published");
    await user.click(button("Hide"));
    await waitFor(() => expect([...m.push.mock.calls, ...m.replace.mock.calls]).toContainEqual(["/admin"]));
  });

  it.each([
    ["mfa_required", "/admin/mfa"],
    ["reauth_required", "/sign-in?next=%2Fadmin%2Fvideos%2Fvid-1%2Fedit"],
    ["account_suspended", "/"],
  ])("%s: offers the way forward", async (code, href) => {
    const user = userEvent.setup();
    m.publishVideoAction.mockResolvedValue({ ok: false, code });
    const { container } = await renderEdit("draft");
    await user.click(button("Publish"));
    await waitFor(() => expect(container.querySelector(`a[href="${href}"]`)).not.toBeNull());
  });

  it("shows an error when the action throws", async () => {
    const user = userEvent.setup();
    m.publishVideoAction.mockRejectedValue(new Error("network"));
    await renderEdit("draft");
    await user.click(button("Publish"));
    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
  });

  it("sends once on a double click", async () => {
    const user = userEvent.setup();
    m.publishVideoAction.mockReturnValue(new Promise(() => {}));
    await renderEdit("draft");
    await user.dblClick(button("Publish"));
    expect(m.publishVideoAction).toHaveBeenCalledTimes(1);
  });
});

describe("save and status changes never overlap", () => {
  const save = () => button("Save changes");
  const pending = () => {
    let resolve!: (value: unknown) => void;
    const promise = new Promise((res) => (resolve = res));
    return { promise, resolve };
  };

  it("while a status change runs, Save is disabled", async () => {
    const user = userEvent.setup();
    const running = pending();
    m.publishVideoAction.mockReturnValue(running.promise);
    await renderEdit("draft");
    await user.click(button("Publish"));
    expect(save()).toBeDisabled();
    await user.click(save());
    expect(m.updateVideoAction).not.toHaveBeenCalled();
    await act(async () => running.resolve({ ok: true, video: VIDEO }));
    expect(save()).toBeEnabled();
  });

  it("while a save runs, the status buttons are disabled", async () => {
    const user = userEvent.setup();
    const running = pending();
    m.updateVideoAction.mockReturnValue(running.promise);
    await renderEdit("draft");
    await user.click(save());
    expect(button("Publish")).toBeDisabled();
    expect(button("Delete")).toBeDisabled();
    await act(async () => running.resolve({ ok: true, video: VIDEO }));
    expect(button("Publish")).toBeEnabled();
    expect(button("Delete")).toBeEnabled();
  });

  it.each([
    ["Publish", "Save changes"],
    ["Save changes", "Publish"],
  ])("%s then %s in the same tick: only the first runs", async (first, second) => {
    m.publishVideoAction.mockReturnValue(new Promise(() => {}));
    m.updateVideoAction.mockReturnValue(new Promise(() => {}));
    await renderEdit("draft");
    const buttons = [button(first), button(second)];
    act(() => buttons.forEach((b) => b.click()));
    expect(m.publishVideoAction).toHaveBeenCalledTimes(first === "Publish" ? 1 : 0);
    expect(m.updateVideoAction).toHaveBeenCalledTimes(first === "Publish" ? 0 : 1);
  });
});

describe("the lock lasts until the refreshed page arrives", () => {
  /** Makes router.refresh() behave like Next: the transition stays pending until data arrives. */
  async function renderSlowRefresh() {
    let arrive!: () => void;
    let loading = false;
    const data = new Promise<void>((resolve) => {
      arrive = () => {
        loading = false;
        resolve();
      };
    });
    let start!: () => void;
    function Refresh() {
      const [on, setOn] = React.useState(false);
      start = () => {
        loading = true;
        setOn(true);
      };
      if (on && loading) throw data;
      return null;
    }
    const element = await (async () => {
      const view = await renderEdit("draft");
      view.unmount();
      return (EditPage as unknown as AnyPage)({
        params: Promise.resolve({ id: VIDEO.id }),
        searchParams: Promise.resolve({}),
      });
    })();
    m.refresh.mockImplementation(() => start());
    render(
      <React.Suspense fallback={null}>
        {element}
        <Refresh />
      </React.Suspense>
    );
    return () => act(async () => arrive());
  }

  afterEach(() => m.refresh.mockReset());

  it.each(["Publish", "Save changes"])("after %s, both stay disabled", async (first) => {
    const user = userEvent.setup();
    m.updateVideoAction.mockResolvedValue({ ok: true, video: VIDEO });
    const arrive = await renderSlowRefresh();
    await user.click(button(first));
    expect(m.refresh).toHaveBeenCalled();
    expect(button("Publish")).toBeDisabled();
    expect(button("Delete")).toBeDisabled();
    expect(button("Save changes")).toBeDisabled();
    await arrive();
    expect(button("Publish")).toBeEnabled();
    expect(button("Delete")).toBeEnabled();
    expect(button("Save changes")).toBeEnabled();
  });

  it("is released after a thrown action too", async () => {
    const user = userEvent.setup();
    m.publishVideoAction.mockRejectedValue(new Error("offline"));
    const arrive = await renderSlowRefresh();
    await user.click(button("Publish"));
    await arrive();
    expect(button("Publish")).toBeEnabled();
    expect(button("Save changes")).toBeEnabled();
  });
});

describe("delete dialog — A4", () => {
  it("asks first and moves focus into the dialog", async () => {
    const user = userEvent.setup();
    await renderEdit();
    const dialog = await openDelete(user);
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(m.setVideoStatusAction).not.toHaveBeenCalled();
  });

  it("Cancel closes without deleting and returns focus", async () => {
    const user = userEvent.setup();
    await renderEdit();
    const dialog = await openDelete(user);
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(button("Delete")).toHaveFocus();
    expect(m.setVideoStatusAction).not.toHaveBeenCalled();
  });

  it("Escape closes without deleting and returns focus", async () => {
    const user = userEvent.setup();
    await renderEdit();
    await openDelete(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(button("Delete")).toHaveFocus();
    expect(m.setVideoStatusAction).not.toHaveBeenCalled();
  });

  it("confirm deletes and returns to the list", async () => {
    const user = userEvent.setup();
    await renderEdit();
    const dialog = await openDelete(user);
    await user.click(within(dialog).getByRole("button", { name: "Delete video" }));
    expect(m.setVideoStatusAction).toHaveBeenCalledWith({ id: VIDEO.id, action: "delete", updatedAt: UPDATED_AT });
    await waitFor(() =>
      expect([...m.push.mock.calls, ...m.replace.mock.calls]).toContainEqual(["/admin/videos"])
    );
  });

  it("purge_failed on delete shows the saved warning", async () => {
    const user = userEvent.setup();
    m.setVideoStatusAction.mockResolvedValue({ ok: false, code: "purge_failed" });
    await renderEdit();
    const dialog = await openDelete(user);
    await user.click(within(dialog).getByRole("button", { name: "Delete video" }));
    expect(await screen.findByText(PURGE)).toBeInTheDocument();
    // The video is gone: no refresh (it would 404), nothing left to change.
    expect(m.refresh).not.toHaveBeenCalled();
    expect(button("Publish")).toBeDisabled();
    expect(button("Delete")).toBeDisabled();
    expect(button("Save changes")).toBeDisabled();
    expect(screen.getAllByRole("link", { name: "Back to videos" })[0]).toHaveAttribute("href", "/admin/videos");
  });

  it.each([
    [1, "Used in 1 article"],
    [3, "Used in 3 articles"],
  ])("count %i: says %s", async (count, text) => {
    const user = userEvent.setup();
    await renderEdit("draft", count);
    const dialog = await openDelete(user);
    expect(dialog).toHaveTextContent(text);
  });

  it("count 0: no usage line", async () => {
    const user = userEvent.setup();
    await renderEdit("draft", 0);
    const dialog = await openDelete(user);
    expect(dialog).not.toHaveTextContent(/used in|could not check/i);
  });

  it("count unknown: neutral line", async () => {
    const user = userEvent.setup();
    await renderEdit("draft", null);
    const dialog = await openDelete(user);
    expect(dialog).toHaveTextContent("Could not check whether articles use this video.");
    expect(dialog).not.toHaveTextContent(/used in/i);
  });
});
