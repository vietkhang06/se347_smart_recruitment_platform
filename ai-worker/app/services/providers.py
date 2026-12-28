"""AI Provider Abstraction and Implementation for MatchaJob AI Worker."""

import abc
import hashlib
import logging
import math
import re
from typing import Any, Dict, List, Optional, Tuple, cast
from urllib.parse import urlsplit, urlunsplit

import httpx

logger = logging.getLogger(__name__)

from app.core.config import get_settings
from app.schemas.ai import EmbeddingsResponse, MatchScoreRequest, MatchScoreResponse
from app.services.experience import experience_credit
from app.services.normalizer import (
    NORMALIZER_VERSION,
    canonicalize_skill,
    extract_negated_skills_from_text,
    normalize_cv,
    normalize_jd,
)


DEFAULT_EMBEDDING_DIMENSION = 1536
DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1"
_MAX_VECTOR_COMPONENT = float.fromhex("0x1.fffffep+127")  # Java Float / pgvector component range.
_DETERMINISTIC_EMBEDDING_MODEL_FORMAT = "deterministic-sha256-{dimension}d-v1"
DETERMINISTIC_EMBEDDING_MODEL = _DETERMINISTIC_EMBEDDING_MODEL_FORMAT.format(dimension=DEFAULT_EMBEDDING_DIMENSION)
DETERMINISTIC_EMBEDDING_FALLBACK_MODEL = f"{DETERMINISTIC_EMBEDDING_MODEL}-fallback"
# No whitespace, controls, or ':' (the vector-space delimiter) in a model ID.
# Allow '/' for OpenAI-compatible router model IDs (e.g. openai/text-embedding-3-small).
_OPENAI_EMBEDDING_MODEL_PATTERN = re.compile(r"[a-zA-Z0-9][a-zA-Z0-9._/-]*")
RULE_ALGORITHM_VERSION = "baseline-rule-v1.2.0"
RULE_SKILLS_WEIGHT = 0.60
RULE_EXPERIENCE_WEIGHT = 0.40


class ProviderConfigurationError(RuntimeError):
    """The configured provider cannot be selected safely."""


class EmbeddingUnavailableError(RuntimeError):
    """No embeddings are available under the configured fallback policy."""

    def __init__(self, message: str, code: str = "EMBEDDING_UNAVAILABLE", retryable: bool = True):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


def _validate_dimension(dimension: int) -> None:
    if type(dimension) is not int or dimension <= 0:
        raise ProviderConfigurationError("AI embedding dimension must be a positive integer.")


def _is_openai_model_id(value: Any) -> bool:
    return (
        isinstance(value, str)
        and value.lower() != "unknown"
        and _OPENAI_EMBEDDING_MODEL_PATTERN.fullmatch(value) is not None
    )


