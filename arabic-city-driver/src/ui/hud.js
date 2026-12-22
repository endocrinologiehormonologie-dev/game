// Sahra City Driver — HUD & minimap rendering helpers (DOM/canvas 2D).

import { t } from '../core/i18n.js';
import { formatTime } from '../core/math.js';
import { signalAt } from '../sim/signals.js';

export function setText(id, text) {
  const el = document.getElementById(id);
  if (el && el.textContent !== text) el.textContent = text;
}

export function applyStaticText(lang) {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const val = t(lang, key);
    if (el.tagName === 'BUTTON' || el.tagName === 'SPAN' || el.tagName === 'H1' || el.tagName === 'H2' || el.tagName === 'P') el.textContent = val;
    else el.textContent = val;
  });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.setAttribute('placeholder', t(lang, el.getAttribute('data-i18n-ph'))); });
  // button labels with dynamic state are set by the caller
}

export function show(id, visible) {
  const el = document.getElementById(id);
  if (el) el.style.display = visible ? 'flex' : 'none';
}

export function showEl(id, visible) {
  const el = document.getElementById(id);
  if (el) el.style.display = visible ? 'block' : 'none';
}

/** Floating message banner with optional colour. */
export class Banner {
  constructor(id) { this.el = document.getElementById(id); this.timer = null; }
  flash(text, ms = 1900, cls = '') {
    if (!this.el) return;
    this.el.textContent = text;
    this.el.className = 'banner show ' + cls;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.el.className = 'banner'; }, ms);
  }
}

