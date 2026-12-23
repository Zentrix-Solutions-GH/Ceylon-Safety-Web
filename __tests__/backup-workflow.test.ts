// @vitest-environment node
/**
 * S-115 — Nightly backup workflow (.github/workflows/backup.yml)
 *
 * Layer 1: structural checks on the parsed YAML (step order, env wiring, the
 *          absence of continue-on-error, install step text, and so on).
 * Layer 2: behavioural checks. The `run:` text of individual steps is extracted
 *          by step NAME and executed with bash in a temp directory. Everything
 *          external is a stub placed first on PATH:
 *            aws                     node script backed by a fake-bucket directory
 *            date, sha256sum         portable shims (macOS has no GNU date -d)
 *            age, curl               record or copy, with failure switches
 *            pg_dump, psql, pg_restore   in a separate dir, reached through PG_BIN
 *          jq is the real jq. Nothing here touches the network, apt, a real
 *          database or R2: those are covered only by the manual run book.
 *
 * STEP CONTRACT (step names are exact; the env names are what the run: reads):
 *   "Install age and PostgreSQL client"  text only: apt repo, postgresql-client-15, age
 *   "Assert PostgreSQL client 15"        PG_BIN
 *   "Compute dates and routing"          BACKUP_DATE (test-only override); writes date,
 *                                        is_weekly, is_monthly to $GITHUB_OUTPUT
 *   "Check connection string TLS"        SESSION_POOLER_URL
 *   "Check server version"               PG_BIN, SESSION_POOLER_URL
 *   "Dump database"                      PG_BIN, SESSION_POOLER_URL
 *   "Validate dump"                      PG_BIN
 *   "Encrypt dump"                       BACKUP_PUBLIC_KEY (must start with age1)
 *   "Check dump size"                    BACKUP_BUCKET, BACKUP_DATE, SKIP_SIZE_CHECK,
 *                                        MIN_BACKUP_BYTES; reads ./db.dump.age
 *   "Upload and verify"                  BACKUP_BUCKET, BACKUP_DATE, IS_WEEKLY, IS_MONTHLY
 *   "Download new slips"                 SLIPS_BUCKET, SLIPS_HOURS; writes ./slips-staging/
 *   "Upload slips"                       BACKUP_BUCKET, BACKUP_DATE; reads ./slips-staging/
 *   "Fail on rejected slips"             reads ./slips-rejected.txt (written by Download new
 *                                        slips, counts only); runs before Heartbeat
 *   "Prune old backups"  (S-116)         BACKUP_BUCKET, BACKUP_DATE, DAILY_DAYS="15",
 *                                        WEEKLY_DAYS="63", MONTHLY_DAYS="400" (quoted
 *                                        strings), backup key pair; lists daily/, weekly/,
 *                                        monthly/ only; deletes per key when
 *                                        key date <= BACKUP_DATE - N days, never the newest
 *                                        .dump.age date <= BACKUP_DATE; logs per tier the
 *                                        counts listed, deleted and skipped on one line,
 *                                        never key names; after "Fail on rejected slips",
 *                                        before "Heartbeat"
 *   "Heartbeat"                          HEALTHCHECKS_URL; last step, no if:
 *
 * aws CLI surface the stub supports (the workflow must stay inside it):
 *   aws s3 cp SRC DST          (s3://, local path, or "-"; s3->s3 allowed)
 *   aws s3api list-objects-v2 --bucket B --prefix P   (JSON; ignores --query and
 *                              --output; no matches prints "{}" or, with
 *                              FAKE_LIST_EMPTY, nothing at all)
 *   aws s3api head-object --bucket B --key K
 *   aws s3api delete-object --bucket B --key K    (missing key succeeds, as in S3;
 *                              the workflow itself no longer calls this singular
 *                              form — kept for stub completeness only)
 *   aws s3api delete-objects --bucket B --delete '{"Objects":[...],"Quiet":true}'
 *                              (batched; what the prune step actually calls)
 *
 * FAKE_* switches (all passed through the env argument of sb.run):
 *   FAKE_AWS_FAIL       comma list: list, read, upload (the daily object PUT only),
 *                       head (head-object only), delete (delete-object/delete-objects only),
 *                       slipread, slipwrite (slip copies, with the real
 *                       "download failed: s3://..." text), cpfail:<substring> (any cp
 *                       whose destination contains the substring)
 *   FAKE_LIST_EMPTY     list-objects-v2 prints nothing
 *   FAKE_LM_FORMAT      iso | offset | offset-frac (LastModified style)
 *   FAKE_EXTRA_KEYS     JSON array of extra keys added to the listing
 *   FAKE_PG_FAIL        pg_dump and psql fail with libpq-style text containing a fragment
 *   FAKE_PG_CLIENT_VERSION, FAKE_PG_SERVER_NUM, FAKE_PG_RESTORE_FAIL
 *   FAKE_AGE_FAIL, FAKE_AGE_EMPTY, FAKE_CURL_FAIL
 *   FAKE_HEAD_LENGTH    head-object reports this ContentLength instead of the real one
 *   FAKE_PG_LOG         set by the sandbox: pg_dump, psql and pg_restore append their argv
 *
 * The sandbox PATH is the stub dir plus a dir of symlinks to an allowlist of
 * real tools (TOOLS below). Any other command, such as a real curl, aws or
 * pg_dump, is "command not found" and fails the step.
 */
import { spawnSync } from "child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { createHash } from "crypto";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { parse } from "yaml";

// ─── workflow loading ────────────────────────────────────────────────────────

const WORKFLOW_PATH = join(process.cwd(), ".github/workflows/backup.yml");
const raw = readFileSync(WORKFLOW_PATH, "utf8").replace(/^\uFEFF/, "");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wf: any = parse(raw);

type Step = {
  name?: string;
  run?: string;
  uses?: string;
  if?: string;
  env?: Record<string, string>;
};
const job = wf?.jobs?.backup;
const steps: Step[] = job?.steps ?? [];

function stepByName(name: string): Step {
  const s = steps.find((x) => x.name === name);
  if (!s) throw new Error(`workflow has no step named "${name}"`);
  if (!s.run) throw new Error(`step "${name}" has no run:`);
  return s;
}

const stripComments = (s: string) =>
  s
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");

const runBodies = () => steps.filter((s) => s.run).map((s) => s.run as string);

// ─── LAYER 1: structural ─────────────────────────────────────────────────────

