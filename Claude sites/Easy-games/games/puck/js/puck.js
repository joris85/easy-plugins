'use strict';

/* Easy Puck, air hockey.

   The single most common bug in air hockey clones is tunnelling. At full speed
   the puck covers roughly 18 pixels per frame while a mallet is 60 across, so a
   frame-sized step can put it through a mallet or a wall without ever
   overlapping. Everything here runs on a fixed 4 millisecond internal step,
   independent of the frame rate.

   The second thing that matters is that a smash feels like a smash: the mallet's
   own velocity is added to the puck on contact, so shoving into it drives it
   much harder than letting it hit a stationary mallet. */

(function () {
  const W = 600, H = 900;
  const SUB = 0.004;                 // fixed physics step, seconds
  const MAX_PUSH = 1200;             // fastest mallet speed that counts, about twice the keyboard's

  const CFG = {
    puckR: 16,
    puckFriction: 0.28,              // per second, gentle
    puckMax: 1150,
    malletR: 30,
    malletSpeed: 540,
    wallBounce: 0.94,
    transfer: 0.62,
    goalMouth: 200,
    target: 7,
    serveDelay: 700
  };

  const SIDES = [
    { name: 'Blue', col: '#4da3ff', dark: '#1d61b8', light: '#a5d2ff' },   // bottom, player 1
    { name: 'Red',  col: '#ff4d5e', dark: '#c02637', light: '#ff8b96' }    // top, player 2 or CPU
  ];

  const LEVELS = {
    easy:   { react: 190, error: 75, speed: 330, aggression: 0.45, label: 'Easy' },
    normal: { react: 110, error: 70, speed: 430, aggression: 0.7,  label: 'Normal' },
    hard:   { react: 60,  error: 66, speed: 520, aggression: 0.9,  label: 'Hard' }
  };

  let mode = 'duel';                 // duel | cpu
  let level = 'normal';
  let state = 'menu';                // menu | serve | play | over
  let puck, mallets, serveTimer, serveTo, trail = [], particles = [];
  let lastGoal = 0;

  Shell.mount({
    name: 'Puck',
    width: W, height: H, max: 520, pad: 210,
    tools: ['sound', 'pause', 'help'],
    foot: Touch.available
      ? 'Each player drags with a thumb, one on each half &middot; with a keyboard: bottom <b>W A S D</b>, top <b>arrow keys</b>'
      : 'Bottom <b>W A S D</b> &middot; top <b>arrow keys</b> &middot; on a tablet each player drags with a thumb',
    rules: `
      <ul>
        <li>Knock the puck into the other goal. First to ${CFG.target}.</li>
        <li>Your mallet stays in your own half. That is the whole game: you cannot
            reach across to defend a shot you left open.</li>
        <li>Hitting the puck while moving adds your own speed to it, so drive
            through the puck rather than waiting for it.</li>
        <li>The puck slows very gradually, so a hard shot stays dangerous after
            bouncing off the side walls.</li>
      </ul>
      <p><b>Keys:</b> bottom player <b>W A S D</b>, top player the <b>arrow keys</b>.
         <b>R</b> twice restarts, <b>Escape</b> pauses.</p>
      <p>Best played on a tablet lying flat with a player on each side, each using
         one thumb. Both thumbs work at once.</p>`
  });

  // The rink is nearly white, and so is the shell's banner text.
  Shell.els.banner.style.color = '#1b2540';
  Shell.els.banner.style.textShadow = '0 0 14px rgba(255,255,255,.95)';

  Input.init();
  Input.claim(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR']);
  const ctx = Shell.ctx;

  const goalX1 = (W - CFG.goalMouth) / 2;
  const goalX2 = (W + CFG.goalMouth) / 2;

  /* ---------- setup ---------- */

  function makeMallet(i) {
    return {
      i, side: SIDES[i],
      x: W / 2, y: i === 0 ? H - 120 : 120,
      vx: 0, vy: 0, px: W / 2, py: i === 0 ? H - 120 : 120,
      score: 0, isCpu: i === 1 && mode === 'cpu',
      aim: { x: W / 2, y: 120 }, nextThink: 0, miss: 0, flash: 0
    };
  }

  function start() {
    mallets = [makeMallet(0), makeMallet(1)];
    for (const which of pointers.values()) mallets[which].dragging = true;    // a thumb still down keeps its new mallet
    trail = []; particles = [];
    serveTo = Math.random() < 0.5 ? 0 : 1;
    serve();
    Shell.hide();
    updateHud();
  }

  let restMs = 0;                   // how long the puck has gone nowhere in play
  let restAt = { x: 0, y: 0 };      // and where

  function serve(quiet) {
    puck = { x: W / 2, y: serveTo === 0 ? H * 0.66 : H * 0.34, vx: 0, vy: 0 };
    serveTimer = CFG.serveDelay;
    restMs = 0;
    state = 'serve';
    // The puck used to appear and fire with no warning at all. After a goal
    // the "scores" banner is the warning, and this one must not replace it.
    if (!quiet) Shell.banner('Serve');
    trail = [];
  }

  /* ---------- simulation ---------- */

  function update(dt) {
    // The goal burst and the mallet glow fade through the serve and the final
    // card too; they used to freeze in mid-air until the puck was live again.
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    if (mallets) for (const m of mallets) m.flash = Math.max(0, m.flash - dt * 4);

    if (state !== 'play' && state !== 'serve') return;

    if (state === 'serve') {
      serveTimer -= dt * 1000;
      moveMallets(dt);
      seenMallets();
      if (serveTimer <= 0) {
        state = 'play';
        const ang = (serveTo === 0 ? -1 : 1) * (Math.PI / 2) + (Math.random() - 0.5) * 1.2;
        puck.vx = Math.cos(ang) * 240;
        puck.vy = Math.sin(ang) * 240;
      }
      return;
    }

    moveMallets(dt);

    // Fixed physics step, so behaviour does not change with frame rate.
    let acc = dt;
    while (acc > 0) {
      const step = Math.min(SUB, acc);
      acc -= step;
      stepPuck(step, 1 - acc / dt);
      if (state !== 'play') return;
    }
    seenMallets();

    trail.push({ x: puck.x, y: puck.y });
    if (trail.length > 14) trail.shift();
  }

  /** Remember where the puck last saw each mallet. */
  function seenMallets() {
    for (const m of mallets) { m.px = m.x; m.py = m.y; }
  }

  function moveMallets(dt) {
    for (const m of mallets) {
      if (m.isCpu) {
        cpuMove(m, dt);
      } else if (!m.dragging) {
        let dx = 0, dy = 0;
        if (m.i === 0) {
          if (Input.held('KeyA')) dx -= 1;
          if (Input.held('KeyD')) dx += 1;
          if (Input.held('KeyW')) dy -= 1;
          if (Input.held('KeyS')) dy += 1;
        } else {
          if (Input.held('ArrowLeft')) dx -= 1;
          if (Input.held('ArrowRight')) dx += 1;
          if (Input.held('ArrowUp')) dy -= 1;
          if (Input.held('ArrowDown')) dy += 1;
        }
        const len = Math.hypot(dx, dy) || 1;
        m.x += dx / len * CFG.malletSpeed * dt;
        m.y += dy / len * CFG.malletSpeed * dt;
      }

      confine(m);
      // Velocity is how far it moved since the puck last saw it (px, py), which
      // for a dragged mallet happened between frames. Reading px here at the top
      // gave a thumb or a mouse no speed at all. A drag has no speed limit, so
      // what it can pass on is capped.
      m.vx = (m.x - m.px) / Math.max(dt, 0.0001);
      m.vy = (m.y - m.py) / Math.max(dt, 0.0001);
      const v = Math.hypot(m.vx, m.vy);
      if (v > MAX_PUSH) { m.vx *= MAX_PUSH / v; m.vy *= MAX_PUSH / v; }
    }
  }

  function confine(m) {
    m.x = clamp(m.x, CFG.malletR, W - CFG.malletR);
    if (m.i === 0) m.y = clamp(m.y, H / 2 + CFG.malletR, H - CFG.malletR);
    else m.y = clamp(m.y, CFG.malletR, H / 2 - CFG.malletR);
  }

  function stepPuck(dt, frac) {
    puck.x += puck.vx * dt;
    puck.y += puck.vy * dt;

    // Gentle exponential drag.
    const decay = Math.exp(-CFG.puckFriction * dt);
    puck.vx *= decay;
    puck.vy *= decay;

    // Side walls.
    if (puck.x - CFG.puckR < 0) { puck.x = CFG.puckR; puck.vx = -puck.vx * CFG.wallBounce; wallHit(); }
    if (puck.x + CFG.puckR > W) { puck.x = W - CFG.puckR; puck.vx = -puck.vx * CFG.wallBounce; wallHit(); }

    // Ends: a goal only counts inside the mouth, otherwise it is a wall.
    const inMouth = puck.x > goalX1 && puck.x < goalX2;
    if (puck.y - CFG.puckR < 0) {
      if (inMouth) { goal(0); return; }
      puck.y = CFG.puckR; puck.vy = -puck.vy * CFG.wallBounce; wallHit();
    }
    if (puck.y + CFG.puckR > H) {
      if (inMouth) { goal(1); return; }
      puck.y = H - CFG.puckR; puck.vy = -puck.vy * CFG.wallBounce; wallHit();
    }

    for (const m of mallets) hitMallet(m, frac);

    const sp = Math.hypot(puck.vx, puck.vy);
    if (sp > CFG.puckMax) { puck.vx = puck.vx / sp * CFG.puckMax; puck.vy = puck.vy / sp * CFG.puckMax; }

    // A puck that goes nowhere: dead on the centre line out of the CPU's reach,
    // or held in a corner, where it still reads as moving. After three seconds
    // it is re-served to whoever's half it is in.
    if (Math.hypot(puck.x - restAt.x, puck.y - restAt.y) > CFG.puckR) { restAt = { x: puck.x, y: puck.y }; restMs = 0; }
    restMs += dt * 1000;
    if (restMs > 3000) { serveTo = puck.y > H / 2 ? 0 : 1; serve(); }
  }

  let lastWallSound = 0, lastHitSound = 0;
  function wallHit() {
    const now = performance.now();
    if (now - lastWallSound > 60) { Sfx.tick(false); lastWallSound = now; }
  }

  function hitMallet(m, frac) {
    // The mallet sweeps from where it was to where it is across the frame's
    // steps, so a fast thumb cannot jump over the puck or land on its far side.
    const mx = m.px + (m.x - m.px) * frac, my = m.py + (m.y - m.py) * frac;
    const dx = puck.x - mx, dy = puck.y - my;
    const d = Math.hypot(dx, dy);
    const minD = CFG.puckR + CFG.malletR;
    if (d >= minD || d === 0) return;

    const nx = dx / d, ny = dy / d;
    const tx = mx + nx * minD, ty = my + ny * minD;      // where the push would put it
    // Against a wall or the other mallet the puck has nowhere to go. Pushing it
    // anyway left it inside the mallet for good: 6000 hits in 20 seconds and no
    // re-serve. The mallet gives way instead, and the puck squirts out sideways.
    const o = mallets[1 - m.i];
    const inMouth = tx > goalX1 && tx < goalX2;
    const blocked = tx < CFG.puckR || tx > W - CFG.puckR ||
      (!inMouth && (ty < CFG.puckR || ty > H - CFG.puckR)) ||
      Math.hypot(tx - o.x, ty - o.y) < minD - 0.5;
    if (blocked) {
      m.x = puck.x - nx * minD;
      m.y = puck.y - ny * minD;
      confine(m);
      m.px = m.x; m.py = m.y;
    } else {
      puck.x = tx; puck.y = ty;
    }

    // Reflect the component along the contact normal, then add the mallet's push.
    const dot = puck.vx * nx + puck.vy * ny;
    if (dot < 0) {
      puck.vx -= 2 * dot * nx;
      puck.vy -= 2 * dot * ny;
    }
    puck.vx += m.vx * CFG.transfer;
    puck.vy += m.vy * CFG.transfer;

    // Never let it sit dead against a mallet.
    const sp = Math.hypot(puck.vx, puck.vy);
    if (sp < 150) { puck.vx = nx * 190; puck.vy = ny * 190; }

    if (blocked) {
      // Sideways along the wall, the way it was already sliding or else
      // toward the middle of the table.
      const sx = -ny, sy = nx;
      const vt = puck.vx * sx + puck.vy * sy;
      if (Math.abs(vt) < 260) {
        const s = Math.abs(vt) > 20 ? Math.sign(vt)
          : (sx * (W / 2 - puck.x) + sy * (H / 2 - puck.y) >= 0 ? 1 : -1);
        puck.vx += (s * 260 - vt) * sx;
        puck.vy += (s * 260 - vt) * sy;
      }
    }

    m.flash = 1;
    const now = performance.now();
    if (now - lastHitSound > 60) { Sfx.place(); lastHitSound = now; }
  }

  function goal(scorer) {
    mallets[scorer].score++;
    lastGoal = performance.now();
    if (mode === 'cpu' && scorer === 0) Sfx.pickup(); else Sfx.boom();
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * 6.283, s = 60 + Math.random() * 260;
      particles.push({ x: puck.x, y: clamp(puck.y, 0, H), vx: Math.cos(a) * s, vy: Math.sin(a) * s,
                       life: 0.4 + Math.random() * 0.4, max: 0.8, size: 2 + Math.random() * 3,
                       col: mallets[scorer].side.col });
    }
    Shell.banner(mallets[scorer].side.name + ' scores');
    updateHud();
    serveTo = scorer === 0 ? 1 : 0;
    if (mallets[scorer].score >= CFG.target) over(mallets[scorer]);
    else serve(true);
  }

  function over(winner) {
    state = 'over';
    trail = [];
    Sfx.win();
    if (mode === 'cpu' && winner.i === 0) Scores.submit('puck', mallets[0].score - mallets[1].score, { variant: level });
    Shell.gameOverCard({
      title: mode === 'cpu'
        ? (winner.i === 0 ? 'You win' : 'The CPU wins')
        : winner.side.name + ' wins',
      scoreLabel: 'Final score',
      score: mallets[0].score + ' - ' + mallets[1].score,
      best: mode === 'cpu' ? Scores.label('puck', level, (b) => 'won by ' + b) : null,
      buttons: [{ label: 'Play again', act: 'again', primary: true }, { label: 'Menu', act: 'menu' }]
    });
  }

  /* ---------- cpu ---------- */

  function cpuMove(m, dt) {
    const lv = LEVELS[level];
    const now = Loop.time * 1000;          // game time: a pause does not count as thinking

    if (now >= m.nextThink) {
      m.nextThink = now + lv.react;
      const px = puck.x + puck.vx * 0.1, py = puck.y + puck.vy * 0.1;   // where it is about to be
      let x, y;

      if (state === 'serve' || py > H / 2 - 10) {
        // Out of reach, or not live yet: stand in front of the goal. Never go
        // near the puck before the serve: it was knocked straight into our own net.
        // One misjudgement per visit: rolled every think it just averages out.
        m.miss = (Math.random() - 0.5) * 2 * lv.error;
        x = W / 2 + (puck.x - W / 2) * 0.4; y = 86;
      } else if (puck.y < m.y + 10) {
        // It is behind us. Hitting it from here is an own goal, so go round
        // it: sideways first when it is in the way, then back above it.
        const inTheWay = Math.abs(puck.x - m.x) < CFG.malletR * 1.7;
        x = inTheWay ? puck.x + (puck.x < W / 2 ? 1 : -1) * CFG.malletR * 2.4 : m.x;
        y = puck.y - CFG.malletR * 2;
      } else if (puck.vy < -260) {
        // A shot: get in its way on the goal line, off the side wall if need be.
        x = puck.x + puck.vx * (m.y - puck.y) / puck.vy;
        x = (x < 0 ? -x : x > W ? 2 * W - x : x) + m.miss; y = 86;
      } else {
        // Ours to play: line up behind it, then drive through it at the side of
        // the goal the other player is not covering.
        const gx = W / 2 + (mallets[0].x < W / 2 ? 65 : -65) + m.miss * 0.5 - px, gy = H - py;
        const gd = Math.hypot(gx, gy), ux = gx / gd, uy = gy / gd;
        const lined = Math.hypot(px - ux * 50 - m.x, py - uy * 50 - m.y) < 30;
        const swing = lined && Math.random() < lv.aggression ? 90 : -50;
        x = px + ux * swing; y = py + uy * swing;
      }
      m.aim = { x: clamp(x, CFG.malletR, W - CFG.malletR), y: clamp(y, CFG.malletR, H / 2 - CFG.malletR) };
    }

    const dx = m.aim.x - m.x, dy = m.aim.y - m.y;
    const d = Math.hypot(dx, dy);
    if (d > 3) {
      m.x += dx / d * Math.min(lv.speed * dt, d);
      m.y += dy / d * Math.min(lv.speed * dt, d);
    }
  }

  /* ---------- touch: two thumbs at once ---------- */

  const pointers = new Map();
  const wrap = Shell.els.stageWrap;

  function pointerToTable(e) {
    const r = wrap.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H };
  }

  wrap.addEventListener('pointerdown', (e) => {
    // A press on a card button is not a drag: capturing it kills the click.
    if (state === 'menu' || (e.target.closest && e.target.closest('#overlay, #touchpad'))) return;
    const p = pointerToTable(e);
    const which = p.y > H / 2 ? 0 : 1;
    const m = mallets[which];
    if (m.isCpu) return;
    pointers.set(e.pointerId, which);
    m.dragging = true;
    wrap.setPointerCapture(e.pointerId);
  });

  wrap.addEventListener('pointermove', (e) => {
    const which = pointers.get(e.pointerId);
    if (which === undefined || Loop.paused) return;
    const p = pointerToTable(e);
    mallets[which].x = p.x;
    mallets[which].y = p.y;
    confine(mallets[which]);
  });

  const release = (e) => {
    const which = pointers.get(e.pointerId);
    if (which === undefined) return;
    pointers.delete(e.pointerId);
    mallets[which].dragging = [...pointers.values()].includes(which);    // a second finger in the same half may still be down
  };
  wrap.addEventListener('pointerup', release);
  wrap.addEventListener('pointercancel', release);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR' && !e.repeat && state !== 'menu')
      Shell.askRestart(state !== 'over' && mallets[0].score + mallets[1].score > 0, start);
  });

  /* ---------- drawing ---------- */

  function draw() {
    ctx.fillStyle = '#eef2fa';
    ctx.fillRect(0, 0, W, H);

    // Rink markings.
    ctx.strokeStyle = '#c3cee2';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 90, 0, 6.283);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 12, 0, 6.283);
    ctx.fillStyle = '#c3cee2';
    ctx.fill();

    for (const [i, y] of [[1, 0], [0, H]]) {
      ctx.strokeStyle = SIDES[i].col;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(goalX1, y === 0 ? 5 : H - 5);
      ctx.lineTo(goalX2, y === 0 ? 5 : H - 5);
      ctx.stroke();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = SIDES[i].col;
      ctx.fillRect(goalX1, y === 0 ? 0 : H - 70, CFG.goalMouth, 70);
      ctx.globalAlpha = 1;
    }

    ctx.strokeStyle = '#aab6d4';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, W - 6, H - 6);

    for (let i = 0; i < trail.length; i++) {
      const t = i / trail.length;
      ctx.globalAlpha = t * 0.25;
      ctx.fillStyle = '#2b3550';
      ctx.beginPath();
      ctx.arc(trail[i].x, trail[i].y, CFG.puckR * (0.4 + t * 0.6), 0, 6.283);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.col;
      ctx.fillRect(p.x, p.y, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    if (mallets) for (const m of mallets) drawMallet(m);
    if (puck) drawPuck();

    // Scores, one at each end, oriented for the player sitting there.
    if (mallets) {
      ctx.save();
      ctx.font = '800 60px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = SIDES[0].col;
      ctx.fillText(mallets[0].score, W - 60, H / 2 + 70);
      ctx.translate(60, H / 2 - 70);
      ctx.rotate(Math.PI);
      ctx.fillStyle = SIDES[1].col;
      ctx.fillText(mallets[1].score, 0, 0);
      ctx.restore();
    }
  }

  function drawMallet(m) {
    ctx.fillStyle = 'rgba(0,0,0,.16)';
    ctx.beginPath();
    ctx.ellipse(m.x, m.y + 5, CFG.malletR, CFG.malletR * 0.85, 0, 0, 6.283);
    ctx.fill();

    if (m.flash > 0) { ctx.shadowColor = m.side.col; ctx.shadowBlur = 26 * m.flash; }
    const g = ctx.createRadialGradient(m.x - 8, m.y - 10, 4, m.x, m.y, CFG.malletR);
    g.addColorStop(0, m.side.light);
    g.addColorStop(0.6, m.side.col);
    g.addColorStop(1, m.side.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(m.x, m.y, CFG.malletR, 0, 6.283);
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = 'rgba(255,255,255,.55)';
    ctx.beginPath();
    ctx.arc(m.x, m.y, CFG.malletR * 0.42, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = m.side.dark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(m.x, m.y, CFG.malletR * 0.42, 0, 6.283);
    ctx.stroke();
  }

  function drawPuck() {
    ctx.fillStyle = 'rgba(0,0,0,.2)';
    ctx.beginPath();
    ctx.ellipse(puck.x, puck.y + 4, CFG.puckR, CFG.puckR * 0.9, 0, 0, 6.283);
    ctx.fill();
    const g = ctx.createRadialGradient(puck.x - 5, puck.y - 6, 2, puck.x, puck.y, CFG.puckR);
    g.addColorStop(0, '#4a5573');
    g.addColorStop(1, '#171d2c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(puck.x, puck.y, CFG.puckR, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(puck.x, puck.y, CFG.puckR * 0.6, 0, 6.283);
    ctx.stroke();
  }

  function updateHud() {
    Shell.readouts([
      { label: mode === 'cpu' ? 'You' : 'Blue', value: mallets ? mallets[0].score : 0, accent: true },
      { label: mode === 'cpu' ? 'CPU' : 'Red', value: mallets ? mallets[1].score : 0 },
      { label: 'First to', value: CFG.target }
    ]);
    Shell.status((mallets ? mallets[0].score : 0) + ' - ' + (mallets ? mallets[1].score : 0),
      mode === 'cpu' ? 'vs CPU ' + LEVELS[level].label : 'two players');
  }

  /* ---------- menu ---------- */

  function showMenu() {
    state = 'menu';
    mallets = [makeMallet(0), makeMallet(1)];
    puck = { x: W / 2, y: H / 2, vx: 0, vy: 0 };
    trail = []; particles = [];
    Shell.status('', '');
    Shell.readouts([{ label: 'Best win vs ' + LEVELS[level].label + ' CPU', value: Scores.label('puck', level, (b) => 'by ' + b) }]);
    Shell.startCard({
      blurb: 'Keep it out of your goal. Your mallet never leaves your half.',
      extra: `<div class="rowBetween"><span>Opponent</span><div class="seg">
          <button data-act="mode" data-m="duel" class="${mode === 'duel' ? 'on' : ''}">Two players</button>
          <button data-act="mode" data-m="cpu" class="${mode === 'cpu' ? 'on' : ''}">CPU</button>
        </div></div>
        ${mode === 'cpu' ? `<div class="rowBetween"><span>Difficulty</span><div class="seg">${
          Object.keys(LEVELS).map((k) => `<button data-act="level" data-k="${k}" class="${level === k ? 'on' : ''}">${LEVELS[k].label}</button>`).join('')
        }</div></div>` : ''}
        <div class="rowBetween"><span>Bottom player</span><b style="color:var(--text)">W A S D or drag</b></div>
        <div class="rowBetween"><span>Top player</span><b style="color:var(--text)">${mode === 'cpu' ? 'CPU' : 'Arrows or drag'}</b></div>`,
      buttons: [{ label: 'Play', act: 'again', primary: true }]
    });
  }

  Shell.on({
    again: () => start(),
    menu: () => showMenu(),
    mode: (el) => { mode = el.dataset.m; showMenu(); },
    level: (el) => { level = el.dataset.k; showMenu(); }
  });

  Loop.start(update, draw, { pauseOnHide: false });
  showMenu();

  window.EasyPuck = {
    get state() { return state; },
    puck: () => puck, mallets: () => mallets,
    start, update, serve, goal,
    setMode(m, l) { mode = m; if (l) level = l; },
    force(p) { Object.assign(puck, p); state = 'play'; },
    cfg: CFG, dims: { W, H, goalX1, goalX2 }
  };
})();
