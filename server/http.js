// Small web-server helpers: static files, compression, cookies, request bodies and rate limits.

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const TYPES = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const compressible = (type) => /^(text\/|application\/(json|xml|manifest)|image\/svg)/.test(type);

function encode(body, request, { best = false } = {}) {
  const accepts = String(request.headers['accept-encoding'] ?? '');
  if (/\bbr\b/.test(accepts)) return ['br', brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: best ? 11 : 4 } })];
  if (/\bgzip\b/.test(accepts)) return ['gzip', gzipSync(body, { level: best ? 9 : 6 })];
  return [null, body];
}

export function send(request, response, status, type, body, headers = {}) {
  let payload = Buffer.isBuffer(body) ? body : Buffer.from(body);
  response.statusCode = status;
  response.setHeader('Content-Type', type);
  for (const [name, value] of Object.entries(headers)) if (value !== undefined) response.setHeader(name, value);
  if (payload.length > 1024 && compressible(type)) {
    const [encoding, encoded] = encode(payload, request);
    response.setHeader('Vary', 'Accept-Encoding');
    if (encoding) {
      response.setHeader('Content-Encoding', encoding);
      payload = encoded;
    }
  }
  response.setHeader('Content-Length', payload.length);
  response.end(request.method === 'HEAD' ? undefined : payload);
}

/** Loads /public once at start-up. Each file gets a content hash, so browsers can cache it for good. */
export function loadStatic(root) {
  const files = new Map();
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const type = TYPES[path.extname(file)];
    if (!type) continue;
    const body = fs.readFileSync(file);
    files.set('/' + path.relative(root, file).split(path.sep).join('/'), { body, type, hash: createHash('sha256').update(body).digest('hex').slice(0, 12), encoded: new Map() });
  }
  return {
    url: (name) => (files.has(name) ? `${name}?v=${files.get(name).hash}` : name),
    serve(request, response, pathname, search) {
      const file = files.get(pathname);
      if (!file) return false;
      const etag = `"${file.hash}"`;
      response.setHeader('ETag', etag);
      const permanent = search.get('v') === file.hash || file.type.startsWith('font/');
      response.setHeader('Cache-Control', permanent ? 'public, max-age=31536000, immutable' : 'public, no-cache');
      if (request.headers['if-none-match'] === etag) {
        response.statusCode = 304;
        response.end();
        return true;
      }
      response.setHeader('Content-Type', file.type);
      if (file.type.startsWith('font/')) response.setHeader('Access-Control-Allow-Origin', '*'); // Stripe's card form uses our font
      let payload = file.body;
      if (compressible(file.type)) {
        response.setHeader('Vary', 'Accept-Encoding');
        const accepts = String(request.headers['accept-encoding'] ?? '');
        const wanted = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : null;
        if (wanted) {
          if (!file.encoded.has(wanted)) file.encoded.set(wanted, encode(file.body, request, { best: true })[1]);
          payload = file.encoded.get(wanted);
          response.setHeader('Content-Encoding', wanted);
        }
      }
      response.setHeader('Content-Length', payload.length);
      response.end(request.method === 'HEAD' ? undefined : payload);
      return true;
    },
  };
}

export function readCookies(request) {
  const cookies = {};
  for (const pair of String(request.headers.cookie ?? '').split(';')) {
    const split = pair.indexOf('=');
    if (split > 0) cookies[pair.slice(0, split).trim()] = pair.slice(split + 1).trim();
  }
  return cookies;
}

export async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'That request is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The visitor's address. Forwarded headers are only believed for the number of proxies you run. */
export function clientAddress(request, trustProxy) {
  const forwarded = String(request.headers['x-forwarded-for'] ?? '').split(',').map((part) => part.trim()).filter(Boolean);
  return (trustProxy && forwarded.at(-trustProxy)) || request.socket.remoteAddress || 'unknown';
}

/** Allows `max` hits per key in any window. Kept in memory, which suits a single server. */
export function createLimiter(now = Date.now) {
  const hits = new Map();
  let sweepAt = 0;
  return {
    /** Counts a hit and returns true while the caller is within the limit. */
    take(key, max, windowMs) {
      const time = now();
      if (time > sweepAt) {
        for (const [k, entry] of hits) if (entry.until < time) hits.delete(k);
        sweepAt = time + 60_000;
      }
      const recent = (hits.get(key)?.times ?? []).filter((t) => time - t < windowMs);
      if (recent.length >= max) return false;
      recent.push(time);
      hits.set(key, { times: recent, until: time + windowMs });
      return true;
    },
    clear: (key) => hits.delete(key),
  };
}
