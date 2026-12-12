import { useState } from "react";
import Modal from "react-bootstrap/Modal";
import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Card from "react-bootstrap/Card";
import Alert from "react-bootstrap/Alert";
import { useToast } from "../../../context/ToastContext";
import { IS_API } from "../../../services/dataMode";
import { billingService } from "../../../services/billingService";
import { mockStore } from "../../../services/mockStore";

export default function PlanModal({ show, onHide, plan, onPlanActivated, companyId }) {
  const { showToast } = useToast();
  const [method, setMethod] = useState("qr");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");

  if (!plan) return null;

  const handleConfirm = async () => {
    if (IS_API) {
      setCheckoutLoading(true);
      setCheckoutError("");
      try {
        const idempotencyKey = globalThis.crypto?.randomUUID?.()
          || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
        const checkout = await billingService.createCheckout({
          companyId,
          planId: plan.id,
          idempotencyKey
        });
        if (!checkout.checkoutUrl) throw new Error("Cổng thanh toán chưa trả về liên kết checkout.");
        window.location.assign(checkout.checkoutUrl);
      } catch (error) {
        setCheckoutError(error.message || "Không thể tạo yêu cầu thanh toán.");
        setCheckoutLoading(false);
      }
      return;
    }

    mockStore.activatePlan(plan.id);
    if (onPlanActivated) onPlanActivated(plan.id);
    showToast(`Đã kích hoạt thành công gói ${plan.name}! Hạn mức tin đăng mới đã được cập nhật.`);
    onHide();
  };

  return (
    <Modal show={show} onHide={onHide} centered>
      <Modal.Header closeButton>
        <Modal.Title className="fw-bold fs-5">
          <i className="bi bi-gem text-success me-2"></i>Nâng cấp gói dịch vụ
        </Modal.Title>
      </Modal.Header>
      <Modal.Body className="p-4">
        <div className="p-3 rounded mb-3 bg-surface-2 border text-center">
          <span className="text-muted small">Bạn đang chọn gói:</span>
          <h4 className="fw-bold text-success my-1">{plan.name}</h4>
          <div className="fs-5 fw-bold text-body">{plan.price} {plan.period}</div>
        </div>

        {checkoutError && <Alert variant="danger">{checkoutError}</Alert>}

        {IS_API
          ? <Alert variant="info">
            Thanh toán sandbox bảo mật qua payOS. Gói chỉ được kích hoạt sau khi backend xác thực giao dịch.
          </Alert>
          : <Form.Group className="mb-3">
          <Form.Label className="small fw-semibold">Phương thức thanh toán</Form.Label>
          <div className="d-flex flex-column gap-2">
            <Card
              className={`p-3 border cursor-pointer ${method === "qr" ? "border-success bg-success bg-opacity-10" : ""}`}
              onClick={() => setMethod("qr")}
            >
              <div className="d-flex align-items-center justify-content-between">
                <div className="d-flex align-items-center gap-2">
                  <i className="bi bi-qr-code-scan fs-4 text-success"></i>
                  <div>
                    <strong className="d-block small">Quét mã VietQR Chuyển khoản</strong>
                    <span className="text-muted" style={{ fontSize: "11px" }}>Xác nhận tức thì qua Napas 247</span>
                  </div>
                </div>
                <Form.Check type="radio" checked={method === "qr"} onChange={() => setMethod("qr")} />
              </div>
            </Card>

            <Card
              className={`p-3 border cursor-pointer ${method === "card" ? "border-success bg-success bg-opacity-10" : ""}`}
              onClick={() => setMethod("card")}
            >
              <div className="d-flex align-items-center justify-content-between">
                <div className="d-flex align-items-center gap-2">
                  <i className="bi bi-credit-card-2-front fs-4 text-primary"></i>
                  <div>
                    <strong className="d-block small">Thẻ Quốc Tế (Visa / Mastercard)</strong>
                    <span className="text-muted" style={{ fontSize: "11px" }}>Thanh toán bảo mật cổng OnePay</span>
                  </div>
                </div>
                <Form.Check type="radio" checked={method === "card"} onChange={() => setMethod("card")} />
              </div>
            </Card>

            <Card
              className={`p-3 border cursor-pointer ${method === "invoice" ? "border-success bg-success bg-opacity-10" : ""}`}
              onClick={() => setMethod("invoice")}
            >
              <div className="d-flex align-items-center justify-content-between">
                <div className="d-flex align-items-center gap-2">
                  <i className="bi bi-receipt fs-4 text-warning"></i>
                  <div>
                    <strong className="d-block small">Hợp đồng & Xuất hóa đơn VAT</strong>
                    <span className="text-muted" style={{ fontSize: "11px" }}>Dành cho doanh nghiệp thanh toán sau</span>
                  </div>
                </div>
                <Form.Check type="radio" checked={method === "invoice"} onChange={() => setMethod("invoice")} />
              </div>
            </Card>
          </div>
        </Form.Group>}

        {!IS_API && <div className="small text-muted p-2 rounded bg-surface border">
          <i className="bi bi-shield-check text-success me-1"></i>
          Cam kết hoàn tiền trong 7 ngày nếu không hài lòng với dịch vụ tuyển dụng.
        </div>}
      </Modal.Body>

      <Modal.Footer>
        <Button variant="secondary" onClick={onHide}>Hủy</Button>
        <Button variant="success" className="fw-bold" onClick={handleConfirm} disabled={checkoutLoading}>
          {checkoutLoading ? "Đang tạo checkout..." : IS_API ? "Tiếp tục thanh toán" : "Xác nhận thanh toán"}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
