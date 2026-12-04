# A04 + A12 — Security and consistency verification

## A04 implemented
- JWTs are backed by persistent PostgreSQL sessions with expiry and revocation.
- Logout revokes the current session; protected routes reject revoked sessions.
- MFA challenge/verification is simulated with one-time, expiring six-digit codes.
- Sensitive refunds and reversals require a verified MFA challenge and recent password reauthentication.
- Operations reconciliation remains server-side role protected.
- Audit events record session creation/revocation, MFA verification and sensitive-action reauthentication.
- The demo password is checked against a scrypt hash; no plaintext password is stored in the database.

## A12 automated coverage
- Insufficient-funds transfer rejection.
- Integer-paise boundary validation (fractional paise rejected).
- Eight concurrent requests sharing one idempotency key create one transaction.
- Twelve concurrent one-paise transfers.
- Failed payment settlement webhook.
- Invalid webhook signature rejection and duplicate-event replay.
- Ledger balance invariant after the test scenarios.
- Session expiry/revocation, MFA and reauthentication gates, and RBAC denial.

## Local-only security simulation
The MFA code is returned in the API response solely to make this educational local simulation testable. Production MFA must deliver codes through a trusted channel and use hardened secret storage, rate limiting, device/session policies, and a full identity provider. The bundled demo account is not a production identity system.
