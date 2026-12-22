// Wallet address checks. These confirm that an address is well formed for its network and, where
// the format carries a checksum, that no character was mistyped. They can't confirm who owns it.

import { createHash } from 'node:crypto';

const ok = (address, extra = {}) => ({ ok: true, address, ...extra });
const bad = (reason) => ({ ok: false, reason });

/* ---------- encodings ---------- */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const B58_XRP = 'rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz';
const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

export function base58Decode(text, alphabet = B58) {
  let value = 0n;
  for (const char of text) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return null;
    value = value * 58n + BigInt(digit);
  }
  let hex = value.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  const body = value === 0n ? Buffer.alloc(0) : Buffer.from(hex, 'hex');
  let zeros = 0;
  while (zeros < text.length && text[zeros] === alphabet[0]) zeros++;
  return Buffer.concat([Buffer.alloc(zeros), body]);
}

export function base58Encode(bytes, alphabet = B58) {
  let value = BigInt('0x' + (Buffer.from(bytes).toString('hex') || '0'));
  let text = '';
  while (value > 0n) {
    text = alphabet[Number(value % 58n)] + text;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    text = alphabet[0] + text;
  }
  return text;
}

const sha256 = (data) => createHash('sha256').update(data).digest();
const checksum4 = (data) => sha256(sha256(data)).subarray(0, 4);

export function base58CheckDecode(text, alphabet) {
  const raw = base58Decode(text, alphabet);
  if (!raw || raw.length < 5) return null;
  const payload = raw.subarray(0, -4);
  return checksum4(payload).equals(raw.subarray(-4)) ? payload : null;
}

export const base58CheckEncode = (payload, alphabet) =>
  base58Encode(Buffer.concat([payload, checksum4(payload)]), alphabet);

function bechPolymod(values) {
  const generator = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= generator[i];
  }
  return chk >>> 0;
}

/** Decodes bech32 and bech32m. Returns { hrp, words, variant } or null. */
export function bech32Decode(text) {
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return null;
  const lower = text.toLowerCase();
  const split = lower.lastIndexOf('1');
  if (split < 1 || split + 7 > lower.length) return null;
  const hrp = lower.slice(0, split);
  const words = [...lower.slice(split + 1)].map((c) => BECH.indexOf(c));
  if (words.includes(-1)) return null;
  const codes = [...hrp].map((c) => c.charCodeAt(0));
  const check = bechPolymod([...codes.map((c) => c >> 5), 0, ...codes.map((c) => c & 31), ...words]);
  const variant = check === 1 ? 'bech32' : check === 0x2bc830a3 ? 'bech32m' : null;
  return variant && { hrp, words: words.slice(0, -6), variant };
}

function wordsToBytes(words) {
  let acc = 0;
  let bits = 0;
  const out = [];
  for (const word of words) {
    acc = (acc << 5) | word;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >>> bits) & 0xff);
      acc &= (1 << bits) - 1;
    }
  }
  return bits >= 5 || acc !== 0 ? null : Buffer.from(out);
}

/* ---------- Keccak-256, which Ethereum uses for its capital-letter checksum ---------- */

const ROUND = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn,
  0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n,
  0x0000000080008009n, 0x000000008000000an, 0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROTATE = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const U64 = (1n << 64n) - 1n;
const rotl = (x, n) => (n ? ((x << BigInt(n)) | (x >> BigInt(64 - n))) & U64 : x);

export function keccak256(input) {
  const rate = 136;
  const padded = Buffer.alloc(Math.ceil((input.length + 1) / rate) * rate);
  Buffer.from(input).copy(padded);
  padded[input.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let i = 0; i < rate / 8; i++) s[i] ^= padded.readBigUInt64LE(offset + i * 8);
    for (const constant of ROUND) {
      const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let x = 0; x < 5; x++) {
        const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
        for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
      }
      const b = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROTATE[x + 5 * y]);
      for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x++) s[x + y] = b[x + y] ^ (~b[((x + 1) % 5) + y] & U64 & b[((x + 2) % 5) + y]);
      s[0] ^= constant;
    }
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8);
  return out;
}

