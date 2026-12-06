// The photo strip: four frames, each split into two halves (left = person 1, right = person 2).
import { FRAMES, FW, FH } from './config.js';
import { paintGray, halve } from './look.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
};

export const fmtDate = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
};

export function createStrip(root) {
  const strip = {
    root,
    cells: [],
    data: { a: null, b: null },   // per side: array of { g: Uint8Array } or null
    liveSide: null,
    liveCanvas: null,
    deco: null,
    dateEl: null,

    build() {
      root.replaceChildren();
      this.cells = [];
      for (let i = 0; i < FRAMES; i++) {
        const cell = el('div', 'cell');
        const halves = {};
        for (const side of ['a', 'b']) {
          const half = el('div', 'half');
          const photo = el('canvas', 'photo');
          photo.width = FW;
          photo.height = FH;
          half.append(photo);
          cell.append(half);
          halves[side] = { el: half, photo };
        }
        cell.append(el('span', 'idx', `${i + 1}/${FRAMES}`));
        const count = el('div', 'count');
        count.setAttribute('aria-hidden', 'true');
        cell.append(count);
        root.append(cell);
        this.cells.push({ el: cell, count, ...halves });
      }
      const foot = el('div', 'foot');
      foot.append(el('span', 'mark', 'Half & Half'));
      this.dateEl = el('small');
      foot.append(this.dateEl);
      root.append(foot);
      this.deco = el('div', 'deco');
      root.append(this.deco);
      this.setDate();
    },

    setDate(iso) { this.dateEl.textContent = fmtDate(iso); },
    setDone(done) { root.classList.toggle('done', done); },

    paint(side, i, fast = false) {
      const f = this.data[side]?.[i];
      if (!f) return;
      const canvas = this.cells[i][side].photo;
      if (fast) {
        f.g2 ||= halve(f.g, FW, FH);
        paintGray(canvas, f.g2, FW >> 1, FH >> 1);
      } else {
        paintGray(canvas, f.g, FW, FH);
      }
    },
    /** Put (or remove, with null) one person's four frames on the strip. */
    set(side, frames) {
      this.data[side] = frames;
      for (let i = 0; i < FRAMES; i++) {
        const has = Boolean(frames?.[i]);
        this.cells[i][side].el.classList.toggle('has', has);
        if (has) this.paint(side, i);
      }
    },
    /** Put a single frame on the strip while shooting. */
    setOne(side, i, frame) {
      this.data[side] ||= [];
      this.data[side][i] = frame;
      this.cells[i][side].el.classList.add('has');
      this.paint(side, i);
    },
    clear(side) { this.set(side, null); },
    clearAll() { this.clear('a'); this.clear('b'); this.setDone(false); this.setDate(); },
    /** Re-colour every frame (after a theme / exposure / paper change). */
    repaint(fast = false) {
      for (const side of ['a', 'b']) for (let i = 0; i < FRAMES; i++) this.paint(side, i, fast);
    },

    /* ---- live camera ---- */
    attachLive(side) {
      this.detachLive();
      this.liveSide = side;
      this.liveCanvas = el('canvas', 'live');
      return this.liveCanvas;
    },
    detachLive() {
      if (!this.liveSide) return;
      for (const c of this.cells) c[this.liveSide].el.classList.remove('live');
      this.liveCanvas?.remove();
      this.liveCanvas = null;
      this.liveSide = null;
    },
    activate(i) {
      if (!this.liveSide) return;
      this.cells.forEach((c, k) => c[this.liveSide].el.classList.toggle('live', k === i));
      if (i >= 0) this.cells[i][this.liveSide].el.append(this.liveCanvas);
    },
    count(i, n) {
      const box = this.cells[i].count;
      box.replaceChildren();
      if (n != null) box.append(el('span', '', String(n)));
    },
    flash(i) {
      const h = this.cells[i][this.liveSide].el;
      h.classList.remove('flash');
      void h.offsetWidth; // restart the animation
      h.classList.add('flash');
      h.addEventListener('animationend', () => h.classList.remove('flash'), { once: true });
    },
  };
  strip.build();
  return strip;
}
