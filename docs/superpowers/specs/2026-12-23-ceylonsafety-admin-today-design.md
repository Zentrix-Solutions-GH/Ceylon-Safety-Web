# CeylonSafety — Admin Today page design

Version: v1
Date: 2026-12-23
Owner decisions in this document: approach C (age + restyle + failed-payments line), urgency thresholds
Status: awaiting owner approval

Prior art: searched `grep -ril "today" docs/` and `grep -n "REQ-140\|REQ-147\|REQ-141" docs/superpowers/specs/2026-10-13-ceylonsafety-requirements.md`.

Found and read:

- `2026-10-17-ceylonsafety-admin-panel-design.md` **section 5.1** — the original Today list
  design. This document **extends** it: section 5.1's table stays true, and this work finishes
  the two parts of it that were never built (oldest age, oldest-first order), then adds one line.
  Section 5.1 is not superseded.
- `2026-12-23-ceylonsafety-admin-dashboard-design.md` — the sibling screen. This document
  **borrows its money rule (5.1), its access-must-be-exactly-right section (8.5) and its card
  visual language**, and deliberately keeps the two screens' jobs apart (section 1 below).
- `docs/stories/S-101-admin-today-backend.md` and `S-102-admin-today-screen.md` — what was
  actually built. Unrelated to the new line; directly relevant to the two gaps.
- `report_daily_sales` in `20261029000001_schema_audit_views_anonymise.sql:390-409` — **not
  reusable here.** It is a per-day *sales* aggregate and counts chargebacks as paid orders
  (recorded as story L-002). The Today page reads `orders` directly, as it does today.

This work supersedes nothing.

---

## 1. Intent and why

`/admin` is the first screen a staff member sees. Its one job is to answer:
**"what needs doing right now, and in what order?"**

Its sibling `/admin/dashboard` answers a different question — "how is the business doing?" That
line must stay sharp. Counts, totals, charts and top-5 lists belong on the dashboard. Today holds
only things a person must act on.

Today the page shows five lines of bare numbers:

```
Comments waiting        3
Bank slips waiting      2
Download requests       5
Orders needing review   1
Today's orders          7    LKR 24,500
```

Three problems:

1. **A bare count cannot be prioritised.** "Comments 3" does not say whether the oldest has been
   waiting two hours or six days. The data layer already returns `oldestAt` for every queue
   (`types/admin.ts:QueueLine`); the page throws it away. This is an unbuilt part of section 5.1
   ("Count **and oldest age**"), not a new idea.
2. **The list is not sorted.** Section 5.1 says "one plain list, **oldest first**". The page
   renders a hardcoded order, so the most-neglected queue can sit at the bottom.
3. **Failed payments are invisible everywhere.** When a customer tries to pay and the payment
   fails, the order goes to `status = 'failed'` and nothing in the admin panel ever surfaces it.
   That is money that nearly arrived and a customer worth a phone call — the most actionable thing
   the site produces, and nobody can see it.

## 2. Goals

- A staff member can tell, in five seconds and without clicking, **which queue to open first**.
- Nothing has been waiting longer than it should without that being visible on the screen.
- Failed payments from today are visible to whoever may act on them.
- Today and the dashboard look like one product.

## 3. Non-goals

- Charts, totals, trends, top-5 lists, published counts — all dashboard, all already designed.
- New-users-today. It is business state, not work. Dashboard card 3 covers it.
- The `/admin/comments` page itself. Still a stub; the Today line keeps linking to it.
- A notifications or email digest. Today is a screen you visit, not something that reaches you.
- Configurable thresholds, per-user preferences, dismissing a line.
- Any change to the sidebar badges. They already show counts and ages and stay as built.

## 4. Anti-goals

Things that would make this a failure even if it technically works:

- **Today grows into a second dashboard.** If a line does not imply an action by a person, it does
  not belong here. The page must still be readable in five seconds.
- **A number here disagrees with the page its button opens.** Same anti-goal as the dashboard.
- **Urgency colour alone carries the meaning.** A colour-blind reader, or a screen-reader user,
  must get the same priority information in words.
- **The age is wrong rather than absent.** A stale or mis-timezoned age is worse than no age,
  because it will be trusted.

## 5. Owner decisions recorded here

| ID | Question | Decision (owner, 2026-12-23) |
|---|---|---|
| Approach | How far to take this? | **C** — finish section 5.1 (age + oldest-first), restyle as cards matching the dashboard, and add the failed-payments line. Chosen over A (age only) and B (age + restyle) because A and B surface nothing the admin could not already learn; only C does. |
| New lines | Which new lines? | **Failed payments today only.** New-users-today was offered and declined: it is business state, so it stays on the dashboard. |
| Money rule | Does Today use the dashboard's money rule? | **Yes, unchanged.** The dashboard design section 5.1 applies verbatim: gross, `orders.total_cents`, nothing subtracted, `chargeback` excluded, `formatPrice` only. The existing "Today's orders" line already follows it. |
| Comments link target | `/admin/comments` is still a stub | **Keep the line and the link**, same decision as dashboard cards 4 and 8. |

