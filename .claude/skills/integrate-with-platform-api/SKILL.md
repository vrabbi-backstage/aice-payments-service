---
name: integrate-with-platform-api
description: Use when a TypeScript/Node service needs to call another ShopFlow service's API (orders, inventory, payments, notifications, ...). Produces a small typed client from the real contract in Backstage.
---

# Integrate with a platform API (TypeScript)

1. `get-api-definition` with the API name (e.g. `notifications-api`). Note `baseUrlEnv` and the operations.
2. Create `src/clients/<api-name>.ts`:
   - read the base URL from `process.env.<BASE_URL_ENV>`; throw a clear error at startup if missing
   - one exported function per operation you need, typed from the OpenAPI schemas
   - `fetch` with a 3s timeout (`AbortSignal.timeout(3000)`), JSON body, and one retry on 5xx for idempotent calls
   - map non-2xx responses to a typed `ApiError` with status and body
3. Call the client from the domain code; never call `fetch` to another service directly in handlers.
4. Add the env var to the deployment config (`deploy/k8s/*.yaml` env, or the Lambda `environment` block in Terraform)
   and to `.env.example`.
5. Add a unit test that stubs `fetch` and asserts the request matches the contract (method, path, body fields).
6. The `catalog-sync` hook will add the API to `spec.consumesApis` because it sees `<NAME>_API_URL` in code - keep that change.

Template:

```ts
const BASE = process.env.NOTIFICATIONS_API_URL;

export async function sendNotification(req: SendNotificationRequest): Promise<Notification> {
  if (!BASE) throw new Error('NOTIFICATIONS_API_URL is not set');
  const res = await fetch(`${BASE}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(req),
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new ApiError(res.status, await res.text());
  return (await res.json()) as Notification;
}
```
