'use strict';
// node bomber-play.js [--n=200] [--hz=60] [--set=1v1|bots|four|slots|all] : win rates, ends, suicides, still bots, invariants
const H = require('./h'), A = H.args();
const MOVE = [['up', 0, -1], ['down', 0, 1], ['left', -1, 0], ['right', 1, 0]];
function go(g, b, d) { g.hold({ [b.up]: d.dy < 0, [b.down]: d.dy > 0, [b.left]: d.dx < 0, [b.right]: d.dx > 0 }); }
const ser = (g, p) => { const a = g.game.arena, idx = (x, y) => a.idx(x, y); return { a, idx, s: idx(p.tx, p.ty) }; };
function step(g, a, p, bf, goal) { const d = g.Bot.firstStep(a, bf.prev, bf.start, goal); return p.disease === 'reverse' ? { dx: -d.dx, dy: -d.dy } : d; }
const near = (bf, ok) => { let g = -1, bd = 1e9; for (let i = 0; i < bf.dist.length; i++) if (bf.dist[i] >= 0 && bf.dist[i] < bd && ok(i)) { bd = bf.dist[i]; g = i; } return g; };
function seen(g, react, me) { const a = g.game.arena, bombs = a.bombs.filter((b) => { b._s = b._s || g.t; return b.owner === me || g.t - b._s >= react; }); const all = a.bombs; a.bombs = bombs; const d = g.Bot.dangerMap(g.game); a.bombs = all; return d; }
const models = {
  idle: () => () => {},
  // farm the nearest brick, bomb, walk out of the own blast, wait. Does not look at other people's bombs.
  simple: () => { let next = 0; return (g, p) => { if (g.t < next) return; next = g.t + 0.1; const { a, s } = ser(g, p), b = g.b[p.id], bf = g.Bot.bfs(a, p.tx, p.ty, g.Bot.blockedBasic(a, p)), own = a.bombs.filter((q) => q.owner === p.id); g.key(b.bomb, false);
    if (own.length) { if (p.remote && g.rnd() < 0.1) g.tap(b.boom); const hot = new Set(own.flatMap((q) => a.blastCells(q)).map((c) => a.idx(c.x, c.y))); return go(g, b, hot.has(s) ? step(g, a, p, bf, near(bf, (i) => !hot.has(i))) : { dx: 0, dy: 0 }); }
    if (a.flames.length) return go(g, b, { dx: 0, dy: 0 });
    const soft = near(bf, (i) => g.Bot.softAdjacent(a, i % a.cols, Math.floor(i / a.cols))); if (soft === s) { go(g, b, { dx: 0, dy: 0 }); return g.tap(b.bomb); } go(g, b, soft < 0 ? { dx: 0, dy: 0 } : step(g, a, p, bf, soft)); }; },
  // sees bombs after 250 ms, never stands in a blast line, farms, collects, hunts, bombs only with a way out
  careful: () => { let next = 0; return (g, p) => { if (g.t < next) return; next = g.t + 0.1; const { a, s } = ser(g, p), b = g.b[p.id], d = seen(g, 0.25, p.id), base = g.Bot.blockedBasic(a, p), bf = g.Bot.bfs(a, p.tx, p.ty, (x, y) => base(x, y) || d[a.idx(x, y)] < (d[s] < Infinity ? 600 : Infinity)), ms = 48000 / p.speed(); g.key(b.bomb, false); g.key(b.boom, false);
    const sd = a.suddenDeath ? new Set(a.spiral.slice(a.spiralIndex, a.spiralIndex + 9).map(([x, y]) => a.idx(x, y)).concat(a.falling.map((f) => a.idx(f.x, f.y)))) : new Set();
    if (d[s] < Infinity || sd.has(s)) { let t = near(bf, (i) => d[i] === Infinity && !sd.has(i)); if (t < 0) { const l = g.Bot.bfs(a, p.tx, p.ty, base); t = near(l, (i) => d[i] === Infinity); return go(g, b, step(g, a, p, l, t)); } return go(g, b, step(g, a, p, bf, t)); }
    if (p.remote) { const own = a.bombs.filter((q) => q.owner === p.id && q.remote); if (own.length && !own.some((q) => a.blastCells(q).some((c) => c.x === p.tx && c.y === p.ty))) g.tap(b.boom); }
    const foe = g.Bot.enemyInBlastLine(a, g.game, p, p.tx, p.ty), soft = g.Bot.softAdjacent(a, p.tx, p.ty);
    if ((foe || soft) && p.bombsActive < p.maxBombs && !a.bombAt(p.tx, p.ty) && g.Bot.escapeExists(p, a, d, p.tx, p.ty)) { go(g, b, { dx: 0, dy: 0 }); return g.tap(b.bomb); }
    const sf = (i) => d[i] === Infinity && !sd.has(i); let t = near(bf, (i) => { const it = a.items.get(i); return sf(i) && it && it.revealed && it.type !== 'skull' && bf.dist[i] < 9; });
    if (t < 0 && p.fire >= 2) t = near(bf, (i) => sf(i) && g.game.players.some((q) => q.alive && q !== p && Math.abs(q.tx - i % a.cols) + Math.abs(q.ty - Math.floor(i / a.cols)) <= 1));
    if (t < 0) t = near(bf, (i) => sf(i) && g.Bot.softAdjacent(a, i % a.cols, Math.floor(i / a.cols)));
    if (t < 0) t = near(bf, (i) => sf(i) && g.game.players.some((q) => q.alive && q !== p && a.idx(q.tx, q.ty) === i));
    go(g, b, t < 0 ? { dx: 0, dy: 0 } : step(g, a, p, bf, t)); }; }
};
function setup(slots, seed, wins = 1) { const g = H.loadBomber(seed); while (slots.length < 4) slots = slots.concat('off'); g.game.startMatch(slots.map((s) => s === 'off' ? { type: 'off' } : models[s] ? { type: 'human', level: 'normal' } : { type: 'cpu', level: s }), wins); g.slots = slots; return g; }
const corner = A.corner;   // --corner=0..3: where the closing wall starts (a match turns it every round); default cycles with the seed
function round(slots, seed, hz = 60, opt = {}) {
  const dt = 1 / hz, g = setup(slots, seed), G = g.game, a = G.arena, crn = corner === undefined ? seed % 4 : corner, bad = {}, b0 = (k, d) => { bad[k] = bad[k] || Object.assign({ n: 0, seed, t: +g.t.toFixed(2) }, d); bad[k].n++; }, brains = g.slots.map((s) => models[s] && models[s]()), deaths = [], still = {}, own = new Map(), itemN = {};
  a.orientSpiral(crn);
  let exploding = null; const ex = a.explode, af = a.addFlame, done = new Set();
  a.explode = function (b, seen) { const was = exploding; if (done.has(b) && this.bombs.includes(b)) b0('bomb exploded twice'); if (this.bombs.includes(b) && !seen.has(b)) { done.add(b); const exp = blast(b, this); b._exp = exp; } exploding = b; const n0 = this.flames.length; ex.call(this, b, seen); exploding = was; };
  a.addFlame = function (x, y, ...r) { const i = this.idx(x, y); if (exploding) { (own.get(i) || own.set(i, []).get(i)).push({ o: exploding.owner, b: exploding, until: r[2] }); if (!exploding._exp.has(i)) b0('flame outside expected blast'); } return af.call(this, x, y, ...r); };
  function blast(b, ar) { const s = new Set([ar.idx(b.x, b.y)]); for (const [, dx, dy] of MOVE) for (let i = 1; i <= b.radius; i++) { const x = b.x + dx * i, y = b.y + dy * i, t = ar.tileAt(x, y); if (t === 1) break; s.add(ar.idx(x, y)); if (t === 2 && !b.pierce) break; } return s; }
  const kp = G.killPlayer; G.killPlayer = function (p, cause) { if (p.alive) { const i = a.idx(p.tx, p.ty), L = (own.get(i) || []).filter((f) => f.until > now(g) - 1); if (cause === 'burned' && !L.length) b0('burned without a flame'); if (cause === 'crushed' && a.tileAt(p.tx, p.ty) !== 1) b0('crushed without a block'); deaths.push({ i: p.id, cause, self: L.length > 0 && L.every((f) => f.o === p.id), t: G.timeLeft, sick: p.disease, bombs: p.bombsPlaced || 0, lt: 121 - G.timeLeft, chained: L.some((f) => f.b.fuse > 0 && !f.b.remote) }); } return kp.call(this, p, cause); };
  const col = g.Player.prototype.collect; g.Player.prototype.collect = function (t) { itemN[t] = (itemN[t] || 0) + 1; return col.call(this, t); };
  const pb = a.placeBomb; a.placeBomb = function (p, q) { const ok = pb.call(this, p, q); if (ok) p.bombsPlaced = (p.bombsPlaced || 0) + 1; return ok; };
  let remMax = 0, kickMax = 0, nullDeath = 0; const pos = G.players.map((p) => ({ x: p.px, y: p.py }));
  while ((G.state === 'countdown' || G.state === 'playing') && g.t < 200) {
    if (G.state === 'playing') for (const p of G.players) if (p.alive && brains[p.id]) brains[p.id](g, p);
    if (opt.pre) opt.pre(g, dt); const playing = G.state === 'playing'; g.frame(dt); if (opt.hook) opt.hook(g, dt); if (!playing) continue;
    G.players.forEach((p, k) => { if (!isFinite(p.px + p.py)) b0('NaN'); if (!p.alive) return;
      if (a.isBlock(p.tx, p.ty)) b0('player centre in solid', { id: p.id, tx: p.tx, ty: p.ty }); else { const h = 48 * 0.33 - 0.5; for (const [x, y] of [[-h, -h], [h, -h], [-h, h], [h, h]]) if (a.tileAt(Math.floor((p.px + x) / 48), Math.floor((p.py + y) / 48)) !== 0) { b0('player edge in block', { id: p.id, sd: a.suddenDeath }); break; } }
      const jump = Math.abs(p.px - pos[k].x) + Math.abs(p.py - pos[k].y), lim = Math.max(p.speed(), 285) * dt * 1.9 + 0.01; if (jump > lim) b0(jump > 24 ? 'player jumped >24 px' : 'player shoved ' + (a.suddenDeath ? '(landed block)' : '(stopped bomb)'), { d: jump }); pos[k] = { x: p.px, y: p.py };
      if (p.bombsActive < 0 || p.bombsActive > p.maxBombs) b0('bombsActive range', { v: p.bombsActive, max: p.maxBombs }); const real = a.bombs.filter((b) => b.owner === p.id).length; if (real !== p.bombsActive) b0('bombsActive != bombs on field', { v: p.bombsActive, real });
      if (p.isBot) { const S = still[p.id] = still[p.id] || { cur: 0, max: 0, tot: 0, alive: 0, over5: 0, armed: 0 }; S.alive += dt; if (p.moving) { S.cur = 0; } else { S.cur += dt; S.tot += dt; if (S.cur > S.max) { S.max = S.cur; S.at = +g.t.toFixed(1); S.why = { x: p.tx, y: p.ty, act: p.bombsActive, maxB: p.maxBombs, rem: p.remote, sick: p.disease, d: g.Bot.dangerMap(G)[a.idx(p.tx, p.ty)] }; } } } });
    const seenT = new Set(); for (const b of a.bombs) { const i = a.idx(b.x, b.y); if (seenT.has(i)) b0('two bombs on one tile'); seenT.add(i); if (a.grid[i] !== 0) b0('bomb in solid tile'); if (b.vel) { b._k = (b._k || 0) + dt; kickMax = Math.max(kickMax, b._k); const tx = Math.floor(b.px / 48), ty = Math.floor(b.py / 48); if (a.isBlock(tx, ty)) b0('sliding bomb drawn in a block'); const o = a.bombAt(b.target.x, b.target.y); if (o && o !== b) b0('sliding bomb heads into a bomb tile'); for (const p of G.players) if (p.alive && p.tx === tx && p.ty === ty && !b.pass.has(p.id)) b0('bomb slides through a player'); } b._age = (b._age || 0) + dt; if (b.remote) remMax = Math.max(remMax, b._age); }
    if (a.particles.length > 1500) b0('particles>1500');
  }
  g.Player.prototype.collect = col;
  return { crn, seed, win: G.roundWinner ? G.roundWinner.id : -1, len: 121 - G.timeLeft, timeUp: G.timeLeft <= 0, sd: G.timeLeft < 36, stuck: g.t >= 200, deaths, still, bad, remMax, kickMax, itemN, lvs: g.slots, alive: G.players.filter((p) => p.alive).length };
}
const now = (g) => g.Clock ? g.Clock.ms : g.t * 1000;
module.exports = { round, models, setup };
if (require.main === module) (async () => {
  const L = ['easy', 'normal', 'hard'], list = [], add = (a, both) => { list.push({ key: a.join(' v '), slots: a }); if (both) list.push({ key: a.slice().reverse().join(' v '), slots: a.slice().reverse() }); }, set = A.set || 'all';
  if (set === '1v1' || set === 'all') for (const l of L) for (const m of ['idle', 'simple', 'careful']) add([m, l], A.rev);
  if (set === 'bots' || set === 'all') { add(['easy', 'normal'], 1); add(['normal', 'hard'], 1); add(['easy', 'hard'], 1); for (const l of L) add([l, l]); }
  if (set === 'four' || set === 'all') { add(['careful', 'easy', 'easy', 'easy']); add(['careful', 'normal', 'normal', 'normal']); add(['careful', 'hard', 'hard', 'hard']); add(['hard', 'normal', 'easy', 'normal']); }
  if (set === 'slots') for (const l of L) { add([l, l, l, l]); add([l, l]); }
  if (set === 'hh') add(['hard', 'hard']);
  const out = await H.cells(__filename, list, A.n, A.seed * 100000, (c, s) => round(c.slots, s, A.hz)); const all = [];
  console.log('bomber hz', A.hz, 'n', A.n, 'seed', A.seed, 'bot', H.stamps['bot.js'], 'game', H.stamps['game.js'], 'arena', H.stamps['arena.js']);
  const T = list.map((c) => { const r = out[c.key], n = r.length, p = (f) => +(100 * r.filter(f).length / n).toFixed(1); all.push(...r); const row = { cell: c.key }; c.slots.forEach((s, i) => { row['w' + i] = p((x) => x.win === i); });
    const botD = r.flatMap((x) => x.deaths.filter((d) => !models[c.slots[d.i]])), S = r.flatMap((x) => Object.values(x.still)); const self = (i) => p((x) => x.deaths.some((d) => d.i === i && d.self));
    return Object.assign(row, { none: p((x) => x.win === -1), len: +H.mean(r.map((x) => x.len)).toFixed(0), med: +H.quant(r.map((x) => x.len), 0.5).toFixed(0), 'timeUp%': p((x) => x.timeUp), 'suddenD%': p((x) => x.sd), 'self0%': self(0), 'self1%': self(1), 'crushed%': p((x) => x.deaths.some((d) => d.cause === 'crushed')), 'still>5s%': +(100 * S.filter((s) => s.max > 5).length / (S.length || 1)).toFixed(1), stillMax: +H.max(S.map((s) => s.max)).toFixed(0), 'still%': +(100 * H.sum(S.map((s) => s.tot)) / (H.sum(S.map((s) => s.alive)) || 1)).toFixed(0) }); });
  if (A.brief) { for (const t of T) console.log(t.cell.padEnd(36), 'win', [t.w0, t.w1, t.w2, t.w3].filter((v) => v !== undefined).join('/'), 'none', t.none, 'len', t.len, 'SD%', t['suddenD%'], 'self', t['self0%'] + '/' + t['self1%'], 'still>5', t['still>5s%'], 'still%', t['still%']); } else console.table(T);
  if (set === 'slots') for (const c of list) for (const sd of [false, true]) { const q = out[c.key].filter((x) => x.sd === sd); console.log(' ', c.key, sd ? 'reached sudden death' : 'ended before it', q.length, 'wins by slot', c.slots.map((_, i) => (100 * q.filter((x) => x.win === i).length / q.length).toFixed(1)).join('/'), sd ? '| by distance from the corner where the wall starts (same corner, across, down, opposite): ' + [0, 1, 2, 3].map((k) => (100 * q.filter((x) => x.win >= 0 && (x.win ^ x.crn) === k).length / q.length).toFixed(1)).join('/') : ''); }
  const B = {}; for (const r of all) for (const k in r.bad) { B[k] = B[k] || { rounds: 0, first: r.bad[k], who: r.lvs.join() }; B[k].rounds++; } console.log('invariants broken in', all.length, 'rounds:', Object.keys(B).length ? '' : 'none'); for (const k in B) console.log('  ', k, JSON.stringify(B[k]));
  const D = all.flatMap((r) => r.deaths.map((d) => ({ ...d, lv: r.lvs[d.i], seed: r.seed }))); for (const l of ['easy', 'normal', 'hard', 'simple', 'careful']) { const q = D.filter((d) => d.lv === l); if (q.length) { const c = (f) => (100 * q.filter(f).length / q.length).toFixed(0) + '%'; console.log('  deaths', l, q.length, 'own bomb', c((d) => d.self), 'crushed', c((d) => d.cause === 'crushed'), 'ill', c((d) => d.sick), 'first own bomb', c((d) => d.self && d.bombs <= 1), 'chained', c((d) => d.chained)); } }
  const st = all.flatMap((r) => Object.entries(r.still).map(([i, s]) => ({ ...s, lv: r.lvs[i], seed: r.seed, slots: r.lvs.join() }))).filter((s) => s.max > 5).sort((a, b) => b.max - a.max); console.log('  bots still >5 s:', st.length, st.slice(0, A.brief ? 2 : 5).map((s) => `${s.slots} seed ${s.seed} t${s.at} ${s.max.toFixed(0)}s ${JSON.stringify(s.why)}`).join('\n     '));
  console.log('  why still:', JSON.stringify(st.reduce((o, s) => { const k = (s.why.rem ? 'remote ' : '') + (s.why.act >= s.why.maxB ? 'no bombs left ' : 'has bombs ') + (s.why.sick || ''); o[k] = (o[k] || 0) + 1; return o; }, {})));
  console.log('  longest remote bomb', H.max(all.map((r) => r.remMax)).toFixed(1), 's; longest slide', H.max(all.map((r) => r.kickMax)).toFixed(1), 's; rounds that never ended', all.filter((r) => r.stuck).length);
  process.exit(0);
})();
