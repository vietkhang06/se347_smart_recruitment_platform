import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const registerMock = vi.hoisted(() => vi.fn());

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({
    login: vi.fn(),
    sessionNotice: "",
    clearSessionNotice: vi.fn()
  })
}));

vi.mock("../services/authService", () => ({
  authService: {
    register: (...args) => registerMock(...args)
  }
}));

import LoginPage from "../pages/auth/LoginPage";
import RoleSelectPage from "../pages/auth/RoleSelectPage";
import RegisterPage from "../pages/auth/RegisterPage";
import { PasswordChecklist } from "../components/auth";

function VerifyLocationProbe() {
  const location = useLocation();
  return <div data-testid="otp-redirect">{JSON.stringify(location.state)}</div>;
}

function renderAuthFlow(initialEntries = ["/login"]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/role" element={<RoleSelectPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyLocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("Prompt 03 — Chọn vai trò, PasswordChecklist & Đăng ký Ứng viên", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("phím mũi tên đổi vai trò, focus và đích đăng ký", () => {
    renderAuthFlow(["/role"]);
    const candidate = screen.getByRole("radio", { name: "Ứng viên" });
    const employer = screen.getByRole("radio", { name: "Nhà tuyển dụng" });
    candidate.focus();
    fireEvent.keyDown(candidate, { key: "ArrowRight" });
    expect(document.activeElement).toBe(employer);
    expect(employer.getAttribute("aria-checked")).toBe("true");
    expect(candidate.tabIndex).toBe(-1);
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    expect(screen.getByRole("heading", { name: "Thông tin người đăng ký" })).toBeTruthy();
  });

  it("luồng hoàn chỉnh Login → Chọn vai trò (click card không chuyển ngay) → Tiếp tục → Đăng ký ứng viên", () => {
    const { container } = renderAuthFlow(["/login"]);

    // 1. Từ Login bấm Đăng ký ngay -> sang màn hình Chọn vai trò
    fireEvent.click(screen.getByRole("link", { name: "Đăng ký ngay" }));
    expect(
      screen.getByRole("heading", { name: "Bạn tham gia MatchaJob với vai trò nào?" })
    ).toBeTruthy();
    expect(screen.getByText("Chọn loại tài khoản phù hợp với nhu cầu của bạn.")).toBeTruthy();

    const continueBtn = screen.getByRole("button", { name: "Tiếp tục" });
    expect(continueBtn.disabled).toBe(true);

    // 2. Click card Ứng viên -> selected rõ ràng, KHÔNG chuyển trang ngay
    const candidateCard = screen.getByRole("radio", { name: /Ứng viên/i });
    fireEvent.click(candidateCard);
    expect(candidateCard.getAttribute("aria-checked")).toBe("true");
    expect(candidateCard.className).toContain("is-selected");
    expect(continueBtn.disabled).toBe(false);
    expect(screen.queryByRole("heading", { name: "Tạo tài khoản ứng viên" })).toBeNull();

    // 3. Bấm Tiếp tục -> sang Đăng ký Ứng viên với animation slide ngang và nội dung panel trái chuẩn
    fireEvent.click(continueBtn);
    expect(screen.getByRole("heading", { name: "Tạo tài khoản ứng viên" })).toBeTruthy();
    expect(
      screen.getByText("Một tài khoản để khám phá việc phù hợp, tạo hồ sơ của riêng bạn hoặc kết nối với ứng viên tiềm năng.")
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Hành trình mới. Rất hợp với bạn.", level: 1 })
    ).toBeTruthy();
    expect(container.querySelector(".auth-transition--form-forward")).toBeTruthy();

    // Không thêm các trường hồ sơ ngoài phạm vi (SĐT, ngày sinh, địa chỉ, CV, kinh nghiệm, học vấn)
    expect(screen.queryByLabelText(/Số điện thoại/i)).toBeNull();
    expect(screen.queryByLabelText(/Ngày sinh/i)).toBeNull();
    expect(screen.queryByLabelText(/Địa chỉ(?! Email)/i)).toBeNull();
    expect(screen.queryByLabelText(/Kinh nghiệm/i)).toBeNull();
  });

  it("PasswordChecklist cập nhật trực tiếp đủ 5 tiêu chí bảo mật", () => {
    const { container, rerender } = render(<PasswordChecklist password="" />);
    expect(container.querySelectorAll('[data-met="true"]')).toHaveLength(0);

    rerender(<PasswordChecklist password="ab" />);
    expect(container.querySelector('[data-rule="hasLowercase"]').getAttribute("data-met")).toBe("true");
    expect(container.querySelector('[data-rule="minLength"]').getAttribute("data-met")).toBe("false");

    rerender(<PasswordChecklist password="Abcd1234!" />);
    expect(container.querySelectorAll('[data-met="true"]')).toHaveLength(5);
  });

  it("Xác nhận mật khẩu không báo lỗi sớm, báo khớp khi đúng và kiểm tra lại ngay khi sửa mật khẩu gốc", () => {
    renderAuthFlow(["/register?role=candidate"]);

    const pwInput = screen.getByLabelText("Mật khẩu");
    const confirmInput = screen.getByLabelText("Xác nhận mật khẩu");

    // Gõ mật khẩu ban đầu, chưa chạm vào Xác nhận mật khẩu -> KHÔNG báo lỗi sớm
    fireEvent.change(pwInput, { target: { value: "Matcha123!" } });
    expect(screen.queryByText(/chưa trùng khớp/i)).toBeNull();

    // Nhập sai xác nhận -> báo lỗi ngay dưới input
    fireEvent.change(confirmInput, { target: { value: "Matcha123" } });
    expect(screen.getByText("Mật khẩu xác nhận chưa trùng khớp.")).toBeTruthy();

    // Nhập khớp -> hiển thị trạng thái thành công
    fireEvent.change(confirmInput, { target: { value: "Matcha123!" } });
    expect(screen.getByText("Mật khẩu xác nhận trùng khớp.")).toBeTruthy();

    // Chỉnh sửa lại mật khẩu ban đầu -> lập tức kiểm tra lại và báo lỗi không khớp
    fireEvent.change(pwInput, { target: { value: "Matcha123!@" } });
    expect(screen.getByText("Mật khẩu xác nhận chưa trùng khớp.")).toBeTruthy();
  });

  it("khi người dùng đổi vai trò qua lại, dữ liệu chung (họ tên, email, mật khẩu) không bị mất", () => {
    renderAuthFlow(["/register?role=candidate"]);

    fireEvent.change(screen.getByLabelText("Họ và tên"), { target: { value: "Trần Minh Quân" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "quan@example.com" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "Matcha123!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "Matcha123!" } });

    // Không còn thanh pill "Vai trò / Đổi vai trò"; sử dụng nút Quay lại để về bước chọn vai trò
    expect(screen.queryByRole("button", { name: "Đổi vai trò" })).toBeNull();
    expect(screen.queryByText(/Vai trò: Ứng viên/i)).toBeNull();

    // Quay lại đổi vai trò sang Nhà tuyển dụng rồi quay lại Ứng viên
    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    fireEvent.click(screen.getByRole("radio", { name: /Nhà tuyển dụng/i }));
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    expect(screen.queryByRole("button", { name: "Đổi vai trò" })).toBeNull();
    expect(screen.getByLabelText("Email").value).toBe("quan@example.com");
    expect(screen.getByLabelText(/Họ và tên HR/i).value).toBe("Trần Minh Quân");

    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    fireEvent.click(screen.getByRole("radio", { name: /Ứng viên/i }));
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    expect(screen.getByLabelText("Họ và tên").value).toBe("Trần Minh Quân");
    expect(screen.getByLabelText("Email").value).toBe("quan@example.com");
    expect(screen.getByLabelText("Mật khẩu").value).toBe("Matcha123!");
    expect(screen.getByLabelText("Xác nhận mật khẩu").value).toBe("Matcha123!");
  });

  it("Google Registration: không giả lập OAuth, và khi có dữ liệu từ Google OAuth thì ẩn mật khẩu nhưng vẫn yêu cầu đồng ý điều khoản", () => {
    const first = renderAuthFlow(["/register?role=candidate"]);
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục với Google" }));
    expect(registerMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("chưa được kích hoạt");
    first.unmount();

    // Giả lập điều hướng trả về sau callback Google OAuth thật (truyền profile + handler)
    const onComplete = vi.fn().mockResolvedValue({ message: "Đăng ký Google hoàn tất." });
    renderAuthFlow([
      {
        pathname: "/register",
        search: "?role=candidate",
        state: {
          googleProfile: {
            provider: "google",
            name: "Lê Thu Hà",
            email: "thuha@gmail.com",
            onComplete
          }
        }
      }
    ]);

    expect(screen.getByLabelText("Họ và tên").value).toBe("Lê Thu Hà");
    expect(screen.getByLabelText("Email").value).toBe("thuha@gmail.com");
    // Không yêu cầu mật khẩu hay xác nhận mật khẩu khi đăng ký bằng Google
    const googleForm = screen.getByLabelText("Email").closest("form");
    expect(googleForm.querySelector("#register-password")).toBeNull();
    expect(googleForm.querySelector("#register-confirm-password")).toBeNull();

    // Chưa tick điều khoản -> chặn gửi
    fireEvent.submit(googleForm);
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByText(/Vui lòng đồng ý với Điều khoản dịch vụ/i)).toBeTruthy();

    // Tick điều khoản -> cho phép hoàn tất qua handler thật
    fireEvent.click(googleForm.querySelector("#reg-terms"));
    fireEvent.submit(googleForm);
    expect(onComplete).toHaveBeenCalledWith({
      email: "thuha@gmail.com",
      name: "Lê Thu Hà",
      role: "candidate",
      acceptedTerms: true
    });
  });

  it("đăng ký Candidate pending_verification chuyển đến OTP đúng email và role (không thử đăng nhập ngay)", async () => {
    registerMock.mockResolvedValueOnce({
      status: "pending_verification",
      is_verified: false,
      message: "User registered successfully"
    });
    renderAuthFlow(["/register?role=candidate"]);
    fireEvent.change(screen.getByLabelText("Họ và tên"), { target: { value: "Nguyễn An" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "PENDING@EXAMPLE.COM" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "Matcha123!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "Matcha123!" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByLabelText("Email").closest("form"));

    const probe = await screen.findByTestId("otp-redirect");
    const routeState = JSON.parse(probe.textContent);
    expect(routeState).toMatchObject({
      email: "pending@example.com",
      role: "candidate",
      fromRegister: true,
      sharedDraft: { email: "pending@example.com", name: "Nguyễn An" }
    });
    expect(registerMock).toHaveBeenCalledWith(expect.objectContaining({
      email: "pending@example.com",
      name: "Nguyễn An",
      role: "candidate"
    }));
  });

  it("đăng ký ứng viên với email đã tồn tại (409 EMAIL_ALREADY_EXISTS) báo lỗi tiếng Việt rõ ràng, focus ô Email và hiện link Đăng nhập ngay; đăng ký thành công tự chuyển về /login", async () => {
    registerMock
      .mockRejectedValueOnce({
        status: 409,
        code: "EMAIL_ALREADY_EXISTS",
        message: "Email is already registered"
      })
      .mockResolvedValueOnce({ message: "User registered successfully" });

    renderAuthFlow(["/register?role=candidate"]);

    fireEvent.change(screen.getByLabelText("Họ và tên"), { target: { value: "Huỳnh Long Bảo Khanh" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "existing@gmail.com" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "Matcha123!" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "Matcha123!" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.submit(screen.getByLabelText("Email").closest("form"));

    // 1. Trùng email -> thông báo tiếng Việt rõ ràng, không hiện tiếng Anh thô, highlight + focus ô Email
    const dupAlert = await screen.findByRole("alert");
    expect(dupAlert.textContent).toContain("Email đã tồn tại trên hệ thống MatchaJob");
    expect(dupAlert.textContent).not.toContain("Email is already registered");
    expect(screen.getByRole("link", { name: "Đăng nhập ngay" }).getAttribute("href")).toBe("/login");
    expect(screen.getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByLabelText("Email"));
    });

    // 2. Đổi sang email mới và gửi lại -> tự chuyển sang màn hình Đăng nhập với email điền sẵn & banner tiếng Việt
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "new.candidate@gmail.com" } });
    fireEvent.submit(screen.getByLabelText("Email").closest("form"));

    expect(await screen.findByRole("heading", { name: "Đăng nhập", level: 2 })).toBeTruthy();
    expect(screen.getByLabelText("Email").value).toBe("new.candidate@gmail.com");
    const successBanner = screen.getByTestId("register-success-notice");
    expect(successBanner.textContent).toContain("Đăng ký tài khoản ứng viên thành công");
    expect(successBanner.textContent).not.toContain("User registered successfully");
  });
});
