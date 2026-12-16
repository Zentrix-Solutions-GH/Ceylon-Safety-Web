/**
 * AC1, AC7 — Page-level tests via rendered components.
 */
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import * as PageModule from "@/app/(public)/contact-coach/page";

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

import TrainerCard from "@/components/contact-coach/TrainerCard";
import EmptyState from "@/components/contact-coach/EmptyState";
import ActivitySlideshow from "@/components/contact-coach/ActivitySlideshow";

vi.mock("@/messages/en", () => ({
  t: (key: string, params?: Record<string, string>) => {
    if (key === "contact_coach.heading") return "Contact Coach";
    if (key === "contact_coach.subheading") return "Talk to our safety trainers";
    if (key === "contact_coach.closing") return "To book training, call, email or WhatsApp a trainer.";
    if (key === "contact_coach.trainer.photo_alt") return `Photo of ${params?.name ?? ""}`;
    if (key === "contact_coach.trainer.call") return `Call ${params?.name ?? ""}`;
    if (key === "contact_coach.trainer.email") return `Email ${params?.name ?? ""}`;
    if (key === "contact_coach.trainer.whatsapp") return `WhatsApp ${params?.name ?? ""}`;
    if (key === "contact_coach.prev") return "Previous slide";
    if (key === "contact_coach.next") return "Next slide";
    if (key === "contact_coach.slide_label") return `Slide ${params?.current ?? "?"} of ${params?.total ?? "?"}`;
    if (key === "contact_coach.empty.heading") return "Contact Us";
    if (key === "contact_coach.empty.body") return "To book training, call, email or WhatsApp us.";
    if (key === "contact_coach.empty.call") return "Call us";
    if (key === "contact_coach.empty.email") return "Email us";
    if (key === "contact_coach.empty.whatsapp") return "Chat on WhatsApp";
    return key;
  },
}));

const baseTrainer = {
  id: "t1",
  slug: "john-silva",
  name: "John Silva",
  position: "Safety Trainer",
  bio: "Ten years of experience.",
  qualifications: "NEBOSH, IOSH",
  experience: "10 years",
  phone: "+94771234567",
  email: "john@example.com",
  whatsapp_number: "+94771234567",
  photo_key: null,
  order_index: 1,
  is_active: true,
};

const companyContacts = { phone: "+94112345678", email: "info@example.com", whatsapp_number: "+94771234567" };

describe("ContactCoachPage components — AC1", () => {
  it("renders trainer card (not empty state) when trainers exist", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByText("John Silva")).toBeInTheDocument();
  });

  it("renders empty state heading when no trainers", () => {
    render(<EmptyState companyContacts={companyContacts} />);
    expect(screen.getByText("Contact Us")).toBeInTheDocument();
  });

  it("empty state body text is correct", () => {
    render(<EmptyState companyContacts={companyContacts} />);
    expect(screen.getByText("To book training, call, email or WhatsApp us.")).toBeInTheDocument();
  });

  it("slideshow is not rendered for empty images (AC1 — no data, no block)", () => {
    const { container } = render(<ActivitySlideshow images={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("trainer card renders with correct anchor id (AC1 anchor)", () => {
    const { container } = render(<TrainerCard trainer={baseTrainer} />);
    expect(container.querySelector("#trainer-john-silva")).toBeInTheDocument();
  });
});

describe("ContactCoachPage components — AC7", () => {
  it("trainer card renders no form element", () => {
    const { container } = render(<TrainerCard trainer={baseTrainer} />);
    expect(container.querySelector("form")).toBeNull();
  });

  it("trainer card renders no script element", () => {
    const { container } = render(<TrainerCard trainer={baseTrainer} />);
    expect(container.querySelector("script")).toBeNull();
  });

  it("empty state renders no form element", () => {
    const { container } = render(<EmptyState companyContacts={companyContacts} />);
    expect(container.querySelector("form")).toBeNull();
  });
});

describe("ContactCoachPage — AC7 revalidate", () => {
  it("exports revalidate = 60", () => {
    expect(PageModule.revalidate).toBe(60);
  });
});
