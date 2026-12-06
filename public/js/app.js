import { FRAMES, COUNTDOWN, POLL_MS, THEMES, THEME_IDS, DEFAULT_THEME } from './config.js';
import { look, setTheme, makeSky, makeGrain } from './look.js';
import { t, colorName } from './i18n.js';
import { createStrip } from './strip.js';
import { createEditor, swatchRow, syncSwatches } from './editor.js';
import { stickerSvg } from './stickers.js';
import {
  openCamera, createVideo, waitForVideo, startPreview, grabFrame, frameFromFile, frameFromDataUrl, canTorch, setTorch,
} from './camera.js';

/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */
const $ = (sel) => document.querySelector(sel);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};
const boothUrl = (id) => `${location.origin}${location.pathname}?b=${id}`;
const params = new URLSearchParams(location.search);

const store = {
  mine: () => { try { return JSON.parse(localStorage.getItem('half.mine') || '[]'); } catch { return []; } },
  addMine(id) {
    localStorage.setItem('half.mine', JSON.stringify([...new Set([...this.mine(), id])].slice(-20)));
    localStorage.setItem('half.last', id);
  },
  last: () => localStorage.getItem('half.last'),
  setLast: (id) => localStorage.setItem('half.last', id),
};

async function call(path, opts) {
  const res = await fetch(path, { cache: 'no-store', ...opts });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data?.error || res.statusText);
    err.status = res.status;
    throw err;
  }
  return data;
}
const post = (path, body) =>
  call(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const api = {
  get: (id) => call(`/api/booth?id=${encodeURIComponent(id)}`),
  status: (id) => call(`/api/booth?id=${encodeURIComponent(id)}&status=1`),
  create: (frames, theme) => post('/api/booth', { frames, theme }),
  complete: (id, frames) => post(`/api/booth?id=${encodeURIComponent(id)}`, { frames }),
};

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = el('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/* ------------------------------------------------------------------ *
 *  Theme: colours of the page, the strip and the photos
 * ------------------------------------------------------------------ */
const grainUrl = `url(${makeGrain().toDataURL('image/png')})`;
document.documentElement.style.setProperty('--grain', grainUrl);

function applyTheme(id, { persist = true } = {}) {
  if (!THEMES[id]) id = DEFAULT_THEME;
  setTheme(id);
  const th = look.theme;
  const root = document.documentElement.style;
  root.setProperty('--shadow', th.stops[0]);
  root.setProperty('--mid', th.stops[1]);
  root.setProperty('--high', th.stops[2]);
  root.setProperty('--sky', `url(${makeSky(th).toDataURL('image/jpeg', 0.85)})`);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', th.sky[0]);
  if (persist) localStorage.setItem('half.theme', id);
  strip.repaint();
  syncSwatches(id);
  editor?.sync();
}

/* ------------------------------------------------------------------ *
 *  UI chrome: headline, status, actions
 * ------------------------------------------------------------------ */
const stage = $('#stage');
const ui = {
  head(h, p = '') {
    $('#h').innerHTML = h; // static, trusted strings only
    $('#p').textContent = p;
    $('#extra').replaceChildren();
    this.status('');
    const box = $('.head');
    box.classList.remove('enter');
    void box.offsetWidth; // restart the entrance
    box.classList.add('enter');
  },
  extra(...nodes) { $('#extra').replaceChildren(...nodes); },
  status(text, { error = false, pulse = false, note = false } = {}) {
    const box = $('#status');
    box.className = 'status' + (error ? ' error' : '') + (note ? ' note' : '');
    box.replaceChildren();
    if (pulse) box.append(el('span', 'dot'));
    if (text) box.append(document.createTextNode(text));
  },
  actions(list) {
    const box = $('#actions');
    box.replaceChildren();
    for (const a of list) {
      const node = el(a.href ? 'a' : 'button', 'btn' + (a.ghost ? ' ghost' : ''), a.label);
      if (a.href) node.href = a.href;
      else {
        node.type = 'button';
        node.addEventListener('click', () => a.onClick(node));
      }
      box.append(node);
    }
    document.body.classList.toggle('has-actions', list.length > 0);
  },
  view(name) {
    stage.dataset.view = name;
    document.body.dataset.view = name;
  },
};

/* ------------------------------------------------------------------ *
 *  Strip + editor
 * ------------------------------------------------------------------ */
const strip = createStrip($('#strip'));
const editor = createEditor({
  strip,
  onTheme: (id, opts) => applyTheme(id, { persist: false, ...opts }),
});
$('#panel').append(editor.panel);

/* ------------------------------------------------------------------ *
 *  Camera session
 * ------------------------------------------------------------------ */
let stream = null, video = null, stopPreview = null;

/* Flash: the phone's torch if it has one, otherwise a warm-white glow around the screen. */
const screenLight = el('div', 'screenlight');
screenLight.setAttribute('aria-hidden', 'true');
document.body.append(screenLight);
let flashOn = localStorage.getItem('half.flash') === '1';
let torchOn = false;
function flashButton() {
  const b = el('button', 'flashbtn');
  b.type = 'button';
  const sync = () => {
    b.setAttribute('aria-pressed', String(flashOn));
    b.textContent = t(flashOn ? 'flashOn' : 'flashOff');
  };
  b.addEventListener('click', () => {
    flashOn = !flashOn;
    localStorage.setItem('half.flash', flashOn ? '1' : '0');
    sync();
  });
  sync();
  return b;
}
async function lightOn() {
  if (!flashOn) return;
  if (stream && canTorch(stream) && (await setTorch(stream, true))) { torchOn = true; return; }
  screenLight.classList.add('on');
}
function lightOff() {
  screenLight.classList.remove('on');
  if (torchOn) { torchOn = false; if (stream) setTorch(stream, false); }
}

function stopCamera() {
  lightOff();
  stopPreview?.();
  stopPreview = null;
  strip.detachLive();
  video?.remove();
  video = null;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}

/* ------------------------------------------------------------------ *
 *  Flow
 * ------------------------------------------------------------------ */
const state = { side: null, id: null, aFrames: null, createdAt: null, pendingSide: null };
let pollTimer = null;
const stopPoll = () => { clearTimeout(pollTimer); pollTimer = null; };
const leave = () => { stopPoll(); stopCamera(); editor.close(); ui.view(''); };
const asFrames = (list) => list.map((f) => ({ g: f.g }));

/* ---- choosing photos from the device ---- */
const fileInput = el('input');
fileInput.type = 'file';
fileInput.accept = 'image/*';
fileInput.multiple = true;
fileInput.hidden = true;
document.body.append(fileInput);
fileInput.addEventListener('change', async () => {
  const side = state.pendingSide;
  const files = [...fileInput.files];
  fileInput.value = '';
  if (!side || !files.length) return;
  if (files.length !== FRAMES) {
    ui.status(t('pickFour', { n: FRAMES }), { error: true });
    return;
  }
  ui.status(t('reading'), { pulse: true });
  try {
    const captured = await Promise.all(files.map(frameFromFile));
    stopCamera();
    state.side = side;
    strip.clear(side);
    strip.set(side, asFrames(captured));
    review(side, captured);
  } catch {
    ui.status(t('saveFail'), { error: true });
  }
});
function pickPhotos(side) {
  state.pendingSide = side;
  fileInput.click();
}

/* ---- home ---- */
function homeTitle() {
  $('#h').innerHTML = t('homeH', { color: colorName(look.theme.id) });
}
function showHome() {
  leave();
  ui.view('home');
  strip.clearAll();
  ui.head('', t('homeP'));
  homeTitle();
  ui.extra(el('p', 'caption', t('colorLabel')), swatchRow(look.theme.id, (id) => { applyTheme(id); homeTitle(); }));
  const acts = [
    { label: t('take'), onClick: () => startShoot('a') },
    { label: t('upload'), ghost: true, onClick: () => pickPhotos('a') },
  ];
  ui.actions(acts);
  const last = store.last();
  if (last) {
    const a = el('a', 'textlink', '→ ' + t('last'));
    a.href = `?b=${last}`;
    $('#extra').append(a);
  }
  ui.status(t('privacy'), { note: true });
}

/* ---- shooting ---- */
async function startShoot(side) {
  state.side = side;
  stopPoll();
  strip.clear(side);
  ui.view('shoot');
  ui.head(t('shootH'), t('shootP'));
  ui.actions([]);
  ui.status(t('camAsk'));
  try {
    stream = stream || (await openCamera());
  } catch (err) {
    ui.status(err.insecure ? t('camInsecure') : t('camBlocked'), { error: true });
    ui.actions([
      { label: t('tryAgain'), onClick: () => startShoot(side) },
      { label: t('upload'), ghost: true, onClick: () => pickPhotos(side) },
    ]);
    return;
  }
  video = video || createVideo(stream);
  const canvas = strip.attachLive(side);
  stopPreview?.();
  stopPreview = startPreview(video, canvas);
  ready(side);
}

function ready(side) {
  strip.activate(0);
  ui.status('');
  if (side === 'a') {
    ui.extra(el('p', 'caption', t('colorLabel')), swatchRow(look.theme.id, (id) => applyTheme(id)), flashButton());
  } else {
    ui.extra(flashButton());
  }
  ui.actions([{ label: t('go'), onClick: () => runShots(side) }]);
}

async function runShots(side) {
  ui.actions([]);
  ui.extra();
  const captured = [];
  await waitForVideo(video);
  await lightOn(); // stays on for all four shots so the exposure settles once
  for (let i = 0; i < FRAMES; i++) {
    strip.activate(i);
    strip.cells[i].el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    ui.status(t('shot', { n: i + 1, m: FRAMES }));
    for (let n = COUNTDOWN; n >= 1; n--) {
      strip.count(i, n);
      await sleep(1000);
    }
    strip.count(i, null);
    const shot = grabFrame(video);
    captured.push(shot);
    strip.flash(i);
    strip.setOne(side, i, { g: shot.g });
    await sleep(700);
  }
  strip.activate(-1);
  lightOff();
  review(side, captured);
}

function review(side, captured) {
  ui.view('shoot');
  ui.head(t('reviewH'), t('reviewP'));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  ui.actions([
    { label: t('retake'), ghost: true, onClick: () => startShoot(side) },
    { label: t('keep'), onClick: () => upload(side, captured) },
  ]);
}

/* ---- uploading ---- */
async function upload(side, captured) {
  stopCamera();
  ui.actions([]);
  ui.status(t('saving'), { pulse: true });
  const jpegs = captured.map((f) => f.jpeg);
  try {
    if (side === 'a') {
      const { id } = await api.create(jpegs, look.theme.id);
      store.addMine(id);
      history.replaceState(null, '', `?b=${id}`);
      showShare(id, asFrames(captured), new Date().toISOString());
    } else {
      try {
        await api.complete(state.id, jpegs);
      } catch (err) {
        if (err.status === 409) return openBooth(state.id); // someone finished it first
        throw err;
      }
      store.setLast(state.id);
      showResult({ id: state.id, a: state.aFrames, b: asFrames(captured), createdAt: state.createdAt });
    }
  } catch {
    ui.status(t('saveFail'), { error: true });
    ui.actions([{ label: t('retry'), onClick: () => upload(side, captured) }]);
  }
}

/* ---- person 1 waits ---- */
function showShare(id, aFrames, createdAt) {
  leave();
  ui.view('share');
  strip.clearAll();
  strip.set('a', aFrames);
  strip.setDate(createdAt);
  window.scrollTo({ top: 0 });
  ui.head(t('shareH'), t('shareP'));

  const url = boothUrl(id);
  const box = el('div', 'linkbox');
  const input = el('input');
  input.readOnly = true;
  input.value = url;
  input.setAttribute('aria-label', t('linkLabel'));
  input.addEventListener('focus', () => input.select());
  box.append(input);
  ui.extra(box);
  ui.status(t('waiting'), { pulse: true });

  const acts = [{
    label: t('copy'),
    onClick: async (btn) => {
      if (await copyText(url)) {
        btn.textContent = t('copied');
        setTimeout(() => { btn.textContent = t('copy'); }, 1800);
      }
    },
  }];
  if (navigator.share) {
    acts.push({
      label: t('share'),
      ghost: true,
      onClick: () => navigator.share({ title: t('brand'), text: t('shareText', { url: '' }).trim(), url }).catch(() => {}),
    });
  }
  ui.actions(acts);

  const tick = async () => {
    try {
      if ((await api.status(id)).status === 'complete') return showResult(await decode(await api.get(id)));
    } catch { /* try again next time */ }
    pollTimer = setTimeout(tick, POLL_MS);
  };
  pollTimer = setTimeout(tick, POLL_MS);
}

/* ---- person 2 arrives ---- */
function showJoin(data) {
  leave();
  ui.view('join');
  state.id = data.id;
  state.aFrames = data.a;
  state.createdAt = data.createdAt;
  applyTheme(data.theme, { persist: false });
  strip.clearAll();
  strip.set('a', data.a);
  strip.setDate(data.createdAt);
  ui.head(t('joinH'), t('joinP'));
  ui.actions([
    { label: t('joinTake'), onClick: () => startShoot('b') },
    { label: t('joinUpload'), ghost: true, onClick: () => pickPhotos('b') },
  ]);
}

/* ---- both halves in ---- */
function showResult(data) {
  leave();
  ui.view('result');
  if (data.theme) applyTheme(data.theme, { persist: false });
  strip.clearAll();
  strip.set('a', data.a);
  strip.set('b', data.b);
  strip.setDate(data.createdAt);
  strip.setDone(true);
  window.scrollTo({ top: 0 });
  ui.head(t('doneH'), t('doneP'));
  const again = el('a', 'textlink', '→ ' + t('another'));
  again.href = './';
  ui.extra(again);
  editor.open({ id: data.id, createdAt: data.createdAt });
  ui.actions([
    { label: t('save'), onClick: (btn) => saveImage(btn) },
    {
      label: t('copy'),
      ghost: true,
      onClick: async (btn) => {
        if (await copyText(boothUrl(data.id))) {
          btn.textContent = t('copied');
          setTimeout(() => { btn.textContent = t('copy'); }, 1800);
        }
      },
    },
  ]);
}

async function saveImage(btn) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('exporting');
  try {
    const blob = await editor.exportBlob();
    const file = new File([blob], 'half-and-half.png', { type: 'image/png' });
    // On phones the share sheet has "Save to Photos"; on desktop just download.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'half-and-half.png';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

function showNotFound() {
  leave();
  ui.view('home');
  strip.clearAll();
  ui.head(t('nfH'), t('nfP'));
  ui.actions([{ label: t('home'), href: './' }]);
}

/** Server data (JPEG strings) -> frames the strip can paint. */
async function decode(data) {
  const [a, b] = await Promise.all([
    Promise.all(data.a.map(frameFromDataUrl)),
    data.b ? Promise.all(data.b.map(frameFromDataUrl)) : null,
  ]);
  return { ...data, a, b };
}

async function openBooth(id) {
  leave();
  ui.view('home');
  state.id = id;
  ui.head(t('loading'));
  ui.actions([]);
  let data;
  try {
    data = await decode(await api.get(id));
  } catch (err) {
    if (err.status === 404 || err.status === 400) return showNotFound();
    ui.status(t('loadFail'), { error: true });
    ui.actions([{ label: t('retry'), onClick: () => openBooth(id) }]);
    return;
  }
  if (data.status === 'complete') return showResult(data);
  if (store.mine().includes(id)) {
    applyTheme(data.theme, { persist: false });
    return showShare(id, data.a, data.createdAt);
  }
  showJoin(data);
}

/* ------------------------------------------------------------------ *
 *  Decorative flowers behind the page
 * ------------------------------------------------------------------ */
const flora = $('.flora');
for (const [cls, key] of [['f1', 'sakura'], ['f2', 'gypsophila'], ['f3', 'clover'], ['f4', 'daisy'], ['f5', 'sparkle']]) {
  const node = el('div', `flora-item ${cls}`);
  node.innerHTML = stickerSvg(key);
  flora.append(node);
}

/* ------------------------------------------------------------------ *
 *  Boot
 * ------------------------------------------------------------------ */
applyTheme(localStorage.getItem('half.theme') || DEFAULT_THEME, { persist: false });
const id = params.get('b');
if (id) openBooth(id);
else showHome();
