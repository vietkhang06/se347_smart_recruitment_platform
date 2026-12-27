import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("../services/dataMode", () => ({ IS_API: true }));
vi.mock("../services/api/apiApplicationService", () => ({ apiApplicationService: { getMatchingResult: vi.fn(), triggerMatchingEvaluation: vi.fn() } }));
import MatchingResultPanel from "../components/matching/MatchingResultPanel";
import { apiApplicationService as api } from "../services/api/apiApplicationService";
import completed from "../fixtures/matching-result.fixture.json";
import pending from "../fixtures/matching-result-pending.fixture.json";
const id = pending.applicationId;
beforeEach(() => { api.getMatchingResult.mockReset(); api.triggerMatchingEvaluation.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
it.each(["NOT_STARTED", "PENDING", "PROCESSING", "FAILED"])("renders %s without invented scores", async status => {
  api.getMatchingResult.mockResolvedValue({ ...pending, status, retryable: ["NOT_STARTED", "PENDING"].includes(status) });
  render(<MatchingResultPanel applicationId={id} />);
  await screen.findByText(/Điểm tổng: —/);
  if (["PROCESSING", "FAILED"].includes(status)) expect(screen.queryByRole("button", { name: "Chạy đối sánh" })).toBeNull();
});
it("runs POST then displays all real response fields", async () => {
  api.getMatchingResult.mockResolvedValue(pending);
  api.triggerMatchingEvaluation.mockResolvedValue(completed);
  const onCompleted = vi.fn();
  render(<MatchingResultPanel applicationId={id} onCompleted={onCompleted} />);
  fireEvent.click(await screen.findByRole("button", { name: "Chạy đối sánh" }));
  await screen.findByText(`${completed.overallScore}/100`);
  expect(screen.getByText(completed.explanation)).toBeTruthy();
  expect(onCompleted).toHaveBeenCalledWith(completed);
});
it("shows HTTP error and reloads instead of a fixture score", async () => {
  api.getMatchingResult.mockRejectedValueOnce(new Error("Không kết nối được máy chủ")).mockResolvedValue(pending);
  render(<MatchingResultPanel applicationId={id} />);
  await screen.findByRole("alert");
  expect(screen.queryByText(`${completed.overallScore}/100`)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tải lại trạng thái" }));
  await screen.findByRole("button", { name: "Chạy đối sánh" });
});
it("blocks another POST until status is reloaded after an uncertain POST", async () => {
  api.getMatchingResult.mockResolvedValue(pending);
  api.triggerMatchingEvaluation.mockRejectedValue(new Error("Worker unavailable"));
  render(<MatchingResultPanel applicationId={id} />);
  fireEvent.click(await screen.findByRole("button", { name: "Chạy đối sánh" }));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "Chạy đối sánh" })).toBeNull();
  expect(api.triggerMatchingEvaluation).toHaveBeenCalledTimes(1);
});
it("does not apply a late response to the next application", async () => {
  let resolveOld;
  let oldSignal;
  api.getMatchingResult.mockImplementationOnce((_applicationId, { signal } = {}) => {
    oldSignal = signal;
    return new Promise(resolve => { resolveOld = resolve; });
  }).mockResolvedValueOnce(pending);
  const view = render(<MatchingResultPanel applicationId="old-id" />);
  await waitFor(() => expect(oldSignal).toBeInstanceOf(AbortSignal));
  view.rerender(<MatchingResultPanel applicationId={id} />);
  await screen.findByRole("button", { name: "Chạy đối sánh" });
  expect(oldSignal.aborted).toBe(true);
  resolveOld(completed);
  await waitFor(() => expect(screen.queryByText(`${completed.overallScore}/100`)).toBeNull());
});
it("respects retryAfter backoff", async () => {
  api.getMatchingResult.mockResolvedValue({ ...pending, retryAfter: new Date(Date.now() + 60000).toISOString() });
  render(<MatchingResultPanel applicationId={id} />);
  const button = await screen.findByRole("button", { name: /Thử lại sau/ });
  expect(button.disabled).toBe(true);
});


