// Everything that can happen to an order. The rules that matter most:
//  1. Amounts are worked out here from a fresh price. Nothing the browser says about money is trusted.
//  2. An order is only marked paid after Stripe confirms it, by signed webhook or a direct server check.
//  3. Each Stripe event is applied once, in the same database transaction as the change it causes.

import fs from 'node:fs';
import { computeQuote, parseAmount, quantityDrift } from '../public/js/shared/quote.js';
import { formatCents } from '../public/js/shared/money.js';
import { NETWORKS } from '../config/coins.js';
import { checkAddress, checkTag, coinSupport, networkLabel } from './networks.js';
import { readBuyerDetails } from './buyer.js';
import { newLookupCode, newReference, parseLookupCode, parseReference, sameText } from './secure.js';
import { StripeError } from './stripe.js';

const DAY = 24 * 3600_000;
const ACCESS_DAYS = 7;
const PRICE_MOVE_LIMIT = 0.01;

/** A problem the customer can understand. `status` is the HTTP status to answer with. */
export class OrderError extends Error {
  constructor(code, message, { status = 422, field, ...extra } = {}) {
    super(message);
    Object.assign(this, { name: 'OrderError', code, status, field, extra });
  }
}

const DECLINES = {
  insufficient_funds: 'The card doesn’t have enough available funds.',
  expired_card: 'That card has expired.',
  incorrect_cvc: 'The security code didn’t match the card.',
  incorrect_number: 'The card number isn’t right.',
  authentication_required: 'Your bank needed an extra check that wasn’t completed.',
  payment_intent_authentication_failure: 'Your bank’s security check wasn’t completed.',
  processing_error: 'Something went wrong while the payment was processing.',
};
export const declineMessage = (error) =>
  DECLINES[error?.decline_code] ?? DECLINES[error?.code] ?? 'Your bank declined the payment. It can tell you why.';

