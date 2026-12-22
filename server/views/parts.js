// Pieces shared by several pages.

import { html, raw } from '../html.js';
import { displayMoney, formatChange } from '../../public/js/shared/money.js';

/** A US dollar figure shown in the visitor's display currency. The browser updates it in place. */
export const money = (usd, kind, ctx) =>
  html`<span class="money" data-usd="${usd}" data-kind="${kind}">${displayMoney(usd, kind, ctx.currency, ctx.rates)}</span>`;

/** A coin: the official logo set in Southmint's ring. The ticker shows until the logo has loaded. */
export const coin = (c, size, { lazy = true } = {}) => html`<span class="coin coin--${size}">
  <span class="coin__in"><span class="coin__face"><span class="coin__tick" aria-hidden="true">${c.symbol.slice(0, 4)}</span><img src="/logo/${c.id}" alt="" width="96" height="96" decoding="async" ${raw(lazy ? 'loading="lazy"' : 'fetchpriority="high"')}></span><span class="coin__back"></span></span>
</span>`;

export const change = (percent) => {
  const result = formatChange(percent);
  if (!result) return html`<span class="change change--flat"><span class="sr">24-hour change not available</span></span>`;
  return html`<span class="change change--${result.direction}"><span class="sr">Change over 24 hours: </span>${result.text}</span>`;
};

const PATHS = {
  arrow: 'M5 12h13M12.5 6l6 6-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  chevron: 'M6 9.5l6 6 6-6',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  print: 'M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z',
  menu: 'M4 8h16M4 16h16',
  close: 'M6 6l12 12M18 6L6 18',
  info: 'M12 11v5.5M12 7.6v.1M12 21a9 9 0 100-18 9 9 0 000 18z',
  lock: 'M7 11V8a5 5 0 0110 0v3M5.5 11h13v9h-13z',
  paste: 'M9 5H6v15h12V5h-3M9 3.5h6v3H9z',
  out: 'M9 6h9v9M18 6L7 17',
  alert: 'M12 9v4.5M12 16.8v.1M12 3.8L2.8 20h18.4z',
};
export const icon = (name) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;

/** A time in the visitor's own time zone (the browser rewrites it; UTC is the fallback). */
export const time = (ms, style = 'full') => {
  const date = new Date(ms);
  const clock = `${date.toISOString().slice(11, 16)} UTC`;
  const day = (options) => date.toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
  const text = { clock, short: `${day({ day: 'numeric', month: 'short' })}, ${clock}`, full: `${day({ day: 'numeric', month: 'long', year: 'numeric' })}, ${clock}` }[style];
  return html`<time datetime="${date.toISOString()}" data-style="${style}">${text}</time>`;
};
