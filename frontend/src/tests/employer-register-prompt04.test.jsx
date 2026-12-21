import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const registerMock = vi.hoisted(() => vi.fn());

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  DATA_MODE: "api",
  TOKEN_KEY: "matchajob_access_token"
}));

vi.mock("../services/authService", () => ({
  authService: {
    register: (...args) => registerMock(...args)
  }
}));

import RegisterPage, { PENDING_EMPLOYER_ONBOARDING_KEY } from "../pages/auth/RegisterPage";
import EmailVerificationPage from "../pages/auth/EmailVerificationPage";

function renderEmployerRegister(entry = "/register?role=employer") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<EmailVerificationPage />} />
        <Route path="/login" element={<p>Login Screen</p>} />
        <Route path="/role" element={<p>Role Select Screen</p>} />
      </Routes>
    </MemoryRouter>
  );
}

function fillValidStep1() {
  fireEvent.change(screen.getByLabelText("Họ và tên HR"), { target: { value: "Trần Thu Trang" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hr@matchajob.vn" } });
  fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "MatchaHR123!" } });
  fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "MatchaHR123!" } });
}

function selectCompanySize(optionLabel) {
  fireEvent.click(screen.getByRole("combobox", { name: "Quy mô doanh nghiệp" }));
  // Placeholder hướng dẫn không bao giờ nằm trong danh sách lựa chọn
  expect(screen.queryByRole("option", { name: "Chọn quy mô doanh nghiệp" })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: optionLabel }));
}

