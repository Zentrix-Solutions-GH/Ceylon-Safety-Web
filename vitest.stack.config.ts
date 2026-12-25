import { defineConfig } from "vitest/config";
import path from "path";

// Tests that sign in against a running Supabase stack. The normal config leaves
// supabase/tests out; CI runs this one in the db-tests job.
export default defineConfig({
  test: { include: ["supabase/tests/{claims-hook,middleware-session}.test.ts"], environment: "node" },
  resolve: { alias: { "@": path.resolve(__dirname, ".") } },
});
