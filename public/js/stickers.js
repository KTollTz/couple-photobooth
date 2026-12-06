// Sticker library: single-colour silhouettes drawn as SVG (viewBox 0 0 100 100),
// generated from small helpers. `currentColor` is replaced when drawing onto a canvas.

const E = (cx, cy, rx, ry, rot = 0, ox = cx, oy = cy) =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" transform="rotate(${rot} ${ox} ${oy})"/>`;
const C = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const P = (d, extra = '') => `<path d="${d}" ${extra}/>`;
const rot = (a, inner) => `<g transform="rotate(${a} 50 50)">${inner}</g>`;
const radial = (n, make, start = 0) => Array.from({ length: n }, (_, i) => rot(start + (360 / n) * i, make())).join('');
const stroke = (d, w = 3) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;

const bezier = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  return [
    u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
    u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
  ];
};

function sprig() {
  const p0 = [24, 94], p1 = [34, 62], p2 = [54, 44], p3 = [74, 8];
  let out = stroke(`M${p0} C${p1} ${p2} ${p3}`, 2.6);
  for (let i = 1; i <= 6; i++) {
    const t = i / 7;
    const [x, y] = bezier(p0, p1, p2, p3, t);
    const [x2, y2] = bezier(p0, p1, p2, p3, Math.min(1, t + 0.03));
    const ang = (Math.atan2(y2 - y, x2 - x) * 180) / Math.PI;
    const side = i % 2 ? 1 : -1;
    const len = 13 - i * 0.9;
    const a = ang + side * 52;
    const cx = x + Math.cos((a * Math.PI) / 180) * len;
    const cy = y + Math.sin((a * Math.PI) / 180) * len;
    out += E(cx.toFixed(1), cy.toFixed(1), len, 4.6 - i * 0.2, a.toFixed(1));
  }
  const [tx, ty] = bezier(p0, p1, p2, p3, 1);
  return out + E(tx - 3, ty + 6, 9, 3.6, 70);
}

function gypsophila() {
  let out = '';
  const branch = (x, y, ang, len, depth) => {
    const a = (ang * Math.PI) / 180;
    const nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
    out += stroke(`M${x.toFixed(1)} ${y.toFixed(1)} L${nx.toFixed(1)} ${ny.toFixed(1)}`, 1.5);
    if (depth === 0) {
      out += C(nx.toFixed(1), ny.toFixed(1), 3.4);
      out += C((nx + 4).toFixed(1), (ny + 3).toFixed(1), 2.6) + C((nx - 4).toFixed(1), (ny + 3).toFixed(1), 2.4);
      return;
    }
    branch(nx, ny, ang - 30, len * 0.72, depth - 1);
    branch(nx, ny, ang + 28, len * 0.7, depth - 1);
    if (depth > 1) branch(nx, ny, ang - 2, len * 0.6, depth - 1);
  };
  branch(50, 98, -90, 26, 3);
  return out;
}

function star5() {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 19 : 46, a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(50 + Math.cos(a) * r).toFixed(1)},${(50 + Math.sin(a) * r).toFixed(1)}`);
  }
  return `<polygon points="${pts.join(' ')}" stroke="currentColor" stroke-width="4" stroke-linejoin="round"/>`;
}

function swirl() {
  let d = 'M50 50';
  for (let i = 1; i <= 60; i++) {
    const a = i * 0.34, r = 1.1 + i * 0.62;
    d += ` L${(50 + Math.cos(a) * r).toFixed(1)} ${(50 + Math.sin(a) * r).toFixed(1)}`;
  }
  return stroke(d, 3.2);
}

function pearls() {
  let out = '';
  for (let i = 0; i < 9; i++) {
    const t = i / 8, a = Math.PI * (1.08 + 0.84 * t);
    out += C((50 + Math.cos(a) * 42).toFixed(1), (78 + Math.sin(a) * 52).toFixed(1), 5.2);
  }
  return out;
}

export const STICKERS = {
  daisy: () => radial(10, () => E(50, 22, 6.2, 18)) + C(50, 50, 10),
  sakura: () => radial(5, () => P('M50 50 C38 41 30 24 40 13 C44 9 48 12 50 18 C52 12 56 9 60 13 C70 24 62 41 50 50Z')) + C(50, 50, 5),
  bloom: () => radial(5, () => C(50, 27, 15.5)) + C(50, 50, 8),
  tulip: () => P('M29 18 C29 44 39 58 50 58 C61 58 71 44 71 18 C63 28 58 22 50 10 C42 22 37 28 29 18Z') +
    `<rect x="48" y="55" width="4.4" height="40" rx="2"/>` + P('M50 86 C36 84 29 72 27 62 C40 64 48 73 50 86Z'),
  clover: () => radial(4, () => P('M50 50 C40 41 29 28 37 18 C43 11 50 16 50 23 C50 16 57 11 63 18 C71 28 60 41 50 50Z')) +
    stroke('M50 52 C52 70 58 82 70 92', 3.4),
  sprig,
  gypsophila,
  heart: () => P('M50 90 C12 63 4 38 21 21 C33 9 48 17 50 30 C52 17 67 9 79 21 C96 38 88 63 50 90Z'),
  star: star5,
  sparkle: () => P('M50 3 C54 30 70 46 97 50 C70 54 54 70 50 97 C46 70 30 54 3 50 C30 46 46 30 50 3Z'),
  bow: () => P('M50 50 C36 28 11 20 9 40 C8 58 31 63 50 50 C69 63 92 58 91 40 C89 20 64 28 50 50Z') +
    P('M46 56 L33 92 L46 83 L50 94 L54 83 L67 92 L54 56Z') + `<rect x="43" y="42" width="14" height="16" rx="5"/>`,
  butterfly: () => E(30, 34, 22, 15, -28, 50, 50) + E(70, 34, 22, 15, 28, 50, 50) + E(34, 68, 15, 11, 28, 50, 50) +
    E(66, 68, 15, 11, -28, 50, 50) + `<rect x="47" y="26" width="6" height="50" rx="3"/>` +
    stroke('M49 28 C46 16 40 10 34 8 M51 28 C54 16 60 10 66 8', 2),
  moon: () => P('M69.97 17.98 A40 40 0 1 0 69.97 82.02 A33 33 0 1 1 69.97 17.98Z'),
  swirl,
  pearls,
};
export const STICKER_KEYS = Object.keys(STICKERS);

export function stickerMarkup(key) { return STICKERS[key] ? STICKERS[key]() : ''; }

/** Full SVG string. Pass a hex colour for canvas use, or leave it to inherit CSS `color`. */
export function stickerSvg(key, color = 'currentColor', size = null) {
  const wh = size ? ` width="${size}" height="${size}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"${wh} fill="${color}">${stickerMarkup(key).replaceAll('currentColor', color)}</svg>`;
}
