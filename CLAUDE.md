# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# CeylonSafety — Claude Code rules

CeylonSafety is a Health & Safety website for the Sri Lankan market: free articles and videos attract visitors; revenue comes from paid PowerPoint documents (Checklists, Safety Signs, Toolbox Talks), advertising, and training enquiries.
Stack: Next.js App Router, Supabase (PostgreSQL + Auth), Cloudflare R2, Resend, PayHere, Tailwind, shadcn/ui.

**Document map** — all in `docs/superpowers/specs/`:
- `2026-10-13-ceylonsafety-requirements.md` — requirements (read first; OPEN/CONFIRMED/ASSUMED/NOT IN V1)
- `2026-10-11-ceylonsafety-file-structure.md` — folder ownership table
- `2026-10-11-ceylonsafety-database-schema.md` — schema, access rules, triggers
- `2026-10-11-ceylonsafety-auth-design.md` — auth, roles, middleware, helpers
- `2026-10-11-ceylonsafety-commerce-design.md` — cart, PayHere, downloads, invoices
- Other design docs for content, advertising, admin panel, frontend, infrastructure

**Story and status files** — `docs/PROJECT_STATUS.md` (live status).

Stories live in **two** places:

| Where | What | In git? |
|---|---|---|
| `docs/stories/S-###.md` | The original stories. Historical — read them, do not add to them. | yes |
| `STORIES.local.md` (repo root) | **Every new story.** | **no — gitignored** |

New stories go in `STORIES.local.md` only, and are numbered by whose task it is:

| Prefix | Owner |
|---|---|
| `L-###` | Lahiru Abeywickrama |
| `V-###` | Vinura |

Never reuse the `S-###` prefix for new work — it belongs to the old committed stories and mixing
them up causes confusion. Never commit `STORIES.local.md`, and never move a new story into
`docs/stories/`.

**Implementation workflow** — `docs/workflow.md` (branch setup, implementation loop, skippable steps, common failure modes). Use `scripts/new-story-branch.sh <story-id>` to create the branch and worktree for a new story in one command.

---

## Commands

```bash
npm run dev            # dev server on :3000
npm run build          # production build
bash scripts/check.sh  # full gate: lint → typecheck → Vitest → pgTAP → types freshness → public-pages session check
```

Single steps (use when iterating):
```bash
npx eslint . --max-warnings 0                        # lint only
npx tsc --noEmit                                     # typecheck only
npx vitest run                                       # all unit tests
npx vitest run app/__tests__/layouts.test.tsx        # single test file
```

`check.sh` skips the pgTAP RLS/seed tests and the types-freshness check when Supabase is not running. Start it with `supabase start` before committing backend changes. The story's Evidence section must contain the real `check.sh` output.

---

## Architecture

### Route groups

| Group | Layout file | Purpose |
|---|---|---|
| `(public)` | `app/(public)/layout.tsx` | Marketing pages — Header, Footer, ScriptGate. **No server-session reads allowed** (enforced by `scripts/check-public-pages.ts`). |
| `(auth)` | `app/(auth)/layout.tsx` | Centred card, wordmark only — no nav, no Footer, `noindex`. |
| `(customer)` | `app/(customer)/layout.tsx` | Logged-in area — CustomerHeader only, `noindex`. |
| `admin` | `app/admin/layout.tsx` | Admin shell — plain, `noindex`. Sidebar added in S-045. |

All five layouts (`RootLayout` + four groups) render `<main id="main-content">` as the skip-link target. The skip link itself lives in `app/layout.tsx` and **must remain the first child of `<body>`**.

### UI strings (`messages/en.ts`)

Every user-visible string — including `sr-only` text and `aria-label` values — must come from `messages/en.ts` via `t("key")`. The TypeScript type enforces valid keys at compile time. Add the key first, then reference it. Never hardcode user-visible text.

### Environment config

All environment variables flow through `lib/config.ts`. Read `process.env` only inside that file.

### Review Guard (CI)

Merging into `dev` requires a formal GitHub review (Approve) on the exact HEAD commit SHA. The workflow (`require-review.yml`) fetches reviews with `per_page: 100`. If Review Guard fails despite an existing approval, check whether the PR has accumulated > 100 reviews total — the script won't see approvals beyond page 1.

---

## Role

Your role is set by `CS_ROLE` in `.claude/settings.local.json` (`frontend` or `backend`). Never edit files owned by the other role; if needed, write a note in the story and ask the owner.

| Role | Owns |
|---|---|
| `frontend` | `app/(public)/`, `app/(auth)/`, `app/(customer)/`, `app/admin/` (UI only), `components/`, `hooks/` |
| `backend` | `app/api/`, `lib/`, `middleware.ts`, `supabase/`, `.github/` (CI / infra) |
| contract | `types/` — backend defines, frontend consumes; both read, backend writes |

---

## Never guess

- If a requirement is **OPEN**: stop, state the requirement ID and question number, set the story status to `blocked`.
- Never write code for an OPEN item.
- **ASSUMED** items are coded only if the story lists them under "Assumptions accepted".
- If a design decision is missing, ask; do not invent one.

