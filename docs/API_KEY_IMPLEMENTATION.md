# API Key Implementation and Usage

## Overview
This document describes the API key feature added to Innovation Sandbox on AWS. It enables administrators to create, rotate, and revoke API keys for programmatic access while preserving existing JWT-based SSO and all guardrails.

## Architecture Additions
- Data: New KMS-encrypted DynamoDB table `ApiKeyTable` with TTL (`expiresAt`) and GSI `OwnerIndex (ownerEmail, apiKeyId)`.
- Config: AppConfig `global-config.yaml` adds `apiKeys.enabled` kill switch (default `false`).
- Auth: Custom authorizer now accepts `Authorization: ApiKey <apiKeyId>.<secret>` alongside `Bearer <JWT>`; authorization still enforced by existing authorization map.
- API: New admin-only endpoints for API key management under `/api-keys`.

## Data Model (ApiKey)
- `apiKeyId: string` (PK)
- `ownerEmail: string`
- `name?: string`
- `scopes: string[]` (v1 accepted, currently route access enforced via roles; scopes reserved for future)
- `status: "Active" | "Inactive" | "Revoked"`
- `hash: string` (PBKDF2 of secret + salt)
- `salt: string`
- `prevHash?: string` (rotation window)
- `lastUsedAt?: ISO string`
- `expiresAt?: number` (epoch seconds; TTL)
- `meta.schemaVersion`, `meta.createdTime`, `meta.lastEditTime`

## Authorizer Flow (RequestAuthorizer)
1. Parse `Authorization` header.
2. If `ApiKey` scheme:
   - Deny if `globalConfig.apiKeys.enabled` is `false`.
   - Split token into `apiKeyId` and `secret`; fetch key by ID from `ApiKeyTable`.
   - Require `status === Active`, not expired, and `secret` matches `hash` (or `prevHash` during rotation).
   - Build synthetic user context with `Admin` role (v1 restriction). Authorize route using existing authorization map and roles.
3. If `Bearer` scheme: unchanged JWT verification and role checks.
4. Maintenance mode behavior is unchanged (only Admin or GET `/configurations`).
5. Authorizer cache TTL is 60s for near-real-time revocation.

## Kill Switch
Toggle `apiKeys.enabled` in AppConfig Global Config to allow/deny all API key traffic instantly.

## API Endpoints (Admin Only)
- `POST /api-keys`
  - Body: `{ name?: string, scopes?: string[], expiresAt?: number }`
  - Returns: `{ apiKeyId, secret, name?, scopes, status, expiresAt? }` (secret shown once)
- `GET /api-keys`
  - Returns list of caller-owned keys (no secrets)
- `PATCH /api-keys/{apiKeyId}`
  - Body: `{ action: "activate"|"deactivate"|"rotate"|"update", name?, scopes?, expiresAt? }`
  - `rotate` returns `{ apiKeyId, secret }` (new secret shown once)
- `DELETE /api-keys/{apiKeyId}`: revoke (delete)

## Using an API Key
1. Create an API key as an Admin:
   ```bash
   curl -X POST "$API_URL/api-keys" \
     -H "Authorization: Bearer <admin-jwt>" \
     -H "Content-Type: application/json" \
     -d '{"name":"cli","scopes":["*"],"expiresAt":1735689600}'
   # Response includes: apiKeyId and secret (only once)
   ```
2. Call APIs with the key:
   ```bash
   export API_TOKEN="<apiKeyId>.<secret>"
   curl -H "Authorization: ApiKey $API_TOKEN" "$API_URL/leases"
   ```

## Security Considerations
- Secrets are never stored; only salted PBKDF2 hashes are persisted.
- No logging of token material; logs include `apiKeyId` only.
- Fast revocation via 60s authorizer cache TTL and AppConfig kill switch.
- WAF and CloudFront remain in place for IP reputation and rate limiting.

## Rotation & Revocation
- Rotate with `PATCH /api-keys/{id}` action `rotate`; old hash retained as `prevHash` for a short cutover window.
- Deactivate/activate via `PATCH`; revoke via `DELETE`.

## Deployment Notes
1. Data stack adds `ApiKeyTable` and updates DataConfiguration SSM.
2. Compute stack wires env/IAM for authorizer and mounts new `/api-keys` routes.
3. `global-config.yaml` defaults to `apiKeys.enabled: false`; enable in AppConfig when ready.

## Backward Compatibility
- JWT SSO flows and existing endpoints are unchanged.
- With kill switch disabled, API key requests are denied; UI continues to work.

## Limitations (v1)
- API keys are Admin-only; fine-grained scopes are reserved for future.
- Per-key throttling is not implemented (WAF provides global rate limiting).

## Testing
- Unit/integration tests cover parser changes, authorizer API key branch, and infra snapshots. Full test suite passes.
