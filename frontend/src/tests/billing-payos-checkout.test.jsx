import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { getMock, postMock, authUserRef } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  authUserRef: {
    current: {
      id: "emp-1",
      email: "hr@matcha.vn",
      role: "employer",
      companyId: "d0000000-0000-0000-0000-000000000001"
    }
  }
}));

vi.mock("../services/dataMode", () => ({
  IS_API: true,
  IS_MOCK: false
}));

vi.mock("../services/httpClient", () => ({
  httpClient: {
    get: getMock,
    post: postMock
  }
}));

vi.mock("../context/AuthContext", () => ({
  useAuth: () => ({ user: authUserRef.current })
}));

import {
  billingService,
  formatBillingError,
  PAYOS_RETRY_DELAYS_MS,
  PENDING_PAYOS_STORAGE_KEY
} from "../services/billingService";
import { ToastProvider } from "../context/ToastContext";
import BillingView from "../pages/employer/views/BillingView";
import PlanModal from "../pages/employer/components/PlanModal";

const COMPANY_ID = "d0000000-0000-0000-0000-000000000001";
const COMPANY_ID_2 = "d0000000-0000-0000-0000-000000000002";

function makeSubscriptionResponse(overrides = {}) {
  return {
    companyId: COMPANY_ID,
    companyName: "Matcha Tech",
    planCode: "starter",
    planName: "Starter",
    tierRank: 0,
    status: "active",
    autoRenew: false,
    billingCycle: "monthly",
    currentPeriodStart: null,
    currentPeriodEnd: null,
    canCancelRenewal: false,
    canResumeRenewal: false,
    activeJobsUsed: 1,
    activeJobsQuota: 2,
    monthlyApplicationsUsed: 5,
    monthlyCandidatesQuota: 30,
    teamMembersUsed: 1,
    memberQuota: 1,
    invoices: [],
    ...overrides
  };
}

function renderBillingView({
  initialEntry = "/employer#billing",
  companyId = COMPANY_ID
} = {}) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <ToastProvider>
        <BillingView
          company={{ id: companyId, name: "Matcha Tech" }}
          companyId={companyId}
          activeJobsCount={1}
          monthlyApplicationsCount={5}
        />
      </ToastProvider>
    </MemoryRouter>
  );
}

async function flushMicrotasks(rounds = 6) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
  }
}

