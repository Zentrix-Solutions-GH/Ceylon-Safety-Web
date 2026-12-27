// L-011 B10a/B10b: the presign request declares the encoded type and the real blob size.

import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const m = vi.hoisted(() => ({ getImageUploadLink: vi.fn(), confirmImageUpload: vi.fn() }));

vi.mock("@/lib/media/actions/getImageUploadLink", () => ({ getImageUploadLink: m.getImageUploadLink }));
vi.mock("@/lib/media/actions/confirmImageUpload", () => ({ confirmImageUpload: m.confirmImageUpload }));

import { useMediaUpload } from "@/hooks/useMediaUpload";
import type { ResizedVariant } from "@/lib/content/image-resize";

const variants: ResizedVariant[] = [
  { width: 480, height: 270, mimeType: "image/webp", blob: new Blob(["a".repeat(1234)], { type: "image/webp" }) },
  { width: 1200, height: 675, mimeType: "image/webp", blob: new Blob(["b".repeat(5678)], { type: "image/webp" }) },
];

beforeEach(() => {
  vi.clearAllMocks();
  m.getImageUploadLink.mockResolvedValue({
    ok: true,
    mediaId: "media-1",
    links: [
      { width: 480, url: "https://r2.test/480", mimeType: "image/webp" },
      { width: 1200, url: "https://r2.test/1200", mimeType: "image/webp" },
    ],
  });
  m.confirmImageUpload.mockResolvedValue({ ok: true, mediaId: "media-1" });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useMediaUpload — presign request", () => {
  it("a JPEG source encoded to WebP declares image/webp and the real blob sizes", async () => {
    const { result } = renderHook(() => useMediaUpload({}));
    await act(() => result.current.upload(variants));
    expect(m.getImageUploadLink).toHaveBeenCalledWith({
      mimeType: "image/webp",
      variants: [
        { width: 480, sizeCap: 1234, mimeType: "image/webp" },
        { width: 1200, sizeCap: 5678, mimeType: "image/webp" },
      ],
    });
    expect(result.current.status).toBe("ready");
  });
});

describe("useMediaUpload — a stale run changes nothing", () => {
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  const link = (mediaId: string) => ({
    ok: true,
    mediaId,
    links: [{ width: 480, url: `https://r2.test/${mediaId}`, mimeType: "image/webp" }],
  });
  const one = [variants[0]];

  /** Starts A, which hangs at the given step, then runs B to the end; returns how to finish A. */
  async function race(step: "link" | "put" | "confirm") {
    const hang = deferred<unknown>();
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onUploadFailed = vi.fn();
    m.getImageUploadLink.mockReset().mockResolvedValue(link("media-b"));
    m.getImageUploadLink.mockReturnValueOnce(step === "link" ? hang.promise : Promise.resolve(link("media-a")));
    const fetchMock = vi.fn(async (): Promise<unknown> => ({ ok: true }));
    if (step === "put") fetchMock.mockReturnValueOnce(hang.promise);
    vi.stubGlobal("fetch", fetchMock);
    if (step === "confirm") m.confirmImageUpload.mockReturnValueOnce(hang.promise);

    const hook = renderHook(() => useMediaUpload({ onSuccess, onError, onUploadFailed }));
    let first!: Promise<void>;
    await act(async () => {
      first = hook.result.current.upload(one);
    });
    await act(() => hook.result.current.upload(one));
    expect(hook.result.current.status).toBe("ready");

    const finish = async (settle: () => void) => {
      await act(async () => {
        settle();
        await first;
      });
      expect(hook.result.current.status).toBe("ready");
      expect(hook.result.current.errorCode).toBeNull();
      expect(onSuccess.mock.calls).toEqual([["media-b"]]);
      expect(onError).not.toHaveBeenCalled();
      expect(onUploadFailed).not.toHaveBeenCalled();
    };
    return { hang, finish, hook };
  }

  it("link refused", async () => {
    const { hang, finish } = await race("link");
    await finish(() => hang.resolve({ ok: false, code: "rate_limited" }));
  });

  it("link throws", async () => {
    const { hang, finish } = await race("link");
    await finish(() => hang.reject(new Error("offline")));
  });

  it("link succeeds late: no PUT, and retry does not reuse its media id", async () => {
    const { hang, finish, hook } = await race("link");
    await finish(() => hang.resolve(link("media-a")));
    expect(fetch).toHaveBeenCalledTimes(1);
    await act(() => hook.result.current.retry());
    expect(m.getImageUploadLink.mock.calls.at(-1)![0].mediaId).toBe("media-b");
  });

  it("PUT fails", async () => {
    const { hang, finish } = await race("put");
    await finish(() => hang.reject(new Error("network")));
  });

  it("PUT succeeds late: not confirmed, status untouched", async () => {
    const { hang, finish } = await race("put");
    await finish(() => hang.resolve({ ok: true }));
    expect(m.confirmImageUpload.mock.calls).toEqual([["media-b"]]);
  });

  it("confirm fails", async () => {
    const { hang, finish } = await race("confirm");
    await finish(() => hang.resolve({ ok: false, code: "upload_failed" }));
  });

  it("confirm throws", async () => {
    const { hang, finish } = await race("confirm");
    await finish(() => hang.reject(new Error("offline")));
  });
});

describe("useMediaUpload — a thrown request is a network error", () => {
  it.each(["link", "confirm"])("%s throws", async (step) => {
    const onError = vi.fn();
    const action = step === "link" ? m.getImageUploadLink : m.confirmImageUpload;
    action.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useMediaUpload({ onError }));
    await act(() => result.current.upload(variants));
    expect(result.current.status).toBe("error");
    expect(result.current.errorCode).toBe("network");
    expect(onError).toHaveBeenCalledWith("network");
  });
});
