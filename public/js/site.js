// Runs on every page.

import { $, $$, paintTimes, refreshPrices, setCurrency, toast } from './shared/page.js';

paintTimes();

/* Currency menu and mobile menu: the browser's own popovers, placed under their buttons. */
for (const pop of $$('.pop')) {
  const button = $(`[popovertarget="${pop.id}"]`);
  pop.addEventListener('beforetoggle', (event) => {
    if (event.newState !== 'open') return;
    const box = button.getBoundingClientRect();
    const screen = document.documentElement.clientWidth;
    const width = Math.min(340, screen - 32);
    pop.style.top = `${Math.round(box.bottom + 10)}px`;
    pop.style.right = `${Math.max(16, Math.round(Math.min(screen - box.right, screen - width - 16)))}px`; // stay on screen
  });
  pop.addEventListener('toggle', (event) => button.classList.toggle('is-open', event.newState === 'open'));
}
const currencyMenu = $('#currency-menu');
currencyMenu.addEventListener('change', (event) => setCurrency(event.target.value));
// Close after a tap or click, but not while someone is moving through the list with arrow keys.
currencyMenu.addEventListener('click', (event) => {
  if (event.target.matches('input') && event.detail > 0) currencyMenu.hidePopover();
});
currencyMenu.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') currencyMenu.hidePopover();
});
$('#menu').addEventListener('click', (event) => {
  if (event.target.closest('a')) $('#menu').hidePopover();
});

/* Copy and print buttons, including ones added later. */
document.addEventListener('click', async (event) => {
  const copy = event.target.closest('[data-copy]');
  if (copy) {
    try {
      await navigator.clipboard.writeText(copy.dataset.copy);
      toast(copy.dataset.copied);
    } catch {
      toast('Your browser blocked copying. Select the text and copy it instead.');
    }
  }
  if (event.target.closest('[data-print]')) window.print();
});

/* The coin travels from its card to the buy page, in browsers that support page transitions. */
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href^="/buy/"]');
  const coin = link?.closest('[data-coin]')?.querySelector('.coin');
  if (coin) coin.style.viewTransitionName = 'coin';
});
window.addEventListener('pageshow', () => $$('[data-coin] .coin').forEach((coin) => { coin.style.viewTransitionName = ''; }));

/* Live prices: refresh every minute while the page is being looked at. */
if ($('[data-coin], [data-buy], [data-quick], [data-loading-prices]')) {
  const waiting = $('[data-loading-prices]');
  let last = Date.now();
  const tick = async () => {
    if (document.hidden) return;
    last = Date.now();
    const market = await refreshPrices();
    if (waiting && market?.coins.length) window.location.reload();
  };
  setInterval(tick, waiting ? 15_000 : 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 60_000) tick(); });
}
