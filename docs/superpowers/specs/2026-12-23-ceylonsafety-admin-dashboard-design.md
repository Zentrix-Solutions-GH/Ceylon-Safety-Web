# CeylonSafety — Admin dashboard design

Version: v1
Date: 2026-12-23
Owner decisions in this document: REQ-147, REQ-141, A4 (M16), REQ-155/REQ-156 scope boundary
Status: awaiting owner approval

Prior art: searched `grep -ril "dashboard" docs/` and, after a reviewer pass,
`grep -rn "report_\|home_counters" supabase/migrations/`. Found the admin panel design
(`2026-10-17-ceylonsafety-admin-panel-design.md`) sections 5.1 (Today list, built as S-101/S-102)
and 5.2 (dashboard tiles, cut from the minimum pending REQ-147); the requirements doc rows
REQ-140 (CONFIRMED), REQ-141 (OPEN), REQ-147 (OPEN), REQ-155/REQ-156 (OPEN); and story files
S-101 and S-102. This document **supersedes section 5.2** of the admin panel design: it answers
REQ-147 and REQ-141 and replaces "tiles" with the card grid below. It does **not** change the
Today list (5.1), which stays exactly as built.

Three existing SQL objects overlap this work and the builder must read them before writing a
query — all in `supabase/migrations/20261029000001_schema_audit_views_anonymise.sql`:

- `report_daily_sales` (:390-409) — per-Colombo-day `paid_orders` and gross cents, split by
  provider. Closest existing thing to card 1. At the time of writing it could not be reused: its
  `paid_orders` was `COUNT(*)` over `WHERE status IN ('paid','chargeback')`, so it counted
  chargebacks as paid orders, contradicting the money rule in 5.1. **Story L-002 fixed that** —
  every paid aggregate now filters `status = 'paid'` and the `chargebacks` column reports them
  separately. The dashboard still builds its own views rather than reusing it, because it needs
  per-month rather than per-day buckets. It is service-role only and is not surfaced on any page
  today.
- `home_counters` (:359-380) — the public definitions of published articles, published documents,
  registered users and total downloads. Cards 3, 5 and 7 follow these definitions, with the one
  deliberate difference recorded in 8.1.1.
- `report_top_documents` (same file) — existing top-documents aggregate; read before writing
  card 5.

---

## 1. Intent and why

`/admin/dashboard` exists as an empty stub (`export default function Page() { return null; }`).
The owner wants it to answer one question at a glance: **how is the business and the site doing?**

This is deliberately different from `/admin` (the Today list), which answers **what needs doing
right now**. Today = work queues. Dashboard = the state of the business.

The dashboard is a grid of cards. Each card shows one big number, a small preview (a chart or a
top-5 list), and links to the full page for that area.

## 2. Goals

- One screen that shows income, orders, users, content and engagement together.
- Each card is a door: click it to reach the page that holds the detail.
- Income and user growth shown as charts over time, not just today's number.
- Fast at 10,000 orders and 10,000 users.

## 3. Non-goals

- The Today list. It stays at `/admin` unchanged.
- Costs, expenses, VAT/tax, PayHere fees, profit. Owner decision: these belong on a **separate
  future Expenses page**, together with per-order cost and profit. Not in this work.
- Filling in the 24 empty admin pages (section 9). A separate story each.
- Date-range pickers, CSV export, drill-down reports (REQ-141, section 7).
- Visitor or page-view analytics (that is GA4, REQ-193).

## 4. Anti-goals

Things that would make this a failure even if it technically works:

- A number on the dashboard that disagrees with the number on the page the card links to.
- A money figure whose meaning is ambiguous — the reader must never have to ask "is this before
  or after fees?".
- A page that gets slower as the business grows.

## 5. Owner decisions recorded here

