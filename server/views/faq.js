// FAQ answers. Figures come from the live settings, so the answers can't drift from what the site does.

import { html } from '../html.js';
import { formatCents } from '../../public/js/shared/money.js';

export const percent = (bps) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')}%`;

export function faq({ config, coins }) {
  const { limits, pricing, payWindowMinutes, deliveryTarget, compliance, email } = config;
  const min = formatCents(limits.minCents, { trim: true });
  const max = formatCents(limits.maxCents, { trim: true });
  const names = coins.map((c) => c.name);
  const today = names.length ? `Today that’s ${names.slice(0, -1).join(', ')} and ${names.at(-1)}. ` : '';

  return [
    {
      q: 'How do I buy cryptocurrency?',
      a: html`<p>Pick a coin, type how much you want to spend, and paste the address of the wallet you want it sent to. You’ll see the fees and your total before you pay by card. Orders can be from ${min} to ${max}, and a wallet can receive up to ${formatCents(limits.walletCents, { trim: true })} every ${limits.walletDays} days.</p>`,
    },
    {
      q: 'Which cryptocurrencies are available?',
      a: html`<p>The ten largest by market value. ${today}The list follows the live rankings, so it changes when the market does. We leave out tokenised funds and copies of other coins.</p>`,
    },
    {
      q: 'Can I buy without creating an account?',
      a: html`<p>Yes. Southmint has no accounts, so there’s nothing to sign up for and no password to remember. You get an order reference and a lookup code instead.</p>
        ${compliance.buyerDetails === 'collect' ? html`<p>The law does require us to ask for your name, date of birth, address and tax number with each order.</p>` : ''}`,
    },
    {
      q: 'Do I need to provide an email address?',
      a: html`<p>No. Leave the box empty and your confirmation appears on screen, where you can copy, save or print it. If you do add an email, we’ll send your ${email.resendKey && email.from ? 'order confirmation' : 'payment receipt'} there.</p>`,
    },
    {
      q: 'What’s a wallet, and what if I don’t have one?',
      a: html`<p>A wallet is an app or device that holds your crypto. You need one before you buy, because we send your crypto straight to it. Choose one that supports the coin you want, download it from the maker’s own website, and never share its recovery phrase with anyone. We’ll never ask for it.</p>`,
    },
    {
      q: 'How do I provide my wallet address?',
      a: html`<p>Open your wallet, choose Receive, and pick the same coin and network you see on Southmint. Copy the address and paste it in. We check that it’s a valid address for that network before you pay. We can’t check that it’s yours, and crypto sent to the wrong address can’t be recovered, so look it over too.</p>`,
    },
    {
      q: 'Which currencies can I view prices in?',
      a: html`<p>US, New Zealand, Australian and Canadian dollars, British pounds and euros. Use the currency button at the top of the page. Anything not in US dollars is an estimate.</p>`,
    },
    {
      q: 'What currency will I be charged in?',
      a: html`<p>Always US dollars, whichever currency you’re viewing. If your card uses another currency, your bank converts the payment and may charge its own fee.</p>`,
    },
    {
      q: 'Are there any fees?',
      a: html`<p>Two, and you see both before you pay. Our service fee is ${percent(pricing.feeBps)} of your order. The network fee covers sending your coin and depends on the coin and network. Both come out of the amount you enter, so if you enter US$100, you pay US$100.</p>`,
    },
    {
      q: 'How long does an order take?',
      a: html`<p>We aim to send your crypto within ${deliveryTarget} of your payment being confirmed. That’s a target, not a guarantee, and some orders need an extra check first. Once it’s sent, the network can take anywhere from under a minute to about an hour to confirm it.</p>`,
    },
    {
      q: 'How do I check my order?',
      a: html`<p>Go to <a href="/track">Track order</a> and enter your order reference and lookup code. You get both when you place your order, so keep a copy.</p>`,
    },
    {
      q: 'What happens if my payment fails?',
      a: html`<p>No crypto is sent and no money is taken, though your bank may show a temporary hold that it then releases. You can try again, or use another card, while your order is open. Orders stay open for ${payWindowMinutes} minutes.</p>`,
    },
    {
      q: 'What are the risks?',
      a: html`<p>Prices can fall sharply, and you could lose all the money you put in. Payments to a wallet can’t be reversed, and crypto isn’t covered by the schemes that protect bank deposits. If someone has told you to buy crypto and send it to them, stop: it’s very likely a scam. <a href="/risk">Read more about the risks</a></p>`,
    },
  ];
}

export const plainText = (safe) =>
  String(safe).replace(/<[^>]+>/g, ' ').replace(/&#39;/g, '’').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
