import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { authService } from "../../services/authService";
import { useAuth } from "../../context/AuthContext";
import {
  AuthLayout,
  AuthButton,
  OtpInput,
  AuthTransition,
  FormNavigation
} from "../../components/auth";
import { validateEmail } from "../../services/authValidation";

const DEFAULT_COOLDOWN_SECONDS = 60;

function formatIncomingNotice(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  if (/^user registered successfully\.?$/i.test(text)) {
    return "Đăng ký tài khoản thành công. Vui lòng kiểm tra hộp thư để nhập mã xác thực.";
  }
  return text;
}

function resolveOtpErrorMessage(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const raw = String(error?.message || "").trim();

  if (code === "ENDPOINT_NOT_IMPLEMENTED" || status === 501) {
    return (
      raw ||
      "API xác thực email bằng OTP hiện chưa được kích hoạt trên máy chủ Backend."
    );
  }
  if (code === "OTP_EXPIRED" || code === "EXPIRED_OTP" || /hết hạn|expired/i.test(raw)) {
    return "Mã xác thực OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.";
  }
  if (
    code === "OTP_ALREADY_USED" ||
    code === "OTP_USED" ||
    /đã được sử dụng|already used/i.test(raw)
  ) {
    return "Mã xác thực OTP này đã được sử dụng. Vui lòng yêu cầu mã mới.";
  }
  if (
    status === 429 ||
    code === "RATE_LIMITED" ||
    code === "TOO_MANY_REQUESTS" ||
    /quá nhiều lần|too many|rate limit/i.test(raw)
  ) {
    return "Bạn đã yêu cầu quá nhiều lần. Vui lòng chờ một lát rồi thử lại.";
  }
  if (
    code === "OTP_INVALID" ||
    code === "INVALID_OTP" ||
    status === 400 ||
    /không hợp lệ|không chính xác|invalid otp|invalid code/i.test(raw)
  ) {
    return "Mã xác thực OTP không hợp lệ. Vui lòng kiểm tra lại 6 chữ số.";
  }
  if (status === 0 || status >= 500 || /failed to fetch|network|kết nối/i.test(raw)) {
    return "Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.";
  }
  return raw || "Không thể xác thực mã OTP lúc này. Vui lòng thử lại.";
}

function VerifyEmailIllustration() {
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
      <rect x="24" y="26" width="136" height="84" rx="12" strokeOpacity="0.72" />
      <path d="M28 34l64 44 64-44" strokeOpacity="0.88" />
      <circle cx="178" cy="72" r="28" strokeOpacity="0.95" />
      <path d="M167 72l7.5 7.5L190 64" strokeWidth="2.1" />
    </svg>
  );
}

