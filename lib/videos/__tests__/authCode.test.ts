import { describe, it, expect } from "vitest";
import { videoAuthCode } from "@/lib/videos/authCode";

describe("videoAuthCode — L-011 B6", () => {
  it.each([
    ["not_allowed", "not_allowed"],
    ["mfa_required", "mfa_required"],
    ["reauth_required", "reauth_required"],
    ["account_suspended", "account_suspended"],
    ["unknown", "unknown"],
  ] as const)("maps %s to %s", (input, expected) => {
    expect(videoAuthCode(input)).toBe(expected);
  });
});
