# Data model (simplified)

```mermaid
erDiagram
  USERS ||--o{ WALLETS : owns
  USERS ||--o{ BENEFICIARIES : saves
  USERS ||--o{ TRANSACTIONS : initiates
  TRANSACTIONS ||--o{ LEDGER_ENTRIES : posts
  TRANSACTIONS ||--o{ DISPUTES : receives
  USERS ||--o{ AUDIT_LOGS : acts
  TRANSACTIONS ||--o| IDEMPOTENCY_KEYS : deduplicated_by
```

Money is stored as integer paise in the API database. Python fee calculations use `Decimal`.
