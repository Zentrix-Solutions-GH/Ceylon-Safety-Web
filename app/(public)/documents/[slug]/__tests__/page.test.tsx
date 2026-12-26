// L-008: standalone document page — direct visits, shared links, sitemap, home and article cards.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React, { StrictMode } from "react";
import type { PublicDocument } from "@/types/document";

vi.mock("@/lib/config.public", () => ({
  publicConfig: { mediaCdnUrl: "https://cdn.test", appUrl: "https://ceylonsafety.com" },
}));

const m = vi.hoisted(() => ({ get: vi.fn(), addToCart: vi.fn(), push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/documents/public", () => ({ getPublicDocument: m.get }));
vi.mock("@/app/actions/cart", () => ({ addToCart: m.addToCart }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  permanentRedirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  useRouter: () => ({ push: m.push, replace: m.replace, refresh: m.refresh }),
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
    await waitFor(() => expect(m.push).toHaveBeenCalledWith(`/sign-in?next=${encodeURIComponent("/documents/fire-checklist?add=doc-1&lang=en")}`));
  });

  describe("back from sign-in with ?add=", () => {
    afterEach(() => {
      window.history.replaceState(null, "", "/");
      sessionStorage.clear();
      vi.restoreAllMocks();
    });
    const arrive = async (query: string) => {
      // What this tab remembers from the button press, before sign-in.
      const asked = new URLSearchParams(query);
      sessionStorage.setItem("cs_add_after_sign_in", `${asked.get("add")}:${asked.get("lang")}`);
      return open(query);
    };
    const open = async (query: string) => {
      window.history.replaceState(null, "", `/documents/fire-checklist?${query}`);
      return render(<StrictMode>{await DocumentPage(props())}</StrictMode>);
    };

    it("adds the chosen language once, cleans the address and says so", async () => {
      m.addToCart.mockResolvedValue({ ok: true });
      await arrive("add=doc-1&lang=si&ref=mail");
      expect(await screen.findByText("Added to cart")).toBeInTheDocument();
      expect(m.addToCart).toHaveBeenCalledTimes(1);
      expect(m.addToCart).toHaveBeenCalledWith("doc-1", "si");
      expect(m.replace).toHaveBeenCalledTimes(1);
      expect(m.replace).toHaveBeenCalledWith("/documents/fire-checklist?ref=mail", { scroll: false });
    });

    it("says when it is already in the cart", async () => {
      m.addToCart.mockResolvedValue({ ok: false, code: "already_in_cart" });
      await arrive("add=doc-1&lang=en");
      expect(await screen.findByRole("status")).toHaveTextContent(/already/i);
    });

    it("does not send someone who is still signed out round in a circle", async () => {
      m.addToCart.mockResolvedValue({ ok: false, code: "not_signed_in" });
      await arrive("add=doc-1&lang=en");
      await waitFor(() => expect(screen.getByRole("button", { name: /add to cart/i })).toBeEnabled());
      expect(m.addToCart).toHaveBeenCalledTimes(1);
      expect(m.push).not.toHaveBeenCalled();
    });

    it.each([
      ["another document", "add=doc-2&lang=en"],
      ["a language it is not sold in", "add=doc-1&lang=ta"],
      ["no language", "add=doc-1"],
    ])("adds nothing for %s, but still cleans the address", async (_n, query) => {
      await arrive(query);
      await waitFor(() => expect(m.replace).toHaveBeenCalledWith("/documents/fire-checklist", { scroll: false }));
      expect(m.addToCart).not.toHaveBeenCalled();
    });

    it("adds nothing from a link someone else made, but selects its language", async () => {
      await open("add=doc-1&lang=si");
      await waitFor(() => expect(m.replace).toHaveBeenCalledWith("/documents/fire-checklist", { scroll: false }));
      expect(m.addToCart).not.toHaveBeenCalled();
      const user = userEvent.setup();
      m.addToCart.mockResolvedValue({ ok: true });
      await user.click(screen.getByRole("button", { name: /add to cart/i }));
      expect(m.addToCart).toHaveBeenCalledWith("doc-1", "si");
    });

    it("adds once per button press: opening the same address again adds nothing", async () => {
      m.addToCart.mockResolvedValue({ ok: true });
      const { unmount } = await arrive("add=doc-1&lang=si");
      await waitFor(() => expect(m.addToCart).toHaveBeenCalledTimes(1));
      unmount();
      await open("add=doc-1&lang=si");
      await waitFor(() => expect(m.replace).toHaveBeenCalledTimes(2));
      expect(m.addToCart).toHaveBeenCalledTimes(1);
    });

    it.each([/add to cart/i, /buy now/i])("works from the button press (%s) to the return", async (button) => {
      const user = userEvent.setup();
      m.addToCart.mockResolvedValueOnce({ ok: false, code: "not_signed_in" });
      const { unmount } = await open("");
      await user.click(screen.getByRole("button", { name: /sinhala/i }));
      await user.click(screen.getByRole("button", { name: button }));
      await waitFor(() => expect(m.push).toHaveBeenCalled());
      unmount();
      const next = new URL(m.push.mock.calls[0]![0], "https://x").searchParams.get("next")!;
      m.addToCart.mockClear().mockResolvedValue({ ok: true });
      await open(next.split("?")[1]!);
      expect(await screen.findByText("Added to cart")).toBeInTheDocument();
      expect(m.addToCart).toHaveBeenCalledWith("doc-1", "si");
    });

    it("still goes to sign-in when the browser blocks storage", async () => {
      const blocked = vi.spyOn(Object.getPrototypeOf(sessionStorage) as Storage, "setItem").mockImplementation(() => { throw new Error("blocked"); });
      const user = userEvent.setup();
      m.addToCart.mockResolvedValue({ ok: false, code: "not_signed_in" });
      await open("");
      await user.click(screen.getByRole("button", { name: /add to cart/i }));
      await waitFor(() => expect(m.push).toHaveBeenCalled());
      expect(blocked).toHaveBeenCalled();
    });

    it("adds nothing, without an error, when storage cannot be read on return", async () => {
      const blocked = vi.spyOn(Object.getPrototypeOf(sessionStorage) as Storage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
      await arrive("add=doc-1&lang=si");
      await waitFor(() => expect(m.replace).toHaveBeenCalled());
      expect(blocked).toHaveBeenCalled();
      expect(m.addToCart).not.toHaveBeenCalled();
    });

    it.each(["doc-1:en", "doc-2:si"])("adds nothing when the button press was for something else (%s)", async (pressed) => {
      sessionStorage.setItem("cs_add_after_sign_in", pressed);
      await open("add=doc-1&lang=si");
      await waitFor(() => expect(m.replace).toHaveBeenCalled());
      expect(m.addToCart).not.toHaveBeenCalled();
    });

    it("does nothing on a normal visit", async () => {
      await arrive("ref=mail");
      expect(m.addToCart).not.toHaveBeenCalled();
      expect(m.replace).not.toHaveBeenCalled();
    });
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

  it("is built on first visit and then cached", () => {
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
