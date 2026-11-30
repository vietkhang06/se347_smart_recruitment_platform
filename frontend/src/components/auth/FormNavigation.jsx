import { Link } from "react-router-dom";
import AuthButton from "./AuthButton";

/**
 * Thanh điều hướng cho form Authentication:
 * - Hỗ trợ điều hướng bước (Quay lại / Tiếp tục hoặc Hoàn tất) chuẩn cảm ứng.
 * - Hỗ trợ dòng liên kết chuyển màn hình (VD: Chưa có tài khoản? Đăng ký ngay).
 */
export default function FormNavigation({
  onBack,
  backLabel = "Quay lại",
  backDisabled = false,
  onNext,
  nextLabel = "Tiếp tục",
  nextType = "submit",
  nextDisabled = false,
  loading = false,
  loadingText,
  nextIconRight,
  showActions = true,
  switchText,
  switchLinkLabel,
  switchLinkTo,
  className = ""
}) {
  const hasBack = typeof onBack === "function";

  return (
    <div className={`auth-form-nav ${className}`.trim()}>
      {showActions && (
        <div className={`auth-form-nav-actions ${hasBack ? "" : "is-single"}`.trim()}>
          {hasBack && (
            <AuthButton
              type="button"
              variant="outline"
              icon="bi-arrow-left"
              onClick={onBack}
              disabled={backDisabled || loading}
              className="auth-form-nav-back"
            >
              {backLabel}
            </AuthButton>
          )}

          <AuthButton
            type={nextType}
            variant="primary"
            onClick={nextType === "button" ? onNext : undefined}
            disabled={nextDisabled}
            loading={loading}
            loadingText={loadingText}
            iconRight={nextIconRight}
            fullWidth={!hasBack}
          >
            {nextLabel}
          </AuthButton>
        </div>
      )}

      {(switchText || switchLinkLabel) && (
        <div className="auth-form-nav-switch">
          {switchText && <span>{switchText} </span>}
          {switchLinkLabel && switchLinkTo && (
            <Link to={switchLinkTo} className="auth-form-nav-link">
              {switchLinkLabel}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