it("follows the background queue from PENDING through PROCESSING to COMPLETED without posting", async () => {
  vi.useFakeTimers();
  api.getMatchingResult
    .mockResolvedValueOnce(pending)
    .mockResolvedValueOnce({ ...pending, status: "PROCESSING", retryable: false })
    .mockResolvedValueOnce(completed);

  render(<MatchingResultPanel applicationId={id} />);
  await act(async () => {});
  expect(screen.getByText("Đang chờ xử lý")).toBeTruthy();

  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(screen.getByText("Đang xử lý")).toBeTruthy();
  expect(screen.queryByText(`${completed.overallScore}/100`)).toBeNull();

  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(screen.getByText(`${completed.overallScore}/100`)).toBeTruthy();
  expect(screen.getByText(completed.explanation)).toBeTruthy();
  expect(screen.getByRole("progressbar", { name: "Kỹ năng" }).getAttribute("aria-valuenow")).toBe("82");
  expect(screen.getByText("Java")).toBeTruthy();
  expect(screen.getByText("Kubernetes")).toBeTruthy();

  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(api.getMatchingResult).toHaveBeenCalledTimes(3);
  expect(api.triggerMatchingEvaluation).not.toHaveBeenCalled();
});

it("polls at 3-second intervals and aborts the active request when the modal closes", async () => {
  vi.useFakeTimers();
  let pollSignal;
  api.getMatchingResult
    .mockResolvedValueOnce({ ...pending, status: "PROCESSING", retryable: false })
    .mockImplementationOnce((_applicationId, { signal } = {}) => {
      pollSignal = signal;
      return new Promise(() => {});
    });

  const view = render(<MatchingResultPanel applicationId={id} />);
  await act(async () => {});
  expect(api.getMatchingResult).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(2999); });
  expect(api.getMatchingResult).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(api.getMatchingResult).toHaveBeenCalledTimes(2);
  expect(pollSignal.aborted).toBe(false);

  view.rerender(<MatchingResultPanel applicationId={id} active={false} />);
  expect(pollSignal.aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(api.getMatchingResult).toHaveBeenCalledTimes(2);
});

it("hides old matching details when a reload denies access", async () => {
  api.getMatchingResult
    .mockResolvedValueOnce(completed)
    .mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }));

  render(<MatchingResultPanel applicationId={id} />);
  await screen.findByText(completed.explanation);
  fireEvent.click(screen.getByRole("button", { name: "Tải lại trạng thái" }));

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Bạn không có quyền xem");
  expect(screen.queryByText(completed.explanation)).toBeNull();
  expect(screen.queryByText(`${completed.overallScore}/100`)).toBeNull();
  expect(screen.queryByRole("button", { name: "Chạy đối sánh" })).toBeNull();
});

it("preserves an API score of zero and leaves an absent criterion unreported", async () => {
  api.getMatchingResult.mockResolvedValue({
    ...completed,
    overallScore: 0, skillsScore: 0, experienceScore: null, criteriaScores: {}
  });

  render(<MatchingResultPanel applicationId={id} />);
  const skillBar = await screen.findByRole("progressbar", { name: "Kỹ năng" });
  expect(skillBar.getAttribute("aria-valuenow")).toBe("0");
  expect(screen.getAllByText("0/100")).toHaveLength(2);
  expect(screen.queryByRole("progressbar", { name: "Kinh nghiệm" })).toBeNull();
});

