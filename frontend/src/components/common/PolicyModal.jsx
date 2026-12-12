import { useState } from "react";
import Modal from "react-bootstrap/Modal";
import Button from "react-bootstrap/Button";
import { WEB_POLICIES } from "../../data/plansAndPolicies";
import "../../styles/billing.css";

const TAB_KEYS = ["terms", "privacy", "billing"];

export default function PolicyModal({
  show,
  onHide,
  initialTab = "terms",
  onOpenPlans = null
}) {
  const [selectedTab, setSelectedTab] = useState(
    TAB_KEYS.includes(initialTab) ? initialTab : "terms"
  );
  const [lastPropTab, setLastPropTab] = useState(initialTab);

  if (initialTab !== lastPropTab) {
    setLastPropTab(initialTab);
    if (TAB_KEYS.includes(initialTab)) {
      setSelectedTab(initialTab);
    }
  }

  const activePolicy = WEB_POLICIES[selectedTab] || WEB_POLICIES.terms;

  return (
    <Modal
      show={show}
      onHide={onHide}
      size="lg"
      centered
      scrollable
      aria-labelledby="matchajob-policy-modal-title"
    >
      <Modal.Header closeButton className="border-bottom px-4 py-3">
        <Modal.Title id="matchajob-policy-modal-title" className="fw-bold fs-5 d-flex align-items-center gap-2">
          <i className="bi bi-shield-check text-success" aria-hidden="true" />
          <span>Điều khoản & Chính sách MatchaJob</span>
        </Modal.Title>
      </Modal.Header>

      <Modal.Body className="p-4">
        <div className="mj-policy-tabs" role="tablist" aria-label="Danh mục chính sách MatchaJob">
          {TAB_KEYS.map((key) => {
            const item = WEB_POLICIES[key];
            const active = selectedTab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                className={`mj-policy-tab ${active ? "is-active" : ""}`}
                onClick={() => setSelectedTab(key)}
              >
                <i className={`bi ${item.icon}`} aria-hidden="true" />
                <span>{item.title}</span>
              </button>
            );
          })}
        </div>

        <div role="tabpanel" aria-label={activePolicy.title}>
          <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
            <h5 className="fw-bold mb-0">{activePolicy.title}</h5>
            <span className="badge bg-success bg-opacity-10 text-success border px-3 py-2">
              {activePolicy.updatedAt}
            </span>
          </div>

          <p className="text-muted small mb-4" style={{ lineHeight: 1.6 }}>
            {activePolicy.intro}
          </p>

          {activePolicy.sections.map((section) => (
            <div key={section.heading} className="mj-policy-section">
              <h6>{section.heading}</h6>
              <ul>
                {section.items.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Modal.Body>

      <Modal.Footer className="border-top px-4 py-3 d-flex justify-content-between flex-wrap gap-2">
        <div>
          {typeof onOpenPlans === "function" && (
            <button
              type="button"
              className="mj-billing-toolbar-btn"
              onClick={() => {
                onHide?.();
                onOpenPlans();
              }}
            >
              <i className="bi bi-layers" aria-hidden="true" />
              <span>Xem chi tiết các gói dịch vụ</span>
            </button>
          )}
        </div>
        <Button variant="success" className="fw-semibold px-4" onClick={onHide}>
          Đã hiểu
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
