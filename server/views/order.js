import { html, raw } from '../html.js';
import { formatCents, formatPrice, formatQuantity } from '../../public/js/shared/money.js';
import { percent } from './faq.js';
import { coin, icon, time } from './parts.js';
import { mark } from './brand.js';

/* ---------- payment ---------- */

export function payPage(ctx, order, clientSecret, stripeJs) {
  return {
    title: 'Payment',
    description: 'Pay for your order.',
    path: `/pay/${order.reference}`,
    noindex: true,
    head: html`<link rel="preconnect" href="https://js.stripe.com"><script src="${stripeJs}" defer></script>`,
    bodyClass: 'soft',
    scripts: ['/js/pay.js'],
    data: {
      reference: order.reference,
      publishableKey: ctx.config.stripe.publishableKey,
      clientSecret,
      amount: formatCents(order.amountCents),
      expiresAt: order.expiresAt,
      font: `${ctx.config.baseUrl}/fonts/dm-sans.woff2`,
    },
    body: html`<div class="wrap page pay">
      <div class="pay__main">
        <h1>Pay ${formatCents(order.amountCents)}</h1>
        <p class="lead">Your card is charged in US dollars. This order stays open until ${time(order.expiresAt, 'clock')}.</p>
        <form class="panel" data-pay>
          <div class="pay__loading" data-pay-loading><span class="blank blank--field"></span><span class="blank blank--field"></span><span class="blank blank--field"></span><p class="small center">Loading the secure card form</p></div>
          <div data-pay-element></div>
          <p class="form-msg" role="alert" data-form-msg>${order.paymentError ? `${order.paymentError} You haven’t been charged. Try again or use another card.` : ''}</p>
          <button class="btn btn--primary btn--lg btn--block" type="submit" data-submit disabled><span>Pay ${formatCents(order.amountCents)}</span></button>
          <p class="small center pay__safe">${icon('lock')}Your card details go straight to Stripe. We never see them.</p>
        </form>
        <p class="pay__cancel"><button class="link" type="button" data-cancel>Cancel this order</button></p>
      </div>
      <aside class="panel summary" aria-labelledby="pay-summary">
        <h2 class="panel__title" id="pay-summary">Order summary</h2>
        <div class="line-item">${coin(order.coin, 'md', { lazy: false })}<div><strong>${order.coin.name}</strong><span>about ${formatQuantity(order.estimatedQuantity)} ${order.coin.symbol}</span></div></div>
        ${sums(ctx, order)}
        <dl class="facts">
          <div><dt>Sending to</dt><dd class="mono">${order.address}</dd></div>
          ${order.tag ? html`<div><dt>Tag or memo</dt><dd class="mono">${order.tag}</dd></div>` : ''}
          <div><dt>Network</dt><dd>${order.network}</dd></div>
          <div><dt>Order reference</dt><dd class="nowrap">${order.reference}</dd></div>
        </dl>
      </aside>
    </div>`,
  };
}

const sums = (ctx, order) => html`<dl class="sum">
  <div><dt>Buys ${order.coin.name}</dt><dd>${formatCents(order.netCents)}</dd></div>
  <div><dt>Service fee, ${percent(Math.round((order.serviceFeeCents / order.amountCents) * 10000))}</dt><dd>${formatCents(order.serviceFeeCents)}</dd></div>
  <div><dt>Network fee</dt><dd>${formatCents(order.networkFeeCents)}</dd></div>
  <div class="sum__total"><dt>${order.paidAt ? 'You paid' : 'You pay'}</dt><dd>${formatCents(order.amountCents)}</dd></div>
</dl>`;

/* ---------- confirmation and status ---------- */

