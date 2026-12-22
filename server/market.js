// Live prices, rankings, logos and exchange rates.
//  - Rankings, prices and logos: CoinGecko
//  - Exchange rates: CoinGecko, with the European Central Bank's daily rates (Frankfurter) as a backup

import fs from 'node:fs';
import path from 'node:path';
import { CURRENCIES } from '../public/js/shared/money.js';
import { EXCLUDED_IDS, EXCLUDED_NAME, STABLECOINS } from '../config/coins.js';
import { coinSupport } from './networks.js';

const LOGO_HOSTS = new Set(['coin-images.coingecko.com', 'assets.coingecko.com']);
const LOGO_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const LOGO_MAX_BYTES = 600_000;
const RETRY_AFTER_MS = 15_000;
const SUSPICIOUS_JUMP = 0.25;

export function createMarket({ config, fetchImpl = fetch, now = Date.now, log = () => {}, store = null }) {
  const { key, paid, ttlMs, fxTtlMs } = config.market;
  const base = key && paid ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3';
  const headers = key ? { [paid ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key']: key } : {};

  async function getJson(url, options = {}) {
    const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  /** Caches one value, shares a single refresh between callers, and backs off after a failure. */
  function cached(name, load, memory = { save: () => null, restore: () => {} }) {
    // On hosts that run many copies of the site, the copies share one saved answer through the database.
    async function refresh(maxAge) {
      const saved = await store?.read(name).catch(() => null);
      if (saved && saved.at > at) {
        memory.restore(saved.value.memory);
        if (now() - saved.at <= maxAge) return [saved.value.value, saved.at];
      }
      const fresh = await load();
      const time = now();
      await store?.write(name, { value: fresh, memory: memory.save() }, time).catch(() => {});
      return [fresh, time];
    }
    let value = null;
    let at = 0;
    let pending = null;
    let retryAt = 0;
    return {
      peek: () => ({ value, at }),
      /** `patience` is how long to wait for a refresh when there is an older value to fall back on. */
      async get(maxAge, patience = Infinity) {
        if (value && now() - at <= maxAge) return { value, at };
        if (!pending && now() >= retryAt) {
          pending = refresh(maxAge)
            .then((result) => { [value, at] = result; })
            .catch((error) => { retryAt = now() + RETRY_AFTER_MS; log('warn', `${name} refresh failed: ${error.message}`); })
            .finally(() => { pending = null; });
        }
        if (pending) await (value && patience < Infinity ? Promise.race([pending, new Promise((r) => setTimeout(r, patience).unref?.())]) : pending);
        return { value, at };
      },
    };
  }

  /* ---------- the coin list ---------- */

  const accepted = new Map(); // last price we trusted for each coin, to catch a faulty feed

  function vet(id, price, updatedAt) {
    if (STABLECOINS.has(id) && (price < 0.9 || price > 1.1)) return false;
    if (now() - updatedAt > 15 * 60_000) return false;
    const last = accepted.get(id);
    const jumped = last && now() - last.at < 15 * 60_000 && Math.abs(price / last.price - 1) > SUSPICIOUS_JUMP;
    if (jumped && !(last.doubt && Math.abs(price / last.doubt - 1) < 0.05)) {
      last.doubt = price; // believe it only if the next reading agrees
      return false;
    }
    accepted.set(id, { price, at: now() });
    return true;
  }

  const list = cached('Prices', async () => {
    const query = new URLSearchParams({ vs_currency: 'usd', order: 'market_cap_desc', per_page: '40', page: '1', price_change_percentage: '24h', precision: 'full' });
    const rows = await getJson(`${base}/coins/markets?${query}`, { headers });
    if (!Array.isArray(rows) || rows.length < 10) throw new Error('unexpected response');
    const coins = rows
      .filter((row) => /^[a-z0-9._-]{1,80}$/.test(row?.id ?? '') && row.name && row.symbol && row.current_price > 0 && row.market_cap > 0)
      .filter((row) => !EXCLUDED_IDS.has(row.id) && !EXCLUDED_NAME.test(row.name))
      .sort((a, b) => b.market_cap - a.market_cap)
      .slice(0, 10)
      .map((row, index) => {
        const updatedAt = Date.parse(row.last_updated) || now();
        return {
          id: row.id,
          name: String(row.name).slice(0, 60),
          symbol: String(row.symbol).slice(0, 12).toUpperCase(),
          rank: index + 1,
          price: Number(row.current_price),
          change24h: Number.isFinite(row.price_change_percentage_24h) ? row.price_change_percentage_24h : null,
          volume: Number(row.total_volume) || 0,
          image: String(row.image ?? ''),
          stable: STABLECOINS.has(row.id),
          supported: Boolean(coinSupport(row.id)),
          trusted: vet(row.id, Number(row.current_price), updatedAt),
        };
      });
    for (const coin of coins) if (!coin.supported) log('warn', `${coin.name} is in the top ten but isn't set up in config/coins.js, so it can't be bought`);
    return coins;
  }, { save: () => [...accepted], restore: (entries) => { for (const [id, entry] of entries ?? []) accepted.set(id, entry); } });

  /* ---------- exchange rates, for display only ---------- */

  const codes = Object.keys(CURRENCIES).filter((code) => code !== 'USD');
  const complete = (rates) => codes.every((code) => rates[code] > 0) && rates;

  const fx = cached('Exchange rates', async () => {
    try {
      const { rates } = await getJson(`${base}/exchange_rates`, { headers });
      const usd = rates.usd.value;
      const found = complete({ USD: 1, ...Object.fromEntries(codes.map((code) => [code, rates[code.toLowerCase()].value / usd])) });
      if (found) return { rates: found, source: 'CoinGecko' };
      throw new Error('incomplete response');
    } catch (error) {
      log('warn', `Using the backup exchange rates: ${error.message}`);
      const { rates } = await getJson(`https://api.frankfurter.dev/v1/latest?base=USD&symbols=${codes.join(',')}`);
      const found = complete({ USD: 1, ...rates });
      if (found) return { rates: found, source: 'European Central Bank' };
      throw new Error('incomplete backup response');
    }
  });

  /* ---------- logos, served from our own domain ---------- */

  const logoDir = path.join(config.dataDir, 'logos');
  const logos = new Map();

  async function loadLogo(coin) {
    const file = path.join(logoDir, encodeURIComponent(coin.id));
    const saved = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const split = saved?.indexOf(10) ?? -1;
    const stored = split > 0 ? { type: saved.subarray(0, split).toString(), body: saved.subarray(split + 1) } : null;
    if (stored && now() - fs.statSync(file).mtimeMs < 24 * 3600_000) return stored;
    try {
      const url = new URL(coin.image);
      if (url.protocol !== 'https:' || !LOGO_HOSTS.has(url.hostname)) throw new Error('unexpected image address');
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(6000) });
      const type = (response.headers.get('content-type') ?? '').split(';')[0].trim();
      if (!response.ok || !LOGO_TYPES.has(type)) throw new Error(`HTTP ${response.status} ${type}`);
      if (response.url && !LOGO_HOSTS.has(new URL(response.url).hostname)) throw new Error('redirected somewhere unexpected');
      const body = Buffer.from(await response.arrayBuffer());
      if (!body.length || body.length > LOGO_MAX_BYTES) throw new Error('unexpected image size');
      try {
        fs.mkdirSync(logoDir, { recursive: true });
        fs.writeFileSync(file, Buffer.concat([Buffer.from(`${type}\n`), body]));
      } catch { /* a read-only disk only means the logo is fetched again next time */ }
      return { type, body };
    } catch (error) {
      log('warn', `Logo for ${coin.id} failed: ${error.message}`);
      return stored; // an older copy beats none
    }
  }

  return {
    /** The live top ten. `stale` means we couldn't refresh, so prices are shown but can't be bought at. */
    async top() {
      const { value, at } = await list.get(ttlMs, 1200);
      return { coins: value ?? [], at, stale: !value || now() - at > Math.max(ttlMs * 2, 300_000) };
    },
    /** A price recent and trustworthy enough to sell at, or null. */
    async freshPrice(coinId) {
      const { value, at } = await list.get(config.market.quoteMaxAgeMs);
      const coin = value?.find((c) => c.id === coinId);
      return coin && coin.trusted && now() - at <= Math.max(config.market.quoteMaxAgeMs * 2, 90_000) ? coin : null;
    },
    async rates() {
      const { value, at } = await fx.get(fxTtlMs, 1200);
      return value && now() - at < 48 * 3600_000 ? { ...value, at } : { rates: { USD: 1 }, source: null, at: 0 };
    },
    async logo(coinId) {
      const coin = list.peek().value?.find((c) => c.id === coinId) ?? (await list.get(ttlMs)).value?.find((c) => c.id === coinId);
      if (!coin) return null;
      if (!logos.has(coinId)) {
        const pending = loadLogo(coin).then((logo) => {
          if (!logo) logos.delete(coinId);
          return logo;
        });
        logos.set(coinId, pending);
      }
      return logos.get(coinId);
    },
  };
}
