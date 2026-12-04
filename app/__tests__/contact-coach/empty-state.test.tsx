import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import EmptyState from "@/components/contact-coach/EmptyState";
import { generateMetadata } from "@/app/(public)/contact-coach/page";

vi.mock("@/lib/trainers/public", () => ({
  getContactCoachPage: vi.fn().mockResolvedValue({
    images: [],
    intro: null,
    trainers: [],
    services: null,
    companyContacts: { phone: null, email: null, whatsapp_number: null },
  }),
}));

vi.mock("@/lib/content/render", () => ({
  renderArticleBody: vi.fn().mockReturnValue(null),
}));

vi.mock("@/messages/en", () => ({
  t: (key: string) => {
    const map: Record<string, string> = {
      "contact_coach.empty.heading": "Contact Us",
      "contact_coach.empty.body": "To book training, call, email or WhatsApp us.",
      "contact_coach.empty.call": "Call us",
      "contact_coach.empty.email": "Email us",
      "contact_coach.empty.whatsapp": "Chat on WhatsApp",
    };
    return map[key] ?? key;
  },
}));

const contacts = {
  phone: "+94112345678",
  email: "info@example.com",
  whatsapp_number: "+94771234567",
};

describe("EmptyState — AC5", () => {
  it("renders heading", () => {
    render(<EmptyState companyContacts={contacts} />);
    expect(screen.getByText("Contact Us")).toBeInTheDocument();
  });

  it("renders body text", () => {
    render(<EmptyState companyContacts={contacts} />);
    expect(screen.getByText("To book training, call, email or WhatsApp us.")).toBeInTheDocument();
  });

  it("renders tel: link when phone is set", () => {
    render(<EmptyState companyContacts={contacts} />);
    const link = screen.getByRole("link", { name: "Call us" });
    expect(link).toHaveAttribute("href", "tel:+94112345678");
  });

  it("renders mailto: link when email is set", () => {
    render(<EmptyState companyContacts={contacts} />);
    const link = screen.getByRole("link", { name: "Email us" });
    expect(link).toHaveAttribute("href", "mailto:info@example.com");
  });

  it("renders WhatsApp link when whatsapp_number is set", () => {
    render(<EmptyState companyContacts={contacts} />);
    const link = screen.getByRole("link", { name: "Chat on WhatsApp" });
    expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\d+$/);
  });

  it("omits phone link when phone is null", () => {
    render(<EmptyState companyContacts={{ ...contacts, phone: null }} />);
    expect(screen.queryByRole("link", { name: /call/i })).toBeNull();
  });

  it("omits email link when email is null", () => {
    render(<EmptyState companyContacts={{ ...contacts, email: null }} />);
    expect(screen.queryByRole("link", { name: /email/i })).toBeNull();
  });

  it("omits WhatsApp link when whatsapp_number is null", () => {
    render(<EmptyState companyContacts={{ ...contacts, whatsapp_number: null }} />);
    expect(screen.queryByRole("link", { name: /whatsapp/i })).toBeNull();
  });
});

describe("EmptyState — AC5 noindex", () => {
  it("generateMetadata returns noindex robots when no trainers", async () => {
    const metadata = await generateMetadata();
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