describe("backup.yml structure", () => {
  // AC1
  test('AC1: runs on cron "0 20 * * *"', () => {
    expect(wf?.on?.schedule?.[0]?.cron).toBe("0 20 * * *");
  });

  // AC1
  test("AC1: workflow_dispatch exists with skip_size_check and slips_hours inputs", () => {
    expect(wf?.on?.workflow_dispatch).toBeDefined();
    const inputs = wf.on.workflow_dispatch.inputs ?? {};
    expect(inputs).toHaveProperty("skip_size_check");
    expect(inputs).toHaveProperty("slips_hours");
  });

  // AC10
  test('AC10: job uses the protected "backup" environment', () => {
    expect(job?.environment).toBe("backup");
  });

  // AC10
  test("AC10: top-level permissions are contents: read only", () => {
    expect(wf?.permissions).toEqual({ contents: "read" });
  });

  // AC10
  test("AC10: concurrency group set and cancel-in-progress is false", () => {
    expect(wf?.concurrency?.group).toBeTruthy();
    expect(wf?.concurrency?.["cancel-in-progress"]).toBe(false);
  });

  // A hung job must not hold the runner for the GitHub default of 6 hours
  test("job timeout-minutes is a number no larger than 60", () => {
    expect(typeof job?.["timeout-minutes"]).toBe("number");
    expect(job["timeout-minutes"]).toBeLessThanOrEqual(60);
  });

  // pg tools wait forever on an unreachable host without a connect timeout
  test("both pg steps set PGCONNECT_TIMEOUT", () => {
    for (const n of ["Check server version", "Dump database"]) {
      const t = Number(stepByName(n).env?.PGCONNECT_TIMEOUT);
      expect(t, n).toBeGreaterThan(0);
      expect(t, n).toBeLessThanOrEqual(60);
    }
  });

  // AC10: a pull_request or push trigger would run the job with production secrets
  test("AC10: the only triggers are one cron schedule and workflow_dispatch", () => {
    expect(Object.keys(wf.on).sort()).toEqual([
      "schedule",
      "workflow_dispatch",
    ]);
    expect(wf.on.schedule).toHaveLength(1);
  });

  // The scripts use [[ ]] and pipefail; the harness hard-codes bash, so only this assertion sees sh
  test("job runs every step under bash", () => {
    expect(job.defaults?.run?.shell).toBe("bash");
  });

  // R2 rejects the awscli v2 default checksums; region auto is what R2 expects
  test("job env has the R2 checksum and region settings", () => {
    expect(job.env.AWS_REQUEST_CHECKSUM_CALCULATION).toBe("when_required");
    expect(job.env.AWS_RESPONSE_CHECKSUM_VALIDATION).toBe("when_required");
    expect(job.env.AWS_DEFAULT_REGION).toBe("auto");
  });

  // A true default would silently disable the size check on every manual dispatch
  test("dispatch input defaults: skip_size_check false, slips_hours 48", () => {
    const inputs = wf.on.workflow_dispatch.inputs;
    expect(inputs.skip_size_check.default).toBe(false);
    expect(String(inputs.slips_hours.default)).toBe("48");
  });

  // Order is behaviour: each relationship below breaks a real invariant
  test("the whole step sequence is exactly the intended order", () => {
    expect(steps.map((s) => s.name)).toEqual([
      "Install age and PostgreSQL client",
      "Assert PostgreSQL client 15",
      "Compute dates and routing",
      "Check connection string TLS",
      "Check server version",
      "Dump database",
      "Validate dump",
      "Encrypt dump",
      "Check dump size",
      "Upload and verify",
      "Download new slips",
      "Upload slips",
      "Fail on rejected slips",
      "Prune old backups",
      "Heartbeat",
    ]);
  });

  // AC8
  test("AC8: every step run body starts with set -euo pipefail", () => {
    expect(steps.length).toBeGreaterThan(0);
    for (const s of steps.filter((x) => x.run)) {
      const first = (s.run as string)
        .split("\n")
        .map((l) => l.trim())
        .find((l) => l !== "" && !l.startsWith("#"));
      expect(first, `step "${s.name}"`).toBe("set -euo pipefail");
    }
  });

  // AC2 / security
  test("AC2: no ${{ secrets.* }} appears inside any run: body", () => {
    expect(runBodies().length).toBeGreaterThan(0);
    for (const body of runBodies()) {
      expect(body).not.toMatch(/\$\{\{\s*secrets\./);
    }
  });

  // AC2 / security
  test("AC2: SESSION_POOLER_URL secret reaches a step only through env:", () => {
    const holders = steps.filter((s) =>
      Object.values(s.env ?? {}).some((v) =>
        /\$\{\{\s*secrets\.SESSION_POOLER_URL\s*\}\}/.test(String(v)),
      ),
    );
    expect(holders.length).toBeGreaterThan(0);
  });

  // security
  test("security: no set -x and no pg_dump verbose flag", () => {
    const text = stripComments(raw);
    expect(text).not.toMatch(/set\s+-\w*x/);
    expect(text).not.toMatch(/pg_dump[^\n]*\s(-v\b|--verbose)/);
  });

  // AC7
  test("AC7: last step is the heartbeat, uses $HEALTHCHECKS_URL, has no if:", () => {
    const last = steps[steps.length - 1];
    expect(last?.run).toMatch(/\$\{?HEALTHCHECKS_URL\}?/);
    expect(last).not.toHaveProperty("if");
  });

  // AC7
  test("AC7: no step other than the heartbeat mentions HEALTHCHECKS_URL in its run body", () => {
    const others = steps.slice(0, -1);
    for (const s of others) {
      expect(s.run ?? "").not.toMatch(/HEALTHCHECKS_URL/);
    }
  });

  // AC9
  test("AC9: every uses: (if any) is pinned to a 40-char commit SHA", () => {
    for (const s of steps.filter((x) => x.uses)) {
      expect(s.uses).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  // AC4
  test('AC4: age -r "$BACKUP_PUBLIC_KEY" produces db.dump.age', () => {
    const all = runBodies().join("\n");
    expect(all).toMatch(/age\s+-r\s+"\$BACKUP_PUBLIC_KEY"[^\n]*db\.dump\.age/);
  });

  // AC3
  test("AC3: pg_restore --list runs before the age step", () => {
    const iRestore = steps.findIndex((s) =>
      /pg_restore"?\s+--list/.test(s.run ?? ""),
    );
    const iAge = steps.findIndex((s) =>
      /age\s+-r\s+"\$BACKUP_PUBLIC_KEY"/.test(s.run ?? ""),
    );
    expect(iRestore).toBeGreaterThanOrEqual(0);
    expect(iAge).toBeGreaterThanOrEqual(0);
    if (iRestore === iAge) {
      const body = steps[iAge].run as string;
      expect(body.search(/pg_restore"?\s+--list/)).toBeLessThan(
        body.search(/age\s+-r\s+"\$BACKUP_PUBLIC_KEY"/),
      );
    } else {
      expect(iRestore).toBeLessThan(iAge);
    }
  });

  // AC2
  test("AC2: pg_dump -Fc is used and runs before pg_restore --list", () => {
    const iDump = steps.findIndex((s) => /pg_dump"?\s+-Fc/.test(s.run ?? ""));
    const iRestore = steps.findIndex((s) =>
      /pg_restore"?\s+--list/.test(s.run ?? ""),
    );
    expect(iDump).toBeGreaterThanOrEqual(0);
    expect(iDump).toBeLessThanOrEqual(iRestore);
  });

  // pg_wrapper picks the newest installed client, so PG15 must be called by explicit path
  test("PG_BIN is the explicit PG15 directory and every pg tool is called through it", () => {
    expect(job?.env?.PG_BIN).toBe("/usr/lib/postgresql/15/bin");
    for (const body of runBodies()) {
      for (const line of body.split("\n")) {
        const l = line.trim();
        if (l.startsWith("#") || /echo|PostgreSQL\)/.test(l)) continue;
        if (/\b(pg_dump|pg_restore|psql)\b/.test(l)) {
          expect(l, `bare pg tool: ${l}`).toMatch(
            /"\$PG_BIN\/(pg_dump|pg_restore|psql)"/,
          );
        }
      }
    }
  });

  // The client check and the server check must run before the dump starts
  test("client-15 assertion and server version check precede the dump", () => {
    const idx = (n: string) => steps.findIndex((x) => x.name === n);
    expect(idx("Assert PostgreSQL client 15")).toBeGreaterThanOrEqual(0);
    expect(idx("Check server version")).toBeGreaterThanOrEqual(0);
    expect(idx("Assert PostgreSQL client 15")).toBeLessThan(
      idx("Dump database"),
    );
    expect(idx("Check server version")).toBeLessThan(idx("Dump database"));
  });

  // libpq error text can echo connection-string fragments, so stderr goes to a file nobody prints
  test("pg stderr goes to a file that is never printed", () => {
    expect(stepByName("Dump database").run).toMatch(/2>pg_dump\.err/);
    expect(stepByName("Check server version").run).toMatch(/2>pg_version\.err/);
    expect(stripComments(raw)).not.toMatch(
      /\b(cat|tail|head|less|more|grep)\b[^\n]*\.err\b/,
    );
  });

  // aws prints the object key when a copy fails, so the slips steps must drop its stderr
  test("slips steps drop aws stderr", () => {
    expect(stepByName("Download new slips").run).toMatch(
      /aws s3 cp[^\n]*2>\/dev\/null/,
    );
    expect(stepByName("Upload slips").run).toMatch(
      /aws s3 cp[^\n]*2>\/dev\/null/,
    );
  });

  // On the cron path inputs.* are empty, so the default of 48 must live in the expression
  test("slips_hours default of 48 lives in the workflow expression", () => {
    expect(stepByName("Download new slips").env?.SLIPS_HOURS).toMatch(
      /inputs\.slips_hours\s*\|\|\s*'48'/,
    );
  });

  // An sslmode inside the URI overrides PGSSLMODE in libpq, so the URL itself needs a guard
  test("the TLS guard step exists and runs before the version check and the dump", () => {
    const idx = (n: string) => steps.findIndex((x) => x.name === n);
    expect(idx("Check connection string TLS")).toBeGreaterThanOrEqual(0);
    expect(idx("Check connection string TLS")).toBeLessThan(
      idx("Check server version"),
    );
    expect(idx("Check connection string TLS")).toBeLessThan(
      idx("Dump database"),
    );
  });

  // libpq defaults to sslmode=prefer; PGSSLMODE is the default only when the URL omits sslmode
  test("PGSSLMODE=require on both steps that connect to Postgres", () => {
    for (const name of ["Check server version", "Dump database"]) {
      expect(stepByName(name).env?.PGSSLMODE, name).toBe("require");
    }
  });

  // A different client major would write archives a PG15 pg_restore cannot read
  test("install step installs postgresql-client-15, the PGDG repo and age", () => {
    const run = stepByName("Install age and PostgreSQL client").run as string;
    expect(run).toMatch(/apt\.postgresql\.org/);
    expect(run).toMatch(/apt-get install[^\n]*\bpostgresql-client-15\b/);
    expect(run).toMatch(/apt-get install[^\n]*\bage\b/);
    expect(run).not.toMatch(/postgresql-client-(?!15\b)\d+/);
  });

  // Every behavioural test overrides the floor, so the real value needs its own check
  test("MIN_BACKUP_BYTES is defined in the workflow and is at least 10000", () => {
    const vals = [job?.env, ...steps.map((x) => x.env)]
      .map((e) => e?.MIN_BACKUP_BYTES)
      .filter((v) => v !== undefined);
    expect(vals.length).toBeGreaterThan(0);
    for (const v of vals) expect(Number(v)).toBeGreaterThanOrEqual(10000);
  });

  // A typo in a step-to-step expression silently disables a feature, so each mapping is asserted exactly
  const DATES = "${{ steps.dates.outputs.date }}";
  const ENDPOINT =
    "https://${{ secrets.R2_ACCOUNT_ID }}.r2.cloudflarestorage.com";
  const BACKUP_KEY = {
    AWS_ACCESS_KEY_ID: "${{ secrets.R2_BACKUP_ACCESS_KEY_ID }}",
    AWS_SECRET_ACCESS_KEY: "${{ secrets.R2_BACKUP_SECRET_ACCESS_KEY }}",
    AWS_ENDPOINT_URL: ENDPOINT,
  };
  const WIRING: Record<string, Record<string, string>> = {
    "Check server version": {
      SESSION_POOLER_URL: "${{ secrets.SESSION_POOLER_URL }}",
    },
    "Dump database": {
      SESSION_POOLER_URL: "${{ secrets.SESSION_POOLER_URL }}",
    },
    "Encrypt dump": { BACKUP_PUBLIC_KEY: "${{ secrets.BACKUP_PUBLIC_KEY }}" },
    "Check dump size": {
      BACKUP_DATE: DATES,
      SKIP_SIZE_CHECK: "${{ inputs.skip_size_check }}",
      ...BACKUP_KEY,
    },
    "Upload and verify": {
      BACKUP_DATE: DATES,
      IS_WEEKLY: "${{ steps.dates.outputs.is_weekly }}",
      IS_MONTHLY: "${{ steps.dates.outputs.is_monthly }}",
      ...BACKUP_KEY,
    },
    "Download new slips": {
      SLIPS_HOURS: "${{ inputs.slips_hours || '48' }}",
      AWS_ACCESS_KEY_ID: "${{ secrets.R2_SLIPS_ACCESS_KEY_ID }}",
      AWS_SECRET_ACCESS_KEY: "${{ secrets.R2_SLIPS_SECRET_ACCESS_KEY }}",
      AWS_ENDPOINT_URL: ENDPOINT,
    },
    "Upload slips": { BACKUP_DATE: DATES, ...BACKUP_KEY },
    "Prune old backups": {
      BACKUP_DATE: DATES,
      DAILY_DAYS: "15",
      WEEKLY_DAYS: "63",
      MONTHLY_DAYS: "400",
      ...BACKUP_KEY,
    },
    "Check connection string TLS": {
      SESSION_POOLER_URL: "${{ secrets.SESSION_POOLER_URL }}",
    },
    Heartbeat: { HEALTHCHECKS_URL: "${{ secrets.HEALTHCHECKS_URL }}" },
  };
  test.each(Object.keys(WIRING))("step '%s' env wiring is exact", (name) => {
    const env = stepByName(name).env ?? {};
    for (const [k, v] of Object.entries(WIRING[name])) {
      expect(env[k], `${name}.${k}`).toBe(v);
    }
  });

  // Later steps read steps.dates.outputs.*, and the bucket names are workflow constants
  test("the dates step has id 'dates' and the job constants are the bucket names", () => {
    expect(stepByName("Compute dates and routing")).toMatchObject({
      id: "dates",
    });
    expect(job?.env?.BACKUP_BUCKET).toBe("cs-prod-backups");
    expect(job?.env?.SLIPS_BUCKET).toBe("cs-prod-private");
  });

  // continue-on-error or if: would let the job reach the heartbeat after a failure (EC1, EC3)
  test("no continue-on-error and no if: on the job or any step", () => {
    expect(job).not.toHaveProperty("continue-on-error");
    expect(job).not.toHaveProperty("if");
    for (const x of steps) {
      expect(x, `step ${x.name}`).not.toHaveProperty("continue-on-error");
      expect(x, `step ${x.name}`).not.toHaveProperty("if");
    }
  });

  // AC6: slips are never mirrored or deleted by a blanket sync — the only
  // deletion mechanism in this workflow is the S-116 prune step's explicit,
  // per-tier aws s3api delete-objects call (its own --delete is a required
  // JSON parameter naming exact keys, not a sync/mirror flag).
  test("AC6: the only --delete flag anywhere is s3api delete-objects' own parameter", () => {
    const text = stripComments(raw);
    const matches = [...text.matchAll(/--delete\b/g)];
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      const before = text.slice(Math.max(0, m.index! - 120), m.index);
      expect(before, `--delete at offset ${m.index} is not part of delete-objects`).toMatch(
        /delete-objects/,
      );
    }
  });

  // S-116: a prune failure must not hide the rejected-slips warning, and must silence the heartbeat
  test("S-116: \"Prune old backups\" sits between \"Fail on rejected slips\" and \"Heartbeat\" with no if: or continue-on-error", () => {
    const i = steps.findIndex((x) => x.name === "Prune old backups");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(steps[i - 1]?.name).toBe("Fail on rejected slips");
    expect(steps[i + 1]?.name).toBe("Heartbeat");
    expect(steps[i]).not.toHaveProperty("if");
    expect(steps[i]).not.toHaveProperty("continue-on-error");
  });

  // The windows are constants, so this replaces a runtime integer check
  test("S-116: retention windows are the literals 15, 63 and 400 days", () => {
    const env = stepByName("Prune old backups").env ?? {};
    expect(env.DAILY_DAYS).toBe("15");
    expect(env.WEEKLY_DAYS).toBe("63");
    expect(env.MONTHLY_DAYS).toBe("400");
  });

  test("S-116: the prune step env holds only the date, the windows and the backup key", () => {
    expect(
      Object.keys(stepByName("Prune old backups").env ?? {}).sort(),
    ).toEqual([
      "AWS_ACCESS_KEY_ID",
      "AWS_ENDPOINT_URL",
      "AWS_SECRET_ACCESS_KEY",
      "BACKUP_DATE",
      "DAILY_DAYS",
      "MONTHLY_DAYS",
      "WEEKLY_DAYS",
    ]);
  });

  // jq's `$` also matches before a trailing newline; `\z` does not
  test("S-116: the key allowlist regex ends with \\z, not $", () => {
    const body = stripComments(stepByName("Prune old backups").run as string);
    expect(body).toContain("\\z");
    expect(body).not.toMatch(/(json|age)\)*\$["']/);
  });

  // A jq error inside a process substitution or a pipe into while can leave the step green
  test("S-116: jq output is not fed to the loop by process substitution or a pipe", () => {
    const body = stripComments(stepByName("Prune old backups").run as string);
    expect(body).not.toMatch(/done\s*<\s*<\(/);
    expect(body).not.toMatch(/\|\s*(IFS=\S*\s+)?while\b/);
  });

  // AC6
  test("AC6: slips download uses the slips read key, upload uses the backup key", () => {
    const dl = JSON.stringify(stepByName("Download new slips").env ?? {});
    const ul = JSON.stringify(stepByName("Upload slips").env ?? {});
    expect(dl).toMatch(/secrets\.R2_SLIPS_ACCESS_KEY_ID/);
    expect(dl).not.toMatch(/R2_BACKUP_ACCESS_KEY_ID/);
    expect(ul).toMatch(/secrets\.R2_BACKUP_ACCESS_KEY_ID/);
    expect(ul).not.toMatch(/R2_SLIPS_ACCESS_KEY_ID/);
  });
});

// ─── LAYER 2: behavioural ────────────────────────────────────────────────────

const AWS_STUB = String.raw`#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const root = process.env.FAKE_BUCKET_ROOT;
const fail = (process.env.FAKE_AWS_FAIL || '').split(',').filter(Boolean);
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_AWS_LOG, args.join(' ') + '\n');
const VALUE = new Set(['--content-type','--metadata','--endpoint-url','--region','--profile','--exclude','--include','--cache-control','--bucket','--key','--prefix','--query','--output','--max-items','--continuation-token','--delete']);
const pos = []; const opt = {}; let quiet = false;
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--only-show-errors' || a === '--quiet') { quiet = true; continue; }
  if (a.startsWith('--')) { if (VALUE.has(a)) opt[a] = args[++i]; else opt[a] = true; }
  else pos.push(a);
}
const lm = (ms) => { const iso = new Date(ms).toISOString(); const f = process.env.FAKE_LM_FORMAT || 'iso'; if (f === 'offset') return iso.replace(/\.\d+Z$/, '+00:00'); if (f === 'offset-frac') return iso.replace(/Z$/, '000+00:00'); return iso; };
const die = (msg, code) => { process.stderr.write(msg + '\n'); process.exit(code || 1); };
const isS3 = (u) => /^s3:\/\//.test(u);
const loc = (u) => { const m = /^s3:\/\/([^/]+)\/(.*)$/.exec(u); return path.join(root, m[1], m[2]); };
const walk = (d, base) => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name), base) : [path.relative(base, path.join(d, e.name))]) : [];
const [svc, cmd] = pos;
if (svc === 's3' && cmd === 'cp') {
  const [src, dst] = [pos[2], pos[3]];
  if (fail.includes('slipread') && isS3(src) && src.includes('cs-prod-private')) die('download failed: ' + src + ' to ' + dst + ' An error occurred (AccessDenied) when calling the GetObject operation', 1);
  for (const f of fail) if (f.startsWith('cpfail:') && isS3(dst) && dst.includes(f.slice(7))) die('copy failed: injected', 1);
  if (fail.includes('slipwrite') && isS3(dst) && dst.includes('/slips/')) die('upload failed: ' + src + ' to ' + dst + ' An error occurred (AccessDenied) when calling the PutObject operation', 1);
  let data;
  if (src === '-') data = fs.readFileSync(0);
  else if (isS3(src)) {
    if (fail.includes('read')) die('An error occurred (AccessDenied) when calling the GetObject operation', 1);
    if (!fs.existsSync(loc(src))) die('An error occurred (NoSuchKey) when calling the GetObject operation', 1);
    data = fs.readFileSync(loc(src));
  } else { if (!fs.existsSync(src)) die('local file missing: ' + src, 1); data = fs.readFileSync(src); }
  if (dst === '-') { process.stdout.write(data); process.exit(0); }
  if (isS3(dst)) {
    if (fail.includes('upload') && /\/daily\/[^/]+\.dump\.age$/.test(dst)) die('upload failed', 1);
    fs.mkdirSync(path.dirname(loc(dst)), { recursive: true });
    fs.writeFileSync(loc(dst), data);
  } else { fs.mkdirSync(path.dirname(dst) || '.', { recursive: true }); fs.writeFileSync(dst, data); }
  if (!quiet) console.log((isS3(src) && !isS3(dst) ? 'download' : isS3(src) ? 'copy' : 'upload') + ': ' + src + ' to ' + dst);
  process.exit(0);
}
if (svc === 's3api' && cmd === 'list-objects-v2') {
  if (process.env.FAKE_LIST_EMPTY) process.exit(0);
  if (fail.includes('list')) die('An error occurred (AccessDenied) when calling the ListObjectsV2 operation', 254);
  const b = opt['--bucket']; const prefix = opt['--prefix'] || '';
  const bdir = path.join(root, b);
  const keys = walk(bdir, bdir).filter((k) => k.startsWith(prefix)).sort();
  const extras = JSON.parse(process.env.FAKE_EXTRA_KEYS || '[]');
  if (!keys.length && !extras.length) { console.log('{}'); process.exit(0); }
  const Contents = keys.map((Key) => { const st = fs.statSync(path.join(bdir, Key)); return { Key, Size: st.size, LastModified: lm(st.mtimeMs) }; });
  for (const Key of extras) Contents.push({ Key, Size: 1, LastModified: lm(Date.now()) });
  if (process.env.FAKE_PAGINATED_SLIPS) {
    const token = opt['--continuation-token'];
    const page = token ? parseInt(token.replace('page', ''), 10) : 0;
    const pageSize = 2;
    const slice = Contents.slice(page * pageSize, (page + 1) * pageSize);
    const hasMore = (page + 1) * pageSize < Contents.length;
    const resp = { Contents: slice, IsTruncated: hasMore };
    if (hasMore) resp.NextContinuationToken = 'page' + (page + 1);
    // writeSync (not console.log) so a large single page is never truncated
    // by process.exit(0) racing an async pipe flush.
    fs.writeSync(1, JSON.stringify(resp) + '\n'); process.exit(0);
  }
  fs.writeSync(1, JSON.stringify({ Contents }) + '\n'); process.exit(0);
}
if (svc === 's3api' && cmd === 'head-object') {
  if (fail.includes('head')) die('head failed', 254);
  if (process.env.FAKE_HEAD_LENGTH) { console.log(JSON.stringify({ ContentLength: Number(process.env.FAKE_HEAD_LENGTH) })); process.exit(0); }
  const f = path.join(root, opt['--bucket'], opt['--key']);
  if (!fs.existsSync(f)) die('An error occurred (404) when calling the HeadObject operation: Not Found', 254);
  console.log(JSON.stringify({ ContentLength: fs.statSync(f).size })); process.exit(0);
}
if (svc === 's3api' && cmd === 'delete-object') {
  if (fail.includes('delete')) die('An error occurred (AccessDenied) when calling the DeleteObject operation', 254);
  fs.rmSync(path.join(root, opt['--bucket'], opt['--key']), { force: true });
  process.exit(0);
}
if (svc === 's3api' && cmd === 'delete-objects') {
  if (fail.includes('delete')) die('An error occurred (AccessDenied) when calling the DeleteObjects operation', 254);
  const payload = JSON.parse(opt['--delete']);
  for (const o of payload.Objects || []) fs.rmSync(path.join(root, opt['--bucket'], o.Key), { force: true });
  process.exit(0);
}
die('stub aws: unsupported command: ' + args.join(' '), 2);
`;

const DATE_STUB = `#!/usr/bin/env bash
# GNU date passes straight through; BSD date (macOS) gets "-d D" translated.
if /bin/date --version >/dev/null 2>&1; then exec /bin/date "$@"; fi
d=""; flags=(); plus=(); skip=0
for a in "$@"; do
  if [ "$skip" = 1 ]; then d="$a"; skip=0; continue; fi
  if [ "$a" = "-d" ]; then skip=1; continue; fi
  case "$a" in +*) plus+=("$a") ;; *) flags+=("$a") ;; esac
done
if [ -z "$d" ]; then exec /bin/date "$@"; fi
TZ=UTC exec /bin/date "\${flags[@]}" -j -f %Y-%m-%d "$d" "\${plus[@]}"
`;

const SHA_STUB = `#!/usr/bin/env node
const fs = require('fs'); const c = require('crypto');
const files = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const h = (b) => c.createHash('sha256').update(b).digest('hex');
if (!files.length) console.log(h(fs.readFileSync(0)) + '  -');
for (const f of files) console.log(h(fs.readFileSync(f)) + '  ' + f);
`;

const PG_DUMP_STUB = `#!/usr/bin/env bash
[ -n "$FAKE_PG_LOG" ] && echo "pg_dump $@" >> "$FAKE_PG_LOG"
if [ "$1" = "--version" ]; then
  v="$FAKE_PG_CLIENT_VERSION"; [ -z "$v" ] && v="15.8"
  echo "pg_dump (PostgreSQL) $v"; exit 0
fi
if [ -n "$FAKE_PG_FAIL" ]; then echo 'connection to server at "leakyhost-FRAGMENT-pw" failed' >&2; exit 1; fi
out=""
while [ $# -gt 0 ]; do if [ "$1" = "-f" ]; then out="$2"; fi; shift; done
echo PGDMP-stub > "$out"
`;
const PSQL_STUB = `#!/usr/bin/env bash
[ -n "$FAKE_PG_LOG" ] && echo "psql $@" >> "$FAKE_PG_LOG"
if [ -n "$FAKE_PG_FAIL" ]; then echo 'connection to server at "leakyhost-FRAGMENT-pw" failed' >&2; exit 1; fi
n="$FAKE_PG_SERVER_NUM"; [ -z "$n" ] && n=150004
echo " $n"
`;
const PG_RESTORE_STUB = `#!/usr/bin/env bash
[ -n "$FAKE_PG_LOG" ] && echo "pg_restore $@" >> "$FAKE_PG_LOG"
if [ -n "$FAKE_PG_RESTORE_FAIL" ]; then echo "pg_restore: error: could not read archive" >&2; exit 1; fi
exit 0
`;
const CURL_STUB = `#!/usr/bin/env bash
echo "$@" >> "$FAKE_CURL_LOG"
if [ -n "$FAKE_CURL_FAIL" ]; then echo "curl: (22) The requested URL returned error: 500" >&2; exit 22; fi
exit 0
`;
const AGE_STUB = `#!/usr/bin/env bash
out=""; in=""
while [ $# -gt 0 ]; do
  case "$1" in -r) shift ;; -o) out="$2"; shift ;; *) in="$1" ;; esac
  shift
done
if [ -n "$FAKE_AGE_FAIL" ]; then echo "age: error: injected failure" >&2; exit 1; fi
if [ -n "$FAKE_AGE_EMPTY" ]; then : > "$out"; exit 0; fi
cp "$in" "$out"
`;

// Writes an executable stub into dir.
function install(dir: string, name: string, content: string) {
  writeFileSync(join(dir, name), content);
  chmodSync(join(dir, name), 0o755);
}

// Real tools the steps may use. Everything else must be a stub.
const TOOLS = [
  "bash",
  "env",
  "node",
  "jq",
  "wc",
  "tr",
  "cut",
  "mktemp",
  "find",
  "rm",
  "mkdir",
  "cat",
  "head",
  "tail",
  "sed",
  "grep",
  "cp",
  "mv",
  "ls",
  "dirname",
  "basename",
  "sort",
  "chmod",
  "touch",
  "tee",
  "xargs",
  "uname",
  "id",
];

class Sandbox {
  root = mkdtempSync(join(tmpdir(), "cs-backup-test-"));
  bin = join(this.root, "bin");
  bucketRoot = join(this.root, "bucket");
  work = join(this.root, "work");
  pgBin = join(this.root, "pgbin");
  curlLog = join(this.root, "curl.log");
  ghOutput = join(this.root, "gh_output");
  awsLog = join(this.root, "aws.log");
  pgLog = join(this.root, "pg.log");
  tools = join(this.root, "tools");

  constructor() {
    for (const d of [
      this.pgBin,
      this.bin,
      this.bucketRoot,
      this.work,
      this.tools,
    ])
      mkdirSync(d, { recursive: true });
    for (const t of TOOLS) {
      const r = spawnSync("bash", ["-c", `command -v ${t}`], {
        encoding: "utf8",
      });
      const real = r.stdout.trim();
      if (real.startsWith("/")) symlinkSync(real, join(this.tools, t));
    }
    writeFileSync(this.pgLog, "");
    install(this.pgBin, "pg_dump", PG_DUMP_STUB);
    install(this.pgBin, "psql", PSQL_STUB);
    install(this.pgBin, "pg_restore", PG_RESTORE_STUB);
    install(this.bin, "age", AGE_STUB);
    install(this.bin, "curl", CURL_STUB);
    install(this.bin, "aws", AWS_STUB);
    install(this.bin, "date", DATE_STUB);
    install(this.bin, "sha256sum", SHA_STUB);
    writeFileSync(this.ghOutput, "");
    writeFileSync(this.awsLog, "");
  }

  cleanup() {
    rmSync(this.root, { recursive: true, force: true });
  }

  put(bucket: string, key: string, content: string | Buffer, ageHours = 0) {
    const f = join(this.bucketRoot, bucket, key);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, content);
    const t = new Date(Date.now() - ageHours * 3600_000);
    utimesSync(f, t, t);
  }
  has(bucket: string, key: string) {
    return existsSync(join(this.bucketRoot, bucket, key));
  }
  read(bucket: string, key: string) {
    return readFileSync(join(this.bucketRoot, bucket, key));
  }
  list(bucket: string, prefix = ""): string[] {
    const base = join(this.bucketRoot, bucket);
    const walk = (d: string): string[] =>
      existsSync(d)
        ? readdirSync(d, { withFileTypes: true }).flatMap((e) =>
            e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)],
          )
        : [];
    return walk(base)
      .map((f) => f.slice(base.length + 1))
      .filter((k) => k.startsWith(prefix))
      .sort();
  }
  dumpFile(bytes: number) {
    writeFileSync(join(this.work, "db.dump.age"), Buffer.alloc(bytes, 1));
  }
  outputs(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const l of readFileSync(this.ghOutput, "utf8").split("\n")) {
      const i = l.indexOf("=");
      if (i > 0) out[l.slice(0, i)] = l.slice(i + 1);
    }
    return out;
  }
  pgCalls() {
    return readFileSync(this.pgLog, "utf8").split("\n").filter(Boolean);
  }
  log() {
    return readFileSync(this.awsLog, "utf8").split("\n").filter(Boolean);
  }

  run(stepName: string, env: Record<string, string> = {}) {
    const script = join(this.root, "step.sh");
    writeFileSync(script, stepByName(stepName).run as string);
    const childEnv: NodeJS.ProcessEnv = {
      PATH: `${this.bin}:${this.tools}`,
      FAKE_PG_LOG: this.pgLog,
      HOME: this.root,
      NODE_ENV: "test",
      PG_BIN: this.pgBin,
      FAKE_CURL_LOG: this.curlLog,
      GITHUB_OUTPUT: this.ghOutput,
      FAKE_BUCKET_ROOT: this.bucketRoot,
      FAKE_AWS_LOG: this.awsLog,
      AWS_ACCESS_KEY_ID: "test",
      AWS_SECRET_ACCESS_KEY: "test",
      BACKUP_BUCKET: "cs-prod-backups",
      SLIPS_BUCKET: "cs-prod-private",
      ...env,
    };
    const r = spawnSync(
      "bash",
      ["--noprofile", "--norc", "-eo", "pipefail", script],
      {
        cwd: this.work,
        encoding: "utf8",
        env: childEnv,
      },
    );
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  }
}

let sb: Sandbox;
beforeEach(() => {
  sb = new Sandbox();
});
afterEach(() => sb.cleanup());

// Asserts a step failed for the RIGHT reason: non-zero, not "command not found",
// and the expected message is in the output.
const failed = (r: { code: number | null; out: string }, re: RegExp) => {
  expect(r.code).not.toBe(0);
  expect(r.code).not.toBe(127);
  expect(r.out).not.toMatch(/unsupported command|command not found/);
  expect(r.out).toMatch(re);
};

const BK = "cs-prod-backups";
const TODAY = "2026-12-22"; // a Tuesday, not the 1st
const sidecar = (n: number) => JSON.stringify({ age_bytes: n, sha256: "x" });
const sizeEnv = (extra: Record<string, string> = {}) => ({
  BACKUP_DATE: TODAY,
  SKIP_SIZE_CHECK: "false",
  MIN_BACKUP_BYTES: "1000",
  ...extra,
});

describe('step "Check dump size" (behavioural)', () => {
  const STEP = "Check dump size";

  // EC2 (first run)
  test("EC2: no previous sidecar (first run) passes when above the floor", () => {
    sb.dumpFile(2000);
    const r = sb.run(STEP, sizeEnv());
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/\d{3,}|bytes/);
  });

  // EC2 (first run, floor)
  test("EC2: no previous sidecar still enforces the absolute floor", () => {
    sb.dumpFile(500);
    failed(sb.run(STEP, sizeEnv()), /absolute floor/);
  });

  // EC2
  test("EC2: new file under 50% of the previous run fails", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(4000);
    failed(sb.run(STEP, sizeEnv()), /under 50%/);
  });

  // The encrypted file exists only on the runner, so the failure message is the
  // operator's only evidence for deciding whether to re-run with skip_size_check
  test("EC2: the ratio failure prints the new and previous byte counts", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(4000);
    failed(sb.run(STEP, sizeEnv()), /4000 bytes, previous 10000 bytes/);
  });

  test("EC2: the floor failure prints the new size and the floor", () => {
    sb.dumpFile(500);
    failed(sb.run(STEP, sizeEnv()), /500 bytes, floor 1000 bytes/);
  });

  // EC2
  test("EC2: new file at exactly 50% of the previous run passes", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(5000);
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
  });

  // EC2
  test("EC2: new file under the absolute floor fails even if the ratio is fine", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(600));
    sb.dumpFile(500);
    failed(sb.run(STEP, sizeEnv()), /absolute floor/);
  });

  // A dump of exactly the floor is allowed: the comparison is strictly less-than
  test("EC2: a dump of exactly MIN_BACKUP_BYTES passes the floor", () => {
    sb.dumpFile(1000);
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
    sb.dumpFile(999);
    failed(sb.run(STEP, sizeEnv()), /absolute floor/);
  });

  // jq prints "null" or text for a bad sidecar, and that must not reach arithmetic
  test.each([
    ["a missing age_bytes", "{}"],
    ["a non-numeric age_bytes", JSON.stringify({ age_bytes: "abc" })],
  ])(
    "EC2: a previous sidecar with %s fails with a clear message",
    (_n, body) => {
      sb.put(BK, "daily/2026-12-21.json", body);
      sb.dumpFile(2000);
      failed(sb.run(STEP, sizeEnv()), /no valid age_bytes/);
    },
  );

  // The baseline must be a .json sidecar, never a dump object that sorts after it
  test("EC2: a daily .dump.age object never becomes the baseline", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.put(BK, "daily/2026-12-22.dump.age", "x");
    sb.dumpFile(9000);
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
    const reads = sb.log().filter((l) => l.startsWith("s3 cp s3://"));
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain("daily/2026-12-21.json");
  });

  // EC2
  test("EC2: healthy size passes", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(9000);
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
  });

  // EC2
  test("EC2: today's own sidecar is excluded from the baseline", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(2000));
    sb.put(BK, `daily/${TODAY}.json`, sidecar(100000));
    sb.dumpFile(2000);
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
  });

  // EC2
  test("EC2: the newest sidecar (by key) is the baseline", () => {
    sb.put(BK, "daily/2026-12-18.json", sidecar(100000));
    sb.put(BK, "daily/2026-12-19.json", sidecar(3000));
    sb.dumpFile(2500);
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
  });

  // EC2
  test("EC2: an aws list error fails the job (does not fall back to first-run)", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(9000);
    const r = sb.run(STEP, sizeEnv({ FAKE_AWS_FAIL: "list" }));
    failed(r, /ListObjectsV2/);
  });

  // EC2
  test("EC2: an aws read error on the sidecar fails the job", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(9000);
    const r = sb.run(STEP, sizeEnv({ FAKE_AWS_FAIL: "read" }));
    failed(r, /GetObject/);
  });

  // The repo is public: the dump size tracks customer growth and must not be logged
  test("security: the size check SUCCESS path logs no byte counts", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(9000);
    const r = sb.run(STEP, sizeEnv());
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/\d{3,}|bytes/);
  });

  // Real awscli may print nothing at all for an empty listing
  test("EC2: an empty (no output at all) listing is treated as the first run", () => {
    sb.dumpFile(2000);
    const r = sb.run(STEP, sizeEnv({ FAKE_LIST_EMPTY: "1" }));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/first run/);
    expect(r.out).not.toMatch(/\d{3,}|bytes/);
  });

  // skip_size_check must skip only the ratio check, never the absolute floor
  test("EC2: skip_size_check=true still enforces the absolute floor", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(600));
    sb.dumpFile(500);
    const r = sb.run(STEP, sizeEnv({ SKIP_SIZE_CHECK: "true" }));
    failed(r, /absolute floor/);
  });

  // On the cron path inputs.* are empty strings, so the ratio check must still run
  test("EC2: schedule path (skip_size_check empty) still enforces the ratio", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(2000);
    const r = sb.run(STEP, sizeEnv({ SKIP_SIZE_CHECK: "" }));
    failed(r, /under 50%/);
  });

  // EC2
  test("EC2: skip_size_check=true overrides a failing ratio and logs the override", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(10000));
    sb.dumpFile(2000);
    const r = sb.run(STEP, sizeEnv({ SKIP_SIZE_CHECK: "true" }));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/overrid/i);
    expect(r.out).not.toMatch(/\d{3,}|bytes/);
  });
});

