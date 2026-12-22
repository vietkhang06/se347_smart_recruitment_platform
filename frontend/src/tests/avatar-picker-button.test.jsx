import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import AvatarPickerButton from "../components/common/AvatarPickerButton";

const png = () => new File([new Uint8Array([137, 80, 78, 71])], "a.png", { type: "image/png" });

describe("AvatarPickerButton", () => {
  it("bấm vào ảnh đại diện mở ngay hộp chọn tệp", () => {
    render(<AvatarPickerButton fallbackText="HR" onUpload={vi.fn()} />);
    const input = screen.getByLabelText("Ảnh đại diện");
    const clickSpy = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "Đổi ảnh đại diện" }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it("chọn ảnh hợp lệ thì tải lên luôn, không cần bấm thêm nút", async () => {
    const onUpload = vi.fn().mockResolvedValue("ok");
    const onError = vi.fn();
    render(<AvatarPickerButton fallbackText="HR" onUpload={onUpload} onError={onError} />);
    const file = png();
    fireEvent.change(screen.getByLabelText("Ảnh đại diện"), { target: { files: [file] } });
    await waitFor(() => expect(onUpload).toHaveBeenCalledWith(file));
    expect(onError).toHaveBeenLastCalledWith("");
    expect(screen.queryByText("Xóa ảnh")).toBeNull();
  });

  it("từ chối GIF ở phía client và không gọi upload", () => {
    const onUpload = vi.fn();
    const onError = vi.fn();
    render(<AvatarPickerButton onUpload={onUpload} onError={onError} />);
    const gif = new File([new Uint8Array([71, 73, 70])], "a.gif", { type: "image/gif" });
    fireEvent.change(screen.getByLabelText("Ảnh đại diện"), { target: { files: [gif] } });
    expect(onUpload).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/GIF/));
  });

  it("lỗi 403 từ máy chủ được chuyển sang tiếng Việt", async () => {
    const onUpload = vi.fn().mockRejectedValue(Object.assign(new Error("Forbidden"), { status: 403 }));
    const onError = vi.fn();
    render(<AvatarPickerButton onUpload={onUpload} onError={onError} />);
    fireEvent.change(screen.getByLabelText("Ảnh đại diện"), { target: { files: [png()] } });
    await waitFor(() => expect(onError).toHaveBeenLastCalledWith(expect.stringMatching(/không có quyền/i)));
  });

  it("hiện ảnh khi có URL, hiện chữ viết tắt khi chưa có ảnh", () => {
    const { rerender } = render(<AvatarPickerButton fallbackText="NL" />);
    expect(screen.getByText("NL")).toBeTruthy();
    rerender(<AvatarPickerButton imageUrl="https://example.com/a.png" alt="Nguyễn Long" fallbackText="NL" />);
    expect(screen.getByAltText("Nguyễn Long")).toBeTruthy();
    expect(screen.queryByText("NL")).toBeNull();
  });
});
