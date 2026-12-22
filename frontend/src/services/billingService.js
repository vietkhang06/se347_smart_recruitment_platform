import { httpClient } from "./httpClient";
import { IS_API } from "./dataMode";
import { PLAN_CATALOG } from "../data/plansAndPolicies";

export const BILLING_CHANGED_EVENT = "matchajob:billing-changed";
export const PENDING_PAYOS_STORAGE_KEY = "matchajob_pending_payos_order";
export const PAYOS_RETRY_DELAYS_MS = [3000, 6000, 12000, 12000];

const MOCK_BILLING_STORAGE_KEY = "matchajob_billing_state_v2";
const CACHED_PLAN_KEY = "matchajob_cached_plan_summary_v1";

const LOCALIZED_BILLING_ERROR_CODES = new Set([
  "POLICY_ACCEPTANCE_REQUIRED",
  "DOWNGRADE_NOT_ALLOWED",
  "FREE_PLAN_NO_RENEWAL",
  "COMPANY_REQUIRED",
  "INVALID_PLAN_CODE",
  "ALREADY_ON_PLAN",
  "CHECKOUT_URL_MISSING"
]);

const VIETNAMESE_CHAR_RE = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

export function formatBillingError(
  err,
  fallbackMessage = "Không thể xử lý yêu cầu thanh toán lúc này. Vui lòng thử lại."
) {
  const status = Number(err?.status ?? err?.response?.status ?? NaN);
  const code = String(err?.code || err?.data?.code || "").trim().toUpperCase();
  const rawMessage = String(err?.message || err?.data?.detail || err?.data?.message || "").trim();

  if (LOCALIZED_BILLING_ERROR_CODES.has(code) && rawMessage && VIETNAMESE_CHAR_RE.test(rawMessage)) {
    return rawMessage;
  }

  switch (status) {
    case 400: {
      if (/downgrade/i.test(rawMessage)) {
        return "Hệ thống không hỗ trợ hạ trực tiếp xuống gói thấp hơn. Bạn có thể hủy gia hạn tự động để tiếp tục dùng đến hết chu kỳ hiện tại.";
      }
      if (/signature|checksum|hmac|amount|mismatch/i.test(rawMessage)) {
        return "Thông tin xác thực hoặc số tiền thanh toán không khớp. Gói dịch vụ hiện tại được giữ nguyên, vui lòng kiểm tra lại.";
      }
      if (/free|starter|unavailable|plan/i.test(rawMessage)) {
        return "Gói dịch vụ không khả dụng hoặc không áp dụng thanh toán nâng cấp. Vui lòng chọn gói hợp lệ.";
      }
      return "Yêu cầu thanh toán không hợp lệ (gói dịch vụ không khả dụng, không hỗ trợ hạ gói hoặc thông tin giao dịch chưa khớp).";
    }
    case 403:
      return "Bạn không có quyền truy cập hoặc thực hiện thanh toán cho doanh nghiệp này.";
    case 404:
      return "Không tìm thấy giao dịch thanh toán tương ứng với doanh nghiệp của bạn.";
    case 409: {
      if (/already on|same plan/i.test(rawMessage)) {
        return "Doanh nghiệp của bạn đang sử dụng gói dịch vụ này.";
      }
      if (/quota|active job/i.test(rawMessage)) {
        return "Doanh nghiệp đã đạt hạn mức tin tuyển dụng đang hoạt động của gói hiện tại. Vui lòng nâng cấp gói hoặc đóng bớt tin.";
      }
      if (/idempotency|non-pending|different plan/i.test(rawMessage)) {
        return "Mã giao dịch đã được dùng cho gói khác hoặc đơn hàng không còn ở trạng thái chờ thanh toán. Vui lòng tạo giao dịch mới.";
      }
      return "Yêu cầu thanh toán bị xung đột (trùng mã giao dịch, doanh nghiệp đã ở gói hiện tại hoặc đã chạm hạn mức tin đăng). Vui lòng tải lại và thử lại.";
    }
    case 502:
      return "Cổng thanh toán PayOS tạm thời phản hồi lỗi hoặc chữ ký xác thực không hợp lệ. Quyền lợi hiện tại được giữ nguyên, vui lòng thử lại sau.";
    case 503:
      return "Cổng thanh toán PayOS hiện đang tạm ngưng hoặc chưa được kích hoạt. Vui lòng thử lại sau hoặc liên hệ hỗ trợ MatchaJob.";
    case 0:
      return "Không thể kết nối đến máy chủ thanh toán. Vui lòng kiểm tra kết nối mạng và thử lại.";
    default:
      if (rawMessage && VIETNAMESE_CHAR_RE.test(rawMessage)) {
        return rawMessage;
      }
      return fallbackMessage;
  }
}

