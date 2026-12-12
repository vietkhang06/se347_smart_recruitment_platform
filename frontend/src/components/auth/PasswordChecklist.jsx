import { evaluatePasswordCriteria } from "../../services/authValidation";

/**
 * Component PasswordChecklist dùng chung cho toàn hệ thống Authentication
 * (Đăng ký Ứng viên, Đăng ký Nhà tuyển dụng, Đặt lại / Đổi mật khẩu).
 * - Hiển thị 5 tiêu chí bắt buộc với icon outline.
 * - Chưa đạt: icon outline màu xám (#64746C).
 * - Đạt: icon check outline màu xanh MatchaJob (#128052).
 */
export default function PasswordChecklist({
  password = "",
  className = "",
  ariaLabel = "Tiêu chí mật khẩu"
}) {
  const { items } = evaluatePasswordCriteria(password);

  return (
    <ul
      className={`auth-password-checklist ${className}`.trim()}
      aria-label={ariaLabel}
      aria-live="polite"
    >
      {items.map((item) => (
        <li
          key={item.key}
          className={`auth-password-rule ${item.met ? "is-met" : "is-unmet"}`}
          data-rule={item.key}
          data-met={item.met ? "true" : "false"}
        >
          <i
            className={`bi ${item.met ? "bi-check-circle" : "bi-circle"}`}
            aria-hidden="true"
          />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
