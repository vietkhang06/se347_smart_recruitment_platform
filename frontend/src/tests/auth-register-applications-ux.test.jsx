import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const authState = vi.hoisted(() => ({ user: null, loading: false }));
const registerMock = vi.hoisted(() => vi.fn());

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => authState
}));

vi.mock("../services/authService", () => ({
  authService: {
    register: (...args) => registerMock(...args)
  }
}));

import AuthLayout from "../components/auth/AuthLayout";
import ApplicationsPage from "../pages/candidate/ApplicationsPage";
import RegisterPage, { PENDING_EMPLOYER_ONBOARDING_KEY } from "../pages/auth/RegisterPage";

describe("Auth UX, Applications Guest Prompt & Register Validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    authState.user = null;
    authState.loading = false;
  });

  it("AuthLayout dùng cấu trúc 2 panel tối giản, có logo MatchaJob góc trái về trang chủ và không có nav header", () => {
    const { container } = render(
      <MemoryRouter>
        <AuthLayout title="Đăng nhập">
          <p>Form</p>
        </AuthLayout>
      </MemoryRouter>
    );

    expect(container.querySelector(".auth-shell")).toBeTruthy();
    expect(container.querySelector(".auth-card")).toBeTruthy();
    expect(container.querySelector(".auth-brand-panel")).toBeTruthy();
    expect(container.querySelector(".auth-form-container")).toBeTruthy();
    const brandHomeLink = container.querySelector(".auth-brand-panel a.auth-brand-home-link");
    expect(brandHomeLink).toBeTruthy();
    expect(brandHomeLink.getAttribute("href")).toBe("/");
    expect(container.querySelector("nav")).toBeNull();
  });

  it("ApplicationsPage hiển thị thông báo chưa đăng nhập và nút dẫn tới /login khi khách truy cập", () => {
    render(
      <MemoryRouter initialEntries={["/candidate/applications"]}>
        <ApplicationsPage />
      </MemoryRouter>
    );

    expect(screen.getByText("Bạn chưa đăng nhập")).toBeTruthy();
    const loginLink = screen.getByRole("button", { name: /Đăng nhập ngay/i });
    expect(loginLink.getAttribute("href")).toBe("/login");
  });

  it("ApplicationsPage hiển thị cảnh báo phân quyền khi đăng nhập bằng vai trò Employer", () => {
    authState.user = { id: "emp-1", email: "hr@matchajob.vn", role: "employer" };
    render(
      <MemoryRouter initialEntries={["/candidate/applications"]}>
        <ApplicationsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("alert").textContent).toContain("không có quyền");
  });

  it("RegisterPage chặn mật khẩu thiếu chữ số và mật khẩu xác nhận không khớp", () => {
    render(
      <MemoryRouter initialEntries={["/register"]}>
        <RegisterPage />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText("Họ và tên"), { target: { value: "Nguyễn Văn A" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "cand@example.com" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "OnlyLetters" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "OnlyLetters" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByLabelText("Email").closest("form"));

    expect(screen.getByRole("alert").textContent).toContain("tiêu chí bảo mật");
    expect(registerMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "ValidPass123!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "Different123!" } });
    fireEvent.submit(screen.getByLabelText("Email").closest("form"));

    expect(screen.getByRole("alert").textContent).toContain("chưa trùng khớp");
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("RegisterPage kiểm tra đầy đủ thông tin Nhà tuyển dụng 2 bước (HR -> công ty, SĐT, website, địa chỉ, quy mô) và lưu nháp onboarding", async () => {
    registerMock.mockResolvedValue({ message: "Đăng ký thành công" });
    render(
      <MemoryRouter initialEntries={["/register?role=employer"]}>
        <RegisterPage />
      </MemoryRouter>
    );

    // Bước 1: Thông tin HR
    fireEvent.change(screen.getByLabelText(/Họ và tên HR/i), { target: { value: "Nguyễn Minh Anh" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hr@matchatech.vn" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "StrongPass123!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "StrongPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    // Bước 2: Thông tin doanh nghiệp
    fireEvent.change(screen.getByLabelText(/Tên doanh nghiệp/i), { target: { value: "MatchaTech JSC" } });
    fireEvent.change(screen.getByLabelText(/Số điện thoại liên hệ/i), { target: { value: "12345" } });
    fireEvent.change(screen.getByLabelText(/Địa chỉ doanh nghiệp/i), { target: { value: "123 Nguyễn Huệ, Q1, TP. HCM" } });
    fireEvent.click(screen.getByRole("combobox", { name: /Quy mô doanh nghiệp/i }));
    fireEvent.click(screen.getByRole("option", { name: "50 – 150 nhân sự" }));
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));

    expect(screen.getByRole("alert").textContent).toContain("Số điện thoại Việt Nam không hợp lệ");
    expect(registerMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Số điện thoại liên hệ/i), { target: { value: "0912345678" } });
    fireEvent.change(screen.getByLabelText(/Website doanh nghiệp/i), { target: { value: "khong-phai-url" } });
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));

    expect(screen.getByRole("alert").textContent).toContain("Website doanh nghiệp");
    expect(registerMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Website doanh nghiệp/i), { target: { value: "https://matchatech.vn" } });
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));

    await waitFor(() => expect(registerMock).toHaveBeenCalledTimes(1));
    const savedDraft = JSON.parse(sessionStorage.getItem(PENDING_EMPLOYER_ONBOARDING_KEY));
    expect(savedDraft).toMatchObject({
      email: "hr@matchatech.vn",
      fullName: "Nguyễn Minh Anh",
      companyName: "MatchaTech JSC",
      phone: "0912345678",
      website: "https://matchatech.vn",
      address: "123 Nguyễn Huệ, Q1, TP. HCM",
      size: "50-150"
    });
  });
});
