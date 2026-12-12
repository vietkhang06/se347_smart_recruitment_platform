import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { IS_API } from "../../services/dataMode";
import { startCandidateGoogleOidc } from "../../services/candidateGoogleOidc";
import { authService } from "../../services/authService";
import {
  AuthLayout,
  AuthInput,
  PasswordInput,
  PasswordChecklist,
  AuthButton,
  GoogleAuthButton,
  FormNavigation
} from "../../components/auth";
import EmployerRegisterFlow, {
  PENDING_EMPLOYER_ONBOARDING_KEY
} from "../../components/auth/EmployerRegisterFlow";
import PolicyModal from "../../components/common/PolicyModal";
import "../../styles/billing.css";
import {
  normalizeEmail,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validateStrongPassword
} from "../../services/authValidation";
import {
  formatAuthHttpError,
  formatRegisterSuccessMessage,
  isDuplicateEmailError
} from "../../services/authPolicy";

export { PENDING_EMPLOYER_ONBOARDING_KEY };
export const PENDING_CANDIDATE_NAME_KEY = "matchajob_pending_candidate_name";

function CandidateIllustration() {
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
      <rect x="20" y="18" width="122" height="96" rx="12" strokeOpacity="0.7" />
      <circle cx="52" cy="48" r="13" strokeOpacity="0.9" />
      <line x1="74" y1="42" x2="124" y2="42" strokeOpacity="0.9" />
      <line x1="74" y1="54" x2="112" y2="54" strokeOpacity="0.55" />
      <line x1="36" y1="78" x2="124" y2="78" strokeOpacity="0.55" />
      <line x1="36" y1="92" x2="104" y2="92" strokeOpacity="0.4" />
      <rect x="156" y="34" width="64" height="64" rx="12" strokeOpacity="0.95" />
      <path d="M174 66l9 9 20-20" strokeWidth="2" />
    </svg>
  );
}

