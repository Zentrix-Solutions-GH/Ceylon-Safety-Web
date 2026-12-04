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

  it("caps bio at 600 chars — 601-char bio truncates", () => {
    const longBio = "A".repeat(601);
    render(<TrainerCard trainer={{ ...baseTrainer, bio: longBio }} />);
    // The 601st character must not appear; the rendered text length must be ≤ 600
    const allText = document.body.textContent ?? "";
    // Count consecutive A's (the bio content)
    const match = allText.match(/A+/);
    expect(match?.[0].length).toBeLessThanOrEqual(600);
  });

  it("caps bio at 600 chars — 600-char bio renders fully", () => {
    const exactBio = "A".repeat(600);
    render(<TrainerCard trainer={{ ...baseTrainer, bio: exactBio }} />);
    const allText = document.body.textContent ?? "";
    const match = allText.match(/A+/);
    expect(match?.[0].length).toBe(600);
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

  it("renders qualifications field", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByText(/NEBOSH, IOSH/)).toBeInTheDocument();
  });

  it("renders experience field", () => {
    render(<TrainerCard trainer={baseTrainer} />);
    expect(screen.getByText(/10 years/)).toBeInTheDocument();
  });
});

describe("TrainerCard — AC3 ordering", () => {
  it("cards rendered in order_index ASC order match DOM order", () => {
    const trainers = [
      { ...baseTrainer, id: "t2", slug: "jane-doe", name: "Jane Doe", order_index: 2 },
      { ...baseTrainer, id: "t1", slug: "john-silva", name: "John Silva", order_index: 1 },
    ].sort((a, b) => a.order_index - b.order_index);

    const { container } = render(
      <div>
        {trainers.map((tr) => (
          <TrainerCard key={tr.id} trainer={tr} />
        ))}
      </div>
    );

    const cards = container.querySelectorAll("article");
    expect(cards[0].id).toBe("trainer-john-silva");
    expect(cards[1].id).toBe("trainer-jane-doe");
  });
});

describe("getInitials — AC3 grapheme-aware", () => {
  it("returns initials for latin name", () => {
    expect(getInitials("John Silva")).toBe("JS");
  });

  it("returns single char for single-word name", () => {
    expect(getInitials("John")).toBe("J");
  });

  it("handles Sinhala name — first grapheme cluster of each word", () => {
    // ජෝහ් starts with grapheme cluster 'ජෝ', සිල්වා starts with 'සි'
    // getInitials should return first grapheme of each word: ජ + ස
    const result = getInitials("ජෝහ් සිල්වා");
    // Verify via Intl.Segmenter that the result contains the first grapheme of "ජෝහ්"
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const firstGrapheme = [...segmenter.segment("ජෝහ්")][0].segment;
    expect(result).toContain(firstGrapheme);
  });

  it("returns empty string for empty name", () => {
    expect(getInitials("")).toBe("");
  });
});

describe("getInitials — EC2 Tamil name", () => {
  it("handles Tamil name — first grapheme cluster of each word", () => {
    // EC2: Sinhala or Tamil names do not break
    const result = getInitials("ரவி குமார்");
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const firstGrapheme = [...segmenter.segment("ரவி")][0].segment;
    expect(result).toContain(firstGrapheme);
    expect(result.length).toBeGreaterThan(0);
  });
});
