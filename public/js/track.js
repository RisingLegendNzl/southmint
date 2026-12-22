// Finding an order with its reference and lookup code.

import { $, busy, fieldMessage, post } from './shared/page.js';

const form = $('[data-track]');
const submit = $('[data-submit]');
const message = $('[data-form-msg]');
const { reference, code } = form.elements;

for (const input of [reference, code]) input.addEventListener('input', () => { fieldMessage(input.id); message.textContent = ''; });
if (reference.value) code.focus();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  fieldMessage('reference', reference.value.trim() ? '' : 'Enter your order reference.');
  fieldMessage('code', code.value.trim() ? '' : 'Enter your lookup code.');
  if (!reference.value.trim() || !code.value.trim()) return;
  busy(submit, true);
  try {
    const { next } = await post('/api/orders/lookup', { reference: reference.value, code: code.value });
    window.location.assign(next);
  } catch (error) {
    busy(submit, false);
    message.textContent = error.message;
  }
});
