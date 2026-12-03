import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import TrainerCard from "@/components/contact-coach/TrainerCard";
import { getInitials } from "@/components/contact-coach/TrainerInitials";

vi.mock("@/messages/en", () => ({
  t: (key: string, params?: Record<string, string>) => {
    if (key === "contact_coach.trainer.call") return `Call ${params?.name ?? ""}`;
    if (key === "contact_coach.trainer.email") return `Email ${params?.name ?? ""}`;
    if (key === "contact_coach.trainer.whatsapp") return `WhatsApp ${params?.name ?? ""}`;
    if (key === "contact_coach.trainer.photo_alt") return `Photo of ${params?.name ?? ""}`;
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

describe("TrainerCard — AC3, AC4", () => {
  it("renders with id anchor trainer-{slug}", () => {
    const { container } = render(<TrainerCard trainer={baseTrainer} />);
    const article = container.querySelector("#trainer-john-silva");
    expect(article).toBeInTheDocument();
  });

  it("shows trainer name", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByText("John Silva")).toBeInTheDocument();
  });

  it("shows trainer position", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByText("Safety Trainer")).toBeInTheDocument();
  });

  it("shows bio text", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByText("Ten years of experience.")).toBeInTheDocument();
  });

  it("caps bio at 600 chars", () => {
    const longBio = "A".repeat(700);
    render(<TrainerCard trainer={{ ...baseTrainer, bio: longBio }} />);
    const displayed = screen.getByText(/A{600}/);
    expect(displayed.textContent?.length).toBeLessThanOrEqual(600);
  });

  it("renders tel: link with accessible name Call {name}", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    const link = screen.getByRole("link", { name: "Call John Silva" });
    expect(link).toHaveAttribute("href", "tel:+94771234567");
  });

  it("renders mailto: link with accessible name Email {name}", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    const link = screen.getByRole("link", { name: "Email John Silva" });
    expect(link).toHaveAttribute("href", "mailto:john@example.com");
  });

  it("renders WhatsApp link when whatsapp_number is set", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    const link = screen.getByRole("link", { name: "WhatsApp John Silva" });
    expect(link).toHaveAttribute("href", "https://wa.me/94771234567");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("does not render WhatsApp link when whatsapp_number is null", () => {
    render(<TrainerCard trainer={{ ...baseTrainer, whatsapp_number: null }} />);
    expect(screen.queryByRole("link", { name: /whatsapp/i })).toBeNull();
  });

  it("does not render phone link when phone is null", () => {
    render(<TrainerCard trainer={{ ...baseTrainer, phone: null }} />);
    expect(screen.queryByRole("link", { name: /call/i })).toBeNull();
  });

  it("does not render email link when email is null", () => {
    render(<TrainerCard trainer={{ ...baseTrainer, email: null }} />);
    expect(screen.queryByRole("link", { name: /email/i })).toBeNull();
  });

  it("shows photo when photo_key is set", () => {
    render(<TrainerCard trainer={{ ...baseTrainer, photo_key: "trainer-photos/john.jpg" }} />);
    const img = screen.getByAltText("Photo of John Silva");
    expect(img).toBeInTheDocument();
  });

  it("shows initials circle when no photo", () => {
    render(<TrainerCard trainer={{ ...baseTrainer, photo_key: null }} />);
    // Should show initials JS
    expect(screen.getByText("JS")).toBeInTheDocument();
  });
});

describe("getInitials — AC3 grapheme-aware", () => {
  it("returns initials for latin name", () => {
    expect(getInitials("John Silva")).toBe("JS");
  });

  it("returns single char for single-word name", () => {
    expect(getInitials("John")).toBe("J");
  });

  it("handles Sinhala name", () => {
    // ජෝහ් = one grapheme cluster 'ජ' + vowel signs
    const result = getInitials("ජෝහ් සිල්වා");
    expect(result.length).toBeGreaterThan(0);
  });

  it("returns empty string for empty name", () => {
    expect(getInitials("")).toBe("");
  });
});
