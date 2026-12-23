'use strict';
// node tanks-play.js [--n=200] [--hz=60] [--set=1v1|bots|slots|all] [--seed=1] : win rates, suicides, stalemates
const H = require('./h'), A = H.args(), CAP = 300;
const norm = (d) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const R = 18;
function los(g, x0, y0, x1, y1, brickOk) {
  const { COLS, TILE } = g.api.dims(), gr = g.api.grid(), d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 6);
  for (let i = 0; i <= n; i++) { const t = gr[Math.floor((y0 + (y1 - y0) * i / n) / TILE) * COLS + Math.floor((x0 + (x1 - x0) * i / n) / TILE)]; if (t === 1 || (t === 2 && !brickOk)) return false; } return true;
}
/** next waypoint towards target round the steel; bricks cost extra because they must be shot */
function route(g, x, y, tx, ty) {
  const { COLS, ROWS, TILE } = g.api.dims(), gr = g.api.grid(), s = Math.floor(ty / TILE) * COLS + Math.floor(tx / TILE), me = Math.floor(y / TILE) * COLS + Math.floor(x / TILE);
  const dist = new Float64Array(COLS * ROWS).fill(1e9), q = [s]; dist[s] = 0;
  while (q.length) { let bi = 0; for (let i = 1; i < q.length; i++) if (dist[q[i]] < dist[q[bi]]) bi = i; const c = q.splice(bi, 1)[0]; if (c === me) break; for (const d of [1, -1, COLS, -COLS]) { const n = c + d; if (gr[n] === 1) continue; const w = dist[c] + (gr[n] === 2 ? 3 : 1); if (w < dist[n]) { dist[n] = w; q.push(n); } } }
  let best = me; for (const d of [1, -1, COLS, -COLS]) if (gr[me + d] !== 1 && dist[me + d] < dist[best]) best = me + d;
  return { x: (best % COLS + 0.5) * TILE, y: (Math.floor(best / COLS) + 0.5) * TILE, brick: gr[best] === 2 };
}
const human = (o) => () => {
  const see = H.delayed(o.react); let next = 0, plan = {}, wantBank = 0, err = 0, dodge = null;
  return (g, me, foes, b) => {
    const s = see(g.t, foes.map((f) => ({ x: f.x, y: f.y, alive: f.alive })));
    if (g.t >= next) {
      next = g.t + 0.05; let e = null, bd = 1e9; for (const f of s) { const d = Math.hypot(f.x - me.x, f.y - me.y); if (f.alive && d < bd) { bd = d; e = f; } }
      plan = {}; if (!e) return void g.hold({ [b.up]: 0, [b.down]: 0, [b.left]: 0, [b.right]: 0, [b.bomb]: 0 });
      if (g.rnd() < 0.05) err = (g.rnd() - 0.5) * 2 * o.err;
      let want = null, drive = false, fire = false, tol = 0.1;
      if (los(g, me.x, me.y, e.x, e.y)) { want = Math.atan2(e.y - me.y, e.x - me.x) + err; fire = Math.abs(norm(want - me.ang)) < tol; drive = !o.dodge && bd > 120; }
      else {
        if (o.bank && g.t > wantBank) { wantBank = g.t + 1.5; if (g.rnd() < 0.3) for (let k = 0; k < 24; k++) { const a = g.rnd() * 6.283, r = g.api.simulateShot(me.x + Math.cos(a) * 21, me.y + Math.sin(a) * 21, a, me.i, 2.2); if (r.hit >= 0 && !r.self) { dodge = { bank: a, until: g.t + 1.2 }; break; } } }
        const w = route(g, me.x, me.y, e.x, e.y); want = Math.atan2(w.y - me.y, w.x - me.x); drive = Math.abs(norm(want - me.ang)) < 0.35; tol = 0.15; fire = w.brick && Math.abs(norm(want - me.ang)) < 0.2;
      }
      if (dodge && dodge.bank !== undefined) { if (g.t > dodge.until) dodge = null; else { want = dodge.bank; drive = false; fire = Math.abs(norm(want - me.ang)) < 0.05; tol = 0.04; if (fire) dodge = null; } }
      if (o.dodge) {      // only shells already in the air for the reaction time, i.e. seen
        const th = g.api.incomingThreat(me, 1.1);
        if (th && g.api.shells().some((q) => g.t - (q._seen = q._seen || g.t) > o.react / 1000)) { const p = Math.atan2(th.vx, -th.vy), a = Math.abs(norm(p - me.ang)) < Math.PI / 2 ? p : p + Math.PI; want = a; drive = Math.abs(norm(want - me.ang)) < 0.8; tol = 0.5; fire = false; }
        if (fire) { const r = g.api.simulateShot(me.x + Math.cos(me.ang) * 21, me.y + Math.sin(me.ang) * 21, me.ang, me.i, 3); if (r.self && g.rnd() < 0.8) fire = false; }
      }
      const d = norm(want - me.ang); plan = { l: d < -tol, r: d > tol, u: drive && Math.abs(d) <= Math.max(tol, 0.35), f: fire };
      if (plan.u && !process.env.BOTH) plan.l = plan.r = false;            // the real dirFor gives one direction at a time
      g.hold({ [b.up]: plan.u, [b.left]: plan.l, [b.right]: plan.r, [b.bomb]: plan.f });
    }
  };
};
const models = { idle: () => () => {}, simple: human({ react: 220, err: 0.08 }), decent: human({ react: 220, err: 0.05, dodge: true, bank: true }) };
/** One round. slots: array of 'idle'|'simple'|'decent'|'easy'|'normal'|'hard'|'off' */
function round(slots, seed, hz = 60, hook) {
  const dt = 1 / hz, g = H.load('tanks', seed); while (slots.length < 4) slots = slots.concat('off');
  g.api.setSlots(slots.map((s) => s === 'off' ? { type: 'off', level: 'easy' } : models[s] ? { type: 'human', level: 'easy' } : { type: 'cpu', level: s }));
  const known = new Map(), deaths = []; let mineSnap = [];
  g.on.sfx = (k) => { if (k !== 'place') return; const s = g.api.shells(); if (s.length) known.set(s[s.length - 1], 1); };
  // after each step: who died, and was it a shell that vanished on the hull or a mine that blew
  const attribute = () => { for (const t of g.api.tanks()) {
    if (t.alive || deaths.some((d) => d.i === t.i)) continue; const live = new Set(g.api.shells()); let by = null, how = 'mine', bounced = false, bd = 19;
    for (const [s] of known) if (!live.has(s) && s.life > 0) { const d = Math.hypot(s.x - t.x, s.y - t.y); if (d < bd) { bd = d; how = 'shell'; by = s.owner; bounced = s.bounces < g.api.cfg.shellBounces; } }
    if (how === 'mine') { const m = mineSnap.find((q) => !g.api.mines().includes(q) && Math.hypot(q.x - t.x, q.y - t.y) <= g.api.cfg.mineRadius); by = m ? m.owner : null; }
    deaths.push({ i: t.i, by, how, bounced, t: g.t, lv: slots[t.i] }); }
    for (const [s] of known) if (!(s.life > 0)) known.delete(s); };
  const brains = slots.map((s) => models[s] && models[s]()), still = {}, st = { still: {}, play: 0, shots: 0 };
  g.api.startMatch(); while (g.api.state === 'freeze') g.frame(dt); const t0 = g.t;
  while (g.api.state === 'play' && g.t - t0 < CAP) {
    const T = g.api.tanks(); for (const t of T) if (t.alive && brains[t.i]) brains[t.i](g, t, T.filter((q) => q !== t), g.b[t.i]);
    const pos = T.map((t) => [t.x, t.y]); mineSnap = g.api.mines().slice(); g.frame(dt); attribute();
    T.forEach((t, k) => { if (!t.isCpu || !t.alive) return; const S = still[t.i] = still[t.i] || { cur: 0, max: 0, tot: 0, alive: 0 }; S.alive += dt; if (pos[k][0] === t.x && pos[k][1] === t.y) { S.cur += dt; S.tot += dt; S.max = Math.max(S.max, S.cur); } else S.cur = 0; });
    if (hook) hook(g, dt);
  }
  const alive = g.api.tanks().filter((t) => t.alive);
  return { seed, len: g.t - t0, cap: g.api.state === 'play', win: g.api.state === 'play' ? -2 : alive.length ? alive[0].i : -1, deaths, still, scores: g.api.tanks().map((t) => t.score), pos: g.api.tanks().map((t) => [t.x | 0, t.y | 0]) };
}
module.exports = { round, models };
if (require.main === module) (async () => {
  const L = ['easy', 'normal', 'hard'], list = [], add = (a, both) => { list.push({ key: a.join(' v '), slots: a }); if (both) list.push({ key: a.slice().reverse().join(' v '), slots: a.slice().reverse(), rev: true }); };
  const set = A.set || 'all';
  if (set === '1v1' || set === 'all') for (const l of A.level ? [A.level] : L) for (const m of ['idle', 'simple', 'decent']) add([m, l], A.rev);
  if (set === 'bots' || set === 'all') { add(['easy', 'normal'], 1); add(['normal', 'hard'], 1); add(['easy', 'hard'], 1); for (const l of L) add([l, l]); }
  if (set === 'slots') for (const l of L) list.push({ key: '4x ' + l, slots: [l, l, l, l] }, { key: '2x ' + l, slots: [l, l] });
  if (set === 'three') list.push({ key: 'default simple+normal+easy', slots: ['simple', 'normal', 'easy'] }, { key: 'decent+normal+easy', slots: ['decent', 'normal', 'easy'] });
  const out = await H.cells(__filename, list, A.n, A.seed * 100000, (c, s) => round(c.slots, s, A.hz));
  const rows = list.map((c) => { const r = out[c.key], n = r.length, p = (f) => +(100 * r.filter(f).length / n).toFixed(1);
    const self = (i) => p((x) => x.deaths.some((d) => d.i === i && d.by === i && d.t === Math.max(...x.deaths.map((q) => q.t)))), S = r.map((x) => x.still[1] || {});
    const row = { cell: c.key }; c.slots.forEach((s, i) => { if (s !== 'off') row['w' + i] = p((x) => x.win === i); });
    return Object.assign(row, { none: p((x) => x.win === -1), len: +H.mean(r.map((x) => x.len)).toFixed(1), med: +H.quant(r.map((x) => x.len), 0.5).toFixed(1), max: +H.max(r.map((x) => x.len)).toFixed(0), 'cap/1k': +(1000 * r.filter((x) => x.cap).length / n).toFixed(1), '>180/1k': +(1000 * r.filter((x) => x.len > 180).length / n).toFixed(1), self0: self(0), self1: self(1), 'ownShell%': p((x) => x.deaths.some((d) => d.by === d.i && d.how === 'shell')), 'ownMine%': p((x) => x.deaths.some((d) => d.by === d.i && d.how === 'mine')), 'still%': +(100 * H.sum(S.map((s) => s.tot || 0)) / (H.sum(S.map((s) => s.alive || 0)) || 1)).toFixed(0), stillMax: +H.mean(S.map((s) => s.max || 0)).toFixed(1) }); });
  console.log('tanks hz', A.hz, 'n', A.n, 'seed', A.seed, H.stamps['tanks.js']); console.table(rows);
  for (const c of list) { const l = out[c.key].filter((x) => x.len > 180).slice(0, 4); if (l.length) console.log(' long:', c.key, l.map((x) => x.seed + '@' + x.len.toFixed(0) + ' pos ' + JSON.stringify(x.pos)).join(' | ')); }
  process.exit(0);
})();
