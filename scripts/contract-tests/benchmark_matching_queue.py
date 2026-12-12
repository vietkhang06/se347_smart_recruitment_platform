"""Time real matching jobs on an already-running, isolated loopback test stack."""
import argparse
import io
import json
import math
import secrets
import subprocess
import time
import uuid
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from docx import Document


def db_query(args, sql):
    command = ["docker", "compose", "--env-file", args.env_file, "--project-name", args.project,
               "exec", "-T", "database", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
               "-U", args.db_user, "-d", args.db_name, "-c", f"BEGIN READ ONLY; {sql}; COMMIT;"]
    return subprocess.run(command, check=True, timeout=30, capture_output=True, text=True).stdout.strip()


def queue_timing(args, application_id, processing_id):
    # Canonical UUID rendering prevents API text from altering the SQL.
    application_id, processing_id = (str(uuid.UUID(value)) for value in (application_id, processing_id))
    result = db_query(args, f"""SELECT json_build_object(
        'status', status, 'attempts', attempt_count,
        'queued_at', created_at, 'claimed_at', started_at, 'completed_at', completed_at,
        'queue_wait_ms', EXTRACT(EPOCH FROM started_at - created_at) * 1000,
        'claim_to_completion_ms', EXTRACT(EPOCH FROM completed_at - started_at) * 1000,
        'queue_to_completion_ms', EXTRACT(EPOCH FROM completed_at - created_at) * 1000
    ) FROM processing_jobs WHERE id = '{processing_id}' AND entity_id = '{application_id}'
        AND job_type = 'APPLICATION_MATCHING' AND entity_type = 'application'""")
    if not result:
        raise ValueError(f"No processing row for {application_id} / {processing_id}")
    timing = json.loads(result)
    if timing["status"] != "COMPLETED" or timing["attempts"] != 1:
        raise ValueError(f"Expected a completed first attempt for {application_id}, got {timing}")
    if any(timing[key] is None or timing[key] < 0 for key in (
        "queue_wait_ms", "claim_to_completion_ms", "queue_to_completion_ms"
    )):
        raise ValueError(f"Missing/non-monotonic timestamps for application {application_id}")
    return timing


def measure(args, report):
    if db_query(args, "SELECT to_regclass('processing_jobs') IS NOT NULL") != "t":
        raise ValueError("Matching processing table is unavailable in the specified stack")
    run = report["run_id"]
    with httpx.Client(base_url=args.base.rstrip("/") + "/", trust_env=False, timeout=args.timeout) as client:
        def call(method, path, token=None, *, expected=200, **kwargs):
            response = client.request(method, path, headers={"Authorization": f"Bearer {token}"} if token else {}, **kwargs)
            if response.status_code != expected:
                raise ValueError(f"{method} {path}: expected {expected}, got {response.status_code}")
            return response.json()

        def register(role):
            creds = {"email": f"p7-queue-{run}-{role}@example.test", "password": secrets.token_urlsafe(20)}
            created = call("POST", "v1/auth/register", expected=201, json={**creds, "role": role})
            if created["status"] != "active":
                raise ValueError("Dev stack must allow immediate activation of synthetic accounts")
            return call("POST", "v1/auth/login", json=creds)["access_token"]

        call("GET", "actuator/health/readiness")
        employer, candidate = register("employer"), register("candidate")
        company = call("POST", "v1/companies", employer, expected=201, json={"name": f"P7 Queue {run}"})["id"]
        profile = call("GET", "v1/candidates/profile", candidate)["id"]
        doc = Document()
        doc.add_paragraph("Synthetic engineer with 4 years of experience with Java, Spring Boot, and PostgreSQL.")
        buffer = io.BytesIO()
        doc.save(buffer)
        mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        cv = call("POST", f"v1/candidates/{profile}/cv", candidate, expected=202, params={"sync": "true"},
                  files={"file": ("synthetic-queue.docx", buffer.getvalue(), mime)})
        if cv["status"].lower() not in {"extracted", "processed", "completed"}:
            raise ValueError(f"Synthetic CV isn't extracted: {cv['status']}")
        cv_version = cv["cv_version_id"]

        for index in range(1, args.jobs + 1):
            job_id = call("POST", "v1/employer/jobs", employer, expected=201, json={
                "companyId": company, "title": f"P7 Queue {run} Role {index}", "status": "active",
                "workType": "full_time", "level": "junior", "salaryMode": "negotiable",
                "deadline": str(date.today() + timedelta(days=30)), "description": "Build Java backend services",
                "requirements": "Java, Spring Boot, PostgreSQL, 3 years experience", "skills": [],
            })["id"]
            start = time.perf_counter()
            application = call("POST", "v1/applications", candidate, expected=201,
                               json={"jobId": job_id, "cvVersionId": cv_version, "coverLetter": "Synthetic P7 queue timing"})
            application_id, processing_id = (str(uuid.UUID(application[key])) for key in ("applicationId", "processingJobId"))
            match_path = f"v1/applications/{application_id}/match"
            row = {"ordinal": index, "job_id": job_id, "application_id": application_id,
                   "processing_job_id": processing_id, "polls": 0}
            report["samples"].append(row)
            deadline = start + args.timeout
            while True:
                match = call("GET", match_path, employer)
                row["polls"] += 1
                row["api_status"] = match["status"]
                if match["status"] == "COMPLETED":
                    break
                if match["status"] not in {"PENDING", "PROCESSING"} or time.perf_counter() >= deadline:
                    raise ValueError(f"Application {application_id} ended or timed out in {match['status']}")
                time.sleep(args.poll_seconds)
            row["submit_to_api_observed_ms"] = (time.perf_counter() - start) * 1000
            if (match["applicationId"] != application_id or match["jobId"] != job_id
                    or match["cvVersionId"] != cv_version or match["overallScore"] is None or not match["matchedSkills"]):
                raise ValueError(f"Completed GET does not match submitted application {application_id}")
            breakdown = match["breakdown"]
            keys = ("algorithm_version", "normalizer_version", "scoring_source", "scoring_mode",
                    "algorithm_id", "config_version", "semantic_source", "embedding_source", "embedding_model",
                    "embedding_provider", "embedding_fallback_used")
            provenance = {key: breakdown[key] for key in keys if key in breakdown}
            row.update(overall_score=match["overallScore"], provenance=provenance)
            versions = (provenance.get("algorithm_version"), provenance.get("normalizer_version"))
            if versions != (args.rule_version, args.normalizer_version):
                raise ValueError(f"Unexpected deployed scorer/normalizer versions on application {application_id}: {versions}")
            row.update(queue_timing(args, application_id, processing_id))
            print(f"{index}/{args.jobs} application matched, database timestamps validated", flush=True)