---

## Process

1. Work only on a story with status `ready`.
2. Use `/story-run S-XXX` to run a story end to end.
3. One story per branch: `feature/S-XXX-short-title`, created from an up-to-date `dev`.
4. Never commit directly to `main` or `dev`. Both branches are protected.
5. Pull requests go into `dev`. `main` receives only release merges from `dev`.
6. The other developer reviews and merges. You never merge your own pull request.
   - When acting as the reviewer agent, use `docs/review-template.md` as the exact structure for the GitHub review comment. Fill every section. Post as a formal GitHub review (Approve or Request changes), not a plain comment.
7. Keep sessions short: one story per session. The story file holds state; resuming runs `/story-run S-XXX` again.

**When a skill is run (e.g. `/taskrun`, `/story-run`), its steps are mandatory.** Follow every step of the skill in order — do not skip, reorder, or improvise past a step. In particular, the taskrun final gate (full `scripts/check.sh` + CI watched to green + a formal review posted) must pass before any approve or merge. If a step genuinely cannot be followed, stop and use the skill's Learning loop (surface it to the human, ask before changing the skill) — never silently deviate.

---

## Engineering rules

- Think before coding: state your plan in the story's Plan section. For sensitive stories, wait for the owner's approval.
- Write the simplest code that meets the story. No drive-by refactors or scope creep.
- Surgical changes only: do not touch files you have no reason to touch.
- Write the failing test first, then the code that makes it pass.
- Consider performance at 10,000 rows and on a slow network before writing any query or payload.

### Karpathy principles

1. **Think before coding** — state assumptions explicitly. If uncertain, ask. If multiple interpretations exist, present them — do not pick silently.
2. **Simplicity first** — minimum code that solves the problem. No features beyond what was asked. No abstractions for single-use code. Ask: "Would a senior engineer say this is overcomplicated?" — if yes, simplify.
3. **Surgical changes** — touch only what you must. Do not improve adjacent code, comments, or formatting. Match existing style. Every changed line traces directly to the story.
4. **Goal-driven execution** — define verifiable success criteria before writing code. For multi-step tasks, state a brief plan with a verify step per item. Loop until verified.
5. **Performance by default** — ask "What happens at N=10,000, on a slow network, on a cold start?" before writing any query or payload. Flag regressions instead of absorbing them.

### Prior-art check (before any design work)

Before designing anything — a schema, an API, a new flow — search for an existing design:

```bash
grep -ril "<topic keywords>" docs/
```

Record a `Prior art:` line as the first note in the story's Plan section: what you searched, what you found, and whether this work supersedes, extends, or is unrelated to each hit. "Nothing found" is a valid answer and must still be recorded.

**A design session without a recorded `Prior art:` line is incomplete work.**

---

## Security rules (always)

- Never log secrets, passwords, payment data, or personal data.
- The server decides permissions — never trust the browser alone.
- Every new database table or view has Row Level Security rules; a user cannot read another user's rows (test this).
- The `service_role` key and any other secret is only in server code, never in client components or logs.
- Every route and server action checks who is calling and what they are allowed to do — not only in the UI.
- Direct object access: IDs in URLs must not reach another user's orders, downloads, invoices, or profiles.
- PayHere webhook: verify the signature, amount, currency, and order ID; handle repeated events safely.
- Download links are short-lived, tied to the buyer; the file key never leaves the server.
- Validate every input on the server with a schema. Encode output. Check file upload type and size on the server.
- Rate limits on sign-up, sign-in, reset, comments, and search.
- Personal data is not in logs, not in URLs. Follow the deletion rules.

---

### Access check — every page, every time

Before any page, route, or server action is called done, check all three. This is not only about
blocking people; being wrongly blocked is just as much a bug as being wrongly let in.

1. **Someone without access must not see it** — not the page, not the nav link, not the data.
2. **Someone with access must not be blocked** — no hidden page, no missing nav link, no error
   screen, no empty state where real content belongs.
3. **Neither side gets an error** — a denied person gets a clean, deliberate "not allowed"
   result. Never a crash, a blank page, a redirect loop, or a stack trace. An allowed person gets
   the working page.
4. **It actually works** — the allowed person can do the thing the page exists for.

Rules:

- The server decides. A hidden nav link is not access control. The page and the data layer each
  check independently, and typing the URL directly must fail for a denied role.
- Use the existing denial path (`not_allowed`) and the existing error mapping. Do not invent new
  codes or new screens.
- `mfa_required` and `reauth_required` mean "has access, not right now" — they get their own
  message and a way forward, never the denial message.

**Tests are required, one per role, not a sample.** For every role that exists — Super Admin,
Admin, Editor, any other staff role, signed-in customer, signed out — assert what that role sees:
the working page, or the clean denial. Also assert the nav link appears for allowed roles and is
absent for denied ones, and that the underlying view or RPC refuses `anon`, a customer, and every
denied role (pgTAP).