| ID | Question | Decision (owner, 2026-12-23) |
|---|---|---|
| REQ-147 (Q38) | Which charts, date filters and money figures? | CONFIRMED. Charts: gross sales, orders, user growth — **rolling last 12 Asia/Colombo months**, ending with the current (partial) month; not Jan–Dec of the calendar year. No date-range picker in this work. Money figure: gross, defined in 5.1 below. |
| REQ-141 | Other admin reports | CONFIRMED as **not in this work**. `/admin/reports` stays empty; reports are a later story. |
| M16 (recorded as "A4" in M16's Affects column; `A4` is not a standalone ID in this repo) | Who may see the dashboard? | **Super Admin and Admin. Editor may not.** (The role formerly called "Maintainer" is named `editor` in this codebase since migration `20261103000001`.) |
| REQ-155 / REQ-156 | Tax/VAT, invoice contents | Still OPEN, and **deliberately not blocking**. The dashboard never computes tax, so the OPEN answer cannot change it. See 5.1. |
| REQ-051 | Document prices | Not applicable. Figures come from real `orders` rows, never from a price list. |
| Empty link targets | Two cards link to pages that are still stubs | Owner decision: **keep both cards and both links.** Do not remove or disable them. Raised and reaffirmed in the design conversation. |

### 5.1 The money rule (binding)

**Every money figure on this page is what the customer paid. Nothing is subtracted.**

- Source: `orders.total_cents`, rows with `status = 'paid'`, bucketed by `paid_at`.
- No subtraction of PayHere fees, VAT, tax, refunds or costs.
- Both payment providers count: `payhere` and `bank_transfer`.
- `chargeback` rows are **excluded** from income and from the orders count. (`paid_at` is set for
  both `paid` and `chargeback`, so the query must filter on `status`, not on `paid_at` alone.)
- Labels must say **"Gross sales (LKR)"**, never bare "Income" or "Revenue", so the figure stays
  unambiguous after REQ-155 is answered.
- Rendered through the existing `formatPrice` helper in `lib/utils/price.ts`. Cents → LKR happens
  in that one helper, nowhere else.

## 6. The cards

Eight cards, in this order. Each: big number, preview, whole card is the link.

| # | Card | Big number | Preview | Links to | Link target exists? |
|---|---|---|---|---|---|
| 1 | Gross sales | This Colombo month, LKR | 12-month line chart | `/admin/orders` | yes |
| 2 | Orders | Paid orders this Colombo month | 12-month line chart | `/admin/orders` | yes |
| 3 | Users | Total registered users (staff excluded) | 12-month cumulative growth line | `/admin/users` | yes |
| 4 | Comments | Pending moderation count | Newest 5 pending (author + first line) | `/admin/comments` | **no — stub** |
| 5 | Documents | Published count | Top 5 by `purchase_count` | `/admin/documents` | yes |
| 6 | Downloads | Downloads this Colombo month | Top 5 documents by downloads this month | `/admin/documents` | yes |
| 7 | Articles | Published count | Top 5 by `view_count` | `/admin/articles` | yes |
| 8 | Videos | Published count | Newest 5 published | `/admin/videos` | **no — stub** |

Notes the builder needs:

- **Comments** means both `article_comments` and `video_comments`, `status = 'pending'`, merged
  and sorted by `created_at` descending. The count is the sum of both tables, and it **must apply
  the same super-admin-author exclusion as `lib/admin/today.ts:141-173`** (`getSuperAdminIds()`).
  Without it, this card, the sidebar badge and the Today list would show three different numbers,
  which is anti-goal 1. *Designer's call after the builder check.*
- **Comment preview lines** join `profiles.display_name`. Bodies are user-written content:
  truncate to 60 characters with an ellipsis, render as React text (never `dangerouslySetInnerHTML`).
  *Designer's call.*
- **Published counts** (documents, articles, videos) use the `home_counters` definition:
  `status = 'published' AND published_at <= now() AND deleted_at IS NULL`. *Designer's call.*
- **Videos** has no `view_count` column (only `like_count`, `comment_count`), which is why its
  preview is "newest 5" and not "top 5 viewed".
- **Downloads** this month comes from `download_logs.downloaded_at`, not from the
  `documents.download_count` running total (that total is all-time).
- **Card 6 links to `/admin/documents`, not `/admin/download-requests`.** The latter is the
  download-*request* approval queue; nothing on it relates to "downloads this month", so the card
  would mislead whoever clicked it. Downloads belong to documents. *Designer's call after the
  builder check; the owner may override.*
- Cards 4 and 8 link to stub pages today. Per the owner decision in the section 5 table ("Empty link targets"), they ship as-is.

### 6.1 Layout

The axis runs over the rolling 12 months ending with the current one.

Responsive grid: 3 columns on desktop, 2 on tablet, 1 on mobile. Cards are equal height.

```
Dashboard
┌─────────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐
│ Gross sales (LKR)   │ │ Orders (this month) │ │ Users               │
│ 248,500             │ │ 62                  │ │ 1,284               │
│      ╱╲    ╱        │ │     ╱╲   ╱╲         │ │        ╱            │
│  ╱╲╱  ╲╱╲╱          │ │ ╱╲╱  ╲╱╲╱           │ │   ╱╲╱╲╱             │
│ Jan 26 ..... Dec 26 │ │ Jan 26 ..... Dec 26 │ │ Jan 26 ..... Dec 26 │
└─────────────────────┘ └─────────────────────┘ └─────────────────────┘
┌─────────────────────┐ ┌─────────────────────┐ ┌─────────────────────┐
│ Comments          4 │ │ Documents        28 │ │ Downloads  this mo  │
│ • Nimal — "Great…"  │ │ • Fire Checklist 42 │ │ 318                 │
│ • Kamal — "Can I…"  │ │ • PPE Signs      31 │ │ • Fire Checklist 42 │
│ • Sunil — "Thank…"  │ │ • Toolbox Talk   27 │ │ • PPE Signs      31 │
│ • Ayesha — "Is…"    │ │ • Height Work    19 │ │ • Toolbox Talk   27 │
│ • Ruwan — "Where…"  │ │ • Chemical Safe  12 │ │ • Height Work    19 │
└─────────────────────┘ └─────────────────────┘ └─────────────────────┘
```

## 7. Approaches considered

The owner chose **A**.

**A — Aggregate in SQL, draw charts as server-rendered inline SVG. (chosen)**
Postgres does the `GROUP BY month`; the page receives 12 rows per chart regardless of table size.
Charts are hand-written `<svg><polyline>` elements rendered on the server, like the existing
`/admin` page. No new dependency, no client JavaScript, no bundle cost. Trade-off: simple charts
— no hover tooltips — and roughly 60 lines of coordinate maths we own.

**B — Same SQL, charts from a library (Recharts or similar).**
Tooltips, animation and axes out of the box. Rejected: adds a dependency and 100 KB+ of
JavaScript to the admin bundle, forces the cards to become client components, and chart-library
accessibility is uneven against this project's a11y rules. If tooltips are wanted later, the SQL
layer is unchanged and only the chart component swaps.

**C — One async server component per card, each in its own `<Suspense>`.**
A slow card would not block the others. Rejected for now: eight database round trips instead of
one, plus eight loading skeletons, for a page that will not be slow at this data size.

## 8. How it is built

### 8.1 Data layer (backend role)

One entry point, mirroring the existing `lib/admin/today.ts` shape:

- `lib/admin/dashboard.ts` exporting `getAdminDashboard(): Promise<ActionResult<AdminDashboardResult>>`.
- `"server-only"` at the top; `unstable_noStore()` inside, as `today.ts` does.
- Permission gate before any query: Super Admin or Admin only. Editor and every other role get
  the existing **`not_allowed`** code (`types/auth.ts:24`, used at `lib/admin/today.ts:73,81`).
  There is no `forbidden` code in this codebase. MFA / re-auth / rate-limit codes are reused from the
  existing staff-auth helpers, so the page's error states match `/admin`.
- Aggregates run as **SQL**, not as row fetches into JavaScript. The 12-month series are grouped
  in Postgres. Builder's choice of SQL views vs `SECURITY DEFINER` RPCs — RPCs are suggested, to
  match the existing `*_locked` RPC pattern in this schema — but the rule is firm: **no query may
  return a row count that grows with the size of the table.**
- Every monthly bucket is an **Asia/Colombo** calendar month. Reuse / extend the existing
  `todayColomboRange()` helper in `lib/admin/today.ts` rather than writing a second timezone
  implementation.
- Months with no data return zero, not a gap — the chart must have 12 points always.
- The result type goes in `types/admin.ts` (contract: backend writes, frontend consumes), next to
  the existing `AdminTodayResult`.

### 8.1.1 What "registered users (staff excluded)" means

`profiles` has no role column; staff membership lives in `user_roles`. All three points below are
the designer's call after the builder check, not owner decisions:

- Count `profiles` rows where `deleted_at IS NULL` **and the profile has no `user_roles` row**.
  That is the literal reading of "staff excluded" and covers every staff role, not just
  `super_admin`.
- The growth chart buckets by `profiles.created_at`, and the line is **cumulative total** (the
  running number of users at the end of each month), not new-users-per-month.
- This figure will deliberately differ from the public `home_counters.registered_users`, which
  excludes deleted profiles but **not** staff. The dashboard card is an internal business figure;
  the home counter is public marketing. Anti-goal 1 is about the dashboard disagreeing with the
  page the card links to (`/admin/users`), not with the public home page — so `/admin/users` must
  count users the same way.

### 8.2 Page layer (frontend role)

- `app/admin/dashboard/page.tsx`: async server component, `export const dynamic = "force-dynamic"`,
  `robots: { index: false, follow: false }` — same as `app/admin/page.tsx`.
- One `DashboardCard` component in `components/`: title, big number, preview slot, href. Whole
  card is one link; the big number uses `tabular-nums`.
- One `SparkLine` component: takes `{ label, value }[]`, returns inline `<svg>`. Needs an
  accessible name and a text fallback (a visually-hidden sentence giving first and last value) so
  the chart is not information that only sighted users get.
- Error states reuse the mapping already in `app/admin/page.tsx` (`mfa_required`,
  `reauth_required`, `rate_limited`, generic) with a retry link.
- Empty / new-site state: zeros and empty previews must render without crashing. A brand-new site
  with no orders shows `LKR 0` and a flat line, not an error.
- **Every user-visible string** — including `sr-only` text and `aria-label` values — goes in
  `messages/en.ts` first and is read with `t("key")`. No hardcoded text (project rule).

### 8.3 Navigation and access

- Add a Dashboard item to `AdminSidebar.tsx`, visible to Super Admin and Admin only, placed
  directly under the Today group.
- Permission name: `dashboard.view`. M16 made it a proposed addition to the R6 list; the owner has
  now confirmed Super Admin + Admin. Three things must land together, or
  `supabase/tests/permission-map.test.ts` fails — it asserts `PERMISSION_MAP.admin` equals the
  seeded `role_permissions` rows:
  1. a **new seed migration** inserting `('admin', 'dashboard.view')`;
  2. `dashboard.view` added to `ADMIN_PERMISSIONS` in `lib/auth/permissions.ts`;
  3. **nothing** added to `EDITOR_PERMISSIONS`.
  Super Admin is not seeded and never is — it passes every permission check by role
  (`hasPermission` in `AdminSidebar.tsx` and the server-side equivalent). "Seeded for both roles"
  in an earlier draft was wrong. *Designer's call after the builder check.*
- The owner's "Editor may not" decision is a product rule, not just a default. The seed must not
  grant `dashboard.view` to `editor`, and the pgTAP permission-matrix test asserts that it is
  absent for `editor`. (A Super Admin could in principle grant it later; that would be a
  deliberate act, and the test records the intended state.)

### 8.3.1 Security of the aggregate layer

Postgres **views do not take RLS policies**. The project's existing pattern for staff-only
aggregates is service-role-only access — see `report_daily_sales`
(`20261029000001_schema_audit_views_anonymise.sql:407-409`, "Service-role only access (no RLS
policy for anon/authenticated)") and `bank_transfer_queue` (noted at `lib/admin/today.ts:176-178`).
Follow it. All of this is the designer's call after the builder check:

- New views: `REVOKE ALL` from `anon` and `authenticated`; read only through the service-role
  client, from server code that has already run the permission gate in 8.1.
- If a `SECURITY DEFINER` RPC is used instead, it **must re-check the caller's permission inside
  the function**. A `SECURITY DEFINER` RPC that is callable by `authenticated` and trusts the
  caller would let a signed-in `editor` — or any customer — read business figures straight over
  PostgREST. This is the single highest-risk part of this story.
- New tables, if any, get RLS as normal.
- pgTAP proves: `anon` cannot read, a plain customer cannot read, and an `editor` cannot read —
  through the view, and through the RPC if one exists.

### 8.5 Access must be exactly right (owner requirement)

The owner raised this as a first-class requirement for this page, not a detail. Three things must
all hold, and each is tested:

1. **Someone without access never sees it.** Not the page, not the sidebar link, not the data.
2. **Someone with access is never blocked.** No hidden page, no missing link, no error screen, no
   empty card where a number belongs.
3. **No errors either way.** A denied visitor gets a clean, deliberate "not allowed" result — never
   a crash, a blank white page, a redirect loop, or a stack trace.

| Role | `/admin/dashboard` | Sidebar link | Data (view / RPC, called directly) |
|---|---|---|---|
| Super Admin | full page | shown | readable through the server gate |
| Admin | full page | shown | readable through the server gate |
| Editor | `not_allowed`, clean | hidden | refused |
| Any other staff role | `not_allowed`, clean | hidden | refused |
| Signed-in customer | `not_allowed`, clean | hidden | refused |
| Signed out | existing admin sign-in redirect | n/a | refused |

Rules the builder must follow:

- The server decides. A hidden sidebar link is **not** access control — the page itself and the
  data layer each check independently. Typing the URL directly must fail for a denied role.
- The denial path is the existing one: `not_allowed` from the data layer, mapped to a sentence in
  the page, exactly as `/admin` already does. Nothing new is invented.
- MFA and re-auth states (`mfa_required`, `reauth_required`) are "with access, not right now" —
  they must show their own clear message and a way forward, never the denial message.

**Required tests** — one per row of the table above, not a sample:

- Unit: the data layer returns the full result for Super Admin and for Admin, and `not_allowed`
  for editor, for another staff role, and for a customer.
- Unit: the sidebar renders the Dashboard item for Super Admin and Admin, and does not render it
  for editor or any other role.
- Unit: the page renders every card for an allowed role with normal data, and renders the denial
  sentence — not a crash — for a denied role.
- Unit: an allowed role with zero data (brand-new site) sees zeros and flat charts, not an error.
- pgTAP: `anon`, a customer, and an `editor` cannot read the new view, and cannot call the RPC if
  one exists.

## 9. Recorded, not designed: the empty admin pages

Twenty-four admin pages are still `return null` stubs. This is a record for story planning only;
none of them is designed here.

`comments`, `videos` (+ `new`, `[id]/edit`), `pages` (+ `[slug]/edit`), `banners` (+ `new`,
`[id]/edit`), `trainers` (+ `new`, `[id]/edit`), `coupons` (+ `new`, `[id]/edit`), `courses`
(+ `new`, `[id]/edit`), `audit-log`, `email-logs`, `activity-images`, `reports`, `dashboard`
(this work), plus `documents/[id]/preview`.

Non-admin stubs also found: `app/(auth)/suspended`, `app/(public)/documents/[slug]`.

## 10. Known follow-ups (not this work)

- ~~**`report_daily_sales` counts chargebacks as paid orders.**~~ Found during the builder check
  on 2026-12-23 and **fixed in story L-002**, together with the identical defect in
  `report_top_documents`. Both now count only `status = 'paid'`.
- The 24 empty admin pages in section 9.
- The Expenses page (costs, VAT, PayHere fees, profit per order).

## 11. What is left to the builder

- Exact SQL shape: views vs RPCs, and index choices (`orders(status, paid_at)` and
  `download_logs(downloaded_at)` are the likely additions).
- SVG coordinate maths and chart dimensions.
- Tailwind grid classes and card spacing, following existing admin styling.
- The builder may add new-users-per-month as a subtitle under the cumulative line if it reads
  better; the line itself stays cumulative (8.1.1).
- Test layout: one test per acceptance criterion and per edge case, written before the code
  (project rule).

## 12. Delivery

Two pull requests into `dev`, in order:

1. **Doc PR** (this document + the requirements-doc updates for REQ-147, REQ-141, A4). No code.
2. **Implementation PR** — a story run in its own session, needing both the backend and the
   frontend role.

Definition of done for PR 2:

> **After this merges, a user can:** a Super Admin or Admin signs in, opens `/admin/dashboard`,
> and sees eight live cards — gross sales, orders and user growth with 12-month charts, plus
> pending comments, documents, downloads, articles and videos — and clicking any card opens that
> area's admin page.
>
> **After this merges, these still do NOT work:** costs, expenses, VAT, PayHere fees and profit
> (separate Expenses page, not built); date-range filters and CSV export (REQ-141, not built);
> the Comments and Videos admin pages themselves, which are still empty stubs, so cards 4 and 8
> link to blank pages by owner decision; `/admin/reports`, still empty.

## 13. Change log

| Version | Date | Change |
|---|---|---|
| v1 | 2026-12-23 | First version. Supersedes admin-panel-design section 5.2. Records owner decisions on REQ-147, REQ-141, M16/A4, and the money rule. |
| v1.1 | 2026-12-23 | Builder check. Fixed: `forbidden` → `not_allowed`; dangling 5.5 reference; "A4" is not a standalone ID. Added prior art for `report_daily_sales`, `home_counters`, `report_top_documents`. Defined rolling-12-month windows, the super-admin comment exclusion, "staff excluded" (new 8.1.1), the `dashboard.view` seed migration and the permission-map test, and 8.3.1 on view/RPC security. Card 6 re-pointed to `/admin/documents`. Added 8.5, the owner's access requirement with a test per role. Recorded the `report_daily_sales` chargeback defect as a follow-up. |