def _normalize_embeddings_url(base_url: str) -> Tuple[str, str]:
    cleaned = (base_url or "").strip()
    if not cleaned:
        cleaned = DEFAULT_OPENAI_BASE_URL
    parsed = urlsplit(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise ProviderConfigurationError("AI_BASE_URL must start with http:// or https://.")
    if not parsed.hostname:
        raise ProviderConfigurationError("AI_BASE_URL must include a valid hostname.")
    try:
        _ = parsed.port
    except ValueError as exc:
        raise ProviderConfigurationError("AI_BASE_URL contains an invalid port.") from exc
    if parsed.fragment:
        raise ProviderConfigurationError("AI_BASE_URL must not contain a URL fragment (#).")
    path = parsed.path.rstrip("/")
    if path.endswith("/embeddings"):
        base_path = path.rsplit("/embeddings", 1)[0]
        embeddings_path = path
    else:
        base_path = path
        embeddings_path = f"{path}/embeddings"
    normalized_base = urlunsplit((parsed.scheme, parsed.netloc, base_path, parsed.query, ""))
    embeddings_url = urlunsplit((parsed.scheme, parsed.netloc, embeddings_path, parsed.query, ""))
    return normalized_base, embeddings_url


class AIProvider(abc.ABC):
    """Abstract Base Class for AI Providers."""

    def generate_embeddings(self, texts: List[str]) -> List[List[float]]:
        """Generate dense vector embeddings."""
        return self.generate_embeddings_with_provenance(texts).embeddings

    def generate_embeddings_with_model(self, texts: List[str]) -> Tuple[List[List[float]], str]:
        """Generate embeddings and return (vectors, active_model_identifier)."""
        response = self.generate_embeddings_with_provenance(texts)
        return response.embeddings, response.model

    @abc.abstractmethod
    def generate_embeddings_with_provenance(self, texts: List[str]) -> EmbeddingsResponse:
        """Generate embeddings and identify the vector generator that actually ran."""
        pass

    @abc.abstractmethod
    def extract_entities(self, raw_text: str) -> Dict[str, Any]:
        """Extract structured profile entities from raw CV text."""
        pass

    @abc.abstractmethod
    def calculate_match(self, request: MatchScoreRequest) -> MatchScoreResponse:
        """Calculate match score and evaluation rationale."""
        pass


class DeterministicTestProvider(AIProvider):
    """
    Deterministic, zero-network test provider using SHA-256 derivation
    and rule-based normalized matching.
    """

    def __init__(self, dimension: int = DEFAULT_EMBEDDING_DIMENSION):
        _validate_dimension(dimension)
        self.dimension = dimension
        self.embedding_model = _DETERMINISTIC_EMBEDDING_MODEL_FORMAT.format(dimension=dimension)

    def generate_embeddings_with_provenance(self, texts: List[str]) -> EmbeddingsResponse:
        if texts is None:
            raise ValueError("texts must not be None")
        embeddings = []
        for text in texts:
            # Deterministic seed using SHA-256 (stable across processes & OS)
            digest = hashlib.sha256(text.strip().encode("utf-8")).digest()
            seed = int.from_bytes(digest[:8], byteorder="big")

            raw_vector = [
                math.sin(seed * 0.0001 * (i + 1))
                for i in range(self.dimension)
            ]
            # Normalize to unit vector (L2 norm = 1.0)
            norm = math.sqrt(sum(x * x for x in raw_vector))
            if norm == 0.0:
                norm = 1.0
            unit_vector = [round(x / norm, 6) for x in raw_vector]
            embeddings.append(unit_vector)
        return EmbeddingsResponse(embeddings=embeddings,
                                  dimension=self.dimension, model=self.embedding_model,
                                  source="deterministic_sha256", provider="deterministic",
                                  fallback_used=False, vector_space=self.embedding_model)

    def extract_entities(self, raw_text: str) -> Dict[str, Any]:
        """
        Extract structured profile entities from raw CV text using normalizer.
        Does not fabricate dummy data for missing fields.
        """
        parsed_cv = normalize_cv(raw_text)
        return parsed_cv.model_dump()

    def calculate_match(self, request: MatchScoreRequest) -> MatchScoreResponse:
        """
        Calculate weighted baseline match score between job requirements and CV.
        Uses applicability-aware 60% skills and 40% experience matching.
        Does not award unearned points for missing or unparseable requirements,
        and does not assume zero experience when candidate experience duration is unknown.
        """
        # 1. Parse and normalize Job Description requirements
        parsed_jd = normalize_jd(
            job_title=request.job_title,
            job_description=request.job_description or "",
            job_requirements=request.job_requirements or "",
        )
        required_skills = parsed_jd.required_skills

        # 2. Parse and normalize Candidate CV and skills
        parsed_cv = normalize_cv(request.cv_text)
        candidate_skills_set = set(parsed_cv.skills)

        # Include candidate_skills passed explicitly in request
        if request.candidate_skills:
            negated_skills = extract_negated_skills_from_text(request.cv_text)
            for skill in request.candidate_skills:
                canonical = canonicalize_skill(skill)
                if canonical and canonical not in negated_skills:
                    candidate_skills_set.add(canonical)

        # 3. Evaluate skills criterion
        required_matched: List[str] = []
        missing_skills: List[str] = []
        skills_score: Optional[int] = None

        if required_skills:
            for skill in required_skills:
                if skill in candidate_skills_set:
                    required_matched.append(skill)
                else:
                    missing_skills.append(skill)
            skills_ratio = len(required_matched) / len(required_skills)
            skills_score = max(0, min(100, int(round(skills_ratio * 100))))
        else:
            # When JD specifies no extractable skills, skills criterion is not evaluable
            skills_score = None

        # 4. Evaluate experience criterion
        candidate_exp: Optional[int] = parsed_cv.experience_years  # None means unknown/unspecified
        required_exp: Optional[int] = parsed_jd.required_experience_years
        experience_score: Optional[int] = None

        experience_required = bool(required_exp is not None and required_exp > 0)
        skills_required = bool(required_skills)

        credit_years = None
        experience_basis = "not_required"
        if experience_required:
            if skills_required:
                credit_years, experience_basis = experience_credit(
                    request.cv_text, candidate_exp, required_matched, parsed_cv.work_experience
                )
            else:
                credit_years = candidate_exp
                experience_basis = "reported_duration" if candidate_exp is not None else "unknown"
            if credit_years is not None:
                exp_ratio = min(1.0, credit_years / float(required_exp))
                experience_score = max(0, min(100, int(round(exp_ratio * 100))))

        # 5. Compute overall score
        # Job criteria weights: skills = 60%, experience = 40%
        experience_gated = bool(skills_required and experience_required and (
            not required_matched or experience_basis == "unverified_scope"
            or (candidate_exp is not None and credit_years is not None and credit_years < candidate_exp)
        ))
        if skills_required and experience_required:
            verified_skills_points = RULE_SKILLS_WEIGHT * (skills_score or 0)
            verified_exp_points = RULE_EXPERIENCE_WEIGHT * (experience_score or 0)
            overall_score = int(round(verified_skills_points + verified_exp_points))
        elif skills_required and not experience_required:
            # Job only requires skills (experience not specified in JD)
            overall_score = skills_score if skills_score is not None else 0
        elif not skills_required and experience_required:
            # Job only requires experience (no technical skills in JD)
            overall_score = experience_score if experience_score is not None else 0
        else:
            # Neither criterion required or extractable from JD
            overall_score = 0

        overall_score = max(0, min(100, overall_score))

        # 6. Build consistent breakdown and explanation
        breakdown: Dict[str, Any] = {
            "algorithm_version": RULE_ALGORITHM_VERSION,
            "normalizer_version": NORMALIZER_VERSION,
            "experience_basis": experience_basis,
            "credited_experience_years": credit_years,
            "provider": "deterministic",
            "scoring_source": "deterministic_rule_engine",
            "fallback_used": False,
            "required_skills": required_skills,
            "required_skills_matched": required_matched,
            "missing_skills": missing_skills,
            "experience_gated": experience_gated,
        }
        if candidate_exp is not None:
            breakdown["candidate_experience_years"] = candidate_exp
        if required_exp is not None:
            breakdown["required_experience_years"] = required_exp

        # 7. Formulate accurate, non-misleading rationale
        if skills_required and experience_required:
            if experience_gated and candidate_exp is not None:
                rationale = (
                    f"Candidate matches {len(required_matched)} of {len(required_skills)} required skill(s). "
                    f"Credited {credit_years} of {candidate_exp} reported year(s) toward {required_exp} required "
                    "year(s); the remaining duration was not supported by relevant skill evidence."
                )
                if missing_skills:
                    rationale += f" Missing skills: {', '.join(missing_skills)}."
            elif experience_score is not None:
                # Both evaluated
                if missing_skills:
                    rationale = (
                        f"Candidate matches {len(required_matched)} of {len(required_skills)} required skill(s) "
                        f"with {credit_years} of {required_exp} required year(s) of experience. "
                        f"Missing skills: {', '.join(missing_skills)}."
                    )
                else:
                    rationale = (
                        f"Candidate matches all {len(required_skills)} required skill(s) "
                        f"with {credit_years} of {required_exp} required year(s) of experience."
                    )
            else:
                # Skills evaluated, experience required by JD but unspecified in CV
                verified_pts = int(round(RULE_SKILLS_WEIGHT * skills_score)) if skills_score is not None else 0
                if missing_skills:
                    rationale = (
                        f"Candidate matches {len(required_matched)} of {len(required_skills)} required skill(s) "
                        f"({verified_pts}% verified match). "
                        f"Required experience ({required_exp} year(s)) could not be verified from CV. "
                        f"Missing skills: {', '.join(missing_skills)}."
                    )
                else:
                    rationale = (
                        f"Candidate matches all {len(required_skills)} required skill(s) "
                        f"({verified_pts}% verified match). "
                        f"Required experience ({required_exp} year(s)) could not be verified from CV."
                    )
        elif skills_required and not experience_required:
            exp_note = (
                f"with {candidate_exp} reported year(s) of experience"
                if candidate_exp is not None
                else "experience duration unspecified in CV"
            )
            if missing_skills:
                rationale = (
                    f"Candidate matches {len(required_matched)} of {len(required_skills)} required skill(s) "
                    f"({exp_note}). Missing skills: {', '.join(missing_skills)}."
                )
            else:
                rationale = (
                    f"Candidate matches all {len(required_skills)} required skill(s) ({exp_note})."
                )
        elif not skills_required and experience_required:
            if candidate_exp is not None:
                if candidate_exp >= required_exp:
                    rationale = (
                        f"No specific technical skills required by job description. "
                        f"Candidate meets experience requirement with {candidate_exp} of {required_exp} year(s)."
                    )
                else:
                    rationale = (
                        f"No specific technical skills required by job description. "
                        f"Candidate has {candidate_exp} of {required_exp} required year(s) of experience."
                    )
            else:
                rationale = (
                    f"No specific technical skills required by job description. "
                    f"Required experience ({required_exp} year(s)) could not be verified from CV."
                )
        else:
            if candidate_exp is not None:
                rationale = (
                    f"No evaluable skill or experience requirements identified in job description. "
                    f"Candidate has {candidate_exp} year(s) of experience."
                )
            else:
                rationale = (
                    "No evaluable skill or experience requirements identified in job description."
                )

        return MatchScoreResponse(
            overall_score=overall_score,
            skills_score=skills_score,
            experience_score=experience_score,
            breakdown=breakdown,
            rationale=rationale,
        )


class OpenAIProvider(AIProvider):
    """OpenAI embeddings with policy-controlled fallback; scoring remains local."""

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        embedding_model: str = "text-embedding-3-small",
        dimension: int = DEFAULT_EMBEDDING_DIMENSION,
        timeout: float = 10.0,
        allow_fallback: bool = True,
        base_url: str = DEFAULT_OPENAI_BASE_URL,
    ):
        self.api_key = api_key.strip() if api_key else ""
        self.model = model
        self.embedding_model = embedding_model
        self.fallback = DeterministicTestProvider(dimension=dimension)
        self.dimension = dimension
        self.timeout = timeout
        self.allow_fallback = allow_fallback
        self.base_url, self.embeddings_url = _normalize_embeddings_url(base_url)

    def _parse_embeddings_batch(self, result: Any, expected_count: int) -> EmbeddingsResponse:
        if not isinstance(result, dict) or not _is_openai_model_id(result.get("model")):
            raise ValueError("Invalid upstream embedding model identity.")
        if result["model"] != self.embedding_model:
            raise ValueError("Upstream embedding model differs from configuration.")
        items = result.get("data")
        if not isinstance(items, list) or len(items) != expected_count:
            raise ValueError("Invalid upstream embedding batch size.")

        # Response order is not the input order; the provider's index binds each vector
        # to its input. Exact cardinality plus unique in-range indices covers all inputs.
        by_index: Dict[int, List[float]] = {}
        for item in items:
            if not isinstance(item, dict):
                raise ValueError("Invalid upstream embedding item.")
            index, vector = item.get("index"), item.get("embedding")
            if type(index) is not int or not 0 <= index < expected_count or index in by_index:
                raise ValueError("Invalid upstream embedding index.")
            if not isinstance(vector, list) or len(vector) != self.dimension:
                raise ValueError("Invalid upstream embedding dimension.")
            if any(
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not -_MAX_VECTOR_COMPONENT <= value <= _MAX_VECTOR_COMPONENT
                for value in vector
            ):
                raise ValueError("Invalid upstream embedding values.")
            by_index[index] = cast(List[float], vector)

        return self._external_embeddings_response(
            [by_index[index] for index in range(expected_count)], result["model"]
        )

    def generate_embeddings_with_provenance(self, texts: List[str]) -> EmbeddingsResponse:
        if texts is None:
            raise ValueError("texts must not be None")
        if not self.api_key:
            # Preserve the legacy model ID for the offline/no-key case, but label the fallback.
            return self._fallback_embeddings_response(texts, missing_key=True)
        if not _is_openai_model_id(self.embedding_model):
            raise EmbeddingUnavailableError(
                "Invalid configured OpenAI embedding model.",
                code="EMBEDDING_CONFIG_INVALID",
                retryable=False,
            )
        if not texts:
            # The HTTP API rejects empty batches. Retain the zero-network library behavior.
            return self._external_embeddings_response([], self.embedding_model)

        invalid_upstream = False
        try:
            resp = httpx.post(
                self.embeddings_url,
                json={
                    "input": texts,
                    "model": self.embedding_model,
                    "dimensions": self.dimension,
                },
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                timeout=self.timeout,
            )
            if resp.status_code == 200:
                return self._parse_embeddings_batch(resp.json(), len(texts))
            logger.warning("OpenAI embeddings HTTP status=%d.", resp.status_code)
        except (ValueError, OverflowError) as e:
            # Invalid JSON, wrong dimension, wrong model, bad index, or non-finite value.
            invalid_upstream = True
            logger.warning("OpenAI embeddings call failed (%s).", type(e).__name__)
        except (httpx.HTTPError, OSError) as e:
            # Never log the response body, request data, or key; log the exception class only.
            logger.warning("OpenAI embeddings call failed (%s).", type(e).__name__)

        return self._fallback_embeddings_response(texts, invalid_upstream=invalid_upstream)

    def _fallback_embeddings_response(
        self, texts: List[str], *, missing_key: bool = False, invalid_upstream: bool = False,
    ) -> EmbeddingsResponse:
        if not self.allow_fallback:
            if missing_key:
                raise EmbeddingUnavailableError(
                    "OpenAI embedding credentials are missing and fallback is disabled.",
                    code="EMBEDDING_CREDENTIALS_MISSING",
                    retryable=False,
                )
            if invalid_upstream:
                raise EmbeddingUnavailableError(
                    "Upstream OpenAI embeddings unavailable and fallback is disabled to prevent vector-space mixing.",
                    code="EMBEDDING_UPSTREAM_INVALID",
                    retryable=True,
                )
            raise EmbeddingUnavailableError(
                "Upstream OpenAI embeddings unavailable and fallback is disabled to prevent vector-space mixing.",
                code="EMBEDDING_UNAVAILABLE",
                retryable=True,
            )

        response = self.fallback.generate_embeddings_with_provenance(texts)
        model = response.model if missing_key else f"{response.model}-fallback"
        logger.warning("Falling back to deterministic SHA-256 embeddings (%s).", model)
        return response.model_copy(update={"model": model, "fallback_used": True})

    def _external_embeddings_response(self, vectors: List[List[float]], model: str) -> EmbeddingsResponse:
        return EmbeddingsResponse(embeddings=vectors, dimension=self.dimension, model=model,
                                  source="external_model", provider="openai", fallback_used=False,
                                  vector_space=f"openai:{model}:{self.dimension}")

    def extract_entities(self, raw_text: str) -> Dict[str, Any]:
        return self.fallback.extract_entities(raw_text)

    def calculate_match(self, request: MatchScoreRequest) -> MatchScoreResponse:
        result = self.fallback.calculate_match(request)
        fallback_reason = (
            "missing_api_key_using_frozen_rule_engine"
            if not self.api_key
            else "external_llm_scoring_not_enabled_using_frozen_rule_engine"
        )
        logger.warning(
            "OpenAIProvider calculate_match falling back to frozen deterministic rule engine (%s).",
            fallback_reason,
        )
        breakdown = dict(result.breakdown or {})
        breakdown["provider"] = "openai"
        breakdown["scoring_source"] = "deterministic_rule_fallback"
        breakdown["fallback_used"] = True
        breakdown["fallback_reason"] = fallback_reason
        return MatchScoreResponse(
            overall_score=result.overall_score,
            skills_score=result.skills_score,
            experience_score=result.experience_score,
            breakdown=breakdown,
            rationale=result.rationale,
        )


