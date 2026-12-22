import Brand from "../../../components/common/Brand";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Row from "react-bootstrap/Row";
import Col from "react-bootstrap/Col";
import Card from "react-bootstrap/Card";
import Button from "react-bootstrap/Button";
import ProgressBar from "react-bootstrap/ProgressBar";
import Table from "react-bootstrap/Table";
import Modal from "react-bootstrap/Modal";
import Spinner from "react-bootstrap/Spinner";
import Alert from "react-bootstrap/Alert";
import PlanModal from "../components/PlanModal";
import PlanDetailsModal from "../../../components/common/PlanDetailsModal";
import PolicyModal from "../../../components/common/PolicyModal";
import MatchaSelect from "../../../components/common/MatchaSelect";
import { useToast } from "../../../context/ToastContext";
import { useAuth } from "../../../context/AuthContext";
import { IS_API } from "../../../services/dataMode";
import {
  billingService,
  formatBillingError,
  formatVnd,
  formatViDate,
  getPaymentMethodLabel,
  getRemainingDays,
  PAYOS_RETRY_DELAYS_MS,
  PENDING_PAYOS_STORAGE_KEY
} from "../../../services/billingService";
import "../../../styles/billing.css";

const PAYOS_QUERY_KEYS = ["orderCode", "code", "id", "cancel", "status", "tab"];

