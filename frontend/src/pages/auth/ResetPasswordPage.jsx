import { useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { authService } from "../../services/authService";
import {
  AuthLayout,
  PasswordInput,
  PasswordChecklist,
  AuthButton,
  AuthTransition,
  FormNavigation
} from "../../components/auth";
import {
  validateConfirmPassword,
  validateStrongPassword
} from "../../services/authValidation";

function isInvalidOrExpiredTokenError(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const raw = String(error?.message || "").trim();
  return (
    status === 410 ||
    code === "RESET_TOKEN_INVALID" ||
    code === "RESET_TOKEN_EXPIRED" ||
    code === "INVALID_TOKEN" ||
    code === "TOKEN_EXPIRED" ||
    /token.*(invalid|expired|used)|liên kết.*(hết hạn|không hợp lệ)|mã đặt lại.*(hết hạn|không hợp lệ)/i.test(
      raw
    )
  );
}

function resolveResetErrorMessage(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const raw = String(error?.message || "").trim();

  if (code === "ENDPOINT_NOT_IMPLEMENTED" || status === 501) {
    return (
      raw ||
      "API đặt lại mật khẩu mới hiện chưa được kích hoạt ở phía Backend."
    );
  }
  if (isInvalidOrExpiredTokenError(error)) {
    return "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng gửi lại yêu cầu khôi phục mới.";
  }
  if (status === 429 || code === "RATE_LIMITED") {
    return "Bạn đã thao tác quá nhiều lần. Vui lòng chờ một lát rồi thử lại.";
  }
  if (status === 0 || status >= 500 || /failed to fetch|network|kết nối/i.test(raw)) {
    return "Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.";
  }
  return raw || "Không thể cập nhật mật khẩu mới. Vui lòng thử lại.";
}

function ResetPasswordIllustration() {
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
      <rect x="34" y="42" width="100" height="68" rx="12" strokeOpacity="0.82" />
      <path d="M58 42V32a26 26 0 0 1 52 0v10" strokeOpacity="0.82" />
      <circle cx="84" cy="76" r="10" strokeOpacity="0.95" />
      <path d="M80 76l3 3 6-6" strokeWidth="1.9" />
      <rect x="148" y="34" width="60" height="76" rx="10" strokeOpacity="0.6" />
      <line x1="162" y1="56" x2="194" y2="56" strokeOpacity="0.85" />
      <line x1="162" y1="72" x2="188" y2="72" strokeOpacity="0.55" />
      <line x1="162" y1="88" x2="182" y2="88" strokeOpacity="0.4" />
    </svg>
  );
}

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();

  const resetToken = String(
    searchParams.get("token") || location.state?.token || ""
  ).trim();
  const email = String(searchParams.get("email") || location.state?.email || "").trim();

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [formError, setFormError] = useState("");
  const [tokenInvalidReason, setTokenInvalidReason] = useState(
    resetToken ? "" : "Liên kết đặt lại mật khẩu thiếu mã xác thực hoặc không hợp lệ."
  );
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);

  const submittingRef = useRef(false);
  const passwordRef = useRef(null);
  const confirmRef = useRef(null);

  const shouldEvaluateConfirm = confirmTouched || hasSubmitted;
  const liveConfirmError = shouldEvaluateConfirm
    ? validateConfirmPassword(password, confirmPassword)
    : "";
  const liveConfirmSuccess =
    shouldEvaluateConfirm && !liveConfirmError && Boolean(password) && Boolean(confirmPassword)
      ? "Mật khẩu xác nhận trùng khớp."
      : "";

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy || submittingRef.current || completed || tokenInvalidReason) return;

    setHasSubmitted(true);
    setFormError("");

    const pwErr = validateStrongPassword(password);
    const confirmErr = validateConfirmPassword(password, confirmPassword);
    setPasswordError(pwErr);

    if (pwErr || confirmErr) {
      const target = pwErr ? passwordRef.current : confirmRef.current;
      target?.focus?.();
      target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      await authService.confirmPasswordReset({
        token: resetToken,
        email,
        newPassword: password
      });
      setCompleted(true);
      setPassword("");
      setConfirmPassword("");
      setConfirmTouched(false);
    } catch (err) {
      const msg = resolveResetErrorMessage(err);
      if (isInvalidOrExpiredTokenError(err)) {
        setTokenInvalidReason(msg);
      } else {
        setFormError(msg);
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      eyebrow="Bảo mật tài khoản"
      title={
        completed
          ? "Cập nhật mật khẩu thành công"
          : tokenInvalidReason
            ? "Liên kết không hợp lệ"
            : "Đặt lại mật khẩu"
      }
      subtitle={
        completed
          ? "Bạn đã có thể sử dụng mật khẩu mới để đăng nhập vào MatchaJob."
          : tokenInvalidReason
            ? "Liên kết đặt lại mật khẩu không còn hiệu lực hoặc đã hết hạn."
            : "Tạo mật khẩu mới đáp ứng đầy đủ tiêu chí an toàn cho tài khoản của bạn."
      }
      brandTitle="Thiết lập mật khẩu mới an toàn."
      brandDescription="Sử dụng mật khẩu mạnh, duy nhất để bảo vệ hồ sơ cá nhân và dữ liệu tuyển dụng của bạn."
      illustration={<ResetPasswordIllustration />}
      transitionMode="screen"
      transitionKey="reset-password-screen"
    >
      {completed ? (
        <AuthTransition mode="fade" transitionKey="reset-password-success">
          <div className="auth-state-panel" role="status" data-testid="reset-password-success">
            <span className="auth-state-icon auth-state-icon--success" aria-hidden="true">
              <i className="bi bi-shield-check" />
            </span>

            <p className="auth-form-subtitle mb-0">
              Mật khẩu của bạn đã được cập nhật thành công. Hãy đăng nhập lại bằng mật khẩu mới.
            </p>

            <AuthButton
              to="/login"
              state={email ? { prefillEmail: email } : undefined}
              variant="primary"
              fullWidth
              iconRight="bi-arrow-right"
            >
              Đăng nhập ngay
            </AuthButton>
          </div>
        </AuthTransition>
      ) : tokenInvalidReason ? (
        <AuthTransition mode="fade" transitionKey="reset-token-invalid">
          <div className="auth-state-panel" role="alert" data-testid="reset-token-error">
            <span className="auth-state-icon auth-state-icon--error" aria-hidden="true">
              <i className="bi bi-exclamation-triangle" />
            </span>

            <p className="auth-form-subtitle mb-0">{tokenInvalidReason}</p>

            <AuthButton to="/forgot-password" variant="primary" fullWidth iconRight="bi-arrow-right">
              Gửi lại yêu cầu khôi phục mật khẩu
            </AuthButton>

            <FormNavigation
              showActions={false}
              switchText="Hoặc"
              switchLinkLabel="Quay lại đăng nhập"
              switchLinkTo="/login"
            />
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

          <PasswordInput
            ref={passwordRef}
            id="reset-password"
            label="Mật khẩu mới"
            aria-label="Mật khẩu mới"
            autoComplete="new-password"
            minLength={8}
            required
            disabled={busy}
            placeholder="Nhập mật khẩu mới của bạn"
            value={password}
            error={passwordError}
            onChange={(e) => {
              const val = e.target.value;
              setPassword(val);
              if (formError) setFormError("");
              if (hasSubmitted) {
                setPasswordError(validateStrongPassword(val));
              } else if (passwordError) {
                setPasswordError("");
              }
            }}
          />

          <PasswordChecklist password={password} />

          <PasswordInput
            ref={confirmRef}
            id="reset-confirm-password"
            label="Xác nhận mật khẩu mới"
            aria-label="Xác nhận mật khẩu mới"
            autoComplete="new-password"
            required
            disabled={busy}
            placeholder="Nhập lại mật khẩu mới phía trên"
            value={confirmPassword}
            error={liveConfirmError}
            success={liveConfirmSuccess}
            onBlur={() => {
              if (confirmPassword || hasSubmitted) {
                setConfirmTouched(true);
              }
            }}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              if (!confirmTouched) setConfirmTouched(true);
              if (formError) setFormError("");
            }}
          />

          <AuthButton
            type="submit"
            variant="primary"
            fullWidth
            loading={busy}
            loadingText="Đang cập nhật…"
          >
            Cập nhật mật khẩu
          </AuthButton>

          <FormNavigation
            showActions={false}
            switchText="Nhớ ra mật khẩu cũ?"
            switchLinkLabel="Quay lại đăng nhập"
            switchLinkTo="/login"
          />
        </form>
      )}
    </AuthLayout>
  );
}
