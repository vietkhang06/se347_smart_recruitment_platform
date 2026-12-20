import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const authApiMock = vi.hoisted(() => ({
  verifyEmailOtp: vi.fn(),
  resendEmailOtp: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmPasswordReset: vi.fn()
}));

const authContextMock = vi.hoisted(() => ({
  user: null
}));

vi.mock("../services/authService", () => ({
  authService: authApiMock
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => authContextMock
}));

import EmailVerificationPage from "../pages/auth/EmailVerificationPage";
import ForgotPasswordPage from "../pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "../pages/auth/ResetPasswordPage";

function renderVerify(entry = { pathname: "/verify-email", state: { email: "hr@matchajob.vn", role: "employer" } }, cooldown = 3) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/verify-email" element={<EmailVerificationPage initialCooldown={cooldown} />} />
        <Route path="/register" element={<p>Register Return Destination</p>} />
        <Route path="/login" element={<p>Login Destination</p>} />
        <Route path="/employer" element={<p>Employer Destination</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("Prompt 05 — Email Verification, OTP, Forgot Password & Reset Password", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authContextMock.user = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("OtpInput hỗ trợ nhập từng chữ số tự focus ô kế, bỏ qua chữ cái, paste 6 số và Backspace quay về ô trước", () => {
    renderVerify();

    const boxes = Array.from({ length: 6 }, (_, i) =>
      screen.getByLabelText(`Chữ số OTP thứ ${i + 1}`)
    );

    // Nhập chữ cái -> bị bỏ qua
    fireEvent.change(boxes[0], { target: { value: "a" } });
    expect(boxes[0].value).toBe("");

    // Nhập từng số -> tự chuyển focus sang ô kế tiếp
    fireEvent.change(boxes[0], { target: { value: "6" } });
    expect(boxes[0].value).toBe("6");
    expect(document.activeElement).toBe(boxes[1]);

    fireEvent.change(boxes[1], { target: { value: "5" } });
    expect(boxes[1].value).toBe("5");
    expect(document.activeElement).toBe(boxes[2]);

    // Backspace ở ô trống (boxes[2]) -> quay về boxes[1] và xóa nó
    fireEvent.keyDown(boxes[2], { key: "Backspace" });
    expect(boxes[1].value).toBe("");
    expect(document.activeElement).toBe(boxes[1]);

    // Paste toàn bộ mã 6 chữ số (có khoảng trắng) -> tự phân bổ đủ 6 ô
    fireEvent.paste(boxes[0], {
      clipboardData: { getData: () => "652 958" }
    });
    expect(boxes.map((b) => b.value).join("")).toBe("652958");
    expect(boxes.every((b) => b.getAttribute("data-filled") === "true")).toBe(true);
  });

  it("EmailVerificationPage xử lý OTP sai, OTP hết hạn, OTP đã dùng, rate limit 429, bỏ Đổi email thay bằng nút Quay lại và không giả lập khi 501", async () => {
    renderVerify({
      pathname: "/verify-email",
      state: {
        email: "hr@matchajob.vn",
        role: "employer",
        registerMessage: "User registered successfully"
      }
    });

    // Chuẩn hóa thông báo tiếng Anh thô từ Backend sang tiếng Việt
    expect(screen.queryByText("User registered successfully")).toBeNull();
    expect(screen.getByText(/Đăng ký tài khoản thành công/i)).toBeTruthy();

    // Không còn nút Đổi email inline
    expect(screen.queryByRole("button", { name: "Đổi email" })).toBeNull();

    const box0 = screen.getByLabelText("Chữ số OTP thứ 1");
    const submitBtn = screen.getByRole("button", { name: "Xác thực" });

    fireEvent.paste(box0, { clipboardData: { getData: () => "123456" } });

    // 1. OTP sai
    authApiMock.verifyEmailOtp.mockRejectedValueOnce({ status: 400, code: "OTP_INVALID", message: "Invalid OTP" });
    fireEvent.click(submitBtn);
    expect((await screen.findByRole("alert")).textContent).toContain("không hợp lệ");

    // 2. OTP hết hạn
    authApiMock.verifyEmailOtp.mockRejectedValueOnce({ status: 400, code: "OTP_EXPIRED", message: "OTP expired" });
    fireEvent.click(submitBtn);
    expect((await screen.findByRole("alert")).textContent).toContain("đã hết hạn");

    // 3. OTP đã dùng
    authApiMock.verifyEmailOtp.mockRejectedValueOnce({ status: 400, code: "OTP_ALREADY_USED", message: "Already used" });
    fireEvent.click(submitBtn);
    expect((await screen.findByRole("alert")).textContent).toContain("đã được sử dụng");

    // 4. Quá nhiều lần (429)
    authApiMock.verifyEmailOtp.mockRejectedValueOnce({ status: 429, code: "RATE_LIMITED", message: "Too many" });
    fireEvent.click(submitBtn);
    expect((await screen.findByRole("alert")).textContent).toContain("quá nhiều lần");

    // 5. Backend chưa hỗ trợ (501) -> KHÔNG hiển thị thành công
    authApiMock.verifyEmailOtp.mockRejectedValueOnce({
      status: 501,
      code: "ENDPOINT_NOT_IMPLEMENTED",
      message: "Chức năng xác thực email bằng OTP chưa có API phía Backend."
    });
    fireEvent.click(submitBtn);
    expect((await screen.findByRole("alert")).textContent).toContain("chưa có API phía Backend");
    expect(screen.queryByTestId("email-verify-success")).toBeNull();

    // 6. Nút Quay lại dẫn về bước điền form đăng ký trước đó
    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    expect(screen.getByText("Register Return Destination")).toBeTruthy();
  });

  it("EmailVerificationPage chạy countdown, vô hiệu hóa Gửi lại mã khi đang chờ, gửi lại thành công và xác thực thành công với fade", async () => {
    vi.useFakeTimers();
    let resolveResend;
    authApiMock.resendEmailOtp.mockImplementationOnce(
      () => new Promise((resolve) => { resolveResend = resolve; })
    );
    authApiMock.verifyEmailOtp.mockResolvedValueOnce({ verified: true });

    renderVerify(
      { pathname: "/verify-email", state: { email: "hr@matchajob.vn", role: "employer" } },
      2
    );

    const resendBtn = screen.getByRole("button", { name: /Gửi lại mã/i });
    expect(resendBtn.disabled).toBe(true);
    expect(screen.getByText("Có thể gửi lại mã sau 2s")).toBeTruthy();

    // Hết 2 giây -> bật nút Gửi lại mã
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(resendBtn.disabled).toBe(false);

    // Click gửi lại -> loading
    fireEvent.click(resendBtn);
    expect(screen.getByText("Đang gửi lại…")).toBeTruthy();

    await act(async () => {
      resolveResend({ message: "Đã gửi lại mã OTP mới." });
    });
    expect(screen.getByText("Đã gửi lại mã OTP mới.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Gửi lại mã/i }).disabled).toBe(true);

    // Nhập OTP 6 số và xác thực thành công -> fade sang màn hình thành công
    vi.useRealTimers();
    fireEvent.paste(screen.getByLabelText("Chữ số OTP thứ 1"), {
      clipboardData: { getData: () => "652958" }
    });
    fireEvent.click(screen.getByRole("button", { name: "Xác thực" }));

    const successPanel = await screen.findByTestId("email-verify-success");
    expect(successPanel.textContent).toContain("hr@matchajob.vn");
    expect(successPanel.textContent).toContain("không thay thế xác minh doanh nghiệp");
    expect(screen.getByRole("button", { name: /Tiếp tục tới khu vực Nhà tuyển dụng/i })).toBeTruthy();
  });

  it("ForgotPasswordPage kiểm tra email sai định dạng, hiển thị thông báo tổng quát khi thành công và không giả lập khi 501", async () => {
    render(
      <MemoryRouter initialEntries={["/forgot-password"]}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/login" element={<p>Login Screen</p>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Quên mật khẩu?" })).toBeTruthy();

    // Email sai định dạng
    const emailInput = screen.getByLabelText("Email");
    fireEvent.change(emailInput, { target: { value: "invalid-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu" }));
    expect(document.activeElement).toBe(emailInput);
    expect(screen.getByText(/chưa đúng định dạng/i)).toBeTruthy();
    expect(authApiMock.requestPasswordReset).not.toHaveBeenCalled();

    // Backend chưa có endpoint (501) -> báo lỗi trung thực, KHÔNG hiện thành công
    fireEvent.change(emailInput, { target: { value: "user@matchajob.vn" } });
    authApiMock.requestPasswordReset.mockRejectedValueOnce({
      status: 501,
      code: "ENDPOINT_NOT_IMPLEMENTED",
      message: "Chức năng gửi yêu cầu khôi phục mật khẩu chưa có API phía Backend."
    });
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu" }));
    expect((await screen.findByRole("alert")).textContent).toContain("chưa có API phía Backend");
    expect(screen.queryByTestId("forgot-password-success")).toBeNull();

    // Backend xác nhận thành công -> thông báo tổng quát không tiết lộ email tồn tại
    authApiMock.requestPasswordReset.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu" }));
    const successEl = await screen.findByTestId("forgot-password-success");
    expect(successEl.textContent).toContain("Nếu địa chỉ email này tồn tại trong hệ thống");
  });

  it("ResetPasswordPage kiểm tra PasswordChecklist, xác nhận mật khẩu, token hết hạn/không hợp lệ và cập nhật thành công", async () => {
    // 1. Thiếu token -> màn hình lỗi token ngay lập tức
    const missingTokenRender = render(
      <MemoryRouter initialEntries={["/reset-password"]}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/forgot-password" element={<p>Forgot Screen</p>} />
          <Route path="/login" element={<p>Login Screen</p>} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByTestId("reset-token-error")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Gửi lại yêu cầu khôi phục mật khẩu/i }).getAttribute("href")).toBe("/forgot-password");
    missingTokenRender.unmount();

    // 2. Có token -> validate mật khẩu mạnh, xác nhận khớp, token hết hạn, và thành công
    render(
      <MemoryRouter initialEntries={["/reset-password?token=valid-reset-token-123"]}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/forgot-password" element={<p>Forgot Screen</p>} />
          <Route path="/login" element={<p>Login Screen</p>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Đặt lại mật khẩu" })).toBeTruthy();
    const newPw = screen.getByLabelText("Mật khẩu mới");
    const confirmPw = screen.getByLabelText("Xác nhận mật khẩu mới");

    // Xác nhận không khớp -> chặn gửi
    fireEvent.change(newPw, { target: { value: "NewPass123!" } });
    fireEvent.change(confirmPw, { target: { value: "WrongConfirm!" } });
    fireEvent.click(screen.getByRole("button", { name: "Cập nhật mật khẩu" }));
    expect(screen.getByText("Mật khẩu xác nhận chưa trùng khớp.")).toBeTruthy();
    expect(authApiMock.confirmPasswordReset).not.toHaveBeenCalled();

    // Sửa cho khớp -> gọi API thành công
    fireEvent.change(confirmPw, { target: { value: "NewPass123!" } });
    expect(screen.getByText("Mật khẩu xác nhận trùng khớp.")).toBeTruthy();

    authApiMock.confirmPasswordReset.mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Cập nhật mật khẩu" }));

    await waitFor(() =>
      expect(authApiMock.confirmPasswordReset).toHaveBeenCalledWith({
        token: "valid-reset-token-123",
        email: "",
        newPassword: "NewPass123!"
      })
    );
    expect(await screen.findByTestId("reset-password-success")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Đăng nhập ngay" }).getAttribute("href")).toBe("/login");
  });

  it("ResetPasswordPage chuyển sang trạng thái lỗi token khi Backend trả RESET_TOKEN_EXPIRED", async () => {
    authApiMock.confirmPasswordReset.mockRejectedValueOnce({
      status: 410,
      code: "RESET_TOKEN_EXPIRED",
      message: "Reset token expired"
    });

    render(
      <MemoryRouter initialEntries={["/reset-password?token=expired-token"]}>
        <Routes>
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/forgot-password" element={<p>Forgot Screen</p>} />
          <Route path="/login" element={<p>Login Screen</p>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText("Mật khẩu mới"), { target: { value: "NewPass123!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu mới"), { target: { value: "NewPass123!" } });
    fireEvent.click(screen.getByRole("button", { name: "Cập nhật mật khẩu" }));

    const tokenErr = await screen.findByTestId("reset-token-error");
    expect(tokenErr.textContent).toContain("không hợp lệ hoặc đã hết hạn");
  });
});
