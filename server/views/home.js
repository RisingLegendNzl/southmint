import { html, raw } from '../html.js';
import { NETWORKS } from '../../config/coins.js';
import { coinSupport } from '../networks.js';
import { computeQuote } from '../../public/js/shared/quote.js';
import { formatCents, formatPrice, formatQuantity } from '../../public/js/shared/money.js';
import { artChoose, artDetails, artReceipt, heroTrack, sharedDefs } from './art.js';
import { faq, percent, plainText } from './faq.js';
import { change, coin, icon, money, time } from './parts.js';

export const defaultNetworkFee = (coinId) => NETWORKS[coinSupport(coinId)?.networks[0]]?.networkFeeUsdCents ?? 0;

const example = (c, config, cents = 10000) =>
  computeQuote({ amountCents: cents, priceUsd: c.price, feeBps: config.pricing.feeBps, networkFeeCents: defaultNetworkFee(c.id) });

/* ---------- coin cards ---------- */

const coinCard = (c, ctx, heading) => html`<li class="card" data-coin="${c.id}">
  ${coin(c, 'md')}
  <${raw(heading)} class="card__name">${c.name} <span>${c.symbol}</span></${raw(heading)}>
  <p class="card__price">${money(c.price, 'price', ctx)}</p>
  <p class="card__change" data-change>${change(c.change24h)}</p>
  ${c.supported
    ? html`<a class="btn btn--primary card__buy" href="/buy/${c.id}" aria-label="Buy ${c.name}">Buy</a>`
    : html`<span class="card__soon">Not available yet</span>`}
</li>`;

function coinGrid(ctx, heading) {
  const { coins } = ctx.market;
  if (!coins.length) {
    return html`<div class="loading" data-loading-prices>
      <p><strong>Live prices aren’t loading right now.</strong> We’re trying again and will show them as soon as they’re back.</p>
      <ul class="cards" aria-hidden="true">${Array.from({ length: 10 }, () => html`<li class="card card--blank"><span class="blank blank--coin"></span><span class="blank"></span><span class="blank blank--short"></span></li>`)}</ul>
    </div>`;
  }
  return html`<ul class="cards">${coins.map((c) => coinCard(c, ctx, heading))}</ul>`;
}

const priceNote = (ctx) => html`<p class="price-note">
  ${ctx.market.coins.length
    ? html`<span data-price-age>${ctx.market.stale ? 'Prices may be out of date. Last updated' : 'Prices updated'} ${time(ctx.market.at, 'clock')}.</span> <span class="price-note__estimate" data-only-local ${raw(ctx.currency === 'USD' ? 'hidden' : '')}>Prices in <span data-currency-code>${ctx.currency}</span> are estimates. You pay in US dollars.</span>`
    : ''}
</p>`;

/* ---------- sections ---------- */

function quickBuy(ctx, coins) {
  const first = coins[0];
  const quote = example(first, ctx.config);
  return html`<form class="glass quick" action="/buy" method="get" data-quick>
    <div class="quick__row">
      <label class="quick__field"><span>You pay</span>
        <span class="quick__input"><span aria-hidden="true">US$</span><input name="amount" inputmode="decimal" autocomplete="off" value="100" aria-label="Amount in US dollars"></span></label>
      <label class="quick__field quick__field--coin"><span>You buy</span>
        <span class="quick__select"><select name="coin" aria-label="Cryptocurrency">${coins.map((c) => html`<option value="${c.id}">${c.name}</option>`)}</select>${icon('chevron')}</span></label>
    </div>
    <p class="quick__out" aria-live="polite">You get about <strong data-quick-out>${quote ? `${formatQuantity(quote.quantity)} ${first.symbol}` : '–'}</strong> <span>after fees</span></p>
    <button class="btn btn--primary btn--block" type="submit" data-quick-button>Buy ${first.name}</button>
  </form>`;
}

function hero(ctx) {
  const { coins } = ctx.market;
  const buyable = coins.filter((c) => c.supported);
  const showpieces = [...coins.filter((c) => !c.stable), ...coins.filter((c) => c.stable)].slice(0, 7);
  return html`<section class="hero">
    <div class="hero__copy">
      <h1>Crypto, made&nbsp;simple.</h1>
      <p class="lead">Discover a simpler way to buy your favourite cryptocurrencies with Southmint.</p>
      <div class="actions">
        <a class="btn btn--primary btn--lg" href="#cryptocurrencies">Explore Cryptocurrencies</a>
        <a class="btn btn--quiet btn--lg" href="#how-it-works">How It Works</a>
      </div>
      <ul class="hero__facts">
        <li>${icon('check')}No account or password</li>
        <li>${icon('check')}Every fee shown before you pay</li>
        <li>${icon('check')}Always charged in US dollars</li>
      </ul>
    </div>
    <div class="hero__stage">
      ${heroTrack(showpieces)}
      ${buyable.length ? quickBuy(ctx, buyable) : ''}
    </div>
  </section>`;
}

