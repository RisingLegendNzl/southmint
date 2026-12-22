// A stand-in for Turso's online database: the same HTTP requests and answers, over a local file.

import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const cell = (value) => (value === null ? { type: 'null' } : typeof value === 'number' ? (Number.isInteger(value) ? { type: 'integer', value: String(value) } : { type: 'float', value }) : { type: 'text', value });
const plain = (arg) => (arg.type === 'null' ? null : arg.type === 'integer' ? Number(arg.value) : arg.value);

export function createTurso(file) {
  const token = 'database-token';
  const open = () => { const db = new DatabaseSync(file); db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 0;'); return db; };
  const raw = open();
  const streams = new Map();
  const stats = { requests: 0, open: () => streams.size };

  function execute(db, { sql, args = [] }) {
    const statement = db.prepare(sql);
    const columns = statement.columns();
    if (columns.length) {
      const rows = statement.all(...args.map(plain));
      return { cols: columns.map((c) => ({ name: c.name, decltype: c.type })), rows: rows.map((row) => columns.map((c) => cell(row[c.name]))), affected_row_count: 0, last_insert_rowid: null };
    }
    const { changes, lastInsertRowid } = statement.run(...args.map(plain));
    return { cols: [], rows: [], affected_row_count: Number(changes), last_insert_rowid: String(lastInsertRowid) };
  }

  async function fetch(url, { headers, body }) {
    stats.requests++;
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 3));
    if (!String(url).endsWith('/v2/pipeline')) return new Response('', { status: 404 });
    if (headers.Authorization !== `Bearer ${token}`) return new Response('', { status: 401 });
    const { baton, requests } = JSON.parse(body);
    if (baton && !streams.has(baton)) return new Response('', { status: 400 });
    const db = baton ? streams.get(baton) : open();
    streams.delete(baton); // each baton works once
    let closed = false;
    const results = requests.map((request) => {
      if (request.type === 'close') { closed = true; return { type: 'ok', response: { type: 'close' } }; }
      try {
        return { type: 'ok', response: { type: 'execute', result: execute(db, request.stmt) } };
      } catch (error) {
        return { type: 'error', error: { message: `SQLite error: ${error.message}`, code: 'SQLITE_ERROR' } };
      }
    });
    if (closed) db.close();
    const next = closed ? null : randomUUID();
    if (next) streams.set(next, db);
    return Response.json({ baton: next, base_url: null, results });
  }
  return { url: 'https://southmint-test.turso.example', token, fetch, raw, stats };
}