def summarize(samples):
    quantiles = {}
    for key in ("queue_wait_ms", "claim_to_completion_ms", "queue_to_completion_ms", "submit_to_api_observed_ms"):
        values = sorted(row[key] for row in samples)
        quantiles[key] = {f"p{p}": values[math.ceil(p * len(values) / 100) - 1] for p in (50, 95, 99)}
    return quantiles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="Explicit loopback Backend API, including /api")
    parser.add_argument("--project", required=True, help="Isolated Docker Compose project name")
    parser.add_argument("--env-file", default=".env.example")
    parser.add_argument("--db-user", default="matchajob_user")
    parser.add_argument("--db-name", default="matchajob_db")
    parser.add_argument("--rule-version", default="baseline-rule-v1.1.0")
    parser.add_argument("--normalizer-version", default="normalizer-v1.1.0")
    parser.add_argument("--jobs", type=int, default=30)
    parser.add_argument("--poll-seconds", type=float, default=0.25)
    parser.add_argument("--timeout", type=float, default=45)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--allow-write-test-data", action="store_true", required=True,
                        help="Opt in to persisting synthetic accounts, CV, jobs and applications in the isolated stack")
    args = parser.parse_args()
    url = urlsplit(args.base)
    if (url.scheme not in {"http", "https"} or url.hostname not in {"127.0.0.1", "localhost", "::1"}
            or url.path.rstrip("/") != "/api" or url.username is not None or url.query or url.fragment):
        parser.error("--base must be explicit loopback http(s) ending in /api")
    if not 1 <= args.jobs <= 100 or not all(math.isfinite(v) and v > 0 for v in (args.timeout, args.poll_seconds)):
        parser.error("--jobs must be 1..100; --timeout and --poll-seconds must be finite and positive")
    report = {
        "run_id": uuid.uuid4().hex[:12], "status": "FAILED", "backend_url": args.base, "compose_project": args.project,
        "requested_jobs": args.jobs, "concurrency": 1, "poll_seconds": args.poll_seconds,
        "scope": "Synthetic documents; API enqueues real processing jobs, no direct score/queue SQL writes.",
        "timing_method": {"queue_wait_ms": "DB started_at - created_at",
                          "claim_to_completion_ms": "DB completed_at - started_at, includes worker calls and persistence",
                          "queue_to_completion_ms": "DB completed_at - created_at",
                          "submit_to_api_observed_ms": "Client POST /applications through first COMPLETED GET, includes poll lag",
                          "quantiles": "nearest rank; ceil(p*n)"},
        "samples": [],
    }
    try:
        measure(args, report)
        report["quantiles_ms"] = summarize(report["samples"])
        report["status"] = "PASS"
    except (httpx.HTTPError, subprocess.SubprocessError, ValueError, KeyError, OSError) as exc:
        report["error"] = str(exc)
    finally:
        args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if report["status"] != "PASS":
        parser.exit(1, f"Queue benchmark failed: {report['error']}\n")


if __name__ == "__main__":
    main()