def get_ai_provider() -> AIProvider:
    """Factory function returning the configured AI Provider."""
    settings = get_settings()
    if settings.AI_EMBEDDING_DIMENSION != DEFAULT_EMBEDDING_DIMENSION:
        raise ProviderConfigurationError(
            f"Unsupported AI_EMBEDDING_DIMENSION={settings.AI_EMBEDDING_DIMENSION}; "
            f"backend and pgvector schema require {DEFAULT_EMBEDDING_DIMENSION}."
        )
    provider_name = settings.AI_PROVIDER.lower().strip()
    if provider_name == "ollama":
        from app.services.ollama_provider import OllamaProvider
        return OllamaProvider(settings)
    if provider_name == "openai":
        return OpenAIProvider(
            api_key=settings.AI_API_KEY,
            model=settings.AI_MODEL,
            embedding_model=settings.AI_EMBEDDING_MODEL,
            dimension=settings.AI_EMBEDDING_DIMENSION,
            timeout=settings.AI_TIMEOUT_SECONDS,
            allow_fallback=settings.AI_EMBEDDING_FALLBACK_ENABLED,
            base_url=settings.AI_BASE_URL,
        )
    if provider_name == "deterministic":
        return DeterministicTestProvider(dimension=settings.AI_EMBEDDING_DIMENSION)
    raise ProviderConfigurationError("Unsupported AI provider configuration.")
