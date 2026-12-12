import { useState } from "react";
import "../../styles/billing.css";

const OTHER_SESSIONS_EVENT_KEY = "matchajob_logout_other_sessions_at";

export default function PasswordSessionConfirm({
  email = "",
  actionLabel = "Đổi mật khẩu",
  onComplete,
  onLogoutCurrentDevice = null
}) {
  const [choice, setChoice] = useState("logout_others");

  const handleConfirm = () => {
    if (choice === "logout_others") {
      try {
        localStorage.setItem(OTHER_SESSIONS_EVENT_KEY, String(Date.now()));
      } catch {
        // Ignore storage quota errors
      }
      onComplete?.({
        logoutOthers: true,
        message:
          `${actionLabel} thành công. Đã gửi xác nhận đăng xuất các thiết bị khác (UI) và giữ nguyên phiên làm việc hiện tại.`
      });
      return;
    }

    onComplete?.({
      logoutOthers: false,
      message: `${actionLabel} thành công. Các phiên đăng nhập hiện có vẫn được giữ nguyên.`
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

      <div className="mb-3">
        <div className="fw-semibold small text-body mb-1">
          Bạn có muốn đăng xuất các tài khoản / thiết bị khác hiện đang đăng nhập không?
        </div>
        <p className="text-muted small mb-3">
          Chọn cách xử lý cho các phiên đăng nhập đang mở trên trình duyệt hoặc thiết bị khác.
        </p>

        <div
          className="d-flex flex-column gap-2"
          role="radiogroup"
          aria-label="Xác nhận đăng xuất các thiết bị khác"
        >
          <button
            type="button"
            role="radio"
            aria-checked={choice === "logout_others"}
            className={`mj-session-option ${choice === "logout_others" ? "is-selected" : ""}`}
            onClick={() => setChoice("logout_others")}
          >
            <span className="mj-session-option__radio" aria-hidden="true">
              <span className="mj-session-option__dot" />
            </span>
            <span className="mj-session-option__body">
              <span className="mj-session-option__title">
                <span>Đăng xuất các thiết bị khác</span>
                <span className="mj-cycle-save-pill">Khuyên dùng</span>
              </span>
              <span className="mj-session-option__desc">
                Yêu cầu kết thúc phiên trên các thiết bị/trình duyệt khác và chỉ giữ lại phiên hiện tại trên thiết bị này.
              </span>
            </span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={choice === "keep_others"}
            className={`mj-session-option ${choice === "keep_others" ? "is-selected" : ""}`}
            onClick={() => setChoice("keep_others")}
          >
            <span className="mj-session-option__radio" aria-hidden="true">
              <span className="mj-session-option__dot" />
            </span>
            <span className="mj-session-option__body">
              <span className="mj-session-option__title">
                <span>Duy trì đăng nhập trên các thiết bị khác</span>
              </span>
              <span className="mj-session-option__desc">
                Giữ nguyên trạng thái đăng nhập ở tất cả các thiết bị hiện có mà không làm gián đoạn phiên làm việc.
              </span>
            </span>
          </button>
        </div>
      </div>

      <div className="mj-sec-inline-note mb-3">
        <i className="bi bi-info-circle" aria-hidden="true" />
        <span>
          Lưu ý: Backend hiện dùng JWT stateless chưa có API thu hồi phiên từ xa, nên thao tác đăng xuất các thiết bị khác hiện được xử lý ở mức giao diện (UI) và đồng bộ giữa các tab cục bộ.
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
          Xác nhận
        </button>
      </div>
    </div>
  );
}