function popular(ctx) {
  const picks = ctx.market.coins.filter((c) => !c.stable && c.supported).sort((a, b) => b.volume - a.volume).slice(0, 3);
  if (picks.length < 3) return '';
  const { minCents, maxCents } = ctx.config.limits;
  const amounts = [5000, 10000, 25000].filter((cents) => cents >= minCents && cents <= maxCents);
  return html`<section class="section section--first wrap" aria-labelledby="popular-title">
    <div class="section__head">
      <h2 id="popular-title">Popular right now</h2>
      <p>The three most traded coins of the past 24 hours, leaving out stablecoins. Pick an amount to get started.</p>
    </div>
    <ul class="popular">
      ${picks.map((c) => html`<li class="popular__item" data-coin="${c.id}">
        ${coin(c, 'lg')}
        <div class="popular__text"><h3>${c.name}</h3><p>${money(c.price, 'price', ctx)} <span data-change>${change(c.change24h)}</span></p></div>
        <p class="popular__amounts">${amounts.map((cents) => html`<a class="chip" href="/buy/${c.id}?amount=${cents / 100}" aria-label="Buy ${formatCents(cents, { trim: true })} of ${c.name}">${formatCents(cents, { trim: true })}</a>`)}</p>
      </li>`)}
    </ul>
  </section>`;
}

const topTen = (ctx) => html`<section class="section wrap" id="cryptocurrencies" aria-labelledby="top-title">
  <div class="section__head">
    <h2 id="top-title">Top 10 cryptocurrencies</h2>
    <p>Ranked by market value and updated from the live market.</p>
  </div>
  ${coinGrid(ctx, 'h3')}
  ${priceNote(ctx)}
</section>`;

const howItWorks = (ctx) => html`<section class="section section--tint" id="how-it-works" aria-labelledby="how-title">
  <div class="wrap">
    <div class="section__head"><h2 id="how-title">How it works</h2></div>
    <ol class="steps">
      <li>${artChoose(ctx.market.coins.slice(0, 5))}<div><h3>Choose your crypto</h3><p>Browse the available cryptocurrencies and select the one you want to purchase.</p></div></li>
      <li>${artDetails()}<div><h3>Enter your details</h3><p>Choose your purchase amount and provide your receiving wallet address.</p></div></li>
      <li>${artReceipt()}<div><h3>Complete your purchase</h3><p>Pay securely and receive your order confirmation.</p></div></li>
    </ol>
  </div>
</section>`;

function why(ctx) {
  const { config, market } = ctx;
  const first = market.coins.find((c) => c.supported);
  const quote = first && example(first, config);
  const share = (cents) => Math.max(1.6, (cents / 10000) * 100).toFixed(2);
  return html`<section class="section wrap why" aria-labelledby="why-title">
    <div class="why__list">
      <h2 id="why-title">Why Southmint</h2>
      <dl>
        <div><dt>No account to create</dt><dd>Buy as a guest. You get an order reference and a lookup code, and that’s all you need to follow your order.</dd></div>
        <div><dt>Your wallet address is checked</dt><dd>We test every address against its network’s own format before you pay, which catches most typing mistakes.</dd></div>
        <div><dt>Your card details go to Stripe</dt><dd>The card form belongs to Stripe. Southmint never sees or stores your card number.</dd></div>
        <div><dt>Plain words</dt><dd>No trading screens and no jargon. If we have to use a technical term, we explain it.</dd></div>
      </dl>
    </div>
    <div class="fees" id="fees">
      <h2>Where US$100 goes</h2>
      ${quote ? html`
      <p>An example using ${first.name} at the current price of <span class="nowrap">${formatPrice(first.price)}</span>.</p>
      <svg class="fees__bar" viewBox="0 0 100 9" preserveAspectRatio="none" aria-hidden="true">
        <rect width="100" height="9" class="bar-coin"/>
        <rect x="${(100 - share(quote.networkFeeCents) - share(quote.serviceFeeCents)).toFixed(2)}" width="${share(quote.serviceFeeCents)}" height="9" class="bar-service"/>
        <rect x="${(100 - share(quote.networkFeeCents)).toFixed(2)}" width="${share(quote.networkFeeCents)}" height="9" class="bar-network"/>
      </svg>
      <dl class="sum">
        <div class="sum--coin"><dt>Buys ${first.name}</dt><dd>${formatCents(quote.netCents)}</dd></div>
        <div class="sum--service"><dt>Service fee, ${percent(config.pricing.feeBps)}</dt><dd>${formatCents(quote.serviceFeeCents)}</dd></div>
        <div class="sum--network"><dt>Network fee for ${first.name}</dt><dd>${formatCents(quote.networkFeeCents)}</dd></div>
        <div class="sum__total"><dt>You pay</dt><dd>US$100.00</dd></div>
      </dl>
      <p class="fees__out">You’d get about <strong>${formatQuantity(quote.quantity)} ${first.symbol}</strong></p>
      <p class="small">The network fee depends on the coin and network. You always see the exact figures before you pay.</p>` : html`<p>Our service fee is ${percent(config.pricing.feeBps)} of your order. A network fee covers sending your coin. You see both before you pay.</p>`}
    </div>
  </section>`;
}

