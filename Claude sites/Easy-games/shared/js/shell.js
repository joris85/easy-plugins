'use strict';

/* Page chrome for every game: header, stage, overlay cards, HUD, touch layer.
   A game's HTML is then just a script tag; the shell builds the rest. */

const Shell = {
  cfg: null,
  canvas: null,
  ctx: null,
  els: {},
  _acts: {},

  mount(cfg) {
    this.cfg = Object.assign({
      name: 'Game',
      width: 720,
      height: 624,
      max: 720,
      pad: 250,
      tools: ['sound', 'pause', 'help'],
      hud: true,
      // The page column is 940px by default, which is right for a single board
      // but silently clamps a wide one: two boards side by side were being
      // squeezed into less width than one board gets. A game that needs more
      // room asks for it here.
      wrapMax: 0,
      foot: '',
      rules: '',
      root: '../../index.html'
    }, cfg);
    const c = this.cfg;

    const host = document.getElementById('app') || document.body;
    host.innerHTML = `
      <div class="wrap">
        <header class="topbar">
          <a class="back" href="${c.root}">&#9664; Games</a>
          <div class="brand">Easy <span>${c.name}</span></div>
          <div class="clock">
            <div class="statusMain" id="statusMain"></div>
            <div class="statusSub" id="statusSub"></div>
          </div>
          <div class="tools" id="tools"></div>
        </header>
        <div class="stageWrap" id="stageWrap">
          <canvas id="stage" width="${c.width}" height="${c.height}"></canvas>
          <div class="banner" id="banner"></div>
          <div class="overlay hidden" id="overlay"><div id="overlayInner"></div></div>
        </div>
        <div class="touchpad" id="touchpad"></div>
        <div class="hud" id="hud"></div>
        <p class="foot" id="foot">${c.foot}</p>
      </div>`;

    this.els = {
      stageWrap: document.getElementById('stageWrap'),
      canvas: document.getElementById('stage'),
      banner: document.getElementById('banner'),
      overlay: document.getElementById('overlay'),
      overlayInner: document.getElementById('overlayInner'),
      hud: document.getElementById('hud'),
      touchpad: document.getElementById('touchpad'),
      statusMain: document.getElementById('statusMain'),
      statusSub: document.getElementById('statusSub'),
      tools: document.getElementById('tools'),
      foot: document.getElementById('foot')
    };

    this.canvas = this.els.canvas;
    this.ctx = this.canvas.getContext('2d');

    if (c.wrapMax) {
      const wrap = host.querySelector('.wrap');
      if (wrap) wrap.style.maxWidth = c.wrapMax + 'px';
      // The readout row is centred on its own narrower column, which looks
      // stranded under a much wider stage.
      this.els.hud.style.maxWidth = Math.min(c.wrapMax, 1100) + 'px';
    }

    const w = this.els.stageWrap.style;
    w.setProperty('--stage-max', c.max + 'px');
    w.setProperty('--stage-ratio', (c.width / c.height).toFixed(4));
    w.setProperty('--stage-pad', c.pad + 'px');

    this._buildTools();
    this._bindKeys();
    this._bindOverlay();

    if (!c.hud) this.els.hud.style.display = 'none';
    return this;
  },

  /** Change the stage dimensions after mount, for games with variable boards. */
  resize(w, h, max) {
    this.canvas.width = w;
    this.canvas.height = h;
    const st = this.els.stageWrap.style;
    st.setProperty('--stage-max', (max || w) + 'px');
    st.setProperty('--stage-ratio', (w / h).toFixed(4));
    return this;
  },

  /* ---------- tools ---------- */

  _buildTools() {
    const defs = {
      sound: { label: 'Sound on', fn: () => this._toggleMute() },
      pause: { label: 'Pause', fn: () => this.togglePause() },
      restart: { label: 'Restart', fn: () => this._acts.restart && this._acts.restart() },
      help: { label: 'How to play', fn: () => this.showRules() }
    };
    for (const name of this.cfg.tools) {
      const d = defs[name];
      if (!d) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = d.label;
      b.dataset.tool = name;
      b.addEventListener('click', d.fn);
      this.els.tools.appendChild(b);
    }
  },

  _toggleMute() {
    Sfx.init();
    Sfx.setMuted(!Sfx.muted);
    const b = this.els.tools.querySelector('[data-tool="sound"]');
    if (b) { b.textContent = Sfx.muted ? 'Sound off' : 'Sound on'; b.classList.toggle('off', Sfx.muted); }
  },

  _bindKeys() {
    const unlock = () => { Sfx.init(); Sfx.resume(); };
    // While the loop is paused - the Pause card, or the rules opened mid-game -
    // no game key may reach the game. Every game listens on window in the
    // bubble phase and checked only for its menu state, so a paused board still
    // took arrow keys, digits and R: tiles moved, a disc hung in the air behind
    // the card, a marble dropped, a restart landed on a frozen board. Capture
    // runs first, so one listener here covers all of them. Escape and the mute
    // key stay the shell's; a key-capture screen (rebinding) keeps its keys.
    window.addEventListener('keydown', (e) => {
      if (!Loop.paused) return;
      if (typeof Input !== 'undefined' && Input.capture) return;
      if (e.code === 'Escape' || e.code === 'KeyM') return;
      e.stopImmediatePropagation();
    }, true);
    window.addEventListener('keydown', (e) => {
      unlock();
      if (typeof Input !== 'undefined' && Input.capture) return;
      if (e.code === 'Escape') {
        // A game's own card (Tilt's Marbles) marks its way out with data-esc.
        const out = this.isOpen() && this.els.overlayInner.querySelector('[data-esc]');
        if (this._rulesOpen) this.closeRules(); else if (out) out.click(); else this.togglePause();
        return;
      }
      if (e.code === 'KeyM' && !this._boundToPlayer('KeyM')) this._toggleMute();
    });
    window.addEventListener('pointerdown', unlock, { once: true });

    // Leaving the tab pauses, so nobody comes back to a dead snake.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && Loop.running && !Loop.paused && !this.isOpen()) this.togglePause();
    });
  },

  _boundToPlayer(code) {
    if (typeof Input === 'undefined') return false;
    // A game that keeps its own key table (Curve) still claims the codes, and a
    // claimed key is a game key: Green's right turn was muting the sound.
    if (Input.claimed && Input.claimed.has(code)) return true;
    if (!Input.bindings) return false;
    for (let p = 0; p < Input.bindings.length; p++) {
      for (const a in Input.bindings[p]) if (Input.bindings[p][a] === code) return true;
    }
    return false;
  },

  togglePause() {
    if (!Loop.running) return;
    // With the result card stepped aside, Escape or Pause brings it back. A
    // pause card here replaced it for good: no Play again, no Menu.
    if (this._peekHtml) { this._unpeek(); return; }
    if (Loop.paused) {
      // Only the pause card may be dismissed this way.
      if (this._pauseOpen) {
        const under = this._pauseUnder;
        this._pauseUnder = null;
        this.hide();
        this._pauseOpen = false;
        Loop.resume();
        if (under) this.overlay(under, { transparent: true });
      }
    } else if (!this.isOpen() || this.els.overlay.classList.contains('transparent')) {
      // A countdown or a round result is only a notice over the game. Pause
      // used to be dead while one showed; now it steps aside and comes back.
      this._pauseUnder = this.isOpen() ? this.els.overlayInner.innerHTML : null;
      Loop.pause();
      this._pauseOpen = true;
      this.overlay(`
        <div class="card">
          <h2>Paused</h2>
          <div class="btnRow">
            <button class="primary" data-act="resume">Resume</button>
            <a class="back" href="${this.cfg.root}" style="padding:7px 12px">Quit to games</a>
          </div>
        </div>`);
    }
  },

  /** Add a button to the toolbar. For the game's own actions - Undo, Hint, a
      solver - which used to live on keys alone and so did not exist on a phone. */
  /** On a phone a big board is scaled to fit; when that would leave cells
      smaller than a fingertip, let the stage scroll sideways instead. */
  scrollIfTiny(cellPx) {
    const touch = typeof Touch !== 'undefined' && Touch.available;
    const avail = Math.max(200, window.innerWidth - 32);
    const scaled = cellPx * Math.min(1, avail / this.canvas.width);
    this.els.stageWrap.classList.toggle('scrollx', !!(touch && scaled < 16));
    return this;
  },

  tool(label, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', fn);
    this.els.tools.appendChild(b);
    return b;
  },

  /** Register handlers for [data-act] clicks inside overlay cards. */
  on(map) { Object.assign(this._acts, map); return this; },

  _bindOverlay() {
    this.els.overlay.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const act = el.dataset.act;
      if (act === 'resume') { this.togglePause(); return; }
      if (act === 'closeRules') { this.closeRules(); return; }
      if (act === '_peek') { this._peek(); return; }
      if (act === '_unpeek') { this._unpeek(); return; }
      if (this._acts[act]) this._acts[act](el);
    });
  },

  /** "Got it" on the rules card, also what Escape does while it is open. */
  closeRules() {
    // Resume FIRST, on every path. Returning to the previous card while
    // still paused leaves the game frozen with no way back short of a reload.
    const back = this._rulesReturn;
    this._rulesReturn = null;
    this._rulesOpen = false;
    if (this._rulesWasPaused) { this._rulesWasPaused = false; Loop.resume(); }
    if (back) { this.overlay(back, { transparent: this._rulesReturnClear }); return; }
    this.hide();
  },

  /* ---------- overlay ---------- */

  overlay(html, opts) {
    this._rulesOpen = false;
    this._endPeek();
    this.els.overlayInner.innerHTML = html;
    this.els.overlay.classList.remove('hidden');
    underBar();          // the toolbar may have grown a row since the last card
    this.els.overlay.classList.toggle('transparent', !!(opts && opts.transparent));
    return this;
  },

  hide() {
    this.els.overlay.classList.add('hidden');
    this.els.overlayInner.innerHTML = '';
    this._countKey = null;
    this._rulesOpen = false;
    this._pauseUnder = null;
    this._endPeek();
    // If the card being hidden was the shell's own pause card or the rules card,
    // the loop was paused on its behalf and nothing else will resume it. A game
    // that restarts with R while such a card is open calls hide() and then
    // stood frozen with no card left to resume from; only a reload got it back.
    // Pauses a game took itself are not touched - they carry no shell flag.
    if (this._pauseOpen || this._rulesWasPaused) {
      this._pauseOpen = false;
      this._rulesWasPaused = false;
      this._rulesReturn = null;
      if (Loop.paused) Loop.resume();
    }
    return this;
  },

  isOpen() { return !this.els.overlay.classList.contains('hidden'); },

  showRules() {
    if (!this.cfg.rules) return;
    // Remember whatever card is open so "Got it" returns to it. Without this,
    // reading the rules from a start card leaves an empty board and no way back.
    this._rulesReturnClear = !this._peekHtml && this.isOpen() && this.els.overlay.classList.contains('transparent');
    this._rulesReturn = this._peekHtml || (this.isOpen() ? this.els.overlayInner.innerHTML : null);
    this._rulesWasPaused = !Loop.paused && Loop.running;
    if (this._rulesWasPaused) Loop.pause();
    this.overlay(`<div class="card wide">
      <h2>How to play</h2>
      ${this.cfg.rules}
      <div class="btnRow"><button class="primary" data-act="closeRules">Got it</button></div>
    </div>`);
    this._rulesOpen = true;
  },

  /** Start screen. buttons: [{label, act, primary}] */
  startCard(opts) {
    const btns = (opts.buttons || [{ label: 'Start', act: 'start', primary: true }])
      .map((b) => `<button class="${b.primary ? 'primary' : ''}" data-act="${b.act}">${b.label}</button>`).join('');
    this.overlay(`<div class="card">
      <h1>Easy <span>${this.cfg.name}</span></h1>
      <p class="tag">${opts.blurb || ''}</p>
      ${opts.extra || ''}
      <div class="btnRow">${btns}</div>
    </div>`);
  },

  /** Game over screen with score and personal best. */
  gameOverCard(opts) {
    const btns = (opts.buttons || [{ label: 'Play again', act: 'start', primary: true }])
      .map((b) => `<button class="${b.primary ? 'primary' : ''}" data-act="${b.act}">${b.label}</button>`).join('');
    const bestLine = opts.best == null || String(opts.best).startsWith('--') ? '' :      // no best yet: say nothing
      `<div class="rowBetween"><span>Your best</span><b style="color:var(--text)">${opts.best}</b></div>`;
    this.overlay(`<div class="card">
      <h2>${opts.title || 'Game over'}</h2>
      ${opts.scoreLabel ? `<p class="tag" style="margin-bottom:4px">${opts.scoreLabel}</p>` : ''}
      ${opts.score != null ? `<div class="bigNum">${opts.score}</div>` : ''}
      ${opts.isNew ? '<p class="tag" style="color:var(--good);margin-top:6px">New personal best</p>' : ''}
      ${opts.extra || ''}
      ${bestLine}
      <div class="btnRow">${btns}</div>
      <button type="button" class="linkBtn" data-act="_peek">Hide this card to see the game</button>
    </div>`);
  },

  /* The game-over card covers the board it is reporting on: the finished
     picture, the last tower, the crash site. "Hide this card" steps it aside
     and leaves one small button to bring it back. */
  _peek() {
    this._peekHtml = this.els.overlayInner.innerHTML;
    this.els.overlay.classList.add('hidden');
    // The way back lives in the toolbar: a button on the stage always covered
    // some part of the board the player hid the card to look at.
    this._peekBtn = this.tool('Show the result', () => this._unpeek());
    this._peekBtn.classList.add('primary');
  },
  _unpeek() {
    const html = this._peekHtml;
    this._endPeek();
    if (html) { this.els.overlayInner.innerHTML = html; this.els.overlay.classList.remove('hidden'); }
  },
  _endPeek() {
    this._peekHtml = null;
    if (this._peekBtn) { this._peekBtn.remove(); this._peekBtn = null; }
  },

  /** Countdown that only rebuilds when the number changes, so the CSS pop animation runs. */
  countdown(n, label) {
    const key = label + ':' + n;
    if (this._countKey === key) return;
    this._countKey = key;
    this.overlay(`<div style="text-align:center">
      <div style="font-size:13px;color:var(--dim);letter-spacing:2px;text-transform:uppercase">${label || ''}</div>
      <div class="bigNum" style="font-size:clamp(56px,16vw,120px);color:#fff">${n > 0 ? n : 'GO'}</div>
    </div>`, { transparent: true });
  },

  /* ---------- readouts ---------- */

  status(main, sub) {
    if (main != null) this.els.statusMain.textContent = main;
    if (sub != null) this.els.statusSub.textContent = sub;
    return this;
  },

  urgent(on) { this.els.statusMain.classList.toggle('urgent', !!on); return this; },

  hud(html) { this.els.hud.innerHTML = html; return this; },

  /** Convenience: a row of LABEL / VALUE readout tiles. */
  readouts(items) {
    this.els.hud.innerHTML = '<div class="readouts">' + items.map((i) =>
      `<div class="readout ${i.accent ? 'accent' : ''}"><em>${i.label}</em><b>${i.value}</b></div>`).join('') + '</div>';
    return this;
  },

  /** front: the message is about the open card, so it shows above it. */
  banner(text, front) {
    const el = this.els.banner;
    el.textContent = text;
    el.classList.toggle('front', !!front);
    el.classList.remove('show');
    void el.offsetWidth;      // restart the animation
    el.classList.add('show');
    return this;
  },

  /** R in the middle of a game asks first; a second press within 2.5 s restarts. */
  askRestart(midGame, restart) {
    if (midGame && !(Loop.time - this._restartAsked < 2.5)) {
      this._restartAsked = Loop.time;
      this.banner('Press R again to restart');
      return;
    }
    this._restartAsked = undefined;
    restart();
  },

  foot(html) { this.els.foot.innerHTML = html; return this; },

  touch(opts) { Touch.mount(this.els.touchpad, opts); return this; }
};
