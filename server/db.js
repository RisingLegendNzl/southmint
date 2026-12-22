// Order storage. Two homes with the same SQL and the same five functions:
//  - a file on this computer, using the SQLite built into Node
//  - Turso, an online SQLite database, for hosts without a permanent disk such as Vercel

import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  request_key TEXT NOT NULL UNIQUE,
  live INTEGER NOT NULL,
  coin_id TEXT NOT NULL,
  coin_name TEXT NOT NULL,
  coin_symbol TEXT NOT NULL,
  network TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  service_fee_cents INTEGER NOT NULL,
  network_fee_cents INTEGER NOT NULL,
  net_cents INTEGER NOT NULL CHECK (net_cents > 0),
  quoted_rate TEXT NOT NULL,
  estimated_quantity TEXT NOT NULL,
  final_rate TEXT,
  final_quantity TEXT,
  address_sealed TEXT NOT NULL,
  address_hash TEXT NOT NULL,
  tag_sealed TEXT,
  email_sealed TEXT,
  buyer_sealed TEXT,
  code_sealed TEXT NOT NULL,
  payment_status TEXT NOT NULL CHECK (payment_status IN ('awaiting','processing','paid','cancelled','expired','refunded','disputed')),
  payment_intent TEXT UNIQUE,
  payment_error TEXT,
  delivery_status TEXT NOT NULL DEFAULT 'none' CHECK (delivery_status IN ('none','preparing','on_hold','sent','stopped')),
  hold_reason TEXT,
  sent_quantity TEXT,
  tx_hash TEXT,
  terms_version TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  paid_at INTEGER,
  sent_at INTEGER,
  CHECK (delivery_status <> 'sent' OR paid_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS orders_by_wallet ON orders (address_hash, created_at);
CREATE INDEX IF NOT EXISTS orders_by_status ON orders (payment_status, delivery_status);

CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders (id),
  at INTEGER NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_access (
  order_id INTEGER NOT NULL REFERENCES orders (id),
  session_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (order_id, session_hash)
);

CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_by_key ON attempts (key, at);

CREATE TABLE IF NOT EXISTS shared_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
`;


/** Runs jobs one after another, so nothing slips into the middle of someone else's transaction. */
function createLine() {
  let last = Promise.resolve();
  return (job) => {
    const next = last.then(job, job);
    last = next.catch(() => {});
    return next;
  };
}

export async function openFile(file) {
  const { DatabaseSync } = await import('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = FULL;');
  raw.exec(SCHEMA);
  if (file !== ':memory:') fs.chmodSync(file, 0o600);

  const cache = new Map();
  const prepare = (sql) => cache.get(sql) ?? cache.set(sql, raw.prepare(sql)).get(sql);
  const direct = {
    get: async (sql, ...params) => prepare(sql).get(...params),
    all: async (sql, ...params) => prepare(sql).all(...params),
    run: async (sql, ...params) => prepare(sql).run(...params),
  };
  const inLine = createLine();
  return {
    raw,
    remote: false,
    get: (...args) => inLine(() => direct.get(...args)),
    all: (...args) => inLine(() => direct.all(...args)),
    run: (...args) => inLine(() => direct.run(...args)),
    /** Everything `work` does through the database it is handed is saved together, or not at all. */
    transaction: (work) => inLine(async () => {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const result = await work(direct);
        raw.exec('COMMIT');
        return result;
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    }),
    close: async () => raw.close(),
  };
}

const encode = (value) => {
  if (value === null || value === undefined) return { type: 'null' };
  if (typeof value === 'number') return Number.isInteger(value) ? { type: 'integer', value: String(value) } : { type: 'float', value };
  return { type: 'text', value: String(value) };
};
const decode = (cell) => (cell.type === 'null' ? null : cell.type === 'integer' || cell.type === 'float' ? Number(cell.value) : cell.value);

/** Turso over plain HTTPS. A "baton" ties the requests of one transaction together. */
export function openTurso({ url, token, fetchImpl = fetch }) {
  const home = url.trim().replace(/^libsql:/, 'https:').replace(/\/+$/, '');

  async function pipeline(requests, link = {}) {
    const response = await fetchImpl(`${link.base ?? home}/v2/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...(link.baton && { baton: link.baton }), requests }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Database answered with HTTP ${response.status}`);
    const body = await response.json();
    link.baton = body.baton;
    link.base = body.base_url ?? link.base;
    const failed = body.results.find((result) => result.type === 'error');
    if (failed) throw new Error(`Database: ${failed.error?.message ?? 'unknown error'}`);
    return body.results.map((result) => result.response?.result);
  }

  const statement = (sql, params = []) => ({ type: 'execute', stmt: { sql, args: params.map(encode) } });
  const rows = (result) => result.rows.map((row) => Object.fromEntries(result.cols.map((col, i) => [col.name, decode(row[i])])));
  const functions = (execute) => ({
    get: async (sql, ...params) => rows(await execute(sql, params))[0],
    all: async (sql, ...params) => rows(await execute(sql, params)),
    run: async (sql, ...params) => {
      const result = await execute(sql, params);
      return { changes: Number(result.affected_row_count), lastInsertRowid: Number(result.last_insert_rowid ?? 0) };
    },
  });

  /** If another copy of the site is saving something, waits a moment and asks again. A refused request changed nothing. */
  async function patiently(ask) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await ask();
      } catch (error) {
        if (attempt === 6 || !/busy|locked/i.test(error.message)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 80 * attempt + Math.random() * 80));
      }
    }
  }

  let ready = null;
  const prepared = () => {
    const parts = SCHEMA.split(';').map((part) => part.trim()).filter(Boolean);
    ready ??= patiently(() => pipeline([...parts.map((part) => statement(part)), { type: 'close' }])).catch((error) => { ready = null; throw error; });
    return ready;
  };

  return {
    remote: true,
    ...functions(async (sql, params) => {
      await prepared();
      return (await patiently(() => pipeline([statement(sql, params), { type: 'close' }])))[0];
    }),
    async transaction(work) {
      await prepared();
      let link;
      await patiently(async () => {
        const fresh = {};
        try {
          await pipeline([statement('BEGIN IMMEDIATE')], fresh);
        } catch (error) {
          if (fresh.baton) await pipeline([{ type: 'close' }], fresh).catch(() => {});
          throw error;
        }
        link = fresh;
      });
      try {
        const result = await work(functions(async (sql, params) => (await pipeline([statement(sql, params)], link))[0]));
        await pipeline([statement('COMMIT'), { type: 'close' }], link);
        return result;
      } catch (error) {
        if (link.baton) await pipeline([statement('ROLLBACK'), { type: 'close' }], link).catch(() => {});
        throw error;
      }
    },
    close: async () => {},
  };
}
