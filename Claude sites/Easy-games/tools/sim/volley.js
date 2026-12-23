'use strict';
// node volley.js [--n=200] [--hz=60] [--seed=1] [--file=...] [--model=a,b]
const { load, FILES, hold, delayed, mean, max, args, save, clamp } = require('./harness');
const A = args(), FILE = A.file || FILES.volley, W = 800, GROUND = 396, NX = 400, NT = 300, BR = 12, CAP = 1200, E = 0.01;
const go = (g, p, x, jump, dead = 7) => hold(g, { KeyA: x < p.x - dead, KeyD: x > p.x + dead, KeyW: !!jump });
function land(b, top) { let { x, y, vx, vy } = b; for (let i = 0; i < 400 && y < top; i++) { vy += 1150 / 120; x += vx / 120; y += vy / 120; if (x < BR) { x = BR; vx = -vx; } if (x > NX - 18 && y > NT && b.x < NX) { x = NX - 18; vx = -vx; } } return x; }
function smart(react, noise, spike) {
  const see = delayed(react); let n = 0, next = 0, side = 0;
  return (g, p, b) => {
    const s = see(g.t, { x: b.x, y: b.y, vx: b.vx, vy: b.vy, held: b.held });
    if (s.x < NX !== side) { side = s.x < NX; n = (g.rnd() - 0.5) * 2 * noise; }
    if (g.t >= next) { next = g.t + 0.1; n = n * 0.9 + (g.rnd() - 0.5) * noise * 0.4; }
    const x = land(s, GROUND - 52); let tx = 200, j = false;
    if (x < NX && !s.held) { tx = x - 14 + n; j = spike && s.x < NX && Math.abs(s.x - p.x) < 60 && s.y > 190 && s.y < 300 && s.vy > 0; }
    else if (s.held && s.x < NX) tx = s.x - 14 + n;
    go(g, p, clamp(tx, 40, 354), j);
  };
}
const models = {
  idle: () => () => {},
  chaser: () => { const see = delayed(120); return (g, p, b) => { const s = see(g.t, { x: b.x }); go(g, p, s.x < NX ? s.x - 8 : 200); }; },
  decent: () => smart(200, 20, true), sharp: () => smart(120, 8, true)
};
function match(model, seed, hz = A.hz, file = FILE, trace) {
  const g = load(file, seed), dt = 1 / hz; g.api.setMode('cpu');
  const r = { seed, me: 0, cpu: 0, unforced: 0, unforcedMe: 0, serveCpu: 0, serveMe: 0, servePts: 0, cpuServePts: 0, cpuServes: 0, touches: 0, sepA: 0, sepB: 0, bestT: 0, bestA: 0, bestB: 0, rallies: 0, dry: 0, bad: { nan: 0, out: 0, outMax: 0, cross: 0, ground: 0 }, first: {} };
  let T = [0, 0], A1 = 0, B1 = 0, lastP = 0, lastT = [-9, -9], gap = [true, true], server = null, prev = null, pscore = '0,0', seen = 0;
  const flag = (k, d) => { r.bad[k]++; r.first[k] = r.first[k] || { t: +g.t.toFixed(3), d }; };
  const inspect = (b) => {
    if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) flag('nan', b);
    const o = Math.max(BR - b.x, b.x - (W - BR), BR - b.y); if (o > E) { flag('out', [b.x, b.y]); r.bad.outMax = Math.max(r.bad.outMax, o); }
    if (prev && (prev.x < NX) !== (b.x < NX) && prev.x !== NX && Math.max(prev.y, b.y) > NT) flag('cross', [prev.x, prev.y, b.x, b.y].map((v) => +v.toFixed(1)));
    prev = { x: b.x, y: b.y };
    const ps = g.api.players(); for (let i = 0; i < 2; i++) if (Math.hypot(b.x - ps[i].x, b.y - ps[i].y) > 52 + 4) gap[i] = true;
  };
  const mx = g.M.max; g.M.max = (...a) => { if (a.length === 2 && a[0] === 1) { inspect(g.api.ball()); } return mx(...a); };
  g.on.sfx = (k) => {
    if (k !== 'place') return; const b = g.api.ball(), ps = g.api.players(), d = ps.map((p) => Math.abs(Math.hypot(b.x - p.x, b.y - p.y) - 52)), i = d[0] < d[1] ? 0 : 1;
    T[i]++; if (gap[i]) A1++; gap[i] = false; if (g.t - lastT[i] > 0.1 || gap[1 - i] === false) B1++; lastT[i] = g.t; gap[1 - i] = true; lastT[1 - i] = -9;
  };
  const think = models[model](); g.api.start(); server = g.api.ball().x < NX ? 0 : 1; g.readoutBest = 0;
  while (g.api.state !== 'over' && g.t < CAP) {
    think(g, g.api.players()[0], g.api.ball()); g.frame(dt); if (trace) trace(g);
    const ps = g.api.players();
    const now = ps[0].score + ',' + ps[1].score;
    if (now !== pscore) {
      const w = +now.split(',')[0] > +pscore.split(',')[0] ? 0 : 1; pscore = now; r.rallies++;
      if (w === 0 && T[0] === 0) r.unforced++; if (w === 1 && T[1] === 0) r.unforcedMe++;
      if (server === 1) r.cpuServes++;
      if (T[1 - server] === 0) { r.servePts++; if (server === 1) r.cpuServePts++; if (w === server) r.aces = (r.aces || 0) + 1; }
      const t = T[0] + T[1]; r.touches += t; r.sepA += A1; r.sepB += B1; r.bestT = Math.max(r.bestT, t); r.bestA = Math.max(r.bestA, A1); r.bestB = Math.max(r.bestB, B1);
      r.dry = Math.max(r.dry, g.t - lastP); lastP = g.t; T = [0, 0]; A1 = B1 = 0; gap = [true, true]; lastT = [-9, -9]; server = 1 - w; prev = null;
    }
  }
  const ps = g.api.players(); r.dry = Math.max(r.dry, g.t - lastP); r.me = ps[0].score; r.cpu = ps[1].score; r.len = g.t; r.over = g.api.state === 'over'; r.win = r.over && r.me > r.cpu;
  r.shown = g.readout.find((x) => x.label === 'Best rally').value; return r;
}
module.exports = { match, models, land };
if (require.main === module) {
  const rows = [], inv = [];
  for (const model of A.model ? A.model.split(',') : ['idle', 'chaser', 'decent', 'sharp']) {
    const R = []; for (let i = 0; i < A.n; i++) R.push(match(model, A.seed * 100000 + i)); const s = (k) => R.reduce((a, r) => a + (r[k] || 0), 0), m = (k) => +(s(k) / A.n).toFixed(2), ral = s('rallies');
    rows.push({ model, 'win%': +(100 * s('win') / A.n).toFixed(1), me: m('me'), cpu: m('cpu'), unforcedCpu: m('unforced'), noTouchMe: m('unforcedMe'), touchRally: +(s('touches') / ral).toFixed(2), sepRally: +(s('sepA') / ral).toFixed(2), best: m('bestT'), bestSepA: m('bestA'), bestSepB: m('bestB'), maxBest: max(R.map((r) => r.bestT)), maxSep: max(R.map((r) => r.bestA)), len: +mean(R.map((r) => r.len)).toFixed(0), dry: +max(R.map((r) => r.dry)).toFixed(0), cap: R.filter((r) => !r.over).length, 'serveEnd%': +(100 * s('servePts') / ral).toFixed(1), 'cpuServeEnd%': +(100 * s('cpuServePts') / s('cpuServes')).toFixed(1) });
    const b = (k) => R.reduce((a, r) => a + r.bad[k], 0), ex = {}; for (const r of R) for (const k in r.first) ex[k] = ex[k] || { seed: r.seed, ...r.first[k] };
    inv.push({ model, nan: b('nan'), outSteps: b('out'), outMax: +max(R.map((r) => r.bad.outMax)).toFixed(1), crossBelowTop: b('cross'), matchesWithCross: R.filter((r) => r.bad.cross).length, ex: JSON.stringify(ex) });
    if (R.some((r) => r.shown !== r.bestT)) console.log('WARN shown best differs', R.filter((r) => r.shown !== r.bestT).length);
  }
  console.log('hz', A.hz, 'n', A.n, 'seed', A.seed, FILE); console.table(rows); console.table(inv.map(({ ex, ...x }) => x)); inv.forEach((i) => console.log(i.model, i.ex)); save('volley-' + (A.tag || 'last') + '-' + A.hz, { rows, inv });
}
