import { IS_API } from "../../services/dataMode";
import ApiProfileEditor from "../../components/candidate/ApiProfileEditor";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Container,
  Row,
  Col,
  Card,
  ProgressBar,
  Button
} from "react-bootstrap";
import { useAuth } from "../../context/AuthContext";
import {
  getProfile,
  saveProfile
} from "../../services/profileService";
import CandidateAvatar from "../../components/candidate/CandidateAvatar";
import CandidateCV from "../../components/candidate/CandidateCV";
import ChangePasswordModal from "../../components/common/ChangePasswordModal";

function ProfileEditor() {
  const [profile, setProfile] = useState(getProfile);

  const [skills, setSkills] = useState(
    () => (getProfile().skills || []).join(", ")
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [passwordModalMode, setPasswordModalMode] = useState("change");

  const openPasswordModal = (mode = "change") => {
    setPasswordModalMode(mode);
    setShowChangePassword(true);
  };

  const checks = [
    profile.name,
    profile.role,
    profile.phone,
    profile.location,
    profile.experience,
    profile.bio,
    skills.trim(),
    profile.cvId
  ];

  const completion = Math.round(
    checks.filter(value => String(value || "").trim()).length
    / checks.length * 100
  );

  function save(event) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (
      !profile.name.trim() ||
      !/^[+\d][\d\s().-]{7,19}$/.test(profile.phone.trim())
    ) {
      setError("Nhập họ tên và số điện thoại hợp lệ (8–20 ký tự).");
      return;
    }

    try {
      const next = {
        ...profile,
        skills: [
          ...new Set(
            skills.split(",").map(skill => skill.trim()).filter(Boolean)
          )
        ]
      };

      saveProfile(next);
      setProfile(next);
      setNotice(
        "Đã lưu hồ sơ. Bạn có thể dùng thông tin này cho các đơn mới."
      );
    } catch {
      setError(
        "Không lưu được hồ sơ. Kiểm tra quyền/dung lượng lưu trữ trình duyệt."
      );
    }
  }

  return (
    <Container className="py-5">
      <Card className="matcha-card p-4 mb-4 border-0 shadow-sm">
        <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div className="d-flex align-items-center gap-3">
            <div
              className="rounded-circle d-flex align-items-center justify-content-center text-white fw-bold fs-3"
              style={{
                width: 72,
                height: 72,
                background: "var(--primary)"
              }}
            >
              {profile.avatar ? <img src={profile.avatar} alt="Ảnh đại diện" className="rounded-circle" width="72" height="72" style={{ objectFit: "cover" }} /> : (profile.name || "Ứng viên")
                .trim()
                .split(/\s+/)
                .map(word => word[0])
                .slice(-2)
                .join("")}
            </div>

            <div>
              <h1 className="h4 fw-bold mb-1">
                {profile.name || "Hồ sơ của bạn"}
              </h1>

              <div className="text-muted small">
                {profile.role || "Bổ sung chức danh mong muốn"}
                {" · "}
                {profile.location}
              </div>
            </div>
          </div>

          <div>
            <div className="small text-muted mb-2">
              Hoàn thiện hồ sơ: {completion}%
            </div>

            <ProgressBar
              now={completion}
              variant="success"
              style={{ width: 180, height: 8 }}
            />
          </div>
        </div>
      </Card>

      {error && (
        <div className="alert alert-danger" role="alert">{error}</div>
      )}

      {notice && (
        <div className="alert alert-success" role="status">{notice}</div>
      )}

      <Row className="g-4">
        <Col lg={7}>
          <Card className="matcha-card p-4 border-0 shadow-sm">
            <h2 className="h5 fw-bold mb-3">
              Thông tin chuyên môn
            </h2>

            <form id="candidate-profile-form" onSubmit={save}>
              <CandidateAvatar value={profile.avatar} onChange={avatar => setProfile(current => ({ ...current, avatar }))} />
              <Row className="g-3">
                {[
                  ["name", "Họ và tên"],
                  ["role", "Chức danh mong muốn"],
                  ["email", "Email tài khoản"],
                  ["phone", "Số điện thoại"],
                  ["experience", "Kinh nghiệm"],
                  ["location", "Khu vực sinh sống"]
                ].map(([key, label]) => (
                  <Col md={6} key={key}>
                    <label className="small fw-semibold w-100">
                      {label}

                      <input
                        className="form-control mt-1"
                        value={profile[key] || ""}
                        maxLength={150}
                        type={
                          key === "phone"
                            ? "tel"
                            : key === "email"
                            ? "email"
                            : "text"
                        }
                        required={["name", "phone", "email"].includes(key)}
                        readOnly={key === "email"}
                        onChange={event =>
                          setProfile({
                            ...profile,
                            [key]: event.target.value
                          })
                        }
                      />
                    </label>
                  </Col>
                ))}

                <Col xs={12}>
                  <label className="small fw-semibold w-100">
                    Kỹ năng (ngăn cách bằng dấu phẩy)

                    <input
                      className="form-control mt-1"
                      value={skills}
                      maxLength={500}
                      onChange={event => setSkills(event.target.value)}
                      placeholder="React, Figma, SQL"
                    />
                  </label>
                </Col>

                <Col xs={12}>
                  <label className="small fw-semibold w-100">
                    Giới thiệu bản thân & mục tiêu

                    <textarea
                      className="form-control mt-1"
                      rows={5}
                      maxLength={2000}
                      value={profile.bio || ""}
                      onChange={event =>
                        setProfile({
                          ...profile,
                          bio: event.target.value
                        })
                      }
                    />
                  </label>

                  <div className="small text-muted text-end">
                    {(profile.bio || "").length}/2000
                  </div>
                </Col>

                <Col xs={12}>
                  <Button
                    type="submit"
                    variant="success"
                    disabled={busy}
                  >
                    Lưu thay đổi hồ sơ
                  </Button>
                </Col>
              </Row>
            </form>
          </Card>
        </Col>

        <Col lg={5}>
          <Card className="matcha-card p-4 border-0 shadow-sm mb-4">
            <h2 className="h5 fw-bold mb-3">Tệp CV của bạn</h2>

            <CandidateCV
              value={profile}
              onBusy={setBusy}
              onChange={cv =>
                setProfile(current => ({ ...current, ...cv }))
              }
            />

            <p className="small text-muted mt-3">
              Sau khi chọn CV, bấm Lưu thay đổi hồ sơ.
              Đơn đã gửi giữ nguyên CV và nội dung tại thời điểm nộp.
            </p>

            <Button
              type="submit"
              form="candidate-profile-form"
              variant="success"
              disabled={busy}
            >
              Lưu hồ sơ & CV
            </Button>

            <Button
              as={Link}
              to="/candidate/applications"
              variant="outline-success"
              className="mt-2"
            >
              Đến đơn ứng tuyển
            </Button>
          </Card>

          <Card className="matcha-card p-4 border-0 shadow-sm">
            <h2 className="h6 fw-bold mb-1">Bảo mật tài khoản</h2>
            <p className="small text-muted mb-3">
              Cập nhật mật khẩu mới hoặc khôi phục trực tiếp qua email tài khoản của bạn.
            </p>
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
            </div>
          </Card>
        </Col>
      </Row>

      <ChangePasswordModal
        show={showChangePassword}
        initialMode={passwordModalMode}
        onHide={() => setShowChangePassword(false)}
        onSuccess={(msg) => {
          setError("");
          setNotice(msg || "Đổi mật khẩu thành công.");
        }}
      />
    </Container>
  );
}

export default function ProfilePage() {
  const { user } = useAuth();

  if (user?.role !== "candidate") {
    return (
      <Container className="py-5">
        <h1 className="h4">Đăng nhập để quản lý hồ sơ</h1>
        <Link to="/login">Đến trang đăng nhập</Link>
      </Container>
    );
  }

  return IS_API ? <ApiProfileEditor key={user.id} user={user} /> : <ProfileEditor key={user.email} />;
}