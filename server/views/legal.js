// Terms, privacy and risk pages. They describe what this software actually does, in plain words.
// They are drafts: have a lawyer in your country review them before launch.

import { html } from '../html.js';
import { formatCents } from '../../public/js/shared/money.js';
import { percent } from './faq.js';

const UPDATED = '22 December 2026';

const shell = (ctx, { title, description, path, intro, body }) => ({
  title, description, path,
  body: html`<article class="wrap page prose">
    <h1>${title}</h1>
    <p class="lead">${intro}</p>
    <p class="small">Last updated ${UPDATED}.${ctx.mode === 'off' ? ' This page takes effect when Southmint opens for orders.' : ''}</p>
    ${body}
  </article>`,
});

const who = ({ business }) => (business.legalName
  ? html`${business.legalName}${business.address ? html` (${business.address})` : ''}`
  : 'the company named here before launch');
const contact = ({ business }) => (business.supportEmail
  ? html`<a href="mailto:${business.supportEmail}">${business.supportEmail}</a>`
  : 'the support address shown on our homepage once we launch');

export function termsPage(ctx) {
  const { config } = ctx;
  const { limits, pricing } = config;
  const usd = (cents) => formatCents(cents, { trim: true });
  return shell(ctx, {
    title: 'Terms and conditions',
    description: 'The terms for buying cryptocurrency from Southmint.',
    path: '/terms',
    intro: 'These are the rules for buying from Southmint. By placing an order you agree to them.',
    body: html`
    <h2>Who you’re dealing with</h2>
    <p>Southmint is operated by ${who(config)}.${config.business.registration ? html` ${config.business.registration}.` : ''} In these terms, “we” means that company and “you” means the person placing the order.</p>

    <h2>Who can buy</h2>
    <p>You must be 18 or older, buying for yourself, paying with your own card, and sending to a wallet you control. You can’t buy if it’s against the law where you live, or if you’re on a sanctions list.</p>

    <h2>Prices, fees and what you’re charged</h2>
    <ul>
      <li>You choose an amount in US dollars. That amount is exactly what we charge your card.</li>
      <li>Two fees come out of it: a service fee of ${percent(pricing.feeBps)} and a network fee that depends on the coin and network. We show both before you pay. The rest buys your crypto.</li>
      <li>The quantity you see before paying is an estimate. We set the final quantity at the market rate when your payment is confirmed, using the same fees. If we can’t get a live rate at that moment, we use the rate from your order.</li>
      <li>Prices in other currencies are estimates to help you compare. If your card isn’t in US dollars, your bank converts the payment and may charge its own fee.</li>
      <li>Orders can be from ${usd(limits.minCents)} to ${usd(limits.maxCents)}. A wallet can receive up to ${usd(limits.walletCents)} every ${limits.walletDays} days.</li>
    </ul>

    <h2>When an order is accepted</h2>
    <p>Your order stays open for ${config.payWindowMinutes} minutes so you can pay. We accept it when your payment is confirmed. After that we may still pause, refuse or cancel an order if we suspect fraud, if the price was clearly wrong, if the law requires it, or if we can’t deliver. If we cancel a paid order, we refund the full amount you paid in US dollars to the same card. The refund is the amount you paid, whatever the crypto is worth by then.</p>

    <h2>Delivery</h2>
    <p>We send your crypto to the wallet address and network on your order. We aim to do that within ${config.deliveryTarget} of your payment being confirmed. That’s a target, not a guarantee. After we send it, how long it takes to arrive depends on the network, which we don’t control. Delivery is complete when the network confirms the transaction.</p>

    <h2>Your wallet address</h2>
    <p>Check your address, network and any tag or memo before you pay. We check that an address is valid for its network, but not who owns it. Crypto sent to an address you gave us can’t be recovered or refunded, even if the address was wrong.</p>

    <h2>Cancelling and refunds</h2>
    <p>You can cancel free of charge at any time before you pay. If you’ve paid and we haven’t sent your crypto yet, contact us straight away and we’ll stop the order if we can. Once your crypto has been sent, the order can’t be cancelled or refunded, because transactions on these networks can’t be reversed.</p>

    <h2>What we don’t do</h2>
    <p>We don’t give financial, legal or tax advice. We don’t hold crypto for you, manage wallets or buy crypto back. You’re responsible for deciding whether to buy, for keeping your wallet safe, and for any tax you owe.</p>

    <h2>Using Southmint honestly</h2>
    <p>Don’t use Southmint for anything illegal, with someone else’s card or identity, to get around order limits, or in a way that disrupts the site. We report suspicious activity where the law requires it, and may not be allowed to tell you when we do.</p>

    <h2>Our responsibility to you</h2>
    <p>Consumer law may give you rights that these terms can’t take away, and nothing here is meant to. Beyond that, we aren’t responsible for losses caused by changes in crypto prices, by wrong details you gave us, by problems with a network, wallet or bank, or by events outside our reasonable control.</p>

    <h2>Complaints</h2>
    <p>Tell us first at ${contact(config)} and include your order reference. ${config.business.disputeScheme
      ? html`If we can’t put it right, you can take it to our independent dispute resolution scheme, ${config.business.disputeScheme}, free of charge.`
      : 'Our independent dispute resolution scheme will be named here before we take our first order.'}</p>

    <h2>Changes and governing law</h2>
    <p>If we change these terms, the version shown when you placed your order still applies to that order. These terms are governed by the laws of ${config.business.governingLaw}.</p>`,
  });
}

