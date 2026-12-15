import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() })
}));

import {
  apiJobService,
  EMPLOYER_JOB_PAGE_SIZE,
  MAX_EMPLOYER_JOB_PAGES
} from "../services/api/apiJobService";
import { toEmployerStatisticsViewModel } from "../mappers/statisticsMapper";
import JobsView from "../pages/employer/views/JobsView";

const COMPANY_A = "44444444-4444-4444-8444-444444444441";
const COMPANY_B = "44444444-4444-4444-8444-444444444442";
const STATUSES = ["active", "paused", "closed"];

function makeJobs(companyId, count, prefix) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${String(i + 1).padStart(3, "0")}`,
    companyId,
    title: `${prefix} Engineer ${i + 1}`,
    status: STATUSES[i % STATUSES.length],
    location: "Hà Nội",
    skills: ["React"]
  }));
}

const DB = {
  [COMPANY_A]: makeJobs(COMPANY_A, 137, "A"),
  [COMPANY_B]: makeJobs(COMPANY_B, 12, "B")
};

/** Mirrors JobService.getEmployerJobs: size clamped to 50, PageResponse shape. */
function fakeEmployerJobsApi(url) {
  const parsed = new URL(url);
  const companyId = parsed.searchParams.get("companyId") || COMPANY_A;
  const status = parsed.searchParams.get("status");
  const page = Number(parsed.searchParams.get("page") || 0);
  const size = Math.min(Number(parsed.searchParams.get("size") || 10), 50);
  const rows = (DB[companyId] || []).filter((job) => !status || job.status === status);
  const totalPages = Math.ceil(rows.length / size);
  return new Response(
    JSON.stringify({
      content: rows.slice(page * size, (page + 1) * size),
      page,
      size,
      totalElements: rows.length,
      totalPages,
      last: page + 1 >= totalPages
    }),
    { status: 200, headers: { "content-type": "application/json" } }
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url) => fakeEmployerJobsApi(url)));
});

describe("N7-01 — Page/KPI Recruiter không bị cắt ở 50 tin", () => {
  it("getEmployerJobs đọc đủ mọi trang và khớp tổng của DB", async () => {
    const jobs = await apiJobService.getEmployerJobs(COMPANY_A);

    expect(jobs).toHaveLength(137);
    expect(new Set(jobs.map((job) => job.id)).size).toBe(137);
    expect(fetch).toHaveBeenCalledTimes(Math.ceil(137 / EMPLOYER_JOB_PAGE_SIZE));
    fetch.mock.calls.forEach(([url]) => {
      expect(new URL(url).searchParams.get("size")).toBe(String(EMPLOYER_JOB_PAGE_SIZE));
      expect(new URL(url).searchParams.get("companyId")).toBe(COMPANY_A);
    });
  });

  it("KPI tổng/đang tuyển tính trên toàn bộ tin, không dừng ở 50", async () => {
    const jobs = await apiJobService.getEmployerJobs(COMPANY_A);
    const stats = toEmployerStatisticsViewModel(jobs, [], []);
    const activeInDb = DB[COMPANY_A].filter((job) => job.status === "active").length;

    const kpiText = JSON.stringify(stats);
    expect(kpiText).toContain("Tổng 137 tin");
    expect(jobs.filter((job) => job.statusCode === "active")).toHaveLength(activeInDb);
  });

  it("hai công ty không lẫn dữ liệu và trang lẻ vẫn trả Page đúng", async () => {
    const companyB = await apiJobService.getEmployerJobs(COMPANY_B);
    expect(companyB).toHaveLength(12);
    expect(companyB.every((job) => job.id.startsWith("B-"))).toBe(true);

    const page2 = await apiJobService.getEmployerJobsPage(COMPANY_A, { page: 2, size: 50 });
    expect(page2).toMatchObject({ page: 2, size: 50, totalElements: 137, totalPages: 3 });
    expect(page2.items).toHaveLength(37);
  });

  it("lọc trạng thái dùng total của server", async () => {
    const result = await apiJobService.getAllEmployerJobs(COMPANY_A, { status: "paused" });
    const pausedInDb = DB[COMPANY_A].filter((job) => job.status === "paused").length;
    expect(result.totalElements).toBe(pausedInDb);
    expect(result.items).toHaveLength(pausedInDb);
    expect(result.truncated).toBe(false);
  });

  it("có giới hạn an toàn số trang và báo truncated", async () => {
    fetch.mockImplementation(async (url) => {
      const page = Number(new URL(url).searchParams.get("page"));
      return new Response(
        JSON.stringify({
          content: [{ id: `X-${page}`, title: "X", status: "active" }],
          page,
          size: 50,
          totalElements: (MAX_EMPLOYER_JOB_PAGES + 5) * 50,
          totalPages: MAX_EMPLOYER_JOB_PAGES + 5
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    });
    const result = await apiJobService.getAllEmployerJobs(COMPANY_A);
    expect(fetch).toHaveBeenCalledTimes(MAX_EMPLOYER_JOB_PAGES);
    expect(result.truncated).toBe(true);
  });

  it("JobsView hiện tổng 137 và phân trang 20 tin/trang", async () => {
    const jobs = await apiJobService.getEmployerJobs(COMPANY_A);
    render(<JobsView jobs={jobs} setJobs={vi.fn()} onOpenComposer={vi.fn()} onEditJob={vi.fn()} />);

    expect(screen.getByTestId("jobs-page-summary").textContent).toMatch(/1 - 20 trên tổng số\s*137 tin/);
    expect(screen.getByText("A Engineer 1")).toBeTruthy();
    expect(screen.queryByText("A Engineer 21")).toBeNull();

    const pager = screen.getByRole("navigation", { name: "Phân trang tin tuyển dụng" });
    expect(within(pager).getByText("1 / 7")).toBeTruthy();

    fireEvent.click(within(pager).getByRole("button", { name: "Trang sau" }));
    expect(screen.getByText("A Engineer 21")).toBeTruthy();
    expect(screen.getByTestId("jobs-page-summary").textContent).toMatch(/21 - 40/);

    // Badge "Tất cả" đếm toàn bộ tin, không phải 50.
    expect(screen.getByRole("button", { name: /Tất cả\s*137/ })).toBeTruthy();
  });
});
