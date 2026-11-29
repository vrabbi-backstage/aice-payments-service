import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { route } from './app.js';

export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method;
  try {
    const body = event.body ? JSON.parse(event.body) : undefined;
    const res = await route(method, event.rawPath, body);
    console.log(JSON.stringify({ level: 'info', requestId: event.requestContext.requestId, route: `${method} ${event.rawPath}`, status: res.status }));
    return { statusCode: res.status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(res.body) };
  } catch (e) {
    console.log(JSON.stringify({ level: 'error', requestId: event.requestContext.requestId, msg: (e as Error).message }));
    return { statusCode: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: 'invalid request' }) };
  }
}
