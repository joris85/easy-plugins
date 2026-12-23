'use strict';
// node tanks-inv.js [--n=60] : physics invariants, aim accuracy, arena connectivity, scoring, input asymmetry
const H = require('./h'), A = H.args(), { round } = require('./tanks-play');
const N = A.n === 200 ? 60 : A.n;
function invRound(slots, seed, hz) {
  const v = {}, bad = (k, d) => { v[k] = v[k] || { n: 0, first: d }; v[k].n++; };
  let prev = new Map(), pt = null; const st = { shots: 0, steps: 0 };
  round(slots, seed, hz, (g) => {
    const { COLS, ROWS, TILE, W, H: HH } = g.api.dims(), gr = g.api.grid(), T = g.api.tanks(), C = g.api.cfg; st.steps++;
    const at = (x, y) => gr[Math.floor(y / TILE) * COLS + Math.floor(x / TILE)];
    const now = new Map();
    for (const s of g.api.shells()) {
      if (!isFinite(s.x + s.y + s.vx + s.vy)) bad('shell NaN', { seed, t: g.t });
      if (s.x < 0 || s.y < 0 || s.x >= W || s.y >= HH || at(s.x, s.y) !== 0) bad('shell in solid', { seed, t: g.t, x: s.x, y: s.y });
      const p = prev.get(s);
      if (p) {
        if (p.vx === s.vx && p.vy === s.vy) for (const t of T) {        // segment test, straight flight only
          if (!t.alive || (t.i === s.owner && !p.armed)) continue;
          const dx = s.x - p.x, dy = s.y - p.y, L = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((t.x - p.x) * dx + (t.y - p.y) * dy) / L)), d = Math.hypot(p.x + dx * u - t.x, p.y + dy * u - t.y);
          if (d < C.tankR + C.shellR) { const depth = C.tankR + C.shellR - d; st.graze = Math.max(st.graze || 0, depth); bad('shell passed tank edge', { seed, t: g.t, depth }); if (depth > C.shellR) bad('shell passed tank by >4px', { seed, t: g.t, depth }); }
        }
        const x0 = Math.floor(p.x / TILE), y0 = Math.floor(p.y / TILE), x1 = Math.floor(s.x / TILE), y1 = Math.floor(s.y / TILE);
        if (x0 !== x1 && y0 !== y1 && gr[y0 * COLS + x1] === 1 && gr[y1 * COLS + x0] === 1) bad('shell through steel corner', { seed, t: g.t });
      } else st.shots++;
      now.set(s, { x: s.x, y: s.y, vx: s.vx, vy: s.vy, armed: s.armed });
    }
    prev = now;
    for (const o of [0, 1, 2, 3]) if (g.api.shells().filter((s) => s.owner === o).length > C.maxShells) bad('over maxShells', { seed });
    T.forEach((t, i) => { if (!t.alive) return; if (!isFinite(t.x + t.y + t.ang)) bad('tank NaN', { seed }); if (!g.api.tankFits(t.x, t.y, null)) bad('tank in wall', { seed, t: g.t });
      const c = C.tankR; for (const [ox, oy] of [[-c, -c], [c, -c], [-c, c], [c, c]]) if (at(t.x + ox, t.y + oy) !== 0) bad('tank corner in wall', { seed, t: g.t });
      T.forEach((q, j) => { if (j > i && q.alive && Math.hypot(q.x - t.x, q.y - t.y) < 2 * c - 2 - 1e-6) bad('tank overlap', { seed, t: g.t, d: Math.hypot(q.x - t.x, q.y - t.y) }); }); });
    if (g.api._parts().length > 400) bad('particles>400', { seed, n: g.api._parts().length });
  });
  return { v, st };
}
function fresh(seed) { const g = H.load('tanks', seed); g.api.setSlots([{ type: 'human', level: 'easy' }, { type: 'human', level: 'easy' }, { type: 'off' }, { type: 'off' }]); g.api.startMatch(); while (g.api.state === 'freeze') g.frame(1 / 60); return g; }
/** same shot, frozen tanks: bot forecast (1/60) against real frame dt */
function aim(seed) {
  const g = fresh(seed), D = g.api.dims(), T = g.api.tanks(), R = {}; let pos; const place = () => { do { pos = { x: 60 + g.rnd() * (D.W - 120), y: 60 + g.rnd() * (D.H - 120) }; } while (!g.api.tankFits(pos.x, pos.y, null)); return pos; };
  for (let r = 0; r < 6; r++) { Object.assign(T[0], place()); do Object.assign(T[1], place()); while (Math.hypot(T[0].x - T[1].x, T[0].y - T[1].y) < 80);
    for (let k = 0; k < 48; k++) { const a = k / 48 * 6.283, p = g.api.simulateShot(T[0].x + Math.cos(a) * 21, T[0].y + Math.sin(a) * 21, a, 0, 2.6); if (p.hit !== 1) continue;
      // the bot fires anywhere within 0.06 rad of its aim, and from 20 px, not 21
      for (const [name, hz, off, start] of [['60 exact', 60, 0, 21], ['30 exact', 30, 0, 21], ['144 exact', 144, 0, 21], ['20 exact', 20, 0, 21], ['60 from 20px', 60, 0, 20], ['60 aim +-0.06', 60, (g.rnd() - 0.5) * 0.12, 20], ['60 easy err', 60, (g.rnd() - 0.5) * 0.12 + (g.rnd() - 0.5) * 0.4, 20], ['60 normal err', 60, (g.rnd() - 0.5) * 0.12 + (g.rnd() - 0.5) * 0.18, 20], ['60 hard err', 60, (g.rnd() - 0.5) * 0.12 + (g.rnd() - 0.5) * 0.06, 20]]) {
        const aa = a + off, s = { x: T[0].x + Math.cos(aa) * start, y: T[0].y + Math.sin(aa) * start, vx: Math.cos(aa) * 268, vy: Math.sin(aa) * 268, life: g.api.cfg.shellLife, bounces: 1 }; let res = 'miss', armed = false;
        while (s.life > 0 && res === 'miss') { s.life -= 1 / hz; if (s.life > 0) g.api.stepShell(s, 1 / hz, false); if (s.life <= 0) break; for (const i of [0, 1]) { const d = Math.hypot(T[i].x - s.x, T[i].y - s.y); if (i === 0 && !armed) { if (d > 20) armed = true; continue; } if (d < 18) { res = i ? 'hit' : 'self'; break; } } }
        const b = p.time > 0.9 ? 'far' : 'near', o = R[name] = R[name] || { hit: 0, miss: 0, self: 0, farHit: 0, far: 0 }; o[res]++; if (b === 'far') { o.far++; if (res === 'hit') o.farHit++; } } } }
  return R;
}
function arena(seed) { const g = fresh(seed), { COLS, ROWS } = g.api.dims(), gr = g.api.grid(); const flood = (ok) => { const s = new Set([2 * COLS + 2]), q = [...s]; while (q.length) { const c = q.pop(); for (const d of [1, -1, COLS, -COLS]) if (!s.has(c + d) && ok(gr[c + d])) { s.add(c + d); q.push(c + d); } } return s; };
  const sp = [2 * COLS + 2, 12 * COLS + 17, 2 * COLS + 17, 12 * COLS + 2], a = flood((v) => v !== 1), b = flood((v) => v === 0); let sealed = 0; for (let i = 0; i < gr.length; i++) if (gr[i] !== 1 && !a.has(i)) sealed++;
  return { steelCut: sp.some((c) => !a.has(c)), brickCut: sp.some((c) => !b.has(c)), sealed }; }
