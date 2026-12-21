import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  MOCK_COMPANIES,
  MOCK_JOBS,
  MOCK_CANDIDATES,
  MOCK_INTERVIEWS
} from "../mock";

const { mockCompany, mockEmployerJobs, mockEmployerCandidates, mockEmployerInterviews } =
  vi.hoisted(() => ({
    mockCompany: { current: null },
    mockEmployerJobs: { current: [] },
    mockEmployerCandidates: { current: [] },
    mockEmployerInterviews: { current: [] }
  }));

vi.mock("../services/dataMode", () => ({
  IS_API: false,
  IS_MOCK: true,
  TOKEN_KEY: "matchajob-auth-token"
}));

vi.mock("react-chartjs-2", () => ({
  Bar: () => <div data-testid="mock-bar-chart" />
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "22222222-2222-4222-8222-222222222221",
      email: "employer@fpt.com",
      name: "FPT Digital Talent (Nguyễn Hoàng Long)",
      role: "employer",
      companyId: "COMP-01"
    }
  })
}));

vi.mock("../services", () => ({
  companyService: {
    getCompany: vi.fn(() => Promise.resolve(mockCompany.current)),
    updateCompany: vi.fn((_id, payload) => Promise.resolve(payload))
  },
  jobService: {
    getEmployerJobs: vi.fn(() => Promise.resolve(mockEmployerJobs.current)),
    getJobById: vi.fn((id) =>
      Promise.resolve(mockEmployerJobs.current.find((j) => String(j.id) === String(id)) || null)
    ),
    getCategories: vi.fn(() => Promise.resolve([{ id: "cat-1", name: "Công nghệ thông tin" }])),
    getSkills: vi.fn(() => Promise.resolve([]))
  },
  applicationService: {
    getApplications: vi.fn(() => Promise.resolve(mockEmployerCandidates.current)),
    getApplicationHistory: vi.fn(() => Promise.resolve([]))
  },
  interviewService: {
    getInterviews: vi.fn(() => Promise.resolve(mockEmployerInterviews.current))
  }
}));

import { ToastProvider } from "../context/ToastContext";
import { ThemeProvider } from "../context/ThemeContext";
import EmployerPortal from "../pages/employer/EmployerPortal";
import JobPreviewModal from "../pages/employer/components/JobPreviewModal";
import CandidateDetailModal from "../pages/employer/components/CandidateDetailModal";
import JobComposerModal from "../pages/employer/components/JobComposerModal";

function getHeadingLevels(root) {
  const headings = Array.from(root.querySelectorAll("h1, h2, h3, h4, h5, h6"));
  return {
    headings,
    levels: headings.map((el) => Number(el.tagName.slice(1)))
  };
}

function assertContinuousHeadings(levels, expectedStartLevel) {
  expect(levels.length).toBeGreaterThan(0);
  expect(levels[0]).toBe(expectedStartLevel);
  for (let i = 1; i < levels.length; i += 1) {
    expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  }
}

