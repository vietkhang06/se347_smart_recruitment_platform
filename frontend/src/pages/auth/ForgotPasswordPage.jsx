import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import Container from "react-bootstrap/Container";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Card from "react-bootstrap/Card";
import Spinner from "react-bootstrap/Spinner";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { authService } from "../../services/authService";
import { TOKEN_KEY } from "../../services/dataMode";
import {
  getRoleLabel,
  getRoleProfilePath
} from "../../services/authPolicy";
import {
  AuthLayout,
  AuthInput,
  AuthButton,
  AuthTransition,
  FormNavigation
} from "../../components/auth";
import ChangePasswordModal from "../../components/common/ChangePasswordModal";
import { normalizeEmail, validateEmail } from "../../services/authValidation";
import "../../styles/auth.css";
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
  const auth = useAuth() || {};
  const user = auth.user || null;
  const toast = useToast() || {};
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [devResetPath, setDevResetPath] = useState("");
  const [showChangeModal, setShowChangeModal] = useState(false);

  const submittingRef = useRef(false);
  const emailRef = useRef(null);

  const loggedInEmail = normalizeEmail(user?.email || "");
  const profilePath = getRoleProfilePath(user?.role);
  const roleLabel = user?.role ? getRoleLabel(user.role) : "";

  let hasStoredSessionHint = false;
  try {
    hasStoredSessionHint = Boolean(localStorage.getItem(TOKEN_KEY) || authService.getUser?.());
  } catch {
    hasStoredSessionHint = false;
  }
  const isRestoringSession = Boolean(auth.loading) && !user && hasStoredSessionHint;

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

    const targetEmail = user ? loggedInEmail : normalizeEmail(email);
    const err = validateEmail(targetEmail);
    if (err) {
      if (user) {
        setFormError("Không xác định được email tài khoản hiện tại. Vui lòng tải lại trang.");
      } else {
        setEmailError(err);
        if (emailRef.current) {
          emailRef.current.focus?.();
          emailRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
        }
      }
      return;
    }

    setEmailError("");
    submittingRef.current = true;
    setBusy(true);

    try {
      const response = await authService.requestPasswordReset({ email: targetEmail });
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

  if (isRestoringSession) {
    return (
      <Container className="py-5 text-center text-muted" role="status">
        <Spinner animation="border" size="sm" variant="success" className="me-2" />
        <span>Đang kiểm tra phiên tài khoản…</span>
      </Container>
    );
  }

  if (user) {
    return (
      <Container
        className="py-4 py-md-5 mj-inapp-security-page mj-auth-modal-scope"
        data-testid="inapp-security-forgot"
      >
        <div className="mj-inapp-security-hero">
          <div>
            <button
              type="button"
              className="mj-sec-btn mj-sec-btn--ghost mb-2 ps-0"
              onClick={() => navigate(profilePath)}
            >
              <i className="bi bi-arrow-left" aria-hidden="true" />
              <span>Quay lại hồ sơ tài khoản</span>
            </button>
            <h1 className="h4 fw-bold mb-1 text-body">Khôi phục &amp; Bảo mật mật khẩu</h1>
            <p className="text-muted small mb-0">
              Đặt lại mật khẩu trực tiếp trong không gian tài khoản của bạn mà không cần rời khỏi phiên làm việc.
            </p>
          </div>
        </div>

        <Row className="g-4">
          <Col lg={7}>
            <Card className="matcha-card p-4 border-0 shadow-sm">
              <div className="mj-account-context-pill mb-3">
                <span className="mj-account-context-pill__avatar" aria-hidden="true">
                  <i className="bi bi-person-check-fill" />
                </span>
                <div className="min-w-0 flex-grow-1">
                  <div className="fw-semibold small text-truncate text-body">
                    {user.name || "Tài khoản đang đăng nhập"}
                  </div>
                  <div className="text-muted text-truncate" style={{ fontSize: "12px" }}>
                    {loggedInEmail}
                  </div>
                </div>
                {roleLabel && (
                  <span className="mj-account-context-pill__role">
                    {roleLabel}
                  </span>
                )}
              </div>

              {submittedSuccess ? (
                <div data-testid="forgot-password-success" role="status">
                  <div className="mj-session-confirm__banner">
                    <span className="mj-session-confirm__icon" aria-hidden="true">
                      <i className="bi bi-envelope-check" />
                    </span>
                    <div>
                      <h2 className="h6 fw-bold mb-1 text-body">
                        Đã tạo yêu cầu khôi phục mật khẩu
                      </h2>
                      <p className="text-muted small mb-0">
                        {GENERIC_RECOVERY_SUCCESS_MESSAGE}
                      </p>
                    </div>
                  </div>

                  {devResetPath && (
                    <div className="mj-dev-reset-box mb-4" data-testid="forgot-dev-reset-box">
                      <div className="mj-dev-reset-box__title">
                        <i className="bi bi-wrench-adjustable-circle" aria-hidden="true" />
                        <span>Liên kết khôi phục (Môi trường thử nghiệm cục bộ)</span>
                      </div>
                      <p className="mj-dev-reset-box__desc">
                        Máy chủ cục bộ chưa cấu hình SMTP gửi email thật. Bạn có thể chuyển thẳng tới bước đặt lại mật khẩu có hiệu lực 15 phút ngay trong ứng dụng:
                      </p>
                      <div>
                        <Link
                          to={devResetPath}
                          className="mj-sec-btn mj-sec-btn--primary"
                        >
                          <span>Tiếp tục đặt mật khẩu mới</span>
                          <i className="bi bi-arrow-right" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  )}

                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 border-top">
                    <button
                      type="button"
                      className="mj-sec-btn mj-sec-btn--ghost"
                      onClick={() => navigate(profilePath)}
                    >
                      <i className="bi bi-arrow-left" aria-hidden="true" />
                      <span>Quay lại hồ sơ</span>
                    </button>
                    <button
                      type="button"
                      className="mj-sec-btn mj-sec-btn--secondary"
                      onClick={() => {
                        setSubmittedSuccess(false);
                        setDevResetPath("");
                      }}
                    >
                      <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />
                      <span>Gửi lại yêu cầu khác</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate>
                  {formError && (
                    <div className="auth-alert auth-alert--error mb-3" role="alert">
                      <i className="bi bi-exclamation-circle" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <div className="mb-3">
                    <div className="fw-semibold small text-body mb-1">
                      Khôi phục mật khẩu cho tài khoản hiện tại
                    </div>
                    <p className="text-muted small mb-3">
                      Nếu bạn không nhớ mật khẩu cũ, hệ thống sẽ tạo mã khôi phục bảo mật (hiệu lực <strong>15 phút</strong>) gắn với địa chỉ email đăng nhập bên dưới.
                    </p>
                    <AuthInput
                      id="inapp-forgot-email"
                      label="Email tài khoản đang đăng nhập"
                      type="email"
                      icon="bi-envelope"
                      value={loggedInEmail}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 border-top">
                    <button
                      type="button"
                      className="mj-sec-btn mj-sec-btn--secondary"
                      disabled={busy}
                      onClick={() => setShowChangeModal(true)}
                    >
                      <i className="bi bi-key" aria-hidden="true" />
                      <span>Tôi còn nhớ mật khẩu cũ</span>
                    </button>

                    <button
                      type="submit"
                      className="mj-sec-btn mj-sec-btn--primary"
                      disabled={busy || !loggedInEmail}
                    >
                      {busy ? (
                        <>
                          <Spinner animation="border" size="sm" />
                          <span>Đang gửi yêu cầu…</span>
                        </>
                      ) : (
                        <span>Gửi yêu cầu khôi phục</span>
                      )}
                    </button>
                  </div>
                </form>
              )}
            </Card>
          </Col>

          <Col lg={5}>
            <Card className="matcha-card p-4 border-0 shadow-sm h-100 d-flex flex-column gap-3">
              <div>
                <h2 className="h6 fw-bold mb-1 text-body">Quản lý mật khẩu an toàn</h2>
                <p className="text-muted small mb-0">
                  Chọn phương thức phù hợp nhất với tình trạng tài khoản của bạn.
                </p>
              </div>

              <div className="mj-inapp-security-tip">
                <i className="bi bi-shield-lock" aria-hidden="true" />
                <div className="small">
                  <div className="fw-semibold text-body mb-1">Đổi mật khẩu trực tiếp</div>
                  <p className="text-muted mb-1">
                    Nếu vẫn nhớ mật khẩu hiện tại, bạn có thể cập nhật mật khẩu mới ngay lập tức mà không cần mã email.
                  </p>
                  <button
                    type="button"
                    className="mj-text-action-btn"
                    onClick={() => setShowChangeModal(true)}
                  >
                    Mở biểu mẫu đổi mật khẩu
                  </button>
                </div>
              </div>

              <div className="mj-inapp-security-tip">
                <i className="bi bi-laptop" aria-hidden="true" />
                <div className="small">
                  <div className="fw-semibold text-body mb-1">Kiểm soát phiên sau khi đổi</div>
                  <p className="text-muted mb-0">
                    Ngay sau khi lưu mật khẩu mới, hệ thống sẽ hỏi xác nhận xem bạn có muốn đăng xuất các thiết bị/phiên khác đang đăng nhập hay không.
                  </p>
                </div>
              </div>
            </Card>
          </Col>
        </Row>

        <ChangePasswordModal
          show={showChangeModal}
          initialMode="change"
          onHide={() => setShowChangeModal(false)}
          onAfterLogout={(emailAfterLogout) =>
            navigate("/login", {
              replace: true,
              state: emailAfterLogout ? { prefillEmail: emailAfterLogout } : undefined
            })
          }
          onSuccess={(msg) => {
            toast.showToast?.(msg || "Đổi mật khẩu thành công.");
            navigate(profilePath);
          }}
        />
      </Container>
    );
  }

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
