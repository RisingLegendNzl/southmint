// The order page keeps itself up to date. Fast at first, then slower.

import { $, paintTimes } from './shared/page.js';

const started = Date.now();
const waiting = () => {
  const [payment, delivery] = $('[data-order]').dataset.stamp.split('|');
  return { payment: ['awaiting', 'processing'].includes(payment), delivery: payment === 'paid' && delivery !== 'sent' };
};

async function check() {
  const order = $('[data-order]');
  const url = `/api/orders/${order.dataset.order}`;
  const latest = await fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (latest && latest.stamp !== order.dataset.stamp) {
    const body = await fetch(`${url}/body`).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    if (body) {
      const swap = () => {
        const fresh = new DOMParser().parseFromString(body, 'text/html').querySelector('[data-order]');
        order.replaceWith(fresh);
        paintTimes(fresh);
      };
      if (document.startViewTransition) document.startViewTransition(swap);
      else swap();
    }
  }
  schedule();
}

function schedule() {
  const { payment, delivery } = waiting();
  if (!payment && !delivery) return;
  const minutes = (Date.now() - started) / 60_000;
  setTimeout(check, payment ? (minutes < 3 ? 3000 : 20_000) : 60_000);
}
schedule();
