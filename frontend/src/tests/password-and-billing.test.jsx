import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const authApiMock = vi.hoisted(() => ({
  changePassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmPasswordReset: vi.fn(),
  register: vi.fn(),
  logout: vi.fn()
}));

const authContextMock = vi.hoisted(() => ({
  user: {
    id: "emp-new-1",
    email: "new-hr@matchajob.vn",
    name: "New HR",
    role: "employer",
    companyId: "comp-new-1"
  },
  logout: vi.fn()
}));

const showToastMock = vi.hoisted(() => vi.fn());

vi.mock("../services/dataMode", () => ({
  IS_API: false,
  DATA_MODE: "mock",
  TOKEN_KEY: "matchajob_access_token"
}));

vi.mock("../services/authService", () => ({
  authService: authApiMock
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => authContextMock
}));

vi.mock("../context/ToastContext", () => ({
  useToast: () => ({
    showToast: showToastMock
  })
}));

import ChangePasswordModal from "../components/common/ChangePasswordModal";
import ForgotPasswordPage from "../pages/auth/ForgotPasswordPage";
import ResetPasswordPage from "../pages/auth/ResetPasswordPage";
import BillingView from "../pages/employer/views/BillingView";
import RoleSelectPage from "../pages/auth/RoleSelectPage";

const DEFAULT_EMPLOYER_USER = {
  id: "emp-new-1",
  email: "new-hr@matchajob.vn",
  name: "New HR",
  role: "employer",
  companyId: "comp-new-1"
};

