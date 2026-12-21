import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IS_API } from "../../services/dataMode";
import { authService } from "../../services/authService";
import {
  formatAuthHttpError,
  formatRegisterSuccessMessage,
  isDuplicateEmailError
} from "../../services/authPolicy";
import {
  AuthLayout,
  AuthInput,
  AuthSelect,
  PasswordInput,
  PasswordChecklist,
  AuthButton,
  GoogleAuthButton,
  FormNavigation,
  StepProgress
} from "./index";
import {
  COMPANY_SIZE_OPTIONS,
  normalizeEmail,
  normalizePhone,
  validateCompanyAddress,
  validateCompanyName,
  validateCompanySize,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validateOptionalWebsite,
  validateStrongPassword,
  validateVietnamesePhone
} from "../../services/authValidation";
import PlanDetailsModal from "../common/PlanDetailsModal";
import PolicyModal from "../common/PolicyModal";
import "../../styles/billing.css";

export const PENDING_EMPLOYER_ONBOARDING_KEY = "matchajob_pending_employer_onboarding";

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "yahoo.com.vn",
  "hotmail.com",
  "outlook.com",
  "icloud.com"
]);

const EMPLOYER_STEPS = [
  { id: "hr", prefix: "Bước 1", title: "Thông tin HR" },
  { id: "company", prefix: "Bước 2", title: "Thông tin doanh nghiệp" }
];

function EmployerStepIllustration({ step = 0 }) {
  if (step === 1) {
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
        <rect x="26" y="24" width="110" height="88" rx="10" strokeOpacity="0.82" />
        <rect x="44" y="42" width="18" height="16" rx="3" strokeOpacity="0.65" />
        <rect x="72" y="42" width="18" height="16" rx="3" strokeOpacity="0.65" />
        <rect x="100" y="42" width="18" height="16" rx="3" strokeOpacity="0.65" />
        <rect x="44" y="68" width="18" height="16" rx="3" strokeOpacity="0.5" />
        <rect x="72" y="68" width="18" height="16" rx="3" strokeOpacity="0.5" />
        <path d="M100 112V82h18v30" strokeOpacity="0.85" />
        <circle cx="178" cy="54" r="18" strokeOpacity="0.92" />
        <path d="M170 54l5.5 5.5L187 48" strokeWidth="2" />
        <line x1="154" y1="88" x2="208" y2="88" strokeOpacity="0.6" />
        <line x1="162" y1="100" x2="200" y2="100" strokeOpacity="0.4" />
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
      <rect x="18" y="18" width="204" height="96" rx="12" strokeOpacity="0.5" />
      <line x1="18" y1="42" x2="222" y2="42" strokeOpacity="0.32" />
      <circle cx="34" cy="30" r="3" strokeOpacity="0.65" />
      <circle cx="46" cy="30" r="3" strokeOpacity="0.65" />
      <rect x="32" y="54" width="52" height="44" rx="8" strokeOpacity="0.72" />
      <line x1="42" y1="68" x2="72" y2="68" strokeOpacity="0.82" />
      <line x1="42" y1="78" x2="64" y2="78" strokeOpacity="0.45" />
      <rect x="94" y="54" width="52" height="44" rx="8" strokeOpacity="0.95" />
      <path d="M108 76l5 5 12-12" strokeWidth="2" />
      <rect x="156" y="54" width="52" height="44" rx="8" strokeOpacity="0.6" />
      <line x1="166" y1="68" x2="196" y2="68" strokeOpacity="0.7" />
      <line x1="166" y1="78" x2="188" y2="78" strokeOpacity="0.42" />
    </svg>
  );
}

