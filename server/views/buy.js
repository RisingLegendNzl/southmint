import { html, raw } from '../html.js';
import { networkLabel, networksFor, coinSupport } from '../networks.js';
import { COUNTRIES } from '../buyer.js';
import { computeQuote } from '../../public/js/shared/quote.js';
import { formatCents, formatPrice, formatQuantity } from '../../public/js/shared/money.js';
import { percent } from './faq.js';
import { coin, icon, money } from './parts.js';

const field = ({ id, label, optional = false, hint, input, extra = '' }) => html`<div class="field" data-field="${id}">
  <label class="field__label" for="${id}">${label}${optional ? html` <span class="field__optional">Optional</span>` : ''}</label>
  ${input}${extra}
  ${hint ? html`<p class="field__hint" id="${id}-hint">${hint}</p>` : ''}
  <p class="field__msg" id="${id}-msg" role="status" aria-live="polite"></p>
</div>`;

/** The buyer details the law requires in some countries. Only shown when BUYER_DETAILS=collect. */
function buyerFields(ctx) {
  if (ctx.config.compliance.buyerDetails !== 'collect') return '';
  const text = (id, label, attributes, options = {}) => field({ id, label, ...options, input: html`<input class="input" id="${id}" name="${id}" aria-describedby="${id}-msg" ${raw(attributes)}>` });
  const choose = (id, label) => field({
    id, label,
    input: html`<span class="select"><select class="input" id="${id}" name="${id}" aria-describedby="${id}-msg" autocomplete="${id === 'country' ? 'country' : 'off'}"><option value="">Choose a country</option>${Object.entries(COUNTRIES).map(([code, name]) => html`<option value="${code}">${name}</option>`)}</select>${icon('chevron')}</span>`,
  });
  return html`<fieldset class="panel" data-buyer>
    <legend class="panel__title">Your details</legend>
    <p class="panel__intro">The law requires crypto sellers to collect these from every buyer and report purchases to the tax authority. We encrypt them and use them for nothing else. <a href="/privacy">How we handle them</a></p>
    <div class="pair">${text('firstName', 'First name', 'autocomplete="given-name" maxlength="80"')}${text('lastName', 'Last name', 'autocomplete="family-name" maxlength="80"')}</div>
    ${text('birthDate', 'Date of birth', 'type="date" autocomplete="bday" min="1905-01-01"')}
    ${text('street', 'Home address', 'autocomplete="street-address" maxlength="140"')}
    <div class="pair">${text('city', 'Town or city', 'autocomplete="address-level2" maxlength="80"')}${text('postcode', 'Postcode', 'autocomplete="postal-code" maxlength="16"', { optional: true })}</div>
    ${choose('country', 'Country you live in')}
    ${choose('taxCountry', 'Country where you pay tax')}
    ${text('taxNumber', 'Tax number', 'autocomplete="off" maxlength="40"', { hint: 'In New Zealand this is your IRD number. In Australia it’s your TFN.' })}
    <label class="tick"><input type="checkbox" id="noTaxNumber" name="noTaxNumber"><span>I don’t have a tax number</span></label>
    <div class="field" data-field="certified"><label class="tick"><input type="checkbox" id="certified" name="certified" aria-describedby="certified-msg"><span>I confirm these details are correct and complete</span></label><p class="field__msg" id="certified-msg" role="status" aria-live="polite"></p></div>
  </fieldset>`;
}

