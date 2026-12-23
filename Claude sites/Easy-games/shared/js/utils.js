'use strict';

/* Small helpers shared across modules. */

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

function randInt(n) { return Math.floor(Math.random() * n); }

function pick(arr) { return arr[randInt(arr.length)]; }

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

function tileOf(px) { return Math.floor(px / CFG.TILE); }

function centerOf(t) { return (t + 0.5) * CFG.TILE; }

/** Move `v` toward `target` by at most `step`. */
function approach(v, target, step) {
  if (v < target) return Math.min(v + step, target);
  if (v > target) return Math.max(v - step, target);
  return v;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fmtTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + String(r).padStart(2, '0');
}

const DIRS = [
  { dx: 0, dy: -1, name: 'up' },
  { dx: 1, dy: 0, name: 'right' },
  { dx: 0, dy: 1, name: 'down' },
  { dx: -1, dy: 0, name: 'left' }
];

/* On a phone a card fills the screen, but from under the top bar, so Games,
   Sound and How to play stay in reach while a card is up (base.css reads
   --bar-bottom). Measured here because every game loads this file. */
function underBar() {
  const bar = document.querySelector('.topbar');
  if (bar) document.documentElement.style.setProperty('--bar-bottom', Math.max(0, Math.round(bar.getBoundingClientRect().bottom + 8)) + 'px');
}
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('load', underBar);
  window.addEventListener('resize', underBar);
}
