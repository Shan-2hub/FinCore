# A13 â€” Financial API Contracts

## Scope and source of truth
`openapi.json` and `POSTMAN_COLLECTION.json` are generated from the Express route declarations in `backend/src/server.js`. The generated route inventory is implementation-derived. Generic request bodies and response status descriptions are scaffolding: endpoint-specific field requirements must be checked against the Zod validators and service logic before claiming a fully specified contract.

## Transaction lifecycle
A financial operation must be treated as a stateful lifecycle, not as a single UI action:
1. Create or initiate the operation.
2. Validate ownership, authorization, amount and current state on the server.
3. Require an idempotency key for retryable money-moving operations.
4. Execute the database transaction and write the corresponding ledger postings atomically.
5. Return a stable transaction/payment reference and current state.
6. Confirm final state through the status/resource endpoint; do not infer settlement from an HTTP request being accepted.

## Money and ledger semantics
- Amounts are integer minor units (`amount_paise`), never floating-point rupees.
- Ledger postings are append-only accounting records.
- A balanced posting set has total debits equal to total credits.
- A reversal is a new compensating transaction; it must not edit or delete the original ledger entries.
- Failed operations must not leave a one-sided debit or credit.

## Idempotency
- Send a unique `Idempotency-Key` for each logical transfer/payment/refund/reversal attempt where supported.
- Reuse the same key only when retrying the same logical request.
- Reusing a key with a different payload must be rejected as a conflict.
- A duplicate request must return the original outcome or a safe duplicate indication and must not post funds twice.
- Clients should query the operation status before creating a new key after a timeout.

## Authentication and authorization
- Send `Authorization: Bearer <token>` for protected endpoints.
- A missing, expired or revoked session should return 401.
- An authenticated user without the required role or sensitive-action verification should receive 403.
- Never place access tokens, passwords, MFA codes or provider secrets in URLs, logs or committed files.

## Error envelope
The API uses a safe error envelope:
```json
{
  "success": false,
  "error": {
    "message": "Human-readable safe error"
  }
}
```
Expected status meanings:
- `400`: malformed or invalid input.
- `401`: missing or invalid authentication.
- `403`: forbidden operation / insufficient authorization.
- `404`: missing or inaccessible resource.
- `409`: business conflict, insufficient funds, duplicate/state conflict.
- `500`: unexpected server failure; no stack trace or secret details.

## Webhook contract
- Verify the provider signature over the exact raw request bytes using a constant-time comparison.
- Reject missing or invalid signatures before processing.
- Deduplicate using the provider event identifier.
- Persist receipt before asynchronous processing and record processing state.
- A replayed event must not repeat a ledger mutation.
- Retry only retry-safe processing steps; retain failed events for controlled investigation.

## Pagination and filtering
For list endpoints that implement pagination, use bounded `limit` and an opaque `cursor`; return a stable ordering and a continuation cursor. The OpenAPI route inventory includes optional pagination parameters as a contract target, not proof that every list endpoint currently implements them. Do not claim pagination is live unless the endpoint returns and validates these fields.

## Statement export
Statement exports must use a stable date range, currency, account/wallet reference and deterministic ordering. CSV values must be safely escaped; exports must be scoped to the authenticated owner. Record the export timestamp and use integer minor units in the underlying data.

## Test mode
The API is a synthetic local demonstration. Use only the demo account and fabricated data. It does not connect to a real payment provider and must not process real funds. Local API base URL: `http://localhost:5000`.

## Generated artefacts
- `docs/openapi.json` â€” OpenAPI 3.1 route inventory.
- `docs/POSTMAN_COLLECTION.json` â€” Postman collection generated from route declarations.
- `assessments/A13/README.md` â€” assessment guide and verification notes.

## Contract limitations
The generator discovers declared Express routes and creates a machine-readable route inventory. It deliberately does not invent endpoint-specific request fields or claim pagination on endpoints that do not implement it. Review the `x-source` annotation in the OpenAPI operations and compare schemas with server validators before external publication.
