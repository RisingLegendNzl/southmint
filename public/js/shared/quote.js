// The one place where a purchase is worked out. The server uses this to create orders and the
// browser uses the same file for the live estimate, so the two can't drift apart.
// All maths is done in whole numbers (BigInt) to avoid floating-point rounding.

const PRICE_SCALE = 12; // prices are held to 12 decimal places
const TEN = 10n;

/** Reads what a person typed ("$1,250.50") as US cents. Returns null if it isn't a clean amount. */
export function parseAmount(input) {
  const text = String(input ?? '').trim().replace(/^(us)?\$/i, '').replace(/\s/g, '');
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{0,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.replace(/,/g, '').split('.');
  if (whole.length > 9) return null;
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function scaledPrice(priceUsd) {
  const price = Number(priceUsd);
  if (!Number.isFinite(price) || price <= 0) return null;
  const scaled = BigInt(price.toFixed(PRICE_SCALE).replace('.', ''));
  return scaled > 0n ? scaled : null;
}

/** Enough decimals that the last digit is worth about a tenth of a cent or less. */
export function quantityDecimals(priceUsd) {
  return Math.min(8, Math.max(2, Math.ceil(Math.log10(Number(priceUsd))) + 3));
}

/**
 * Fees come out of the amount entered: enter US$100, pay US$100.
 * Returns null when the price is unusable or the fees would swallow the whole amount.
 */
export function computeQuote({ amountCents, priceUsd, feeBps, networkFeeCents }) {
  const price = scaledPrice(priceUsd);
  if (!price || !Number.isSafeInteger(amountCents) || amountCents <= 0) return null;

  const serviceFeeCents = Math.round((amountCents * feeBps) / 10000);
  const netCents = amountCents - serviceFeeCents - networkFeeCents;
  if (netCents <= 0) return null;

  const decimals = quantityDecimals(priceUsd);
  // quantity = (net dollars) / (price per coin), rounded down to `decimals` places
  const units = (BigInt(netCents) * TEN ** BigInt(PRICE_SCALE + decimals)) / (price * 100n);
  if (units <= 0n) return null;

  const digits = units.toString().padStart(decimals + 1, '0');
  const quantity = `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
  return { amountCents, serviceFeeCents, networkFeeCents, netCents, quantity };
}

/** How far apart two quantities are, as a fraction of the first. */
export function quantityDrift(before, after) {
  const a = Number(before);
  const b = Number(after);
  return a > 0 ? Math.abs(b - a) / a : 1;
}