A story that changes who can reach something, or adds something reachable, is not done until these
tests exist and pass.

## No hardcoded configuration

No URLs, API keys, IDs, or hostnames in code. Read everything from environment variables through `lib/config.ts`. Missing required config fails at startup with a clear error.

---

## Testing rules

- No story is done without a test for each acceptance criterion and each listed edge case.
- Run `scripts/check.sh` (lint, typecheck, unit tests) before saying anything is done.
- Paste the real command and output in the story's Evidence section.
- If something was not run, write "not verified" — do not tick the box.

---

## Definition of done — no shortcuts

**"Done" means: merged with CI green and the other developer's approval, and a named person ran a named test and saw it work.**

Every PR description must contain these two headings, filled in concretely:

```
## After this merges, a user can:
<one or more concrete, observable actions>

## After this merges, these still do NOT work:
<everything a reader might assume this enables, but which it does not>
```

If "After this merges, a user can:" is empty, the PR is **infrastructure** and must say so in its title.

**Vertical slices only.** Every PR leaves the product working end-to-end for at least one real user path. Never merge a layer that "will be connected in a follow-up". If a change requires backend + frontend to be useful, either ship them together or ship a narrower path that is genuinely complete.

**Re-baseline immediately.** If mid-implementation you discover the story needs unplanned work, stop and say so at once with a revised scope. Discovering it at the finish line is the failure this rule exists to prevent.

**Name the consumer.** No API route, type, or utility is "done" if nothing calls it. A producer with no consumer is shelfware — the same as a banned "wired up" claim.

### Banned claims

Do not say "done", "complete", "wired up", "plumbed through", or "ready for testing" for anything not merged with CI green and the other developer's approval. Do not tick an acceptance criterion that has not been tested. Do not count a feature as delivered when its implementation is incomplete.

---

## Follow-ups

When work turns up something worth doing later — a defect found in passing, a page left empty, a
cleanup, a second half of a feature — do not silently drop it and do not silently do it.

**Default: do it in the PR you are already working on.** Not every finding deserves a story.
A new story is the exception, not the reflex. If the work can be done in the open PR, do it
there — one more commit on that branch.

Only create a new story when the work genuinely cannot be done in the current PR, for example:

- it needs a decision the owner has not made yet;
- it belongs to a different role's files, or a different part of the product;
- it would make the PR so large or mixed that a reviewer could not judge it;
- it is blocked on something that has not merged.

"It is tidier as its own PR" is **not** a reason. Neither is "my review called it
pre-existing" — if it is small and the branch can carry it, carry it.

When a new story really is needed:

1. Tell the user what you found, in one or two plain sentences.
2. **Ask whether to add it as a story.**
3. Only if they say yes, write it into `STORIES.local.md` with the right prefix (`L-###` or
   `V-###`), status `ready` or `blocked`, and enough detail that it can be picked up cold.

**Then stop.** Write the story and leave it alone. Never start a new story, open a PR for it,
or continue working on it while the current PR is still in flight — the owner runs those
manually, at a time of their choosing. Writing the story is the whole job.

Never add a follow-up story without asking. Never add one to `docs/stories/`.

## Scope cuts

Removing or hiding a feature to save time is a scope cut. Label it as one, show it to the owner, and record it in the story's Out of scope section.

---

## Model and cost

| Agent | Model |
|---|---|
| Main session (you) | `claude-sonnet-4-6` |
| story-analyst | `claude-sonnet-4-6` |
| reviewer | `claude-sonnet-4-6` |
| security-reviewer | `claude-sonnet-4-6` |
| contract-checker | `claude-haiku-4-5-20251001` (mechanical) |
| brainstorming step | `claude-sonnet-5` |

Agents use Sonnet 4.6 by default; purely mechanical work (contract-checker, triage, formatting) uses Haiku, and the brainstorming step uses Sonnet 5. **Never use an Opus-tier model for taskrun.** Do not spawn agents beyond what the story's run mode requires (lean = 2 agents, full = up to 4).

---

## Context window management

**Hard limit: 230 000 tokens per session.** When the context approaches this, stop and compact before continuing.

Rules:
1. **One story per session.** Start with `/clear` or a fresh `claude` process for each new story.
2. **Story file is the state.** Never carry a long conversation to resume work — run `/story-run S-XXX` again; it reads state from the story file, not from chat history.
3. **Run `/compact` proactively** — before spawning agents (Step 2 / Step 7 / Step 8), and any time context exceeds ~150 000 tokens.
4. **Agents are fresh spawns** (not forks) — they do not inherit your conversation history.
5. **Read only what the step needs.** Do not open every design doc at the start; let story-analyst pull in only the referenced specs.
6. **Evidence goes in the story file, not in chat.** Paste `check.sh` output into `docs/stories/S-XXX.md ## Evidence`, not as a chat reply.
7. After a story PR is open, `/clear` before starting the next story.

---

## Language

Answer the developer in simple English. Short Sinhala lines are welcome. All code, commits, and documentation are in English.