/** Minimap: north-up, pre-rendered base + live blips. */
export class Minimap {
  constructor(canvas, layout) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.size = canvas.width;
    this.base = document.createElement('canvas');
    this.base.width = this.size; this.base.height = this.size;
    this._renderBase();
  }
  _o(v) { // world coordinate → map pixel
    const L = this.layout;
    const pad = 20;
    const S = this.size / (L.HALF * 2 + pad * 2);
    return (v + L.HALF + pad) * S;
  }
  _scale() {
    const L = this.layout;
    return this.size / (L.HALF * 2 + 40);
  }
  _renderBase() {
    const L = this.layout, c = this.base.getContext('2d'), S = this._scale();
    const o = (v) => this._o(v);
    c.fillStyle = '#c9b089'; c.fillRect(0, 0, this.size, this.size);
    // city wall outline
    c.strokeStyle = '#8a7554'; c.lineWidth = 2.5;
    c.strokeRect(o(-L.HALF), o(-L.HALF), L.HALF * 2 * S, L.HALF * 2 * S);
    // roads
    c.fillStyle = '#6b625a';
    for (let i = 0; i <= L.GRID; i++) {
      const p = o(L.streetC(i));
      c.fillRect(o(-L.HALF), p - L.ROAD / 2 * S, L.HALF * 2 * S, L.ROAD * S);
      c.fillRect(p - L.ROAD / 2 * S, o(-L.HALF), L.ROAD * S, L.HALF * 2 * S);
    }
    // blocks
    c.fillStyle = '#a5916d';
    for (let bx = 0; bx < L.GRID; bx++) for (let bz = 0; bz < L.GRID; bz++) {
      c.fillRect(o(L.blockA(bx)), o(L.blockA(bz)), L.BLOCK * S, L.BLOCK * S);
    }
    // parks
    c.fillStyle = '#7d9a62';
    for (const p of L.parkBlocks) c.fillRect(o(L.blockA(p.bx) + 4), o(L.blockA(p.bz) + 4), (L.BLOCK - 8) * S, (L.BLOCK - 8) * S);
    // mosque
    c.fillStyle = '#d9a93a';
    const mc = L.blockA(4) + 8;
    c.fillRect(o(mc), o(mc), 48 * S, 48 * S);
    c.fillStyle = '#b98a25';
    c.beginPath(); c.arc(o(mc + 24), o(mc + 24), 12 * S, 0, Math.PI * 2); c.fill();
    // gates
    c.fillStyle = '#4b3b22';
    for (const g of L.gates) c.fillRect(o(g.x) - 2.5, o(g.z) - 2.5, 5, 5);
  }
  draw(state) {
    const ctx = this.ctx;
    ctx.drawImage(this.base, 0, 0);
    const o = (v) => this._o(v);
    const s = this._scale();
    // checkpoints (time trial)
    if (state.mode === 'trial' && state.checkpoints) {
      for (let i = 0; i < state.checkpoints.length; i++) {
        const cp = state.checkpoints[i];
        const active = i === state.cpIndex;
        const done = i < state.cpIndex;
        ctx.fillStyle = active ? '#ffd25a' : done ? '#7ac47a' : '#efe9dc';
        ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.2;
        if (active) {
          const r = 3.6 + Math.sin(performance.now() / 200) * 0.8;
          ctx.beginPath(); ctx.arc(o(cp.x), o(cp.z), r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        } else {
          ctx.beginPath(); ctx.arc(o(cp.x), o(cp.z), 2.4, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
    // lanterns
    if (state.lanterns) {
      for (const s2 of state.lanterns) {
        if (s2.collected) continue;
        ctx.fillStyle = '#ffcf4d';
        ctx.beginPath(); ctx.arc(o(s2.x), o(s2.z), 2.1, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.8; ctx.stroke();
      }
    }
    // pedestrians: tiny warm dots along the sidewalks
    if (state.peds) {
      ctx.fillStyle = '#f6dcb0';
      for (const pd of state.peds) {
        ctx.beginPath();
        ctx.arc(o(pd.x), o(pd.z), 1.05, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // traffic signals: tiny coloured dots at every junction (live state)
    if (state.signals && state.layout) {
      const L2 = state.layout, N = L2.GRID + 1;
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        const st = signalAt(i, j, state.signals.t);
        const x = o(L2.streetC(i)), y = o(L2.streetC(j));
        ctx.fillStyle = st.ns === 'green' ? '#59d46a' : st.ns === 'yellow' ? '#ffc03a' : '#e8503a';
        ctx.beginPath(); ctx.arc(x, y, 2.1, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = st.ew === 'green' ? '#59d46a' : st.ew === 'yellow' ? '#ffc03a' : '#e8503a';
        ctx.beginPath(); ctx.arc(x + 3.1, y + 3.1, 2.1, 0, Math.PI * 2); ctx.fill();
      }
    }
    // police units: blue/red flashing blips
    if (state.police) {
      const flash = Math.floor(performance.now() / 240) % 2 === 0;
      for (const u of state.police) {
        ctx.fillStyle = u.mode === 'chase' ? (flash ? '#ff4a3a' : '#3a7bff') : '#7fa6e8';
        ctx.beginPath();
        ctx.arc(o(u.x), o(u.z), u.mode === 'chase' ? 3.6 : 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = 0.8; ctx.stroke();
      }
    }
    // traffic
    ctx.fillStyle = '#ecf0f5';
    for (const tr of state.traffic || []) {
      ctx.save();
      ctx.translate(o(tr.x), o(tr.z));
      ctx.rotate(-tr.h);
      ctx.fillRect(-1.5, -2.4, 3, 4.8);
      ctx.restore();
    }
    // player arrow (car heading compass bearing: rotate clockwise from north)
    ctx.save();
    ctx.translate(o(state.car.x), o(state.car.z));
    ctx.rotate(state.car.h);
    ctx.fillStyle = '#e0452e';
    ctx.strokeStyle = '#3a0d07'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -6.2); ctx.lineTo(4.1, 4.6); ctx.lineTo(0, 2.3); ctx.lineTo(-4.1, 4.6); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // north marker
    ctx.fillStyle = '#2c2418';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('N', this.size - 10, 12);
    void s;
  }
}

export function fmt(t0) { return formatTime(t0); }
