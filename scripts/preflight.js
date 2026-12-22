// Shows what's ready and what's still missing before Southmint can take real payments.
// Run it as often as you like: it only reads.

import { loadConfig, loadEnvFile } from '../server/config.js';
import { createMarket } from '../server/market.js';
import { createStripe } from '../server/stripe.js';
import { formatCents, formatPrice } from '../public/js/shared/money.js';

loadEnvFile();
const config = loadConfig();
const good = (text) => console.log(`  ✓ ${text}`);
const bad = (text) => console.log(`  ✗ ${text}`);
const warn = (text) => console.log(`  ! ${text}`);

console.log(`\nSouthmint launch check\n\nPayments are ${{ off: 'OFF', test: 'in TEST mode (no real money moves)', live: 'LIVE: real cards will be charged' }[config.payments.mode]}\n`);
console.log('Needed before real payments');
for (const check of config.payments.checks) (check.ok ? good : bad)(check.need);

console.log('\nPrices');
const market = createMarket({ config, log: (level, message) => warn(message) });
const { coins } = await market.top();
if (coins.length) good(`Top ten loaded. ${coins[0].name} is ${formatPrice(coins[0].price)}`);
else bad('Couldn’t load prices from CoinGecko');
const { rates, source } = await market.rates();
if (source) good(`Exchange rates loaded from ${source}`);
else bad('Couldn’t load exchange rates');
if (!config.market.key || !config.market.paid) warn('CoinGecko: you’re not on a paid plan. Its pricing page lists a commercial licence on paid plans only, so get one before launch');
for (const coin of coins.filter((c) => !c.supported)) warn(`${coin.name} is in the top ten but isn’t set up in config/coins.js, so customers can’t buy it`);

console.log('\nLimits and fees');
good(`Orders from ${formatCents(config.limits.minCents)} to ${formatCents(config.limits.maxCents)}, and up to ${formatCents(config.limits.walletCents)} per wallet every ${config.limits.walletDays} days`);
good(`Service fee ${config.pricing.feeBps / 100}%. Network fees are in config/coins.js: compare them with what you really pay to send`);
if (rates.NZD) {
  const most = Math.max(config.limits.maxCents, config.limits.walletCents) / 100 * rates.NZD;
  (most >= 1000 ? warn : good)(`The most one wallet can buy is about NZ$${Math.round(most)}. In New Zealand, one-off crypto sales of NZ$1,000 or more need identity checks, which this site doesn’t do`);
}
if (config.compliance.buyerDetails !== 'collect') warn('Buyer details aren’t being collected. New Zealand crypto sellers have had to collect them from every customer since 1 April 2026');
if (!config.compliance.countries.length) warn('ALLOWED_COUNTRIES is empty, so anyone in the world can order. Each country has its own rules for crypto sellers');

if (config.stripe.secretKey) {
  console.log('\nStripe');
  try {
    const account = await createStripe({ secretKey: config.stripe.secretKey }).getAccount();
    (account.charges_enabled ? good : bad)(`Account ${account.id} (${account.country}) ${account.charges_enabled ? 'can' : 'can’t'} take payments`);
    const name = account.business_profile?.name;
    if (!/southmint/i.test(name ?? '')) warn(`Stripe shows customers the name “${name ?? 'none'}”. Change it to Southmint so people recognise the charge`);
  } catch (error) {
    if (/^rk_/.test(config.stripe.secretKey) && [401, 403].includes(error.status)) warn('Your restricted key can’t read account details, so check in Stripe that payments are enabled and your public name is Southmint');
    else bad(`Couldn’t reach your Stripe account: ${error.message}`);
  }
}
console.log(config.payments.mode === 'live' ? '\nEverything required is in place.\n' : '\nReal payments stay off until every ✗ above is resolved.\n');
process.exitCode = config.payments.mode === 'live' ? 0 : 1;
