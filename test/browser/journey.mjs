// The customer's journey in a real browser. Optional: needs Playwright (npm install --no-save playwright).
// Run with: node --disable-warning=ExperimentalWarning test/browser/journey.mjs
//
// Stripe's own card form can't load without real Stripe keys, so a simple stand-in takes its place here.

import assert from 'node:assert/strict';
import { base58CheckEncode } from '../../server/address.js';
import { TEST_KEYS, WALLET, startSite } from '../support/site.js';

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright').then((m) => m.default ?? m);

const FAKE_STRIPE_JS = `
window.Stripe = () => ({
  elements: ({ clientSecret }) => ({
    clientSecret,
    create: () => {
      const on = {};
      return {
        on: (name, callback) => { on[name] = callback; },
        mount: (selector) => {
          document.querySelector(selector).innerHTML = '<label class="field__label" for="card">Card number (test stand-in)</label><input class="input" id="card">';
          setTimeout(() => on.ready(), 60);
        },
      };
    },
  }),
  confirmPayment: async ({ elements }) =>
    (await fetch('https://api.stripe.com/stand-in', { method: 'POST', body: JSON.stringify({ secret: elements.clientSecret, card: document.getElementById('card').value }) })).json(),
});`;

const browser = await chromium.launch();
const problems = [];
let checks = 0;
const step = (text) => { checks++; console.log(`  ✓ ${text}`); };

async function open(site, size) {
  const context = await browser.newContext({ viewport: size, permissions: ['clipboard-read', 'clipboard-write'] });
  await context.route('https://js.stripe.com/**', (route) => route.fulfill({ contentType: 'text/javascript', body: FAKE_STRIPE_JS }));
  await context.route('https://api.stripe.com/**', async (route) => {
    const { secret, card } = JSON.parse(route.request().postData());
    const id = secret.split('_secret')[0];
    const cors = { 'access-control-allow-origin': '*' };
    if (card === 'declined') {
      const payment = site.network.settle(id, 'insufficient_funds');
      await site.webhook('payment_intent.payment_failed', payment);
      return route.fulfill({ headers: cors, json: { error: { type: 'card_error', message: 'Your card has insufficient funds.' } } });
    }
    const payment = site.network.settle(id);
    if (card !== 'no-webhook') await site.webhook('payment_intent.succeeded', payment);
    return route.fulfill({ headers: cors, json: { paymentIntent: { id, status: 'succeeded' } } });
  });
  const page = await context.newPage();
  // Moving on before a page transition has finished makes the browser report it as aborted. That's harmless.
  page.on('pageerror', (error) => { if (!/Transition was (aborted|skipped)/.test(error.message)) problems.push(`${page.url()}: ${error.message}`); });
  page.on('console', (message) => { if (message.type() === 'error' && !/status of (404|409|422|503)/.test(message.text())) problems.push(`${page.url()}: ${message.text()}`); });
  return { context, page };
}

const sizes = { phone: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, desktop: { width: 1440, height: 900 } };

