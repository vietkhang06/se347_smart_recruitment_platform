import { useRef, useState } from "react";
import Modal from "react-bootstrap/Modal";
import Button from "react-bootstrap/Button";
import Spinner from "react-bootstrap/Spinner";
import { Link } from "react-router-dom";
import { authService } from "../../services/authService";
import {
  validateConfirmPassword,
  validateStrongPassword
} from "../../services/authValidation";
import PasswordInput from "../auth/PasswordInput";
import PasswordChecklist from "../auth/PasswordChecklist";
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
  if (status === 401) {
    return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để đổi mật khẩu.";
  }
  if (status === 0 || status >= 500) {
    return "Không thể kết nối tới máy chủ. Vui lòng thử lại sau.";
  }
  return raw || "Không thể đổi mật khẩu lúc này. Vui lòng thử lại.";
}

export default function ChangePasswordModal({ show, onHide, onSuccess }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [confirmTouched, setConfirmTouched] = useState(false);
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [currentError, setCurrentError] = useState("");
  const [newError, setNewError] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const currentRef = useRef(null);
  const newRef = useRef(null);
  const confirmRef = useRef(null);

  const resetForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setConfirmTouched(false);
    setHasSubmitted(false);
    setCurrentError("");
    setNewError("");
    setFormError("");
  };

  const handleClose = () => {
    if (busy) return;
    resetForm();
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

  const handleSubmit = async (event) => {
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
      const res = await authService.changePassword({
        currentPassword,
        newPassword
      });
      resetForm();
      onHide?.();
      onSuccess?.(res?.message || "Đổi mật khẩu thành công.");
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

  return (
    <Modal
      show={show}
      onHide={handleClose}
      centered
      aria-labelledby="change-password-modal-title"
    >
      <Modal.Header closeButton className="border-bottom px-4 py-3">
        <Modal.Title id="change-password-modal-title" className="fw-bold fs-5 d-flex align-items-center gap-2">
          <i className="bi bi-shield-lock text-success" aria-hidden="true" />
          <span>Đổi mật khẩu tài khoản</span>
        </Modal.Title>
      </Modal.Header>

      <form onSubmit={handleSubmit} noValidate className="mj-auth-modal-scope">
        <Modal.Body className="p-4">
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

          <div className="d-flex justify-content-between align-items-center mt-2">
            <span className="small text-muted">Không nhớ mật khẩu hiện tại?</span>
            <Link
              to="/forgot-password"
              className="mj-inline-policy-btn small"
              onClick={handleClose}
            >
              Khôi phục mật khẩu
            </Link>
          </div>
        </Modal.Body>

        <Modal.Footer className="border-top px-4 py-3 gap-2">
          <button
            type="button"
            className="mj-billing-toolbar-btn"
            disabled={busy}
            onClick={handleClose}
          >
            Hủy
          </button>
          <Button
            type="submit"
            variant="success"
            className="fw-semibold px-4 d-inline-flex align-items-center gap-2"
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
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