describe("Billing PayOS checkout in API mode", () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    authUserRef.current = {
      id: "emp-1",
      email: "hr@matcha.vn",
      role: "employer",
      companyId: COMPANY_ID
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    sessionStorage.clear();
    localStorage.clear();
  });

  it("initiates PayOS checkout instead of calling legacy /v1/billing/upgrade", async () => {
    const companyId = COMPANY_ID;
    const growthPlanId = "10000000-0000-0000-0000-000000000002";

    getMock.mockResolvedValueOnce({
      plans: [
        { id: "10000000-0000-0000-0000-000000000001", name: "Starter", period: "month" },
        { id: growthPlanId, name: "Growth", period: "month" },
        { id: "10000000-0000-0000-0000-000000000004", name: "Growth", period: "year" }
      ]
    });
    postMock.mockResolvedValueOnce({
      orderCode: 700000000001,
      status: "pending",
      checkoutUrl: "https://pay.payos.vn/web/test-order"
    });

    const result = await billingService.upgradePlan({
      planCode: "growth",
      billingCycle: "monthly",
      paymentMethod: "qr",
      acceptedPolicy: true,
      company: { id: companyId, name: "Matcha Tech" }
    });

    expect(getMock).toHaveBeenCalledWith("/v1/employer/billing/summary", { params: { companyId } });
    expect(postMock).toHaveBeenCalledWith(
      "/v1/employer/billing/checkout",
      expect.objectContaining({
        companyId,
        planId: growthPlanId,
        idempotencyKey: expect.any(String)
      })
    );
    expect(postMock).not.toHaveBeenCalledWith("/v1/billing/upgrade", expect.anything());
    expect(result).toEqual({
      checkoutRedirect: true,
      checkoutUrl: "https://pay.payos.vn/web/test-order",
      orderCode: 700000000001,
      companyId
    });
  });

  it("selects the yearly plan SKU when billingCycle is yearly", async () => {
    const companyId = COMPANY_ID;
    const yearlyGrowthId = "10000000-0000-0000-0000-000000000004";

    getMock.mockResolvedValueOnce({
      plans: [
        { id: "10000000-0000-0000-0000-000000000002", name: "Growth", period: "month" },
        { id: yearlyGrowthId, name: "Growth", period: "year" }
      ]
    });
    postMock.mockResolvedValueOnce({
      orderCode: 700000000009,
      status: "pending",
      checkoutUrl: "https://pay.payos.vn/web/yearly-order"
    });

    const result = await billingService.upgradePlan({
      planCode: "growth",
      billingCycle: "yearly",
      acceptedPolicy: true,
      company: { id: companyId }
    });

    expect(postMock).toHaveBeenCalledWith(
      "/v1/employer/billing/checkout",
      expect.objectContaining({
        companyId,
        planId: yearlyGrowthId
      })
    );
    expect(result.checkoutUrl).toBe("https://pay.payos.vn/web/yearly-order");
  });

  it("propagates 503 error when PayOS is disabled instead of falling back to mock upgrade", async () => {
    const companyId = COMPANY_ID;
    getMock.mockResolvedValueOnce({
      plans: [{ id: "10000000-0000-0000-0000-000000000002", name: "Growth" }]
    });
    postMock.mockRejectedValueOnce(Object.assign(new Error("PayOS disabled"), { status: 503 }));

    await expect(
      billingService.upgradePlan({
        planCode: "growth",
        acceptedPolicy: true,
        company: { id: companyId }
      })
    ).rejects.toMatchObject({ status: 503 });

    expect(localStorage.getItem("matchajob_billing_state_v2")).toBeNull();
  });

  it("maps HTTP 400/403/404/409/502/503 billing errors to clear Vietnamese messages", () => {
    expect(formatBillingError({ status: 400, message: "Downgrade not allowed" })).toMatch(/hạ trực tiếp/i);
    expect(formatBillingError({ status: 403, message: "Forbidden" })).toMatch(/không có quyền/i);
    expect(formatBillingError({ status: 404, message: "Order not found" })).toMatch(/không tìm thấy giao dịch/i);
    expect(formatBillingError({ status: 409, message: "Reused idempotency key for different plan" })).toMatch(/mã giao dịch/i);
    expect(formatBillingError({ status: 409, message: "Already on same plan" })).toMatch(/đang sử dụng gói/i);
    expect(formatBillingError({ status: 502, message: "Bad Gateway" })).toMatch(/PayOS.*phản hồi lỗi/i);
    expect(formatBillingError({ status: 503, message: "PayOS disabled" })).toMatch(/tạm ngưng|chưa được kích hoạt/i);
  });

  it("handles pending -> paid after retry without granting plan before BE confirms paid", async () => {
    vi.useFakeTimers();

    let currentPlan = makeSubscriptionResponse({ planCode: "starter", planName: "Starter", tierRank: 0 });
    let statusPollCount = 0;

    getMock.mockImplementation((url) => {
      if (url === "/v1/billing/subscription") {
        return Promise.resolve(currentPlan);
      }
      if (url === "/v1/employer/billing/summary") {
        return Promise.resolve({ plans: [], invoices: [] });
      }
      if (url === "/v1/employer/billing/payments/700001") {
        statusPollCount += 1;
        currentPlan = makeSubscriptionResponse({
          planCode: "growth",
          planName: "Growth",
          tierRank: 1,
          autoRenew: true,
          activeJobsQuota: 15,
          currentPeriodEnd: "2027-02-01T00:00:00Z"
        });
        return Promise.resolve({ orderCode: 700001, status: "paid" });
      }
      return Promise.resolve({});
    });

    postMock.mockImplementation((url) => {
      if (url === "/v1/employer/billing/payments/700001/reconcile") {
        return Promise.resolve({ orderCode: 700001, status: "pending" });
      }
      return Promise.resolve({});
    });

    renderBillingView({
      // Even though URL claims status=PAID, FE must never trust URL return params
      initialEntry: "/employer?tab=billing&orderCode=700001&status=PAID#billing"
    });

    await act(async () => {
      await flushMicrotasks();
    });

    // While pending: plan remains Starter, pending order kept in sessionStorage, Vietnamese pending notice shown
    expect(screen.getByTestId("current-plan-name").textContent).toContain("Starter");
    expect(screen.getByTestId("payos-status-banner").textContent).toMatch(/đang chờ xác nhận thanh toán/i);
    expect(JSON.parse(sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY))).toEqual({
      companyId: COMPANY_ID,
      orderCode: "700001"
    });
    expect(statusPollCount).toBe(0);

    // Advance by first retry interval (3s) -> getPaymentStatus returns paid -> reloads summary & subscription -> shows Growth
    await act(async () => {
      await vi.advanceTimersByTimeAsync(PAYOS_RETRY_DELAYS_MS[0]);
      await flushMicrotasks();
    });

    expect(statusPollCount).toBe(1);
    expect(sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY)).toBeNull();
    expect(getMock).toHaveBeenCalledWith("/v1/employer/billing/summary", { params: { companyId: COMPANY_ID } });
    expect(screen.getByTestId("current-plan-name").textContent).toContain("Growth");
  });

  it("stops polling after exhausting retries while still pending and keeps pending order in sessionStorage", async () => {
    vi.useFakeTimers();

    const starterSub = makeSubscriptionResponse();
    let reconcileCalls = 0;
    let statusCalls = 0;

    getMock.mockImplementation((url) => {
      if (url === "/v1/billing/subscription") return Promise.resolve(starterSub);
      if (url === "/v1/employer/billing/payments/700002") {
        statusCalls += 1;
        return Promise.resolve({ orderCode: 700002, status: "pending" });
      }
      return Promise.resolve({});
    });
    postMock.mockImplementation((url) => {
      if (url === "/v1/employer/billing/payments/700002/reconcile") {
        reconcileCalls += 1;
        return Promise.resolve({ orderCode: 700002, status: "pending" });
      }
      return Promise.resolve({});
    });

    sessionStorage.setItem(
      PENDING_PAYOS_STORAGE_KEY,
      JSON.stringify({ companyId: COMPANY_ID, orderCode: "700002" })
    );

    renderBillingView({ initialEntry: "/employer#billing" });

    await act(async () => {
      await flushMicrotasks();
    });
    expect(reconcileCalls).toBe(1);
    expect(statusCalls).toBe(0);

    // Step through every scheduled retry
    for (const delay of PAYOS_RETRY_DELAYS_MS) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay);
        await flushMicrotasks();
      });
    }

    // Total checks: 1 initial reconcile + (N-1) status polls + 1 final reconcile
    expect(reconcileCalls + statusCalls).toBe(1 + PAYOS_RETRY_DELAYS_MS.length);
    expect(screen.getByTestId("current-plan-name").textContent).toContain("Starter");
    expect(screen.getByTestId("payos-status-banner").textContent).toMatch(/tải lại trang/i);
    expect(sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY)).not.toBeNull();

    // Advancing much further does NOT fire extra polling requests
    const totalBeforeExtraWait = reconcileCalls + statusCalls;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
      await flushMicrotasks();
    });
    expect(reconcileCalls + statusCalls).toBe(totalBeforeExtraWait);
  });

  it("handles cancelled payment by keeping old plan, clearing storage, and allowing fresh checkout with new idempotencyKey", async () => {
    const starterSub = makeSubscriptionResponse();
    getMock.mockImplementation((url) => {
      if (url === "/v1/billing/subscription") return Promise.resolve(starterSub);
      if (url === "/v1/employer/billing/summary") {
        return Promise.resolve({
          plans: [{ id: "plan-growth-m", name: "Growth", period: "month" }]
        });
      }
      return Promise.resolve({});
    });
    postMock.mockImplementation((url) => {
      if (url === "/v1/employer/billing/payments/700003/reconcile") {
        return Promise.resolve({ orderCode: 700003, status: "cancelled" });
      }
      if (url === "/v1/employer/billing/checkout") {
        return Promise.resolve({
          orderCode: 700004,
          status: "pending",
          checkoutUrl: "https://pay.payos.vn/web/retry-order"
        });
      }
      return Promise.resolve({});
    });

    sessionStorage.setItem(
      PENDING_PAYOS_STORAGE_KEY,
      JSON.stringify({ companyId: COMPANY_ID, orderCode: "700003" })
    );

    renderBillingView({
      initialEntry: "/employer?tab=billing&cancel=true&orderCode=700003#billing"
    });

    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.getByTestId("current-plan-name").textContent).toContain("Starter");
    expect(screen.getByTestId("payos-status-banner").textContent).toMatch(/đã bị hủy/i);
    expect(sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY)).toBeNull();

    // Two subsequent checkout retries generate distinct idempotency keys
    await billingService.upgradePlan({
      planCode: "growth",
      billingCycle: "monthly",
      acceptedPolicy: true,
      company: { id: COMPANY_ID }
    });
    await billingService.upgradePlan({
      planCode: "growth",
      billingCycle: "monthly",
      acceptedPolicy: true,
      company: { id: COMPANY_ID }
    });

    const checkoutCalls = postMock.mock.calls.filter(([url]) => url === "/v1/employer/billing/checkout");
    expect(checkoutCalls).toHaveLength(2);
    expect(checkoutCalls[0][1].idempotencyKey).not.toBe(checkoutCalls[1][1].idempotencyKey);
  });

  it("handles failed payment by keeping old plan and clearing pending storage", async () => {
    const starterSub = makeSubscriptionResponse();
    getMock.mockResolvedValue(starterSub);
    postMock.mockResolvedValueOnce({ orderCode: 700005, status: "failed" });

    sessionStorage.setItem(
      PENDING_PAYOS_STORAGE_KEY,
      JSON.stringify({ companyId: COMPANY_ID, orderCode: "700005" })
    );

    renderBillingView({ initialEntry: "/employer#billing" });

    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.getByTestId("current-plan-name").textContent).toContain("Starter");
    expect(screen.getByTestId("payos-status-banner").textContent).toMatch(/thất bại|hết hạn/i);
    expect(sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY)).toBeNull();
  });

  it("displays specific Vietnamese messages on 409 and 503 checkout errors in PlanModal without upgrading", async () => {
    const onUpdated = vi.fn();
    const growthPlan = {
      code: "growth",
      name: "Growth",
      monthlyPriceVnd: 1490000,
      yearlyPriceVnd: 14304000,
      activeJobsQuota: 15,
      monthlyCandidatesQuota: 500,
      memberQuota: 5
    };

    getMock.mockResolvedValue({
      plans: [{ id: "plan-growth-m", name: "Growth", period: "month" }]
    });
    postMock
      .mockRejectedValueOnce(
        Object.assign(new Error("Reused idempotencyKey for different plan"), { status: 409 })
      )
      .mockRejectedValueOnce(
        Object.assign(new Error("PayOS disabled"), { status: 503 })
      );

    render(
      <ToastProvider>
        <PlanModal
          show
          onHide={vi.fn()}
          plan={growthPlan}
          billingCycle="monthly"
          company={{ id: COMPANY_ID, name: "Matcha Tech" }}
          onSubscriptionUpdated={onUpdated}
        />
      </ToastProvider>
    );

    // Verify PlanModal semantic heading hierarchy: h3 modal title -> h4 plan heading
    expect(screen.getByRole("heading", { level: 3, name: /Thanh toán nâng cấp gói Growth/i })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 4, name: /Gói Growth/i })).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox"));

    // First submit -> 409
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận thanh toán/i }));
    await act(async () => {
      await flushMicrotasks();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/mã giao dịch/i);
    expect(onUpdated).not.toHaveBeenCalled();

    // Second submit -> 503
    fireEvent.click(screen.getByRole("button", { name: /Xác nhận thanh toán/i }));
    await act(async () => {
      await flushMicrotasks();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/tạm ngưng|chưa được kích hoạt/i);
    expect(onUpdated).not.toHaveBeenCalled();
  });

  it("handles 503 reconcile error in BillingView without changing plan and keeps pending order", async () => {
    getMock.mockResolvedValue(makeSubscriptionResponse());
    postMock.mockRejectedValueOnce(Object.assign(new Error("PayOS disabled"), { status: 503 }));

    sessionStorage.setItem(
      PENDING_PAYOS_STORAGE_KEY,
      JSON.stringify({ companyId: COMPANY_ID, orderCode: "700006" })
    );

    renderBillingView({ initialEntry: "/employer#billing" });

    await act(async () => {
      await flushMicrotasks();
    });

    expect(screen.getByTestId("current-plan-name").textContent).toContain("Starter");
    expect(screen.getByTestId("payos-status-banner").textContent).toMatch(/tạm ngưng|chưa được kích hoạt/i);
    expect(sessionStorage.getItem(PENDING_PAYOS_STORAGE_KEY)).not.toBeNull();
  });

  it("stops pending polling immediately on unmount and on companyId change", async () => {
    vi.useFakeTimers();

    const starterSub = makeSubscriptionResponse();
    let statusCalls = 0;

    getMock.mockImplementation((url) => {
      if (url === "/v1/billing/subscription") return Promise.resolve(starterSub);
      if (url.includes("/payments/")) {
        statusCalls += 1;
        return Promise.resolve({ status: "pending" });
      }
      return Promise.resolve({});
    });
    postMock.mockResolvedValue({ orderCode: 700007, status: "pending" });

    sessionStorage.setItem(
      PENDING_PAYOS_STORAGE_KEY,
      JSON.stringify({ companyId: COMPANY_ID, orderCode: "700007" })
    );

    // 1) Unmount stops polling
    const { unmount } = renderBillingView({ initialEntry: "/employer#billing" });

    await act(async () => {
      await flushMicrotasks();
    });
    expect(postMock).toHaveBeenCalledTimes(1);

    unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
      await flushMicrotasks();
    });
    expect(statusCalls).toBe(0);

    // 2) Changing companyId stops previous company's polling
    postMock.mockClear();
    const { rerender } = renderBillingView({
      initialEntry: "/employer#billing",
      companyId: COMPANY_ID
    });

    await act(async () => {
      await flushMicrotasks();
    });
    expect(postMock).toHaveBeenCalledTimes(1);

    rerender(
      <MemoryRouter initialEntries={["/employer#billing"]}>
        <ToastProvider>
          <BillingView
            company={{ id: COMPANY_ID_2, name: "Other Tech" }}
            companyId={COMPANY_ID_2}
            activeJobsCount={0}
            monthlyApplicationsCount={0}
          />
        </ToastProvider>
      </MemoryRouter>
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
      await flushMicrotasks();
    });
    expect(statusCalls).toBe(0);
  });

  it("renders cancelled_at_period_end retaining active benefits until currentPeriodEnd and maintains continuous heading levels", async () => {
    getMock.mockResolvedValue(
      makeSubscriptionResponse({
        planCode: "growth",
        planName: "Growth",
        tierRank: 1,
        status: "cancelled_at_period_end",
        autoRenew: false,
        canCancelRenewal: false,
        canResumeRenewal: true,
        activeJobsUsed: 4,
        activeJobsQuota: 15,
        currentPeriodEnd: "2027-01-15T12:00:00Z"
      })
    );

    const { container } = renderBillingView({ initialEntry: "/employer#billing" });

    await act(async () => {
      await flushMicrotasks();
    });

    // Retains Growth benefits until currentPeriodEnd
    expect(screen.getByTestId("current-plan-name").textContent).toContain("Growth");
    expect(screen.getByText(/Đã hủy gia hạn tự động\./i)).toBeTruthy();
    expect(screen.getAllByText(/15\/01\/2027/).length).toBeGreaterThan(0);
    expect(screen.getByText(/4 \/ 15 tin/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Bật lại gia hạn tự động/i })).toBeTruthy();

    // Heading hierarchy check under EmployerPortal's page <h2>:
    // Every heading in BillingView must be continuous (h3 -> h4 -> h3 -> h4 -> h3), never skipping a level
    const headings = Array.from(container.querySelectorAll("h1, h2, h3, h4, h5, h6"));
    const levels = headings.map((el) => Number(el.tagName.slice(1)));
    expect(levels.length).toBeGreaterThanOrEqual(5);
    expect(levels[0]).toBe(3);
    for (let i = 1; i < levels.length; i += 1) {
      expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
    }
    expect(screen.getByTestId("current-plan-name").tagName).toBe("H4");
  });
});