describe('step "Compute dates and routing" (behavioural)', () => {
  const STEP = "Compute dates and routing";
  const compute = (d: string) => {
    expect(sb.run(STEP, { BACKUP_DATE: d }).code).toBe(0);
    return sb.outputs();
  };

  // AC5
  test("AC5: date comes out as YYYY-MM-DD; weekday is neither weekly nor monthly", () => {
    const o = compute("2026-12-22");
    expect(o.date).toBe("2026-12-22");
    expect(o.is_weekly).toBe("false");
    expect(o.is_monthly).toBe("false");
  });

  // With no BACKUP_DATE override the date is today's UTC date
  test("AC5: with no BACKUP_DATE the date defaults to today (UTC)", () => {
    const before = new Date().toISOString().slice(0, 10);
    expect(sb.run(STEP).code).toBe(0);
    const after = new Date().toISOString().slice(0, 10);
    expect([before, after]).toContain(sb.outputs().date);
  });

  // A malformed date override must be rejected before it reaches date(1)
  test("AC5: a malformed BACKUP_DATE is rejected", () => {
    failed(
      sb.run(STEP, { BACKUP_DATE: "22-12-2026" }),
      /Bad BACKUP_DATE format/,
    );
  });

  // The date must be UTC whatever the host timezone is (Kiritimati is UTC+14)
  test.each(["Asia/Colombo", "Pacific/Kiritimati"])(
    "AC5: the default date is the UTC date under TZ=%s",
    (tz) => {
      const before = new Date().toISOString().slice(0, 10);
      expect(sb.run(STEP, { TZ: tz }).code).toBe(0);
      const after = new Date().toISOString().slice(0, 10);
      expect([before, after]).toContain(sb.outputs().date);
    },
  );

  // AC5
  test("AC5: UTC Sunday is weekly only", () => {
    expect(new Date("2026-12-20T00:00:00Z").getUTCDay()).toBe(0);
    const o = compute("2026-12-20");
    expect(o.is_weekly).toBe("true");
    expect(o.is_monthly).toBe("false");
  });

  // AC5
  test("AC5: UTC 1st (non-Sunday) is monthly only", () => {
    expect(new Date("2026-12-01T00:00:00Z").getUTCDay()).not.toBe(0);
    const o = compute("2026-12-01");
    expect(o.is_weekly).toBe("false");
    expect(o.is_monthly).toBe("true");
  });

  // AC5
  test("AC5: a Sunday that is also the 1st is both weekly and monthly", () => {
    expect(new Date("2026-11-01T00:00:00Z").getUTCDay()).toBe(0);
    const o = compute("2026-11-01");
    expect(o.is_weekly).toBe("true");
    expect(o.is_monthly).toBe("true");
  });
});

