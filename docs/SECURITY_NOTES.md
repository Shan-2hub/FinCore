# Security notes and explicit gaps

Implemented foundations: server-side request validation for key routes, demo JWT middleware, role middleware for selected operations routes, parameterized SQL, request size limit, safe generic 500 response, idempotency key table, audit events.

Not production-ready: demo login uses a fixed demo credential and static seeded identity; no password registration/reset, MFA, refresh-token rotation/revocation, per-resource authorization matrix, rate limiting, CSRF strategy, signed webhook verification, secrets vault, TLS, security headers, or formal threat model. Do not use this code with real funds or personal financial data.
