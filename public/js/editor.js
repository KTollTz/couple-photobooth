// Decorating a finished strip: stickers, text, look (colour / exposure / paper), size, export.
// Everything here is local to the viewer: both people can decorate and save their own copy.
import { FRAMES, FW, FH, PAD_F, GAP_F, FOOT_F, THEMES, THEME_IDS } from './config.js';
import { look, setExposure, setPaper as setPaperValue, makeSky, makeGrain, paintGray } from './look.js';
import { STICKER_KEYS, stickerSvg } from './stickers.js';
import { t, colorName } from './i18n.js';
import { fmtDate } from './strip.js';

const FONTS = {
  script:     { css: '"Pinyon Script", "Charmonman", cursive', weight: 400, size: 0.1 },
  serif:      { css: '"Cormorant Garamond", "Noto Serif Thai", serif', weight: 500, italic: true, size: 0.085 },
  scriptBold: { css: '"Yesteryear", "Pinyon Script", cursive', weight: 400, size: 0.075 },
  bold:       { css: '"Jost", "Noto Sans Thai", sans-serif', weight: 600, upper: true, track: 0.12, size: 0.05 },
};
const FONT_LABEL = { script: 'fontScript', serif: 'fontSerif', scriptBold: 'fontScriptBold', bold: 'fontBold' };
const SIZES = {
  strip: { label: 'sizeStrip', note: null },
  square: { label: 'sizeSquare', note: '1080²' },
  story: { label: 'sizeStory', note: '1080×1920' },
};

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// The strip's grain overlay reads the paper amount from CSS.
const setPaper = (v) => {
  setPaperValue(v);
  document.documentElement.style.setProperty('--paper', String(v / 100));
};

const ICON = {
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  rotl: '<path d="M4 9a8 8 0 1 1-1 5"/><path d="M4 4v5h5"/>',
  rotr: '<path d="M20 9a8 8 0 1 0 1 5"/><path d="M20 4v5h-5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
};
const icon = (name) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

const swatchRows = new Set();
/** Mark the chosen colour on every swatch row that is on the page. */
export function syncSwatches(id) {
  for (const row of swatchRows) {
    if (row.isConnected) row.update(id);
    else swatchRows.delete(row);
  }
}

/** Row of colour swatches. Used on the home screen and in the editor's Look tab. */
export function swatchRow(current, onPick) {
  const row = el('div', 'swatches');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('colorLabel'));
  const buttons = {};
  for (const id of THEME_IDS) {
    const [s, m, h] = THEMES[id].stops;
    const b = el('button', 'swatch');
    b.type = 'button';
    b.dataset.id = id;
    b.setAttribute('aria-label', colorName(id));
    b.innerHTML = `<span class="chip" style="background:linear-gradient(135deg,${s} 0%,${m} 55%,${h} 100%)"></span><i>${colorName(id)}</i>`;
    b.addEventListener('click', () => onPick(id));
    row.append(b);
    buttons[id] = b;
  }
  row.update = (id) => {
    for (const [k, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(k === id));
  };
  row.update(current);
  swatchRows.add(row);
  return row;
}

