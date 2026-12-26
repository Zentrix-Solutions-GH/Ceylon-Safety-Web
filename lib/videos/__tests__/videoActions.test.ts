// L-011 B9 — server-action wrappers used by the client components.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/videos/actions/addVideo", () => ({ addVideo: vi.fn() }));
vi.mock("@/lib/videos/actions/updateVideo", () => ({ updateVideo: vi.fn() }));
vi.mock("@/lib/videos/actions/setVideoStatus", () => ({ setVideoStatus: vi.fn() }));

import { addVideo } from "@/lib/videos/actions/addVideo";
import { updateVideo } from "@/lib/videos/actions/updateVideo";
import { setVideoStatus } from "@/lib/videos/actions/setVideoStatus";
import {
  addVideoAction,
  updateVideoAction,
  publishVideoAction,
  setVideoStatusAction,
} from "@/lib/videos/actions/videoActions";

const ID = "00000000-0000-4000-8000-000000000030";
const UPDATED_AT = "2026-12-25T13:13:43.567446+00:00";
const SERVER_NOW = "2026-12-25T15:00:00.000Z";
const RESULT = { ok: false as const, code: "mfa_required" as const };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date(SERVER_NOW));
  vi.mocked(addVideo).mockResolvedValue(RESULT);
  vi.mocked(updateVideo).mockResolvedValue(RESULT);
  vi.mocked(setVideoStatus).mockResolvedValue(RESULT);
});

afterEach(() => vi.useRealTimers());

describe("videoActions — L-011 B9", () => {
  it("addVideoAction delegates and returns the result", async () => {
    const input = { youtubeLink: "dQw4w9WgXcQ", title: "T", categoryId: ID };
    expect(await addVideoAction(input)).toBe(RESULT);
    expect(addVideo).toHaveBeenCalledWith(input);
  });

  it("updateVideoAction delegates and returns the result", async () => {
    const input = { id: ID, title: "T", updatedAt: UPDATED_AT };
    expect(await updateVideoAction(input)).toBe(RESULT);
    expect(updateVideo).toHaveBeenCalledWith(input);
  });

  it("publishVideoAction uses the server clock, not a browser value", async () => {
    const forged = { id: ID, updatedAt: UPDATED_AT, publishedAt: "2000-01-01T00:00:00Z" };
    expect(await publishVideoAction(forged)).toBe(RESULT);
    expect(setVideoStatus).toHaveBeenCalledWith({
      id: ID,
      action: "publish",
      updatedAt: UPDATED_AT,
      publishedAt: SERVER_NOW,
    });
  });

  it.each(["hide", "unhide", "delete"] as const)("setVideoStatusAction delegates %s", async (action) => {
    const forged = { id: ID, action, updatedAt: UPDATED_AT, publishedAt: "2000-01-01T00:00:00Z" };
    expect(await setVideoStatusAction(forged)).toBe(RESULT);
    expect(setVideoStatus).toHaveBeenCalledWith({ id: ID, action, updatedAt: UPDATED_AT });
  });
});
