import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../server/config.js';
import { createNetwork } from './support/network.js';
import { createTurso } from './support/turso.js';
import { startSite, referenceFrom, TEST_KEYS, WALLET } from './support/site.js';

const KEY = 'a-long-private-operator-key';
const OPERATED = { ...TEST_KEYS, OPERATOR_KEY: KEY };

async function withSite(env, work, options) {
  const site = await startSite(env, options);
  try { await work(site); } finally { await site.stop(); }
}

test('on Vercel, orders need the online database, and draft copies never go live', () => {
  const live = {
    VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'southmint.example',
    STRIPE_SECRET_KEY: ['sk', 'live', 'example'].join('_'), STRIPE_PUBLISHABLE_KEY: ['pk', 'live', 'example'].join('_'), STRIPE_WEBHOOK_SECRET: 'whsec_example',
    STRIPE_APPROVAL_REFERENCE: 'Example reference', COMPLIANCE_SIGNOFF: 'Example sign-off', BUYER_DETAILS: 'collect',
    BUSINESS_LEGAL_NAME: 'Example', BUSINESS_ADDRESS: 'Example', SUPPORT_EMAIL: 'help@example.com', SERVICE_FEE_PERCENT: '4.5',
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), PAYMENTS_ENABLED: 'true', OPERATOR_KEY: KEY,
    TURSO_DATABASE_URL: 'libsql://example.turso.io', TURSO_AUTH_TOKEN: 'token',
  };
  const mode = (env) => loadConfig(env).payments.mode;
  assert.equal(mode(live), 'live');
  assert.equal(loadConfig(live).baseUrl, 'https://southmint.example');
  assert.equal(mode({ ...live, VERCEL_ENV: 'preview' }), 'off');
  for (const name of ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'OPERATOR_KEY', 'PAYMENTS_ENABLED', 'STRIPE_APPROVAL_REFERENCE']) assert.equal(mode({ ...live, [name]: '' }), 'off', `without ${name}`);
  assert.equal(mode({ ...live, OPERATOR_KEY: 'short' }), 'off');
  assert.equal(mode({ ...live, ...TEST_KEYS }), 'test');
  assert.equal(mode({ ...live, ...TEST_KEYS, TURSO_DATABASE_URL: '' }), 'off', 'test orders need somewhere to live too');
});

test('two copies of the site sharing one database behave like one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'southmint-pair-'));
  const turso = createTurso(path.join(dir, 'shared.db'));
  const network = createNetwork({ now: Date.now });
  const env = { ...TEST_KEYS, DATA_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const sites = [await startSite(env, { turso, network }), await startSite(env, { turso, network })];
  try {
    await sites[0].db.get('SELECT 1');
    // One browser, one submission, arriving at both copies at the same moment.
    const cookie = { cookie: `southmint=${'s'.repeat(43)}` };
    for (let round = 0; round < 6; round++) {
      const wallet = ['bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy'][round % 3];
      const body = { requestId: randomUUID(), coin: 'bitcoin', network: 'bitcoin', amount: round < 3 ? '260' : '200', address: wallet, accepted: true };
      const before = sites[0].count();
      const answers = await Promise.all(sites.map((site) => site.visitor().post('/api/orders', body, cookie)));
      assert.ok(answers.every((a) => a.status < 300), JSON.stringify(answers.map((a) => a.json)));
      assert.equal(referenceFrom(answers[0]), referenceFrom(answers[1]));
      assert.equal(sites[0].count(), before + 1);
    }

    // The same payment result delivered to both copies counts once.
    const visitor = sites[0].visitor();
    const reference = referenceFrom(await visitor.order({ coin: 'ethereum', network: 'ethereum', address: '0x52908400098527886E0F7030069857D2E4169EE7' }));
    const paid = network.settle(sites[0].payment(reference).id);
    await Promise.all(sites.map((site) => site.webhook('payment_intent.succeeded', paid)));
    assert.equal(sites[1].row(reference).payment_status, 'paid');
    const { events } = await sites[1].orders.operator.show(reference);
    assert.equal(events.filter((e) => e.kind === 'paid').length, 1);

    // Two taps on "sent" record one transaction.
    const results = await Promise.allSettled(sites.map((site, i) => site.orders.operator.markSent(reference, `0x${String(i + 1).repeat(64)}`)));
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);

    // Guesses at a lookup code are counted across both.
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await sites[i % 2].visitor().post('/api/orders/lookup', { reference, code: 'AAAA-AAAA' })).status);
    assert.deepEqual(statuses.slice(10), [429, 429]);
    assert.equal(turso.stats.open(), 0, 'no transaction is left open');
  } finally {
    for (const site of sites) await site.stop();
    turso.raw.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the online database refusing or failing never looks like a sale', async () => {
  await withSite(TEST_KEYS, async (site) => {
    const visitor = site.visitor();
    await visitor.get('/');
    site.cloud.raw.exec('DROP TABLE order_events');
    const answer = await visitor.order();
    assert.equal(answer.status, 500);
    assert.doesNotMatch(answer.text, /SQLite|order_events|token/i, 'details stay in the log');
    assert.equal(site.count(), 0, 'the half-made order was undone');
    assert.equal(site.network.state.payments.size, 0);
  }, { online: true });
});

