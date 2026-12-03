import { Link } from "react-router-dom";
import StepProgress from "./StepProgress";

/**
 * Khu vực render form của Panel phải:
 * - Cố định max-width 530px, căn giữa ổn định khi chuyển giữa các màn hình / bước form.
 * - Trên mobile (< 768px) khi panel trái ẩn đi, hiển thị logo MatchaJob gọn để quay về trang chủ.
 * - Hỗ trợ nút `backAction` (`← Quay lại`) thống nhất cho các màn hình nhiều bước liên tiếp.
 */
export default function AuthFormContainer({
  title,
  subtitle,
  backAction,
  steps = [],
  activeStep = 0,
  footer,
  children,
  className = ""
}) {
  const hasSteps = Array.isArray(steps) && steps.length > 0;

  return (
    <div className={`auth-form-container ${className}`.trim()}>
      <div className="auth-mobile-brand-bar">
        <Link
          to="/"
          className="auth-mobile-brand-link"
          aria-label="MatchaJob - Về trang chủ"
          title="Về trang chủ MatchaJob"
        >
          <img src="/assets/logo.svg" alt="" width="28" height="28" />
          <span>MatchaJob</span>
        </Link>
      </div>

      {backAction && (
        <div className="auth-form-back-row">
          {backAction.to ? (
            <Link to={backAction.to} className="auth-back-link">
              <i className="bi bi-arrow-left" aria-hidden="true" />
              <span>{backAction.label || "Quay lại"}</span>
            </Link>
          ) : (
            <button
              type="button"
              className="auth-back-link"
              onClick={backAction.onClick}
              disabled={Boolean(backAction.disabled)}
            >
              <i className="bi bi-arrow-left" aria-hidden="true" />
              <span>{backAction.label || "Quay lại"}</span>
            </button>
          )}
        </div>
      )}

      {hasSteps && (
        <div className="auth-form-mobile-steps">
          <StepProgress
            steps={steps}
            activeStep={activeStep}
            orientation="horizontal"
            variant="default"
          />
        </div>
      )}

      {(title || subtitle) && (
        <header className="auth-form-header">
          {title && <h1 className="auth-form-title">{title}</h1>}
          {subtitle && <p className="auth-form-subtitle">{subtitle}</p>}
        </header>
      )}

      <div className="auth-form-body">{children}</div>

      {footer && <div className="auth-form-footer">{footer}</div>}
    </div>
  );
}
