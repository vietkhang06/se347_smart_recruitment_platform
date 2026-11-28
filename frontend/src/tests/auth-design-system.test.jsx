import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  AuthLayout,
  AuthBrandPanel,
  AuthFormContainer,
  AuthInput,
  AuthSelect,
  PasswordInput,
  AuthButton,
  GoogleAuthButton,
  FormNavigation,
  StepProgress,
  AuthTransition
} from "../components/auth";
import {
  COMPANY_SIZE_API_OPTIONS,
  normalizeCompanySizeForApi,
  toCompanyUpdateRequest
} from "../mappers/companyMapper";

const SAMPLE_STEPS = [
  { id: "info", title: "Thông tin cơ bản", description: "Nhập email và vai trò" },
  { id: "security", title: "Bảo mật tài khoản", description: "Thiết lập mật khẩu an toàn" },
  { id: "verify", title: "Xác nhận", description: "Hoàn tất kích hoạt tài khoản" }
];

describe("MatchaJob Authentication Design System (Prompt 01)", () => {
  it("AuthLayout render đúng cấu trúc 2 panel (BrandPanel + FormContainer), hỗ trợ steps trên cả Brand và Mobile", () => {
    const { container } = render(
      <MemoryRouter>
        <AuthLayout
          role="employer"
          title="Tạo tài khoản Nhà tuyển dụng"
          subtitle="Bắt đầu tuyển dụng nhân tài"
          steps={SAMPLE_STEPS}
          activeStep={1}
          transitionMode="form"
          transitionDirection="forward"
          transitionKey="step-1"
        >
          <p>Nội dung form bước 2</p>
        </AuthLayout>
      </MemoryRouter>
    );

    expect(container.querySelector(".auth-shell")).toBeTruthy();
    expect(container.querySelector(".auth-card")).toBeTruthy();
    expect(container.querySelector(".auth-brand-panel")).toBeTruthy();
    expect(container.querySelector(".auth-form-panel")).toBeTruthy();
    expect(container.querySelector(".auth-form-container")).toBeTruthy();

    // Logo MatchaJob ở góc trên trái panel thương hiệu click được để về trang chủ, không có nav header thừa
    const brandHomeLink = container.querySelector(".auth-brand-panel a.auth-brand-home-link");
    expect(brandHomeLink).toBeTruthy();
    expect(brandHomeLink.getAttribute("href")).toBe("/");
    expect(container.querySelector("nav")).toBeNull();

    // Nội dung động theo vai trò Employer
    expect(screen.getByText("Không gian Nhà tuyển dụng")).toBeTruthy();

    // StepProgress dọc trong brand panel và ngang trong mobile slot
    expect(container.querySelector(".auth-brand-panel .auth-steps--vertical")).toBeTruthy();
    expect(container.querySelector(".auth-form-mobile-steps .auth-steps--horizontal")).toBeTruthy();

    // AuthTransition hỗ trợ mode="form" slide ngang
    const transitionEl = container.querySelector(".auth-transition");
    expect(transitionEl.className).toContain("auth-transition--form-forward");
  });

  it("AuthBrandPanel thay đổi nội dung mặc định theo vai trò candidate và employer", () => {
    const { rerender } = render(
      <MemoryRouter>
        <AuthBrandPanel role="candidate" />
      </MemoryRouter>
    );
    expect(screen.getByText("Không gian Ứng viên")).toBeTruthy();
    expect(screen.getByText(/Tìm đúng cơ hội/i)).toBeTruthy();

    rerender(
      <MemoryRouter>
        <AuthBrandPanel role="employer" />
      </MemoryRouter>
    );
    expect(screen.getByText("Không gian Nhà tuyển dụng")).toBeTruthy();
    expect(screen.getByText(/Tuyển dụng chính xác/i)).toBeTruthy();
  });

  it("AuthSelect hiển thị placeholder chỉ trên trigger, loại bỏ placeholder khỏi menu và chọn giá trị chuẩn MatchaJob", () => {
    const handleChange = vi.fn();
    render(
      <AuthSelect
        id="ds-size"
        label="Quy mô doanh nghiệp"
        icon="bi-people"
        placeholder="Chọn quy mô doanh nghiệp"
        options={["Dưới 10 nhân viên", "10–50 nhân viên", "51–200 nhân viên"]}
        value=""
        onChange={handleChange}
      />
    );

    const trigger = screen.getByRole("combobox", { name: "Quy mô doanh nghiệp" });
    expect(trigger.textContent).toContain("Chọn quy mô doanh nghiệp");

    fireEvent.click(trigger);
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(3);
    expect(screen.queryByRole("option", { name: "Chọn quy mô doanh nghiệp" })).toBeNull();

    fireEvent.click(screen.getByRole("option", { name: "51–200 nhân viên" }));
    expect(handleChange).toHaveBeenCalledWith("51–200 nhân viên");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("AuthInput và PasswordInput hỗ trợ label, lỗi inline aria-invalid và ẩn/hiện mật khẩu", () => {
    render(
      <div>
        <AuthInput
          id="ds-email"
          label="Địa chỉ Email"
          icon="bi-envelope"
          required
          error="Email không hợp lệ"
        />
        <PasswordInput id="ds-password" label="Mật khẩu" required />
      </div>
    );

    const emailInput = screen.getByLabelText(/Địa chỉ Email/i);
    expect(emailInput.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("Email không hợp lệ");

    const pwInput = screen.getByLabelText(/Mật khẩu/i, { selector: "input" });
    expect(pwInput.type).toBe("password");

    const toggleBtn = screen.getByRole("button", { name: "Hiện mật khẩu" });
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggleBtn);
    expect(pwInput.type).toBe("text");
    expect(screen.getByRole("button", { name: "Ẩn mật khẩu" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("AuthButton hỗ trợ trạng thái loading, biến thể và render Router Link", () => {
    render(
      <MemoryRouter>
        <AuthButton loading loadingText="Đang xử lý…">
          Gửi đi
        </AuthButton>
        <AuthButton to="/register" variant="brand-outline">
          Đăng ký ngay
        </AuthButton>
      </MemoryRouter>
    );

    const loadingBtn = screen.getByRole("button", { name: "Đang xử lý…" });
    expect(loadingBtn.disabled).toBe(true);
    expect(loadingBtn.getAttribute("aria-busy")).toBe("true");

    const linkBtn = screen.getByRole("link", { name: "Đăng ký ngay" });
    expect(linkBtn.getAttribute("href")).toBe("/register");
    expect(linkBtn.className).toContain("auth-btn--brand-outline");
  });

  it("GoogleAuthButton tự vô hiệu hóa an toàn khi chưa có handler OAuth và gọi onClick khi được nối", () => {
    const onGoogleClick = vi.fn();
    const { rerender } = render(<GoogleAuthButton />);
    const disabledBtn = screen.getByRole("button", { name: /Tiếp tục với Google/i });
    expect(disabledBtn.disabled).toBe(true);

    rerender(<GoogleAuthButton onClick={onGoogleClick} />);
    const activeBtn = screen.getByRole("button", { name: /Tiếp tục với Google/i });
    expect(activeBtn.disabled).toBe(false);
    fireEvent.click(activeBtn);
    expect(onGoogleClick).toHaveBeenCalledTimes(1);
  });

  it("FormNavigation, StepProgress và AuthTransition hoạt động đúng props và accessibility", () => {
    const onBack = vi.fn();
    const onNext = vi.fn();

    const { container } = render(
      <MemoryRouter>
        <AuthFormContainer title="Bước 2" subtitle="Xác nhận thông tin">
          <AuthTransition mode="form" direction="backward" transitionKey="back-1">
            <StepProgress steps={SAMPLE_STEPS} activeStep={1} orientation="vertical" />
          </AuthTransition>
          <FormNavigation
            onBack={onBack}
            onNext={onNext}
            nextType="button"
            nextLabel="Tiếp tục"
            switchText="Đã có tài khoản?"
            switchLinkLabel="Đăng nhập"
            switchLinkTo="/login"
          />
        </AuthFormContainer>
      </MemoryRouter>
    );

    const activeStepEl = container.querySelector('[aria-current="step"]');
    expect(activeStepEl.textContent).toContain("Bảo mật tài khoản");

    const transitionEl = container.querySelector(".auth-transition--form-backward");
    expect(transitionEl).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Quay lại/i }));
    fireEvent.click(screen.getByRole("button", { name: /Tiếp tục/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Đăng nhập" }).getAttribute("href")).toBe("/login");
  });

  it("normalizeCompanySizeForApi và toCompanyUpdateRequest luôn gửi đúng enum quy mô nhân sự hợp lệ cho Backend", () => {
    expect(COMPANY_SIZE_API_OPTIONS.map((o) => o.value)).toEqual([
      "1-49",
      "50-150",
      "150-500",
      "500-1000",
      "1000+"
    ]);
    expect(normalizeCompanySizeForApi("10–50 nhân viên")).toBe("1-49");
    expect(normalizeCompanySizeForApi("51–200 nhân viên")).toBe("50-150");
    expect(normalizeCompanySizeForApi("201–500 nhân viên")).toBe("150-500");
    expect(normalizeCompanySizeForApi("Trên 500 nhân viên")).toBe("500-1000");
    expect(normalizeCompanySizeForApi("1000+")).toBe("1000+");

    const payload = toCompanyUpdateRequest({
      name: "MatchaTech JSC",
      size: "10–50 nhân viên"
    });
    expect(payload.size).toBe("1-49");
  });
});