test('the operator page doesn’t exist until a key is set', async () => {
  await withSite(TEST_KEYS, async (site) => {
    assert.equal((await site.visitor().get('/operator')).status, 404);
    assert.equal((await site.visitor().form('/operator/unlock', { key: '' })).status, 404);
  });
});

test('the operator page opens only with the key, and slows down guessing', async () => {
  await withSite(OPERATED, async (site) => {
    const visitor = site.visitor();
    const reference = referenceFrom(await visitor.order());
    const door = await visitor.get('/operator');
    assert.match(door.text, /Your private key/);
    assert.ok(!door.text.includes(reference));
    assert.match(door.headers.get('x-robots-tag'), /noindex/);
    for (const url of [`/operator/order/${reference}`, '/operator/export?from=2020-01-01&to=2099-01-01']) assert.equal((await visitor.get(url)).status, 401);
    assert.equal((await visitor.form(`/operator/order/${reference}`, { action: 'hold' })).status, 401);

    const forger = site.visitor();
    forger.cookies.set('southmint-operator', `${Date.now() + 9e9}.forged`);
    assert.match((await forger.get('/operator')).text, /Your private key/);
    assert.equal((await visitor.form('/operator/unlock', { key: KEY }, { 'sec-fetch-site': 'cross-site' })).status, 403);

    const opened = await visitor.form('/operator/unlock', { key: KEY });
    assert.equal(opened.status, 303);
    assert.match(opened.headers.getSetCookie()[0], /HttpOnly; SameSite=Strict/);
    const home = await visitor.get('/operator?show=all');
    assert.ok(home.text.includes(reference));
    assert.match(home.text, /Test mode/);
    assert.ok(!home.text.includes(TEST_KEYS.STRIPE_SECRET_KEY) && !home.text.includes(TEST_KEYS.STRIPE_WEBHOOK_SECRET));
    assert.ok(!(await visitor.get('/')).text.includes('/operator'), 'nothing links to it');

    site.clock.offset = 13 * 3600_000;
    assert.match((await visitor.get('/operator')).text, /Your private key/, 'it locks itself again');

    const guesser = site.visitor();
    const tries = [];
    for (let i = 0; i < 9; i++) tries.push((await guesser.form('/operator/unlock', { key: `guess ${i}` })).status);
    assert.deepEqual([tries[0], tries.at(-1)], [401, 429]);
  });
});

