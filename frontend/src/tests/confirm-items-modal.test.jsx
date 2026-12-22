import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import ConfirmItemsModal from "../components/common/ConfirmItemsModal";

const THREE_ITEMS = [
  { id: "JOB-1", title: "Frontend Developer", meta: "Đang tuyển · 12 ứng viên" },
  { id: "JOB-2", title: "Backend Java Engineer", meta: "Tạm dừng · 4 ứng viên" },
  { id: "JOB-3", title: "QA Automation", meta: "Bản nháp · 0 ứng viên" }
];

describe("ConfirmItemsModal", () => {
  it("hiển thị đúng thông tin và gọi onConfirm với 1 mục", async () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    const onHide = vi.fn();

    render(
      <ConfirmItemsModal
        show={true}
        items={[THREE_ITEMS[0]]}
        itemNoun="tin"
        confirmLabel="Xóa tin"
        warningText="Tin sẽ bị xóa khỏi danh sách và ứng viên không thể ứng tuyển nữa."
        onConfirm={onConfirm}
        onHide={onHide}
      />
    );

    expect(screen.getByText("Frontend Developer")).toBeTruthy();
    expect(screen.getByText("Đang tuyển · 12 ứng viên")).toBeTruthy();
    expect(
      screen.getByText("Tin sẽ bị xóa khỏi danh sách và ứng viên không thể ứng tuyển nữa.")
    ).toBeTruthy();

    // Focus vào nút an toàn ("Hủy") khi mở
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Hủy thao tác" }));
    });

    fireEvent.click(screen.getByRole("button", { name: "Xóa tin Frontend Developer" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledWith(["JOB-1"]);
      expect(onHide).toHaveBeenCalledTimes(1);
    });
  });

  it("duyệt 3 mục: Giữ lại 1 + Xóa tin này 2 -> onConfirm chỉ gọi 1 lần ở bước cuối với đúng 2 id", async () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    const onHide = vi.fn();

    render(
      <ConfirmItemsModal
        show={true}
        items={THREE_ITEMS}
        itemNoun="tin"
        confirmLabel="Xóa tin"
        onConfirm={onConfirm}
        onHide={onHide}
      />
    );

    // Bước 1/3: Giữ lại JOB-1
    expect(screen.getByRole("heading", { name: "Xác nhận xóa 3 tin" })).toBeTruthy();
    expect(screen.getByText("Tin 1/3")).toBeTruthy();
    expect(screen.getByText("Frontend Developer")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Giữ lại Frontend Developer" }));
    expect(onConfirm).not.toHaveBeenCalled();

    // Bước 2/3: Xóa tin này (JOB-2)
    expect(screen.getByText("Tin 2/3")).toBeTruthy();
    expect(screen.getByText("Backend Java Engineer")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xóa tin này: Backend Java Engineer" }));
    expect(onConfirm).not.toHaveBeenCalled();

    // Bước 3/3: Xóa tin này (JOB-3)
    expect(screen.getByText("Tin 3/3")).toBeTruthy();
    expect(screen.getByText("QA Automation")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Xóa tin này: QA Automation" }));
    expect(onConfirm).not.toHaveBeenCalled();

    // Màn hình tóm tắt cuối: tiêu đề phản ánh đúng 2 mục sẽ xóa
    expect(screen.getByRole("heading", { name: "Xác nhận xóa 2 tin" })).toBeTruthy();
    expect(screen.getByText("Sẽ xóa 2 tin, giữ lại 1 tin")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Xác nhận xóa 2 tin" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledWith(["JOB-2", "JOB-3"]);
      expect(onHide).toHaveBeenCalledTimes(1);
    });
  });

  it("giữ lại tất cả (0 mục xóa): tiêu đề phản ánh 0 tin, hiển thị thông báo và vô hiệu hóa nút xác nhận", () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    const onHide = vi.fn();

    render(
      <ConfirmItemsModal
        show={true}
        items={THREE_ITEMS}
        itemNoun="tin"
        confirmLabel="Xóa tin"
        onConfirm={onConfirm}
        onHide={onHide}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Giữ lại Frontend Developer" }));
    fireEvent.click(screen.getByRole("button", { name: "Giữ lại Backend Java Engineer" }));
    fireEvent.click(screen.getByRole("button", { name: "Giữ lại QA Automation" }));

    expect(screen.getByRole("heading", { name: "Xác nhận xóa 0 tin" })).toBeTruthy();
    expect(screen.getByText("Sẽ xóa 0 tin, giữ lại 3 tin")).toBeTruthy();
    expect(screen.getByText("Không có tin nào được chọn để xóa")).toBeTruthy();

    const confirmBtn = screen.getByRole("button", { name: "Xác nhận xóa 0 tin" });
    expect(confirmBtn.disabled).toBe(true);
    fireEvent.click(confirmBtn);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("nút 'Xóa tất cả 3 tin' gửi cả 3 id trong một lần gọi onConfirm", async () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    const onHide = vi.fn();

    render(
      <ConfirmItemsModal
        show={true}
        items={THREE_ITEMS}
        itemNoun="tin"
        confirmLabel="Xóa tin"
        onConfirm={onConfirm}
        onHide={onHide}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Xóa tất cả 3 tin" }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledTimes(1);
      expect(onConfirm).toHaveBeenCalledWith(["JOB-1", "JOB-2", "JOB-3"]);
      expect(onHide).toHaveBeenCalledTimes(1);
    });
  });

  it("nhấn Escape đóng modal và không gọi onConfirm", () => {
    const onConfirm = vi.fn().mockResolvedValue(true);
    const onHide = vi.fn();

    render(
      <ConfirmItemsModal
        show={true}
        items={THREE_ITEMS}
        itemNoun="tin"
        confirmLabel="Xóa tin"
        onConfirm={onConfirm}
        onHide={onHide}
      />
    );

    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "Escape", code: "Escape", keyCode: 27 });

    expect(onHide).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("đóng modal giữa chừng rồi mở lại cùng danh sách thì bắt đầu lại từ mục đầu, không giữ quyết định cũ", () => {
    const TWO_ITEMS = THREE_ITEMS.slice(0, 2);
    const onConfirm = vi.fn().mockResolvedValue(true);
    const props = { items: TWO_ITEMS, itemNoun: "tin", confirmLabel: "Xóa tin", onConfirm, onHide: vi.fn() };
    const { rerender } = render(<ConfirmItemsModal show={true} {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Giữ lại Frontend Developer" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa tin này: Backend Java Engineer" }));
    expect(screen.getByText("Sẽ xóa 1 tin, giữ lại 1 tin")).toBeTruthy();

    rerender(<ConfirmItemsModal show={false} {...props} />);
    rerender(<ConfirmItemsModal show={true} {...props} />);

    expect(screen.queryByText("Sẽ xóa 1 tin, giữ lại 1 tin")).toBeNull();
    expect(screen.getByText("Tin 1/2")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Xác nhận xóa 2 tin" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Giữ lại Frontend Developer" })).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