/** Turns the stored status into words. One place, so the page and the copied text always agree. */
export function describe(order, config) {
  const { name, symbol } = order.coin;
  const amount = formatCents(order.amountCents);
  const target = config.deliveryTarget;
  const steps = (paid, prep, sent) => [
    { label: 'Order placed', state: 'done', at: order.createdAt },
    { label: paid.label, state: paid.state, at: paid.at },
    { label: prep.label, state: prep.state },
    { label: sent.label ?? 'Sent to your wallet', state: sent.state, at: sent.at },
  ];
  const paid = { label: 'Payment confirmed', state: 'done', at: order.paidAt };

  if (order.payment === 'refunded') {
    return { tone: 'stop', title: 'This order was refunded', text: html`We’ve refunded ${amount} to the card you used. Your bank may take several business days to show it.`, payment: 'Refunded', delivery: order.delivery === 'sent' ? 'Sent' : 'Stopped', steps: null };
  }
  if (order.payment === 'disputed') {
    return { tone: 'wait', title: 'This payment is being disputed', text: html`Your bank is looking into this payment, so the order is paused. If you didn’t expect this, contact support.`, payment: 'Disputed', delivery: order.delivery === 'sent' ? 'Sent' : 'Paused', steps: null };
  }
  if (order.delivery === 'on_hold') {
    return { tone: 'wait', title: 'We’re checking your order', text: html`Some orders get an extra check before we send anything. You don’t need to do anything right now. If you’d like an update, contact support with your order reference.`, payment: order.paidAt ? 'Confirmed' : 'Being checked', delivery: 'Extra check', steps: order.paidAt ? steps(paid, { label: 'Extra check', state: 'now' }, { state: 'todo' }) : null };
  }
  if (order.payment === 'paid' && order.delivery === 'sent') {
    return {
      tone: 'good', title: `Your ${name} is on its way`,
      text: html`We sent ${formatQuantity(order.sentQuantity)} ${symbol} to your wallet. The network usually takes ${order.networkWait} to confirm it.`,
      payment: 'Confirmed', delivery: 'Sent', steps: steps(paid, { label: `${name} prepared`, state: 'done' }, { state: 'done', at: order.sentAt }),
    };
  }
  if (order.payment === 'paid') {
    return {
      tone: 'good', title: 'Payment confirmed',
      text: html`Thanks. We’re getting your ${name} ready and aim to send it within ${target}. Keep your order reference and lookup code so you can check back.`,
      payment: 'Confirmed', delivery: `Preparing your ${name}`, steps: steps(paid, { label: `Preparing your ${name}`, state: 'now' }, { state: 'todo' }),
    };
  }
  if (order.payment === 'processing') {
    return { tone: 'wait', title: 'Your payment is processing', text: html`This can take a few minutes. You can stay here or check back later with your order reference.`, payment: 'Processing', delivery: 'Not started', steps: steps({ label: 'Payment processing', state: 'now' }, { label: `Preparing your ${name}`, state: 'todo' }, { state: 'todo' }) };
  }
  if (order.payment === 'cancelled') {
    return { tone: 'stop', title: 'This order was cancelled', text: html`You haven’t been charged and nothing will be sent. You can start a new order any time.`, payment: 'Cancelled', delivery: 'Not started', steps: null, again: true };
  }
  if (order.payment === 'expired') {
    return { tone: 'stop', title: 'This order has expired', text: html`It wasn’t paid within ${config.payWindowMinutes} minutes, so it closed. You haven’t been charged. You can start a new order any time.`, payment: 'Expired', delivery: 'Not started', steps: null, again: true };
  }
  const failed = Boolean(order.paymentError);
  return {
    tone: failed ? 'stop' : 'wait',
    title: failed ? 'Your payment didn’t go through' : 'We’re waiting for your payment',
    text: failed
      ? html`${order.paymentError} You haven’t been charged. You can try again until ${time(order.expiresAt, 'clock')}.`
      : html`Nothing has been charged yet. Your order stays open until ${time(order.expiresAt, 'clock')}.`,
    payment: failed ? 'Failed' : 'Waiting for payment', delivery: 'Not started',
    steps: steps({ label: failed ? 'Payment failed' : 'Waiting for payment', state: failed ? 'stop' : 'now' }, { label: `Preparing your ${name}`, state: 'todo' }, { state: 'todo' }),
    pay: failed ? 'Try again' : 'Go to payment',
  };
}

