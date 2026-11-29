import { randomUUID } from 'node:crypto';
import { sendReceipt } from './clients/notifications.js';

export type Payment = {
  id: string;
  orderId: string;
  amount: number;
  refunded: number;
  currency: string;
  status: 'captured' | 'declined' | 'refunded' | 'partially-refunded';
  createdAt: string;
};
export type Response = { status: number; body: unknown };

const payments = new Map<string, Payment>();

export async function route(method: string, path: string, body: any, deps = { sendReceipt }): Promise<Response> {
  if (method === 'POST' && path === '/payments') {
    if (!body?.orderId || typeof body?.amount !== 'number' || !body?.currency) {
      return { status: 400, body: { error: 'orderId, amount and currency are required' } };
    }
    // Demo rule: amounts over 10,000 are declined
    const status = body.amount > 10_000 ? 'declined' : 'captured';
    const p: Payment = { id: randomUUID(), orderId: body.orderId, amount: body.amount, refunded: 0, currency: body.currency, status, createdAt: new Date().toISOString() };
    payments.set(p.id, p);
    if (status === 'declined') return { status: 402, body: p };
    if (body.receiptEmail) await deps.sendReceipt(body.receiptEmail, p.id, p.amount, p.currency).catch(() => undefined);
    return { status: 201, body: p };
  }
  const get = path.match(/^\/payments\/([^/]+)$/);
  if (method === 'GET' && get) {
    const p = payments.get(get[1]);
    return p ? { status: 200, body: p } : { status: 404, body: { error: 'not found' } };
  }
  const refund = path.match(/^\/payments\/([^/]+)\/refunds$/);
  if (method === 'POST' && refund) {
    const p = payments.get(refund[1]);
    if (!p) return { status: 404, body: { error: 'not found' } };
    const amount = typeof body?.amount === 'number' ? body.amount : p.amount - p.refunded;
    p.refunded = Math.min(p.amount, p.refunded + amount);
    p.status = p.refunded >= p.amount ? 'refunded' : 'partially-refunded';
    return { status: 201, body: p };
  }
  return { status: 404, body: { error: 'route not found' } };
}