describe('step "Upload and verify" (behavioural)', () => {
  const STEP = "Upload and verify";
  const upload = (
    date: string,
    weekly: boolean,
    monthly: boolean,
    extra = {},
  ) => {
    sb.dumpFile(3000);
    return sb.run(STEP, {
      BACKUP_DATE: date,
      IS_WEEKLY: String(weekly),
      IS_MONTHLY: String(monthly),
      ...extra,
    });
  };

  // A truncated upload must never be accepted or become tomorrow's baseline
  test("EC2: a remote size different from the local size fails and writes no sidecar", () => {
    const r = upload(TODAY, false, false, { FAKE_HEAD_LENGTH: "2999" });
    failed(r, /Uploaded size does not match/);
    expect(sb.has(BK, `daily/${TODAY}.json`)).toBe(false);
    expect(sb.list(BK, "weekly/")).toEqual([]);
  });

  // AC5
  test("AC5: a normal weekday uploads only daily/ (object and sidecar)", () => {
    expect(upload(TODAY, false, false).code).toBe(0);
    expect(sb.list(BK)).toEqual([
      `daily/${TODAY}.dump.age`,
      `daily/${TODAY}.json`,
    ]);
    expect(
      JSON.parse(sb.read(BK, `daily/${TODAY}.json`).toString()),
    ).toMatchObject({
      age_bytes: 3000,
    });
  });

  // AC5
  test("AC5: Sunday also writes weekly/", () => {
    expect(upload("2026-12-20", true, false).code).toBe(0);
    expect(sb.has(BK, "daily/2026-12-20.dump.age")).toBe(true);
    expect(sb.has(BK, "weekly/2026-12-20.dump.age")).toBe(true);
    expect(sb.has(BK, "weekly/2026-12-20.json")).toBe(true);
    expect(sb.list(BK, "monthly/")).toEqual([]);
  });

  // AC5
  test("AC5: the 1st also writes monthly/", () => {
    expect(upload("2026-12-01", false, true).code).toBe(0);
    expect(sb.has(BK, "daily/2026-12-01.dump.age")).toBe(true);
    expect(sb.has(BK, "monthly/2026-12-01.dump.age")).toBe(true);
    expect(sb.has(BK, "monthly/2026-12-01.json")).toBe(true);
    expect(sb.list(BK, "weekly/")).toEqual([]);
  });

  // AC5
  test("AC5: Sunday that is the 1st writes daily, weekly and monthly", () => {
    expect(upload("2026-11-01", true, true).code).toBe(0);
    for (const p of ["daily", "weekly", "monthly"]) {
      expect(sb.has(BK, `${p}/2026-11-01.dump.age`)).toBe(true);
      expect(sb.has(BK, `${p}/2026-11-01.json`)).toBe(true);
    }
  });

  // AC5
  test("AC5: uploaded ciphertext is byte-identical to db.dump.age", () => {
    upload(TODAY, false, false);
    expect(
      sb.read(BK, `daily/${TODAY}.dump.age`).equals(Buffer.alloc(3000, 1)),
    ).toBe(true);
  });

  // AC5
  test("AC5: sidecar is written only AFTER the upload is verified (head-object first)", () => {
    expect(upload(TODAY, false, false).code).toBe(0);
    const log = sb.log();
    const iHead = log.findIndex(
      (l) => l.includes("head-object") && l.includes(`daily/${TODAY}.dump.age`),
    );
    const iSide = log.findIndex(
      (l) =>
        l.includes(" cp ") &&
        l.includes(`daily/${TODAY}.json`) &&
        !l.includes("head-object"),
    );
    expect(iHead).toBeGreaterThanOrEqual(0);
    expect(iSide).toBeGreaterThanOrEqual(0);
    expect(iHead).toBeLessThan(iSide);
  });

  // EC3 / AC5
  test("EC3: upload failure fails the step and writes no sidecar", () => {
    const r = upload(TODAY, false, false, { FAKE_AWS_FAIL: "upload" });
    failed(r, /upload failed/);
    expect(sb.has(BK, `daily/${TODAY}.json`)).toBe(false);
  });

  // The S-123 restore drill relies on the sha256 recorded in the sidecar
  test("AC5: sidecar sha256 is the real SHA-256 of db.dump.age", () => {
    expect(upload(TODAY, false, false).code).toBe(0);
    const side = JSON.parse(sb.read(BK, `daily/${TODAY}.json`).toString());
    const expected = createHash("sha256")
      .update(Buffer.alloc(3000, 1))
      .digest("hex");
    expect(side.sha256).toBe(expected);
  });

  // A failed sidecar PUT must fail the step
  test("EC3: a failed sidecar upload fails the step", () => {
    failed(
      upload(TODAY, false, false, {
        FAKE_AWS_FAIL: `cpfail:daily/${TODAY}.json`,
      }),
      /copy failed/,
    );
  });

  // A failed weekly or monthly server-side copy must fail the step
  test.each([
    ["weekly object", "weekly/2026-12-20.dump.age", "2026-12-20", true, false],
    ["weekly sidecar", "weekly/2026-12-20.json", "2026-12-20", true, false],
    [
      "monthly object",
      "monthly/2026-12-01.dump.age",
      "2026-12-01",
      false,
      true,
    ],
    ["monthly sidecar", "monthly/2026-12-01.json", "2026-12-01", false, true],
  ])(
    "EC3: a failed %s server-side copy fails the step",
    (_n, frag, date, w, m) => {
      failed(
        upload(date as string, w as boolean, m as boolean, {
          FAKE_AWS_FAIL: `cpfail:${frag}`,
        }),
        /copy failed/,
      );
    },
  );

  // EC3 / AC5
  test("EC3: failed verification (head-object) fails the step and writes no sidecar", () => {
    const r = upload(TODAY, false, false, { FAKE_AWS_FAIL: "head" });
    failed(r, /head failed/);
    expect(sb.has(BK, `daily/${TODAY}.json`)).toBe(false);
  });
});

