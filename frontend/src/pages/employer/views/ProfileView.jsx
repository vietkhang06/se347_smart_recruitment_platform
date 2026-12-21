import { useState, useEffect } from "react";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Card from "react-bootstrap/Card";
import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Badge from "react-bootstrap/Badge";
import Alert from "react-bootstrap/Alert";
import Spinner from "react-bootstrap/Spinner";
import ChangePasswordModal from "../../../components/common/ChangePasswordModal";
import AvatarPickerButton from "../../../components/common/AvatarPickerButton";
import { useAuth } from "../../../context/AuthContext";
import { useToast } from "../../../context/ToastContext";
import { mockStore } from "../../../services/mockStore";
import { IS_API } from "../../../services/dataMode";
import { httpClient } from "../../../services/httpClient";
import { AUTH_EVENTS, formatAuthHttpError } from "../../../services/authPolicy";
import {
  candidateAvatarApi,
  resolveBackendAvatarUrl
} from "../../../services/candidateAvatarApi";

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh trên trình duyệt."));
    reader.readAsDataURL(file);
  });
}

export default function ProfileView({ company = null }) {
  const { user, logout } = useAuth() || {};
  const { showToast } = useToast();

  const [initialProfile] = useState(() => (IS_API ? null : mockStore.getEmployerProfile()));

  const [name, setName] = useState(
    IS_API ? (user?.name || "") : (initialProfile?.name || "Nguyễn Lan Anh")
  );
  const [roleTitle, setRoleTitle] = useState(
    IS_API ? "Chuyên viên tuyển dụng (HR)" : (initialProfile?.roleTitle || "Talent Acquisition Lead")
  );
  const [department, setDepartment] = useState(
    IS_API ? "Phòng Tuyển dụng" : (initialProfile?.department || "Phòng Tuyển dụng & Thu hút nhân tài")
  );
  const [email, setEmail] = useState(
    IS_API ? (user?.email || "") : (initialProfile?.email || "lananh@fpt.com")
  );
  const [phone, setPhone] = useState(
    IS_API ? "" : (initialProfile?.phone || "090 123 4567")
  );
  const [avatarUrl, setAvatarUrl] = useState(
    IS_API
      ? resolveBackendAvatarUrl(user?.avatarUrl || "")
      : (initialProfile?.avatarUrl || "")
  );
  const [workingHours, setWorkingHours] = useState(
    initialProfile?.workingHours || "Thứ Hai – Thứ Sáu (08:30 – 17:30)"
  );
  const [workLocation, setWorkLocation] = useState(
    IS_API
      ? (company?.address || company?.location || "")
      : (initialProfile?.workLocation || "Tòa nhà FPT Tân Thuận, KCX Tân Thuận, Quận 7, TP.HCM")
  );

  const [loading, setLoading] = useState(IS_API);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [twoFactor, setTwoFactor] = useState(true);
  const [deviceAlert, setDeviceAlert] = useState(true);

  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordModalMode, setPasswordModalMode] = useState("change");

  const openPasswordModal = (mode = "change") => {
    setPasswordModalMode(mode);
    setShowPasswordModal(true);
  };

  useEffect(() => {
    if (!IS_API) return;
    let active = true;
    setLoading(true);
    setError("");
    httpClient
      .get("/v1/users/me")
      .then((me) => {
        if (!active || !me) return;
        setName(me.full_name || me.fullName || user?.name || "");
        setEmail(me.email || user?.email || "");
        setPhone(me.phone || "");
        setAvatarUrl(resolveBackendAvatarUrl(me.avatar_url || me.avatarUrl || ""));
      })
      .catch((err) => {
        if (!active) return;
        setError(formatAuthHttpError(err) || "Không tải được hồ sơ cá nhân từ máy chủ.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.email, user?.name]);

  useEffect(() => {
    if (IS_API && (company?.address || company?.location)) {
      setWorkLocation(company.address || company.location);
    }
  }, [company?.address, company?.location]);

  const getInitials = (fullName) => {
    if (!fullName) return "HR";
    const parts = fullName.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const resolvedAvatarUrl = resolveBackendAvatarUrl(avatarUrl);

  const handleUploadAvatar = async (file) => {
    if (!IS_API) {
      const dataUrl = await readFileAsDataUrl(file);
      setAvatarUrl(dataUrl);
      mockStore.saveEmployerProfile({
        ...mockStore.getEmployerProfile(),
        avatarUrl: dataUrl
      });
      showToast("Đã cập nhật ảnh đại diện thành công!");
      return dataUrl;
    }

    const uploaded = await candidateAvatarApi.uploadAvatar(file);
    await candidateAvatarApi.bindAvatar(uploaded?.id);
    const me = await httpClient.get("/v1/users/me");
    const nextUrl = resolveBackendAvatarUrl(
      me?.avatar_url || me?.avatarUrl || uploaded?.public_url || ""
    );
    setAvatarUrl(nextUrl);
    window.dispatchEvent(new Event(AUTH_EVENTS.AUTH_CHANGED));
    showToast("Đã cập nhật ảnh đại diện thành công!");
    return nextUrl;
  };

  const handleSaveProfile = async (e) => {
    if (e) e.preventDefault();
    if (saving) return;

    if (!name.trim()) {
      setError("Họ và tên không được để trống.");
      showToast("Họ và tên không được để trống.", "danger");
      return;
    }

    if (!IS_API) {
      mockStore.saveEmployerProfile({
        ...mockStore.getEmployerProfile(),
        name,
        roleTitle,
        department,
        email,
        phone,
        workingHours,
        workLocation,
        avatarUrl,
        avatar: getInitials(name)
      });
      showToast("Đã lưu thông tin hồ sơ HR & thông tin liên hệ tuyển dụng thành công!");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const payload = {
        fullName: name.trim(),
        phone: phone.trim()
      };
      const updated = await httpClient.patch("/v1/users/me", payload);
      setName(updated?.full_name || updated?.fullName || name.trim());
      setPhone(updated?.phone ?? phone.trim());
      if (updated && (updated.avatar_url !== undefined || updated.avatarUrl !== undefined)) {
        setAvatarUrl(resolveBackendAvatarUrl(updated.avatar_url || updated.avatarUrl || ""));
      }
      window.dispatchEvent(new Event(AUTH_EVENTS.AUTH_CHANGED));
      showToast("Đã lưu thông tin tài khoản HR thành công vào CSDL!");
    } catch (err) {
      const message = formatAuthHttpError(err) || "Không thể cập nhật hồ sơ cá nhân.";
      setError(message);
      showToast(message, "danger");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-aos="fade-up">
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <div>
          <h5 className="fw-bold mb-0">Hồ sơ chuyên viên tuyển dụng</h5>
          <p className="text-muted small mb-0">
            Quản lý định danh cá nhân, thông tin liên hệ HR và cài đặt bảo mật tài khoản
          </p>
        </div>
        <Button
          variant="success"
          size="sm"
          className="fw-bold d-inline-flex align-items-center gap-1"
          disabled={saving || loading}
          onClick={handleSaveProfile}
        >
          {saving ? (
            <>
              <Spinner animation="border" size="sm" />
              <span>Đang lưu...</span>
            </>
          ) : (
            <>
              <i className="bi bi-check2 me-1"></i>Lưu thay đổi
            </>
          )}
        </Button>
      </div>

      {error && (
        <Alert variant="danger" dismissible onClose={() => setError("")} className="mb-3">
          {error}
        </Alert>
      )}

      <Row className="g-4 align-items-start">
        <Col lg={7}>
          <Card className="matcha-card p-4 border-0 shadow-sm mb-4">
            <div className="d-flex align-items-center gap-3 pb-3 border-bottom mb-3">
              <AvatarPickerButton
                id="employer-avatar-upload"
                imageUrl={resolvedAvatarUrl}
                fallbackText={getInitials(name)}
                alt={name || "Ảnh đại diện"}
                size={64}
                disabled={saving || loading}
                onUpload={handleUploadAvatar}
                onError={setError}
              />
              <div className="hr-profile-identity-text">
                <h5 className="fw-bold mb-0">{name || "Chuyên viên tuyển dụng"}</h5>
                <div className="text-muted small">
                  {roleTitle} · {company?.name || "Doanh nghiệp MatchaJob"}
                </div>
                <Badge bg="success" className="bg-opacity-10 text-success border mt-1">
                  <i className="bi bi-patch-check-fill me-1"></i>Chuyên viên tuyển dụng phụ trách
                </Badge>
              </div>
            </div>

            {loading ? (
              <div className="py-4 text-center text-muted small" role="status">
                <Spinner animation="border" size="sm" variant="success" className="me-2" />
                Đang tải thông tin tài khoản...
              </div>
            ) : (
              <Form onSubmit={handleSaveProfile}>
                <Row className="g-3">
                  <Col md={6}>
                    <Form.Label className="small fw-semibold">Họ và tên</Form.Label>
                    <Form.Control
                      type="text"
                      value={name}
                      disabled={saving}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </Col>
                  <Col md={6}>
                    <Form.Label className="small fw-semibold">Số điện thoại liên hệ</Form.Label>
                    <Form.Control
                      type="text"
                      value={phone}
                      disabled={saving}
                      placeholder="+84 90 123 4567"
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </Col>
                  <Col md={6}>
                    <Form.Label className="small fw-semibold">Email đăng nhập</Form.Label>
                    <Form.Control
                      type="email"
                      value={email}
                      readOnly={IS_API}
                      disabled={IS_API || saving}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                    />
                    {IS_API && (
                      <Form.Text className="text-muted">
                        Email đăng nhập được bảo vệ và không thể sửa trực tiếp.
                      </Form.Text>
                    )}
                  </Col>
                  <Col md={6}>
                    <Form.Label className="small fw-semibold">Chức danh công việc</Form.Label>
                    <Form.Control
                      type="text"
                      value={roleTitle}
                      disabled={IS_API || saving}
                      onChange={(e) => setRoleTitle(e.target.value)}
                    />
                  </Col>
                  {!IS_API && (
                    <>
                      <Col md={12}>
                        <Form.Label className="small fw-semibold">Phòng ban / Bộ phận</Form.Label>
                        <Form.Control
                          type="text"
                          value={department}
                          onChange={(e) => setDepartment(e.target.value)}
                        />
                      </Col>
                      <Col md={6}>
                        <Form.Label className="small fw-semibold">Khung giờ hỗ trợ ứng viên</Form.Label>
                        <Form.Control
                          type="text"
                          value={workingHours}
                          onChange={(e) => setWorkingHours(e.target.value)}
                        />
                      </Col>
                      <Col md={6}>
                        <Form.Label className="small fw-semibold">Địa chỉ văn phòng làm việc</Form.Label>
                        <Form.Control
                          type="text"
                          value={workLocation}
                          onChange={(e) => setWorkLocation(e.target.value)}
                        />
                      </Col>
                    </>
                  )}
                </Row>
              </Form>
            )}
          </Card>
        </Col>

        <Col lg={5}>
          <Card className="matcha-card p-4 border-0 shadow-sm d-flex flex-column justify-content-start">
            <h5 className="fw-bold mb-1">Bảo mật tài khoản</h5>
            <p className="text-muted small mb-3">
              Đổi mật khẩu đăng nhập hoặc đăng xuất khỏi tài khoản.
            </p>

            {!IS_API && (
              <div className="d-flex flex-column gap-3 mb-4">
                <div className="d-flex justify-content-between align-items-center p-3 rounded bg-surface-2 border">
                  <div>
                    <strong className="d-block small">Xác thực hai bước (2FA)</strong>
                    <span className="text-muted" style={{ fontSize: "11px" }}>
                      Bảo vệ tài khoản qua ứng dụng Authenticator
                    </span>
                  </div>
                  <Form.Check
                    type="switch"
                    id="switch-2fa"
                    checked={twoFactor}
                    onChange={(e) => {
                      setTwoFactor(e.target.checked);
                      showToast(e.target.checked ? "Đã bật xác thực hai bước (2FA)" : "Đã tắt 2FA");
                    }}
                  />
                </div>

                <div className="d-flex justify-content-between align-items-center p-3 rounded bg-surface-2 border">
                  <div>
                    <strong className="d-block small">Thông báo đăng nhập mới</strong>
                    <span className="text-muted" style={{ fontSize: "11px" }}>
                      Gửi email khi phát hiện thiết bị lạ
                    </span>
                  </div>
                  <Form.Check
                    type="switch"
                    id="switch-device"
                    checked={deviceAlert}
                    onChange={(e) => {
                      setDeviceAlert(e.target.checked);
                      showToast(e.target.checked ? "Đã bật cảnh báo thiết bị lạ" : "Đã tắt cảnh báo");
                    }}
                  />
                </div>
              </div>
            )}

            <div className="d-flex flex-column gap-2">
              <button
                type="button"
                className="mj-sec-btn mj-sec-btn--secondary w-100"
                onClick={() => openPasswordModal("change")}
              >
                <i className="bi bi-key text-success" aria-hidden="true" />
                <span>Đổi mật khẩu</span>
              </button>
              <button
                type="button"
                className="mj-text-action-btn justify-content-center py-1"
                onClick={() => openPasswordModal("recover")}
              >
                <i className="bi bi-envelope-check" aria-hidden="true" />
                <span>Quên mật khẩu? Khôi phục qua email</span>
              </button>
              <Button
                variant="outline-danger"
                size="sm"
                className="w-100 mt-1"
                style={{ height: "36px", borderRadius: "8px", fontWeight: 600 }}
                onClick={() => {
                  logout?.();
                }}
              >
                <i className="bi bi-box-arrow-right me-1"></i>Đăng xuất
              </Button>
            </div>
          </Card>
        </Col>
      </Row>

      <ChangePasswordModal
        show={showPasswordModal}
        initialMode={passwordModalMode}
        onHide={() => setShowPasswordModal(false)}
        onSuccess={(msg) => showToast(msg || "Đổi mật khẩu thành công!")}
      />
    </div>
  );
}
