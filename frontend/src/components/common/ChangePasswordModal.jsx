import { useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import Spinner from "react-bootstrap/Spinner";
import { useAuth } from "../../context/AuthContext";
import { authService } from "../../services/authService";
import {
  normalizeEmail,
  validateConfirmPassword,
  validateStrongPassword
} from "../../services/authValidation";
import { getRoleLabel } from "../../services/authPolicy";
import AuthInput from "../auth/AuthInput";
import PasswordInput from "../auth/PasswordInput";
import PasswordChecklist from "../auth/PasswordChecklist";
import PasswordSessionConfirm from "./PasswordSessionConfirm";
import "../../styles/auth.css";
import "../../styles/billing.css";

function resolveChangePasswordError(error) {
  const status = Number(error?.status);
  const code = String(error?.code || error?.data?.code || "").trim().toUpperCase();
  const raw = String(error?.message || "").trim();

  if (code === "INVALID_CURRENT_PASSWORD" || /current password is incorrect/i.test(raw)) {
    return "Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại.";
  }
  if (code === "SAME_PASSWORD" || /must be different/i.test(raw)) {
    return "Mật khẩu mới phải khác với mật khẩu hiện tại.";
  }
  if (code === "RESET_TOKEN_EXPIRED" || code === "TOKEN_EXPIRED") {
    return "Mã khôi phục mật khẩu đã hết hạn. Vui lòng gửi lại yêu cầu mới.";
  }
  if (code === "RESET_TOKEN_INVALID" || code === "INVALID_TOKEN" || status === 410) {
    return "Mã khôi phục không hợp lệ hoặc đã được sử dụng. Vui lòng yêu cầu mã mới.";
  }
  if (status === 401) {
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để đổi mật khẩu.";
  }
  if (status === 0 || status >= 500) {
    return "Không thể kết nối tới máy chủ. Vui lòng thử lại sau.";
  }
  return raw || "Không thể cập nhật mật khẩu lúc này. Vui lòng thử lại.";
}

function extractTokenFromDevPath(devPath) {
  if (!devPath || typeof devPath !== "string") return "";
  try {
    const parsed = new URL(devPath, "http://localhost");
    return String(parsed.searchParams.get("token") || "").trim();
  } catch {
    const match = devPath.match(/[?&]token=([^&]+)/);
    return match ? decodeURIComponent(match[1]) : "";
  }
}

export default function ChangePasswordModal({
  show,
  onHide,
  onSuccess,
  onAfterLogout = null,
  initialMode = "change"
}) {
  const auth = useAuth() || {};
  const user = auth.user || null;
  const logout = auth.logout || null;

  const normalizedInitial = initialMode === "recover" ? "recover" : "change";
  const [mode, setMode] = useState(normalizedInitial); // "change" | "recover" | "postSuccess"
  const [prevShow, setPrevShow] = useState(show);
  const [prevInitMode, setPrevInitMode] = useState(normalizedInitial);

  // Sync mode cleanly whenever modal opens with a specific initialMode
  if (show !== prevShow || normalizedInitial !== prevInitMode) {
    setPrevShow(show);
    setPrevInitMode(normalizedInitial);
    if (show) {
      setMode(normalizedInitial);
    }
  }

  // Change-password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [currentError, setCurrentError] = useState("");
  const [newError, setNewError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  // In-app recovery state
  const [recoverySent, setRecoverySent] = useState(false);
  const [recoveryToken, setRecoveryToken] = useState("");
  const [recoveryAutoFilled, setRecoveryAutoFilled] = useState(false);
  const [recoveryTokenError, setRecoveryTokenError] = useState("");
  const [completedActionLabel, setCompletedActionLabel] = useState("Đổi mật khẩu");

  const currentRef = useRef(null);
  const newRef = useRef(null);
  const confirmRef = useRef(null);
  const tokenRef = useRef(null);

  const accountEmail = normalizeEmail(user?.email || "");

  const resetAllFields = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setConfirmTouched(false);
    setHasSubmitted(false);
    setCurrentError("");
    setNewError("");
    setFormError("");
    setRecoverySent(false);
    setRecoveryToken("");
    setRecoveryAutoFilled(false);
    setRecoveryTokenError("");
  };

  const switchMode = (nextMode) => {
    if (busy) return;
    resetAllFields();
    setMode(nextMode);
  };

  const handleClose = () => {
    if (busy) return;
    resetAllFields();
    setMode(normalizedInitial);
    onHide?.();
  };

  const shouldEvaluateConfirm = confirmTouched || hasSubmitted;
  const liveConfirmError = shouldEvaluateConfirm
    ? validateConfirmPassword(newPassword, confirmPassword)
    : "";
  const liveConfirmSuccess =
    shouldEvaluateConfirm && !liveConfirmError && Boolean(newPassword) && Boolean(confirmPassword)
      ? "Mật khẩu xác nhận trùng khớp."
      : "";

  const handleChangeSubmit = async (event) => {
    event.preventDefault();
    if (busy) return;

    setHasSubmitted(true);
    setFormError("");

    const curErr = currentPassword.trim() ? "" : "Vui lòng nhập mật khẩu hiện tại.";
    let pwErr = validateStrongPassword(newPassword);
    if (!pwErr && currentPassword && newPassword === currentPassword) {
      pwErr = "Mật khẩu mới phải khác mật khẩu hiện tại.";
    }
    const confErr = validateConfirmPassword(newPassword, confirmPassword);

    setCurrentError(curErr);
    setNewError(pwErr);

    if (curErr || pwErr || confErr) {
      const target = curErr ? currentRef.current : pwErr ? newRef.current : confirmRef.current;
      target?.focus?.();
      return;
    }

    setBusy(true);
    try {
      await authService.changePassword({
        currentPassword,
        newPassword
      });
      resetAllFields();
      setCompletedActionLabel("Đổi mật khẩu");
      setMode("postSuccess");
    } catch (err) {
      const code = String(err?.code || err?.data?.code || "").trim().toUpperCase();
      const message = resolveChangePasswordError(err);
      if (code === "INVALID_CURRENT_PASSWORD") {
        setCurrentError(message);
        setTimeout(() => currentRef.current?.focus?.(), 20);
      } else if (code === "SAME_PASSWORD") {
        setNewError(message);
        setTimeout(() => newRef.current?.focus?.(), 20);
      } else {
        setFormError(message);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSendInAppRecovery = async () => {
    if (busy) return;
    setFormError("");
    if (!accountEmail) {
      setFormError("Không xác định được email tài khoản hiện tại. Vui lòng tải lại trang.");
      return;
    }

    setBusy(true);
    try {
      const response = await authService.requestPasswordReset({ email: accountEmail });
      const previewPath = String(response?.devResetPath || response?.dev_reset_path || "").trim();
      const extracted = extractTokenFromDevPath(previewPath);
      setRecoveryToken(extracted);
      setRecoveryAutoFilled(Boolean(extracted));
      setRecoverySent(true);
      setHasSubmitted(false);
      setConfirmTouched(false);
      setNewPassword("");
      setConfirmPassword("");
      setNewError("");
      setRecoveryTokenError("");
    } catch (err) {
      setFormError(resolveChangePasswordError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmInAppRecovery = async (event) => {
    event.preventDefault();
    if (busy) return;

    setHasSubmitted(true);
    setFormError("");

    const tokenVal = recoveryToken.trim();
    const tokErr = tokenVal ? "" : "Vui lòng nhập mã khôi phục đã nhận qua email.";
    const pwErr = validateStrongPassword(newPassword);
    const confErr = validateConfirmPassword(newPassword, confirmPassword);

    setRecoveryTokenError(tokErr);
    setNewError(pwErr);

    if (tokErr || pwErr || confErr) {
      const target = tokErr ? tokenRef.current : pwErr ? newRef.current : confirmRef.current;
      target?.focus?.();
      return;
    }

    setBusy(true);
    try {
      await authService.confirmPasswordReset({
        token: tokenVal,
        email: accountEmail,
        newPassword
      });
      resetAllFields();
      setCompletedActionLabel("Đặt lại mật khẩu");
      setMode("postSuccess");
    } catch (err) {
      setFormError(resolveChangePasswordError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSessionChoiceDone = ({ message }) => {
    resetAllFields();
    setMode(normalizedInitial);
    onHide?.();
    onSuccess?.(message || "Đổi mật khẩu thành công.");
  };

  const handleLogoutThisDevice = () => {
    resetAllFields();
    setMode(normalizedInitial);
    onHide?.();
    if (typeof logout === "function") {
      logout();
    } else {
      authService.logout();
    }
    onAfterLogout?.(accountEmail);
  };

  const roleLabel = user?.role ? getRoleLabel(user.role) : "";
  const modalTitle =
    mode === "postSuccess"
      ? "Hoàn tất bảo mật mật khẩu"
      : mode === "recover"
        ? "Khôi phục mật khẩu trong tài khoản"
        : "Đổi mật khẩu tài khoản";

  return (
    <Modal
      show={show}
      onHide={handleClose}
      centered
      aria-labelledby="change-password-modal-title"
    >
      <Modal.Header closeButton className="border-bottom px-4 py-3">
        <Modal.Title
          id="change-password-modal-title"
          className="fw-bold d-flex align-items-center gap-2"
          style={{ fontSize: "17px" }}
        >
          <i
            className={`bi ${
              mode === "postSuccess"
                ? "bi-shield-check"
                : mode === "recover"
                  ? "bi-envelope-check"
                  : "bi-shield-lock"
            } text-success`}
            aria-hidden="true"
          />
          <span>{modalTitle}</span>
        </Modal.Title>
      </Modal.Header>

      <div className="mj-auth-modal-scope">
        {mode === "postSuccess" ? (
          <Modal.Body className="p-4">
            <PasswordSessionConfirm
              email={accountEmail}
              actionLabel={completedActionLabel}
              onComplete={handleSessionChoiceDone}
              onLogoutCurrentDevice={user ? handleLogoutThisDevice : null}
            />
          </Modal.Body>
        ) : mode === "recover" ? (
          <form onSubmit={handleConfirmInAppRecovery} noValidate>
            <Modal.Body className="p-4">
              {user && (
                <div className="mj-account-context-pill mb-3">
                  <span className="mj-account-context-pill__avatar" aria-hidden="true">
                    <i className="bi bi-person-check-fill" />
                  </span>
                  <div className="min-w-0 flex-grow-1">
                    <div className="fw-semibold small text-truncate text-body">
                      {user.name || "Tài khoản đang đăng nhập"}
                    </div>
                    <div className="text-muted text-truncate" style={{ fontSize: "12px" }}>
                      {accountEmail}
                    </div>
                  </div>
                  {roleLabel && (
                    <span className="mj-account-context-pill__role">
                      {roleLabel}
                    </span>
                  )}
                </div>
              )}

              {formError && (
                <div className="auth-alert auth-alert--error mb-3" role="alert">
                  <i className="bi bi-exclamation-circle" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              {!recoverySent ? (
                <div data-testid="inapp-recover-step1">
                  <div className="small fw-semibold text-body mb-1">
                    Đặt lại mật khẩu không cần nhập mật khẩu cũ
                  </div>
                  <p className="text-muted small mb-3">
                    Hệ thống sẽ tạo mã khôi phục bảo mật có hiệu lực <strong>15 phút</strong> cho email tài khoản đang đăng nhập. Phiên làm việc hiện tại của bạn vẫn được giữ nguyên.
                  </p>
                  <AuthInput
                    id="inapp-recover-locked-email"
                    label="Email nhận mã khôi phục"
                    type="email"
                    icon="bi-envelope"
                    value={accountEmail || "Chưa xác định email"}
                    readOnly
                    disabled
                  />
                </div>
              ) : (
                <div data-testid="inapp-recover-step2">
                  <div className="mj-sec-inline-note mb-3" role="status">
                    <i className="bi bi-check-circle-fill" aria-hidden="true" />
                    <span>
                      {recoveryAutoFilled ? (
                        <>
                          Đã tạo và tự động nạp mã khôi phục bảo mật (15 phút) cho{" "}
                          <strong>{accountEmail}</strong> (môi trường cục bộ chưa cấu hình SMTP). Hãy nhập mật khẩu mới bên dưới.
                        </>
                      ) : (
                        <>
                          Hướng dẫn khôi phục đã được gửi tới <strong>{accountEmail}</strong>. Vui lòng nhập mã xác thực từ email để đặt mật khẩu mới.
                        </>
                      )}
                    </span>
                  </div>

                  {!recoveryAutoFilled && (
                    <AuthInput
                      ref={tokenRef}
                      id="inapp-reset-token"
                      label="Mã khôi phục từ email"
                      icon="bi-key"
                      type="text"
                      placeholder="Dán mã khôi phục nhận được qua email"
                      disabled={busy}
                      value={recoveryToken}
                      error={recoveryTokenError}
                      onChange={(e) => {
                        setRecoveryToken(e.target.value);
                        if (recoveryTokenError) setRecoveryTokenError("");
                        if (formError) setFormError("");
                      }}
                    />
                  )}

                  <PasswordInput
                    ref={newRef}
                    id="inapp-recover-new-password"
                    label="Mật khẩu mới"
                    aria-label="Mật khẩu mới"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    disabled={busy}
                    placeholder="Nhập mật khẩu mới của bạn"
                    value={newPassword}
                    error={newError}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNewPassword(val);
                      if (formError) setFormError("");
                      if (hasSubmitted) {
                        setNewError(validateStrongPassword(val));
                      } else if (newError) {
                        setNewError("");
                      }
                    }}
                  />

                  <PasswordChecklist password={newPassword} />

                  <PasswordInput
                    ref={confirmRef}
                    id="inapp-recover-confirm-password"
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
                      if (confirmPassword || hasSubmitted) setConfirmTouched(true);
                    }}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (!confirmTouched) setConfirmTouched(true);
                      if (formError) setFormError("");
                    }}
                  />
                </div>
              )}
            </Modal.Body>

            <Modal.Footer className="border-top px-4 py-3 d-flex justify-content-between align-items-center gap-2">
              <button
                type="button"
                className="mj-sec-btn mj-sec-btn--ghost"
                disabled={busy}
                onClick={() => switchMode("change")}
              >
                <i className="bi bi-arrow-left" aria-hidden="true" />
                <span>Quay lại đổi mật khẩu</span>
              </button>

              {!recoverySent ? (
                <button
                  type="button"
                  className="mj-sec-btn mj-sec-btn--primary"
                  disabled={busy || !accountEmail}
                  onClick={handleSendInAppRecovery}
                >
                  {busy ? (
                    <>
                      <Spinner animation="border" size="sm" />
                      <span>Đang tạo mã…</span>
                    </>
                  ) : (
                    <span>Gửi yêu cầu khôi phục</span>
                  )}
                </button>
              ) : (
                <button
                  type="submit"
                  className="mj-sec-btn mj-sec-btn--primary"
                  disabled={busy}
                >
                  {busy ? (
                    <>
                      <Spinner animation="border" size="sm" />
                      <span>Đang đặt lại…</span>
                    </>
                  ) : (
                    <span>Xác nhận đặt lại mật khẩu</span>
                  )}
                </button>
              )}
            </Modal.Footer>
          </form>
        ) : (
          <form onSubmit={handleChangeSubmit} noValidate>
            <Modal.Body className="p-4">
              {user && (
                <div className="mj-account-context-pill mb-3">
                  <span className="mj-account-context-pill__avatar" aria-hidden="true">
                    <i className="bi bi-person-check-fill" />
                  </span>
                  <div className="min-w-0 flex-grow-1">
                    <div className="fw-semibold small text-truncate text-body">
                      {user.name || "Tài khoản đang đăng nhập"}
                    </div>
                    <div className="text-muted text-truncate" style={{ fontSize: "12px" }}>
                      {accountEmail}
                    </div>
                  </div>
                  {roleLabel && (
                    <span className="mj-account-context-pill__role">
                      {roleLabel}
                    </span>
                  )}
                </div>
              )}

              {formError && (
                <div className="auth-alert auth-alert--error mb-3" role="alert">
                  <i className="bi bi-exclamation-circle" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <PasswordInput
                ref={currentRef}
                id="change-current-password"
                label="Mật khẩu hiện tại"
                aria-label="Mật khẩu hiện tại"
                autoComplete="current-password"
                required
                disabled={busy}
                placeholder="Nhập mật khẩu hiện tại của bạn"
                value={currentPassword}
                error={currentError}
                onChange={(e) => {
                  const val = e.target.value;
                  setCurrentPassword(val);
                  if (currentError) setCurrentError("");
                  if (formError) setFormError("");
                }}
              />

              <PasswordInput
                ref={newRef}
                id="change-new-password"
                label="Mật khẩu mới"
                aria-label="Mật khẩu mới"
                autoComplete="new-password"
                minLength={8}
                required
                disabled={busy}
                placeholder="Nhập mật khẩu mới"
                value={newPassword}
                error={newError}
                onChange={(e) => {
                  const val = e.target.value;
                  setNewPassword(val);
                  if (formError) setFormError("");
                  if (hasSubmitted) {
                    setNewError(validateStrongPassword(val));
                  } else if (newError) {
                    setNewError("");
                  }
                }}
              />

              <PasswordChecklist password={newPassword} />

              <PasswordInput
                ref={confirmRef}
                id="change-confirm-password"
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
                  if (confirmPassword || hasSubmitted) setConfirmTouched(true);
                }}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (!confirmTouched) setConfirmTouched(true);
                  if (formError) setFormError("");
                }}
              />

              <div className="d-flex justify-content-between align-items-center pt-1">
                <span className="small text-muted">Không nhớ mật khẩu hiện tại?</span>
                <button
                  type="button"
                  className="mj-text-action-btn"
                  disabled={busy}
                  onClick={() => switchMode("recover")}
                >
                  Đặt lại qua email tài khoản
                </button>
              </div>
            </Modal.Body>

            <Modal.Footer className="border-top px-4 py-3 gap-2">
              <button
                type="button"
                className="mj-sec-btn mj-sec-btn--secondary"
                disabled={busy}
                onClick={handleClose}
              >
                Hủy
              </button>
              <button
                type="submit"
                className="mj-sec-btn mj-sec-btn--primary"
                disabled={busy}
              >
                {busy ? (
                  <>
                    <Spinner animation="border" size="sm" />
                    <span>Đang cập nhật…</span>
                  </>
                ) : (
                  <span>Lưu mật khẩu mới</span>
                )}
              </button>
            </Modal.Footer>
          </form>
        )}
      </div>
    </Modal>
  );
}