export function privacyPage(ctx) {
  const { config } = ctx;
  const collect = config.compliance.buyerDetails === 'collect';
  const emails = Boolean(config.email.resendKey && config.email.from);
  return shell(ctx, {
    title: 'Privacy policy',
    description: 'What information Southmint collects, why, and who can see it.',
    path: '/privacy',
    intro: 'We ask for as little as we can. This page lists what we collect, why, and who else sees it.',
    body: html`
    <h2>What we collect</h2>
    <ul>
      <li><strong>Your order:</strong> the coin, network, amount in US dollars, fees, quantity, wallet address, any tag or memo, order reference, lookup code, and the status and times of your order.</li>
      <li><strong>Your email address, only if you give us one.</strong> You can always leave it out.</li>
      <li><strong>Payment result:</strong> Stripe tells us whether your payment went through, and gives us a payment reference. We never see or store your card number.</li>
      ${collect ? html`<li><strong>Identity and tax details:</strong> your name, date of birth, home address, country of tax residence and tax number. Crypto sellers must by law collect these from every buyer and report purchases to the tax authority.</li>` : ''}
      <li><strong>Your internet address,</strong> which we use to stop people overloading the site or guessing lookup codes. We keep a scrambled version of it for about a day and never store it with your order. Our hosting provider may keep its own short-term logs.</li>
    </ul>
    <p>We don’t use advertising trackers or analytics, and we don’t sell or rent anyone’s information.</p>

    <h2>Cookies</h2>
    <p>We use two, and both are needed for the site to work. One lets this browser reopen your own orders for up to seven days. The other remembers your display currency until you close the browser. On the payment page, Stripe sets its own cookies to take payments and prevent fraud.</p>

    <h2>Who else sees it</h2>
    <ul>
      <li><strong>Stripe</strong> processes your payment. It receives your card details directly from you, and from us your order reference, coin, network, amount and email address if you gave one. <a href="https://stripe.com/privacy" rel="noopener">Stripe’s privacy policy</a></li>
      ${emails ? html`<li><strong>Resend</strong> delivers our emails, so it handles your email address and the order details in the message.</li>` : ''}
      <li><strong>Our hosting provider</strong> stores the site and its database.</li>
      ${collect ? html`<li><strong>The tax authority</strong> receives your identity and tax details and a summary of your purchases, because the law requires it.</li>` : ''}
      <li><strong>Authorities</strong> such as financial regulators or the police, when the law requires us to share information.</li>
      <li><strong>Everyone, for the transfer itself:</strong> crypto networks are public. When we send your crypto, your wallet address and the quantity are recorded there permanently.</li>
    </ul>

    <h2>How we protect it</h2>
    <p>Wallet addresses, tags, email addresses${collect ? ', identity and tax details' : ''} and lookup codes are encrypted in our database. An order can only be opened with both its reference and its lookup code, or in the browser that placed it. No system is perfectly secure, so if something goes wrong that affects you, we’ll tell you where the law requires it.</p>

    <h2>How long we keep it</h2>
    <p>We keep order records for as long as tax and anti-money-laundering laws require, which is usually five to seven years.</p>

    <h2>Your choices</h2>
    <p>You can ask to see or correct the information we hold about you by contacting ${contact(config)}. We’ll ask for your order reference and lookup code to make sure it’s yours. You can also complain to the privacy regulator in your country. In New Zealand that’s the Office of the Privacy Commissioner.</p>

    <h2>Who we are</h2>
    <p>Southmint is operated by ${who(config)}.</p>`,
  });
}