function plainDetails(order, status) {
  const { name, symbol } = order.coin;
  return [
    `Southmint order ${order.reference}`,
    `Lookup code (keep this private): ${order.lookupCode}`,
    `Cryptocurrency: ${name} (${symbol})`,
    `Network: ${order.network}`,
    `${order.paidAt ? 'Paid' : 'Amount'}: ${formatCents(order.amountCents)}`,
    `Estimated quantity: ${formatQuantity(order.estimatedQuantity)} ${symbol}`,
    order.finalQuantity && `Final quantity: ${formatQuantity(order.finalQuantity)} ${symbol}`,
    order.sentQuantity && `Sent: ${formatQuantity(order.sentQuantity)} ${symbol}`,
    `Wallet address: ${order.address}`,
    order.tag && `Tag or memo: ${order.tag}`,
    order.txHash && `Transaction ID: ${order.txHash}`,
    `Payment: ${status.payment}`,
    `Order: ${status.delivery}`,
  ].filter(Boolean).join('\n');
}

export const orderStamp = (order) => [order.payment, order.delivery, order.paymentError ?? '', order.txHash ?? ''].join('|');

/** The part of the page that changes. The browser swaps it in when the status moves on. */
export function orderBody(ctx, order) {
  const status = describe(order, ctx.config);
  const { name, symbol } = order.coin;
  const final = order.sentQuantity ?? order.finalQuantity;
  return html`<div class="order" data-order="${order.reference}" data-stamp="${orderStamp(order)}">
    <header class="order__head order__head--${status.tone}">
      <span class="stamp stamp--${status.tone}" aria-hidden="true">${mark()}</span>
      <h1>${status.title}</h1>
      <p class="lead">${status.text}</p>
      ${status.pay ? html`<a class="btn btn--primary btn--lg" href="/pay/${order.reference}">${status.pay}</a>` : ''}
      ${status.again ? html`<a class="btn btn--primary btn--lg" href="/buy/${order.coin.id}">Start a new order</a>` : ''}
    </header>
    ${status.steps ? html`<ol class="progress">${status.steps.map((s) => html`<li class="progress__${s.state}" ${raw(s.state === 'now' ? 'aria-current="step"' : '')}><span class="progress__dot">${s.state === 'done' ? icon('check') : s.state === 'stop' ? icon('close') : ''}</span><span class="progress__label">${s.label}</span>${s.at ? html`<span class="progress__time">${time(s.at, 'short')}</span>` : ''}</li>`)}</ol>` : ''}

    <section class="keep" aria-labelledby="keep-title">
      <h2 id="keep-title">Keep these to find your order again</h2>
      <dl>
        <div><dt>Order reference</dt><dd>${order.reference}</dd></div>
        <div><dt>Lookup code</dt><dd>${order.lookupCode}</dd></div>
      </dl>
      <p class="small">Anyone with both can see this order, so keep the lookup code private.${order.hasEmail ? '' : ' You didn’t give us an email address, so we can’t send these to you.'}</p>
      <div class="actions no-print">
        <button class="btn btn--quiet" type="button" data-copy="${order.reference}" data-copied="Order reference copied">${icon('copy')}Copy order reference</button>
        <button class="btn btn--quiet" type="button" data-copy="${plainDetails(order, status)}" data-copied="Order details copied">${icon('copy')}Copy order details</button>
        <button class="btn btn--quiet" type="button" data-print>${icon('print')}Save or print</button>
      </div>
    </section>

    <section class="receipt" aria-labelledby="receipt-title">
      <h2 id="receipt-title">Order details</h2>
      <div class="line-item">${coin(order.coin, 'md', { lazy: false })}<div><strong>${name}</strong><span>${symbol}</span></div></div>
      <dl class="facts">
        <div><dt>${order.paidAt ? 'You paid' : 'Amount'}</dt><dd>${formatCents(order.amountCents)}</dd></div>
        <div><dt>Estimated quantity</dt><dd>${formatQuantity(order.estimatedQuantity)} ${symbol}</dd></div>
        ${final ? html`<div><dt>${order.sentQuantity ? 'Quantity sent' : 'Final quantity'}</dt><dd><strong>${formatQuantity(final)} ${symbol}</strong><span class="small">${order.finalRate ? html`Set at ${formatPrice(order.finalRate)} per ${symbol}, the rate when your payment was confirmed.` : ''}</span></dd></div>` : ''}
        <div><dt>Fees</dt><dd>${formatCents(order.serviceFeeCents)} service fee and ${formatCents(order.networkFeeCents)} network fee</dd></div>
        <div><dt>Wallet address</dt><dd class="mono">${order.address}</dd></div>
        ${order.tag ? html`<div><dt>Tag or memo</dt><dd class="mono">${order.tag}</dd></div>` : ''}
        <div><dt>Network</dt><dd>${order.network}</dd></div>
        <div><dt>Payment</dt><dd>${status.payment}</dd></div>
        <div><dt>Order</dt><dd>${status.delivery}</dd></div>
        ${order.txHash ? html`<div><dt>Transaction ID</dt><dd class="mono">${order.txHash} <a class="no-print nowrap" href="${order.txUrl}" target="_blank" rel="noopener noreferrer">See it on the network${icon('out')}</a></dd></div>` : ''}
        <div><dt>Placed</dt><dd>${time(order.createdAt)}</dd></div>
      </dl>
    </section>
    <p class="order__help no-print">Something not right? <a href="/#support">Contact support</a> and include your order reference.</p>
  </div>`;
}

