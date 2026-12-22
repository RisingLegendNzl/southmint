// Illustrations, drawn as SVG on the server. Real coin logos are placed into them from the live list.

import { html, raw } from '../html.js';
import { RIBBONS } from './brand.js';

const round = (n) => Math.round(n * 10) / 10;

/** The picture used when a coin's own logo can't be loaded: its ticker on a coloured disc. */
export function fallbackLogo(symbol, colour = '#5c2bd0') {
  const text = symbol.slice(0, 5);
  const size = { 1: 110, 2: 100, 3: 82, 4: 66, 5: 54 }[text.length];
  return String(html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 250 250"><circle cx="125" cy="125" r="125" fill="${colour}"/><path d="M125 0a125 125 0 0 1 125 125H0A125 125 0 0 1 125 0z" fill="#fff" fill-opacity=".1"/><text x="125" y="${125 + size * 0.355}" font-family="'DM Sans',Inter,'Helvetica Neue',Arial,sans-serif" font-weight="700" font-size="${size}" letter-spacing="-2" fill="#fff" text-anchor="middle">${text}</text></svg>`);
}

/** One coin in an SVG scene: shadow, ring, milled edge, logo, soft highlight. /logo always answers with a picture. */
function coinParts(c, r) {
  const face = round(r * 0.83);
  return html`<ellipse cx="${round(r * 0.1)}" cy="${round(r * 0.2)}" rx="${round(r * 1.12)}" ry="${round(r * 1.1)}" fill="url(#shade)"/>
      <circle r="${r}" fill="url(#rim)"/>
      <circle r="${round(r * 0.955)}" fill="none" stroke="#6a45b8" stroke-opacity=".38" stroke-width="${round(r * 0.07)}" stroke-dasharray="1.1 1.9"/>
      <circle r="${round(r * 0.88)}" fill="#fff"/>
      <image href="/logo/${c.id}" x="${-face}" y="${-face}" width="${face * 2}" height="${face * 2}" clip-path="url(#disc)" preserveAspectRatio="xMidYMid slice"/>
      <circle r="${face}" fill="url(#sheen)"/>`;
}
const svgCoin = (c, r, attributes = '') => html`<g ${raw(attributes)}>${coinParts(c, r)}</g>`;

export const sharedDefs = raw(`<svg class="defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
  <clipPath id="disc" clipPathUnits="objectBoundingBox"><circle cx=".5" cy=".5" r=".5"/></clipPath>
  <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff"/><stop offset=".32" stop-color="#d9c9ff"/><stop offset=".5" stop-color="#f7f2ff"/><stop offset=".72" stop-color="#b79bf0"/><stop offset="1" stop-color="#efe6ff"/></linearGradient>
  <radialGradient id="shade"><stop offset=".55" stop-color="#14053f" stop-opacity=".5"/><stop offset="1" stop-color="#14053f" stop-opacity="0"/></radialGradient>
  <linearGradient id="sheen" x1=".15" y1="0" x2=".7" y2="1"><stop stop-color="#fff" stop-opacity=".34"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs></svg>`);

// How big each hero coin is. Where they rest and how they glide there is in site.css, made by scripts/hero-glide.js.
export const HERO_RADII = [68, 56, 46, 40, 36, 34, 34];

/** The hero: the logo as a track that today's largest coins glide along. Each coin is its own picture, so phones move it smoothly. */
export function heroTrack(coins) {
  const ribbon = (d) => html`<path d="${d}" transform="scale(10)"/>`;
  return html`<div class="track" aria-hidden="true">
    <svg class="track__ribbons" viewBox="-60 -20 524 684" fill="none" stroke-width="6.4">
      <g class="track__back">${ribbon(RIBBONS.back)}</g>
      <g class="track__front">${ribbon(RIBBONS.front)}</g>
    </svg>
    ${HERO_RADII.slice(0, coins.length).map((r, i) => html`<svg class="hc hc--${i + 1}" viewBox="${[-r * 1.35, -r * 1.35, r * 2.7, r * 2.7].map(round).join(' ')}">${coinParts(coins[i], r)}</svg>`)}
  </div>`;
}

/** Step 1: a row of coins with one picked out. */
export function artChoose(coins) {
  const [main, ...others] = coins;
  const spots = [[118, 38], [294, 38], [44, 31], [368, 31]];
  return html`<svg class="art" viewBox="0 0 412 220" aria-hidden="true">
    ${others.slice(0, 4).map((c, i) => svgCoin(c, spots[i][1], `transform="translate(${spots[i][0]} 110)"`)).reverse()}
    <circle cx="206" cy="110" r="78" fill="#fbf9ff" stroke="#5c2bd0" stroke-width="3"/>
    ${main ? svgCoin(main, 60, 'transform="translate(206 108)"') : ''}
    <g transform="translate(262 164)"><circle r="18" fill="#5c2bd0" stroke="#fbf9ff" stroke-width="3"/><path d="M-7 .5l5 5 9.5-10" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></g>
  </svg>`;
}

/** Step 2: the two things we ask for. */
export const artDetails = () => html`<svg class="art" viewBox="0 0 412 220" aria-hidden="true">
    <g font-size="15"><text x="56" y="46" fill="#5a4b78">You pay</text><text x="56" y="136" fill="#5a4b78">Send it to</text></g>
    <rect x="50" y="56" width="312" height="52" rx="14" fill="#fff" stroke="#5c2bd0" stroke-width="2.5"/>
    <text x="68" y="90" font-size="24" font-weight="600" fill="#1e0c42">US$100</text><path d="M155 70v24" stroke="#5c2bd0" stroke-width="2.5"/>
    <rect x="50" y="146" width="312" height="52" rx="14" fill="#fff" stroke="#dccffb" stroke-width="2"/>
    <text x="68" y="178" font-size="17" fill="#1e0c42">bc1qar0srrr7x…zzwf5mdq</text>
    <g transform="translate(334 172)"><circle r="14" fill="#0a7a57"/><path d="M-6 .5l4 4 8-8.5" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></g>
  </svg>`;

/** Step 3: a receipt with Southmint's stamp. */
export const artReceipt = () => html`<svg class="art" viewBox="0 0 412 220" aria-hidden="true">
    <path d="M104 26h204v176l-14.6-11-14.6 11-14.6-11-14.6 11-14.6-11-14.6 11-14.6-11-14.6 11-14.6-11-14.6 11-14.6-11-14.6 11-14.6-11L104 202z" fill="#fff" stroke="#dccffb" stroke-width="2"/>
    <g fill="#1e0c42"><text x="126" y="62" font-size="18" font-weight="600">Order confirmed</text></g>
    <g fill="#dccffb"><rect x="126" y="82" width="74" height="9" rx="4.5"/><rect x="126" y="106" width="96" height="9" rx="4.5"/><rect x="126" y="130" width="60" height="9" rx="4.5"/></g>
    <g fill="#a77bff"><rect x="236" y="82" width="50" height="9" rx="4.5"/></g>
    <g transform="translate(296 146)"><circle r="44" fill="url(#rim)"/><circle r="42" fill="none" stroke="#6a45b8" stroke-opacity=".38" stroke-width="3" stroke-dasharray="1.1 1.9"/><circle r="38" fill="#5c2bd0"/>
      <g transform="scale(.82) translate(-20.2 -32.2)" fill="none" stroke-width="6.8"><path stroke="#c9b1ff" d="${RIBBONS.back}"/><path stroke="#fff" d="${RIBBONS.front}"/></g></g>
  </svg>`;
