'use strict';
// Loads the REAL tanks / rocks / bomber files against stubs. Self-check: node h.js
const fs = require('fs'), path = require('path'), crypto = require('crypto'), cp = require('child_process');
const ROOT = process.env.EG_ROOT || (fs.existsSync(path.resolve(__dirname, '../../shared')) ? path.resolve(__dirname, '../..') : '/Users/jorisstolker/Sites/Claude sites/Easy-games');
const B = ROOT + '/games/bomber/js/';
const FILES = { tanks: ROOT + '/games/tanks/js/tanks.js', rocks: ROOT + '/games/rocks/js/rocks.js' };
const BOMBER = ['config', 'arena', 'player', 'bot', 'render', 'ui', 'game'].map((f) => B + f + '.js');
function rng(a) { a = (a * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const read = (f) => fs.readFileSync(f, 'utf8');
const stamps = {}, cache = {};
// EG_PATCH=<dir> : a file with the same basename in that dir replaces the live one
const pick = (f) => { const p = process.env.EG_PATCH && path.join(process.env.EG_PATCH, path.basename(f)); return p && fs.existsSync(p) ? p : f; };
function compile(key, files, tail, args) {
  if (cache[key]) return cache[key];
  const src = [ROOT + '/shared/js/utils.js', ROOT + '/shared/js/input.js', ...files].map(pick).map((f) => { const s = read(f); stamps[path.basename(f)] = crypto.createHash('sha1').update(s).digest('hex').slice(0, 8) + (f.startsWith(ROOT) ? '' : ' PATCHED'); return s; });
  let s = src.join('\n;\n');
  if (key === 'rocks') s = s.replace(/saucer: \(\) => saucer,/, (m) => m + ' _sb: () => saucerBullets, _parts: () => particles, _next: () => nextExtra,');
  if (key === 'tanks') s = s.replace(/tiles: T,/, (m) => m + ' _parts: () => particles, _bot: botControl, _build: buildArena, _champion: champion,');
  return cache[key] = new Function(...args, s + '\n;' + tail);
}
const noop = () => {};
function mkCtx() { const grad = { addColorStop: noop }; return new Proxy({}, { get: (o, k) => k in o ? o[k] : (/^create/.test(String(k)) ? () => grad : noop), set: (o, k, v) => (o[k] = v, true) }); }
function mkEl() {
  const l = {}, cls = new Set(['hidden']), kids = {};
  const el = { l, cls, style: { setProperty: noop }, dataset: {}, innerHTML: '', textContent: '', offsetWidth: 1,
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on === undefined ? !cls.has(c) : on) ? cls.add(c) : cls.delete(c), contains: (c) => cls.has(c) },
    addEventListener: (n, f) => (l[n] = l[n] || []).push(f), appendChild: noop, getContext: () => mkCtx(),
    querySelector: (q) => kids[q] = kids[q] || mkEl(), querySelectorAll: () => [mkEl(), mkEl(), mkEl()],
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600, bottom: 0 }) };
  return el;
}
function base(seed) {
  const g = { t: 0, on: { sfx: null, banner: null, overlay: null }, wl: {}, cards: [], submits: [], readout: null, paused: false };
  const M = {}; for (const k of Object.getOwnPropertyNames(Math)) M[k] = Math[k];
  M.random = rng(seed); g.M = M; g.rnd = rng(seed + 777777);
  g.perf = { now: () => g.t * 1000 };
  g.window = { addEventListener: (n, f) => (g.wl[n] = g.wl[n] || []).push(f) };
  g.store = {}; g.localStorage = { getItem: (k) => k in g.store ? g.store[k] : null, setItem: (k, v) => { g.store[k] = String(v); }, removeItem: (k) => { delete g.store[k]; } };
  g.Touch = { available: false, mount: noop, dir: { dx: 0, dy: 0 }, held: {}, tapped: () => false, endFrame: noop, p2: { dir: { dx: 0, dy: 0 }, held: {} } };
  g.Sfx = new Proxy({}, { get: (_, k) => (...a) => { if (g.on.sfx) g.on.sfx(k, a); } });
  g.isDown = new Set();
  // real key events through the real input.js
  g.key = (code, down = true) => { if (!code || g.isDown.has(code) === down) return; down ? g.isDown.add(code) : g.isDown.delete(code); (g.wl[down ? 'keydown' : 'keyup'] || []).forEach((f) => f({ code, preventDefault: noop })); };
  g.hold = (map) => { for (const k in map) if (!map[k]) g.key(k, false); for (const k in map) if (map[k]) g.key(k, true); };
  g.tap = (code) => { g.key(code, false); g.key(code, true); };
  return g;
}
const ARGS = ['Shell', 'Touch', 'Loop', 'Sfx', 'Scores', 'window', 'document', 'performance', 'Math', 'localStorage', 'console'];
function load(name, seed) {
  const g = base(seed), ov = mkEl(); let open = false; const acts = {};
  const real = { mount: (c) => { g.cfg = c; return g.Shell; }, ctx: mkCtx(), els: { stageWrap: mkEl(), touchpad: mkEl(), banner: mkEl(), overlay: ov },
    askRestart: (mid, f) => f(), banner: (t) => { if (g.on.banner) g.on.banner(t); }, hide: () => { open = false; }, readouts: (r) => { g.readout = r; },
    startCard: () => { open = true; }, gameOverCard: (c) => { open = true; g.cards.push(c); }, overlay: (h) => { open = true; g.over = h; if (g.on.overlay) g.on.overlay(h); }, hud: (h) => { g.hudHtml = h; }, on: (m) => Object.assign(acts, m), isOpen: () => open };
  g.Shell = new Proxy(real, { get: (o, k) => k in o ? o[k] : noop });
  g.Loop = { time: 0, paused: false, running: true, start: (u, d) => { g.update = u; g.draw = d; } };
  const Scores = { submit: (...a) => { g.submits.push(a); return { isNew: true, previous: null }; }, label: () => '--', best: () => null };
  g.Input = compile(name, [FILES[name]], 'return Input;', ARGS)(g.Shell, g.Touch, g.Loop, g.Sfx, Scores, g.window, { querySelector: () => null, addEventListener: noop, hidden: false }, g.perf, g.M, g.localStorage, console);
  g.api = g.window.EasyTanks || g.window.EasyRocks; g.acts = acts; g.b = g.Input.bindings;
  g.frame = (dt) => { g.update(dt); g.Loop.time += dt; g.t += dt; g.Input.endFrame(); };
  return g;
}
function loadBomber(seed, withMain) {
  const g = base(seed), els = {}; g.els = els;
  g.document = { getElementById: (id) => els[id] = els[id] || mkEl(), createElement: () => mkEl(), querySelector: () => null, addEventListener: noop };
  const tail = 'const _o = { Game, UI, Bot, Arena, Player, CFG, STATE, SPAWNS, TT, ITEM, DISEASE, DISEASE_LIST, DIRS, Input, Render, Clock: typeof Clock !== "undefined" ? Clock : null }; return _o;';
  const A = ['Touch', 'Sfx', 'window', 'document', 'performance', 'Math', 'localStorage', 'console', 'requestAnimationFrame', 'location'];
  const files = withMain ? BOMBER.concat(B + 'main.js') : BOMBER;
  const x = compile(withMain ? 'bomberMain' : 'bomber', files, tail, A)(g.Touch, g.Sfx, g.window, g.document, g.perf, g.M, g.localStorage, console, (f) => { g.raf = f; }, { search: '', hash: '' });
  Object.assign(g, x); g.b = g.Input.bindings;
  if (withMain) { g.game = g.window.EasyBomber.game; g.ui = g.window.EasyBomber.ui; g.frame = (dt) => { g.t += dt; g.raf(g.t * 1000); }; }
  else { g.Input.init(); g.b = g.Input.bindings; g.ui = new g.UI(); g.game = new g.Game(mkEl(), g.ui); g.ui.attach(g.game); g.frame = (dt) => { g.game.update(dt); g.t += dt; g.Input.endFrame(); }; }
  g.click = (id) => (els[id].l.click || []).forEach((f) => f({}));
  g.act = (act, d = {}) => (els.overlay.l.click || []).forEach((f) => f({ target: { closest: () => ({ dataset: Object.assign({ act }, d), classList: { add: noop } }) } }));
  return g;
}
/** What a person saw `ms` ago. */
function delayed(ms) { const q = []; return (t, v) => { q.push([t, v]); while (q.length > 1 && q[1][0] <= t - ms / 1000 + 1e-9) q.shift(); return q[0][1]; }; }
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0, sum = (a) => a.reduce((x, y) => x + y, 0), max = (a) => a.reduce((x, y) => y > x ? y : x, -Infinity);
const quant = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
function args() { const o = { n: 200, hz: 60, seed: 1 }; for (const a of process.argv.slice(2)) { const [k, v] = a.replace(/^--/, '').split('='); o[k] = v === undefined ? true : (isNaN(v) ? v : +v); } return o; }
/** Split jobs over the cores. jobs: [{...}], run(job)->result. Resolves results in job order. */
function pool(file, jobs, run) {
  if (process.env.EG_CHILD) { process.on('message', (j) => { try { process.send({ i: j.i, r: run(j.job), stamps }); } catch (e) { console.error('JOB', JSON.stringify(j.job), e); process.exit(1); } }); return new Promise(noop); }
  const N = Math.max(1, Math.min(require('os').cpus().length - 1, jobs.length)), out = new Array(jobs.length); let next = 0, done = 0;
  return new Promise((ok, bad) => { for (let k = 0; k < N; k++) {
    const c = cp.fork(file, process.argv.slice(2), { env: Object.assign({}, process.env, { EG_CHILD: '1' }) });
    const give = () => { if (next < jobs.length) { c.send({ i: next, job: jobs[next] }); next++; } else c.kill(); };
    c.on('message', (m) => { out[m.i] = m.r; Object.assign(stamps, m.stamps); if (++done === jobs.length) ok(out); give(); });
    c.on('exit', (code) => { if (code) bad(new Error('worker died')); }); give();
  } });
}
/** cells: [{key, ...}] each n seeds -> {key: [per-seed results]} */
async function cells(file, list, n, seed0, one, chunk = 10) {
  const jobs = []; for (const c of list) for (let s = 0; s < n; s += chunk) jobs.push({ c, a: seed0 + s, b: seed0 + Math.min(n, s + chunk) });
  const R = await pool(file, jobs, (j) => { const r = []; for (let s = j.a; s < j.b; s++) r.push(one(j.c, s)); return r; });
  const out = {}; jobs.forEach((j, i) => { (out[j.c.key] = out[j.c.key] || []).push(...R[i]); }); return out;
}
module.exports = { load, loadBomber, delayed, mean, sum, max, quant, args, pool, cells, rng, stamps, ROOT };
if (require.main === module) {
  const A = require('assert');
  const hash = (o) => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex');
  const tanks = (s) => { const g = load('tanks', s); g.api.setSlots([{ type: 'human', level: 'easy' }, { type: 'cpu', level: 'hard' }, { type: 'cpu', level: 'normal' }, { type: 'off' }]); g.api.startMatch(); for (let i = 0; i < 1500; i++) { g.hold({ ArrowUp: i % 90 < 50, ArrowLeft: i % 70 < 9, Space: i % 40 < 5 }); g.frame(1 / 60); g.draw(); } return hash([g.api.tanks(), g.api.shells(), [...g.api.grid()]]); };
  const rocks = (s) => { const g = load('rocks', s); g.api.start(); for (let i = 0; i < 3000; i++) { g.hold({ ArrowLeft: i % 90 < 50, Space: i % 20 < 5, ArrowUp: i % 200 < 20 }); g.frame(1 / 60); g.draw(); } return hash([g.api.rocks(), g.api.score, g.api.ship()]); };
  const bomber = (s) => { const g = loadBomber(s); g.game.startMatch([{ type: 'human', level: 'easy' }, { type: 'cpu', level: 'hard' }, { type: 'cpu', level: 'normal' }, { type: 'cpu', level: 'easy' }], 3); for (let i = 0; i < 4000; i++) { g.hold({ ArrowDown: i % 200 < 50, ArrowUp: i % 200 > 120 }); if (i % 200 === 60) g.tap('Space'); g.frame(1 / 60); if (i % 10 === 0) g.game.draw(); } return hash([g.game.players.map((p) => [p.px, p.py, p.fire, p.wins, p.alive]), [...g.game.arena.grid], g.game.timeLeft]); };
  for (const [n, f] of Object.entries({ tanks, rocks, bomber })) { const a = f(5), b = f(5), c = f(6); A.strictEqual(a, b, n + ' deterministic'); A.notStrictEqual(a, c, n + ' seeded'); }
  const g = loadBomber(1, true); g.act('start'); for (let i = 0; i < 300; i++) g.frame(1 / 60); A.strictEqual(g.game.state, 'playing', 'main.js runs');
  console.log('harness self-check ok', stamps);
}
