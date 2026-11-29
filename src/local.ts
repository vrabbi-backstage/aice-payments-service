// Run the Lambda locally as a plain HTTP server: npm run local (PORT, default 3001)
import { createServer } from 'node:http';
import { handler } from './handler.js';

const port = Number(process.env.PORT ?? 3001);
createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const url = new URL(req.url ?? '/', `http://localhost:${port}`);
  const result: any = await handler({
    rawPath: url.pathname,
    requestContext: { http: { method: req.method ?? 'GET' }, requestId: crypto.randomUUID() },
    queryStringParameters: Object.fromEntries(url.searchParams),
    body: Buffer.concat(chunks).toString() || undefined,
  } as any);
  res.writeHead(result.statusCode, result.headers);
  res.end(result.body);
}).listen(port, () => console.log(`payments-service (lambda) on http://localhost:${port}`));