describe("Password Management & Subscription Billing Policy", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    authContextMock.user = { ...DEFAULT_EMPLOYER_USER };
  });

  it("ChangePasswordModal kiểm tra mật khẩu hiện tại sai, đổi thành công và hỏi xác nhận đăng xuất các thiết bị khác", async () => {
    const onSuccess = vi.fn();
    const onHide = vi.fn();

    render(
      <MemoryRouter>
        <ChangePasswordModal show onHide={onHide} onSuccess={onSuccess} />
      </MemoryRouter>
    );

    const currentInput = screen.getByLabelText("Mật khẩu hiện tại");
    const newInput = screen.getByLabelText("Mật khẩu mới");
    const confirmInput = screen.getByLabelText("Xác nhận mật khẩu mới");
    const submitBtn = screen.getByRole("button", { name: "Lưu mật khẩu mới" });

    // 1. Mật khẩu hiện tại sai từ Backend
    fireEvent.change(currentInput, { target: { value: "WrongPass1!" } });
    fireEvent.change(newInput, { target: { value: "StrongPass2!" } });
    fireEvent.change(confirmInput, { target: { value: "StrongPass2!" } });
    authApiMock.changePassword.mockRejectedValueOnce({
      status: 400,
      code: "INVALID_CURRENT_PASSWORD",
      message: "Current password is incorrect"
    });
    fireEvent.click(submitBtn);
    expect(await screen.findByText(/Mật khẩu hiện tại không chính xác/i)).toBeTruthy();

    // 2. Đổi thành công -> hiện bước hỏi xác nhận đăng xuất các thiết bị khác
    fireEvent.change(currentInput, { target: { value: "OldPass123!" } });
    authApiMock.changePassword.mockResolvedValueOnce({ message: "Đổi mật khẩu thành công." });
    fireEvent.click(submitBtn);

    await waitFor(() =>
      expect(authApiMock.changePassword).toHaveBeenLastCalledWith({
        currentPassword: "OldPass123!",
        newPassword: "StrongPass2!"
      })
    );

    const confirmPanel = await screen.findByTestId("password-session-confirm");
    expect(confirmPanel.textContent).toContain("đăng xuất các tài khoản / thiết bị khác");
    expect(onHide).not.toHaveBeenCalled();

    // 3. Xác nhận mặc định ("Đăng xuất các thiết bị khác") -> ghi tín hiệu localStorage & đóng modal
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
    expect(localStorage.getItem("matchajob_logout_other_sessions_at")).toBeTruthy();
    expect(onSuccess).toHaveBeenCalledWith(expect.stringMatching(/Đổi mật khẩu thành công/i));
    expect(onHide).toHaveBeenCalled();
  });

  it("ChangePasswordModal cho phép khôi phục mật khẩu ngay trong ứng dụng không cần chuyển sang trang đăng nhập và hỏi xác nhận phiên sau khi đặt lại", async () => {
    const onSuccess = vi.fn();
    const onHide = vi.fn();
    authApiMock.requestPasswordReset.mockResolvedValueOnce({
      message: "OK",
      devResetPath: "/reset-password?token=inapp-token-999&email=new-hr%40matchajob.vn"
    });
    authApiMock.confirmPasswordReset.mockResolvedValueOnce({ ok: true });

    render(
      <MemoryRouter>
        <ChangePasswordModal show onHide={onHide} onSuccess={onSuccess} />
      </MemoryRouter>
    );

    // Chuyển sang chế độ khôi phục mật khẩu ngay trong modal
    fireEvent.click(screen.getByRole("button", { name: /Đặt lại qua email tài khoản/i }));
    expect(screen.getByTestId("inapp-recover-step1")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu khôi phục" }));
    await waitFor(() =>
      expect(authApiMock.requestPasswordReset).toHaveBeenCalledWith({
        email: "new-hr@matchajob.vn"
      })
    );
    expect(await screen.findByTestId("inapp-recover-step2")).toBeTruthy();

    // Đặt mật khẩu mới với mã đã tự nạp từ devResetPath
    fireEvent.change(screen.getByLabelText("Mật khẩu mới"), { target: { value: "RecoveredPass9!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu mới"), { target: { value: "RecoveredPass9!" } });
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đặt lại mật khẩu" }));

    await waitFor(() =>
      expect(authApiMock.confirmPasswordReset).toHaveBeenCalledWith({
        token: "inapp-token-999",
        email: "new-hr@matchajob.vn",
        newPassword: "RecoveredPass9!"
      })
    );

    // Chuyển sang bước xác nhận đăng xuất các thiết bị khác, chọn giữ nguyên các phiên khác
    expect(await screen.findByTestId("password-session-confirm")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Duy trì đăng nhập trên các thiết bị khác/i }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));

    expect(localStorage.getItem("matchajob_logout_other_sessions_at")).toBeNull();
    expect(onSuccess).toHaveBeenCalledWith(expect.stringMatching(/Đặt lại mật khẩu thành công/i));
    expect(onHide).toHaveBeenCalled();
  });

  it("ForgotPasswordPage hiển thị giao diện khôi phục riêng (AuthLayout) cho khách chưa đăng nhập và trả nút devResetPath", async () => {
    authContextMock.user = null;
    authApiMock.requestPasswordReset.mockResolvedValueOnce({
      message: "OK",
      devResetPath: "/reset-password?token=demo-token-abc&email=hr%40matchajob.vn"
    });

    render(
      <MemoryRouter initialEntries={["/forgot-password"]}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<p>Reset Target</p>} />
          <Route path="/login" element={<p>Login Target</p>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByTestId("inapp-security-forgot")).toBeNull();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hr@matchajob.vn" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu" }));

    expect(await screen.findByTestId("forgot-dev-reset-box")).toBeTruthy();
    const resetLink = screen.getByRole("link", { name: /Đặt lại mật khẩu ngay/i });
    expect(resetLink.getAttribute("href")).toBe(
      "/reset-password?token=demo-token-abc&email=hr%40matchajob.vn"
    );
  });

  it("ForgotPasswordPage và ResetPasswordPage hiển thị giao diện trong ứng dụng (không dùng layout đăng nhập) khi người dùng đã đăng nhập", async () => {
    authApiMock.requestPasswordReset.mockResolvedValueOnce({
      message: "OK",
      devResetPath: "/reset-password?token=logged-in-tok&email=new-hr%40matchajob.vn"
    });
    authApiMock.confirmPasswordReset.mockResolvedValueOnce({ ok: true });

    const { unmount } = render(
      <MemoryRouter initialEntries={["/forgot-password"]}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/employer" element={<p>Employer Profile Target</p>} />
        </Routes>
      </MemoryRouter>
    );

    // Đang đăng nhập -> dùng layout in-app, không hiển thị "Quay lại đăng nhập"
    expect(screen.getByTestId("inapp-security-forgot")).toBeTruthy();
    expect(screen.queryByText("Quay lại đăng nhập")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu khôi phục" }));
    await waitFor(() =>
      expect(authApiMock.requestPasswordReset).toHaveBeenCalledWith({
        email: "new-hr@matchajob.vn"
      })
    );

    const continueLink = await screen.findByRole("link", { name: /Tiếp tục đặt mật khẩu mới/i });
    fireEvent.click(continueLink);

    // Chuyển sang ResetPasswordPage in-app
    expect(await screen.findByTestId("inapp-security-reset")).toBeTruthy();
    expect(screen.queryByText("Quay lại đăng nhập")).toBeNull();

    fireEvent.change(screen.getByLabelText("Mật khẩu mới"), { target: { value: "UpdatedPass8!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu mới"), { target: { value: "UpdatedPass8!" } });
    fireEvent.click(screen.getByRole("button", { name: "Cập nhật mật khẩu" }));

    // Sau khi đặt lại thành công -> hiện xác nhận đăng xuất thiết bị khác
    expect(await screen.findByTestId("password-session-confirm")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
    expect(await screen.findByText("Employer Profile Target")).toBeTruthy();
    unmount();
  });

  it("BillingView mặc định gói Starter cho doanh nghiệp mới, chặn hạ gói trực tiếp, giữ nguyên gói khi hủy gia hạn và mở được Chi tiết gói + Chính sách", async () => {
    render(
      <MemoryRouter>
        <BillingView
          company={{ id: "comp-brand-new", name: "Công ty Mới Đăng Ký" }}
          activeJobsCount={0}
          monthlyApplicationsCount={0}
        />
      </MemoryRouter>
    );

    // 1. Mặc định Starter (0đ), không có hóa đơn giả
    expect((await screen.findByTestId("current-plan-name")).textContent).toBe("Starter");
    expect(screen.getByTestId("empty-invoices-state")).toBeTruthy();

    // 2. Mở modal So sánh chi tiết gói và chuyển sang Chính sách
    fireEvent.click(screen.getByRole("button", { name: /So sánh chi tiết gói/i }));
    expect(await screen.findByText(/Chi tiết các gói dịch vụ Nhà tuyển dụng MatchaJob/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Xem Chính sách Thanh toán/i }));
    expect(await screen.findByText(/Điều khoản & Chính sách MatchaJob/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đã hiểu" }));

    // 3. Nâng cấp Starter -> Growth (phải tick đồng ý chính sách mới thanh toán được)
    fireEvent.click(within(screen.getByTestId("plan-card-growth")).getByRole("button", { name: "Nâng cấp lên Growth" }));
    expect(await screen.findByText(/Thanh toán nâng cấp gói Growth/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Xác nhận thanh toán/i }));
    expect(await screen.findByText(/Vui lòng đánh dấu đồng ý với Chính sách/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận thanh toán/i }));

    await waitFor(() =>
      expect(screen.getByTestId("current-plan-name").textContent).toBe("Growth")
    );

    // 4. Sau khi lên Growth: gói Starter bị khóa "Không hỗ trợ hạ gói", hóa đơn thật xuất hiện
    expect(screen.getByRole("button", { name: "Không hỗ trợ hạ gói" }).disabled).toBe(true);
    expect(screen.queryByTestId("empty-invoices-state")).toBeNull();
    expect(screen.getByRole("button", { name: /Xem biên lai/i })).toBeTruthy();

    // 5. Hủy gia hạn tự động -> VẪN GIỮ NGUYÊN gói Growth đến hết chu kỳ, hiển thị nút Bật lại gia hạn
    fireEvent.click(screen.getByRole("button", { name: /Hủy gia hạn tự động/i }));
    expect(await screen.findByText(/Xác nhận hủy gia hạn tự động/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận hủy gia hạn" }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Bật lại gia hạn tự động/i })).toBeTruthy()
    );
    expect(screen.getByTestId("current-plan-name").textContent).toBe("Growth");

    // 6. Bật lại gia hạn tự động thành công
    fireEvent.click(screen.getByRole("button", { name: /Bật lại gia hạn tự động/i }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Hủy gia hạn tự động/i })).toBeTruthy()
    );
  }, 15000);

  it("RoleSelectPage cho phép xem chi tiết gói dịch vụ và điều khoản/chính sách ngay trước khi đăng ký", async () => {
    render(
      <MemoryRouter initialEntries={["/role"]}>
        <RoleSelectPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: /Xem chi tiết gói dịch vụ HR/i }));
    expect(await screen.findByText(/Bảng so sánh quyền lợi chi tiết/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));

    fireEvent.click(screen.getByRole("button", { name: /Điều khoản & Chính sách web/i }));
    expect(await screen.findByText(/Điều khoản & Chính sách MatchaJob/i)).toBeTruthy();
  });
});
