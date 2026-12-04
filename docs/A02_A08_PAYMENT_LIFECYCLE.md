# A02 + A08 — Payment lifecycle and provider sandbox

## Implemented API
- `POST /api/payment-intents` — create a INR payment intent in paise. Requires `Idempotency-Key`.
- `POST /api/payment-intents/:id/confirm` — confirm a synthetic sandbox payment and credit the wallet atomically.
- `POST /api/payment-intents/:id/refunds` — partial/full refund, limited by captured amount and available wallet balance. Requires an idempotency key.
- `POST /api/transfers/:id/reverse` — create a correcting reversal transaction and ledger pair; posted ledger rows are never edited. Requires an idempotency key.
- `GET /api/statements?from=ISO&to=ISO&format=json|csv` — date-bounded statement.
- `POST /api/webhooks/provider` — HMAC-SHA256 signed raw-body webhook; provider event IDs are deduplicated.
- `GET /api/notifications` — email/SMS sandbox outbox records.
- `GET /api/operations/reconciliation` — operations/finance/admin reconciliation summary.

## Test-mode boundary
This implementation uses a local FinCore provider sandbox and a local email/SMS notification outbox. It does not call Stripe, Razorpay, Twilio, an SMTP server, or a carrier. No real payment or message is sent. A production provider adapter and its credentials are intentionally not claimed as implemented.

## Local webhook signature
HMAC-SHA256 of the exact raw JSON request body using `PROVIDER_WEBHOOK_SECRET`; send the hex digest in `x-fincore-signature` (or `sha256=<hex>`). The local-only default is `local-provider-webhook-secret-change-me`. Set a unique secret outside source control for any shared environment.

## Run integration checks
With Compose services running:
```powershell
Set-Location "$HOME\Downloads\FinCore_MVP_All_Assessments_Starter\fincore\backend"
npm run test:payments
```
The suite exercises capture, duplicate confirmation, refund replay, transfer reversal replay, valid/invalid webhook signatures, webhook replay, CSV statements, notification outbox, and ledger balance.