it("resets polling budget after a valid POST returns PENDING", async () => {
  vi.useFakeTimers();
  api.getMatchingResult.mockImplementation(() => Promise.resolve({ ...pending, status: "PENDING", retryable: true }));
  api.triggerMatchingEvaluation.mockImplementation(() => Promise.resolve({ ...pending, status: "PENDING", retryable: true }));

  render(<MatchingResultPanel applicationId={id} />);
  await act(async () => {});

  for (let i = 0; i < 40; i += 1) {
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  }
  expect(api.getMatchingResult).toHaveBeenCalledTimes(41);
  expect(screen.getByText(/Đã dừng tự cập nhật/)).toBeTruthy();

  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(api.getMatchingResult).toHaveBeenCalledTimes(41);

  api.getMatchingResult.mockResolvedValueOnce(completed);
  fireEvent.click(screen.getByRole("button", { name: "Chạy đối sánh" }));
  await act(async () => {});

  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(api.getMatchingResult).toHaveBeenCalledTimes(42);
  expect(screen.getByText(`${completed.overallScore}/100`)).toBeTruthy();
});

it("renders human-readable breakdown metrics when provided and keeps FAILED reason accurate", async () => {
  api.getMatchingResult.mockResolvedValueOnce({
    ...completed,
    breakdown: {
      ...completed.breakdown,
      rule_score: 75,
      semantic_score: 88,
      required_experience_years: 3,
      candidate_experience_years: 4,
      shortlist_threshold: 70
    }
  });
  const view = render(<MatchingResultPanel applicationId={id} />);
  const summary = await screen.findByTestId("matching-breakdown-summary");
  expect(summary.textContent).toContain("75%");
  expect(summary.textContent).toContain("88%");
  expect(summary.textContent).toContain("4 năm");
  expect(summary.textContent).toContain("70/100");

  api.getMatchingResult.mockResolvedValueOnce({
    ...pending,
    status: "FAILED",
    retryable: false,
    attemptCount: 1,
    maxAttempts: 3,
    message: "Matching Worker rejected the request."
  });
  view.rerender(<MatchingResultPanel applicationId="22222222-2222-4222-8222-222222222222" />);
  expect(await screen.findByText(/Quá trình đối sánh tạm thời thất bại.*Matching Worker rejected the request\./)).toBeTruthy();
});

it("renders numeric 0 breakdown metrics and ignores empty or non-numeric strings", async () => {
  api.getMatchingResult.mockResolvedValueOnce({
    ...completed,
    breakdown: {
      rule_score: 0,
      semantic_score: "",
      semantic_similarity: "N/A",
      candidate_experience_years: 0,
      shortlist_threshold: 70
    }
  });
  render(<MatchingResultPanel applicationId={id} />);
  expect(await screen.findByText("0%")).toBeTruthy();
  expect(screen.getByText("0 năm")).toBeTruthy();
  expect(screen.getByText("70/100")).toBeTruthy();
  expect(screen.queryByText("%")).toBeNull();
  expect(screen.queryByText("N/A%")).toBeNull();
});

it("renders scoring-only provenance label without provider, version, or embedding metadata", async () => {
  api.getMatchingResult.mockResolvedValueOnce({
    ...completed,
    breakdown: {
      scoring_source: "hybrid_v1"
    }
  });
  render(<MatchingResultPanel applicationId={id} />);
  const provenanceBlock = await screen.findByTestId("matching-provenance");
  expect(provenanceBlock.textContent).toContain("Chấm điểm: hybrid_v1");
  expect(provenanceBlock.textContent).not.toMatch(/External|Dự phòng|Provider:|SHA-256/i);
});

it.each(["hybrid", "rule_based_fallback"])("renders unknown embedding provenance with a neutral badge for %s", async scoringMode => {
  api.getMatchingResult.mockResolvedValue({ ...completed, breakdown: { scoring_mode: scoringMode, semantic_source: "unknown", provider: "deterministic", fallback_used: true } });
  render(<MatchingResultPanel applicationId={id} />);
  const badge = await screen.findByText("Nguồn embedding: Không xác định");
  expect(badge.classList.contains("bg-secondary")).toBe(true);
  expect(screen.queryByText(/Dự phòng:/)).toBeNull();
  expect(screen.getByText("Chấm điểm: Rule-based dự phòng").classList.contains("bg-warning")).toBe(true);
});

