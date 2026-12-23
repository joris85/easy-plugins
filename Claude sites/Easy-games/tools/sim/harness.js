'use strict';
// Loads a REAL game file against stubs. Usage: const g = load(path, seed); g.frame(dt)
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const FILES = { puck: ROOT + '/games/puck/js/puck.js', pong: ROOT + '/games/pong/js/pong.js', volley: ROOT + '/games/volley/js/volley.js' };
const utils = new Function(fs.readFileSync(ROOT + '/shared/js/utils.js', 'utf8') + ';return {clamp, roundRect};')();
function rng(a) { a = (a * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const cache = {};
const ARGS = ['Shell', 'Input', 'Touch', 'Loop', 'Sfx', 'Scores', 'clamp', 'roundRect', 'window', 'document', 'performance', 'Math'];
function compile(f) { return cache[f] || (cache[f] = new Function(...ARGS, fs.readFileSync(f, 'utf8'))); }
function load(file, seed) {
  const on = { sfx: null, banner: null, sub: null, readouts: null };
  const g = { on, keys: new Set(), t: 0, submits: [], cards: [], readout: null, banners: 0, sfx: {}, captured: [] };
  const M = {}; for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = rng(seed); g.M = M; g.rnd = rng(seed + 777777);
  const noop = () => {}, grad = { addColorStop: noop };
  const ctx = new Proxy({}, { get: (o, k) => k in o ? o[k] : (/^create/.test(String(k)) ? () => grad : noop), set: (o, k, v) => (o[k] = v, true) });
  const wl = {}, el = () => { const l = {}; return { l, addEventListener: (n, f) => (l[n] = l[n] || []).push(f), getBoundingClientRect: () => ({ left: 0, top: 0, width: g.cfg.width, height: g.cfg.height }), setPointerCapture: (id) => g.captured.push(id) }; };
  let open = false;
  const acts = {};
  const Shell = { mount: (c) => { g.cfg = c; return Shell; }, ctx, els: { stageWrap: el(), touchpad: el(), banner: { style: {} } }, foot: noop, askRestart: (mid, f) => f(),
    banner: (t) => { if (on.banner) on.banner(t); }, hide: () => { open = false; }, readouts: (r) => { g.readout = r; if (on.readouts) on.readouts(r); }, status: noop,
    startCard: () => { open = true; }, gameOverCard: (c) => { open = true; g.cards.push(c); }, on: (m) => Object.assign(acts, m), isOpen: () => open };
  const Input = { init: noop, claim: noop, held: (c) => g.keys.has(c) };
  const Touch = { available: false, mount: noop, drag: (e, f) => { g.drag = f; }, dir: { dx: 0, dy: 0 }, held: {}, p2: { dir: { dx: 0, dy: 0 }, held: {} } };
  const Loop = { time: 0, paused: false, start: (u, d) => { g.update = u; g.draw = d; Loop.time = 0; } };
  const Sfx = new Proxy({}, { get: (_, k) => () => { if (on.sfx) on.sfx(k); } });
  const Scores = { submit: (...a) => g.submits.push(a), label: () => '--' };
  const window = { addEventListener: (n, f) => (wl[n] = wl[n] || []).push(f) };
  compile(file)(Shell, Input, Touch, Loop, Sfx, Scores, utils.clamp, utils.roundRect, window, {}, { now: () => g.t * 1000 }, M);
  g.api = window.EasyPuck || window.EasyPong || window.EasyVolley;
  g.acts = acts; g.Loop = Loop; g.Touch = Touch; g.wrap = Shell.els.stageWrap;
  g.key = (code) => (wl.keydown || []).forEach((f) => f({ code }));
  g.pointer = (type, x, y, id = 1, target = {}) => (g.wrap.l[type] || []).forEach((f) => f({ clientX: x, clientY: y, pointerId: id, target }));
  // same order as shared/js/loop.js: update, then time += dt
  g.frame = (dt) => { g.update(dt); Loop.time += dt; g.t += dt; };
  return g;
}
function hold(g, map) { for (const k in map) map[k] ? g.keys.add(k) : g.keys.delete(k); }
/** What a person saw `ms` ago. push every frame, read delayed. */
function delayed(ms) { const q = []; return (t, v) => { q.push([t, v]); while (q.length > 1 && q[1][0] <= t - ms / 1000 + 1e-9) q.shift(); return q[0][1]; }; }
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const max = (a) => a.reduce((x, y) => y > x ? y : x, -Infinity);
function args() { const o = { n: 200, hz: 60, seed: 1 }; for (const a of process.argv.slice(2)) { const [k, v] = a.replace(/^--/, '').split('='); o[k] = v === undefined ? true : (isNaN(v) ? v : +v); } return o; }
function save() {}      // the audit kept every run as JSON; the tables on screen are enough here
module.exports = { load, FILES, ROOT, hold, delayed, mean, max, rng, args, save, clamp: utils.clamp };

if (require.main === module) { // self-check
  const assert = require('assert');
  for (const k of Object.keys(FILES)) {
    const run = () => { const g = load(FILES[k], 5); g.api.setMode('cpu', 'normal'); g.api.start(); g.draw(); for (let i = 0; i < 1200; i++) { hold(g, { KeyW: i % 90 < 20, KeyA: i % 50 < 20, KeyD: i % 50 > 30, KeyS: i % 90 > 60 }); g.frame(1 / 60); g.draw(); } return JSON.stringify([g.api.puck ? g.api.puck() : g.api.ball(), g.api.players && g.api.players(), g.readout]); };
    assert.strictEqual(run(), run(), k + ' deterministic');
  }
  let g = load(FILES.puck, 1); g.api.setMode('cpu', 'normal'); g.api.start(); g.keys.add('KeyW'); g.frame(1 / 60);
  assert(Math.abs(g.api.mallets()[0].vy + 540) < 1e-6, 'key mallet has velocity');
  const aims = new Set(); for (let i = 0; i < 120; i++) { g.frame(1 / 60); aims.add(g.api.mallets()[1].aim.x); }
  assert(aims.size > 5, 'cpu keeps thinking');
  let subs = 0; const e = g.M.exp; g.M.exp = (x) => { subs++; return e(x); }; g.api.force({ x: 300, y: 450, vx: 0, vy: 0 }); g.frame(1 / 60); assert.strictEqual(subs, 5, 'substep hook');
  console.log('harness self-check ok');
}
