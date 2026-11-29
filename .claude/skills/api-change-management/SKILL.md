---
name: api-change-management
description: Use when adding, changing or removing endpoints, fields or parameters in an API this repo provides (openapi.yaml), or when the api-change-guard hook reports a breaking change.
---

# Evolving an API safely

Consumers are listed in Backstage, not in your head. Before touching `openapi.yaml`:

1. `api-blast-radius` for the API. Note production consumers and owners.
2. Classify the change:
   - **Non-breaking**: new optional field, new endpoint, new optional parameter, new enum value in a response only if consumers tolerate unknowns. -> bump `info.version` minor.
   - **Breaking**: removing/renaming a field or endpoint, changing a type, making something required. -> do not do it in place.
3. For a breaking need, use expand/contract:
   - add the new field/endpoint next to the old one, mark the old one `deprecated: true` with a description pointing to the replacement
   - ship, let consumers migrate (open issues on their repos listed by `api-blast-radius`)
   - remove only when `api-blast-radius` shows no consumers on the old shape
4. Update the implementation and the contract in the same commit; contract tests must pass.
5. If the developer insists on a breaking change: produce a short notice per affected team (owner, Slack channel, what breaks, migration) and bump `info.version` major.
