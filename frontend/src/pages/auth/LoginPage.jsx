import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import {
  AuthLayout,
  AuthInput,
  PasswordInput,
  AuthButton,
  GoogleAuthButton,
  FormNavigation
} from "../../components/auth";
import {
  DEFAULT_INVALID_CREDENTIALS_MESSAGE,
  DEFAULT_SESSION_EXPIRED_MESSAGE,
  formatAuthHttpError,
  getRoleHomePath,
  isReturnPathAllowedForRole
} from "../../services/authPolicy";
import { authService } from "../../services/authService";
import {
  validateEmail as validateEmailValue,
  validateLoginPassword as validatePasswordValue
} from "../../services/authValidation";

export const REMEMBERED_EMAIL_KEY = "matchajob_remembered_email";

function readRememberedEmail() {
  try {
    return localStorage.getItem(REMEMBERED_EMAIL_KEY) || "";
  } catch {
    return "";
  }
}

function persistRememberedEmail(email, shouldRemember) {
  try {
    if (shouldRemember && email) {
      localStorage.setItem(REMEMBERED_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn storage
  }
}

function resolveLoginErrorMessage(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const raw = String(error?.message || "").trim();

  if (
    code === "ACCOUNT_NOT_ACTIVATED" ||
    code === "EMAIL_NOT_VERIFIED" ||
    /chưa.*xác (minh|thực)|not (verified|activated)/i.test(raw)
  ) {
    return "Tài khoản chưa được xác thực email. Vui lòng kiểm tra hộp thư và kích hoạt tài khoản trước khi đăng nhập.";
  }

  if (code === "ACCOUNT_SUSPENDED") {
    return "Tài khoản của bạn đã bị khóa bởi quản trị viên. Vui lòng liên hệ hỗ trợ.";
  }

  if (
    status === 0 ||
    status >= 500 ||
    /failed to fetch|networkerror|load failed|kết nối/i.test(raw)
  ) {
    return "Không thể kết nối tới máy chủ hoặc hệ thống đang bận. Vui lòng kiểm tra mạng và thử lại.";
  }

  // Tránh tiết lộ email có tồn tại trong hệ thống hay không
  if (
    /chưa có trong danh sách|không tồn tại|user not found|email not found|account not found/i.test(raw)
  ) {
    return DEFAULT_INVALID_CREDENTIALS_MESSAGE;
  }

  return formatAuthHttpError(error, { context: "login" });
}

function LoginCareerIllustration() {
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
      {/* Briefcase / Career */}
      <rect x="24" y="42" width="76" height="58" rx="10" strokeOpacity="0.82" />
      <path d="M48 42v-8a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v8" strokeOpacity="0.82" />
      <path d="M24 66h76" strokeOpacity="0.45" />
      <circle cx="62" cy="66" r="4" strokeOpacity="0.9" />
      {/* Connection path */}
      <path d="M108 70h24" strokeDasharray="4 4" strokeOpacity="0.7" />
      <circle cx="120" cy="70" r="10" strokeOpacity="0.92" />
      <path d="M116 70l2.8 2.8 5.4-5.6" strokeWidth="1.8" />
      {/* Opportunity / Company card */}
      <rect x="140" y="30" width="76" height="72" rx="10" strokeOpacity="0.65" />
      <circle cx="164" cy="52" r="9" strokeOpacity="0.85" />
      <line x1="180" y1="48" x2="204" y2="48" strokeOpacity="0.85" />
      <line x1="180" y1="57" x2="198" y2="57" strokeOpacity="0.5" />
      <line x1="154" y1="76" x2="202" y2="76" strokeOpacity="0.55" />
      <line x1="154" y1="88" x2="188" y2="88" strokeOpacity="0.38" />
    </svg>
  );
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, sessionNotice, clearSessionNotice } = useAuth() || {};

  const prefillEmail = String(location.state?.prefillEmail || "").trim();
  const initialRegisterNotice = location.state?.registerSuccess
    ? String(location.state?.registerMessage || "").trim() ||
      "Đăng ký tài khoản thành công! Vui lòng đăng nhập để tiếp tục."
    : "";

  const initialRemembered = readRememberedEmail();
  const [email, setEmail] = useState(prefillEmail || initialRemembered);
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(Boolean(!prefillEmail && initialRemembered));
  const [busy, setBusy] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ email: "", password: "" });
  const [formError, setFormError] = useState("");
  const [oauthNotice, setOauthNotice] = useState("");
  const [registerNotice, setRegisterNotice] = useState(initialRegisterNotice);

  const submittingRef = useRef(false);
  const emailInputRef = useRef(null);
  const passwordInputRef = useRef(null);

  const expiredNotice =
    sessionNotice ||
    (location.state?.sessionExpired
      ? location.state?.sessionMessage || DEFAULT_SESSION_EXPIRED_MESSAGE
      : "");

  // Nếu vừa chuyển từ màn hình đăng ký sang kèm email điền sẵn -> tự focus ô mật khẩu để đăng nhập nhanh
  useEffect(() => {
    if (prefillEmail && initialRegisterNotice) {
      passwordInputRef.current?.focus?.();
    }
  }, [prefillEmail, initialRegisterNotice]);

  // Nếu backend OAuth callback báo tài khoản Google mới chưa có vai trò -> chuyển luồng chọn vai trò
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("oauth") === "select_role") {
      navigate("/role", { replace: true });
    }
  }, [location.search, navigate]);

  const handleEmailChange = (event) => {
    const nextValue = event.target.value;
    setEmail(nextValue);
    if (formError) setFormError("");
    if (oauthNotice) setOauthNotice("");
    if (hasSubmitted) {
      setFieldErrors((prev) => ({
        ...prev,
        email: validateEmailValue(nextValue)
      }));
    } else if (fieldErrors.email) {
      setFieldErrors((prev) => ({ ...prev, email: "" }));
    }
  };

  const handlePasswordChange = (event) => {
    const nextValue = event.target.value;
    setPassword(nextValue);
    if (formError) setFormError("");
    if (hasSubmitted) {
      setFieldErrors((prev) => ({
        ...prev,
        password: validatePasswordValue(nextValue)
      }));
    } else if (fieldErrors.password) {
      setFieldErrors((prev) => ({ ...prev, password: "" }));
    }
  };

  const focusAndScrollField = (ref) => {
    const el = ref?.current;
    if (!el) return;
    if (typeof el.focus === "function") {
      el.focus();
    }
    if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy || submittingRef.current) return;

    setHasSubmitted(true);
    setFormError("");
    setOauthNotice("");
    setRegisterNotice("");

    const emailError = validateEmailValue(email);
    const passwordError = validatePasswordValue(password);

    if (emailError || passwordError) {
      setFieldErrors({ email: emailError, password: passwordError });
      focusAndScrollField(emailError ? emailInputRef : passwordInputRef);
      return;
    }

    setFieldErrors({ email: "", password: "" });
    submittingRef.current = true;
    setBusy(true);
    clearSessionNotice?.();

    try {
      const normalizedEmail = email.trim();
      const user = await login(normalizedEmail, null, password);
      persistRememberedEmail(normalizedEmail, rememberMe);

      const home = getRoleHomePath(user?.role);
      const from = location.state?.from;
      const canReturn = isReturnPathAllowedForRole(from, user?.role);

      navigate(canReturn ? from : home, {
        replace: true
      });
    } catch (err) {
      setFormError(resolveLoginErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (busy) return;
    setFormError("");
    setOauthNotice("");

    const googleClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
    if (googleClientId) {
      const redirect =
        typeof location.state?.from === "string" && location.state.from.startsWith("/")
          ? location.state.from
          : "";
      try {
        await authService.startGoogleOAuth({ role: "CANDIDATE", redirect });
      } catch (error) {
        setOauthNotice(error?.message || "Không thể mở đăng nhập Google.");
      }
      return;
    }

    const configuredOAuthUrl = String(import.meta.env.VITE_GOOGLE_OAUTH_URL || "").trim();
    if (configuredOAuthUrl && /^https?:\/\//i.test(configuredOAuthUrl)) {
      const target = new URL(configuredOAuthUrl);
      if (typeof location.state?.from === "string" && location.state.from.startsWith("/")) {
        target.searchParams.set("redirect", location.state.from);
      }
      window.location.assign(target.toString());
      return;
    }

    setOauthNotice(
      "Đăng nhập bằng Google hiện chưa được kích hoạt trên máy chủ Backend. Vui lòng sử dụng Email và Mật khẩu để đăng nhập."
    );
  };

  return (
    <AuthLayout
      eyebrow="MatchaJob"
      title="Chào mừng trở lại!"
      subtitle="Đăng nhập để tiếp tục hành trình cùng MatchaJob."
      brandTitle="Kết nối cơ hội, mở lối thành công."
      brandDescription="Khám phá công việc phù hợp và kết nối với những doanh nghiệp đang tìm kiếm nhân tài."
      illustration={<LoginCareerIllustration />}
      transitionMode="screen"
      transitionKey="login-screen"
    >
      <form onSubmit={handleSubmit} noValidate>
        {expiredNotice && !formError && (
          <div
            className="auth-alert auth-alert--warning"
            role="alert"
            data-testid="session-expired-notice"
          >
            <i className="bi bi-clock-history" aria-hidden="true" />
            <span>{expiredNotice}</span>
          </div>
        )}

        {registerNotice && !formError && !expiredNotice && (
          <div
            className="auth-alert auth-alert--info"
            role="status"
            data-testid="register-success-notice"
          >
            <i className="bi bi-check-circle" aria-hidden="true" />
            <span>{registerNotice}</span>
          </div>
        )}

        {formError && (
          <div className="auth-alert auth-alert--error" role="alert">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        {oauthNotice && (
          <div className="auth-alert auth-alert--info" role="status">
            <i className="bi bi-info-circle" aria-hidden="true" />
            <span>{oauthNotice}</span>
          </div>
        )}

        <AuthInput
          ref={emailInputRef}
          id="login-email"
          label="Địa chỉ Email"
          aria-label="Email"
          type="email"
          icon="bi-envelope"
          autoComplete="username"
          placeholder="name@example.com"
          maxLength={255}
          required
          disabled={busy}
          value={email}
          error={fieldErrors.email}
          onChange={handleEmailChange}
        />

        <PasswordInput
          ref={passwordInputRef}
          id="login-password"
          label="Mật khẩu"
          aria-label="Mật khẩu"
          autoComplete="current-password"
          placeholder="Nhập mật khẩu của bạn"
          required
          disabled={busy}
          value={password}
          error={fieldErrors.password}
          onChange={handlePasswordChange}
        />

        <div className="auth-login-options">
          <label className="auth-checkbox" htmlFor="login-remember">
            <input
              id="login-remember"
              type="checkbox"
              checked={rememberMe}
              disabled={busy}
              onChange={(e) => {
                const checked = e.target.checked;
                setRememberMe(checked);
                if (!checked) {
                  persistRememberedEmail("", false);
                }
              }}
            />
            <span>Ghi nhớ đăng nhập</span>
          </label>

          <Link to="/forgot-password" className="auth-inline-link">
            Quên mật khẩu?
          </Link>
        </div>

        <AuthButton
          type="submit"
          variant="primary"
          fullWidth
          loading={busy}
          loadingText="Đang đăng nhập…"
        >
          Đăng nhập
        </AuthButton>

        <div className="auth-divider" role="separator" aria-label="Hoặc">
          <span>Hoặc</span>
        </div>

        <GoogleAuthButton
          label="Tiếp tục với Google"
          disabled={busy}
          onClick={handleGoogleLogin}
        />

        <FormNavigation
          showActions={false}
          switchText="Chưa có tài khoản?"
          switchLinkLabel="Đăng ký ngay"
          switchLinkTo="/role"
        />
      </form>
    </AuthLayout>
  );
}
