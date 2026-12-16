import { describe, it, expect, vi, beforeEach } from "vitest";

const { getMock, postMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn()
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

import { billingService } from "../services/billingService";

describe("Billing PayOS checkout in API mode", () => {
  beforeEach(() => {
    getMock.mockReset();
    postMock.mockReset();
    localStorage.clear();
  });

  it("initiates PayOS checkout instead of calling legacy /v1/billing/upgrade", async () => {
    const companyId = "d0000000-0000-0000-0000-000000000001";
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
    const companyId = "d0000000-0000-0000-0000-000000000001";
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
    const companyId = "d0000000-0000-0000-0000-000000000001";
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
});
