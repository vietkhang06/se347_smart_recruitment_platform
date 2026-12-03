import { forwardRef, useId } from "react";

/**
 * Input chuẩn cho Authentication Design System:
 * - Cao 46–48px, bo góc 10px, viền #DCE3DF, focus ring #128052.
 * - Hỗ trợ icon outline bên trái (bootstrap-icons), slot bên phải, gợi ý & thông báo lỗi nhất quán.
 */
const AuthInput = forwardRef(function AuthInput(
  {
    id,
    label,
    labelRight,
    icon,
    rightSlot,
    error,
    errorRole = "alert",
    success,
    hint,
    required = false,
    showRequiredMark = false,
    className = "",
    inputClassName = "",
    type = "text",
    ...rest
  },
  ref
) {
  const fallbackId = useId();
  const inputId = id || fallbackId;
  const errorId = error ? `${inputId}-error` : undefined;
  const successId = !error && success ? `${inputId}-success` : undefined;
  const hintId = !error && !success && hint ? `${inputId}-hint` : undefined;
  const describedBy = [rest["aria-describedby"], errorId, successId, hintId]
    .filter(Boolean)
    .join(" ") || undefined;

  return (
    <div className={`auth-field ${className}`.trim()}>
      {(label || labelRight) && (
        <div className="auth-field-label-row">
          {label && (
            <label htmlFor={inputId} className="auth-field-label">
              {label}
              {required && showRequiredMark && (
                <span className="auth-field-required" aria-hidden="true">
                  *
                </span>
              )}
            </label>
          )}
          {labelRight && <div>{labelRight}</div>}
        </div>
      )}

      <div className="auth-input-wrapper">
        {icon && (
          <span className="auth-input-icon" aria-hidden="true">
            <i className={`bi ${icon}`} />
          </span>
        )}

        <input
          ref={ref}
          id={inputId}
          type={type}
          required={required}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          className={[
            "auth-input-control",
            icon ? "has-left-icon" : "",
            rightSlot ? "has-right-slot" : "",
            error ? "is-error" : "",
            !error && success ? "is-success" : "",
            inputClassName
          ]
            .filter(Boolean)
            .join(" ")}
          {...rest}
        />

        {rightSlot && <div className="auth-input-right">{rightSlot}</div>}
      </div>

      {error && (
        <p id={errorId} className="auth-field-error" role={errorRole || undefined}>
          <i className="bi bi-exclamation-circle" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {!error && success && (
        <p id={successId} className="auth-field-success" aria-live="polite">
          <i className="bi bi-check-circle" aria-hidden="true" />
          <span>{success}</span>
        </p>
      )}

      {!error && !success && hint && (
        <p id={hintId} className="auth-field-hint">
          {hint}
        </p>
      )}
    </div>
  );
});

export default AuthInput;