export function buyPage(ctx, c, amountText) {
  const { config } = ctx;
  const { limits, pricing } = config;
  const networks = networksFor(c.id);
  const several = networks.length > 1;
  const { tag } = coinSupport(c.id);
  const cents = Math.min(limits.maxCents, Math.max(limits.minCents, amountText ? Math.round(Number(amountText) * 100) || 10000 : 10000));
  const chosen = networks[0];
  const quote = computeQuote({ amountCents: cents, priceUsd: c.price, feeBps: pricing.feeBps, networkFeeCents: chosen.networkFeeUsdCents });
  const chips = [5000, 10000, 25000, 50000].filter((v) => v >= limits.minCents && v <= limits.maxCents);
  const off = ctx.mode === 'off';
  const starts = several ? null : chosen.starts;
  const emailUse = config.email.resendKey && config.email.from ? 'your order confirmation' : 'your payment receipt';

  return {
    title: `Buy ${c.name} (${c.symbol})`,
    description: `Buy ${c.name} with a card. No account needed, fees shown before you pay, and always charged in US dollars.`,
    path: `/buy/${c.id}`,
    bodyClass: 'soft',
    scripts: ['/js/buy.js'],
    data: {
      coin: { id: c.id, name: c.name, symbol: c.symbol, price: c.price },
      networks: networks.map((n) => ({ id: n.id, label: networkLabel(n.id, c.id), name: n.name, feeCents: n.networkFeeUsdCents })),
      feeBps: pricing.feeBps,
      minCents: limits.minCents,
      maxCents: limits.maxCents,
      off,
      buyer: config.compliance.buyerDetails === 'collect',
    },
    body: html`<div class="wrap page buy">
      <p class="back"><a href="/buy">${icon('arrow')}All cryptocurrencies</a></p>
      <div class="buy__head">
        ${coin(c, 'xl', { lazy: false })}
        <div>
          <h1>Buy ${c.name}</h1>
          <p class="buy__rate">1 ${c.symbol} = <strong data-rate>${formatPrice(c.price)}</strong> <span data-only-local ${raw(ctx.currency === 'USD' ? 'hidden' : '')}>(${money(c.price, 'price', ctx)})</span></p>
        </div>
      </div>

      <form class="buy__form" novalidate data-buy autocomplete="on">
        <div class="buy__main">
          <section class="panel" aria-labelledby="amount-title">
            <h2 class="panel__title" id="amount-title">How much do you want to spend?</h2>
            <div class="field" data-field="amount">
              <div class="amount"><span class="amount__sign" aria-hidden="true">US$</span><input id="amount" name="amount" inputmode="decimal" autocomplete="off" value="${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}" aria-label="Amount in US dollars" aria-describedby="amount-hint amount-msg"></div>
              <div class="chips" role="group" aria-label="Quick amounts">${chips.map((v) => html`<button class="chip" type="button" data-amount="${v / 100}">${formatCents(v, { trim: true })}</button>`)}</div>
              <p class="field__hint" id="amount-hint">From ${formatCents(limits.minCents, { trim: true })} to ${formatCents(limits.maxCents, { trim: true })}.</p>
              <p class="field__msg" id="amount-msg" role="status" aria-live="polite"></p>
            </div>
            <div class="receive"><span>You get about</span><strong><output data-out="quantity" for="amount">${quote ? formatQuantity(quote.quantity) : '–'}</output> ${c.symbol}</strong></div>
          </section>

          <section class="panel" aria-labelledby="wallet-title">
            <h2 class="panel__title" id="wallet-title">Where should we send it?</h2>
            ${several ? html`<fieldset class="field networks" data-field="network">
              <legend class="field__label">Network</legend>
              <p class="field__hint">Use the one your wallet shows. If you’re not sure, paste your address below and we’ll work it out.</p>
              <div class="networks__list">${networks.map((n) => html`<label class="network"><input type="radio" name="network" value="${n.id}"><span class="network__name">${n.name}</span><span class="network__fee">${formatCents(n.networkFeeUsdCents)} network fee</span></label>`)}</div>
              <p class="field__msg" id="network-msg" role="status" aria-live="polite"></p>
            </fieldset>` : html`<input type="hidden" name="network" value="${chosen.id}">`}
            ${field({
              id: 'address',
              label: `Your ${c.name} wallet address`,
              hint: several ? 'In your wallet, choose Receive and copy the address.' : html`In your wallet, choose Receive and copy the address. We send on the ${chosen.name} network${starts ? html`, so it should start with ${starts}` : ''}.`,
              input: html`<div class="address"><input class="input input--mono" id="address" name="address" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="160" aria-describedby="address-hint address-msg"><button class="address__paste" type="button" data-paste>${icon('paste')}Paste</button></div>`,
            })}
            ${tag ? field({
              id: 'tag', label: tag.label, optional: true, hint: tag.hint,
              input: html`<input class="input" id="tag" name="tag" inputmode="${tag.inputMode}" autocomplete="off" maxlength="40" aria-describedby="tag-hint tag-msg">`,
            }) : ''}
            <details class="help"><summary>I don’t have a wallet yet${icon('chevron')}</summary><p>A wallet is an app or device that holds your crypto. Choose one that supports ${c.name}, download it from the maker’s own website, and write down its recovery phrase somewhere safe. Never share that phrase with anyone. We’ll never ask for it.</p></details>
            <p class="warn">${icon('alert')}<span>Only use a wallet you control. If someone told you to buy crypto and send it to their address, stop: it’s very likely a scam.</span></p>
          </section>

          ${buyerFields(ctx)}

          <section class="panel" aria-label="Email">
            ${field({
              id: 'email', label: 'Email address', optional: true,
              hint: `Leave this empty if you like. We’ll only use it to send ${emailUse}.`,
              input: html`<input class="input" id="email" name="email" type="email" inputmode="email" autocomplete="email" maxlength="254" aria-describedby="email-hint email-msg">`,
            })}
          </section>
        </div>

        <aside class="buy__side">
          <section class="panel summary" aria-labelledby="summary-title">
            <h2 class="panel__title" id="summary-title">Order summary</h2>
            <dl class="sum">
              <div><dt>Buys ${c.name}</dt><dd data-out="net">${quote ? formatCents(quote.netCents) : '–'}</dd></div>
              <div><dt>Service fee, ${percent(pricing.feeBps)}</dt><dd data-out="service">${quote ? formatCents(quote.serviceFeeCents) : '–'}</dd></div>
              <div><dt>Network fee<span data-out="network-name">${several ? '' : html`, ${chosen.name}`}</span></dt><dd data-out="network-fee">${several ? 'from ' : ''}${formatCents(chosen.networkFeeUsdCents)}</dd></div>
              <div class="sum__total"><dt>You pay</dt><dd data-out="total">${formatCents(cents)}</dd></div>
            </dl>
            <p class="summary__estimate" data-only-local ${raw(ctx.currency === 'USD' ? 'hidden' : '')}>That’s <span data-out="local">${money(cents / 100, 'amount', ctx)}</span> at today’s rate. This is an estimate: your card is charged in US dollars.</p>
            <div class="receive receive--summary"><span>You get about</span><strong><span data-out="quantity">${quote ? formatQuantity(quote.quantity) : '–'}</span> ${c.symbol}</strong></div>
            <p class="small">This is an estimate. We set the final quantity at the market rate when your payment is confirmed, using the same fees.</p>

            <div class="field" data-field="accepted">
              <label class="tick"><input type="checkbox" id="accepted" name="accepted" aria-describedby="accepted-msg"><span>I’m 18 or older, this is my own wallet, and I accept the <a href="/terms" target="_blank" rel="noopener">terms</a> and <a href="/risk" target="_blank" rel="noopener">risks</a>.</span></label>
              <p class="field__msg" id="accepted-msg" role="status" aria-live="polite"></p>
            </div>
            <p class="form-msg" role="alert" data-form-msg></p>
            ${off
              ? html`<button class="btn btn--primary btn--lg btn--block" type="button" disabled>Payments aren’t open yet</button><p class="small center">Everything above works, so try it out. We’ll switch payments on when Southmint launches.</p>`
              : html`<button class="btn btn--primary btn--lg btn--block" type="submit" data-submit><span>Continue to payment</span></button><p class="small center">You’ll be charged <strong data-out="total">${formatCents(cents)}</strong> in US dollars on the next step.</p>`}
          </section>
        </aside>
      </form>
    </div>
    <noscript><p class="wrap warn">Southmint needs JavaScript to work out prices and take payments safely. Turn it on in your browser settings and reload this page.</p></noscript>`,
  };
}
