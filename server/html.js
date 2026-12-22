// html`...` escapes every value it is given, so customer input can't become markup.
// Nested html`...` pieces and arrays of them are inserted as they are.

class Safe {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const render = (value) => {
  if (value === null || value === undefined || value === false || value === true) return '';
  if (value instanceof Safe) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  return escapeHtml(value);
};

export const html = (strings, ...values) => new Safe(strings.reduce((out, part, i) => out + render(values[i - 1]) + part));
export const raw = (text) => new Safe(text);

/** Data for the page's scripts. Safe inside a <script type="application/json"> block. */
export const jsonBlock = (id, data) =>
  raw(`<script type="application/json" id="${id}">${JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '')}</script>`);
