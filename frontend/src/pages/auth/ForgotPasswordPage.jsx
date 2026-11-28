import { useRef, useState } from "react";
import { authService } from "../../services/authService";
import {
  AuthLayout,
  AuthInput,
  AuthButton,
  AuthTransition,
  FormNavigation
} from "../../components/auth";
import { normalizeEmail, validateEmail } from "../../services/authValidation";
import "../../styles/billing.css";

const GENERIC_RECOVERY_SUCCESS_MESSAGE =
  "Nếu địa chỉ email này tồn tại trong hệ thống, chúng tôi đã gửi hướng dẫn khôi phục mật khẩu tới hộp thư của bạn.";

function resolveForgotErrorMessage(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const raw = String(error?.message || "").trim();

  if (code === "ENDPOINT_NOT_IMPLEMENTED" || status === 501) {
    return (
      raw ||
      "API yêu cầu khôi phục mật khẩu hiện chưa được kích hoạt ở phía Backend."
    );
  }
  if (status === 429 || code === "RATE_LIMITED" || code === "TOO_MANY_REQUESTS") {
    return "Bạn đã gửi yêu cầu quá nhiều lần. Vui lòng chờ một lát rồi thử lại.";
  }
  if (status === 0 || status >= 500 || /failed to fetch|network|kết nối/i.test(raw)) {
    return "Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.";
  }
  // Không tiết lộ email có hay không tồn tại trong hệ thống
  if (/not found|không tồn tại|chưa đăng ký/i.test(raw)) {
    return "Không thể xử lý yêu cầu lúc này. Vui lòng thử lại sau.";
  }
  return raw || "Không thể gửi yêu cầu khôi phục mật khẩu lúc này. Vui lòng thử lại.";
}

function ForgotPasswordIllustration() {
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
      <rect x="44" y="50" width="96" height="64" rx="12" strokeOpacity="0.82" />
      <path d="M68 50V36a24 24 0 0 1 48 0v14" strokeOpacity="0.82" />
      <circle cx="92" cy="79" r="7" strokeOpacity="0.95" />
      <path d="M92 86v10" strokeOpacity="0.95" />
      <circle cx="176" cy="48" r="18" strokeOpacity="0.9" />
      <path d="M168 48h16M176 40v16" strokeOpacity="0.55" />
      <path d="M148 92h54" strokeDasharray="4 4" strokeOpacity="0.55" />
    </svg>
  );
}

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [devResetPath, setDevResetPath] = useState("");

  const submittingRef = useRef(false);
  const emailRef = useRef(null);

  const handleEmailChange = (event) => {
    const val = event.target.value;
    setEmail(val);
    if (formError) setFormError("");
    if (hasSubmitted) {
      setEmailError(validateEmail(val));
    } else if (emailError) {
      setEmailError("");
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy || submittingRef.current || submittedSuccess) return;

    setHasSubmitted(true);
    setFormError("");

    const err = validateEmail(email);
    if (err) {
      setEmailError(err);
      if (emailRef.current) {
        emailRef.current.focus?.();
        emailRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
      }
      return;
    }

    setEmailError("");
    submittingRef.current = true;
    setBusy(true);

    try {
      const response = await authService.requestPasswordReset({ email: normalizeEmail(email) });
      const previewPath = String(response?.devResetPath || response?.dev_reset_path || "").trim();
      setDevResetPath(previewPath.startsWith("/reset-password") ? previewPath : "");
      setSubmittedSuccess(true);
    } catch (apiError) {
      setFormError(resolveForgotErrorMessage(apiError));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Khôi phục mật khẩu"
      title={submittedSuccess ? "Kiểm tra hộp thư của bạn" : "Quên mật khẩu?"}
      subtitle={
        submittedSuccess
          ? "Yêu cầu khôi phục mật khẩu đã được hệ thống tiếp nhận."
          : "Nhập địa chỉ email liên kết với tài khoản để nhận hướng dẫn khôi phục."
      }
      brandTitle="Khôi phục quyền truy cập an toàn."
      brandDescription="Chúng tôi luôn bảo vệ dữ liệu tài khoản và chỉ cấp quyền đặt lại mật khẩu thông qua liên kết/mã xác thực có thời hạn."
      illustration={<ForgotPasswordIllustration />}
      transitionMode="screen"
      transitionKey="forgot-password-screen"
    >
      {submittedSuccess ? (
        <AuthTransition mode="fade" transitionKey="forgot-password-success">
          <div className="auth-state-panel" role="status" data-testid="forgot-password-success">
            <span className="auth-state-icon auth-state-icon--success" aria-hidden="true">
              <i className="bi bi-envelope-check" />
            </span>

            <p className="auth-form-subtitle mb-0">{GENERIC_RECOVERY_SUCCESS_MESSAGE}</p>

            <p className="auth-field-hint">
              Vui lòng kiểm tra cả thư mục Spam/Quảng cáo nếu bạn chưa thấy email trong vài phút.
            </p>

            {devResetPath && (
              <div className="mj-dev-reset-box" data-testid="forgot-dev-reset-box">
                <div className="mj-dev-reset-box__title">
                  <i className="bi bi-wrench-adjustable-circle" aria-hidden="true" />
                  <span>Liên kết khôi phục (Môi trường thử nghiệm cục bộ)</span>
                </div>
                <p className="mj-dev-reset-box__desc">
                  Máy chủ cục bộ chưa cấu hình SMTP gửi email thật. Bạn có thể mở trực tiếp liên kết đặt lại mật khẩu có hiệu lực 15 phút bên dưới:
                </p>
                <AuthButton to={devResetPath} variant="primary" fullWidth iconRight="bi-arrow-right">
                  Đặt lại mật khẩu ngay
                </AuthButton>
              </div>
            )}

            <AuthButton to="/login" variant={devResetPath ? "secondary" : "primary"} fullWidth icon="bi-arrow-left">
              Quay lại đăng nhập
            </AuthButton>
          </div>
        </AuthTransition>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          {formError && (
            <div className="auth-alert auth-alert--error" role="alert">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <AuthInput
            ref={emailRef}
            id="forgot-email"
            label="Địa chỉ Email"
            aria-label="Email"
            type="email"
            icon="bi-envelope"
            autoComplete="email"
            maxLength={255}
            required
            disabled={busy}
            placeholder="name@example.com"
            value={email}
            error={emailError}
            onChange={handleEmailChange}
          />

          <AuthButton
            type="submit"
            variant="primary"
            fullWidth
            loading={busy}
            loadingText="Đang gửi yêu cầu…"
          >
            Gửi yêu cầu
          </AuthButton>

          <FormNavigation
            showActions={false}
            switchText="Nhớ ra mật khẩu rồi?"
            switchLinkLabel="Quay lại đăng nhập"
            switchLinkTo="/login"
          />
        </form>
      )}
    </AuthLayout>
  );
}
