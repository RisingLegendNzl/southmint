// A small Stripe client. Only the calls Southmint needs, made from the server with the secret key.
// Card details never pass through here: the customer's browser sends them straight to Stripe.

import { createHmac, timingSafeEqual } from 'node:crypto';

export const STRIPE_API_VERSION = '2026-12-16.endive';
export const STRIPE_JS_URL = 'https://js.stripe.com/endive/stripe.js';

export class StripeError extends Error {
  constructor(message, { status = 0, code = null, type = null } = {}) {
    super(message);
    Object.assign(this, { name: 'StripeError', status, code, type });
  }
}

/** { metadata: { a: 1 }, list: ['x'] } -> metadata[a]=1&list[0]=x */
export function encodeForm(value, prefix = '', out = new URLSearchParams()) {
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || item === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof item === 'object') encodeForm(item, name, out);
    else out.append(name, String(item));
  }
  return out;
}

export function createStripe({ secretKey, fetchImpl = fetch, retryDelayMs = 400 }) {
  async function request(method, path, params, idempotencyKey) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** attempt));
      let response;
      try {
        response = await fetchImpl(`https://api.stripe.com/v1${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Stripe-Version': STRIPE_API_VERSION,
            ...(method === 'POST' && { 'Content-Type': 'application/x-www-form-urlencoded' }),
            ...(idempotencyKey && { 'Idempotency-Key': idempotencyKey }),
          },
          body: method === 'POST' ? encodeForm(params ?? {}).toString() : undefined,
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        lastError = new StripeError(`Couldn't reach Stripe: ${error.message}`);
        continue;
      }
      const body = await response.json().catch(() => null);
      if (response.ok && body) return body;
      const detail = body?.error ?? {};
      lastError = new StripeError(detail.message ?? `Stripe answered with HTTP ${response.status}`, { status: response.status, code: detail.code, type: detail.type });
      // Only repeat calls that are safe to repeat: reads, or writes carrying an idempotency key.
      const transient = response.status === 429 || response.status >= 500 || (response.status === 409 && detail.code === 'lock_timeout');
      if (!transient || (method === 'POST' && !idempotencyKey)) break;
    }
    throw lastError;
  }

  return {
    createPayment: (params, idempotencyKey) => request('POST', '/payment_intents', params, idempotencyKey),
    getPayment: (id) => request('GET', `/payment_intents/${encodeURIComponent(id)}`),
    cancelPayment: (id, reason) => request('POST', `/payment_intents/${encodeURIComponent(id)}/cancel`, { cancellation_reason: reason }, `cancel-${id}`),
    getAccount: () => request('GET', '/account'),
  };
}

/** Checks that a webhook really came from Stripe and is recent. Returns the parsed event, or null. */
export function readWebhook(rawBody, signatureHeader, secret, { now = Date.now(), toleranceSeconds = 300 } = {}) {
  if (!secret || typeof signatureHeader !== 'string') return null;
  const parts = signatureHeader.split(',').map((part) => part.trim().split('='));
  const timestamp = parts.find(([key]) => key === 't')?.[1];
  const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value ?? '');
  if (!/^\d+$/.test(timestamp ?? '') || !signatures.length) return null;
  if (Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds) return null;

  const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  const genuine = signatures.some((signature) => {
    const given = Buffer.from(signature, 'hex');
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!genuine) return null;
  try {
    return JSON.parse(rawBody.toString('utf8'));
  } catch {
    return null;
  }
}
