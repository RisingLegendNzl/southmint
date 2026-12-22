// Buyer details that crypto sellers in some countries must collect by law, whatever the order size.
// New Zealand has required this since 1 April 2026 under the Crypto-Asset Reporting Framework (CARF).
// The form only appears when BUYER_DETAILS=collect. Everything entered is encrypted before it's stored.

export const COUNTRIES = {
  NZ: 'New Zealand', AU: 'Australia', CA: 'Canada', GB: 'United Kingdom', US: 'United States', AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria',
  HR: 'Croatia', CY: 'Cyprus', CZ: 'Czechia', DK: 'Denmark', EE: 'Estonia', FI: 'Finland', FR: 'France', DE: 'Germany', GR: 'Greece',
  HK: 'Hong Kong', HU: 'Hungary', IS: 'Iceland', IN: 'India', ID: 'Indonesia', IE: 'Ireland', IT: 'Italy', JP: 'Japan', LV: 'Latvia',
  LI: 'Liechtenstein', LT: 'Lithuania', LU: 'Luxembourg', MY: 'Malaysia', MT: 'Malta', NL: 'Netherlands', NO: 'Norway', PH: 'Philippines',
  PL: 'Poland', PT: 'Portugal', RO: 'Romania', SG: 'Singapore', SK: 'Slovakia', SI: 'Slovenia', ZA: 'South Africa', KR: 'South Korea',
  ES: 'Spain', SE: 'Sweden', CH: 'Switzerland', TW: 'Taiwan', TH: 'Thailand', AE: 'United Arab Emirates',
};

const clean = (value, max) => String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max + 1);

function birthDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  if (!match) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? date : null;
}

/** Returns { ok, details } or { ok: false, errors: { field: message } }. */
export function readBuyerDetails(input, now = Date.now()) {
  const errors = {};
  const get = (name, label, max, min = 1) => {
    const value = clean(input?.[name], max);
    if (value.length < min) errors[name] = `Enter your ${label}.`;
    else if (value.length > max) errors[name] = `Your ${label} is too long.`;
    return value;
  };
  const details = {
    firstName: get('firstName', 'first name', 80),
    lastName: get('lastName', 'last name', 80),
    birthDate: String(input?.birthDate ?? ''),
    street: get('street', 'home address', 140, 4),
    city: get('city', 'town or city', 80, 2),
    postcode: clean(input?.postcode, 16),
    country: String(input?.country ?? ''),
    taxCountry: String(input?.taxCountry ?? ''),
    taxNumber: clean(input?.taxNumber, 40),
    noTaxNumber: input?.noTaxNumber === true,
  };

  const born = birthDate(details.birthDate);
  if (!born) errors.birthDate = 'Enter your date of birth.';
  else {
    const today = new Date(now);
    const eighteen = Date.UTC(born.getUTCFullYear() + 18, born.getUTCMonth(), born.getUTCDate());
    if (eighteen > today.getTime()) errors.birthDate = 'You need to be 18 or older to buy.';
    else if (born.getUTCFullYear() < today.getUTCFullYear() - 120) errors.birthDate = 'Check the year you were born.';
  }
  if (!Object.hasOwn(COUNTRIES, details.country)) errors.country = 'Choose the country you live in.';
  if (!Object.hasOwn(COUNTRIES, details.taxCountry)) errors.taxCountry = 'Choose the country where you pay tax.';
  if (details.noTaxNumber) details.taxNumber = '';
  else if (!/^[0-9A-Za-z][0-9A-Za-z .\-/]{3,39}$/.test(details.taxNumber)) errors.taxNumber = 'Enter your tax number, or tick the box if you don’t have one.';
  if (input?.certified !== true) errors.certified = 'Tick the box to confirm your details are correct.';

  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, details: { ...details, certifiedAt: new Date(now).toISOString() } };
}