for (const [name, size] of Object.entries(sizes)) {
  console.log(`\nBuying Bitcoin on a ${name}, with no email`);
  const site = await startSite(TEST_KEYS);
  const { context, page } = await open(site, size);

  await page.goto(site.base);
  await page.getByRole('link', { name: 'Explore Cryptocurrencies' }).click();
  await page.locator('#cryptocurrencies').getByRole('link', { name: 'Buy Bitcoin' }).click();
  await page.waitForURL('**/buy/bitcoin');
  await page.getByLabel('Amount in US dollars').fill('100');
  await page.locator('.buy__main [data-out="quantity"]').filter({ hasText: '0.00206267' }).waitFor();
  step('US$100 shows 0.00206267 BTC');

  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.getByText('Enter your Bitcoin wallet address.').waitFor();
  step('explains what’s missing instead of continuing');

  await page.evaluate((text) => navigator.clipboard.writeText(text), WALLET);
  await page.getByRole('button', { name: 'Paste' }).click();
  await page.getByText('That’s a valid Bitcoin address').waitFor();
  await page.getByLabel(/I’m 18 or older/).check();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.waitForURL('**/pay/SM-*');
  step('goes to payment with the email left blank');

  await page.locator('#card').fill('declined');
  await page.getByRole('button', { name: 'Pay US$100.00' }).click();
  await page.getByText('Your card has insufficient funds.').waitFor();
  step('a declined card is explained and can be retried');
  await page.locator('#card').fill('ok');
  await page.getByRole('button', { name: 'Pay US$100.00' }).click();
  await page.waitForURL('**/order/SM-*');
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor();
  step('shows the confirmation');

  await page.getByRole('button', { name: 'Copy order details' }).click();
  const details = await page.evaluate(() => navigator.clipboard.readText());
  for (const text of ['US$100.00', '0.00206267 BTC', WALLET, 'Payment: Confirmed']) assert.ok(details.includes(text), text);
  await page.getByRole('button', { name: 'Copy order reference' }).click();
  const reference = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(reference, /^SM-/);
  const code = /private\): (\S+)/.exec(details)[1];
  step('copies the reference and the details');
  await page.pdf({ format: 'A4' }).then((pdf) => assert.ok(pdf.length > 5000));
  step('prints');

  await site.orders.operator.markSent(reference, 'ab'.repeat(32));
  await page.reload();
  await page.getByRole('heading', { name: 'Your Bitcoin is on its way' }).waitFor();
  step('shows when the order has been sent');

  const other = await open(site, size);
  await other.page.goto(`${site.base}/track`);
  await other.page.getByLabel('Order reference').fill(reference);
  await other.page.getByLabel('Lookup code').fill('ZZZZ-ZZZZ');
  await other.page.getByRole('button', { name: 'Find my order' }).click();
  await other.page.getByText('We couldn’t find an order').waitFor();
  await other.page.getByLabel('Lookup code').fill(code.toLowerCase());
  await other.page.getByRole('button', { name: 'Find my order' }).click();
  await other.page.waitForURL('**/order/SM-*');
  await other.page.getByRole('heading', { name: 'Your Bitcoin is on its way' }).waitFor();
  step('can be found on another device with both codes, and only with both');
  await other.context.close();
  await context.close();
  await site.stop();
}

{
  console.log('\nDisplay currency');
  const site = await startSite(TEST_KEYS);
  const { context, page } = await open(site, sizes.desktop);
  await page.goto(`${site.base}/buy/bitcoin?amount=100`);
  for (const [currency, sign] of [['New Zealand dollar', 'NZ$'], ['Australian dollar', 'A$'], ['British pound', '£'], ['Euro', '€'], ['Canadian dollar', 'CA$']]) {
    await page.locator('.currency').click();
    await page.locator('.pick', { hasText: currency }).click();
    await page.locator('.summary__estimate .money').filter({ hasText: `≈ ${sign}` }).waitFor();
    assert.equal(await page.locator('.sum__total dd').textContent(), 'US$100.00');
  }
  step('all five update the estimate and leave US$100.00 alone');
  await page.goto(site.base);
  assert.match(await page.locator('#cryptocurrencies .card__price').first().textContent(), /≈ CA\$/);
  assert.ok(await page.getByText('are estimates. You pay in US dollars.').isVisible());
  step('is remembered on the next page and labelled as an estimate');
  await page.goto(`${site.base}/buy/bitcoin?amount=100`);
  await page.locator('#address').fill(WALLET);
  await page.getByLabel(/I’m 18 or older/).check();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.waitForURL('**/pay/SM-*');
  const [payment] = site.network.state.payments.values();
  assert.deepEqual([payment.amount, payment.currency], [10000, 'usd']);
  step('Stripe is still asked for US$100.00');

  console.log('\nCancelling');
  await page.getByRole('button', { name: 'Cancel this order' }).click();
  await page.getByRole('heading', { name: 'This order was cancelled' }).waitFor();
  step('closes the order and says nothing was charged');
  await context.close();
  await site.stop();
}

