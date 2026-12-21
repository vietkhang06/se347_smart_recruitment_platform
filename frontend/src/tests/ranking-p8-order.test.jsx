import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { toRankingListViewModel } from "../mappers/rankingMapper";
import { applicationService } from "../services";
import RankingView from "../pages/employer/views/RankingView";

vi.mock("../context/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const jobs = [
  { id: "JOB-1", title: "Senior Frontend Engineer", department: "Engineering" },
  { id: "JOB-2", title: "Product Manager", department: "Product" }
];

describe("P8-06 Backend ranking order and application identity", () => {
  beforeEach(() => vi.restoreAllMocks());

  const response = [
    { ranking: 1, applicationId: "APP-B", candidateId: "CAND-SHARED", candidateName: "Ứng viên B", rankingScore: 91, overallScore: 84, rationale: "B" },
    { ranking: 2, applicationId: "APP-A", candidateId: "CAND-SHARED", candidateName: "Ứng viên A", rankingScore: 91, overallScore: 91, rationale: "A" },
    { ranking: 3, applicationId: "APP-C", candidateId: "CAND-C", candidateName: "Chưa chấm", rankingScore: null, overallScore: null, rationale: "Chưa có điểm" }
  ];

  it("preserves the response order, tied scores, unscored state, and separate application IDs", () => {
    const items = toRankingListViewModel(response);
    expect(items.map(item => item.applicationId)).toEqual(["APP-B", "APP-A", "APP-C"]);
    expect(items.map(item => item.ranking)).toEqual([1, 2, 3]);
    expect(items.map(item => item.rankingScore)).toEqual([91, 91, null]);
    expect(items.map(item => item.overallScore)).toEqual([84, 91, null]);
  });

  it("renders returned order and passes each application identity to profile actions", async () => {
    vi.spyOn(applicationService, "getJobRanking").mockResolvedValue(toRankingListViewModel(response));
    const open = vi.fn();
    render(<RankingView jobs={jobs} onOpenCandidate={open} />);

    await screen.findAllByText("Ứng viên B");
    const actions = screen.getAllByRole("button", { name: "Hồ sơ" });
    expect(actions).toHaveLength(3);
    actions.forEach(button => fireEvent.click(button));
    expect(open.mock.calls.map(([item]) => item.applicationId)).toEqual(["APP-B", "APP-A", "APP-C"]);
    expect(open.mock.calls.map(([item]) => item.matchScore)).toEqual([84, 91, null]);
  });
});
