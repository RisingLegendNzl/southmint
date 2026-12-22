// The payment page. Stripe draws the card form and receives the card details directly.
// Reaching the next page proves nothing: the server asks Stripe before it believes a payment.

import { $, busy, data, post } from './shared/page.js';

const form = $('[data-pay]');
const submit = $('[data-submit]');
const loading = $('[data-pay-loading]');
const message = $('[data-form-msg]');
const orderUrl = `${window.location.origin}/order/${data.reference}`;
const show = (text) => { message.textContent = text; };

function unavailable() {
  loading.hidden = true;
  show('The secure card form didn’t load. Check your connection, pause any ad blocker for this page, then reload it. You haven’t been charged.');
}

const css = getComputedStyle(document.documentElement);
const token = (name) => css.getPropertyValue(name).trim();

if (!window.Stripe) {
  unavailable();
} else {
  const stripe = window.Stripe(data.publishableKey);
  const elements = stripe.elements({
    clientSecret: data.clientSecret,
    loader: 'never',
    // Stripe takes one weight per entry, so the same variable font is listed for each weight it uses.
    fonts: ['400', '500', '600'].map((weight) => ({ family: 'DM Sans', src: `url(${data.font})`, weight })),
    appearance: {
      theme: 'stripe',
      variables: {
        fontFamily: '"DM Sans", system-ui, sans-serif', fontSizeBase: '16px', borderRadius: '14px', spacingUnit: '5px',
        colorPrimary: token('--violet'), colorText: token('--ink'), colorTextSecondary: token('--ink-2'), colorDanger: token('--berry'), colorBackground: '#ffffff',
      },
      rules: {
        '.Input': { border: `1.5px solid ${token('--line-strong')}`, boxShadow: 'none', padding: '14px' },
        '.Input:focus': { borderColor: token('--violet'), boxShadow: '0 0 0 3px rgba(92, 43, 208, 0.28)' },
        '.Label': { fontWeight: '500' },
      },
    },
  });
  const card = elements.create('payment', {
    layout: { type: 'tabs' },
    wallets: { link: 'never' }, // Link needs an email address, and an email is optional here
    business: { name: 'Southmint' },
  });
  card.on('ready', () => { loading.hidden = true; submit.disabled = false; });
  card.on('loaderror', unavailable);
  card.on('change', () => show(''));
  card.mount('[data-pay-element]');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    show('');
    busy(submit, true);
    const { error, paymentIntent } = await stripe.confirmPayment({ elements, confirmParams: { return_url: orderUrl }, redirect: 'if_required' });
    if (!error || ['succeeded', 'processing'].includes(paymentIntent?.status) || error.code === 'payment_intent_unexpected_state') {
      window.location.assign(orderUrl);
      return;
    }
    busy(submit, false);
    const expected = error.type === 'card_error' || error.type === 'validation_error';
    show(expected ? error.message : 'The payment didn’t go through, and you haven’t been charged. Try again or use another card.');
  });
}

$('[data-cancel]').addEventListener('click', async (event) => {
  event.target.disabled = true;
  try {
    const { next } = await post(`/api/orders/${data.reference}/cancel`);
    window.location.assign(next);
  } catch (error) {
    event.target.disabled = false;
    show(error.message);
  }
});

// When the order's time runs out, the order page explains what happened.
setTimeout(() => window.location.assign(orderUrl), Math.max(0, data.expiresAt - Date.now()) + 1500);
