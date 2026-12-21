// @vitest-environment node
/**
 * S-115 — Nightly backup workflow (.github/workflows/backup.yml)
 *
 * Layer 1: structural checks on the parsed YAML.
 * Layer 2: behavioural checks — the `run:` text of individual steps is
 * extracted by step NAME and executed under bash against stub `aws`, `date`
 * and `sha256sum` executables backed by a fake-bucket directory.
 *
 * STEP CONTRACT the workflow must follow (names are exact):
 *   "Assert PostgreSQL client 15" env: PG_BIN (job-level, /usr/lib/postgresql/15/bin)
 *   "Check server version"       env: PG_BIN, SESSION_POOLER_URL; all pg tools called as "$PG_BIN/<tool>"
 *   "Dump database"              env: PG_BIN, SESSION_POOLER_URL
 *   "Encrypt dump"               env: BACKUP_PUBLIC_KEY (must start with age1)
 *   "Compute dates and routing"  env: BACKUP_DATE (optional YYYY-MM-DD override)
 *                                writes to $GITHUB_OUTPUT: date, is_weekly, is_monthly
 *                                ("true"/"false"); uses `date -u -d "$D" +%u` / `+%d`
 *   "Check dump size"            env: BACKUP_BUCKET, BACKUP_DATE, SKIP_SIZE_CHECK,
 *                                MIN_BACKUP_BYTES; reads ./db.dump.age (use `wc -c <`)
 *   "Upload and verify"          env: BACKUP_BUCKET, BACKUP_DATE, IS_WEEKLY, IS_MONTHLY
 *   "Download new slips"         env: SLIPS_BUCKET, SLIPS_HOURS; writes ./slips-staging/<key minus "slips/">
 *   "Upload slips"               env: BACKUP_BUCKET, BACKUP_DATE; reads ./slips-staging/
 *   "Heartbeat"                  last step, uses $HEALTHCHECKS_URL
 *
 * aws CLI surface the stub supports (the workflow must stay inside it):
 *   aws s3 cp SRC DST          (s3://, local path, or "-"; s3->s3 allowed)
 *   aws s3api list-objects-v2 --bucket B --prefix P   (prints JSON, ignores
 *                                --query/--output; no matches prints "{}" so use
 *                                `jq '.Contents // []'`)
 *   aws s3api head-object --bucket B --key K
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

  // AC10
  test("AC10: job has a timeout-minutes", () => {
    expect(typeof job?.["timeout-minutes"]).toBe("number");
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
  test("AC7: HEALTHCHECKS_URL is only passed via env:, and no other step uses it", () => {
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

  // Review P0: pg_wrapper picks the newest client, so call PG15 by explicit path
  test("review P0: PG_BIN is the explicit PG15 directory and every pg tool is called through it", () => {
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

  // Review P0/P1: client assertion and server version check run before the dump
  test("review P0/P1: client-15 assertion and server version check precede the dump", () => {
    const idx = (n: string) => steps.findIndex((x) => x.name === n);
    expect(idx("Assert PostgreSQL client 15")).toBeGreaterThanOrEqual(0);
    expect(idx("Check server version")).toBeGreaterThanOrEqual(0);
    expect(idx("Assert PostgreSQL client 15")).toBeLessThan(
      idx("Dump database"),
    );
    expect(idx("Check server version")).toBeLessThan(idx("Dump database"));
  });

  // Review P1: libpq error text must never reach the log
  test("review P1: pg stderr goes to a file that is never printed", () => {
    expect(stepByName("Dump database").run).toMatch(/2>pg_dump\.err/);
    expect(stepByName("Check server version").run).toMatch(/2>pg_version\.err/);
    expect(stripComments(raw)).not.toMatch(
      /\b(cat|tail|head|less|more|grep)\b[^\n]*\.err\b/,
    );
  });

  // Review P1: aws failure output carries object keys
  test("review P1: slips steps drop aws stderr", () => {
    expect(stepByName("Download new slips").run).toMatch(
      /aws s3 cp[^\n]*2>\/dev\/null/,
    );
    expect(stepByName("Upload slips").run).toMatch(
      /aws s3 cp[^\n]*2>\/dev\/null/,
    );
  });

  // Review item 7: the || '48' default lives in the expression
  test("review 7: slips_hours default of 48 lives in the workflow expression", () => {
    expect(stepByName("Download new slips").env?.SLIPS_HOURS).toMatch(
      /inputs\.slips_hours\s*\|\|\s*'48'/,
    );
  });

  // Review item 1: TLS on the pooler connection
  test("review 1: PGSSLMODE=require on both steps that connect to Postgres", () => {
    for (const name of ["Check server version", "Dump database"]) {
      expect(stepByName(name).env?.PGSSLMODE, name).toBe("require");
    }
  });

  // Test-quality 1: the P0 fix must not regress to another client major
  test("quality 1: install step installs postgresql-client-15, the PGDG repo and age", () => {
    const run = stepByName("Install age and PostgreSQL client").run as string;
    expect(run).toMatch(/apt\.postgresql\.org/);
    expect(run).toMatch(/apt-get install[^\n]*\bpostgresql-client-15\b/);
    expect(run).toMatch(/apt-get install[^\n]*\bage\b/);
    expect(run).not.toMatch(/postgresql-client-(?!15\b)\d+/);
  });

  // Test-quality 2: the real floor must be meaningful
  test("quality 2: MIN_BACKUP_BYTES is defined in the workflow and is at least 10000", () => {
    const vals = [job?.env, ...steps.map((x) => x.env)]
      .map((e) => e?.MIN_BACKUP_BYTES)
      .filter((v) => v !== undefined);
    expect(vals.length).toBeGreaterThan(0);
    for (const v of vals) expect(Number(v)).toBeGreaterThanOrEqual(10000);
  });

  // Test-quality 3: step-to-step wiring (typos here silently disable features)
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
    Heartbeat: { HEALTHCHECKS_URL: "${{ secrets.HEALTHCHECKS_URL }}" },
  };
  test.each(Object.keys(WIRING))(
    "quality 3: step '%s' env wiring is exact",
    (name) => {
      const env = stepByName(name).env ?? {};
      for (const [k, v] of Object.entries(WIRING[name])) {
        expect(env[k], `${name}.${k}`).toBe(v);
      }
    },
  );

  // Test-quality 3
  test("quality 3: the dates step has id 'dates' and the job constants are the bucket names", () => {
    expect(stepByName("Compute dates and routing")).toMatchObject({
      id: "dates",
    });
    expect(job?.env?.BACKUP_BUCKET).toBe("cs-prod-backups");
    expect(job?.env?.SLIPS_BUCKET).toBe("cs-prod-private");
  });

  // Test-quality 4: failure semantics (EC1, EC3)
  test("quality 4: no continue-on-error and no if: on the job or any step", () => {
    expect(job).not.toHaveProperty("continue-on-error");
    expect(job).not.toHaveProperty("if");
    for (const x of steps) {
      expect(x, `step ${x.name}`).not.toHaveProperty("continue-on-error");
      expect(x, `step ${x.name}`).not.toHaveProperty("if");
    }
  });

  // AC6
  test("AC6: no --delete flag anywhere (slips are never mirrored/deleted)", () => {
    expect(stripComments(raw)).not.toMatch(/--delete\b/);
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
const VALUE = new Set(['--content-type','--metadata','--endpoint-url','--region','--profile','--exclude','--include','--cache-control','--bucket','--key','--prefix','--query','--output','--max-items']);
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
  console.log(JSON.stringify({ Contents })); process.exit(0);
}
if (svc === 's3api' && cmd === 'head-object') {
  if (fail.includes('head')) die('head failed', 254);
  const f = path.join(root, opt['--bucket'], opt['--key']);
  if (!fs.existsSync(f)) die('An error occurred (404) when calling the HeadObject operation: Not Found', 254);
  console.log(JSON.stringify({ ContentLength: fs.statSync(f).size })); process.exit(0);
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
if [ -n "$FAKE_PG_FAIL" ]; then echo 'connection to server at "leakyhost-FRAGMENT-pw" failed' >&2; exit 1; fi
n="$FAKE_PG_SERVER_NUM"; [ -z "$n" ] && n=150004
echo " $n"
`;
const PG_RESTORE_STUB = `#!/usr/bin/env bash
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

class Sandbox {
  root = mkdtempSync(join(tmpdir(), "cs-backup-test-"));
  bin = join(this.root, "bin");
  bucketRoot = join(this.root, "bucket");
  work = join(this.root, "work");
  pgBin = join(this.root, "pgbin");
  curlLog = join(this.root, "curl.log");
  ghOutput = join(this.root, "gh_output");
  awsLog = join(this.root, "aws.log");

  constructor() {
    mkdirSync(this.pgBin, { recursive: true });
    mkdirSync(this.bin, { recursive: true });
    for (const [n, c] of [
      ["pg_dump", PG_DUMP_STUB],
      ["psql", PSQL_STUB],
      ["pg_restore", PG_RESTORE_STUB],
    ]) {
      writeFileSync(join(this.pgBin, n), c);
      chmodSync(join(this.pgBin, n), 0o755);
    }
    writeFileSync(join(this.bin, "age"), AGE_STUB);
    chmodSync(join(this.bin, "age"), 0o755);
    writeFileSync(join(this.bin, "curl"), CURL_STUB);
    chmodSync(join(this.bin, "curl"), 0o755);
    for (const d of [this.bin, this.bucketRoot, this.work])
      mkdirSync(d, { recursive: true });
    for (const [n, c] of [
      ["aws", AWS_STUB],
      ["date", DATE_STUB],
      ["sha256sum", SHA_STUB],
    ]) {
      writeFileSync(join(this.bin, n), c);
      chmodSync(join(this.bin, n), 0o755);
    }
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
  log() {
    return readFileSync(this.awsLog, "utf8").split("\n").filter(Boolean);
  }

  run(stepName: string, env: Record<string, string> = {}) {
    const script = join(this.root, "step.sh");
    writeFileSync(script, stepByName(stepName).run as string);
    const childEnv: NodeJS.ProcessEnv = {
      PATH: `${this.bin}:${process.env.PATH}`,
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
    expect(sb.run(STEP, sizeEnv()).code).toBe(0);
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

  // Test-quality 9: real awscli may print nothing at all for an empty listing
  test("EC2: an empty (no output at all) listing is treated as the first run", () => {
    sb.dumpFile(2000);
    const r = sb.run(STEP, sizeEnv({ FAKE_LIST_EMPTY: "1" }));
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/first run/);
  });

  // Review item 5
  test("EC2: skip_size_check=true still enforces the absolute floor", () => {
    sb.put(BK, "daily/2026-12-21.json", sidecar(600));
    sb.dumpFile(500);
    const r = sb.run(STEP, sizeEnv({ SKIP_SIZE_CHECK: "true" }));
    failed(r, /absolute floor/);
  });

  // Review item 7: schedule path, inputs.* are empty strings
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

  // Test-quality 9: the default (no BACKUP_DATE) path uses today's UTC date
  test("AC5: with no BACKUP_DATE the date defaults to today (UTC)", () => {
    const before = new Date().toISOString().slice(0, 10);
    expect(sb.run(STEP).code).toBe(0);
    const after = new Date().toISOString().slice(0, 10);
    expect([before, after]).toContain(sb.outputs().date);
  });

  // Test-quality 9
  test("AC5: a malformed BACKUP_DATE is rejected", () => {
    failed(
      sb.run(STEP, { BACKUP_DATE: "22-12-2026" }),
      /Bad BACKUP_DATE format/,
    );
  });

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

  // Test-quality 6: S-123 relies on the sha256 in the sidecar
  test("AC5: sidecar sha256 is the real SHA-256 of db.dump.age", () => {
    expect(upload(TODAY, false, false).code).toBe(0);
    const side = JSON.parse(sb.read(BK, `daily/${TODAY}.json`).toString());
    const expected = createHash("sha256")
      .update(Buffer.alloc(3000, 1))
      .digest("hex");
    expect(side.sha256).toBe(expected);
  });

  // Test-quality 8: the sidecar PUT can fail
  test("EC3: a failed sidecar upload fails the step", () => {
    failed(
      upload(TODAY, false, false, {
        FAKE_AWS_FAIL: `cpfail:daily/${TODAY}.json`,
      }),
      /copy failed/,
    );
  });

  // Test-quality 8: tier copies can fail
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

describe("PostgreSQL client and server steps (behavioural)", () => {
  // Review P0
  test("review P0: client 15 passes the assertion", () => {
    expect(sb.run("Assert PostgreSQL client 15").code).toBe(0);
  });

  // Review P0
  test("review P0: a newer client (pg_wrapper picked 16) fails the assertion", () => {
    const r = sb.run("Assert PostgreSQL client 15", {
      FAKE_PG_CLIENT_VERSION: "16.3",
    });
    failed(r, /Expected pg_dump 15/);
    expect(r.out).toMatch(/15/);
  });

  // Review P1: server major check
  test("review P1: server major 15 passes", () => {
    const r = sb.run("Check server version", { SESSION_POOLER_URL: POOLER });
    expect(r.code).toBe(0);
  });

  // Review P1
  test("review P1: server major 17 fails with an actionable message", () => {
    const r = sb.run("Check server version", {
      SESSION_POOLER_URL: POOLER,
      FAKE_PG_SERVER_NUM: "170002",
    });
    failed(r, /PostgreSQL 17/);
    expect(r.out).toMatch(/PostgreSQL 17/);
    expect(r.out).toMatch(/postgresql-client-15/);
  });

  // Review P1: libpq error text can echo connection-string fragments
  test("review P1: server version failure does not echo libpq stderr", () => {
    const r = sb.run("Check server version", {
      SESSION_POOLER_URL: POOLER,
      FAKE_PG_FAIL: "1",
    });
    failed(r, /Could not read the server version/);
    expect(r.out).not.toMatch(/FRAGMENT|pw-secret|leakyhost/);
  });

  // AC2
  test("AC2: successful dump writes db.dump", () => {
    const r = sb.run("Dump database", { SESSION_POOLER_URL: POOLER });
    expect(r.code).toBe(0);
    expect(existsSync(join(sb.work, "db.dump"))).toBe(true);
  });

  // EC1 / review P1
  test("EC1/review P1: dump failure fails the step with a fixed message and no libpq text", () => {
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
  // Test-quality 10: jq is a real dependency of the steps under test
  test("quality 10: jq is on PATH", () => {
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
  });

  // AC7
  test("AC7: curl failure fails the step", () => {
    failed(
      sb.run("Heartbeat", { HEALTHCHECKS_URL: URL_, FAKE_CURL_FAIL: "1" }),
      /curl: \(22\)/,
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

  // Test-quality 5: age itself failing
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

  // Test-quality 5: the empty-output guard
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

  // Review item 6
  test("review 6: a pasted AGE-SECRET-KEY private key fails early, without echoing it", () => {
    withDump();
    const r = sb.run(STEP, { BACKUP_PUBLIC_KEY: "AGE-SECRET-KEY-1QQQEXAMPLE" });
    failed(r, /must be an age public key/);
    expect(existsSync(join(sb.work, "db.dump.age"))).toBe(false);
    expect(r.out).not.toMatch(/AGE-SECRET-KEY/);
  });

  // Review item 6
  test("review 6: an empty BACKUP_PUBLIC_KEY fails", () => {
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

  // Review item 8: real awscli v2 LastModified forms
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

  // Review item 4: the FAILURE path of aws prints the object key
  test("AC6/security: download failure fails the step and logs no object key", () => {
    seed();
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_AWS_FAIL: "slipread" });
    failed(r, /Slip download failed/);
    expect(r.out).not.toMatch(/secret-slip|slips\/|s3:\/\/|cs-prod-private/);
  });

  // Review item 4
  test("AC6/security: upload failure fails the step and logs no object key", () => {
    seed();
    expect(sb.run(DL, { SLIPS_HOURS: "48" }).code).toBe(0);
    const r = sb.run(UL, { BACKUP_DATE: TODAY, FAKE_AWS_FAIL: "slipwrite" });
    failed(r, /Slip upload failed/);
    expect(r.out).not.toMatch(/secret-slip|slips\/|s3:\/\/|cs-prod-backups/);
  });

  // Test-quality 11: directory placeholders and awkward names
  test("AC6: directory placeholder keys are skipped silently, spaces and unicode survive", () => {
    sb.put(PRIV, "slips/my slip \u00fc-\u20ac.jpg", "uni", 1);
    const r = sb.run(DL, {
      SLIPS_HOURS: "48",
      FAKE_EXTRA_KEYS: JSON.stringify(["slips/", "slips/sub/"]),
    });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/New slips downloaded: 1/);
    expect(r.out).toMatch(/Skipped unsafe keys: 0/);
    expect(sb.log().join("\n")).not.toMatch(
      /cp s3:\/\/cs-prod-private\/slips\/(sub\/)? /,
    );
    expect(sb.run(UL, { BACKUP_DATE: TODAY }).code).toBe(0);
    expect(sb.list(BK)).toEqual([`slips/${TODAY}/my slip \u00fc-\u20ac.jpg`]);
  });

  // Test-quality 9: no output at all from list-objects-v2
  test("AC6: an empty (no output) source listing exits 0", () => {
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_LIST_EMPTY: "1" });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/New slips downloaded: 0/);
  });

  // Review item 2: path-traversal guard on object keys
  test("AC6/security: keys with .., a leading / or a newline are skipped, counted and never fetched", () => {
    seed();
    const extras = JSON.stringify([
      "slips/../../../evil.txt",
      "slips//abs.txt",
      "slips/a\nb.jpg",
    ]);
    const r = sb.run(DL, { SLIPS_HOURS: "48", FAKE_EXTRA_KEYS: extras });
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/Skipped unsafe keys: 3/);
    expect(r.out).toMatch(/New slips downloaded: 2/);
    const log = sb.log().join("\n");
    expect(log).not.toMatch(/evil\.txt|abs\.txt|b\.jpg/);
    expect(existsSync(join(sb.root, "evil.txt"))).toBe(false);
    expect(existsSync(join(sb.work, "evil.txt"))).toBe(false);
  });

  // Review item 7: schedule path, inputs.slips_hours is empty
  test("review 7: an empty SLIPS_HOURS fails loudly (default must come from the expression)", () => {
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
});
