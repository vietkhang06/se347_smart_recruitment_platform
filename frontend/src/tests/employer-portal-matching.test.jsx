import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const mockCompany = { id: "comp-1", name: "Matcha Corp", shortName: "MC" };
const mockJobs = [{ id: "job-1", title: "Java Dev", status: "Đang tuyển" }];
const baseCandidate = {
  id: "app-1",
  applicationId: "app-1",
  jobId: "job-1",
  candidateId: "cand-1",
  name: "Nguyễn Văn A",
  stage: "Mới",
  cvVersionId: "cv-1",
  match: 80,
  matchScore: 80,
  skillsScore: 85,
  experienceScore: 75,
  matchRationale: "Strong Java",
  evaluatedAt: "2026-12-08T01:00:00Z"
};

let getApplicationsMock;
let updateStageMock;
let rankingTriggers = [];

vi.mock("../services/dataMode", () => ({ IS_API: true }));
vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: { id: "emp-1", companyId: "comp-1", role: "employer" } })
}));
vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() })
}));
vi.mock("../services", () => ({
  companyService: { getCompany: vi.fn(async () => mockCompany) },
  jobService: { getEmployerJobs: vi.fn(async () => mockJobs) },
  interviewService: { getInterviews: vi.fn(async () => []) },
  applicationService: {
    getApplications: (...args) => getApplicationsMock(...args),
    updateApplicationStage: (...args) => updateStageMock(...args)
  }
}));

vi.mock("../pages/employer/views/OverviewView", () => ({ default: () => <div>Overview</div> }));
vi.mock("../pages/employer/views/JobsView", () => ({ default: () => <div>Jobs</div> }));
vi.mock("../pages/employer/views/CandidatesView", () => ({
  default: ({ candidates }) => (
    <div data-testid="candidates-stages">
      {candidates.map(c => `${c.id}:${c.stage}:${c.matchScore}`).join("|")}
    </div>
  )
}));
vi.mock("../pages/employer/views/PipelineView", () => ({ default: () => <div>Pipeline</div> }));
vi.mock("../pages/employer/views/RankingView", () => ({
  default: ({ refreshTrigger }) => {
    rankingTriggers.push(refreshTrigger);
    return <div data-testid="ranking-trigger">{refreshTrigger}</div>;
  }
}));
vi.mock("../pages/employer/views/InterviewsView", () => ({ default: () => <div>Interviews</div> }));
vi.mock("../pages/employer/views/AnalyticsView", () => ({ default: () => <div>Analytics</div> }));
vi.mock("../pages/employer/views/CompanyView", () => ({ default: () => <div>Company</div> }));
vi.mock("../pages/employer/views/BillingView", () => ({ default: () => <div>Billing</div> }));
vi.mock("../pages/employer/views/ProfileView", () => ({ default: () => <div>Profile</div> }));
vi.mock("../pages/employer/components/JobComposerModal", () => ({ default: () => null }));
vi.mock("../pages/employer/components/InterviewModal", () => ({ default: () => null }));
vi.mock("../pages/employer/components/CandidateDetailModal", () => ({
  default: ({ onMatchingCompleted, onStageChange }) => (
    <div>
      <button
        type="button"
        onClick={() => onMatchingCompleted({
          applicationId: "app-1",
          cvVersionId: "cv-1",
          overallScore: 80,
          skillsScore: 85,
          experienceScore: 75,
          explanation: "Strong Java",
          evaluatedAt: "2026-12-08T01:00:00Z"
        })}
      >
        Emit Unchanged
      </button>
      <button
        type="button"
        onClick={() => onMatchingCompleted({
          applicationId: "app-1",
          cvVersionId: "cv-1",
          overallScore: 92,
          skillsScore: 95,
          experienceScore: 88,
          explanation: "Updated match",
          evaluatedAt: "2026-12-08T02:00:00Z"
        })}
      >
        Emit Changed
      </button>
      <button
        type="button"
        onClick={() => onStageChange("app-1", "Phỏng vấn")}
      >
        Change Stage
      </button>
    </div>
  )
}));

import EmployerPortal from "../pages/employer/EmployerPortal";

describe("EmployerPortal matching sync & race guard", () => {
  beforeEach(() => {
    rankingTriggers = [];
    getApplicationsMock = vi.fn(async () => [baseCandidate]);
    updateStageMock = vi.fn(async () => ({ id: "app-1", stage: "Phỏng vấn" }));
  });

  it("does not refetch applications or bump rankingRefreshKey when modal opens for an unchanged COMPLETED result", async () => {
    render(
      <MemoryRouter initialEntries={["/employer#ranking"]}>
        <EmployerPortal />
      </MemoryRouter>
    );

    await waitFor(() => expect(getApplicationsMock).toHaveBeenCalledTimes(1));
    const initialRankingTrigger = Number(screen.getByTestId("ranking-trigger").textContent);

    fireEvent.click(screen.getByRole("button", { name: "Emit Unchanged" }));

    await act(async () => { await Promise.resolve(); });
    expect(getApplicationsMock).toHaveBeenCalledTimes(1);
    expect(Number(screen.getByTestId("ranking-trigger").textContent)).toBe(initialRankingTrigger);
  });

  it("passes AbortSignal on changed result and prevents stale response from overwriting concurrent stage change", async () => {
    let resolveStaleMatchSync;
    const staleMatchPromise = new Promise(resolve => { resolveStaleMatchSync = resolve; });
    const capturedSignals = [];

    getApplicationsMock = vi.fn((companyId, filters, options = {}) => {
      if (options?.signal) capturedSignals.push(options.signal);
      if (getApplicationsMock.mock.calls.length === 1) return Promise.resolve([baseCandidate]);
      if (getApplicationsMock.mock.calls.length === 2) return staleMatchPromise;
      return Promise.resolve([{ ...baseCandidate, stage: "Phỏng vấn", matchScore: 92, match: 92 }]);
    });

    const view = render(
      <MemoryRouter initialEntries={["/employer#candidates"]}>
        <EmployerPortal />
      </MemoryRouter>
    );

    await waitFor(() => expect(getApplicationsMock).toHaveBeenCalledTimes(1));
    expect((await screen.findByTestId("candidates-stages")).textContent).toContain("app-1:Mới:80");

    // 1) Matching completes with new score -> triggers getApplications with AbortSignal
    fireEvent.click(screen.getByRole("button", { name: "Emit Changed" }));
    await waitFor(() => expect(getApplicationsMock).toHaveBeenCalledTimes(2));
    expect(capturedSignals).toHaveLength(1);
    const matchSyncSignal = capturedSignals[0];
    expect(matchSyncSignal.aborted).toBe(false);

    // 2) Concurrently, recruiter changes stage -> aborts matchSyncSignal and refreshes with newer stage
    fireEvent.click(screen.getByRole("button", { name: "Change Stage" }));
    await waitFor(() => expect(getApplicationsMock).toHaveBeenCalledTimes(3));
    expect(matchSyncSignal.aborted).toBe(true);
    await waitFor(() => {
      expect(screen.getByTestId("candidates-stages").textContent).toContain("app-1:Phỏng vấn:92");
    });

    // 3) Stale matchSync response resolves late with old stage "Mới" -> MUST NOT overwrite "Phỏng vấn"
    await act(async () => {
      resolveStaleMatchSync([{ ...baseCandidate, stage: "Mới", matchScore: 92, match: 92 }]);
      await Promise.resolve();
    });
    expect(screen.getByTestId("candidates-stages").textContent).toContain("app-1:Phỏng vấn:92");

    view.unmount();
  });
});
