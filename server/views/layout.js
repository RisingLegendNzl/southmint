import { html, jsonBlock, raw } from '../html.js';
import { CURRENCIES } from '../../public/js/shared/money.js';
import { logo } from './brand.js';
import { icon } from './parts.js';

const NAV = [
  ['/buy', 'Cryptocurrencies'],
  ['/#how-it-works', 'How it works'],
  ['/#fees', 'Fees'],
  ['/#faq', 'FAQ'],
  ['/track', 'Track order'],
];

const links = (current) => NAV.map(([href, label]) => html`<a href="${href}" ${raw(href === current ? 'aria-current="page"' : '')}>${label}</a>`);

function notice(mode) {
  if (mode === 'test') return html`<p class="notice notice--test"><strong>Test mode.</strong> No real money moves and no crypto is sent.</p>`;
  if (mode === 'off') return html`<p class="notice">We’re not open for orders yet, so nothing can be bought or charged.</p>`;
  return null;
}

function currencyMenu(currency) {
  return html`
    <button class="currency" type="button" popovertarget="currency-menu" aria-label="Display currency: ${CURRENCIES[currency].name}. Change it">
      <span data-currency-label>${currency} ${CURRENCIES[currency].symbol}</span>${icon('chevron')}
    </button>
    <div class="pop pop--currency" id="currency-menu" popover>
      <fieldset>
        <legend>Show prices in</legend>
        ${Object.entries(CURRENCIES).map(([code, c]) => html`<label class="pick">
          <input type="radio" name="currency" value="${code}" ${raw(code === currency ? 'checked' : '')}>
          <span class="pick__coin" aria-hidden="true">${c.symbol}</span>
          <span class="pick__name">${c.name}</span><span class="pick__code">${code}</span>
        </label>`)}
      </fieldset>
      <p>This only changes how prices look. You always pay in US dollars.</p>
    </div>`;
}

function footer({ config, year }) {
  const { legalName, address, registration, supportEmail } = config.business;
  return html`
  <footer class="foot">
    <div class="wrap foot__grid">
      <div class="foot__brand">
        <a href="/" class="foot__logo">${logo()}</a>
        <p>Crypto, made simple.</p>
      </div>
      <nav aria-label="Buy"><h2>Buy</h2><a href="/buy">All cryptocurrencies</a><a href="/#how-it-works">How it works</a><a href="/#fees">Fees</a></nav>
      <nav aria-label="Help"><h2>Help</h2><a href="/track">Track order</a><a href="/#faq">FAQ</a><a href="/#support">Support</a></nav>
      <nav aria-label="Legal"><h2>Legal</h2><a href="/terms">Terms and conditions</a><a href="/privacy">Privacy policy</a><a href="/risk">Risks</a></nav>
    </div>
    <div class="wrap foot__small">
      <p>Crypto prices can fall sharply and you could lose all the money you put in. Only spend what you can afford to lose. <a href="/risk">Read the risks</a></p>
      <p>${legalName
        ? html`Southmint is operated by ${legalName}${address ? html`, ${address}` : ''}.${registration ? html` ${registration}.` : ''}${supportEmail ? html` <a href="mailto:${supportEmail}">${supportEmail}</a>` : ''}`
        : 'Southmint hasn’t launched yet. The operator’s name, address and registration will appear here before the first order is taken.'}</p>
      <p><a href="https://www.coingecko.com/?utm_source=southmint&amp;utm_medium=referral" rel="noopener">Price data by CoinGecko</a>. Coin names and logos belong to their owners, who don’t endorse Southmint. © ${year} Southmint</p>
    </div>
  </footer>`;
}

/** Wraps a page's content in the shared frame. */
export function layout(ctx, { title, description, path, body, scripts = [], data = null, noindex = false, head = null, bodyClass = '' }) {
  const { config, assets } = ctx;
  const fullTitle = path === '/' ? title : `${title} | Southmint`;
  const canonical = config.baseUrl + path;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fullTitle}</title>
<meta name="description" content="${description}">
${noindex ? html`<meta name="robots" content="noindex, nofollow">` : html`<link rel="canonical" href="${canonical}">`}
<meta property="og:site_name" content="Southmint">
<meta property="og:type" content="website">
<meta property="og:title" content="${fullTitle}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${config.baseUrl}/img/og.png">
<meta property="og:image:alt" content="Southmint. Crypto, made simple.">
<meta name="twitter:card" content="summary_large_image">
<meta name="application-name" content="Southmint">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="${assets.url('/img/favicon.svg')}" type="image/svg+xml">
<link rel="icon" href="${assets.url('/img/favicon-32.png')}" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="${assets.url('/img/apple-touch-icon.png')}">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/fonts/dm-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assets.url('/css/site.css')}">
${head}
</head>
<body class="${bodyClass}">
<a class="skip" href="#main">Skip to main content</a>
${notice(ctx.mode)}
<header class="top">
  <div class="wrap top__row">
    <a class="top__logo" href="/">${logo()}</a>
    <nav class="top__nav" aria-label="Main">${links(path)}</nav>
    <div class="top__tools">
      ${currencyMenu(ctx.currency)}
      <button class="burger" type="button" popovertarget="menu" aria-label="Menu">${icon('menu')}</button>
      <nav class="pop pop--menu" id="menu" popover aria-label="Main">${links(path)}</nav>
    </div>
  </div>
</header>
<main id="main" tabindex="-1">
${body}
</main>
${footer(ctx)}
<div class="toast" role="status" aria-live="polite" data-toast></div>
${jsonBlock('site-data', { currency: ctx.currency, rates: ctx.rates, currencies: Object.keys(CURRENCIES), secure: config.baseUrl.startsWith('https://') })}
${data ? jsonBlock('page-data', data) : null}
<script type="module" src="${assets.url('/js/site.js')}"></script>
${scripts.map((src) => html`<script type="module" src="${assets.url(src)}"></script>`)}
</body>
</html>`;
}
