/**
 * Review Guard trust logic (L-002).
 *
 * The guard decides whether a story PR may merge. Until now every check on it was
 * done by hand against live runs, and a hand probe that exercised only one branch
 * is exactly how a bug that would have locked `dev` for everyone survived a round
 * of review. These tests drive the real script out of the workflow file with a
 * mocked GitHub client, so each branch is exercised on every run.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, test, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { parse as parseYaml } from 'yaml';

const WORKFLOW = join(process.cwd(), '.github/workflows/require-review.yml');

function stepScript(stepName: string): string {
  const doc = parseYaml(readFileSync(WORKFLOW, 'utf8')) as {
    jobs: Record<string, { steps: Array<{ name: string; with?: { script?: string } }> }>;
  };
  const steps = doc.jobs['check-review'].steps;
  const step = steps.find((s) => s.name === stepName);
  if (!step?.with?.script) throw new Error(`step not found in workflow: ${stepName}`);
  return step.with.script;
}

const approvalScript = () => stepScript('Require approval on HEAD');
const docsScript = () => stepScript('Check if review required');

// The guard logs its reasoning, which is useful in a workflow run and pure noise
// in a 4 000-test suite — it drowned the check.sh summary. Silenced here; the
// assertions below are on behaviour, not on the log lines.
let logSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  logSpy.mockRestore();
});

const HEAD = 'cf222a02227b2d21a5918dcef831c4d2b0566999';
const AUTHOR = 'author-user';

type Entry = {
  state?: string;
  submitted_at?: string;
  id?: number;
  commit_id?: string;
  body?: string;
  user: { login: string } | null;
};

function run(opts: {
  reviews?: Entry[];
  comments?: Entry[];
  perms?: Record<string, string>;
  permError?: boolean;
  eventName?: string;
  isPullRequest?: boolean;
  /** pulls.get itself throws (e.g. a transient API failure) — not a permission
   *  lookup failure. Used to prove the step does not swallow the error. */
  prGetThrows?: boolean;
}): Promise<{ core: { setFailed: Mock }; calls: string[]; logs: string }> {
  const {
    reviews = [], comments = [], perms = {},
    permError = false, eventName = 'pull_request', isPullRequest = true,
    prGetThrows = false,
  } = opts;

  const calls: string[] = [];
  const github = {
    rest: {
      pulls: {
        get: async () => {
          if (prGetThrows) throw new Error('GitHub API unavailable');
          return { data: { head: { sha: HEAD }, user: { login: AUTHOR }, number: 166 } };
        },
        listReviews: 'LIST_REVIEWS',
        listFiles: 'LIST_FILES',
      },
      issues: { listComments: 'LIST_COMMENTS' },
      repos: {
        getCollaboratorPermissionLevel: async ({ username }: { username: string }) => {
          calls.push(username);
          // A real Octokit error carries .status; 404 and 5xx must behave differently.
          const forced = perms[username];
          if (permError || forced === 'ERROR') {
            const e = new Error('bad gateway') as Error & { status?: number };
            e.status = 502;
            throw e;
          }
          if (forced === 'NOT_FOUND') {
            const e = new Error('Not Found') as Error & { status?: number };
            e.status = 404;
            throw e;
          }
          return { data: { permission: forced ?? 'read' } };
        },
      },
    },
    // Only a paginating client is accepted: per_page alone let an outsider bury
    // later approvals behind 100 entries.
    paginate: async (route: string) =>
      route === 'LIST_REVIEWS' ? reviews : route === 'LIST_COMMENTS' ? comments : [],
  };

  const context = {
    eventName,
    repo: { owner: 'o', repo: 'r' },
    payload: eventName === 'issue_comment'
      ? { issue: { number: 166, ...(isPullRequest ? { pull_request: {} } : {}) } }
      : eventName === 'workflow_dispatch'
        ? { inputs: { pr_number: '166' } }
        : { pull_request: { number: 166 } },
  };

  const core = { setFailed: vi.fn() };
  const fn = new Function('github', 'context', 'core', `return (async () => {\n${approvalScript()}\n})();`);
  return fn(github, context, core).then(
    () => ({
      core,
      calls,
      // What the script printed. Without this the only observable was
      // `setFailed`, and silence satisfied every "passes" assertion — a script
      // that returned immediately looked identical to one that checked and
      // approved. (L-002)
      logs: logSpy.mock.calls.map((c) => String(c[0])).join('\n'),
    }) as { core: { setFailed: Mock }; calls: string[]; logs: string },
  );
}

