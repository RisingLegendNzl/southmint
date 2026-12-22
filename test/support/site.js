// Runs the real site on a spare port, with the stand-in network and an in-memory database.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../../server/config.js';
import { assemble } from '../../server/index.js';
import { WEBHOOK_SECRET, createNetwork } from './network.js';
import { createTurso } from './turso.js';

export const TEST_KEYS = {
  STRIPE_SECRET_KEY: 'sk_test_example',
  STRIPE_PUBLISHABLE_KEY: 'pk_test_example',
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  ALLOW_TEST_PAYMENTS: 'true',
};
export const WALLET = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

/** Set TEST_DATABASE=turso to run every test against the stand-in for the online database. */
export async function startSite(env = TEST_KEYS, { online = process.env.TEST_DATABASE === 'turso', turso = null, network: shared = null } = {}) {
  const clock = { offset: 0 };
  const now = () => Date.now() + clock.offset;
  const network = shared ?? createNetwork({ now });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'southmint-'));
  const logs = [];
  const cloud = online || turso ? turso ?? createTurso(path.join(dataDir, 'online.db')) : null;
  const fetchImpl = (url, options) => (cloud && String(url).startsWith(cloud.url) ? cloud.fetch(url, options) : network.fetchImpl(url, options));
  const config = loadConfig({ DATA_DIR: dataDir, PORT: '0', ...(cloud && { TURSO_DATABASE_URL: cloud.url.replace('https:', 'libsql:'), TURSO_AUTH_TOKEN: cloud.token }), ...env });
  const app = await assemble({ config, fetchImpl, now, database: ':memory:', logger: (level, message) => logs.push(`${level} ${message}`) });
  const server = http.createServer(app.handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  /** A browser that keeps its cookies. */
  function visitor() {
    const cookies = new Map();
    const call = async (method, url, { body, headers = {} } = {}) => {
      const response = await fetch(base + url, {
        method, redirect: 'manual',
        headers: { ...(cookies.size && { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; ') }), ...(body && { 'content-type': 'application/json' }), ...headers },
        body: body && (typeof body === 'string' ? body : JSON.stringify(body)),
      });
      for (const line of response.headers.getSetCookie()) {
        const [pair] = line.split(';');
        const at = pair.indexOf('=');
        cookies.set(pair.slice(0, at), pair.slice(at + 1));
      }
      const text = await response.text();
      const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
      return { status: response.status, headers: response.headers, text, json };
    };
    return {
      cookies,
      get: (url, options) => call('GET', url, options),
      form: (url, fields, headers) => call('POST', url, { body: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers } }),
      post: (url, body, headers) => call('POST', url, { body, headers }),
      order: (changes = {}) => call('POST', '/api/orders', {
        body: { requestId: randomUUID(), coin: 'bitcoin', network: 'bitcoin', amount: '100', address: WALLET, accepted: true, ...changes },
      }),
    };
  }

  const raw = cloud?.raw ?? app.db.raw;
  const row = (reference) => raw.prepare('SELECT * FROM orders WHERE reference = ?').get(reference);
  return {
    ...app, app, base, config, network, logs, visitor, clock, row, cloud, fetchImpl,
    count: () => raw.prepare('SELECT COUNT(*) AS n FROM orders').get().n,
    payment: (reference) => network.state.payments.get(row(reference).payment_intent),
    async webhook(type, object, options) {
      const { body, headers } = network.webhook(type, object, options);
      return fetch(`${base}/api/stripe/webhook`, { method: 'POST', headers: { ...headers, ...options?.headers }, body: options?.body ?? body });
    },
    async stop() {
      await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
      await app.db.close();
      if (!turso) cloud?.raw.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const referenceFrom = (response) => response.json.next.replace('/pay/', '');
