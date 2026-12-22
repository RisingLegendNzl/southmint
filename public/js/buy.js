// The buy page: live estimate, wallet check, and placing the order.
// The estimate here is for show. The server works everything out again from a fresh price.

import { $, $$, busy, data, fieldMessage, newId, on, paintMoney, post } from './shared/page.js';
import { computeQuote, parseAmount } from './shared/quote.js';
import { formatCents, formatPrice, formatQuantity } from './shared/money.js';

const form = $('[data-buy]');
const { amount, address } = form.elements;
const formMessage = $('[data-form-msg]');
const submit = $('[data-submit]');
const several = data.networks.length > 1;
const out = (name) => $$(`[data-out="${name}"]`, form);
const write = (name, text) => out(name).forEach((node) => { node.textContent = text; });

let quote = null;
let networkPickedByHand = false;
let addressOk = false;
let requestId = newId();

const network = () => data.networks.find((n) => n.id === form.elements.network.value) ?? null;

/* ---------- the estimate ---------- */

function amountProblem(cents) {
  if (cents === null) return amount.value.trim() ? 'Enter an amount in US dollars, like 100.' : 'Enter how much you want to spend.';
  if (cents < data.minCents) return `The smallest order is ${formatCents(data.minCents, { trim: true })}.`;
  if (cents > data.maxCents) return `The largest order is ${formatCents(data.maxCents, { trim: true })}.`;
  return '';
}

function recalculate() {
  const cents = parseAmount(amount.value);
  const usable = cents !== null && !amountProblem(cents);
  const chosen = network() ?? data.networks[0];
  quote = usable ? computeQuote({ amountCents: cents, priceUsd: data.coin.price, feeBps: data.feeBps, networkFeeCents: chosen.feeCents }) : null;

  write('quantity', quote ? formatQuantity(quote.quantity) : '–');
  write('net', quote ? formatCents(quote.netCents) : '–');
  write('service', quote ? formatCents(quote.serviceFeeCents) : '–');
  write('network-fee', `${several && !network() ? 'from ' : ''}${formatCents(chosen.feeCents)}`);
  write('network-name', !several || network() ? `, ${chosen.name}` : '');
  write('total', quote ? formatCents(quote.amountCents) : '–');
  $('[data-out="local"] .money', form).dataset.usd = quote ? quote.amountCents / 100 : 0;
  $('.buy__rate .money').dataset.usd = data.coin.price;
  paintMoney();
  for (const chip of $$('[data-amount]', form)) chip.setAttribute('aria-pressed', String(cents === Number(chip.dataset.amount) * 100));
}

function changed() {
  requestId = newId(); // a changed order is a new order; an unchanged one can be sent twice safely
  formMessage.textContent = '';
}

amount.addEventListener('input', () => {
  recalculate();
  const cents = parseAmount(amount.value);
  // Too high is worth saying straight away. Too low might just be someone still typing.
  fieldMessage('amount', cents !== null && cents > data.maxCents ? amountProblem(cents) : '');
});
amount.addEventListener('blur', () => fieldMessage('amount', amountProblem(parseAmount(amount.value))));
for (const chip of $$('[data-amount]', form)) {
  chip.addEventListener('click', () => {
    amount.value = chip.dataset.amount;
    fieldMessage('amount');
    changed();
    recalculate();
  });
}
form.addEventListener('input', changed);

on('prices', (market) => {
  const fresh = market.coins.find((c) => c.id === data.coin.id);
  if (!fresh) return;
  data.coin.price = fresh.price;
  $('[data-rate]').textContent = formatPrice(fresh.price);
  recalculate();
});

/* ---------- the wallet address ---------- */

let checkNumber = 0;
let typingTimer;

function offerSwitch(id) {
  const target = data.networks.find((n) => n.id === id);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'link';
  button.textContent = `Use ${target.name}`;
  button.addEventListener('click', () => { pickNetwork(id); checkWallet(); });
  document.getElementById('address-msg').append(' ', button);
}

function pickNetwork(id) {
  const radio = $$('input[name="network"]', form).find((input) => input.value === id);
  if (radio && radio.type === 'radio') radio.checked = true;
  fieldMessage('network');
  recalculate();
}