function readPendingPayosOrder() {
  try {
    const raw = sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writePendingPayosOrder(companyId, orderCode) {
  try {
    sessionStorage.setItem(
      PENDING_PAYOS_STORAGE_KEY,
      JSON.stringify({ companyId, orderCode: String(orderCode) })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function clearPendingPayosOrder(companyId, orderCode) {
  try {
    const current = readPendingPayosOrder();
    if (!current) return;
    if (
      companyId &&
      current.companyId != null &&
      String(current.companyId) !== String(companyId)
    ) {
      return;
    }
    if (
      orderCode &&
      current.orderCode != null &&
      String(current.orderCode) !== String(orderCode)
    ) {
      return;
    }
    sessionStorage.removeItem(PENDING_PAYOS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

const CANCEL_REASON_OPTIONS = [
  { value: "Tạm dừng kế hoạch tuyển dụng", label: "Tạm dừng kế hoạch tuyển dụng" },
  { value: "Đã tuyển đủ nhân sự cần thiết", label: "Đã tuyển đủ nhân sự cần thiết" },
  { value: "Muốn quay về gói Starter miễn phí khi hết hạn", label: "Muốn quay về gói Starter miễn phí khi hết hạn" },
  { value: "Cân đối lại ngân sách tuyển dụng", label: "Cân đối lại ngân sách tuyển dụng" },
  { value: "Lý do khác", label: "Lý do khác" }
];

function exportInvoicesCsv(invoices) {
  const headers = ["Mã hóa đơn", "Ngày giao dịch", "Gói dịch vụ", "Chu kỳ", "Phương thức", "Số tiền (VND)", "Trạng thái"];
  const rows = invoices.map((inv) => [
    inv.invoiceCode,
    formatViDate(inv.issuedAt),
    inv.planName,
    inv.billingCycle === "yearly" ? "Theo năm" : "Theo tháng",
    getPaymentMethodLabel(inv.paymentMethod),
    inv.amountVnd,
    inv.status === "paid" ? "Đã thanh toán" : inv.status
  ]);
  const csv = [headers, ...rows]
    .map((line) => line.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `matchajob-invoices-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function BillingView({
  company = null,
  companyId: companyIdProp = null,
  activeJobsCount = 0,
  monthlyApplicationsCount = 0
}) {
  const { showToast } = useToast();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const activePollRef = useRef({ key: null, timerId: null, runId: 0 });
  const settledOrdersRef = useRef(new Set());
  const handledCancelCompanyRef = useRef(null);

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [paymentNotice, setPaymentNotice] = useState(null);

  const [upgradeTarget, setUpgradeTarget] = useState(null);
  const [detailFocusCode, setDetailFocusCode] = useState(null);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [policyModalTab, setPolicyModalTab] = useState("billing");
  const [showPolicyModal, setShowPolicyModal] = useState(false);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const [receiptInvoice, setReceiptInvoice] = useState(null);

  const userId = user?.id || null;
  const userEmail = user?.email || "";
  const userCompanyId = user?.companyId || null;
  const companyId = companyIdProp || company?.id || userCompanyId || null;
  const companyName = company?.name || "";

  const fetchSubscription = useCallback(async () => {
    const data = await billingService.getSubscription({
      user: userId ? { id: userId, email: userEmail, role: "employer", companyId: userCompanyId } : null,
      company: companyId ? { id: companyId, name: companyName } : null,
      activeJobsCount,
      monthlyApplicationsCount
    });
    return data;
  }, [userId, userEmail, userCompanyId, companyId, companyName, activeJobsCount, monthlyApplicationsCount]);

  const fetchSubscriptionRef = useRef(fetchSubscription);
  const locationRef = useRef(location);

  useEffect(() => {
    fetchSubscriptionRef.current = fetchSubscription;
    locationRef.current = location;
  });

  const loadSubscription = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchSubscription();
      setOverview(data);
    } catch (err) {
      setError(formatBillingError(err, "Không thể tải thông tin gói dịch vụ. Vui lòng thử lại."));
    } finally {
      setLoading(false);
    }
  }, [fetchSubscription]);

  useEffect(() => {
    let active = true;
    fetchSubscription()
      .then((data) => {
        if (active) {
          setOverview(data);
          setError("");
        }
      })
      .catch((err) => {
        if (active) {
          setError(formatBillingError(err, "Không thể tải thông tin gói dịch vụ. Vui lòng thử lại."));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchSubscription]);

  const cleanupPayosUrlParams = useCallback(() => {
    try {
      const currentLoc = locationRef.current;
      const nextSearch = new URLSearchParams(currentLoc.search || "");
      let changed = false;
      PAYOS_QUERY_KEYS.forEach((key) => {
        if (nextSearch.has(key)) {
          nextSearch.delete(key);
          changed = true;
        }
      });
      const rawHash = String(currentLoc.hash || "");
      const nextHash = rawHash.includes("?") ? rawHash.split("?")[0] : rawHash;
      if (nextHash !== rawHash) {
        changed = true;
      }
      if (changed) {
        const searchStr = nextSearch.toString();
        navigate(
          {
            pathname: currentLoc.pathname || "/employer",
            search: searchStr ? `?${searchStr}` : "",
            hash: nextHash || "#billing"
          },
          { replace: true }
        );
      }
    } catch {
      // Ignore navigation errors
    }
  }, [navigate]);

  const stopPayosPolling = useCallback(() => {
    if (activePollRef.current.timerId != null) {
      clearTimeout(activePollRef.current.timerId);
    }
    activePollRef.current = {
      key: null,
      timerId: null,
      runId: activePollRef.current.runId + 1
    };
  }, []);

  useEffect(() => {
    return () => {
      stopPayosPolling();
    };
  }, [companyId, stopPayosPolling]);

  const startPayosReconcile = useCallback(
    (targetCompanyId, orderCode, { isManual = false } = {}) => {
      const normalizedOrderCode = String(orderCode);
      const pollKey = `${targetCompanyId}:${normalizedOrderCode}`;
      stopPayosPolling();

      if (isManual) {
        settledOrdersRef.current.delete(pollKey);
      }

      const currentRunId = activePollRef.current.runId;
      activePollRef.current.key = pollKey;

      let notifiedPendingOnce = false;
      let cleanedUrlOnce = false;

      const safeCleanupUrl = () => {
        if (cleanedUrlOnce) return;
        cleanedUrlOnce = true;
        cleanupPayosUrlParams();
      };

      const executeAttempt = async (attemptIndex) => {
        if (activePollRef.current.runId !== currentRunId) return;
        activePollRef.current.timerId = null;

        const isInitial = attemptIndex === 0;
        const isFinalRetry = attemptIndex === PAYOS_RETRY_DELAYS_MS.length;
        const useReconcile = isInitial || isFinalRetry;

        try {
          const paymentStatus = useReconcile
            ? await billingService.reconcilePayment(targetCompanyId, normalizedOrderCode)
            : await billingService.getPaymentStatus(targetCompanyId, normalizedOrderCode);

          if (activePollRef.current.runId !== currentRunId) return;

          const normalizedStatus = String(paymentStatus?.status || "").trim().toLowerCase();

          if (normalizedStatus === "paid") {
            clearPendingPayosOrder(targetCompanyId, normalizedOrderCode);
            settledOrdersRef.current.add(pollKey);
            activePollRef.current.key = null;
            safeCleanupUrl();

            setPaymentNotice({
              companyId: targetCompanyId,
              tone: "info",
              title: "Đang cập nhật quyền lợi gói dịch vụ…",
              message:
                "Thanh toán đã được xác nhận. Đang tải lại thông tin gói và hạn mức mới từ hệ thống.",
              orderCode: normalizedOrderCode,
              polling: true,
              canRetryCheck: false
            });

            try {
              if (typeof billingService.getSummary === "function") {
                await Promise.allSettled([billingService.getSummary(targetCompanyId)]);
              }
              const freshOverview = await fetchSubscriptionRef.current();
              if (activePollRef.current.runId !== currentRunId) return;

              setOverview(freshOverview);
              setError("");
              setPaymentNotice({
                companyId: targetCompanyId,
                tone: "success",
                title: "Thanh toán đã được xác nhận",
                message: `Gói ${freshOverview?.planName || "dịch vụ mới"} và hạn mức tuyển dụng của bạn đã được kích hoạt.`,
                orderCode: normalizedOrderCode,
                polling: false,
                canRetryCheck: false
              });
              showToast("Thanh toán đã được xác nhận! Gói dịch vụ của bạn đã được kích hoạt.");
            } catch (refreshErr) {
              if (activePollRef.current.runId !== currentRunId) return;
              const refreshMsg = formatBillingError(
                refreshErr,
                "Thanh toán đã được ghi nhận nhưng chưa tải lại được thông tin gói. Vui lòng tải lại trang."
              );
              setPaymentNotice({
                companyId: targetCompanyId,
                tone: "warning",
                title: "Cần tải lại thông tin gói",
                message: refreshMsg,
                orderCode: normalizedOrderCode,
                polling: false,
                canRetryCheck: false
              });
              showToast(refreshMsg, "warning");
            }
            return;
          }

          if (normalizedStatus === "cancelled") {
            clearPendingPayosOrder(targetCompanyId, normalizedOrderCode);
            settledOrdersRef.current.add(pollKey);
            activePollRef.current.key = null;
            safeCleanupUrl();

            const msg =
              "Giao dịch thanh toán đã bị hủy. Gói dịch vụ hiện tại được giữ nguyên và bạn có thể thực hiện giao dịch mới bất kỳ lúc nào.";
            setPaymentNotice({
              companyId: targetCompanyId,
              tone: "warning",
              title: "Giao dịch đã bị hủy",
              message: msg,
              orderCode: normalizedOrderCode,
              polling: false,
              canRetryCheck: false
            });
            showToast(msg, "warning");
            return;
          }

          if (normalizedStatus === "failed" || normalizedStatus === "expired") {
            clearPendingPayosOrder(targetCompanyId, normalizedOrderCode);
            settledOrdersRef.current.add(pollKey);
            activePollRef.current.key = null;
            safeCleanupUrl();

            const msg =
              "Giao dịch thanh toán thất bại hoặc đã hết hạn. Gói dịch vụ hiện tại được giữ nguyên, bạn có thể thử thanh toán lại.";
            setPaymentNotice({
              companyId: targetCompanyId,
              tone: "danger",
              title: "Giao dịch thanh toán thất bại",
              message: msg,
              orderCode: normalizedOrderCode,
              polling: false,
              canRetryCheck: false
            });
            showToast(msg, "warning");
            return;
          }

          // Status is pending (or non-terminal): keep pending order in sessionStorage and never alter current plan
          writePendingPayosOrder(targetCompanyId, normalizedOrderCode);
          safeCleanupUrl();

          if (attemptIndex < PAYOS_RETRY_DELAYS_MS.length) {
            const nextDelay = PAYOS_RETRY_DELAYS_MS[attemptIndex];
            const pendingMsg =
              "Đơn hàng đang chờ xác nhận thanh toán từ PayOS. Gói dịch vụ hiện tại được giữ nguyên trong lúc hệ thống tự động kiểm tra lại.";
            setPaymentNotice({
              companyId: targetCompanyId,
              tone: "info",
              title: "Đang chờ xác nhận thanh toán",
              message: `${pendingMsg} (Lần kiểm tra ${attemptIndex + 1}/${PAYOS_RETRY_DELAYS_MS.length + 1})`,
              orderCode: normalizedOrderCode,
              polling: true,
              canRetryCheck: false
            });
            if (!notifiedPendingOnce) {
              notifiedPendingOnce = true;
              showToast(pendingMsg, "info");
            }
            activePollRef.current.timerId = setTimeout(() => {
              executeAttempt(attemptIndex + 1);
            }, nextDelay);
            return;
          }

          // Retries exhausted while still pending: keep sessionStorage entry so reload can re-check
          settledOrdersRef.current.add(pollKey);
          activePollRef.current.key = null;
          const exhaustedMsg =
            "Giao dịch vẫn đang chờ xác nhận thanh toán. Gói dịch vụ hiện tại được giữ nguyên, bạn có thể tải lại trang sau ít phút để cập nhật.";
          setPaymentNotice({
            companyId: targetCompanyId,
            tone: "warning",
            title: "Vẫn đang chờ xác nhận thanh toán",
            message: exhaustedMsg,
            orderCode: normalizedOrderCode,
            polling: false,
            canRetryCheck: true
          });
          showToast(exhaustedMsg, "warning");
        } catch (err) {
          if (activePollRef.current.runId !== currentRunId) return;

          const status = Number(err?.status ?? err?.response?.status ?? NaN);
          if (status === 404) {
            clearPendingPayosOrder(targetCompanyId, normalizedOrderCode);
          }
          settledOrdersRef.current.add(pollKey);
          activePollRef.current.key = null;
          safeCleanupUrl();

          const msg = formatBillingError(
            err,
            "Không thể đối soát trạng thái thanh toán lúc này. Vui lòng thử tải lại trang."
          );
          const isHardError = status === 403 || status === 404;
          setPaymentNotice({
            companyId: targetCompanyId,
            tone: isHardError ? "danger" : "warning",
            title: "Không thể xác minh trạng thái thanh toán",
            message: msg,
            orderCode: normalizedOrderCode,
            polling: false,
            canRetryCheck: status === 502 || status === 503 || status === 0
          });
          showToast(msg, isHardError ? "danger" : "warning");
        }
      };

      executeAttempt(0);
    },
    [cleanupPayosUrlParams, showToast, stopPayosPolling]
  );

  useEffect(() => {
    if (!IS_API || !companyId) return;

    const searchParams = new URLSearchParams(location.search || "");
    const hashRaw = String(location.hash || "");
    const hashQueryIndex = hashRaw.indexOf("?");
    const hashParams =
      hashQueryIndex >= 0
        ? new URLSearchParams(hashRaw.slice(hashQueryIndex + 1))
        : new URLSearchParams();

    const rawUrlOrderCode = searchParams.get("orderCode") || hashParams.get("orderCode");
    const isValidOrderCode =
      Boolean(rawUrlOrderCode) && /^\d+$/.test(rawUrlOrderCode) && Number(rawUrlOrderCode) > 0;
    const isCancelQuery =
      searchParams.get("cancel") === "true" ||
      hashParams.get("cancel") === "true" ||
      String(searchParams.get("status") || hashParams.get("status") || "").toUpperCase() === "CANCELLED";

    const pendingOrder = readPendingPayosOrder();
    const pendingCode =
      pendingOrder?.companyId != null && String(pendingOrder.companyId) === String(companyId)
        ? String(pendingOrder.orderCode || "")
        : "";

    const orderCode = isValidOrderCode
      ? rawUrlOrderCode
      : /^\d+$/.test(pendingCode) && Number(pendingCode) > 0
        ? pendingCode
        : null;

    if (!orderCode) {
      if (isCancelQuery && handledCancelCompanyRef.current !== String(companyId)) {
        handledCancelCompanyRef.current = String(companyId);
        cleanupPayosUrlParams();
        const msg =
          "Giao dịch thanh toán chưa hoàn tất hoặc đã bị hủy. Gói dịch vụ hiện tại được giữ nguyên.";
        showToast(msg, "warning");
      }
      return;
    }

    const pollKey = `${companyId}:${orderCode}`;
    if (activePollRef.current.key === pollKey || settledOrdersRef.current.has(pollKey)) {
      if (isValidOrderCode || isCancelQuery) {
        cleanupPayosUrlParams();
      }
      return;
    }

    startPayosReconcile(companyId, orderCode);
  }, [
    cleanupPayosUrlParams,
    companyId,
    location.hash,
    location.search,
    showToast,
    startPayosReconcile
  ]);

  const handleOpenPolicy = (tab = "billing") => {
    setPolicyModalTab(tab);
    setShowPolicyModal(true);
  };

  const handleOpenPlanDetails = (planCode = null) => {
    setDetailFocusCode(planCode);
    setShowDetailsModal(true);
  };

  const handleConfirmCancelRenewal = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const updated = await billingService.cancelAutoRenewal({
        reason: cancelReason,
        user,
        company,
        activeJobsCount,
        monthlyApplicationsCount
      });
      setOverview(updated);
      setShowCancelModal(false);
      setCancelReason("");
      showToast(
        `Đã hủy gia hạn tự động. Bạn vẫn giữ trọn quyền lợi gói ${updated.planName} đến hết ngày ${formatViDate(updated.currentPeriodEnd)}.`
      );
    } catch (err) {
      showToast(formatBillingError(err, "Không thể hủy gia hạn lúc này."), "danger");
    } finally {
      setActionBusy(false);
    }
  };

  const handleResumeRenewal = async () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const updated = await billingService.resumeAutoRenewal({
        user,
        company,
        activeJobsCount,
        monthlyApplicationsCount
      });
      setOverview(updated);
      showToast(`Đã bật lại gia hạn tự động cho gói ${updated.planName}.`);
    } catch (err) {
      showToast(formatBillingError(err, "Không thể bật lại gia hạn lúc này."), "danger");
    } finally {
      setActionBusy(false);
    }
  };

  const renderPlanBadge = (planCode, planName) => {
    const code = String(planCode || planName || "starter").toLowerCase();
    if (code.includes("growth")) {
      return (
        <span className="plan-pill plan-pill-growth">
          <i className="bi bi-stars" aria-hidden="true" />
          <span>Growth</span>
        </span>
      );
    }
    if (code.includes("scale") || code.includes("enterprise")) {
      return (
        <span className="plan-pill plan-pill-enterprise">
          <i className="bi bi-gem" aria-hidden="true" />
          <span>Scale</span>
        </span>
      );
    }
    return (
      <span className="plan-pill plan-pill-starter">
        <i className="bi bi-lightning-charge" aria-hidden="true" />
        <span>Starter</span>
      </span>
    );
  };

  if (loading && !overview) {
    return (
      <div className="py-5 text-center text-muted" role="status">
        <Spinner animation="border" variant="success" size="sm" className="me-2" />
        Đang tải thông tin gói dịch vụ & lịch sử thanh toán…
      </div>
    );
  }

  if (error && !overview) {
    return (
      <Alert variant="warning" className="d-flex justify-content-between align-items-center">
        <span>{error}</span>
        <Button size="sm" variant="outline-success" onClick={loadSubscription}>
          Thử lại
        </Button>
      </Alert>
    );
  }

  const activePlan = overview?.plans?.find((p) => p.current) || overview?.plans?.[0];
  const isPaidPlan = (overview?.tierRank ?? 0) > 0;
  const isCancelledAtEnd =
    isPaidPlan && String(overview?.status || "").toLowerCase() === "cancelled_at_period_end";
  const remainingDays = getRemainingDays(overview?.currentPeriodEnd);

  const jobsUsed = overview?.activeJobsUsed ?? activeJobsCount;
  const jobsQuota = overview?.activeJobsQuota ?? 2;
  const jobsUnlimited = jobsQuota >= 999;
  const jobsPercent = jobsUnlimited ? Math.min(100, jobsUsed * 5) : Math.min(100, Math.round((jobsUsed / Math.max(1, jobsQuota)) * 100));

  const appsUsed = overview?.monthlyApplicationsUsed ?? monthlyApplicationsCount;
  const appsQuota = overview?.monthlyCandidatesQuota ?? 30;
  const appsUnlimited = appsQuota >= 9999;
  const appsPercent = appsUnlimited ? Math.min(100, appsUsed * 2) : Math.min(100, Math.round((appsUsed / Math.max(1, appsQuota)) * 100));

  const membersUsed = overview?.teamMembersUsed ?? 1;
  const membersQuota = overview?.memberQuota ?? 1;
  const membersPercent = Math.min(100, Math.round((membersUsed / Math.max(1, membersQuota)) * 100));

  const invoices = overview?.invoices || [];
  const visiblePaymentNotice =
    paymentNotice && String(paymentNotice.companyId) === String(companyId) ? paymentNotice : null;

  return (
    <div className="mj-billing-view">
      {/* Header Toolbar */}
      <div className="d-flex flex-wrap justify-content-between align-items-center mb-4 gap-2">
        <div>
          <h3 className="h5 fw-bold mb-0">Dịch vụ & Gói cước tuyển dụng</h3>
          <p className="text-muted small mb-0">
            Quản lý gói hiện tại, hạn mức tin đăng, trạng thái gia hạn và lịch sử hóa đơn thanh toán
          </p>
        </div>

        <div className="d-flex flex-wrap gap-2">
          <button
            type="button"
            className="mj-billing-toolbar-btn"
            onClick={() => handleOpenPlanDetails(overview?.planCode)}
          >
            <i className="bi bi-layers" aria-hidden="true" />
            <span>So sánh chi tiết gói</span>
          </button>
          <button
            type="button"
            className="mj-billing-toolbar-btn"
            onClick={() => handleOpenPolicy("billing")}
          >
            <i className="bi bi-shield-check" aria-hidden="true" />
            <span>Chính sách & Điều khoản</span>
          </button>
          <button
            type="button"
            className="mj-billing-toolbar-btn"
            disabled={invoices.length === 0}
            title={invoices.length === 0 ? "Chưa có hóa đơn để xuất" : "Xuất lịch sử hóa đơn định dạng CSV"}
            onClick={() => {
              exportInvoicesCsv(invoices);
              showToast("Đã xuất tệp lịch sử hóa đơn (.CSV).");
            }}
          >
            <i className="bi bi-file-earmark-arrow-down" aria-hidden="true" />
            <span>Xuất lịch sử (.CSV)</span>
          </button>
        </div>
      </div>

      {/* PayOS Reconciliation & Payment Status Banner */}
      {visiblePaymentNotice && (
        <div
          className={`mj-billing-status-banner mj-billing-status-banner--${visiblePaymentNotice.tone} mb-4 justify-content-between flex-wrap`}
          role={visiblePaymentNotice.tone === "danger" ? "alert" : "status"}
          data-testid="payos-status-banner"
        >
          <div className="d-flex align-items-start gap-2 flex-grow-1">
            {visiblePaymentNotice.polling ? (
              <Spinner animation="border" size="sm" variant="success" className="mt-1 flex-shrink-0" />
            ) : (
              <i
                className={`bi ${
                  visiblePaymentNotice.tone === "success"
                    ? "bi-check-circle-fill"
                    : visiblePaymentNotice.tone === "danger"
                      ? "bi-exclamation-octagon-fill"
                      : visiblePaymentNotice.tone === "warning"
                        ? "bi-exclamation-triangle-fill"
                        : "bi-info-circle-fill"
                }`}
                aria-hidden="true"
              />
            )}
            <div>
              {visiblePaymentNotice.title && <strong className="d-block">{visiblePaymentNotice.title}</strong>}
              <span>{visiblePaymentNotice.message}</span>
            </div>
          </div>

          <div className="d-flex align-items-center gap-2 flex-shrink-0">
            {visiblePaymentNotice.canRetryCheck && visiblePaymentNotice.orderCode && companyId && (
              <button
                type="button"
                className="mj-billing-toolbar-btn py-1 px-2"
                onClick={() => startPayosReconcile(companyId, visiblePaymentNotice.orderCode, { isManual: true })}
              >
                <i className="bi bi-arrow-clockwise" aria-hidden="true" />
                <span>Kiểm tra lại</span>
              </button>
            )}
            {!visiblePaymentNotice.polling && (
              <button
                type="button"
                className="btn-close"
                aria-label="Đóng thông báo thanh toán"
                onClick={() => setPaymentNotice(null)}
              />
            )}
          </div>
        </div>
      )}

      {/* Current Plan Overview Card */}
      <Card className="matcha-card p-4 border-0 shadow-sm mb-4">
        <Row className="align-items-start g-4">
          <Col lg={5}>
            <div className="d-flex align-items-center gap-2 flex-wrap mb-2">
              <span className="badge bg-success bg-opacity-10 text-success fw-bold px-2 py-1">
                GÓI HIỆN TẠI
              </span>
              {!isPaidPlan && (
                <span className="badge bg-secondary bg-opacity-10 text-body border px-2 py-1">
                  Mặc định miễn phí
                </span>
              )}
              {isPaidPlan && !isCancelledAtEnd && overview?.autoRenew && (
                <span className="badge bg-success text-white px-2 py-1">
                  <i className="bi bi-arrow-repeat me-1" aria-hidden="true" />
                  Đang tự động gia hạn
                </span>
              )}
              {isPaidPlan && !isCancelledAtEnd && !overview?.autoRenew && (
                <span className="badge bg-info bg-opacity-10 text-info-emphasis border border-info px-2 py-1">
                  <i className="bi bi-check-circle me-1" aria-hidden="true" />
                  Đang hoạt động (chưa bật tự gia hạn)
                </span>
              )}
              {isCancelledAtEnd && (
                <span className="badge bg-warning bg-opacity-25 text-warning-emphasis border border-warning px-2 py-1">
                  <i className="bi bi-hourglass-split me-1" aria-hidden="true" />
                  Đã hủy gia hạn · Dùng đến {formatViDate(overview?.currentPeriodEnd)}
                </span>
              )}
            </div>

            <div className="d-flex align-items-baseline gap-2 mb-1">
              <h4 className="h3 fw-bold text-success mb-0" data-testid="current-plan-name">
                {overview?.planName || "Starter"}
              </h4>
              <span className="text-muted small">
                {isPaidPlan
                  ? overview?.billingCycle === "yearly"
                    ? `${formatVnd(activePlan?.yearlyPriceVnd)}/năm`
                    : `${formatVnd(activePlan?.monthlyPriceVnd)}/tháng`
                  : "0đ / tháng"}
              </span>
            </div>

            {!isPaidPlan ? (
              <p className="text-muted small mb-3">
                Mọi doanh nghiệp mới đăng ký bắt đầu với gói <strong>Starter miễn phí</strong> và không tự động trừ phí. Nâng cấp lên Growth hoặc Scale khi cần mở rộng hạn mức.
              </p>
            ) : !isCancelledAtEnd ? (
              <p className="text-muted small mb-3">
                Chu kỳ hiện tại có hiệu lực đến{" "}
                <strong>{formatViDate(overview?.currentPeriodEnd)}</strong>{" "}
                ({remainingDays} ngày còn lại) ·{" "}
                {overview?.autoRenew
                  ? `Tự động gia hạn theo chu kỳ ${overview?.billingCycle === "yearly" ? "hàng năm" : "hàng tháng"}.`
                  : "Chưa bật gia hạn tự động."}
              </p>
            ) : (
              <div className="mj-billing-status-banner mj-billing-status-banner--warning mb-3" role="status">
                <i className="bi bi-exclamation-triangle-fill" aria-hidden="true" />
                <div>
                  <strong>Đã hủy gia hạn tự động.</strong> Bạn vẫn giữ trọn vẹn 100% quyền lợi gói{" "}
                  <strong>{overview?.planName}</strong> đến hết ngày{" "}
                  <strong>{formatViDate(overview?.currentPeriodEnd)}</strong> ({remainingDays} ngày còn lại).
                  Sau ngày này, tài khoản sẽ tự động chuyển về gói <strong>Starter (0đ/tháng)</strong> và không phát sinh chi phí mới.
                </div>
              </div>
            )}

            {/* Renewal Lifecycle Actions */}
            <div className="d-flex flex-wrap gap-2">
              {overview?.canCancelRenewal && (
                <button
                  type="button"
                  className="mj-billing-toolbar-btn mj-billing-toolbar-btn--danger"
                  disabled={actionBusy}
                  onClick={() => setShowCancelModal(true)}
                >
                  <i className="bi bi-x-circle" aria-hidden="true" />
                  <span>Hủy gia hạn tự động</span>
                </button>
              )}

              {overview?.canResumeRenewal && (
                <Button
                  variant="success"
                  size="sm"
                  className="fw-semibold d-inline-flex align-items-center gap-2"
                  disabled={actionBusy}
                  onClick={handleResumeRenewal}
                >
                  {actionBusy ? (
                    <Spinner animation="border" size="sm" />
                  ) : (
                    <i className="bi bi-arrow-clockwise" aria-hidden="true" />
                  )}
                  <span>Bật lại gia hạn tự động</span>
                </Button>
              )}
            </div>
          </Col>

          <Col lg={7}>
            <div className="mj-billing-usage-box d-flex flex-column gap-3 p-3 p-sm-4 rounded-3 bg-surface-2 border">
              <div>
                <div className="d-flex justify-content-between small mb-1">
                  <span>
                    Tin đang hoạt động:{" "}
                    <strong>
                      {jobsUsed} / {jobsUnlimited ? "Không giới hạn" : `${jobsQuota} tin`}
                    </strong>
                  </span>
                  <span className="mj-quota-pct--jobs fw-bold">
                    {jobsUnlimited ? "Không giới hạn" : `${jobsPercent}%`}
                  </span>
                </div>
                <ProgressBar variant="success" className="mj-quota-bar--jobs" now={jobsPercent} style={{ height: "8px" }} />
              </div>

              <div>
                <div className="d-flex justify-content-between small mb-1">
                  <span>
                    Hồ sơ ứng tuyển tháng này:{" "}
                    <strong>
                      {appsUsed} / {appsUnlimited ? "Không giới hạn" : `${appsQuota} hồ sơ`}
                    </strong>
                  </span>
                  <span className="mj-quota-pct--applications fw-bold">
                    {appsUnlimited ? "Không giới hạn" : `${appsPercent}%`}
                  </span>
                </div>
                <ProgressBar variant="primary" className="mj-quota-bar--applications" now={appsPercent} style={{ height: "8px" }} />
              </div>

              <div>
                <div className="d-flex justify-content-between small mb-1">
                  <span>
                    Thành viên HR trong doanh nghiệp:{" "}
                    <strong>
                      {membersUsed} / {membersQuota} thành viên
                    </strong>
                  </span>
                  <span className="mj-quota-pct--members fw-bold">{membersPercent}%</span>
                </div>
                <ProgressBar variant="info" className="mj-quota-bar--members" now={membersPercent} style={{ height: "8px" }} />
              </div>
            </div>
          </Col>
        </Row>
      </Card>

      {/* Pricing Section Header + Cycle Switch */}
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h3 className="h5 fw-bold mb-0">Các gói dịch vụ tiêu chuẩn</h3>
          <p className="text-muted small mb-0">
            Chỉ hỗ trợ nâng cấp lên gói cao hơn. Để quay lại gói thấp hơn, hãy hủy gia hạn và chờ hết chu kỳ hiện tại.
          </p>
        </div>

        <div className="mj-cycle-switch" role="group" aria-label="Chu kỳ thanh toán">
          <button
            type="button"
            className={`mj-cycle-switch__btn ${billingCycle === "monthly" ? "is-active" : ""}`}
            onClick={() => setBillingCycle("monthly")}
          >
            Theo tháng
          </button>
          <button
            type="button"
            className={`mj-cycle-switch__btn ${billingCycle === "yearly" ? "is-active" : ""}`}
            onClick={() => setBillingCycle("yearly")}
          >
            <span>Theo năm</span>
            <span className="mj-cycle-save-pill">Tiết kiệm 20%</span>
          </button>
        </div>
      </div>

      {/* Pricing Cards Grid */}
      <Row className="g-4 mb-4">
        {(overview?.plans || []).map((plan) => {
          const priceVnd = billingCycle === "yearly" ? plan.yearlyPriceVnd : plan.monthlyPriceVnd;
          const periodUnit = priceVnd === 0 ? "/tháng" : billingCycle === "yearly" ? "/năm" : "/tháng";

          return (
            <Col md={4} key={plan.code}>
              <Card
                data-testid={`plan-card-${plan.code}`}
                className={`mj-plan-card p-4 h-100 text-center position-relative d-flex flex-column ${
                  plan.current ? "mj-plan-card--active" : ""
                } ${plan.lowerTier ? "mj-plan-card--lower" : ""}`}
              >
                {plan.current && (
                  <span className="badge bg-success position-absolute top-0 start-50 translate-middle px-3 py-1">
                    {isCancelledAtEnd ? "Đang dùng đến hết kỳ" : "Đang sử dụng"}
                  </span>
                )}

                <h4 className="h4 fw-bold mt-2 mb-1">{plan.name}</h4>
                <p className="text-muted small mb-2">{plan.tagline}</p>

                <div className="fs-3 fw-bold text-success my-2">
                  {formatVnd(priceVnd)} <small className="fs-6 fw-normal text-muted">{periodUnit}</small>
                </div>

                <ul className="list-unstyled my-3 text-muted small d-flex flex-column gap-2 text-start">
                  {(plan.features || []).map((feat) => (
                    <li key={feat} className="d-flex align-items-start gap-2">
                      <i className="bi bi-check2 text-success fw-bold mt-1 flex-shrink-0" aria-hidden="true" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto pt-2 d-flex flex-column gap-2">
                  <div className="text-center">
                    <button
                      type="button"
                      className="mj-plan-detail-trigger"
                      onClick={() => handleOpenPlanDetails(plan.code)}
                    >
                      <i className="bi bi-info-circle" aria-hidden="true" />
                      <span>Xem chi tiết gói</span>
                    </button>
                  </div>

                  {plan.current ? (
                    <Button variant="outline-secondary" className="w-100 fw-semibold" disabled>
                      {isCancelledAtEnd
                        ? `Đang dùng đến ${formatViDate(overview?.currentPeriodEnd)}`
                        : "Gói đang hoạt động"}
                    </Button>
                  ) : plan.canUpgrade ? (
                    <Button
                      variant="success"
                      className="w-100 fw-bold"
                      onClick={() => setUpgradeTarget(plan)}
                    >
                      Nâng cấp lên {plan.name}
                    </Button>
                  ) : (
                    <>
                      <Button variant="outline-secondary" className="w-100 fw-semibold" disabled>
                        Không hỗ trợ hạ gói
                      </Button>
                      <p className="mj-plan-lower-note">
                        Để quay về {plan.name}, hãy chọn <strong>Hủy gia hạn tự động</strong> ở gói hiện tại và chờ hết chu kỳ.
                      </p>
                    </>
                  )}
                </div>
              </Card>
            </Col>
          );
        })}
      </Row>

      {/* Real Invoices Table */}
      <Card className="matcha-card p-4 border-0 shadow-sm">
        <div className="d-flex flex-wrap justify-content-between align-items-center mb-3 gap-2">
          <div>
            <h3 className="h5 fw-bold mb-0">Lịch sử hóa đơn thanh toán</h3>
            <p className="text-muted small mb-0">
              Lưu trữ minh bạch các giao dịch nâng cấp gói thực tế của doanh nghiệp
            </p>
          </div>
          <span className="badge bg-secondary bg-opacity-10 text-body border px-3 py-2 small">
            <i className="bi bi-clock-history me-1 text-muted" aria-hidden="true" />
            {invoices.length} hóa đơn
          </span>
        </div>

        {invoices.length === 0 ? (
          <div className="text-center py-4 px-3 rounded-3 bg-surface-2 border" data-testid="empty-invoices-state">
            <i className="bi bi-receipt fs-2 text-muted d-block mb-2" aria-hidden="true" />
            <div className="fw-semibold mb-1">Chưa có giao dịch thanh toán nào</div>
            <p className="text-muted small mb-0">
              Doanh nghiệp của bạn hiện đang sử dụng gói <strong>Starter miễn phí (0đ/tháng)</strong>. Mọi giao dịch nâng cấp gói sẽ xuất hiện đầy đủ tại đây.
            </p>
          </div>
        ) : (
          <div className="table-responsive">
            <Table hover className="matcha-table align-middle mb-0">
              <thead>
                <tr>
                  <th className="text-start" style={{ minWidth: "160px" }}>Mã hóa đơn</th>
                  <th className="text-start" style={{ minWidth: "130px" }}>Ngày giao dịch</th>
                  <th className="text-center" style={{ minWidth: "110px" }}>Gói dịch vụ</th>
                  <th className="text-start" style={{ minWidth: "150px" }}>Phương thức</th>
                  <th className="text-end" style={{ minWidth: "120px" }}>Số tiền</th>
                  <th className="text-center" style={{ minWidth: "120px" }}>Trạng thái</th>
                  <th className="text-center" style={{ minWidth: "125px" }}>Biên lai</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id || inv.invoiceCode}>
                    <td className="text-start">
                      <button
                        type="button"
                        className="btn p-0 border-0 bg-transparent text-start"
                        title="Nhấp để sao chép mã hóa đơn"
                        onClick={() => {
                          navigator.clipboard?.writeText?.(inv.invoiceCode);
                          showToast(`Đã sao chép mã hóa đơn: ${inv.invoiceCode}`);
                        }}
                      >
                        <span className="invoice-code-badge">
                          <i className="bi bi-receipt text-success" aria-hidden="true" />
                          <span>{inv.invoiceCode}</span>
                        </span>
                      </button>
                    </td>
                    <td className="text-start small text-body">{formatViDate(inv.issuedAt)}</td>
                    <td className="text-center">{renderPlanBadge(inv.planCode, inv.planName)}</td>
                    <td className="text-start small text-muted">{getPaymentMethodLabel(inv.paymentMethod)}</td>
                    <td className="text-end font-monospace fw-semibold" style={{ fontSize: "13.5px" }}>
                      {formatVnd(inv.amountVnd)}
                    </td>
                    <td className="text-center">
                      {(() => {
                        const invStatus = String(inv.status || "paid").toLowerCase();
                        if (invStatus === "paid") {
                          return (
                            <span className="status-badge status-badge-success">
                              <i className="bi bi-check2-circle" style={{ fontSize: "11px" }} aria-hidden="true" />
                              Đã thanh toán
                            </span>
                          );
                        }
                        if (invStatus === "pending") {
                          return (
                            <span className="status-badge status-badge-warning">
                              <i className="bi bi-hourglass-split" style={{ fontSize: "11px" }} aria-hidden="true" />
                              Chờ thanh toán
                            </span>
                          );
                        }
                        return (
                          <span className="status-badge status-badge-secondary">
                            <i className="bi bi-x-circle" style={{ fontSize: "11px" }} aria-hidden="true" />
                            {invStatus === "cancelled" ? "Đã hủy" : "Thất bại"}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        className="mj-billing-toolbar-btn py-1 px-3"
                        onClick={() => setReceiptInvoice(inv)}
                      >
                        <i className="bi bi-file-earmark-text text-success" aria-hidden="true" />
                        <span>Xem biên lai</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      {/* Upgrade Checkout Modal */}
      <PlanModal
        show={upgradeTarget !== null}
        onHide={() => setUpgradeTarget(null)}
        plan={upgradeTarget}
        billingCycle={billingCycle}
        user={user}
        company={company}
        activeJobsCount={jobsUsed}
        monthlyApplicationsCount={appsUsed}
        onSubscriptionUpdated={(updated) => setOverview(updated)}
        onOpenPolicy={handleOpenPolicy}
      />

      {/* Cancel Auto-Renewal Modal */}
      <Modal
        show={showCancelModal}
        onHide={() => !actionBusy && setShowCancelModal(false)}
        centered
        aria-labelledby="cancel-renewal-modal-title"
      >
        <Modal.Header closeButton className="border-bottom px-4 py-3">
          <Modal.Title as="h3" id="cancel-renewal-modal-title" className="fw-bold fs-5 d-flex align-items-center gap-2">
            <i className="bi bi-calendar-x text-warning" aria-hidden="true" />
            <span>Xác nhận hủy gia hạn tự động</span>
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="p-4">
          <div className="mj-billing-status-banner mj-billing-status-banner--warning mb-3">
            <i className="bi bi-info-circle-fill" aria-hidden="true" />
            <div>
              <strong>Gói {overview?.planName} của bạn KHÔNG bị cắt ngay lập tức.</strong>
              <ul className="mb-0 ps-3 mt-1 d-flex flex-column gap-1">
                <li>
                  Toàn bộ quyền lợi gói <strong>{overview?.planName}</strong> vẫn được giữ nguyên đến hết ngày{" "}
                  <strong>{formatViDate(overview?.currentPeriodEnd)}</strong>.
                </li>
                <li>Hệ thống sẽ không trừ phí ở chu kỳ tiếp theo.</li>
                <li>
                  Khi hết hạn, tài khoản tự động chuyển về gói <strong>Starter (0đ/tháng)</strong>.
                </li>
              </ul>
            </div>
          </div>

          <MatchaSelect
            id="cancel-renewal-reason"
            label="Lý do hủy gia hạn (không bắt buộc)"
            icon="bi-chat-left-text"
            placeholder="Chọn lý do để MatchaJob cải thiện dịch vụ"
            options={CANCEL_REASON_OPTIONS}
            value={cancelReason}
            disabled={actionBusy}
            onChange={(val) => setCancelReason(val)}
          />
        </Modal.Body>
        <Modal.Footer className="border-top px-4 py-3 gap-2">
          <Button
            variant="success"
            disabled={actionBusy}
            onClick={() => setShowCancelModal(false)}
          >
            Giữ nguyên gia hạn
          </Button>
          <Button
            variant="outline-danger"
            className="fw-semibold"
            disabled={actionBusy}
            onClick={handleConfirmCancelRenewal}
          >
            {actionBusy ? "Đang xử lý…" : "Xác nhận hủy gia hạn"}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Printable Invoice Receipt Modal */}
      <Modal
        show={receiptInvoice !== null}
        onHide={() => setReceiptInvoice(null)}
        centered
        aria-labelledby="receipt-modal-title"
      >
        <Modal.Header closeButton className="border-bottom px-4 py-3">
          <Modal.Title as="h3" id="receipt-modal-title" className="fw-bold fs-5 d-flex align-items-center gap-2">
            <i className="bi bi-receipt text-success" aria-hidden="true" />
            <span>Biên lai thanh toán {receiptInvoice?.invoiceCode}</span>
          </Modal.Title>
        </Modal.Header>
        {receiptInvoice && (
          <Modal.Body className="p-4 small">
            <div className="d-flex justify-content-between align-items-center mb-3 pb-3 border-bottom">
              <div>
                <Brand size={30} />
                <div className="text-muted">Biên lai điện tử dịch vụ tuyển dụng</div>
              </div>
              {(() => {
                const invStatus = String(receiptInvoice.status || "paid").toLowerCase();
                if (invStatus === "paid") {
                  return <span className="status-badge status-badge-success">Đã thanh toán</span>;
                }
                if (invStatus === "pending") {
                  return <span className="status-badge status-badge-warning">Chờ thanh toán</span>;
                }
                return (
                  <span className="status-badge status-badge-secondary">
                    {invStatus === "cancelled" ? "Đã hủy" : "Thất bại"}
                  </span>
                );
              })()}
            </div>

            <div className="d-flex flex-column gap-2 mb-3">
              <div className="d-flex justify-content-between">
                <span className="text-muted">Doanh nghiệp:</span>
                <strong>{company?.name || overview?.companyName || "Doanh nghiệp MatchaJob"}</strong>
              </div>
              <div className="d-flex justify-content-between">
                <span className="text-muted">Mã hóa đơn:</span>
                <strong className="font-monospace">{receiptInvoice.invoiceCode}</strong>
              </div>
              <div className="d-flex justify-content-between">
                <span className="text-muted">Ngày phát hành:</span>
                <strong>{formatViDate(receiptInvoice.issuedAt)}</strong>
              </div>
              <div className="d-flex justify-content-between">
                <span className="text-muted">Gói dịch vụ:</span>
                <strong>
                  {receiptInvoice.planName} ({receiptInvoice.billingCycle === "yearly" ? "Theo năm" : "Theo tháng"})
                </strong>
              </div>
              <div className="d-flex justify-content-between">
                <span className="text-muted">Hiệu lực chu kỳ:</span>
                <strong>
                  {formatViDate(receiptInvoice.periodStart)} – {formatViDate(receiptInvoice.periodEnd)}
                </strong>
              </div>
              <div className="d-flex justify-content-between">
                <span className="text-muted">Phương thức thanh toán:</span>
                <strong>{getPaymentMethodLabel(receiptInvoice.paymentMethod)}</strong>
              </div>
            </div>

            <div className="p-3 rounded-3 bg-surface-2 border d-flex justify-content-between align-items-center">
              <span className="fw-semibold">Tổng thanh toán (đã gồm VAT)</span>
              <span className="fs-5 fw-bold text-success font-monospace">
                {formatVnd(receiptInvoice.amountVnd)}
              </span>
            </div>
          </Modal.Body>
        )}
        <Modal.Footer className="border-top px-4 py-3 gap-2">
          <button
            type="button"
            className="mj-billing-toolbar-btn"
            onClick={() => window.print?.()}
          >
            <i className="bi bi-printer" aria-hidden="true" />
            <span>In / Lưu PDF</span>
          </button>
          <Button variant="success" onClick={() => setReceiptInvoice(null)}>
            Đóng
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Plan Details & Policy Modals */}
      <PlanDetailsModal
        show={showDetailsModal}
        onHide={() => setShowDetailsModal(false)}
        focusPlanCode={detailFocusCode}
        activePlanCode={overview?.planCode}
        onSelectUpgrade={(plan, chosenCycle) => {
          setBillingCycle(chosenCycle || "monthly");
          setUpgradeTarget(plan);
        }}
        onOpenPolicies={handleOpenPolicy}
      />

      <PolicyModal
        show={showPolicyModal}
        onHide={() => setShowPolicyModal(false)}
        initialTab={policyModalTab}
        onOpenPlans={() => handleOpenPlanDetails(overview?.planCode)}
      />
    </div>
  );
}
