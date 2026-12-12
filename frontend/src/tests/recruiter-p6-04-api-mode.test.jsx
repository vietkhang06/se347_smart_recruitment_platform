import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

const mockShowToast = vi.fn();
vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: mockShowToast })
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    user: {
      id: "22222222-2222-4222-8222-222222222221",
      email: "employer@fpt.com",
      name: "HR Real",
      role: "employer",
      companyId: "44444444-4444-4444-8444-444444444441"
    },
    logout: vi.fn()
  })
}));

import { apiCompanyService } from "../services/api/apiCompanyService";
import { apiJobService } from "../services/api/apiJobService";
import { apiInterviewService } from "../services/api/apiInterviewService";
import { apiStatisticsService } from "../services/api/apiStatisticsService";
import { toCompanyUpdateRequest, toCompanyViewModel } from "../mappers/companyMapper";
import { toApplicationViewModel } from "../mappers/applicationMapper";
import CompanyView from "../pages/employer/views/CompanyView";
import ProfileView from "../pages/employer/views/ProfileView";
import CandidateDetailModal from "../pages/employer/components/CandidateDetailModal";
import JobCard from "../components/jobs/JobCard";
import { FavoritesProvider } from "../context/FavoritesContext";
import { MemoryRouter } from "react-router-dom";
import { companyService } from "../services";

const json = (value, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" }
  });

const COMP_UUID = "44444444-4444-4444-8444-444444444441";
const JOB_UUID = "88888888-8888-4888-8888-888888888881";
const APP_UUID = "99999999-9999-4999-8999-999999999991";
const CAND_UUID = "33333333-3333-4333-8333-333333333331";
const CV_UUID = "77777777-7777-4777-8777-777777777771";

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("matchajob_access_token", "test-employer-jwt");
  vi.clearAllMocks();
  vi.stubGlobal("fetch", vi.fn());
});

describe("P6-04 Strict API Mode — Không silent fallback sang mock khi lỗi/mất mạng", () => {
  it("apiCompanyService ném lỗi thật khi mất mạng hoặc 500, không trả dữ liệu mock", async () => {
    fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(apiCompanyService.getCompany(COMP_UUID)).rejects.toMatchObject({ status: 0 });

    fetch.mockResolvedValueOnce(json({ detail: "Server down" }, 500));
    await expect(
      apiCompanyService.updateCompany(COMP_UUID, { name: "Acme Corp" })
    ).rejects.toMatchObject({ status: 500 });
  });

  it("apiJobService ném lỗi thật cho GET/POST/PUT/PATCH/DELETE khi mất mạng hoặc 403", async () => {
    fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(apiJobService.getEmployerJobs(COMP_UUID)).rejects.toMatchObject({ status: 0 });

    fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(apiJobService.createJob({ title: "Dev" }, COMP_UUID)).rejects.toMatchObject({
      status: 0
    });

    fetch.mockResolvedValueOnce(json({ detail: "Not owner" }, 403));
    await expect(apiJobService.updateJobStatus(JOB_UUID, "Đã đóng")).rejects.toMatchObject({
      status: 403
    });

    fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(apiJobService.deleteJob(JOB_UUID)).rejects.toMatchObject({ status: 0 });
  });

  it("apiInterviewService và apiStatisticsService ném lỗi thật khi mất mạng", async () => {
    fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(apiInterviewService.getInterviews(COMP_UUID)).rejects.toMatchObject({
      status: 0
    });

    fetch.mockRejectedValue(new TypeError("offline"));
    await expect(apiStatisticsService.getEmployerStatistics(COMP_UUID)).rejects.toMatchObject({
      status: 0
    });
  });
});

