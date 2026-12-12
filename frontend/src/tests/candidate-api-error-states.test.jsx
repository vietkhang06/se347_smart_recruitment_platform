import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

import ApiApplications from "../components/candidate/ApiApplications";
import ApiApplyForm from "../components/candidate/ApiApplyForm";
import JobsPage from "../pages/public/JobsPage";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" }
  });

const applications = {
  items: [{
    applicationId: "app-1",
    jobId: "job-1",
    jobTitle: "React Frontend Developer",
    companyName: "Demo Corp",
    stage: "new",
    appliedAt: "2026-12-03T00:00:00Z"
  }],
  totalItems: 1,
  totalPages: 1
};

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  localStorage.setItem("matchajob_access_token", "candidate-test-token");
});

it("API: danh sach don trong hien empty state", async () => {
  fetch.mockResolvedValue(json({
    items: [],
    totalItems: 0,
    totalPages: 0
  }));

  render(<MemoryRouter><ApiApplications /></MemoryRouter>);

  expect(
    await screen.findByText("Bạn chưa gửi đơn ứng tuyển")
  ).toBeTruthy();

  expect(
    screen.getByRole("link", { name: "Khám phá việc làm" })
  ).toBeTruthy();
});

it("API: mat mang hien loi va thu lai thanh cong", async () => {
  fetch.mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(json(applications));

  render(<MemoryRouter><ApiApplications /></MemoryRouter>);

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Không kết nối");

  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));

  expect(
    await screen.findByText("React Frontend Developer")
  ).toBeTruthy();

  expect(fetch).toHaveBeenCalledTimes(2);
  expect(localStorage.getItem("matchajob_access_token"))
    .toBe("candidate-test-token");
});

it("API: 403 hien loi nhung khong xoa token", async () => {
  fetch.mockResolvedValue(json({
    detail: "Không có quyền truy cập"
  }, 403));

  render(<MemoryRouter><ApiApplications /></MemoryRouter>);

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Không có quyền truy cập");

  expect(localStorage.getItem("matchajob_access_token"))
    .toBe("candidate-test-token");
});

it("API: loi tai chi tiet co the thu lai", async () => {
  let detailCalls = 0;

  fetch.mockImplementation(async url => {
    if (url.endsWith("/app-1/history")) {
      return json([{
        id: "h1",
        fromStage: null,
        toStage: "new",
        reason: "Application submitted",
        createdAt: "2026-12-03T00:00:00Z"
      }]);
    }

    if (url.endsWith("/app-1")) {
      detailCalls += 1;

      if (detailCalls === 1) {
        return json({ detail: "Dịch vụ đang bận" }, 503);
      }

      return json({
        applicationId: "app-1",
        jobTitle: "React Frontend Developer",
        companyName: "Demo Corp",
        stage: "new"
      });
    }

    return json(applications);
  });

  render(<MemoryRouter><ApiApplications /></MemoryRouter>);

  fireEvent.click(
    await screen.findByRole("button", { name: "Chi tiết & lịch sử" })
  );

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Dịch vụ đang bận");

  fireEvent.click(screen.getByRole("button", { name: "Thử lại" }));

  expect(
    await screen.findByText("Đã gửi hồ sơ ứng tuyển")
  ).toBeTruthy();

  expect(detailCalls).toBe(2);
});

it("API: ung tuyen trung 409 hien thong bao, khong bao thanh cong", async () => {
  fetch.mockImplementation(async url => {
    if (url.endsWith("/profile")) {
      return json({ id: "candidate-1" });
    }

    if (url.endsWith("/candidate-1/cv")) {
      return json([{
        id: "cv-1",
        file_name: "cv.pdf",
        status: "uploaded",
        is_active: true,
        created_at: "2026-12-03T00:00:00Z"
      }]);
    }

    if (url.endsWith("/applications")) {
      return json({ detail: "Already applied" }, 409);
    }

    throw new Error(`Unexpected request: ${url}`);
  });

  render(
    <MemoryRouter>
      <ApiApplyForm job={{ id: "job-1", title: "React Developer" }} />
    </MemoryRouter>
  );

  await screen.findByLabelText("cv.pdf");

  fireEvent.click(screen.getByLabelText(/Tôi xác nhận CV/));

  const submit = screen.getByRole("button", {
    name: "Xác nhận gửi hồ sơ"
  });

  await waitFor(() => expect(submit.disabled).toBe(false));
  fireEvent.click(submit);

  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Bạn đã ứng tuyển");

  expect(screen.queryByText("Đã gửi hồ sơ thành công.")).toBeNull();
  expect(
    fetch.mock.calls.filter(([url]) => url.endsWith("/applications"))
  ).toHaveLength(1);
});

it("API: tim viec khong co ket qua hien empty state", async () => {
  fetch.mockImplementation(async url => {
    if (url.includes("/v1/jobs?")) {
      return json({
        content: [],
        page: 0,
        size: 8,
        totalElements: 0,
        totalPages: 0
      });
    }

    if (url.endsWith("/v1/categories")) {
      return json([]);
    }

    throw new Error(`Unexpected request: ${url}`);
  });

  render(<MemoryRouter><JobsPage /></MemoryRouter>);

  expect(
    await screen.findByText("Không tìm thấy việc làm phù hợp")
  ).toBeTruthy();
});