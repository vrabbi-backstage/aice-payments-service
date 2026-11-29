---
name: aws-lambda-node
description: Use when writing or changing code or Terraform for a ShopFlow service that runs on AWS Lambda (API Gateway HTTP API, Node.js 22). Covers handler structure, config, logging, IaC and deployment.
---

# AWS Lambda services (Node.js + Terraform)

## Code
- Entry point `src/handler.ts` exports `handler(event: APIGatewayProxyEventV2)`. Keep it a thin router; business logic lives in `src/app.ts` and is unit-tested without AWS.
- Configuration only from environment variables set in `infra/terraform/main.tf` (`environment.variables`). Other services' base URLs use the `<NAME>_API_URL` convention.
- Log one JSON line per request: `{ level, msg, requestId: event.requestContext.requestId, route }`. No `console.log` of payloads containing customer data.
- Return `{ statusCode, headers: { 'content-type': 'application/json' }, body }`. Map validation errors to 400 with `{ error, details }`.
- Keep cold start small: no top-level network calls; create AWS SDK v3 clients once at module scope.

## Infrastructure
- Terraform in `infra/terraform/`, using the shared module `modules/lambda-http-service` from `vrabbi-backstage/aice-setup`.
- Every resource gets the platform tags via `default_tags` (see the `aws-tagging-policy` rule). These tags are how Backstage links the Lambda function to this component.
- Runtime `nodejs22.x`, architecture `arm64`, memory 256 MB, timeout 10s unless there is a measured reason.
- Least-privilege IAM: one role per function, no `*` actions.

## Ship
- CI (`.github/workflows/ci.yml`) builds with esbuild, runs tests, and on `main` runs `terraform apply` using GitHub OIDC (`AWS_DEPLOY_ROLE_ARN`). Never put AWS keys in the repo.
- After deploy, check health with the `get-runtime-signals` MCP tool (errors, throttles, p95).
