import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../src/app.js';

test('captures a payment and sends a receipt', async () => {
  const sent: string[] = [];
  const res = await route('POST', '/payments', { orderId: 'o-1', amount: 25, currency: 'USD', receiptEmail: 'a@b.c' }, {
    sendReceipt: async (email: string) => {
      sent.push(email);
      return { skipped: false, status: 202 };
    },
  });
  assert.equal(res.status, 201);
  assert.deepEqual(sent, ['a@b.c']);
});

test('declines large amounts', async () => {
  const res = await route('POST', '/payments', { orderId: 'o-2', amount: 20_000, currency: 'USD' });
  assert.equal(res.status, 402);
});

test('partial refund', async () => {
  const created: any = (await route('POST', '/payments', { orderId: 'o-3', amount: 100, currency: 'USD' })).body;
  const r: any = (await route('POST', `/payments/${created.id}/refunds`, { amount: 40 })).body;
  assert.equal(r.status, 'partially-refunded');
  assert.equal(r.refunded, 40);
});
