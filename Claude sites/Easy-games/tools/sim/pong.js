'use strict';
// node pong.js [--n=200] [--hz=60] [--seed=1] [--file=...]
const { load, FILES, hold, delayed, mean, max, args, save, clamp } = require('./harness');
const A = args(), FILE = A.file || FILES.pong, W = 840, H = 520, CAP = 1800, HALF = 42, R = 8, LX = 51, RX = W - 51;
const go = (g, p, y) => hold(g, { KeyW: y < p.y - 6, KeyS: y > p.y + 6 });
// where a person expects the ball: bounces at the wall minus the ball radius (the game's own predictY bounces at the wall itself)
function meet(b, tx) { const t = (tx - b.x) / b.vx; if (t <= 0) return H / 2; const lo = R, sp = H - 2 * R; let y = b.y + b.vy * t - lo; y = ((y % (2 * sp)) + 2 * sp) % (2 * sp); return lo + (y > sp ? 2 * sp - y : y); }
function person(react, err, aim) { const see = delayed(react); let e = 0, off = 0, inb = false, next = 0, ty = 260;
  return (g, p, b) => { const s = see(g.t, { x: b.x, y: b.y, vx: b.vx, vy: b.vy, sp: b.speed }); if (s.vx < 0 && !inb) { inb = true; e = (g.rnd() - .5) * 2 * err * Math.pow(s.sp / 310, 1.5); off = aim ? (g.api.right().y > H / 2 ? 1 : -1) * 24 : 0; } if (s.vx >= 0) inb = false;
    if (g.t >= next) { next = g.t + 0.05; ty = s.vx < 0 ? meet(s, LX + R) + e + off : H / 2; } go(g, p, ty); }; }
const models = { idle: () => () => {}, tracker: () => { const see = delayed(200); let e = 0, n = 0; return (g, p, b) => { const s = see(g.t, { y: b.y }); if (g.t > n) { n = g.t + .5; e = (g.rnd() - .5) * 60; } go(g, p, s.y + e); }; }, good: () => person(180, 9, true) };
function match(model, level, seed, hz = A.hz, file = FILE) {
  const g = load(file, seed), dt = 1 / hz; g.api.setMode('cpu', level); const r = { seed, rallies: [], dry: 0, bad: { nan: 0, out: 0, through: 0, fast: 0 }, late: 0, first: {}, unreach: 0 }; let last = 0, sc = 0, rally = 0, prev = null, pp = null, hits = 0;
  const flag = (k, d) => { r.bad[k]++; r.first[k] = r.first[k] || { t: +g.t.toFixed(3), d }; };
  g.on.sfx = (k) => { if (k === 'place') { rally++; hits++; } };
  let pend = null; const see = (b) => { if (pend && pend.n++) { if (g.api.state === 'play' && b.vx * pend.d > 0 && Math.abs(b.y - pend.p.y) < HALF + R - .5) flag('through', pend.a); pend = null; } const l = g.api.left(), ri = g.api.right(); if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) flag('nan', b); if (b.y < R - .01 || b.y > H - R + .01) flag('out', b.y); if (Math.hypot(b.vx, b.vy) > 760.01) flag('fast');
    if (prev && g.api.state === 'play') for (const [p, x, d] of [[l, LX + R, -1], [ri, RX - R, 1]]) if ((b.x - x) * d > 0 && (prev.x - x) * d <= 0 && b.vx * d > 0 && prev.vx * d > 0 && Math.abs(b.y - p.y) < HALF + R - .5) pend = { p, d, n: 0, a: [prev.x, b.x, b.y, p.y].map(Math.round) };
    // rescue: ball centre already past the paddle face when it bounced
    if (prev && Math.sign(prev.vx) !== Math.sign(b.vx) && ((prev.vx < 0 && prev.x < LX) || (prev.vx > 0 && prev.x > RX))) r.late++; prev = { x: b.x, y: b.y, vx: b.vx }; };
  const hy = g.M.hypot; g.M.hypot = (...a) => { see(g.api.ball()); return hy(...a); };
  const think = models[model](); g.api.start(); let st = '';
  while (g.api.state !== 'over' && g.t < CAP) {
    if (g.api.state === 'serve' && st !== 'serve') { prev = null; const b = g.api.ball(), left = b.vx < 0, p = left ? g.api.left() : g.api.right(), sp = left ? 430 : { easy: 250, normal: 340, hard: 420 }[level], y = g.api.predictY(b.x, b.y, b.vx, b.vy, left ? LX : RX), T = 0.7 + Math.abs((left ? LX + R : RX - R) - b.x) / Math.abs(b.vx); if (Math.abs(clamp(y, 42, 478) - p.y) - HALF - R > sp * T) r.unreach++; } st = g.api.state;
    think(g, g.api.left(), g.api.ball()); g.frame(dt); const s = g.api.left().score + g.api.right().score; if (s !== sc) { sc = s; r.rallies.push(rally); rally = 0; r.dry = Math.max(r.dry, g.t - last); last = g.t; prev = null; } }
  r.dry = Math.max(r.dry, g.t - last); r.me = g.api.left().score; r.cpu = g.api.right().score; r.len = g.t; r.over = g.api.state === 'over'; r.win = r.over && r.me > r.cpu; return r; }
