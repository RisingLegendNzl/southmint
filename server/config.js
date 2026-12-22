// Reads settings from environment variables (see .env.example) and decides whether payments may run.

import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadEnvFile(file = path.join(ROOT, '.env')) {
  if (fs.existsSync(file)) process.loadEnvFile(file); // real environment variables win over the file
}

const text = (value) => (value ?? '').trim();
const flag = (value) => /^(1|true|yes|on)$/i.test(text(value));
const list = (value) => text(value).split(/[\s,]+/).filter(Boolean);

function number(env, name, fallback, { min = 0, max = Infinity } = {}) {
  if (!text(env[name])) return fallback;
  const value = Number(env[name]);
  if (!Number.isFinite(value) || value < min || value > max) throw new Error(`${name} must be a number between ${min} and ${max}.`);
  return value;
}

function dataKey(env, dataDir, production) {
  const given = text(env.DATA_ENCRYPTION_KEY);
  if (given) {
    const key = Buffer.from(given, 'base64');
    if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 random bytes in base64. Make one with: openssl rand -base64 32');
    return { key, provided: true };
  }
  if (production) return { key: randomBytes(32), provided: false }; // payments stay off without a real key
  const file = path.join(dataDir, 'dev-only.key');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
  }
  return { key: Buffer.from(fs.readFileSync(file, 'utf8'), 'base64'), provided: false };
}

/** Vercel's own disk is wiped without warning, so orders there need the online database. */
const keepsOrders = (c) => !c.onVercel || Boolean(c.database.url && c.database.token);

/**
 * Everything that has to be true before a real card can be charged. Payments are off by default,
 * and each item here is a deliberate decision, not a formality.
 */
export function launchChecks(c) {
  const live = /^(sk|rk)_live_/.test(c.stripe.secretKey);
  return [
    { id: 'stripe-secret', ok: live, need: 'STRIPE_SECRET_KEY: a live secret or restricted key from your Stripe account' },
    { id: 'stripe-publishable', ok: /^pk_live_/.test(c.stripe.publishableKey), need: 'STRIPE_PUBLISHABLE_KEY: the matching live publishable key' },
    { id: 'stripe-webhook', ok: /^whsec_/.test(c.stripe.webhookSecret), need: 'STRIPE_WEBHOOK_SECRET: the signing secret of your live webhook endpoint' },
    { id: 'stripe-approval', ok: c.stripe.approvalReference.length >= 6, need: 'STRIPE_APPROVAL_REFERENCE: the case number or email date where Stripe approved you, in writing, to sell cryptocurrency' },
    { id: 'compliance', ok: c.compliance.signoff.length >= 6, need: 'COMPLIANCE_SIGNOFF: who confirmed your registration, anti-money-laundering programme, terms and privacy policy, and when' },
    { id: 'buyer-details', ok: c.compliance.buyerDetails !== null, need: 'BUYER_DETAILS: "collect" or "not-required", whichever your adviser confirmed' },
    { id: 'business', ok: Boolean(c.business.legalName && c.business.address && c.business.supportEmail), need: 'BUSINESS_LEGAL_NAME, BUSINESS_ADDRESS and SUPPORT_EMAIL: who customers are dealing with' },
    { id: 'pricing', ok: c.pricing.confirmed, need: 'SERVICE_FEE_PERCENT: set it yourself, even if you keep the starting figure' },
    { id: 'data-key', ok: c.dataKeyProvided, need: 'DATA_ENCRYPTION_KEY: 32 random bytes in base64' },
    { id: 'database', ok: keepsOrders(c), need: 'TURSO_DATABASE_URL and TURSO_AUTH_TOKEN: the online database that keeps your orders' },
    { id: 'operator', ok: !c.onVercel || Boolean(c.operatorKey), need: 'OPERATOR_KEY: a private key of 20 or more characters that opens your orders page' },
    { id: 'base-url', ok: c.baseUrl.startsWith('https://'), need: 'BASE_URL: your public https:// address' },
    { id: 'switch', ok: c.paymentsEnabled, need: 'PAYMENTS_ENABLED=true: the final switch' },
  ];
}

function paymentsMode(c, allowTest) {
  const checks = launchChecks(c);
  const missing = checks.filter((check) => !check.ok);
  if (/^(sk|rk)_test_/.test(c.stripe.secretKey)) {
    // Stripe test keys can't move money, so they need no approvals. The whole site shows a banner.
    const keepsData = (c.dataKeyProvided || !c.production) && keepsOrders(c);
    const ready = allowTest && keepsData && /^pk_test_/.test(c.stripe.publishableKey) && /^whsec_/.test(c.stripe.webhookSecret);
    return { mode: ready ? 'test' : 'off', checks, missing };
  }
  // Vercel makes a separate copy of the site for every draft. Those copies must never take real money.
  return { mode: missing.length || c.previewDeployment ? 'off' : 'live', checks, missing };
}