export default function EmployerRegisterFlow({
  Layout = AuthLayout,
  name,
  setName,
  email,
  setEmail,
  password,
  setPassword,
  confirmPassword,
  setConfirmPassword,
  confirmTouched,
  setConfirmTouched,
  companyName,
  setCompanyName,
  phone,
  setPhone,
  website,
  setWebsite,
  address,
  setAddress,
  companySize,
  setCompanySize,
  googleProfile,
  fromRoleSelect,
  onSwitchRole
}) {
  const navigate = useNavigate();
  const isGoogleRegister = Boolean(googleProfile);

  const [step, setStep] = useState(0); // 0 = Step 1 (HR), 1 = Step 2 (Company)
  const [direction, setDirection] = useState("forward");
  const [hasNavigatedStep, setHasNavigatedStep] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step1Submitted, setStep1Submitted] = useState(false);
  const [step2Submitted, setStep2Submitted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [duplicateEmail, setDuplicateEmail] = useState(false);
  const [oauthNotice, setOauthNotice] = useState("");
  const [showPlansModal, setShowPlansModal] = useState(false);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyTab, setPolicyTab] = useState("billing");

  const openPolicy = (tab = "billing") => {
    setPolicyTab(tab);
    setShowPolicyModal(true);
  };

  const submittingRef = useRef(false);
  const errorBannerRef = useRef(null);
  const nameRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmRef = useRef(null);
  const companyNameRef = useRef(null);
  const phoneRef = useRef(null);
  const websiteRef = useRef(null);
  const addressRef = useRef(null);
  const companySizeRef = useRef(null);

  const shouldEvaluateConfirm = !isGoogleRegister && (confirmTouched || step1Submitted);
  const liveConfirmError = shouldEvaluateConfirm
    ? validateConfirmPassword(password, confirmPassword)
    : "";
  const liveConfirmSuccess =
    shouldEvaluateConfirm && !liveConfirmError && Boolean(password) && Boolean(confirmPassword)
      ? "Mật khẩu xác nhận trùng khớp."
      : "";

  const emailDomain = String(email || "").trim().toLowerCase().split("@")[1] || "";
  const isPersonalEmail = FREE_EMAIL_DOMAINS.has(emailDomain);

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const focusAndScroll = (ref) => {
    const el = ref?.current;
    if (!el) return;
    if (typeof el.focus === "function") el.focus();
    if (typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const validateStep1 = () => {
    const errors = {};
    const nameErr = validateFullName(name, { required: true, label: "họ và tên HR" });
    if (nameErr) errors.name = nameErr;

    const emailErr = validateEmail(email);
    if (emailErr) errors.email = emailErr;

    if (!isGoogleRegister) {
      const pwErr = validateStrongPassword(password);
      if (pwErr) errors.password = pwErr;

      const confirmErr = validateConfirmPassword(password, confirmPassword);
      if (confirmErr) errors.confirmPassword = confirmErr;
    }

    return errors;
  };

  const validateStep2 = () => {
    const errors = {};
    const companyErr = validateCompanyName(companyName);
    if (companyErr) errors.companyName = companyErr;

    const phoneErr = validateVietnamesePhone(phone);
    if (phoneErr) errors.phone = phoneErr;

    const websiteErr = validateOptionalWebsite(website);
    if (websiteErr) errors.website = websiteErr;

    const addressErr = validateCompanyAddress(address);
    if (addressErr) errors.address = addressErr;

    const sizeErr = validateCompanySize(companySize);
    if (sizeErr) errors.companySize = sizeErr;

    return errors;
  };

  const handleStep1Next = (event) => {
    event.preventDefault();
    if (busy) return;

    setStep1Submitted(true);
    setFormError("");
    setOauthNotice("");

    const errors = validateStep1();
    setFieldErrors((prev) => ({
      ...prev,
      name: errors.name || "",
      email: errors.email || "",
      password: errors.password || "",
      confirmPassword: errors.confirmPassword || ""
    }));

    const firstKey = Object.keys(errors)[0];
    if (firstKey) {
      const refMap = {
        name: nameRef,
        email: emailRef,
        password: passwordRef,
        confirmPassword: confirmRef
      };
      focusAndScroll(refMap[firstKey]);
      return;
    }

    setDirection("forward");
    setHasNavigatedStep(true);
    setStep(1);
  };

  const handleStep2Back = ({ focusEmail = false } = {}) => {
    if (busy) return;
    setFormError("");
    setDirection("backward");
    setHasNavigatedStep(true);
    setStep(0);
    if (focusEmail) {
      setTimeout(() => {
        focusAndScroll(emailRef);
      }, 60);
    }
  };

  const handleGoogleEmployerRegister = async () => {
    if (busy) return;
    setFormError("");
    setOauthNotice("");

    const googleClientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();
    if (googleClientId) {
      const trimmedName = name.trim();
      const normalizedMail = normalizeEmail(email);
      const trimmedCompany = companyName.trim();
      const cleanedPhone = phone.trim() ? normalizePhone(phone) : "";
      const trimmedWebsite = website.trim();
      const trimmedAddress = address.trim();

      if (
        IS_API &&
        (trimmedName || normalizedMail || trimmedCompany || cleanedPhone || trimmedWebsite || trimmedAddress || companySize)
      ) {
        try {
          sessionStorage.setItem(
            PENDING_EMPLOYER_ONBOARDING_KEY,
            JSON.stringify({
              ...(normalizedMail ? { email: normalizedMail } : {}),
              ...(trimmedName ? { fullName: trimmedName } : {}),
              ...(trimmedCompany ? { companyName: trimmedCompany } : {}),
              ...(cleanedPhone ? { phone: cleanedPhone } : {}),
              ...(trimmedWebsite ? { website: trimmedWebsite } : {}),
              ...(trimmedAddress ? { address: trimmedAddress } : {}),
              ...(companySize ? { size: companySize } : {})
            })
          );
        } catch {
          // Bỏ qua nếu sessionStorage bị chặn
        }
      }

      try {
        await authService.startGoogleOAuth({
          role: "EMPLOYER",
          redirect: "/employer",
          fullName: trimmedName
        });
      } catch (err) {
        setFormError(err?.message || "Không thể khởi tạo đăng ký Nhà tuyển dụng qua Google.");
      }
      return;
    }

    const configuredOAuthUrl = String(import.meta.env.VITE_GOOGLE_OAUTH_URL || "").trim();
    if (configuredOAuthUrl && /^https?:\/\//i.test(configuredOAuthUrl)) {
      const target = new URL(configuredOAuthUrl);
      target.searchParams.set("mode", "register");
      target.searchParams.set("role", "employer");
      window.location.assign(target.toString());
      return;
    }

    setOauthNotice(
      "Đăng ký bằng Google hiện chưa được kích hoạt trên máy chủ Backend. Vui lòng hoàn tất thông tin HR bằng Email công việc."
    );
  };

  const handleFinalSubmit = async (event) => {
    event.preventDefault();
    if (busy || submittingRef.current) return;

    setStep2Submitted(true);
    setFormError("");
    setDuplicateEmail(false);

    // Bảo đảm cả Step 1 và Step 2 đều hợp lệ trước khi gọi API
    const step1Errors = validateStep1();
    const firstStep1Key = Object.keys(step1Errors)[0];
    if (firstStep1Key) {
      setStep1Submitted(true);
      setFieldErrors((prev) => ({ ...prev, ...step1Errors }));
      setDirection("backward");
      setStep(0);
      return;
    }

    const step2Errors = validateStep2();
    setFieldErrors((prev) => ({
      ...prev,
      companyName: step2Errors.companyName || "",
      phone: step2Errors.phone || "",
      website: step2Errors.website || "",
      address: step2Errors.address || "",
      companySize: step2Errors.companySize || ""
    }));

    const firstStep2Key = Object.keys(step2Errors)[0];
    if (firstStep2Key) {
      const refMap = {
        companyName: companyNameRef,
        phone: phoneRef,
        website: websiteRef,
        address: addressRef,
        companySize: companySizeRef
      };
      focusAndScroll(refMap[firstStep2Key]);
      return;
    }

    const normalizedEmail = normalizeEmail(email);
    const cleanedPhone = normalizePhone(phone);
    const employerPayload = {
      email: normalizedEmail,
      fullName: name.trim(),
      companyName: companyName.trim(),
      phone: cleanedPhone,
      website: website.trim(),
      address: address.trim(),
      size: companySize
    };

    const sharedDraftForBack = {
      name: name.trim(),
      email: normalizedEmail,
      companyName: companyName.trim(),
      phone: cleanedPhone,
      website: website.trim(),
      address: address.trim(),
      companySize
    };

    const handleRegisterError = (err) => {
      const isDup = isDuplicateEmailError(err);
      setDuplicateEmail(isDup);
      if (isDup) {
        setFormError(
          `Email đã tồn tại trên hệ thống (${normalizedEmail}). Vui lòng đổi sang email công việc khác ở Bước 1 hoặc đăng nhập.`
        );
        setFieldErrors((prev) => ({
          ...prev,
          email: "Địa chỉ email này đã được đăng ký. Vui lòng dùng email công việc khác."
        }));
      } else {
        setFormError(
          formatAuthHttpError(err, { context: "register" }) ||
            "Không thể đăng ký tài khoản nhà tuyển dụng. Vui lòng thử lại."
        );
      }
      setTimeout(() => {
        errorBannerRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      }, 20);
    };

    // Luồng hoàn tất đăng ký Google OAuth thật (không giả lập thành công)
    if (isGoogleRegister) {
      if (typeof googleProfile?.onComplete !== "function") {
        setFormError(
          "Chưa có endpoint hoàn tất đăng ký Google OAuth ở Backend. Không thể tự tạo tài khoản."
        );
        return;
      }
      submittingRef.current = true;
      setBusy(true);
      try {
        const result = await googleProfile.onComplete({
          ...employerPayload,
          role: "employer"
        });
        navigate("/verify-email", {
          replace: true,
          state: {
            email: normalizedEmail,
            role: "employer",
            fromRegister: true,
            sharedDraft: sharedDraftForBack,
            registerMessage: formatRegisterSuccessMessage(result?.message, "employer")
          }
        });
      } catch (err) {
        handleRegisterError(err);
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
        role: "employer",
        name: name.trim(),
        companyName: companyName.trim()
      });

      if (IS_API) {
        try {
          sessionStorage.setItem(
            PENDING_EMPLOYER_ONBOARDING_KEY,
            JSON.stringify(employerPayload)
          );
        } catch {
          // Bỏ qua nếu sessionStorage bị chặn
        }
      }

      setPassword("");
      setConfirmPassword("");
      setConfirmTouched(false);
      setFieldErrors({});
      setDuplicateEmail(false);
      navigate("/verify-email", {
        replace: true,
        state: {
          email: normalizedEmail,
          role: "employer",
          fromRegister: true,
          sharedDraft: sharedDraftForBack,
          registerMessage: formatRegisterSuccessMessage(result?.message, "employer")
        }
      });
    } catch (err) {
      handleRegisterError(err);
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  // Nội dung Panel trái & Tiêu đề theo từng bước
  const screenMeta =
    step === 0
      ? {
          eyebrow: "Nhà tuyển dụng · Bước 1/2",
          title: "Thông tin người đăng ký",
          subtitle: "Cung cấp thông tin cá nhân để tạo tài khoản nhà tuyển dụng.",
          brandTitle: "Tìm kiếm nhân tài, xây dựng đội ngũ.",
          brandDescription:
            "Tham gia MatchaJob để tiếp cận nguồn nhân lực phù hợp và quản lý hoạt động tuyển dụng hiệu quả."
        }
      : step === 1
        ? {
            eyebrow: "Nhà tuyển dụng · Bước 2/2",
            title: "Doanh nghiệp của bạn",
            subtitle: "Cho chúng tôi biết một chút về tổ chức mà bạn đại diện.",
            brandTitle: "Đưa doanh nghiệp đến gần nhân tài.",
            brandDescription:
              "Hoàn thiện thông tin doanh nghiệp để xây dựng sự hiện diện chuyên nghiệp trên MatchaJob."
          }
        : {
            eyebrow: "Xác thực tài khoản",
            title: "Xác thực email của bạn",
            subtitle: "Hoàn tất bước xác thực để kích hoạt không gian Nhà tuyển dụng.",
            brandTitle: "Đưa doanh nghiệp đến gần nhân tài.",
            brandDescription:
              "Xác thực email giúp bảo vệ uy tín doanh nghiệp và đảm bảo mọi tin tuyển dụng đều đến từ tổ chức hợp lệ."
          };

  return (
    <Layout
      role="employer"
      eyebrow={screenMeta.eyebrow}
      title={screenMeta.title}
      subtitle={screenMeta.subtitle}
      backAction={
        step === 0
          ? {
              label: "Quay lại",
              onClick: onSwitchRole,
              disabled: busy
            }
          : undefined
      }
      brandTitle={screenMeta.brandTitle}
      brandDescription={screenMeta.brandDescription}
      illustration={<EmployerStepIllustration step={step} />}
      transitionMode={hasNavigatedStep || fromRoleSelect ? "form" : "screen"}
      transitionDirection={direction}
      transitionKey={`employer-step-${step}`}
    >
      <div className="auth-form-progress">
        <StepProgress
          steps={EMPLOYER_STEPS}
          activeStep={step}
          orientation="horizontal"
          showBar
          ariaLabel="Tiến trình đăng ký Nhà tuyển dụng"
        />
      </div>

      {/* ================================================================= */}
      {/* STEP 1 — THÔNG TIN TÀI KHOẢN HR                                   */}
      {/* ================================================================= */}
      {step === 0 && (
        <form onSubmit={handleStep1Next} noValidate>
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

          {isGoogleRegister && (
            <div className="auth-alert auth-alert--info" role="status">
              <i className="bi bi-shield-check" aria-hidden="true" />
              <span>
                Đã xác thực thông tin HR từ Google. Vui lòng kiểm tra họ tên và nhấn Tiếp tục để hoàn thiện thông tin doanh nghiệp ở Bước 2.
              </span>
            </div>
          )}

          <AuthInput
            ref={nameRef}
            id="register-name"
            label="Họ và tên HR"
            icon="bi-person"
            autoComplete="name"
            maxLength={100}
            required
            disabled={busy}
            placeholder="Nguyễn Minh Anh"
            value={name}
            error={fieldErrors.name}
            onChange={(e) => {
              const val = e.target.value;
              setName(val);
              if (formError) setFormError("");
              if (step1Submitted) {
                setFieldErrors((prev) => ({
                  ...prev,
                  name: validateFullName(val, { required: true, label: "họ và tên HR" })
                }));
              } else {
                clearFieldError("name");
              }
            }}
          />

          <AuthInput
            ref={emailRef}
            id="register-email"
            label="Email công việc"
            aria-label="Email"
            type="email"
            icon="bi-envelope"
            autoComplete="email"
            maxLength={255}
            required
            readOnly={isGoogleRegister}
            disabled={busy}
            placeholder="hr@doanhnghiep.vn"
            value={email}
            error={fieldErrors.email}
            hint={
              isGoogleRegister
                ? "Email công việc được liên kết trực tiếp từ tài khoản Google."
                : isPersonalEmail
                  ? "Khuyến nghị sử dụng email tên miền doanh nghiệp để tăng độ tin cậy với ứng viên."
                  : undefined
            }
            onChange={(e) => {
              if (isGoogleRegister) return;
              const val = e.target.value;
              setEmail(val);
              if (formError) setFormError("");
              if (duplicateEmail) setDuplicateEmail(false);
              if (oauthNotice) setOauthNotice("");
              if (step1Submitted) {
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
                disabled={busy}
                placeholder="Nhập mật khẩu an toàn"
                value={password}
                error={fieldErrors.password}
                onChange={(e) => {
                  const val = e.target.value;
                  setPassword(val);
                  if (formError) setFormError("");
                  if (step1Submitted) {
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
                disabled={busy}
                placeholder="Nhập lại mật khẩu phía trên"
                value={confirmPassword}
                error={liveConfirmError}
                success={liveConfirmSuccess}
                onBlur={() => {
                  if (confirmPassword || step1Submitted) {
                    setConfirmTouched(true);
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setConfirmPassword(val);
                  if (!confirmTouched) setConfirmTouched(true);
                  if (formError) setFormError("");
                }}
              />
            </>
          )}

          <AuthButton
            type="submit"
            variant="primary"
            fullWidth
            disabled={busy}
            iconRight="bi-arrow-right"
          >
            Tiếp tục
          </AuthButton>

          {!isGoogleRegister && (
            <>
              <div className="auth-divider" role="separator" aria-label="Hoặc">
                <span>Hoặc</span>
              </div>

              <GoogleAuthButton
                label="Tiếp tục với Google"
                disabled={busy}
                onClick={handleGoogleEmployerRegister}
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
      )}

      {/* ================================================================= */}
      {/* STEP 2 — THÔNG TIN DOANH NGHIỆP                                   */}
      {/* ================================================================= */}
      {step === 1 && (
        <form onSubmit={handleFinalSubmit} noValidate>
          {formError && (
            <div ref={errorBannerRef} className="auth-alert auth-alert--error" role="alert">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
              <div className="auth-alert-body">
                <span>{formError}</span>
                {duplicateEmail && (
                  <div className="auth-alert-actions">
                    <button
                      type="button"
                      className="auth-alert-action-btn"
                      onClick={() => handleStep2Back({ focusEmail: true })}
                    >
                      <i className="bi bi-arrow-left" aria-hidden="true" />
                      <span>Đổi email ở Bước 1</span>
                    </button>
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

          <AuthInput
            ref={companyNameRef}
            id="register-company"
            label="Tên doanh nghiệp"
            icon="bi-building"
            maxLength={150}
            required
            disabled={busy}
            placeholder="Công ty Cổ phần Công nghệ Matcha"
            value={companyName}
            error={fieldErrors.companyName}
            onChange={(e) => {
              const val = e.target.value;
              setCompanyName(val);
              if (formError) setFormError("");
              if (step2Submitted) {
                setFieldErrors((prev) => ({
                  ...prev,
                  companyName: validateCompanyName(val)
                }));
              } else {
                clearFieldError("companyName");
              }
            }}
          />

          <AuthInput
            ref={phoneRef}
            id="register-phone"
            label="Số điện thoại liên hệ"
            type="tel"
            inputMode="tel"
            icon="bi-telephone"
            maxLength={20}
            required
            disabled={busy}
            placeholder="0912345678"
            value={phone}
            error={fieldErrors.phone}
            onChange={(e) => {
              const val = e.target.value;
              setPhone(val);
              if (formError) setFormError("");
              if (step2Submitted) {
                setFieldErrors((prev) => ({
                  ...prev,
                  phone: validateVietnamesePhone(val)
                }));
              } else {
                clearFieldError("phone");
              }
            }}
          />

          <AuthInput
            ref={websiteRef}
            id="register-website"
            label="Website doanh nghiệp (không bắt buộc)"
            type="url"
            icon="bi-globe2"
            maxLength={255}
            disabled={busy}
            placeholder="https://doanhnghiep.vn"
            value={website}
            error={fieldErrors.website}
            onChange={(e) => {
              const val = e.target.value;
              setWebsite(val);
              if (formError) setFormError("");
              if (step2Submitted) {
                setFieldErrors((prev) => ({
                  ...prev,
                  website: validateOptionalWebsite(val)
                }));
              } else {
                clearFieldError("website");
              }
            }}
          />

          <AuthInput
            ref={addressRef}
            id="register-address"
            label="Địa chỉ doanh nghiệp"
            icon="bi-geo-alt"
            maxLength={255}
            required
            disabled={busy}
            placeholder="Tầng 5, 123 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh"
            value={address}
            error={fieldErrors.address}
            onChange={(e) => {
              const val = e.target.value;
              setAddress(val);
              if (formError) setFormError("");
              if (step2Submitted) {
                setFieldErrors((prev) => ({
                  ...prev,
                  address: validateCompanyAddress(val)
                }));
              } else {
                clearFieldError("address");
              }
            }}
          />

          <AuthSelect
            ref={companySizeRef}
            id="register-company-size"
            label="Quy mô doanh nghiệp"
            icon="bi-people"
            placeholder="Chọn quy mô doanh nghiệp"
            options={COMPANY_SIZE_OPTIONS}
            value={companySize}
            error={fieldErrors.companySize}
            required
            disabled={busy}
            onChange={(val) => {
              setCompanySize(val);
              if (formError) setFormError("");
              if (step2Submitted) {
                setFieldErrors((prev) => ({
                  ...prev,
                  companySize: validateCompanySize(val)
                }));
              } else {
                clearFieldError("companySize");
              }
            }}
          />

          <div className="mj-register-plan-strip" data-testid="employer-register-plan-strip">
            <div className="mj-register-plan-strip__head">
              <i className="bi bi-lightning-charge-fill" aria-hidden="true" />
              <span>Gói mặc định khi đăng ký: Starter (0đ/tháng)</span>
            </div>
            <p className="mj-register-plan-strip__desc">
              Bắt đầu miễn phí ngay với 2 tin hoạt động và 30 hồ sơ/tháng. Bạn có thể nâng cấp lên Growth hoặc Scale bất cứ lúc nào sau khi vào cổng tuyển dụng.
            </p>
            <div className="mj-register-plan-strip__actions">
              <button
                type="button"
                className="mj-register-plan-strip__btn"
                onClick={() => setShowPlansModal(true)}
              >
                <i className="bi bi-layers" aria-hidden="true" />
                <span>Xem chi tiết các gói dịch vụ</span>
              </button>
              <button
                type="button"
                className="mj-register-plan-strip__btn"
                onClick={() => openPolicy("terms")}
              >
                <i className="bi bi-shield-check" aria-hidden="true" />
                <span>Chính sách & Điều khoản web</span>
              </button>
            </div>
          </div>

          <FormNavigation
            onBack={handleStep2Back}
            backLabel="Quay lại"
            nextLabel="Hoàn tất đăng ký"
            nextType="submit"
            loading={busy}
            loadingText="Đang đăng ký…"
          />
        </form>
      )}

      <PlanDetailsModal
        show={showPlansModal}
        onHide={() => setShowPlansModal(false)}
        focusPlanCode="starter"
        onOpenPolicies={openPolicy}
      />

      <PolicyModal
        show={showPolicyModal}
        onHide={() => setShowPolicyModal(false)}
        initialTab={policyTab}
        onOpenPlans={() => setShowPlansModal(true)}
      />
    </Layout>
  );
}
