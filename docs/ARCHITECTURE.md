# Architecture and service boundaries

```mermaid
flowchart LR
  Browser[React + Vite UI] --> API[Express REST API]
  API --> DB[(SQLite demo database)]
  Browser --> FastAPI[FastAPI analytics]
  API -. future migration .-> PG[(PostgreSQL)]
  API -. future async jobs .-> Redis[(Redis)]
```

## Ownership
- Express API owns customer demo identity, wallet, beneficiary, transaction, ledger, dispute, audit, and provider-event demo records.
- FastAPI owns stateless fee calculations and risk scoring.
- Frontend renders API responses and does not own authoritative balances.

## Transfer lifecycle
1. Validate amount as positive integer paise.
2. Require an idempotency key.
3. Return prior result if key already exists.
4. Check wallet funds.
5. In one SQLite transaction: decrement wallet, create transaction, write equal debit/credit ledger entries, persist idempotency key, append audit event.
6. Return transaction result.

## Trade-offs and gaps
This accelerated MVP uses SQLite for quick local setup, not the handbook's required PostgreSQL. SQLite serializes writes and is not a substitute for production concurrency design. The sample ledger is balanced per transfer (wallet debit / clearing credit); a full general ledger, holds, settlement, immutable-entry enforcement, and reversal accounting remain extensions. JWT demo login is not full production identity management. Provider events are simulated and are not signed-webhook verification.
