// The private page for running Southmint from a phone: the launch check, and orders to send.
// Nothing links here. It doesn't exist unless OPERATOR_KEY is set, and customers never have a login.

import { createHmac, randomBytes } from 'node:crypto';
import { HttpError, readBody, readCookies, send } from './http.js';
import { OrderError } from './orders.js';
import { sameText } from './secure.js';
import { createStripe } from './stripe.js';
import { lockedPage, operatorHome, operatorOrder } from './views/operator.js';

const HOURS = 12;

export function toCsv(orders) {
  // A leading =, +, - or @ would run as a formula if this file is opened in a spreadsheet.
  const cell = (value) => `"${String(value ?? '').replace(/^([=+\-@\t\r])/, "'$1").replace(/"/g, '""')}"`;
  const head = ['reference', 'live', 'paid_at', 'coin', 'quantity', 'usd_paid', 'usd_service_fee', 'usd_network_fee', 'rate_usd', 'network', 'address', 'tag', 'payment', 'delivery', 'transaction', 'first_name', 'last_name', 'birth_date', 'street', 'city', 'postcode', 'country', 'tax_country', 'tax_number'];
  const lines = orders.map((o) => {
    const b = o.buyer ?? {};
    return [o.reference, o.live, new Date(o.paidAt).toISOString(), o.coin.symbol, o.sentQuantity ?? o.finalQuantity, (o.amountCents / 100).toFixed(2), (o.serviceFeeCents / 100).toFixed(2), (o.networkFeeCents / 100).toFixed(2), o.finalRate, o.network, o.address, o.tag, o.payment, o.delivery, o.txHash, b.firstName, b.lastName, b.birthDate, b.street, b.city, b.postcode, b.country, b.taxCountry, b.taxNumber].map(cell).join(',');
  });
  return [head.join(','), ...lines].join('\n');
}

