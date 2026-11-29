---
name: shopflow-platform-context
description: Use at the start of any coding task in a ShopFlow repository, and whenever you need to know who owns something, what a service depends on, which API to call, whether a capability already exists, or who is affected by a change. Uses the Backstage MCP server (server name "backstage").
---

# Working with the ShopFlow platform

The internal developer platform (Backstage) is the source of truth for architecture.
Do **not** infer ownership, endpoints or dependencies from code comments, README files or memory.

## The loop

1. **Know where you are** - the SessionStart hook already injected the service context.
   If you need it again: `get-service-context` with the repo slug.
2. **Reuse before you build** - before implementing any new capability (notifications, payments,
   auth, file storage, search, ...) call `find-similar-capabilities` with a one-line description.
   If there is a `high` or `medium` match, stop and propose integrating with it.
3. **Integrate against contracts** - for any other team's API call `get-api-definition`.
   Use the operations and schemas exactly as documented. Read the base URL from the env var in
   `baseUrlEnv` (e.g. `NOTIFICATIONS_API_URL`). Never hard-code hosts.
4. **Know your blast radius** - before changing a provided API call `api-blast-radius`.
   Prefer additive changes. If something must break, name the consumers and owners explicitly.
5. **Keep the catalog true** - the `catalog-sync` hook updates `catalog-info.yaml` from code.
   Do not revert its edits; commit them with your change.
6. **Ship through the gate** - the `policy-gate` hook runs on `git commit`. If it blocks, fix the
   reported issues; never bypass with `--no-verify`.

## Useful tools on the `backstage` MCP server

| Tool | Use it to |
| --- | --- |
| `get-service-context` | Owners, system, APIs provided/consumed, infra, dependents |
| `find-similar-capabilities` | Find existing services before building |
| `get-api-definition` | Real OpenAPI contract + base URL env var |
| `api-blast-radius` | Consumers, owners, second-order dependents of an API |
| `get-runtime-signals` | Live EKS pod health / Lambda errors and latency |
| `query-catalog-entities` | Anything else in the catalog |
| `execute-template` | Create new services from golden-path templates |
