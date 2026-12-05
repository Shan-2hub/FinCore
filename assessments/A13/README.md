# Assessment 13 â€” Financial API Contracts

## Objective
Document transaction lifecycle, ledger semantics, idempotency, error codes, webhook signatures, pagination, statement exports and test-mode setup.

## Files
- `../../docs/openapi.json` â€” OpenAPI 3.1 route inventory generated from Express declarations.
- `../../docs/POSTMAN_COLLECTION.json` â€” Postman collection generated from the same route inventory.
- `../../docs/API_CONTRACTS.md` â€” lifecycle, money, idempotency, authentication, errors, webhook, pagination and export semantics.

## Regenerate
From the repository root:
```powershell
node evidence/generate-a13-contracts.cjs
```

## Import into Postman
Import `docs/POSTMAN_COLLECTION.json`. Set `baseUrl` to `http://localhost:5000`. Obtain a demo token from the demo-login endpoint and set the `token` collection variable. Replace `{}` request bodies with the endpoint-specific examples in `backend/src/server.js` before executing write requests.

## Verification
The generation step fails if it cannot discover any `/api/` Express routes. It prints every discovered method/path and writes both JSON artefacts. Validate JSON:
```powershell
node -e "JSON.parse(require('fs').readFileSync('docs/openapi.json','utf8')); JSON.parse(require('fs').readFileSync('docs/POSTMAN_COLLECTION.json','utf8')); console.log('A13 JSON artefacts valid')"
```

## Honest implementation boundary
The OpenAPI file is an implementation-derived route inventory with generic schemas. Pagination is documented as a contract target only where supported; the existence of query parameters in the spec does not prove endpoint pagination is implemented. External provider connectivity remains synthetic/local.
