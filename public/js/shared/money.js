// Money formatting used by both the server and the browser.
// Every stored amount is in US cents. Other currencies are display estimates only.

export const BASE_CURRENCY = 'USD';

export const CURRENCIES = {
  USD: { prefix: 'US$', symbol: '$', name: 'US dollar' },
  NZD: { prefix: 'NZ$', symbol: '$', name: 'New Zealand dollar' },
  AUD: { prefix: 'A$', symbol: '$', name: 'Australian dollar' },
  GBP: { prefix: '£', symbol: '£', name: 'British pound' },
  EUR: { prefix: '€', symbol: '€', name: 'Euro' },
  CAD: { prefix: 'CA$', symbol: '$', name: 'Canadian dollar' },
};

export const isCurrency = (code) => Object.hasOwn(CURRENCIES, code);

function group(value, decimals) {
  return value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** 10000 -> "US$100.00". Whole dollars can drop the cents with { trim: true }. */
export function formatCents(cents, { trim = false } = {}) {
  const decimals = trim && cents % 100 === 0 ? 0 : 2;
  return 'US$' + group(cents / 100, decimals);
}

/** A market price: more decimals for small prices, none for very large ones. */
export function formatPrice(value, currency = BASE_CURRENCY) {
  const { prefix } = CURRENCIES[currency];
  if (!Number.isFinite(value)) return '–';
  if (value >= 10000) return prefix + group(value, 0);
  if (value >= 1) return prefix + group(value, 2);
  if (value >= 0.01) return prefix + group(value, 4);
  if (value === 0) return prefix + '0';
  const decimals = Math.min(12, 3 - Math.floor(Math.log10(value)));
  return prefix + value.toFixed(decimals);
}

/** An amount of money (not a price): always two decimals. */
export function formatAmount(value, currency = BASE_CURRENCY) {
  return Number.isFinite(value) ? CURRENCIES[currency].prefix + group(value, 2) : '–';
}

/**
 * Text for a US dollar figure in the chosen display currency.
 * Anything that isn't US dollars is marked with ≈ because it is an estimate.
 */
export function displayMoney(usd, kind, currency, rates) {
  const format = kind === 'amount' ? formatAmount : formatPrice;
  if (currency === BASE_CURRENCY) return format(usd, BASE_CURRENCY);
  const rate = rates?.[currency];
  if (!rate) return format(usd, BASE_CURRENCY);
  return '≈ ' + format(usd * rate, currency);
}

/** "0.00206267" -> "0.00206267", "1234.5" -> "1,234.5" */
export function formatQuantity(quantity) {
  const [whole, fraction] = String(quantity).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fraction ? `${grouped}.${fraction}` : grouped;
}

export function formatChange(percent) {
  if (!Number.isFinite(percent)) return null;
  const rounded = Math.round(percent * 100) / 100;
  if (rounded === 0) return { text: '0.00%', direction: 'flat' };
  return {
    text: `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(2)}%`,
    direction: rounded > 0 ? 'up' : 'down',
  };
}
