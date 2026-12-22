import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import Table from "react-bootstrap/Table";
import Form from "react-bootstrap/Form";
import Button from "react-bootstrap/Button";
import TableBulkHeader from "../components/common/TableBulkHeader";
import InterviewsView from "../pages/employer/views/InterviewsView";
import { ToastProvider } from "../context/ToastContext";

const SAMPLE_ROWS = [
  { id: "J-1", title: "Frontend Engineer", status: "Đang tuyển" },
  { id: "J-2", title: "Backend Engineer", status: "Tạm dừng" },
  { id: "J-3", title: "QA Engineer", status: "Bản nháp" }
];

function DemoBulkTable({ onDelete = vi.fn() }) {
  const [selectedIds, setSelectedIds] = useState([]);

  const isAllSelected =
    SAMPLE_ROWS.length > 0 && SAMPLE_ROWS.every((row) => selectedIds.includes(row.id));
  const isPartiallySelected = selectedIds.length > 0 && !isAllSelected;

  const toggleRow = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAll = (event) => {
    setSelectedIds(event.target.checked ? SAMPLE_ROWS.map((row) => row.id) : []);
  };

  return (
    <div className="table-responsive" data-testid="table-wrap">
      <Table className="matcha-table align-middle mb-0">
        <TableBulkHeader
          selectedCount={selectedIds.length}
          colSpan={3}
          isAllSelected={isAllSelected}
          isPartiallySelected={isPartiallySelected}
          onSelectAll={selectAll}
          onClearSelection={() => setSelectedIds([])}
          selectAllAriaLabel="Chọn tất cả tin tuyển dụng"
          actions={
            <Button
              variant="outline-danger"
              size="sm"
              onClick={() => onDelete(selectedIds)}
            >
              Xóa đã chọn
            </Button>
          }
        >
          <th>Mã tin</th>
          <th>Vị trí tuyển dụng</th>
          <th>Trạng thái</th>
        </TableBulkHeader>
        <tbody>
          {SAMPLE_ROWS.map((row) => (
            <tr key={row.id} data-testid={`row-${row.id}`}>
              <td>
                <Form.Check
                  type="checkbox"
                  checked={selectedIds.includes(row.id)}
                  onChange={() => toggleRow(row.id)}
                  aria-label={`Chọn tin ${row.title}`}
                />
              </td>
              <td>{row.id}</td>
              <td>{row.title}</td>
              <td>{row.status}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

describe("TableBulkHeader", () => {
  it("hiện '1 đã chọn' + nút trong thead, không có nút 'Bỏ chọn', không chèn khối đẩy bảng và bỏ chọn bằng checkbox tiêu đề", () => {
    const onDelete = vi.fn();
    render(<DemoBulkTable onDelete={onDelete} />);

    const table = screen.getByRole("table");
    const thead = table.querySelector("thead");
    const tbody = table.querySelector("tbody");
    const firstRow = screen.getByTestId("row-J-1");

    expect(screen.getByText("Mã tin")).toBeTruthy();
    expect(screen.getByText("Vị trí tuyển dụng")).toBeTruthy();
    expect(screen.getByText("Trạng thái")).toBeTruthy();
    expect(thead.nextElementSibling).toBe(tbody);
    expect(tbody.firstElementChild).toBe(firstRow);

    const rectBefore = firstRow.getBoundingClientRect();

    // Chọn 1 dòng
    fireEvent.click(screen.getByLabelText("Chọn tin Frontend Engineer"));

    // thead hiển thị "1 đã chọn" và nút hành động, không có nút "Bỏ chọn"
    expect(within(thead).getByText("1 đã chọn")).toBeTruthy();
    expect(within(thead).getByRole("button", { name: "Xóa đã chọn" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /bỏ chọn/i })).toBeNull();
    expect(screen.queryByText("Vị trí tuyển dụng")).toBeNull();

    // Không có khối nào chèn giữa thead và tbody; dòng đầu tiên giữ nguyên vị trí DOM & rect
    expect(table.firstElementChild).toBe(thead);
    expect(thead.nextElementSibling).toBe(tbody);
    expect(tbody.firstElementChild).toBe(firstRow);
    const rectAfter = firstRow.getBoundingClientRect();
    expect(rectAfter.top).toBe(rectBefore.top);

    // Checkbox tiêu đề ở trạng thái indeterminate khi chọn một phần
    const headerCheckbox = within(thead).getByLabelText("Chọn tất cả tin tuyển dụng");
    expect(headerCheckbox.indeterminate).toBe(true);

    // Bấm nút hành động truyền đúng id đã chọn
    fireEvent.click(within(thead).getByRole("button", { name: "Xóa đã chọn" }));
    expect(onDelete).toHaveBeenCalledWith(["J-1"]);

    // Bấm checkbox tiêu đề để bỏ chọn -> hiện lại tiêu đề cột
    fireEvent.click(headerCheckbox);
    expect(screen.queryByText("1 đã chọn")).toBeNull();
    expect(screen.getByText("Mã tin")).toBeTruthy();
    expect(screen.getByText("Vị trí tuyển dụng")).toBeTruthy();
    expect(screen.getByText("Trạng thái")).toBeTruthy();
  });

  it("hỗ trợ bỏ chọn bằng phím Escape khi focus đang ở trong bảng", () => {
    render(<DemoBulkTable />);

    const rowCheckbox = screen.getByLabelText("Chọn tin Backend Engineer");
    fireEvent.click(rowCheckbox);
    expect(screen.getByText("1 đã chọn")).toBeTruthy();

    rowCheckbox.focus();
    fireEvent.keyDown(rowCheckbox, { key: "Escape" });

    expect(screen.queryByText("1 đã chọn")).toBeNull();
    expect(screen.getByText("Vị trí tuyển dụng")).toBeTruthy();
  });

  it("InterviewsView dùng nhãn 'Xác nhận'/'Hoàn tất'/'Hủy lịch' và modal điều chỉnh lịch hiển thị ngày trong nút + giữ nguyên hình thức tùy chỉnh", () => {
    const sampleInterviews = [
      {
        id: "INT-1",
        candidate: "Nguyễn Văn An",
        role: "Frontend Developer",
        date: "2026-12-24",
        time: "14:00",
        type: "Phỏng vấn chuyên môn Frontend",
        people: "Trần Minh",
        status: "Sắp diễn ra"
      }
    ];

    render(
      <ToastProvider>
        <InterviewsView
          interviews={sampleInterviews}
          setInterviews={vi.fn()}
          onOpenInterviewModal={vi.fn()}
        />
      </ToastProvider>
    );

    // Chọn 1 dòng -> kiểm tra nhãn mới trong thead
    const thead = screen.getByRole("table").querySelector("thead");
    fireEvent.click(screen.getByLabelText("Chọn cuộc phỏng vấn với Nguyễn Văn An"));
    expect(within(thead).getByText("1 đã chọn")).toBeTruthy();
    expect(within(thead).getByRole("button", { name: /Đánh dấu Xác nhận/i })).toBeTruthy();
    expect(within(thead).getByRole("button", { name: /Đánh dấu Hoàn tất/i })).toBeTruthy();
    expect(within(thead).getByRole("button", { name: /Hủy các lịch phỏng vấn đã chọn/i })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Bỏ chọn/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Hủy đã chọn/i })).toBeNull();

    // Mở menu ⋮ và mở modal "Điều chỉnh lịch"
    fireEvent.click(screen.getByLabelText("Thao tác với lịch phỏng vấn"));
    fireEvent.click(screen.getByText("Điều chỉnh lịch"));

    // Ngày hiển thị ngay trong nút chọn ngày theo DD/MM/YYYY, không có tag rời bên cạnh
    const dialog = screen.getByRole("dialog");
    const dateBtn = within(dialog).getByTitle("Mở hộp chọn lịch");
    expect(dateBtn.textContent).toContain("24/12/2026");
    expect(within(dialog).queryByTitle("Xóa ngày đã chọn")).toBeNull();

    // Hình thức tùy chỉnh vẫn hiển thị thay vì rỗng/placeholder
    const typeSelect = within(dialog).getByRole("combobox", { name: /Hình thức phỏng vấn/i });
    expect(typeSelect.textContent).toContain("Phỏng vấn chuyên môn Frontend");
  });
});
