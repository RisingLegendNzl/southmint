// A stand-in for the outside world: CoinGecko, the backup exchange rates, Stripe and Resend.
// It lives only in /test. The site itself has no demo mode and no way to fake a payment.

import { createHmac, randomBytes } from 'node:crypto';
import { backupRates, exchangeRates, marketRows } from './market.js';

export const WEBHOOK_SECRET = 'whsec_only_for_tests';

const reply = (body, status = 200, headers = { 'content-type': 'application/json' }) =>
  new Response(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), { status, headers });

export function createNetwork({ now = Date.now, logo = null } = {}) {
  const state = {
    coins: marketRows(),
    marketDown: false,
    mainRatesDown: false,
    allRatesDown: false,
    logosDown: false,
    stripeDown: false,
    livemode: false,
    payments: new Map(),
    keys: new Map(),
    calls: [],
    emails: [],
  };

  function readForm(body) {
    const out = {};
    for (const [path, value] of new URLSearchParams(body)) {
      const keys = path.replace(/\]/g, '').split('[');
      keys.reduce((node, key, i) => (node[key] = i === keys.length - 1 ? value : node[key] ?? {}), out);
    }
    return out;
  }

  function stripe(url, options) {
    if (state.stripeDown) return reply({ error: { message: 'Stripe is having problems', type: 'api_error' } }, 500);
    if (!/^Bearer (sk|rk)_/.test(options.headers.Authorization)) return reply({ error: { message: 'No API key' } }, 401);
    const path = url.pathname.replace('/v1', '');
    const params = options.body ? readForm(options.body) : {};
    state.calls.push({ method: options.method, path, params, headers: options.headers });

    if (path === '/account') return reply({ id: 'acct_test', country: 'NZ', charges_enabled: true, business_profile: { name: 'Legend' } });
    if (path === '/payment_intents' && options.method === 'POST') {
      // Real Stripe refuses these since its September 2026 version, so the stand-in does too.
      if (params.payment_method_types) return reply({ error: { type: 'invalid_request_error', message: 'The `payment_method_types` parameter is no longer supported.' } }, 400);
      if (params.allowed_payment_method_types && (params.automatic_payment_methods || params.excluded_payment_method_types || params.payment_method_configuration)) return reply({ error: { type: 'invalid_request_error', message: 'These parameters can’t be used together.' } }, 400);
      const key = options.headers['Idempotency-Key'];
      if (state.keys.has(key)) return reply(state.payments.get(state.keys.get(key)));
      const id = `pi_${randomBytes(10).toString('hex')}`;
      const payment = {
        id, object: 'payment_intent', amount: Number(params.amount), amount_received: 0, currency: params.currency, status: 'requires_payment_method',
        client_secret: `${id}_secret_${randomBytes(8).toString('hex')}`, livemode: state.livemode, metadata: params.metadata ?? {}, description: params.description,
        receipt_email: params.receipt_email ?? null, last_payment_error: null, cancellation_reason: null,
      };
      state.payments.set(id, payment);
      state.keys.set(key, id);
      return reply(payment);
    }
    const [, id, action] = /^\/payment_intents\/(\w+)(?:\/(\w+))?$/.exec(path) ?? [];
    const payment = state.payments.get(id);
    if (!payment) return reply({ error: { message: 'No such payment_intent', code: 'resource_missing' } }, 404);
    if (action === 'cancel') {
      if (['succeeded', 'canceled'].includes(payment.status)) return reply({ error: { message: 'Already finished', code: 'payment_intent_unexpected_state' } }, 400);
      Object.assign(payment, { status: 'canceled', cancellation_reason: params.cancellation_reason });
    }
    return reply(payment);
  }

  async function fetchImpl(input, options = {}) {
    const url = new URL(input);
    if (url.hostname === 'api.stripe.com') return stripe(url, { method: 'GET', headers: {}, ...options });
    if (url.hostname === 'api.resend.com') {
      state.emails.push(JSON.parse(options.body));
      return reply({ id: 'email_1' });
    }
    if (url.hostname === 'api.frankfurter.dev') return state.allRatesDown ? reply('down', 503) : reply(backupRates());
    if (url.hostname.endsWith('coingecko.com')) {
      if (url.pathname.startsWith('/coins/images/')) {
        if (state.logosDown) return reply('missing', 404);
        return logo ? logo(url) : reply(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'), 200, { 'content-type': 'image/png' });
      }
      if (url.pathname.endsWith('/exchange_rates')) return state.mainRatesDown || state.allRatesDown ? reply('down', 503) : reply(exchangeRates());
      if (url.pathname.endsWith('/coins/markets')) {
        if (state.marketDown) return reply({ status: { error_code: 429 } }, 429);
        return reply(state.coins.map((coin) => ({ ...coin, last_updated: coin.last_updated ?? new Date(now()).toISOString() })));
      }
    }
    throw new Error(`Unexpected request to ${url.hostname}`);
  }

  return {
    state,
    fetchImpl,
    setPrice(id, price) { state.coins.find((c) => c.id === id).current_price = price; },
    /** What a customer's bank decides. */
    settle(id, outcome = 'succeeded') {
      const payment = state.payments.get(id);
      if (outcome === 'succeeded') Object.assign(payment, { status: 'succeeded', amount_received: payment.amount, last_payment_error: null });
      else if (outcome === 'processing') payment.status = 'processing';
      else Object.assign(payment, { status: 'requires_payment_method', last_payment_error: { type: 'card_error', code: 'card_declined', decline_code: outcome, message: 'Your card was declined.' } });
      return payment;
    },
    /** A webhook request exactly as Stripe would sign it. */
    webhook(type, object, { secret = WEBHOOK_SECRET, id = `evt_${randomBytes(8).toString('hex')}`, at = now() } = {}) {
      const body = JSON.stringify({ id, object: 'event', type, livemode: state.livemode, data: { object } });
      const timestamp = Math.floor(at / 1000);
      const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
      return { id, body, headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` } };
    },
  };
}
