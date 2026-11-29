# Contract-first APIs

- Every HTTP API this repo serves is described in `openapi.yaml` (OpenAPI 3.1) at the repo root.
- Change the contract and the implementation in the same commit. A route that is not in the contract must not exist.
- `info.version` follows semver: minor for additive changes, major for breaking changes (which require the expand/contract process).
- `info.x-backstage-api` is the API entity name in the catalog; `info.x-base-url-env` is the env var consumers use.
- Response objects are closed (`additionalProperties: false`) only for requests, never for responses - consumers must tolerate new fields.
