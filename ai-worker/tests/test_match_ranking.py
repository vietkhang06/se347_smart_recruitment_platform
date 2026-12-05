"""Tests for multi-CV ranking endpoint POST /api/v1/match/rank."""

from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.schemas.ai import MatchRankResponse
from app.services.providers import OpenAIProvider


def test_rank_multiple_bilingual_cvs_orders_strong_to_unrelated():
    payload = {
        "job_id": "job-backend-vi-en",
        "job_title": "Senior Backend Developer",
        "job_description": "Build distributed microservices.",
        "job_requirements": "4 years experience with Java, Spring Boot, PostgreSQL, Docker.",
        "candidates": [
            {
                "candidate_id": "cand-unrelated",
                "cv_text": "Graphic Designer with 8 years experience in Photoshop, Figma, Illustrator.",
            },
            {
                "candidate_id": "cand-partial-vi",
                "cv_text": "Lập trình viên Backend với 2 năm kinh nghiệm làm việc với Java và PostgreSQL.",
            },
            {
                "candidate_id": "cand-strong-en",
                "cv_text": "Backend Engineer with 5 years experience in Java, Spring Boot, PostgreSQL, Docker, Kubernetes.",
            },
        ],
    }

    with TestClient(app) as client:
        response = client.post("/api/v1/match/rank", json=payload)

    assert response.status_code == 200
    data = response.json()
    MatchRankResponse.model_validate(data)
    assert data["total_candidates"] == 3
    assert data["provider"] == "deterministic"
    assert data["scoring_source"] == "deterministic_rule_engine"
    assert data["fallback_used"] is False
    ranked_ids = [item["candidate_id"] for item in data["ranked_candidates"]]
    assert ranked_ids == ["cand-strong-en", "cand-partial-vi", "cand-unrelated"]
    assert [item["rank"] for item in data["ranked_candidates"]] == [1, 2, 3]
    assert data["ranked_candidates"][0]["overall_score"] == 100
    assert data["ranked_candidates"][2]["overall_score"] == 0
    assert data["ranked_candidates"][2]["breakdown"]["experience_gated"] is True


def test_rank_deterministic_tie_breaking_by_candidate_id():
    payload = {
        "job_title": "Backend Developer",
        "job_requirements": "Java, Spring Boot",
        "candidates": [
            {"candidate_id": "cand-b", "cv_text": "Java and Spring Boot developer."},
            {"candidate_id": "cand-a", "cv_text": "Java and Spring Boot developer."},
        ],
    }
    with TestClient(app) as client:
        response = client.post("/api/v1/match/rank", json=payload)

    assert response.status_code == 200
    data = response.json()
    assert [c["candidate_id"] for c in data["ranked_candidates"]] == ["cand-a", "cand-b"]
    assert data["ranked_candidates"][0]["overall_score"] == data["ranked_candidates"][1]["overall_score"]


def test_rank_exposes_openai_fallback_provenance():
    payload = {
        "job_title": "Backend Developer",
        "job_requirements": "Java, PostgreSQL",
        "candidates": [
            {"candidate_id": "cand-1", "cv_text": "Java and PostgreSQL engineer."}
        ],
    }
    with patch("app.api.cv.get_ai_provider", return_value=OpenAIProvider(api_key="sk-test")):
        with TestClient(app) as client:
            response = client.post("/api/v1/match/rank", json=payload)

    assert response.status_code == 200
    data = response.json()
    assert data["provider"] == "openai"
    assert data["scoring_source"] == "deterministic_rule_fallback"
    assert data["fallback_used"] is True
    assert data["ranked_candidates"][0]["breakdown"]["fallback_used"] is True


def test_rank_validation_rejects_empty_blank_and_duplicate_candidates():
    with TestClient(app) as client:
        r_empty = client.post(
            "/api/v1/match/rank",
            json={"job_title": "Backend", "candidates": []},
        )
        assert r_empty.status_code == 422

        r_blank = client.post(
            "/api/v1/match/rank",
            json={
                "job_title": "Backend",
                "candidates": [{"candidate_id": "c1", "cv_text": "   "}],
            },
        )
        assert r_blank.status_code == 400

        r_dup = client.post(
            "/api/v1/match/rank",
            json={
                "job_title": "Backend",
                "candidates": [
                    {"candidate_id": "c1", "cv_text": "Java"},
                    {"candidate_id": "c1", "cv_text": "Python"},
                ],
            },
        )
        assert r_dup.status_code == 400
