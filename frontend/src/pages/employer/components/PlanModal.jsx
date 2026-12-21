import { useState } from "react";
import Modal from "react-bootstrap/Modal";
import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Alert from "react-bootstrap/Alert";
import Spinner from "react-bootstrap/Spinner";
import { useToast } from "../../../context/ToastContext";
import {
  billingService,
  formatBillingError,
  formatVnd,
  formatViDate,
  PENDING_PAYOS_STORAGE_KEY
} from "../../../services/billingService";
import "../../../styles/billing.css";

const PAYMENT_OPTIONS = [
  {
    id: "qr",
    icon: "bi-qr-code-scan",
    iconClass: "text-success",
    title: "Quét mã VietQR Chuyển khoản",
    subtitle: "Xác nhận tức thì qua Napas 24/7 · Không mất phí giao dịch",
    detail: "Hệ thống tự động ghi nhận giao dịch VietQR và kích hoạt gói ngay lập tức."
  },
  {
    id: "card",
    icon: "bi-credit-card-2-front",
    iconClass: "text-primary",
    title: "Thẻ Quốc tế (Visa / Mastercard)",
    subtitle: "Thanh toán bảo mật tiêu chuẩn PCI-DSS",
    detail: "Hỗ trợ tự động gia hạn chu kỳ tiếp theo và xuất biên lai điện tử ngay."
  },
  {
    id: "invoice",
    icon: "bi-receipt",
    iconClass: "text-warning",
    title: "Hợp đồng & Xuất hóa đơn VAT",
    subtitle: "Dành cho doanh nghiệp cần hóa đơn đỏ điện tử",
    detail: "Xuất hóa đơn VAT theo thông tin doanh nghiệp đã đăng ký trên MatchaJob."
  }
];

