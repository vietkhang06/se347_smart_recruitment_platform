import { forwardRef, useEffect, useId, useRef, useState } from "react";
import "../../styles/matcha-select.css";

/**
 * Combobox chuẩn MatchaJob Design System (dùng chung toàn dự án):
 * - Thay thế hoàn toàn <select> / <Form.Select> mặc định của trình duyệt.
 * - Hỗ trợ kích thước `md` (46px — form Auth/Onboarding) và `sm` (42px — bộ lọc, thanh sắp xếp).
 * - Với form nhập liệu: placeholder chỉ hiển thị trên nút đóng, KHÔNG đưa vào menu lựa chọn.
 * - Với bộ lọc: truyền tùy chọn `{ value: "", label: "Tất cả" }` trong `options` khi muốn lọc tất cả.
 * - Hỗ trợ bàn phím đầy đủ (Enter, Space, ArrowDown, ArrowUp, Escape, Home, End), click ngoài để đóng,
 *   và tự động lật menu lên trên khi sát đáy viewport.
 */
const MatchaSelect = forwardRef(function MatchaSelect(
  {
    id,
    label,
    ariaLabel,
    icon,
    options = [],
    value = "",
    onChange,
    placeholder = "Chọn một tùy chọn",
    error = "",
    hint = "",
    required = false,
    showRequiredMark = false,
    disabled = false,
    size = "md",
    inline = false,
    highlightActive = false,
    className = "",
    style
  },
  forwardedRef
) {
  const fallbackId = useId();
  const selectId = id || fallbackId;
  const labelId = `${selectId}-label`;
  const listboxId = `${selectId}-listbox`;
  const errorId = error ? `${selectId}-error` : undefined;
  const hintId = !error && hint ? `${selectId}-hint` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;

  const normalizedOptions = options.map((opt) =>
    typeof opt === "string"
      ? { value: opt, label: opt }
      : { value: String(opt.value ?? ""), label: String(opt.label ?? opt.name ?? opt.value ?? "") }
  );

  const normalizedValue = String(value ?? "");
  const selectedOption =
    normalizedOptions.find((opt) => opt.value === normalizedValue) || null;
  const selectedIndex = normalizedOptions.findIndex(
    (opt) => opt.value === normalizedValue
  );
  const isShowingPlaceholder = !selectedOption || (selectedOption.value === "" && !normalizedValue);
  const isFilterActive =
    highlightActive && Boolean(normalizedValue) && normalizedValue !== "all";

  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(
    selectedIndex >= 0 ? selectedIndex : 0
  );

  const wrapperRef = useRef(null);
  const triggerRef = useRef(null);

  const setTriggerRefs = (node) => {
    triggerRef.current = node;
    if (typeof forwardedRef === "function") {
      forwardedRef(node);
    } else if (forwardedRef) {
      forwardedRef.current = node;
    }
  };

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [open]);

  const openMenu = () => {
    if (disabled || normalizedOptions.length === 0) return;
    if (triggerRef.current && typeof window !== "undefined") {
      const rect = triggerRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const estimatedMenuHeight = Math.min(256, normalizedOptions.length * 40 + 16);
      setOpenUpward(spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow);
    } else {
      setOpenUpward(false);
    }
    setHighlightedIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const selectOption = (opt) => {
    if (!opt || disabled) return;
    onChange?.(opt.value);
    setOpen(false);
    triggerRef.current?.focus?.();
  };

  const handleKeyDown = (event) => {
    if (disabled) return;

    if (!open) {
      if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        openMenu();
      }
      return;
    }

    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      setOpen(false);
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        normalizedOptions.length ? (prev + 1) % normalizedOptions.length : 0
      );
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        normalizedOptions.length
          ? (prev - 1 + normalizedOptions.length) % normalizedOptions.length
          : 0
      );
      return;
    }

    if (event.key === "Home") {
      event.preventDefault();
      setHighlightedIndex(0);
      return;
    }

    if (event.key === "End") {
      event.preventDefault();
      setHighlightedIndex(Math.max(0, normalizedOptions.length - 1));
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const targetOpt = normalizedOptions[highlightedIndex];
      if (targetOpt) selectOption(targetOpt);
    }
  };

  return (
    <div
      ref={wrapperRef}
      style={style}
      className={[
        "mj-select-field",
        size === "sm" ? "mj-select-field--sm" : "",
        inline ? "mj-select-field--inline" : "",
        className
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {label && (
        <div className="mj-select-label-row">
          <label
            id={labelId}
            htmlFor={selectId}
            className="mj-select-label"
            onClick={() => triggerRef.current?.focus?.()}
          >
            {label}
            {required && showRequiredMark && (
              <span className="mj-select-required" aria-hidden="true">
                *
              </span>
            )}
          </label>
        </div>
      )}

      <div className={`mj-select-container ${open ? "is-open" : ""}`}>
        {icon && (
          <span className="mj-select-icon" aria-hidden="true">
            <i className={`bi ${icon}`} />
          </span>
        )}

        <button
          ref={setTriggerRefs}
          id={selectId}
          type="button"
          role="combobox"
          data-value={normalizedValue}
          aria-labelledby={label ? labelId : undefined}
          aria-label={!label ? ariaLabel || placeholder : undefined}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-controls={listboxId}
          aria-required={required ? "true" : undefined}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={[
            "mj-select-trigger",
            icon ? "has-left-icon" : "",
            isShowingPlaceholder && !selectedOption ? "is-placeholder" : "has-value",
            isFilterActive ? "is-active-filter" : "",
            open ? "is-open" : "",
            error ? "is-error" : ""
          ]
            .filter(Boolean)
            .join(" ")}
          onClick={() => (open ? setOpen(false) : openMenu())}
          onKeyDown={handleKeyDown}
        >
          <span className="mj-select-value">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          <span className="mj-select-chevron" aria-hidden="true">
            <i className="bi bi-chevron-down" />
          </span>
        </button>

        {open && (
          <ul
            id={listboxId}
            role="listbox"
            aria-labelledby={label ? labelId : undefined}
            aria-label={!label ? ariaLabel || placeholder : undefined}
            className={`mj-select-menu ${openUpward ? "mj-select-menu--up" : ""}`.trim()}
          >
            {normalizedOptions.map((opt, idx) => {
              const isSelected = opt.value === normalizedValue;
              const isHighlighted = idx === highlightedIndex;
              return (
                <li
                  key={`${opt.value}-${idx}`}
                  role="option"
                  data-value={opt.value}
                  aria-selected={isSelected}
                  className={[
                    "mj-select-option",
                    isSelected ? "is-selected" : "",
                    isHighlighted ? "is-highlighted" : ""
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                  }}
                  onClick={() => selectOption(opt)}
                >
                  <span>{opt.label}</span>
                  {isSelected && <i className="bi bi-check2" aria-hidden="true" />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {error && (
        <p id={errorId} className="mj-select-error" role="alert">
          <i className="bi bi-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {!error && hint && (
        <p id={hintId} className="mj-select-hint">
          {hint}
        </p>
      )}
    </div>
  );
});

export default MatchaSelect;
