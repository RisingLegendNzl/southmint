import { html, raw } from '../html.js';
import { formatCents, formatQuantity } from '../../public/js/shared/money.js';
import { icon, time } from './parts.js';

const shell = (title, body) => ({ title, description: title, path: '/operator', noindex: true, bodyClass: 'soft', body });
const amount = (o) => `${formatQuantity(o.sentQuantity ?? o.finalQuantity ?? o.estimatedQuantity)} ${o.coin.symbol}`;

export const lockedPage = (wrong) => shell('Operator', html`<div class="wrap page track-page">
  <h1>Operator page</h1>
  <p class="lead">For the person running Southmint. Customers don’t need this page.</p>
  <form class="panel" method="post" action="/operator/unlock">
    <div class="field"><label class="field__label" for="key">Your private key</label><input class="input" id="key" name="key" type="password" autocomplete="current-password" required></div>
    ${wrong ? html`<p class="form-msg" role="alert">That key isn’t right. It’s the OPERATOR_KEY in your hosting settings.</p>` : ''}
    <button class="btn btn--primary btn--lg btn--block" type="submit">Open</button>
  </form></div>`);

const check = (ok, text) => html`<li class="${ok ? 'is-ok' : 'is-missing'}">${icon(ok ? 'check' : 'alert')}<span><span class="sr">${ok ? 'Done: ' : 'Missing: '}</span>${text}</span></li>`;

const MODES = {
  off: ['Payments are off', 'Nobody can order or be charged.'],
  test: ['Test mode', 'Checkout uses Stripe’s test system. No real money moves.'],
  live: ['Payments are live', 'Real cards are being charged.'],
};

export function operatorHome({ config, checks, list, filter, freshKey }) {
  const [title, text] = MODES[config.payments.mode];
  const tabs = [['to-send', 'To send'], ['held', 'On hold'], ['sent', 'Sent'], ['all', 'All']];
  return shell('Operator', html`<div class="wrap page ops">
    <h1>${title}</h1>
    <p class="lead">${text}${config.previewDeployment ? ' This is a draft copy of the site, so it can never take real payments.' : ''}</p>
    <section class="panel"><h2 class="panel__title">Orders</h2>
      <p class="chips">${tabs.map(([id, label]) => html`<a class="chip" href="/operator?show=${id}" ${raw(id === filter ? 'aria-current="true"' : '')}>${label}</a>`)}</p>
      ${list.length ? html`<ul class="ops__orders">${list.map((o) => html`<li><a href="/operator/order/${o.reference}"><strong>${amount(o)}</strong><span>${o.live ? '' : 'TEST '}${o.reference}, ${formatCents(o.amountCents)}, ${o.payment}, ${o.delivery.replace('_', ' ')}</span></a></li>`)}</ul>` : html`<p class="field__hint">No orders here.</p>`}
    </section>
    <section class="panel"><h2 class="panel__title">Needed before real payments</h2><ul class="ops__checks">${config.payments.checks.map((c) => check(c.ok, c.need))}</ul>
      ${freshKey ? html`<p class="field__hint">You need an encryption key. Here’s a new one to copy into DATA_ENCRYPTION_KEY. Save it somewhere safe too, because orders can’t be read without it.</p><p><code class="mono">${freshKey}</code></p><p><button class="btn btn--quiet" type="button" data-copy="${freshKey}" data-copied="Key copied">${icon('copy')}Copy key</button></p>` : ''}
    </section>
    <section class="panel"><h2 class="panel__title">Connections</h2><ul class="ops__checks">${checks.map((c) => check(c.ok, c.text))}</ul></section>
    <section class="panel"><h2 class="panel__title">Download paid orders</h2>
      <form method="get" action="/operator/export"><div class="pair"><div class="field"><label class="field__label" for="from">From</label><input class="input" type="date" id="from" name="from" required></div><div class="field"><label class="field__label" for="to">Up to</label><input class="input" type="date" id="to" name="to" required></div></div>
      <p class="field__hint">A spreadsheet file for bookkeeping and tax. It holds private details, so store it safely.</p><button class="btn btn--quiet" type="submit">Download</button></form></section>
    <form method="post" action="/operator/lock"><button class="btn btn--quiet" type="submit">Lock this page</button></form>
  </div>`);
}

