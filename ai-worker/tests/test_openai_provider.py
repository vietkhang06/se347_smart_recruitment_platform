import unittest
from unittest.mock import MagicMock, patch

import httpx

from app.core.config import Settings
from app.schemas.ai import MatchScoreRequest
from app.services.providers import (
    DETERMINISTIC_EMBEDDING_FALLBACK_MODEL,
    DETERMINISTIC_EMBEDDING_MODEL,
    DeterministicTestProvider,
    EmbeddingUnavailableError,
    OpenAIProvider,
    ProviderConfigurationError,
    get_ai_provider,
)


class TestOpenAIProvider(unittest.TestCase):

    @patch("app.services.providers.httpx.post")
    def test_missing_or_whitespace_key_obeys_fallback_without_network(self, post):
        for key in ("", " \t\n"):
            with self.subTest(key=key):
                texts = ["Software Engineer with Python"]
                provider = OpenAIProvider(api_key=key)
                embeddings, model = provider.generate_embeddings_with_model(texts)
                self.assertEqual(len(embeddings), 1)
                self.assertEqual(len(embeddings[0]), 1536)
                self.assertEqual(model, DETERMINISTIC_EMBEDDING_MODEL)
                self.assertTrue(provider.generate_embeddings_with_provenance(texts).fallback_used)

                strict = OpenAIProvider(api_key=key, allow_fallback=False)
                with self.assertRaisesRegex(EmbeddingUnavailableError, "credentials are missing"):
                    strict.generate_embeddings_with_model(texts)
        post.assert_not_called()

    def test_none_texts_raises_value_error(self):
        provider = OpenAIProvider(api_key="test-key")
        with self.assertRaises(ValueError):
            provider.generate_embeddings(None)

    def test_empty_texts_returns_empty_list(self):
        provider = OpenAIProvider(api_key="test-key")
        self.assertEqual(provider.generate_embeddings([]), [])

    @patch("app.services.providers.httpx.post")
    def test_successful_openai_api_call_and_batch(self, mock_post):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_vec1 = [0.01] * 1536
        mock_vec2 = [0.02] * 1536
        mock_response.json.return_value = {
            "model": "text-embedding-3-small",
            "data": [{"index": 1, "embedding": mock_vec2}, {"index": 0, "embedding": mock_vec1}],
        }
        mock_post.return_value = mock_response

        provider = OpenAIProvider(api_key="  sk-valid-key \n")
        embeddings, model = provider.generate_embeddings_with_model(["First input", "Second input"])

        self.assertEqual(model, "text-embedding-3-small")
        self.assertEqual(len(embeddings), 2)
        self.assertEqual(len(embeddings[0]), 1536)
        self.assertEqual(embeddings[0], mock_vec1)
        self.assertEqual(embeddings[1], mock_vec2)
        mock_post.assert_called_once_with(
            "https://api.openai.com/v1/embeddings",
            json={"input": ["First input", "Second input"], "model": "text-embedding-3-small", "dimensions": 1536},
            headers={"Authorization": "Bearer sk-valid-key", "Content-Type": "application/json"},
            timeout=10.0,
        )

    @patch("app.services.providers.httpx.post")
    def test_connect_error_falls_back_resiliently(self, mock_post):
        mock_post.side_effect = httpx.ConnectError("Connection refused")

        provider = OpenAIProvider(api_key="sk-broken-key", allow_fallback=True)
        embeddings, model = provider.generate_embeddings_with_model(["Test input under network partition"])

        self.assertEqual(len(embeddings), 1)
        self.assertEqual(len(embeddings[0]), 1536)
        self.assertEqual(model, DETERMINISTIC_EMBEDDING_FALLBACK_MODEL)

    @patch("app.services.providers.httpx.post")
    def test_timeout_falls_back_or_raises_when_fallback_disabled(self, mock_post):
        mock_post.side_effect = httpx.TimeoutException("Request timed out")

        provider_fallback = OpenAIProvider(api_key="sk-key", allow_fallback=True)
        embeddings, model = provider_fallback.generate_embeddings_with_model(["Timeout input"])
        self.assertEqual(len(embeddings), 1)
        self.assertEqual(len(embeddings[0]), 1536)
        self.assertEqual(model, DETERMINISTIC_EMBEDDING_FALLBACK_MODEL)

        provider_strict = OpenAIProvider(api_key="sk-key", allow_fallback=False)
        with self.assertRaises(RuntimeError):
            provider_strict.generate_embeddings_with_model(["Timeout input"])

    @patch("app.services.providers.httpx.post")
    def test_http_401_429_500_fall_back_resiliently(self, mock_post):
        for status_code in (401, 429, 500):
            mock_response = MagicMock()
            mock_response.status_code = status_code
            mock_post.return_value = mock_response

            provider = OpenAIProvider(api_key="sk-key", allow_fallback=True)
            embeddings, model = provider.generate_embeddings_with_model(["HTTP error input"])
            self.assertEqual(len(embeddings), 1)
            self.assertEqual(len(embeddings[0]), 1536)
            self.assertEqual(model, DETERMINISTIC_EMBEDDING_FALLBACK_MODEL)
            strict = OpenAIProvider(api_key="sk-key", allow_fallback=False)
            with self.assertRaisesRegex(EmbeddingUnavailableError, "vector-space mixing"):
                strict.generate_embeddings_with_model(["HTTP error input"])

    @patch("app.services.providers.httpx.post")
    def test_invalid_batch_falls_back_atomically_or_raises(self, post):
        post.return_value = MagicMock(status_code=200)
        row = {"index": 0, "embedding": [0.05] * 1536}
        second = {"index": 1, "embedding": [0.1] * 1536}
        malformed = {
            "wrong_dimension": [row, {**second, "embedding": [1.0]}],
            "wrong_count": [row],
            "wrong_container": {"0": row, "1": second},
            "extra_item": [row, second, None],
            "non_object_item": [row, None],
            "duplicate_index": [row, {**second, "index": 0}],
            "missing_index": [row, {"embedding": second["embedding"]}],
            "negative_index": [row, {**second, "index": -1}],
            "out_of_range_index": [row, {**second, "index": 2}],
            "boolean_index": [row, {**second, "index": True}],
            "string_index": [row, {**second, "index": "1"}],
            "fractional_index": [row, {**second, "index": 1.0}],
        }
        for value in (float("nan"), float("inf"), float("-inf"), 1e39, -1e39, 10**400, "0.1", True, None):
            malformed[f"bad_value_{value!r}"] = [row, {**second, "embedding": [value] + [0.1] * 1535}]

        texts = ["first input", "second input"]
        fallback = OpenAIProvider(api_key="sk-key", allow_fallback=True)
        strict = OpenAIProvider(api_key="sk-key", allow_fallback=False)
        expected = DeterministicTestProvider().generate_embeddings(texts)
        for case, items in malformed.items():
            with self.subTest(case=case):
                post.return_value.json.return_value = {"model": "text-embedding-3-small", "data": items}
                response = fallback.generate_embeddings_with_provenance(texts)
                self.assertEqual(response.embeddings, expected)
                self.assertEqual(response.model, DETERMINISTIC_EMBEDDING_FALLBACK_MODEL)
                self.assertTrue(response.fallback_used)
                with self.assertRaises(EmbeddingUnavailableError):
                    strict.generate_embeddings_with_provenance(texts)

    @patch("app.services.providers.httpx.post")
    def test_invalid_upstream_model_does_not_infer_requested_vector_space(self, post):
        post.return_value = MagicMock(status_code=200)
        strict = OpenAIProvider(api_key="sk-key", allow_fallback=False)
        row = {"index": 0, "embedding": [0.05] * 1536}
        for model in (None, 42, "", " ", " embedded-space", "foo:1536", "foo\n", "unknown", "text-embedding-3-large"):
            with self.subTest(model=model):
                post.return_value.json.return_value = {"model": model, "data": [row]}
                with self.assertRaises(EmbeddingUnavailableError):
                    strict.generate_embeddings_with_provenance(["input"])
        post.return_value.json.return_value = {"data": [row]}
        with self.assertRaises(EmbeddingUnavailableError):
            strict.generate_embeddings_with_provenance(["input"])

    @patch("app.services.providers.httpx.post")
    def test_invalid_configured_embedding_model_fails_without_changing_scoring(self, post):
        provider = OpenAIProvider(api_key="sk-key", embedding_model="bad:space")
        with self.assertRaisesRegex(EmbeddingUnavailableError, "Invalid configured OpenAI embedding model"):
            provider.generate_embeddings_with_provenance(["input"])
        score = provider.calculate_match(MatchScoreRequest(job_title="Developer", cv_text="Java developer"))
        self.assertEqual(score.breakdown["scoring_source"], "deterministic_rule_fallback")

        no_key_fallback = OpenAIProvider(api_key="", embedding_model="bad:space", allow_fallback=True)
        fallback_resp = no_key_fallback.generate_embeddings_with_provenance(["input"])
        self.assertTrue(fallback_resp.fallback_used)
        self.assertEqual(fallback_resp.provider, "deterministic")
        self.assertEqual(fallback_resp.model, DETERMINISTIC_EMBEDDING_MODEL)

        no_key_strict = OpenAIProvider(api_key="", embedding_model="bad:space", allow_fallback=False)
        with self.assertRaisesRegex(EmbeddingUnavailableError, "credentials are missing"):
            no_key_strict.generate_embeddings_with_provenance(["input"])
        post.assert_not_called()

    @patch("app.services.providers.httpx.post")
    def test_malformed_json_does_not_log_response_content(self, post):
        post.return_value = MagicMock(status_code=200)
        post.return_value.json.side_effect = ValueError("private upstream debug data")
        with self.assertLogs("app.services.providers", level="WARNING") as captured:
            with self.assertRaises(EmbeddingUnavailableError) as raised:
                OpenAIProvider(api_key="sk-test-secret", allow_fallback=False).generate_embeddings(["private CV"])
        public_text = str(raised.exception) + " ".join(captured.output)
        for private in ("sk-test-secret", "private CV", "private upstream debug data"):
            self.assertNotIn(private, public_text)

    @patch("app.services.providers.get_settings")
    def test_factory_preserves_provider_choice_and_rejects_unknown_modes(self, settings):
        settings.return_value = Settings(AI_PROVIDER=" deterministic ", AI_API_KEY="not-used")
        self.assertIsInstance(get_ai_provider(), DeterministicTestProvider)
        settings.return_value = Settings(
            AI_PROVIDER=" OpEnAI ", AI_API_KEY="  ", AI_EMBEDDING_FALLBACK_ENABLED=False,
        )
        provider = get_ai_provider()
        self.assertIsInstance(provider, OpenAIProvider)
        self.assertEqual(provider.api_key, "")
        self.assertFalse(provider.allow_fallback)
        for mode in ("", "off", "unknown"):
            with self.subTest(provider=mode):
                settings.return_value = Settings(AI_PROVIDER=mode)
                with self.assertRaisesRegex(ProviderConfigurationError, "Unsupported AI provider"):
                    get_ai_provider()

    def test_custom_base_url_and_router_model_id(self):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_vec = [0.03] * 1536
        mock_response.json.return_value = {
            "model": "openai/text-embedding-3-small",
            "data": [{"index": 0, "embedding": mock_vec}],
        }
        with patch("app.services.providers.httpx.post", return_value=mock_response) as mock_post:
            provider = OpenAIProvider(
                api_key="sk-router-key",
                base_url=" http://host.docker.internal:20128/v1/ ",
                embedding_model="openai/text-embedding-3-small",
            )
            result = provider.generate_embeddings_with_provenance(["Backend engineer"])
            self.assertEqual(result.embeddings, [mock_vec])
            self.assertEqual(result.model, "openai/text-embedding-3-small")
            self.assertEqual(result.vector_space, "openai:openai/text-embedding-3-small:1536")
            mock_post.assert_called_once_with(
                "http://host.docker.internal:20128/v1/embeddings",
                json={"input": ["Backend engineer"], "model": "openai/text-embedding-3-small", "dimensions": 1536},
                headers={"Authorization": "Bearer sk-router-key", "Content-Type": "application/json"},
                timeout=10.0,
            )

        explicit_url = OpenAIProvider(
            api_key="sk-router-key",
            base_url="https://router.example.com/v1/embeddings",
        )
        self.assertEqual(explicit_url.embeddings_url, "https://router.example.com/v1/embeddings")

        default_url = OpenAIProvider(api_key="sk-router-key", base_url="   ")
        self.assertEqual(default_url.embeddings_url, "https://api.openai.com/v1/embeddings")

        with self.assertRaisesRegex(ProviderConfigurationError, "AI_BASE_URL"):
            OpenAIProvider(api_key="sk-router-key", base_url="ftp://invalid-host/v1")

    def test_base_url_validation_handles_query_and_rejects_malformed_urls(self):
        with_query = OpenAIProvider(
            api_key="sk-router-key",
            base_url="https://router.example.com/v1?api-version=2024-02-01",
        )
        self.assertEqual(
            with_query.base_url,
            "https://router.example.com/v1?api-version=2024-02-01",
        )
        self.assertEqual(
            with_query.embeddings_url,
            "https://router.example.com/v1/embeddings?api-version=2024-02-01",
        )

        explicit_with_query = OpenAIProvider(
            api_key="sk-router-key",
            base_url="https://router.example.com/v1/embeddings/?api-version=1",
        )
        self.assertEqual(
            explicit_with_query.embeddings_url,
            "https://router.example.com/v1/embeddings?api-version=1",
        )

        for bad_url in (
            "http://:20128/v1",
            "https://router.example.com:99999/v1",
            "https://router.example.com:abc/v1",
            "https://router.example.com/v1#fragment",
            "router.example.com/v1",
        ):
            with self.subTest(bad_url=bad_url):
                with self.assertRaisesRegex(ProviderConfigurationError, "AI_BASE_URL"):
                    OpenAIProvider(api_key="sk-router-key", base_url=bad_url)

    @patch("app.services.providers.get_settings")
    def test_factory_rejects_incompatible_embedding_dimension(self, settings):
        for dim in (768, 1024, 0, -1):
            with self.subTest(dimension=dim):
                settings.return_value = Settings(
                    AI_PROVIDER="openai",
                    AI_EMBEDDING_DIMENSION=dim,
                    AI_API_KEY="sk-router",
                )
                with self.assertRaisesRegex(ProviderConfigurationError, "AI_EMBEDDING_DIMENSION"):
                    get_ai_provider()

    @patch("app.services.providers.get_settings")
    def test_factory_forwards_base_url(self, settings):
        settings.return_value = Settings(
            AI_PROVIDER="openai",
            AI_BASE_URL="http://9router:20128/v1",
            AI_MODEL="openai/gpt-4o-mini",
            AI_EMBEDDING_MODEL="openai/text-embedding-3-small",
            AI_API_KEY="sk-router",
        )
        provider = get_ai_provider()
        self.assertIsInstance(provider, OpenAIProvider)
        self.assertEqual(provider.embeddings_url, "http://9router:20128/v1/embeddings")
        self.assertEqual(provider.model, "openai/gpt-4o-mini")
        self.assertEqual(provider.embedding_model, "openai/text-embedding-3-small")

    def test_nonpositive_dimensions_are_rejected(self):
        for dimension in (0, -1, True):
            with self.subTest(dimension=dimension):
                with self.assertRaises(ProviderConfigurationError):
                    DeterministicTestProvider(dimension=dimension)
                with self.assertRaises(ProviderConfigurationError):
                    OpenAIProvider(api_key="sk-key", dimension=dimension)

    def test_calculate_match_marks_fallback_provenance_explicitly(self):
        req = MatchScoreRequest(
            job_title="Backend Java",
            job_requirements="Java, PostgreSQL, 2 years experience",
            cv_text="Java developer with 3 years experience in PostgreSQL.",
        )
        provider_with_key = OpenAIProvider(api_key="sk-key")
        res_with_key = provider_with_key.calculate_match(req)
        self.assertEqual(res_with_key.breakdown["provider"], "openai")
        self.assertEqual(res_with_key.breakdown["scoring_source"], "deterministic_rule_fallback")
        self.assertIs(res_with_key.breakdown["fallback_used"], True)
        self.assertEqual(
            res_with_key.breakdown["fallback_reason"],
            "external_llm_scoring_not_enabled_using_frozen_rule_engine",
        )

        provider_no_key = OpenAIProvider(api_key="")
        res_no_key = provider_no_key.calculate_match(req)
        self.assertEqual(res_no_key.breakdown["provider"], "openai")
        self.assertIs(res_no_key.breakdown["fallback_used"], True)
        self.assertEqual(
            res_no_key.breakdown["fallback_reason"],
            "missing_api_key_using_frozen_rule_engine",
        )


if __name__ == "__main__":
    unittest.main()
