import { Link } from "react-router-dom";

/**
 * Nút chuẩn cho Authentication Design System:
 * - Cao 46–48px, bo góc 10px, hỗ trợ primary | secondary | outline | ghost | brand-outline.
 * - Hỗ trợ trạng thái loading, icon outline trái/phải, và render thành Router Link khi truyền prop `to`.
 */
export default function AuthButton({
  children,
  variant = "primary",
  type = "button",
  fullWidth = false,
  loading = false,
  loadingText,
  disabled = false,
  icon,
  iconRight,
  to,
  className = "",
  ...rest
}) {
  const isDisabled = disabled || loading;
  const classes = [
    "auth-btn",
    `auth-btn--${variant}`,
    fullWidth ? "auth-btn--full" : "",
    className
  ]
    .filter(Boolean)
    .join(" ");

  const content = (
    <>
      {loading && <span className="auth-btn-spinner" aria-hidden="true" />}
      {!loading && icon && <i className={`bi ${icon}`} aria-hidden="true" />}
      <span>{loading && loadingText ? loadingText : children}</span>
      {!loading && iconRight && <i className={`bi ${iconRight}`} aria-hidden="true" />}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={classes}
        aria-disabled={isDisabled ? "true" : undefined}
        tabIndex={isDisabled ? -1 : undefined}
        {...rest}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type={type}
      className={classes}
      disabled={isDisabled}
      aria-busy={loading ? "true" : undefined}
      {...rest}
    >
      {content}
    </button>
  );
}