describe("P6-04 Company Contract (snake_case) & CompanyView", () => {
  it("toCompanyUpdateRequest gửi đúng snake_case khớp UpdateCompanyRequest và không gửi initials làm logo_url", () => {
    const payload = toCompanyUpdateRequest({
      name: "MatchaJob Enterprise Demo",
      shortName: "MatchaJob",
      taxCode: "0319000001",
      industry: "Công nghệ",
      size: "150-500",
      location: "TP.HCM",
      address: "Quận 7",
      website: "https://matchajob.vn",
      email: "HR@MATCHAJOB.VN",
      phone: "0281234567",
      about: "Mô tả công ty",
      logo: "MJ",
      logoUrl: "",
      coverImageUrl: "https://cdn.example.com/cover.jpg",
      perks: ["Bảo hiểm", "Remote"]
    });

    expect(payload).toMatchObject({
      name: "MatchaJob Enterprise Demo",
      short_name: "MatchaJob",
      tax_code: "0319000001",
      email: "hr@matchajob.vn",
      logo_url: null,
      cover_image_url: "https://cdn.example.com/cover.jpg",
      perks: ["Bảo hiểm", "Remote"]
    });
    expect(payload).not.toHaveProperty("taxCode");
    expect(payload).not.toHaveProperty("shortName");
  });

  it("toCompanyViewModel giữ perks rỗng thay vì tự bơm dữ liệu FPT giả", () => {
    const vm = toCompanyViewModel({
      id: COMP_UUID,
      name: "Công ty Thực tế",
      short_name: "ThucTe",
      tax_code: "0319000002",
      is_verified: false,
      perks: []
    });

    expect(vm.taxCode).toBe("0319000002");
    expect(vm.shortName).toBe("ThucTe");
    expect(vm.verified).toBe(false);
    expect(vm.perks).toEqual([]);
    expect(vm.logoUrl).toBe("");
  });

  it("CompanyView báo lỗi rõ ràng và không báo thành công khi lưu thất bại (mất mạng/403)", async () => {
    const updateSpy = vi
      .spyOn(companyService, "updateCompany")
      .mockRejectedValueOnce(Object.assign(new Error("Forbidden"), { status: 403 }));
    const onUpdated = vi.fn();

    render(
      <CompanyView
        companyData={{
          id: COMP_UUID,
          name: "Công ty A",
          address: "123 Lê Lợi, Q1",
          taxCode: "0101234567",
          email: "hr@companya.vn",
          phone: "0281234567",
          perks: [],
          verified: false
        }}
        onCompanyUpdated={onUpdated}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(1);
    });
    expect(onUpdated).not.toHaveBeenCalled();
    expect(await screen.findByText(/không có quyền/i)).toBeTruthy();
    expect(mockShowToast).toHaveBeenCalledWith(expect.stringMatching(/không có quyền/i), "danger");
  });
});

