import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const authMock = vi.hoisted(() => ({
  login: vi.fn(),
  sessionNotice: "",
  clearSessionNotice: vi.fn()
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => authMock
}));

import LoginPage, { REMEMBERED_EMAIL_KEY } from "../pages/auth/LoginPage";

function renderLogin(initialEntry = "/login") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<p>Forgot Page</p>} />
        <Route path="/register" element={<p>Register Page</p>} />
        <Route path="/role" element={<p>Role Select Page</p>} />
        <Route path="/employer" element={<p>Employer Workspace</p>} />
        <Route path="/" element={<p>Candidate Home</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("LoginPage — Prompt 02", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    authMock.sessionNotice = "";
  });

  it("hiển thị đúng cấu trúc tiêu đề, panel trái, thứ tự thành phần và không có tài khoản demo hay header thừa", () => {
    const { container } = renderLogin();

    expect(screen.getByRole("heading", { name: "Chào mừng trở lại!" })).toBeTruthy();
    expect(
      screen.getByText("Đăng nhập để tiếp tục hành trình cùng MatchaJob.")
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Kết nối cơ hội, mở lối thành công." })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Khám phá công việc phù hợp và kết nối với những doanh nghiệp đang tìm kiếm nhân tài."
      )
    ).toBeTruthy();

    // Không hiển thị thông tin tài khoản demo hay thanh nav header thừa; có logo MatchaJob góc trái về trang chủ
    expect(screen.queryByText(/Tài khoản demo/i)).toBeNull();
    expect(screen.queryByText(/ankhang@example\.com/i)).toBeNull();
    const brandHomeLink = container.querySelector(".auth-brand-panel a.auth-brand-home-link");
    expect(brandHomeLink).toBeTruthy();
    expect(brandHomeLink.getAttribute("href")).toBe("/");
    expect(container.querySelector("nav")).toBeNull();

    // Đủ các thành phần theo thứ tự: Email -> Mật khẩu -> Ghi nhớ + Quên mật khẩu -> Đăng nhập -> Hoặc -> Google -> Đăng ký
    const emailEl = screen.getByLabelText("Email");
    const pwEl = screen.getByLabelText("Mật khẩu");
    const rememberEl = screen.getByLabelText("Ghi nhớ đăng nhập");
    const forgotEl = screen.getByRole("link", { name: "Quên mật khẩu?" });
    const submitEl = screen.getByRole("button", { name: "Đăng nhập" });
    const dividerEl = screen.getByRole("separator", { name: "Hoặc" });
    const googleEl = screen.getByRole("button", { name: "Tiếp tục với Google" });
    const registerEl = screen.getByRole("link", { name: "Đăng ký ngay" });

    const ordered = [emailEl, pwEl, rememberEl, forgotEl, submitEl, dividerEl, googleEl, registerEl];
    for (let i = 0; i < ordered.length - 1; i += 1) {
      expect(
        ordered[i].compareDocumentPosition(ordered[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
  });

  it("validate email trống, sai định dạng, mật khẩu trống, tự focus lỗi đầu tiên và cập nhật lỗi khi chỉnh sửa", () => {
    renderLogin();
    const emailInput = screen.getByLabelText("Email");
    const pwInput = screen.getByLabelText("Mật khẩu");
    const form = emailInput.closest("form");

    // 1. Trống cả 2 trường -> focus Email
    fireEvent.submit(form);
    expect(document.activeElement).toBe(emailInput);
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Vui lòng nhập địa chỉ email.")).toBeTruthy();
    expect(screen.getByText("Vui lòng nhập mật khẩu.")).toBeTruthy();
    expect(authMock.login).not.toHaveBeenCalled();

    // 2. Sửa sang email sai định dạng -> báo lỗi định dạng ngay sau lần submit đầu
    fireEvent.change(emailInput, { target: { value: "not-an-email" } });
    expect(screen.getByText(/chưa đúng định dạng/i)).toBeTruthy();

    // 3. Sửa sang email hợp lệ -> lỗi email biến mất, submit lại -> focus sang Mật khẩu
    fireEvent.change(emailInput, { target: { value: "user@matchajob.vn" } });
    expect(screen.queryByText(/chưa đúng định dạng/i)).toBeNull();
    fireEvent.submit(form);
    expect(document.activeElement).toBe(pwInput);
    expect(pwInput.getAttribute("aria-invalid")).toBe("true");
    expect(authMock.login).not.toHaveBeenCalled();
  });

  it("ẩn/hiện mật khẩu không làm mất nội dung đang nhập", () => {
    renderLogin();
    const pwInput = screen.getByLabelText("Mật khẩu");
    fireEvent.change(pwInput, { target: { value: "MySecret123!" } });
    expect(pwInput.type).toBe("password");

    fireEvent.click(screen.getByRole("button", { name: "Hiện mật khẩu" }));
    expect(pwInput.type).toBe("text");
    expect(pwInput.value).toBe("MySecret123!");

    fireEvent.click(screen.getByRole("button", { name: "Ẩn mật khẩu" }));
    expect(pwInput.type).toBe("password");
    expect(pwInput.value).toBe("MySecret123!");
  });

  it("xử lý đúng các lỗi: thông tin sai (không lộ email tồn tại), chưa xác thực email, và lỗi mạng/server", async () => {
    renderLogin();
    const emailInput = screen.getByLabelText("Email");
    const pwInput = screen.getByLabelText("Mật khẩu");
    const form = emailInput.closest("form");

    fireEvent.change(emailInput, { target: { value: "ghost@matchajob.vn" } });
    fireEvent.change(pwInput, { target: { value: "WrongPass123!" } });

    // Không tiết lộ email tồn tại hay không
    authMock.login.mockRejectedValueOnce(new Error("Email chưa có trong danh sách tài khoản demo."));
    fireEvent.submit(form);
    expect((await screen.findByRole("alert")).textContent).toBe("Email hoặc mật khẩu không đúng.");

    // Chưa xác thực email
    authMock.login.mockRejectedValueOnce({ status: 403, code: "ACCOUNT_NOT_ACTIVATED", message: "Not activated" });
    fireEvent.submit(form);
    expect((await screen.findByRole("alert")).textContent).toContain("chưa được xác thực email");

    // Lỗi mạng / server
    authMock.login.mockRejectedValueOnce({ status: 503, message: "Service Unavailable" });
    fireEvent.submit(form);
    expect((await screen.findByRole("alert")).textContent).toContain("Không thể kết nối tới máy chủ");
  });

  it("hiển thị loading, chặn submit lặp, lưu email khi Ghi nhớ và điều hướng theo role khi thành công", async () => {
    let resolveLogin;
    authMock.login.mockImplementation(() => new Promise((resolve) => { resolveLogin = resolve; }));

    renderLogin();
    const emailInput = screen.getByLabelText("Email");
    const pwInput = screen.getByLabelText("Mật khẩu");
    const rememberBox = screen.getByLabelText("Ghi nhớ đăng nhập");
    const form = emailInput.closest("form");

    fireEvent.change(emailInput, { target: { value: "recruiter.a@matchajob.vn" } });
    fireEvent.change(pwInput, { target: { value: "Password123!" } });
    fireEvent.click(rememberBox);
    fireEvent.submit(form);

    // Đang loading -> chặn submit lặp
    const loadingBtn = await screen.findByRole("button", { name: "Đang đăng nhập…" });
    expect(loadingBtn.disabled).toBe(true);
    fireEvent.submit(form);
    expect(authMock.login).toHaveBeenCalledTimes(1);

    resolveLogin({ id: "u1", email: "recruiter.a@matchajob.vn", role: "employer" });
    expect(await screen.findByText("Employer Workspace")).toBeTruthy();
    expect(localStorage.getItem(REMEMBERED_EMAIL_KEY)).toBe("recruiter.a@matchajob.vn");
  });

  it("nút Tiếp tục với Google không giả lập đăng nhập thành công và thông báo rõ trạng thái OAuth; hỗ trợ callback select_role", async () => {
    renderLogin();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục với Google" }));
    expect(authMock.login).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("chưa được kích hoạt");

    // Chuyển luồng chọn vai trò nếu backend OAuth trả oauth=select_role
    renderLogin("/login?oauth=select_role");
    expect(await screen.findByText("Role Select Page")).toBeTruthy();
  });
});
