import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import AccountScene from "./AccountScene";
import { AuthButton, FormNavigation } from "../../components/auth";
import PlanDetailsModal from "../../components/common/PlanDetailsModal";
import PolicyModal from "../../components/common/PolicyModal";
import "../../styles/billing.css";

const ROLE_OPTIONS = [
  {
    key: "candidate",
    title: "Ứng viên",
    icon: "bi-person",
    features: [
      "Tìm kiếm công việc",
      "Xây dựng hồ sơ",
      "Ứng tuyển các vị trí phù hợp"
    ]
  },
  {
    key: "employer",
    title: "Nhà tuyển dụng",
    icon: "bi-building",
    features: [
      "Đăng tin tuyển dụng",
      "Tìm kiếm ứng viên",
      "Quản lý hoạt động tuyển dụng"
    ]
  }
];

export default function RoleSelectPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const initialRole =
    location.state?.selectedRole === "candidate" ||
    location.state?.selectedRole === "employer"
      ? location.state.selectedRole
      : "";
  const sharedDraft = location.state?.sharedDraft || null;
  const incomingDirection = location.state?.transitionDirection || "forward";
  const fromRegister = Boolean(location.state?.fromRegister);

  const [selectedRole, setSelectedRole] = useState(initialRole);
  const [showPlansModal, setShowPlansModal] = useState(false);
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [policyTab, setPolicyTab] = useState("terms");

  const openPolicy = (tab = "terms") => {
    setPolicyTab(tab);
    setShowPolicyModal(true);
  };

  const handleContinue = () => {
    if (!selectedRole) return;
    navigate(`/register?role=${selectedRole}`, {
      state: {
        fromRoleSelect: true,
        transitionDirection: "forward",
        sharedDraft
      }
    });
  };

  return (
    <AccountScene
      role={selectedRole || "default"}
      eyebrow="Chọn vai trò"
      title="Bạn tham gia MatchaJob với vai trò nào?"
      subtitle="Chọn loại tài khoản phù hợp với nhu cầu của bạn."
      transitionMode={fromRegister ? "form" : "screen"}
      transitionDirection={incomingDirection}
      transitionKey="role-select-screen"
    >
      <div
        className="auth-role-list"
        role="radiogroup"
        aria-label="Chọn vai trò tài khoản"
      >
        {ROLE_OPTIONS.map((option, index) => {
          const isSelected = selectedRole === option.key;
          return (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-label={option.title}
              aria-checked={isSelected}
              tabIndex={isSelected || (!selectedRole && index === 0) ? 0 : -1}
              onKeyDown={(event) => {
                const offset = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
                if (!offset) return;
                event.preventDefault();
                const next = (index + offset + ROLE_OPTIONS.length) % ROLE_OPTIONS.length;
                setSelectedRole(ROLE_OPTIONS[next].key);
                event.currentTarget.parentElement.children[next].focus();
              }}
              className={`auth-role-card ${isSelected ? "is-selected" : ""}`}
              data-role-option={option.key}
              onClick={() => setSelectedRole(option.key)}
            >
              <span className="auth-role-icon" aria-hidden="true">
                <i className={`bi ${option.icon}`} />
              </span>

              <div className="auth-role-body">
                <h2 className="auth-role-title">{option.title}</h2>
                <ul className="auth-role-features">
                  {option.features.map((feat) => (
                    <li key={feat}>
                      <i className="bi bi-check2" aria-hidden="true" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <span className="auth-role-check" aria-hidden="true">
                <i className="bi bi-check2" />
              </span>
            </button>
          );
        })}
      </div>

      <AuthButton
        type="button"
        variant="primary"
        fullWidth
        disabled={!selectedRole}
        iconRight="bi-arrow-right"
        onClick={handleContinue}
      >
        Tiếp tục
      </AuthButton>

      <FormNavigation
        showActions={false}
        switchText="Đã có tài khoản?"
        switchLinkLabel="Đăng nhập"
        switchLinkTo="/login"
      />

      <div className="d-flex flex-wrap justify-content-center gap-3 mt-3 small text-muted">
        <button
          type="button"
          className="mj-inline-policy-btn"
          onClick={() => setShowPlansModal(true)}
        >
          Xem chi tiết gói dịch vụ HR
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          className="mj-inline-policy-btn"
          onClick={() => openPolicy("terms")}
        >
          Điều khoản & Chính sách web
        </button>
      </div>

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
    </AccountScene>
  );
}
