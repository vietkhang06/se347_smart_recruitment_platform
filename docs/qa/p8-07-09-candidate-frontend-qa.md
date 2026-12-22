# Candidate Update 9 - P8-07 / P8-09

- Baseline: origin/main 35adbf5fcb09cea72d156e5532d2ab94cfbedff7
- Run: 2026-12-21 09:31:53 +07:00
- Branch: feature/update_9_pnt-candidate-fe

## Implemented
- P8-07: clear stale saved IDs when GET fails; prevent false saved-heart state.
- P8-07: regression for GET 500 and retry recovery.
- P8-09: fix job-detail heading hierarchy while preserving visual sizes.

## Automated QA
- Frontend tests: PASS (command exit code 0)
- Frontend lint: PASS (command exit code 0; warnings may remain)
- Frontend build: PASS (command exit code 0)
- Counts and detailed logs: use actual local terminal output.

## Pending live acceptance
- P8-07: PostgreSQL-backed save/remove, count, retry, refresh, account isolation.
- P8-08: real OTP, Google OAuth, avatar, Header/Profile 1440/390.
- P8-09: browser flow, CV version snapshot, four Candidate screens.
- No live E2E PASS is claimed.