describe("P6-04 CandidateDetailModal xem/tải CV thật qua cvVersionId từ Matching API", () => {
  it("applicationMapper map được cvVersionId nếu backend cung cấp", () => {
    const vm = toApplicationViewModel({
      applicationId: APP_UUID,
      candidateId: CAND_UUID,
      cv_version_id: CV_UUID,
      stage: "new"
    });
    expect(vm.cvVersionId).toBe(CV_UUID);
  });

  it("tự lấy cvVersionId từ GET /v1/applications/{id}/match để bật nút Xem tệp CV và tải blob thật", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    window.URL.createObjectURL = vi.fn(() => "blob:cv-preview");
    window.URL.revokeObjectURL = vi.fn();

    fetch.mockImplementation(async (url) => {
      if (url.endsWith(`/v1/applications/${APP_UUID}/history`)) {
        return json([]);
      }
      if (url.endsWith(`/v1/applications/${APP_UUID}/match`)) {
        return json({
          applicationId: APP_UUID,
          jobId: JOB_UUID,
          cvVersionId: CV_UUID,
          status: "NOT_STARTED",
          overallScore: null,
          skillsScore: null,
          experienceScore: null,
          criteriaScores: {},
          matchedSkills: [],
          missingSkills: [],
          breakdown: {},
          explanation: null,
          processingJobId: null,
          evaluatedAt: null,
          message: "Chưa chạy đối sánh",
          retryable: true,
          retryAfter: null,
          attemptCount: 0,
          maxAttempts: 3
        });
      }
      if (url.includes(`/v1/candidates/${CAND_UUID}/cv/${CV_UUID}/download`)) {
        return new Response("%PDF-1.4 real cv", {
          status: 200,
          headers: { "content-type": "application/pdf" }
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    render(
      <CandidateDetailModal
        show
        onHide={vi.fn()}
        candidate={{
          id: APP_UUID,
          applicationId: APP_UUID,
          candidateId: CAND_UUID,
          name: "Nguyễn Văn A",
          appliedJobTitle: "Java Backend",
          stage: "Mới",
          cvSnapshotUrl: `candidates/${CAND_UUID}/demo-cv.pdf`
        }}
      />
    );

    const viewCvBtn = await screen.findByRole("button", { name: "Xem tệp CV" });
    await waitFor(() => expect(viewCvBtn.disabled).toBe(false));

    fireEvent.click(viewCvBtn);

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledWith("blob:cv-preview", "_blank", "noopener,noreferrer");
    });
    expect(
      fetch.mock.calls.some(([url]) =>
        url.includes(`/v1/candidates/${CAND_UUID}/cv/${CV_UUID}/download?disposition=inline`)
      )
    ).toBe(true);
  });
});

describe("P6-04 ProfileView HR đồng bộ /v1/users/me ở API mode", () => {
  it("tải dữ liệu từ GET /v1/users/me và lưu qua PATCH /v1/users/me, không hiển thị dữ liệu giả Nguyễn Lan Anh", async () => {
    fetch
      .mockResolvedValueOnce(
        json({
          id: "22222222-2222-4222-8222-222222222221",
          email: "employer@fpt.com",
          full_name: "Trần Minh HR",
          phone: "0909888777",
          role: "employer"
        })
      )
      .mockResolvedValueOnce(
        json({
          id: "22222222-2222-4222-8222-222222222221",
          email: "employer@fpt.com",
          full_name: "Trần Minh Senior HR",
          phone: "0909888777",
          role: "employer"
        })
      );

    render(<ProfileView company={{ name: "MatchaJob Enterprise Demo" }} />);

    expect(await screen.findByDisplayValue("Trần Minh HR")).toBeTruthy();
    expect(screen.queryByDisplayValue("Nguyễn Lan Anh")).toBeNull();
    expect(screen.getByText(/MatchaJob Enterprise Demo/)).toBeTruthy();

    fireEvent.change(screen.getByDisplayValue("Trần Minh HR"), {
      target: { value: "Trần Minh Senior HR" }
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => {
      expect(fetch).toHaveBeenCalledTimes(2);
    });
    expect(fetch.mock.calls[1][1].method).toBe("PATCH");
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      fullName: "Trần Minh Senior HR",
      phone: "0909888777"
    });
  });

  it("ProfileView lưu avatarUrl hợp lệ qua PATCH /v1/users/me", async () => {
    fetch
      .mockResolvedValueOnce(
        json({
          id: "22222222-2222-4222-8222-222222222221",
          email: "employer@fpt.com",
          full_name: "Trần Minh HR",
          phone: "0909888777",
          avatar_url: "",
          role: "employer"
        })
      )
      .mockResolvedValueOnce(
        json({
          id: "22222222-2222-4222-8222-222222222221",
          email: "employer@fpt.com",
          full_name: "Trần Minh HR",
          phone: "0909888777",
          avatar_url: "https://cdn.example.com/hr-avatar.png",
          role: "employer"
        })
      );

    render(<ProfileView company={{ name: "MatchaJob Enterprise Demo" }} />);
    await screen.findByDisplayValue("Trần Minh HR");

    fireEvent.change(screen.getByPlaceholderText("https://example.com/avatar.jpg"), {
      target: { value: "https://cdn.example.com/hr-avatar.png" }
    });
    fireEvent.click(screen.getByRole("button", { name: /Lưu thay đổi/i }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
      fullName: "Trần Minh HR",
      phone: "0909888777",
      avatarUrl: "https://cdn.example.com/hr-avatar.png"
    });
  });

  it("JobCard ẩn nút lưu tin yêu thích khi không phải vai trò Ứng viên (và không tạo matchajob-favorites:guest)", () => {
    render(
      <MemoryRouter>
        <FavoritesProvider>
          <JobCard
            job={{
              id: JOB_UUID,
              title: "Java Dev",
              company: "MatchaTech",
              logo: "MT",
              salary: "30 Triệu",
              location: "HCM",
              type: "Full-time",
              exp: "3 năm",
              posted: "Hôm nay"
            }}
          />
        </FavoritesProvider>
      </MemoryRouter>
    );

    expect(screen.queryByRole("button", { name: /Lưu việc làm|Bỏ lưu việc làm/i })).toBeNull();
    expect(localStorage.getItem("matchajob-favorites:guest")).toBeNull();
  });
});
