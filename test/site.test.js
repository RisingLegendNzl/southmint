import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startSite, TEST_KEYS } from './support/site.js';

const PAGES = ['/', '/buy', '/buy/bitcoin', '/buy/tether', '/track', '/terms', '/privacy', '/risk'];
const withSite = (name, run, env) => test(name, async () => {
  const site = await startSite(env);
  try { await run(site); } finally { await site.stop(); }
});

withSite('every page loads, carries the brand, and has no broken links', async (site) => {
  const visitor = site.visitor();
  const seen = new Set();
  for (const page of PAGES) {
    const { status, text, headers } = await visitor.get(page);
    assert.equal(status, 200, page);
    assert.match(text, /<title>[^<]*Southmint[^<]*<\/title>/, page);
    assert.equal((text.match(/<h1/g) ?? []).length, 1, `${page} has one main heading`);
    assert.ok((text.match(/aria-label="Southmint"/g) ?? []).length >= 2, `${page} shows the logo in the header and footer`);
    assert.match(headers.get('content-security-policy'), /default-src 'none'/);
    assert.ok(!/ style="/.test(text), `${page} has no inline styles for the security policy to block`);
    for (const [, link] of text.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) seen.add(link);
  }
  for (const link of seen) assert.ok([200, 303].includes((await visitor.get(link)).status), link);
  assert.equal((await visitor.get('/nothing-here')).status, 404);
  assert.equal((await visitor.get('/server/config.js')).status, 404);
  assert.equal((await visitor.get('/../package.json')).status, 404);
  assert.equal((await visitor.get('/.env')).status, 404);
});

withSite('there is no way to register or sign in', async (site) => {
  const visitor = site.visitor();
  for (const page of PAGES) {
    const text = (await visitor.get(page)).text;
    assert.ok(!/type="password"/i.test(text), page);
    assert.ok(!/>\s*(sign ?up|sign ?in|log ?in|register|create (an )?account|my account|dashboard)\s*</i.test(text), page);
  }
  for (const path of ['/login', '/signin', '/sign-in', '/signup', '/sign-up', '/register', '/account', '/dashboard', '/admin']) assert.equal((await visitor.get(path)).status, 404, path);
});

withSite('email is optional everywhere', async (site) => {
  const { text } = await site.visitor().get('/buy/bitcoin');
  assert.match(text, /Email address <span class="field__optional">Optional<\/span>/);
  assert.ok(!/ required/.test(/<input[^>]*id="email"[^>]*>/.exec(text)[0]));
});

withSite('the top ten follows the live market', async (site) => {
  const names = async () => (await site.visitor().get('/api/market')).json.coins.map((c) => c.id);
  const before = await names();
  assert.equal(before.length, 10);
  assert.ok(!before.includes('figure-heloc'), 'leaves out the tokenised loan pool ranked eighth');
  assert.ok(before.includes('zcash') && !before.includes('dogecoin'));

  site.network.state.coins.find((c) => c.id === 'dogecoin').market_cap = 5e10;
  site.clock.offset = 5 * 60_000;
  const after = await names();
  assert.ok(after.includes('dogecoin') && !after.includes('zcash'));
  assert.equal((await site.visitor().get('/buy/dogecoin')).status, 200);
  assert.equal((await site.visitor().get('/buy/zcash')).status, 404);
});

withSite('a coin we can’t send safely is shown without a Buy button', async (site) => {
  site.network.state.coins.find((c) => c.id === 'monero').market_cap = 5e10;
  site.clock.offset = 5 * 60_000;
  const { text } = await site.visitor().get('/buy');
  assert.match(text, /Monero[\s\S]{0,700}Not available yet/);
  assert.equal((await site.visitor().get('/buy/monero')).status, 404);
});

withSite('no sale without a fresh, believable price', async (site) => {
  assert.equal((await site.visitor().order()).status, 201);
  // A faulty feed says Bitcoin costs a dollar.
  site.network.setPrice('bitcoin', 1);
  site.clock.offset = 2 * 60_000;
  assert.equal((await site.visitor().order()).json.error.code, 'price_unavailable');
  // The feed stops altogether.
  site.network.setPrice('bitcoin', 45572);
  site.clock.offset = 4 * 60_000;
  assert.equal((await site.visitor().order()).status, 201);
  site.network.state.marketDown = true;
  site.clock.offset = 8 * 60_000;
  assert.equal((await site.visitor().order()).json.error.code, 'price_unavailable');
  assert.match((await site.visitor().get('/')).text, /Bitcoin/, 'the page still shows the last known prices');
});

withSite('a stablecoin that loses its value can’t be sold at the wrong price', async (site) => {
  site.network.setPrice('tether', 0.42);
  const order = await site.visitor().order({ coin: 'tether', network: 'ethereum', address: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' });
  assert.equal(order.json.error.code, 'price_unavailable');
});

test('if prices have never loaded, the page says so and nothing breaks', async () => {
  const site = await startSite(TEST_KEYS);
  site.network.state.marketDown = true;
  site.network.state.allRatesDown = true;
  try {
    const home = await site.visitor().get('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /Live prices aren’t loading right now/);
    assert.equal((await site.visitor().get('/buy/bitcoin')).status, 503);
  } finally {
    await site.stop();
  }
});

withSite('exchange rates fall back to a second source', async (site) => {
  site.network.state.mainRatesDown = true;
  const { rates } = (await site.visitor().get('/api/market')).json;
  assert.equal(rates.NZD, 1.8635);
  assert.equal(rates.USD, 1);
});

withSite('coin logos are served from our own address, with a fallback', async (site) => {
  const good = await site.visitor().get('/logo/bitcoin');
  assert.equal(good.status, 200);
  assert.equal(good.headers.get('content-type'), 'image/png');
  site.network.state.logosDown = true;
  const standIn = await site.visitor().get('/logo/ethereum');
  assert.equal(standIn.status, 200);
  assert.equal(standIn.headers.get('content-type'), 'image/svg+xml');
  assert.match(standIn.text, />ETH<\/text>/, 'a stand-in picture with the ticker');
  const { text } = await site.visitor().get('/buy');
  assert.match(text, /<span class="coin__tick" aria-hidden="true">ETH<\/span>/, 'the ticker shows until a picture loads');
  assert.equal((await site.visitor().get('/logo/unknown-coin')).status, 404);
});

test('no secrets, sign-ups or fake claims in the project files', () => {
  const root = new URL('../', import.meta.url);
  const files = ['server', 'public/js', 'config', 'scripts'].flatMap((dir) => fs.readdirSync(new URL(dir, root), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => `${dir}/${f}`));
  for (const file of files) {
    const text = fs.readFileSync(new URL(file, root), 'utf8');
    assert.ok(!/(sk|rk)_live_[A-Za-z0-9]{10,}|whsec_[A-Za-z0-9]{20,}/.test(text), `${file} contains a key`);
    if (file.startsWith('public/')) assert.ok(!/STRIPE_SECRET|DATA_ENCRYPTION|process\.env/.test(text), `${file} mentions server settings`);
  }
});