it("shows explicit fallback and hybrid provenance badges when reported in breakdown", async () => {
  api.getMatchingResult.mockResolvedValue({
    ...completed,
    breakdown: {
      ...completed.breakdown,
      scoring_mode: "rule_based_fallback",
      provider: "openai",
      fallback_used: true,
      algorithm_version: "baseline-rule-v1.0.0"
    }
  });
  const view = render(<MatchingResultPanel applicationId={id} />);
  await screen.findByText("Chấm điểm: Rule-based dự phòng");
  expect(screen.queryByText(/không có vector/)).toBeNull();
  expect(screen.getByText("Provider: openai")).toBeTruthy();
  expect(screen.getByText("baseline-rule-v1.0.0")).toBeTruthy();

  api.getMatchingResult.mockResolvedValue({
    ...completed,
    breakdown: {
      ...completed.breakdown,
      scoring_mode: "hybrid",
      provider: "deterministic",
      semantic_source: "deterministic_sha256_synthetic",
      fallback_used: false,
      algorithm_version: "baseline-rule-v1.0.0"
    }
  });
  view.rerender(<MatchingResultPanel applicationId="synthetic-id" />);
  await screen.findByText("Dự phòng: Hybrid (Rule + Vector SHA-256 giả lập)");
  expect(screen.queryByText("Nguồn: Hybrid (Rule + Semantic)")).toBeNull();
  expect(screen.getByText("Provider: deterministic")).toBeTruthy();

  api.getMatchingResult.mockResolvedValue({
    ...completed,
    breakdown: {
      ...completed.breakdown,
      scoring_mode: "hybrid",
      provider: "openai",
      semantic_source: "external_embedding_provider",
      fallback_used: false,
      algorithm_version: "baseline-rule-v1.0.0"
    }
  });
  view.rerender(<MatchingResultPanel applicationId="external-id" />);
  await screen.findByText("Nguồn: Hybrid (Rule + Semantic)");
  expect(screen.getByText("Provider: openai")).toBeTruthy();
});

it("labels synthetic vector metrics honestly and distinguishes unknown experience from zero", async () => {
  api.getMatchingResult.mockResolvedValueOnce({
    ...completed,
    experienceScore: null,
    criteriaScores: { skills: 100 },
    breakdown: {
      scoring_mode: "hybrid",
      provider: "deterministic",
      semantic_source: "deterministic_sha256_synthetic",
      fallback_used: false,
      rule_score: 60,
      semantic_score: 52,
      semantic_similarity: 52.3,
      required_experience_years: 4
    }
  });
  const view = render(<MatchingResultPanel applicationId="synthetic-metrics-id" />);
  const summary = await screen.findByTestId("matching-breakdown-summary");
  expect(summary.textContent).toContain("Điểm vector giả lập");
  expect(summary.textContent).toContain("Độ tương đồng vector giả lập");
  expect(summary.textContent).not.toContain("Điểm semantic");
  expect(summary.textContent).not.toContain("Độ tương đồng ngữ nghĩa");
  expect(summary.textContent).toContain("Chưa rõ");

  api.getMatchingResult.mockResolvedValueOnce({
    ...completed,
    breakdown: {
      scoring_mode: "hybrid",
      provider: "openai",
      semantic_source: "external_embedding_provider",
      embedding_source: "external_model",
      embedding_fallback_used: false,
      rule_score: 80,
      semantic_score: 90,
      semantic_similarity: 90.0,
      required_experience_years: 4,
      candidate_experience_years: 4
    }
  });
  view.rerender(<MatchingResultPanel applicationId="external-metrics-id" />);
  const extSummary = await screen.findByTestId("matching-breakdown-summary");
  expect(extSummary.textContent).toContain("Điểm semantic");
  expect(extSummary.textContent).toContain("Độ tương đồng ngữ nghĩa");
  expect(extSummary.textContent).not.toContain("giả lập");
});
