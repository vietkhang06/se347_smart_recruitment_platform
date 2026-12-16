# P7-24 - Candidate Week 7 Update 8: self-test / handover

- Scope / owner: Nguyen Thong (PNT), P7-14 / P7-19 / P7-22 / P7-24 only.
- Local branch: `feature/update_8_pnt-week7-candidate-fe`.
- Source verified: 26 approved frontend and test files from the latest uploaded local Update 8 snapshot plus signed-off patches.
- Date: 2026-12-12 (Asia/Ho_Chi_Minh).
- Automated QA: **PASS**; [2m Test Files [22m [1m[32m43 passed[39m[22m[90m (43)[39m; Tests  324 passed (324).
- Lint: exit 0 (existing warnings may remain). Build: exit 0. Git diff check: exit 0.
- Read-only Backend smoke: readiness HTTP 200; public jobs HTTP 200.
- QA test outputs are local in %TEMP%/SE347_P724_FinalQA_* and are not published as secrets/log archives.

## Case / expected / actual / outcome

| Task / case | Expected | Actual evidence | Outcome |
| --- | --- | --- | --- |
| P7-14 Candidate email login, registration, OTP, resend/reset and GET me | FE matches Auth API contract, role/name and pending verification | Relevant Vitest regression tests passed; no real SMTP OTP run | **AUTO PASS; LIVE BLOCKED by PR #70 / SMTP** |
| P7-14 Google Candidate callback / PKCE | Validate CSRF state, code verifier, token and session on GET me | Candidate Google OIDC unit tests passed with mocks | **AUTO PASS; LIVE BLOCKED by PR #70 / OAuth credentials** |
| P7-19 avatar | Candidate preview/save/cancel/clear; upload binds media ID, Header/Profile reflect changes | Avatar contract/UI tests passed using mocks | **AUTO PASS; LIVE BLOCKED by PR #70 / media storage setup** |
| P7-22 Saved Jobs | Heart from card/detail/list uses Candidate API; rollback/retry/rapid-click/session isolation | Saved Jobs contract/context/card/detail tests passed | **AUTO PASS; browser API session PENDING** |
| P7-24 Candidate browser: Auth/profile/Job/CV/apply/history/matching/saved | Full candidate workflow against a real Backend | Not executed in this evidence run | **PENDING MANUAL / REAL API** |
| P7-24 negative cases / responsive | 401/403/409/offline, expired/closed/duplicate job, invalid CV MIME/size/corrupt, keyboard/loading/empty and 1366/768/390 widths | Frontend regression suites passed where present; no comprehensive real-browser evidence yet | **PENDING MANUAL** |
| P7-24 cross-check Recruiter and clean-machine/readback | Cross-owner RC verification according to team schedule | Not executed | **PENDING TEAM DEPENDENCY** |

## Integration blockers and ownership

- Backend Auth OTP / Google / media binding: Phuc Khang - PR #70 not merged at report time; SMTP/OAuth setup depends on assigned owners.
- Shared Auth/guards: Bao Khanh owns core integration. This candidate change does not claim shared Auth ownership.
- Saved Jobs Backend on main is owned by Dai Hung. Docker health/public Jobs smoke does **not** constitute an authenticated Saved Jobs E2E pass.
- No real request IDs, DB IDs, worker IDs, screenshots or video are claimed. Add those only after actual browser/RC self-test.

## Submission policy

- Code-ready for PR review, **not signed off as a completed P7-24 browser acceptance test**.
- No changes to Backend, AI worker, production DB, Recruiter or Admin are included in this Candidate FE submission.
- Full end-to-end approval requires owner self-test and evidence in the agreed RC environment.