export function createOrders({ config, db, vault, market, stripe, mailer, now = Date.now, log = () => {} }) {
  const live = config.payments.mode === 'live';
  const note = (db, orderId, kind, detail = null) => db.run('INSERT INTO order_events (order_id, at, kind, detail) VALUES (?, ?, ?, ?)', orderId, now(), kind, detail);
  const byReference = (reference) => db.get('SELECT * FROM orders WHERE reference = ?', reference);
  const byId = (db, id) => db.get('SELECT * FROM orders WHERE id = ?', id);

  function blockedAddresses() {
    if (!config.compliance.blockedAddressFile) return new Set();
    // Read on every order so that updates apply straight away. A missing file stops sales, on purpose.
    const lines = fs.readFileSync(config.compliance.blockedAddressFile, 'utf8').split(/\r?\n/);
    return new Set(lines.map((line) => line.replace(/#.*/, '').trim().toLowerCase()).filter(Boolean));
  }

  /* ---------- who may see an order ---------- */

  const sessionHash = (session) => vault.hash('session', session);

  async function grantAccess(db, orderId, session) {
    await db.run('INSERT OR REPLACE INTO order_access (order_id, session_hash, expires_at) VALUES (?, ?, ?)', orderId, sessionHash(session), now() + ACCESS_DAYS * DAY);
  }

  async function visibleOrder(rawReference, session) {
    const reference = parseReference(rawReference);
    if (!reference || !session) return null;
    return (await db.get(
      `SELECT o.* FROM orders o JOIN order_access a ON a.order_id = o.id
       WHERE o.reference = ? AND a.session_hash = ? AND a.expires_at > ?`,
      reference, sessionHash(session), now(),
    )) ?? null;
  }

  /** Order reference + lookup code. Says the same thing whichever one is wrong. */
  async function lookup(rawReference, rawCode, session) {
    const reference = parseReference(rawReference);
    const code = parseLookupCode(rawCode);
    const order = reference ? await byReference(reference) : null;
    const expected = order ? vault.open(order.code_sealed, order.reference) : 'XXXX-XXXX';
    const matches = sameText(expected, code ?? '----XXXXX');
    if (!order || !code || !matches) {
      throw new OrderError('not_found', 'We couldn’t find an order with that reference and lookup code. Check both and try again.', { status: 404 });
    }
    await grantAccess(db, order.id, session);
    return order.reference;
  }

  /* ---------- quotes ---------- */

  async function quote({ coinId, networkId, amountCents }) {
    const coin = await market.freshPrice(coinId);
    if (!coin) throw new OrderError('price_unavailable', 'We can’t get a live price for this coin right now. Try again in a minute.', { status: 503 });
    const result = computeQuote({ amountCents, priceUsd: coin.price, feeBps: config.pricing.feeBps, networkFeeCents: NETWORKS[networkId].networkFeeUsdCents });
    if (!result) throw new OrderError('amount', 'That amount is too small to cover the fees.', { field: 'amount' });
    return { ...result, rate: coin.price, coin };
  }

  /* ---------- creating an order ---------- */

  // One order at a time per browser, so two identical requests can't race each other.
  const queues = new Map();
  function inTurn(key, work) {
    const next = (queues.get(key) ?? Promise.resolve()).then(work, work);
    queues.set(key, next);
    const tidy = () => { if (queues.get(key) === next) queues.delete(key); };
    next.then(tidy, tidy);
    return next;
  }

  function checkInput(input) {
    const { minCents, maxCents } = config.limits;
    const support = coinSupport(input.coin);
    if (!support) throw new OrderError('coin', 'This coin isn’t available to buy right now.', { field: 'coin' });

    const amountCents = parseAmount(input.amount);
    if (amountCents === null) throw new OrderError('amount', 'Enter an amount in US dollars, like 100.', { field: 'amount' });
    if (amountCents < minCents) throw new OrderError('amount', `The smallest order is ${formatCents(minCents, { trim: true })}.`, { field: 'amount' });
    if (amountCents > maxCents) throw new OrderError('amount', `The largest order is ${formatCents(maxCents, { trim: true })}.`, { field: 'amount' });

    const wallet = checkAddress(input.coin, input.network || null, input.address);
    if (!wallet.ok) throw new OrderError('address', wallet.reason, { field: wallet.needsNetwork ? 'network' : 'address' });

    const tag = checkTag(input.coin, input.tag);
    if (!tag.ok) throw new OrderError('tag', tag.reason, { field: 'tag' });
    if (wallet.tag && tag.tag && wallet.tag !== tag.tag) {
      throw new OrderError('tag', `That address already includes the tag ${wallet.tag}. Clear this box or use the same number.`, { field: 'tag' });
    }

    const email = String(input.email ?? '').trim();
    if (email && !/^[^\s@,;<>"]{1,64}@[^\s@,;<>"]{1,190}\.[^\s@,;<>".]{2,}$/.test(email)) {
      throw new OrderError('email', 'That email address doesn’t look right. Fix it, or leave the box empty.', { field: 'email' });
    }

    if (input.accepted !== true) throw new OrderError('accepted', 'Tick the box to confirm before you continue.', { field: 'accepted' });

    let buyer = null;
    if (config.compliance.buyerDetails === 'collect') {
      const result = readBuyerDetails(input.buyer, now());
      if (!result.ok) {
        const [field, message] = Object.entries(result.errors)[0];
        throw new OrderError('buyer', message, { field, errors: result.errors });
      }
      buyer = result.details;
    }
    return { amountCents, network: wallet.network, address: wallet.address, tag: wallet.tag ?? tag.tag, email: email || null, buyer };
  }

  async function checkWalletLimit(db, addressHash, amountCents) {
    const { walletCents, walletDays } = config.limits;
    const { used } = await db.get(
      `SELECT COALESCE(SUM(amount_cents), 0) AS used FROM orders
       WHERE address_hash = ? AND created_at > ? AND payment_status IN ('awaiting', 'processing', 'paid', 'disputed')`,
      addressHash, now() - walletDays * DAY,
    );
    if (used + amountCents > walletCents) {
      const left = Math.max(0, walletCents - used);
      throw new OrderError('wallet_limit', left >= config.limits.minCents
        ? `This wallet can receive up to ${formatCents(walletCents, { trim: true })} every ${walletDays} days. You can still buy ${formatCents(left, { trim: true })}.`
        : `This wallet has reached its limit of ${formatCents(walletCents, { trim: true })} every ${walletDays} days.`, { field: 'amount' });
    }
  }

  const create = (input, visitor) => inTurn(visitor.session, () => createNow(input, visitor));

  /** The same submission again. If its payment is still being set up elsewhere, give that a moment. */
  async function repeated(order) {
    for (let tries = 0; tries < 12 && order.payment_status === 'awaiting' && !order.payment_intent; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      order = await byId(db, order.id);
    }
    if (order.payment_status === 'awaiting' && !order.payment_intent) throw new OrderError('payment_start', 'We couldn’t open the payment page, and you haven’t been charged. Try again in a moment.', { status: 502 });
    return { reference: order.reference, repeated: true };
  }

  async function createNow(input, { session, country }) {
    if (config.payments.mode === 'off') throw new OrderError('payments_off', 'Southmint isn’t open for orders yet, so nothing can be bought or charged.', { status: 503 });
    const { countries } = config.compliance;
    if (countries.length && !countries.includes(String(country ?? '').toUpperCase())) {
      throw new OrderError('country', 'We can’t sell to customers in your country yet.', { status: 403 });
    }

    // The same submission sent twice (a double click, a retry) returns the same order.
    if (!/^[A-Za-z0-9-]{16,64}$/.test(input.requestId ?? '')) throw new OrderError('request', 'Reload the page and try again.');
    const requestKey = vault.hash('request', `${session}\0${input.requestId}`);
    const existing = await db.get('SELECT * FROM orders WHERE request_key = ?', requestKey);
    if (existing) return repeated(existing);

    const details = checkInput(input);
    if (blockedAddresses().has(details.address.toLowerCase())) throw new OrderError('address', 'We can’t send to that address.', { field: 'address' });

    // Going back to change an order replaces the unpaid one, so it doesn't count twice.
    await cancelUnpaidFor(session, requestKey);
    const addressHash = vault.hash('address', `${details.address.toLowerCase()}\0${details.tag ?? ''}`);

    // Unpaid orders whose time has run out shouldn't use up this wallet's limit.
    const lapsed = await db.all("SELECT * FROM orders WHERE address_hash = ? AND payment_status = 'awaiting' AND delivery_status = 'none' AND expires_at < ?", addressHash, now());
    for (const old of lapsed) await closeUnpaid(old, 'abandoned').catch((error) => log('warn', `Couldn't expire ${old.reference}: ${error.message}`));

    const fresh = await quote({ coinId: input.coin, networkId: details.network, amountCents: details.amountCents });
    if (input.expectedQuantity && quantityDrift(input.expectedQuantity, fresh.quantity) > PRICE_MOVE_LIMIT) {
      throw new OrderError('price_moved', 'The price moved while you were here. Check the new estimate, then continue.', { status: 409, price: fresh.rate, quantity: fresh.quantity });
    }

    const reference = newReference();
    const code = newLookupCode();
    const createdAt = now();
    const order = await db.transaction(async (db) => {
      await checkWalletLimit(db, addressHash, details.amountCents); // checked and saved together, so it can't be raced
      const { lastInsertRowid } = await db.run(
        `INSERT INTO orders (reference, request_key, live, coin_id, coin_name, coin_symbol, network, amount_cents, service_fee_cents, network_fee_cents,
           net_cents, quoted_rate, estimated_quantity, address_sealed, address_hash, tag_sealed, email_sealed, buyer_sealed, code_sealed,
           payment_status, terms_version, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting', ?, ?, ?)`,
        reference, requestKey, live ? 1 : 0, fresh.coin.id, fresh.coin.name, fresh.coin.symbol, details.network, fresh.amountCents, fresh.serviceFeeCents,
        fresh.networkFeeCents, fresh.netCents, String(fresh.rate), fresh.quantity, vault.seal(details.address, reference), addressHash,
        vault.seal(details.tag, reference), vault.seal(details.email, reference), vault.seal(details.buyer && JSON.stringify(details.buyer), reference),
        vault.seal(code, reference), config.termsVersion, createdAt, createdAt + config.payWindowMinutes * 60_000,
      );
      const id = Number(lastInsertRowid);
      await grantAccess(db, id, session);
      await note(db, id, 'created');
      return byId(db, id);
    }).catch(async (error) => {
      // Another copy of the site may have just saved the same submission. If so, that's the order.
      const twin = await db.get('SELECT * FROM orders WHERE request_key = ?', requestKey);
      if (!twin) throw error;
      return { twin };
    });
    if (order.twin) return repeated(order.twin);

    try {
      const payment = await stripe.createPayment({
        amount: order.amount_cents,
        currency: 'usd', // always. The display currency never reaches this file.
        allowed_payment_method_types: ['card'], // card, plus Apple Pay and Google Pay where the device has them
        payment_method_options: { card: { request_three_d_secure: config.stripe.threeDSecure } },
        description: `Cryptocurrency purchase: ${order.coin_name} (${order.coin_symbol}), order ${order.reference}`,
        statement_descriptor_suffix: 'CRYPTO',
        receipt_email: details.email ?? undefined,
        metadata: { order_reference: order.reference, product: 'cryptocurrency', coin: order.coin_symbol, network: order.network },
      }, `order-${order.reference}`);
      await db.run('UPDATE orders SET payment_intent = ? WHERE id = ?', payment.id, order.id);
    } catch (error) {
      log('error', `Stripe couldn't start payment for ${order.reference}: ${error.message}`);
      await db.run("UPDATE orders SET payment_status = 'cancelled' WHERE id = ?", order.id);
      await note(db, order.id, 'payment_not_started', String(error.message ?? '').slice(0, 300)); // only the operator sees this
      throw new OrderError('payment_start', 'We couldn’t open the payment page, and you haven’t been charged. Try again in a moment.', { status: 502 });
    }
    return { reference: order.reference };
  }

  /* ---------- payment results ---------- */

  /** Applies what Stripe says about a payment. Safe to call any number of times, in any order. */
  async function applyPayment(payment, event = null) {
    const order = await db.get('SELECT * FROM orders WHERE payment_intent = ?', payment.id)
      ?? (payment.metadata?.order_reference ? await byReference(payment.metadata.order_reference) : null);
    if (!order) return 'unknown';
    if (order.payment_intent && order.payment_intent !== payment.id) return 'unknown';

    const mismatches = [
      payment.currency !== 'usd' && `currency ${payment.currency}`,
      payment.amount !== order.amount_cents && `amount ${payment.amount}`,
      payment.status === 'succeeded' && payment.amount_received !== order.amount_cents && `received ${payment.amount_received}`,
      Boolean(payment.livemode) !== Boolean(order.live) && 'live and test mode mixed',
      payment.metadata?.order_reference !== order.reference && 'reference',
    ].filter(Boolean);

    let rate = null;
    let quantity = null;
    if (payment.status === 'succeeded' && !mismatches.length && !order.paid_at) {
      // The final quantity uses the market rate when payment is confirmed, on the same fees.
      // If a live rate can't be fetched, the rate from the order is used.
      const coin = await market.freshPrice(order.coin_id).catch(() => null);
      rate = coin ? String(coin.price) : order.quoted_rate;
      quantity = computeQuote({ amountCents: order.net_cents, priceUsd: rate, feeBps: 0, networkFeeCents: 0 })?.quantity ?? order.estimated_quantity;
    }

    const outcome = await db.transaction(async (db) => {
      if (event) {
        const { changes } = await db.run('INSERT OR IGNORE INTO stripe_events (id, type, received_at) VALUES (?, ?, ?)', event.id, event.type, now());
        if (!changes) return 'duplicate';
      }
      if (mismatches.length) {
        if (payment.status === 'succeeded' && order.delivery_status === 'none') {
          await db.run("UPDATE orders SET delivery_status = 'on_hold', hold_reason = ? WHERE id = ?", `Payment doesn't match the order: ${mismatches.join(', ')}`, order.id);
          await note(db, order.id, 'payment_mismatch', mismatches.join(', '));
          return 'mismatch';
        }
        return 'ignored';
      }
      if (payment.status === 'succeeded') {
        const { changes } = await db.run(
          `UPDATE orders SET payment_status = 'paid', payment_error = NULL, paid_at = ?, final_rate = ?, final_quantity = ?, delivery_status = 'preparing'
           WHERE id = ? AND paid_at IS NULL`,
          now(), rate, quantity, order.id,
        );
        if (!changes) return 'unchanged';
        await note(db, order.id, 'paid', event ? 'webhook' : 'server check');
        return 'paid';
      }
      if (payment.status === 'processing') {
        const { changes } = await db.run("UPDATE orders SET payment_status = 'processing' WHERE id = ? AND payment_status = 'awaiting'", order.id);
        return changes ? 'processing' : 'unchanged';
      }
      if (payment.status === 'canceled') {
        const next = payment.cancellation_reason === 'abandoned' ? 'expired' : 'cancelled';
        const { changes } = await db.run("UPDATE orders SET payment_status = ? WHERE id = ? AND payment_status IN ('awaiting', 'processing')", next, order.id);
        if (changes) await note(db, order.id, next);
        return changes ? next : 'unchanged';
      }
      if (payment.status === 'requires_payment_method' && payment.last_payment_error) {
        const message = declineMessage(payment.last_payment_error);
        await db.run("UPDATE orders SET payment_status = 'awaiting', payment_error = ? WHERE id = ? AND payment_status IN ('awaiting', 'processing')", message, order.id);
        if (event) await note(db, order.id, 'payment_failed', payment.last_payment_error.decline_code ?? payment.last_payment_error.code ?? null);
        return 'failed';
      }
      return 'unchanged';
    });

    if (outcome === 'paid') await mailer.paid(view(await byId(db, order.id), { full: true })).catch((error) => log('error', `Email for ${order.reference} failed: ${error.message}`));
    if (outcome === 'mismatch') log('error', `${order.reference} is on hold: ${mismatches.join(', ')}`);
    return outcome;
  }

  async function syncFromStripe(order) {
    if (!order.payment_intent || !stripe) return order;
    await applyPayment(await stripe.getPayment(order.payment_intent));
    return await byId(db, order.id);
  }

  /** Handles one verified webhook event. */
  async function applyEvent(event) {
    const object = event.data?.object ?? {};
    if (event.type.startsWith('payment_intent.')) return applyPayment(object, event);

    const paymentId = typeof object.payment_intent === 'string' ? object.payment_intent : object.payment_intent?.id;
    const order = paymentId ? await db.get('SELECT * FROM orders WHERE payment_intent = ?', paymentId) : null;
    if (!order) return 'unknown';

    return db.transaction(async (db) => {
      const { changes } = await db.run('INSERT OR IGNORE INTO stripe_events (id, type, received_at) VALUES (?, ?, ?)', event.id, event.type, now());
      if (!changes) return 'duplicate';
      if (event.type === 'charge.refunded') {
        if (!object.refunded) {
          await note(db, order.id, 'partly_refunded', String(object.amount_refunded));
          return 'partly_refunded';
        }
        await db.run("UPDATE orders SET payment_status = 'refunded', delivery_status = CASE delivery_status WHEN 'sent' THEN 'sent' ELSE 'stopped' END WHERE id = ?", order.id);
        await note(db, order.id, 'refunded');
        return 'refunded';
      }
      if (event.type === 'charge.dispute.created') {
        await db.run(`UPDATE orders SET payment_status = 'disputed',
                  hold_reason = CASE delivery_status WHEN 'preparing' THEN 'The customer’s bank opened a dispute' ELSE hold_reason END,
                  delivery_status = CASE delivery_status WHEN 'preparing' THEN 'on_hold' ELSE delivery_status END WHERE id = ?`, order.id);
        await note(db, order.id, 'disputed', object.reason ?? null);
        return 'disputed';
      }
      if (event.type === 'charge.dispute.closed' && object.status === 'won') {
        await db.run("UPDATE orders SET payment_status = 'paid' WHERE id = ? AND payment_status = 'disputed'", order.id);
        await note(db, order.id, 'dispute_won');
        return 'dispute_won';
      }
      return 'ignored';
    });
  }

  /* ---------- cancelling and expiring ---------- */

  async function closeUnpaid(order, reason) {
    const status = reason === 'abandoned' ? 'expired' : 'cancelled';
    if (order.payment_intent) {
      try {
        await applyPayment(await stripe.cancelPayment(order.payment_intent, reason));
      } catch (error) {
        // Stripe refuses when the payment has already gone through. Its answer is the truth, so ask for it.
        if (error instanceof StripeError && error.code === 'payment_intent_unexpected_state') await syncFromStripe(order);
        else throw error;
      }
    } else {
      await db.run("UPDATE orders SET payment_status = ? WHERE id = ? AND payment_status = 'awaiting'", status, order.id);
      await note(db, order.id, status);
    }
    return await byId(db, order.id);
  }

  async function cancelUnpaidFor(session, exceptKey) {
    const open = await db.all(
      `SELECT o.* FROM orders o JOIN order_access a ON a.order_id = o.id WHERE a.session_hash = ? AND o.payment_status = 'awaiting' AND o.request_key <> ?`,
      sessionHash(session), exceptKey,
    );
    for (const order of open) await closeUnpaid(order, 'requested_by_customer').catch((error) => log('warn', `Couldn't close ${order.reference}: ${error.message}`));
  }

  async function cancel(order) {
    if (order.payment_status !== 'awaiting') return order;
    return closeUnpaid(order, 'requested_by_customer');
  }

  async function closeExpired() {
    const overdue = await db.all("SELECT * FROM orders WHERE payment_status = 'awaiting' AND delivery_status = 'none' AND expires_at < ? LIMIT 50", now());
    for (const order of overdue) await closeUnpaid(order, 'abandoned').catch((error) => log('warn', `Couldn't expire ${order.reference}: ${error.message}`));
    await db.run('DELETE FROM order_access WHERE expires_at < ?', now());
    await db.run('DELETE FROM attempts WHERE at < ?', now() - DAY);
    return overdue.length;
  }

  /* ---------- paying ---------- */

  /** What the payment page needs. The client secret is fetched each time and never stored. */
  const expire = (order) => (order.payment_status === 'awaiting' && order.delivery_status === 'none' && order.expires_at < now() ? closeUnpaid(order, 'abandoned') : order);

  async function paymentDetails(order) {
    if (order.payment_status !== 'awaiting' || !order.payment_intent) return { order, clientSecret: null };
    if (order.expires_at < now()) return { order: await closeUnpaid(order, 'abandoned'), clientSecret: null };
    const payment = await stripe.getPayment(order.payment_intent);
    await applyPayment(payment);
    const fresh = await byId(db, order.id);
    return { order: fresh, clientSecret: fresh.payment_status === 'awaiting' ? payment.client_secret : null };
  }

  /* ---------- what customers see ---------- */

  function view(order, { full = false } = {}) {
    const network = NETWORKS[order.network];
    return {
      reference: order.reference,
      lookupCode: vault.open(order.code_sealed, order.reference),
      live: Boolean(order.live),
      coin: { id: order.coin_id, name: order.coin_name, symbol: order.coin_symbol },
      network: networkLabel(order.network, order.coin_id),
      networkWait: network?.wait ?? '',
      amountCents: order.amount_cents,
      serviceFeeCents: order.service_fee_cents,
      networkFeeCents: order.network_fee_cents,
      netCents: order.net_cents,
      quotedRate: Number(order.quoted_rate),
      finalRate: order.final_rate ? Number(order.final_rate) : null,
      estimatedQuantity: order.estimated_quantity,
      finalQuantity: order.final_quantity,
      sentQuantity: order.sent_quantity,
      address: vault.open(order.address_sealed, order.reference),
      tag: vault.open(order.tag_sealed, order.reference),
      hasEmail: Boolean(order.email_sealed),
      payment: order.payment_status,
      paymentError: order.payment_error,
      delivery: order.delivery_status,
      txHash: order.tx_hash,
      txUrl: order.tx_hash && network ? network.explorer + order.tx_hash : null,
      createdAt: order.created_at,
      expiresAt: order.expires_at,
      paidAt: order.paid_at,
      sentAt: order.sent_at,
      // Only for emails and the operator, never for customer pages.
      ...(full && {
        email: vault.open(order.email_sealed, order.reference),
        buyer: JSON.parse(vault.open(order.buyer_sealed, order.reference) ?? 'null'),
        holdReason: order.hold_reason,
        paymentIntent: order.payment_intent,
        networkId: order.network,
      }),
    };
  }

  /* ---------- for the operator (the private /operator page and scripts/orders.js) ---------- */

  const operator = {
    async list(filter = 'to-send') {
      const where = {
        'to-send': "payment_status = 'paid' AND delivery_status = 'preparing'",
        held: "delivery_status = 'on_hold'",
        sent: "delivery_status = 'sent'",
        all: '1 = 1',
      }[filter];
      if (!where) throw new OrderError('filter', 'Choose to-send, held, sent or all.');
      return (await db.all(`SELECT * FROM orders WHERE ${where} ORDER BY id DESC LIMIT 200`)).map((order) => view(order, { full: true }));
    },
    /** Everything needed for bookkeeping and tax reporting, oldest first. Contains private details. */
    async between(from, to) {
      return (await db.all('SELECT * FROM orders WHERE paid_at IS NOT NULL AND paid_at >= ? AND paid_at < ? ORDER BY paid_at', from, to)).map((order) => view(order, { full: true }));
    },
    async show(rawReference) {
      const order = await byReference(parseReference(rawReference) ?? '');
      if (!order) throw new OrderError('not_found', 'No order has that reference.', { status: 404 });
      return { ...view(order, { full: true }), events: await db.all('SELECT at, kind, detail FROM order_events WHERE order_id = ? ORDER BY id', order.id) };
    },
    async markSent(rawReference, txHash, quantity) {
      const order = await byReference(parseReference(rawReference) ?? '');
      if (!order) throw new OrderError('not_found', 'No order has that reference.', { status: 404 });
      if (order.payment_status !== 'paid') throw new OrderError('unpaid', `This order's payment is "${order.payment_status}". Only send crypto for paid orders.`);
      if (order.delivery_status !== 'preparing') throw new OrderError('state', `This order's delivery is "${order.delivery_status}", so it can't be marked as sent.`);
      if (!NETWORKS[order.network].tx.test(txHash ?? '')) throw new OrderError('tx', `That isn't a ${NETWORKS[order.network].name} transaction ID.`);
      if (await db.get('SELECT 1 FROM orders WHERE tx_hash = ?', txHash)) throw new OrderError('tx', 'Another order already uses that transaction ID.');
      const sent = quantity ?? order.final_quantity;
      if (!/^\d+(\.\d+)?$/.test(sent) || Number(sent) <= 0) throw new OrderError('quantity', 'Enter the quantity you sent as a number.');
      await db.transaction(async (db) => {
        const { changes } = await db.run("UPDATE orders SET delivery_status = 'sent', tx_hash = ?, sent_quantity = ?, sent_at = ? WHERE id = ? AND delivery_status = 'preparing' AND payment_status = 'paid'", txHash, sent, now(), order.id);
        if (!changes) throw new OrderError('state', 'This order was just updated somewhere else. Open it again to see where it’s at.');
        await note(db, order.id, 'sent', txHash);
      });
      const result = view(await byId(db, order.id), { full: true });
      await mailer.sent(result).catch((error) => log('error', `Email for ${order.reference} failed: ${error.message}`));
      return result;
    },
    async hold(rawReference, reason) {
      const order = await byReference(parseReference(rawReference) ?? '');
      if (!order) throw new OrderError('not_found', 'No order has that reference.', { status: 404 });
      const { changes } = await db.run("UPDATE orders SET delivery_status = 'on_hold', hold_reason = ? WHERE id = ? AND delivery_status = 'preparing'", reason || 'Held for review', order.id);
      if (!changes) throw new OrderError('state', `This order's delivery is "${order.delivery_status}", so it can't be put on hold.`);
      await note(db, order.id, 'held', reason || null);
      return view(await byId(db, order.id), { full: true });
    },
    async release(rawReference) {
      const order = await byReference(parseReference(rawReference) ?? '');
      if (!order) throw new OrderError('not_found', 'No order has that reference.', { status: 404 });
      const { changes } = await db.run("UPDATE orders SET delivery_status = 'preparing', hold_reason = NULL WHERE id = ? AND delivery_status = 'on_hold' AND payment_status = 'paid'", order.id);
      if (!changes) throw new OrderError('state', `Only paid orders that are on hold can be released. This one is "${order.payment_status}" and "${order.delivery_status}".`);
      await note(db, order.id, 'released');
      return view(await byId(db, order.id), { full: true });
    },
  };

  return { quote, create, lookup, visibleOrder, view, cancel, closeExpired, expire, paymentDetails, syncFromStripe, applyEvent, operator };
}
