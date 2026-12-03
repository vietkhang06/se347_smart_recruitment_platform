import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("../services/dataMode", () => ({ IS_API: true }));
vi.mock("../services/api/apiApplicationService", () => ({ apiApplicationService: { getMatchingResult: vi.fn(), triggerMatchingEvaluation: vi.fn() } }));
import MatchingResultPanel from "../components/matching/MatchingResultPanel";
import { apiApplicationService as api } from "../services/api/apiApplicationService";
import completed from "../fixtures/matching-result.fixture.json";
import pending from "../fixtures/matching-result-pending.fixture.json";
const id = pending.applicationId;
beforeEach(() => { api.getMatchingResult.mockReset(); api.triggerMatchingEvaluation.mockReset(); });
afterEach(cleanup);
it.each(["PENDING", "PROCESSING", "FAILED"])("renders %s without invented scores", async status => {
  api.getMatchingResult.mockResolvedValue({ ...pending, status, retryable: status === "PENDING" });
  render(<MatchingResultPanel applicationId={id} />);
  await screen.findByText(/Điểm tổng: —/);
  if (status !== "PENDING") expect(screen.queryByRole("button", { name: "Chạy đối sánh" })).toBeNull();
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
  api.getMatchingResult.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; })).mockResolvedValueOnce(pending);
  const view = render(<MatchingResultPanel applicationId="old-id" />);
  view.rerender(<MatchingResultPanel applicationId={id} />);
  await screen.findByRole("button", { name: "Chạy đối sánh" });
  resolveOld(completed);
  await waitFor(() => expect(screen.queryByText(`${completed.overallScore}/100`)).toBeNull());
});
it("respects retryAfter backoff", async () => {
  api.getMatchingResult.mockResolvedValue({ ...pending, retryAfter: new Date(Date.now() + 60000).toISOString() });
  render(<MatchingResultPanel applicationId={id} />);
  const button = await screen.findByRole("button", { name: /Thử lại sau/ });
  expect(button.disabled).toBe(true);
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
  await screen.findByText("Dự phòng: Thuật toán rule-based (không có vector)");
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
