import { httpClient } from "./httpClient";

export const billingService = {
  getSummary: companyId => httpClient.get("/v1/employer/billing/summary", {
    params: { companyId }
  }),

  createCheckout: request => httpClient.post("/v1/employer/billing/checkout", request),

  reconcilePayment: (companyId, orderCode) =>
    httpClient.post(`/v1/employer/billing/payments/${encodeURIComponent(orderCode)}/reconcile`, null, {
      params: { companyId }
    })
};