/** nose against a corner: does the shell start on the far side of a steel diagonal? */
function noseFuzz(seed) { const g = fresh(seed), { TILE, COLS } = g.api.dims(), T = g.api.tanks(), gr = g.api.grid(); let start = 0, cross = 0, n = 0, wall = 0;
  for (let k = 0; k < 400; k++) { gr.fill(0); for (let i = 0; i < gr.length; i++) { const x = i % COLS, y = Math.floor(i / COLS); if (!x || !y || x === COLS - 1 || y === 14) gr[i] = 1; } gr[5 * COLS + 6] = 1; gr[6 * COLS + 5] = 1; // tiles touch at (240,240); tank upper left in tile 5,5
    T[1].x = 260 + g.rnd() * 3; T[1].y = 260 + g.rnd() * 3; T[1].alive = true; T[0].alive = true; T[0].x = 240 - 14.01 - (k % 2 ? 0 : g.rnd() * 6); T[0].y = 240 - 14.01 - (k % 2 ? 0 : g.rnd() * 6); T[0].ang = Math.PI / 4 + (g.rnd() - 0.5) * 0.3; T[0].lastFire = -1e9; g.t += 3; g.Loop.time += 3; g.api.shells().length = 0; n++;
    if (!g.api.fire(T[0])) continue; const s = g.api.shells()[0]; if (s.x > 240 && s.y > 240) start++; for (let i = 0; i < 90 && T[1].alive && g.api.shells().length && s.life > 0; i++) { s.life -= 1 / 60; g.api.stepShell(s, 1 / 60, true); if (s.x > 240 && s.y > 240) { cross++; break; } } }
  // straight wall: nose on the wall, victim directly behind it
  for (let k = 0; k < 400; k++) { gr.fill(0); for (let i = 0; i < gr.length; i++) { const x = i % COLS, y = Math.floor(i / COLS); if (!x || !y || x === COLS - 1 || y === 14 || x === 6) gr[i] = 1; } const s0 = { x: 240 - 14.01, y: 60 + g.rnd() * 480 }; Object.assign(T[0], s0, { ang: (g.rnd() - 0.5) * 3, lastFire: -1e9, alive: true }); g.t += 3; g.Loop.time += 3; g.api.shells().length = 0; if (!g.api.fire(T[0])) continue; const s = g.api.shells()[0]; for (let i = 0; i < 200 && s.life > 0; i++) { s.life -= 1 / 60; g.api.stepShell(s, 1 / 60, true); if (s.x > 280) { wall++; break; } } }
  return { n, start, cross, wall }; }
