import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { base58CheckEncode } from '../server/address.js';
import { TEST_KEYS, WALLET, referenceFrom, startSite } from './support/site.js';

const withSite = (name, run, env) => test(name, async () => {
  const site = await startSite(env);
  try { await run(site); } finally { await site.stop(); }
});

withSite('the whole journey without an email: order, pay, confirm, look up', async (site) => {
  const alice = site.visitor();
  const created = await alice.order();
  assert.equal(created.status, 201);
  const reference = referenceFrom(created);
  assert.match(reference, /^SM-[0-9A-Z]{5}-[0-9A-Z]{5}$/);

  // Stripe is asked for exactly US$100.00, in US dollars, and is told plainly what's being sold.
  const payment = site.payment(reference);
  const started = site.network.state.calls.find((call) => call.method === 'POST' && call.path === '/payment_intents');
  assert.deepEqual(Object.values(started.params.allowed_payment_method_types), ['card'], 'cards only, whatever is switched on in Stripe');
  assert.equal(started.params.currency, 'usd');
  assert.equal(payment.amount, 10000);
  assert.equal(payment.currency, 'usd');
  assert.equal(payment.receipt_email, null);
  assert.match(payment.description, /Cryptocurrency purchase: Bitcoin \(BTC\)/);
  assert.equal(payment.metadata.product, 'cryptocurrency');

  const pay = await alice.get(`/pay/${reference}`);
  assert.equal(pay.status, 200);
  assert.ok(pay.text.includes(payment.client_secret));
  assert.match(pay.text, /https:\/\/js\.stripe\.com\/endive\/stripe\.js/);

  // Opening the confirmation page before paying changes nothing, whatever the address claims.
  await alice.get(`/order/${reference}?payment_intent=${payment.id}&redirect_status=succeeded`);
  const early = await alice.get(`/order/${reference}`);
  assert.match(early.text, /waiting for your payment/);
  assert.equal(site.row(reference).payment_status, 'awaiting');

  site.network.settle(payment.id);
  assert.equal((await site.webhook('payment_intent.succeeded', payment)).status, 200);
  const row = site.row(reference);
  assert.equal(row.payment_status, 'paid');
  assert.equal(row.delivery_status, 'preparing');
  assert.equal(row.currency, 'USD');
  assert.equal(row.amount_cents, 10000);
  assert.equal(row.final_quantity, '0.00206267');

  const done = await alice.get(`/order/${reference}`);
  for (const text of ['Payment confirmed', reference, 'Bitcoin', 'US$100.00', '0.00206267 BTC', WALLET, 'Preparing your Bitcoin', 'Copy order reference', 'Copy order details', 'Save or print']) {
    assert.ok(done.text.includes(text), text);
  }
  const code = /Lookup code<\/dt><dd>([0-9A-Z-]+)</.exec(done.text)[1];

  // Someone else needs both codes.
  const bob = site.visitor();
  assert.match((await bob.get(`/order/${reference}`)).text, /we need your lookup code/);
  assert.ok(!(await bob.get(`/order/${reference}`)).text.includes(WALLET));
  assert.equal((await bob.get(`/api/orders/${reference}`)).status, 404);
  assert.equal((await bob.post('/api/orders/lookup', { reference, code: '0000-0000' })).status, 404);
  const typed = await bob.post('/api/orders/lookup', { reference: reference.toLowerCase().replace(/-/g, ' '), code: code.toLowerCase().replace('-', '') });
  assert.equal(typed.status, 200, 'forgives spacing and capitals');
  assert.ok((await bob.get(typed.json.next)).text.includes(WALLET));
}, TEST_KEYS);

withSite('with an email: Stripe gets it for the receipt, and it is encrypted here', async (site) => {
  const reference = referenceFrom(await site.visitor().order({ email: 'sam@example.com' }));
  assert.equal(site.payment(reference).receipt_email, 'sam@example.com');
  const stored = JSON.stringify(site.row(reference));
  assert.ok(!stored.includes('sam@example.com'));
  assert.ok(!stored.includes(WALLET), 'the wallet address is encrypted too');
  assert.equal((await site.orders.operator.show(reference)).email, 'sam@example.com');
});

