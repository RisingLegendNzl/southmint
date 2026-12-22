// Answers one question: can we send this coin to this address, and on which network?

import { COINS, NETWORKS, NEVER_SEND_TO } from '../config/coins.js';

export const coinSupport = (coinId) => (Object.hasOwn(COINS, coinId) ? COINS[coinId] : null);

export function networksFor(coinId) {
  const coin = coinSupport(coinId);
  return coin ? coin.networks.map((id) => ({ id, ...NETWORKS[id] })) : [];
}

export function networkLabel(id, coinId) {
  const network = NETWORKS[id];
  if (!network) return id;
  const several = (coinSupport(coinId)?.networks.length ?? 0) > 1;
  return several && network.standard ? `${network.name} (${network.standard})` : network.name;
}

/**
 * Checks an address for a coin.
 *  - With a network chosen, the address must suit that network.
 *  - Without one, we work out which of the coin's networks it belongs to.
 * `matches` lists every network of this coin that the address would suit.
 */
export function checkAddress(coinId, networkId, input) {
  const coin = coinSupport(coinId);
  if (!coin) return { ok: false, reason: 'This coin isn’t available to buy right now.', matches: [] };

  const text = String(input ?? '').trim().replace(/^(ethereum|bitcoin|solana|litecoin|dogecoin|tron|ripple|cardano|zcash|stellar):(?=\S)/i, '').replace(/\?.*$/, '');
  if (!text) return { ok: false, reason: 'Enter the wallet address you want your crypto sent to.', matches: [] };
  if (text.length > 160 || /\s/.test(text)) return { ok: false, reason: 'That doesn’t look like a wallet address. Copy it again from your wallet.', matches: [] };

  const results = new Map(coin.networks.map((id) => [id, NETWORKS[id].validate(text)]));
  const matches = [...results].filter(([, result]) => result.ok).map(([id]) => id);

  const blocked = [...results.values()].find((r) => r.ok && (NEVER_SEND_TO.has(r.address) || NEVER_SEND_TO.has(r.address.toLowerCase())));
  if (blocked) return { ok: false, reason: NEVER_SEND_TO.get(blocked.address) ?? NEVER_SEND_TO.get(blocked.address.toLowerCase()), matches: [] };

  if (networkId) {
    if (!results.has(networkId)) return { ok: false, reason: 'Choose one of the networks shown for this coin.', matches };
    const result = results.get(networkId);
    if (result.ok) return { ...result, network: networkId, matches };
    if (matches.length) {
      return { ok: false, matches, wrongNetwork: true, reason: `That’s a ${NETWORKS[matches[0]].name} address, but ${NETWORKS[networkId].name} is selected.` };
    }
    return { ...result, matches };
  }

  if (matches.length === 1) return { ...results.get(matches[0]), network: matches[0], matches };
  if (matches.length > 1) return { ok: false, needsNetwork: true, matches, reason: 'This address works on more than one network. Choose the one your wallet uses.' };
  if (coin.networks.length === 1) return { ...results.get(coin.networks[0]), matches };

  // Several networks and no match: use the most specific explanation we have.
  const specific = coin.networks.find((id) => {
    const starts = NETWORKS[id].starts;
    return starts && starts.split(/, | or /).some((s) => text.toLowerCase().startsWith(s.toLowerCase()));
  });
  if (specific) return { ...results.get(specific), matches };
  const names = coin.networks.map((id) => NETWORKS[id].name);
  return { ok: false, matches, reason: `That isn’t a ${names.slice(0, -1).join(', ')} or ${names.at(-1)} address. Copy it again from your wallet.` };
}

export function checkTag(coinId, value) {
  const text = String(value ?? '').trim();
  if (!text) return { ok: true, tag: null };
  const rule = coinSupport(coinId)?.tag;
  if (!rule) return { ok: true, tag: null };
  const reason = rule.check(text);
  return reason ? { ok: false, reason } : { ok: true, tag: text };
}
