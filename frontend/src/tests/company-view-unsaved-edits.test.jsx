import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("../context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() })
}));

import CompanyView from "../pages/employer/views/CompanyView";

const base = {
  id: "44444444-4444-4444-8444-444444444441",
  name: "Công ty A",
  industry: "CNTT",
  size: "50-150",
  location: "TP. Hồ Chí Minh",
  address: "123 Lê Lợi, Q1",
  website: "",
  email: "hr@companya.vn",
  phone: "0281234567",
  taxCode: "0101234567",
  about: "",
  perks: [],
  logoUrl: "",
  coverImageUrl: ""
};

describe("CompanyView giữ chỉnh sửa chưa lưu khi dữ liệu công ty được làm mới", () => {
  it("đổi logo (companyData mới) không xóa địa chỉ đang sửa, trường chưa sửa vẫn nhận giá trị mới", () => {
    const { rerender } = render(<CompanyView companyData={base} onCompanyUpdated={vi.fn()} />);
    const address = screen.getByPlaceholderText(/Số nhà, tên đường/);
    fireEvent.change(address, { target: { value: "Địa chỉ đang sửa" } });

    rerender(
      <CompanyView
        companyData={{ ...base, phone: "0289999999", logoUrl: "https://example.com/logo.png" }}
        onCompanyUpdated={vi.fn()}
      />
    );

    expect(screen.getByPlaceholderText(/Số nhà, tên đường/).value).toBe("Địa chỉ đang sửa");
    expect(screen.getByDisplayValue("0289999999")).toBeTruthy();
  });

  it("chuyển sang công ty khác thì nạp lại toàn bộ form", () => {
    const { rerender } = render(<CompanyView companyData={base} onCompanyUpdated={vi.fn()} />);
    fireEvent.change(screen.getByPlaceholderText(/Số nhà, tên đường/), {
      target: { value: "Địa chỉ đang sửa" }
    });
    rerender(
      <CompanyView
        companyData={{ ...base, id: "55555555-5555-4555-8555-555555555551", address: "456 Nguyễn Huệ" }}
        onCompanyUpdated={vi.fn()}
      />
    );
    expect(screen.getByPlaceholderText(/Số nhà, tên đường/).value).toBe("456 Nguyễn Huệ");
  });

  it("logo và ảnh bìa là nút bấm mở hộp chọn tệp, không còn nút/modal riêng", () => {
    render(<CompanyView companyData={base} onCompanyUpdated={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Đổi logo doanh nghiệp" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Đổi ảnh bìa doanh nghiệp" })).toBeTruthy();
    expect(screen.getByLabelText("Logo doanh nghiệp").type).toBe("file");
    expect(screen.getByLabelText("Ảnh bìa doanh nghiệp").type).toBe("file");
    expect(screen.queryByRole("button", { name: /bìa & Logo/i })).toBeNull();
  });
});