const POOLER =
  "postgresql://postgres.ref:pw-secret-FRAGMENT@host:5432/postgres";

describe("step Check connection string TLS (behavioural)", () => {
  const STEP = "Check connection string TLS";
  const base =
    "postgresql://postgres.ref:pw-secret-FRAGMENT@host:5432/postgres";

  // An sslmode inside the URI overrides PGSSLMODE, so only these URLs may pass
  test.each([
    ["no query string", base],
    ["sslmode=require", `${base}?sslmode=require`],
    ["sslmode=verify-ca", `${base}?sslmode=verify-ca`],
    ["sslmode=verify-full", `${base}?sslmode=verify-full`],
    ["other params first", `${base}?application_name=backup&sslmode=require`],
    ["postgres:// scheme", base.replace("postgresql", "postgres")],
  ])("accepts %s", (_n, url) => {
    const r = sb.run(STEP, { SESSION_POOLER_URL: url });
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret/);
  });

  test.each([
    ["sslmode=prefer", `${base}?sslmode=prefer`],
    ["sslmode=allow", `${base}?sslmode=allow`],
    ["sslmode=disable", `${base}?sslmode=disable`],
    [
      "a weaker value after a good one",
      `${base}?sslmode=require&sslmode=prefer`,
    ],
    ["sslmode=Require (wrong case)", `${base}?sslmode=Require`],
  ])("rejects %s without echoing the URL", (_n, url) => {
    const r = sb.run(STEP, { SESSION_POOLER_URL: url });
    failed(r, /sslmode in SESSION_POOLER_URL must be/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret|host:5432/);
  });

  // libpq's URI parser does not treat "#" as a fragment, a newline hides later
  // lines from the parser the guard uses, and ";" may separate parameters
  test.each([
    [
      "a # fragment hiding sslmode=disable",
      `${base}?application_name=x#&sslmode=disable`,
    ],
    [
      "a # with a percent-encoded sslmode",
      `${base}?application_name=x#&%73slmode=disable`,
    ],
    ["a # in the path", `${base}#?sslmode=require`],
    [
      "a newline carrying sslmode=disable",
      `${base}?sslmode=require\nsslmode=disable`,
    ],
    ["a carriage return", `${base}?sslmode=require\rsslmode=disable`],
    ["a trailing newline", `${base}?sslmode=require\n`],
    ["a space", `${base}?sslmode=require sslmode=disable`],
    ["a tab", `${base}?sslmode=require\tx=1`],
    ["a semicolon separator", `${base}?sslmode=require;sslmode=disable`],
  ])("rejects the whole URL for %s, echoing nothing", (_n, url) => {
    const r = sb.run(STEP, { SESSION_POOLER_URL: url });
    failed(r, /character that is not allowed/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret|host:5432|sslmode|disable/);
  });

  // libpq percent-decodes parameter names, so ssl%6Dmode=prefer would bypass a plain match
  test("rejects a percent-encoded query string", () => {
    const r = sb.run(STEP, { SESSION_POOLER_URL: `${base}?ssl%6Dmode=prefer` });
    failed(r, /percent-encoded/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret/);
  });

  // keyword/value connection strings could carry sslmode in forms the guard does
  // not parse. This one has no space, so it reaches the scheme check rather
  // than the forbidden-character check that runs first.
  test("rejects a non-URI connection string at the scheme check", () => {
    const r = sb.run(STEP, {
      SESSION_POOLER_URL: "host=h:user=u:password=pw-secret-FRAGMENT",
    });
    failed(r, /must be a postgresql:\/\/ URI/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret/);
  });

  // the space-separated keyword/value form is rejected one check earlier, by
  // the forbidden-character case; either way it fails closed and leaks nothing
  test("rejects a space-separated keyword/value connection string", () => {
    const r = sb.run(STEP, {
      SESSION_POOLER_URL:
        "host=h user=u password=pw-secret-FRAGMENT sslmode=prefer",
    });
    failed(r, /not allowed \(whitespace, # or ;\)/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret/);
  });
});

describe("PostgreSQL client and server steps (behavioural)", () => {
  // pg_wrapper may select a newer client, so the explicit PG15 binary is asserted
  test("client 15 passes the assertion", () => {
    expect(sb.run("Assert PostgreSQL client 15").code).toBe(0);
  });

  // A PG16 client would write archives a PG15 pg_restore cannot read
  test("a newer client (pg_wrapper picked 16) fails the assertion", () => {
    const r = sb.run("Assert PostgreSQL client 15", {
      FAKE_PG_CLIENT_VERSION: "16.3",
    });
    failed(r, /Expected pg_dump 15/);
    expect(r.out).toMatch(/15/);
  });

  // The pinned client major must match the real production server major
  test("server major 15 passes", () => {
    const r = sb.run("Check server version", { SESSION_POOLER_URL: POOLER });
    expect(r.code).toBe(0);
  });

  // A server major other than 15 must fail with an actionable message
  test("server major 17 fails with an actionable message", () => {
    const r = sb.run("Check server version", {
      SESSION_POOLER_URL: POOLER,
      FAKE_PG_SERVER_NUM: "170002",
    });
    failed(r, /PostgreSQL 17/);
    expect(r.out).toMatch(/postgresql-client-15/);
  });

  // A non-numeric or short server_version_num must not reach the arithmetic
  test.each(["abc", "15000", "1500004"])(
    "a malformed server_version_num %s fails with the format message",
    (num) => {
      const r = sb.run("Check server version", {
        SESSION_POOLER_URL: POOLER,
        FAKE_PG_SERVER_NUM: num,
      });
      failed(r, /Unexpected server_version_num format/);
    },
  );

  // libpq error text can echo connection-string fragments
  test("server version failure does not echo libpq stderr", () => {
    const r = sb.run("Check server version", {
      SESSION_POOLER_URL: POOLER,
      FAKE_PG_FAIL: "1",
    });
    failed(r, /Could not read the server version/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret|leakyhost/);
  });

  // The stubs log argv, so AC2 and AC3 are checked against what was really passed
  test("AC2: the dump and the version query each receive SESSION_POOLER_URL", () => {
    expect(sb.run("Dump database", { SESSION_POOLER_URL: POOLER }).code).toBe(
      0,
    );
    expect(
      sb.run("Check server version", { SESSION_POOLER_URL: POOLER }).code,
    ).toBe(0);
    const calls = sb.pgCalls();
    expect(calls.find((c) => c.startsWith("pg_dump "))).toContain(POOLER);
    expect(calls.find((c) => c.startsWith("pg_dump "))).toMatch(/-Fc/);
    expect(calls.find((c) => c.startsWith("psql "))).toContain(POOLER);
  });

  // AC3
  test("AC3: pg_restore --list is pointed at the dump the dump step wrote", () => {
    expect(sb.run("Validate dump").code).toBe(0);
    expect(sb.pgCalls()).toEqual(["pg_restore --list db.dump"]);
  });

  // A secret echoed after a successful dump leaks on every run, not just on failure
  test("security: the success path of every secret-holding step prints no URL or fragment", () => {
    writeFileSync(join(sb.work, "db.dump"), "PGDMP-stub-content");
    const HC = "https://hc.example.test/ping/abc-123";
    const runs = [
      sb.run("Check connection string TLS", { SESSION_POOLER_URL: POOLER }),
      sb.run("Check server version", { SESSION_POOLER_URL: POOLER }),
      sb.run("Dump database", { SESSION_POOLER_URL: POOLER }),
      sb.run("Encrypt dump", {
        BACKUP_PUBLIC_KEY: "age1examplepublickey",
        SESSION_POOLER_URL: POOLER,
      }),
      sb.run("Heartbeat", { HEALTHCHECKS_URL: HC, SESSION_POOLER_URL: POOLER }),
    ];
    for (const r of runs) {
      expect(r.code).toBe(0);
      expect(r.out).not.toMatch(
        /pw-secret|FRAGMENT|postgres\.ref|host:5432|hc\.example|abc-123/,
      );
    }
  });

  // AC2
  test("AC2: successful dump writes db.dump", () => {
    const r = sb.run("Dump database", { SESSION_POOLER_URL: POOLER });
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.work, "db.dump"))).toBe(true);
  });

  // EC1: libpq error text can echo connection-string fragments
  test("EC1: dump failure fails the step with a fixed message and no libpq text", () => {
    const r = sb.run("Dump database", {
      SESSION_POOLER_URL: POOLER,
      FAKE_PG_FAIL: "1",
    });
    failed(r, /pg_dump failed/);
    expect(r.out).toMatch(/pg_dump failed \(output suppressed\)/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret|leakyhost/);
  });
});

