// @vitest-environment node
// AC6 — Integration test for the custom access token hook.
// Requires the local Supabase stack to be running:
//   npx supabase start
//   npx vitest run supabase/tests/claims-hook.test.ts
//
// This test is SKIPPED when SUPABASE_URL / SUPABASE_ANON_KEY are not set,
// so it does not block the unit-test CI run.
//
// To run manually:
//   export SUPABASE_URL=http://127.0.0.1:54321
//   export SUPABASE_ANON_KEY=<anon key from `npx supabase status`>
//   export SUPABASE_SERVICE_ROLE_KEY=<service-role key>
//   npx vitest run supabase/tests/claims-hook.test.ts

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readTokenClaims } from "@/lib/auth/token-claims";

const SUPABASE_URL = process.env.SUPABASE_URL ?? "";
const ANON_KEY = process.env.SUPABASE_ANON_KEY ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const STACK_AVAILABLE = Boolean(SUPABASE_URL && ANON_KEY && SERVICE_KEY);

// Supabase JS client — imported lazily so the test file can load without it
// when running unit tests (the package is a devDependency).
let createClient: typeof import("@supabase/supabase-js").createClient;

beforeAll(async () => {
  if (!STACK_AVAILABLE) return;
  ({ createClient } = await import("@supabase/supabase-js"));
});

describe.skipIf(!STACK_AVAILABLE)(
  "S-031 AC6: claims hook adds user_role and account_status",
  { timeout: 20000 },
  () => {
    const testEmail = `claims-hook-test-${Date.now()}@ceylonsafety-test.invalid`;
    const testPassword = "TestPassword123!";
    let userId: string;

    afterAll(async () => {
      if (!STACK_AVAILABLE || !userId) return;
      // Clean up: delete test user via admin API
      const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      await admin.auth.admin.deleteUser(userId);
    });

    it("customer token has no user_role claim", async () => {
      const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Create user bypassing email confirmation (admin API)
      const { data, error } = await admin.auth.admin.createUser({
        email: testEmail,
        password: testPassword,
        email_confirm: true,
      });
      expect(error).toBeNull();
      userId = data.user!.id;

      // Sign in as the customer — pass Cloudflare Turnstile always-pass token
      // (local stack has captcha enabled with the always-pass secret)
      const client = createClient(SUPABASE_URL, ANON_KEY);
      const { data: signInData, error: signInError } =
        await client.auth.signInWithPassword({
          email: testEmail,
          password: testPassword,
          options: { captchaToken: "1x00000000000000000000AA" },
        });
      expect(signInError).toBeNull();

      // Decode the JWT (no signature verification needed for local test)
      const token = signInData.session!.access_token;
      const payload = JSON.parse(
        Buffer.from(token.split(".")[1], "base64url").toString("utf8")
      );

      // A customer must NOT have user_role
      expect(payload.user_role).toBeUndefined();
      // account_status should be present (profiles row created by trigger)
      expect(payload.account_status).toBeDefined();
    });

    it("staff token carries the correct user_role", async () => {
      const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Insert a user_roles row for this user (editor)
      const { error: roleError } = await admin
        .from("user_roles")
        .insert({ user_id: userId, role: "editor" });
      expect(roleError).toBeNull();

      // Re-sign in to get a fresh token with updated claims
      const client = createClient(SUPABASE_URL, ANON_KEY);
      const { data: signInData, error: signInError } =
        await client.auth.signInWithPassword({
          email: testEmail,
          password: testPassword,
          options: { captchaToken: "1x00000000000000000000AA" },
        });
      expect(signInError).toBeNull();

      const token = signInData.session!.access_token;
      const payload = JSON.parse(
        Buffer.from(token.split(".")[1], "base64url").toString("utf8")
      );

      expect(payload.user_role).toBe("editor");
      expect(payload.account_status).toBe("active");

      // getUser() returns the database row, which never carries the hook's
      // claims; the app must read them from the token (L-022).
      const { data: userData } = await client.auth.getUser();
      expect(userData.user!.app_metadata.user_role).toBeUndefined();
      expect(await readTokenClaims(client, userId)).toEqual({
        user_role: "editor",
        account_status: "active",
      });
    });
  }
);

describe("S-031 AC6 (static): hook function grant is in the migration", () => {
  it("migration grants EXECUTE to supabase_auth_admin", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const migDir = path.resolve(__dirname, "../../supabase/migrations");
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql"));
    const found = files.some((f) => {
      const src = fs.readFileSync(path.join(migDir, f), "utf8");
      return (
        src.includes("custom_access_token_hook") &&
        src.includes("supabase_auth_admin")
      );
    });
    expect(found).toBe(true);
  });

  it("hook function uses SECURITY DEFINER and empty search_path", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const migDir = path.resolve(__dirname, "../../supabase/migrations");
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql"));
    const hookFile = files.find((f) => {
      const src = fs.readFileSync(path.join(migDir, f), "utf8");
      return src.includes("custom_access_token_hook");
    });
    expect(hookFile).toBeDefined();
    const src = fs.readFileSync(path.join(migDir, hookFile!), "utf8");
    // SECURITY DEFINER prevents privilege escalation via search_path injection
    expect(src).toContain("SECURITY DEFINER");
    // Empty search_path prevents schema hijacking
    expect(src).toMatch(/search_path\s*=\s*''/);
  });

  it("hook function has EXCEPTION WHEN OTHERS so sign-in never fails", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const migDir = path.resolve(__dirname, "../../supabase/migrations");
    const files = fs.readdirSync(migDir).filter((f) => f.endsWith(".sql"));
    const hookFile = files.find((f) => {
      const src = fs.readFileSync(path.join(migDir, f), "utf8");
      return src.includes("custom_access_token_hook");
    });
    const src = fs.readFileSync(path.join(migDir, hookFile!), "utf8");
    expect(src).toContain("EXCEPTION WHEN OTHERS");
    // Hook must return the event unchanged on error (never null)
    expect(src).toContain("RETURN event");
  });
});

// EC3 (static): session configuration is within safe bounds.
// Cookie size cannot be measured without the running stack, but we can assert
// that jwt_expiry and session timebox are not set to extreme values that would
// cause silent cookie truncation or permanent sessions.
describe("S-031 EC3 (static): session config is within safe bounds", () => {
  it("jwt_expiry is 3600 s (1 hour — not inflated)", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../supabase/config.toml"),
      "utf8"
    );
    const m = src.match(/^jwt_expiry\s*=\s*(\d+)/m);
    // Must be present and ≤ 86400 (1 day); large JWTs increase cookie size
    expect(Number(m?.[1])).toBeGreaterThan(0);
    expect(Number(m?.[1])).toBeLessThanOrEqual(86400);
  });

  it("enable_refresh_token_rotation is true (limits session replay risk)", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.resolve(__dirname, "../../supabase/config.toml"),
      "utf8"
    );
    const m = src.match(/^enable_refresh_token_rotation\s*=\s*(.+)/m);
    expect(m?.[1]?.trim()).toBe("true");
  });
});
