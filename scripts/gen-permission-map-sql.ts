/**
 * L-006: generate the pgTAP test that enforces the auth-design §11 invariant —
 * "the permission map lives in one file and is mirrored by one database function,
 * so server code and database rules cannot disagree" (auth-design.md:189).
 *
 * The map lives in TypeScript; role_permissions lives in Postgres. Nothing
 * mechanically compared them, so they drifted for about a month (L-004:
 * orders.export was seeded for admin but missing from the map, and an Admin
 * silently lost a nav link they were entitled to).
 *
 * This emits supabase/tests/permission-map.generated.test.sql from PERMISSION_MAP.
 * pgTAP already runs on a clean database in the db-tests CI job and in
 * scripts/check.sh, so the generated file is enforced by machinery that is
 * already green. check.sh re-runs this generator and diffs the result, the same
 * freshness contract used for types/database.ts, so the SQL cannot fall behind
 * the map.
 *
 * Usage: npx tsx scripts/gen-permission-map-sql.ts [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { PERMISSION_MAP, SERVER_ONLY_PERMISSIONS } from "../lib/auth/permissions";
import type { UserRole } from "../types/auth";

const OUT = "supabase/tests/permission-map.generated.test.sql";

/** Roles that hold role_permissions rows. super_admin passes everything without rows. */
const MAPPED_ROLES = Object.keys(PERMISSION_MAP).sort();

/**
 * Every role the application knows about. `satisfies` makes tsc fail if UserRole
 * gains a member and this list is not updated, so a new role cannot quietly skip
 * the per-role assertions below. A role here but absent from PERMISSION_MAP must
 * hold no rows at all, and gets its own named assertion rather than relying on
 * the catch-all — super_admin is the live case: it short-circuits every check in
 * hasPermission, so seeding it rows would be meaningless at best and misleading
 * at worst.
 */
const ALL_ROLES = ["super_admin", "admin", "editor"] as const satisfies readonly UserRole[];

const UNMAPPED_ROLES = ALL_ROLES.filter((r) => !MAPPED_ROLES.includes(r)).sort();

function sqlStr(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

function expectedFor(role: string): string[] {
  const actions = (PERMISSION_MAP[role] ?? []).filter(
    (p) => !SERVER_ONLY_PERMISSIONS.includes(p)
  );
  return [...actions].sort();
}

function build(): string {
  const lines: string[] = [];
  const planCount = MAPPED_ROLES.length + UNMAPPED_ROLES.length + 1;

  lines.push("-- GENERATED FILE — DO NOT EDIT BY HAND.");
  lines.push("-- Source: lib/auth/permissions.ts via scripts/gen-permission-map-sql.ts");
  lines.push("-- Regenerate: npx tsx scripts/gen-permission-map-sql.ts");
  lines.push("--");
  lines.push("-- L-006: enforces the auth-design §11 invariant that the TypeScript permission");
  lines.push("-- map and the seeded role_permissions rows cannot disagree. Both directions are");
  lines.push("-- checked: a row seeded but unmapped (the L-004 defect, which silently removed a");
  lines.push("-- nav link from Admins) and a mapped permission never seeded (which would let");
  lines.push("-- server code believe in a permission the database will refuse).");
  lines.push("--");
  lines.push("-- Server-only permissions are deliberately NOT compared. They are granted in");
  lines.push("-- server code only and are never seeded as role_permissions rows, so including");
  lines.push("-- them would make every set_eq below fail. Current list, from");
  lines.push("-- SERVER_ONLY_PERMISSIONS in lib/auth/permissions.ts:");
  for (const p of [...SERVER_ONLY_PERMISSIONS].sort()) {
    lines.push(`--   ${p}`);
  }
  lines.push("");
  lines.push("BEGIN;");
  lines.push(`SELECT plan(${planCount});`);
  lines.push("");

  for (const role of MAPPED_ROLES) {
    const expected = expectedFor(role);
    // The first literal carries an explicit ::text cast so Postgres does not
    // leave the VALUES column as "unknown", which pgTAP cannot compare.
    const values = expected
      .map((a, i) => `    (${sqlStr(a)}${i === 0 ? "::text" : ""})`)
      .join(",\n");
    lines.push(`-- ${role}: ${expected.length} permission(s) from PERMISSION_MAP.${role}`);
    lines.push("SELECT set_eq(");
    lines.push(
      `  $$ SELECT action FROM public.role_permissions WHERE role = ${sqlStr(role)} $$,`
    );
    lines.push("  $$ VALUES");
    lines.push(values);
    lines.push("  $$,");
    lines.push(
      `  ${sqlStr(`${role}: role_permissions rows match PERMISSION_MAP.${role} exactly (auth-design §11)`)}`
    );
    lines.push(");");
    lines.push("");
  }

  for (const role of UNMAPPED_ROLES) {
    lines.push(`-- ${role} is a known role with no PERMISSION_MAP entry: it must hold no rows.`);
    lines.push("SELECT is_empty(");
    lines.push(
      `  $$ SELECT action FROM public.role_permissions WHERE role = ${sqlStr(role)} $$,`
    );
    lines.push(
      `  ${sqlStr(`${role} holds no role_permissions rows (it short-circuits every permission check)`)}`
    );
    lines.push(");");
    lines.push("");
  }

  const mappedList = MAPPED_ROLES.map((r) => sqlStr(r)).join(", ");
  lines.push("-- Catch-all: no role outside the map may hold rows, including a role this");
  lines.push("-- generator has never heard of. Deny-by-default — a role that gains rows");
  lines.push("-- without a map entry would pass the database and fail server code.");
  lines.push("SELECT is_empty(");
  lines.push(
    `  $$ SELECT DISTINCT role FROM public.role_permissions WHERE role NOT IN (${mappedList}) $$,`
  );
  lines.push(
    `  ${sqlStr("no role_permissions rows for a role absent from PERMISSION_MAP")}`
  );
  lines.push(");");
  lines.push("");
  lines.push("SELECT * FROM finish();");
  lines.push("ROLLBACK;");
  lines.push("");

  return lines.join("\n");
}

const generated = build();

if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(OUT, "utf8");
  } catch {
    console.error(`${OUT} is missing — run: npx tsx scripts/gen-permission-map-sql.ts`);
    process.exit(1);
  }
  if (current !== generated) {
    console.error(
      `${OUT} is stale — lib/auth/permissions.ts changed.\n` +
        "Regenerate it with: npx tsx scripts/gen-permission-map-sql.ts"
    );
    process.exit(1);
  }
  console.log(`${OUT} is up to date`);
} else {
  writeFileSync(OUT, generated, "utf8");
  console.log(`wrote ${OUT}`);
}