describe("environment preconditions", () => {
  // jq is a real dependency of the steps under test
  test("jq is on PATH", () => {
    expect(spawnSync("jq", ["--version"]).status).toBe(0);
  });
});

describe("step Validate dump (behavioural)", () => {
  // AC3
  test("AC3: a readable archive passes validation", () => {
    expect(sb.run("Validate dump").code).toBe(0);
  });

  // AC3
  test("AC3: pg_restore --list failure fails the job", () => {
    failed(
      sb.run("Validate dump", { FAKE_PG_RESTORE_FAIL: "1" }),
      /pg_restore: error/,
    );
  });
});

describe("step Heartbeat (behavioural)", () => {
  const URL_ = "https://hc.example.test/ping/abc-123";

  // AC7
  test("AC7: success calls the healthchecks URL with fail-fast flags", () => {
    expect(sb.run("Heartbeat", { HEALTHCHECKS_URL: URL_ }).code).toBe(0);
    const log = readFileSync(sb.curlLog, "utf8");
    expect(log).toContain(URL_);
    expect(log).toMatch(/-fsS/);
    // without a timeout and retries a hung curl eats the whole job timeout
    expect(log).toMatch(/-m \d+/);
    expect(log).toMatch(/--retry \d+/);
  });

  // AC7
  test("AC7: curl failure fails the step", () => {
    failed(
      sb.run("Heartbeat", { HEALTHCHECKS_URL: URL_, FAKE_CURL_FAIL: "1" }),
      /curl: \(22\)/,
    );
  });

  // P2 fix: trailing newline in HEALTHCHECKS_URL secret is caught early
  test("HEALTHCHECKS_URL with trailing newline is rejected before curl", () => {
    failed(
      sb.run("Heartbeat", { HEALTHCHECKS_URL: URL_ + "\n" }),
      /HEALTHCHECKS_URL contains whitespace/,
    );
  });
});

describe("step Encrypt dump (behavioural)", () => {
  const STEP = "Encrypt dump";
  const withDump = () =>
    writeFileSync(join(sb.work, "db.dump"), "PGDMP-stub-content");

  // AC4
  test("AC4: an age1 public key encrypts, produces a non-empty db.dump.age and removes db.dump", () => {
    withDump();
    const r = sb.run(STEP, { BACKUP_PUBLIC_KEY: "age1examplepublickey" });
    expect(r.code).toBe(0);
    expect(statSync(join(sb.work, "db.dump.age")).size).toBeGreaterThan(0);
    expect(existsSync(join(sb.work, "db.dump"))).toBe(false);
  });

  // age itself failing must fail the step
  test("AC4: age exiting non-zero fails the step", () => {
    withDump();
    failed(
      sb.run(STEP, {
        BACKUP_PUBLIC_KEY: "age1examplepublickey",
        FAKE_AGE_FAIL: "1",
      }),
      /age: error/,
    );
  });

  // An empty db.dump.age must be caught by the non-empty guard
  test("AC4: an empty db.dump.age fails the step and keeps db.dump", () => {
    withDump();
    failed(
      sb.run(STEP, {
        BACKUP_PUBLIC_KEY: "age1examplepublickey",
        FAKE_AGE_EMPTY: "1",
      }),
      /Encrypted file is empty/,
    );
    expect(existsSync(join(sb.work, "db.dump"))).toBe(true);
  });

  // Pasting the AGE-SECRET-KEY private key into the wrong secret must fail loudly and early
  test("a pasted AGE-SECRET-KEY private key fails early, without echoing it", () => {
    withDump();
    const r = sb.run(STEP, { BACKUP_PUBLIC_KEY: "AGE-SECRET-KEY-1QQQEXAMPLE" });
    failed(r, /must be an age public key/);
    expect(existsSync(join(sb.work, "db.dump.age"))).toBe(false);
    expect(r.out).not.toMatch(/AGE-SECRET-KEY/);
  });

  // An empty key must never reach age
  test("an empty BACKUP_PUBLIC_KEY fails", () => {
    withDump();
    failed(
      sb.run(STEP, { BACKUP_PUBLIC_KEY: "" }),
      /must be an age public key/,
    );
  });
});

describe("slips steps (behavioural)", () => {
  const DL = "Download new slips";
  const UL = "Upload slips";
  const PRIV = "cs-prod-private";

  const seed = () => {
    sb.put(PRIV, "slips/secret-slip-abc123.jpg", "new1", 1);
    sb.put(PRIV, "slips/sub/secret-slip-def456.pdf", "new2", 47);
    sb.put(PRIV, "slips/secret-slip-old789.jpg", "old", 100);
    sb.put(PRIV, "documents/not-a-slip.pptx", "doc", 1);
  };

  // AC6
  test("AC6: only slips modified within slips_hours are copied to slips/YYYY-MM-DD/", () => {
    seed();
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
    expect(sb.list(BK)).toEqual([
      `slips/${TODAY}/secret-slip-abc123.jpg`,
      `slips/${TODAY}/sub/secret-slip-def456.pdf`,
    ]);
    expect(
      sb.read(BK, `slips/${TODAY}/secret-slip-abc123.jpg`).toString(),
    ).toBe("new1");
  });

  // AC6
  test("AC6: slips_hours is honoured (1h window excludes a 3h-old object)", () => {
    sb.put(PRIV, "slips/recent.jpg", "r", 0.5);
    sb.put(PRIV, "slips/three-hours.jpg", "t", 3);
    expect(sb.run(DL, { SLIPS_HOURS: "1" }).code).toBe(0);
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
    expect(sb.list(BK)).toEqual([`slips/${TODAY}/recent.jpg`]);
  });

  // AC6
  test("AC6: zero matching objects exits 0 and uploads nothing", () => {
    sb.put(PRIV, "slips/old.jpg", "old", 200);
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
    expect(sb.list(BK)).toEqual([]);
  });

  // AC6
  test("AC6: an empty source bucket (no slips at all) exits 0", () => {
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
    expect(sb.list(BK)).toEqual([]);
  });

  // AC6
  test("AC6: existing objects in the backup bucket are never removed", () => {
    sb.put(BK, "slips/2026-12-01/kept.jpg", "kept", 500);
    seed();
    sb.run(DL, { SLIPS_HOURS: "48" });
    sb.run(UL, { BACKUP_DATE: TODAY });
    expect(sb.has(BK, "slips/2026-12-01/kept.jpg")).toBe(true);
  });

  // AC6 / security
  test("AC6: slip object keys are never printed to stdout/stderr", () => {
    seed();
    const a = sb.run(DL, { SLIPS_HOURS: "48" });
    const b = sb.run(UL, { BACKUP_DATE: TODAY });
    for (const r of [a, b]) {
      expect(r.out).not.toMatch(/secret-slip/);
    }
  });

  // Real awscli v2 prints LastModified with a +00:00 offset, with or without fractional seconds
  test.each(["iso", "offset", "offset-frac"])(
    "AC6: slips filter works with LastModified format %s",
    (fmt) => {
      seed();
      expect(sb.run(DL, { SLIPS_HOURS: "48", FAKE_LM_FORMAT: fmt }).code).toBe(
        0,
      );
      expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
      expect(sb.list(BK)).toEqual([
        `slips/${TODAY}/secret-slip-abc123.jpg`,
        `slips/${TODAY}/sub/secret-slip-def456.pdf`,
      ]);
    },
  );

  // aws prints the object key on failure, so the failure path is tested, not only success
  test("AC6/security: download failure fails the step and logs no object key", () => {
    seed();
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_AWS_FAIL: "slipread" });
    failed(r, /Slip download failed/);
    expect(r.out).not.toMatch(/secret-slip|slips\/|s3:\/\/|cs-prod-private/);
  });

  // Same for the upload
  test("AC6/security: upload failure fails the step and logs no object key", () => {
    seed();
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    const r = sb.run(UL, { BACKUP_DATE: TODAY, FAKE_AWS_FAIL: "slipwrite" });
    failed(r, /Slip upload failed/);
    expect(r.out).not.toMatch(/secret-slip|slips\/|s3:\/\/|cs-prod-backups/);
  });

  // Directory placeholder keys are skipped silently, and spaces and unicode must survive
  test("AC6: directory placeholder keys are skipped silently, spaces and unicode survive", () => {
    sb.put(PRIV, "slips/my slip \u00fc-\u20ac.jpg", "uni", 1);
    const r = sb.run(DL, {
      SLIPS_HOURS: "48",
      FAKE_EXTRA_KEYS: JSON.stringify(["slips/", "slips/sub/"]),
    });
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe("Slips download step finished");
    expect(sb.log().join("\n")).not.toMatch(
      /cp s3:\/\/cs-prod-private\/slips\/(sub\/)? /,
    );
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
    expect(sb.list(BK)).toEqual([`slips/${TODAY}/my slip \u00fc-\u20ac.jpg`]);
  });

  // Real awscli may print nothing at all for an empty listing
  test("AC6: an empty (no output) source listing exits 0", () => {
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_LIST_EMPTY: "1" });
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe("Slips download step finished");
  });

  const BADKEYS = JSON.stringify([
    "slips/../../../evil.txt",
    "slips//abs.txt",
    "slips/a\nb.jpg",
  ]);
  const GOOD = [
    `slips/${TODAY}/secret-slip-abc123.jpg`,
    `slips/${TODAY}/sub/secret-slip-def456.pdf`,
  ];

  // A rejected key must not discard the same night's good slips, and must still
  // fail the job (in the final step) so the heartbeat stays silent
  test("AC6/security: a run with bad keys uploads the good slips AND still fails the job", () => {
    seed();
    const d = sb.run(DL, { SLIPS_HOURS: "48", FAKE_EXTRA_KEYS: BADKEYS });
    expect(d.code).toBe(0);
    expect(d.out).not.toMatch(/evil|abs\.txt|b\.jpg/);
    const u = sb.run(UL, { BACKUP_DATE: TODAY });
    expect(u.code).toBe(0);
    expect(sb.list(BK)).toEqual(GOOD);
    const f = sb.run("Fail on rejected slips");
    failed(f, /rejected as unsafe/);
    expect(f.out).toMatch(/2 traversal, 1 newline/);
    expect(f.out).not.toMatch(/evil|abs\.txt|b\.jpg|secret-slip/);
  });

  test("AC6/security: rejected keys are never fetched or written outside slips-staging", () => {
    seed();
    sb.run(DL, { SLIPS_HOURS: "48", FAKE_EXTRA_KEYS: BADKEYS });
    const log = sb.log().join("\n");
    expect(log).not.toMatch(/evil\.txt|abs\.txt|b\.jpg/);
    expect(existsSync(join(sb.root, "evil.txt"))).toBe(false);
    expect(existsSync(join(sb.work, "evil.txt"))).toBe(false);
  });

  // The guard is deliberately broader than a traversal: a legitimate ".." name
  // is not copied, and that must fail the run rather than silently lose the slip
  test("AC6/security: a legitimate key containing .. is not copied and fails the final step", () => {
    sb.put(PRIV, "slips/order-1/receipt..final.jpg", "x", 1);
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    failed(sb.run("Fail on rejected slips"), /1 traversal, 0 newline/);
  });

  test("AC6: with no rejected key the final step passes", () => {
    seed();
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    const f = sb.run("Fail on rejected slips");
    expect(f.code).toBe(0);
    expect(f.out).toMatch(/No slip keys were rejected/);
  });

  // An empty listing makes jq print nothing, so the skip counter must default to 0
  test("AC6: an empty listing leaves the skip counter at 0 and passes", () => {
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_LIST_EMPTY: "1" });
    expect(r.code).toBe(0);
    expect(r.out).not.toMatch(/integer expression|unbound variable/);
    expect(sb.run("Fail on rejected slips").code).toBe(0);
  });

  // The repo is public: logs must not leak daily volumes
  test("security: slips steps log no counts or object names on success", () => {
    seed();
    const a = sb.run(DL, { SLIPS_HOURS: "48" });
    const b = sb.run(UL, { BACKUP_DATE: TODAY });
    expect(a.out.trim()).toBe("Slips download step finished");
    expect(b.out.trim()).toBe("Slips copied: yes");
  });

  // A working backup and a silently empty one must not read identically
  test("Upload slips says whether anything was copied (no when the window is empty)", () => {
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).out.trim()).toBe(
      "Slips copied: no",
    );
  });

  // A leading zero is not valid JSON; the step's own check must reject it
  // with its own message, before jq's --argjson sees it
  test("slips_hours with a leading zero (048) is rejected by the step's own message, not jq", () => {
    seed();
    const r = sb.run(DL, { SLIPS_HOURS: "048" });
    failed(r, /slips_hours must be a number/);
    expect(r.out).not.toMatch(/Invalid numeric literal|jq:/);
  });

  // Pins the stale-marker defence: a marker left in the work dir by an earlier
  // run must not fail a clean run
  test("a stale slips-rejected.txt from an earlier run does not fail a clean run", () => {
    writeFileSync(join(sb.work, "slips-rejected.txt"), "9 traversal, 9 newline");
    seed();
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    const f = sb.run("Fail on rejected slips");
    expect(f.code).toBe(0);
    expect(f.out).toMatch(/No slip keys were rejected/);
  });

  // The marker must be written for a newline-only rejection too
  test("AC6/security: a newline-only bad key writes the marker and fails the final step", () => {
    seed();
    const d = sb.run(DL, {
      SLIPS_HOURS: "48",
      FAKE_EXTRA_KEYS: JSON.stringify(["slips/a\nb.jpg"]),
    });
    expect(d.code).toBe(0);
    const f = sb.run("Fail on rejected slips");
    failed(f, /rejected as unsafe/);
    expect(f.out).toMatch(/0 traversal, 1 newline/);
  });

  // On the cron path inputs.slips_hours is empty, so the default must come from the expression
  test("an empty SLIPS_HOURS fails loudly (default must come from the expression)", () => {
    seed();
    failed(sb.run(DL, { SLIPS_HOURS: "" }), /slips_hours must be a number/);
  });

  // AC6
  test("AC6: a failing slips download fails the step", () => {
    seed();
    failed(
      sb.run(DL, { SLIPS_HOURS: "48", FAKE_AWS_FAIL: "list" }),
      /ListObjectsV2/,
    );
  });

  // P2 fix: pagination — >1000 objects
  test("paginated listing: all slips across two pages are staged", () => {
    // 5 slip files; stub returns 2 per page so the loop fires 3 times
    const PRIV_ = "cs-prod-private";
    for (let i = 1; i <= 5; i++) {
      sb.put(PRIV_, `slips/order-${i}.pdf`, `slip-${i}`, 1);
    }
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_PAGINATED_SLIPS: "1" });
    expect(r.code).toBe(0);
    for (let i = 1; i <= 5; i++) {
      expect(existsSync(join(sb.work, `slips-staging/order-${i}.pdf`)),
        `order-${i}.pdf staged`).toBe(true);
    }
  });
});

