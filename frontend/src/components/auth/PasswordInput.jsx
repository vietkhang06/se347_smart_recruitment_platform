import { forwardRef, useState } from "react";
import AuthInput from "./AuthInput";

/**
 * Ô nhập mật khẩu tái sử dụng AuthInput, tích hợp nút bật/tắt hiển thị
 * với icon outline (bi-eye / bi-eye-slash) và aria-pressed chuẩn accessibility.
 */
const PasswordInput = forwardRef(function PasswordInput(
  {
    icon = "bi-lock",
    showToggleLabel = "Hiện mật khẩu",
    hideToggleLabel = "Ẩn mật khẩu",
    disabled = false,
    ...props
  },
  ref
) {
  const [visible, setVisible] = useState(false);

  return (
    <AuthInput
      ref={ref}
      type={visible ? "text" : "password"}
      icon={icon}
      disabled={disabled}
      rightSlot={
        <button
          type="button"
          className="auth-password-toggle"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? hideToggleLabel : showToggleLabel}
          aria-pressed={visible}
          disabled={disabled}
        >
          <i className={`bi ${visible ? "bi-eye-slash" : "bi-eye"}`} aria-hidden="true" />
        </button>
      }
      {...props}
    />
  );
});

export default PasswordInput;
