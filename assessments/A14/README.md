# A14 â€” Deployment and Recovery Evidence

- Local HTTPS reverse proxy: Caddy on `https://localhost:8443`.
- Caddy shares the Compose `private` network with the API. The API has no Docker healthcheck, so the override uses `service_started`.
- HTTPS API health is checked for HTTP 200.
- PostgreSQL is backed up with `pg_dump -Fc`.
- Backup encryption uses AES-256-CBC with HMAC-SHA256 authentication. The 64-byte random key is protected with Windows DPAPI for the current Windows user.
- Restore verification authenticates and decrypts the backup, restores it into an isolated temporary database, counts public tables, runs a SQL query, and drops the temporary database.
- The live database is not overwritten.
- Backup files and the DPAPI key are excluded from Git.

This is a local demonstration. Caddy's internal CA is not a publicly trusted production certificate. The DPAPI-protected key is bound to this Windows user/profile and must be securely escrowed for disaster recovery on another machine.