describe('step "Prune old backups" (S-116, behavioural)', () => {
  const STEP = "Prune old backups";

  const prune = (date = TODAY, extra: Record<string, string> = {}) =>
    sb.run(STEP, {
      BACKUP_DATE: date,
      DAILY_DAYS: "15",
      WEEKLY_DAYS: "63",
      MONTHLY_DAYS: "400",
      ...extra,
    });

  // A dump and its sidecar
  const pair = (tier: string, date: string) => [
    `${tier}/${date}.dump.age`,
    `${tier}/${date}.json`,
  ];
  const seedKeys = (...keys: string[]) => {
    for (const k of keys) sb.put(BK, k, "x");
  };
  const seedPairs = (tier: string, ...dates: string[]) => {
    for (const d of dates) seedKeys(...pair(tier, d));
  };
  const calls = (cmd: string) =>
    sb.log().filter((l) => l.startsWith(`s3api ${cmd} `));
  const deletedKeys = () =>
    calls("delete-objects")
      .flatMap((l) => {
        const m = /--delete (.*)$/.exec(l);
        if (!m) return [];
        return JSON.parse(m[1]).Objects.map((o: { Key: string }) => o.Key);
      })
      .sort();
  const listedPrefixes = () =>
    calls("list-objects-v2").map(
      (l) => /--prefix (\S+)/.exec(l)?.[1] ?? "(no prefix)",
    );
  const succeeded = (r: { code: number | null; out: string }) =>
    expect(r.code, r.out).toBe(0);
  const crashed = (r: { code: number | null; out: string }) => {
    expect(r.code).not.toBe(0);
    expect(r.code).not.toBe(127);
    expect(r.out).not.toMatch(/unsupported command|command not found/);
  };

  // AC1, AC2: delete when key date <= BACKUP_DATE - N days (N dates are kept)
  test.each([
    ["AC1", "daily", 15, 15, "2026-12-08", "2026-12-07", "2026-12-06"],
    ["AC2", "weekly", 9, 63, "2026-10-21", "2026-10-20", "2026-10-19"],
    ["AC2", "monthly", 13, 400, "2025-11-18", "2025-11-17", "2025-11-16"],
  ])(
    "%s: %s/ keeps %i copies: an object exactly %i days old is deleted, a newer one is kept",
    (_ac, tier, _copies, _days, kept, atCutoff, older) => {
      seedPairs(tier, TODAY, kept, atCutoff, older);
      succeeded(prune());
      expect(sb.list(BK)).toEqual(
        [...pair(tier, kept), ...pair(tier, TODAY)].sort(),
      );
      expect(deletedKeys()).toEqual(
        [...pair(tier, older), ...pair(tier, atCutoff)].sort(),
      );
    },
  );

  // AC1: the sidecar goes with its dump
  test("AC1: the .json sidecar is deleted together with its .dump.age", () => {
    seedPairs("daily", TODAY, "2026-11-01");
    succeeded(prune());
    expect(sb.has(BK, "daily/2026-11-01.dump.age")).toBe(false);
    expect(sb.has(BK, "daily/2026-11-01.json")).toBe(false);
    expect(sb.list(BK)).toEqual(pair("daily", TODAY).sort());
  });

  test("allowlist: unrecognised keys, a junk date and newline keys are left alone and the step succeeds", () => {
    const others = [
      "daily/README.txt",
      "daily/2026-13-45.json",
      "daily/notes/2026-01-01.dump.age",
      "daily/2000-01-03.dump.age.bak",
      "daily/2000-01-01.json\n",
      "daily/junk\ndaily/2000-01-02.dump.age",
    ];
    seedKeys(...others);
    seedPairs("daily", TODAY, "2026-11-01");
    succeeded(prune());
    for (const k of others) expect(sb.has(BK, k), JSON.stringify(k)).toBe(true);
    expect(deletedKeys()).toEqual(pair("daily", "2026-11-01").sort());
  });

  // Repo logs are public and a stray object name could carry personal data
  test("security: skipped keys are reported as a count, never by name", () => {
    seedKeys(
      "daily/PRIVATE-a.txt",
      "daily/PRIVATE-b.txt",
      "daily/PRIVATE-c.txt",
      "daily/PRIVATE-d.txt",
      "daily/notes/PRIVATE-e.dump.age",
      "daily/2000-01-01-PRIVATE-f.json",
      "daily/PRIVATE-g\nPRIVATE-h",
    );
    seedPairs("daily", TODAY);
    const r = prune();
    succeeded(r);
    expect(r.out).not.toMatch(/PRIVATE/);
    expect(r.out).toMatch(/^(?=.*skip)(?=.*\b7\b).*$/im);
  });

  // slips/ belongs to S-139
  test("security: slips/ objects survive, including a decoy that contains daily/", () => {
    const slips = [
      "slips/2026-01-01/a.jpg",
      "slips/2000-01-01/daily/2000-01-01.dump.age",
    ];
    seedKeys(...slips);
    seedPairs("daily", TODAY, "2026-11-01");
    succeeded(prune());
    for (const k of slips) expect(sb.has(BK, k), k).toBe(true);
    expect(deletedKeys()).toEqual(pair("daily", "2026-11-01").sort());
  });

  test("security: slips/ keys that appear in a tier listing are never passed to delete-objects", () => {
    seedPairs("daily", TODAY, "2026-11-01");
    succeeded(
      prune(TODAY, {
        FAKE_EXTRA_KEYS: JSON.stringify([
          "slips/2000-01-01/a.jpg",
          "slips/2000-01-01.dump.age",
          "slips/2000-01-01/daily/2000-01-01.dump.age",
        ]),
      }),
    );
    expect(deletedKeys()).toEqual(pair("daily", "2026-11-01").sort());
  });

  test("security: exactly the daily/, weekly/ and monthly/ prefixes are listed, never slips/", () => {
    seedKeys("slips/2000-01-01/a.jpg");
    succeeded(prune());
    expect(listedPrefixes().sort()).toEqual(["daily/", "monthly/", "weekly/"]);
    for (const l of calls("list-objects-v2"))
      expect(l).toContain(`--bucket ${BK}`);
  });

  test.each(["daily", "weekly", "monthly"])(
    "guard: the newest dump in %s/ is never deleted, even when every object is past the window",
    (tier) => {
      seedPairs(tier, "2024-01-01", "2024-02-01");
      succeeded(prune());
      expect(sb.list(BK)).toEqual(pair(tier, "2024-02-01").sort());
    },
  );

  test("guard: an orphan .json sidecar does not become the protected date", () => {
    seedPairs("daily", "2026-01-01", "2026-02-01");
    seedKeys("daily/2026-12-20.json");
    succeeded(prune());
    expect(sb.list(BK)).toEqual(
      [...pair("daily", "2026-02-01"), "daily/2026-12-20.json"].sort(),
    );
  });

  test("guard: a future-dated dump does not absorb the protection", () => {
    seedPairs("daily", "2026-01-01", "2026-02-01");
    seedKeys("daily/2099-01-01.dump.age");
    succeeded(prune());
    expect(sb.list(BK)).toEqual(
      [...pair("daily", "2026-02-01"), "daily/2099-01-01.dump.age"].sort(),
    );
  });

  test("EC1: a list error fails the step and deletes nothing", () => {
    seedPairs("daily", TODAY, "2026-11-01");
    crashed(prune(TODAY, { FAKE_AWS_FAIL: "list" }));
    expect(calls("list-objects-v2").length).toBeGreaterThan(0);
    expect(calls("delete-objects")).toEqual([]);
  });

  test("EC1: a delete error fails the step", () => {
    seedPairs("daily", TODAY, "2026-11-01");
    crashed(prune(TODAY, { FAKE_AWS_FAIL: "delete" }));
    expect(calls("delete-objects").length).toBeGreaterThan(0);
  });

  test.each(["", "2026-13-01", "notadate"])(
    "fail closed: BACKUP_DATE %j fails the step and deletes nothing",
    (date) => {
      seedPairs("daily", "2020-01-01", "2020-02-01");
      crashed(prune(date));
      expect(calls("delete-objects")).toEqual([]);
    },
  );

  test.each([
    ["{}", {}],
    ["no output at all", { FAKE_LIST_EMPTY: "1" }],
  ] as [string, Record<string, string>][])(
    "an empty listing (%s) succeeds and deletes nothing",
    (_label, env) => {
      succeeded(prune(TODAY, env));
      expect(calls("list-objects-v2")).toHaveLength(3);
      expect(calls("delete-objects")).toEqual([]);
    },
  );

  test("EC2: the daily copy of a date is deleted and its weekly copy survives", () => {
    seedPairs("daily", TODAY, "2026-11-29");
    seedPairs("weekly", "2026-12-20", "2026-11-29");
    succeeded(prune());
    expect(sb.list(BK, "daily/")).toEqual(pair("daily", TODAY).sort());
    expect(sb.list(BK, "weekly/")).toEqual(
      [...pair("weekly", "2026-11-29"), ...pair("weekly", "2026-12-20")].sort(),
    );
  });

  test("EC2: the weekly copy of a date is deleted and its monthly copy survives", () => {
    seedPairs("weekly", "2026-12-20", "2026-03-01");
    seedPairs("monthly", "2026-12-01", "2026-03-01");
    succeeded(prune());
    expect(sb.list(BK, "weekly/")).toEqual(pair("weekly", "2026-12-20").sort());
    expect(sb.list(BK, "monthly/")).toEqual(
      [...pair("monthly", "2026-03-01"), ...pair("monthly", "2026-12-01")].sort(),
    );
  });

  test.each([
    ["a month boundary", "2027-03-10", "2027-02-23", "2027-02-24"],
    ["a year boundary", "2027-01-05", "2026-12-21", "2026-12-22"],
    ["a leap day", "2028-03-15", "2028-02-29", "2028-03-01"],
  ])("AC1: the cutoff is correct across %s", (_label, today, gone, kept) => {
    seedPairs("daily", today, kept, gone);
    succeeded(prune(today));
    expect(sb.list(BK)).toEqual(
      [...pair("daily", kept), ...pair("daily", today)].sort(),
    );
  });

  // A tier is meant to stay near its retention count, but list-objects-v2
  // itself caps a page at 1000 keys regardless — the listing loop must keep
  // paging until IsTruncated is false, or keys on later pages are invisible
  // to pruning.
  test("pagination: keys on a later listing page are still pruned", () => {
    // TODAY + 3 older dates = 8 keys; the stub's paginated mode pages 2 keys
    // at a time, so this spans 4 pages for daily/ alone.
    seedPairs("daily", TODAY, "2026-12-08", "2026-12-07", "2026-12-06");
    succeeded(prune(TODAY, { FAKE_PAGINATED_SLIPS: "1" }));
    expect(
      calls("list-objects-v2").filter((l) => l.includes("--prefix daily/"))
        .length,
    ).toBeGreaterThan(1);
    expect(sb.list(BK)).toEqual(
      [...pair("daily", "2026-12-08"), ...pair("daily", TODAY)].sort(),
    );
    expect(deletedKeys()).toEqual(
      [...pair("daily", "2026-12-06"), ...pair("daily", "2026-12-07")].sort(),
    );
  });

  // jq's max of an empty array is null. A tier with zero .dump.age keys (only
  // orphan .json sidecars) must not let day != null short-circuit to "doomed":
  // fail safe and delete nothing that run instead.
  test("guard: a tier with no .dump.age at all deletes nothing, fail safe", () => {
    seedKeys("daily/2020-01-01.json", "daily/2020-01-02.json");
    succeeded(prune());
    expect(sb.list(BK)).toEqual(
      ["daily/2020-01-01.json", "daily/2020-01-02.json"].sort(),
    );
    expect(deletedKeys()).toEqual([]);
  });

  test("the prune step deletes a tier's doomed keys in one batch call, not one per key", () => {
    seedPairs("daily", TODAY, "2026-11-01", "2026-10-01");
    succeeded(prune());
    expect(calls("delete-objects")).toHaveLength(1);
  });

  // delete-objects accepts at most 1000 keys per call. 502 ancient pairs =
  // 1004 keys; one pair (the newest) is protected, leaving exactly 1002
  // doomed keys — just past the 1000 boundary, so this must chunk into 2 calls.
  test("more than 1000 doomed keys are deleted across multiple chunked batch calls", () => {
    const ancientDates = Array.from({ length: 502 }, (_, i) => {
      const d = new Date(Date.UTC(2000, 0, 1) + i * 86_400_000);
      return d.toISOString().slice(0, 10);
    });
    seedPairs("daily", ...ancientDates);
    succeeded(prune());
    const batches = calls("delete-objects");
    expect(batches).toHaveLength(2);
    expect(deletedKeys()).toHaveLength(1002);
    for (const line of batches) {
      const m = /--delete (.*)$/.exec(line);
      const count = JSON.parse(m![1]).Objects.length;
      expect(count).toBeLessThanOrEqual(1000);
    }
  });
});

