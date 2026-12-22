// Your side of each order. Southmint never holds your crypto or your wallet's keys, so sending is up to you:
// check the order, send the crypto from your own wallet or exchange, then record it here.

import { createInterface } from 'node:readline/promises';
import { loadConfig, loadEnvFile } from '../server/config.js';
import { assemble } from '../server/index.js';
import { toCsv } from '../server/operator.js';
import { formatCents, formatQuantity } from '../public/js/shared/money.js';

const HELP = `
Southmint orders

  npm run orders                                 Paid orders waiting for you to send crypto
  npm run orders -- list held | sent | all       Other orders
  npm run orders -- show SM-XXXXX-XXXXX          Everything about one order
  npm run orders -- sent SM-XXXXX-XXXXX TXID     Record that you've sent it (the customer sees this)
  npm run orders -- hold SM-XXXXX-XXXXX "why"    Pause an order while you check it
  npm run orders -- release SM-XXXXX-XXXXX       Take an order off hold
  npm run orders -- export 2027-04-01 2028-04-01 Paid orders between two dates as CSV, for tax and bookkeeping

  Add a number after TXID if you sent a different quantity.
  Refund a customer in your Stripe dashboard. The order here updates by itself.
`;

const [command = 'list', ...args] = process.argv.slice(2);
const date = (ms) => (ms ? new Date(ms).toLocaleString() : '-');
const quantity = (o) => `${formatQuantity(o.sentQuantity ?? o.finalQuantity ?? o.estimatedQuantity)} ${o.coin.symbol}`;

function printList(orders, empty) {
  if (!orders.length) return console.log(`\n${empty}\n`);
  for (const o of orders) {
    console.log(`\n${o.reference}${o.live ? '' : '  [TEST, do not send]'}   paid ${date(o.paidAt)}`);
    console.log(`  Send     ${quantity(o)}   (${formatCents(o.amountCents)} paid)`);
    console.log(`  To       ${o.address}${o.tag ? `   tag or memo: ${o.tag}` : ''}`);
    console.log(`  Network  ${o.network}`);
    if (o.holdReason) console.log(`  On hold  ${o.holdReason}`);
  }
  return console.log(`\n${orders.length} order${orders.length === 1 ? '' : 's'}\n`);
}

function printOrder(o) {
  const rows = [
    ['Reference', o.reference + (o.live ? '' : '  [TEST, do not send]')], ['Payment', o.payment + (o.paymentError ? ` (${o.paymentError})` : '')], ['Delivery', o.delivery + (o.holdReason ? ` (${o.holdReason})` : '')],
    ['Paid', formatCents(o.amountCents)], ['Fees', `${formatCents(o.serviceFeeCents)} service, ${formatCents(o.networkFeeCents)} network`], ['Quantity', quantity(o)], ['Rate', `US$${o.finalRate ?? o.quotedRate}`],
    ['Address', o.address], ['Tag or memo', o.tag ?? '-'], ['Network', o.network], ['Email', o.email ?? '-'], ['Stripe payment', o.paymentIntent ?? '-'], ['Transaction', o.txUrl ?? '-'],
    ['Created', date(o.createdAt)], ['Paid at', date(o.paidAt)], ['Sent at', date(o.sentAt)],
  ];
  if (o.buyer) rows.push(['Buyer', `${o.buyer.firstName} ${o.buyer.lastName}, born ${o.buyer.birthDate}`], ['Lives at', `${o.buyer.street}, ${o.buyer.city} ${o.buyer.postcode}, ${o.buyer.country}`], ['Tax', `${o.buyer.taxCountry} ${o.buyer.taxNumber || '(says they have no tax number)'}`]);
  console.log(`\n${rows.map(([k, v]) => `${k.padEnd(16)}${v}`).join('\n')}`);
  if (o.events) console.log(`\nHistory\n${o.events.map((e) => `  ${date(e.at)}  ${e.kind}${e.detail ? `: ${e.detail}` : ''}`).join('\n')}`);
  console.log('');
}

const printCsv = (orders) => console.log(toCsv(orders));

async function main() {
  if (['help', '--help', '-h'].includes(command)) return console.log(HELP);
  loadEnvFile();
  const { orders, db } = await assemble({ config: loadConfig(), logger: (level, message) => level !== 'info' && console.error(message) });
  const { operator } = orders;
  try {
    if (command === 'list') return printList(await operator.list(args[0]), args[0] ? 'Nothing here.' : 'No orders are waiting to be sent.');
    if (command === 'show') return printOrder(await operator.show(args[0]));
    if (command === 'hold') return printOrder(await operator.hold(args[0], args.slice(1).join(' ')));
    if (command === 'release') return printOrder(await operator.release(args[0]));
    if (command === 'export') {
      const [from, to] = args.map((text) => Date.parse(text));
      if (!(from < to)) throw new Error('Give a start and end date, like: export 2027-04-01 2028-04-01');
      console.error('This file contains private information. Store it securely and delete it when you’re done.');
      return printCsv(await operator.between(from, to));
    }
    if (command === 'sent') {
      const [reference, txHash, sent] = args.filter((a) => a !== '--yes');
      const o = await operator.show(reference);
      if (!o.live) throw new Error('This is a test order. Nobody paid real money, so there’s nothing to send.');
      if (!args.includes('--yes')) {
        const ask = createInterface({ input: process.stdin, output: process.stdout });
        const answer = await ask.question(`\nMark ${o.reference} as sent?\n  ${sent ?? quantity(o)} to ${o.address} on ${o.network}\n  Transaction ${txHash}\nThe customer will see this. Type yes to confirm: `);
        ask.close();
        if (answer.trim().toLowerCase() !== 'yes') return console.log('Nothing changed.');
      }
      return printOrder(await operator.markSent(reference, txHash, sent));
    }
    return console.log(HELP);
  } finally {
    await db.close();
  }
}

main().catch((error) => { console.error(`\n${error.message}\n`); process.exitCode = 1; });
