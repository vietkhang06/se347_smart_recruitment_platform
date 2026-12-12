import { useRef } from "react";

/**
 * Component nhập mã OTP 6 chữ số riêng biệt chuẩn MatchaJob Design System:
 * - Mỗi ô 1 chữ số (0–9), tự chuyển focus sang ô kế tiếp.
 * - Backspace xóa ô hiện tại hoặc quay về ô trước khi ô hiện tại trống.
 * - Hỗ trợ paste toàn bộ mã 6 chữ số vào bất kỳ ô nào.
 * - Trạng thái: focus, filled, error, disabled (khóa nhập khi đang xác thực).
 * - Không dùng animation gây gián đoạn nhập liệu.
 */
export default function OtpInput({
  value = "",
  onChange,
  length = 6,
  disabled = false,
  error = "",
  idPrefix = "auth-otp",
  ariaLabel = "Mã xác thực OTP gồm 6 chữ số",
  className = ""
}) {
  const inputsRef = useRef([]);
  const digits = Array.from({ length }, (_, idx) => {
    const ch = String(value || "")[idx] || "";
    return /^\d$/.test(ch) ? ch : "";
  });

  const emitDigits = (nextDigits) => {
    onChange?.(nextDigits.join(""));
  };

  const focusIndex = (idx) => {
    const clamped = Math.max(0, Math.min(length - 1, idx));
    const el = inputsRef.current[clamped];
    if (el && typeof el.focus === "function") {
      el.focus();
      if (typeof el.select === "function") {
        el.select();
      }
    }
  };

  const handleChange = (index, rawVal) => {
    if (disabled) return;
    const onlyDigits = String(rawVal || "").replace(/\D/g, "");

    if (!onlyDigits) {
      const next = [...digits];
      next[index] = "";
      emitDigits(next);
      return;
    }

    // Trường hợp autofill / paste trực tiếp qua onChange nhiều ký tự
    if (onlyDigits.length > 1) {
      const next = [...digits];
      const chars = onlyDigits.slice(0, length - index).split("");
      chars.forEach((ch, offset) => {
        next[index + offset] = ch;
      });
      emitDigits(next);
      focusIndex(Math.min(length - 1, index + chars.length));
      return;
    }

    const next = [...digits];
    next[index] = onlyDigits;
    emitDigits(next);
    if (index < length - 1) {
      focusIndex(index + 1);
    }
  };

  const handleKeyDown = (index, event) => {
    if (disabled) return;

    if (event.key === "Backspace") {
      event.preventDefault();
      const next = [...digits];
      if (next[index]) {
        next[index] = "";
        emitDigits(next);
      } else if (index > 0) {
        next[index - 1] = "";
        emitDigits(next);
        focusIndex(index - 1);
      }
      return;
    }

    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusIndex(index - 1);
      return;
    }

    if (event.key === "ArrowRight" && index < length - 1) {
      event.preventDefault();
      focusIndex(index + 1);
      return;
    }

    // Chặn ký tự không phải số (trừ phím điều khiển / shortcut Ctrl+V, Cmd+V, Tab, Enter)
    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !/^\d$/.test(event.key)
    ) {
      event.preventDefault();
    }
  };

  const handlePaste = (index, event) => {
    if (disabled) return;
    event.preventDefault();
    const pasted = event.clipboardData?.getData("text") || "";
    const onlyDigits = pasted.replace(/\D/g, "").slice(0, length);
    if (!onlyDigits) return;

    const next = Array.from({ length }, (_, idx) => digits[idx] || "");
    const startIdx = onlyDigits.length >= length ? 0 : index;
    const chars = onlyDigits.slice(0, length - startIdx).split("");
    chars.forEach((ch, offset) => {
      next[startIdx + offset] = ch;
    });

    emitDigits(next);
    const targetFocus = Math.min(length - 1, startIdx + chars.length - 1);
    focusIndex(targetFocus);
  };

  const errorId = error ? `${idPrefix}-error` : undefined;

  return (
    <div className={`auth-otp-field ${className}`.trim()}>
      <div
        className="auth-otp-group"
        role="group"
        aria-label={ariaLabel}
        aria-describedby={errorId}
      >
        {digits.map((digit, index) => {
          const isFilled = Boolean(digit);
          return (
            <input
              key={index}
              ref={(el) => {
                inputsRef.current[index] = el;
              }}
              id={`${idPrefix}-${index}`}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              maxLength={1}
              value={digit}
              disabled={disabled}
              aria-label={`Chữ số OTP thứ ${index + 1}`}
              aria-invalid={error ? "true" : undefined}
              data-filled={isFilled ? "true" : "false"}
              className={[
                "auth-otp-box",
                isFilled ? "is-filled" : "",
                error ? "is-error" : ""
              ]
                .filter(Boolean)
                .join(" ")}
              onChange={(e) => handleChange(index, e.target.value)}
              onKeyDown={(e) => handleKeyDown(index, e)}
              onPaste={(e) => handlePaste(index, e)}
              onFocus={(e) => e.target.select()}
            />
          );
        })}
      </div>

      {error && (
        <p id={errorId} className="auth-field-error auth-otp-error" role="alert">
          <i className="bi bi-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
