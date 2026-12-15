# SE347 — Candidate Update 8 (P7-14/P7-19/P7-22/P7-24) — review 13/12/2026

**Scope:** Review from local source ZIP + prior local manual/API evidence. Do not claim new browser E2E or complete remote CI in this review.

## Fix included in this PR
- P7-14: `PasswordSessionConfirm` previously showed user-selectable remote-session revocation/preservation, but only wrote a localStorage key that cannot revoke JWTs on another device. Replace those nonfunctional options with an accurate explanation; retain explicit local logout and finish action. No Backend API changes.
- Adjust existing password flow regression tests: password change and in-app recovery continue to work; completion does not emit the false remote-revoke signal.

## Logical checks by weekly task
| Task | Code / evidence | Status / next integration |
|---|---|---|
| P7-14 Forgot/reset | Local API requests: forgot returns success + 15-minute expiry; invalid token HTTP 410; user manually confirmed old password denied and new password works | Local flow PASS; real mail delivery NOT verified |
| P7-14 Change password | User demonstrated correct-password success and wrong-password validation; modal flows covered in `password-and-billing.test.jsx` | Local change PASS; remote JWT revocation not proven on current Backend |
| P7-14 OTP/Google | `candidate-week7-auth-api-contract.test.js` and `candidate-week7-google-oidc.test.js` exist; API/backend PR #70 remains draft/unmerged as last checked; no credentials for live SMTP/OAuth | BLOCKED for live testing; **do not** mark PASS |
| P7-19 Avatar | `candidate-week7-avatar-{contract,ui}` tests exist; user reported image preview works but save fails in live backend | BLOCKED on backend/media integration; not changed here |
| P7-22 Saved Jobs | Contract/card/heart/session tests exist; user confirmed saved hearts persist after refresh following local SQL whitespace repair | Manual local scenarios reported PASS; local `SavedJobService.java` change is uncommitted and deliberately excluded from this PR |
| P7-24 QA | Existing `docs/qa/p7-24-candidate-update8-selftest.md` lists automated passes; real browser E2E/responsive/clean machine and cross-owner review are not completed | PENDING, not yet signed off |

## Verification required for merge
1. `npm --prefix frontend test` (all test suites), `npm --prefix frontend run lint`, `npm --prefix frontend run build` on a machine with dependencies installed.
2. Confirm CI on PR head, and inspect file diff (only P7-14 UI/tests and this report).
3. After Backend PR #70 is merged and configured, execute live OTP/SMTP, Google, session revocation and avatar integrations; coordinate with task owners.
4. Do not change Backend Saved Jobs working-tree diff within this PR.

**QA statement:** Static review and previously reported evidence are not equivalent to a new full end-to-end test run.