test('orders can be held, released, sent and downloaded from the operator page', async () => {
  await withSite(OPERATED, async (site) => {
    const visitor = site.visitor();
    const reference = referenceFrom(await visitor.order());
    const page = `/operator/order/${reference}`;
    await visitor.form('/operator/unlock', { key: KEY });
    const sent = { action: 'sent', tx: 'ab'.repeat(32), confirmed: 'yes' };
    assert.match((await visitor.form(page, sent)).text, /Only send crypto for paid orders/);

    await site.webhook('payment_intent.succeeded', site.network.settle(site.payment(reference).id));
    assert.match((await visitor.get('/operator')).text, new RegExp(reference));
    assert.ok((await visitor.get(page)).text.includes(WALLET));
    assert.equal((await visitor.form(page, { action: 'hold', reason: '<b>odd</b>' })).status, 303);
    const held = await visitor.get(page);
    assert.match(held.text, /&lt;b&gt;odd/);
    assert.equal((await visitor.form(page, { action: 'release' })).status, 303);
    assert.match((await visitor.form(page, { ...sent, confirmed: '' })).text, /Tick the box/);
    assert.match((await visitor.form(page, { ...sent, tx: 'nope' })).text, /isn&#39;t a Bitcoin transaction ID/);
    assert.equal((await visitor.form(page, sent)).status, 303);
    assert.equal(site.row(reference).delivery_status, 'sent');

    const file = await visitor.get('/operator/export?from=2020-01-01&to=2099-01-01');
    assert.match(file.headers.get('content-disposition'), /attachment/);
    assert.ok(file.text.includes(reference) && file.text.includes(WALLET));
    assert.equal((await visitor.get('/operator/export?from=x')).status, 422);
    assert.equal((await visitor.get('/operator/order/SM-AAAAA-AAAAA')).status, 404);
  });
});

test('the daily tidy-up needs its secret', async () => {
  await withSite({ ...TEST_KEYS, CRON_SECRET: 'cron-secret-value' }, async (site) => {
    const visitor = site.visitor();
    const reference = referenceFrom(await visitor.order());
    site.clock.offset = 20 * 60_000;
    assert.equal((await visitor.get('/api/cron')).status, 404);
    assert.deepEqual((await visitor.get('/api/cron', { headers: { authorization: 'Bearer cron-secret-value' } })).json, { closed: 1 });
    assert.equal(site.row(reference).payment_status, 'expired');
  });
});

test('Vercel’s entry point serves the site, and names a setting that can’t work', async () => {
  const run = async (env, query, check) => {
    const before = { ...process.env };
    Object.assign(process.env, { VERCEL: '1', ...env });
    try {
      const { default: handler, config } = await import(`../api/index.js?${query}`);
      assert.equal(config.api.bodyParser, false);
      const server = http.createServer(handler).listen(0, '127.0.0.1');
      await new Promise((resolve) => server.once('listening', resolve));
      try { await check(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); server.closeAllConnections(); }
    } finally {
      for (const name of Object.keys(process.env)) if (!(name in before)) delete process.env[name];
      Object.assign(process.env, before);
    }
  };
  await run({}, 'good', async (base) => {
    assert.equal((await fetch(`${base}/terms`)).status, 200);
    assert.equal((await fetch(`${base}/api/stripe/webhook`, { method: 'POST', body: '{}' })).status, 400);
  });
  await run({ DATA_ENCRYPTION_KEY: 'too-short' }, 'bad', async (base) => {
    const answer = await fetch(base);
    const text = await answer.text();
    assert.equal(answer.status, 503);
    assert.match(text, /DATA_ENCRYPTION_KEY must be 32 random bytes/);
    assert.ok(!text.includes('too-short'));
  });
});

test('vercel.json sends everything to the site and packs the files it needs', () => {
  const settings = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url)));
  assert.equal(settings.rewrites[0].destination, '/api/index');
  for (const folder of ['public', 'config', 'server']) assert.ok(settings.functions['api/index.js'].includeFiles.includes(folder));
  assert.ok(!fs.existsSync(new URL('../public/index.html', import.meta.url)), 'a file there would hide the home page');
});
