// Works out how the homepage coins glide along the logo's ribbons, and writes it into public/css/site.css.
// Only needed after changing the numbers below: node scripts/hero-glide.js

import fs from 'node:fs';
import { HERO_RADII } from '../server/views/art.js';

// Same order as the coins: [ribbon, resting place from 0 to 1 along it]
const REST = [['front', 0.6], ['back', 0.36], ['front', 0.9], ['back', 0.14], ['back', 0.87], ['front', 0.14], ['back', 0.61]];
const BOX = { x: -60, y: -20, width: 524, height: 684 };
const SECONDS = 3;
const STEPS = 60;

/** Point on a ribbon. A ribbon is two half circles, one large and one small. Equal steps in t are equal distances. */
function onRibbon(name, t) {
  const [first, second] = name === 'front' ? [70, 170] : [170, 70];
  const split = first / (first + second);
  const top = t < split;
  const angle = Math.PI * (top ? t / split : (t - split) / (1 - split));
  const radius = top ? first : second;
  return top ? [202 - radius * Math.sin(angle), 202 - radius * Math.cos(angle)] : [202 + radius * Math.sin(angle), 442 - radius * Math.cos(angle)];
}

// One curve for the whole trip: eases away gently, then slows to a stop, with no pauses between.
const ease = (u) => { const v = 1 - (1 - u) ** 2; return v * v * (3 - 2 * v); };
const tidy = (n) => String(Math.round(n * 100) / 100);
const percent = (n) => (Math.abs(n) < 0.005 ? '0' : `${tidy(n)}%`);

const rules = [];
const frames = [];
// Coins going furthest leave first, so none has to pass another.
const queue = REST.map(([, t], i) => [t, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
REST.forEach(([name, rest], i) => {
  const [x, y] = onRibbon(name, rest);
  const size = HERO_RADII[i] * 2.7;
  rules.push(`.hc--${i + 1} { left: ${percent((x - size / 2 - BOX.x) / BOX.width * 100)}; top: ${percent((y - size / 2 - BOX.y) / BOX.height * 100)}; width: ${percent(size / BOX.width * 100)}; animation-name: glide-${i + 1}; animation-delay: ${queue.indexOf(i) * 110}ms; }`);
  const steps = [];
  for (let step = 0; step < STEPS; step++) {
    const [px, py] = onRibbon(name, rest * ease(step / STEPS));
    steps.push(`${tidy(step / STEPS * 100)}%{transform:translate3d(${percent((px - x) / size * 100)},${percent((py - y) / size * 100)},0)${step === 0 ? ';opacity:0' : step === 9 ? ';opacity:1' : ''}}`);
  }
  frames.push(`@keyframes glide-${i + 1}{${steps.join('')}to{transform:none}}`);
});

const css = `/* glide: made by scripts/hero-glide.js */
.hc { position: absolute; height: auto; aspect-ratio: 1; overflow: visible; animation: ${SECONDS}s linear both; will-change: transform, opacity; }
${rules.join('\n')}
@media (prefers-reduced-motion: reduce) { .hc { animation: none; } }
${frames.join('\n')}
/* end glide */`;
const file = new URL('../public/css/site.css', import.meta.url);
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\/\* glide:[\s\S]*?\/\* end glide \*\//, () => css));