withSite('order emails go to the customer and the operator when email is set up', async (site) => {
  const reference = referenceFrom(await site.visitor().order({ email: 'sam@example.com' }));
  await site.webhook('payment_intent.succeeded', site.network.settle(site.payment(reference).id));
  const [customer, operator] = site.network.state.emails;
  assert.deepEqual(customer.to, ['sam@example.com']);
  assert.match(customer.text, new RegExp(reference));
  assert.deepEqual(operator.to, ['ops@example.com']);
  assert.match(operator.text, new RegExp(WALLET));
}, { ...TEST_KEYS, RESEND_API_KEY: 're_test', EMAIL_FROM: 'Southmint <orders@example.com>', OPERATIONS_EMAIL: 'ops@example.com' });

withSite('the display currency never reaches Stripe', async (site) => {
  const visitor = site.visitor();
  for (const currency of ['NZD', 'AUD', 'GBP', 'EUR', 'CAD']) {
    visitor.cookies.set('southmint_currency', currency);
    const page = await visitor.get('/buy/bitcoin?amount=100');
    assert.match(page.text, /≈ /, `${currency} is shown as an estimate`);
    const payment = site.payment(referenceFrom(await visitor.order({ currency, displayCurrency: currency })));
    assert.equal(payment.currency, 'usd');
    assert.equal(payment.amount, 10000);
  }
});

withSite('every coin on today’s list can be ordered', async (site) => {
  const wallets = {
    bitcoin: WALLET, ethereum: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', tether: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', 'usd-coin': 'DRpbCBMxVnDK7maPM5tGv6MvB3v1sRMC86PZ8okm21hy',
    binancecoin: '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359', ripple: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh', solana: 'DRpbCBMxVnDK7maPM5tGv6MvB3v1sRMC86PZ8okm21hy',
    tron: 'TLa2f6VPqDgRE67v1736s7bJ8Ray5wYjU7', hyperliquid: '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB', zcash: base58CheckEncode(Buffer.concat([Buffer.from([0x1c, 0xb8]), Buffer.alloc(20, 7)])),
  };
  const { coins } = (await site.visitor().get('/api/market')).json;
  assert.equal(coins.length, 10);
  assert.deepEqual(coins.map((c) => c.id), Object.keys(wallets));
  for (const coin of coins) {
    const page = await site.visitor().get(`/buy/${coin.id}`);
    assert.equal(page.status, 200);
    const created = await site.visitor().order({ coin: coin.id, network: undefined, address: wallets[coin.id], amount: '50' });
    assert.equal(created.status, 201, `${coin.id}: ${created.text}`);
  }
});

