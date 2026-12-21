import { useEffect, useRef } from "react";
import Form from "react-bootstrap/Form";

/**
 * TableBulkHeader — Hàng tiêu đề bảng tích hợp thanh thao tác hàng loạt.
 * Khi có ít nhất 1 dòng được chọn, ô checkbox "chọn tất cả" giữ nguyên vị trí
 * và các tiêu đề cột còn lại được thay bằng một ô colSpan hiển thị "N đã chọn"
 * cùng các nút thao tác, tránh chèn khối phía trên làm đẩy lệch bảng.
 * Hỗ trợ bỏ chọn bằng checkbox tiêu đề và phím Esc khi focus nằm trong bảng.
 */
export default function TableBulkHeader({
  selectedCount = 0,
  colSpan = 1,
  isAllSelected = false,
  isPartiallySelected = false,
  onSelectAll,
  onClearSelection,
  selectAllAriaLabel = "Chọn tất cả",
  disabled = false,
  actions = null,
  children
}) {
  const theadRef = useRef(null);
  const checkboxRef = useRef(null);

  const hasSelection = selectedCount > 0;

  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate = Boolean(isPartiallySelected);
    }
  }, [isPartiallySelected, isAllSelected, selectedCount]);

  useEffect(() => {
    if (!hasSelection || typeof onClearSelection !== "function") {
      return undefined;
    }

    const tableEl = theadRef.current?.closest("table");
    if (!tableEl) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !disabled) {
        event.stopPropagation();
        onClearSelection();
      }
    };

    tableEl.addEventListener("keydown", handleKeyDown);
    return () => {
      tableEl.removeEventListener("keydown", handleKeyDown);
    };
  }, [hasSelection, onClearSelection, disabled]);

  const handleHeaderCheckboxChange = (event) => {
    if (disabled) return;
    if (hasSelection && typeof onClearSelection === "function") {
      onClearSelection();
      return;
    }
    onSelectAll?.(event);
  };

  return (
    <thead ref={theadRef}>
      <tr className={hasSelection ? "mj-bulk-active" : undefined}>
        <th style={{ width: "48px", textAlign: "center" }}>
          <Form.Check
            className="matcha-checkbox-wrap"
            type="checkbox"
            checked={Boolean(isAllSelected)}
            disabled={disabled}
            ref={checkboxRef}
            onChange={handleHeaderCheckboxChange}
            aria-label={selectAllAriaLabel}
            aria-checked={isPartiallySelected ? "mixed" : Boolean(isAllSelected)}
            title={hasSelection ? "Bỏ chọn tất cả (Esc)" : selectAllAriaLabel}
          />
        </th>

        {hasSelection ? (
          <th colSpan={colSpan} className="mj-bulk-header-cell">
            <div className="mj-bulk-bar" role="region" aria-label="Thao tác hàng loạt">
              <span className="mj-bulk-count" aria-live="polite">
                {selectedCount} đã chọn
              </span>
              <div className="mj-bulk-actions">{actions}</div>
            </div>
          </th>
        ) : (
          children
        )}
      </tr>
    </thead>
  );
}
