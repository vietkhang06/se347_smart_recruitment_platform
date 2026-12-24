# P8-16 — PayOS Sandbox, Webhook/Quota Verification & Reconciliation Report

- **Branch:** `feat/p8-16-17-18-job-search-billing` (live PayOS re-verified on `fix/p8-16-17-payos-benchmark`, base `fe1b7c6` `main`, Flyway V1–V17)
- **Base commit:** `8b8db96` (`main`) → live re-verification on `fe1b7c6` (`main`)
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
       p.amount,
       p.status            AS payment_status,
       inv.invoice_number,
       inv.status          AS invoice_status,
       bp.name             AS paid_plan,
       sub.id              AS sub_id,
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

## 5. Live PayOS Verification & Reconciliation Evidence (Masked, 2026-12-24)

Executed against real PayOS API (`https://api-merchant.payos.vn`) using local untracked `.env.payos.local` via `scripts/verify-payos-sandbox.ps1` (backend running on `http://127.0.0.1:8081/api`, PostgreSQL 16 `matchajob_test`, Flyway V1–V17):

```text
[P8-16] PayOS Config (masked):
  PAYOS_ENABLED      = true
  PAYOS_BASE_URL     = https://api-merchant.payos.vn
  PAYOS_CLIENT_ID    = 96e5...0070
  PAYOS_API_KEY      = 0a40...b39d
  PAYOS_CHECKSUM_KEY = 6ac2...13d3
  PAYOS_RETURN_URL   = http://localhost:5173/employer?tab=billing
  PAYOS_CANCEL_URL   = http://localhost:5173/employer?tab=billing&cancel=true
```

### Live Transactions Executed

| `orderCode` | `invoiceNumber` | `paymentLinkId` | Amount (VND) | Action Performed | Reconcile Result | Subscription Effect |
|---|---|---|---|---|---|---|
| `700000000000` | `MJ-700000000000` | `20cd3524464a44db9ad381b6a3b45597` | `1,490,000` | Created live checkout → clicked **Hủy thanh toán** on PayOS | `status = "cancelled"` | Stayed on `Starter` (quota `2`), no entitlement granted |
| `700000000001` | `MJ-700000000001` | `51f80083590042f1ac2529c22c2e6289` | `2,000` *(temp local DB price override; restored to `1,490,000` after test)* | Created live checkout → scanned QR & transferred `2,000 VND` via banking app → reconciled **twice** (idempotency check) | `status = "paid"` (both calls) | Upgraded once to `Growth` (quota `15`), `active_sub_count = 1` |

### Actual PostgreSQL Reconciliation Output

```text
  order_code  | amount  | payment_status | invoice_number  | invoice_status | paid_plan |                sub_id                | sub_status | active_plan | jobs_used | quota | actual_active_jobs
--------------+---------+----------------+-----------------+----------------+-----------+--------------------------------------+------------+-------------+-----------+-------+--------------------
 700000000001 |    2000 | paid           | MJ-700000000001 | paid           | Growth    | 7ee0fd1c-f85a-480c-b0a0-20e698d591d8 | active     | Growth      |         0 |    15 |                  0
 700000000000 | 1490000 | cancelled      | MJ-700000000000 | cancelled      | Growth    | 7ee0fd1c-f85a-480c-b0a0-20e698d591d8 | active     | Growth      |         0 |    15 |                  0
(2 rows)

 active_sub_count
------------------
                1
(1 row)
```

`billing_payments` timestamps:
```text
  order_code  |  status   | amount  |         payment_link_id          |            paid_at            |          created_at           |          updated_at
--------------+-----------+---------+----------------------------------+-------------------------------+-------------------------------+-------------------------------
 700000000001 | paid      |    2000 | 51f80083590042f1ac2529c22c2e6289 | 2026-12-24 05:24:45.685625+00 | 2026-12-24 05:23:23.041417+00 | 2026-12-24 05:24:45.685625+00
 700000000000 | cancelled | 1490000 | 20cd3524464a44db9ad381b6a3b45597 |                               | 2026-12-24 05:21:34.027838+00 | 2026-12-24 05:22:41.066132+00
```

> **Note:** PayOS uses direct A2A transfers (no separate fake sandbox). Real webhook delivery requires a publicly reachable HTTPS tunnel (e.g., ngrok); replay idempotency, forged HMAC, underpaid amount, late webhook, and concurrent quota locking are additionally verified automatically by `BillingPayosAndQuotaIT` on PostgreSQL 16.

---

## 6. Acceptance Check

- Quyền lợi chỉ cấp một lần: **ĐẠT** (live replay reconcile + `BillingPayosAndQuotaIT`)
- Hóa đơn và subscription nhất quán: **ĐẠT** (`active_sub_count = 1`, `jobs_used = actual_active_jobs = 0`)
- Giao dịch PayOS thật (`CANCELLED` + `PAID`) đã kiểm thử & đối soát DB (đã che khóa): **ĐẠT**
- Callback giả (sai chữ ký / sai số tiền) không đổi dữ liệu: **ĐẠT**
- Contract trạng thái cho FE đã cập nhật đầy đủ tại `docs/contracts/billing-payments.md`: **ĐẠT**
