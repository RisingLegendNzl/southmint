// Which coins Southmint can sell, and on which networks it can send them.
//
// The storefront always shows the live top ten by market value. A coin can only be bought if it is
// listed under COINS, because that is how we know which networks are safe and how to check an address.
// If a coin that isn't listed here climbs into the top ten, its card appears without a Buy button.

import * as check from '../server/address.js';

/**
 * networkFeeUsdCents is what customers pay towards sending their coin on that network.
 * wait completes the sentence "The network usually takes … to confirm it."
 * THESE ARE STARTING FIGURES. Set them to what you actually pay to send, and review them often.
 */
export const NETWORKS = {
  bitcoin: { name: 'Bitcoin', validate: check.bitcoin, starts: 'bc1, 1 or 3', networkFeeUsdCents: 150, wait: '10 to 60 minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://mempool.space/tx/' },
  ethereum: { name: 'Ethereum', standard: 'ERC-20', validate: check.evm, starts: '0x', networkFeeUsdCents: 200, wait: 'a few minutes', tx: /^0x[0-9a-f]{64}$/i, explorer: 'https://etherscan.io/tx/' },
  bsc: { name: 'BNB Smart Chain', standard: 'BEP-20', validate: check.evm, starts: '0x', networkFeeUsdCents: 30, wait: 'under a minute', tx: /^0x[0-9a-f]{64}$/i, explorer: 'https://bscscan.com/tx/' },
  base: { name: 'Base', validate: check.evm, starts: '0x', networkFeeUsdCents: 20, wait: 'under a minute', tx: /^0x[0-9a-f]{64}$/i, explorer: 'https://basescan.org/tx/' },
  avalanche: { name: 'Avalanche C-Chain', validate: check.evm, starts: '0x', networkFeeUsdCents: 30, wait: 'under a minute', tx: /^0x[0-9a-f]{64}$/i, explorer: 'https://snowtrace.io/tx/' },
  hyperevm: { name: 'Hyperliquid (HyperEVM)', validate: check.evm, starts: '0x', networkFeeUsdCents: 30, wait: 'under a minute', tx: /^0x[0-9a-f]{64}$/i, explorer: 'https://hyperevmscan.io/tx/' },
  solana: { name: 'Solana', standard: 'SPL', validate: check.solana, starts: null, networkFeeUsdCents: 30, wait: 'under a minute', tx: /^[1-9A-HJ-NP-Za-km-z]{80,90}$/, explorer: 'https://solscan.io/tx/' },
  tron: { name: 'Tron', standard: 'TRC-20', validate: check.tron, starts: 'T', networkFeeUsdCents: 200, wait: 'a few minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://tronscan.org/#/transaction/' },
  xrpl: { name: 'XRP Ledger', validate: check.xrp, starts: 'r', networkFeeUsdCents: 20, wait: 'under a minute', tx: /^[0-9a-f]{64}$/i, explorer: 'https://xrpscan.com/tx/' },
  dogecoin: { name: 'Dogecoin', validate: check.dogecoin, starts: 'D', networkFeeUsdCents: 50, wait: 'a few minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://dogechain.info/tx/' },
  cardano: { name: 'Cardano', validate: check.cardano, starts: 'addr1', networkFeeUsdCents: 30, wait: 'a few minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://cardanoscan.io/transaction/' },
  zcash: { name: 'Zcash (transparent)', validate: check.zcash, starts: 't1 or t3', networkFeeUsdCents: 30, wait: '5 to 30 minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://blockchair.com/zcash/transaction/' },
  litecoin: { name: 'Litecoin', validate: check.litecoin, starts: 'ltc1, L or M', networkFeeUsdCents: 30, wait: '5 to 30 minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://blockchair.com/litecoin/transaction/' },
  bitcoincash: { name: 'Bitcoin Cash', validate: check.bitcoinCash, starts: 'bitcoincash:', networkFeeUsdCents: 20, wait: '10 to 60 minutes', tx: /^[0-9a-f]{64}$/i, explorer: 'https://blockchair.com/bitcoin-cash/transaction/' },
  stellar: { name: 'Stellar', validate: check.stellar, starts: 'G', networkFeeUsdCents: 20, wait: 'under a minute', tx: /^[0-9a-f]{64}$/i, explorer: 'https://stellar.expert/explorer/public/tx/' },
  sui: { name: 'Sui', validate: check.sui, starts: '0x', networkFeeUsdCents: 20, wait: 'under a minute', tx: /^[1-9A-HJ-NP-Za-km-z]{43,44}$/, explorer: 'https://suiscan.xyz/mainnet/tx/' },
};

const xrpTag = {
  label: 'Destination tag',
  hint: 'Only needed if your wallet or exchange shows one. Many exchanges do, and XRP sent without it can go missing.',
  inputMode: 'numeric',
  check: (value) => (/^\d{1,10}$/.test(value) && Number(value) <= 4294967295 ? null : 'A destination tag is a number up to 4294967295.'),
};
const stellarMemo = {
  label: 'Memo',
  hint: 'Only needed if your wallet or exchange shows one.',
  inputMode: 'text',
  check: (value) => (Buffer.byteLength(value) <= 28 ? null : 'A memo can be up to 28 characters.'),
};

