"""Embedding provenance describes the actual vector generator, not scoring config."""
import unittest
from unittest.mock import MagicMock, patch

import httpx
from fastapi.testclient import TestClient
from app.main import app
from app.services.providers import DeterministicTestProvider, OpenAIProvider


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
        post.return_value.json.return_value = {"data": [{"embedding": [0.1] * 1536}]}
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

    def test_unconfigured_openai_reports_actual_deterministic_generator(self):
        result = self.response(OpenAIProvider(api_key=""))
        self.assertEqual(result["provider"], "deterministic")
        self.assertFalse(result["fallback_used"])

    @patch("app.services.providers.httpx.post")
    def test_external_identity_uses_upstream_reported_model(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {
            "model": "actual-model-version", "data": [{"embedding": [0.1] * 1536}]
        }
        result = self.response(OpenAIProvider(api_key="test-only", embedding_model="requested-alias"))
        self.assertEqual(result["model"], "actual-model-version")
        self.assertEqual(result["vector_space"], "openai:actual-model-version:1536")

    @patch("app.services.providers.httpx.post")
    def test_external_model_name_cannot_impersonate_synthetic_generator(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {"data": [{"embedding": [0.1] * 1536}]}
        result = self.response(OpenAIProvider(api_key="test-only", embedding_model="deterministic-sha256-1536d-v1"))
        self.assertEqual(result["source"], "external_model")
        self.assertEqual(result["provider"], "openai")

    @patch("app.services.providers.httpx.post")
    def test_wrong_vector_dimension_is_rejected_before_provenance_is_assigned(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.return_value = {"data": [{"embedding": [0.1] * 512}]}
        provider = OpenAIProvider(api_key="test-only", allow_fallback=False)
        with self.assertRaises(RuntimeError):
            provider.generate_embeddings_with_provenance(["Java developer"])
