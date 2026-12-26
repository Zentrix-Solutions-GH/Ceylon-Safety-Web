// L-011: add and edit video form — A2, A3, error codes.

import * as React from "react";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { CAT_ID, CATEGORIES, UPDATED_AT, makeVideo, staffOk } from "./fixtures";

type UploadStatus = "idle" | "uploading" | "pending" | "ready" | "error" | "upload_failed";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  getVideoForEdit: vi.fn(),
  addVideoAction: vi.fn(),
  updateVideoAction: vi.fn(),
  upload: vi.fn(),
  resizeImage: vi.fn(),
  media: {} as {
    onSuccess?: (id: string) => void;
    setStatus?: (s: string) => void;
  },
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(),
  useRouter: () => ({ push: m.push, replace: m.replace, refresh: m.refresh }),
  usePathname: () => "/admin/videos/new",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth/server", () => ({ requireStaff: vi.fn(async () => staffOk()) }));
vi.mock("@/lib/videos/actions/getVideoForEdit", () => ({ getVideoForEdit: m.getVideoForEdit }));
vi.mock("@/lib/videos/actions/videoActions", () => ({
  addVideoAction: m.addVideoAction,
  updateVideoAction: m.updateVideoAction,
  publishVideoAction: vi.fn(),
  setVideoStatusAction: vi.fn(),
}));
vi.mock("@/lib/articles/listCategories", () => ({ listCategories: vi.fn(async () => CATEGORIES) }));
vi.mock("@/lib/content/image-resize", () => ({ resizeImage: m.resizeImage }));
vi.mock("@/hooks/useMediaUpload", async () => {
  const { useState } = await import("react");
  return {
    useMediaUpload: (options: { onSuccess?: (id: string) => void }) => {
      const [status, setStatus] = useState<string>("idle");
      m.media.onSuccess = options.onSuccess;
      m.media.setStatus = setStatus;
      return { status, errorCode: null, upload: m.upload, retry: vi.fn() };
    },
  };
});

import NewPage from "@/app/admin/videos/new/page";
import EditPage from "@/app/admin/videos/[id]/edit/page";

type AnyPage = (props: unknown) => Promise<React.ReactNode>;

const VIDEO = makeVideo();
const LINK = "https://youtu.be/dQw4w9WgXcQ";
const BAD_LINK = "Enter a valid YouTube link or video ID";
const GENERIC = "Something went wrong. Please try again.";

async function renderNew() {
  const element = await (NewPage as unknown as AnyPage)({ searchParams: Promise.resolve({}) });
  return render(<>{element}</>);
}

async function editElement(search: Record<string, string> = {}) {
  return (EditPage as unknown as AnyPage)({
    params: Promise.resolve({ id: VIDEO.id }),
    searchParams: Promise.resolve(search),
  });
}

async function renderEdit(search: Record<string, string> = {}) {
  return render(<>{await editElement(search)}</>);
}

const linkInput = () => screen.getByLabelText(/youtube link/i);
const titleInput = () => screen.getByLabelText(/^title/i);
const categorySelect = () => screen.getByLabelText(/^category/i);
const addButton = () => screen.getByRole("button", { name: "Add video" });
const saveButton = () => screen.getByRole("button", { name: "Save changes" });

async function fillValid(user: ReturnType<typeof userEvent.setup>) {
  await user.type(linkInput(), LINK);
  await user.type(titleInput(), "New video");
  await user.selectOptions(categorySelect(), CAT_ID);
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getVideoForEdit.mockResolvedValue({ ok: true, video: VIDEO, articleCount: 0 });
  m.addVideoAction.mockResolvedValue({ ok: true, video: VIDEO });
  m.updateVideoAction.mockResolvedValue({ ok: true, video: VIDEO });
});

