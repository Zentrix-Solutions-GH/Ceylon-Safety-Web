// L-008: standalone document page — direct visits, shared links, sitemap, home and article cards.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import type { PublicDocument } from "@/types/document";

vi.mock("@/lib/config.public", () => ({
  publicConfig: { mediaCdnUrl: "https://cdn.test", appUrl: "https://ceylonsafety.com" },
}));

const m = vi.hoisted(() => ({ get: vi.fn(), addToCart: vi.fn(), push: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/documents/public", () => ({ getPublicDocument: m.get }));
vi.mock("@/app/actions/cart", () => ({ addToCart: m.addToCart }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  useRouter: () => ({ push: m.push, refresh: m.refresh }),
}));
vi.mock("next/image", () => ({
  default: ({ src, alt }: { src: string; alt: string }) => React.createElement("img", { src, alt }),
}));

import DocumentPage, { generateMetadata, generateStaticParams } from "../page";

const DOC: PublicDocument = {
  id: "doc-1", slug: "fire-checklist", title: "Fire Checklist", coverImageKey: null, priceCents: 150000,
  pageCount: 12, downloadCount: 0, docKind: "checklist", categoryId: "c1", categoryName: "Fire Safety",
  languages: ["en", "si"], unavailable: false, description: "Check every exit.",
  previewAvailability: { en: 1, si: 1, ta: 0 },
};
const props = (slug = "fire-checklist") => ({ params: Promise.resolve({ slug }) });
const show = async () => render(await DocumentPage(props()));

describe("/documents/[slug]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.get.mockResolvedValue({ ok: true, document: DOC });
  });

  it("shows the title as the page heading, with price, category and description", async () => {
    await show();
    expect(screen.getByRole("heading", { level: 1, name: "Fire Checklist" })).toBeInTheDocument();
    expect(screen.getByText(/1,500/)).toBeInTheDocument();
    expect(screen.getByText("Fire Safety")).toBeInTheDocument();
    expect(screen.getByText("Check every exit.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to documents" })).toHaveAttribute("href", "/documents");
  });

  it("adds the chosen language to the cart", async () => {
    const user = userEvent.setup();
    m.addToCart.mockResolvedValue({ ok: true });
    await show();
    await user.click(screen.getByRole("button", { name: /sinhala/i }));
    await user.click(screen.getByRole("button", { name: /add to cart/i }));
    expect(m.addToCart).toHaveBeenCalledWith("doc-1", "si");
    expect(await screen.findByText("Added to cart")).toBeInTheDocument();
  });

  it("sends a signed-out buyer to sign-in and back to this page", async () => {
    const user = userEvent.setup();
    m.addToCart.mockResolvedValue({ ok: false, code: "not_signed_in" });
    await show();
    await user.click(screen.getByRole("button", { name: /buy now/i }));
    await waitFor(() => expect(m.push).toHaveBeenCalledWith("/sign-in?next=%2Fdocuments%2Ffire-checklist"));
  });

  it("cannot be bought when it is unavailable", async () => {
    m.get.mockResolvedValue({ ok: true, document: { ...DOC, languages: [], unavailable: true } });
    await show();
    expect(screen.getByRole("button", { name: "Unavailable" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /buy now/i })).toBeDisabled();
  });

  it("a hidden, deleted or unknown document is not found", async () => {
    m.get.mockResolvedValue({ ok: false, code: "not_found" });
    await expect(DocumentPage(props())).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("an invalid address is not found without a database read", async () => {
    await expect(DocumentPage(props("../etc%00"))).rejects.toThrow("NEXT_NOT_FOUND");
    expect(m.get).not.toHaveBeenCalled();
  });

  it("an old address redirects to the current one", async () => {
    m.get.mockResolvedValue({ ok: false, code: "redirect", newSlug: "new-name" });
    await expect(DocumentPage(props())).rejects.toThrow("NEXT_REDIRECT:/documents/new-name");
  });

  it("a database error is an error, not a 404 that search engines would act on", async () => {
    m.get.mockResolvedValue({ ok: false, code: "unknown", reason: "secret db text" });
    await expect(DocumentPage(props())).rejects.toThrow("document_load_failed");
  });

  it("has its own title, description and canonical address", async () => {
    await expect(generateMetadata(props())).resolves.toMatchObject({
      title: "Fire Checklist | CeylonSafety",
      description: "Check every exit.",
      alternates: { canonical: "https://ceylonsafety.com/documents/fire-checklist" },
    });
  });

  it("shares its cover image, or the site image when it has none", async () => {
    expect((await generateMetadata(props())).openGraph).toBeUndefined(); // inherited from the root layout
    m.get.mockResolvedValue({ ok: true, document: { ...DOC, coverImageKey: "covers/a.png" } });
    expect((await generateMetadata(props())).openGraph).toMatchObject({
      title: "Fire Checklist | CeylonSafety",
      images: [{ url: "https://cdn.test/covers/a.png" }],
    });
  });

  it("is built on first visit and cached, so missing pages answer 404 and not 200", () => {
    expect(generateStaticParams()).toEqual([]);
  });

  it("writes the download count the same way on the server and in every browser", async () => {
    const local = vi.spyOn(Number.prototype, "toLocaleString");
    m.get.mockResolvedValue({ ok: true, document: { ...DOC, downloadCount: 1234 } });
    await show();
    expect(screen.getByText(/1,234/)).toBeInTheDocument();
    for (const [locale] of local.mock.calls) expect(locale).toBe("en-LK");
    local.mockRestore();
  });

  it("uses the general title when there is no document", async () => {
    m.get.mockResolvedValue({ ok: false, code: "not_found" });
    await expect(generateMetadata(props())).resolves.toEqual({ title: "Safety Documents | CeylonSafety" });
  });
});
