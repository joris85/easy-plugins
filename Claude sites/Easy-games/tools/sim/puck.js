'use strict';
// node puck.js [--n=200] [--hz=60] [--seed=1] [--file=/path/puck.js] [--level=hard] [--model=decent] [--tag=x]
const { load, FILES, hold, delayed, mean, max, args, save, clamp } = require('./harness');
const W = 600, H = 900, PR = 16, MR = 30, A = args(), FILE = A.file || FILES.puck, dt = 1 / A.hz, CAP = 600;
const DEAD = 10;
function go(g, m, x, y) { const dx = x - m.x, dy = y - m.y; hold(g, { KeyA: dx < -DEAD, KeyD: dx > DEAD, KeyW: dy < -DEAD, KeyS: dy > DEAD }); }
const models = {
  idle: () => () => {},
  // straight at the puck, keeping just goalward of it; reacts after 120 ms; never plans a shot
  chaser: () => { const see = delayed(120); return (g, m, p) => { const s = see(g.t, { x: p.x, y: p.y }); go(g, m, s.x, Math.max(s.y + 30, H / 2 + MR)); }; },
  // decent: 220 ms reaction and misjudges where a shot will arrive by up to 45 px. sharp: 180 ms and judges it exactly.
  decent: () => player(220, 45),
  casual: () => player(250, 80),
  sharp: () => player(180, 0)
};
// 60 ms hand cadence, noisy aim: guards, goes round the puck, lines up, drives through it at the goal
function player(react, misjudge) {
    const see = delayed(react); let shot = null, next = 0, tgt = { x: 300, y: 770 }, noise = 0, strike = false;
    return (g, m, p) => {
      const s = see(g.t, { x: p.x, y: p.y, vx: p.vx, vy: p.vy });
      if (g.t >= next) {
        next = g.t + 0.06;
        const px = s.x + s.vx * 0.12, py = s.y + s.vy * 0.12;       // a little anticipation, no wall bounce
        if (s.vy <= 260) shot = null; else if (shot === null) shot = (g.rnd() - 0.5) * 2 * misjudge;
        const guard = { x: clamp(300 + (px - 300) * 0.45, 200, 400), y: 790 };
        if (py < H / 2 + 6 || g.api.state === 'serve') { tgt = guard; strike = false; }
        else if (s.vy > 260 && s.y < m.y - 40) {                    // shot coming: get in its way
          const t = (m.y - s.y) / s.vy; let ix = s.x + s.vx * t; if (ix < PR) ix = 2 * PR - ix; if (ix > W - PR) ix = 2 * (W - PR) - ix;
          tgt = { x: clamp(ix + shot, 120, 480), y: 790 }; strike = false;
        } else if (py > m.y - 12) {                                 // puck behind me: go round it
          const side = px < 300 ? 1 : -1;
          tgt = { x: Math.abs(px - m.x) < 55 ? px + side * 75 : m.x, y: py + 60 }; strike = false;
        } else {
          if (!strike) noise = (g.rnd() - 0.5) * 2 * 110;           // aim point across the 200 wide mouth
          const gx = 300 + noise - px, gy = -py, d = Math.hypot(gx, gy), ux = gx / d, uy = gy / d;
          const bx = px - ux * 52, by = py - uy * 52;
          if (!strike && Math.hypot(bx - m.x, by - m.y) < 26) strike = true;
          tgt = strike ? { x: px + ux * 50, y: py + uy * 50 } : { x: bx, y: by };
          if (Math.hypot(px - m.x, py - m.y) > 110) strike = false;
        }
      }
      go(g, m, tgt.x, tgt.y);
    };
  }
