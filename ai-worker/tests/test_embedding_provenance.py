"""Embedding provenance describes the actual vector generator, not scoring config."""
import unittest
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import app
from app.services.providers import DeterministicTestProvider, OpenAIProvider, ProviderConfigurationError


class EmbeddingProvenanceTest(unittest.TestCase):
    def response(self, provider):
        with patch("app.api.cv.get_ai_provider", return_value=provider):
            response = TestClient(app).post("/api/v1/embeddings", json={"texts": ["Java developer"]})
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertIn("source", result)
        self.assertIn("provider", result)
        self.assertIn("fallback_used", result)
        self.assertIn("vector_space", result)
        return result

    def test_deterministic_has_explicit_actual_provenance(self):
        result = self.response(DeterministicTestProvider())
        self.assertEqual(result["source"], "deterministic_sha256")
        self.assertEqual(result["provider"], "deterministic")
        self.assertFalse(result["fallback_used"])
        self.assertEqual(result["vector_space"], "deterministic-sha256-1536d-v1")

    @patch("app.services.providers.httpx.post")
    def test_openai_success_is_external_even_when_scoring_could_fallback(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "text-embedding-3-small", "data": [{"index": 0, "embedding": [0.1] * 1536}],
        }
        result = self.response(OpenAIProvider(api_key="test-only"))
        self.assertEqual(result["source"], "external_model")
        self.assertEqual(result["provider"], "openai")
        self.assertFalse(result["fallback_used"])
        self.assertEqual(result["model"], "text-embedding-3-small")
        self.assertEqual(result["vector_space"], "openai:text-embedding-3-small:1536")

    @patch("app.services.providers.httpx.post", side_effect=httpx.ConnectError("offline"))
    def test_sha256_fallback_shares_normal_deterministic_space(self, post):
        result = self.response(OpenAIProvider(api_key="test-only"))
        normal = self.response(DeterministicTestProvider())
        self.assertTrue(result["fallback_used"])
        self.assertEqual(result["source"], "deterministic_sha256")
        self.assertEqual(result["provider"], "deterministic")
        self.assertEqual(result["vector_space"], normal["vector_space"])
        self.assertEqual(result["embeddings"], normal["embeddings"])

    @patch("app.services.providers.get_settings")
    @patch("app.services.providers.httpx.post")
    def test_openai_missing_key_keeps_embedding_and_scoring_provenance_separate(self, post, get_settings):
        client = TestClient(app)
        get_settings.return_value = Settings(AI_PROVIDER="openai", AI_API_KEY=" ", AI_EMBEDDING_FALLBACK_ENABLED=True)
        response = client.post("/api/v1/embeddings", json={"texts": ["Java developer"]})
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["provider"], "deterministic")
        self.assertEqual(result["model"], "deterministic-sha256-1536d-v1")
        self.assertTrue(result["fallback_used"])
        self.assertNotIn("scoring_source", result)

        get_settings.return_value = Settings(AI_PROVIDER="openai", AI_API_KEY="", AI_EMBEDDING_FALLBACK_ENABLED=False)
        denied = client.post("/api/v1/embeddings", json={"texts": ["private CV"]})
        self.assertEqual(denied.status_code, 503)
        self.assertEqual(denied.json()["code"], "EMBEDDING_CREDENTIALS_MISSING")
        self.assertIs(denied.json()["retryable"], False)
        self.assertNotIn("private CV", denied.text)
        self.assertNotIn("embeddings", denied.json())

        score = client.post("/api/v1/match/score", json={
            "job_title": "Developer", "job_requirements": "Java", "cv_text": "Java developer",
        })
        self.assertEqual(score.status_code, 200)
        breakdown = score.json()["breakdown"]
        self.assertEqual(breakdown["provider"], "openai")
        self.assertEqual(breakdown["scoring_source"], "deterministic_rule_fallback")
        self.assertEqual(breakdown["fallback_reason"], "missing_api_key_using_frozen_rule_engine")
        self.assertNotIn("vector_space", breakdown)
        post.assert_not_called()

    @patch("app.services.providers.get_settings")
    @patch("app.services.providers.httpx.post")
    def test_off_or_unknown_provider_is_unavailable_without_exposing_settings(self, post, get_settings):
        client = TestClient(app)
        requests = {
            "/api/v1/embeddings": {"texts": ["private CV"]},
            "/api/v1/match/score": {"job_title": "Developer", "cv_text": "private CV"},
            "/api/v1/match/rank": {
                "job_title": "Developer", "candidates": [{"candidate_id": "1", "cv_text": "private CV"}],
            },
        }
        for provider in ("off", "unsupported-setting-value"):
            get_settings.return_value = Settings(AI_PROVIDER=provider, AI_API_KEY="sk-test-secret")
            responses = {endpoint: client.post(endpoint, json=body) for endpoint, body in requests.items()}
            with patch("app.api.cv.extract_cv_text", return_value=("private CV", 1)):
                responses["/api/v1/cv/extract"] = client.post("/api/v1/cv/extract", files={
                    "file": ("cv.pdf", b"test-content", "application/pdf"),
                })
            for endpoint, response in responses.items():
                with self.subTest(provider=provider, endpoint=endpoint):
                    self.assertEqual(response.status_code, 503)
                    body = response.json()
                    self.assertEqual(body["code"], "PROVIDER_CONFIGURATION_ERROR")
                    self.assertIs(body["retryable"], False)
                    self.assertIn("Unsupported AI provider configuration", response.text)
                    self.assertNotIn("unsupported-setting-value", response.text)
                    self.assertNotIn("sk-test-secret", response.text)
                    self.assertNotIn("private CV", response.text)
        post.assert_not_called()

    @patch("app.services.providers.get_settings")
    def test_startup_fails_fast_on_unsupported_provider(self, get_settings):
        get_settings.return_value = Settings(AI_PROVIDER="unsupported-setting-value", AI_API_KEY="sk-test-secret")
        with self.assertRaisesRegex(ProviderConfigurationError, "Unsupported AI provider"):
            with TestClient(app):
                pass

    @patch("app.services.providers.httpx.post")
    def test_external_identity_uses_upstream_reported_model(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "actual-model-version", "data": [{"index": 0, "embedding": [0.1] * 1536}],
        }
        result = self.response(OpenAIProvider(api_key="test-only", embedding_model="actual-model-version"))
        self.assertEqual(result["model"], "actual-model-version")
        self.assertEqual(result["vector_space"], "openai:actual-model-version:1536")

    @patch("app.services.providers.httpx.post")
    def test_external_model_name_cannot_impersonate_synthetic_generator(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "deterministic-sha256-1536d-v1", "data": [{"index": 0, "embedding": [0.1] * 1536}],
        }
        result = self.response(OpenAIProvider(api_key="test-only", embedding_model="deterministic-sha256-1536d-v1"))
        self.assertEqual(result["source"], "external_model")
        self.assertEqual(result["provider"], "openai")
        self.assertEqual(result["vector_space"], "openai:deterministic-sha256-1536d-v1:1536")
        self.assertNotEqual(result["vector_space"], self.response(DeterministicTestProvider())["vector_space"])

    @patch("app.services.providers.httpx.post", side_effect=httpx.ConnectError("offline"))
    def test_nondefault_dimension_changes_deterministic_space_and_fallback_model(self, post):
        normal = self.response(DeterministicTestProvider(dimension=8))
        fallback = self.response(OpenAIProvider(api_key="test-only", dimension=8))
        self.assertEqual(normal["dimension"], 8)
        self.assertEqual(len(normal["embeddings"][0]), 8)
        self.assertEqual(normal["vector_space"], "deterministic-sha256-8d-v1")
        self.assertEqual(fallback["model"], "deterministic-sha256-8d-v1-fallback")
        self.assertEqual(fallback["vector_space"], normal["vector_space"])
        self.assertNotEqual(normal["vector_space"], self.response(DeterministicTestProvider())["vector_space"])

    @patch("app.services.providers.httpx.post")
    def test_nondefault_dimension_and_actual_model_define_external_space(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "text-embedding-3-large", "data": [{"index": 0, "embedding": [0.1] * 8}],
        }
        result = self.response(OpenAIProvider(api_key="test-only", embedding_model="text-embedding-3-large", dimension=8))
        self.assertEqual(result["dimension"], 8)
        self.assertEqual(result["vector_space"], "openai:text-embedding-3-large:8")

    @patch("app.services.providers.httpx.post")
    def test_different_valid_upstream_model_is_rejected_or_uses_own_fallback_space(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "text-embedding-3-large", "data": [{"index": 0, "embedding": [0.1] * 1536}],
        }
        strict = OpenAIProvider(api_key="test-only", allow_fallback=False)
        with patch("app.api.cv.get_ai_provider", return_value=strict):
            response = TestClient(app).post("/api/v1/embeddings", json={"texts": ["Java developer"]})
        self.assertEqual(response.status_code, 503)
        self.assertNotIn("embeddings", response.json())
        fallback = self.response(OpenAIProvider(api_key="test-only"))
        self.assertTrue(fallback["fallback_used"])
        self.assertEqual(fallback["vector_space"], "deterministic-sha256-1536d-v1")

    @patch("app.services.providers.httpx.post")
    def test_wrong_vector_dimension_is_rejected_before_provenance_is_assigned(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "text-embedding-3-small", "data": [{"index": 0, "embedding": [0.1] * 512}],
        }
        provider = OpenAIProvider(api_key="test-only", allow_fallback=False)
        with patch("app.api.cv.get_ai_provider", return_value=provider):
            response = TestClient(app).post("/api/v1/embeddings", json={"texts": ["private CV"]})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "EMBEDDING_UPSTREAM_INVALID")
        self.assertIs(response.json()["retryable"], True)
        self.assertNotIn("embeddings", response.json())
        self.assertNotIn("private CV", response.text)

    @patch("app.services.providers.httpx.post", side_effect=httpx.TimeoutException("timed out"))
    def test_timeout_and_invalid_config_return_structured_503_problem_codes(self, post):
        timeout_provider = OpenAIProvider(api_key="test-only", allow_fallback=False)
        with patch("app.api.cv.get_ai_provider", return_value=timeout_provider):
            resp_timeout = TestClient(app).post("/api/v1/embeddings", json={"texts": ["Java"]})
        self.assertEqual(resp_timeout.status_code, 503)
        self.assertEqual(resp_timeout.json()["code"], "EMBEDDING_UNAVAILABLE")
        self.assertIs(resp_timeout.json()["retryable"], True)

        bad_model_provider = OpenAIProvider(api_key="test-only", embedding_model="bad:model", allow_fallback=False)
        with patch("app.api.cv.get_ai_provider", return_value=bad_model_provider):
            resp_bad = TestClient(app).post("/api/v1/embeddings", json={"texts": ["Java"]})
        self.assertEqual(resp_bad.status_code, 503)
        self.assertEqual(resp_bad.json()["code"], "EMBEDDING_CONFIG_INVALID")
        self.assertIs(resp_bad.json()["retryable"], False)