describe('step "Prune old backups" (S-116, counts and monthly retention)', () => {
  const prune = (date: string) =>
    sb.run("Prune old backups", {
      BACKUP_DATE: date,
      DAILY_DAYS: "15",
      WEEKLY_DAYS: "63",
      MONTHLY_DAYS: "400",
    });
  const seed = (...keys: string[]) => {
    for (const k of keys) sb.put(BK, k, "x");
  };

  // Without counts, a night that prunes nothing looks the same as a correct one
  test("each tier logs how many keys were listed, deleted and skipped, and no key name", () => {
    seed(
      `daily/${TODAY}.dump.age`,
      `daily/${TODAY}.json`,
      "daily/2026-11-01.dump.age",
      "daily/2026-11-01.json",
      "daily/README.txt",
      `weekly/${TODAY}.dump.age`,
      `weekly/${TODAY}.json`,
    );
    const r = prune(TODAY);
    expect(r.code, r.out).toBe(0);
    expect(r.out.trim().split("\n")).toEqual([
      "Pruned daily/: listed 5, deleted 2, skipped 1 unrecognised",
      "Pruned weekly/: listed 2, deleted 0, skipped 0 unrecognised",
      "Pruned monthly/: listed 0, deleted 0, skipped 0 unrecognised",
    ]);
    expect(r.out).not.toMatch(/README|\.dump|\.json|\d{4}-\d{2}-\d{2}/);
  });

  // A 400-day window can hold 14 first-of-months, not only 13
  test("AC2: monthly/ keeps 14 first-of-months when today is 2027-01-01", () => {
    // 2025-10-01 to 2027-01-01
    const series = Array.from({ length: 16 }, (_, i) =>
      new Date(Date.UTC(2025, 9 + i, 1)).toISOString().slice(0, 10),
    );
    seed(...series.map((d) => `monthly/${d}.dump.age`));
    const r = prune("2027-01-01");
    expect(r.code, r.out).toBe(0);
    const kept = sb.list(BK, "monthly/");
    expect(kept).toHaveLength(14);
    expect(kept).toEqual(series.slice(2).map((d) => `monthly/${d}.dump.age`));
    expect(kept[0]).toBe("monthly/2025-12-01.dump.age");
  });
});

// The lifecycle JSON in the run book is applied by hand to the production bucket,
// and applying it replaces the whole configuration.
describe("run book lifecycle configuration (S-116)", () => {
  type Rule = {
    Status?: string;
    Filter?: { Prefix?: string };
    Expiration?: { Days?: number };
    AbortIncompleteMultipartUpload?: { DaysAfterInitiation?: number };
  };
  const rules = (): Rule[] => {
    const doc = readFileSync(
      join(process.cwd(), "docs/ops/backup-setup.md"),
      "utf8",
    );
    const section = /^## 12\.[\s\S]*?(?=^## |$(?![\s\S]))/m.exec(doc)?.[0] ?? "";
    const blocks = [...section.matchAll(/```json\n([\s\S]*?)```/g)];
    expect(blocks, "one json block in section 12").toHaveLength(1);
    return JSON.parse(blocks[0][1]).Rules;
  };
  const DATED = ["daily/", "monthly/", "weekly/"];

  test("only daily/, weekly/ and monthly/ expire; the empty prefix only aborts uploads; slips/ is not named", () => {
    const all = rules();
    const expiring = all.filter((r) => JSON.stringify(r).includes("Expiration"));
    expect(expiring.map((r) => r.Filter?.Prefix).sort()).toEqual(DATED);
    const wholeBucket = all.filter((r) => !DATED.includes(r.Filter?.Prefix ?? ""));
    expect(wholeBucket).toHaveLength(1);
    expect(wholeBucket[0].Filter).toEqual({ Prefix: "" });
    expect(wholeBucket[0]).toHaveProperty("AbortIncompleteMultipartUpload");
    expect(JSON.stringify(wholeBucket[0])).not.toMatch(/Expiration/);
    expect(JSON.stringify(all)).not.toMatch(/slips/);
  });

  // A disabled rule would silently turn that expiry off
  test("every rule is Enabled", () => {
    const all = rules();
    expect(all.length).toBeGreaterThan(0);
    for (const r of all) expect(r.Status, r.Filter?.Prefix).toBe("Enabled");
  });

  // S-006 AC7
  test("the empty-prefix rule aborts incomplete multipart uploads after 1 day", () => {
    const whole = rules().find((r) => r.Filter?.Prefix === "");
    expect(whole?.AbortIncompleteMultipartUpload?.DaysAfterInitiation).toBe(1);
  });

  test("the expiry Days match DAILY_DAYS, WEEKLY_DAYS and MONTHLY_DAYS in backup.yml", () => {
    const env = stepByName("Prune old backups").env ?? {};
    const days = Object.fromEntries(
      rules()
        .filter((r) => r.Expiration)
        .map((r) => [r.Filter?.Prefix, r.Expiration?.Days]),
    );
    expect(days).toEqual({
      "daily/": Number(env.DAILY_DAYS),
      "weekly/": Number(env.WEEKLY_DAYS),
      "monthly/": Number(env.MONTHLY_DAYS),
    });
  });
});

// The repo is public: filled-in key files must be ignored, the template must not be
describe("gitignore for backup key files (S-116)", () => {
  // --no-index resolves paths that do not exist; -v names the file holding the rule,
  // so a developer's global ignore file cannot make this pass
  const check = (path: string) =>
    spawnSync("git", ["check-ignore", "--no-index", "-v", path], {
      cwd: process.cwd(),
      encoding: "utf8",
    });

  test.each([
    "docs/ops/backup-key.md",
    "key.txt",
    "keys.txt",
    "key.txt.age",
    "backup.agekey",
    "age-key1.txt",
    "backup-key-old.txt",
  ])("%s is ignored by the repo .gitignore", (path) => {
    const r = check(path);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^\.gitignore:/);
  });

  test("the committed template is not ignored", () => {
    expect(check("docs/ops/backup-key.md.template").status).toBe(1);
  });
});
