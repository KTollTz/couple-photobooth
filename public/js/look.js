// "Look" = theme colours + exposure + paper grain. Everything that turns grey photos into
// coloured ones lives here, so the live preview, the strip and the exported image all agree.
import { THEMES, DEFAULT_THEME } from './config.js';

export const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

export const look = { theme: THEMES[DEFAULT_THEME], exposure: 0, paper: 35 };
let lut = null;

export function buildLut() {
  const [s, m, h] = look.theme.stops.map(hex);
  const e = look.exposure / 100;
  const k = look.theme.contrast;
  const r = new Uint8ClampedArray(256), g = new Uint8ClampedArray(256), b = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let t = v / 255;
    t = t * (1 + e * 0.9) + e * 0.14;          // exposure
    t = (t - 0.5) * k + 0.5;                   // contrast
    t = Math.min(1, Math.max(0, t));
    const lower = t < 0.5;
    const c0 = lower ? s : m, c1 = lower ? m : h;
    const u = lower ? t / 0.5 : (t - 0.5) / 0.5;
    r[v] = c0[0] + (c1[0] - c0[0]) * u;
    g[v] = c0[1] + (c1[1] - c0[1]) * u;
    b[v] = c0[2] + (c1[2] - c0[2]) * u;
  }
  lut = { r, g, b };
}
buildLut();

export function setTheme(id) { look.theme = THEMES[id] || THEMES[DEFAULT_THEME]; buildLut(); }
export function setExposure(v) { look.exposure = v; buildLut(); }
export function setPaper(v) { look.paper = v; }

// Fixed, repeatable grain (so dragging a slider does not make the picture shimmer).
const noiseCache = new Map();
function noise(n) {
  let a = noiseCache.get(n);
  if (!a) {
    a = new Uint8Array(n);
    let s = 0x2545f491;
    const next = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) & 255; };
    for (let i = 0; i < n; i++) a[i] = (next() + next()) >> 1;
    noiseCache.set(n, a);
  }
  return a;
}

/** Paint a grey photo (Uint8Array of w*h luminance values) into a canvas using the current look. */
export function paintGray(canvas, gray, w, h) {
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const { r, g, b } = lut;
  const amp = Math.round(look.paper * 0.42);
  const nz = amp ? noise(w * h) : null;
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    let v = gray[i];
    if (nz) { v += ((nz[i] - 128) * amp) >> 7; v = v < 0 ? 0 : v > 255 ? 255 : v; }
    d[j] = r[v]; d[j + 1] = g[v]; d[j + 2] = b[v]; d[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** In place: colour camera pixels -> grey -> current look (used for the live preview). */
export function tintImageData(img) {
  const d = img.data;
  const { r, g, b } = lut;
  for (let j = 0; j < d.length; j += 4) {
    const v = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000 | 0;
    d[j] = r[v]; d[j + 1] = g[v]; d[j + 2] = b[v];
  }
}

/** Half-resolution copy of a grey photo, used while a slider is being dragged. */
export function halve(gray, w, h) {
  const w2 = w >> 1, h2 = h >> 1;
  const out = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) out[y * w2 + x] = gray[(y * 2) * w + x * 2];
  return out;
}

/* ---------------- cloudy sky (the cyanotype paper) ---------------- */
function hash(ix, iy) {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function valueNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function makeSky(theme, w = 256, h = 384) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const [c0, c1] = theme.sky.map(hex);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let t = 0, amp = 0.55, f = 3.2 / w, norm = 0;
      for (let o = 0; o < 4; o++) { t += amp * valueNoise(x * f + 11 * o, y * f + 5 * o); norm += amp; amp *= 0.5; f *= 2; }
      t /= norm;
      t = Math.min(1, Math.max(0, (t - 0.32) / 0.42));
      t = t * t * (3 - 2 * t);
      const j = (y * w + x) * 4;
      img.data[j] = c0[0] + (c1[0] - c0[0]) * t;
      img.data[j + 1] = c0[1] + (c1[1] - c0[1]) * t;
      img.data[j + 2] = c0[2] + (c1[2] - c0[2]) * t;
      img.data[j + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Tile of grey noise: used as paper grain on the page, the cards and the exported strip. */
export function makeGrain(size = 160) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const n = noise(size * size + 7);
  for (let i = 0; i < size * size; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = n[i];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
