/**
 * Derive honest, user-visible provenance metadata from a matching breakdown
 * or ranking item without masking deterministic/synthetic fallbacks as live LLM/semantic calls.
 */
export function getMatchingProvenance(source = {}) {
  if (!source || typeof source !== "object") {
    return { isFallback: false, sourceLabel: null, provider: null, algorithmVersion: null };
  }

  const scoringMode = source.scoring_mode ?? source.scoringMode ?? null;
  const provider = source.provider ?? null;
  const fallbackUsed = source.fallback_used ?? source.fallbackUsed ?? null;
  const semanticSource = source.semantic_source ?? source.semanticSource ?? null;
  const scoringSource = source.scoring_source ?? source.scoringSource ?? null;
  const embeddingSource = source.embedding_source ?? source.embeddingSource ?? null;
  const embeddingModel = source.embedding_model ?? source.embeddingModel ?? null;
  const embeddingFallbackUsed = source.embedding_fallback_used ?? source.embeddingFallbackUsed ?? null;
  const algorithmVersion = source.algorithm_version ?? source.algorithmVersion ?? null;

  const isSyntheticSemantic =
    semanticSource === "deterministic_sha256_synthetic" ||
    embeddingSource === "deterministic_sha256_synthetic" ||
    (typeof embeddingModel === "string" && embeddingModel.startsWith("deterministic-sha256-"));

  let isFallback = false;
  let sourceLabel = null;

  if (scoringMode === "rule_based_fallback") {
    isFallback = true;
    sourceLabel = "Dự phòng: Thuật toán rule-based (không có vector)";
  } else if (scoringMode === "hybrid" && isSyntheticSemantic) {
    isFallback = true;
    sourceLabel = "Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)";
  } else if (scoringMode === "hybrid") {
    isFallback = embeddingFallbackUsed === true || semanticSource === "unknown" || !semanticSource;
    sourceLabel = semanticSource === "unknown" || !semanticSource
      ? "Nguồn embedding: Không xác định"
      : (isFallback ? "Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)" : "Nguồn: Hybrid (Rule + Semantic)");
  } else if (fallbackUsed === true) {
    isFallback = true;
    sourceLabel = "Dự phòng: Thuật toán rule-based";
  } else if (provider === "deterministic") {
    isFallback = true;
    sourceLabel = "Dự phòng: Deterministic Rule Engine (không dùng LLM ngoài)";
  } else if (scoringSource || provider) {
    isFallback = false;
    sourceLabel = `Nguồn: ${scoringSource || provider}`;
  }

  return { isFallback, sourceLabel, provider, algorithmVersion };
}