export default function PlanModal({
  show,
  onHide,
  plan,
  billingCycle = "monthly",
  user = null,
  company = null,
  activeJobsCount = 0,
  monthlyApplicationsCount = 0,
  onSubscriptionUpdated,
  onOpenPolicy
}) {
  const { showToast } = useToast();
  const [method, setMethod] = useState("qr");
  const [acceptedPolicy, setAcceptedPolicy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [openedAtMs] = useState(() => Date.now());

  if (!plan) return null;

  const isYearly = billingCycle === "yearly";
  const amountVnd = isYearly ? Number(plan.yearlyPriceVnd || 0) : Number(plan.monthlyPriceVnd || 0);
  const periodLabel = isYearly ? "12 tháng (tiết kiệm 20%)" : "30 ngày";
  const nowIso = new Date(openedAtMs).toISOString();
  const endIso = new Date(openedAtMs + (isYearly ? 365 : 30) * 24 * 60 * 60 * 1000).toISOString();
  const selectedMethodObj = PAYMENT_OPTIONS.find((item) => item.id === method) || PAYMENT_OPTIONS[0];

  const handleClose = () => {
    if (submitting) return;
    setError("");
    setAcceptedPolicy(false);
    onHide?.();
  };

  const handleConfirm = async () => {
    setError("");
    if (!acceptedPolicy) {
      setError("Vui lòng đánh dấu đồng ý với Chính sách Gói dịch vụ, Thanh toán & Hủy gia hạn.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await billingService.upgradePlan({
        planCode: plan.code,
        billingCycle,
        paymentMethod: method,
        acceptedPolicy: true,
        user,
        company,
        activeJobsCount,
        monthlyApplicationsCount
      });

      if (result?.checkoutRedirect && result?.checkoutUrl) {
        try {
          sessionStorage.setItem(
            PENDING_PAYOS_STORAGE_KEY,
            JSON.stringify({
              companyId: result.companyId,
              orderCode: result.orderCode
            })
          );
        } catch {
          // Ignore storage quota errors
        }
        setAcceptedPolicy(false);
        setError("");
        window.location.assign(result.checkoutUrl);
        return;
      }

      onSubscriptionUpdated?.(result);
      showToast(
        `Đã thanh toán và nâng cấp thành công lên gói ${plan.name}! Hạn mức tuyển dụng mới đã được kích hoạt.`
      );
      setAcceptedPolicy(false);
      setError("");
      onHide?.();
    } catch (err) {
      setError(
        formatBillingError(err, "Không thể hoàn tất thanh toán nâng cấp gói. Vui lòng thử lại.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal show={show} onHide={handleClose} centered size="lg" aria-labelledby="upgrade-plan-modal-title">
      <Modal.Header closeButton className="border-bottom px-4 py-3">
        <Modal.Title as="h3" id="upgrade-plan-modal-title" className="fw-bold fs-5 d-flex align-items-center gap-2">
          <i className="bi bi-gem text-success" aria-hidden="true" />
          <span>Thanh toán nâng cấp gói {plan.name}</span>
        </Modal.Title>
      </Modal.Header>

      <Modal.Body className="p-4">
        {error && (
          <Alert variant="danger" dismissible onClose={() => setError("")} className="mb-3 small">
            <i className="bi bi-exclamation-circle me-2" aria-hidden="true" />
            {error}
          </Alert>
        )}

        {/* Order Summary */}
        <div className="mj-order-summary-box p-3 p-sm-4 rounded-3 mb-4 bg-surface-2 border">
          <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
            <div>
              <span className="badge bg-success bg-opacity-10 text-success border border-success-subtle mb-1">
                Nâng cấp tức thì
              </span>
              <h4 className="fw-bold text-success mb-0">Gói {plan.name}</h4>
              <div className="text-muted small">
                Chu kỳ: <strong>{periodLabel}</strong> ({formatViDate(nowIso)} – {formatViDate(endIso)})
              </div>
            </div>
            <div className="text-end">
              <div className="fs-4 fw-bold text-body">{formatVnd(amountVnd)}</div>
              <div className="text-muted" style={{ fontSize: "12px" }}>
                Đã bao gồm VAT
              </div>
            </div>
          </div>

          <hr className="my-2 opacity-25" />

          <div className="d-flex flex-wrap gap-3 small text-muted">
            <span>
              <i className="bi bi-briefcase text-success me-1" aria-hidden="true" />
              {plan.activeJobsQuota >= 999 ? "Không giới hạn tin đăng" : `${plan.activeJobsQuota} tin hoạt động`}
            </span>
            <span>
              <i className="bi bi-people text-success me-1" aria-hidden="true" />
              {plan.monthlyCandidatesQuota >= 9999
                ? "Không giới hạn hồ sơ"
                : `${plan.monthlyCandidatesQuota} hồ sơ/tháng`}
            </span>
            <span>
              <i className="bi bi-person-badge text-success me-1" aria-hidden="true" />
              {plan.memberQuota} thành viên HR
            </span>
          </div>
        </div>

        {/* Payment Method */}
        <Form.Group className="mb-3">
          <Form.Label className="small fw-semibold mb-2">Chọn phương thức thanh toán</Form.Label>
          <div className="d-flex flex-column gap-2" role="radiogroup" aria-label="Phương thức thanh toán">
            {PAYMENT_OPTIONS.map((opt) => {
              const selected = method === opt.id;
              return (
                <div
                  key={opt.id}
                  role="radio"
                  aria-checked={selected}
                  tabIndex={0}
                  className={`mj-pay-option ${selected ? "is-selected" : ""}`}
                  onClick={() => !submitting && setMethod(opt.id)}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !submitting) {
                      e.preventDefault();
                      setMethod(opt.id);
                    }
                  }}
                >
                  <div className="d-flex align-items-center justify-content-between gap-2">
                    <div className="d-flex align-items-center gap-3">
                      <i className={`bi ${opt.icon} fs-4 ${opt.iconClass}`} aria-hidden="true" />
                      <div>
                        <strong className="d-block small">{opt.title}</strong>
                        <span className="text-muted" style={{ fontSize: "12px" }}>
                          {opt.subtitle}
                        </span>
                      </div>
                    </div>
                    <Form.Check
                      type="radio"
                      name="payment-method"
                      checked={selected}
                      readOnly
                      aria-label={opt.title}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Form.Group>

        <div className="mj-billing-status-banner mj-billing-status-banner--info mb-3">
          <i className="bi bi-shield-check" aria-hidden="true" />
          <div className="small">
            <div>{selectedMethodObj.detail}</div>
            <div className="text-muted mt-1">
              Bạn có thể hủy gia hạn tự động bất cứ lúc nào sau khi nâng cấp và vẫn giữ trọn quyền lợi gói{" "}
              <strong>{plan.name}</strong> đến hết ngày <strong>{formatViDate(endIso)}</strong>.
            </div>
          </div>
        </div>

        {/* Mandatory Policy Consent */}
        <div className="p-3 rounded-3 border bg-surface">
          <Form.Check
            id="upgrade-policy-consent"
            type="checkbox"
            disabled={submitting}
            checked={acceptedPolicy}
            onChange={(e) => {
              setAcceptedPolicy(e.target.checked);
              if (e.target.checked && error) setError("");
            }}
            label={
              <span className="small">
                Tôi đã đọc và đồng ý với{" "}
                <button
                  type="button"
                  className="mj-inline-policy-btn"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenPolicy?.("billing");
                  }}
                >
                  Chính sách Gói dịch vụ, Thanh toán & Hủy gia hạn
                </button>{" "}
                của MatchaJob (không hỗ trợ hạ gói trực tiếp giữa chu kỳ; hủy gia hạn vẫn giữ nguyên quyền lợi đến hết hạn).
              </span>
            }
          />
        </div>
      </Modal.Body>

      <Modal.Footer className="border-top px-4 py-3 gap-2">
        <button
          type="button"
          className="mj-billing-toolbar-btn"
          disabled={submitting}
          onClick={handleClose}
        >
          Hủy
        </button>
        <Button
          variant="success"
          className="fw-bold px-4 d-inline-flex align-items-center gap-2"
          disabled={submitting}
          onClick={handleConfirm}
        >
          {submitting ? (
            <>
              <Spinner animation="border" size="sm" />
              <span>Đang xác nhận thanh toán…</span>
            </>
          ) : (
            <>
              <i className="bi bi-lock-fill" aria-hidden="true" />
              <span>Xác nhận thanh toán ({formatVnd(amountVnd)})</span>
            </>
          )}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
