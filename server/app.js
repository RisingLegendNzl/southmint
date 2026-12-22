// Routes and security rules. Every page and every API call goes through handle() below.

import { STRIPE_JS_URL, readWebhook } from './stripe.js';
import { OrderError } from './orders.js';
import { checkAddress } from './networks.js';
import { HttpError, clientAddress, createLimiter, readBody, readCookies, send } from './http.js';
import { newToken, parseReference, sameText } from './secure.js';
import { isCurrency } from '../public/js/shared/money.js';
import { FALLBACK_COLOURS } from '../config/coins.js';
import { fallbackLogo } from './views/art.js';
import { createOperator } from './operator.js';
import { layout } from './views/layout.js';
import { coinsPage, homePage } from './views/home.js';
import { buyPage } from './views/buy.js';
import { orderBody, orderPage, orderStamp, payPage, trackPage } from './views/order.js';
import { messagePage, privacyPage, riskPage, termsPage } from './views/legal.js';

const MINUTE = 60_000;

const BASE_POLICY = {
  'default-src': "'none'",
  'script-src': "'self'",
  'style-src': "'self'",
  'img-src': "'self' data:",
  'font-src': "'self'",
  'connect-src': "'self'",
  'manifest-src': "'self'",
  'form-action': "'self'",
  'base-uri': "'none'",
  'frame-ancestors': "'none'",
};
// The payment page is the only one allowed to load anything from outside, and only from Stripe.
const PAY_POLICY = {
  ...BASE_POLICY,
  'script-src': "'self' https://js.stripe.com https://*.js.stripe.com",
  'frame-src': 'https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com',
  'connect-src': "'self' https://api.stripe.com",
  'img-src': "'self' data: https://*.stripe.com",
};
const policy = (rules, secure) => [...Object.entries(rules).map(([name, value]) => `${name} ${value}`), ...(secure ? ['upgrade-insecure-requests'] : [])].join('; ');

