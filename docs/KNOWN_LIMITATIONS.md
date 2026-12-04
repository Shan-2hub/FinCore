# Known Limitations and Responsible Use

FinCore is an educational synthetic-finance MVP. It is not a production banking,
payment, accounting, or regulated financial system.

1. The Express backend currently persists to SQLite. PostgreSQL is included
   in Docker Compose but is not the backend system of record.
2. The frontend is React, TypeScript and Vite, not the required Next.js App Router.
3. Demo JWT authentication is not a complete production identity system.
   MFA, refresh-token rotation, revocation and complete role/resource policies
   are not demonstrated.
4. Transfers and ledger entries are synthetic. Concurrency and distributed
   settlement guarantees have not been fully validated.
5. Provider events are simulated. Signed webhooks and external payment-provider
   sandbox integration are not demonstrated.
6. Refunds, reversals, payment intents, full statements and reconciliation
   workflows are not complete.
7. CI/CD and deployment documentation do not establish a secure production
   deployment. HTTPS, encrypted backups and restore drills remain outstanding.
8. The incident report is a template, not evidence of a completed incident drill.
9. Risk flags are decision-support signals and are not proof of fraud.

Use synthetic data only. Do not connect real bank accounts, process real funds,
or store real financial credentials. Production use requires substantial
security, reliability, privacy, legal and compliance engineering.
