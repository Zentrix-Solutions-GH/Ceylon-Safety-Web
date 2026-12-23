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

function approvalScript(): string {
  const doc = parseYaml(readFileSync(WORKFLOW, 'utf8')) as {
    jobs: Record<string, { steps: Array<{ name: string; with?: { script?: string } }> }>;
  };
  const steps = doc.jobs['check-review'].steps;
  const step = steps.find((s) => s.name === 'Require approval on HEAD');
  if (!step?.with?.script) throw new Error('approval step not found in workflow');
  return step.with.script;
}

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
          if (permError) {
            const e = new Error('forbidden') as Error & { status?: number };
            e.status = 403;
            throw e;
          }
          return { data: { permission: perms[username] ?? 'read' } };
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
