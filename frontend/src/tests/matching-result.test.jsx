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