### 5.1 Urgency thresholds (CONFIRMED — proposed by the designer, accepted by the owner)

A queue line carries one of three urgency states, derived from `oldestAt`:

| State | When | Meaning |
|---|---|---|
| normal | oldest item < 24 h, or count is 0 | nothing to say |
| warning | oldest item >= 24 h and < 48 h | getting old |
| overdue | oldest item >= 48 h | this should already have been done |

Rules that make this honest:

- Thresholds are **wall-clock hours**, not working days. CeylonSafety has no published working
  calendar, and inventing one would be a design decision nobody has made.
- A count of 0 is always `normal`, whatever `oldestAt` says. (It should be `null` then, but the
  page must not depend on that.)
- The same three states apply to every queue line. Per-queue thresholds were considered and
  rejected: five numbers to tune, and no evidence yet about which queue is slower.
- "Today's orders" and "Failed payments today" are **summary lines, not queues** — they have no
  age and never carry an urgency state.

### 5.2 What "failed payments today" means (CONFIRMED — designer's call after the builder check)

- Source: `orders` where `status = 'failed'`, bucketed by **`updated_at`** within the current
  Asia/Colombo day.
- **Why `updated_at` and not `paid_at`:** the `orders_paid_at_consistency` constraint
  (`20261028000006_schema_cart_orders_coupons.sql:138-143`) forces `paid_at` to be `NULL` for
  every status except `paid` and `chargeback`. A failed order has no `paid_at`. `updated_at` is
  the moment it became failed.
- **Known limitation, recorded deliberately:** `updated_at` moves on *any* later write to the
  row. An order that failed yesterday and is touched today would count as today's. Nothing in the
  current code path edits a failed order, so this is correct today — but it is a reason not to
  build anything else on `updated_at` later. A dedicated `failed_at` column would be exact; it is
  a schema change for one line and is listed in section 10 instead.
- Shows **count and gross LKR** — the same two figures as "Today's orders", so the pair reads as
  "this much came in, this much did not".
- `cancelled` orders are **excluded**. A cancellation is a customer's choice, not a failure, and
  nobody needs to chase it.
- Permission: **`orders.read`** — the same gate as "Today's orders" and "Orders needing review".
  No new permission, no seed migration, no change to `PERMISSION_MAP`.

## 6. The page

Six lines. The four queues sort among themselves by age; the two summary lines are pinned at the
bottom, in the order given.

| # | Line | Kind | Shows | Urgency | Links to | Target exists? |
|---|---|---|---|---|---|---|
| 1 | Comments waiting | queue | count, oldest age | yes | `/admin/comments` | **no — stub** |
| 2 | Bank slips waiting | queue | count, oldest age, "needs second approval" count | yes | `/admin/bank-transfers` | yes |
| 3 | Download requests waiting | queue | count, oldest age | yes | `/admin/download-requests` | yes |
| 4 | Orders needing review | queue | count, oldest age | yes | `/admin/orders` | yes |
| 5 | Today's orders | summary | count, gross LKR | no | `/admin/orders` | yes |
| 6 | Failed payments today | summary | count, gross LKR | no | `/admin/orders` | yes |

Rows 1-4 are **ordered by `oldestAt` ascending** — the longest-waiting queue is first. Lines the
caller may not see are absent entirely, exactly as today; the sort runs over whatever is present.

Ordering rules the builder must follow:

- A queue with `count = 0` sorts **last among the queues**, whatever its `oldestAt` is. An empty
  queue is not urgent.
- Ties, and queues whose `oldestAt` is `null`, fall back to the fixed order in the table above, so
  the page never reshuffles between two renders of the same data.

### 6.1 Layout

A single column of full-width cards, not the dashboard's 3-column grid. Today is a priority list
and a list reads top-to-bottom; a grid would destroy the ordering that is the point of this work.
The cards use the dashboard's card chrome — border, radius, spacing, `tabular-nums` on the number
— so the two screens match.

