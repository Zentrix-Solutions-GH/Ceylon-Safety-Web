import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import WhatsAppButton from "@/components/shared/WhatsAppButton";

vi.mock("@/messages/en", () => ({
  t: (key: string) => {
    if (key === "contact_coach.whatsapp_btn") return "Chat on WhatsApp";
    return key;
  },
}));

describe("WhatsAppButton — AC6 (shown on all pages)", () => {
  it("renders on any path — the button is mounted in the public layout", () => {
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });

  it("renders button when whatsapp_number is set", () => {
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    const link = screen.getByRole("link", { name: "Chat on WhatsApp" });
    expect(link).toBeInTheDocument();
  });

  it("does not render when whatsapp_number is empty", () => {
    const { container } = render(<WhatsAppButton whatsappNumber="" />);
    expect(container.firstChild).toBeNull();
  });

  it("does not render when whatsapp_number is null", () => {
    const { container } = render(<WhatsAppButton whatsappNumber={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("builds wa.me link with digits only", () => {
    render(<WhatsAppButton whatsappNumber="+94 77 123 4567" />);
    const link = screen.getByRole("link", { name: "Chat on WhatsApp" });
    expect(link).toHaveAttribute("href", "https://wa.me/94771234567");
  });

  it("opens in new tab with rel noopener noreferrer", () => {
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    const link = screen.getByRole("link", { name: "Chat on WhatsApp" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("has accessible label Chat on WhatsApp", () => {
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });
});

describe("WhatsAppButton — EC5 cookie-bar offset", () => {
  it("inline style includes --cookie-bar-height variable for cookie bar offset", () => {
    const { container } = render(<WhatsAppButton whatsappNumber="+94771234567" />);
    const link = container.querySelector("a");
    expect(link).not.toBeNull();
    expect(link!.style.bottom).toBe("calc(1.5rem + var(--cookie-bar-height, 0px))");
  });
});