export function evmChecksum(address) {
  const lower = address.slice(2).toLowerCase();
  const hash = keccak256(Buffer.from(lower)).toString('hex');
  return '0x' + [...lower].map((c, i) => (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
}

/* ---------- validators, one per network ---------- */

const TYPO = 'That address has a mistake in it. Copy it again from your wallet and paste it in.';

function segwit(text, hrp) {
  const decoded = bech32Decode(text);
  if (!decoded || decoded.hrp !== hrp || !decoded.words.length) return null;
  const [version, ...rest] = decoded.words;
  const program = wordsToBytes(rest);
  if (!program) return null;
  if (version === 0) return decoded.variant === 'bech32' && (program.length === 20 || program.length === 32);
  return version === 1 && decoded.variant === 'bech32m' && program.length === 32;
}

export function bitcoin(text) {
  if (/^bc1/i.test(text)) return segwit(text, 'bc') ? ok(text.toLowerCase()) : bad(TYPO);
  if (/^(tb1|bcrt1)/i.test(text) || /^[mn2][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(text)) return bad('That’s a Bitcoin test network address. Use an address from your real wallet.');
  if (!/^[13]/.test(text)) return bad('Bitcoin addresses start with bc1, 1 or 3.');
  const payload = base58CheckDecode(text);
  return payload?.length === 21 && (payload[0] === 0x00 || payload[0] === 0x05) ? ok(text) : bad(TYPO);
}

export function evm(text) {
  if (/^[xp]-(avax|fuji)/i.test(text)) return bad('Use your C-Chain address, which starts with 0x.');
  if (/\.eth$/i.test(text)) return bad('We can’t look up names like that. Paste the full address that starts with 0x.');
  if (!/^0x/i.test(text)) return bad('Addresses on this network start with 0x.');
  if (!/^0x[0-9a-fA-F]{40}$/i.test(text)) return bad(`This address should be 42 characters long. Yours has ${text.length}.`);
  const address = '0x' + text.slice(2);
  const body = address.slice(2);
  const checked = evmChecksum(address);
  const mixedCase = body !== body.toLowerCase() && body !== body.toUpperCase();
  return mixedCase && checked !== address ? bad(TYPO) : ok(checked);
}

export function xrp(text) {
  if (/^[XT][1-9A-HJ-NP-Za-km-z]{46}$/.test(text)) {
    // X-addresses carry the destination tag inside the address. Unpack them into the classic form.
    const raw = base58CheckDecode(text, B58_XRP);
    if (!raw || raw.length !== 31) return bad(TYPO);
    if (raw[0] !== 0x05 || raw[1] !== 0x44) return bad('That’s an XRP test network address. Use an address from your real wallet.');
    const flag = raw[22];
    if (flag > 1) return bad(TYPO);
    const address = base58CheckEncode(Buffer.concat([Buffer.from([0]), raw.subarray(2, 22)]), B58_XRP);
    return ok(address, flag === 1 ? { tag: String(raw.readUInt32LE(23)) } : {});
  }
  if (!/^r/.test(text)) return bad('XRP addresses start with r.');
  const payload = base58CheckDecode(text, B58_XRP);
  return payload?.length === 21 && payload[0] === 0x00 ? ok(text) : bad(TYPO);
}

// True when 32 bytes are a point on the ed25519 curve, which every ordinary Solana wallet address is.
function onEd25519(bytes) {
  const p = (1n << 255n) - 19n;
  const pow = (base, exponent) => {
    let result = 1n;
    for (let b = base % p, e = exponent; e > 0n; e >>= 1n, b = (b * b) % p) if (e & 1n) result = (result * b) % p;
    return result;
  };
  const d = 37095705934669439343138083508754565189542113879843219016388785533085940283555n;
  const y = BigInt('0x' + Buffer.from(bytes).reverse().toString('hex')) & ((1n << 255n) - 1n);
  if (y >= p) return false;
  const y2 = (y * y) % p;
  const xx = (((y2 - 1n + p) % p) * pow((d * y2 + 1n) % p, p - 2n)) % p;
  return xx === 0n || pow(xx, (p - 1n) / 2n) === 1n;
}

export function solana(text) {
  if (/\.sol$/i.test(text)) return bad('We can’t look up names like that. Paste the full wallet address.');
  if (/^0x/i.test(text)) return bad('That looks like an Ethereum address. Solana addresses don’t start with 0x.');
  const bytes = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text) ? base58Decode(text) : null;
  if (bytes?.length !== 32) return bad('That isn’t a full Solana address. Copy it again from your wallet.');
  if (!onEd25519(bytes)) return bad('That isn’t a standard Solana wallet address. Copy the one on your wallet’s Receive screen.');
  return ok(text);
}

export function tron(text) {
  if (!/^T/.test(text)) return bad('Tron addresses start with T.');
  const payload = base58CheckDecode(text);
  return payload?.length === 21 && payload[0] === 0x41 ? ok(text) : bad(TYPO);
}

export function dogecoin(text) {
  if (!/^[DA9]/.test(text)) return bad('Dogecoin addresses start with D.');
  const payload = base58CheckDecode(text);
  return payload?.length === 21 && (payload[0] === 0x1e || payload[0] === 0x16) ? ok(text) : bad(TYPO);
}

export function litecoin(text) {
  if (/^ltc1/i.test(text)) return segwit(text, 'ltc') ? ok(text.toLowerCase()) : bad(TYPO);
  if (/^ltcmweb1/i.test(text)) return bad('We can’t send to private MWEB addresses. Use one that starts with ltc1, L or M.');
  if (/^3/.test(text)) return bad('Addresses that start with 3 can be mixed up with Bitcoin. Use one that starts with ltc1, L or M.');
  if (!/^[LM]/.test(text)) return bad('Litecoin addresses start with ltc1, L or M.');
  const payload = base58CheckDecode(text);
  return payload?.length === 21 && (payload[0] === 0x30 || payload[0] === 0x32) ? ok(text) : bad(TYPO);
}

export function bitcoinCash(text) {
  if (/^[13]/.test(text)) return bad('That’s the older address style, which looks the same as Bitcoin. Use the one that starts with bitcoincash:');
  const lower = text.toLowerCase();
  if (text !== lower && text !== text.toUpperCase()) return bad(TYPO);
  const body = lower.startsWith('bitcoincash:') ? lower.slice(12) : lower;
  const words = [...body].map((c) => BECH.indexOf(c));
  if (words.length < 42 || words.includes(-1)) return bad('Bitcoin Cash addresses start with bitcoincash:');
  const generator = [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n];
  let c = 1n;
  for (const value of [...[...'bitcoincash'].map((ch) => ch.charCodeAt(0) & 31), 0, ...words]) {
    const top = c >> 35n;
    c = ((c & 0x07ffffffffn) << 5n) ^ BigInt(value);
    for (let i = 0; i < 5; i++) if ((top >> BigInt(i)) & 1n) c ^= generator[i];
  }
  const bytes = c === 1n ? wordsToBytes(words.slice(0, -8)) : null;
  return bytes?.length === 21 && (bytes[0] === 0 || bytes[0] === 8) ? ok('bitcoincash:' + body) : bad(TYPO);
}

export function zcash(text) {
  if (/^(u1|zs1|zc|tex1)/i.test(text)) return bad('We can only send to Zcash transparent addresses, which start with t1 or t3.');
  if (!/^t[13]/.test(text)) return bad('Zcash transparent addresses start with t1 or t3.');
  const payload = base58CheckDecode(text);
  return payload?.length === 22 && payload[0] === 0x1c && (payload[1] === 0xb8 || payload[1] === 0xbd) ? ok(text) : bad(TYPO);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function cardano(text) {
  if (/^stake/i.test(text)) return bad('That’s a staking address. Use your payment address, which starts with addr1.');
  if (/^addr_test/i.test(text)) return bad('That’s a Cardano test network address. Use an address from your real wallet.');
  if (/^addr1/i.test(text)) {
    const decoded = bech32Decode(text);
    const bytes = decoded?.hrp === 'addr' && decoded.variant === 'bech32' ? wordsToBytes(decoded.words) : null;
    if (!bytes) return bad(TYPO);
    const type = bytes[0] >> 4;
    const length = type <= 3 ? bytes.length === 57 : type <= 5 ? bytes.length > 29 : type <= 7 && bytes.length === 29;
    return length && (bytes[0] & 15) === 1 ? ok(text.toLowerCase()) : bad(TYPO);
  }
  if (/^(Ae2|DdzFF)/.test(text)) {
    // Older Byron addresses: CBOR [ tag 24 (bytes), crc32 ]
    const raw = base58Decode(text);
    if (raw && raw[0] === 0x82 && raw[1] === 0xd8 && raw[2] === 0x18 && raw[3] === 0x58) {
      const payload = raw.subarray(5, 5 + raw[4]);
      const tail = raw.subarray(5 + raw[4]);
      if (tail.length === 5 && tail[0] === 0x1a && tail.readUInt32BE(1) === crc32(payload)) return ok(text);
    }
    return bad(TYPO);
  }
  return bad('Cardano addresses start with addr1.');
}

export function stellar(text) {
  if (/^M/.test(text) && text.length === 69) return bad('We can’t send to muxed addresses. Use the one that starts with G.');
  if (!/^G[A-Z2-7]{55}$/.test(text)) return bad('Stellar addresses start with G and are 56 characters long.');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const bytes = wordsToBytes([...text].map((c) => alphabet.indexOf(c)));
  if (bytes?.length !== 35 || bytes[0] !== 48) return bad(TYPO);
  let crc = 0;
  for (const byte of bytes.subarray(0, 33)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc === bytes.readUInt16LE(33) ? ok(text) : bad(TYPO);
}

export function sui(text) {
  return /^0x[0-9a-fA-F]{64}$/.test(text)
    ? ok(text.toLowerCase())
    : bad('Sui addresses start with 0x and are 66 characters long.');
}