export function loadConfig(env = process.env) {
  const onVercel = Boolean(env.VERCEL);
  const production = env.NODE_ENV === 'production' || onVercel;
  const vercelUrl = text(env.VERCEL_PROJECT_PRODUCTION_URL);
  const port = number(env, 'PORT', 3000, { min: 0, max: 65535 });
  const dataDir = path.resolve(ROOT, text(env.DATA_DIR) || (onVercel ? '/tmp/southmint' : 'data'));
  const { key, provided } = dataKey(env, dataDir, production);
  const coingeckoKey = text(env.COINGECKO_API_KEY);
  const buyerDetails = text(env.BUYER_DETAILS).toLowerCase();

  const config = {
    production,
    port,
    host: text(env.HOST) || '0.0.0.0',
    baseUrl: (text(env.BASE_URL) || (vercelUrl ? `https://${vercelUrl}` : `http://localhost:${port}`)).replace(/\/+$/, ''),
    dataDir,
    dataKey: key,
    dataKeyProvided: provided,
    database: { url: text(env.TURSO_DATABASE_URL), token: text(env.TURSO_AUTH_TOKEN) },
    onVercel,
    previewDeployment: onVercel && env.VERCEL_ENV !== 'production',
    operatorKey: text(env.OPERATOR_KEY).length >= 20 ? text(env.OPERATOR_KEY) : null,
    cronSecret: text(env.CRON_SECRET),
    trustProxy: number(env, 'TRUST_PROXY', onVercel ? 1 : 0, { min: 0, max: 5 }),
    business: {
      legalName: text(env.BUSINESS_LEGAL_NAME),
      address: text(env.BUSINESS_ADDRESS),
      supportEmail: text(env.SUPPORT_EMAIL),
      registration: text(env.BUSINESS_REGISTRATION),
      governingLaw: text(env.GOVERNING_LAW) || 'New Zealand',
      disputeScheme: text(env.DISPUTE_RESOLUTION_SCHEME),
    },
    pricing: {
      feeBps: Math.round(number(env, 'SERVICE_FEE_PERCENT', 4.5, { min: 0, max: 25 }) * 100),
      confirmed: text(env.SERVICE_FEE_PERCENT) !== '',
    },
    limits: {
      minCents: Math.round(number(env, 'MIN_ORDER_USD', 30, { min: 5 }) * 100),
      maxCents: Math.round(number(env, 'MAX_ORDER_USD', 500, { min: 5 }) * 100),
      walletCents: Math.round(number(env, 'WALLET_30_DAY_LIMIT_USD', 500, { min: 5 }) * 100),
      walletDays: 30,
    },
    payWindowMinutes: number(env, 'PAY_WINDOW_MINUTES', 15, { min: 5, max: 60 }),
    deliveryTarget: text(env.DELIVERY_TARGET) || '1 business day',
    market: {
      key: coingeckoKey,
      paid: text(env.COINGECKO_PLAN).toLowerCase() === 'paid',
      ttlMs: number(env, 'PRICE_REFRESH_SECONDS', coingeckoKey ? 60 : 120, { min: 10, max: 900 }) * 1000,
      quoteMaxAgeMs: 45_000,
      fxTtlMs: 10 * 60_000,
    },
    stripe: {
      secretKey: text(env.STRIPE_SECRET_KEY),
      publishableKey: text(env.STRIPE_PUBLISHABLE_KEY),
      webhookSecret: text(env.STRIPE_WEBHOOK_SECRET),
      approvalReference: text(env.STRIPE_APPROVAL_REFERENCE),
      threeDSecure: text(env.STRIPE_3D_SECURE).toLowerCase() === 'automatic' ? 'automatic' : 'any',
    },
    email: { resendKey: text(env.RESEND_API_KEY), from: text(env.EMAIL_FROM), ops: text(env.OPERATIONS_EMAIL) },
    compliance: {
      signoff: text(env.COMPLIANCE_SIGNOFF),
      buyerDetails: ['collect', 'not-required'].includes(buyerDetails) ? buyerDetails : null,
      countries: list(env.ALLOWED_COUNTRIES).map((c) => c.toUpperCase()),
      countryHeader: text(env.COUNTRY_HEADER).toLowerCase() || (onVercel ? 'x-vercel-ip-country' : ''),
      blockedAddressFile: text(env.BLOCKED_ADDRESS_FILE),
    },
    paymentsEnabled: flag(env.PAYMENTS_ENABLED),
  };

  if (config.compliance.countries.length && !config.compliance.countryHeader) {
    throw new Error('ALLOWED_COUNTRIES needs COUNTRY_HEADER, the header your host uses for the visitor’s country (Cloudflare: cf-ipcountry).');
  }
  if (config.limits.minCents >= config.limits.maxCents) throw new Error('MIN_ORDER_USD must be lower than MAX_ORDER_USD.');
  config.payments = paymentsMode(config, flag(env.ALLOW_TEST_PAYMENTS));
  config.termsVersion = '2026-12-22';
  return config;
}