```
Today
+----------------------------------------------------------+
| [!!] Download requests waiting        5       [ Open ]   |
|      oldest: 6d ago - overdue                            |
+----------------------------------------------------------+
+----------------------------------------------------------+
| [! ] Comments waiting                 3       [ Open ]   |
|      oldest: 2d ago - getting old                        |
+----------------------------------------------------------+
+----------------------------------------------------------+
|      Bank slips waiting               2       [ Open ]   |
|      oldest: 4h ago - 1 needs second approval            |
+----------------------------------------------------------+
+----------------------------------------------------------+
|      Orders needing review            0       [ Open ]   |
+----------------------------------------------------------+
------------------------- separator -------------------------
+----------------------------------------------------------+
|      Today's orders                   7       [ Open ]   |
|      LKR 24,500                                          |
+----------------------------------------------------------+
+----------------------------------------------------------+
|      Failed payments today            2       [ Open ]   |
|      LKR 7,800 did not arrive                            |
+----------------------------------------------------------+
```

Rules:

- The **words** "overdue" / "getting old" carry the meaning; the colour repeats it. Never colour
  alone (anti-goal 3). The urgency word is part of the card's accessible name.
- A queue at 0 shows no age line and no urgency — just the count, so the card stays quiet.
- The two summary lines sit under a visible separator, so "work" and "what happened" never blur.
- The empty state is unchanged: when no queue line is present at all, "Nothing is waiting."
  A caller who can see queues but all are at 0 sees the cards with zeros, not the empty state —
  that is the current behaviour and it is right.

## 7. Approaches considered

The owner chose **C**.

**A — Finish section 5.1 only.** Add the age and the oldest-first sort to the existing list. Pure
frontend, no new query, no migration, one role. Rejected: it fixes prioritisation but surfaces
nothing the admin could not already learn by opening each queue.

**B — A, plus the card restyle.** Same data, dashboard visual language. Rejected for the same
reason as A, with added cost: it buys appearance, not capability.

**C — B, plus the failed-payments line. (chosen)** The only option that shows something no admin
screen shows today. Cost: it crosses into the backend role (one new query, one new index, one new
result field, one new type), so the story needs both roles. The owner accepted that cost
explicitly.

**D — C, plus new-users-today.** Offered and declined. It would blur Today into the dashboard
(anti-goal 1).

## 8. How it is built

### 8.1 Data layer (backend role) — `lib/admin/today.ts`

Everything is an addition to the existing file. No existing behaviour changes.

- Add `countFailedPaymentsToday(supabase)`, mirroring `countTodayOrders` exactly: reuse
  `todayColomboRange()`, one `count: "exact", head: true` query plus one `total_cents.sum()`
  aggregate, filtered `status = 'failed'` and `updated_at` in `[start, end)`.
- Gate it behind the **existing** `permMap["orders.read"]`, alongside the two order lines it
  already guards. Nothing is added to `QUEUE_PERMISSIONS`.
- No change to `requireAnyQueuePermission`, to `getSuperAdminIds`, or to the audit write.
- `noStore()` and `force-dynamic` stay as they are.

**Index (required).** `orders_status_idx` is on `status` alone, so this query would scan every
failed order ever. Add a partial index in a new migration:

```sql
CREATE INDEX IF NOT EXISTS orders_failed_updated_idx
  ON public.orders (updated_at) WHERE status = 'failed';
```

This matches the shape already used for `orders_pending_verify_idx`. At 10,000 orders the query
then touches one day's failed rows, not the table.

### 8.2 Contract — `types/admin.ts` (backend writes, frontend consumes)

- `TodayOrdersLine` is already `{ count, grossCents }` and is exactly the shape the new line
  needs. **Reuse it** — do not add a near-identical type.
- Add one optional field to `AdminTodayResult`:
  `failedPaymentsToday?: TodayOrdersLine;` with a doc comment saying it requires `orders.read`
  and is bucketed by `updated_at` (5.2).

### 8.3 Page layer (frontend role) — `app/admin/page.tsx`

- Compute the urgency state from `oldestAt` in one small exported pure function, so it is unit
  testable on its own — the same pattern as `app/admin/format-relative-age.ts`. Put it next to
  that file.
- Render the age with the **existing** `formatRelativeAge` from `app/admin/format-relative-age.ts`.
  Do not write a second age formatter.
- Sort the queue lines per section 6 before rendering; summary lines are appended after.
- Replace the `<li>` rows with the card markup. Keep the list semantics (`<ul>` / `<li>` with the
  existing `aria-label`) — the cards are visual, the structure stays a list.
- Error mapping, the retry link and the empty state are unchanged.
- **Every new string** — the urgency words, "oldest:", the failed-payments label and its
  "did not arrive" subtitle, and every `sr-only` / `aria-label` value — goes into
  `messages/en.ts` first and is read with `t("key")`. No hardcoded text (project rule).
- No client component, no new dependency. The page stays a server component.

### 8.4 Access

