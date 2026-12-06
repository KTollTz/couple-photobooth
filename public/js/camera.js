// Camera, live preview and turning pictures into neutral grey frames.
import { FW, FH } from './config.js';
import { tintImageData } from './look.js';

export async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    const err = new Error('insecure');
    err.insecure = true;
    throw err;
  }
  return navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
    audio: false,
  });
}

/** Real torch: only some Android back cameras have one. Front cameras almost never do. */
export const canTorch = (stream) => Boolean(stream?.getVideoTracks()[0]?.getCapabilities?.().torch);
export async function setTorch(stream, on) {
  try {
    await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] });
    return true;
  } catch {
    return false;
  }
}

/** A video element that is in the DOM (iOS needs that) but invisible. */
export function createVideo(stream) {
  const v = document.createElement('video');
  v.muted = true;
  v.autoplay = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.setAttribute('aria-hidden', 'true');
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
  v.srcObject = stream;
  document.body.append(v);
  v.play().catch(() => {});
  return v;
}

export async function waitForVideo(video) {
  for (let i = 0; i < 60 && !(video.videoWidth > 0 && video.readyState >= 2); i++) await new Promise((r) => setTimeout(r, 100));
}

// Cover-crop a source to the 4:5 frame, optionally mirrored.
function drawCover(ctx, src, sw0, sh0, w, h, mirror) {
  const ratio = w / h;
  let sw, sh;
  if (sw0 / sh0 > ratio) { sh = sh0; sw = sh0 * ratio; } else { sw = sw0; sh = sw0 / ratio; }
  ctx.save();
  if (mirror) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(src, (sw0 - sw) / 2, (sh0 - sh) / 2, sw, sh, 0, 0, w, h);
  ctx.restore();
}

/** Live preview: camera -> 4:5 -> current look, drawn into `canvas` every frame. Returns a stop function. */
export function startPreview(video, canvas) {
  const W = 320, H = 400;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let raf = 0, stopped = false;
  const loop = () => {
    if (stopped) return;
    if (video.readyState >= 2 && video.videoWidth) {
      drawCover(ctx, video, video.videoWidth, video.videoHeight, W, H, true);
      const img = ctx.getImageData(0, 0, W, H);
      tintImageData(img);
      ctx.putImageData(img, 0, 0);
    }
    raf = requestAnimationFrame(loop);
  };
  loop();
  return () => { stopped = true; cancelAnimationFrame(raf); };
}

// Grey, with the 2%-98% tonal range stretched, so every photo has the same punch before colouring.
function toNeutralGrey(ctx) {
  const img = ctx.getImageData(0, 0, FW, FH);
  const d = img.data;
  const n = FW * FH;
  const g = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const y = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000 | 0;
    g[i] = y;
    hist[y]++;
  }
  let lo = 0, hi = 255, acc = 0;
  while (lo < 255 && acc + hist[lo] < n * 0.02) { acc += hist[lo]; lo++; }
  acc = 0;
  while (hi > 0 && acc + hist[hi] < n * 0.02) { acc += hist[hi]; hi--; }
  if (hi - lo < 40) { lo = Math.max(0, lo - 20); hi = Math.min(255, hi + 20); }
  const scale = 255 / (hi - lo);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    let v = (g[i] - lo) * scale;
    v = v < 0 ? 0 : v > 255 ? 255 : v;
    g[i] = v;
    d[j] = d[j + 1] = d[j + 2] = v;
    d[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { g, jpeg: ctx.canvas.toDataURL('image/jpeg', 0.86) };
}

function freshCtx() {
  const c = document.createElement('canvas');
  c.width = FW;
  c.height = FH;
  return c.getContext('2d', { willReadFrequently: true });
}

/** Take a still from the live video. */
export function grabFrame(video) {
  const ctx = freshCtx();
  drawCover(ctx, video, video.videoWidth, video.videoHeight, FW, FH, true);
  return toNeutralGrey(ctx);
}

const loadImg = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

/** A frame from a photo the person already has. */
export async function frameFromFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const ctx = freshCtx();
    drawCover(ctx, img, img.naturalWidth, img.naturalHeight, FW, FH, false);
    return toNeutralGrey(ctx);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Decode a stored (grey JPEG) frame back into luminance values. */
export async function frameFromDataUrl(src) {
  const img = await loadImg(src);
  const ctx = freshCtx();
  ctx.drawImage(img, 0, 0, FW, FH);
  const d = ctx.getImageData(0, 0, FW, FH).data;
  const g = new Uint8Array(FW * FH);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = d[j];
  return { g };
}
