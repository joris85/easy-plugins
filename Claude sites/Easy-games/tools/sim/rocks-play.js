'use strict';
// node rocks-play.js [--n=300] [--hz=60] [--model=careful] : scores, waves, death causes, fairness, saucer, pace
const H = require('./h'), A = H.args(), W = 860, HH = 620, CAP = 1800;
// the wrap period is read from the live dist(): W once the field wraps at its edges, W + 60 before that
let PW = 0, PH = 0; { const d = H.load('rocks', 1).api.dist; PW = d({ x: 0, y: 0 }, { x: W - 1, y: 0 }) < 2 ? W : W + 60; PH = PW === W ? HH : HH + 60; }
const COPIES = PW === W;      // that version also draws rocks and the ship on both sides of an edge
const wd = (d, p) => { d %= p; return d > p / 2 ? d - p : d < -p / 2 ? d + p : d; };
const norm = (d) => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const K = { l: 'ArrowLeft', r: 'ArrowRight', u: 'ArrowUp', f: 'Space', j: 'ShiftLeft' };
function careful(o) { return () => {
  const see = H.delayed(o.react); let next = 0;
  return (g) => {
    const sh = g.api.ship(), S = g.api.saucer(); const v = see(g.t, { r: g.api.rocks().map((r) => ({ x: r.x, y: r.y, vx: r.vx, vy: r.vy, r: r.r, ref: r })).concat(S ? [{ x: S.x, y: S.y, vx: S.vx, vy: S.vy, r: S.r, sc: 1 }] : []), b: g.api._sb().map((b) => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, r: 2, b: 1 })) });
    if (g.t < next) return; next = g.t + 0.05; g.key(K.j, false);
    const lag = o.react / 1000, all = v.r.concat(v.b).map((q) => { const dx = wd(q.x + q.vx * lag - sh.x, PW), dy = wd(q.y + q.vy * lag - sh.y, PH), rx = q.vx - sh.vx, ry = q.vy - sh.vy, vv = rx * rx + ry * ry || 1, t = Math.max(0, -(dx * rx + dy * ry) / vv), miss = Math.hypot(dx + rx * t, dy + ry * t); return Object.assign(q, { dx, dy, rx, ry, d: Math.hypot(dx, dy), tca: t, miss: miss - q.r - 12 }); });
    let danger = null; for (const q of all) if (q.miss < 8 && q.tca < 1.6 && (!danger || q.tca < danger.tca)) danger = q;
    let tgt = null, bs = 1e9; for (const q of all) if (!q.b) { const s = (q.miss < 15 ? q.tca * 150 : 500 + q.d) - (q.sc ? 200 : 0); if (q.d < 620 && s < bs) { bs = s; tgt = q; } }
    let want = sh.ang, thrust = false, fire = false; const sp = Math.hypot(sh.vx, sh.vy);
    if (o.hyper && danger && danger.tca < 0.22 && danger.miss < -4) { g.key(K.j, true); }
    if (danger && (danger.b || danger.tca < 0.75) && !(danger.r < 20 && !danger.b && Math.abs(norm(Math.atan2(danger.dy, danger.dx) - sh.ang)) < 0.2)) {
      // sideways out of its path, the side that needs least turning
      const a = Math.atan2(danger.ry, danger.rx), c1 = a + Math.PI / 2, c2 = a - Math.PI / 2, px = danger.dx + danger.rx * danger.tca, py = danger.dy + danger.ry * danger.tca, away = Math.atan2(-py, -px);
      want = Math.abs(norm(c1 - sh.ang)) - (Math.abs(norm(c1 - away)) < 1 ? 0.7 : 0) < Math.abs(norm(c2 - sh.ang)) - (Math.abs(norm(c2 - away)) < 1 ? 0.7 : 0) ? c1 : c2; thrust = Math.abs(norm(want - sh.ang)) < 0.7; fire = tgt && Math.abs(norm(Math.atan2(tgt.dy, tgt.dx) - sh.ang)) < 0.15;
    } else if (sp > 130 && !(danger && danger.tca < 1.6)) { want = Math.atan2(-sh.vy, -sh.vx); thrust = Math.abs(norm(want - sh.ang)) < 0.3; }
    else if (tgt) { let t = tgt.d / 560; for (let i = 0; i < 3; i++) t = Math.hypot(tgt.dx + tgt.rx * t, tgt.dy + tgt.ry * t) / 560; const ax = tgt.dx + tgt.rx * t, ay = tgt.dy + tgt.ry * t; want = Math.atan2(ay, ax) + (g.rnd() - 0.5) * 2 * o.err; fire = Math.abs(norm(want - sh.ang)) < Math.max(0.05, tgt.r / Math.max(60, tgt.d)) && t < 1.1; }
    const d = norm(want - sh.ang); g.hold({ [K.l]: d < -0.08, [K.r]: d > 0.08, [K.u]: thrust, [K.f]: fire });
  };
}; }
const models = { spinner: () => (g) => g.hold({ [K.l]: 1, [K.f]: 1 }), careful: careful({ react: 220, err: 0.05 }), hyper: careful({ react: 220, err: 0.05, hyper: true }), casual: careful({ react: 380, err: 0.16 }) };
function game(model, seed, hz = 60, hook) {
  const dt = 1 / hz, g = H.load('rocks', seed), r = { seed, deaths: [], waves: [], sauc: [], jumps: 0, fails: 0, landIn: 0, spawnNear: [], bulletShots: 0 };
  let ev = null, snap, waveAt = 0, spawnAt = 0, die = false, jf = false, cur = null, preShip = null, prevState = 'x', idleWave = 0, sbMax = 0;
  g.on.sfx = (k) => { if (k === 'die') die = true; if (k === 'kick') r.jumps++; if (k === 'win') r.extra = (r.extra || 0) + 1; };
  g.on.banner = (t) => { if (t === 'Jump failed') jf = true; };
  g.api.start(); const think = models[model](); const nearCheck = () => { const s = g.api.ship(); let m = 1e9; for (const q of g.api.rocks()) m = Math.min(m, Math.hypot(wd(q.x - s.x, PW), wd(q.y - s.y, PH)) - q.r); return m; };
  let wave = 1; r.waves.push({ t: 0, near: nearCheck(), n: g.api.rocks().length });
  while (g.api.state !== 'over' && g.t < CAP) {
    if (g.api.state === 'play') think(g);
    snap = { rocks: g.api.rocks().map((q) => ({ q, x: q.x, y: q.y })), saucer: g.api.saucer(), sb: g.api._sb().slice(), wave: g.api.wave, st: g.api.state, x: g.api.ship().x, y: g.api.ship().y, jumps: r.jumps }; die = jf = false;
    g.frame(dt); const s = g.api.ship(), sc = g.api.saucer();
    if (die) {
      const live = new Set(g.api.rocks()), hitR = snap.rocks.map((o) => o.q).filter((q) => !live.has(q)).map((q) => ({ q, d: Math.hypot(wd(q.x - s.x, PW), wd(q.y - s.y, PH)) - q.r })).sort((a, b) => a.d - b.d)[0];
      let c = 'shot', obj = null; if (jf) { c = 'failed jump'; r.fails++; } else if (hitR && hitR.d < 40 && hitR.q.r + 8.4 + 1 > hitR.d + hitR.q.r) { c = 'rock ' + hitR.q.kind; obj = hitR.q; } else if (snap.saucer && !sc) { c = 'saucer body'; obj = snap.saucer; }
      if (c === 'shot') { let bd = 1e9; for (const b of g.api._sb()) { const d = Math.hypot(wd(b.x - s.x, PW), wd(b.y - s.y, PH)); if (d < bd) { bd = d; obj = Object.assign({ r: 3 }, b); } } }
      const raw = obj && Math.hypot(obj.x - s.x, obj.y - s.y), unseen = obj && (COPIES ? (() => { const cx = s.x + wd(obj.x - s.x, PW), cy = s.y + wd(obj.y - s.y, PH); if (/rock/.test(c)) return cx < -obj.r || cx > W + obj.r || cy < -obj.r || cy > HH + obj.r; if (c === 'saucer body') return obj.x < -obj.r * 2 || obj.x > W + obj.r * 2; return raw > 20 && s.x > 20 && s.x < W - 20 && s.y > 20 && s.y < HH - 20; })() : raw > obj.r + 13 || obj.x + obj.r < 0 || obj.x - obj.r > W || obj.y + obj.r < 0 || obj.y - obj.r > HH), shipOff = s.x < -8 || s.x > W + 8 || s.y < -8 || s.y > HH + 8;
      r.deaths.push({ c, t: g.t, unseen: !!unseen, shipOff, sinceSpawn: g.t - spawnAt, sinceWave: g.t - waveAt, small: snap.saucer && snap.saucer.small, wave: g.api.wave, sinceJump: r.jumpAt ? g.t - r.jumpAt : 99, x: s.x | 0, y: s.y | 0 });
    }
    if (r.jumps > snap.jumps && !jf) { r.jumpAt = g.t; if (nearCheck() < 8.4) r.landIn++; }
    if (snap.st === 'dead' && g.api.state === 'play') { spawnAt = g.t; const sb = g.api._sb().map((b) => Math.hypot(b.x - s.x, b.y - s.y)); r.spawnNear.push({ rock: nearCheck(), shot: Math.min(1e9, ...sb), sauc: sc ? Math.hypot(sc.x - s.x, sc.y - s.y) : 1e9 }); }
    if (g.api.wave !== snap.wave) { waveAt = g.t; r.waves.push({ t: g.t, near: nearCheck(), n: g.api.rocks().length }); }
    if (sc && sc !== cur) { cur = sc; r.sauc.push({ small: sc.small, t: g.t, life: 0, score: g.api.score }); }
    if (sc) r.sauc[r.sauc.length - 1].life = g.t - r.sauc[r.sauc.length - 1].t;
    if (!g.api.rocks().length && sc) idleWave += dt; if (hook) hook(g, dt, snap);
  }
  r.score = g.api.score; r.wave = g.api.wave; r.len = g.t; r.cap = g.api.state !== 'over'; r.idleWave = idleWave; r.extra = r.extra || 0; return r;
}
module.exports = { game, models };
if (require.main === module) (async () => {
  const list = (A.model ? [A.model] : Object.keys(models)).map((m) => ({ key: m })), n = process.argv.some((a) => /--n=/.test(a)) ? A.n : 300;
  const out = await H.cells(__filename, list, n, A.seed * 100000, (c, s) => game(c.key, s, A.hz), 5);
  console.log('rocks hz', A.hz, 'n', n, H.stamps['rocks.js']);
  console.table(list.map((c) => { const r = out[c.key]; return { model: c.key, mean: H.mean(r.map((x) => x.score)) | 0, median: H.quant(r.map((x) => x.score), 0.5), best: H.max(r.map((x) => x.score)), wave: +H.mean(r.map((x) => x.wave)).toFixed(1), waveMax: H.max(r.map((x) => x.wave)), secs: H.mean(r.map((x) => x.len)) | 0, medSecs: H.quant(r.map((x) => x.len), 0.5) | 0, capped: r.filter((x) => x.cap).length, jumps: +H.mean(r.map((x) => x.jumps)).toFixed(1), landInRock: H.sum(r.map((x) => x.landIn)), idleWave: +H.mean(r.map((x) => x.idleWave)).toFixed(1) }; }));
  for (const c of list) { const D = out[c.key].flatMap((x) => x.deaths.map((d) => Object.assign(d, { seed: x.seed }))), h = {}; for (const d of D) h[d.c] = (h[d.c] || 0) + 1; const pc = (f) => { const q = D.filter(f); return (100 * q.length / D.length).toFixed(1) + '%' + (q[0] ? ' (seed ' + q[0].seed + ' t' + q[0].t.toFixed(1) + ' ' + q[0].c + ')' : ''); };
    console.log(c.key, 'deaths', D.length, JSON.stringify(Object.fromEntries(Object.entries(h).map(([k, v]) => [k, (100 * v / D.length).toFixed(1) + '%']))));
    console.log('   unseen (across seam / off canvas):', pc((d) => d.unseen), '| ship itself off canvas:', pc((d) => d.shipOff), '| <1s after invulnerability ends:', pc((d) => d.t > 5 && d.sinceSpawn < 3.2), '| <1s after new wave:', pc((d) => d.sinceWave < 1 && d.t > 3), '| <0.5s after jump:', pc((d) => d.sinceJump < 0.5));
    const sp = out[c.key].flatMap((x) => x.spawnNear); console.log('   respawns', sp.length, 'rock edge <20px', sp.filter((x) => x.rock < 20).length, 'saucer shot <60px', sp.filter((x) => x.shot < 60).length, 'saucer <80px', sp.filter((x) => x.sauc < 80).length);
    const wv = out[c.key].flatMap((x) => x.waves.slice(1).map((w) => ({ ...w, seed: x.seed }))); console.log('   new waves', wv.length, 'rock edge <120px of ship', wv.filter((w) => w.near < 120).length, 'overlapping', wv.filter((w) => w.near < 8.4).length);
    const pace = {}; out[c.key].forEach((x) => x.waves.forEach((w, i) => { const e = x.waves[i + 1]; if (e) (pace[i + 1] = pace[i + 1] || []).push(e.t - w.t); })); console.log('   secs per wave', Object.entries(pace).slice(0, 14).map(([k, v]) => k + ':' + H.mean(v).toFixed(0) + '(n' + v.length + ')').join(' '));
    const dpw = {}; D.forEach((d) => { dpw[d.wave] = (dpw[d.wave] || 0) + 1; }); console.log('   deaths per wave played', Object.keys(dpw).slice(0, 14).map((k) => k + ':' + (dpw[k] / out[c.key].filter((x) => x.wave >= k).length).toFixed(2)).join(' '));
    for (const sm of [false, true]) { const S = out[c.key].flatMap((x) => x.sauc.filter((s) => s.small === sm)); console.log('  ', sm ? 'small' : 'large', 'saucers', S.length, 'per min', (S.length / (H.sum(out[c.key].map((x) => x.len)) / 60)).toFixed(2), 'life s', H.mean(S.map((s) => s.life)).toFixed(1), 'max', H.max(S.map((s) => s.life)).toFixed(1), 'ship kills', D.filter((d) => (d.c === 'shot' || d.c === 'saucer body') && d.small === sm).length); } }
  process.exit(0);
})();
