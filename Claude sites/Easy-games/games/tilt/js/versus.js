'use strict';

/* Easy Tilt - two players, one keyboard.

   Two ordinary eight-column boards sit side by side, and the rules engine has
   been told they are neighbours. Everything local - matching, flooding, the
   zaps, capacity, losing - happens inside one board exactly as it does in the
   single player game and needed no change at all.

   What crosses is a THROW. The two fields are treated as a single closed ring of
   sixteen columns, so tipping your own see-saw hard enough hurls a marble out of
   your field and into theirs. There is no separate "send garbage" button: the
   attack IS the balance rule, reaching across the gap. Which means the way to
   hurt your opponent is the same skill as keeping your own board alive, and a
   careless drop can arm them by accident.

   The engine resolves each drop instantly and returns an ordered event list,
   every event stamped with the board it happened on. Each side has its own
   animation queue, so the two boards animate at the same time and a press is
   only held back while the presser's OWN board is still moving - including a
   throw on its way to them that has not landed yet. A throw's landing waits for
   the launch on the other board to finish, so the flight stays one path. */

(function () {
  const R = TiltRules;
  const V = TiltRender;
  const G = V.G;
  const K = R.KIND;

  const GAP = 56;                                  // the space the attacks fly across
  const ORIGIN = [0, G.W + GAP];
  const CANVAS_W = G.W * 2 + GAP;
  /* A strip above both boards for each player's name, score and level. Drawn
     on the board they sat on top of the depot marbles. */
  const TOP = 30;

  /* The height thrown marbles travel at, shared by the launch and the landing. */
  const TRAVEL_LANE = G.ceilingY + 2;

  /* Seconds each event holds its board, the same as the solo game. land and
     launch are only fallbacks: durationOf() times those by distance. */
  const DUR = {
    land: 0.36, launch: 0.40, tilt: 0.18, clear: 0.34,
    merge: 0.30, blast: 0.28, wrap: 0.01, cross: 0.01, tint: 0.18,
    jokerise: 0.18, level: 0.35, overflow: 0.60,
    starclear: 0.90, arm: 0.20, cascadeCapped: 0.01, reload: 0.01, fizzle: 0.20,
    earn: 0.40, inert: 0.18, tower: 0.45, twister: 0.50,
    level0: 0.25, blocked: 0.30, blackout: 0.40, darken: 0.30
  };

  /** The catalogue name of a kind, for the flashes that say what arrived. */
  const nameOf = (kind) => { const r = V.MARBLE_INFO.find((x) => x[0] === kind); return r ? r[1] : kind; };

  /* The two modes are the manual's two modes, and they differ in more than the
     marble that crosses. Arcade is survival: the last player standing wins,
     nothing arrives in the supply for free, and every extra has to be earned by
     clearing. Competition is a scoring race that happens to share a ring: it
     plays exactly like the solo game, and the highest score wins whoever fell
     over first. */
  const MODES = {
    arcade: {
      name: 'Arcade',
      attack: K.STONE,
      earn: true,               // extras are earned by clearing, never dealt
      special: 0,               // and none fall into the supply on their own
      goal: 'last one standing wins',
      blurb: 'Marbles thrown into the other field turn to <b>stone</b>: they never match, and only force removes one. ' +
             'Extras do not fall into your supply here - you earn them by clearing, and an even clear earns a weapon.'
    },
    competition: {
      name: 'Competition',
      attack: K.HEART,
      earn: false,
      special: R.DEFAULTS.specialChance,
      goal: 'highest score wins',
      blurb: 'Plays like the solo game, on a shared ring. Marbles thrown across arrive as <b>Hearts</b>. ' +
             'When someone overloads the other plays on for 50 more drops, then the <b>higher score</b> wins the round - not the survivor.'
    }
  };

  /* Arcade ends the moment anyone overloads. Competition follows the manual:
     an eliminated player drops out and the other may play on alone, so the
     round only ends when both have fallen - and the survivor gets their chance
     at the higher score, which is what "highest score wins" needs to mean. */
  function roundIsOver(pair, m, po) {
    if (m !== 'competition') return pair[0].over || pair[1].over;
    if (pair[0].over && pair[1].over) return true;
    // One is out and the other has used up the drops the round allows them.
    const p = po === undefined ? playOn : po;
    return !!(p && p.left <= 0);
  }

  /* How long the survivor plays on. The manual gives them "the option" to
     continue alone; unlimited, a review measured the loser watching for a mean
     of 200 to 750 drops with a foregone result, and the mode collapsing into
     survivor-wins (59 of 60). One level's worth of drops to bank a score is the
     option without the spectating. */
  const PLAY_ON_DROPS = 50;
  let playOn = null;               // { side, left, shown } while one player is out

  /* Game time: it stops behind the Pause, rules and Marbles cards. The wall
     clock did not, so the bonus lamps went out behind a pause. */
  const nowSeconds = () => Loop.time;

  /** The mode's rules, applied to both boards of a pair (new, resumed, or backdrop). */
  function applyMode(pair, m) {
    for (const b of pair) {
      b.earnExtras = MODES[m].earn;
      b.cfg = Object.assign({}, b.cfg, { specialChance: MODES[m].special });
    }
  }

  /* ---------- state ---------- */

  let boards = null;              // [left, right]
  let views = null;               // display copies, one per side
  let cranes = [3, 3];
  let pending = [false, false];   // one buffered drop per player
  let particles = [[], []];
  let flash = [[], []];
  let shake = [0, 0];
  let queues = [[], []];          // each side's events still to play, in engine order
  let anims = [null, null];       // the event each side is playing now
  let chainSteps = [0, 0];        // clears, blasts and throws played so far, per side
  let state = 'menu';             // menu | play | over (a side animating is busy(side))
  let mode = 'arcade';
  let wins = [0, 0];
  let menuSave = null;            // the match showMenu restored, reused on resume

  const NAMES = ['Player 1', 'Player 2'];

  Shell.mount({
    name: 'Tilt Versus',
    // Two boards need roughly twice the room of one. Without widening the page
    // column as well, the pair renders smaller than a single board does.
    width: CANVAS_W, height: G.H + TOP, max: 1760, pad: 186, wrapMax: 1760,
    tools: ['sound', 'pause', 'help'],
    root: 'index.html',
    foot: '<b>Player 1</b> A / D to carry, S to drop &middot; <b>Player 2</b> arrow keys to carry, down to drop &middot; <b>R</b> twice restarts the round',
    rules: `
      <ul>
        <li>Two boards, one ring. Your right edge is their left edge, and your
            left edge is their right edge.</li>
        <li>All the normal rules apply inside your own field: three or more of a
            colour <b>side by side</b> clear, five of a colour <b>stacked</b>
            merge, and the pan that <b>rises</b> catapults its top marble
            towards the heavy side.</li>
        <li><b>That catapult is the attack.</b> Build a big enough weight
            difference and the marble flies clean out of your field and lands in
            theirs. There is no separate attack button.</li>
        <li><b>Arcade</b>: a marble arriving across turns to <b>stone</b> and
            blocks them. Nothing falls into your supply for free - you
            <b>earn</b> extras by clearing. An <b>odd</b> number cleared pays
            you something helpful; an <b>even</b> number pays you a weapon that
            does nothing at home and has to be catapulted into their field.
            Overload a pan and you are out; the last one standing wins.</li>
        <li><b>Competition</b>: plays exactly like the solo game, on a shared
            ring. A marble arriving across is a <b>Heart</b>. When someone
            overloads, the other plays on alone for <b>50 more drops</b> with a
            countdown; then the <b>higher score</b> wins the round, no matter
            who fell over.</li>
        <li>The first press of your drop key <b>picks up</b> the marble above
            you. After that, where you drop is where your next one comes from.</li>
      </ul>
      <p>Both players drop whenever they like. Nobody waits for a turn.</p>`
  });

  /* The guide carries the whole marble catalogue, not just the rules. Keeping it
     behind its own button meant the one screen a player opens to find out what
     something does was the one screen that did not say. Computed on access, so
     it reflects the level actually reached rather than a snapshot from mount. */
  (function foldMarblesIntoTheGuide() {
    const baseRules = Shell.cfg.rules;
    Object.defineProperty(Shell.cfg, 'rules', {
      get() {
        return baseRules +
          '<h2 style="margin:22px 0 4px">Every marble</h2>' +
          V.marbleList(R, boards ? boards[0] : null, mode === 'arcade');
      }
    });
  })();

  Input.init();
  Input.claim(['KeyA', 'KeyD', 'KeyS', 'KeyR', 'Space',
               'ArrowLeft', 'ArrowRight', 'ArrowDown']);
  const ctx = Shell.ctx;

  /* ---------- geometry across two fields ---------- */

  const xOf = (side, col) => ORIGIN[side] + G.firstX + col * G.pitch;

  /** Position on the joint sixteen-column ring, which is how throws are aimed. */
  const ringOf = (side, col) => side * G.cols + col;
  const xOfRing = (r) => xOf(r >= G.cols ? 1 : 0, r % G.cols);

  function slotY(side, col, row) {
    return V.rowY(V.animCupY(views[side].tilt[col >> 1], col), row);
  }

  /* ---------- setup ---------- */

  function newMatch(keepWins) {
    if (!keepWins) wins = [0, 0];
    newRound();
  }

  function newRound() {
    restartAsked = -10;
    const seed = (Math.random() * 1e9) | 0;
    // Different seeds, so the two players are not handed an identical game and
    // reduced to racing the same script.
    boards = R.link(R.makeBoard({}, seed), R.makeBoard({}, seed ^ 0x5bf03635), MODES[mode].attack);
    applyMode(boards, mode);
    views = boards.map(viewFrom);
    cranes = [3, 3];
    // Nobody is handed a marble. The first press of each player's drop key picks
    // one up from wherever their crane is standing - their choice, as in the
    // original, rather than a marble forced on them from column three.
    pending = [false, false];
    particles = [[], []];
    flash = [[], []];
    shake = [0, 0];
    queues = [[], []]; anims = [null, null]; chainSteps = [0, 0];
    ghostCache = [null, null];
    playOn = null;
    state = 'play';
    // The boards of the last round are gone; the tally is not. Saving it now
    // means a refresh before the first drop still knows the match score.
    saveTally();
    Shell.hide();
    updateHud();
  }

  /** A display copy, including what the player has SEEN of score and defeat. */
  function viewFrom(b) {
    return {
      cols: b.cols,
      stacks: b.stacks.map((c) => c.slice()),
      tilt: b.tilt.slice(),
      tiltTarget: b.tilt.slice(),
      over: !!b.over,
      score: b.score,
      level: b.level,
      darkUntil: b.darkUntil || 0
    };
  }

  const busy = (s) => !!anims[s] || queues[s].length > 0;

  /* ---------- saving a match ---------- */

  /* A match survives a refresh exactly as a solo game does: both boards are
     written out after every settled move, each with its own position in the
     random stream, so a resumed match continues with precisely the marbles that
     were coming rather than a freshly rolled set. The link, the mode, the round
     tally and both crane positions ride along with them. */

  const MATCH_KEY = 'easygames.tilt.match';

  function saveMatch() {
    if (!boards || state === 'menu' || state === 'over') return;
    if (roundIsOver(boards, mode)) { saveTally(); return; }
    boards[0].crane = cranes[0];
    boards[1].crane = cranes[1];
    try {
      localStorage.setItem(MATCH_KEY, JSON.stringify({
        v: 1, mode, wins: wins.slice(), playOn,
        boards: [R.serialize(boards[0]), R.serialize(boards[1])]
      }));
    } catch (e) { /* private mode or quota: not worth interrupting play over */ }
  }

  /* Between rounds only the tally is worth keeping: the boards are finished,
     but "2 - 1" is the match. Without this a refresh on the round-over card,
     or before the next round's first drop, lost the score. */
  function saveTally() {
    try {
      localStorage.setItem(MATCH_KEY, JSON.stringify({ v: 1, mode, wins: wins.slice(), playOn: null, boards: null }));
    } catch (e) { /* ignore */ }
  }

  function loadMatch() {
    try {
      const raw = localStorage.getItem(MATCH_KEY);
      if (!raw) return null;
      const d = JSON.parse(raw);
      if (!d || d.v !== 1 || !MODES[d.mode]) return null;
      const w = Array.isArray(d.wins) && d.wins.length === 2 && d.wins.every((x) => Number.isInteger(x) && x >= 0)
        ? d.wins.slice() : [0, 0];
      // A tally alone: offered only when there is a score to go back to.
      if (d.boards == null) return w[0] + w[1] > 0 ? { tallyOnly: true, mode: d.mode, wins: w } : null;
      if (!Array.isArray(d.boards) || d.boards.length !== 2) return null;
      const a = R.restore(d.boards[0]);
      const z = R.restore(d.boards[1]);
      const po = d.playOn && (d.playOn.side === 0 || d.playOn.side === 1) && Number.isInteger(d.playOn.left)
        ? { side: d.playOn.side, left: Math.max(0, d.playOn.left) } : null;
      // Either half failing invalidates the whole match: a restored board paired
      // with a fresh one is not the game anybody left. Judged on the SAVED
      // play-on, not on whatever this page last had in memory.
      if (!a || !z || roundIsOver([a, z], d.mode, po)) return null;
      if (!a.dropped && !z.dropped) return null;
      R.link(a, z, MODES[d.mode].attack);
      applyMode([a, z], d.mode);
      if (po) po.shown = true;
      return { boards: [a, z], mode: d.mode, playOn: po, wins: w };
    } catch (e) { return null; }
  }

  function clearMatch() {
    try { localStorage.removeItem(MATCH_KEY); } catch (e) { /* ignore */ }
  }

  function resumeMatch(saved) {
    const m = saved || loadMatch();
    if (!m) { newRound(); return; }
    if (m.tallyOnly) { mode = m.mode; wins = m.wins.slice(); menuSave = null; newRound(); return; }
    boards = m.boards;
    mode = m.mode;
    wins = m.wins;
    views = boards.map(viewFrom);
    cranes = [boards[0].crane == null ? 3 : boards[0].crane,
              boards[1].crane == null ? 3 : boards[1].crane];
    playOn = m.playOn || null;
    // pickUp honours a sealed column itself; an empty crane then waits for a key.
    pending = [false, false];
    particles = [[], []];
    flash = [[], []];
    shake = [0, 0];
    queues = [[], []]; anims = [null, null]; chainSteps = [0, 0];
    ghostCache = [null, null];
    restartAsked = -10;
    menuSave = null;
    state = 'play';
    Shell.hide();
    updateHud();
  }

  window.addEventListener('pagehide', saveMatch);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveMatch(); });

  /* ---------- input ---------- */

  function moveCrane(side, d, held) {
    if (state !== 'play') return;
    if (boards[side].over) return;
    // A held key stops at the wall; only a deliberate tap wraps round.
    if (held && (cranes[side] + d < 0 || cranes[side] + d >= G.cols)) return;
    cranes[side] = ((cranes[side] + d) % G.cols + G.cols) % G.cols;
    Sfx.tick(false);
  }

  function dropFor(side) {
    if (state !== 'play') return;
    const b = boards[side];
    if (b.over || roundIsOver(boards, mode)) return;
    // Held back only while THIS player's board is still moving, an incoming
    // throw included. The other board animating never holds anybody up.
    if (busy(side)) { pending[side] = true; return; }
    if (!b.held) {
      // An empty crane picks up rather than drops. Only ever true at the start
      // of a round, before this player has touched anything.
      if (R.isBlocked(b, cranes[side])) return;
      R.pickUp(b, cranes[side]);
      ghostCache[side] = null;
      Sfx.tick(true);
      updateHud();
      return;
    }
    const events = R.dropFromDepot(b, cranes[side], nowSeconds());
    if (!events.length || events[0].type === 'rejected') return;
    // Counted from the moment the overload is shown, so the survivor gets the
    // number of drops the banner promises.
    if (playOn && playOn.shown && side === playOn.side) playOn.left--;
    if (!playOn && (b.over || boards[1 - side].over) && mode === 'competition') {
      // Competition: one player is out, the other plays on for the score. The
      // banner and the count both wait until the overload is SHOWN.
      const out = b.over ? side : 1 - side;
      playOn = { side: 1 - out, left: PLAY_ON_DROPS, shown: false };
    }
    // The engine resolves instantly, so a round can already be decided while
    // the ending is still animating. Keep only the tally now, or refreshing in
    // that second would rewind to before the losing drop.
    if (roundIsOver(boards, mode)) saveTally();
    distribute(events);
  }

  /* Hand one drop's events to the two queues, in engine order per side. A
     throw that crosses becomes a launch on one side and a landing on the
     other; the landing waits for the launch, so the marble never lands before
     it has been seen to leave. */
  function distribute(events) {
    installDisplayHolds(events);
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      queues[ev.side].push(ev);
      if (ev.type === 'launch' && ev.toSide !== ev.side) {
        ev._gate = { done: false };
        const land = events[i + 1];
        if (land && land.type === 'land' && land.side === ev.toSide) land._wait = ev._gate;
      }
    }
    for (let s = 0; s < 2; s++) if (!anims[s] && queues[s].length) nextEvent(s);
  }

  /* R restarts the ROUND, unscored, and either player can reach it, so it asks
     first: one stray press used to void a round somebody was losing. */
  let restartAsked = -10;
  function askRestart() {
    if ((!boards[0].dropped && !boards[1].dropped) || Loop.time - restartAsked < 2.5) {
      restartAsked = -10;
      newRound();
      return;
    }
    restartAsked = Loop.time;
    Shell.banner('Press R again to restart this round - it will not count');
  }

  window.addEventListener('keydown', (e) => {
    if (state === 'menu' || state === 'over') return;
    if (e.code === 'KeyA') moveCrane(0, -1, e.repeat);
    if (e.code === 'KeyD') moveCrane(0, 1, e.repeat);
    // One press, one drop: a held key repeats, and every repeat was a drop.
    if (e.code === 'KeyS' || e.code === 'Space') { e.preventDefault(); if (!e.repeat) dropFor(0); }
    if (e.code === 'ArrowLeft') moveCrane(1, -1, e.repeat);
    if (e.code === 'ArrowRight') moveCrane(1, 1, e.repeat);
    if (e.code === 'ArrowDown') { e.preventDefault(); if (!e.repeat) dropFor(1); }
    if (e.code === 'KeyR' && !e.repeat) askRestart();
  });

  Shell.canvas.addEventListener('pointerdown', (e) => {
    if (state !== 'play') return;
    const p = Touch.canvasPos(Shell.canvas, e);
    const side = p.x < ORIGIN[1] - GAP / 2 ? 0 : 1;
    if (boards[side].over) return;                 // an eliminated board takes no input
    const col = Math.round((p.x - ORIGIN[side] - G.firstX) / G.pitch);
    if (col < 0 || col >= G.cols) return;
    if (col === cranes[side]) dropFor(side);
    else { cranes[side] = col; ghostCache[side] = null; Sfx.tick(false); }
  });

  /* ---------- animation queues ---------- */

  /* The engine resolves the whole cascade at once, and tint, jokerise and the
     Leveller change marbles in place. Pin the old look (colour, kind AND
     weight) now and release it when that event plays. Marbles are looked up in
     the picture on screen, plus whatever is still queued from an earlier drop -
     a thrower can drop again while the last throw is waiting to land - plus
     whatever arrives during this one. */
  function installDisplayHolds(events) {
    const byId = new Map();
    const note = (ev) => {
      if (ev.marble) byId.set(ev.marble.id, ev.marble);
      if (ev.type === 'tower') for (const c of ev.cells) byId.set(c.marble.id, c.marble);
    };
    for (const v of views) for (const stack of v.stacks) for (const m of stack) byId.set(m.id, m);
    for (const a of anims) if (a) note(a.ev);
    for (const q of queues) q.forEach(note);
    for (const ev of events) {
      note(ev);
      if (!ev.before) continue;
      ev._held = [];
      for (const b of ev.before) {
        const m = byId.get(b.id);
        if (!m) continue;
        ev._held.push([m, b]);
        if (!m._disp) m._disp = heldLook(m, b);      // the first change of a chain wins
      }
    }
  }

  /* A Leveller's "before" carries only a weight. Without falling back to the
     marble's own colour and kind the hold drew as nothing and threw every frame. */
  function heldLook(m, b) {
    return {
      colour: b.colour == null ? m.colour : b.colour,
      kind: b.kind == null ? m.kind : b.kind,
      weight: b.weight == null ? m.weight : b.weight
    };
  }

  function releaseDisplayHold(ev) {
    for (const [m] of ev._held || []) {
      delete m._disp;
      // Changed again later: hand over to that change's "before".
      let hit = null;
      for (const q of queues) {
        for (const later of q) { hit = (later._held || []).find((h) => h[0] === m); if (hit) break; }
        if (hit) break;
      }
      if (hit) m._disp = heldLook(m, hit[1]);
    }
  }

  function nextEvent(s) {
    const q = queues[s];
    if (!q.length) return settle(s);
    // An incoming throw lands only once its launch has finished on the other board.
    if (q[0]._wait && !q[0]._wait.done) { anims[s] = null; return; }
    const ev = q.shift();
    if (DUR[ev.type] == null) {
      // Never fail silently. A missing handler means a display copy stops
      // matching its board and nothing downstream would ever notice.
      console.warn('Easy Tilt Versus: no handler for event "' + ev.type + '" - resyncing');
      resyncView(s);
    }
    anims[s] = { ev, t: 0, dur: durationOf(ev) };
    if (ev.type === 'clear' || ev.type === 'blast' || ev.type === 'launch') chainSteps[s]++;
    beginEvent(ev);
    // See-saws that settle one after another tip together.
    while (ev.type === 'tilt' && q.length && q[0].type === 'tilt') beginEvent(q.shift());
    if (anims[s].dur <= 0.02) { completeEvent(ev); nextEvent(s); }
  }

  /** One side has nothing left to play. */
  function settle(s) {
    anims[s] = null;
    chainSteps[s] = 0;
    verifyView(s);
    views[s].score = boards[s].score;
    views[s].level = boards[s].level;
    updateHud();
    if (state !== 'play') return;
    if (roundIsOver(boards, mode)) {
      if (!busy(0) && !busy(1)) roundOver();
      return;
    }
    if (!busy(1 - s)) saveMatch();            // both settled: a safe point
    if (pending[s]) {
      pending[s] = false;
      // The overload warning is drawn only between drops, so a buffered press
      // was the one way to die without ever seeing the red cross.
      const b = boards[s];
      const p = b.held && !b.over ? R.predictDrop(b, cranes[s]) : null;
      if (p && p.fatal) Shell.banner(NAMES[s] + ': that drop would overload');
      else dropFor(s);                        // into wherever the crane is NOW
    }
  }

  /** How long an event holds its board. A fall or a throw takes as long as its distance. */
  function durationOf(ev) {
    let d = DUR[ev.type] == null ? 0.25 : DUR[ev.type];
    const v = views[ev.side];
    if (ev.type === 'land') {
      const toY = V.rowY(V.animCupY(v.tilt[ev.col >> 1], ev.col), ev.row);
      const fall = toY - (ev.flown ? TRAVEL_LANE : G.craneY + 12);
      d = 0.16 + 0.20 * Math.sqrt(Math.min(1, Math.max(0, fall / 327)));
    } else if (ev.type === 'launch') {
      d = 0.30 + 0.025 * Math.min(8, ev.distance || 1);
    }
    if (d <= 0.02) return d;
    // Each further step of a chain plays a little quicker, down to 60%.
    return d * Math.max(0.6, 1 - 0.1 * chainSteps[ev.side]);
  }

  /** A side's display copy must equal its board whenever that side is at rest. */
  function verifyView(s) {
    const b = boards[s], v = views[s];
    for (let c = 0; c < b.cols; c++) {
      if (v.stacks[c].length !== b.stacks[c].length) return reportDrift(s, c);
      for (let r = 0; r < b.stacks[c].length; r++) {
        if (v.stacks[c][r] !== b.stacks[c][r]) return reportDrift(s, c);
      }
    }
  }

  function reportDrift(side, col) {
    console.warn('Easy Tilt Versus: display drifted at side ' + side + ' column ' + col + ' - resyncing');
    resyncView(side);
  }

  function resyncView(s) {
    for (let c = 0; c < boards[s].cols; c++) views[s].stacks[c] = boards[s].stacks[c].slice();
    for (let i = 0; i < boards[s].tilt.length; i++) views[s].tiltTarget[i] = boards[s].tilt[i];
  }

  function beginEvent(ev) {
    const s = ev.side;
    switch (ev.type) {
      case 'launch':
        views[s].stacks[ev.from].pop();
        Sfx.kick();
        break;
      case 'cross':
        Sfx.boom();
        break;
      case 'tower':
      case 'twister':
      case 'blackout':
      case 'blocked':
        Sfx.boom();
        shake[s] = Math.min(14, shake[s] + 8);
        break;
      case 'earn':
        Sfx.win();
        break;
      case 'tilt':
        views[s].tiltTarget[ev.scale] = ev.to;
        break;
      case 'clear':
        Sfx.pickup();
        break;
      case 'blast':
        Sfx.boom();
        shake[s] = Math.min(12, shake[s] + 7);
        break;
      case 'merge':
        Sfx.win();
        break;
      case 'starclear':
        Sfx.win();
        shake[s] = Math.min(14, shake[s] + 10);
        Shell.banner(NAMES[s] + ': star sweep');
        break;
      case 'arm':
        Sfx.tick(true);
        break;
      case 'fizzle':
        // No banner. In a match both players are dropping constantly, so this
        // fires often enough to sit permanently across the middle of the screen,
        // covering the boards it is talking about. The quiet tick is enough.
        Sfx.tick(false);
        break;
      case 'overflow':
        // Defeat is shown when it is SEEN, not when the engine knew it.
        Sfx.die();
        shake[s] = Math.min(14, shake[s] + 10);
        views[s].over = true;
        if (playOn && !playOn.shown && playOn.side === 1 - s && !boards[1 - s].over) {
          playOn.shown = true;
          Shell.banner(NAMES[s] + ' is out - ' + NAMES[1 - s] + ' plays on for ' + PLAY_ON_DROPS + ' drops');
          updateHud();
        }
        break;
      case 'level':
        Sfx.roundStart();
        break;
      default:
        break;
    }
  }

  function completeEvent(ev) {
    const s = ev.side;
    const view = views[s];
    switch (ev.type) {
      case 'land': {
        view.stacks[ev.col].push(ev.marble);
        Sfx.place();
        spawnSparks(s, xOf(s, ev.col), slotY(s, ev.col, view.stacks[ev.col].length - 1));
        break;
      }
      case 'launch':
        if (ev._gate) ev._gate.done = true;    // the other board may now catch it
        break;
      case 'clear':
      case 'blast': {
        for (const c of ev.cells) {
          particles[s].push(...burst(xOf(s, c.col), slotY(s, c.col, c.row),
                                     ev.type === 'blast' ? '#ffd775' : colourOf(c.marble)));
        }
        removeFromView(s, ev.cells);
        if (ev.gain) {
          flash[s].push({ x: xOf(s, ev.cells[0].col), y: slotY(s, ev.cells[0].col, ev.cells[0].row),
                          text: '+' + ev.gain, t: 0, chain: ev.bonus || 1 });
        }
        break;
      }
      case 'tint':
      case 'jokerise':
      case 'level0':
        releaseDisplayHold(ev);
        Sfx.kick();
        break;
      case 'starclear': {
        for (const c of ev.cells) {
          particles[s].push(...burst(xOf(s, c.col), slotY(s, c.col, c.row), colourOf(c.marble)));
        }
        for (let c = 0; c < view.stacks.length; c++) view.stacks[c].length = 0;
        if (ev.gain) flash[s].push({ x: ORIGIN[s] + G.W / 2, y: G.ceilingY + 120, text: '+' + ev.gain, t: 0, chain: 2 });
        break;
      }
      case 'merge': {
        removeFromView(s, ev.rows.map((r) => ({ col: ev.col, row: r })));
        view.stacks[ev.col].splice(ev.rows[0], 0, ev.marble);
        flash[s].push({ x: xOf(s, ev.col), y: slotY(s, ev.col, ev.rows[0]), text: 'x' + ev.weight, t: 0, chain: 1 });
        break;
      }
      case 'cross': {
        // The marble is now the other player's problem. Say what it is, where
        // they will see it.
        flash[ev.toSide].push({ x: xOf(ev.toSide, ev.to), y: G.ceilingY + 40,
                                text: ev.armed ? 'INCOMING: ' + nameOf(ev.was)
                                     : (ev.marble.kind === K.HEART ? 'a Heart' : 'a Stone'),
                                t: 0, chain: ev.armed ? 3 : 2 });
        shake[ev.toSide] = Math.min(10, shake[ev.toSide] + 5);
        break;
      }
      case 'earn': {
        flash[s].push({ x: xOf(s, ev.col), y: G.ceilingY + 70,
                        text: nameOf(ev.kind) + (ev.attack ? ' - throw it' : ''), t: 0, chain: ev.attack ? 3 : 1 });
        break;
      }
      case 'tower': {
        // The stones are appended in order, so the view can append them too.
        for (const c of ev.cells) view.stacks[c.col].push(c.marble);
        break;
      }
      case 'twister': {
        // What left, then where it landed, in the engine's own order.
        removeFromView(s, ev.taken);
        for (const c of ev.landed) view.stacks[c.col].push(c.marble);
        break;
      }
      case 'inert': {
        // A weapon dropped at home does nothing, on purpose. Without saying so
        // it reads as a marble that simply failed to work.
        flash[s].push({ x: xOf(s, ev.col), y: slotY(s, ev.col, ev.row) - G.ballD,
                        text: 'inert here - throw it', t: 0, chain: 1 });
        break;
      }
      case 'blackout':
        view.darkUntil = ev.until;
        break;
      case 'blocked': {
        for (const c of ev.cols) {
          flash[s].push({ x: xOf(s, c), y: G.ceilingY + 44, text: 'sealed', t: 0, chain: 2 });
        }
        break;
      }
      default:
        break;
    }
  }

  function removeFromView(side, cells) {
    const byCol = new Map();
    for (const c of cells) {
      if (!byCol.has(c.col)) byCol.set(c.col, new Set());
      byCol.get(c.col).add(c.row);
    }
    for (const [col, rowSet] of byCol) {
      const rows = Array.from(rowSet).sort((a, b) => b - a);
      for (const r of rows) if (views[side].stacks[col][r]) views[side].stacks[col].splice(r, 1);
    }
  }

  /* ---------- particles ---------- */

  function burst(x, y, col) {
    const out = [];
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 6.283, sp = 50 + Math.random() * 190;
      out.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                 life: 0.35 + Math.random() * 0.3, max: 0.65, size: 2 + Math.random() * 3, col });
    }
    return out;
  }

  function colourOf(m) {
    const c = m && V.COLOURS[m.colour % V.COLOURS.length];
    return c ? c.base : '#ffffff';
  }

  function spawnSparks(side, x, y) {
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const sp = 40 + Math.random() * 120;
      particles[side].push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
                             life: 0.28, max: 0.28, size: 2 + Math.random() * 2, col: '#ffc46b' });
    }
  }

  /* ---------- the preview ---------- */

  /* Same trial-run preview as the single player game: the drop is played on a
     copy and the engine is asked what happened. In a match the copy has to take
     the opponent's board with it, or every refresh of the preview would drop
     real stones on a live board. */
  let ghostCache = [null, null];

  function predictFor(side) {
    const b = boards[side];
    if (!b.held || b.over) return null;
    const key = cranes[side] + ':' + b.dropped + ':' + b.held.id + ':' + boards[1 - side].dropped;
    if (ghostCache[side] && ghostCache[side].key === key) return ghostCache[side].val;
    ghostCache[side] = { key, val: R.predictDrop(b, cranes[side]) };
    return ghostCache[side].val;
  }

  /* ---------- loop ---------- */

  function update(dt) {
    let lampsChanged = false;
    for (let s = 0; s < 2; s++) {
      if (boards && state !== 'menu' && R.tickBonus(boards[s], nowSeconds())) lampsChanged = true;
      if (shake[s] > 0) shake[s] = Math.max(0, shake[s] - dt * 40);
      const v = views[s];
      const h = hurry(s);
      for (let i = 0; i < v.tiltTarget.length; i++) {
        v.tilt[i] = approach(v.tilt[i], v.tiltTarget[i], dt * 9 * h);
      }
      for (let i = particles[s].length - 1; i >= 0; i--) {
        const p = particles[s][i];
        p.life -= dt;
        if (p.life <= 0) { particles[s].splice(i, 1); continue; }
        p.vy += 620 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      for (let i = flash[s].length - 1; i >= 0; i--) {
        flash[s][i].t += dt;
        if (flash[s][i].t > 1.1) flash[s].splice(i, 1);
      }
    }
    if (lampsChanged) updateHud();
    if (state === 'menu') return;
    for (let s = 0; s < 2; s++) {
      const a = anims[s];
      if (a) {
        a.t += dt * hurry(s) / a.dur;
        if (a.t >= 1) { completeEvent(a.ev); nextEvent(s); }
      } else if (queues[s].length) {
        nextEvent(s);                            // a landing whose launch has now finished
      }
    }
  }

  /* A press waiting on this side plays the rest at double speed - and so does
     a launch the OTHER player is waiting to catch. */
  function hurry(s) {
    if (pending[s]) return 2;
    const head = queues[1 - s][0];
    return pending[1 - s] && head && head._wait && !head._wait.done ? 2 : 1;
  }

  function approach(a, b, k) {
    const d = b - a;
    if (Math.abs(d) < 0.001) return b;
    return a + d * Math.min(1, k);
  }

  function draw() {
    ctx.save();
    try { drawMatch(); } finally { ctx.restore(); }
  }

  function drawMatch() {
    ctx.fillStyle = '#0e1420';
    ctx.fillRect(0, 0, CANVAS_W, G.H + TOP);
    ctx.translate(0, TOP);                 // everything below is in board coordinates
    for (let s = 0; s < 2; s++) drawSide(s);
    V.setOrigin(0);
    drawDivider();
    drawFlying();
  }

  function drawSide(side) {
    const view = views[side];
    const board = boards[side];
    ctx.save();
    V.setOrigin(ORIGIN[side]);
    if (shake[side] > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake[side], (Math.random() - 0.5) * shake[side]);
    }

    V.drawBackground(ctx);
    for (let s = 0; s < board.cfg.scales; s++) V.drawScale(ctx, s, view.tilt[s]);

    const blackout = R.isDark({ darkUntil: view.darkUntil, dropped: board.dropped });
    for (let col = 0; col < board.cols; col++) {
      const cy = V.animCupY(view.tilt[col >> 1], col);
      const stack = view.stacks[col];
      for (let row = 0; row < stack.length; row++) {
        stack[row].darkNow = blackout || (stack[row].dark || 0) > board.dropped;
        let sc = 1;
        const anim = anims[side];
        if (anim && (anim.ev.type === 'clear' || anim.ev.type === 'blast')) {
          if (anim.ev.cells.some((c) => c.col === col && c.row === row)) sc = 1 - anim.t * 0.85;
        }
        if (anim && anim.ev.type === 'merge' && anim.ev.col === col && anim.ev.rows.indexOf(row) >= 0) {
          sc = 1 - anim.t * 0.6;
        }
        V.drawMarble(ctx, stack[row], V.colX(col), V.rowY(cy, row), sc, K);
      }
    }

    // Seals, totals and defeat follow what is on screen, not the finished board.
    for (let c = 0; c < board.cols; c++) {
      if (!R.isBlocked(view, c)) continue;
      const x = V.colX(c);
      ctx.fillStyle = 'rgba(255,84,112,.13)';
      ctx.fillRect(x - G.pitch / 2 + 2, G.ceilingY, G.pitch - 4, G.railY - G.ceilingY);
      ctx.strokeStyle = 'rgba(255,84,112,.55)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.strokeRect(x - G.pitch / 2 + 3, G.ceilingY + 2, G.pitch - 6, G.railY - G.ceilingY - 4);
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,139,150,.9)';
      ctx.font = '800 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SEALED', x, G.ceilingY + 16);
    }

    V.drawDepot(ctx, board.depot, K, view.over ? -1 : cranes[side], board.cfg.depotDepth);
    V.drawCrane(ctx, cranes[side], view.over ? null : board.held, K);
    // Each side previews whenever its own board is at rest.
    const idle = state === 'play' && !board.over && !busy(side) && !roundIsOver(boards, mode);
    if (idle && !board.held) V.drawPickHint(ctx, cranes[side]);
    if (idle) drawGhost(side);

    const weights = [], critical = [];
    for (let c = 0; c < board.cols; c++) {
      let w = 0;
      for (const m of view.stacks[c]) w += (m._disp || m).weight;
      weights.push(w);
      critical.push(view.stacks[c].length >= R.capacityAt(board, c, view.tiltTarget[c >> 1]));
    }
    V.drawWeights(ctx, weights, view.tiltTarget, critical);

    for (const p of particles[side]) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max));
      ctx.fillStyle = p.col;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    for (const f of flash[side]) {
      ctx.globalAlpha = Math.max(0, 1 - f.t / 1.1);
      ctx.fillStyle = f.chain > 1 ? '#ffd775' : '#9ee8b0';
      ctx.font = '800 ' + (16 + f.chain * 3) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(f.text, f.x, f.y - f.t * 34);
    }
    ctx.globalAlpha = 1;

    drawNamePlate(side, playOn && playOn.shown && playOn.side === side && !view.over);
    if (view.over) drawDefeated(side);
    ctx.restore();
  }

  /** The survivor's countdown, on the board it belongs to, under the ceiling line. */
  /* One line in the strip above the board: name, score and level, and during
     a Competition play-on how many drops the survivor has left. */
  function drawNamePlate(side, counting) {
    const b = views[side];                   // the score the player has seen so far
    const n = counting ? Math.max(0, playOn.left) : 0;
    const parts = [
      [NAMES[side], '800 15px system-ui, sans-serif', side === 0 ? 'rgba(120,190,255,.95)' : 'rgba(255,180,110,.95)'],
      [b.score + '  \u00b7  level ' + b.level, '600 13px system-ui, sans-serif', 'rgba(255,255,255,.62)']
    ];
    if (counting) parts.push([n + (n === 1 ? ' drop left' : ' drops left'), '800 15px system-ui, sans-serif', '#ffd775']);
    const GAP_X = 18;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let w = GAP_X * (parts.length - 1);
    for (const p of parts) { ctx.font = p[1]; p[3] = ctx.measureText(p[0]).width; w += p[3]; }
    let x = ORIGIN[side] + (G.W - w) / 2;
    for (const p of parts) {
      ctx.font = p[1];
      ctx.fillStyle = p[2];
      ctx.fillText(p[0], x, -TOP / 2 + 3);
      x += p[3] + GAP_X;
    }
  }

  function drawDefeated(side) {
    ctx.fillStyle = 'rgba(10,14,22,.62)';
    ctx.fillRect(ORIGIN[side], 0, G.W, G.H);
    ctx.fillStyle = '#ff8b96';
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('OVERLOADED', ORIGIN[side] + G.W / 2, G.H / 2);
  }

  /** The gap the attacks cross. Worth drawing, because it is the whole point. */
  function drawDivider() {
    const x = G.W + GAP / 2;
    const g = ctx.createLinearGradient(x - GAP / 2, 0, x + GAP / 2, 0);
    g.addColorStop(0, 'rgba(255,176,46,.05)');
    g.addColorStop(0.5, 'rgba(255,176,46,.16)');
    g.addColorStop(1, 'rgba(255,176,46,.05)');
    ctx.fillStyle = g;
    ctx.fillRect(x - GAP / 2, G.ceilingY - 20, GAP, G.railY - G.ceilingY + 30);

    ctx.strokeStyle = 'rgba(255,176,46,.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(x, G.ceilingY - 20);
    ctx.lineTo(x, G.railY + 10);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.save();
    ctx.translate(x, (G.ceilingY + G.railY) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(255,176,46,.5)';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('THROWS CROSS HERE', 0, 0);
    ctx.restore();
  }

  /* ---------- the flying marble ---------- */

  function drawFlying() {
    for (let s = 0; s < 2; s++) {
      if (anims[s]) drawFlight(anims[s]);
      // A throw that has finished crossing but whose board is still busy with
      // something else hangs in the lane above its column until it can fall.
      const head = queues[s][0];
      if (head && head.type === 'land' && head._wait && head._wait.done) {
        V.setOrigin(0);
        V.drawMarble(ctx, head.marble, xOf(s, head.col), TRAVEL_LANE, 1, K);
      }
    }
  }

  function drawFlight(anim) {
    const ev = anim.ev;
    const t = Math.min(1, anim.t);
    const lane = TRAVEL_LANE;

    if (ev.type === 'land') {
      const s = ev.side;
      const x = xOf(s, ev.col);
      const toY = V.rowY(V.animCupY(views[s].tilt[ev.col >> 1], ev.col), ev.row);
      const fromY = ev.flown ? lane : G.craneY + 12;
      V.setOrigin(0);
      V.drawMarble(ctx, ev.marble, x, fromY + (toY - fromY) * (t * t), 1, K);
      return;
    }

    if (ev.type !== 'launch') return;

    // Up, then across. The fall is the land event that follows, from this same
    // lane, so the two draw one unbroken path.
    const fromRing = ringOf(ev.side, ev.from);
    const toRing = ringOf(ev.toSide, ev.to);
    const ringSize = G.cols * 2;
    const rawRing = fromRing + ev.dir * ev.distance;
    const leavesCanvas = rawRing < 0 || rawRing >= ringSize;

    const fromX = xOfRing(fromRing);
    const toX = xOfRing(toRing);
    const fromY = V.rowY(V.animCupY(views[ev.side].tilt[ev.from >> 1], ev.from),
                         views[ev.side].stacks[ev.from].length);

    const RISE = 0.42;
    let x, y, shown = ev.original || ev.marble;

    if (t < RISE) {
      const k = t / RISE;
      x = fromX;
      y = fromY + (lane - fromY) * (1 - (1 - k) * (1 - k));
    } else {
      const k = (t - RISE) / (1 - RISE);
      y = lane;
      if (leavesCanvas) {
        // It ran off one end of the pair of boards and came back on the other.
        const goingLeft = ev.dir < 0;
        const edgeOut = goingLeft ? -G.ballR : CANVAS_W + G.ballR;
        const edgeIn = goingLeft ? CANVAS_W + G.ballR : -G.ballR;
        const legA = Math.abs(edgeOut - fromX);
        const legB = Math.abs(toX - edgeIn);
        const cut = legA / Math.max(1, legA + legB);
        if (k < cut) x = fromX + (edgeOut - fromX) * (k / cut);
        else { x = edgeIn + (toX - edgeIn) * ((k - cut) / Math.max(0.0001, 1 - cut)); shown = ev.marble; }
      } else {
        x = fromX + (toX - fromX) * k;
        // A marble that crosses the gap changes as it passes the divider, which
        // is exactly where the eye is already looking.
        if (ev.crossed) {
          const mid = G.W + GAP / 2;
          const past = ev.dir > 0 ? x >= mid : x <= mid;
          if (past) shown = ev.marble;
        }
      }
    }

    V.setOrigin(0);
    V.drawMarble(ctx, shown, x, y, 1, K);
  }

  /* ---------- the ghost preview ---------- */

  function drawGhost(side) {
    const b = boards[side];
    if (!b.held) return;
    const pred = predictFor(side);
    if (!pred) return;

    const info = {
      col: cranes[side],
      row: views[side].stacks[cranes[side]].length,
      cupTilt: views[side].tilt[cranes[side] >> 1],
      fatal: pred.fatal,
      fatalCol: pred.overflowCol,
      fatalRow: pred.overflowCol >= 0 ? views[side].stacks[pred.overflowCol].length : 0,
      fatalCupTilt: pred.overflowCol >= 0 ? views[side].tilt[pred.overflowCol >> 1] : 0,
      tip: null
    };

    if (!pred.fatal) {
      // Only show a throw that stays at home. One that crosses is drawn as an
      // attack marker instead, because its landing spot is on the other board
      // and this preview only knows how to draw inside one field.
      const launch = pred.events.find((e) => e.type === 'launch' && e.side === side);
      if (launch && !launch.crossed) {
        const after = pred.events.slice(pred.events.indexOf(launch));
        const land = after.find((e) => e.type === 'land' && e.flown && e.side === side);
        info.tip = {
          from: launch.from, to: launch.to, wrapped: launch.wrapped,
          dir: launch.dir, distance: launch.distance,
          marbleRow: launch.row,
          landRow: land ? land.row : views[side].stacks[launch.to].length,
          fromCupTilt: views[side].tilt[launch.from >> 1],
          toCupTilt: views[side].tilt[launch.to >> 1],
          landFatal: false
        };
      }
    }

    V.drawGhost(ctx, info, K);

    if (!pred.fatal && pred.attacks) drawAttackMarker(side, pred);
  }

  /** Tell the player, before they commit, that this drop reaches the other board. */
  function drawAttackMarker(side, pred) {
    const launch = pred.events.find((e) => e.type === 'launch' && e.crossed);
    if (!launch) return;
    const x = V.colX(launch.from);
    const y = G.ceilingY + 26;
    ctx.save();
    ctx.fillStyle = 'rgba(255,176,46,.95)';
    ctx.font = '800 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = (pred.kills ? 'THIS ENDS THEM ' : 'THROWS ACROSS ') +
                  (launch.dir > 0 ? '\u25b6' : '\u25c0');
    if (pred.kills) ctx.fillStyle = 'rgba(255,84,112,.95)';
    ctx.fillText(label, x, y);
    ctx.strokeStyle = 'rgba(255,176,46,.6)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(x, y + 12);
    ctx.lineTo(x, V.rowY(V.animCupY(views[side].tilt[launch.from >> 1], launch.from),
                         Math.max(0, views[side].stacks[launch.from].length - 1)) - G.ballR);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  /* ---------- readouts ---------- */

  /* Clamped: tickBonus can report bonusMax + 1 in the frame a clear lights the
     lamps (bonusUntil - now comes out a hair over the window in floating point),
     and repeat() with a negative count threw inside update(). */
  const lamps = (b) => {
    const n = Math.max(1, Math.min(b.cfg.bonusMax, b.bonus));
    return '\u25cf'.repeat(n) + '\u25cb'.repeat(b.cfg.bonusMax - n) + ' x' + n;
  };

  function updateHud() {
    Shell.readouts([
      { label: 'P1 score', value: views[0].score, accent: true },
      { label: 'P1 bonus', value: lamps(boards[0]), accent: boards[0].bonus > 1 },
      { label: 'P1 joker in', value: R.jokerIn(boards[0]) },
      { label: 'Rounds', value: wins[0] + ' - ' + wins[1] },
      { label: 'P2 joker in', value: R.jokerIn(boards[1]) },
      { label: 'P2 bonus', value: lamps(boards[1]), accent: boards[1].bonus > 1 },
      { label: 'P2 score', value: views[1].score, accent: true }
    ]);
    Shell.status(MODES[mode].name, playOn && playOn.shown
      ? NAMES[playOn.side] + ' plays on: ' + Math.max(0, playOn.left) + ' drops left' : MODES[mode].goal);
  }

  /* ---------- round and match ---------- */

  function roundOver() {
    state = 'over';
    for (let s = 0; s < 2; s++) { views[s].over = boards[s].over; views[s].score = boards[s].score; views[s].level = boards[s].level; }
    // Arcade is survival: the one still standing wins, and a double death goes
    // to the score. Competition is the manual's scoring race: whoever fell over,
    // the higher score takes the round.
    const dead = [boards[0].over, boards[1].over];
    const byScore = () => boards[0].score === boards[1].score ? -1 : (boards[0].score > boards[1].score ? 0 : 1);
    let winner;
    if (mode === 'competition' || (dead[0] && dead[1])) winner = byScore();
    else winner = dead[0] ? 1 : 0;
    if (winner >= 0) wins[winner]++;
    saveTally();                             // the match score survives a refresh
    updateHud();

    Shell.gameOverCard({
      title: winner < 0 ? 'A dead heat'
           : NAMES[winner] + ' wins the round' + (mode === 'competition' ? ' on points' : ''),
      scoreLabel: 'Rounds won',
      score: wins[0] + ' - ' + wins[1],
      extra: `<div class="rowBetween"><span>${NAMES[0]}</span><b style="color:var(--text)">${boards[0].score} &middot; level ${boards[0].level}</b></div>
              <div class="rowBetween"><span>${NAMES[1]}</span><b style="color:var(--text)">${boards[1].score} &middot; level ${boards[1].level}</b></div>`,
      buttons: [{ label: 'Next round', act: 'nextRound', primary: true },
                { label: 'New match', act: 'newMatch' },
                { label: 'Menu', act: 'menu' }]
    });
  }

  /* ---------- menu ---------- */

  function showMenu() {
    state = 'menu';
    switchConfirmed = false;
    // An interrupted match becomes the backdrop as well as the offer, so both
    // players can see it really is still there before choosing to go back to it.
    menuSave = loadMatch();
    if (menuSave) mode = menuSave.mode;
    if (menuSave && menuSave.boards) boards = menuSave.boards;
    else {
      boards = R.link(R.makeBoard({}, 1), R.makeBoard({}, 2), MODES[mode].attack);
      applyMode(boards, mode);
    }
    views = boards.map(viewFrom);
    queues = [[], []]; anims = [null, null]; pending = [false, false];
    playOn = (menuSave && menuSave.playOn) || null;   // not the last round's countdown
    ghostCache = [null, null];
    Shell.status('', '');
    Shell.readouts([{ label: 'Mode', value: MODES[mode].name }]);

    const detail = menuSave && menuSave.tallyOnly
      ? `<div class="rowBetween"><span>Rounds won</span><b style="color:var(--text)">${menuSave.wins[0]} - ${menuSave.wins[1]}</b></div>
         <p class="tag" style="margin:6px 0 0">${MODES[mode].name}. The next round starts fresh.</p>`
      : menuSave
      ? `<div class="rowBetween"><span>Rounds won</span><b style="color:var(--text)">${menuSave.wins[0]} - ${menuSave.wins[1]}</b></div>
         <div class="rowBetween"><span>${NAMES[0]}</span><b style="color:var(--text)">${boards[0].score} &middot; ${boards[0].dropped} dropped</b></div>
         <div class="rowBetween"><span>${NAMES[1]}</span><b style="color:var(--text)">${boards[1].score} &middot; ${boards[1].dropped} dropped</b></div>`
      : `<p class="tag" style="margin:2px 0 10px">${MODES[mode].blurb}</p>
         <div class="rowBetween"><span>${NAMES[0]}</span><b style="color:var(--text)">A / D to carry, S to drop</b></div>
         <div class="rowBetween"><span>${NAMES[1]}</span><b style="color:var(--text)">arrows to carry, down to drop</b></div>`;

    const buttons = menuSave
      ? [{ label: 'Continue match', act: 'continueMatch', primary: true },
         { label: 'New match', act: 'start' },
         { label: 'Switch mode', act: 'switchMode' },
         { label: 'How to play', act: 'howto' },
         { label: 'One player', act: 'solo' }]
      : [{ label: 'Play ' + MODES[mode].name, act: 'start', primary: true },
         { label: 'Switch mode', act: 'switchMode' },
         { label: 'How to play', act: 'howto' },
         { label: 'One player', act: 'solo' }];

    Shell.startCard({
      blurb: menuSave
        ? (menuSave.tallyOnly ? 'Your match is still here, between rounds.' : 'Your match is still here. The same marbles are still coming.')
        : 'Two boards, one ring. Tip your see-saws hard enough and your marbles fly into the other field.',
      extra: detail,
      buttons: buttons
    });
  }

  Shell.on({
    start: () => { clearMatch(); menuSave = null; newMatch(false); },
    continueMatch: () => resumeMatch(menuSave),
    nextRound: () => newRound(),
    newMatch: () => newMatch(false),
    menu: () => showMenu(),
    howto: () => Shell.showRules(),
    closeRef: () => {
      if (refCameFromMenu) { showMenu(); return; }     // opened from the menu: go back to it, not to a stranded board
      if (!refWasPaused) Loop.resume();
      // Back to whatever card was open - the round result, the pause card, a
      // result hidden to look at the board - paused or not exactly as it was.
      if (refReturn) { Shell.overlay(refReturn); refReturn = null; return; }
      Shell.hide();
    },
    switchMode: () => {
      if (menuSave && !switchConfirmed) {
        // Switching modes throws the saved match away; say so first.
        switchConfirmed = true;
        Shell.overlay(`<div class="card"><h2>End the saved match?</h2>
          <p class="tag">Switching to ${mode === 'arcade' ? 'Competition' : 'Arcade'} starts fresh. The match on the board is lost.</p>
          <div class="btnRow"><button class="primary" data-act="switchMode">Switch and end it</button>
          <button data-act="menu">Keep the match</button></div></div>`);
        return;
      }
      switchConfirmed = false;
      mode = mode === 'arcade' ? 'competition' : 'arcade'; clearMatch(); menuSave = null; showMenu();
    },
    solo: () => { window.location.href = 'index.html'; }
  });

  /* Both players need the same reference the solo game has, and in a match the
     arsenal is the half that matters most. */
  let refWasPaused = false;
  let refCameFromMenu = false;
  let refReturn = null;
  let switchConfirmed = false;

  function showReference() {
    // Pressed again while its own card is up: it would return to itself, paused.
    if (Shell.isOpen() && Shell.els.overlayInner.querySelector('[data-act="closeRef"]')) return;
    refCameFromMenu = (state === 'menu');
    // Over the round-over card this used to leave no card and no working key.
    refReturn = refCameFromMenu ? null
      : (Shell._peekHtml || (Shell.isOpen() ? Shell.els.overlayInner.innerHTML : null));
    refWasPaused = Loop.paused;
    if (!refWasPaused && !refCameFromMenu) Loop.pause();
    Shell.overlay(V.marbleCard(R, boards ? boards[0] : null, mode === 'arcade') +
      '<div class="btnRow"><button class="primary" data-act="closeRef" data-esc>Back</button></div></div>');
  }

  (function addReferenceButton() {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Marbles';
    b.addEventListener('click', () => showReference());
    Shell.els.tools.insertBefore(b, Shell.els.tools.firstChild);
  })();

  /* A match is saved, but an accidental refresh still asks first; leaving on
     purpose through the back links does not. */
  let leavingOnPurpose = false;
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('a.back')) leavingOnPurpose = true;
  }, true);

  window.addEventListener('beforeunload', (e) => {
    if (state !== 'play') return;
    saveMatch();
    if (leavingOnPurpose) return;
    e.preventDefault();
    e.returnValue = '';
    return '';
  });

  Loop.start(update, draw, { pauseOnHide: false });
  showMenu();

  window.EasyTiltVersus = {
    // 'anim' while either board is still moving, for harnesses written before
    // the two boards had a queue each.
    get state() { return state === 'play' && (busy(0) || busy(1)) ? 'anim' : state; },
    boards: () => boards,
    views: () => views,
    rules: R,
    newRound, dropFor, moveCrane, busy,
    pending: () => pending.slice(),
    setCrane(side, c) { cranes[side] = c; ghostCache[side] = null; },
    cranes: () => cranes.slice(),
    get mode() { return mode; },
    setMode(m) { mode = m; },
    /* Play both queues instantly, landings still waiting for their launches,
       and end exactly as real play does: settle, save, buffered presses. */
    flush() {
      let guard = 0;
      while ((busy(0) || busy(1)) && guard++ < 20000) {
        for (let s = 0; s < 2; s++) {
          if (anims[s]) { const ev = anims[s].ev; anims[s] = null; completeEvent(ev); }
          while (queues[s].length && !(queues[s][0]._wait && !queues[s][0]._wait.done)) {
            const ev = queues[s].shift();
            if (DUR[ev.type] == null) { console.warn('Easy Tilt Versus: no handler for "' + ev.type + '"'); resyncView(s); }
            beginEvent(ev); completeEvent(ev);
          }
          for (let i = 0; i < views[s].tiltTarget.length; i++) views[s].tilt[i] = views[s].tiltTarget[i];
          if (!busy(s)) settle(s);
        }
      }
    }
  };
})();