const questions = (items) => html`<section class="section wrap faq" id="faq" aria-labelledby="faq-title">
  <div class="faq__head"><h2 id="faq-title">Frequently asked questions</h2><p>Can’t find what you need? <a href="#support">Contact support</a></p></div>
  <div class="faq__list">${items.map(({ q, a }) => html`<details name="faq"><summary>${q}${icon('chevron')}</summary><div class="faq__body">${a}</div></details>`)}</div>
</section>`;

const support = ({ config }) => html`<section class="wrap" id="support" aria-labelledby="support-title">
  <div class="support">
    <div>
      <h2 id="support-title">Need a hand?</h2>
      <p>${config.business.supportEmail
        ? 'Email us and include your order reference if you have one. Never send us your wallet’s recovery phrase or your card number.'
        : 'Our support email will appear here before we take our first order. We’ll never ask for your wallet’s recovery phrase or your card number.'}</p>
    </div>
    <div class="actions">
      ${config.business.supportEmail ? html`<a class="btn btn--white btn--lg" href="mailto:${config.business.supportEmail}">${config.business.supportEmail}</a>` : ''}
      <a class="btn btn--clear btn--lg" href="/track">Track an order</a>
    </div>
  </div>
</section>`;

export function homePage(ctx) {
  const items = faq({ config: ctx.config, coins: ctx.market.coins });
  const structured = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', name: 'Southmint', url: ctx.config.baseUrl, logo: `${ctx.config.baseUrl}/img/icon-512.png`, slogan: 'Crypto, made simple.' },
      { '@type': 'WebSite', name: 'Southmint', url: ctx.config.baseUrl },
      { '@type': 'FAQPage', mainEntity: items.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plainText(a) } })) },
    ],
  };
  return {
    title: 'Southmint | Crypto, made simple.',
    description: 'Buy Bitcoin, Ethereum and the rest of the top ten cryptocurrencies with a card. No account, clear fees, and always charged in US dollars.',
    path: '/',
    head: raw(`<script type="application/ld+json">${JSON.stringify(structured).replace(/</g, '\\u003c')}</script>`),
    scripts: ['/js/home.js'],
    data: {
      feeBps: ctx.config.pricing.feeBps,
      limits: ctx.config.limits,
      coins: ctx.market.coins.filter((c) => c.supported).map((c) => ({ id: c.id, name: c.name, symbol: c.symbol, price: c.price, networkFeeCents: defaultNetworkFee(c.id) })),
    },
    body: html`${sharedDefs}${hero(ctx)}${popular(ctx)}${topTen(ctx)}${howItWorks(ctx)}${why(ctx)}${questions(items)}${support(ctx)}`,
  };
}

export const coinsPage = (ctx) => ({
  title: 'Buy cryptocurrency',
  description: 'Choose from the ten largest cryptocurrencies, ranked live by market value. No account needed.',
  path: '/buy',
  scripts: ['/js/home.js'],
  body: html`<section class="wrap page">
    <h1>Choose your cryptocurrency</h1>
    <p class="lead">The ten largest by market value, updated from the live market.</p>
    ${coinGrid(ctx, 'h2')}
    ${priceNote(ctx)}
  </section>`,
});