export function createEditor({ strip, onTheme }) {
  const state = {
    id: null,
    items: [],
    sel: null,
    history: [],
    size: 'strip',
    textFont: 'script',
    createdAt: null,
  };
  let seq = 0;
  let drag = null;
  let paintRaf = 0;

  /* ---------------- persistence ---------------- */
  const key = () => `half.deco.${state.id}`;
  const save = () => {
    if (!state.id) return;
    try {
      localStorage.setItem(key(), JSON.stringify({
        items: state.items, size: state.size, exposure: look.exposure, paper: look.paper, theme: look.theme.id,
      }));
    } catch { /* storage full or blocked: decorations just won't persist */ }
  };
  const load = () => {
    try { return JSON.parse(localStorage.getItem(key()) || 'null'); } catch { return null; }
  };

  /* ---------------- items on the strip ---------------- */
  const find = (id) => state.items.find((i) => i.id === id);
  const snapshot = () => JSON.stringify(state.items);
  const pushHistory = () => { state.history.push(snapshot()); if (state.history.length > 60) state.history.shift(); };

  function itemNode(it) {
    const n = el('div', `item ${it.kind}`);
    n.dataset.id = it.id;
    n.tabIndex = 0;
    n.setAttribute('role', 'button');
    n.setAttribute('aria-label', it.kind === 'text' ? it.text : t('sticker'));
    if (it.kind === 'sticker') {
      n.style.width = `${it.s * 100}%`;
      n.innerHTML = stickerSvg(it.key);
    } else {
      const f = FONTS[it.font];
      n.textContent = it.text;
      n.style.fontFamily = f.css;
      n.style.fontWeight = f.weight;
      n.style.fontStyle = f.italic ? 'italic' : 'normal';
      n.style.fontSize = `calc(var(--sw) * ${it.s})`;
      if (f.upper) { n.style.textTransform = 'uppercase'; n.style.letterSpacing = `${f.track}em`; }
    }
    place(n, it);
    return n;
  }
  function place(n, it) {
    n.style.left = `${it.x * 100}%`;
    n.style.top = `${it.y * 100}%`;
    n.style.transform = `translate(-50%, -50%) rotate(${it.r}deg)`;
  }
  function renderItems() {
    strip.deco.replaceChildren(...state.items.map(itemNode));
    syncSelection();
    syncPanel();
  }
  function syncSelection() {
    for (const n of strip.deco.children) n.classList.toggle('sel', n.dataset.id === state.sel);
  }
  function select(id) {
    state.sel = id;
    syncSelection();
    syncPanel();
  }
  const nodeOf = (id) => strip.deco.querySelector(`[data-id="${id}"]`);

  function addSticker(k) {
    pushHistory();
    const it = { id: `i${++seq}`, kind: 'sticker', key: k, x: 0.5 + (Math.random() - 0.5) * 0.3, y: 0.28 + Math.random() * 0.4, s: 0.2, r: Math.round((Math.random() - 0.5) * 30) };
    state.items.push(it);
    state.sel = it.id;
    renderItems();
    save();
    strip.root.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function addText(text) {
    const value = text.trim();
    if (!value) return false;
    pushHistory();
    const f = FONTS[state.textFont];
    const it = { id: `i${++seq}`, kind: 'text', text: value.slice(0, 40), font: state.textFont, x: 0.5, y: 0.885, s: f.size, r: 0 }; // clear of the footer mark
    state.items.push(it);
    state.sel = it.id;
    renderItems();
    save();
    return true;
  }
  function mutateSelected(fn) {
    const it = find(state.sel);
    if (!it) return;
    pushHistory();
    fn(it);
    const old = nodeOf(it.id);
    const fresh = itemNode(it);
    old.replaceWith(fresh);
    syncSelection();
    save();
  }
  function removeSelected() {
    if (!state.sel) return;
    pushHistory();
    state.items = state.items.filter((i) => i.id !== state.sel);
    state.sel = null;
    renderItems();
    save();
  }
  function undo() {
    const prev = state.history.pop();
    if (prev == null) return;
    state.items = JSON.parse(prev);
    if (!find(state.sel)) state.sel = null;
    renderItems();
    save();
  }
  function reset() {
    if (!state.items.length) return;
    pushHistory();
    state.items = [];
    state.sel = null;
    renderItems();
    save();
  }

  /* drag */
  strip.deco.addEventListener('pointerdown', (e) => {
    const node = e.target.closest('.item');
    if (!node) return;
    e.preventDefault();
    const it = find(node.dataset.id);
    select(it.id);
    pushHistory();
    drag = { id: it.id, sx: e.clientX, sy: e.clientY, ox: it.x, oy: it.y, rect: strip.root.getBoundingClientRect(), moved: false };
    node.setPointerCapture(e.pointerId);
  });
  strip.deco.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const it = find(drag.id);
    const dx = (e.clientX - drag.sx) / drag.rect.width, dy = (e.clientY - drag.sy) / drag.rect.height;
    if (Math.abs(dx) + Math.abs(dy) > 0.004) drag.moved = true;
    it.x = clamp(drag.ox + dx, 0.02, 0.98);
    it.y = clamp(drag.oy + dy, 0.02, 0.98);
    place(nodeOf(it.id), it);
  });
  const endDrag = () => {
    if (!drag) return;
    if (!drag.moved) state.history.pop(); // a plain tap changes nothing
    drag = null;
    save();
  };
  strip.deco.addEventListener('pointerup', endDrag);
  strip.deco.addEventListener('pointercancel', endDrag);
  strip.deco.addEventListener('keydown', (e) => {
    const node = e.target.closest('.item');
    if (!node) return;
    const it = find(node.dataset.id);
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      e.preventDefault();
      it.x = clamp(it.x + moves[e.key][0], 0.02, 0.98);
      it.y = clamp(it.y + moves[e.key][1], 0.02, 0.98);
      place(node, it);
      save();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      select(it.id);
      removeSelected();
    }
  });
  strip.root.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.item') && state.sel) select(null);
  });

  /* ---------------- painting while sliders move ---------------- */
  function schedulePaint(fast) {
    cancelAnimationFrame(paintRaf);
    paintRaf = requestAnimationFrame(() => strip.repaint(fast));
  }

  /* ---------------- panel ---------------- */
  const panel = el('div', 'panel card');
  panel.hidden = true;
  panel.dataset.tab = 'stickers';

  const tabs = el('div', 'tabs');
  tabs.setAttribute('role', 'tablist');
  const tabKeys = [['stickers', 'tabStickers'], ['text', 'tabText'], ['look', 'tabLook'], ['size', 'tabSize']];
  const tabButtons = {};
  for (const [id, label] of tabKeys) {
    const b = el('button', 'tab', t(label));
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.addEventListener('click', () => { panel.dataset.tab = id; syncPanel(); });
    tabs.append(b);
    tabButtons[id] = b;
  }

  // selected-item tools
  const seltools = el('div', 'seltools');
  seltools.hidden = true;
  const tool = (name, label, fn) => {
    const b = el('button', 'tool');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = icon(name);
    b.addEventListener('click', fn);
    return b;
  };
  seltools.append(
    el('span', 'lbl', t('selected')),
    tool('minus', t('smaller'), () => mutateSelected((it) => { it.s = clamp(it.s * 0.88, 0.03, 0.9); })),
    tool('plus', t('bigger'), () => mutateSelected((it) => { it.s = clamp(it.s * 1.14, 0.03, 0.9); })),
    tool('rotl', t('rotateL'), () => mutateSelected((it) => { it.r = (it.r - 15) % 360; })),
    tool('rotr', t('rotateR'), () => mutateSelected((it) => { it.r = (it.r + 15) % 360; })),
    tool('trash', t('remove'), removeSelected),
  );

  // stickers
  const secStickers = el('section');
  secStickers.dataset.sec = 'stickers';
  secStickers.append(el('h3', '', t('tabStickers')));
  const grid = el('div', 'sgrid');
  for (const k of STICKER_KEYS) {
    const b = el('button', 'sbtn');
    b.type = 'button';
    b.setAttribute('aria-label', `${t('sticker')}: ${k}`);
    b.innerHTML = stickerSvg(k);
    b.addEventListener('click', () => addSticker(k));
    grid.append(b);
  }
  const hint = el('p', 'hint', t('emptyDeco'));
  const undoRow = el('div', 'row2');
  const undoBtn = el('button', 'sbtn-text', t('undo'));
  undoBtn.type = 'button';
  undoBtn.addEventListener('click', undo);
  const resetBtn = el('button', 'sbtn-text', t('reset'));
  resetBtn.type = 'button';
  resetBtn.addEventListener('click', reset);
  undoRow.append(undoBtn, resetBtn);
  secStickers.append(grid, hint, undoRow);

  // text
  const secText = el('section');
  secText.dataset.sec = 'text';
  secText.append(el('h3', '', t('tabText')));
  const textRow = el('div', 'row2 input-row');
  const input = el('input');
  input.type = 'text';
  input.maxLength = 40;
  input.placeholder = t('textPlaceholder');
  input.setAttribute('aria-label', t('tabText'));
  const addBtn = el('button', 'sbtn-text solid', t('add'));
  addBtn.type = 'button';
  const doAdd = () => { if (addText(input.value)) input.value = ''; };
  addBtn.addEventListener('click', doAdd);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } });
  textRow.append(input, addBtn);
  const chips = el('div', 'chips');
  const chipButtons = {};
  for (const f of Object.keys(FONTS)) {
    const b = el('button', 'chip-btn', t(FONT_LABEL[f]));
    b.type = 'button';
    b.style.fontFamily = FONTS[f].css;
    b.style.fontStyle = FONTS[f].italic ? 'italic' : 'normal';
    b.addEventListener('click', () => {
      state.textFont = f;
      const it = find(state.sel);
      if (it?.kind === 'text') mutateSelected((x) => { x.font = f; x.s = FONTS[f].size; });
      syncPanel();
    });
    chips.append(b);
    chipButtons[f] = b;
  }
  secText.append(textRow, chips);

  // look
  const secLook = el('section');
  secLook.dataset.sec = 'look';
  secLook.append(el('h3', '', t('tabLook')));
  const swatches = swatchRow(look.theme.id, (id) => onTheme(id));
  secLook.append(swatches);
  const slider = (label, min, max, get, set) => {
    const wrap = el('label', 'slider');
    const name = el('span', '', label);
    const out = el('output');
    const r = el('input');
    r.type = 'range';
    r.min = min; r.max = max; r.step = 1;
    const sync = () => { r.value = get(); out.textContent = get(); };
    r.addEventListener('input', () => { set(Number(r.value)); out.textContent = r.value; schedulePaint(true); });
    r.addEventListener('change', () => { schedulePaint(false); save(); });
    wrap.append(name, r, out);
    wrap.sync = sync;
    return wrap;
  };
  const sExposure = slider(t('exposure'), -50, 50, () => look.exposure, setExposure);
  const sPaper = slider(t('paper'), 0, 100, () => look.paper, setPaper);
  secLook.append(sExposure, sPaper);

  // size
  const secSize = el('section');
  secSize.dataset.sec = 'size';
  secSize.append(el('h3', '', t('tabSize')));
  const sizeRow = el('div', 'sizes');
  const sizeButtons = {};
  for (const [id, def] of Object.entries(SIZES)) {
    const b = el('button', 'size-btn');
    b.type = 'button';
    b.innerHTML = `<span>${t(def.label)}</span><small>${def.note ?? t('asIs')}</small>`;
    b.addEventListener('click', () => { state.size = id; syncPanel(); save(); });
    sizeRow.append(b);
    sizeButtons[id] = b;
  }
  secSize.append(sizeRow);

  panel.append(tabs, seltools, secStickers, secText, secLook, secSize);

  function syncPanel() {
    const active = panel.dataset.tab;
    for (const [id, b] of Object.entries(tabButtons)) {
      b.setAttribute('aria-selected', String(id === active));
      b.tabIndex = id === active ? 0 : -1;
    }
    const sel = find(state.sel);
    seltools.hidden = !sel;
    hint.hidden = state.items.length > 0;
    undoBtn.disabled = state.history.length === 0;
    resetBtn.disabled = state.items.length === 0;
    for (const [f, b] of Object.entries(chipButtons)) {
      const current = sel?.kind === 'text' ? sel.font : state.textFont;
      b.setAttribute('aria-pressed', String(f === current));
    }
    for (const [id, b] of Object.entries(sizeButtons)) b.setAttribute('aria-pressed', String(id === state.size));
    swatches.update(look.theme.id);
    sExposure.sync();
    sPaper.sync();
  }

  /* ---------------- export ---------------- */
  const stickerCache = new Map();
  function stickerImage(k, color, px) {
    const id = `${k}|${color}|${px}`;
    if (!stickerCache.has(id)) {
      stickerCache.set(id, new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stickerSvg(k, color, px))}`;
      }));
    }
    return stickerCache.get(id);
  }

  async function renderStrip() {
    const sw = (2 * FW) / (1 - 2 * PAD_F);
    const pad = PAD_F * sw, gap = GAP_F * sw, foot = FOOT_F * sw;
    const W = Math.round(sw);
    const H = Math.round(pad + FRAMES * FH + (FRAMES - 1) * gap + foot);
    const c = el('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const [shadow, , high] = look.theme.stops;

    ctx.fillStyle = shadow;
    ctx.fillRect(0, 0, W, H);

    const tmp = el('canvas');
    for (let i = 0; i < FRAMES; i++) {
      const y = pad + i * (FH + gap);
      for (const [side, x] of [['a', pad], ['b', pad + FW]]) {
        const f = strip.data[side]?.[i];
        if (!f) continue;
        paintGray(tmp, f.g, FW, FH);
        ctx.drawImage(tmp, x, y);
      }
    }

    // paper grain over the whole strip
    const grain = ctx.createPattern(makeGrain(), 'repeat');
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.12 + (look.paper / 100) * 0.4;
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // footer
    const used = [...new Set(state.items.filter((i) => i.kind === 'text').map((i) => i.font))];
    await Promise.all([
      document.fonts.load(`${sw * 0.085}px "Pinyon Script"`, 'Half & Half'),
      document.fonts.load(`500 ${sw * 0.026}px "Courier Prime"`, '0123456789.'),
      ...used.map((f) => document.fonts.load(`${FONTS[f].italic ? 'italic ' : ''}${FONTS[f].weight} 40px ${FONTS[f].css}`, state.items.map((i) => i.text || '').join(''))),
    ]).catch(() => {});
    const mid = H - foot / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = high;
    ctx.font = `${sw * 0.085}px "Pinyon Script", cursive`;
    const markW = ctx.measureText('Half & Half').width;
    const dateFont = `700 ${sw * 0.026}px "Courier Prime", monospace`;
    ctx.font = dateFont;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${sw * 0.004}px`;
    const dateText = fmtDate(state.createdAt);
    const dateW = ctx.measureText(dateText).width;
    const spacing = sw * 0.035;
    const total = markW + spacing + dateW;
    const startX = W / 2 - total / 2;
    ctx.textAlign = 'left';
    ctx.globalAlpha = 0.7;
    ctx.fillText(dateText, startX + markW + spacing, mid + sw * 0.012);
    ctx.globalAlpha = 1;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    ctx.font = `${sw * 0.085}px "Pinyon Script", cursive`;
    ctx.fillText('Half & Half', startX, mid);

    // stickers and text
    for (const it of state.items) {
      ctx.save();
      ctx.translate(it.x * W, it.y * H);
      ctx.rotate((it.r * Math.PI) / 180);
      if (it.kind === 'sticker') {
        const px = Math.max(8, Math.round(it.s * W));
        const img = await stickerImage(it.key, high, px);
        ctx.drawImage(img, -px / 2, -px / 2, px, px);
      } else {
        const f = FONTS[it.font];
        const px = it.s * W;
        ctx.fillStyle = high;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${f.italic ? 'italic ' : ''}${f.weight} ${px}px ${f.css}`;
        let text = it.text;
        if (f.upper) { text = text.toUpperCase(); if ('letterSpacing' in ctx) ctx.letterSpacing = `${f.track * px}px`; }
        ctx.fillText(text, 0, 0);
        if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      }
      ctx.restore();
    }
    return c;
  }

  async function renderExport() {
    const stripCanvas = await renderStrip();
    if (state.size === 'strip') return stripCanvas;
    const OW = 1080, OH = state.size === 'square' ? 1080 : 1920;
    const out = el('canvas');
    out.width = OW; out.height = OH;
    const ctx = out.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(makeSky(look.theme, 256, Math.round((256 * OH) / OW)), 0, 0, OW, OH);
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = ctx.createPattern(makeGrain(), 'repeat');
    ctx.fillRect(0, 0, OW, OH);
    ctx.restore();
    const scale = Math.min((OH * 0.9) / stripCanvas.height, (OW * 0.78) / stripCanvas.width);
    const w = stripCanvas.width * scale, h = stripCanvas.height * scale;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 22;
    ctx.drawImage(stripCanvas, (OW - w) / 2, (OH - h) / 2, w, h);
    ctx.restore();
    return out;
  }

  /* ---------------- public API ---------------- */
  return {
    panel,
    open({ id, createdAt }) {
      state.id = id;
      state.createdAt = createdAt;
      state.items = [];
      state.history = [];
      state.sel = null;
      state.size = 'strip';
      const saved = load();
      if (!saved) { setExposure(0); setPaper(35); } // defaults, so one strip's sliders never leak into the next
      if (saved) {
        state.items = Array.isArray(saved.items) ? saved.items : [];
        state.size = SIZES[saved.size] ? saved.size : 'strip';
        if (Number.isFinite(saved.exposure)) setExposure(saved.exposure);
        if (Number.isFinite(saved.paper)) setPaper(saved.paper);
        if (saved.theme && THEMES[saved.theme]) onTheme(saved.theme, { silent: true });
        seq = state.items.reduce((m, i) => Math.max(m, Number(String(i.id).slice(1)) || 0), 0);
      }
      panel.hidden = false;
      strip.root.classList.add('editing');
      renderItems();
    },
    close() {
      panel.hidden = true;
      strip.root.classList.remove('editing');
      strip.deco.replaceChildren();
      state.sel = null;
      state.id = null;
    },
    /** Called after the theme changes elsewhere so the swatches and sliders stay in step. */
    sync: syncPanel,
    async exportBlob() {
      const canvas = await renderExport();
      return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    },
  };
}
