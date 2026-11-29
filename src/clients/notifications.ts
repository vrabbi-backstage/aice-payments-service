// Contract: notifications-api (owned by team-comms) - see Backstage
export async function sendReceipt(email: string, paymentId: string, amount: number, currency: string) {
  const base = process.env.NOTIFICATIONS_API_URL;
  if (!base) return { skipped: true }; // receipts are best-effort
  const res = await fetch(`${base}/notifications`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      channel: 'email',
      recipient: email,
      template: 'payment-receipt',
      data: { paymentId, amount, currency },
      idempotencyKey: `receipt-${paymentId}`,
    }),
    signal: AbortSignal.timeout(3000),
  });
  return { skipped: false, status: res.status };
}
