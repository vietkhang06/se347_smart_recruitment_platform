/**
 * Derive honest, user-visible provenance metadata from a matching breakdown
 * or ranking item without masking deterministic/synthetic fallbacks as live LLM/semantic calls.
 */
export function getMatchingProvenance(source = {}) {
  if (!source || typeof source !== "object") source = {};

  const scoringMode = source.scoring_mode ?? source.scoringMode ?? null;
  const provider = source.provider ?? null;
  const fallbackUsed = source.fallback_used ?? source.fallbackUsed ?? null;
  const semanticSource = source.semantic_source ?? source.semanticSource ?? null;
  const scoringSource = source.scoring_source ?? source.scoringSource ?? null;
  const embeddingSource = source.embedding_source ?? source.embeddingSource ?? null;
  const embeddingModel = source.embedding_model ?? source.embeddingModel ?? null;
  const embeddingFallbackUsed = source.embedding_fallback_used ?? source.embeddingFallbackUsed ?? null;
  const algorithmVersion = source.algorithm_version ?? source.algorithmVersion ?? null;

  const isExternal = semanticSource === "external_embedding_provider" ||
    ["external_embedding_provider", "external_model", "openai"].includes(embeddingSource);
  const isJavaStub = semanticSource === "java_stub_synthetic" || embeddingSource === "java_stub";
  const isSyntheticSemantic = !isExternal && (
    semanticSource === "deterministic_sha256_synthetic" ||
    embeddingSource === "deterministic_sha256_synthetic" ||
    embeddingSource === "deterministic_sha256" || embeddingSource === "deterministic" ||
    (typeof embeddingModel === "string" && embeddingModel.startsWith("deterministic-sha256-")));

  const embeddingState = isSyntheticSemantic || isJavaStub || embeddingFallbackUsed === true ? "FALLBACK" : (isExternal ? "EXTERNAL" : "UNKNOWN");
  const isFallback = embeddingState === "FALLBACK";
  const hybrid = scoringMode === "hybrid";
  const sourceLabel = isJavaStub ? "Nguồn embedding: Vector Java stub giả lập" : isSyntheticSemantic
    ? (hybrid ? "Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)" : "Nguồn embedding: Vector SHA-256 giả lập")
    : isFallback
      ? (hybrid ? "Dự phòng: Hybrid (Rule + Embedding dự phòng)" : "Nguồn embedding: Dự phòng")
      : isExternal
        ? (hybrid ? "Nguồn: Hybrid (Rule + Semantic)" : "Nguồn embedding: External")
        : (scoringMode || semanticSource || embeddingSource ? "Nguồn embedding: Không xác định" : null);
  const scoringFallback = scoringMode === "rule_based_fallback" || fallbackUsed === true;
  const scoringLabel = scoringFallback ? "Chấm điểm: Rule-based dự phòng" : (scoringSource ? `Chấm điểm: ${scoringSource}` : null);

  return { embeddingState, isFallback, sourceLabel, provider, algorithmVersion,
    fallbackUsed, embeddingFallbackUsed, scoringFallback, scoringLabel,
    scoringBadgeVariant: scoringFallback ? "warning" : "info",
    badgeVariant: isFallback ? "warning" : (isExternal ? "info" : "secondary") };
}