describe("add form — A2 link check on blur", () => {
  it.each(["https://example.com/watch?v=dQw4w9WgXcQ", "not a link"])("%s: inline error", async (value) => {
    const user = userEvent.setup();
    await renderNew();
    await user.type(linkInput(), value);
    await user.tab();
    expect(screen.getByText(BAD_LINK)).toBeInTheDocument();
    expect(linkInput()).toHaveAttribute("aria-invalid", "true");
  });

  it.each([LINK, "dQw4w9WgXcQ", "  dQw4w9WgXcQ  "])("%j: accepted", async (value) => {
    const user = userEvent.setup();
    await renderNew();
    await user.type(linkInput(), value);
    await user.tab();
    expect(screen.queryByText(BAD_LINK)).not.toBeInTheDocument();
  });

  it("does not send an invalid link", async () => {
    const user = userEvent.setup();
    await renderNew();
    await fillValid(user);
    await user.clear(linkInput());
    await user.type(linkInput(), "nope");
    await user.click(addButton());
    expect(screen.getByText(BAD_LINK)).toBeInTheDocument();
    expect(m.addVideoAction).not.toHaveBeenCalled();
  });
});

describe("add form — field checks", () => {
  it("category is required", async () => {
    const user = userEvent.setup();
    await renderNew();
    await user.type(linkInput(), LINK);
    await user.type(titleInput(), "New video");
    await user.click(addButton());
    expect(screen.getByText("Choose a category")).toBeInTheDocument();
    expect(m.addVideoAction).not.toHaveBeenCalled();
  });

  it.each([
    ["", "Enter a title"],
    ["a".repeat(201), "Title must be 200 characters or fewer"],
  ])("title of length %#: error, nothing sent", async (title, message) => {
    const user = userEvent.setup();
    await renderNew();
    await fillValid(user);
    fireEvent.change(titleInput(), { target: { value: title } });
    await user.click(addButton());
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(m.addVideoAction).not.toHaveBeenCalled();
  });
});

