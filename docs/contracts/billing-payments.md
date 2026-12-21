# Billing and PayOS Sandbox Contract

## Scope

The backend owns plan prices, invoice records, payment state, subscriptions, and job quotas. The browser never activates a paid plan. In API mode, checkout uses the PayOS hosted payment page; local mock mode retains its existing simulated behavior.

The PayOS integration is disabled by default. Configure sandbox credentials and a publicly reachable callback URL before enabling it. The callback route is `/api/v1/billing/webhooks/payos`.

## Employer API

All routes below require an authenticated `EMPLOYER` user. The backend verifies that the user owns or is a member of the requested company.

### Billing summary

`GET /api/v1/employer/billing/summary?companyId={uuid}`

Returns active plans, the current plan and quota usage, plus the 20 most recent invoices. Price and features are read from the database.

### Create checkout

`POST /api/v1/employer/billing/checkout`

```json
{
  "companyId": "company-uuid",
  "planId": "plan-uuid",
  "idempotencyKey": "a-client-generated-unique-key"
}
```

The backend creates a pending payment and invoice in one transaction, signs a PayOS payment-link request, then stores and returns the hosted checkout URL. Repeating the same company/idempotency-key pair returns the same pending order; using that key for another plan is rejected.

### Payment status and reconciliation

- `GET /api/v1/employer/billing/payments/{orderCode}?companyId={uuid}`
- `POST /api/v1/employer/billing/payments/{orderCode}/reconcile?companyId={uuid}`

Reconciliation retrieves payment-link information from PayOS, validates the provider response signature, and applies the same idempotent state transition as the webhook. The browser return URL is not payment evidence.

## Webhook and atomic entitlement

The callback route is unauthenticated at the HTTP layer because PayOS calls it directly. The backend requires a valid HMAC-SHA256 signature over the sorted callback `data` fields using `PAYOS_CHECKSUM_KEY`, checks the amount and order code against the pending payment, and deduplicates events. PayOS's signed webhook `data` uses `code` rather than `status`; code `00` is treated as paid. Partial/underpaid notifications remain pending so a later successful notification can complete the order.

Only a verified `PAID` event with the expected amount can change the invoice to `paid` and atomically replace the company's active subscription. Failed, expired, cancelled, pending, repeated, or invalid callbacks do not grant an entitlement. The paid invoice and subscription transition share a database transaction.

An active subscription's `jobs_used` tracks active job slots. Publishing an active job reserves a slot under a row lock; pausing, closing, or deleting an active job releases one. A plan change initializes usage from the company's existing active jobs. Companies without an active subscription receive the seeded Starter plan.

## Status values & FE state contract

### Payment & invoice status (`billing_payments.status`, `billing_payment_invoices.status`)

| Status | Meaning | Terminal? | FE handling guidance |
|---|---|---|---|
| `pending` | Payment link created; awaiting verified PayOS webhook or reconcile confirmation. | No | Keep current plan unchanged; poll `GET /v1/employer/billing/payments/{orderCode}` or trigger `POST /v1/employer/billing/payments/{orderCode}/reconcile` after browser return. |
| `paid` | Verified PayOS `PAID` (code `00`) with exact invoice amount; entitlement atomically activated. | Yes | Refresh `GET /v1/employer/billing/summary` and `GET /v1/billing/subscription` to reflect new plan & quota. |
| `cancelled` | User cancelled on PayOS hosted checkout or PayOS reported `CANCELLED`. | Yes | Display cancelled notice; no entitlement granted; allow user to start a new checkout with a new `idempotencyKey`. |
| `failed` | Payment link expired or gateway reported `FAILED`/`EXPIRED`. | Yes | Display failure notice; no entitlement granted; allow retry with a new `idempotencyKey`. |

### Subscription status (`company_subscriptions.status` & `/v1/billing/subscription`)

| Status | Scope | Meaning |
|---|---|---|
| `active` | DB & FE overview | Currently active plan; `jobs_used` is enforced against `billing_plans.quota`. |
| `cancelled_at_period_end` | FE overview (`/v1/billing/subscription`) | Auto-renewal disabled; paid benefits remain active until `currentPeriodEnd`. |
| `cancelled` | DB (`company_subscriptions`) | Subscription cancelled before/at expiry. |
| `expired` | DB (`company_subscriptions`) | Previous subscription superseded by an upgrade or past `expires_at`. |

### State transition & idempotency guarantees

- **Browser return URL is never proof of payment:** On return to `PAYOS_RETURN_URL` or `PAYOS_CANCEL_URL`, FE must query `GET /v1/employer/billing/payments/{orderCode}?companyId={uuid}` and/or call `POST /v1/employer/billing/payments/{orderCode}/reconcile?companyId={uuid}`.
- **Single-grant guarantee:** Webhook events are deduplicated in `billing_webhook_events(event_key)`. Once a payment leaves `pending`, duplicate or late callbacks (`PAID` or `CANCELLED`) are ignored and never mutate the payment, invoice, or active subscription.
- **Invalid callbacks:** Missing/tampered HMAC-SHA256 signatures or mismatched amounts return HTTP `400` and never mutate database state.

### Error contract for FE

| HTTP Status | Trigger |
|---|---|
| `400 Bad Request` | Unavailable/free plan, downgrade attempt, invalid webhook signature, or mismatched payment amount. |
| `403 Forbidden` | Authenticated user does not own or belong to `companyId`. |
| `404 Not Found` | `orderCode` does not exist for `companyId`. |
| `409 Conflict` | Reused `idempotencyKey` for a different plan or non-pending payment; already on the same plan tier; active job quota reached. |
| `502 Bad Gateway` | PayOS upstream unavailable, rejected request, or invalid provider response signature. |
| `503 Service Unavailable` | PayOS sandbox is disabled (`PAYOS_ENABLED=false`) or missing required credentials. |

## Sandbox configuration

Set these variables in the local, untracked `.env` or deployment secret store. Do not commit credentials.

| Variable | Purpose |
|---|---|
| `PAYOS_ENABLED` | Must be `true` to create or reconcile payment links. |
| `PAYOS_BASE_URL` | PayOS API base URL; defaults to `https://api-merchant.payos.vn`. |
| `PAYOS_CLIENT_ID` | PayOS client ID, sent only by the backend. |
| `PAYOS_API_KEY` | PayOS API key, sent only by the backend. |
| `PAYOS_CHECKSUM_KEY` | HMAC key for request, response, and callback signatures. |
| `PAYOS_RETURN_URL` | Browser return URL, defaults to `/employer?tab=billing` on local Vite. |
| `PAYOS_CANCEL_URL` | Browser cancel URL, defaults to `/employer?tab=billing&cancel=true` on local Vite. |

Use the PayOS sandbox credentials and configure the provider's webhook URL to the public backend route above. The default local callback URL is not reachable by PayOS without a tunnel or deployed environment.

## Operational notes

- Flyway migration `V15__billing_checkout_invoices.sql` seeds Starter, Growth (monthly/yearly), and Scale (monthly/yearly) plan rows, backfills a single active subscription per company, and creates payment, invoice, and webhook-deduplication tables.
- Invoice records are persisted, but PDF/VAT document generation is not implemented by this contract.
- Unconfigured gateway calls return `503`; provider errors return a gateway error and do not activate a plan.
- Reconciliation is employer-triggered. Production operations should monitor pending orders and schedule safe reconciliation for callbacks that are delayed or lost.