export const orderPage = (ctx, order) => ({
  title: 'Your order',
  description: 'The status of your Southmint order.',
  path: `/order/${order.reference}`,
  noindex: true,
  bodyClass: 'soft',
  scripts: ['/js/order.js'],
  body: html`<div class="wrap page">${orderBody(ctx, order)}</div>`,
});

/* ---------- finding an order ---------- */

export const trackPage = (ctx, { reference = '', asked = false } = {}) => ({
  title: 'Track your order',
  description: 'Check the status of your Southmint order with your order reference and lookup code.',
  path: '/track',
  noindex: asked,
  bodyClass: 'soft',
  scripts: ['/js/track.js'],
  body: html`<div class="wrap page track-page">
    <h1>Track your order</h1>
    <p class="lead">${asked ? 'To protect your order, we need your lookup code before we can show it.' : 'Enter the two codes from your order confirmation.'}</p>
    <form class="panel" data-track novalidate>
      <div class="field" data-field="reference">
        <label class="field__label" for="reference">Order reference</label>
        <input class="input input--code" id="reference" name="reference" value="${reference}" placeholder="SM-" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="24" aria-describedby="reference-msg">
        <p class="field__msg" id="reference-msg" role="status" aria-live="polite"></p>
      </div>
      <div class="field" data-field="code">
        <label class="field__label" for="code">Lookup code</label>
        <input class="input input--code" id="code" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16" aria-describedby="code-hint code-msg">
        <p class="field__hint" id="code-hint">Eight letters and numbers, shown next to your order reference.</p>
        <p class="field__msg" id="code-msg" role="status" aria-live="polite"></p>
      </div>
      <p class="form-msg" role="alert" data-form-msg></p>
      <button class="btn btn--primary btn--lg btn--block" type="submit" data-submit><span>Find my order</span></button>
    </form>
    <p class="small">Lost your lookup code? Contact <a href="/#support">support</a> from the email address on your order, if you gave one.</p>
  </div>`,
});