const review = (login: string | null, state: string): Entry => ({
  state, commit_id: HEAD, user: login ? { login } : null,
});
const fullReview = (login: string, verdict: 'APPROVE' | 'REQUEST CHANGES'): Entry => ({
  user: { login },
  body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**${verdict}**`,
});

/**
 * A "passes" case has to prove the gate reached a verdict. Asserting only
 * `setFailed` was not called let an early return — or any script that did
 * nothing at all — count as an approval: with `return;` at the top of the
 * script, 30 of 46 tests still passed. The gate must SAY why it passed. (L-002)
 */
function expectApproved(
  core: { setFailed: Mock },
  logs: string,
  /** Optional: pin which channel approved, and who — asserting only that SOME
   *  success line was printed does not prove the right path ran. (L-002) */
  expected?: { via?: 'formal' | 'comment'; by?: string },
) {
  expect(core.setFailed).not.toHaveBeenCalled();
  expect(logs).toMatch(/✓ (Formally approved by|Full-review comment approves)/);
  if (expected?.via === 'formal') expect(logs).toContain('✓ Formally approved by');
  if (expected?.via === 'comment') expect(logs).toContain('✓ Full-review comment approves');
  if (expected?.by) expect(logs).toContain(expected.by);
}

describe('Review Guard — approvals', () => {
  test('a trusted non-author approval passes', async () => {
    const { core, logs } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'write' },
    });
    expectApproved(core, logs);
  });

  test('an admin reviewer is trusted', async () => {
    const { core, logs } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'admin' },
    });
    expectApproved(core, logs);
  });

  test("the author's own approval is rejected, and says so", async () => {
    const { core } = await run({
      reviews: [review(AUTHOR, 'APPROVED')],
      perms: { [AUTHOR]: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Only the PR author'),
    );
  });

  test('a read-only user cannot approve', async () => {
    const { core } = await run({
      reviews: [review('outsider', 'APPROVED')],
      perms: { outsider: 'read' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('an approval on an older commit does not count', async () => {
    const { core } = await run({
      reviews: [{ state: 'APPROVED', commit_id: 'deadbeef', user: { login: 'reviewer' } }],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('a full-review comment from a trusted non-author passes', async () => {
    const { core, logs } = await run({
      comments: [fullReview('reviewer', 'APPROVE')],
      perms: { reviewer: 'write' },
    });
    expectApproved(core, logs);
  });

  test("a full-review comment from the author does not pass", async () => {
    const { core } = await run({
      comments: [fullReview(AUTHOR, 'APPROVE')],
      perms: { [AUTHOR]: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Only the PR author'),
    );
  });
});

describe('Review Guard — blocking', () => {
  test('a trusted reviewer can request changes', async () => {
    const { core } = await run({
      reviews: [review('reviewer', 'CHANGES_REQUESTED')],
      perms: { reviewer: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
  });

  test('the author can block their own PR', async () => {
    const { core } = await run({
      reviews: [review(AUTHOR, 'CHANGES_REQUESTED')],
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
  });

  test('a read-only outsider cannot block — public repo', async () => {
    const { core, logs } = await run({
      reviews: [review('outsider', 'CHANGES_REQUESTED'), review('reviewer', 'APPROVED')],
      perms: { outsider: 'read', reviewer: 'admin' },
    });
    expectApproved(core, logs);
  });

  test('an outsider full-review comment cannot block', async () => {
    const { core, logs } = await run({
      comments: [fullReview('outsider', 'REQUEST CHANGES')],
      reviews: [review('reviewer', 'APPROVED')],
      perms: { outsider: 'read', reviewer: 'admin' },
    });
    expectApproved(core, logs);
  });
});

describe('Review Guard — the permission lookup fails', () => {
  // The two paths need OPPOSITE fallbacks. One shared default silently reopened
  // whichever hole it did not suit.
  test('approval still counts, so a broken endpoint cannot lock dev', async () => {
    const { core, logs } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      permError: true,
    });
    expectApproved(core, logs);
  });

  test('an outsider still cannot block', async () => {
    const { core, logs } = await run({
      reviews: [review('outsider', 'CHANGES_REQUESTED'), review('reviewer', 'APPROVED')],
      permError: true,
    });
    expectApproved(core, logs);
  });

  test("the author's own block still sticks", async () => {
    const { core } = await run({
      reviews: [review(AUTHOR, 'CHANGES_REQUESTED')],
      permError: true,
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
  });
});

describe('Review Guard — robustness', () => {
  test('a comment on a plain issue does not reach pulls.get', async () => {
    const { core, logs } = await run({ eventName: 'issue_comment', isPullRequest: false });
    expect(core.setFailed).not.toHaveBeenCalled();
    // This case's pass is a deliberate skip, not an approval — so it asserts its
    // OWN signal. Without it, a script that simply stopped would look the same.
    expect(logs).toContain('Comment is on an issue, not a pull request');
  });

  test('a review by a deleted account does not throw', async () => {
    const { core, logs } = await run({
      reviews: [review(null, 'APPROVED'), review('reviewer', 'APPROVED')],
      perms: { reviewer: 'admin' },
    });
    expectApproved(core, logs);
  });

  test('one API call per distinct login, even under Promise.all', async () => {
    const { calls } = await run({
      reviews: [
        review('reviewer', 'APPROVED'),
        review('reviewer', 'APPROVED'),
        review('reviewer', 'APPROVED'),
      ],
      perms: { reviewer: 'admin' },
    });
    expect(calls.filter((c) => c === 'reviewer')).toHaveLength(1);
  });
});

describe('Review Guard — only the latest decisive review per login counts', () => {
  // The round-11 P0. These are the regression's exact shape: an approval must never
  // outlive a later block from the same person, whatever the permission lookup does.
  const flipFlop = [
    review('writer', 'APPROVED'),
    review('writer', 'CHANGES_REQUESTED'),
  ];

  test('approve-then-block blocks, with the lookup healthy', async () => {
    const { core } = await run({ reviews: flipFlop, perms: { writer: 'write' } });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
  });

  test('approve-then-block blocks, with the lookup DOWN', async () => {
    const { core } = await run({ reviews: flipFlop, permError: true });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
    expect(core.setFailed).not.toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
    // The point is that the stale approval does NOT carry the PR.
  });

  test('block-then-approve passes — they changed their mind', async () => {
    const { core, logs } = await run({
      reviews: [review('writer', 'CHANGES_REQUESTED'), review('writer', 'APPROVED')],
      perms: { writer: 'write' },
    });
    expectApproved(core, logs);
  });

  test('one login flip-flopping cannot cancel ANOTHER reviewer’s block', async () => {
    const { core } = await run({
      reviews: [
        review('blocker', 'CHANGES_REQUESTED'),
        review('approver', 'APPROVED'),
      ],
      perms: { blocker: 'write', approver: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
  });

  test('a COMMENTED review is never an approval', async () => {
    const { core } = await run({
      reviews: [review('reviewer', 'COMMENTED')],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });
});

describe('Review Guard — a 404 is an answer, not a failed lookup', () => {
  test('a login GitHub cannot resolve cannot approve', async () => {
    const { core } = await run({
      reviews: [review('Copilot', 'APPROVED')],
      perms: { Copilot: 'NOT_FOUND' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('a 502 still counts as unknown, so dev cannot lock', async () => {
    const { core, logs } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'ERROR' },
    });
    expectApproved(core, logs);
  });
});

describe('Review Guard — round 17: residual coverage gaps', () => {
  // Found by an independent full-PR review at 39b0aad. None of these are code
  // bugs; each closes a gap the review named between what the gate actually
  // does and what the suite could prove about it.

  test('write access revoked between two gate runs on the same PR is re-checked, not cached across runs', async () => {
    // Each workflow run is its own process with its own permission lookup — there
    // is no run-to-run cache to go stale. Prove it directly: the SAME review,
    // approved while the login had write access, is re-evaluated fresh on a
    // later run and is no longer trusted once that access is gone.
    const sameReview = review('reviewer', 'APPROVED');

    const firstRun = await run({ reviews: [sameReview], perms: { reviewer: 'write' } });
    expectApproved(firstRun.core, firstRun.logs, { via: 'formal', by: 'reviewer' });

    const secondRun = await run({ reviews: [sameReview], perms: { reviewer: 'read' } });
    expect(secondRun.core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('a lowercase recommendation marker still approves', async () => {
    // APPROVE_RE/REQ_CHANGES_RE carry /im, but nothing had exercised actual
    // lowercase input — coverage leaned on an untested flag.
    const { core, logs } = await run({
      comments: [{
        user: { login: 'reviewer' },
        body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**approve**`,
      }],
      perms: { reviewer: 'write' },
    });
    expectApproved(core, logs, { via: 'comment', by: 'reviewer' });
  });

  test('a mixed-case "Request Changes" marker still blocks', async () => {
    const { core } = await run({
      comments: [{
        user: { login: 'reviewer' },
        body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**Request Changes**`,
      }],
      perms: { reviewer: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Full-review comment requests changes'),
    );
  });

  test('a genuine collaborator bot with real write access is trusted, not just the 404 case', async () => {
    // Only "bot, not a collaborator (404)" was covered. A trusted GitHub App
    // bot that IS a collaborator must also be able to approve.
    const { core, logs } = await run({
      reviews: [review('a-trusted-bot[bot]', 'APPROVED')],
      perms: { 'a-trusted-bot[bot]': 'write' },
    });
    expectApproved(core, logs, { via: 'formal', by: 'a-trusted-bot[bot]' });
  });

  test('an unexpected pulls.get failure is not swallowed — it propagates', async () => {
    // actions/github-script fails the step on any uncaught rejection from the
    // script. The step must not catch-and-continue a genuine API failure here
    // (unlike the docs step, which deliberately treats its own pulls.get
    // failure as "require review" — this step has no PR to reason about at
    // all if pulls.get itself fails).
    await expect(run({ prGetThrows: true })).rejects.toThrow('GitHub API unavailable');
  });
});

describe('Review Guard — full-review comments', () => {
  test('APPROVE WITH FOLLOW-UPS is accepted', async () => {
    const { core, logs } = await run({
      comments: [{
        user: { login: 'reviewer' },
        body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**APPROVE WITH FOLLOW-UPS**`,
      }],
      perms: { reviewer: 'write' },
    });
    expectApproved(core, logs);
  });

  test('a comment naming a DIFFERENT sha does not approve', async () => {
    const { core } = await run({
      comments: [{
        user: { login: 'reviewer' },
        body: '## CeylonSafety PR Review\n\n**Reviewed Head:** 0000000000000000000000000000000000000000\n\n### Recommendation\n**APPROVE**',
      }],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('a trusted REQUEST CHANGES comment blocks', async () => {
    const { core } = await run({
      comments: [fullReview('reviewer', 'REQUEST CHANGES')],
      perms: { reviewer: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Full-review comment requests changes'),
    );
  });

  test('a DISMISSED review body no longer approves', async () => {
    // Dismissing a review is how an approval is REVOKED; its body still names the
    // sha and still says APPROVE.
    const { core } = await run({
      reviews: [{
        state: 'DISMISSED',
        commit_id: HEAD,
        user: { login: 'reviewer' },
        body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**APPROVE**`,
      }],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('a null comment body does not throw', async () => {
    const { core, logs } = await run({
      comments: [{ user: { login: 'someone' }, body: undefined }],
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'admin' },
    });
    expectApproved(core, logs);
  });
});

describe('Review Guard — round 15: the review-BODY channel', () => {
  // `gh pr review --comment` posts a COMMENTED review. Its verdict lives in the
  // body and reaches the gate through pulls.listReviews, NOT issues.listComments.
  // This is how /full-review posts its blocks — and it had NO test at all:
  // blanking every review body left all 69 tests green.
  const body = (verdict: 'APPROVE' | 'REQUEST CHANGES') =>
    `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**${verdict}**`;

  const asReviewBody = (login: string, verdict: 'APPROVE' | 'REQUEST CHANGES'): Entry => ({
    ...review(login, 'COMMENTED'),
    body: body(verdict),
  });

  test('an APPROVE posted as a review body passes', async () => {
    const { core, logs } = await run({
      reviews: [asReviewBody('reviewer', 'APPROVE')],
      perms: { reviewer: 'admin' },
    });
    expectApproved(core, logs, { via: 'comment', by: 'reviewer' });
  });

  test('a REQUEST CHANGES review body blocks, even beside a formal approval', async () => {
    const { core } = await run({
      reviews: [review('r1', 'APPROVED'), asReviewBody('r2', 'REQUEST CHANGES')],
      perms: { r1: 'admin', r2: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Full-review comment requests changes'),
    );
  });

  test('the author cannot approve through a review body either', async () => {
    // The gate names the specific reason rather than the generic one.
    const { core } = await run({ reviews: [asReviewBody(AUTHOR, 'APPROVE')], perms: {} });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Only the PR author'),
    );
  });

  test('a read-only outsider cannot block through a review body', async () => {
    const { core, logs } = await run({
      reviews: [review('reviewer', 'APPROVED'), asReviewBody('outsider', 'REQUEST CHANGES')],
      perms: { reviewer: 'admin', outsider: 'read' },
    });
    expectApproved(core, logs, { via: 'formal', by: 'reviewer' });
  });

  test("dismissing a block does not revive an approval that carried a review body", async () => {
    // The formal collapse already drops this login. Before the fix the DISMISSED
    // filter on bodies was not enough: the earlier APPROVED review still carried a
    // valid template body, so the body channel approved what the collapse revoked.
    const { core } = await run({
      reviews: [
        { ...review('writer', 'APPROVED'), body: body('APPROVE'), id: 1, submitted_at: '2026-12-24T09:00:00Z' },
        { ...review('writer', 'DISMISSED'), id: 2, submitted_at: '2026-12-24T10:00:00Z' },
      ],
      perms: { writer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('No review on HEAD'));
  });

  test('the block message says an approval will not clear it', async () => {
    const { core } = await run({
      reviews: [asReviewBody('reviewer', 'REQUEST CHANGES')],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('edited or deleted'),
    );
  });
});

describe('Review Guard — round 15: ordering and marker tightness', () => {
  test('an APPROVE body that merely MENTIONS "REQUEST CHANGES" still approves', async () => {
    // Guards REQ_CHANGES_RE against being loosened to match the bare phrase:
    // review prose quotes its own verdict words constantly.
    const { core, logs } = await run({
      comments: [{
        user: { login: 'reviewer' },
        body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n`
          + `I weighed REQUEST CHANGES against the two P2s and decided against it.\n\n`
          + `### Recommendation\n**APPROVE**`,
      }],
      perms: { reviewer: 'admin' },
    });
    expectApproved(core, logs, { via: 'comment' });
  });

  test('identical timestamps fall back to the review id, not array order', async () => {
    // Same submitted_at, listed block-last. Only the id tie-break knows the
    // approval is the newer one; without it, array order flips the verdict.
    const at = '2026-12-24T09:00:00Z';
    const { core, logs } = await run({
      reviews: [
        { ...review('writer', 'APPROVED'), submitted_at: at, id: 2 },
        { ...review('writer', 'CHANGES_REQUESTED'), submitted_at: at, id: 1 },
      ],
      perms: { writer: 'admin' },
    });
    expectApproved(core, logs, { via: 'formal', by: 'writer' });
  });

  test('a malformed submitted_at does not sort a block to the bottom', async () => {
    // `Date.parse(...) || 0` made an unusable date the OLDEST review, so a block
    // with a broken timestamp lost to an older approval. Fail-open.
    const { core } = await run({
      reviews: [
        { ...review('writer', 'APPROVED'), submitted_at: '2026-12-24T09:00:00Z', id: 1 },
        { ...review('writer', 'CHANGES_REQUESTED'), submitted_at: 'not-a-date', id: 2 },
      ],
      perms: { writer: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Changes requested'));
  });
});

describe('Review Guard — the step that decides whether review is required at all', () => {
  // This step had NO coverage. Inverting its gate, or widening its docs-only escape,
  // lets a story PR reach dev with no review — and every step-2 test stayed green.
  // Returns true = SKIP review, false = REQUIRE review.
  function runDocs(opts: {
    branch?: string;
    files?: Array<{ filename: string; previous_filename?: string }>;
    eventName?: string;
    prMissing?: boolean;
    getThrows?: boolean;
    changedFiles?: number;
    /** Omit changed_files from the WEBHOOK payload only — the pull_request_review
     *  shape. pulls.get still answers, so the step must re-read it. */
    payloadOmitsChangedFiles?: boolean;
    /** Omit it everywhere, including from pulls.get. */
    omitChangedFiles?: boolean;
  }): Promise<boolean> {
    const {
      branch = 'feature/L-002-x', files = [], eventName = 'pull_request',
      prMissing = false, getThrows = false, changedFiles,
      payloadOmitsChangedFiles = false, omitChangedFiles = false,
    } = opts;
    const prData: Record<string, unknown> = {
      head: { ref: branch }, number: 166,
      ...(omitChangedFiles ? {} : { changed_files: changedFiles ?? files.length }),
    };
    const payloadPr = payloadOmitsChangedFiles
      ? { head: { ref: branch }, number: 166 }
      : prData;
    const github = {
      rest: {
        pulls: {
          get: async () => {
            if (getThrows) throw new Error('not a pull request');
            return { data: prData };
          },
          listFiles: 'LIST_FILES',
        },
      },
      paginate: async () => files,
    };
    const context = {
      eventName,
      repo: { owner: 'o', repo: 'r' },
      payload:
        eventName === 'issue_comment'
          ? { issue: { number: 166 } }
          : prMissing
            ? {}
            : { pull_request: payloadPr },
    };
    const fn = new Function('github', 'context', `return (async () => {\n${docsScript()}\n})();`);
    return fn(github, context);
  }

  const code = [{ filename: 'lib/auth/session.ts' }];
  const docs = [{ filename: 'docs/plan.md' }, { filename: 'README.md' }];

  test('a story branch touching code REQUIRES review', async () => {
    expect(await runDocs({ files: code })).toBe(false);
  });

  test('a story branch mixing docs and code REQUIRES review', async () => {
    expect(await runDocs({ files: [...docs, ...code] })).toBe(false);
  });

  test('a non-story branch skips review', async () => {
    expect(await runDocs({ branch: 'chore/tidy', files: code })).toBe(true);
  });

  test.each(['feature/S-134-a', 'feature/L-002-b', 'feature/V-007-c'])(
    '%s is treated as a story branch',
    async (branch) => {
      expect(await runDocs({ branch, files: code })).toBe(false);
    },
  );

  test('a genuinely docs-only story PR skips review', async () => {
    expect(await runDocs({ files: docs })).toBe(true);
  });

  test('a code file RENAMED into docs/ still REQUIRES review', async () => {
    // Only the new path is under docs/, so the old check called this docs-only.
    expect(
      await runDocs({
        files: [{ filename: 'docs/session.ts', previous_filename: 'lib/auth/session.ts' }],
      }),
    ).toBe(false);
  });

  test('a doc moved within docs/ is still docs-only', async () => {
    expect(
      await runDocs({
        files: [{ filename: 'docs/b.md', previous_filename: 'docs/a.md' }],
      }),
    ).toBe(true);
  });

  test('an empty file list REQUIRES review', async () => {
    expect(await runDocs({ files: [] })).toBe(false);
  });

  test('a truncated file list REQUIRES review', async () => {
    // listFiles stops at 3000. 3000 docs/ files plus one code file came back as
    // a docs-only list, so the code file skipped review entirely.
    expect(
      await runDocs({ files: [{ filename: 'docs/a.md' }], changedFiles: 3001 }),
    ).toBe(false);
  });

  test('a markdown file outside docs/ REQUIRES review', async () => {
    expect(await runDocs({ files: [{ filename: 'app/notes.md' }] })).toBe(false);
  });

  test('a path merely containing "docs" is not a docs path', async () => {
    expect(await runDocs({ files: [{ filename: 'lib/docs-helper.ts' }] })).toBe(false);
  });

  test('a workflow change REQUIRES review', async () => {
    // .github/ is infrastructure, not documentation — including this very gate.
    expect(
      await runDocs({ files: [{ filename: '.github/workflows/require-review.yml' }] }),
    ).toBe(false);
  });

  test('a code file DELETED from docs/ still REQUIRES review', async () => {
    expect(
      await runDocs({ files: [{ filename: 'docs/x.md' }, { filename: 'lib/a.ts' }] }),
    ).toBe(false);
  });

  test('changed_files missing everywhere REQUIRES review', async () => {
    // The nested pull_request in a pull_request_review payload has no
    // changed_files. `typeof === 'number'` was then false, the truncation guard
    // skipped itself, and a 3000+ file PR could slip through as docs-only.
    expect(await runDocs({ files: docs, omitChangedFiles: true })).toBe(false);
  });

  test('a docs-only PR still skips when only the PAYLOAD omits changed_files', async () => {
    // ...but the fix must not break docs PRs on review events: the step re-reads
    // the PR from the API and gets the real count.
    expect(await runDocs({ files: docs, payloadOmitsChangedFiles: true })).toBe(true);
  });

  test('workflow_dispatch always REQUIRES review', async () => {
    expect(await runDocs({ eventName: 'workflow_dispatch', files: docs })).toBe(false);
  });

  test('a comment on a plain issue REQUIRES review', async () => {
    expect(await runDocs({ eventName: 'issue_comment', getThrows: true })).toBe(false);
  });

  test('an issue_comment on a real PR is evaluated normally', async () => {
    expect(await runDocs({ eventName: 'issue_comment', files: code })).toBe(false);
  });

  test('no PR in the payload REQUIRES review', async () => {
    expect(await runDocs({ prMissing: true, files: docs })).toBe(false);
  });
});

describe('Review Guard — workflow wiring', () => {
  // These assert on the YAML, not the scripts. Inverting the gate below is a total
  // bypass that no script-level test can see, because it is not JavaScript.
  type Step = {
    name: string; id?: string; if?: string; uses?: string;
    'continue-on-error'?: boolean;
  };
  type Trigger = { branches?: string[]; types?: string[] };
  const doc = parseYaml(readFileSync(WORKFLOW, 'utf8')) as {
    on: Record<string, Trigger | undefined>;
    jobs: Record<string, {
      if?: string;
      'continue-on-error'?: boolean;
      steps: Step[];
    }>;
  };
  const steps = doc.jobs['check-review'].steps;
  const approval = steps.find((x) => x.name === 'Require approval on HEAD')!;

  test('the approval step runs exactly when review IS required', () => {
    // != 'true' — i.e. run unless docs_check said "skip". Flipping this to ==
    // makes every story PR skip review.
    expect(approval.if).toBe("steps.docs_check.outputs.result != 'true'");
  });

  test('the docs check runs before the approval step and is its input', () => {
    const docsStep = steps.find((x) => x.id === 'docs_check');
    expect(docsStep).toBeDefined();
    expect(steps.indexOf(docsStep!)).toBeLessThan(steps.indexOf(approval));
  });

  test('the guard runs on pushes to the PR, not only on review events', () => {
    // It once ran only on pull_request_review, so a push after an approval was
    // never re-checked and the stale approval carried the new commit.
    expect(Object.keys(doc.on)).toEqual(
      expect.arrayContaining(['pull_request', 'pull_request_review']),
    );
    expect(doc.on.pull_request?.types).toEqual(expect.arrayContaining(['synchronize']));
  });
  test('neither the job nor its steps may swallow a failure', () => {
    // `continue-on-error: true` anywhere here turns the gate into decoration,
    // and no behavioural test can see it.
    const job = doc.jobs['check-review'];
    expect(job['continue-on-error']).toBeUndefined();
    expect(job.if).toBeUndefined();
    for (const step of job.steps) {
      expect(step['continue-on-error']).toBeUndefined();
    }
  });

  test('the gate runs on dev and on main', () => {
    expect(doc.on.pull_request?.branches).toEqual(expect.arrayContaining(['dev', 'main']));
    expect(doc.on.pull_request_review?.types).toEqual(
      expect.arrayContaining(['submitted', 'dismissed']),
    );
    // A blocking comment that is edited or deleted must re-run the gate, or a
    // stale block stands for ever (and a cleared one never clears).
    expect(doc.on.issue_comment?.types).toEqual(
      expect.arrayContaining(['created', 'edited', 'deleted']),
    );
  });

});

describe('Review Guard — defences nothing was testing', () => {
  // Round 13. Each of these passed 46/46 while the defence was removed, so the
  // code was right only by luck: the next edit would have reopened it in silence.

  test('a COMMENTED review cannot overwrite a standing block', async () => {
    // GitHub does not treat COMMENTED as a verdict. If it were allowed into the
    // collapse it would erase the block, and a second approval would pass.
    const { core } = await run({
      reviews: [review('writer', 'CHANGES_REQUESTED'), review('writer', 'COMMENTED')],
      perms: { writer: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Changes requested'));
  });

  test('dismissing a block does not resurrect that login\'s older approval', async () => {
    // Dismissal REVOKES a review. Skipping DISMISSED outright left the earlier
    // APPROVED standing, so the gate passed after the block was waved away.
    const { core } = await run({
      reviews: [review('writer', 'APPROVED'), review('writer', 'DISMISSED')],
      perms: { writer: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });

  test('a REQUEST CHANGES comment beats a formal approval', async () => {
    // This repo's own /full-review skill posts blocks with `gh pr review --comment`.
    // While approvals returned first, those blocks never ran.
    const { core } = await run({
      reviews: [review('r1', 'APPROVED')],
      comments: [fullReview('r2', 'REQUEST CHANGES')],
      perms: { r1: 'admin', r2: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Full-review comment requests changes'),
    );
  });

  test('a REQUEST CHANGES comment beats an approving comment', async () => {
    const { core } = await run({
      comments: [fullReview('r1', 'APPROVE'), fullReview('r2', 'REQUEST CHANGES')],
      perms: { r1: 'admin', r2: 'admin' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('Full-review comment requests changes'),
    );
  });

  describe('every event that can run the gate reaches a real verdict', () => {
    // Making the step return early on any of these left all 46 tests green while
    // the gate waved the PR through.
    for (const eventName of ['pull_request', 'pull_request_review', 'issue_comment']) {
      test(`${eventName}: an unreviewed PR is blocked`, async () => {
        const { core } = await run({ eventName });
        expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('No review on HEAD'));
      });

      test(`${eventName}: a trusted approval passes`, async () => {
        const { core, logs } = await run({
          eventName, reviews: [review('reviewer', 'APPROVED')], perms: { reviewer: 'admin' },
        });
        expectApproved(core, logs);
      });
    }

    test('workflow_dispatch resolves the PR number from its input', async () => {
      const { core } = await run({ eventName: 'workflow_dispatch' });
      expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('No review on HEAD'));
    });
  });

  describe('the approve markers are not loose', () => {
    const body = (b: string) => ({ user: { login: 'r' }, body: b });

    test('"APPROVE" without the Recommendation heading does not approve', async () => {
      const { core } = await run({
        comments: [body(`## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\nI would APPROVE this.`)],
        perms: { r: 'admin' },
      });
      expect(core.setFailed).toHaveBeenCalledWith(
        expect.stringContaining('No review on HEAD'),
      );
    });

    test('the review heading must be the CeylonSafety one', async () => {
      const { core } = await run({
        comments: [body(`## Some Other Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**APPROVE**`)],
        perms: { r: 'admin' },
      });
      expect(core.setFailed).toHaveBeenCalledWith(
        expect.stringContaining('No review on HEAD'),
      );
    });

    test('a SHA differing in one character does not match', async () => {
      // The old different-SHA case used all zeros, so even a one-character
      // comparison passed it.
      const nearly = HEAD.slice(0, 39) + (HEAD.endsWith('9') ? '8' : '9');
      const { core } = await run({
        comments: [body(`## CeylonSafety PR Review\n\n**Reviewed Head:** ${nearly}\n\n### Recommendation\n**APPROVE**`)],
        perms: { r: 'admin' },
      });
      expect(core.setFailed).toHaveBeenCalledWith(
        expect.stringContaining('No review on HEAD'),
      );
    });
  });

  test('the newest review wins even when the list arrives out of order', async () => {
    // The collapse used to take "last in the array wins" from listReviews'
    // documented-but-unspecified "chronological" order. Here the array order
    // contradicts submitted_at: the BLOCK is newer but listed first, so relying
    // on array order would let the older approval through.
    const { core } = await run({
      reviews: [
        { ...review('writer', 'CHANGES_REQUESTED'), submitted_at: '2026-12-24T10:00:00Z' },
        { ...review('writer', 'APPROVED'), submitted_at: '2026-12-24T09:00:00Z' },
      ],
      perms: { writer: 'write' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(expect.stringContaining('Changes requested'));
  });

  test('triage permission is not write access', async () => {
    const { core } = await run({
      reviews: [review('triager', 'APPROVED')], perms: { triager: 'triage' },
    });
    expect(core.setFailed).toHaveBeenCalledWith(
      expect.stringContaining('No review on HEAD'),
    );
  });
});