withSite('refuses anything invalid, and says why', async (site) => {
  const cases = [
    [{ amount: '29.99' }, 'amount', /smallest order is US\$30/],
    [{ amount: '500.01' }, 'amount', /largest order is US\$500/],
    [{ amount: 'lots' }, 'amount', /US dollars/],
    [{ amount: -100 }, 'amount', /US dollars/],
    [{ address: '' }, 'address', /Enter the wallet address/],
    [{ address: WALLET.slice(0, -1) + 'r' }, 'address', /mistake/],
    [{ address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' }, 'address', /start with bc1/],
    [{ network: 'ethereum' }, 'address', /networks shown/],
    [{ coin: 'monero' }, 'coin', /isn’t available/],
    [{ coin: '__proto__' }, 'coin', /isn’t available/],
    [{ email: 'not-an-email' }, 'email', /doesn’t look right/],
    [{ accepted: false }, 'accepted', /Tick the box/],
    [{ accepted: 'true' }, 'accepted', /Tick the box/],
    [{ requestId: 'x' }, undefined, /Reload/],
  ];
  for (const [changes, field, message] of cases) {
    const { status, json } = await site.visitor().order(changes);
    assert.equal(status, 422, JSON.stringify(changes));
    assert.equal(json.error.field, field);
    assert.match(json.error.message, message);
  }
  assert.equal(site.count(), 0, 'nothing was stored');
  assert.equal(site.network.state.payments.size, 0, 'nothing was sent to Stripe');
});

withSite('the server ignores prices, fees and quantities sent by the browser', async (site) => {
  const reference = referenceFrom(await site.visitor().order({ price: 1, amountCents: 1, serviceFeeCents: 0, quantity: '100', rate: 1 }));
  const row = site.row(reference);
  assert.equal(row.amount_cents, 10000);
  assert.equal(row.service_fee_cents, 450);
  assert.equal(row.estimated_quantity, '0.00206267');
});

withSite('asks again if the price moved more than 1% before checkout', async (site) => {
  const visitor = site.visitor();
  const moved = await visitor.order({ expectedQuantity: '0.00210000' });
  assert.equal(moved.status, 409);
  assert.equal(moved.json.error.code, 'price_moved');
  assert.equal(moved.json.error.quantity, '0.00206267');
  assert.equal(site.count(), 0);
  assert.equal((await visitor.order({ expectedQuantity: '0.00206000' })).status, 201);
});

withSite('a double click makes one order and one payment', async (site) => {
  const visitor = site.visitor();
  await visitor.order({ amount: '1' }); // picks up a session cookie
  const requestId = randomUUID();
  const both = await Promise.all([visitor.order({ requestId }), visitor.order({ requestId })]);
  const again = await visitor.order({ requestId });
  assert.deepEqual([...both, again].map((r) => r.status), [201, 201, 201]);
  assert.equal(new Set([...both, again].map((r) => r.json.next)).size, 1, 'all three point to the same order');
  assert.equal(site.count(), 1);
  assert.equal(site.network.state.payments.size, 1);
  assert.equal(site.row(referenceFrom(again)).payment_status, 'awaiting');
});

withSite('a crowd can’t slip past the wallet limit at the same moment', async (site) => {
  const answers = await Promise.all(Array.from({ length: 6 }, () => site.visitor().order({ amount: '200' })));
  assert.equal(answers.filter((r) => r.status === 201).length, 2);
  assert.equal(answers.filter((r) => r.json.error?.code === 'wallet_limit').length, 4);
});

withSite('if Stripe is down, nothing is charged and trying again works', async (site) => {
  const visitor = site.visitor();
  site.network.state.stripeDown = true;
  const failed = await visitor.order();
  assert.equal(failed.status, 502);
  assert.match(failed.json.error.message, /haven’t been charged/);
  site.network.state.stripeDown = false;
  assert.equal((await visitor.order()).status, 201);
});

withSite('changing an order replaces the unpaid one', async (site) => {
  const visitor = site.visitor();
  const first = referenceFrom(await visitor.order({ amount: '400' }));
  const second = await visitor.order({ amount: '300' });
  assert.equal(second.status, 201, 'the first one no longer counts towards the wallet limit');
  assert.equal(site.row(first).payment_status, 'cancelled');
  assert.equal(site.payment(first).status, 'canceled');
});

withSite('a wallet can’t go over its 30-day limit by splitting orders', async (site) => {
  const first = referenceFrom(await site.visitor().order({ amount: '300' }));
  await site.webhook('payment_intent.succeeded', site.network.settle(site.payment(first).id));
  const over = await site.visitor().order({ amount: '300' });
  assert.equal(over.json.error.code, 'wallet_limit');
  assert.match(over.json.error.message, /still buy US\$200/);
  assert.equal((await site.visitor().order({ amount: '200' })).status, 201);
  site.clock.offset = 31 * 24 * 3600_000;
  assert.equal((await site.visitor().order({ amount: '500' })).status, 201, 'the limit resets');
});

/* ---------- payments ---------- */

withSite('a declined card can be retried on the same order', async (site) => {
  const visitor = site.visitor();
  const reference = referenceFrom(await visitor.order());
  const payment = site.network.settle(site.payment(reference).id, 'insufficient_funds');
  await site.webhook('payment_intent.payment_failed', payment);
  const page = await visitor.get(`/order/${reference}`);
  assert.match(page.text, /Your payment didn’t go through/);
  assert.match(page.text, /doesn’t have enough available funds/);
  assert.match(page.text, /You haven’t been charged/);
  assert.equal(site.row(reference).payment_status, 'awaiting');
  assert.equal((await visitor.get(`/pay/${reference}`)).status, 200, 'the payment page is still open');
  await site.webhook('payment_intent.succeeded', site.network.settle(payment.id));
  assert.equal(site.row(reference).payment_status, 'paid');
  assert.equal(site.row(reference).payment_error, null);
});

withSite('cancelling closes the payment at Stripe, and a cancelled order can’t be paid', async (site) => {
  const visitor = site.visitor();
  const reference = referenceFrom(await visitor.order());
  assert.equal((await site.visitor().post(`/api/orders/${reference}/cancel`, {})).status, 404, 'only the buyer can cancel');
  await visitor.post(`/api/orders/${reference}/cancel`, {});
  assert.equal(site.row(reference).payment_status, 'cancelled');
  assert.equal(site.payment(reference).status, 'canceled');
  assert.match((await visitor.get(`/order/${reference}`)).text, /This order was cancelled/);
  assert.equal((await visitor.get(`/pay/${reference}`)).status, 303);
});

withSite('cancelling after paying keeps the payment', async (site) => {
  const visitor = site.visitor();
  const reference = referenceFrom(await visitor.order());
  site.network.settle(site.payment(reference).id); // paid, but the webhook hasn't arrived yet
  await visitor.post(`/api/orders/${reference}/cancel`, {});
  assert.equal(site.row(reference).payment_status, 'paid');
});

withSite('unpaid orders expire', async (site) => {
  const visitor = site.visitor();
  const reference = referenceFrom(await visitor.order());
  site.clock.offset = 16 * 60_000;
  assert.equal(await site.orders.closeExpired(), 1);
  assert.equal(site.row(reference).payment_status, 'expired');
  assert.equal(site.payment(reference).status, 'canceled');
  assert.match((await visitor.get(`/order/${reference}`)).text, /This order has expired/);
});

withSite('webhooks without a genuine, recent signature are refused', async (site) => {
  const reference = referenceFrom(await site.visitor().order());
  const payment = { ...site.payment(reference), status: 'succeeded', amount_received: 10000 };
  assert.equal((await site.webhook('payment_intent.succeeded', payment, { secret: 'whsec_wrong' })).status, 400);
  assert.equal((await site.webhook('payment_intent.succeeded', payment, { at: Date.now() - 10 * 60_000 })).status, 400, 'replayed');
  assert.equal((await site.webhook('payment_intent.succeeded', payment, { headers: { 'stripe-signature': '' } })).status, 400);
  const genuine = site.network.webhook('payment_intent.succeeded', payment);
  const tampered = await fetch(`${site.base}/api/stripe/webhook`, { method: 'POST', headers: genuine.headers, body: genuine.body.replace('"amount":10000', '"amount":99999') });
  assert.equal(tampered.status, 400);
  assert.equal(site.row(reference).payment_status, 'awaiting');
});

withSite('the same event twice changes things once', async (site) => {
  const reference = referenceFrom(await site.visitor().order({ email: 'sam@example.com' }));
  const payment = site.network.settle(site.payment(reference).id);
  const id = 'evt_same';
  await Promise.all([site.webhook('payment_intent.succeeded', payment, { id }), site.webhook('payment_intent.succeeded', payment, { id })]);
  await site.webhook('payment_intent.succeeded', payment, { id });
  await site.webhook('payment_intent.succeeded', payment); // a different event about the same payment
  const events = (await site.orders.operator.show(reference)).events.filter((e) => e.kind === 'paid');
  assert.equal(events.length, 1);
  assert.equal(site.network.state.emails.length, 1, 'one confirmation email');
}, { ...TEST_KEYS, RESEND_API_KEY: 're_test', EMAIL_FROM: 'orders@example.com' });

withSite('a payment that doesn’t match its order is held, not accepted', async (site) => {
  for (const change of [{ amount: 100, amount_received: 100 }, { currency: 'nzd' }, { amount_received: 5000 }, { livemode: true }, { metadata: { order_reference: 'SM-00000-00000' } }]) {
    const reference = referenceFrom(await site.visitor().order({ address: `0x${randomUUID().replace(/-/g, '')}00000000`, coin: 'ethereum', network: 'ethereum' }));
    await site.webhook('payment_intent.succeeded', { ...site.network.settle(site.payment(reference).id), ...change });
    const row = site.row(reference);
    assert.notEqual(row.payment_status, 'paid', JSON.stringify(change));
    assert.equal(row.delivery_status, 'on_hold');
    await assert.rejects(site.orders.operator.release(reference), /Only paid orders/);
  }
});

withSite('if the webhook is late, the server checks with Stripe itself', async (site) => {
  const visitor = site.visitor();
  const reference = referenceFrom(await visitor.order());
  site.network.settle(site.payment(reference).id);
  assert.match((await visitor.get(`/order/${reference}`)).text, /Payment confirmed/);
  assert.equal(site.row(reference).payment_status, 'paid');
});

withSite('a failed save answers with an error so that Stripe tries again', async (site) => {
  const reference = referenceFrom(await site.visitor().order());
  const payment = site.network.settle(site.payment(reference).id);
  await site.db.run('CREATE TRIGGER broken BEFORE UPDATE ON orders BEGIN SELECT RAISE(ABORT, "disk trouble"); END');
  assert.equal((await site.webhook('payment_intent.succeeded', payment, { id: 'evt_retry' })).status, 500);
  await site.db.run('DROP TRIGGER broken');
  assert.equal((await site.webhook('payment_intent.succeeded', payment, { id: 'evt_retry' })).status, 200);
  assert.equal(site.row(reference).payment_status, 'paid', 'the retry isn’t mistaken for a duplicate');
});

withSite('the final quantity uses the rate when payment is confirmed', async (site) => {
  const reference = referenceFrom(await site.visitor().order());
  site.network.setPrice('bitcoin', 47000);
  site.clock.offset = 5 * 60_000;
  await site.webhook('payment_intent.succeeded', site.network.settle(site.payment(reference).id));
  const row = site.row(reference);
  assert.equal(row.final_rate, '47000');
  assert.equal(row.final_quantity, '0.00200000');
  assert.equal(row.estimated_quantity, '0.00206267');
});

withSite('refunds and disputes stop delivery', async (site) => {
  const pay = async () => {
    const reference = referenceFrom(await site.visitor().order({ amount: '50' }));
    await site.webhook('payment_intent.succeeded', site.network.settle(site.payment(reference).id));
    return reference;
  };
  const refunded = await pay();
  await site.webhook('charge.refunded', { payment_intent: site.payment(refunded).id, refunded: false, amount_refunded: 100 });
  assert.equal(site.row(refunded).payment_status, 'paid', 'a partial refund is only noted');
  await site.webhook('charge.refunded', { payment_intent: site.payment(refunded).id, refunded: true, amount_refunded: 5000 });
  assert.deepEqual([site.row(refunded).payment_status, site.row(refunded).delivery_status], ['refunded', 'stopped']);
  await assert.rejects(site.orders.operator.markSent(refunded, 'a'.repeat(64)), /Only send crypto for paid orders/);

  const disputed = await pay();
  await site.webhook('charge.dispute.created', { payment_intent: site.payment(disputed).id, reason: 'fraudulent' });
  assert.deepEqual([site.row(disputed).payment_status, site.row(disputed).delivery_status], ['disputed', 'on_hold']);
  await site.webhook('charge.dispute.closed', { payment_intent: site.payment(disputed).id, status: 'won' });
  assert.equal(site.row(disputed).payment_status, 'paid');
  assert.equal((await site.orders.operator.release(disputed)).delivery, 'preparing');
});

withSite('the operator can only mark paid orders as sent, once, with a real transaction ID', async (site) => {
  const visitor = site.visitor();
  const reference = referenceFrom(await visitor.order());
  const hash = 'ab'.repeat(32);
  await assert.rejects(site.orders.operator.markSent(reference, hash), /Only send crypto for paid orders/);
  await site.webhook('payment_intent.succeeded', site.network.settle(site.payment(reference).id));
  await assert.rejects(site.orders.operator.markSent(reference, 'nope'), /isn't a Bitcoin transaction ID/);
  await site.orders.operator.markSent(reference, hash);
  await assert.rejects(site.orders.operator.markSent(reference, 'cd'.repeat(32)), /can't be marked as sent/);
  const page = await visitor.get(`/order/${reference}`);
  assert.match(page.text, /Your Bitcoin is on its way/);
  assert.ok(page.text.includes(`https://mempool.space/tx/${hash}`));
});

/* ---------- protection ---------- */

withSite('guessing lookup codes gets blocked', async (site) => {
  const reference = referenceFrom(await site.visitor().order());
  const guesser = site.visitor();
  const answers = [];
  for (let i = 0; i < 12; i++) answers.push((await guesser.post('/api/orders/lookup', { reference, code: `AAAA-AAA${i % 10}` })).status);
  assert.deepEqual([...new Set(answers)], [404, 429]);
  const unknown = await site.visitor().post('/api/orders/lookup', { reference: 'SM-AAAAA-AAAAA', code: 'AAAA-AAAA' });
  assert.ok([404, 429].includes(unknown.status));
});

withSite('requests from other websites are refused', async (site) => {
  const visitor = site.visitor();
  const body = { requestId: randomUUID(), coin: 'bitcoin', amount: '100', address: WALLET, accepted: true };
  assert.equal((await visitor.post('/api/orders', body, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await visitor.post('/api/orders', body, { 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await visitor.post('/api/orders', JSON.stringify(body), { 'content-type': 'text/plain' })).status, 415);
  assert.equal(site.count(), 0);
});

withSite('customer input can’t become markup', async (site) => {
  const visitor = site.visitor();
  const page = await visitor.get('/track?ref=%22%3E%3Cscript%3Ealert(1)%3C/script%3E');
  assert.ok(!page.text.includes('<script>alert'));
  const odd = await visitor.get('/buy/bitcoin?amount=%22%3E%3Cimg%20src=x%3E');
  assert.ok(!odd.text.includes('<img src=x'));
});

/* ---------- required buyer details (off by default) ---------- */

withSite('when the law requires buyer details, they are collected, checked and encrypted', async (site) => {
  const buyer = { firstName: 'Ana', lastName: 'Ngata', birthDate: '1990-02-28', street: '1 Queen Street', city: 'Auckland', postcode: '1010', country: 'NZ', taxCountry: 'NZ', taxNumber: '049-091-850', certified: true };
  const page = await site.visitor().get('/buy/bitcoin');
  assert.match(page.text, /Date of birth/);
  const missing = await site.visitor().order();
  assert.equal(missing.status, 422);
  assert.ok(missing.json.error.errors.firstName && missing.json.error.errors.taxNumber && missing.json.error.errors.certified);
  const young = await site.visitor().order({ buyer: { ...buyer, birthDate: `${new Date().getFullYear() - 17}-01-01` } });
  assert.match(young.json.error.errors.birthDate, /18 or older/);
  const reference = referenceFrom(await site.visitor().order({ buyer }));
  assert.ok(!JSON.stringify(site.row(reference)).includes('Ngata'));
  assert.equal((await site.orders.operator.show(reference)).buyer.lastName, 'Ngata');
}, { ...TEST_KEYS, BUYER_DETAILS: 'collect' });

withSite('by default nobody is asked for a name, birthday, address or tax number', async (site) => {
  const page = await site.visitor().get('/buy/bitcoin');
  for (const text of ['Date of birth', 'First name', 'Tax number', 'Home address']) assert.ok(!page.text.includes(text), text);
});
