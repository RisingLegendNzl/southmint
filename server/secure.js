// Encryption, hashing and random codes. Wallet addresses, emails, lookup codes and buyer details are
// encrypted before they reach the database, so a copied database file is unreadable without the key.

import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, so codes are easy to read out

function randomCode(length) {
  return [...randomBytes(length)].map((byte) => ALPHABET[byte & 31]).join('');
}

export const newReference = () => `SM-${randomCode(5)}-${randomCode(5)}`;
export const newLookupCode = () => `${randomCode(4)}-${randomCode(4)}`;
export const newToken = () => randomBytes(32).toString('base64url');

/** Tidies what a person typed: spaces, lower case, and O/0 or I/1 mix-ups. */
const tidy = (value) => String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const unmix = (value) => value.replace(/O/g, '0').replace(/[IL]/g, '1');

export function parseReference(value) {
  const body = unmix(tidy(value).replace(/^SM/, ''));
  return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(body) ? `SM-${body.slice(0, 5)}-${body.slice(5)}` : null;
}

export function parseLookupCode(value) {
  const body = unmix(tidy(value));
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(body) ? `${body.slice(0, 4)}-${body.slice(4)}` : null;
}

export function createVault(masterKey) {
  const derive = (label) => Buffer.from(hkdfSync('sha256', masterKey, 'southmint', label, 32));
  const encryptionKey = derive('encrypt-v1');
  const hashKey = derive('hash-v1');

  return {
    /** `context` (the order reference) is bound in, so a value can't be moved to another order. */
    seal(value, context) {
      if (value === null || value === undefined || value === '') return null;
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv).setAAD(Buffer.from(context));
      const body = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
      return 'v1.' + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
    },
    open(sealed, context) {
      if (!sealed) return null;
      const raw = Buffer.from(sealed.slice(3), 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, raw.subarray(0, 12)).setAAD(Buffer.from(context));
      decipher.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
    },
    /** One-way fingerprint, used to find records without storing the value itself. */
    hash: (purpose, value) => createHmac('sha256', hashKey).update(`${purpose}\0${value}`).digest('base64url'),
  };
}

export function sameText(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}
