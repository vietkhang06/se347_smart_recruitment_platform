import "../../styles/auth.css";
import AuthBrandPanel from "./AuthBrandPanel";
import AuthFormContainer from "./AuthFormContainer";
import AuthTransition from "./AuthTransition";

/**
 * Layout Authentication dùng chung cho MatchaJob (Prompt 01):
 * - Desktop: 2 panel (38% panel trái nền xanh #128052 / 62% panel phải nền trắng #FFFFFF).
 * - Tablet: 32% / 68% ưu tiên diện tích cho form.
 * - Mobile: ẩn panel trái, chỉ hiển thị khu vực form tối ưu cảm ứng.
 * - Không sử dụng header/footer trang web thông thường, không hiển thị logo hay nút về trang chủ ở header.
 */
export default function AuthLayout({
  role = "default",
  eyebrow,
  title,
  subtitle,
  backAction,
  brandTitle,
  brandSubtitle,
  brandDescription,
  illustration,
  showIllustration = true,
  steps = [],
  activeStep = 0,
  brandAction,
  brandFooter,
  formFooter,
  transitionKey,
  transitionMode = "screen",
  transitionDirection = "forward",
  children
}) {
  const resolvedBrandDescription =
    brandDescription !== undefined ? brandDescription : brandSubtitle;

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <AuthBrandPanel
          role={role}
          eyebrow={eyebrow}
          title={brandTitle}
          description={resolvedBrandDescription}
          illustration={illustration}
          showIllustration={showIllustration}
          steps={steps}
          activeStep={activeStep}
          action={brandAction}
          footer={brandFooter}
        />

        <section className="auth-form-panel" aria-label={title || "Xác thực tài khoản"}>
          <AuthTransition
            mode={transitionMode}
            direction={transitionDirection}
            transitionKey={transitionKey}
          >
            <AuthFormContainer
              title={title}
              subtitle={subtitle}
              backAction={backAction}
              steps={steps}
              activeStep={activeStep}
              footer={formFooter}
            >
              {children}
            </AuthFormContainer>
          </AuthTransition>
        </section>
      </div>
    </div>
  );
}
