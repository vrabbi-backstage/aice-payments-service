---
name: new-service-golden-path
description: Use when the developer wants to create a new microservice, function or repository. Scaffolds it from a Backstage software template through the MCP server instead of writing boilerplate by hand.
---

# Creating a new service (golden path)

Never hand-roll a new repository. The templates already encode CI, IaC, tagging, catalog
registration and this harness (skills + hooks).

1. Check it should exist: `find-similar-capabilities` with what the service will do. If something
   already does it, say so and stop unless the developer insists.
2. List templates: `query-catalog-entities` with `{ "query": { "kind": "Template" } }`.
   ShopFlow templates: `template:default/node-microservice` (runtime `eks` or `lambda`).
3. Read the chosen template with `get-catalog-entity` (kind `Template`) to learn its parameters.
4. Ask the developer only for what you cannot infer: name, description, owner team, runtime,
   and the APIs it will consume (validate names with `get-api-definition`).
5. Run `execute-template` with `templateRef` and `values`. Report the task id.
6. Poll `get-scaffolder-task-logs` until it finishes, then give the developer:
   the repo URL, the Backstage entity link, and `git clone` + `cd` instructions. When they open
   Claude Code in the new repo, the SessionStart hook loads context and installs skills.