function renderPortalAtTab(tab) {
  return render(
    <MemoryRouter initialEntries={[`/employer#${tab}`]}>
      <ThemeProvider>
        <ToastProvider>
          <EmployerPortal />
        </ToastProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe("Employer Portal heading hierarchy across overview/jobs/candidates/company (P8-12)", () => {
  beforeEach(() => {
    const company = MOCK_COMPANIES.find((c) => c.id === "COMP-01") || MOCK_COMPANIES[0];
    mockCompany.current = company;
    mockEmployerJobs.current = MOCK_JOBS.filter((j) => j.companyId === company.id);
    mockEmployerCandidates.current = MOCK_CANDIDATES.filter((c) => c.companyId === company.id);
    mockEmployerInterviews.current = MOCK_INTERVIEWS;

    localStorage.setItem(
      "matchajob-demo-user",
      JSON.stringify({
        id: "22222222-2222-4222-8222-222222222221",
        email: "employer@fpt.com",
        role: "employer",
        companyId: company.id
      })
    );
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("renders continuous heading hierarchy on Overview tab (h2 -> single h3 -> h4 -> h5 -> h4)", async () => {
    const { container } = renderPortalAtTab("overview");

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: /FPT Digital Talent/i })).toBeTruthy();
    });

    expect(container.querySelector(".employer-portal")).toBeTruthy();

    const { headings, levels } = getHeadingLevels(container);
    assertContinuousHeadings(levels, 2);

    const h3Headings = headings.filter((el) => el.tagName === "H3");
    expect(h3Headings).toHaveLength(1);
    expect(h3Headings[0].textContent.trim()).toBe("Tổng quan");

    expect(
      screen.getByRole("heading", { level: 4, name: "Hiệu suất tuyển dụng 7 ngày gần nhất" })
    ).toBeTruthy();
    expect(screen.getByRole("heading", { level: 4, name: "Lịch phỏng vấn" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 5, name: "Hoạt động mới nhất" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 4, name: "Ứng viên phù hợp nhất (AI Matching)" })
    ).toBeTruthy();
  });

  it("renders continuous heading hierarchy on Jobs tab (h2 -> single h3)", async () => {
    const { container } = renderPortalAtTab("jobs");

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 3, name: "Quản lý tin tuyển dụng" })).toBeTruthy();
    });

    const { headings, levels } = getHeadingLevels(container);
    assertContinuousHeadings(levels, 2);
    expect(headings.filter((el) => el.tagName === "H3")).toHaveLength(1);
    expect(levels).toEqual([2, 3]);
  });

  it("renders continuous heading hierarchy on Candidates tab (h2 -> single h3 -> h4 cards)", async () => {
    const { container } = renderPortalAtTab("candidates");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 3, name: "Kho hồ sơ ứng viên nổi bật" })
      ).toBeTruthy();
    });

    const { headings, levels } = getHeadingLevels(container);
    assertContinuousHeadings(levels, 2);

    const h3Headings = headings.filter((el) => el.tagName === "H3");
    expect(h3Headings).toHaveLength(1);

    const h4Headings = headings.filter((el) => el.tagName === "H4");
    expect(h4Headings.length).toBe(mockEmployerCandidates.current.length);
  });

  it("renders continuous heading hierarchy on Company tab (h2 -> single h3 -> h4 sections)", async () => {
    const { container } = renderPortalAtTab("company");

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 3,
          name: "Hồ sơ Doanh nghiệp (Employer Branding)"
        })
      ).toBeTruthy();
    });

    const { headings, levels } = getHeadingLevels(container);
    assertContinuousHeadings(levels, 2);

    const h3Headings = headings.filter((el) => el.tagName === "H3");
    expect(h3Headings).toHaveLength(1);

    const h4Headings = headings.filter((el) => el.tagName === "H4");
    expect(h4Headings).toHaveLength(2);
    expect(levels).toEqual([2, 3, 4, 4]);
  });

  it("renders continuous heading levels in JobPreviewModal, CandidateDetailModal, and JobComposerModal without h1 jumps", () => {
    const sampleJob = MOCK_JOBS[0];
    const sampleCandidate = MOCK_CANDIDATES[0];

    const preview = render(
      <ToastProvider>
        <JobPreviewModal show onHide={vi.fn()} job={sampleJob} />
      </ToastProvider>
    );
    const previewDialog = document.querySelector(".modal.show .modal-content");
    expect(previewDialog.classList.contains("emp-modal-scope")).toBe(true);
    expect(previewDialog.querySelector("h1")).toBeNull();
    assertContinuousHeadings(getHeadingLevels(previewDialog).levels, 3);
    preview.unmount();

    const candidateModal = render(
      <ToastProvider>
        <CandidateDetailModal
          show
          onHide={vi.fn()}
          candidate={sampleCandidate}
          onInviteInterview={vi.fn()}
          onStageChange={vi.fn()}
          onRejectCandidate={vi.fn()}
        />
      </ToastProvider>
    );
    const candidateDialog = document.querySelector(".modal.show .modal-content");
    expect(candidateDialog.classList.contains("emp-modal-scope")).toBe(true);
    expect(candidateDialog.querySelector("h1")).toBeNull();
    assertContinuousHeadings(getHeadingLevels(candidateDialog).levels, 3);
    candidateModal.unmount();

    const composer = render(
      <ToastProvider>
        <JobComposerModal
          show
          onHide={vi.fn()}
          companyId="COMP-01"
          company={MOCK_COMPANIES[0]}
        />
      </ToastProvider>
    );
    const composerDialog = document.querySelector(".modal.show .modal-content");
    expect(composerDialog.classList.contains("emp-modal-scope")).toBe(true);
    expect(composerDialog.querySelector("h1")).toBeNull();
    assertContinuousHeadings(getHeadingLevels(composerDialog).levels, 3);
    composer.unmount();
  });
});