function match(model, level, seed, hz = A.hz, file = FILE, trace) {
  const dt = 1 / hz, g = load(file, seed); g.api.setMode('cpu', level);
  const r = { seed, gf: 0, ga: 0, ownCpu: 0, ownCpuSelf: 0, ownMe: 0, ownMeSelf: 0, early: 0, earlyOwnCpu: 0, earlyOwnMe: 0, rest: 0, len: 0, dry: 0, over: false, pins: [], side: 0, jitter: 0 };
  let last = -1, lastGoal = 0, serveT = 0, scored = true, prevV = { vx: 0, vy: 0 }, selfGoal = false, touches = [0, 0];
  let anchor = null, sideT = 0, sideHit = false, jp = null, jl = 0;
  const exp = g.M.exp; g.M.exp = (x) => { const p = g.api.puck(); prevV = { vx: p.vx, vy: p.vy }; return exp(x); };
  g.on.sfx = (k) => {
    if (k !== 'place') return; const p = g.api.puck(), m = g.api.mallets();
    const i = Math.hypot(p.x - m[0].x, p.y - m[0].y) < Math.hypot(p.x - m[1].x, p.y - m[1].y) ? 0 : 1;
    // self: the puck was NOT already travelling at the toucher's own goal when first touched
    if (i !== last || g.t - touches.t > 0.3) selfGoal = i === 0 ? prevV.vy < 30 : prevV.vy > -30;
    last = i; touches[i]++; touches.t = g.t;
  };
  g.on.banner = (t) => {
    if (/scores/.test(t)) {
      const by = /Blue/.test(t) ? 0 : 1; by === 0 ? r.gf++ : r.ga++;
      const early = g.t - serveT < 1.5 + 0.7; if (early) r.early++;   // 0.7 s hold + 1.5 s
      const own = last === 1 - by;
      if (own && by === 0) { r.ownCpu++; if (selfGoal) r.ownCpuSelf++; if (early) r.earlyOwnCpu++; }
      if (own && by === 1) { r.ownMe++; if (selfGoal) r.ownMeSelf++; if (early) r.earlyOwnMe++; }
      r.dry = Math.max(r.dry, g.t - lastGoal); lastGoal = g.t; scored = true;
    } else { if (!scored) r.rest++; scored = false; serveT = g.t; last = -1; touches = [0, 0]; anchor = null; }
  };
  const think = models[model](); g.api.start();
  while (g.api.state !== 'over' && g.t < CAP) {
    think(g, g.api.mallets()[0], g.api.puck()); g.frame(dt);
    const p = g.api.puck(), c = g.api.mallets()[1];
    if (trace) trace(g);
    if (g.api.state !== 'play') { anchor = null; sideT = 0; jp = null; continue; }
    // puck held inside a 50 px circle for 3 s
    if (!anchor || Math.hypot(p.x - anchor.x, p.y - anchor.y) > 50) anchor = { x: p.x, y: p.y, t: g.t, a: touches.slice(), hit: false };
    else if (!anchor.hit && g.t - anchor.t > 3) {
      anchor.hit = true; const a = touches[0] - anchor.a[0], b = touches[1] - anchor.a[1];
      const wx = p.x < 90 || p.x > W - 90, wy = p.y < 90 || p.y > H - 90;
      r.pins.push({ t: +g.t.toFixed(1), where: (p.y > H / 2 ? 'my' : 'cpu') + ' ' + (wx && wy ? 'corner' : wx ? 'side' : wy ? 'end' : 'open'), me: a, cpu: b });
    }
    // puck goalward of the CPU and more than 48 px to the side, for 1.5 s
    if (p.y < c.y - 12 && Math.abs(p.x - c.x) > 48) { sideT += dt; if (sideT > 1.5 && !sideHit) { r.side++; sideHit = true; } } else { sideT = 0; sideHit = false; }
    // CPU travels over 200 px in 2 s without leaving a 40 px box
    if (!jp) { jp = { x0: c.x, x1: c.x, y0: c.y, y1: c.y, lx: c.x, ly: c.y, t: g.t }; jl = 0; }
    jl += Math.hypot(c.x - jp.lx, c.y - jp.ly); jp.lx = c.x; jp.ly = c.y; jp.x0 = Math.min(jp.x0, c.x); jp.x1 = Math.max(jp.x1, c.x); jp.y0 = Math.min(jp.y0, c.y); jp.y1 = Math.max(jp.y1, c.y);
    if (g.t - jp.t >= 2) { if (jl > 200 && jp.x1 - jp.x0 < 40 && jp.y1 - jp.y0 < 40) r.jitter++; jp = null; }
  }
  r.dry = Math.max(r.dry, g.t - lastGoal); r.len = g.t; r.over = g.api.state === 'over'; r.win = r.over && r.gf >= 7;
  return r;
}
module.exports = { match, models };
if (require.main === module) {
  const rows = [], raw = {};
  for (const level of A.level ? [A.level] : ['easy', 'normal', 'hard']) for (const model of A.model ? A.model.split(',') : ['idle', 'chaser', 'decent', 'sharp']) {
    const R = []; for (let i = 0; i < A.n; i++) R.push(match(model, level, A.seed * 100000 + i));
    const s = (k) => R.reduce((a, r) => a + r[k], 0), per = (x) => +(x * 1000 / A.n).toFixed(0);
    const pin = {}; for (const r of R) for (const p of r.pins) { const k = p.where + (p.me && p.cpu ? ' both' : p.me ? ' me' : p.cpu ? ' cpu' : ' nobody'); (pin[k] = pin[k] || { per1000: 0, seed: r.seed, t: p.t }).per1000++; } for (const k in pin) pin[k].per1000 = per(pin[k].per1000);
    const f = (k) => +(s(k) / A.n).toFixed(2);
    const row = { lv: level, model, 'win%': +(100 * s('win') / A.n).toFixed(1), gf: f('gf'), ga: f('ga'), gaReal: +((s('ga') - s('ownMeSelf')) / A.n).toFixed(2), len: +mean(R.map((r) => r.len)).toFixed(0), dry: +max(R.map((r) => r.dry)).toFixed(0), cap: R.filter((r) => !r.over).length, ownC: f('ownCpu'), selfC: f('ownCpuSelf'), earlyC: f('earlyOwnCpu'), ownM: f('ownMe'), selfM: f('ownMeSelf'), earlyM: f('earlyOwnMe'), early: f('early'), rest1k: per(s('rest')), side1k: per(s('side')), jit1k: per(s('jitter')) };
    const sd = (k) => (R.find((r) => r[k] > 0) || {}).seed;
    rows.push(row); raw[level + '/' + model] = { row, pin, seeds: { rest: sd('rest'), side: sd('side'), jitter: sd('jitter'), ownCpu: sd('ownCpuSelf'), earlyOwnCpu: sd('earlyOwnCpu'), cap: (R.find((r) => !r.over) || {}).seed } };
  }
  console.log('hz', A.hz, 'n', A.n, 'seed', A.seed, 'file', FILE); console.table(rows);
  if (A.pins) for (const k in raw) console.log(k, JSON.stringify(raw[k].pin), JSON.stringify(raw[k].seeds));
  save('puck-' + (A.tag || 'last') + '-' + A.hz, raw);
}
