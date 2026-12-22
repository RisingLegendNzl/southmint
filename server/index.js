// Starts Southmint: `npm start`

import http from 'node:http';
import path from 'node:path';
import { ROOT, loadConfig, loadEnvFile } from './config.js';
import { openFile, openTurso } from './db.js';
import { createVault } from './secure.js';
import { createMarket } from './market.js';
import { createStripe } from './stripe.js';
import { createMailer } from './mailer.js';
import { createOrders } from './orders.js';
import { createApp } from './app.js';
import { loadStatic } from './http.js';

export const log = (level, message) => (level === 'info' ? console.log : console.error)(`${new Date().toISOString()} ${level.toUpperCase()} ${message}`);

/** Builds every part from one set of settings. Tests use this with a stand-in for the network. */
export async function assemble({ config, fetchImpl = fetch, now = Date.now, logger = log, database = null }) {
  const { url, token } = config.database;
  // On Vercel without its database, payments are locked off, so this empty stand-in never holds an order.
  const db = url && token ? openTurso({ url, token, fetchImpl }) : await openFile(database ?? (config.onVercel ? ':memory:' : path.join(config.dataDir, 'southmint.db')));
  const store = db.remote && {
    read: async (key) => {
      const row = await db.get('SELECT value, at FROM shared_cache WHERE key = ?', key);
      return row ? { value: JSON.parse(row.value), at: row.at } : null;
    },
    write: (key, value, at) => db.run('INSERT OR REPLACE INTO shared_cache (key, value, at) VALUES (?, ?, ?)', key, JSON.stringify(value), at),
  };
  const vault = createVault(config.dataKey);
  const market = createMarket({ config, fetchImpl, now, log: logger, store: store || null });
  const stripe = config.payments.mode === 'off' ? null : createStripe({ secretKey: config.stripe.secretKey, fetchImpl });
  const mailer = createMailer({ config, fetchImpl });
  const orders = createOrders({ config, db, vault, market, stripe, mailer, now, log: logger });
  const assets = loadStatic(path.join(ROOT, 'public'));
  const handler = createApp({ config, db, vault, market, fetchImpl, orders, assets, log: logger, now });
  return { db, vault, market, orders, handler };
}

async function start() {
  loadEnvFile();
  const config = loadConfig();
  const { db, market, orders, handler } = await assemble({ config });
  const server = http.createServer(handler);
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;

  server.listen(config.port, config.host, () => {
    log('info', `Southmint is running at ${config.baseUrl}`);
    if (config.payments.mode === 'live') log('info', 'LIVE payments are ON. Real cards will be charged.');
    if (config.payments.mode === 'test') log('info', 'Test payments are on. No real money moves.');
    if (config.payments.mode === 'off') log('info', `Payments are OFF. ${config.payments.missing.length} launch requirements are missing. See them with: npm run preflight`);
    market.top().catch(() => {});
    market.rates().catch(() => {});
  });

  const sweep = config.payments.mode === 'off' ? null : setInterval(() => orders.closeExpired().catch((error) => log('error', `Closing expired orders failed: ${error.message}`)), 60_000);
  const stop = () => {
    clearInterval(sweep);
    server.close(() => db.close().then(() => process.exit(0)));
    server.closeIdleConnections();
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.join(ROOT, 'server', 'index.js')) await start();
