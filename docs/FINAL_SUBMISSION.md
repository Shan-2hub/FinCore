# FinCore — Final Submission Guide

## Repository
https://github.com/Shan-2hub/FinCore

## Services
- Frontend: http://localhost:5173
- Express API: http://localhost:5000
- FastAPI: http://localhost:8000
- FastAPI Swagger: http://localhost:8000/docs

## Start the stack
From the project root:
    docker compose up -d --build

Inspect:
    docker compose ps
    docker compose logs --tail=100

Stop:
    docker compose down

## Regression checks
Backend:
    cd backend
    node --test

Frontend:
    cd frontend
    npm run build

Analytics:
    cd analytics
    .\.venv\Scripts\Activate.ps1
    $env:PYTHONPATH = (Get-Location).Path
    python -m pytest -v

## Evidence
See the evidence folder for test outputs, health responses, Docker logs,
container status and Git history.

## Architecture
- React/Vite frontend
- Express business API
- FastAPI analytics service
- SQLite backend persistence
- PostgreSQL and Redis containers supplied in Compose

Important: PostgreSQL is not yet connected as the backend system of record.

## Assessment status
See docs/ASSESSMENT_STATUS.md.

## Known limitations
See docs/KNOWN_LIMITATIONS.md.

This submission is a synthetic educational MVP, not a production payment platform.