export default function EmailVerificationPage({ initialCooldown = DEFAULT_COOLDOWN_SECONDS }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth() || {};

  const email =
    location.state?.email || searchParams.get("email") || user?.email || "";
  const accountRole =
    location.state?.role || searchParams.get("role") || user?.role || "employer";
  const isEmployer = String(accountRole).toLowerCase() === "employer";
  const fromRegister = Boolean(location.state?.fromRegister);
  const registerNotice = formatIncomingNotice(location.state?.registerMessage);
  const sharedDraft = location.state?.sharedDraft || (email ? { email } : null);

  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [formError, setFormError] = useState("");
  const [resendMessage, setResendMessage] = useState("");

  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState(false);
  const [cooldown, setCooldown] = useState(email ? initialCooldown : 0);

  const verifyingRef = useRef(false);
  const resendingRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0 || verified) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown, verified]);

  const handleGoBack = () => {
    const targetRole = isEmployer ? "employer" : "candidate";
    navigate(`/register?role=${targetRole}`, {
      state: {
        fromVerify: true,
        transitionDirection: "backward",
        sharedDraft
      }
    });
  };

  const handleVerifySubmit = async (event) => {
    event.preventDefault();
    if (verifying || verifyingRef.current || verified) return;

    setFormError("");
    setOtpError("");
    setResendMessage("");

    const emailErr = validateEmail(email);
    if (emailErr) {
      setFormError(
        "Chưa có địa chỉ email cần xác thực. Vui lòng quay lại bước đăng ký để nhập email."
      );
      return;
    }

    const cleanedOtp = String(otp || "").replace(/\D/g, "");
    if (cleanedOtp.length !== 6) {
      setOtpError("Vui lòng nhập đầy đủ 6 chữ số mã xác thực OTP.");
      return;
    }

    verifyingRef.current = true;
    setVerifying(true);
    try {
      await authService.verifyEmailOtp({ email, otp: cleanedOtp });
      setVerified(true);
    } catch (err) {
      const message = resolveOtpErrorMessage(err);
      const status = Number(err?.status);
      const code = String(err?.code || err?.data?.code || "").toUpperCase();
      if (
        status === 501 ||
        code === "ENDPOINT_NOT_IMPLEMENTED" ||
        status === 0 ||
        status >= 500 ||
        status === 429
      ) {
        setFormError(message);
      } else {
        setOtpError(message);
      }
    } finally {
      verifyingRef.current = false;
      setVerifying(false);
    }
  };

  const handleResendOtp = async () => {
    if (cooldown > 0 || resending || resendingRef.current || verifying || verified) return;

    const emailErr = validateEmail(email);
    if (emailErr) {
      setFormError(
        "Chưa có địa chỉ email nhận mã. Vui lòng quay lại bước đăng ký để kiểm tra email."
      );
      return;
    }

    setFormError("");
    setOtpError("");
    setResendMessage("");
    resendingRef.current = true;
    setResending(true);

    try {
      const response = await authService.resendEmailOtp({ email });
      setResendMessage(
        response?.message || "Mã xác thực mới đã được gửi đến hộp thư của bạn."
      );
      setOtp("");
      setCooldown(initialCooldown || DEFAULT_COOLDOWN_SECONDS);
    } catch (err) {
      setFormError(resolveOtpErrorMessage(err));
    } finally {
      resendingRef.current = false;
      setResending(false);
    }
  };

  const handleProceedAfterVerify = () => {
    if (isEmployer) {
      if (user?.role === "employer") {
        navigate("/employer", { replace: true });
      } else {
        navigate("/login", { replace: true, state: { from: "/employer" } });
      }
      return;
    }
    navigate("/login", { replace: true });
  };

  return (
    <AuthLayout
      role={isEmployer ? "employer" : "candidate"}
      eyebrow="Xác thực Email"
      title={verified ? "Xác thực thành công" : "Xác thực địa chỉ Email"}
      subtitle={
        verified
          ? "Địa chỉ email của bạn đã được kích hoạt an toàn trên MatchaJob."
          : "Mã xác thực đã được gửi đến email của bạn. Vui lòng kiểm tra hộp thư và nhập mã để tiếp tục."
      }
      backAction={
        !verified
          ? {
              label: "Quay lại",
              onClick: handleGoBack,
              disabled: verifying || resending
            }
          : undefined
      }
      brandTitle="Bảo vệ danh tính tài khoản của bạn."
      brandDescription={
        isEmployer
          ? "Xác thực email là điều kiện bắt buộc để mở khóa các chức năng tuyển dụng của Nhà tuyển dụng (độc lập với xác minh pháp lý doanh nghiệp)."
          : "Xác thực địa chỉ email giúp bảo vệ tài khoản và đảm bảo bạn không bỏ lỡ thông báo quan trọng từ MatchaJob."
      }
      illustration={<VerifyEmailIllustration />}
      transitionMode={fromRegister ? "form" : "screen"}
      transitionDirection="forward"
      transitionKey="verify-email-screen"
    >
      {verified ? (
        <AuthTransition mode="fade" transitionKey="verify-email-success">
          <div className="auth-state-panel" role="status" data-testid="email-verify-success">
            <span className="auth-state-icon auth-state-icon--success" aria-hidden="true">
              <i className="bi bi-check2-circle" />
            </span>

            <div>
              <p className="auth-form-subtitle mb-2">
                Email <strong>{email}</strong> đã được xác thực thành công.
              </p>
              {isEmployer && (
                <p className="auth-field-hint">
                  Bạn đã có thể truy cập khu vực Nhà tuyển dụng để đăng tin và quản lý ứng viên.
                </p>
              )}
            </div>

            <AuthButton
              type="button"
              variant="primary"
              fullWidth
              iconRight="bi-arrow-right"
              onClick={handleProceedAfterVerify}
            >
              {isEmployer ? "Tiếp tục tới khu vực Nhà tuyển dụng" : "Đăng nhập ngay"}
            </AuthButton>
          </div>
        </AuthTransition>
      ) : (
        <div>
          {registerNotice && !formError && (
            <div className="auth-alert auth-alert--info" role="status">
              <i className="bi bi-envelope-check" aria-hidden="true" />
              <span>{registerNotice}</span>
            </div>
          )}

          {isEmployer && (
            <div className="auth-verify-note mb-3">
              <strong>Lưu ý dành cho Nhà tuyển dụng:</strong> Tài khoản chưa xác thực email sẽ chưa thể đăng tin hay sử dụng tính năng tuyển dụng. Xác thực email là bước độc lập với xác minh pháp lý doanh nghiệp.
            </div>
          )}

          {formError && (
            <div className="auth-alert auth-alert--error" role="alert">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {resendMessage && (
            <div className="auth-alert auth-alert--info" role="status">
              <i className="bi bi-check-circle" aria-hidden="true" />
              <span>{resendMessage}</span>
            </div>
          )}

          {email && (
            <div className="auth-email-chip-row auth-email-chip-row--centered">
              <span className="auth-email-chip">
                <i className="bi bi-envelope" aria-hidden="true" />
                <span>{email}</span>
              </span>
            </div>
          )}

          <form onSubmit={handleVerifySubmit} noValidate>
            <OtpInput
              value={otp}
              onChange={(nextOtp) => {
                setOtp(nextOtp);
                if (otpError) setOtpError("");
                if (formError) setFormError("");
              }}
              disabled={verifying}
              error={otpError}
              idPrefix="verify-otp"
            />

            <AuthButton
              type="submit"
              variant="primary"
              fullWidth
              loading={verifying}
              loadingText="Đang xác thực…"
              disabled={resending}
            >
              Xác thực
            </AuthButton>

            <div className="auth-resend-row">
              <span>
                {cooldown > 0
                  ? `Có thể gửi lại mã sau ${cooldown}s`
                  : "Chưa nhận được mã xác thực?"}
              </span>

              <button
                type="button"
                className="auth-resend-btn"
                disabled={cooldown > 0 || resending || verifying}
                onClick={handleResendOtp}
              >
                {resending ? (
                  <>
                    <span className="auth-btn-spinner" aria-hidden="true" />
                    <span>Đang gửi lại…</span>
                  </>
                ) : (
                  <>
                    <i className="bi bi-arrow-clockwise" aria-hidden="true" />
                    <span>Gửi lại mã</span>
                  </>
                )}
              </button>
            </div>

            <FormNavigation
              showActions={false}
              switchText="Đã xác thực tài khoản?"
              switchLinkLabel="Quay lại đăng nhập"
              switchLinkTo="/login"
            />
          </form>
        </div>
      )}
    </AuthLayout>
  );
}