/** CoinGecko id -> networks we can send it on. Keep the cheapest or most common network first. */
export const COINS = {
  bitcoin: { networks: ['bitcoin'] },
  ethereum: { networks: ['ethereum'] },
  tether: { networks: ['solana', 'tron', 'ethereum'] },
  'usd-coin': { networks: ['base', 'solana', 'ethereum'] },
  binancecoin: { networks: ['bsc'] },
  ripple: { networks: ['xrpl'], tag: xrpTag },
  solana: { networks: ['solana'] },
  tron: { networks: ['tron'] },
  hyperliquid: { networks: ['hyperevm'] },
  zcash: { networks: ['zcash'] },
  dogecoin: { networks: ['dogecoin'] },
  cardano: { networks: ['cardano'] },
  chainlink: { networks: ['ethereum'] },
  'leo-token': { networks: ['ethereum'] },
  usds: { networks: ['ethereum'] },
  dai: { networks: ['ethereum'] },
  'ethena-usde': { networks: ['ethereum'] },
  'shiba-inu': { networks: ['ethereum'] },
  uniswap: { networks: ['ethereum'] },
  litecoin: { networks: ['litecoin'] },
  'bitcoin-cash': { networks: ['bitcoincash'] },
  stellar: { networks: ['stellar'], tag: stellarMemo },
  'avalanche-2': { networks: ['avalanche'] },
  sui: { networks: ['sui'] },
};

/** Background colours for the stand-in picture shown when a coin's own logo can't be loaded. */
export const FALLBACK_COLOURS = {
  bitcoin: '#e07f0c', ethereum: '#5470de', tether: '#1f8f6c', 'usd-coin': '#2470c2', binancecoin: '#b98605', ripple: '#23292f', solana: '#7443e8',
  tron: '#d3101f', hyperliquid: '#0f5c4d', zcash: '#b07c05', dogecoin: '#94791f', cardano: '#0a3cb0', chainlink: '#2a5ada', 'leo-token': '#b4600f',
  litecoin: '#345d9d', 'bitcoin-cash': '#0a8f5a', stellar: '#2b2f36', 'avalanche-2': '#cf3435', sui: '#2f78d0', dai: '#a9720c', uniswap: '#d3186f',
};

/** Coins that hold a steady value against the US dollar. They are left out of "Popular right now". */
export const STABLECOINS = new Set(['tether', 'usd-coin', 'usds', 'dai', 'ethena-usde', 'paypal-usd', 'usd1-wlfi', 'first-digital-usd']);

/**
 * Listings that CoinGecko ranks by market value but that aren't cryptocurrencies a customer could
 * buy here: tokenised funds and loan pools, and duplicates of a coin already on the list.
 */
export const EXCLUDED_IDS = new Set([
  'figure-heloc', // a tokenised pool of home loans
  'blackrock-usd-institutional-digital-liquidity-fund',
  'ondo-us-dollar-yield',
  'hashnote-usyc',
  'janus-henderson-anemoy-treasury-fund',
  'superstate-short-duration-us-government-securities-fund-ustb',
]);
export const EXCLUDED_NAME = /\b(wrapped|staked|restaked|bridged|binance-peg|peg(ged)?|liquidity fund|treasury fund|heloc)\b/i;

/** Contract and burn addresses that people sometimes paste instead of their own wallet. */
export const NEVER_SEND_TO = new Map(
  Object.entries({
    '0x0000000000000000000000000000000000000000': 'That’s an empty address, so nobody could ever use what we send to it.',
    '0x000000000000000000000000000000000000dead': 'That’s a burn address, so nobody could ever use what we send to it.',
    '0xdac17f958d2ee523a2206206994597c13d831ec7': 'That’s the address of the USDT token itself, not your wallet.',
    '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'That’s the address of the USDC token itself, not your wallet.',
    '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 'That’s the address of the USDC token itself, not your wallet.',
    '0x514910771af9ca656af840dff83e8264ecf986ca': 'That’s the address of the LINK token itself, not your wallet.',
    TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: 'That’s the address of the USDT token itself, not your wallet.',
    T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb: 'That’s an empty address, so nobody could ever use what we send to it.',
    Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'That’s the address of the USDT token itself, not your wallet.',
    EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'That’s the address of the USDC token itself, not your wallet.',
    '11111111111111111111111111111111': 'That’s a system address, not a wallet.',
    rrrrrrrrrrrrrrrrrrrrrhoLvTp: 'That’s an empty address, so nobody could ever use what we send to it.',
    rrrrrrrrrrrrrrrrrrrrBZbvji: 'That’s an empty address, so nobody could ever use what we send to it.',
  }),
);