export default function RegisterPage() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const role = searchParams.get("role") === "employer" ? "employer" : "candidate";
  const isEmployer = role === "employer";
  const fromRoleSelect = Boolean(location.state?.fromRoleSelect);

  const sharedDraft = location.state?.sharedDraft || {};
  const googleProfile =
    location.state?.googleProfile?.provider === "google"
      ? location.state.googleProfile
      : null;
  const isGoogleRegister = Boolean(googleProfile);

  const [busy, setBusy] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [duplicateEmail, setDuplicateEmail] = useState(false);
  const [success, setSuccess] = useState("");
  const [oauthNotice, setOauthNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});

  // Dữ liệu dùng chung giữa các vai trò (không bị mất khi người dùng quay lại đổi vai trò)
  const [name, setName] = useState(googleProfile?.name || sharedDraft.name || "");
  const [email, setEmail] = useState(googleProfile?.email || sharedDraft.email || "");
  const [password, setPassword] = useState(sharedDraft.password || "");
  const [confirmPassword, setConfirmPassword] = useState(sharedDraft.confirmPassword || "");
  const [confirmTouched, setConfirmTouched] = useState(Boolean(sharedDraft.confirmPassword));
  const [terms, setTerms] = useState(Boolean(sharedDraft.terms));

  // Dữ liệu Step 2 của Nhà tuyển dụng (giữ nguyên cả khi đổi vai trò qua lại)
  const [companyName, setCompanyName] = useState(sharedDraft.companyName || "");
  const [phone, setPhone] = useState(sharedDraft.phone || "");
  const [website, setWebsite] = useState(sharedDraft.website || "");
  const [address, setAddress] = useState(sharedDraft.address || "");
  const [companySize, setCompanySize] = useState(sharedDraft.companySize || "");
  const [policyModalTab, setPolicyModalTab] = useState("terms");
  const [showPolicyModal, setShowPolicyModal] = useState(false);

  const submittingRef = useRef(false);
  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmRef = useRef(null);

  // Focus & cuộn về ô Email sau khi input hết trạng thái disabled (tránh gọi focus lúc ô đang bị khóa)
  useEffect(() => {
    if (duplicateEmail && !busy && !isEmployer) {
      const el = emailRef.current;
      if (!el) return;
      if (typeof el.focus === "function") el.focus();
      if (typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [duplicateEmail, busy, isEmployer]);

  const handleSwitchRole = () => {
    navigate("/role", {
      state: {
        fromRegister: true,
        selectedRole: role,
        transitionDirection: "backward",
        sharedDraft: {
          name,
          email,
          password,
          confirmPassword,
          terms,
          companyName,
          phone,
          website,
          address,
          companySize
        }
      }
    });
  };

  // =========================================================================
  // LUỒNG ĐĂNG KÝ NHÀ TUYỂN DỤNG 2 BƯỚC (PROMPT 04)
  // =========================================================================
  if (isEmployer) {
    return (
      <EmployerRegisterFlow
        name={name}
        setName={setName}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        confirmPassword={confirmPassword}
        setConfirmPassword={setConfirmPassword}
        confirmTouched={confirmTouched}
        setConfirmTouched={setConfirmTouched}
        companyName={companyName}
        setCompanyName={setCompanyName}
        phone={phone}
        setPhone={setPhone}
        website={website}
        setWebsite={setWebsite}
        address={address}
        setAddress={setAddress}
        companySize={companySize}
        setCompanySize={setCompanySize}
        googleProfile={googleProfile}
        fromRoleSelect={fromRoleSelect}
        onSwitchRole={handleSwitchRole}
      />
    );
  }

  // =========================================================================
  // LUỒNG ĐĂNG KÝ ỨNG VIÊN (PROMPT 03)
  // =========================================================================
  const shouldEvaluateConfirm =
    !isGoogleRegister && !success && (confirmTouched || hasSubmitted);
  const liveConfirmError = shouldEvaluateConfirm
    ? validateConfirmPassword(password, confirmPassword)
    : "";
  const liveConfirmSuccess =
    shouldEvaluateConfirm && !liveConfirmError && Boolean(password) && Boolean(confirmPassword)
      ? "Mật khẩu xác nhận trùng khớp."
      : "";

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const focusAndScroll = (el) => {
    if (!el) return;
    if (typeof el.focus === "function") el.focus();
    if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const handleGoogleRegister = async () => {
    if (busy || success) return;
    setError("");
    setOauthNotice("");

    if (import.meta.env.VITE_GOOGLE_CLIENT_ID) {
      if (!terms) {
        setFieldErrors((current) => ({
          ...current,
          terms: "Vui lòng đồng ý với Điều khoản dịch vụ và Chính sách quyền riêng tư."
        }));
        return;
      }
      try {
        const url = await startCandidateGoogleOidc();
        window.location.assign(url);
      } catch (error) {
        setOauthNotice(error?.message || "Không thể mở đăng ký Google.");
      }
      return;
    }

    const configuredOAuthUrl = String(import.meta.env.VITE_GOOGLE_OAUTH_URL || "").trim();
    if (configuredOAuthUrl && /^https?:\/\//i.test(configuredOAuthUrl)) {
      const target = new URL(configuredOAuthUrl);
      target.searchParams.set("mode", "register");
      target.searchParams.set("role", "candidate");
      window.location.assign(target.toString());
      return;
    }

    setOauthNotice(
      "Đăng ký bằng Google hiện chưa được kích hoạt trên máy chủ Backend. Vui lòng hoàn tất biểu mẫu đăng ký bằng Email bên trên."
    );
  };

  const validateCandidateForm = () => {
    const errors = {};
    const nameErr = validateFullName(name, { required: true, label: "họ và tên" });
    if (nameErr) errors.name = nameErr;

    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;

    if (!isGoogleRegister) {
      const pwErr = validateStrongPassword(password);
      if (pwErr) errors.password = pwErr;

      const confirmErr = validateConfirmPassword(password, confirmPassword);
      if (confirmErr) errors.confirmPassword = confirmErr;
    }

    if (!terms) {
      errors.terms = "Vui lòng đồng ý với Điều khoản dịch vụ và Chính sách quyền riêng tư.";
    }
    return errors;
  };

  const handleCandidateSubmit = async (event) => {
    event.preventDefault();
    if (busy || submittingRef.current || success) return;

    setHasSubmitted(true);
    setError("");
    setDuplicateEmail(false);
    setOauthNotice("");

    const errors = validateCandidateForm();
    setFieldErrors(errors);

    const firstKey = Object.keys(errors)[0];
    if (firstKey) {
      const refMap = {
        name: nameRef.current,
        email: emailRef.current,
        password: passwordRef.current,
        confirmPassword: confirmRef.current,
        terms: document.getElementById("reg-terms")
      };
      focusAndScroll(refMap[firstKey]);
      return;
    }

    const normalizedEmail = normalizeEmail(email);

    if (isGoogleRegister) {
      if (typeof googleProfile?.onComplete !== "function") {
        setError(
          "Chưa có endpoint hoàn tất đăng ký Google OAuth ở Backend. Không thể tự tạo tài khoản."
        );
        return;
      }
      submittingRef.current = true;
      setBusy(true);
      try {
        const result = await googleProfile.onComplete({
          email: normalizedEmail,
          name: name.trim(),
          role: "candidate",
          acceptedTerms: true
        });
        const successMsg = formatRegisterSuccessMessage(result?.message, "candidate");
        setHasSubmitted(false);
        setFieldErrors({});
        setDuplicateEmail(false);
        setSuccess(successMsg);
        navigate("/login", {
          replace: true,
          state: {
            registerSuccess: true,
            registerMessage: successMsg,
            prefillEmail: normalizedEmail
          }
        });
      } catch (err) {
        const isDup = isDuplicateEmailError(err);
        setDuplicateEmail(isDup);
        setError(formatAuthHttpError(err, { context: "register" }));
        if (isDup) {
          setFieldErrors((prev) => ({
            ...prev,
            email: "Địa chỉ email này đã được đăng ký. Vui lòng dùng email khác."
          }));
        }
      } finally {
        submittingRef.current = false;
        setBusy(false);
      }
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      const result = await authService.register({
        email: normalizedEmail,
        password,
        role: "candidate",
        name: name.trim()
      });

      if (IS_API && name.trim()) {
        try {
          sessionStorage.setItem(
            PENDING_CANDIDATE_NAME_KEY,
            JSON.stringify({
              email: normalizedEmail,
              fullName: name.trim()
            })
          );
        } catch {
          // Bỏ qua nếu sessionStorage bị chặn
        }
      }

      const successMsg = formatRegisterSuccessMessage(result?.message, "candidate");
      // Registration does not create a session. Pending users must verify email
      // before attempting login; do not redirect them into a guaranteed 403.
      const status = String(result?.status || "").trim().toLowerCase();
      const requiresVerification = IS_API && (
        result?.is_verified === false ||
        result?.isVerified === false ||
        status === "pending_verification"
      );
      setHasSubmitted(false);
      setPassword("");
      setConfirmPassword("");
      setConfirmTouched(false);
      setFieldErrors({});
      setDuplicateEmail(false);
      setSuccess(successMsg);
      if (requiresVerification) {
        navigate("/verify-email", {
          replace: true,
          state: {
            email: normalizedEmail,
            role: "candidate",
            fromRegister: true,
            registerMessage: successMsg,
            sharedDraft: { name: name.trim(), email: normalizedEmail }
          }
        });
      } else {
        navigate("/login", {
          replace: true,
          state: {
            registerSuccess: true,
            registerMessage: successMsg,
            prefillEmail: normalizedEmail
          }
        });
      }
    } catch (err) {
      const isDup = isDuplicateEmailError(err);
      setDuplicateEmail(isDup);
      setError(formatAuthHttpError(err, { context: "register" }));
      if (isDup) {
        setFieldErrors((prev) => ({
          ...prev,
          email: "Địa chỉ email này đã được đăng ký. Vui lòng dùng email khác."
        }));
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      role="candidate"
      eyebrow="Tài khoản Ứng viên"
      title="Tạo tài khoản ứng viên"
      subtitle="Chỉ mất vài phút để bắt đầu tìm kiếm công việc phù hợp."
      backAction={{
        label: "Quay lại",
        onClick: handleSwitchRole,
        disabled: busy || Boolean(success)
      }}
      brandTitle="Bắt đầu hành trình nghề nghiệp của bạn."
      brandDescription="Khám phá cơ hội mới, kết nối với doanh nghiệp và tìm kiếm công việc phù hợp với năng lực của bạn."
      illustration={<CandidateIllustration />}
      transitionMode={fromRoleSelect ? "form" : "screen"}
      transitionDirection="forward"
      transitionKey="register-candidate"
    >
      <form onSubmit={handleCandidateSubmit} noValidate>
        {error && (
          <div className="auth-alert auth-alert--error" role="alert">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
            <div className="auth-alert-body">
              <span>{error}</span>
              {duplicateEmail && (
                <div className="auth-alert-actions">
                  <Link
                    to="/login"
                    state={{ prefillEmail: normalizeEmail(email) }}
                    className="auth-inline-link"
                  >
                    Đăng nhập ngay
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}

        {success && (
          <div className="auth-alert auth-alert--info" role="status">
            <i className="bi bi-check-circle" aria-hidden="true" />
            <span>
              {success}{" "}
              <Link to="/login" className="auth-inline-link">
                Đến đăng nhập
              </Link>
            </span>
          </div>
        )}

        {oauthNotice && (
          <div className="auth-alert auth-alert--info" role="status">
            <i className="bi bi-info-circle" aria-hidden="true" />
            <span>{oauthNotice}</span>
          </div>
        )}

        {isGoogleRegister && (
          <div className="auth-alert auth-alert--info" role="status">
            <i className="bi bi-shield-check" aria-hidden="true" />
            <span>
              Đã xác thực thông tin từ tài khoản Google. Vui lòng xác nhận họ tên và đồng ý điều khoản để hoàn tất.
            </span>
          </div>
        )}

        <AuthInput
          ref={nameRef}
          id="register-name"
          label="Họ và tên"
          icon="bi-person"
          autoComplete="name"
          maxLength={100}
          required
          disabled={busy || Boolean(success)}
          placeholder="Nguyễn Văn A"
          value={name}
          error={fieldErrors.name}
          onChange={(e) => {
            const val = e.target.value;
            setName(val);
            if (error) setError("");
            if (hasSubmitted) {
              setFieldErrors((prev) => ({
                ...prev,
                name: validateFullName(val, { required: true, label: "họ và tên" })
              }));
            } else {
              clearFieldError("name");
            }
          }}
        />

        <AuthInput
          ref={emailRef}
          id="register-email"
          label="Địa chỉ Email"
          aria-label="Email"
          type="email"
          icon="bi-envelope"
          autoComplete="email"
          maxLength={255}
          required
          readOnly={isGoogleRegister}
          disabled={busy || Boolean(success)}
          placeholder="name@example.com"
          value={email}
          error={fieldErrors.email}
          errorRole={duplicateEmail ? "" : "alert"}
          hint={isGoogleRegister ? "Email được liên kết trực tiếp từ tài khoản Google." : undefined}
          onChange={(e) => {
            if (isGoogleRegister) return;
            const val = e.target.value;
            setEmail(val);
            if (error) setError("");
            if (duplicateEmail) setDuplicateEmail(false);
            if (oauthNotice) setOauthNotice("");
            if (hasSubmitted) {
              setFieldErrors((prev) => ({
                ...prev,
                email: validateEmail(val)
              }));
            } else {
              clearFieldError("email");
            }
          }}
        />

        {!isGoogleRegister && (
          <>
            <PasswordInput
              ref={passwordRef}
              id="register-password"
              label="Mật khẩu (tối thiểu 8 ký tự)"
              aria-label="Mật khẩu"
              autoComplete="new-password"
              minLength={8}
              required
              disabled={busy || Boolean(success)}
              placeholder="Nhập mật khẩu của bạn"
              value={password}
              error={fieldErrors.password}
              onChange={(e) => {
                const val = e.target.value;
                setPassword(val);
                if (error) setError("");
                if (hasSubmitted) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    password: validateStrongPassword(val)
                  }));
                } else {
                  clearFieldError("password");
                }
              }}
            />

            <PasswordChecklist password={password} />

            <PasswordInput
              ref={confirmRef}
              id="register-confirm-password"
              label="Xác nhận mật khẩu"
              aria-label="Xác nhận mật khẩu"
              autoComplete="new-password"
              required
              disabled={busy || Boolean(success)}
              placeholder="Nhập lại mật khẩu phía trên"
              value={confirmPassword}
              error={liveConfirmError}
              success={liveConfirmSuccess}
              onBlur={() => {
                if (confirmPassword || hasSubmitted) {
                  setConfirmTouched(true);
                }
              }}
              onChange={(e) => {
                const val = e.target.value;
                setConfirmPassword(val);
                if (!confirmTouched) setConfirmTouched(true);
                if (error) setError("");
              }}
            />
          </>
        )}

        <div className="auth-terms-block">
          <label className="auth-checkbox" htmlFor="reg-terms">
            <input
              id="reg-terms"
              type="checkbox"
              checked={terms}
              disabled={busy || Boolean(success)}
              onChange={(e) => {
                setTerms(e.target.checked);
                if (e.target.checked) clearFieldError("terms");
              }}
            />
            <span>
              Tôi đồng ý với{" "}
              <button
                type="button"
                className="mj-inline-policy-btn"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setPolicyModalTab("terms");
                  setShowPolicyModal(true);
                }}
              >
                Điều khoản dịch vụ
              </button>{" "}
              và{" "}
              <button
                type="button"
                className="mj-inline-policy-btn"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setPolicyModalTab("privacy");
                  setShowPolicyModal(true);
                }}
              >
                Chính sách quyền riêng tư
              </button>{" "}
              của MatchaJob
            </span>
          </label>
          {fieldErrors.terms && (
            <p className="auth-field-error auth-terms-error" role="alert">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
              <span>{fieldErrors.terms}</span>
            </p>
          )}
        </div>

        <AuthButton
          type="submit"
          variant="primary"
          fullWidth
          disabled={Boolean(success)}
          loading={busy}
          loadingText="Đang đăng ký…"
        >
          Hoàn tất đăng ký
        </AuthButton>

        {!isGoogleRegister && (
          <>
            <div className="auth-divider" role="separator" aria-label="Hoặc">
              <span>Hoặc</span>
            </div>

            <GoogleAuthButton
              label="Tiếp tục với Google"
              disabled={busy || Boolean(success)}
              onClick={handleGoogleRegister}
            />
          </>
        )}

        <FormNavigation
          showActions={false}
          switchText="Đã có tài khoản?"
          switchLinkLabel="Đăng nhập"
          switchLinkTo="/login"
        />
      </form>

      <PolicyModal
        show={showPolicyModal}
        onHide={() => setShowPolicyModal(false)}
        initialTab={policyModalTab}
      />
    </AuthLayout>
  );
}
