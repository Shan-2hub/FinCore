# FinCore API quick reference

Base URL: `http://localhost:5000/api`

| Method | Endpoint | Auth | Purpose |
|---|---|---:|---|
| GET | `/health` | No | Health |
| POST | `/auth/demo-login` | No | Demo-only JWT |
| GET | `/dashboard` | Yes | Wallet + recent transactions |
| GET | `/wallet` | Yes | Wallet |
| GET | `/transactions` | Yes | Transaction history |
| GET/POST | `/beneficiaries` | Yes | List/create |
| POST | `/transfers` | Yes | Simulated transfer |
| GET | `/ledger` | Yes | Ledger entries |
| GET | `/ledger/check` | Yes | Debit/credit invariant |
| GET/POST | `/disputes` | Yes | List/create dispute |
| GET | `/audit` | Yes | Audit events |
| POST | `/provider/events` | Operations/Admin | Simulated provider event |

## Demo login
`POST /api/auth/demo-login`
```json
{"email":"demo@fincore.local","password":"demo123"}
```

## Transfer
`POST /api/transfers`
Headers: `Authorization: Bearer <token>`, `Idempotency-Key: <unique-key-8-to-100-chars>`
```json
{"amountPaise":25000,"description":"Test transfer"}
```
Analytics OpenAPI: `http://localhost:8000/docs`
