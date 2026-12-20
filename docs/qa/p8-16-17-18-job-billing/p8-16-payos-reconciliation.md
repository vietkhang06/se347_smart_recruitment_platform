# P8-16 — PayOS Sandbox, Webhook/Quota Verification & Reconciliation Report

- **Branch:** `feat/p8-16-17-18-job-search-billing`
- **Base commit:** `8b8db96` (`main`)
- **Owner:** Huỳnh Gia Khang (HGK)
- **Contract updated for FE:** `docs/contracts/billing-payments.md`

---

## 1. Environment Configuration (PayOS Sandbox)

PayOS credentials are kept strictly outside Git in an untracked local file (`.env.payos.local`, never committed) and verified via `scripts/verify-payos-sandbox.ps1` which masks all secrets:

```dotenv
PAYOS_ENABLED=true
PAYOS_BASE_URL=https://api-merchant.payos.vn
PAYOS_CLIENT_ID=<MASKED>
PAYOS_API_KEY=<MASKED>
PAYOS_CHECKSUM_KEY=<MASKED>
PAYOS_RETURN_URL=http://localhost:5173/employer?tab=billing
PAYOS_CANCEL_URL=http://localhost:5173/employer?tab=billing&cancel=true
```

---

## 2. Code Fix Applied for Entitlement Consistency

- `BillingPersistenceService.activateEntitlement()` now counts active jobs using the same Vietnam-date expiration predicate (`deadline IS NULL OR deadline >= todayVn` in `Asia/Ho_Chi_Minh`) as `BillingQuotaService` and `BillingService.getSummary()`, ensuring `company_subscriptions.jobs_used` is 100% consistent after plan upgrades.

---

## 3. Automated Verification Results (`BillingPayosAndQuotaIT` — PostgreSQL 16)

Command executed against clean PostgreSQL 16 (`pgvector/pgvector:pg16`):
```powershell
.\mvnw.cmd test-compile failsafe:integration-test failsafe:verify "-Dit.test=BillingPayosAndQuotaIT"
```

| Test Case | Scenario Covered | Result | Verification Criteria |
|---|---|---|---|
| `paidWebhook_grantsEntitlementOnce_andKeepsPaymentInvoiceSubscriptionConsistent` | Successful `PAID` (`code=00`) + 2 duplicate webhook deliveries | **PASS** | `billing_payments.status = 'paid'`, `billing_payment_invoices.status = 'paid'`, exactly 1 active `company_subscriptions` row for Growth, `billing_webhook_events` deduplicated (`count = 1`), subscription ID unchanged across replays. |
| `cancelledWebhook_marksCancelledWithoutGrantingEntitlement` | User cancelled (`status=CANCELLED`) | **PASS** | Payment & invoice marked `cancelled`; active subscription remains `Starter` (no entitlement granted). |
| `forgedSignatureAndUnderpaidWebhook_rejectAndNeverMutateDb` | Forged HMAC-SHA256 signature & underpaid `PAID` callback | **PASS** | Both rejected with HTTP `400 Bad Request`; payment/invoice remain `pending`, subscription remains `Starter`, `billing_webhook_events` count remains `0`. |
| `lateWebhookAfterReconcileOrPaid_doesNotCorruptState` | Reconcile completes `PAID`, followed by late `PAID` & late `CANCELLED` webhooks | **PASS** | Final state stays `paid` on payment & invoice; active `Scale` subscription ID & plan remain intact. |
| `concurrentActiveJobPublishing_enforcesStarterQuotaStrictlyUnderRowLock` | 6 concurrent threads publishing active jobs on `Starter` (quota = 2) | **PASS** | Strictly 2 succeed, 4 fail with HTTP `409 Conflict`, DB has exact 2 active jobs and `company_subscriptions.jobs_used = 2`. |

Unit tests also passed: `EmployerBillingServiceTest` (3/3), `PayosGatewayClientTest` (2/2).

---

## 4. Invoice–Subscription Reconciliation SQL Check

Query used to reconcile `billing_payments`, `billing_payment_invoices`, `company_subscriptions`, and active `jobs`:

```sql
SELECT p.order_code,
       p.status            AS payment_status,
       inv.invoice_number,
       inv.status          AS invoice_status,
       bp.name             AS paid_plan,
       sub.status          AS sub_status,
       sub_plan.name       AS active_plan,
       sub.jobs_used,
       sub_plan.quota,
       (SELECT COUNT(*)
        FROM jobs j
        WHERE j.company_id = p.company_id
          AND j.deleted_at IS NULL
          AND LOWER(j.status) = 'active'
          AND (j.deadline IS NULL OR j.deadline >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)) AS actual_active_jobs
FROM billing_payments p
JOIN billing_payment_invoices inv ON inv.payment_id = p.id
JOIN billing_plans bp ON bp.id = p.plan_id
LEFT JOIN company_subscriptions sub ON sub.company_id = p.company_id AND sub.status = 'active'
LEFT JOIN billing_plans sub_plan ON sub_plan.id = sub.plan_id
ORDER BY p.created_at DESC
LIMIT 20;
```

---

## 5. Acceptance Check

- Quyền lợi chỉ cấp một lần: **ĐẠT**
- Hóa đơn và subscription nhất quán: **ĐẠT**
- Callback giả (sai chữ ký / sai số tiền) không đổi dữ liệu: **ĐẠT**
- Contract trạng thái cho FE đã cập nhật đầy đủ tại `docs/contracts/billing-payments.md`: **ĐẠT**
