# FinCore — Digital Wallet, Ledger & Payment Processing Platform

Educational MVP using synthetic data only. No real funds, banking credentials, or live payment processing.

## Stack
- Frontend: React + Vite + TypeScript
- Core API: Node.js + Express + SQLite (fast local development)
- Analytics: Python + FastAPI + Pydantic
- Tests: Node built-in test runner + pytest
- DevOps: Docker Compose + GitHub Actions

> Assessment alignment note: the handbook specifies PostgreSQL, Redis, Next.js, and a deployed HTTPS environment. This accelerated local MVP uses Vite and SQLite to reduce setup time. Those deviations are documented rather than represented as completed production integrations. Docker includes PostgreSQL and Redis as infrastructure examples; the local API currently uses SQLite.

## Requirements
- Windows 10/11
- Node.js 20+
- Python 3.11+
- Git
- Docker Desktop (optional)

## Fast start — Windows PowerShell

Open PowerShell in this extracted folder.

### 1. Backend
```powershell
cd backend
Copy-Item .env.example .env
npm install
npm run dev
```
API: http://localhost:5000/api/health

Open a second terminal.

### 2. Frontend
```powershell
cd frontend
npm install
npm run dev
```
UI: http://localhost:5173

Open a third terminal.

### 3. Analytics
```powershell
cd analytics
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Docs: http://localhost:8000/docs

If PowerShell blocks activation:
```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

## Demo credentials
The MVP includes a demo customer identity in the UI; the current backend exposes a demo-only session endpoint. Do not use this authentication design for real users.

## Main demo flow
1. Open the dashboard.
2. Inspect the clearly labelled simulated wallet balance.
3. Add a beneficiary.
4. Create a simulated transfer using an idempotency key.
5. Inspect transaction history and ledger entries.
6. Create a dispute for a transaction.
7. Open analytics Swagger docs and submit a sample risk-analysis request.
8. Inspect audit events.

## Test commands
```powershell
cd backend
npm test
```
```powershell
cd analytics
.\.venv\Scripts\Activate.ps1
pytest -q
```
Frontend:
```powershell
cd frontend
npm run build
```

## Docker
Docker Compose starts PostgreSQL and Redis infrastructure services plus the API and analytics containers. The API's current demo persistence remains SQLite; see `docs/ARCHITECTURE.md` for this explicit boundary.
```powershell
docker compose up --build
```

## Assessment evidence
Each assessment has a folder under `assessments/` containing its objective mapping, implementation pointers, test/evidence checklist, and limitations. Capture actual screenshots and test outputs after running the project. Do not claim evidence that was not produced.

## Security and scope
- Synthetic demo records only.
- No real payment gateway; provider events are simulated.
- Risk flags are decision support, not proof of fraud.
- The demo session is not production authentication.
- This MVP is not a bank, wallet provider, PCI-compliant system, or production financial service.
- Before production: migrate to PostgreSQL, implement robust authentication/RBAC, secure webhook signature verification, concurrency-safe ledger operations, secrets management, HTTPS, backups, monitoring, and independent security review.
