import "../../styles/billing.css";

/**
 * P7-14: Password changes are handled by Auth API.
 * The current frontend has no API contract for choosing which remote sessions survive.
 * Never claim that a localStorage event revokes a JWT on a different device.
 */
export default function PasswordSessionConfirm({
  email = "",
  actionLabel = "Đổi mật khẩu",
  onComplete,
  onLogoutCurrentDevice = null
}) {
  const handleConfirm = () => {
    onComplete?.({
      logoutOthers: false,
      message: `${actionLabel} thành công. Trạng thái phiên đăng nhập trên các thiết bị khác do máy chủ quyết định.`
    });
  };

  return (
    <div className="mj-session-confirm" data-testid="password-session-confirm">
      <div className="mj-session-confirm__banner" role="status">
        <span className="mj-session-confirm__icon" aria-hidden="true">
          <i className="bi bi-shield-check" />
        </span>
        <div>
          <h6 className="fw-bold mb-1 text-body">{actionLabel} thành công!</h6>
          <p className="text-muted small mb-0">
            Mật khẩu mới cho tài khoản{" "}
            {email ? <strong>{email}</strong> : "của bạn"} đã được lưu an toàn.
          </p>
        </div>
      </div>

      <div className="mj-sec-inline-note mb-3" role="status">
        <i className="bi bi-info-circle" aria-hidden="true" />
        <span>
          Mật khẩu đã được cập nhật. Việc thu hồi các phiên đăng nhập trên thiết bị
          khác phụ thuộc vào máy chủ; trang này không thể tự đăng xuất thiết bị khác.
          Nếu đang dùng thiết bị dùng chung, bạn có thể đăng xuất khỏi thiết bị hiện tại.
        </span>
      </div>

      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 border-top">
        {typeof onLogoutCurrentDevice === "function" ? (
          <button
            type="button"
            className="mj-sec-btn mj-sec-btn--danger-ghost"
            onClick={onLogoutCurrentDevice}
          >
            <i className="bi bi-box-arrow-right" aria-hidden="true" />
            <span>Đăng xuất thiết bị này</span>
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          className="mj-sec-btn mj-sec-btn--primary"
          onClick={handleConfirm}
        >
          Hoàn tất
        </button>
      </div>
    </div>
  );
}
