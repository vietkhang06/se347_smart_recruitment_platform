"""Real HTTP acceptance. Creates synthetic accounts, company, jobs, CVs and applications.
Run only on the group's development/test deployment. No mock server and no SQL score seeding.
Tokens/passwords/CV raw text are not written to the evidence directory.
"""
import argparse
import io
import json
import secrets
import subprocess
import sys
import time
import uuid
from datetime import date, timedelta
from pathlib import Path
import httpx
from docx import Document
from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://localhost:8081/api")
    parser.add_argument("--failure-base", help="Isolated failure Backend sharing test DB/JWT secret with AI_WORKER_BASE_URL unreachable")
    parser.add_argument("--out", default="matching-live-evidence")
    parser.add_argument("--expect-cv-queued", action="store_true", help="Require CV-not-ready test; disable the CV scheduler on the test Backend first")
    parser.add_argument("--phase", choices=["all", "happy", "failure"], default="all", help="Run happy path (L01-L10), isolated failure (L11), or all")
    parser.add_argument("--failure-prep", help="Path to transient prep JSON bridging happy -> isolated failure phase (deleted by suite runner)")
    parser.add_argument("--allow-write-test-data", action="store_true", required=True)
    args = parser.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    summary_path = out / "summary.json"
    outcomes = []
    resource_ids = {}
    if args.phase == "failure" and summary_path.exists():
        prev = json.loads(summary_path.read_text(encoding="utf-8"))
        outcomes = [c for c in prev.get("cases", []) if c.get("case") != "TC-L11"]
        resource_ids = prev.get("resources", {})

    schema = json.loads((ROOT / "docs/contracts/schemas/matching-result.schema.json").read_text(encoding="utf-8"))
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    run = uuid.uuid4().hex[:12]

    def check(case, detail):
        outcomes.append({"case": case, "status": "PASS", "detail": detail})
        print(f"PASS {case}: {detail}", flush=True)

    def save_result(name, body):
        validator.validate(body)
        path = out / (name + ".json")
        path.write_text(json.dumps(body, ensure_ascii=False, indent=2), encoding="utf-8")
        subprocess.run(
            ["node", str(ROOT / "scripts/contract-tests/validate_frontend_matching.mjs"), str(path), body["applicationId"]],
            check=True,
            stdout=subprocess.DEVNULL,
        )

    with httpx.Client(timeout=80, trust_env=False) as client:
        def call(method, path, token=None, body=None, expected=200, base=None, files=None):
            response = client.request(
                method,
                (base or args.base).rstrip("/") + path,
                headers={"Authorization": "Bearer " + token} if token else {},
                json=body,
                files=files,
            )
            assert response.status_code == expected, f"{method} {path}: expected {expected}, got {response.status_code}: {response.text[:300]}"
            return response

        def account(role):
            email = f"matching-{run}-{role}-{secrets.token_hex(2)}@example.test"
            password = secrets.token_urlsafe(20)
            result = call("POST", "/v1/auth/register", body={"email": email, "password": password, "role": role}, expected=201).json()
            assert result["status"] == "active", "Enable development registration without email verification for this test"
            return call("POST", "/v1/auth/login", body={"email": email, "password": password}).json()["access_token"]

        def make_job(token, company_id, title, base=None):
            return call(
                "POST",
                "/v1/employer/jobs",
                token,
                {
                    "companyId": company_id,
                    "title": f"{title} {run}",
                    "status": "active",
                    "workType": "full_time",
                    "level": "junior",
                    "salaryMode": "negotiable",
                    "deadline": str(date.today() + timedelta(days=30)),
                    "description": "Build Java backend services",
                    "requirements": "Java, Spring Boot, PostgreSQL, 3 years experience",
                    "skills": [],
                },
                201,
                base=base,
            ).json()["id"]

        def make_app(token, job_id, cv_version, cover="Matching integration acceptance", base=None):
            return call(
                "POST",
                "/v1/applications",
                token,
                {"jobId": job_id, "cvVersionId": cv_version, "coverLetter": cover},
                201,
                base=base,
            ).json()["applicationId"]

        try:
            if args.phase in ("all", "happy"):
                employer = account("employer")
                candidate = account("candidate")
                outsider = account("candidate")
                company = call("POST", "/v1/companies", employer, {"name": "Matching acceptance " + run}, 201).json()["id"]
                profile = call("GET", "/v1/candidates/profile", candidate).json()["id"]
                resource_ids.update(companyId=company, candidateId=profile)
                check("TC-L01", "Real accounts/JWT/company/profile created through Backend APIs")

                doc = Document()
                doc.add_paragraph("Matching Acceptance Candidate. Java and Spring Boot developer with 4 years experience.")
                buffer = io.BytesIO()
                doc.save(buffer)
                content = buffer.getvalue()
                cv = call(
                    "POST",
                    f"/v1/candidates/{profile}/cv?sync=true",
                    candidate,
                    files={"file": ("matching-acceptance.docx", content, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
                    expected=202,
                ).json()
                assert cv["status"].lower() in ("extracted", "processed", "completed"), f"CV extraction did not complete: {cv['status']}"
                cv_id = cv["cv_version_id"]
                check("TC-L02", "DOCX extracted by real Worker and persisted by Backend")

                application = make_app(candidate, make_job(employer, company, "Matching happy path"), cv_id)
                resource_ids["applicationId"] = application
                path = f"/v1/applications/{application}/match"
                initial = call("GET", path, employer).json()
                save_result("initial-get", initial)
                assert initial["status"] in ("PENDING", "PROCESSING", "COMPLETED")
                if initial["status"] != "COMPLETED":
                    assert initial["overallScore"] is None
                check("TC-L03", f"Initial GET returns valid schema ({initial['status']}) without invented scores")

                post_ack = call("POST", path, employer, expected=202).json()
                save_result("post-ack", post_ack)
                deadline = time.monotonic() + 45.0
                completed = post_ack
                while completed["status"] in ("PENDING", "PROCESSING") and time.monotonic() < deadline:
                    time.sleep(1.5)
                    completed = call("GET", path, employer).json()
                save_result("completed", completed)
                assert completed["status"] == "COMPLETED" and completed["cvVersionId"] == cv_id, f"Expected COMPLETED, got {completed['status']}"
                assert completed["matchedSkills"], "Expected matching skills for the controlled CV/JD"
                check("TC-L04", "Async scheduler + Worker persisted COMPLETED result with skills/breakdown/explanation")

                reread = call("GET", path, candidate).json()
                assert reread == completed, "GET after COMPLETED differs at " + ", ".join(key for key in completed if completed[key] != reread.get(key))
                repeated = call("POST", path, employer, expected=202).json()
                assert repeated == completed, "Repeated POST differs from the persisted result"
                check("TC-L05", "GET (candidate) and repeated POST (202) return the same persisted result/timestamp")

                listing = call("GET", "/v1/employer/applications?jobId=" + completed["jobId"], employer).json()
                assert any(item["applicationId"] == application for item in listing)
                ranking = call("GET", f"/v1/jobs/{completed['jobId']}/applications/ranking", employer).json()
                rank_items = ranking if isinstance(ranking, list) else ranking.get("items", [])
                matched_rank = next((item for item in rank_items if item.get("applicationId") == application), None)
                assert matched_rank is not None and matched_rank.get("overallScore") == completed["overallScore"]
                check("TC-L06", "Employer application list and ranking match the real application ID and score")

                for case, token, expected in [("TC-L07", None, 401), ("TC-L08", outsider, 403)]:
                    for method in ("GET", "POST"):
                        error = call(method, path, token, expected=expected)
                        assert error.headers["content-type"].startswith("application/problem+json")
                    check(case, f"HTTP {expected} returned as Problem Details on GET and POST")

                call("GET", f"/v1/applications/{uuid.uuid4()}/match", employer, expected=404)
                call("POST", f"/v1/applications/{uuid.uuid4()}/match", employer, expected=404)
                check("TC-L09", "Unknown application returns 404 on GET and POST")

                if args.expect_cv_queued:
                    queued_cv_resp = call(
                        "POST",
                        f"/v1/candidates/{profile}/cv",
                        candidate,
                        files={"file": ("queued.docx", content, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
                        expected=202,
                    ).json()
                    queued_cv = queued_cv_resp["cv_version_id"]
                    not_ready = make_app(candidate, make_job(employer, company, "Matching CV not ready"), queued_cv)
                    resource_ids["cvNotReadyApplicationId"] = not_ready
                    # Allow MatchingScheduler (3s poll) an opportunity to attempt this application
                    time.sleep(4.5)
                    cv_meta = call("GET", f"/v1/candidates/{profile}/cv/{queued_cv}", candidate).json()
                    assert str(cv_meta.get("status", "")).lower() == "uploaded", (
                        f"TC-L10 precondition failed: CV {queued_cv} was processed ({cv_meta.get('status')}); "
                        "ensure MATCHAJOB_CV_PROCESSING_ENABLED=false"
                    )
                    not_ready_state = call("GET", f"/v1/applications/{not_ready}/match", employer).json()
                    save_result("cv-not-ready", not_ready_state)
                    assert not_ready_state["overallScore"] is None
                    assert not_ready_state["status"] in ("PENDING", "FAILED")
                    assert (not_ready_state["attemptCount"] or 0) >= 1, (
                        f"Expected matching scheduler to attempt unprocessed CV, got attemptCount={not_ready_state['attemptCount']}"
                    )
                    ack = call("POST", f"/v1/applications/{not_ready}/match", employer, expected=202).json()
                    assert ack["overallScore"] is None
                    check("TC-L10", "Unprocessed CV remains status=uploaded and yields null score after scheduler attempt")
                else:
                    outcomes.append({"case": "TC-L10", "status": "NOT_RUN", "detail": "Use --expect-cv-queued with the CV scheduler disabled"})

                if args.failure_prep:
                    Path(args.failure_prep).write_text(
                        json.dumps({"employer": employer, "candidate": candidate, "companyId": company, "cvId": cv_id}),
                        encoding="utf-8",
                    )

            if args.phase in ("all", "failure"):
                if args.failure_base:
                    if args.phase == "failure":
                        # Verify healthy --base is not running concurrently when isolating failure scheduler
                        try:
                            client.get(args.base.rstrip("/") + "/actuator/health/liveness", timeout=1.5)
                            raise AssertionError(
                                f"Healthy backend at {args.base} is still running; stop it before --phase failure to isolate queue consumption."
                            )
                        except (httpx.ConnectError, httpx.TimeoutException):
                            pass
                        liveness = client.get(args.failure_base.rstrip("/") + "/actuator/health/liveness", timeout=10)
                        assert liveness.status_code == 200, f"Failure backend liveness failed: {liveness.status_code}"
                        prep = json.loads(Path(args.failure_prep).read_text(encoding="utf-8"))
                        f_emp = prep["employer"]
                        f_cand = prep["candidate"]
                        f_comp = prep["companyId"]
                        f_cv = prep["cvId"]
                    else:
                        f_emp, f_cand, f_comp, f_cv = employer, candidate, company, cv_id

                    failure_app = make_app(f_cand, make_job(f_emp, f_comp, "Matching Worker transport failure", base=args.failure_base), f_cv, base=args.failure_base)
                    resource_ids["failureApplicationId"] = failure_app
                    failure_path = f"/v1/applications/{failure_app}/match"
                    ack = call("POST", failure_path, f_emp, expected=202, base=args.failure_base).json()
                    validator.validate(ack)

                    fail_deadline = time.monotonic() + 45.0
                    state = ack
                    saved_attempts = set()
                    while state["status"] != "FAILED" and time.monotonic() < fail_deadline:
                        time.sleep(1.5)
                        state = call("GET", failure_path, f_emp, base=args.failure_base).json()
                        validator.validate(state)
                        att = state.get("attemptCount")
                        if state["status"] == "PENDING" and att in (1, 2) and att not in saved_attempts:
                            assert state["retryable"] is True and state["retryAfter"] is not None
                            save_result(f"failure-attempt-{att}", state)
                            saved_attempts.add(att)
                    save_result("failure-final", state)
                    assert state["status"] == "FAILED" and state["retryable"] is False and state["attemptCount"] == 3 and state["overallScore"] is None
                    repeated_failed = call("POST", failure_path, f_emp, expected=202, base=args.failure_base).json()
                    assert (
                        repeated_failed["status"] == "FAILED"
                        and repeated_failed["processingJobId"] == state["processingJobId"]
                        and repeated_failed["attemptCount"] == 3
                        and repeated_failed["retryable"] is False
                    )
                    check("TC-L11", "Isolated failure backend reached FAILED after 3 attempts with persisted backoff and idempotent POST")
                elif args.phase == "all":
                    outcomes.append({"case": "TC-L11", "status": "NOT_RUN", "detail": "Supply --failure-base (or run --phase failure) for isolated Worker failure verification"})

        except Exception as error:
            outcomes.append({"case": "EXECUTION", "status": "FAIL", "detail": str(error)})
            print("FAIL:", error, flush=True)
        finally:
            failed = any(item["status"] == "FAIL" for item in outcomes)
            missing = any(item["status"] == "NOT_RUN" for item in outcomes)
            report = {
                "status": "FAIL" if failed else "PARTIAL" if missing else "PASS",
                "cases": outcomes,
                "resources": resource_ids,
                "notes": "Real API/Worker integration. This does not verify an external LLM call or scoring quality. Test records remain in the development DB for inspection.",
            }
            summary_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
            print("RESULT:", report["status"], flush=True)
    return 1 if failed else 2 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
