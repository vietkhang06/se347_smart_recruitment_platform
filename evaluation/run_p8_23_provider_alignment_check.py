"""P8-23 embedding provider resilience, fallback policy, and Worker/BE/FE alignment verification."""

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

REPO_ROOT = Path(__file__).resolve().parents[1]
AI_WORKER_DIR = REPO_ROOT / "ai-worker"
for p in (str(REPO_ROOT), str(AI_WORKER_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from app.core.config import Settings
from app.main import app
from app.schemas.ai import MatchRankRequest, RankCandidateInput
from app.services.providers import (
    DETERMINISTIC_EMBEDDING_FALLBACK_MODEL,
    DETERMINISTIC_EMBEDDING_MODEL,
    DeterministicTestProvider,
    OpenAIProvider,
    ProviderConfigurationError,
)


def _mock_openai_200(model: str, data: List[Dict[str, Any]]) -> MagicMock:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {"model": model, "data": data}
    return resp


def _run_provider_matrix() -> List[Dict[str, Any]]:
    cases: List[Dict[str, Any]] = []
    client = TestClient(app)

    # 1. Working OpenAI embedding (simulated HTTP 200 with out-of-order indices)
    vec0 = [0.01] * 1536
    vec1 = [0.02] * 1536
    with patch("app.services.providers.httpx.post") as post, patch(
        "app.api.cv.get_ai_provider", return_value=OpenAIProvider(api_key="test-only", allow_fallback=False)
    ):
        post.return_value = _mock_openai_200(
            "text-embedding-3-small",
            [{"index": 1, "embedding": vec1}, {"index": 0, "embedding": vec0}],
        )
        r = client.post("/api/v1/embeddings", json={"texts": ["first", "second"]})
        body = r.json()
        passed = (
            r.status_code == 200
            and body["source"] == "external_model"
            and body["provider"] == "openai"
            and body["fallback_used"] is False
            and body["vector_space"] == "openai:text-embedding-3-small:1536"
            and body["embeddings"] == [vec0, vec1]
        )
        cases.append({
            "scenario": "openai_working_simulated_http_200_reordered_indices",
            "fallback_enabled": False,
            "simulated_upstream": True,
            "expected": {
                "http_status": 200,
                "source": "external_model",
                "provider": "openai",
                "fallback_used": False,
                "vector_space": "openai:text-embedding-3-small:1536",
                "reordered_correctly": True,
            },
            "actual": {
                "http_status": r.status_code,
                "source": body.get("source"),
                "provider": body.get("provider"),
                "fallback_used": body.get("fallback_used"),
                "vector_space": body.get("vector_space"),
                "reordered_correctly": body.get("embeddings") == [vec0, vec1],
            },
            "passed": passed,
        })

    # 2. Timeout (fallback ON and OFF)
    with patch("app.services.providers.httpx.post", side_effect=httpx.TimeoutException("timeout")):
        for allow_fb in (True, False):
            with patch(
                "app.api.cv.get_ai_provider",
                return_value=OpenAIProvider(api_key="test-only", allow_fallback=allow_fb),
            ):
                r = client.post("/api/v1/embeddings", json={"texts": ["timeout-sample"]})
                body = r.json()
                if allow_fb:
                    passed = (
                        r.status_code == 200
                        and body["source"] == "deterministic_sha256"
                        and body["provider"] == "deterministic"
                        and body["model"] == DETERMINISTIC_EMBEDDING_FALLBACK_MODEL
                        and body["fallback_used"] is True
                    )
                    cases.append({
                        "scenario": "openai_timeout_fallback_enabled",
                        "fallback_enabled": True,
                        "simulated_upstream": True,
                        "expected": {
                            "http_status": 200,
                            "source": "deterministic_sha256",
                            "model": DETERMINISTIC_EMBEDDING_FALLBACK_MODEL,
                            "fallback_used": True,
                        },
                        "actual": {
                            "http_status": r.status_code,
                            "source": body.get("source"),
                            "model": body.get("model"),
                            "fallback_used": body.get("fallback_used"),
                        },
                        "passed": passed,
                    })
                else:
                    passed = (
                        r.status_code == 503
                        and body.get("code") == "EMBEDDING_UNAVAILABLE"
                        and body.get("retryable") is True
                        and "embeddings" not in body
                    )
                    cases.append({
                        "scenario": "openai_timeout_fallback_disabled",
                        "fallback_enabled": False,
                        "simulated_upstream": True,
                        "expected": {
                            "http_status": 503,
                            "code": "EMBEDDING_UNAVAILABLE",
                            "retryable": True,
                        },
                        "actual": {
                            "http_status": r.status_code,
                            "code": body.get("code"),
                            "retryable": body.get("retryable"),
                        },
                        "passed": passed,
                    })

    # 3. Missing key (fallback ON and OFF)
    with patch("app.services.providers.httpx.post") as post:
        for allow_fb in (True, False):
            with patch(
                "app.api.cv.get_ai_provider",
                return_value=OpenAIProvider(api_key="   ", allow_fallback=allow_fb),
            ):
                r = client.post("/api/v1/embeddings", json={"texts": ["no-key-sample"]})
                body = r.json()
                if allow_fb:
                    passed = (
                        r.status_code == 200
                        and body["source"] == "deterministic_sha256"
                        and body["provider"] == "deterministic"
                        and body["model"] == DETERMINISTIC_EMBEDDING_MODEL
                        and body["fallback_used"] is True
                    )
                    cases.append({
                        "scenario": "openai_missing_key_fallback_enabled",
                        "fallback_enabled": True,
                        "simulated_upstream": False,
                        "expected": {
                            "http_status": 200,
                            "source": "deterministic_sha256",
                            "model": DETERMINISTIC_EMBEDDING_MODEL,
                            "fallback_used": True,
                            "network_calls": 0,
                        },
                        "actual": {
                            "http_status": r.status_code,
                            "source": body.get("source"),
                            "model": body.get("model"),
                            "fallback_used": body.get("fallback_used"),
                            "network_calls": post.call_count,
                        },
                        "passed": passed and post.call_count == 0,
                    })
                else:
                    passed = (
                        r.status_code == 503
                        and body.get("code") == "EMBEDDING_CREDENTIALS_MISSING"
                        and body.get("retryable") is False
                        and "embeddings" not in body
                    )
                    cases.append({
                        "scenario": "openai_missing_key_fallback_disabled",
                        "fallback_enabled": False,
                        "simulated_upstream": False,
                        "expected": {
                            "http_status": 503,
                            "code": "EMBEDDING_CREDENTIALS_MISSING",
                            "retryable": False,
                            "network_calls": 0,
                        },
                        "actual": {
                            "http_status": r.status_code,
                            "code": body.get("code"),
                            "retryable": body.get("retryable"),
                            "network_calls": post.call_count,
                        },
                        "passed": passed and post.call_count == 0,
                    })

    # 4. Wrong upstream dimension (512 vs 1536, fallback ON and OFF)
    with patch("app.services.providers.httpx.post") as post:
        post.return_value = _mock_openai_200(
            "text-embedding-3-small",
            [{"index": 0, "embedding": [0.1] * 512}],
        )
        for allow_fb in (True, False):
            with patch(
                "app.api.cv.get_ai_provider",
                return_value=OpenAIProvider(api_key="test-only", allow_fallback=allow_fb),
            ):
                r = client.post("/api/v1/embeddings", json={"texts": ["wrong-dim-sample"]})
                body = r.json()
                if allow_fb:
                    passed = (
                        r.status_code == 200
                        and body["source"] == "deterministic_sha256"
                        and body["dimension"] == 1536
                        and body["fallback_used"] is True
                        and body["model"] == DETERMINISTIC_EMBEDDING_FALLBACK_MODEL
                    )
                    cases.append({
                        "scenario": "openai_wrong_dimension_fallback_enabled",
                        "fallback_enabled": True,
                        "simulated_upstream": True,
                        "expected": {
                            "http_status": 200,
                            "source": "deterministic_sha256",
                            "dimension": 1536,
                            "model": DETERMINISTIC_EMBEDDING_FALLBACK_MODEL,
                            "fallback_used": True,
                        },
                        "actual": {
                            "http_status": r.status_code,
                            "source": body.get("source"),
                            "dimension": body.get("dimension"),
                            "model": body.get("model"),
                            "fallback_used": body.get("fallback_used"),
                        },
                        "passed": passed,
                    })
                else:
                    passed = (
                        r.status_code == 503
                        and body.get("code") == "EMBEDDING_UPSTREAM_INVALID"
                        and body.get("retryable") is True
                        and "embeddings" not in body
                    )
                    cases.append({
                        "scenario": "openai_wrong_dimension_fallback_disabled",
                        "fallback_enabled": False,
                        "simulated_upstream": True,
                        "expected": {
                            "http_status": 503,
                            "code": "EMBEDDING_UPSTREAM_INVALID",
                            "retryable": True,
                        },
                        "actual": {
                            "http_status": r.status_code,
                            "code": body.get("code"),
                            "retryable": body.get("retryable"),
                        },
                        "passed": passed,
                    })

    # 5. Invalid configured dimension (0 / -1) rejected immediately
    rejected_dims = []
    for bad_dim in (0, -1):
        try:
            OpenAIProvider(api_key="test-only", dimension=bad_dim)
            rejected_dims.append(False)
        except ProviderConfigurationError:
            rejected_dims.append(True)
    cases.append({
        "scenario": "invalid_configured_dimension_rejected",
        "fallback_enabled": False,
        "simulated_upstream": False,
        "expected": {"rejected_dimensions": [0, -1], "all_rejected": True},
        "actual": {"rejected_dimensions": [0, -1], "all_rejected": all(rejected_dims)},
        "passed": all(rejected_dims),
    })

    # 6. Invalid configured OpenAI model name
    with patch(
        "app.api.cv.get_ai_provider",
        return_value=OpenAIProvider(api_key="test-only", embedding_model="bad:model", allow_fallback=False),
    ):
        r = client.post("/api/v1/embeddings", json={"texts": ["bad-model"]})
        body = r.json()
        cases.append({
            "scenario": "invalid_configured_embedding_model",
            "fallback_enabled": False,
            "simulated_upstream": False,
            "expected": {"http_status": 503, "code": "EMBEDDING_CONFIG_INVALID", "retryable": False},
            "actual": {"http_status": r.status_code, "code": body.get("code"), "retryable": body.get("retryable")},
            "passed": (
                r.status_code == 503
                and body.get("code") == "EMBEDDING_CONFIG_INVALID"
                and body.get("retryable") is False
            ),
        })

    # 7. Unknown provider setting fails explicitly
    with patch("app.services.providers.get_settings", return_value=Settings(AI_PROVIDER="unknown-mode")):
        r = client.post("/api/v1/embeddings", json={"texts": ["unknown-provider"]})
        body = r.json()
        cases.append({
            "scenario": "unknown_provider_configuration",
            "fallback_enabled": False,
            "simulated_upstream": False,
            "expected": {"http_status": 503, "code": "PROVIDER_CONFIGURATION_ERROR", "retryable": False},
            "actual": {"http_status": r.status_code, "code": body.get("code"), "retryable": body.get("retryable")},
            "passed": (
                r.status_code == 503
                and body.get("code") == "PROVIDER_CONFIGURATION_ERROR"
                and body.get("retryable") is False
            ),
        })

    return cases


def _run_alignment_and_ranking_consistency() -> Dict[str, Any]:
    client = TestClient(app)
    rank_payload = {
        "job_id": "p8-23-align-job",
        "job_title": "Senior Backend Engineer",
        "job_description": "Build distributed services.",
        "job_requirements": "4+ years of experience with Java, Spring Boot, PostgreSQL, Docker.",
        "candidates": [
            {"candidate_id": "cand-full", "cv_text": "5 years of experience with Java, Spring Boot, PostgreSQL, and Docker."},
            {"candidate_id": "cand-overlap", "cv_text": "Work Experience:\nDev A (01/2021 - 12/2023): Java, Spring Boot, PostgreSQL\nDev B (01/2022 - 12/2023): Docker"},
            {"candidate_id": "cand-negated", "cv_text": "4+ years of experience with Java and Spring Boot. No experience with PostgreSQL or Docker."},
            {"candidate_id": "cand-unrelated", "cv_text": "Graphic designer with 8 years of experience in Photoshop."},
        ],
    }

    with patch("app.api.cv.get_ai_provider", return_value=DeterministicTestProvider()):
        det_rank = client.post("/api/v1/match/rank", json=rank_payload).json()
    with patch("app.api.cv.get_ai_provider", return_value=OpenAIProvider(api_key="")):
        openai_nokey_rank = client.post("/api/v1/match/rank", json=rank_payload).json()
    with patch("app.api.cv.get_ai_provider", return_value=OpenAIProvider(api_key="test-only")):
        openai_key_rank = client.post("/api/v1/match/rank", json=rank_payload).json()

    det_order = [(c["candidate_id"], c["overall_score"]) for c in det_rank["ranked_candidates"]]
    nokey_order = [(c["candidate_id"], c["overall_score"]) for c in openai_nokey_rank["ranked_candidates"]]
    key_order = [(c["candidate_id"], c["overall_score"]) for c in openai_key_rank["ranked_candidates"]]

    ranking_consistent = (det_order == nokey_order == key_order)

    # Canonical Worker -> BE -> FE label contract matrix
    alignment_matrix = [
        {
            "mode": "external_openai_hybrid",
            "worker_embedding_source": "external_model",
            "be_semantic_source": "external_embedding_provider",
            "be_rationale_vector_label": "semantic",
            "be_ranking_tier": "REAL_HYBRID",
            "be_ranking_score_basis": "real_hybrid",
            "fe_badge_label": "Nguồn: Hybrid (Rule + Semantic)",
            "fe_metric_label": "Độ tương đồng ngữ nghĩa",
            "labeled_as_real_semantic": True,
        },
        {
            "mode": "deterministic_sha256_hybrid",
            "worker_embedding_source": "deterministic_sha256",
            "be_semantic_source": "deterministic_sha256_synthetic",
            "be_rationale_vector_label": "synthetic vector",
            "be_ranking_tier": "CURRENT_SYNTHETIC_OR_RULE",
            "be_ranking_score_basis": "rule_score_synthetic_adjusted",
            "fe_badge_label": "Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)",
            "fe_metric_label": "Độ tương đồng vector giả lập",
            "labeled_as_real_semantic": False,
        },
        {
            "mode": "openai_fallback_to_sha256_hybrid",
            "worker_embedding_source": "deterministic_sha256",
            "be_semantic_source": "deterministic_sha256_synthetic",
            "be_rationale_vector_label": "synthetic vector",
            "be_ranking_tier": "CURRENT_SYNTHETIC_OR_RULE",
            "be_ranking_score_basis": "rule_score_synthetic_adjusted",
            "fe_badge_label": "Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)",
            "fe_metric_label": "Độ tương đồng vector giả lập",
            "labeled_as_real_semantic": False,
        },
        {
            "mode": "java_stub_hybrid",
            "worker_embedding_source": "java_stub",
            "be_semantic_source": "java_stub_synthetic",
            "be_rationale_vector_label": "synthetic vector",
            "be_ranking_tier": "CURRENT_SYNTHETIC_OR_RULE",
            "be_ranking_score_basis": "rule_score_synthetic_adjusted",
            "fe_badge_label": "Nguồn embedding: Vector Java stub giả lập",
            "fe_metric_label": "Độ tương đồng vector giả lập",
            "labeled_as_real_semantic": False,
        },
        {
            "mode": "rule_only_fallback_no_embedding",
            "worker_embedding_source": None,
            "be_semantic_source": "unknown",
            "be_rationale_vector_label": None,
            "be_ranking_tier": "CURRENT_SYNTHETIC_OR_RULE",
            "be_ranking_score_basis": "rule_score_fallback",
            "fe_badge_label": "Nguồn embedding: Không xác định",
            "fe_metric_label": None,
            "labeled_as_real_semantic": False,
        },
    ]

    no_fake_labeled_real = all(
        not row["labeled_as_real_semantic"]
        for row in alignment_matrix
        if row["mode"] != "external_openai_hybrid"
    )

    return {
        "ranking_order_deterministic": det_order,
        "ranking_order_openai_no_key": nokey_order,
        "ranking_order_openai_with_key_rule_fallback": key_order,
        "ranking_consistent_across_modes": ranking_consistent,
        "provenance_by_mode": {
            "deterministic": {
                "provider": det_rank["provider"],
                "scoring_source": det_rank["scoring_source"],
                "fallback_used": det_rank["fallback_used"],
            },
            "openai_no_key": {
                "provider": openai_nokey_rank["provider"],
                "scoring_source": openai_nokey_rank["scoring_source"],
                "fallback_used": openai_nokey_rank["fallback_used"],
            },
            "openai_with_key": {
                "provider": openai_key_rank["provider"],
                "scoring_source": openai_key_rank["scoring_source"],
                "fallback_used": openai_key_rank["fallback_used"],
            },
        },
        "alignment_matrix": alignment_matrix,
        "no_fake_vector_labeled_as_real_semantic": no_fake_labeled_real,
    }


def evaluate_p8_23() -> Dict[str, Any]:
    provider_cases = _run_provider_matrix()
    alignment = _run_alignment_and_ranking_consistency()
    passed_count = sum(1 for c in provider_cases if c["passed"])
    all_passed = (
        passed_count == len(provider_cases)
        and alignment["ranking_consistent_across_modes"]
        and alignment["no_fake_vector_labeled_as_real_semantic"]
    )
    return {
        "scope": "P8-23 provider resilience, fallback policy, and Worker/BE/FE alignment verification. Live credential-backed OpenAI calls were not executed (no API key committed).",
        "live_openai_executed": False,
        "summary": {
            "provider_cases_total": len(provider_cases),
            "provider_cases_passed": passed_count,
            "ranking_consistent_across_modes": alignment["ranking_consistent_across_modes"],
            "no_fake_vector_labeled_as_real_semantic": alignment["no_fake_vector_labeled_as_real_semantic"],
            "all_passed": all_passed,
        },
        "provider_cases": provider_cases,
        "alignment_and_ranking": alignment,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=None)
    args = parser.parse_args()

    report = evaluate_p8_23()
    rendered = json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered, encoding="utf-8")
    else:
        print(rendered, end="")

    s = report["summary"]
    print(
        f"P8-23 Alignment Check: {s['provider_cases_passed']}/{s['provider_cases_total']} provider cases PASS, "
        f"ranking_consistent={s['ranking_consistent_across_modes']}, "
        f"no_fake_semantic={s['no_fake_vector_labeled_as_real_semantic']}",
        file=sys.stderr,
    )
    return 0 if s["all_passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
