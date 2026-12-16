import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { axe, toHaveNoViolations } from "jest-axe";
import TrainerCard from "@/components/contact-coach/TrainerCard";
import WhatsAppButton from "@/components/shared/WhatsAppButton";
import EmptyState from "@/components/contact-coach/EmptyState";

expect.extend(toHaveNoViolations);

vi.mock("next/navigation", () => ({
  usePathname: () => "/contact-coach",
}));

vi.mock("@/messages/en", () => ({
  t: (key: string, params?: Record<string, string>) => {
    const map: Record<string, string> = {
      "contact_coach.trainer.call": `Call ${params?.name ?? ""}`,
      "contact_coach.trainer.email": `Email ${params?.name ?? ""}`,
      "contact_coach.trainer.whatsapp": `WhatsApp ${params?.name ?? ""}`,
      "contact_coach.trainer.photo_alt": `Photo of ${params?.name ?? ""}`,
      "contact_coach.empty.heading": "Contact Us",
      "contact_coach.empty.body": "To book training, call, email or WhatsApp us.",
      "contact_coach.empty.call": "Call us",
      "contact_coach.empty.email": "Email us",
      "contact_coach.empty.whatsapp": "Chat on WhatsApp",
      "contact_coach.whatsapp_btn": "Chat on WhatsApp",
    };
    return map[key] ?? key;
  },
}));

const baseTrainer = {
  id: "t1",
  slug: "john-silva",
  name: "John Silva",
  position: "Safety Trainer",
  bio: "Ten years of experience.",
  qualifications: "NEBOSH",
  experience: "10 years",
  phone: "+94771234567",
  email: "john@example.com",
  whatsapp_number: "+94771234567",
  photo_key: null,
  order_index: 1,
  is_active: true,
};

describe("Accessibility — AC8", () => {
  it("trainer card links have accessible names", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByRole("link", { name: "Call John Silva" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Email John Silva" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "WhatsApp John Silva" })).toBeInTheDocument();
  });

  it("WhatsApp button has accessible label", () => {
    render(<WhatsAppButton whatsappNumber="+94771234567" />);
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });

  it("empty state links have accessible names", () => {
    render(<EmptyState companyContacts={{ phone: "+94112345678", email: "info@example.com", whatsapp_number: "+94771234567" }} />);
    expect(screen.getByRole("link", { name: "Call us" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Email us" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Chat on WhatsApp" })).toBeInTheDocument();
  });

  it("trainer card is an article element (landmark)", () => {
    const { container } = render(<TrainerCard trainer={baseTrainer} />);
    expect(container.querySelector("article")).toBeInTheDocument();
  });

  it("trainer card has no axe violations", async () => {
    const { container } = render(<TrainerCard trainer={baseTrainer} />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it("WhatsApp button has no axe violations", async () => {
    const { container } = render(<WhatsAppButton whatsappNumber="+94771234567" />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
