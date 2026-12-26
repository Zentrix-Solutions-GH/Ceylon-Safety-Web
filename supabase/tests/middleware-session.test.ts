// @vitest-environment node
// L-022: the real middleware, given the cookies of a real sign-in, must see the
// role. Every other middleware test uses a mocked Supabase client.
// Runs with claims-hook.test.ts (see that file for how to run it).
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ratelimit", () => ({ checkRateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/ratelimit/client-ip", () => ({ getClientIp: () => "127.0.0.1" }));

import middleware from "../../middleware";

const URL_ = process.env.SUPABASE_URL ?? "";
const ANON_KEY = process.env.SUPABASE_ANON_KEY ?? "";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

describe.skipIf(!URL_ || !ANON_KEY || !SERVICE_KEY)(
  "middleware with a real session",
  { timeout: 20000 },
  () => {
    const email = `middleware-session-${randomUUID()}@ceylonsafety-test.invalid`;
    const password = `${randomUUID()}Aa1!`;
    let userId = "";
    const admin = () =>
      createClient(URL_, SERVICE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

    beforeAll(async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", URL_);
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", ANON_KEY);
      const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
      expect(error).toBeNull();
      userId = data.user!.id;
    });

    afterAll(async () => {
      vi.unstubAllEnvs();
      if (userId) await admin().auth.admin.deleteUser(userId);
    });

    async function openAsSignedIn(path: string) {
      const jar = new Map<string, string>();
      const client = createServerClient(URL_, ANON_KEY, {
        cookies: {
          getAll: () => [...jar].map(([name, value]) => ({ name, value })),
          setAll: (list) => list.forEach(({ name, value }) => jar.set(name, value)),
        },
      });
      const { error } = await client.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken: "1x00000000000000000000AA" },
      });
      expect(error).toBeNull();
      const cookie = [...jar].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("; ");
      return middleware(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } }));
    }

    it("gives a customer 404 on the admin panel", async () => {
      expect((await openAsSignedIn("/admin/articles")).status).toBe(404);
    });

    it("lets an editor through to the authenticator step and saves the page", async () => {
      const { error } = await admin().from("user_roles").insert({ user_id: userId, role: "editor" });
      expect(error).toBeNull();

      const res = await openAsSignedIn("/admin/articles");
      expect(res.headers.get("location")).toBe("http://localhost:3000/admin/security");
      expect(res.cookies.get("next")?.value).toBe("/admin/articles");
    });
  }
);