describe("Prompt 04 — Luồng Đăng ký Nhà tuyển dụng 2 bước", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("Step 1 validate trường bắt buộc, mật khẩu yếu, xác nhận không khớp, focus trường sai đầu tiên và không chuyển bước", () => {
    renderEmployerRegister();

    expect(screen.getByRole("heading", { name: "Thông tin người đăng ký" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Tìm kiếm nhân tài, xây dựng đội ngũ." })
    ).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");

    // 1. Bỏ trống tất cả -> focus Họ và tên HR, ở lại Step 1, không gọi API
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Họ và tên HR"));
    expect(screen.queryByRole("heading", { name: "Doanh nghiệp của bạn" })).toBeNull();
    expect(registerMock).not.toHaveBeenCalled();

    // 2. Nhập tên + email hợp lệ nhưng mật khẩu thiếu ký tự đặc biệt & xác nhận không khớp
    fireEvent.change(screen.getByLabelText("Họ và tên HR"), { target: { value: "Trần Thu Trang" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "hr@matchajob.vn" } });
    fireEvent.change(screen.getByLabelText("Mật khẩu"), { target: { value: "WeakPass123" } });
    fireEvent.change(screen.getByLabelText("Xác nhận mật khẩu"), { target: { value: "Mismatch123" } });
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    expect(document.activeElement).toBe(screen.getByLabelText("Mật khẩu"));
    expect(screen.getByText(/đáp ứng đầy đủ các tiêu chí bảo mật/i)).toBeTruthy();
    expect(screen.getByText("Mật khẩu xác nhận chưa trùng khớp.")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Doanh nghiệp của bạn" })).toBeNull();
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("chuyển Step 1 -> Step 2 (slide forward), quay lại Step 2 -> Step 1 (slide backward) bảo toàn trọn vẹn dữ liệu và không gọi API sớm", () => {
    const { container } = renderEmployerRegister();
    fillValidStep1();

    // Step 1 -> Step 2 (KHÔNG gọi API tạo tài khoản ở Step 1)
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    expect(registerMock).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Doanh nghiệp của bạn" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Đưa doanh nghiệp đến gần nhân tài." })
    ).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
    expect(container.querySelector(".auth-transition--form-forward")).toBeTruthy();

    // Bước 1 là completed, Bước 2 là active
    const stepItems = container.querySelectorAll(".auth-step-item");
    expect(stepItems[0].getAttribute("data-step-state")).toBe("completed");
    expect(stepItems[1].getAttribute("data-step-state")).toBe("active");

    // Không chứa các trường ngoài phạm vi (Mã số thuế, Giấy phép, Ngân hàng, Đại diện pháp luật)
    expect(screen.queryByLabelText(/Mã số thuế/i)).toBeNull();
    expect(screen.queryByLabelText(/Giấy phép/i)).toBeNull();
    expect(screen.queryByLabelText(/Ngân hàng/i)).toBeNull();
    expect(screen.queryByLabelText(/đại diện pháp luật/i)).toBeNull();

    // Nhập dữ liệu Step 2 rồi nhấn Quay lại
    fireEvent.change(screen.getByLabelText("Tên doanh nghiệp"), { target: { value: "MatchaTech Vietnam" } });
    fireEvent.change(screen.getByLabelText("Số điện thoại liên hệ"), { target: { value: "0912345678" } });
    fireEvent.change(screen.getByLabelText("Địa chỉ doanh nghiệp"), { target: { value: "123 Lê Lợi, Q1, TP. HCM" } });
    selectCompanySize("50 – 150 nhân sự");

    fireEvent.click(screen.getByRole("button", { name: "Quay lại" }));
    expect(container.querySelector(".auth-transition--form-backward")).toBeTruthy();
    expect(registerMock).not.toHaveBeenCalled();

    // Dữ liệu Step 1 được giữ nguyên 100%
    expect(screen.getByLabelText("Họ và tên HR").value).toBe("Trần Thu Trang");
    expect(screen.getByLabelText("Email").value).toBe("hr@matchajob.vn");
    expect(screen.getByLabelText("Mật khẩu").value).toBe("MatchaHR123!");
    expect(screen.getByLabelText("Xác nhận mật khẩu").value).toBe("MatchaHR123!");

    // Tiến lại Step 2 -> dữ liệu Step 2 cũng được bảo toàn
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    expect(screen.getByLabelText("Tên doanh nghiệp").value).toBe("MatchaTech Vietnam");
    expect(screen.getByLabelText("Số điện thoại liên hệ").value).toBe("0912345678");
    expect(screen.getByLabelText("Địa chỉ doanh nghiệp").value).toBe("123 Lê Lợi, Q1, TP. HCM");
    expect(screen.getByRole("combobox", { name: "Quy mô doanh nghiệp" }).textContent).toContain("50 – 150 nhân sự");
  });

  it("Step 2 kiểm tra số điện thoại sai/ký tự không hợp lệ, website sai định dạng, địa chỉ & quy mô bắt buộc", () => {
    renderEmployerRegister();
    fillValidStep1();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    // Bỏ trống Step 2 -> focus Tên doanh nghiệp
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));
    expect(document.activeElement).toBe(screen.getByLabelText("Tên doanh nghiệp"));
    expect(registerMock).not.toHaveBeenCalled();

    // SĐT chứa ký tự không hợp lệ & Website sai URL
    fireEvent.change(screen.getByLabelText("Tên doanh nghiệp"), { target: { value: "MatchaTech" } });
    fireEvent.change(screen.getByLabelText("Số điện thoại liên hệ"), { target: { value: "09123abc78" } });
    fireEvent.change(screen.getByLabelText(/Website doanh nghiệp/i), { target: { value: "ftp://bad-site" } });
    fireEvent.change(screen.getByLabelText("Địa chỉ doanh nghiệp"), { target: { value: "123 Lê Lợi, Q1, TP. HCM" } });
    selectCompanySize("1 – 49 nhân sự");
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));

    expect(document.activeElement).toBe(screen.getByLabelText("Số điện thoại liên hệ"));
    expect(screen.getByText(/ký tự không hợp lệ/i)).toBeTruthy();
    expect(screen.getByText(/Website doanh nghiệp không đúng định dạng URL/i)).toBeTruthy();
    expect(registerMock).not.toHaveBeenCalled();
  });

  it("submit thành công có loading state, chống submit lặp, lưu nháp và chuyển sang màn hình Email Verification; API lỗi hiển thị rõ ràng", async () => {
    let resolveRegister;
    registerMock
      .mockRejectedValueOnce({
        status: 409,
        code: "EMAIL_ALREADY_EXISTS",
        message: "Email is already registered"
      })
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRegister = resolve; }));

    renderEmployerRegister();
    fillValidStep1();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));

    fireEvent.change(screen.getByLabelText("Tên doanh nghiệp"), { target: { value: "MatchaTech Vietnam" } });
    fireEvent.change(screen.getByLabelText("Số điện thoại liên hệ"), { target: { value: "+84912345678" } });
    fireEvent.change(screen.getByLabelText(/Website doanh nghiệp/i), { target: { value: "https://matchatech.vn" } });
    fireEvent.change(screen.getByLabelText("Địa chỉ doanh nghiệp"), { target: { value: "Tầng 5, 123 Nguyễn Huệ, TP. HCM" } });
    selectCompanySize("150 – 500 nhân sự");

    // 1. API lỗi 409 trùng email -> thông báo tiếng Việt rõ ràng kèm nút quay về Bước 1 đổi email & link đăng nhập
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));
    const dupAlert = await screen.findByRole("alert");
    expect(dupAlert.textContent).toContain("Email đã tồn tại");
    expect(dupAlert.textContent).toContain("hr@matchajob.vn");
    expect(dupAlert.textContent).not.toContain("Email is already registered");
    expect(screen.getByRole("button", { name: /Đổi email ở Bước 1/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Đăng nhập ngay" }).getAttribute("href")).toBe("/login");
    expect(screen.getByRole("button", { name: "Hoàn tất đăng ký" }).disabled).toBe(false);

    // 2. Submit lại -> loading state & chống gửi lặp
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));
    const loadingBtn = await screen.findByRole("button", { name: "Đang đăng ký…" });
    expect(loadingBtn.disabled).toBe(true);
    fireEvent.submit(loadingBtn.closest("form"));
    expect(registerMock).toHaveBeenCalledTimes(2);

    // 3. Thành công -> chuyển sang trang Email Verification (/verify-email), lưu nháp, không tự login
    resolveRegister({ message: "Tài khoản đã tạo. Vui lòng xác thực email." });
    expect(
      await screen.findByRole("heading", { name: "Xác thực địa chỉ Email" })
    ).toBeTruthy();
    expect(screen.getByText("hr@matchajob.vn")).toBeTruthy();
    expect(screen.getByText(/chưa xác thực email/i)).toBeTruthy();
    expect(screen.getByText(/xác minh pháp lý doanh nghiệp và phân quyền tài khoản/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Quay lại đăng nhập" }).getAttribute("href")).toBe("/login");

    const draft = JSON.parse(sessionStorage.getItem(PENDING_EMPLOYER_ONBOARDING_KEY));
    expect(draft.size).toBe("150-500");
    expect(draft.address).toBe("Tầng 5, 123 Nguyễn Huệ, TP. HCM");
  });

  it("Google OAuth cho HR: không giả lập thành công, và sau xác thực Google thì bỏ qua password nhưng vẫn bắt buộc hoàn thành Step 2", async () => {
    const first = renderEmployerRegister();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục với Google" }));
    expect(registerMock).not.toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain("chưa được kích hoạt");
    first.unmount();

    const onComplete = vi.fn().mockResolvedValue({ message: "Đã gửi email xác thực doanh nghiệp." });
    renderEmployerRegister({
      pathname: "/register",
      search: "?role=employer",
      state: {
        googleProfile: {
          provider: "google",
          name: "Phạm Gia Bảo",
          email: "bao.hr@company.vn",
          onComplete
        }
      }
    });

    // Step 1: tự điền tên + email, KHÔNG yêu cầu password & confirm password
    expect(screen.getByLabelText("Họ và tên HR").value).toBe("Phạm Gia Bảo");
    expect(screen.getByLabelText("Email").value).toBe("bao.hr@company.vn");
    expect(document.getElementById("register-password")).toBeNull();
    expect(document.getElementById("register-confirm-password")).toBeNull();

    // Bắt buộc đi tiếp sang Step 2
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    expect(screen.getByRole("heading", { name: "Doanh nghiệp của bạn" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Tên doanh nghiệp"), { target: { value: "BaoTech Corp" } });
    fireEvent.change(screen.getByLabelText("Số điện thoại liên hệ"), { target: { value: "0987654321" } });
    fireEvent.change(screen.getByLabelText("Địa chỉ doanh nghiệp"), { target: { value: "88 Đồng Khởi, Q1, TP. HCM" } });
    selectCompanySize("Trên 1.000 nhân sự");
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tất đăng ký" }));

    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "bao.hr@company.vn",
        fullName: "Phạm Gia Bảo",
        companyName: "BaoTech Corp",
        phone: "0987654321",
        size: "1000+",
        role: "employer"
      })
    );
    expect(
      await screen.findByRole("heading", { name: "Xác thực địa chỉ Email" })
    ).toBeTruthy();
  });
});
