import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import WhatsAppButton from "@/components/shared/WhatsAppButton";

vi.mock("@/messages/en", () => ({
  t: (key: string) => {
    if (key === "contact_coach.whatsapp_btn") return "Chat on WhatsApp";
    return key;
  },
}));

const mockUsePathname = vi.fn(() => "/");
vi.mock("next/navigation", () => ({
  usePathname: () => mockUsePathname(),
}));

describe("WhatsAppButton — AC6 path allowlist", () => {
  it("renders on allowed path /", () => {
    mockUsePathname.mockReturnValue("/");
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });

  it("renders on allowed path /contact-coach", () => {
    mockUsePathname.mockReturnValue("/contact-coach");
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });

  it("renders on allowed path /courses", () => {
    mockUsePathname.mockReturnValue("/courses");
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });

  it("does NOT render on a non-allowed path /articles/some-slug", () => {
    mockUsePathname.mockReturnValue("/articles/some-slug");
    const { container } = render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(container.firstChild).toBeNull();
  });

  it("does NOT render on /documents", () => {
    mockUsePathname.mockReturnValue("/documents");
    const { container } = render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(container.firstChild).toBeNull();
  });
});

describe("WhatsAppButton — AC6", () => {
  beforeEach(() => { mockUsePathname.mockReturnValue("/"); });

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