This page's gate does **not** change: any staff member with at least one of the four queue
permissions may open it, and each line appears only for its own permission. The new line rides on
`orders.read`, which is already enforced.

Per the project's access-check rule, the test matrix must still be proved, now including the new
line:

| Role / caller | `/admin` | Sees failed-payments line |
|---|---|---|
| Super Admin | full page | yes |
| Admin (has `orders.read`) | full page | yes |
| Editor without `orders.read` | page, other lines only | **no** |
| Staff with only `comments.moderate` | page, comments line only | **no** |
| Signed-in customer | `not_allowed`, clean | no |
| Signed out | existing admin sign-in redirect | no |

`mfa_required` and `reauth_required` keep their own messages and a way forward — they mean
"has access, not right now", never the denial message.

### 8.5 Tests (written before the code)

One per acceptance criterion and per edge case, not a sample.

Unit — urgency function: under 24 h gives normal; exactly 24 h gives warning; 47 h gives warning;
exactly 48 h gives overdue; `count = 0` with an old `oldestAt` gives normal; `oldestAt = null`
gives normal.

Unit — sorting: oldest queue renders first; a 0-count queue sorts last even with the oldest
`oldestAt`; two equal ages keep the fixed fallback order; absent lines do not break the sort.

Unit — page: the urgency **word** is in the accessible name, not just the colour; a 0-count queue
renders no age line; the failed-payments line renders count and `formatPrice` gross; the
separator divides queues from summaries; the empty state still fires when no queue line is present.

Unit — data layer: `failedPaymentsToday` is present for a caller with `orders.read` and absent
without it; a `cancelled` order is not counted; a `failed` order from yesterday is not counted; a
`failed` order from today is counted with its `total_cents`; zero failed orders returns
`{ count: 0, grossCents: 0 }`, never an error.

pgTAP: the new index exists; a plain customer still cannot read `orders` rows that are not theirs
(existing RLS, re-asserted because this story adds a new read path).

Edge: brand-new site — every count 0, every age `null`, no crash.

## 9. Constraints

- **No OPEN requirement blocks this work.** REQ-140 and REQ-147 are CONFIRMED; REQ-141 is
  confirmed out of scope. REQ-155 / REQ-156 (tax, invoice contents) are still OPEN and remain
  non-blocking for the same reason as on the dashboard: this page never computes tax.
- Roles: **backend** owns `lib/admin/today.ts`, `types/admin.ts` and the migration;
  **frontend** owns `app/admin/page.tsx`, the urgency helper and `messages/en.ts`. Neither edits
  the other's files; the contract is the one new optional field in 8.2.
- Performance: every query stays count-or-aggregate only. No query may return a row count that
  grows with the table (the dashboard's rule, applied here).
- Security: no new permission, no new view, no new RPC, no service-role call beyond the two the
  file already makes. This is deliberately the lowest-risk shape available.

## 10. Known follow-ups (not this work)

- **A `failed_at` column on `orders`**, so failed payments are bucketed by when they failed rather
  than by `updated_at` (5.2). Needed before anything else is built on failed-order timing.
- **`/admin/comments`** — still a stub that line 1 links to.
- **Chasing a failed payment** — the line shows the count; there is no flow that records that
  somebody called the customer. If that is wanted, it is its own story.
- `report_daily_sales` counting chargebacks as paid orders — already story L-002.

## 11. What is left to the builder

- Tailwind classes for the cards and the separator, following the dashboard's card component.
- Whether the urgency state is a border colour, a left bar or a dot — the rule is only that the
  word carries the meaning and the colour repeats it.
- Whether the urgency helper returns a string union or a small object; it must be pure and
  exported.
- Test file layout.

## 12. Delivery

Two pull requests into `dev`, in order:

1. **Doc PR** (this document). No code.
2. **Implementation PR** — one story (`L-003` in `STORIES.local.md`), both roles, run in its own
   session.

Definition of done for PR 2:

> **After this merges, a user can:** a staff member opens `/admin`, sees their queues as cards
> ordered longest-waiting first, each showing how long its oldest item has been waiting and saying
> in words when that is overdue; and a staff member with `orders.read` sees how many payments
> failed today and how much money that was.
>
> **After this merges, these still do NOT work:** there is no way to record that a failed payment
> was chased; `/admin/comments` is still an empty stub, so line 1 still opens a blank page;
> failed payments are dated by `updated_at`, not by a true `failed_at`; no new-users-today line;
> no charts, totals or trends on this page — those are the dashboard.

## 13. Change log

| Version | Date | Change |
|---|---|---|
| v1 | 2026-12-23 | First version. Extends admin-panel-design section 5.1. Records the owner's choice of approach C, the urgency thresholds, and the `updated_at` limitation for failed payments. |