(async () => {
  const jobs = []; for (const hz of [20, 30, 60, 144]) for (let s = 0; s < N; s += 5) jobs.push({ k: 'inv', hz, s }); for (let s = 0; s < 400; s++) jobs.push({ k: 'aim', s }); for (let s = 0; s < 2000; s += 200) jobs.push({ k: 'arena', s }); jobs.push({ k: 'nose', s: 1 });
  const R = await H.pool(__filename, jobs, (j) => j.k === 'inv' ? [0, 1, 2, 3, 4].map((i) => invRound([['hard', 'hard', 'normal', 'easy'], ['decent', 'hard'], ['simple', 'normal', 'normal']][(j.s + i) % 3], 700000 + j.s + i, j.hz)) : j.k === 'aim' ? aim(j.s) : j.k === 'arena' ? Array.from({ length: 200 }, (_, i) => arena(j.s + i)) : noseFuzz(1));
  console.log('tanks', H.stamps['tanks.js']);
  for (const hz of [20, 30, 60, 144]) { const m = {}; let shots = 0; jobs.forEach((j, i) => { if (j.k === 'inv' && j.hz === hz) for (const x of R[i]) { shots += x.st.shots; for (const k in x.v) { m[k] = m[k] || { n: 0, first: x.v[k].first }; m[k].n += x.v[k].n; } } }); console.log('invariants @' + hz, N, 'rounds,', shots, 'shots:', Object.keys(m).length ? JSON.stringify(m) : 'all hold'); }
  const a = {}; jobs.forEach((j, i) => { if (j.k === 'aim') for (const k in R[i]) { a[k] = a[k] || {}; for (const q in R[i][k]) a[k][q] = (a[k][q] || 0) + R[i][k][q]; } });
  console.log('shots the bot forecast (fixed 1/60) calls a hit; both tanks frozen'); console.table(Object.keys(a).map((k) => { const o = a[k], n = o.hit + o.miss + o.self; return { stepped: k, n, 'hit%': +(100 * o.hit / n).toFixed(1), 'miss%': +(100 * o.miss / n).toFixed(1), 'self%': +(100 * o.self / n).toFixed(1), 'hit% flight>0.9s': +(100 * o.farHit / o.far).toFixed(1) }; }));
  const ar = jobs.map((j, i) => j.k === 'arena' ? R[i] : []).flat(); console.log('arenas', ar.length, 'spawns cut by steel', ar.filter((x) => x.steelCut).length, 'cut by brick', ar.filter((x) => x.brickCut).length, 'arenas with sealed pockets', ar.filter((x) => x.sealed).length);
  console.log('nose fuzz (steel diagonal, straight wall)', JSON.stringify(R[R.length - 1]));
  process.exit(0);
})();
