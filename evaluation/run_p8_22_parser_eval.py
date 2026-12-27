"""P8-22 labeled parser evaluation runner (expected vs actual per sample)."""

import argparse
import hashlib
import io
import json
import sys
from pathlib import Path
from typing import Any, Dict, List

REPO_ROOT = Path(__file__).resolve().parents[1]
AI_WORKER_DIR = REPO_ROOT / "ai-worker"
FIXTURES_DIR = AI_WORKER_DIR / "tests" / "fixtures"
DEFAULT_DATASET_PATH = REPO_ROOT / "evaluation" / "datasets" / "p8_22_parser_labeled_dataset.json"

for p in (str(REPO_ROOT), str(AI_WORKER_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfWriter

from app.main import app
from app.schemas.ai import MatchScoreRequest
from app.services.extractor import MAX_FILE_SIZE_BYTES
from app.services.normalizer import (
    NORMALIZER_VERSION,
    extract_negated_skills_from_text,
    normalize_cv,
    normalize_jd,
)
from app.services.providers import RULE_ALGORITHM_VERSION, DeterministicTestProvider


def _build_synthetic_bytes(generator: str) -> bytes:
    if generator == "empty":
        return b""
    if generator == "truncated_pdf":
        return b"%PDF-1.4 truncated"
    if generator == "truncated_docx":
        return b"PK\x03\x04 truncated"
    if generator == "blank_pdf":
        writer = PdfWriter()
        writer.add_blank_page(width=600, height=800)
        buf = io.BytesIO()
        writer.write(buf)
        return buf.getvalue()
    if generator == "blank_docx":
        buf = io.BytesIO()
        Document().save(buf)
        return buf.getvalue()
    if generator == "oversized_pdf":
        return b"%PDF" + b"x" * MAX_FILE_SIZE_BYTES
    raise ValueError(f"Unknown synthetic file generator: {generator}")


def _sha256_lf(path: Path) -> str:
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def evaluate_p8_22(dataset_path: Path = DEFAULT_DATASET_PATH) -> Dict[str, Any]:
    raw_bytes = dataset_path.read_bytes().replace(b"\r\n", b"\n")
    dataset = json.loads(raw_bytes)
    provider = DeterministicTestProvider()
    results: List[Dict[str, Any]] = []

    with TestClient(app) as client:
        for case in dataset["cases"]:
            kind = case["kind"]
            exp = case["expected"]
            inp = case["input"]
            actual: Dict[str, Any] = {}

            if kind == "cv":
                cv_text = inp["cv_text"]
                parsed = normalize_cv(cv_text)
                negated = sorted(extract_negated_skills_from_text(cv_text))
                if "skills" in exp:
                    actual["skills"] = parsed.skills
                if "negated_skills" in exp:
                    actual["negated_skills"] = negated
                if "experience_years" in exp:
                    actual["experience_years"] = parsed.experience_years
                if "work_experience_count" in exp:
                    actual["work_experience_count"] = len(parsed.work_experience)
                if "education" in exp:
                    actual["education"] = parsed.education

            elif kind == "jd":
                parsed_jd = normalize_jd(
                    job_title=inp.get("job_title", ""),
                    job_description=inp.get("job_description", ""),
                    job_requirements=inp.get("job_requirements", ""),
                )
                if "required_skills" in exp:
                    actual["required_skills"] = parsed_jd.required_skills
                if "preferred_skills" in exp:
                    actual["preferred_skills"] = parsed_jd.preferred_skills
                if "required_experience_years" in exp:
                    actual["required_experience_years"] = parsed_jd.required_experience_years

            elif kind == "match":
                parsed_cv = normalize_cv(inp["cv_text"])
                score = provider.calculate_match(
                    MatchScoreRequest(
                        job_title=inp["job_title"],
                        job_description=inp.get("job_description", ""),
                        job_requirements=inp.get("job_requirements", ""),
                        cv_text=inp["cv_text"],
                    )
                )
                bd = score.breakdown
                if "experience_years" in exp:
                    actual["experience_years"] = parsed_cv.experience_years
                if "work_experience_count" in exp:
                    actual["work_experience_count"] = len(parsed_cv.work_experience)
                if "skills" in exp:
                    actual["skills"] = parsed_cv.skills
                if "credited_experience_years" in exp:
                    actual["credited_experience_years"] = bd.get("credited_experience_years")
                if "experience_basis" in exp:
                    actual["experience_basis"] = bd.get("experience_basis")
                if "experience_gated" in exp:
                    actual["experience_gated"] = bd.get("experience_gated")
                if "skills_score" in exp:
                    actual["skills_score"] = score.skills_score
                if "experience_score" in exp:
                    actual["experience_score"] = score.experience_score
                if "overall_score" in exp:
                    actual["overall_score"] = score.overall_score

            elif kind == "file":
                filename = inp["filename"]
                if inp["source"] == "fixture":
                    content = (FIXTURES_DIR / filename).read_bytes()
                else:
                    content = _build_synthetic_bytes(inp["generator"])
                resp = client.post("/api/v1/cv/extract", files={"file": (filename, content)})
                body = resp.json()
                actual = {
                    "status_code": resp.status_code,
                    "error_code": body.get("code"),
                }
            else:
                raise ValueError(f"Unsupported case kind: {kind}")

            mismatches = {}
            for key, exp_val in exp.items():
                act_val = actual.get(key)
                if act_val != exp_val:
                    mismatches[key] = {"expected": exp_val, "actual": act_val}

            results.append({
                "id": case["id"],
                "category": case["category"],
                "kind": kind,
                "language": case["language"],
                "description": case["description"],
                "expected": exp,
                "actual": actual,
                "passed": not mismatches,
                "mismatches": mismatches,
            })

    by_category: Dict[str, Dict[str, int]] = {}
    for row in results:
        cat = by_category.setdefault(row["category"], {"total": 0, "passed": 0, "failed": 0})
        cat["total"] += 1
        if row["passed"]:
            cat["passed"] += 1
        else:
            cat["failed"] += 1

    passed_count = sum(1 for r in results if r["passed"])
    return {
        "dataset_version": dataset["dataset_version"],
        "dataset_sha256_lf_normalized": _sha256_lf(dataset_path),
        "versions": {
            "normalizer_version": NORMALIZER_VERSION,
            "rule_algorithm_version": RULE_ALGORITHM_VERSION,
        },
        "summary": {
            "total": len(results),
            "passed": passed_count,
            "failed": len(results) - passed_count,
            "all_passed": passed_count == len(results),
            "by_category": by_category,
        },
        "cases": results,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_PATH)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()

    report = evaluate_p8_22(args.dataset)
    rendered = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")

    s = report["summary"]
    print(f"P8-22 Parser Eval ({report['versions']['normalizer_version']}): {s['passed']}/{s['total']} passed, {s['failed']} failed", file=sys.stderr)
    for row in report["cases"]:
        if not row["passed"]:
            print(f"  FAIL {row['id']} ({row['category']}): {row['mismatches']}", file=sys.stderr)
    return 0 if s["all_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