export function createApp({ config, db, vault, market, fetchImpl = fetch, orders, assets, log = () => {}, now = Date.now }) {
  const limiter = createLimiter(now);
  const secure = config.baseUrl.startsWith('https://');
  const origin = new URL(config.baseUrl).origin;
  const sessionCookie = secure ? '__Host-southmint' : 'southmint';
  const mode = config.payments.mode;

  /* ---------- sessions: a random cookie that lets a browser reopen its own orders ---------- */

  const sessionOf = (request) => {
    const value = readCookies(request)[sessionCookie];
    return /^[\w-]{43}$/.test(value ?? '') ? value : null;
  };
  const setSession = (response, session) =>
    response.setHeader('Set-Cookie', `${sessionCookie}=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}${secure ? '; Secure' : ''}`);

  /* ---------- answers ---------- */

  function json(request, response, status, body) {
    send(request, response, status, 'application/json; charset=utf-8', JSON.stringify(body), { 'Cache-Control': 'no-store' });
  }

  async function context(request) {
    const [top, fx] = await Promise.all([market.top(), market.rates()]);
    const wanted = readCookies(request).southmint_currency;
    const currency = isCurrency(wanted) && fx.rates[wanted] ? wanted : 'USD';
    return { config, assets, mode, market: top, rates: fx.rates, currency, year: new Date(now()).getUTCFullYear() };
  }

  function page(request, response, ctx, content, { status = 200, pay = false } = {}) {
    if (pay) response.setHeader('Content-Security-Policy', policy(PAY_POLICY, secure));
    if (content.noindex) response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    send(request, response, status, 'text/html; charset=utf-8', String(layout(ctx, content)), {
      'Cache-Control': content.noindex ? 'private, no-store' : 'private, no-cache',
    });
  }

  function redirect(response, location, status = 303) {
    response.statusCode = status;
    response.setHeader('Location', location);
    response.setHeader('Cache-Control', 'no-store');
    response.end();
  }

  const notFound = async (request, response) =>
    page(request, response, await context(request), messagePage({ title: 'We can’t find that page', text: 'The link may be old, or the address may have a typo in it.' }), { status: 404 });

  function limit(request, name, max, windowMs, message = 'You’re doing that a lot. Wait a few minutes and try again.') {
    if (!limiter.take(`${name}:${clientAddress(request, config.trustProxy)}`, max, windowMs)) throw new HttpError(429, message);
  }

  /** For the limits that protect orders. Kept in the database, so they hold across every copy of the site. */
  const attemptKey = (name, who) => vault.hash('attempt', `${name}\0${who}`);
  async function guard(name, who, max, windowMs, message) {
    const key = attemptKey(name, who);
    const allowed = await db.transaction(async (tx) => {
      const { n } = await tx.get('SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND at > ?', key, now() - windowMs);
      if (n >= max) return false;
      await tx.run('INSERT INTO attempts (key, at) VALUES (?, ?)', key, now());
      return true;
    });
    if (!allowed) throw new HttpError(429, message);
  }
  const visitorOf = (request) => clientAddress(request, config.trustProxy);

  /** API calls that change something must come from our own pages. */
  function sameOrigin(request, type = /^application\/json\b/) {
    const site = request.headers['sec-fetch-site'];
    const from = request.headers.origin;
    if ((site && site !== 'same-origin') || (from && from !== origin && from !== `http://${request.headers.host}` && from !== `https://${request.headers.host}`)) {
      throw new HttpError(403, 'That request didn’t come from Southmint.');
    }
    if (!type.test(request.headers['content-type'] ?? '')) throw new HttpError(415, 'Unexpected request format.');
  }

  async function readJson(request) {
    sameOrigin(request);
    try {
      const body = JSON.parse((await readBody(request, 16_384)).toString('utf8'));
      if (body && typeof body === 'object' && !Array.isArray(body)) return body;
    } catch (error) {
      if (error instanceof HttpError) throw error;
    }
    throw new HttpError(400, 'Unexpected request format.');
  }

  /* ---------- pages ---------- */

  const simple = { '/': homePage, '/terms': termsPage, '/privacy': privacyPage, '/risk': riskPage };

  async function showBuy(request, response, url, coinId) {
    const ctx = await context(request);
    const found = ctx.market.coins.find((c) => c.id === coinId);
    if (!ctx.market.coins.length) {
      return page(request, response, ctx, messagePage({ title: 'Live prices aren’t loading right now', text: 'We only sell at a live price, so buying is paused. Try again in a minute.', action: [`/buy/${encodeURIComponent(coinId)}`, 'Try again'] }), { status: 503 });
    }
    if (!found || !found.supported) {
      return page(request, response, ctx, messagePage({ title: 'That coin isn’t available', text: 'We only sell coins that are in the top ten by market value right now, so the list changes from time to time.', action: ['/buy', 'See today’s top ten'] }), { status: 404 });
    }
    const amount = url.searchParams.get('amount');
    return page(request, response, ctx, buyPage(ctx, found, /^\d{1,6}(\.\d{1,2})?$/.test(amount ?? '') ? amount : null));
  }

  async function showPay(request, response, reference) {
    const session = sessionOf(request);
    const order = await orders.visibleOrder(reference, session);
    if (!order) return redirect(response, `/track?ref=${encodeURIComponent(parseReference(reference) ?? '')}`);
    if (order.payment_status !== 'awaiting' || mode === 'off') return redirect(response, `/order/${order.reference}`);
    const { order: current, clientSecret } = await orders.paymentDetails(order);
    if (!clientSecret) return redirect(response, `/order/${order.reference}`);
    const ctx = await context(request);
    return page(request, response, ctx, payPage(ctx, orders.view(current), clientSecret, STRIPE_JS_URL), { pay: true });
  }

  async function showOrder(request, response, url, reference) {
    const session = sessionOf(request);
    let order = await orders.visibleOrder(reference, session);
    if (!order) {
      const ctx = await context(request);
      return page(request, response, ctx, trackPage(ctx, { reference: parseReference(reference) ?? '', asked: true }));
    }
    // Stripe adds payment details to the address when it sends people back. They prove nothing, so they're
    // ignored and dropped from the address bar. What counts is what Stripe tells our server.
    if (url.search) return redirect(response, `/order/${order.reference}`);
    order = await refresh(order);
    const ctx = await context(request);
    return page(request, response, ctx, orderPage(ctx, orders.view(order)));
  }

  /** Asks Stripe for the latest on an unfinished payment. Limited, so refreshing can't flood Stripe. */
  async function refresh(order) {
    if (!['awaiting', 'processing'].includes(order.payment_status) || mode === 'off') return order;
    if (!limiter.take(`sync:${order.id}`, 5, 10_000)) return order;
    return Promise.resolve(orders.expire(order)).then((current) => (current.payment_status === 'awaiting' || current.payment_status === 'processing' ? orders.syncFromStripe(current) : current)).catch((error) => {
      log('warn', `Couldn't check ${order.reference} with Stripe: ${error.message}`);
      return order;
    });
  }

  /* ---------- API ---------- */

  async function api(request, response, url) {
    const { pathname } = url;
    const method = request.method;

    if (pathname === '/api/stripe/webhook' && method === 'POST') return webhook(request, response);

    if (pathname === '/api/market' && method === 'GET') {
      limit(request, 'market', 60, MINUTE);
      const [top, fx] = await Promise.all([market.top(), market.rates()]);
      return json(request, response, 200, {
        at: top.at, stale: top.stale, rates: fx.rates,
        coins: top.coins.map(({ id, name, symbol, price, change24h, supported }) => ({ id, name, symbol, price, change24h, supported })),
      });
    }

    if (pathname === '/api/check-address' && method === 'POST') {
      limit(request, 'address', 60, MINUTE);
      const { coin, network, address } = await readJson(request);
      const result = checkAddress(String(coin ?? ''), network ? String(network) : null, address);
      return json(request, response, 200, { ok: result.ok, reason: result.reason, network: result.network, matches: result.matches, tag: result.tag, needsNetwork: result.needsNetwork, wrongNetwork: result.wrongNetwork });
    }

    if (pathname === '/api/orders' && method === 'POST') {
      if (mode !== 'off') await guard('order', visitorOf(request), 20, 60 * MINUTE, 'You’ve started a lot of orders in the past hour. Wait a while and try again.');
      const input = await readJson(request);
      const session = sessionOf(request) ?? newToken();
      setSession(response, session);
      const { reference } = await orders.create(input, { session, country: request.headers[config.compliance.countryHeader] });
      return json(request, response, 201, { next: `/pay/${reference}` });
    }

    if (pathname === '/api/orders/lookup' && method === 'POST') {
      const { reference, code } = await readJson(request);
      const blocked = 'Too many attempts. Wait an hour and try again, or contact support.';
      await guard('lookup', visitorOf(request), 15, 15 * MINUTE, blocked);
      const target = parseReference(reference) ?? 'none';
      await guard('lookup-order', target, 10, 60 * MINUTE, blocked);
      const session = sessionOf(request) ?? newToken();
      const found = await orders.lookup(reference, code, session);
      await db.run('DELETE FROM attempts WHERE key = ?', attemptKey('lookup-order', target));
      setSession(response, session);
      return json(request, response, 200, { next: `/order/${found}` });
    }

    const match = /^\/api\/orders\/([\w-]{5,30})(\/cancel|\/body)?$/.exec(pathname);
    if (match) {
      limit(request, 'status', 120, MINUTE);
      const order = await orders.visibleOrder(match[1], sessionOf(request));
      if (!order) throw new HttpError(404, 'We can’t show that order. Look it up again with your reference and lookup code.');
      if (match[2] === '/cancel' && method === 'POST') {
        sameOrigin(request);
        await orders.cancel(order);
        return json(request, response, 200, { next: `/order/${order.reference}` });
      }
      if (method === 'GET') {
        const current = orders.view(await refresh(order));
        if (match[2] === '/body') {
          return send(request, response, 200, 'text/html; charset=utf-8', String(orderBody(await context(request), current)), { 'Cache-Control': 'private, no-store' });
        }
        return json(request, response, 200, { payment: current.payment, delivery: current.delivery, stamp: orderStamp(current) });
      }
    }
    if (pathname === '/api/cron' && method === 'GET') {
      if (!config.cronSecret || !sameText(request.headers.authorization ?? '', `Bearer ${config.cronSecret}`)) throw new HttpError(404, 'Not found.');
      return json(request, response, 200, { closed: mode === 'off' ? 0 : await orders.closeExpired() });
    }
    throw new HttpError(404, 'Not found.');
  }

  async function webhook(request, response) {
    const body = await readBody(request, 512_000);
    const event = readWebhook(body, request.headers['stripe-signature'], config.stripe.webhookSecret, { now: now() });
    if (!event?.id || !event.type || mode === 'off') {
      log('warn', 'Refused a webhook that didn’t carry a valid Stripe signature');
      throw new HttpError(400, 'Invalid signature.');
    }
    const outcome = await orders.applyEvent(event); // if this throws we answer 500 and Stripe sends it again
    log('info', `Stripe event ${event.type}: ${outcome}`);
    return json(request, response, 200, { received: true });
  }

  /* ---------- logos and small files ---------- */

  async function showLogo(request, response, coinId) {
    const logo = await market.logo(coinId);
    if (!logo) {
      const coin = (await market.top()).coins.find((c) => c.id === coinId);
      if (!coin) throw new HttpError(404, 'We don’t have that logo.');
      // Kept only briefly, so the real logo takes over as soon as it can be loaded.
      return send(request, response, 200, 'image/svg+xml', fallbackLogo(coin.symbol, FALLBACK_COLOURS[coin.id]), { 'Cache-Control': 'public, max-age=60' });
    }
    return send(request, response, 200, logo.type, logo.body, { 'Cache-Control': 'public, max-age=86400' });
  }

  async function sitemap(request, response) {
    const { coins } = await market.top();
    const paths = ['/', '/buy', ...coins.filter((c) => c.supported).map((c) => `/buy/${c.id}`), '/track', '/terms', '/privacy', '/risk'];
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((p) => `<url><loc>${config.baseUrl}${p}</loc></url>`).join('')}</urlset>`;
    send(request, response, 200, 'application/xml; charset=utf-8', body, { 'Cache-Control': 'public, max-age=3600' });
  }

  const manifest = JSON.stringify({
    name: 'Southmint', short_name: 'Southmint', description: 'Crypto, made simple.', start_url: '/', display: 'browser', background_color: '#ffffff', theme_color: '#5c2bd0',
    icons: [
      { src: '/img/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/img/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/img/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  });

  const operator = createOperator({ config, db, orders, market, fetchImpl, now, guard, visitorOf, sameOrigin, context, page, redirect, secure, notFound });

  /* ---------- every request ---------- */

  async function route(request, response) {
    const url = new URL(request.url, 'http://southmint.local');
    const { pathname } = url;

    if (secure && config.trustProxy && request.headers['x-forwarded-proto'] === 'http' && pathname !== '/healthz') return redirect(response, config.baseUrl + request.url, 308);
    if (pathname.startsWith('/api/')) return api(request, response, url);
    if (pathname === '/operator' || pathname.startsWith('/operator/')) return operator(request, response, url);
    if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');

    if (pathname === '/healthz') {
      await db.get('SELECT 1');
      return json(request, response, 200, { ok: true });
    }
    if (assets.serve(request, response, pathname, url.searchParams)) return undefined;
    if (pathname === '/robots.txt') return send(request, response, 200, 'text/plain; charset=utf-8', `User-agent: *\nDisallow: /api/\nDisallow: /order/\nDisallow: /pay/\nSitemap: ${config.baseUrl}/sitemap.xml\n`);
    if (pathname === '/sitemap.xml') return sitemap(request, response);
    if (pathname === '/site.webmanifest') return send(request, response, 200, 'application/manifest+json', manifest, { 'Cache-Control': 'public, max-age=86400' });

    if (pathname.length > 1 && pathname.endsWith('/')) return redirect(response, pathname.replace(/\/+$/, '') + url.search, 308);
    if (Object.hasOwn(simple, pathname)) {
      const ctx = await context(request);
      return page(request, response, ctx, simple[pathname](ctx));
    }
    if (pathname === '/buy') {
      const wanted = url.searchParams.get('coin');
      if (wanted && /^[a-z0-9._-]{1,80}$/.test(wanted)) {
        const amount = url.searchParams.get('amount') ?? '';
        return redirect(response, `/buy/${wanted}${/^\d{1,6}(\.\d{1,2})?$/.test(amount) ? `?amount=${amount}` : ''}`);
      }
      const ctx = await context(request);
      return page(request, response, ctx, coinsPage(ctx));
    }
    if (pathname === '/track') {
      const ctx = await context(request);
      return page(request, response, ctx, trackPage(ctx, { reference: parseReference(url.searchParams.get('ref')) ?? '' }));
    }
    const [, section, id, extra] = pathname.split('/');
    if (id && !extra && /^[\w.-]{1,80}$/.test(id)) {
      if (section === 'buy') return showBuy(request, response, url, id);
      if (section === 'logo') return showLogo(request, response, id);
      if (section === 'pay') return showPay(request, response, id);
      if (section === 'order') return showOrder(request, response, url, id);
    }
    return notFound(request, response);
  }

  return async function handle(request, response) {
    response.setHeader('Content-Security-Policy', policy(BASE_POLICY, secure));
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    try {
      await route(request, response);
    } catch (error) {
      if (response.headersSent) return response.destroy();
      const known = error instanceof HttpError || error instanceof OrderError;
      const status = known ? error.status : 500;
      if (!known) log('error', `${request.method} ${request.url.split('?')[0]}: ${error.stack ?? error}`);
      const message = known ? error.message : 'Something went wrong on our side. You haven’t been charged. Try again in a moment.';
      if (request.url.startsWith('/api/')) {
        return json(request, response, status, { error: { code: error.code ?? 'error', message, field: error.field, ...(error instanceof OrderError ? error.extra : {}) } });
      }
      const ctx = await context(request).catch(() => null);
      if (!ctx) return send(request, response, status, 'text/plain; charset=utf-8', message);
      return page(request, response, ctx, messagePage({ title: status === 500 ? 'Something went wrong' : 'We couldn’t do that', text: message }), { status });
    }
    return undefined;
  };
}
