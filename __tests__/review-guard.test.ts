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
}): Promise<{ core: { setFailed: Mock }; calls: string[] }> {
  const {
    reviews = [], comments = [], perms = {},
    permError = false, eventName = 'pull_request', isPullRequest = true,
  } = opts;

  const calls: string[] = [];
  const github = {
    rest: {
      pulls: {
        get: async () => ({ data: { head: { sha: HEAD }, user: { login: AUTHOR }, number: 166 } }),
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
      : { pull_request: { number: 166 } },
  };

  const core = { setFailed: vi.fn() };
  const fn = new Function('github', 'context', 'core', `return (async () => {\n${approvalScript()}\n})();`);
  return fn(github, context, core).then(
    () => ({ core, calls }) as { core: { setFailed: Mock }; calls: string[] },
  );
}

const review = (login: string | null, state: string): Entry => ({
  state, commit_id: HEAD, user: login ? { login } : null,
});
const fullReview = (login: string, verdict: 'APPROVE' | 'REQUEST CHANGES'): Entry => ({
  user: { login },
  body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**${verdict}**`,
});

describe('Review Guard — approvals', () => {
  test('a trusted non-author approval passes', async () => {
    const { core } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'write' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  test('an admin reviewer is trusted', async () => {
    const { core } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
    expect(core.setFailed).toHaveBeenCalled();
  });

  test('a full-review comment from a trusted non-author passes', async () => {
    const { core } = await run({
      comments: [fullReview('reviewer', 'APPROVE')],
      perms: { reviewer: 'write' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
    const { core } = await run({
      reviews: [review('outsider', 'CHANGES_REQUESTED'), review('reviewer', 'APPROVED')],
      perms: { outsider: 'read', reviewer: 'admin' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  test('an outsider full-review comment cannot block', async () => {
    const { core } = await run({
      comments: [fullReview('outsider', 'REQUEST CHANGES')],
      reviews: [review('reviewer', 'APPROVED')],
      perms: { outsider: 'read', reviewer: 'admin' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });
});

describe('Review Guard — the permission lookup fails', () => {
  // The two paths need OPPOSITE fallbacks. One shared default silently reopened
  // whichever hole it did not suit.
  test('approval still counts, so a broken endpoint cannot lock dev', async () => {
    const { core } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      permError: true,
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  test('an outsider still cannot block', async () => {
    const { core } = await run({
      reviews: [review('outsider', 'CHANGES_REQUESTED'), review('reviewer', 'APPROVED')],
      permError: true,
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
    const { core } = await run({ eventName: 'issue_comment', isPullRequest: false });
    expect(core.setFailed).not.toHaveBeenCalled();
  });

  test('a review by a deleted account does not throw', async () => {
    const { core } = await run({
      reviews: [review(null, 'APPROVED'), review('reviewer', 'APPROVED')],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
    expect(core.setFailed).toHaveBeenCalled();
    expect(core.setFailed).not.toHaveBeenCalledWith(
      expect.stringContaining('Changes requested'),
    );
    // The point is that the stale approval does NOT carry the PR.
  });

  test('block-then-approve passes — they changed their mind', async () => {
    const { core } = await run({
      reviews: [review('writer', 'CHANGES_REQUESTED'), review('writer', 'APPROVED')],
      perms: { writer: 'write' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
    const { core } = await run({
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'ERROR' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
  });
});

describe('Review Guard — full-review comments', () => {
  test('APPROVE WITH FOLLOW-UPS is accepted', async () => {
    const { core } = await run({
      comments: [{
        user: { login: 'reviewer' },
        body: `## CeylonSafety PR Review\n\n**Reviewed Head:** ${HEAD}\n\n### Recommendation\n**APPROVE WITH FOLLOW-UPS**`,
      }],
      perms: { reviewer: 'write' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
    expect(core.setFailed).toHaveBeenCalled();
  });

  test('a null comment body does not throw', async () => {
    const { core } = await run({
      comments: [{ user: { login: 'someone' }, body: undefined }],
      reviews: [review('reviewer', 'APPROVED')],
      perms: { reviewer: 'admin' },
    });
    expect(core.setFailed).not.toHaveBeenCalled();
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
  }): Promise<boolean> {
    const {
      branch = 'feature/L-002-x', files = [], eventName = 'pull_request',
      prMissing = false, getThrows = false,
    } = opts;
    const prData = { head: { ref: branch }, number: 166 };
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
            : { pull_request: prData },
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
  const doc = parseYaml(readFileSync(WORKFLOW, 'utf8')) as {
    on: Record<string, unknown>;
    jobs: Record<string, {
      steps: Array<{ name: string; id?: string; if?: string; uses?: string }>;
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
    const pr = doc.on.pull_request as { types: string[] };
    expect(pr.types).toEqual(expect.arrayContaining(['synchronize']));
  });
});