export function createOperator({ config, db, orders, market, fetchImpl, now, guard, visitorOf, sameOrigin, context, page, redirect, secure, notFound }) {
  const cookie = secure ? '__Host-southmint-operator' : 'southmint-operator';
  const sign = (until) => createHmac('sha256', config.operatorKey).update(`operator\0${until}`).digest('base64url');
  const unlocked = (request) => {
    const [until, signature] = (readCookies(request)[cookie] ?? '').split('.');
    return Number(until) > now() && sameText(signature ?? '', sign(until));
  };
  const remember = (response, value, seconds) => response.setHeader('Set-Cookie', `${cookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure ? '; Secure' : ''}`);

  async function readForm(request) {
    sameOrigin(request, /^application\/x-www-form-urlencoded\b/);
    return Object.fromEntries(new URLSearchParams((await readBody(request, 8192)).toString('utf8')));
  }

  /** Things only a running site can tell: does each connection really work? */
  async function connections() {
    const [stored, top, fx] = await Promise.all([db.get('SELECT 1 AS ok').then(() => true, () => false), market.top(), market.rates()]);
    const list = [
      { ok: stored, text: stored ? (db.remote ? 'Online database connected' : 'Orders are stored on this server') : 'The database isn’t answering. Check TURSO_DATABASE_URL and TURSO_AUTH_TOKEN' },
      { ok: top.coins.length > 0 && !top.stale, text: top.coins.length ? `Live prices loaded, starting with ${top.coins[0].name}` : 'Prices aren’t loading from CoinGecko' },
      { ok: Boolean(fx.source), text: fx.source ? `Exchange rates loaded from ${fx.source}` : 'Exchange rates aren’t loading' },
    ];
    if (config.stripe.secretKey) {
      try {
        const account = await createStripe({ secretKey: config.stripe.secretKey, fetchImpl }).getAccount();
        list.push({ ok: account.charges_enabled, text: account.charges_enabled ? 'Your Stripe account can take payments' : 'Your Stripe account can’t take payments yet' });
        const name = account.business_profile?.name;
        list.push({ ok: /southmint/i.test(name ?? ''), text: /southmint/i.test(name ?? '') ? 'Stripe shows customers the name Southmint' : `Stripe shows customers the name “${name ?? 'none'}”. Change it to Southmint` });
      } catch (error) {
        list.push({ ok: false, text: /^rk_/.test(config.stripe.secretKey) && [401, 403].includes(error.status) ? 'Your restricted Stripe key can’t read account details. Check in Stripe that payments are enabled' : `Stripe refused the key: ${error.message}` });
      }
    }
    if (!(config.market.key && config.market.paid)) list.push({ ok: false, text: 'CoinGecko isn’t on a paid plan, which it lists as the one with a commercial licence' });
    return list;
  }

  return async function handle(request, response, url) {
    if (!config.operatorKey) return notFound(request, response);
    const post = request.method === 'POST';
    if (!post && !['GET', 'HEAD'].includes(request.method)) throw new HttpError(405, 'Not allowed.');
    const show = async (content, status = 200) => page(request, response, await context(request), content, { status });
    const { pathname } = url;

    if (pathname === '/operator/unlock' && post) {
      const { key } = await readForm(request);
      await guard('operator', visitorOf(request), 8, 15 * 60_000, 'Too many attempts. Wait 15 minutes and try again.');
      if (!sameText(String(key ?? '').trim(), config.operatorKey)) return show(lockedPage(true), 401);
      const until = String(now() + HOURS * 3600_000);
      remember(response, `${until}.${sign(until)}`, HOURS * 3600);
      return redirect(response, '/operator');
    }
    if (!unlocked(request)) return show(lockedPage(false), pathname === '/operator' ? 200 : 401);

    if (pathname === '/operator/lock' && post) {
      await readForm(request);
      remember(response, '', 0);
      return redirect(response, '/operator');
    }
    if (pathname === '/operator' && !post) {
      if (config.payments.mode !== 'off') await orders.closeExpired().catch(() => {});
      const filter = ['to-send', 'held', 'sent', 'all'].includes(url.searchParams.get('show')) ? url.searchParams.get('show') : 'to-send';
      const [checks, list] = await Promise.all([connections(), orders.operator.list(filter).catch(() => [])]);
      return show(operatorHome({ config, checks, list, filter, freshKey: config.dataKeyProvided ? null : randomBytes(32).toString('base64') }));
    }
    if (pathname === '/operator/export' && !post) {
      const [from, to] = ['from', 'to'].map((name) => Date.parse(url.searchParams.get(name) ?? ''));
      if (!(from < to)) throw new HttpError(422, 'Choose a start date and a later end date.');
      return send(request, response, 200, 'text/csv; charset=utf-8', toCsv(await orders.operator.between(from, to)), { 'Cache-Control': 'private, no-store', 'Content-Disposition': 'attachment; filename="southmint-orders.csv"' });
    }
    const [, reference] = /^\/operator\/order\/([\w-]{5,30})$/.exec(pathname) ?? [];
    if (!reference) return notFound(request, response);
    if (post) {
      const form = await readForm(request);
      try {
        if (form.action === 'hold') await orders.operator.hold(reference, form.reason?.trim().slice(0, 200));
        else if (form.action === 'release') await orders.operator.release(reference);
        else if (form.action === 'sent') {
          if (form.confirmed !== 'yes') throw new OrderError('confirm', 'Tick the box to confirm you’ve sent the crypto.');
          await orders.operator.markSent(reference, form.tx?.trim(), form.quantity?.trim() || undefined);
        } else throw new HttpError(400, 'Unexpected request.');
      } catch (error) {
        if (!(error instanceof OrderError) || error.code === 'not_found') throw error;
        return show(operatorOrder(await orders.operator.show(reference), error.message), 422);
      }
      return redirect(response, `/operator/order/${reference}`);
    }
    return show(operatorOrder(await orders.operator.show(reference)));
  };
}
