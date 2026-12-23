// Physics invariants every sub-step. node puck-inv.js [file]
const { load, FILES, hold } = require('./harness'); const file = process.argv[2] || FILES.puck; process.argv.length = 2; const { models } = require('./puck');
const W = 600, H = 900, PR = 16, MR = 30, E = 0.01;
function run(hz, seed, driver, level, secs = 60) {
  const dt = 1 / hz, g = load(file, seed), c = { subs: 0, out: 0, fast: 0, nan: 0, overlap: 0, deep: 0, through: 0, first: {} };
  const hit = (k, d) => { c[k]++; if (!c.first[k]) c.first[k] = { seed, hz, t: +g.t.toFixed(3), d }; };
  g.api.setMode(driver === 'duel' ? 'duel' : 'cpu', level); g.api.start(); let prev = null, prevM = null;
  const check = (p, end) => {
    const m = g.api.mallets(); c.subs++;
    if (![p.x, p.y, p.vx, p.vy].every(Number.isFinite)) hit('nan', p);
    if (p.x < PR - E || p.x > W - PR + E || p.y < PR - E || p.y > H - PR + E) hit('out', [p.x, p.y]);
    if (Math.hypot(p.vx, p.vy) > 1150 + E) hit('fast', Math.hypot(p.vx, p.vy));
    if (end) for (let i = 0; i < 2; i++) { const d = Math.hypot(p.x - m[i].x, p.y - m[i].y); if (d < PR + MR - E) hit('overlap', [+d.toFixed(1), p.x, p.y, m[i].x, m[i].y]); if (d < 30) hit('deep', [+d.toFixed(1), i]); }
  };
  const ex = g.M.exp; g.M.exp = (x) => { const p = g.api.puck(), s = -x / 0.28; if (g.sub) check({ x: p.x - p.vx * s, y: p.y - p.vy * s, vx: p.vx, vy: p.vy }, false); g.sub = true; return ex(x); };
  const think = models[driver] ? models[driver]() : null; let px = 300, py = 700, rnd = g.rnd;
  while (g.api.state !== 'over' && g.t < secs) {
    const p = g.api.puck(), m = g.api.mallets(); const a = { x: p.x, y: p.y }, am = m.map((q) => ({ x: q.x, y: q.y })), st = g.api.state;
    if (think) think(g, m[0], p);
    else if (driver === 'duel') { // both players hunt the puck: squeezes it at the centre line and in corners
      hold(g, { KeyA: p.x < m[0].x - 5, KeyD: p.x > m[0].x + 5, KeyW: p.y < m[0].y - 5, KeyS: p.y > m[0].y + 5, ArrowLeft: p.x < m[1].x - 5, ArrowRight: p.x > m[1].x + 5, ArrowUp: p.y < m[1].y - 5, ArrowDown: p.y > m[1].y + 5 });
    } else { // drag: a pointer flung at the puck, up to 6000 px/s, through the real pointer listeners
      if (g.t === 0) g.pointer('pointerdown', px, py); const v = 6000 * dt; const tx = p.x + (rnd() - 0.5) * 200, ty = p.y + (rnd() - 0.5) * 200, d = Math.hypot(tx - px, ty - py) || 1, k = Math.min(1, v / d); px += (tx - px) * k; py += (ty - py) * k; g.pointer('pointermove', px, py); }
    g.sub = false; g.frame(dt); const q = g.api.puck(), n = g.api.mallets();
    if (st === 'play' && g.api.state === 'play') {
      check(q, true);
      for (let i = 0; i < 2; i++) { // path of the puck relative to the mallet over the frame: through its body and out the far side?
        const r0 = [a.x - am[i].x, a.y - am[i].y], r1 = [q.x - n[i].x, q.y - n[i].y], dx = r1[0] - r0[0], dy = r1[1] - r0[1], L = dx * dx + dy * dy; if (!L) continue;
        const t = -(r0[0] * dx + r0[1] * dy) / L; if (t <= 0 || t >= 1) continue; const dist = Math.hypot(r0[0] + dx * t, r0[1] + dy * t);
        if (dist < 25 && r0[0] * r1[0] + r0[1] * r1[1] < 0 && Math.hypot(...r0) > 40 && Math.hypot(...r1) > 40) hit('through', { i, dist: +dist.toFixed(1), r0: r0.map(Math.round), r1: r1.map(Math.round) });
      }
    }
  }
  return c;
}
console.log(file); const T = [];
for (const hz of [20, 30, 60, 144]) for (const d of ['chaser', 'casual', 'duel', 'drag']) {
  const s = { hz, driver: d, subs: 0, nan: 0, out: 0, fast: 0, overlap: 0, deep: 0, through: 0 }; let first = {};
  for (let i = 0; i < 60; i++) { const c = run(hz, 3000 + i, d, ['easy', 'normal', 'hard'][i % 3]); for (const k in s) if (k in c) s[k] += c[k]; first = { ...c.first, ...first }; }
  T.push(s); s.first = JSON.stringify(first).slice(0, 330);
}
console.table(T.map(({ first, ...r }) => r)); for (const r of T) if (r.first !== '{}') console.log(r.hz, r.driver, r.first);
