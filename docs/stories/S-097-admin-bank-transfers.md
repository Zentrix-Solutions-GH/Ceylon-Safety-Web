
## Blockers

### Blocker 1: BankQueueItem type missing firstApprovedBy field
**Status:** Requires backend task  
AC6 requires the UI to show "who gave the first approval", but `types/bank-slip.ts` `BankQueueItem` type (delivered by S-084) has no `firstApprovedBy` or `firstApprovedByName` field. The story consumes existing types only; this field must be added by the backend role in a separate task or S-084 amendment before AC6 can be implemented.

### Blocker 2: AC4 missing step-up MFA code collection
**Status:** AC requires clarification  
S-084 defines `approveBankOrder(orderId, slipId, code)` and `rejectBankOrder(orderId, slipId, reason, code)` where `code` is a step-up authenticator code (S-038 helpers). AC4 makes no mention of collecting this code from the staff member. The UI must present a step-up prompt and pass the code, or the server call will fail with `mfa_required`. AC4 must be updated to include the step-up UX.

### Blocker 3: M6/M7 second-approval rule still PROPOSED in design doc
**Status:** Requires owner confirmation in writing  
The story asserts "M6/M7 is confirmed and must be implemented", but `docs/superpowers/specs/2026-10-11-ceylonsafety-commerce-design.md` section 483 still lists "PROPOSED, pending owner". Per CLAUDE.md "never guess" rule, formal confirmation must be recorded in the design doc or a new decision document before AC6 (second-approval badge and second-approver enforcement) is coded.

**Next steps:**
1. Backend owner: add `firstApprovedBy` (name or ID) field to `BankQueueItem` in types/bank-slip.ts, or create a follow-up story.
2. Story owner: update AC4 to include "collect step-up MFA code via step-up prompt before calling server action".
3. Product owner: confirm M6/M7 (second-approval above LKR 25,000 and no self-approval) in writing and update the design doc to reflect CONFIRMED.

## Out of scope

- Editing order amounts (admin cannot change amounts)
- Refund recording

## Assumptions accepted

- Slip display uses a signed link fetched from the server (never a public URL)

## Test plan

| Test | Type | File |
|---|---|---|
| No bank_transfers.review → 403 | unit | `__tests__/app/admin/bank-transfers.test.tsx` |
| DataTable renders queue | unit | `__tests__/app/admin/bank-transfers.test.tsx` |
| Reject without reason → prevented | unit | `__tests__/app/admin/bank-transfers/[id].test.tsx` |
| Self-approval blocked | unit | `__tests__/app/admin/bank-transfers/[id].test.tsx` |
| Approve success → back to queue + toast | unit | `__tests__/app/admin/bank-transfers/[id].test.tsx` |

## Plan

Prior art: S-084 (bank approval backend, `approveBankOrder`, `rejectBankOrder`); commerce design section 10 (bank transfer queue spec); S-045 (admin shell, DataTable). Detail page at `app/admin/bank-transfers/[id]/page.tsx`.

## Evidence

<!-- Paste scripts/check.sh output here after Step 7 -->

```
$ bash scripts/check.sh
```

## Review notes

<!-- Filled in by reviewer/security-reviewer agents and /full-review -->

## After this merges

- S-104 (admin order detail) links to this queue from payment event timeline