/** Asks the server to check the address. Returns true when it's good to go. */
async function checkWallet({ quiet = false } = {}) {
  clearTimeout(typingTimer);
  const text = address.value.trim();
  const mine = ++checkNumber;
  addressOk = false;
  if (!text) {
    fieldMessage('address', quiet ? '' : `Enter your ${data.coin.name} wallet address.`);
    return false;
  }
  const wanted = networkPickedByHand ? network()?.id : null;
  let result;
  try {
    result = await post('/api/check-address', { coin: data.coin.id, network: wanted, address: text });
  } catch (error) {
    if (mine === checkNumber) fieldMessage('address', error.message);
    return false;
  }
  if (mine !== checkNumber) return addressOk; // a newer check has taken over

  if (result.ok) {
    if (several && result.network !== network()?.id) pickNetwork(result.network);
    const name = data.networks.find((n) => n.id === result.network).name;
    const tag = form.elements.tag;
    if (result.tag && tag && !tag.value) tag.value = result.tag;
    fieldMessage('address', `That’s a valid ${name} address. Check it matches the one in your wallet.`, 'good');
    fieldMessage('network');
    addressOk = true;
    return true;
  }
  if (result.needsNetwork) {
    if (network() && result.matches.includes(network().id)) {
      networkPickedByHand = true;
      return checkWallet({ quiet });
    }
    fieldMessage('address');
    fieldMessage('network', result.reason);
    return false;
  }
  fieldMessage('address', result.reason);
  if (result.wrongNetwork) offerSwitch(result.matches[0]);
  return false;
}

address.addEventListener('input', () => {
  addressOk = false;
  checkNumber++;
  fieldMessage('address');
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => checkWallet({ quiet: true }), 500);
});
for (const radio of $$('input[type="radio"][name="network"]', form)) {
  radio.addEventListener('change', () => {
    networkPickedByHand = true;
    fieldMessage('network');
    recalculate();
    if (address.value.trim()) checkWallet({ quiet: true });
  });
}

$('[data-paste]').addEventListener('click', async () => {
  try {
    address.value = (await navigator.clipboard.readText()).trim();
    changed();
    await checkWallet();
  } catch {
    address.focus();
    fieldMessage('address', 'Your browser didn’t let us paste. Press and hold in the box, then choose Paste.', '');
  }
});

/* ---------- placing the order ---------- */

const buyerValues = () => {
  if (!data.buyer) return undefined;
  const value = (name) => form.elements[name].value;
  return {
    firstName: value('firstName'), lastName: value('lastName'), birthDate: value('birthDate'), street: value('street'), city: value('city'),
    postcode: value('postcode'), country: value('country'), taxCountry: value('taxCountry'), taxNumber: value('taxNumber'),
    noTaxNumber: form.elements.noTaxNumber.checked, certified: form.elements.certified.checked,
  };
};
form.elements.noTaxNumber?.addEventListener('change', (event) => {
  form.elements.taxNumber.disabled = event.target.checked;
  fieldMessage('taxNumber');
});
for (const id of ['accepted', 'certified', 'tag', 'email', 'firstName', 'lastName', 'birthDate', 'street', 'city', 'country', 'taxCountry', 'taxNumber']) {
  document.getElementById(id)?.addEventListener('input', () => fieldMessage(id));
}

function focusFirstProblem() {
  const field = $('.field.is-bad', form);
  const target = field?.querySelector('input:not([type="hidden"]), select');
  field?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  target?.focus({ preventScroll: true });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!submit || submit.disabled) return;
  formMessage.textContent = '';
  busy(submit, true);
  try {
    const cents = parseAmount(amount.value);
    fieldMessage('amount', amountProblem(cents));
    const walletOk = addressOk || (await checkWallet());
    const accepted = form.elements.accepted.checked;
    fieldMessage('accepted', accepted ? '' : 'Tick the box to confirm before you continue.');
    if (amountProblem(cents) || !walletOk || !accepted) {
      busy(submit, false);
      focusFirstProblem();
      return;
    }
    const { next } = await post('/api/orders', {
      requestId,
      coin: data.coin.id,
      amount: amount.value,
      network: network()?.id,
      address: address.value.trim(),
      tag: form.elements.tag?.value.trim(),
      email: form.elements.email.value.trim(),
      accepted,
      expectedQuantity: quote?.quantity,
      buyer: buyerValues(),
    });
    window.location.assign(next);
  } catch (error) {
    busy(submit, false);
    // If the server answered, the next try is a new order. If it didn't, keep the same id in case the first one got through.
    if (error.status) requestId = newId();
    if (error.code === 'price_moved') {
      data.coin.price = error.price;
      $('[data-rate]').textContent = formatPrice(error.price);
      recalculate();
      changed();
      formMessage.textContent = `The price just moved. You’d now get about ${formatQuantity(error.quantity)} ${data.coin.symbol}. Continue if you’re happy with that.`;
      return;
    }
    if (error.errors) for (const [id, message] of Object.entries(error.errors)) fieldMessage(id, message);
    else if (error.field && $(`[data-field="${error.field}"]`)) fieldMessage(error.field, error.message);
    else formMessage.textContent = error.message;
    focusFirstProblem();
  }
});

// Coming back with the browser's Back button: make the button work again and recheck what's there.
window.addEventListener('pageshow', () => {
  if (submit) busy(submit, false);
  changed();
  recalculate();
  if (address.value.trim()) checkWallet({ quiet: true });
});
