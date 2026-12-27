// L-011: a server-rendered thumbnail can fail before hydration, when onError is not attached yet.

import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import VideoThumbnail from "@/components/admin/VideoThumbnail";

/** jsdom loads no images, so set what the browser would report at hydration. */
function imageAlreadySettled(naturalWidth: number) {
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(naturalWidth);
}

const source = () => {
  render(<VideoThumbnail thumbnailKey="videos/a.webp" width={32} height={18} alt="" data-testid="thumb" />);
  return screen.getByTestId("thumb").getAttribute("src");
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("VideoThumbnail — image settled before hydration", () => {
  it("already failed (complete, no natural width): shows the placeholder", () => {
    imageAlreadySettled(0);
    expect(source()).toBe("/images/article-placeholder.jpg");
  });

  it("already loaded: keeps the image", () => {
    imageAlreadySettled(480);
    expect(source()).toBe("https://cdn.test.example.com/videos/a.webp");
  });
});
