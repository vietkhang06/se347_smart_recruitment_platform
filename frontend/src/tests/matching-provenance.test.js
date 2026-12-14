import { expect, it } from "vitest";
import { getMatchingProvenance } from "../utils/matchingProvenance";
import { toRankingViewModel } from "../mappers/rankingMapper";
import { validateMatchingResult } from "../services/contracts/matchingResult.contract";
import completed from "../fixtures/matching-result.fixture.json";

it("labels Java stub vectors as synthetic but never as the Python SHA-256 space", () => {
  expect(getMatchingProvenance({ scoring_mode: "hybrid", embedding_source: "java_stub",
    semantic_source: "java_stub_synthetic", embedding_fallback_used: false })).toMatchObject({
    embeddingState: "FALLBACK", badgeVariant: "warning", embeddingFallbackUsed: false,
    sourceLabel: "Nguồn embedding: Vector Java stub giả lập"
  });
});

it("does not reinterpret a confirmed external model name as a synthetic generator", () => {
  expect(getMatchingProvenance({ scoring_mode: "hybrid", embedding_source: "external_model",
    embedding_model: "deterministic-sha256-1536d-v1", embedding_fallback_used: false })).toMatchObject({
    embeddingState: "EXTERNAL", isFallback: false, badgeVariant: "info"
  });
});

it.each([
  ["external_model", "EXTERNAL", "info"], ["openai", "EXTERNAL", "info"],
  ["deterministic_sha256", "FALLBACK", "warning"], ["deterministic", "FALLBACK", "warning"]
])("recognizes raw worker embedding source %s independently of scoring", (embeddingSource, embeddingState, badgeVariant) => {
  const item = toRankingViewModel({ scoringMode: "rule_based_fallback", semanticSource: "unknown", provider: "openai",
    fallbackUsed: false, embeddingSource, embeddingFallbackUsed: false });
  expect(getMatchingProvenance(item)).toMatchObject({ embeddingState, badgeVariant, scoringFallback: true,
    fallbackUsed: false, embeddingFallbackUsed: false });
});

it("separates legacy unknown embeddings from rule scoring fallback", () => {
  expect(getMatchingProvenance({ scoring_mode: "rule_based_fallback", semantic_source: "unknown", provider: "openai", fallback_used: false, embedding_fallback_used: null })).toMatchObject({
    embeddingState: "UNKNOWN", isFallback: false, badgeVariant: "secondary", sourceLabel: "Nguồn embedding: Không xác định",
    scoringFallback: true, scoringLabel: "Chấm điểm: Rule-based dự phòng", fallbackUsed: false, embeddingFallbackUsed: null
  });
});

it.each([{}, { semantic_source: null }, { semanticSource: null }, { semantic_source: "unknown" }, { semanticSource: "unrecognized" }])("keeps unconfirmed hybrid embeddings neutral: %j", metadata => {
  expect(getMatchingProvenance({ scoring_mode: "hybrid", ...metadata })).toMatchObject({
    embeddingState: "UNKNOWN", isFallback: false, badgeVariant: "secondary", sourceLabel: "Nguồn embedding: Không xác định"
  });
});

it("warns on confirmed embedding fallback without inventing a SHA-256 model", () => {
  expect(getMatchingProvenance({ scoringMode: "hybrid", embeddingFallbackUsed: true })).toMatchObject({
    isFallback: true, badgeVariant: "warning", sourceLabel: "Dự phòng: Hybrid (Rule + Embedding dự phòng)"
  });
});

it.each([
  { semantic_source: "external_embedding_provider" },
  { embedding_source: "external_embedding_provider", embedding_fallback_used: false },
  { embeddingSource: "external_embedding_provider", embeddingFallbackUsed: false }
])("does not confuse scoring fallback with confirmed external embeddings: %j", metadata => {
  const source = { scoring_mode: "hybrid", provider: "deterministic", fallback_used: true, ...metadata };
  const result = validateMatchingResult({ ...completed, breakdown: source }, completed.applicationId);
  expect(getMatchingProvenance(result.breakdown)).toMatchObject({
    isFallback: false, badgeVariant: "info", sourceLabel: "Nguồn: Hybrid (Rule + Semantic)"
  });
});

it.each([
  { semanticSource: "deterministic_sha256_synthetic" },
  { embeddingSource: "deterministic_sha256_synthetic" },
  { embeddingModel: "deterministic-sha256-v1" }
])("retains synthetic warnings after ranking normalization: %j", metadata => {
  const item = toRankingViewModel({ scoringMode: "hybrid", fallbackUsed: false, embeddingFallbackUsed: false, ...metadata });
  expect(getMatchingProvenance(item)).toMatchObject({
    isFallback: true, badgeVariant: "warning", sourceLabel: "Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)"
  });
});

it("keeps normalized external embeddings confirmed even when scoring falls back", () => {
  const item = toRankingViewModel({ scoringMode: "hybrid", provider: "deterministic", fallbackUsed: true,
    embeddingSource: "external_embedding_provider", embeddingFallbackUsed: false });
  expect(getMatchingProvenance(item)).toMatchObject({ isFallback: false, badgeVariant: "info" });
});

it("does not infer scoring fallback from a deterministic scoring provider alone", () => {
  expect(getMatchingProvenance({ scoringMode: "hybrid", provider: "deterministic",
    fallbackUsed: false, embeddingSource: "external_embedding_provider", embeddingFallbackUsed: false }))
    .toMatchObject({ scoringFallback: false, scoringLabel: null, isFallback: false });
});

it("handles legacy breakdown with only scoring_source while keeping embeddingState UNKNOWN", () => {
  expect(getMatchingProvenance({ scoring_source: "hybrid_v1" })).toMatchObject({
    embeddingState: "UNKNOWN",
    sourceLabel: null,
    scoringFallback: false,
    scoringLabel: "Chấm điểm: hybrid_v1"
  });
});