export function operatorOrder(o, problem = '') {
  const rows = [
    ['Send', amount(o)], ['To', html`<span class="mono">${o.address}</span>`], ['Tag or memo', o.tag ?? 'None'], ['Network', o.network], ['Paid', formatCents(o.amountCents)],
    ['Payment', o.payment], ['Delivery', o.delivery.replace('_', ' ') + (o.holdReason ? `: ${o.holdReason}` : '')], ['Email', o.email ?? 'Not given'], ['Stripe payment', html`<span class="mono">${o.paymentIntent ?? 'None'}</span>`],
    ...(o.txHash ? [['Transaction', html`<a class="mono" href="${o.txUrl}" target="_blank" rel="noopener noreferrer">${o.txHash}</a>`]] : []),
    ...(o.buyer ? [['Buyer', `${o.buyer.firstName} ${o.buyer.lastName}, born ${o.buyer.birthDate}`], ['Lives at', `${o.buyer.street}, ${o.buyer.city} ${o.buyer.postcode}, ${o.buyer.country}`], ['Tax', `${o.buyer.taxCountry} ${o.buyer.taxNumber || 'says they have no tax number'}`]] : []),
    ['Placed', time(o.createdAt)],
  ];
  const action = `/operator/order/${o.reference}`;
  const ready = o.payment === 'paid' && o.delivery === 'preparing';
  return shell(`Order ${o.reference}`, html`<div class="wrap page ops">
    <p class="back"><a href="/operator">${icon('arrow')}All orders</a></p>
    <h1>${o.reference}</h1>
    ${o.live ? '' : html`<p class="warn">${icon('alert')}<span>This is a test order. Nobody paid real money, so don’t send any crypto.</span></p>`}
    ${problem ? html`<p class="form-msg" role="alert">${problem}</p>` : ''}
    <section class="panel receipt"><dl class="facts">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
      <p><button class="btn btn--quiet" type="button" data-copy="${o.address}" data-copied="Address copied">${icon('copy')}Copy address</button></p></section>
    ${ready ? html`<form class="panel" method="post" action="${action}"><h2 class="panel__title">Record that you’ve sent it</h2>
      <p class="panel__intro">Check the payment in Stripe, send the crypto from your own wallet, then paste the transaction ID here. The customer sees this.</p>
      <input type="hidden" name="action" value="sent">
      <div class="field"><label class="field__label" for="tx">Transaction ID</label><input class="input input--mono" id="tx" name="tx" autocomplete="off" autocapitalize="none" spellcheck="false" required></div>
      <div class="field"><label class="field__label" for="quantity">Quantity sent <span class="field__optional">Only if different</span></label><input class="input" id="quantity" name="quantity" inputmode="decimal" autocomplete="off"></div>
      <div class="field"><label class="tick"><input type="checkbox" name="confirmed" value="yes" required><span>I’ve sent this to the address above</span></label></div>
      <button class="btn btn--primary btn--lg btn--block" type="submit">Mark as sent</button></form>
    <form class="panel" method="post" action="${action}"><h2 class="panel__title">Not sure about this one?</h2><input type="hidden" name="action" value="hold">
      <div class="field"><label class="field__label" for="reason">Reason <span class="field__optional">Only you see this</span></label><input class="input" id="reason" name="reason" maxlength="200"></div>
      <button class="btn btn--quiet" type="submit">Put on hold</button></form>` : ''}
    ${o.payment === 'paid' && o.delivery === 'on_hold' ? html`<form method="post" action="${action}"><input type="hidden" name="action" value="release"><button class="btn btn--primary btn--lg" type="submit">Take off hold</button></form>` : ''}
    <section class="panel"><h2 class="panel__title">History</h2><ul class="ops__orders">${o.events.map((e) => html`<li><strong>${e.kind.replaceAll('_', ' ')}</strong> <span>${time(e.at)}${e.detail ? `, ${e.detail}` : ''}</span></li>`)}</ul></section>
  </div>`);
}