describe("add form — save", () => {
  it("sends the values and goes to the edit page", async () => {
    const user = userEvent.setup();
    await renderNew();
    await fillValid(user);
    await user.type(screen.getByLabelText(/description/i), "Details");
    await user.click(addButton());
    expect(m.addVideoAction).toHaveBeenCalledWith(
      expect.objectContaining({ youtubeLink: LINK, title: "New video", description: "Details", categoryId: CAT_ID })
    );
    await waitFor(() => expect(m.push).toHaveBeenCalledWith(`/admin/videos/${VIDEO.id}/edit`));
  });

  it("adds ?thumbnail=missing when the thumbnail copy failed", async () => {
    const user = userEvent.setup();
    m.addVideoAction.mockResolvedValue({ ok: true, video: VIDEO, thumbnailWarning: "server text" });
    await renderNew();
    await fillValid(user);
    await user.click(addButton());
    await waitFor(() =>
      expect(m.push).toHaveBeenCalledWith(`/admin/videos/${VIDEO.id}/edit?thumbnail=missing`)
    );
  });

  it("says a duplicate has already been added", async () => {
    const user = userEvent.setup();
    m.addVideoAction.mockResolvedValue({ ok: false, code: "validation_failed", field: "youtubeLink" });
    await renderNew();
    await fillValid(user);
    await user.click(addButton());
    expect(await screen.findByText("This video has already been added")).toBeInTheDocument();
    expect(m.push).not.toHaveBeenCalled();
    expect(titleInput()).toHaveValue("New video");
  });

  it("sends once on a double click", async () => {
    const user = userEvent.setup();
    m.addVideoAction.mockReturnValue(new Promise(() => {}));
    await renderNew();
    await fillValid(user);
    await user.dblClick(addButton());
    expect(m.addVideoAction).toHaveBeenCalledTimes(1);
  });

  it("shows an error when the action throws", async () => {
    const user = userEvent.setup();
    m.addVideoAction.mockRejectedValue(new Error("network"));
    await renderNew();
    await fillValid(user);
    await user.click(addButton());
    expect(await screen.findByText(GENERIC)).toBeInTheDocument();
  });

  it.each([
    [{ code: "unknown" }, GENERIC],
    [{ code: "validation_failed", field: "customThumbnailMediaId" }, "The thumbnail could not be used. Upload it again."],
  ])("%o: shows its message", async (failure, message) => {
    const user = userEvent.setup();
    m.addVideoAction.mockResolvedValue({ ok: false, ...failure });
    await renderNew();
    await fillValid(user);
    await user.click(addButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("not_allowed: leaves for /admin", async () => {
    const user = userEvent.setup();
    m.addVideoAction.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderNew();
    await fillValid(user);
    await user.click(addButton());
    await waitFor(() => expect([...m.push.mock.calls, ...m.replace.mock.calls]).toContainEqual(["/admin"]));
  });

  it.each([
    ["mfa_required", "/admin/mfa"],
    ["reauth_required", "/sign-in?next=%2Fadmin%2Fvideos%2Fnew"],
    ["account_suspended", "/"],
  ])("%s: offers the way forward", async (code, href) => {
    const user = userEvent.setup();
    m.addVideoAction.mockResolvedValue({ ok: false, code });
    const { container } = await renderNew();
    await fillValid(user);
    await user.click(addButton());
    await waitFor(() => expect(container.querySelector(`a[href="${href}"]`)).not.toBeNull());
    expect(m.push).not.toHaveBeenCalled();
  });
});

describe("server refusal of a field", () => {
  it.each([
    ["title", /^title/i, "Check this field and try again."],
    ["description", /description/i, "Check this field and try again."],
    ["categoryId", /^category/i, "Choose a category"],
  ])("add and edit: %s is marked on the field", async (field, label, message) => {
    const user = userEvent.setup();
    const failure = { ok: false, code: "validation_failed", field };
    m.addVideoAction.mockResolvedValue(failure);
    m.updateVideoAction.mockResolvedValue(failure);

    const view = await renderNew();
    await fillValid(user);
    await user.click(addButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("Check the form and try again.")).not.toBeInTheDocument();
    view.unmount();

    await renderEdit();
    await user.click(saveButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
  });
});

describe("thumbnail upload — A3", () => {
  it.each<UploadStatus>(["uploading", "pending", "error", "upload_failed"])(
    "save is blocked while the upload is %s",
    async (status) => {
      const user = userEvent.setup();
      await renderNew();
      await fillValid(user);
      act(() => m.media.setStatus!(status));
      await user.click(addButton());
      expect(addButton()).toBeDisabled();
      expect(m.addVideoAction).not.toHaveBeenCalled();
    }
  );

  it("sends the uploaded thumbnail id once it is ready", async () => {
    const user = userEvent.setup();
    const variants = [{ width: 480, height: 270, mimeType: "image/webp", blob: new Blob(["x"]) }];
    m.resizeImage.mockResolvedValue(variants);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:preview", revokeObjectURL: () => {} }));
    await renderNew();
    await fillValid(user);
    await user.upload(screen.getByLabelText(/thumbnail/i), new File(["x"], "t.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(m.upload).toHaveBeenCalledWith(variants));
    act(() => {
      m.media.onSuccess!("media-1");
      m.media.setStatus!("ready");
    });
    await user.click(addButton());
    expect(m.addVideoAction).toHaveBeenCalledWith(
      expect.objectContaining({ customThumbnailMediaId: "media-1" })
    );
  });
});

describe("thumbnail upload on the edit form — A3", () => {
  it("sends the uploaded thumbnail id with the save", async () => {
    const user = userEvent.setup();
    const variants = [{ width: 480, height: 270, mimeType: "image/webp", blob: new Blob(["x"]) }];
    m.resizeImage.mockResolvedValue(variants);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:preview", revokeObjectURL: () => {} }));
    await renderEdit();
    await user.upload(screen.getByLabelText(/custom thumbnail/i), new File(["x"], "t.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(m.upload).toHaveBeenCalledWith(variants));
    act(() => {
      m.media.onSuccess!("media-1");
      m.media.setStatus!("ready");
    });
    await user.click(saveButton());
    expect(m.updateVideoAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: VIDEO.id, customThumbnailMediaId: "media-1" })
    );
  });
});

describe("thumbnail picking", () => {
  const variantsFor = (name: string) => [
    { width: 480, height: 270, mimeType: "image/webp", blob: new Blob([name]) },
  ];
  const picture = (name: string) => new File([name], `${name}.jpg`, { type: "image/jpeg" });
  const fileInput = () => screen.getByLabelText(/custom thumbnail/i);
  const FAILED = "The thumbnail upload failed. Choose the file again.";
  const REFUSED =
    "This image could not be used. Choose a JPEG, PNG or WebP of up to 5 MB and 6000 px on a side. If it is within those limits, try a simpler image.";
  const DISCARD = "Continue without this thumbnail";

  /** resizeImage stays pending until the test settles it, per file. */
  function deferredResize() {
    const pending: Record<string, { resolve: (v: unknown) => void; reject: (e: Error) => void }> = {};
    m.resizeImage.mockImplementation(
      (file: File) =>
        new Promise((resolve, reject) => {
          pending[file.name] = { resolve, reject };
        })
    );
    return pending;
  }

  beforeEach(() => {
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: (f: File) => `blob:${f.name}`, revokeObjectURL: () => {} })
    );
  });

  it("a slower first file never wins over the second", async () => {
    const user = userEvent.setup();
    const pending = deferredResize();
    await renderNew();
    await user.upload(fileInput(), picture("one"));
    await user.upload(fileInput(), picture("two"));
    await act(async () => pending["two.jpg"].resolve(variantsFor("two")));
    await act(async () => pending["one.jpg"].resolve(variantsFor("one")));
    expect(m.upload.mock.calls).toEqual([[variantsFor("two")]]);
    expect(screen.getByAltText("Thumbnail preview")).toHaveAttribute("src", "blob:two.jpg");
  });

  it("a late failure of the first file is ignored", async () => {
    const user = userEvent.setup();
    const pending = deferredResize();
    await renderNew();
    await user.upload(fileInput(), picture("one"));
    await user.upload(fileInput(), picture("two"));
    await act(async () => pending["two.jpg"].resolve(variantsFor("two")));
    await act(async () => pending["one.jpg"].reject(new Error("bad")));
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
    expect(screen.getByAltText("Thumbnail preview")).toHaveAttribute("src", "blob:two.jpg");
  });

  it.each(["error", "upload_failed"])(
    "a new pick clears the old %s message while save stays blocked",
    async (status) => {
      const user = userEvent.setup();
      const pending = deferredResize();
      await renderNew();
      act(() => m.media.setStatus!(status));
      expect(screen.getByText(FAILED)).toBeInTheDocument();
      await user.upload(fileInput(), picture("one"));
      expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: DISCARD })).not.toBeInTheDocument();
      expect(addButton()).toBeDisabled();
      await act(async () => pending["one.jpg"].resolve(variantsFor("one")));
    }
  );

  it("states the limits next to the file input", async () => {
    await renderNew();
    expect(screen.getByText("JPEG, PNG or WebP, up to 5 MB and 6000 px on a side.")).toBeInTheDocument();
    expect(fileInput()).toHaveAccessibleDescription("JPEG, PNG or WebP, up to 5 MB and 6000 px on a side.");
  });

  it("a failed upload keeps the upload message", async () => {
    await renderNew();
    act(() => m.media.setStatus!("error"));
    expect(screen.getByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
  });

  it("a refused file after a failed upload shows only the refusal", async () => {
    const user = userEvent.setup();
    m.resizeImage.mockRejectedValue(new Error("bad"));
    await renderNew();
    act(() => m.media.setStatus!("error"));
    await user.upload(fileInput(), picture("one"));
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
  });

  it("an earlier upload finishing after a discard is not saved", async () => {
    const user = userEvent.setup();
    m.resizeImage.mockResolvedValueOnce(variantsFor("one")).mockRejectedValueOnce(new Error("bad"));
    await renderNew();
    await fillValid(user);
    await user.upload(fileInput(), picture("one"));
    await user.upload(fileInput(), picture("two"));
    await user.click(screen.getByRole("button", { name: DISCARD }));
    act(() => m.media.onSuccess!("media-one"));
    await user.click(addButton());
    expect(m.addVideoAction.mock.calls[0][0]).not.toHaveProperty("customThumbnailMediaId");
  });

  it("a file that cannot be processed blocks save until it is discarded", async () => {
    const user = userEvent.setup();
    m.resizeImage.mockRejectedValue(new Error("bad"));
    await renderNew();
    await fillValid(user);
    await user.upload(fileInput(), picture("one"));
    expect(screen.getByText(REFUSED)).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(addButton()).toBeDisabled();
    await user.click(screen.getByRole("button", { name: DISCARD }));
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
    await user.click(addButton());
    expect(m.addVideoAction).toHaveBeenCalledTimes(1);
  });

  it("choosing another file also recovers", async () => {
    const user = userEvent.setup();
    m.resizeImage.mockRejectedValueOnce(new Error("bad")).mockResolvedValueOnce(variantsFor("two"));
    await renderNew();
    await user.upload(fileInput(), picture("one"));
    expect(addButton()).toBeDisabled();
    await user.upload(fileInput(), picture("two"));
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
    expect(addButton()).toBeEnabled();
  });
});

describe("edit form", () => {
  it("shows the YouTube link read-only", async () => {
    await renderEdit();
    expect(linkInput()).toHaveAttribute("readonly");
    expect((linkInput() as HTMLInputElement).value).toContain(VIDEO.youtubeId);
  });

  it("sends the exact updatedAt string and refreshes", async () => {
    const user = userEvent.setup();
    await renderEdit();
    await user.clear(titleInput());
    await user.type(titleInput(), "Renamed");
    await user.click(saveButton());
    expect(m.updateVideoAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: VIDEO.id, title: "Renamed", categoryId: CAT_ID, updatedAt: UPDATED_AT })
    );
    expect(m.updateVideoAction.mock.calls[0][0]).not.toHaveProperty("youtubeLink");
    await waitFor(() => expect(m.refresh).toHaveBeenCalled());
  });

  it("sends the new updatedAt after a refresh", async () => {
    const user = userEvent.setup();
    const view = await renderEdit();
    const next = "2026-12-02T11:00:00.654321+00:00";
    m.getVideoForEdit.mockResolvedValue({ ok: true, video: makeVideo({ updatedAt: next }), articleCount: 0 });
    view.rerender(<>{await editElement()}</>);
    await user.click(saveButton());
    expect(m.updateVideoAction.mock.calls[0][0].updatedAt).toBe(next);
  });

  it("save twice: the second save sends the new updatedAt", async () => {
    const user = userEvent.setup();
    const next = "2026-12-02T11:00:00.654321+00:00";
    m.updateVideoAction.mockResolvedValue({ ok: true, video: makeVideo({ updatedAt: next }) });
    await renderEdit();
    await user.click(saveButton());
    await user.click(saveButton());
    expect(m.updateVideoAction.mock.calls.map((c) => c[0].updatedAt)).toEqual([UPDATED_AT, next]);
  });

  it("a refresh keeps unsaved edits and updates untouched fields", async () => {
    const user = userEvent.setup();
    const view = await renderEdit();
    await user.clear(titleInput());
    await user.type(titleInput(), "Not saved yet");
    const video = makeVideo({ updatedAt: "2026-12-02T11:00:00+00:00", description: "Changed elsewhere" });
    m.getVideoForEdit.mockResolvedValue({ ok: true, video, articleCount: 0 });
    view.rerender(<>{await editElement()}</>);
    expect(titleInput()).toHaveValue("Not saved yet");
    expect(screen.getByLabelText(/description/i)).toHaveValue("Changed elsewhere");
  });

  it.each([
    [{ code: "version_conflict" }, "Someone else changed this video. Check it and try again."],
    [{ code: "not_found" }, "This video no longer exists."],
    [{ code: "unknown" }, GENERIC],
    [{ code: "validation_failed", field: "customThumbnailMediaId" }, "The thumbnail could not be used. Upload it again."],
  ])("%o: shows its message", async (failure, message) => {
    const user = userEvent.setup();
    m.updateVideoAction.mockResolvedValue({ ok: false, ...failure });
    await renderEdit();
    await user.click(saveButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("version_conflict: refreshes the page data, so the next save can succeed", async () => {
    const user = userEvent.setup();
    m.updateVideoAction.mockResolvedValue({ ok: false, code: "version_conflict" });
    await renderEdit();
    await user.click(saveButton());
    await waitFor(() => expect(m.refresh).toHaveBeenCalledTimes(1));
  });

  it("not_allowed: leaves for /admin", async () => {
    const user = userEvent.setup();
    m.updateVideoAction.mockResolvedValue({ ok: false, code: "not_allowed" });
    await renderEdit();
    await user.click(saveButton());
    await waitFor(() => expect([...m.push.mock.calls, ...m.replace.mock.calls]).toContainEqual(["/admin"]));
  });

  it.each([
    ["mfa_required", "/admin/mfa"],
    ["reauth_required", "/sign-in?next=%2Fadmin%2Fvideos%2Fnew"],
    ["account_suspended", "/"],
  ])("%s: offers the way forward", async (code, href) => {
    const user = userEvent.setup();
    m.updateVideoAction.mockResolvedValue({ ok: false, code });
    const { container } = await renderEdit();
    await user.click(saveButton());
    await waitFor(() => expect(container.querySelector(`a[href="${href}"]`)).not.toBeNull());
  });

  it("shows an error when the action throws", async () => {
    const user = userEvent.setup();
    m.updateVideoAction.mockRejectedValue(new Error("network"));
    await renderEdit();
    await user.click(saveButton());
    expect(await screen.findByText(GENERIC)).toBeInTheDocument();
  });

  it("warns when the YouTube thumbnail is missing", async () => {
    await renderEdit({ thumbnail: "missing" });
    expect(screen.getByText(/thumbnail could not be copied/i)).toBeInTheDocument();
  });

  it("drops the warning once a custom thumbnail is saved", async () => {
    const user = userEvent.setup();
    m.updateVideoAction.mockResolvedValue({ ok: true, video: makeVideo({ thumbnailSource: "custom" }) });
    await renderEdit({ thumbnail: "missing" });
    await user.click(saveButton());
    await waitFor(() =>
      expect(screen.queryByText(/thumbnail could not be copied/i)).not.toBeInTheDocument()
    );
  });

  it("keeps the warning after a save without a custom thumbnail", async () => {
    const user = userEvent.setup();
    await renderEdit({ thumbnail: "missing" });
    await user.click(saveButton());
    expect(await screen.findByText("Changes saved.")).toBeInTheDocument();
    expect(screen.getByText(/thumbnail could not be copied/i)).toBeInTheDocument();
  });

  it("has no warning normally", async () => {
    await renderEdit();
    expect(screen.getByDisplayValue(VIDEO.title)).toBeInTheDocument();
    expect(screen.queryByText(/thumbnail could not be copied/i)).not.toBeInTheDocument();
  });
});
