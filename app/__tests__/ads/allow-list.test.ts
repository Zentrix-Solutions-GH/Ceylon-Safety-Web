// @vitest-environment jsdom
// Tests AC3: isAdAllowed allow-list

import { describe, it, expect, beforeEach, afterEach } from "vitest";

// Set up a valid consent cookie before each test
function setConsentCookie(state: "accepted" | "rejected" | "none") {
  const nowS = Math.floor(Date.now() / 1000);
  if (state === "accepted") {
    document.cookie = `hs_consent=accepted; path=/`;
    document.cookie = `hs_consent_ts=${nowS}; path=/`;
  } else if (state === "rejected") {
    document.cookie = `hs_consent=rejected; path=/`;
    document.cookie = `hs_consent_ts=${nowS}; path=/`;
  }
  // "none" — leave cookies unset
}

function clearConsentCookies() {
  document.cookie = "hs_consent=; Max-Age=0; path=/";
  document.cookie = "hs_consent_ts=; Max-Age=0; path=/";
}

describe("isAdAllowed — allow-list (AC3)", () => {
  beforeEach(() => {
    clearConsentCookies();
  });

  afterEach(() => {
    clearConsentCookies();
  });

  describe("with accepted consent", () => {
    beforeEach(() => {
      setConsentCookie("accepted");
    });

    it("allows /", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/")).toBe(true);
    });

    it("allows /articles", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/articles")).toBe(true);
    });

    it("allows /articles/fire-safety", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/articles/fire-safety")).toBe(true);
    });

    it("allows /articles/fire-safety?ref=x (startsWith check)", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/articles/fire-safety?ref=x")).toBe(true);
    });

    it("blocks /documents", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/documents")).toBe(false);
    });

    it("blocks /courses", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/courses")).toBe(false);
    });

    it("blocks /contact-coach", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/contact-coach")).toBe(false);
    });

    it("blocks /checkout", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/checkout")).toBe(false);
    });

    it("blocks /admin", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/admin")).toBe(false);
    });

    it("blocks /cart", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/cart")).toBe(false);
    });
  });

  describe("with rejected consent", () => {
    beforeEach(() => {
      setConsentCookie("rejected");
    });

    it("blocks / when consent is rejected", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/")).toBe(false);
    });
  });

  describe("with no consent", () => {
    it("blocks / when no consent cookie", async () => {
      const { isAdAllowed } = await import("@/lib/consent");
      expect(isAdAllowed("/")).toBe(false);
    });
  });
});
