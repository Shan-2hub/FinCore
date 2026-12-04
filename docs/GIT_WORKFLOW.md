# Git and change governance

Suggested semantic commits:
- `feat: add wallet transfer endpoint`
- `fix: reject insufficient wallet balance`
- `test: cover duplicate idempotency key`
- `docs: document ledger invariants`

Suggested workflow:
1. Create feature branch from `main`.
2. Make a focused change.
3. Run backend, frontend and analytics checks.
4. Review the diff and ensure no secrets are committed.
5. Open a pull request and require review in GitHub settings.
6. Merge only after CI passes.
7. Tag a release, e.g. `v0.1.0`.

Hotfix:
1. Branch `hotfix/<issue>` from release tag.
2. Reproduce issue and add regression test.
3. Apply minimal fix.
4. Run all checks.
5. Merge and tag patch release.
6. Backport fix to active development branch.
