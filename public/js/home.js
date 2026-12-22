// The calculator in the homepage hero.

import { $, data, on } from './shared/page.js';
import { computeQuote, parseAmount } from './shared/quote.js';
import { formatCents, formatQuantity } from './shared/money.js';

const form = $('[data-quick]');
if (form) {
  const out = $('[data-quick-out]', form);
  const button = $('[data-quick-button]', form);
  const { amount, coin: select } = form.elements;

  const update = () => {
    const coin = data.coins.find((c) => c.id === select.value);
    const cents = parseAmount(amount.value);
    const { minCents, maxCents } = data.limits;
    const allowed = cents !== null && cents >= minCents && cents <= maxCents;
    const quote = allowed && computeQuote({ amountCents: cents, priceUsd: coin.price, feeBps: data.feeBps, networkFeeCents: coin.networkFeeCents });
    out.parentElement.classList.toggle('is-limit', !quote);
    out.textContent = quote ? `${formatQuantity(quote.quantity)} ${coin.symbol}` : `– (enter ${formatCents(minCents, { trim: true })} to ${formatCents(maxCents, { trim: true })})`;
    button.textContent = `Buy ${coin.name}`;
    button.disabled = !quote;
  };
  form.addEventListener('input', update);
  form.addEventListener('submit', () => { amount.value = String(parseAmount(amount.value) / 100); });
  on('prices', (market) => {
    for (const coin of data.coins) coin.price = market.coins.find((c) => c.id === coin.id)?.price ?? coin.price;
    update();
  });
  update();
}
