import { Link } from "react-router-dom";
import StepProgress from "./StepProgress";

const ROLE_PRESETS = {
  candidate: {
    eyebrow: "Không gian Ứng viên",
    title: "Tìm đúng cơ hội, nâng tầm sự nghiệp",
    description:
      "Quản lý hồ sơ, đối sánh CV–JD minh bạch bằng AI và theo dõi tiến trình phỏng vấn tại một nơi duy nhất."
  },
  employer: {
    eyebrow: "Không gian Nhà tuyển dụng",
    title: "Tuyển dụng chính xác, tiết kiệm thời gian",
    description:
      "Đăng tin, sàng lọc hồ sơ theo độ phù hợp kỹ năng và điều phối quy trình phỏng vấn xuyên suốt."
  },
  default: {
    eyebrow: "MatchaJob Platform",
    title: "Tuyển dụng thông minh, kết nối đúng nhân tài",
    description:
      "Nền tảng tuyển dụng tích hợp AI Matching giúp ứng viên và doanh nghiệp gặp nhau nhanh chóng, minh bạch."
  }
};

function BrandIllustration({ role = "default" }) {
  if (role === "employer") {
    return (
      <svg
        viewBox="0 0 240 132"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="16" y="16" width="208" height="100" rx="12" strokeOpacity="0.45" />
        <line x1="16" y1="40" x2="224" y2="40" strokeOpacity="0.3" />
        <circle cx="32" cy="28" r="3" strokeOpacity="0.6" />
        <circle cx="44" cy="28" r="3" strokeOpacity="0.6" />
        <rect x="30" y="54" width="54" height="46" rx="8" strokeOpacity="0.7" />
        <line x1="40" y1="68" x2="72" y2="68" strokeOpacity="0.8" />
        <line x1="40" y1="78" x2="64" y2="78" strokeOpacity="0.45" />
        <rect x="94" y="54" width="54" height="46" rx="8" strokeOpacity="0.95" />
        <path d="M106 78l6 6 14-14" strokeWidth="2" />
        <rect x="158" y="54" width="52" height="46" rx="8" strokeOpacity="0.55" />
        <line x1="168" y1="68" x2="198" y2="68" strokeOpacity="0.65" />
        <line x1="168" y1="78" x2="190" y2="78" strokeOpacity="0.4" />
      </svg>
    );
  }

  if (role === "candidate") {
    return (
      <svg
        viewBox="0 0 240 132"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="20" y="16" width="124" height="100" rx="12" strokeOpacity="0.55" />
        <circle cx="52" cy="46" r="14" strokeOpacity="0.85" />
        <line x1="76" y1="40" x2="128" y2="40" strokeOpacity="0.85" />
        <line x1="76" y1="52" x2="114" y2="52" strokeOpacity="0.5" />
        <line x1="36" y1="78" x2="126" y2="78" strokeOpacity="0.5" />
        <line x1="36" y1="92" x2="108" y2="92" strokeOpacity="0.38" />
        <rect x="156" y="34" width="64" height="64" rx="12" strokeOpacity="0.95" />
        <path d="M174 66l9 9 20-20" strokeWidth="2.1" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 240 132"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="18" y="24" width="76" height="84" rx="10" strokeOpacity="0.6" />
      <circle cx="56" cy="50" r="11" strokeOpacity="0.85" />
      <line x1="34" y1="76" x2="78" y2="76" strokeOpacity="0.6" />
      <line x1="40" y1="88" x2="72" y2="88" strokeOpacity="0.4" />
      <path d="M102 66h36" strokeDasharray="4 4" strokeOpacity="0.7" />
      <circle cx="120" cy="66" r="12" strokeOpacity="0.95" />
      <path d="M115 66l3.5 3.5 6.5-7" strokeWidth="1.8" />
      <rect x="146" y="24" width="76" height="84" rx="10" strokeOpacity="0.6" />
      <rect x="162" y="42" width="44" height="10" rx="4" strokeOpacity="0.8" />
      <line x1="162" y1="68" x2="206" y2="68" strokeOpacity="0.6" />
      <line x1="162" y1="82" x2="194" y2="82" strokeOpacity="0.4" />
    </svg>
  );
}

/**
 * Panel trái của Authentication Layout (38% desktop / 32% tablet / ẩn trên mobile).
 * - Nền xanh MatchaJob (#128052), không chứa logo header hay nút về trang chủ, không spam card quảng cáo.
 * - Hỗ trợ thay đổi nội dung theo màn hình và theo vai trò (candidate | employer | default).
 * - Có thể hiển thị hình minh họa line-art tối giản hoặc tiến trình các bước dọc (StepProgress).
 */
export default function AuthBrandPanel({
  role = "default",
  eyebrow,
  title,
  description,
  illustration,
  showIllustration = true,
  steps = [],
  activeStep = 0,
  action,
  footer,
  className = ""
}) {
  const preset = ROLE_PRESETS[role] || ROLE_PRESETS.default;
  const resolvedEyebrow = eyebrow !== undefined ? eyebrow : preset.eyebrow;
  const showEyebrowBadge =
    Boolean(resolvedEyebrow) &&
    !/^matchajob(\s+platform)?$/i.test(String(resolvedEyebrow).trim());
  const resolvedTitle = title || preset.title;
  const resolvedDesc = description !== undefined ? description : preset.description;
  const hasSteps = Array.isArray(steps) && steps.length > 0;

  return (
    <aside className={`auth-brand-panel ${className}`.trim()} aria-label="Giới thiệu MatchaJob">
      <div className="auth-brand-top">
        <Link
          to="/"
          className="auth-brand-home-link"
          aria-label="MatchaJob - Về trang chủ"
          title="Về trang chủ MatchaJob"
        >
          <span className="auth-brand-logo-mark" aria-hidden="true">
            <img src="/assets/logo.svg" alt="" width="24" height="24" />
          </span>
          <span className="auth-brand-wordmark">MatchaJob</span>
        </Link>
      </div>

      <div className="auth-brand-content">
        {showEyebrowBadge && <span className="auth-brand-eyebrow">{resolvedEyebrow}</span>}
        <h2 className="auth-brand-title">{resolvedTitle}</h2>
        <span className="auth-brand-divider" aria-hidden="true" />
        {resolvedDesc && <p className="auth-brand-desc">{resolvedDesc}</p>}

        {hasSteps && (
          <div className="auth-brand-steps">
            <StepProgress
              steps={steps}
              activeStep={activeStep}
              orientation="vertical"
              variant="on-brand"
            />
          </div>
        )}
      </div>

      {!hasSteps && showIllustration && (
        <div className="auth-brand-illustration">
          {illustration || <BrandIllustration role={role} />}
        </div>
      )}

      {(action || footer) && (
        <div className="auth-brand-footer">
          {action}
          {footer}
        </div>
      )}
    </aside>
  );
}
