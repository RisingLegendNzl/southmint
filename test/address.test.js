import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import * as address from '../server/address.js';
import { checkAddress, checkTag } from '../server/networks.js';
import { COINS, NETWORKS } from '../config/coins.js';

// Published examples and well-known addresses for each network.
const GOOD = {
  bitcoin: ['1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0'],
  evm: ['0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', '0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359', '0xdbF03B407c01E7cD3CBea99509d93f8DDDC8C6FB'],
  xrp: ['rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh', 'r9cZA1mLK5R5Am25ArfXFmqgNwjZgnfk59'],
  tron: ['TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'],
  dogecoin: ['DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'],
  cardano: ['addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x', 'addr1vx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzers66hrl8', 'Ae2tdPwUPEZFSi1cTyL1ZL6bgixhc2vSy5heg6Zg9uP7PpumkAJ82Qprt8b'],
  litecoin: ['LM2WMpR1Rp6j3Sa59cMXMs1SPzj9eXpGc1', 'ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9'],
  bitcoinCash: ['bitcoincash:qr95sy3j9xwd2ap32xkykttr4cvcu7as4y0qverfuy', 'qqq3728yw0y47sqn6l2na30mcw6zm78dzqre909m2r'],
  stellar: ['GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ'],
  zcash: [address.base58CheckEncode(Buffer.concat([Buffer.from([0x1c, 0xb8]), randomBytes(20)]))],
};

test('accepts real addresses on every network', () => {
  for (const [kind, list] of Object.entries(GOOD)) for (const text of list) assert.equal(address[kind](text).ok, true, `${kind} ${text}`);
});

test('catches a single mistyped character wherever the format has a checksum', () => {
  for (const [kind, list] of Object.entries(GOOD)) {
    for (const text of list) {
      for (const at of [8, 15, 22, text.length - 1]) {
        const swap = [...'23456789acdefghjkACDEFGHJK'].find((c) => c.toLowerCase() !== text[at].toLowerCase());
        const typo = text.slice(0, at) + swap + text.slice(at + 1);
        // An all-lower-case Ethereum address has no checksum, so only mixed-case ones can be checked.
        assert.equal(address[kind](typo).ok, false, `${kind} ${typo}`);
      }
    }
  }
});

test('Keccak-256 matches published values', () => {
  assert.equal(address.keccak256(Buffer.from('')).toString('hex'), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(address.keccak256(Buffer.from('abc')).toString('hex'), '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
});

test('Solana: accepts wallet keys, refuses token accounts and other shapes', () => {
  assert.equal(address.solana('DRpbCBMxVnDK7maPM5tGv6MvB3v1sRMC86PZ8okm21hy').ok, true, 'published example of a wallet');
  assert.equal(address.solana('4BJXYkfvg37zEmBbsacZjeQDpTNx91KppxFJxRqrz48e').ok, false, 'published example of a program address');
  let offCurve = 0;
  for (let i = 0; i < 20; i++) {
    const key = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
    assert.equal(address.solana(address.base58Encode(key)).ok, true);
    if (!address.solana(address.base58Encode(randomBytes(32))).ok) offCurve++;
  }
  assert.ok(offCurve > 2, 'about half of random keys are off the curve');
  assert.equal(address.solana('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed').ok, false);
});

test('explains common mix-ups', () => {
  assert.match(address.bitcoin('tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx').reason, /test network/);
  assert.match(address.cardano('stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw').reason, /staking/);
  assert.match(address.evm('vitalik.eth').reason, /full address/);
  assert.match(address.zcash('u1abcdef').reason, /transparent/);
});

test('XRP X-addresses are unpacked into an address and tag', () => {
  assert.deepEqual(address.xrp('X7AcgcsBL6XDcUb289X4mJ8djcdyKaGZMhc9YTE92ehJ2Fu'), { ok: true, address: 'r9cZA1mLK5R5Am25ArfXFmqgNwjZgnfk59', tag: '1' });
  assert.equal(checkTag('ripple', '4294967296').ok, false);
  assert.equal(checkTag('ripple', '12x').ok, false);
  assert.deepEqual(checkTag('ripple', ' 123 '), { ok: true, tag: '123' });
  assert.deepEqual(checkTag('bitcoin', '123'), { ok: true, tag: null }, 'ignored for coins that have no tag');
});

test('keeps coins off networks they don’t live on', () => {
  const tron = address.base58CheckEncode(Buffer.concat([Buffer.from([0x41]), randomBytes(20)]));
  assert.equal(checkAddress('tether', null, tron).network, 'tron', 'works out the network from the address');
  assert.deepEqual({ ...checkAddress('tether', 'ethereum', tron) }, { ok: false, matches: ['tron'], wrongNetwork: true, reason: 'That’s a Tron address, but Ethereum is selected.' });
  assert.equal(checkAddress('bitcoin', 'ethereum', GOOD.evm[0]).ok, false, 'Bitcoin can’t go out on Ethereum');
  assert.equal(checkAddress('bitcoin', 'bitcoin', GOOD.litecoin[0]).ok, false);
  assert.equal(checkAddress('dogecoin', null, GOOD.bitcoin[0]).ok, false);
  const either = checkAddress('usd-coin', null, GOOD.evm[0]);
  assert.equal(either.needsNetwork, true, 'asks when an address suits two networks');
  assert.deepEqual(either.matches, ['base', 'ethereum']);
  assert.equal(checkAddress('usd-coin', 'base', GOOD.evm[0]).ok, true);
  assert.equal(checkAddress('not-a-coin', null, GOOD.evm[0]).ok, false);
});

test('refuses token contracts, burn addresses and nonsense', () => {
  assert.match(checkAddress('tether', null, '0xdAC17F958D2ee523a2206206994597C13D831ec7').reason, /token itself/);
  assert.match(checkAddress('tether', 'tron', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t').reason, /token itself/);
  assert.match(checkAddress('ethereum', null, '0x0000000000000000000000000000000000000000').reason, /empty address/);
  assert.match(checkAddress('solana', null, '11111111111111111111111111111111').reason, /system address/);
  for (const text of ['', '   ', 'hello', 'a b', '<script>', 'x'.repeat(500)]) assert.equal(checkAddress('bitcoin', null, text).ok, false);
  assert.equal(checkAddress('bitcoin', null, `bitcoin:${GOOD.bitcoin[2]}?amount=1`).address, GOOD.bitcoin[2], 'accepts a payment link');
});

test('every coin on sale has working networks', () => {
  for (const [id, coin] of Object.entries(COINS)) {
    assert.ok(coin.networks.length, id);
    for (const network of coin.networks) {
      const n = NETWORKS[network];
      assert.ok(n && typeof n.validate === 'function' && n.networkFeeUsdCents >= 0 && n.wait && n.tx instanceof RegExp && n.explorer.startsWith('https://'), `${id} on ${network}`);
    }
  }
});
