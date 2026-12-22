import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { startSite, TEST_KEYS } from './support/site.js';

// Put together here so that nothing resembling a real key is ever written in the project.
const LIVE = {
  STRIPE_SECRET_KEY: ['sk', 'live', 'example'].join('_'),
  STRIPE_PUBLISHABLE_KEY: ['pk', 'live', 'example'].join('_'),
  STRIPE_WEBHOOK_SECRET: 'whsec_example',
  STRIPE_APPROVAL_REFERENCE: 'Case 123456, approved 1 March 2027',
  COMPLIANCE_SIGNOFF: 'J. Smith, Smith Law, 1 March 2027',
  BUYER_DETAILS: 'collect',
  BUSINESS_LEGAL_NAME: 'Southmint Limited',
  BUSINESS_ADDRESS: '1 Queen Street, Auckland',
  SUPPORT_EMAIL: 'help@example.com',
  SERVICE_FEE_PERCENT: '4.5',
  DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
  BASE_URL: 'https://southmint.example',
  PAYMENTS_ENABLED: 'true',
};
const mode = (env) => loadConfig({ NODE_ENV: 'production', ...env }).payments.mode;

test('payments are off until every launch requirement is met', () => {
  assert.equal(mode({}), 'off');
  assert.equal(mode(LIVE), 'live');
  for (const name of Object.keys(LIVE)) {
    const { [name]: removed, ...rest } = LIVE;
    assert.equal(mode(rest), 'off', `without ${name}`);
  }
  assert.equal(mode({ ...LIVE, BASE_URL: 'http://southmint.example' }), 'off', 'needs https');
  assert.equal(mode({ ...LIVE, PAYMENTS_ENABLED: 'no' }), 'off');
  assert.equal(mode({ ...LIVE, STRIPE_APPROVAL_REFERENCE: 'yes' }), 'off', 'a bare yes isn’t a reference');
});

test('test keys only work when asked for, and never count as live', () => {
  assert.equal(mode({ ...LIVE, ...TEST_KEYS, ALLOW_TEST_PAYMENTS: '' }), 'off');
  assert.equal(mode(TEST_KEYS), 'off', 'on a real server, orders need a permanent encryption key');
  assert.equal(mode({ ...TEST_KEYS, DATA_ENCRYPTION_KEY: LIVE.DATA_ENCRYPTION_KEY }), 'test');
  assert.equal(loadConfig(TEST_KEYS).payments.mode, 'test', 'on your own computer one is made for you');
  assert.equal(mode({ ...TEST_KEYS, DATA_ENCRYPTION_KEY: LIVE.DATA_ENCRYPTION_KEY, STRIPE_PUBLISHABLE_KEY: LIVE.STRIPE_PUBLISHABLE_KEY }), 'off', 'mixed keys');
});

test('settings that would be unsafe stop the site from starting', () => {
  assert.throws(() => loadConfig({ DATA_ENCRYPTION_KEY: 'short' }), /32 random bytes/);
  assert.throws(() => loadConfig({ ALLOWED_COUNTRIES: 'NZ' }), /COUNTRY_HEADER/);
  assert.throws(() => loadConfig({ MIN_ORDER_USD: '100', MAX_ORDER_USD: '50' }), /lower than/);
  assert.throws(() => loadConfig({ SERVICE_FEE_PERCENT: 'free' }), /SERVICE_FEE_PERCENT/);
});

test('with payments off, the site works but nothing can be ordered', async () => {
  const site = await startSite({});
  try {
    const visitor = site.visitor();
    const home = await visitor.get('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /not open for orders yet/);
    assert.match((await visitor.get('/buy/bitcoin')).text, /Payments aren’t open yet/);
    const order = await visitor.order();
    assert.equal(order.status, 503);
    assert.equal(order.json.error.code, 'payments_off');
    assert.equal(site.count(), 0);
    assert.equal((await site.webhook('payment_intent.succeeded', {})).status, 400);
  } finally {
    await site.stop();
  }
});

test('sales can be limited to certain countries', async () => {
  const site = await startSite({ ...TEST_KEYS, ALLOWED_COUNTRIES: 'NZ', COUNTRY_HEADER: 'cf-ipcountry' });
  try {
    const { randomUUID } = await import('node:crypto');
    const body = { requestId: randomUUID(), coin: 'bitcoin', amount: '100', address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', accepted: true };
    assert.equal((await site.visitor().post('/api/orders', body)).status, 403, 'no country means no sale');
    assert.equal((await site.visitor().post('/api/orders', body, { 'cf-ipcountry': 'US' })).status, 403);
    assert.equal((await site.visitor().post('/api/orders', body, { 'cf-ipcountry': 'NZ' })).status, 201);
  } finally {
    await site.stop();
  }
});
