# Isolated P7 ranking-fixture replay

Target: already-running `matchajob-p7-zikenic` Compose project (all four normal services healthy), frontend `http://localhost:15185`, backend `http://localhost:18085/api`. All identities and CV content are synthetic. No production or shared RC was used.

The [canonical fixture](../../../contracts/fixtures/ranking-policy-expected.json) supplied eight inputs spanning five scenarios. We created a dedicated employer job and eight candidate profiles/CV versions through the local API; the worker really extracted the PDF CVs. For the **ranking replay only**, we inserted eight scoped application/snapshot records and seven controlled match-result inputs for that empty job in a single local DB transaction. The eighth application deliberately has no result. No worker matching job generated any of those fixture scores; the external/OpenAI provenance is a historical test input, not a provider call. A read-only `SELECT` verified the persisted values, match IDs, CV joins and zero worker matching jobs. The live **backend**, not the worker, produced the canonical order.

| Fixture scenario | Expected / observed | Local verdict |
|---|---|---|
| `legacy100` | Unknown-embedding result retains 100 and its legacy/fallback tier, rank 3; raw detail remains 100. | PASS |
| `synthetic80` | Raw 80 with rule 100 compares at 100; rank 2. List and podium show comparable 100%; both open the same raw 80/100 detail. | PASS |
| `mixed` | Real-hybrid fixture, synthetic adjusted, legacy 100, legacy 85, then remaining rows; ranks 1–8 stable across pages of size 3 with the first page matching the podium. | PASS |
| `unknown` | Measured comparable zero at rank 7, no invented numeric score for the unscored rank 8 (`—`; match API `NOT_STARTED`). | PASS |
| `ties` | Equal comparable 80 and equal score criteria use earlier application time, ranks 5 then 6. This pair does not test the final UUID tiebreaker because timestamps differ. | PASS |

Final job `a5f56016-7ace-4ec2-acfd-616e604d3071`. Compare [database inputs, paged API, observed UI text and all ID joins](ranking-fixtures.json), [full ranking page](fixture-podium-and-list.png), and [synthetic detail](fixture-synthetic-details.png) for application `086d4efc-7ac5-4ae3-a301-0c24b3533952`. All eight list actions joined the matching API to the expected application/CV. The first three podium positions matched the ranking payload; the synthetic podium action joined the same detail. The [before-fix recording of values](before-ranking-fixtures.json) preserves the initial display gap: positions were right but list/podium showed raw 80% instead of comparable 100%. Match details already showed the correct raw value. Only the final screenshots are kept in Git.

The [replay harness](replay.mjs) needs Node.js, Playwright Core with Chromium + ffmpeg support, installed Edge (override with `P7_EDGE_EXE`), and Docker CLI. It checks fixed Compose project/health and loopback API targets before touching fixtures. Set `P7_PLAYWRIGHT` to the Playwright package path if not on the Node module search path and explicitly opt in to persistent synthetic writes with `P7_ALLOW_WRITE_TEST_DATA=1`. Run `node docs/qa/p7-zikenic-ai-worker/fixture-replay/replay.mjs fixtures` from the repo root. Each run intentionally leaves separate synthetic fixture inputs in the isolated volume, and rewrites final evidence in this directory; do not replay against production or a shared environment. Owner confirmation/shared-RC replay is not implied.

## Separate genuine upload → match recording

The recording shows the **real candidate browser upload and application submission**, then a clearly labeled evidence panel containing actual API/SQL IDs and timestamps, followed by the **real employer ranking and match details**. No fixture match rows were inserted for this job. The async worker extracted and scored the CV, the application queue completed on its first attempt, and the read-only DB result has the same score breakdown as the backend match API. The ranking API returned rank 1 and comparable score 100; the raw match score is 80. This is deterministic rule scoring and synthetic SHA-256 embedding provenance, not live OpenAI. Login was exchanged off-camera; no passwords, tokens, or request headers appear in the artifacts. Worker access lines correlate only by timestamp because they contain no application/request ID.

| Identifier | Value |
|---|---|
| Job | `65204257-db99-4a19-b50a-dea0e0c20bd8` |
| Application | `8119ecc7-d1d8-4b05-b427-6aeacdd4c68e` |
| CV version | `20421279-823f-4650-8ecc-5d6850f58352` |
| Application processing job | `e645416c-12a1-4f52-8769-e689c1fe0a0b` |
| Persisted match | `d21a227b-3eef-436d-8ffb-c826d3d49ebe` |

Evidence: [exact cross-layer trace](video-trace.json), [timestamped worker access lines](video-worker-access.txt), [real employer detail frame](video-live-modal.png). The standalone binary stays **outside Git**: `p7-zikenic-upload-to-match-ab52ef224a.webm` (VP9, 1280×900, 25 fps, 19.44 s, 3,355,486 bytes, SHA-256 `60aab96dd4261e9d7cd23861b219bed2a2b4c0c537b925253586ef8e5144aed4`); an ffmpeg sample decode succeeded. With the same harness prerequisites and opt-in, set `P7_VIDEO_DIR` to an absolute path outside the repository and run `node docs/qa/p7-zikenic-ai-worker/fixture-replay/replay.mjs video`.
