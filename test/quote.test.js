import test from 'node:test';
import assert from 'node:assert/strict';
import { computeQuote, parseAmount, quantityDecimals, quantityDrift } from '../public/js/shared/quote.js';
import { displayMoney, formatChange, formatPrice, formatQuantity } from '../public/js/shared/money.js';

test('reads amounts the way people type them', () => {
  assert.equal(parseAmount('100'), 10000);
  assert.equal(parseAmount(' US$1,250.50 '), 125050);
  assert.equal(parseAmount('$99.9'), 9990);
  assert.equal(parseAmount('100.'), 10000);
  for (const bad of ['', 'abc', '-5', '1e3', '10.999', '1,00', '12 34x', 'NaN', '٣٠', null, undefined, {}]) assert.equal(parseAmount(bad), null, String(bad));
});

test('US$100 of Bitcoin: fees come out of the amount, and the parts add up', () => {
  const quote = computeQuote({ amountCents: 10000, priceUsd: 45572, feeBps: 450, networkFeeCents: 150 });
  assert.deepEqual(quote, { amountCents: 10000, serviceFeeCents: 450, networkFeeCents: 150, netCents: 9400, quantity: '0.00206267' });
  assert.equal(quote.serviceFeeCents + quote.networkFeeCents + quote.netCents, quote.amountCents);
});

test('never rounds in a way that promises more than the money buys', () => {
  for (const price of [45572.123456, 1489.7, 443.77, 57.77, 0.999274, 0.278089, 0.04788824, 0.00000512]) {
    for (const amountCents of [3000, 9999, 10000, 12345, 50000]) {
      const quote = computeQuote({ amountCents, priceUsd: price, feeBps: 450, networkFeeCents: 30 });
      const value = Number(quote.quantity) * price * 100;
      assert.ok(value <= quote.netCents + 1e-6, `${price} ${amountCents}`);
      assert.ok(quote.netCents - value < 1, 'within one cent');
      assert.equal(quote.serviceFeeCents + quote.networkFeeCents + quote.netCents, amountCents);
    }
  }
});

test('refuses unusable prices and amounts the fees would swallow', () => {
  const base = { amountCents: 10000, priceUsd: 100, feeBps: 450, networkFeeCents: 0 };
  for (const priceUsd of [0, -1, NaN, Infinity, null, undefined, 'x']) assert.equal(computeQuote({ ...base, priceUsd }), null);
  assert.equal(computeQuote({ ...base, amountCents: 100, networkFeeCents: 200 }), null);
  assert.equal(computeQuote({ ...base, amountCents: 10.5 }), null);
});

test('shows sensible precision for big and small coins', () => {
  assert.equal(quantityDecimals(45572), 8);
  assert.equal(quantityDecimals(1), 3);
  assert.equal(quantityDecimals(0.000005), 2);
  assert.equal(quantityDrift('1.00', '1.02').toFixed(2), '0.02');
});

test('display currencies are estimates and never change the US dollar figure', () => {
  const rates = { USD: 1, NZD: 1.8648 };
  assert.equal(displayMoney(100, 'amount', 'USD', rates), 'US$100.00');
  assert.equal(displayMoney(100, 'amount', 'NZD', rates), '≈ NZ$186.48');
  assert.equal(displayMoney(100, 'amount', 'GBP', rates), 'US$100.00', 'falls back to US dollars without a rate');
  assert.equal(formatPrice(45572), 'US$45,572');
  assert.equal(formatPrice(0.0000512), 'US$0.00005120');
  assert.equal(formatQuantity('1234567.89'), '1,234,567.89');
  assert.deepEqual(formatChange(-0.17149), { text: '−0.17%', direction: 'down' });
  assert.equal(formatChange(null), null);
});
