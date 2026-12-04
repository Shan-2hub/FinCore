# Deployment and recovery runbook template

## Current status
No cloud deployment, domain, HTTPS certificate, production secrets, or backup restore drill is performed by this repository.

## Before a real deployment
1. Replace SQLite with PostgreSQL and review schema/migrations.
2. Use managed secret storage; rotate all credentials.
3. Restrict database access to private network only.
4. Configure HTTPS and reverse proxy.
5. Configure structured logs, metrics, alerting and health/readiness checks.
6. Enable encrypted automated backups and retention policy.
7. Perform a restore drill in an isolated environment.
8. Separate test, staging and production configuration.
9. Run dependency, secret and container scans.
10. Obtain security and domain-specific compliance review.

## Restore drill record
- Date/time:
- Backup identifier:
- Restore target:
- Checksums / integrity checks:
- Application smoke tests:
- Result:
- Operator:
- Follow-up actions:
