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

## Status values

Payment and invoice status: `pending`, `paid`, `failed`, `cancelled`.

Subscription status remains `active`, `cancelled`, or `expired`, matching the baseline schema.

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