const PAYMENT_METHOD_LABELS = {
  qr: "VietQR Chuyển khoản 24/7",
  payos: "Cổng thanh toán PayOS (VietQR)",
  card: "Thẻ Quốc tế (Visa / Mastercard)",
  invoice: "Hợp đồng & Hóa đơn VAT"
};

export function formatVnd(amount) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num) || num <= 0) return "0đ";
  return `${new Intl.NumberFormat("vi-VN").format(Math.round(num))}đ`;
}

export function formatViDate(isoString) {
  if (!isoString) return "—";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

export function getPaymentMethodLabel(method) {
  return PAYMENT_METHOD_LABELS[String(method || "qr").toLowerCase()] || "Chuyển khoản VietQR";
}

export function getRemainingDays(isoEnd) {
  if (!isoEnd) return 0;
  const end = new Date(isoEnd).getTime();
  if (Number.isNaN(end)) return 0;
  return Math.max(0, Math.ceil((end - Date.now()) / (24 * 60 * 60 * 1000)));
}

function getPlanMeta(code) {
  const key = String(code || "starter").toLowerCase();
  return PLAN_CATALOG.find((p) => p.code === key) || PLAN_CATALOG[0];
}

function buildPlanListForActive(activeCode) {
  const activeMeta = getPlanMeta(activeCode);
  return PLAN_CATALOG.map((plan) => ({
    ...plan,
    current: plan.code === activeMeta.code,
    canUpgrade: plan.tierRank > activeMeta.tierRank,
    lowerTier: plan.tierRank < activeMeta.tierRank
  }));
}

function readCachedPlanMap() {
  try {
    const raw = localStorage.getItem(CACHED_PLAN_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeCachedPlan(scopeKey, summary) {
  if (!scopeKey) return;
  try {
    const map = readCachedPlanMap();
    map[scopeKey] = {
      planCode: summary.planCode || "starter",
      planName: summary.planName || "Starter",
      status: summary.status || "active",
      autoRenew: Boolean(summary.autoRenew),
      currentPeriodEnd: summary.currentPeriodEnd || null,
      updatedAt: Date.now()
    };
    localStorage.setItem(CACHED_PLAN_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
  window.dispatchEvent(new Event(BILLING_CHANGED_EVENT));
}

function resolveScopeKey(userOrCompanyId) {
  if (!userOrCompanyId) return "default";
  if (typeof userOrCompanyId === "string") return userOrCompanyId;
  return String(userOrCompanyId.companyId || userOrCompanyId.id || userOrCompanyId.email || "default");
}

function readMockBillingStore() {
  try {
    const raw = localStorage.getItem(MOCK_BILLING_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeMockBillingStore(store) {
  try {
    localStorage.setItem(MOCK_BILLING_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore
  }
}

function getDefaultMockRecord() {
  return {
    planCode: "starter",
    status: "active",
    autoRenew: false,
    billingCycle: "monthly",
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelledAt: null,
    cancelReason: null,
    invoices: []
  };
}

function reconcileMockRecord(record) {
  const current = { ...getDefaultMockRecord(), ...(record || {}) };
  const meta = getPlanMeta(current.planCode);
  if (
    meta.tierRank > 0 &&
    current.currentPeriodEnd &&
    new Date(current.currentPeriodEnd).getTime() < Date.now() &&
    (!current.autoRenew || current.status === "cancelled_at_period_end")
  ) {
    return {
      ...current,
      planCode: "starter",
      status: "active",
      autoRenew: false,
      billingCycle: "monthly",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      cancelledAt: null,
      cancelReason: null
    };
  }
  return current;
}

function toOverviewFromMock(scopeKey, record, usage = {}) {
  const reconciled = reconcileMockRecord(record);
  const activeMeta = getPlanMeta(reconciled.planCode);
  const isPaid = activeMeta.tierRank > 0;

  return {
    companyId: scopeKey,
    companyName: usage.companyName || "",
    planCode: activeMeta.code,
    planName: activeMeta.name,
    tierRank: activeMeta.tierRank,
    status: isPaid ? reconciled.status : "active",
    autoRenew: isPaid ? Boolean(reconciled.autoRenew) : false,
    billingCycle: isPaid ? reconciled.billingCycle || "monthly" : "monthly",
    currentPeriodStart: isPaid ? reconciled.currentPeriodStart : null,
    currentPeriodEnd: isPaid ? reconciled.currentPeriodEnd : null,
    cancelledAt: isPaid ? reconciled.cancelledAt : null,
    cancelReason: isPaid ? reconciled.cancelReason : null,
    canCancelRenewal: isPaid && Boolean(reconciled.autoRenew) && reconciled.status === "active",
    canResumeRenewal: isPaid && !reconciled.autoRenew && reconciled.status === "cancelled_at_period_end",
    activeJobsUsed: Number(usage.activeJobsCount || 0),
    activeJobsQuota: activeMeta.activeJobsQuota,
    monthlyApplicationsUsed: Number(usage.monthlyApplicationsCount || 0),
    monthlyCandidatesQuota: activeMeta.monthlyCandidatesQuota,
    teamMembersUsed: Math.max(1, Number(usage.teamMembersUsed || 1)),
    memberQuota: activeMeta.memberQuota,
    plans: buildPlanListForActive(activeMeta.code),
    invoices: Array.isArray(reconciled.invoices) ? reconciled.invoices : []
  };
}

function normalizeApiOverview(data) {
  const planCode = String(data?.planCode || data?.plan_code || "starter").toLowerCase();
  const activeMeta = getPlanMeta(planCode);
  const rawPlans = Array.isArray(data?.plans) && data.plans.length > 0
    ? data.plans.map((p) => {
        const meta = getPlanMeta(p.code);
        return {
          ...meta,
          ...p,
          code: String(p.code || meta.code).toLowerCase(),
          name: p.name || meta.name,
          tierRank: typeof p.tierRank === "number" ? p.tierRank : meta.tierRank,
          monthlyPriceVnd: Number(p.monthlyPriceVnd ?? meta.monthlyPriceVnd),
          yearlyPriceVnd: Number(p.yearlyPriceVnd ?? meta.yearlyPriceVnd),
          activeJobsQuota: Number(p.activeJobsQuota ?? meta.activeJobsQuota),
          monthlyCandidatesQuota: Number(p.monthlyCandidatesQuota ?? meta.monthlyCandidatesQuota),
          memberQuota: Number(p.memberQuota ?? meta.memberQuota),
          features: Array.isArray(p.features) && p.features.length ? p.features : meta.features,
          current: Boolean(p.current),
          canUpgrade: Boolean(p.canUpgrade),
          lowerTier: Boolean(p.lowerTier)
        };
      })
    : buildPlanListForActive(activeMeta.code);

  const rawInvoices = Array.isArray(data?.invoices) ? data.invoices : [];
  const invoices = rawInvoices.map((inv) => ({
    id: inv.id || inv.invoiceCode,
    invoiceCode: inv.invoiceCode || inv.invoice_code || "",
    planCode: String(inv.planCode || inv.plan_code || "growth").toLowerCase(),
    planName: inv.planName || inv.plan_name || getPlanMeta(inv.planCode).name,
    billingCycle: inv.billingCycle || inv.billing_cycle || "monthly",
    amountVnd: Number(inv.amountVnd ?? inv.amount_vnd ?? 0),
    paymentMethod: inv.paymentMethod || inv.payment_method || "qr",
    status: inv.status || "paid",
    periodStart: inv.periodStart || inv.period_start || null,
    periodEnd: inv.periodEnd || inv.period_end || null,
    issuedAt: inv.issuedAt || inv.issued_at || null
  }));

  return {
    companyId: data?.companyId || data?.company_id || null,
    companyName: data?.companyName || data?.company_name || "",
    planCode: activeMeta.code,
    planName: data?.planName || activeMeta.name,
    tierRank: typeof data?.tierRank === "number" ? data.tierRank : activeMeta.tierRank,
    status: String(data?.status || "active").toLowerCase(),
    autoRenew: Boolean(data?.autoRenew ?? data?.auto_renew),
    billingCycle: data?.billingCycle || data?.billing_cycle || "monthly",
    currentPeriodStart: data?.currentPeriodStart || data?.current_period_start || null,
    currentPeriodEnd: data?.currentPeriodEnd || data?.current_period_end || null,
    cancelledAt: data?.cancelledAt || data?.cancelled_at || null,
    cancelReason: data?.cancelReason || data?.cancel_reason || null,
    canCancelRenewal: Boolean(data?.canCancelRenewal ?? data?.can_cancel_renewal),
    canResumeRenewal: Boolean(data?.canResumeRenewal ?? data?.can_resume_renewal),
    activeJobsUsed: Number(data?.activeJobsUsed ?? 0),
    activeJobsQuota: Number(data?.activeJobsQuota ?? activeMeta.activeJobsQuota),
    monthlyApplicationsUsed: Number(data?.monthlyApplicationsUsed ?? 0),
    monthlyCandidatesQuota: Number(data?.monthlyCandidatesQuota ?? activeMeta.monthlyCandidatesQuota),
    teamMembersUsed: Math.max(1, Number(data?.teamMembersUsed ?? 1)),
    memberQuota: Number(data?.memberQuota ?? activeMeta.memberQuota),
    plans: rawPlans,
    invoices
  };
}

function makeMockError(message, status = 400, code = "BILLING_ERROR") {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export const billingService = {
  getCachedPlanSummary(user) {
    if (!user || user.role !== "employer") return null;
    const scopeKey = resolveScopeKey(user);
    const cached = readCachedPlanMap()[scopeKey];
    if (cached?.planName) return cached;
    if (!IS_API) {
      const store = readMockBillingStore();
      const rec = reconcileMockRecord(store[scopeKey]);
      const meta = getPlanMeta(rec.planCode);
      return {
        planCode: meta.code,
        planName: meta.name,
        status: rec.status,
        autoRenew: Boolean(rec.autoRenew),
        currentPeriodEnd: rec.currentPeriodEnd
      };
    }
    return {
      planCode: "starter",
      planName: "Starter",
      status: "active",
      autoRenew: false,
      currentPeriodEnd: null
    };
  },

  async getPublicPlans() {
    if (IS_API) {
      try {
        const list = await httpClient.get("/v1/billing/plans", { auth: false });
        if (Array.isArray(list) && list.length > 0) {
          return list.map((p) => ({ ...getPlanMeta(p.code), ...p }));
        }
      } catch {
        // Fallback cleanly to local static catalog if offline
      }
    }
    return PLAN_CATALOG;
  },

  async getSubscription({ user, company, activeJobsCount = 0, monthlyApplicationsCount = 0 } = {}) {
    const scopeKey = resolveScopeKey(company?.id || user);
    if (IS_API) {
      const raw = await httpClient.get("/v1/billing/subscription");
      const overview = normalizeApiOverview(raw);
      writeCachedPlan(resolveScopeKey(user || overview.companyId), overview);
      return overview;
    }

    const store = readMockBillingStore();
    const record = reconcileMockRecord(store[scopeKey]);
    store[scopeKey] = record;
    writeMockBillingStore(store);

    const overview = toOverviewFromMock(scopeKey, record, {
      companyName: company?.name || "",
      activeJobsCount,
      monthlyApplicationsCount
    });
    writeCachedPlan(resolveScopeKey(user || scopeKey), overview);
    return overview;
  },

  async upgradePlan({
    planCode,
    billingCycle = "monthly",
    paymentMethod = "qr",
    acceptedPolicy = false,
    user,
    company,
    activeJobsCount = 0,
    monthlyApplicationsCount = 0
  }) {
    if (!acceptedPolicy) {
      throw makeMockError(
        "Vui lòng xác nhận đồng ý với Chính sách Gói dịch vụ, Thanh toán & Hủy gia hạn trước khi tiếp tục.",
        400,
        "POLICY_ACCEPTANCE_REQUIRED"
      );
    }

    if (IS_API) {
      const targetCode = String(planCode || "").trim().toLowerCase();
      let resolvedCompanyId = company?.id || user?.companyId || null;
      if (!resolvedCompanyId) {
        const currentOverview = await httpClient.get("/v1/billing/subscription");
        resolvedCompanyId = currentOverview?.companyId || null;
      }
      if (!resolvedCompanyId) {
        throw makeMockError(
          "Không xác định được doanh nghiệp để khởi tạo thanh toán.",
          400,
          "COMPANY_REQUIRED"
        );
      }

      const targetCycle = String(billingCycle || "monthly").trim().toLowerCase() === "yearly"
        ? "yearly"
        : "monthly";
      const normalizePeriod = (period) => {
        const p = String(period || "").trim().toLowerCase();
        return p === "year" || p === "yearly" || p === "annual" ? "yearly" : "monthly";
      };

      const summary = await billingService.getSummary(resolvedCompanyId);
      const matchedPlan = Array.isArray(summary?.plans)
        ? summary.plans.find(
            (p) =>
              String(p.name || "").trim().toLowerCase() === targetCode &&
              normalizePeriod(p.period) === targetCycle
          )
        : null;
      if (!matchedPlan?.id) {
        throw makeMockError(
          "Gói dịch vụ không khả dụng trên cổng thanh toán.",
          400,
          "INVALID_PLAN_CODE"
        );
      }

      const idempotencyKey =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${resolvedCompanyId}-${targetCode}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const checkout = await billingService.createCheckout({
        companyId: resolvedCompanyId,
        planId: matchedPlan.id,
        idempotencyKey
      });

      if (!checkout?.checkoutUrl) {
        throw makeMockError(
          "Không nhận được đường dẫn thanh toán PayOS.",
          502,
          "CHECKOUT_URL_MISSING"
        );
      }

      return {
        checkoutRedirect: true,
        checkoutUrl: checkout.checkoutUrl,
        orderCode: checkout.orderCode,
        companyId: resolvedCompanyId
      };
    }

    const scopeKey = resolveScopeKey(company?.id || user);
    const store = readMockBillingStore();
    const record = reconcileMockRecord(store[scopeKey]);
    const currentMeta = getPlanMeta(record.planCode);
    const targetMeta = getPlanMeta(planCode);

    if (targetMeta.tierRank < currentMeta.tierRank) {
      throw makeMockError(
        "Hệ thống không hỗ trợ hạ trực tiếp xuống gói thấp hơn. Bạn có thể hủy gia hạn tự động để tiếp tục dùng trọn quyền lợi gói hiện tại đến hết chu kỳ.",
        400,
        "DOWNGRADE_NOT_ALLOWED"
      );
    }
    if (targetMeta.tierRank === currentMeta.tierRank) {
      throw makeMockError(
        `Doanh nghiệp của bạn đang sử dụng gói ${currentMeta.name}.`,
        409,
        "ALREADY_ON_PLAN"
      );
    }

    const now = new Date();
    const days = billingCycle === "yearly" ? 365 : 30;
    const periodEnd = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const amountVnd = billingCycle === "yearly" ? targetMeta.yearlyPriceVnd : targetMeta.monthlyPriceVnd;
    const ym = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
    const invoiceCode = `MJ-${ym}-${Math.floor(100000 + Math.random() * 900000)}`;

    const invoice = {
      id: invoiceCode,
      invoiceCode,
      planCode: targetMeta.code,
      planName: targetMeta.name,
      billingCycle,
      amountVnd,
      paymentMethod,
      status: "paid",
      periodStart: now.toISOString(),
      periodEnd: periodEnd.toISOString(),
      issuedAt: now.toISOString()
    };

    const nextRecord = {
      ...record,
      planCode: targetMeta.code,
      status: "active",
      autoRenew: true,
      billingCycle,
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: periodEnd.toISOString(),
      cancelledAt: null,
      cancelReason: null,
      invoices: [invoice, ...(record.invoices || [])]
    };

    store[scopeKey] = nextRecord;
    writeMockBillingStore(store);

    const overview = toOverviewFromMock(scopeKey, nextRecord, {
      companyName: company?.name || "",
      activeJobsCount,
      monthlyApplicationsCount
    });
    writeCachedPlan(resolveScopeKey(user || scopeKey), overview);
    return overview;
  },

  async cancelAutoRenewal({ reason = "", user, company, activeJobsCount = 0, monthlyApplicationsCount = 0 } = {}) {
    if (IS_API) {
      const raw = await httpClient.post("/v1/billing/cancel-renewal", {
        reason: String(reason || "").trim() || undefined
      });
      const overview = normalizeApiOverview(raw);
      writeCachedPlan(resolveScopeKey(user || overview.companyId), overview);
      return overview;
    }

    const scopeKey = resolveScopeKey(company?.id || user);
    const store = readMockBillingStore();
    const record = reconcileMockRecord(store[scopeKey]);
    const currentMeta = getPlanMeta(record.planCode);
    if (currentMeta.tierRank === 0) {
      throw makeMockError("Gói Starter miễn phí không có gia hạn tự động để hủy.", 400, "FREE_PLAN_NO_RENEWAL");
    }

    const nextRecord = {
      ...record,
      autoRenew: false,
      status: "cancelled_at_period_end",
      cancelledAt: new Date().toISOString(),
      cancelReason: String(reason || "").trim() || null
    };
    store[scopeKey] = nextRecord;
    writeMockBillingStore(store);

    const overview = toOverviewFromMock(scopeKey, nextRecord, {
      companyName: company?.name || "",
      activeJobsCount,
      monthlyApplicationsCount
    });
    writeCachedPlan(resolveScopeKey(user || scopeKey), overview);
    return overview;
  },

  async resumeAutoRenewal({ user, company, activeJobsCount = 0, monthlyApplicationsCount = 0 } = {}) {
    if (IS_API) {
      const raw = await httpClient.post("/v1/billing/resume-renewal", {});
      const overview = normalizeApiOverview(raw);
      writeCachedPlan(resolveScopeKey(user || overview.companyId), overview);
      return overview;
    }

    const scopeKey = resolveScopeKey(company?.id || user);
    const store = readMockBillingStore();
    const record = reconcileMockRecord(store[scopeKey]);
    const currentMeta = getPlanMeta(record.planCode);
    if (currentMeta.tierRank === 0) {
      throw makeMockError("Gói Starter miễn phí không cần bật gia hạn tự động.", 400, "FREE_PLAN_NO_RENEWAL");
    }

    const nextRecord = {
      ...record,
      autoRenew: true,
      status: "active",
      cancelledAt: null,
      cancelReason: null
    };
    store[scopeKey] = nextRecord;
    writeMockBillingStore(store);

    const overview = toOverviewFromMock(scopeKey, nextRecord, {
      companyName: company?.name || "",
      activeJobsCount,
      monthlyApplicationsCount
    });
    writeCachedPlan(resolveScopeKey(user || scopeKey), overview);
    return overview;
  },

  getSummary(companyId) {
    return httpClient.get("/v1/employer/billing/summary", { params: { companyId } });
  },

  createCheckout(request) {
    return httpClient.post("/v1/employer/billing/checkout", request);
  },

  getPaymentStatus(companyId, orderCode) {
    return httpClient.get(`/v1/employer/billing/payments/${encodeURIComponent(orderCode)}`, {
      params: { companyId }
    });
  },

  reconcilePayment(companyId, orderCode) {
    return httpClient.post(`/v1/employer/billing/payments/${encodeURIComponent(orderCode)}/reconcile`, null, {
      params: { companyId }
    });
  }
};
