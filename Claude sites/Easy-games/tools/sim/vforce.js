// forced net / wall / ground / cap / serve situations. node vforce.js file
const { load, hold, FILES } = require('./harness'); const file = process.argv[2] || FILES.volley;
console.log(file);
for (const hz of [20, 30, 60, 144]) {
  const o = { pin: 0, pinWrong: 0, squeezeOut: 0, outMax: 0, nan: 0, capRest: 0, capSec: 0, landWrong: 0 }; let ex = null, n = 0;
  // A: ball dropped low between my blob and the net while I press into the net and jump
  for (let i = 0; i < 400; i++) { const g = load(file, i); g.api.setMode('duel'); g.api.start(); const p = g.api.players(), r = g.rnd; p[0].x = 300 + r() * 54; p[1].x = 700;
    const bx = 350 + r() * 32, by = 310 + r() * 40; g.api.force({ x: bx, y: by, vx: (r() - .5) * 300, vy: r() * 200 }); n++; let prev = { x: bx, y: by }, cr = false; const s0 = 0;
    const mx = g.M.max; const see = (b) => { if ((prev.x < 400) !== (b.x < 400) && Math.max(prev.y, b.y) > 300 && g.api.state === 'play') { if (!cr) { cr = true; if (!ex) ex = { seed: i, hz, from: [prev.x, prev.y].map((v) => +v.toFixed(1)), to: [b.x, b.y].map((v) => +v.toFixed(1)) }; } } prev = { x: b.x, y: b.y }; };
    g.M.max = (...a) => { if (a[0] === 1) see(g.api.ball()); return mx(...a); };
    for (let k = 0; k < 2 * hz && g.api.state === 'play'; k++) { hold(g, { KeyD: true, KeyW: k % (hz / 2) < hz / 8 }); g.frame(1 / hz); const b = g.api.ball(); if (g.api.state === 'play') see(b); }
    if (cr) o.pin++; }
  // B: ball between my blob and the left wall, blob pressing in and jumping
  for (let i = 0; i < 400; i++) { const g = load(file, i); g.api.setMode('duel'); g.api.start(); const p = g.api.players(), r = g.rnd; p[0].x = 60; g.api.force({ x: 12 + r() * 20, y: 300 + r() * 50, vx: (r() - .5) * 200, vy: r() * 200 }); let w = 0;
    for (let k = 0; k < 2 * hz && g.api.state === 'play'; k++) { hold(g, { KeyA: true, KeyW: k % (hz / 2) < hz / 8 }); g.frame(1 / hz); const b = g.api.ball(); w = Math.max(w, 12 - b.x); if (![b.x, b.y, b.vx, b.vy].every(Number.isFinite)) o.nan++; } if (w > .01) o.squeezeOut++; o.outMax = Math.max(o.outMax, +w.toFixed(1)); }
  // C: dropped exactly on the cap, dead centre, nobody near
  { const g = load(file, 1); g.api.setMode('duel'); g.api.start(); g.api.force({ x: 400, y: 200, vx: 0, vy: 0 }); while (g.api.state === 'play' && g.t < 120) g.frame(1 / hz); o.capSec = +g.t.toFixed(1); o.capRest = g.t >= 120; if (g.t < 120) o.capTo = g.api.players().map((p) => p.score).join('-'); }
  console.log(hz + ' Hz', JSON.stringify(o), ex ? JSON.stringify(ex) : '');
}
// D: serves. One serve per seed, everybody stands still, or CPU serves alone
for (const who of [0, 1]) for (const cpu of [false, true]) { if (cpu && !who) continue; const t = [], touches = []; let win = 0, over = 0, hop = 0, n = 0;
  for (let i = 0; i < 400; i++) { const g = load(file, i); g.api.setMode(cpu ? 'cpu' : 'duel'); g.api.start(); if ((g.api.ball().x < 400 ? 0 : 1) !== who) continue; n++; let c = 0, crossed = false; g.on.sfx = (k) => { if (k === 'place') c++; }; let sawAir = false;
    while (g.api.players()[0].score + g.api.players()[1].score === 0 && g.t < 60) { const st = g.api.state; g.frame(1 / 60); if (st === 'serve' && !g.api.players()[1].onGround) sawAir = true; if (g.api.state === 'play' && (g.api.ball().x < 400) !== (who === 0)) crossed = true; }
    if (sawAir) hop++; if (crossed) over++; if (g.api.players()[who].score) win++; t.push(g.t); touches.push(c); }
  const a = (x) => (x.reduce((p, q) => p + q, 0) / x.length).toFixed(1); console.log('serve by', who ? 'right' : 'left', cpu ? 'CPU, opponent idle' : 'nobody moves', { n, serverWinsPct: +(100 * win / n).toFixed(1), ballCrossedPct: +(100 * over / n).toFixed(1), meanSec: a(t), meanTouches: a(touches), hopsDuringHoldPct: +(100 * hop / n).toFixed(0) }); }
