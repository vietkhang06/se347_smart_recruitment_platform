import { useState } from "react";
import Modal from "react-bootstrap/Modal";
import Button from "react-bootstrap/Button";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Table from "react-bootstrap/Table";
import {
  PLAN_CATALOG,
  PLAN_COMPARISON_ROWS,
  SUBSCRIPTION_POLICY_HIGHLIGHTS
} from "../../data/plansAndPolicies";
import { formatVnd } from "../../services/billingService";
import "../../styles/billing.css";

export default function PlanDetailsModal({
  show,
  onHide,
  focusPlanCode = null,
  activePlanCode = null,
  onSelectUpgrade = null,
  onOpenPolicies = null
}) {
  const [cycle, setCycle] = useState("monthly");

  const activeRank = activePlanCode
    ? (PLAN_CATALOG.find((p) => p.code === activePlanCode)?.tierRank ?? 0)
    : -1;

  return (
    <Modal
      show={show}
      onHide={onHide}
      size="xl"
      centered
      scrollable
      aria-labelledby="matchajob-plan-details-title"
    >
      <Modal.Header closeButton className="border-bottom px-4 py-3">
        <Modal.Title id="matchajob-plan-details-title" className="fw-bold fs-5 d-flex align-items-center gap-2">
          <i className="bi bi-layers text-success" aria-hidden="true" />
          <span>Chi tiết các gói dịch vụ Nhà tuyển dụng MatchaJob</span>
        </Modal.Title>
      </Modal.Header>

      <Modal.Body className="p-4">
        <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
          <div>
            <p className="text-muted small mb-0">
              Mọi doanh nghiệp mới đăng ký đều mặc định sử dụng gói <strong>Starter (0đ/tháng)</strong> miễn phí và có thể nâng cấp bất cứ lúc nào.
            </p>
          </div>
          <div className="mj-cycle-switch" role="group" aria-label="Chọn chu kỳ thanh toán">
            <button
              type="button"
              className={`mj-cycle-switch__btn ${cycle === "monthly" ? "is-active" : ""}`}
              onClick={() => setCycle("monthly")}
            >
              Theo tháng
            </button>
            <button
              type="button"
              className={`mj-cycle-switch__btn ${cycle === "yearly" ? "is-active" : ""}`}
              onClick={() => setCycle("yearly")}
            >
              <span>Theo năm</span>
              <span className="mj-cycle-save-pill">-20%</span>
            </button>
          </div>
        </div>

        {/* 3 Plan Cards Overview */}
        <Row className="g-3 mb-4">
          {PLAN_CATALOG.map((plan) => {
            const isFocused = focusPlanCode === plan.code;
            const isCurrent = activePlanCode === plan.code;
            const isLower = activeRank >= 0 && plan.tierRank < activeRank;
            const canUpgrade = typeof onSelectUpgrade === "function" && activeRank >= 0 && plan.tierRank > activeRank;
            const price = cycle === "yearly" ? plan.yearlyPriceVnd : plan.monthlyPriceVnd;
            const unit = cycle === "yearly" ? "/năm" : "/tháng";

            return (
              <Col lg={4} key={plan.code}>
                <div
                  className={`mj-plan-card p-4 h-100 d-flex flex-column ${
                    isFocused || isCurrent ? "mj-plan-card--active" : ""
                  } ${isLower ? "mj-plan-card--lower" : ""}`}
                >
                  <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
                    <h5 className="fw-bold mb-0">{plan.name}</h5>
                    <span
                      className={`badge ${
                        isCurrent
                          ? "bg-success text-white"
                          : plan.code === "growth"
                            ? "bg-success bg-opacity-10 text-success border border-success-subtle"
                            : "bg-secondary bg-opacity-10 text-body border"
                      }`}
                    >
                      {isCurrent ? "Đang sử dụng" : plan.badge}
                    </span>
                  </div>

                  <p className="text-muted small mb-2">{plan.tagline}</p>

                  <div className="fs-4 fw-bold text-success mb-3">
                    {formatVnd(price)}{" "}
                    <span className="fs-6 fw-normal text-muted">{price > 0 ? unit : "/mãi mãi"}</span>
                  </div>

                  <ul className="list-unstyled small d-flex flex-column gap-2 mb-3">
                    {plan.features.map((feat) => (
                      <li key={feat} className="d-flex align-items-start gap-2">
                        <i className="bi bi-check-circle-fill text-success mt-1 flex-shrink-0" aria-hidden="true" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  {canUpgrade && (
                    <div className="mt-auto pt-2">
                      <Button
                        variant="success"
                        size="sm"
                        className="w-100 fw-semibold"
                        onClick={() => {
                          onHide?.();
                          onSelectUpgrade(plan, cycle);
                        }}
                      >
                        Nâng cấp lên {plan.name}
                      </Button>
                    </div>
                  )}
                  {isLower && (
                    <p className="mj-plan-lower-note mt-auto">
                      Không hỗ trợ hạ trực tiếp. Hủy gia hạn gói hiện tại để chuyển về gói này sau khi hết kỳ.
                    </p>
                  )}
                </div>
              </Col>
            );
          })}
        </Row>

        {/* Detailed Comparison Table */}
        <h6 className="fw-bold mb-2">Bảng so sánh quyền lợi chi tiết</h6>
        <div className="table-responsive mb-4 border rounded-3 overflow-hidden">
          <Table hover className="matcha-table align-middle mb-0 small">
            <thead>
              <tr>
                <th style={{ width: "34%" }}>Quyền lợi & Hạn mức</th>
                <th className="text-center" style={{ width: "22%" }}>Starter (0đ)</th>
                <th className="text-center text-success" style={{ width: "22%" }}>Growth</th>
                <th className="text-center" style={{ width: "22%" }}>Scale</th>
              </tr>
            </thead>
            <tbody>
              {PLAN_COMPARISON_ROWS.map((row) => (
                <tr key={row.label}>
                  <td className="fw-medium">{row.label}</td>
                  <td className="text-center text-muted">{row.starter}</td>
                  <td className="text-center fw-semibold text-success">{row.growth}</td>
                  <td className="text-center fw-semibold">{row.scale}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>

        {/* Policy Highlights */}
        <div className="mj-billing-status-banner mj-billing-status-banner--info">
          <i className="bi bi-info-circle-fill" aria-hidden="true" />
          <div>
            <strong className="d-block mb-1">Nguyên tắc hoạt động gói dịch vụ & gia hạn</strong>
            <ul className="mb-0 ps-3 d-flex flex-column gap-1 small">
              {SUBSCRIPTION_POLICY_HIGHLIGHTS.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </div>
        </div>
      </Modal.Body>

      <Modal.Footer className="border-top px-4 py-3 d-flex justify-content-between flex-wrap gap-2">
        <div>
          {typeof onOpenPolicies === "function" && (
            <button
              type="button"
              className="mj-billing-toolbar-btn"
              onClick={() => {
                onHide?.();
                onOpenPolicies("billing");
              }}
            >
              <i className="bi bi-file-earmark-text" aria-hidden="true" />
              <span>Xem Chính sách Thanh toán & Điều khoản web</span>
            </button>
          )}
        </div>
        <Button variant="success" className="fw-semibold px-4" onClick={onHide}>
          Đóng
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
