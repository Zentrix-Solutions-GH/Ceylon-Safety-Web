// L-008: at most 2 price drops over 50% per person per UTC day, counted in the shared store.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ config: vi.fn(), exec: vi.fn(), incr: vi.fn() }));
vi.mock("@/lib/config.upstash", () => ({ upstashConfig: m.config }));
vi.mock("@upstash/redis", () => ({
  Redis: class {
    pipeline() { return { incr: m.incr, expire: vi.fn(), del: vi.fn(), exec: m.exec }; }
  },
}));

async function load(config: unknown) {
  vi.resetModules();
  m.config.mockReturnValue(config);
  return (await import("@/lib/ratelimit")).checkPriceDropLimit;
}

describe("checkPriceDropLimit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T23:00:00Z") });
  });
  afterEach(() => vi.useRealTimers());

  it("allows two drops and refuses the third", async () => {
    const check = await load(null);
    expect((await check("a")).ok).toBe(true);
    expect((await check("a")).ok).toBe(true);
    expect((await check("a")).ok).toBe(false);
  });

  it("counts each person separately", async () => {
    const check = await load(null);
    await check("a"); await check("a");
    expect((await check("b")).ok).toBe(true);
  });

  it("starts again on the next UTC day", async () => {
    const check = await load(null);
    await check("a"); await check("a");
    vi.setSystemTime(new Date("2026-12-27T00:01:00Z"));
    expect((await check("a")).ok).toBe(true);
  });

  it("uses the shared store when it is configured, so servers and restarts share one count", async () => {
    const check = await load({ url: "https://u.test", token: "t", hashSecret: "s" });
    m.exec.mockResolvedValue([3]);
    expect((await check("a")).ok).toBe(false);
    expect(m.incr).toHaveBeenCalledTimes(1);
  });

  it("refuses when the shared store is down", async () => {
    const check = await load({ url: "https://u.test", token: "t", hashSecret: "s" });
    m.exec.mockRejectedValue(new Error("down"));
    expect((await check("a")).ok).toBe(false);
  });
});