module.exports = { match };
if (require.main === module) { const T = []; for (const level of ['easy', 'normal', 'hard']) for (const model of Object.keys(models)) { const R0 = []; for (let i = 0; i < A.n; i++) R0.push(match(model, level, A.seed * 100000 + i)); const m = (f) => +mean(R0.map(f)).toFixed(1), all = R0.flatMap((r) => r.rallies), b = (k) => R0.reduce((a, r) => a + r.bad[k], 0);
    T.push({ level, model, 'win%': m((r) => r.win ? 100 : 0), me: m((r) => r.me), cpu: m((r) => r.cpu), rally: +mean(all).toFixed(1), maxRally: max(all), len: m((r) => r.len), maxLen: +max(R0.map((r) => r.len)).toFixed(0), dry: +max(R0.map((r) => r.dry)).toFixed(0), cap: R0.filter((r) => !r.over).length, nan: b('nan'), out: b('out'), through: b('through'), fast: b('fast'), lateSaves: R0.reduce((a, r) => a + r.late, 0), unreach: R0.reduce((a, r) => a + r.unreach, 0) }); const f = R0.find((r) => Object.keys(r.first).length); if (f) console.log(level, model, f.seed, JSON.stringify(f.first)); }
  console.log('hz', A.hz, 'n', A.n, FILE); console.table(T); save('pong-' + A.hz, T);
  // forced: every speed/angle/offset against the paddle, still and moving
  let n = 0, miss = 0, ex; const by = {}; for (const hz of [20, 30, 60, 144]) for (const sp of [310, 760]) for (const ang of [0, .5, 1.05]) for (let o = -49; o <= 49; o += 7) for (const mv of ['', 'KeyW', 'KeyS']) for (const side of [0, 1]) { const g = load(FILE, 1); g.api.setMode('duel'); g.api.start(); const p = side ? g.api.right() : g.api.left(), T = .15, dir = side ? 1 : -1; const vx = Math.cos(ang) * sp * dir, vy = Math.sin(ang) * sp; g.api.force({ x: (side ? RX - R : LX + R) - vx * T, y: 260 + o - vy * T, vx, vy, speed: sp }); if (mv) g.keys.add(side ? (mv === 'KeyW' ? 'ArrowUp' : 'ArrowDown') : mv); p.y = 260 - (mv ? (mv === 'KeyW' ? -1 : 1) * 430 * T : 0); let hit = false; g.on.sfx = (k) => { if (k === 'place') hit = true; }; for (let k = 0; k < .5 * hz && g.api.state === 'play' && !hit; k++) g.frame(1 / hz); n++; if (!hit) { miss++; by[Math.abs(o)] = (by[Math.abs(o)] || 0) + 1; ex = ex || { hz, sp, ang, o, mv, side }; } }
  console.log('forced contacts', n, 'missed', miss, 'by distance from paddle centre', JSON.stringify(by), JSON.stringify(ex || '')); }
