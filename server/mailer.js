// Optional emails, sent through Resend. Without a key nothing is sent, and the site says so honestly:
// the order page always has the full confirmation, and Stripe sends its own receipt if an email was given.

import { formatCents, formatQuantity } from '../public/js/shared/money.js';

const escape = (value) => String(value).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function createMailer({ config, fetchImpl = fetch }) {
  const { resendKey, from, ops } = config.email;
  const enabled = Boolean(resendKey && from);

  async function send(to, subject, lines, link, key) {
    if (!enabled || !to) return false;
    const text = [...lines.map(([label, value]) => (value === undefined ? label : `${label}: ${value}`)), '', link].join('\n');
    const rows = lines.map(([label, value]) => (value === undefined
      ? `<tr><td colspan="2" style="padding:0 0 16px;font-size:16px;line-height:1.5">${escape(label)}</td></tr>`
      : `<tr><td style="padding:8px 16px 8px 0;color:#625679;vertical-align:top">${escape(label)}</td><td style="padding:8px 0;font-weight:600;word-break:break-all">${escape(value)}</td></tr>`)).join('');
    const html = `<div style="background:#f8f5ff;padding:32px 16px;font-family:Arial,sans-serif;color:#1e0c42"><div style="max-width:560px;margin:auto;background:#fff;border-radius:20px;padding:32px">
      <p style="margin:0 0 24px;font-size:22px;font-weight:700;color:#5c2bd0">Southmint</p><table style="border-collapse:collapse;font-size:15px;width:100%">${rows}</table>
      <p style="margin:24px 0 0"><a href="${escape(link)}" style="display:inline-block;background:#5c2bd0;color:#fff;text-decoration:none;padding:14px 22px;border-radius:12px;font-weight:700">Track your order</a></p></div></div>`;
    const response = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify({ from, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return true;
  }

  const track = `${config.baseUrl}/track`;
  const wallet = (order) => [
    ['Wallet address', order.address],
    ...(order.tag ? [['Tag or memo', order.tag]] : []),
    ['Network', order.network],
  ];

  return {
    enabled,
    async paid(order) {
      const quantity = `${formatQuantity(order.finalQuantity)} ${order.coin.symbol}`;
      await send(order.email, `Order ${order.reference} confirmed`, [
        [`Thanks. Your payment is confirmed and we're preparing your ${order.coin.name}.`],
        ['Order reference', order.reference],
        ['Lookup code', order.lookupCode],
        ['You paid', formatCents(order.amountCents)],
        ['You’ll receive', quantity],
        ...wallet(order),
      ], track, `paid-${order.reference}`);
      await send(ops, `To send: ${quantity} for ${order.reference}`, [
        [`A ${order.live ? '' : 'TEST '}order has been paid. Check it in Stripe before you send anything.`],
        ['Order reference', order.reference],
        ['Paid', formatCents(order.amountCents)],
        ['Send', quantity],
        ...wallet(order),
      ], track, `ops-paid-${order.reference}`);
    },
    async sent(order) {
      await send(order.email, `Your ${order.coin.name} is on its way`, [
        [`We've sent your ${order.coin.name}. The network usually takes ${order.networkWait} to confirm it.`],
        ['Order reference', order.reference],
        ['Sent', `${formatQuantity(order.sentQuantity)} ${order.coin.symbol}`],
        ...wallet(order),
        ['Transaction ID', order.txHash],
      ], track, `sent-${order.reference}`);
    },
  };
}
