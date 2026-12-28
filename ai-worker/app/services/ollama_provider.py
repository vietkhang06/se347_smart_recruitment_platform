"""Local Ollama inference. Never substitute synthetic vectors on failure."""
import json
import logging
import math
import httpx
from app.schemas.ai import EmbeddingsResponse
from app.services.providers import DeterministicTestProvider, EmbeddingUnavailableError

log = logging.getLogger("uvicorn.error")


class OllamaProvider(DeterministicTestProvider):
    def __init__(self, settings):
        super().__init__(settings.AI_EMBEDDING_DIMENSION)
        self.model = settings.AI_MODEL
        self.embedding_model = settings.AI_EMBEDDING_MODEL

    def _post(self, endpoint, payload):
        response = httpx.post("http://host.docker.internal:11434/api/" + endpoint,
                              json=payload, timeout=110, trust_env=False)
        response.raise_for_status()
        data = response.json()
        if data.get("model") != payload["model"]:
            raise ValueError("Unexpected model")
        log.info("Ollama %s model=%s input_tokens=%s output_tokens=%s duration_ns=%s",
                 endpoint, data["model"], data.get("prompt_eval_count"),
                 data.get("eval_count"), data.get("total_duration"))
        return data

    def generate_embeddings_with_provenance(self, texts):
        try:
            data = self._post("embed", {"model": self.embedding_model, "input": texts,
                                        "truncate": False, "keep_alive": "15m"})
            rows = data["embeddings"]
            if len(rows) != len(texts) or any(
                    len(v) != 1024 or not all(map(math.isfinite, v)) or not any(v)
                    for v in rows) or self.dimension < 1024:
                raise ValueError("Invalid BGE-M3 vectors")
            # Appending zeros preserves norms and dot products in pgvector(1536).
            return EmbeddingsResponse(
                embeddings=[v + [0.0] * (self.dimension - 1024) for v in rows],
                dimension=self.dimension, model=self.embedding_model, source="external_model",
                provider="ollama", fallback_used=False,
                vector_space=f"ollama:{self.embedding_model}:{self.dimension}")
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            raise EmbeddingUnavailableError("BGE-M3 unavailable") from exc

    def calculate_match(self, request):
        score = super().calculate_match(request)
        facts = score.breakdown
        evidence = {k: facts.get(k) for k in (
            "required_skills_matched", "missing_skills", "credited_experience_years",
            "required_experience_years")}
        data = self._post("chat", {
            "model": self.model, "stream": False, "think": False, "keep_alive": "15m",
            "options": {"temperature": 0, "num_predict": 220},
            "messages": [
                {"role": "system", "content": "Viết đúng hai câu ngắn bằng tiếng Việt giải thích mức phù hợp CV với JD. Chỉ dựa trên dữ liệu JSON. Nêu kỹ năng đạt, kỹ năng thiếu nếu có và số năm được ghi nhận so với yêu cầu. Không suy đoán, không đưa quyết định tuyển dụng. Không dùng Markdown."},
                {"role": "user", "content": json.dumps(evidence, ensure_ascii=False)}]})
        rationale = data["message"]["content"].strip()
        if not rationale or data.get("done_reason") != "stop":
            raise ValueError("Incomplete Ollama explanation")
        facts.update(provider="ollama", scoring_source="deterministic_rule_engine",
                     explanation_model=self.model, explanation_tokens=data["eval_count"])
        score.rationale = f"{self.model} · {rationale}"
        return score