{
  console.log('\nWallets and networks');
  const site = await startSite(TEST_KEYS);
  const { context, page } = await open(site, sizes.phone);
  await page.goto(`${site.base}/buy/tether`);
  await page.locator('#address').fill(base58CheckEncode(Buffer.concat([Buffer.from([0x41]), Buffer.alloc(20, 9)])));
  await page.getByText('That’s a valid Tron address').waitFor();
  assert.ok(await page.getByRole('radio', { name: /Tron/ }).isChecked());
  step('works out the network from the address');
  await page.locator('.network', { hasText: 'Ethereum' }).click();
  await page.getByText('That’s a Tron address, but Ethereum is selected.').waitFor();
  await page.getByRole('button', { name: 'Use Tron' }).click();
  await page.getByText('That’s a valid Tron address').waitFor();
  step('stops a mismatch and offers the fix');

  await page.goto(`${site.base}/buy/usd-coin`);
  await page.locator('#address').fill('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed');
  await page.getByText('This address works on more than one network.').waitFor();
  await page.locator('.network', { hasText: 'Base' }).click();
  await page.getByText('That’s a valid Base address').waitFor();
  step('asks when an address suits two networks');

  await page.goto(`${site.base}/buy/ripple`);
  await page.locator('#address').fill('X7AcgcsBL6XDcUb289X4mJ8djcdyKaGZMhc9YTE92ehJ2Fu');
  await page.getByText('That’s a valid XRP Ledger address').waitFor();
  assert.equal(await page.getByLabel('Destination tag').inputValue(), '1');
  step('picks up an XRP destination tag');

  await page.goto(`${site.base}/buy/bitcoin`);
  await page.locator('#address').fill(`${WALLET.slice(0, -1)}r`);
  await page.getByText('That address has a mistake in it.').waitFor();
  await page.getByLabel('Amount in US dollars').fill('5000');
  await page.getByText('The largest order is US$500.').waitFor();
  step('catches a typo and an amount that’s too large');

  console.log('\nWith an email, and with a late webhook');
  await page.getByLabel('Amount in US dollars').fill('50');
  await page.locator('#address').fill(WALLET);
  await page.locator('#email').fill('sam@example.com');
  await page.getByLabel(/I’m 18 or older/).check();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await page.waitForURL('**/pay/SM-*');
  assert.equal([...site.network.state.payments.values()].at(-1).receipt_email, 'sam@example.com');
  await page.locator('#card').fill('no-webhook');
  await page.getByRole('button', { name: 'Pay US$50.00' }).click();
  await page.getByRole('heading', { name: 'Payment confirmed' }).waitFor();
  step('the server confirms the payment with Stripe itself');
  await context.close();
  await site.stop();
}

{
  console.log('\nEvery page at every width');
  const site = await startSite({ ...TEST_KEYS, BUYER_DETAILS: 'collect' });
  const { context, page } = await open(site, sizes.phone);
  await page.goto(`${site.base}/buy/bitcoin`);
  const paths = ['/', '/buy', '/buy/bitcoin', '/buy/tether', '/buy/ripple', '/track', '/terms', '/privacy', '/risk', '/missing'];
  for (const width of [320, 360, 390, 430, 768, 820, 1024, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of paths) {
      await page.goto(site.base + path);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (extra > 0) problems.push(`${path} scrolls sideways by ${extra}px at ${width}px`);
      const small = width <= 430 ? await page.evaluate(() => [...document.querySelectorAll('.btn, .chip, .currency, .burger, summary, .network')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43).map((e) => e.textContent.trim().slice(0, 30))) : [];
      if (small.length) problems.push(`${path} at ${width}px has small buttons: ${small.join(', ')}`);
    }
  }
  step(`${paths.length} pages at 9 widths, 320 to 1920: no sideways scrolling, no tiny buttons`);
  await context.close();
  await site.stop();
}

await browser.close();
if (problems.length) {
  console.error(`\nProblems:\n${[...new Set(problems)].join('\n')}`);
  process.exit(1);
}
console.log(`\nAll ${checks} checks passed, with no browser errors.`);
