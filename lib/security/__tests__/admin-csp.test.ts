// @vitest-environment node
// L-011 B10d — admin pages upload straight to R2; nowhere else may connect to it.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const R2_ENV = {
  R2_ACCOUNT_ID: "acct123",
  R2_BUCKET_PUBLIC: "pub-bucket",
  R2_BUCKET_PRIVATE: "priv-bucket",
};
const PUBLIC_HOST = "https://pub-bucket.acct123.r2.cloudflarestorage.com";
const PRIVATE_HOST = "https://priv-bucket.acct123.r2.cloudflarestorage.com";

const connectSrc = (csp: string) => (csp.match(/connect-src([^;]*)/)?.[1] ?? "").trim().split(/\s+/);

function stubBase(r2: Record<string, string>, mode = "enforce") {
  vi.stubEnv("CSP_MODE", mode);
  for (const name of Object.keys(R2_ENV)) vi.stubEnv(name, "");
  for (const [name, value] of Object.entries(r2)) vi.stubEnv(name, value);
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe("admin CSP — L-011 B10d", () => {
  it.each(["/admin", "/admin/videos/new"])("%s may connect to both R2 buckets", async (path) => {
    stubBase(R2_ENV);
    const { buildPrivateCsp } = await import("../headers");
    expect(connectSrc(buildPrivateCsp(path))).toEqual(expect.arrayContaining([PUBLIC_HOST, PRIVATE_HOST]));
  });

  it.each(["/profile", "/checkout", "/sign-in", "/administrator"])("%s may not", async (path) => {
    stubBase(R2_ENV);
    const { buildPrivateCsp } = await import("../headers");
    expect(buildPrivateCsp(path)).not.toContain("r2.cloudflarestorage.com");
  });

  it("public pages may not", async () => {
    stubBase(R2_ENV);
    const { buildPublicCsp } = await import("../headers");
    expect(buildPublicCsp()).not.toContain("r2.cloudflarestorage.com");
  });

  it("report-only builds without the R2 variables and adds no broken host", async () => {
    stubBase({}, "report-only");
    const { buildPrivateCsp } = await import("../headers");
    expect(buildPrivateCsp("/admin")).not.toContain("r2.cloudflarestorage.com");
  });
});

describe("admin CSP — L-011 B10d: malformed values", () => {
  it.each(["x; script-src *", "x https://evil.test", "x/evil"])("drops %j", async (bad) => {
    stubBase({ ...R2_ENV, R2_BUCKET_PUBLIC: bad }, "report-only");
    const { buildPrivateCsp } = await import("../headers");
    const csp = buildPrivateCsp("/admin");
    expect(csp).not.toContain("evil");
    expect(csp).not.toContain("script-src *");
    expect(connectSrc(csp)).toContain(PRIVATE_HOST);
  });

  it("adds no host when the account id is malformed", async () => {
    stubBase({ ...R2_ENV, R2_ACCOUNT_ID: "a; default-src *" }, "report-only");
    const { buildPrivateCsp } = await import("../headers");
    expect(buildPrivateCsp("/admin")).not.toContain("r2.cloudflarestorage.com");
  });
});

describe("admin CSP — L-011: R2 variables are required in enforce mode", () => {
  const names = Object.keys(R2_ENV);

  it.each(names)("throws and names %s when it is missing", async (name) => {
    stubBase({ ...R2_ENV, [name]: "" });
    const { buildPrivateCsp } = await import("../headers");
    expect(() => buildPrivateCsp("/admin")).toThrow(`[headers] Missing required env var: ${name}`);
  });

  it.each(names)("throws for a malformed %s without showing the value", async (name) => {
    stubBase({ ...R2_ENV, [name]: "secretvalue; script-src *" });
    const { buildPrivateCsp } = await import("../headers");
    let message = "";
    try {
      buildPrivateCsp("/admin");
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain(name);
    expect(message).not.toContain("secretvalue");
  });

  it.each(["/profile", "/checkout", "/sign-in", "/api", "/administrator"])(
    "%s does not need the R2 variables",
    async (path) => {
      stubBase({});
      const { buildPrivateCsp, buildPublicCsp } = await import("../headers");
      expect(() => buildPrivateCsp(path)).not.toThrow();
      expect(() => buildPublicCsp()).not.toThrow();
    }
  );

  it("report-only next.config still builds without them", async () => {
    stubBase({}, "report-only");
    const { default: config } = await import("../../../next.config");
    await expect(config.headers!()).resolves.toBeDefined();
  });
});

describe("next.config headers — L-011 B10d", () => {
  it("lists /admin after the private entry so the admin CSP wins", async () => {
    stubBase(R2_ENV);
    const { default: config } = await import("../../../next.config");
    const entries = await config.headers!();
    const sources = entries.map((e) => e.source);
    const privateIndex = sources.findIndex((s) => s.startsWith("/(sign-in"));
    expect(privateIndex).toBeGreaterThanOrEqual(0);

    for (const source of ["/admin", "/admin/:path*"]) {
      const index = sources.indexOf(source);
      expect(index).toBeGreaterThan(privateIndex);
      const csp = entries[index]!.headers.find((h) => h.key === "Content-Security-Policy")!;
      expect(connectSrc(csp.value)).toContain(PUBLIC_HOST);
    }
  });
});

describe("admin CSP — L-011: thumbnail preview", () => {
  const directive = (csp: string, name: string) =>
    csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

  it("allows blob: in img-src and nowhere else", async () => {
    stubBase(R2_ENV);
    const { buildPrivateCsp } = await import("../headers");
    const csp = buildPrivateCsp("/admin");
    expect(directive(csp, "img-src").split(" ")).toContain("blob:");
    expect(directive(csp, "script-src")).not.toContain("blob:");
    expect(csp.match(/blob:/g)).toHaveLength(1);
  });

  it.each(["/profile", "/sign-in", "/checkout", "/administrator"])("%s does not allow blob:", async (path) => {
    stubBase(R2_ENV);
    const { buildPrivateCsp } = await import("../headers");
    expect(buildPrivateCsp(path)).not.toContain("blob:");
  });

  it("public pages do not allow blob:", async () => {
    stubBase(R2_ENV);
    const { buildPublicCsp } = await import("../headers");
    expect(buildPublicCsp()).not.toContain("blob:");
  });
});
