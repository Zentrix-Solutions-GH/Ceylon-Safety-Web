import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import ActivitySlideshow from "@/components/contact-coach/ActivitySlideshow";

// Mock messages
vi.mock("@/messages/en", () => ({
  t: (key: string, params?: Record<string, string>) => {
    const map: Record<string, string> = {
      "contact_coach.prev": "Previous slide",
      "contact_coach.next": "Next slide",
      "contact_coach.slide_label": `Slide ${params?.current ?? "?"} of ${params?.total ?? "?"}`,
    };
    return map[key] ?? key;
  },
}));

const makeImages = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `img-${i}`,
    image_key: `activity/img${i}.jpg`,
    alt_text: `Image ${i}`,
    caption: null,
    order_index: i,
    is_active: true,
  }));

describe("ActivitySlideshow — AC2", () => {
  it("renders nothing when images array is empty", () => {
    const { container } = render(<ActivitySlideshow images={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders one image with no prev/next controls", () => {
    render(<ActivitySlideshow images={makeImages(1)} />);
    expect(screen.queryByRole("button", { name: /previous/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /next/i })).toBeNull();
  });

  it("renders prev/next buttons when there are multiple images", () => {
    render(<ActivitySlideshow images={makeImages(3)} />);
    expect(screen.getByRole("button", { name: /previous slide/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /next slide/i })).toBeInTheDocument();
  });

  it("shows Slide 1 of 3 label for 3 images", () => {
    render(<ActivitySlideshow images={makeImages(3)} />);
    expect(screen.getByText(/slide 1 of 3/i)).toBeInTheDocument();
  });

  it("advances to next slide on Next click", () => {
    render(<ActivitySlideshow images={makeImages(3)} />);
    fireEvent.click(screen.getByRole("button", { name: /next slide/i }));
    expect(screen.getByText(/slide 2 of 3/i)).toBeInTheDocument();
  });

  it("wraps from last to first on Next click", () => {
    render(<ActivitySlideshow images={makeImages(2)} />);
    fireEvent.click(screen.getByRole("button", { name: /next slide/i }));
    fireEvent.click(screen.getByRole("button", { name: /next slide/i }));
    expect(screen.getByText(/slide 1 of 2/i)).toBeInTheDocument();
  });

  it("goes back to previous on Prev click", () => {
    render(<ActivitySlideshow images={makeImages(3)} />);
    fireEvent.click(screen.getByRole("button", { name: /next slide/i }));
    fireEvent.click(screen.getByRole("button", { name: /previous slide/i }));
    expect(screen.getByText(/slide 1 of 3/i)).toBeInTheDocument();
  });

  it("first image has loading=eager", () => {
    render(<ActivitySlideshow images={makeImages(2)} />);
    const imgs = document.querySelectorAll("img");
    expect(imgs[0]).toHaveAttribute("loading", "eager");
  });

  it("second image has loading=lazy", () => {
    render(<ActivitySlideshow images={makeImages(2)} />);
    const imgs = document.querySelectorAll("img");
    expect(imgs[1]).toHaveAttribute("loading", "lazy");
  });

  it("non-visible slides have aria-hidden", () => {
    render(<ActivitySlideshow images={makeImages(3)} />);
    // Only the first slide is visible; others should be aria-hidden
    const hiddenSlides = document.querySelectorAll("[aria-hidden='true']");
    expect(hiddenSlides.length).toBeGreaterThan(0);
  });

  it("renders image alt text", () => {
    render(<ActivitySlideshow images={makeImages(1)} />);
    expect(screen.getByAltText("Image 0")).toBeInTheDocument();
  });
});