export const riskPage = (ctx) => shell(ctx, {
  title: 'The risks of buying crypto',
  description: 'What can go wrong when you buy cryptocurrency, in plain words.',
  path: '/risk',
  intro: 'Crypto is a high-risk purchase. Read this before you buy, especially if it’s your first time.',
  body: html`
  <h2>You could lose all your money</h2>
  <p>Prices can rise or fall by a large amount in a day, sometimes for no clear reason. A coin can lose most of its value and never recover. Only spend money you can afford to lose completely.</p>

  <h2>Stablecoins aren’t risk-free either</h2>
  <p>Coins such as USDT and USDC aim to stay worth one US dollar. They depend on the company behind them, and some have fallen below that value before.</p>

  <h2>Payments can’t be undone</h2>
  <p>Once crypto is sent, nobody can call it back: not us, not a bank, not the network. If the address is wrong, or belongs to someone else, it’s gone.</p>

  <h2>You’re in charge of your wallet</h2>
  <p>If you lose your recovery phrase, or someone else gets hold of it, you can lose everything in the wallet. Keep the phrase offline and never type it into a website or give it to anyone who asks, including anyone claiming to be Southmint.</p>

  <h2>Scammers use crypto</h2>
  <p>Stop if any of these sound familiar:</p>
  <ul>
    <li>Someone you met online is teaching you to invest, or has offered to trade for you.</li>
    <li>A caller says your bank account, computer or tax is in trouble and crypto will fix it.</li>
    <li>You’ve been promised guaranteed or fast profits.</li>
    <li>You’ve been told to keep this purchase secret from your family or bank.</li>
  </ul>
  <p>These are signs of a scam. Talk to your bank or someone you trust before doing anything else.</p>

  <h2>There’s less protection than with a bank</h2>
  <p>Crypto isn’t covered by the schemes that protect bank deposits. Rules differ between countries and can change, which can affect what you can do with your crypto and what it’s worth.</p>

  <h2>Tax</h2>
  <p>You may owe tax when you sell, swap or spend crypto. Keep a copy of your order details, and ask your tax authority or an accountant if you’re not sure.</p>

  <h2>This isn’t advice</h2>
  <p>Showing a coin on Southmint doesn’t mean we recommend it. The list is simply the largest coins by market value. If you’re unsure, speak to a licensed financial adviser.</p>`,
});

export const messagePage = ({ title, text, action = ['/', 'Go to the homepage'] }) => ({
  title, description: title, path: '/', noindex: true,
  body: html`<div class="wrap page message"><h1>${title}</h1><p class="lead">${text}</p><p><a class="btn btn--primary btn--lg" href="${action[0]}">${action[1]}</a></p></div>`,
});
