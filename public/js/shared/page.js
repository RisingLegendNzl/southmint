// Shared helpers for every page: display currency, live prices, messages and API calls.

import { BASE_CURRENCY, CURRENCIES, displayMoney, formatChange } from './money.js';

const read = (id) => JSON.parse(document.getElementById(id)?.textContent ?? 'null');
const site = read('site-data');

export const data = read('page-data');
export const state = { currency: site.currency, rates: site.rates };
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const listeners = { currency: [], prices: [] };
export const on = (event, callback) => listeners[event].push(callback);
const tell = (event, value) => listeners[event].forEach((callback) => callback(value));

/* ---------- money ---------- */

export function paintMoney(root = document) {
  for (const node of $$('.money', root)) node.textContent = displayMoney(Number(node.dataset.usd), node.dataset.kind, state.currency, state.rates);
}

export function setCurrency(code) {
  if (!site.currencies.includes(code)) return;
  state.currency = code;
  // A session cookie: it lasts until the browser closes, and lets the server draw the right prices first time.
  document.cookie = `southmint_currency=${code}; Path=/; SameSite=Lax${site.secure ? '; Secure' : ''}`;
  $('[data-currency-label]').textContent = `${code} ${CURRENCIES[code].symbol}`;
  $('.currency').setAttribute('aria-label', `Display currency: ${CURRENCIES[code].name}. Change it`);
  for (const node of $$('[data-currency-code]')) node.textContent = code;
  for (const node of $$('[data-only-local]')) node.hidden = code === BASE_CURRENCY;
  paintMoney();
  tell('currency', code);
}

/* ---------- live prices ---------- */

export async function refreshPrices() {
  const market = await fetch('/api/market').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!market) return null;
  state.rates = market.rates;
  for (const coin of market.coins) {
    for (const card of $$(`[data-coin="${CSS.escape(coin.id)}"]`)) {
      const price = $('.money', card);
      if (price) price.dataset.usd = coin.price;
      const badge = $('[data-change] .change', card);
      const change = formatChange(coin.change24h);
      if (badge && change) {
        badge.className = `change change--${change.direction}`;
        badge.lastChild.textContent = change.text;
      }
    }
  }
  const age = $('[data-price-age] time');
  if (age && market.at) {
    age.dateTime = new Date(market.at).toISOString();
    $('[data-price-age]').firstChild.textContent = market.stale ? 'Prices may be out of date. Last updated ' : 'Prices updated ';
    paintTimes(age.parentElement);
  }
  paintMoney();
  tell('prices', market);
  return market;
}

/* ---------- times, in the visitor's own time zone ---------- */

export function paintTimes(root = document) {
  for (const node of $$('time[datetime]', root)) {
    const date = new Date(node.dateTime);
    const clock = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const day = {
      short: () => `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })}, ${clock}`,
      full: () => `${date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}, ${clock}`,
    }[node.dataset.style];
    node.textContent = day ? day() : clock;
  }
}

/* ---------- messages ---------- */

let toastTimer;
export function toast(message) {
  const node = $('[data-toast]');
  node.textContent = message;
  node.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('is-on'), 2600);
}

/** Shows a message under a field. Tone is 'bad', 'good' or '' for neutral. */
export function fieldMessage(id, message = '', tone = 'bad') {
  const wrap = $(`[data-field="${id}"]`);
  const node = document.getElementById(`${id}-msg`);
  if (!wrap || !node) return;
  node.textContent = message;
  wrap.classList.toggle('is-bad', Boolean(message) && tone === 'bad');
  wrap.classList.toggle('is-good', Boolean(message) && tone === 'good');
  const input = document.getElementById(id);
  if (input) input.setAttribute('aria-invalid', String(Boolean(message) && tone === 'bad'));
}

/** A random id. The fallback is for testing over plain http on your own network, where randomUUID is missing. */
export const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');

export function busy(button, on) {
  button.disabled = on;
  button.classList.toggle('is-busy', on);
  button.setAttribute('aria-busy', String(on));
}

/* ---------- talking to the server ---------- */

export class ApiError extends Error {
  constructor(error, status) {
    super(error?.message ?? 'Something went wrong. Try again in a moment.');
    Object.assign(this, error, { status });
  }
}

export async function post(url, body = {}) {
  let response;
  try {
    response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError({ code: 'offline', message: 'We couldn’t reach Southmint. Check your internet connection and try again.' }, 0);
  }
  const answer = await response.json().catch(() => null);
  if (!response.ok || !answer) throw new ApiError(answer?.error, response.status);
  return answer;
}
