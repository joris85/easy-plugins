'use strict';

/* Easy Tilt - drawing.

   The geometry here encodes the one idea that makes the board readable: the
   CEILING IS FIXED. A cup tilted down sits a ball's diameter lower and so has
   room for eight; a level cup holds seven; a raised cup only six. All three
   stacks reach exactly the same height. That is why loading one pan squeezes
   the other, and the danger line makes it visible at a glance.

   Accessibility decisions, taken deliberately because the original struggled here:
   - The weight numeral sits on a flat high-contrast plate, so it stays readable
     whatever the ball beneath it is doing. It is the primary signal, which is
     why every marble wears the same plain ring rather than a per-colour
     silhouette: the symbols were competing with the numbers for attention.
   - The clear flash is drawn UNDER the marbles and capped in opacity, so it
     never hides the board at the moment you most need to read it.
   - A ghost preview shows where the marble will land and which scale it will
     tip, before you commit. */

const TiltRender = (function () {

  const G = {
    W: 600, H: 620,
    cols: 8,
    pitch: 66,
    ballD: 46,
    get ballR() { return this.ballD / 2; },
    firstX: 69,                 // centre of column 0
    cupLevelY: 470,             // cup surface when the see-saw is level
    ceilingY: 148,              // the danger line; every stack tops out here
    depotY: 34,
    depotGap: 32,
    craneY: 108,
    railY: 556,
    weightY: 588
  };

  const COLOURS = [
    { name: 'red',    base: '#e8453c', light: '#ff8b83', dark: '#8e1c16' },
    { name: 'blue',   base: '#3f8ef0', light: '#95c6ff', dark: '#174f96' },
    { name: 'green',  base: '#3fb457', light: '#8ee6a0', dark: '#157030' },
    { name: 'yellow', base: '#e5b52a', light: '#ffe083', dark: '#8d6a00' },
    { name: 'purple', base: '#9b6cf0', light: '#d9c2ff', dark: '#5b2f9e' },
    { name: 'orange', base: '#f0842a', light: '#ffbd82', dark: '#93460a' },
    { name: 'cyan',   base: '#2fc9c0', light: '#96eee9', dark: '#0d7770' },
    { name: 'pink',   base: '#ef6bbf', light: '#ffb6e2', dark: '#96276e' }
  ];

  /* Every drawing routine positions itself through colX, so shifting one number
     moves an entire field. That is how a versus match puts two boards side by
     side without any of them knowing there is a second one. */
  let originX = 0;
  const setOrigin = (x) => { originX = x; };
  const colX = (col) => originX + G.firstX + col * G.pitch;
  const fieldWidth = () => G.firstX * 2 + (G.cols - 1) * G.pitch;

  /** Cup surface height for a column, given its see-saw's tilt state. */
  function cupY(tilt, col) {
    if (tilt === 0) return G.cupLevelY;
    const down = (tilt > 0 && col % 2 === 1) || (tilt < 0 && col % 2 === 0);
    return G.cupLevelY + (down ? G.ballD : -G.ballD);
  }

  /** Centre of the marble at `row` in a column whose cup sits at `cy`. */
  const rowY = (cy, row) => cy - G.ballR - row * G.ballD;

  /* ---------- background ---------- */

  /** The playfield panel only, so two of them can sit on one canvas. */
  function drawBackground(ctx) {
    // Everything here is measured from the field origin, not the canvas, so a
    // second field can be painted beside the first.
    const ox = originX;
    ctx.fillStyle = '#161d2b';
    ctx.fillRect(ox, 0, G.W, G.H);

    // Lane gutters, so the eight columns read as separate shafts.
    for (let c = 0; c < G.cols; c++) {
      const x = colX(c);
      ctx.fillStyle = c % 2 === 0 ? 'rgba(255,255,255,.022)' : 'rgba(255,255,255,.038)';
      ctx.fillRect(x - G.pitch / 2 + 2, G.ceilingY - 14, G.pitch - 4, G.railY - G.ceilingY + 14);
    }

    // The danger line: every stack, whatever its tilt, tops out here.
    ctx.strokeStyle = 'rgba(255,84,112,.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([9, 7]);
    ctx.beginPath();
    ctx.moveTo(ox + 14, G.ceilingY);
    ctx.lineTo(ox + G.W - 14, G.ceilingY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,84,112,.55)';
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('OVERLOAD', ox + 16, G.ceilingY - 4);

    // Floor rail the cogs sit on.
    const g = ctx.createLinearGradient(0, G.railY - 8, 0, G.railY + 16);
    g.addColorStop(0, '#39415a');
    g.addColorStop(1, '#222a3d');
    ctx.fillStyle = g;
    ctx.fillRect(ox + 10, G.railY - 8, G.W - 20, 24);
    ctx.fillStyle = 'rgba(255,255,255,.10)';
    ctx.fillRect(ox + 10, G.railY - 8, G.W - 20, 3);
  }

  /* ---------- the see-saw mechanism ---------- */

  /**
   * Two vertical pillars with cupped tops, meshed by a cog at floor level, so
   * one rises exactly as far as the other falls. Not a plank on a pivot.
   */
  function drawScale(ctx, scale, tiltAnim) {
    const left = scale * 2, right = left + 1;
    const lx = colX(left), rx = colX(right);
    const mid = (lx + rx) / 2;

    drawPillar(ctx, lx, animCupY(tiltAnim, left));
    drawPillar(ctx, rx, animCupY(tiltAnim, right));

    // Cog between them, rotated by the tilt so the linkage reads.
    const cogR = 15;
    ctx.save();
    ctx.translate(mid, G.railY);
    ctx.rotate(tiltAnim * 0.5);
    ctx.fillStyle = '#4d5773';
    ctx.beginPath();
    ctx.arc(0, 0, cogR, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = '#68739a';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * 6.283;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * cogR * 0.72, Math.sin(a) * cogR * 0.72);
      ctx.lineTo(Math.cos(a) * (cogR + 4), Math.sin(a) * (cogR + 4));
      ctx.stroke();
    }
    ctx.fillStyle = '#2b3550';
    ctx.beginPath();
    ctx.arc(0, 0, cogR * 0.35, 0, 6.283);
    ctx.fill();
    ctx.restore();
  }

  // Smoothed cup height, driven by an animated tilt value in [-1, 1].
  function animCupY(t, col) {
    const down = col % 2 === 1 ? t : -t;         // +1 when this pan is down
    return G.cupLevelY + down * G.ballD;
  }

  function drawPillar(ctx, x, cy) {
    // Shaft with ratchet teeth down its inner edge.
    const w = 14;
    const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    g.addColorStop(0, '#2b3550');
    g.addColorStop(0.5, '#4d5773');
    g.addColorStop(1, '#2b3550');
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, cy, w, G.railY - cy);

    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 1.5;
    for (let y = cy + 8; y < G.railY; y += 9) {
      ctx.beginPath();
      ctx.moveTo(x - w / 2, y);
      ctx.lineTo(x + w / 2, y);
      ctx.stroke();
    }

    // The cup the bottom marble rests in.
    const cw = G.ballD * 0.92;
    ctx.fillStyle = '#5f6b8b';
    ctx.beginPath();
    ctx.moveTo(x - cw / 2, cy + 12);
    ctx.quadraticCurveTo(x - cw / 2, cy - 4, x, cy - 4);
    ctx.quadraticCurveTo(x + cw / 2, cy - 4, x + cw / 2, cy + 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.fillRect(x - cw / 2, cy - 4, cw, 3);
  }

  /* The whole catalogue, in one place, so the game can explain itself and both
     the single player and versus screens tell the same story.
     group: 'basic'  - always in play
            'level'  - arrives as the levels climb
            'arcade' - a match only, earned by clearing, useless until thrown
                       into the other player's field */
  const MARBLE_INFO = [
    ['plain',      'Marble',          'basic',  'Carries a weight. Match three side by side.'],
    ['joker',      'Joker',           'basic',  'Stands in for any colour, or for a Heart. One arrives every fifteen marbles.'],
    ['heart',      'Heart',           'basic',  'What a marble becomes thrown off the edge. Throw a Heart off and it returns a Bomb.'],
    ['stone',      'Stone',           'basic',  'Dead weightless rubble. Never matches. Only force removes one: a Crusher, a zap, a Bomb or a Sting.'],
    ['silver',     'Silver Star',     'basic',  'One per level. Three in a row sweeps the whole board, but pays nothing.'],
    ['gold',       'Golden Star',     'basic',  'Two Silver Stars stacked melt into one. Three in a row sweeps the board AND pays.'],
    ['question',   'Question Mark',   'level',  'Stays blank in the depot and only decides what it is the moment you collect it.'],
    ['shadow',     'Shadow',          'level',  'Blacks out its own column for a while. The marbles are unchanged; you just cannot read them.'],

    ['bomb',       'Bomb',            'level',  'Blows away the marble it lands on and those beside and below it. On an empty pan it lies armed instead, and goes off when something lands on it.'],
    ['crusher',    'Crusher',         'level',  'Destroys the entire column it lands in, stones included.'],
    ['sting',      'Sting',           'level',  'Punctures the marble it lands on.'],
    ['zappile',    'Pile Zap',        'level',  'Destroys everything beneath it in the column.'],
    ['zaprow',     'Row Zap',         'level',  'Destroys the whole row it lands in, straight across the board.'],
    ['zaptop',     'Top Zap',         'level',  'Takes the top marble off every column at once.'],
    ['zapdiag',    'Diagonal Zap',    'level',  'Destroys both diagonals crossing it.'],
    ['colzap',     'Colour Zap',      'level',  'Destroys every marble of the colour it lands on, anywhere on the board.'],

    ['tint',       'Tint',            'level',  'Repaints its whole column to the colour it landed on. Destroys nothing.'],
    ['tint3',      'Tint 3x3',        'level',  'Repaints the marble it lands on, and those beside and below it, to that marble\'s colour.'],
    ['tinydepot',  'Tiny Depot',      'level',  'Repaints the bottom marble of every column - the row the see-saws actually move.'],
    ['flash',      'Flash',           'level',  'Repaints two marbles per row inside a triangle spreading down from it.'],
    ['flashdiag',  'Flash Diagonal',  'level',  'Repaints the two diagonals running down from it.'],
    ['triflash',   'Triangle Flash',  'level',  'Repaints an entire triangle beneath it. The widest brush in the game.'],
    ['coljoker',   'Colour Joker',    'level',  'Turns every marble of one colour into Jokers.'],
    ['colbomb',    'Colour Bomb',     'level',  'Turns every marble of one colour into armed Bombs. The board becomes a minefield: the next marble to land in a mined column sets off its top mine.'],

    ['stonemaker', 'Stonemaker',      'arcade', 'Turns a three by three block of their board to stone.'],
    ['colstone',   'Colour Stone',    'arcade', 'Turns every marble of one colour in their field to stone.'],
    ['tower',      'Tower',           'arcade', 'Fills one of their columns to the brim with stone. No room left to work, and the first rise of that see-saw overloads it.'],
    ['blocker',    'Blocker',         'arcade', 'Sits there and seals the columns either side. Nothing dropped or thrown can land beside it until it is destroyed.'],
    ['twister',    'Twister',         'arcade', 'Scoops one of their pans and scatters the marbles across their field.'],
    ['leveller',   'Leveller',        'arcade', 'Drops every weight in one of their columns to nothing, wrecking their balance.'],
    ['shadowmaker','Shadowmaker',     'arcade', 'Blacks out a three by three block of their board.'],
    ['shadowclock','Shadow Clock',    'arcade', 'Blacks out their entire field for a while.']
  ];

  /**
   * The marble reference card, built from the catalogue above so it can never
   * drift from what the game actually has. Grouped, because 32 entries in one
   * list is a wall rather than an explanation.
   *
   * versus: show the Arcade arsenal as live rather than as a locked preview.
   */
  function marbleList(R, board, versus) {
    const unlocked = board ? R.unlockedKinds(board) : [];
    const GROUPS = [
      ['basic',  'Always in play', ''],
      ['level',  'Arriving as the levels climb',
       'Every one of these needs to land on top of something. Dropped into an empty pan it does nothing and lies there taking up a slot, until a see-saw throws it somewhere it can work.'],
      ['arcade', versus ? 'The arsenal - earned by clearing' : 'The arsenal - two player Arcade mode only',
       versus
         ? 'Clear an ODD number of marbles and you earn something useful. Clear an EVEN number and you earn one of these, which does nothing in your own field. You have to catapult it into theirs.'
         : 'These only exist in the two player Arcade mode, where they are earned by clearing and thrown at the other player.']
    ];

    let html = '<p class="tag" style="margin:0 0 4px">A special is <b>weightless</b> and carries a <b>symbol</b> instead of a number. ' +
               'They turn up in any colour, so it is the symbol that identifies them.</p>';

    for (const [group, title, note] of GROUPS) {
      const rows = MARBLE_INFO.filter((r) => r[2] === group).map((r, i) => {
        const kind = r[0], name = r[1], what = r[3];
        const rule = R.UNLOCK.find((u) => u.kind === kind);
        const locked = !versus && rule && unlocked.indexOf(kind) < 0;
        const dim = locked || (group === 'arcade' && !versus);
        const tag = locked ? ' <span class="gtag">level ' + rule.level + '</span>' : '';
        // Ordinary marbles show a weight; every special is weightless and shows
        // its symbol instead. Colours are cycled purely so the strip is not one
        // flat block of the same hue.
        const swatch = marbleSwatch(R.KIND, kind, i % COLOURS.length,
                                    kind === 'plain' ? 4 : 0, 34);
        return '<div style="opacity:' + (dim ? 0.5 : 1) + ';display:flex;gap:9px;align-items:flex-start">' +
               '<span style="flex:0 0 34px;line-height:0">' + swatch + '</span>' +
               '<span><b>' + name + '</b>' + tag + '<br>' + what + '</span></div>';
      }).join('');
      html += '<h3 style="margin:16px 0 6px;font-size:14px;color:var(--accent)">' + title +
              ' <span style="color:var(--dim);font-weight:400">(' +
              MARBLE_INFO.filter((r) => r[2] === group).length + ')</span></h3>' +
              (note ? '<p class="tag" style="margin:0 0 8px">' + note + '</p>' : '') +
              '<div class="specials">' + rows + '</div>';
    }
    return html;
  }

  /** The same catalogue wrapped as a standalone card. */
  function marbleCard(R, board, versus) {
    return '<div class="card wide"><h2>The marbles</h2>' +
      '<p class="tag">Specials weigh nothing at all, so dropping one never tips a scale.</p>' +
      marbleList(R, board, versus);
  }

  /**
   * A picture of the marble itself, drawn by the same routine that draws it on
   * the board, so the reference can never show something the game does not.
   * A text glyph told you the symbol; it did not tell you what to look for.
   */
  function marbleSwatch(K, kind, colour, weight, px) {
    const side = G.ballD + 14;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const cv = document.createElement('canvas');
    cv.width = Math.round(side * dpr);
    cv.height = Math.round(side * dpr);
    const c = cv.getContext('2d');
    c.scale(dpr, dpr);
    drawMarble(c, { id: -1, kind, colour, weight }, side / 2, side / 2 - 2, 1, K);
    return '<img alt="" width="' + px + '" height="' + px + '" src="' + cv.toDataURL() + '">';
  }

  function glyphFor(kind) {
    if (kind === 'plain') return '\u25cf';
    if (kind === 'stone') return '\u2b22';
    return EXTRA_GLYPH[kind] || '?';
  }

  /* ---------- marbles ---------- */

  /* Glass marbles. Each one is shaded pixel by pixel as a small sphere of
     coloured glass with a paler ribbon twisting through it, once, into a
     sprite; after that drawing a marble is one drawImage. Twelve swirls per
     colour, picked by the marble's id, so a pile never shows a repeat pattern
     and a marble keeps its own swirl for as long as it lives. */
  const SWIRLS = 12;
  const glassCache = new Map();
  const hexRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };

  function hash3(x, y, z, s) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1440662683) ^ Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  function noise3(x, y, z, s) {
    const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    let fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    const L = (p, q, t) => p + (q - p) * t;
    const c = (dx, dy, dz) => hash3(ix + dx, iy + dy, iz + dz, s);
    return L(L(L(c(0, 0, 0), c(1, 0, 0), fx), L(c(0, 1, 0), c(1, 1, 0), fx), fy),
             L(L(c(0, 0, 1), c(1, 0, 1), fx), L(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
  }
  function fbm3(x, y, z, s) {
    let v = 0, a = 0.5;
    for (let i = 0; i < 4; i++) { v += a * noise3(x, y, z, s + i); x *= 2.03; y *= 2.03; z *= 2.03; a *= 0.5; }
    return v / 0.9375;
  }

  const LIGHT = (() => { const v = [-0.48, -0.62, 0.62], n = Math.hypot(v[0], v[1], v[2]); return v.map((c) => c / n); })();

  function glassSprite(colour, swirl) {
    const key = colour * SWIRLS + swirl;
    if (glassCache.has(key)) return glassCache.get(key);
    const px = G.ballD * 2, seed = 100 + key;
    const cv = document.createElement('canvas');
    cv.width = cv.height = px;
    const c = cv.getContext('2d');
    const img = c.createImageData(px, px);
    const col = COLOURS[colour];
    const dark = hexRgb(col.dark), white = [255, 255, 255];
    const glass = mix3(dark, hexRgb(col.base), 0.55), ribbon = mix3(hexRgb(col.light), white, 0.45);
    // each marble is turned a different way
    const ra = hash3(seed, 1, 2, 3) * 6.283, rb = hash3(seed, 4, 5, 6) * 6.283;
    const ca = Math.cos(ra), sa = Math.sin(ra), cb = Math.cos(rb), sb = Math.sin(rb);
    const hz = LIGHT[2] + 1, hn = Math.hypot(LIGHT[0], LIGHT[1], hz);

    for (let j = 0; j < px; j++) {
      for (let i = 0; i < px; i++) {
        const u = (i + 0.5) / px * 2 - 1, v = (j + 0.5) / px * 2 - 1;
        const d = Math.hypot(u, v);
        if (d >= 1) continue;
        const z = Math.sqrt(1 - d * d);
        const x1 = u * ca - z * sa, z1 = u * sa + z * ca;
        const y2 = v * cb - z1 * sb, z2 = v * sb + z1 * cb;
        const facing = u * LIGHT[0] + v * LIGHT[1];
        const diff = Math.max(0, facing + z * LIGHT[2]);
        const ndh = Math.max(0, (u * LIGHT[0] + v * LIGHT[1] + z * hz) / hn);
        const w = fbm3(x1 * 1.4, y2 * 1.4, z2 * 1.4, seed) * 5.5;
        const vein = smooth(0.62, 0.96, Math.abs(Math.sin(x1 * 2.6 + w)));
        // light that has passed through the glass glows on the far side
        const through = Math.max(0, -facing) * (1 - z * 0.55);
        const shade = (0.34 + 0.6 * diff + 0.55 * through) * (0.72 + 0.28 * smooth(0, 0.35, z));
        const shine = sat(Math.pow(ndh, 46) * 1.15 + Math.pow(ndh, 8) * 0.12);
        const body = mix3(glass, ribbon, vein * 0.85);
        const o = (j * px + i) * 4;
        img.data[o] = (body[0] * shade) * (1 - shine) + 255 * shine;
        img.data[o + 1] = (body[1] * shade) * (1 - shine) + 255 * shine;
        img.data[o + 2] = (body[2] * shade) * (1 - shine) + 255 * shine;
        img.data[o + 3] = 255 * sat((1 - d) * px / 2);
      }
    }
    c.putImageData(img, 0, 0);
    glassCache.set(key, cv);
    return cv;
  }

  /** One marble, at a given centre and scale. */
  function drawMarble(ctx, m, x, y, scale, K) {
    const r = G.ballR * (scale == null ? 1 : scale);
    if (r <= 0.5) return;

    // _disp holds the appearance the player should still be seeing, when the
    // simulation has already changed the marble but the animation has not
    // reached that event yet.
    const shown = m._disp || m;
    if (shown.kind === K.STONE) return drawStone(ctx, x, y, r);
    // Blacked out by a Shadow. The marble is unchanged underneath - the player
    // has lost the information, not the marble.
    if (m.darkNow) return drawDark(ctx, x, y, r);

    const colour = shown.colour % COLOURS.length;
    const extra = shown.kind !== K.PLAIN;

    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.82, r * 0.82, r * 0.3, 0, 0, 6.283);
    ctx.fill();

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const swirl = ((m.id | 0) % SWIRLS + SWIRLS) % SWIRLS;
    ctx.drawImage(glassSprite(colour, swirl), x - r, y - r, r * 2, r * 2);

    if (extra) drawExtraBadge(ctx, shown, x, y, r, K);
    else drawWeight(ctx, shown.weight == null ? m.weight : shown.weight, x, y, r);
  }

  /** The numeral, painted straight onto the glass with a dark outline so it
      reads over the pale ribbon as well as over the colour. */
  function drawWeight(ctx, weight, x, y, r) {
    const digits = String(weight).length;
    const size = digits > 2 ? 0.6 : (digits > 1 ? 0.8 : 0.95);
    ctx.font = '800 ' + (r * size).toFixed(1) + 'px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(8,10,18,.88)';
    ctx.lineWidth = Math.max(2.5, r * 0.2);
    ctx.strokeText(weight, x, y + r * 0.06);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(weight, x, y + r * 0.06);
  }

  /* One glyph per kind. They are grouped so the families read at a glance:
     arrows destroy, circles repaint, and the Arcade arsenal is all heavy
     blocks and shapes you would not want landing in your field. */
  const EXTRA_GLYPH = {
    // The stars had no glyph at all and were falling through to the '?'
    // fallback - the two biggest rewards in the game, drawn as unknowns.
    silver: '☆', gold: '★', joker: '✦', bomb: '✹', crusher: '▼', heart: '♥',
    sting: '✸', question: '?',
    // zaps destroy along a shape
    colzap: '✖', zaptop: '▲', zaprow: '↔', zappile: '↓', zapdiag: '✕',
    // tints and flashes repaint a shape
    tint: '◐', tint3: '◍', flash: '◇', flashdiag: '◈', triflash: '▽', tinydepot: '▁',
    // colour converters
    coljoker: '✧', colbomb: '❂', colstone: '⬢',
    // the arcade arsenal
    stonemaker: '⬣', tower: '⏏', twister: '✺', leveller: '⊟',
    blocker: '⊠', shadowmaker: '◧', shadowclock: '◑', shadow: '◒'
  };

  function drawExtraBadge(ctx, m, x, y, r, K) {
    // Extras never carry a number, because they never carry weight.
    ctx.fillStyle = 'rgba(12,16,26,.78)';
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#ffe08a';
    ctx.font = '700 ' + (r * 0.78).toFixed(1) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(EXTRA_GLYPH[m.kind] || '?', x, y + 1);
  }

  /** A marble you cannot read. Deliberately featureless. */
  function drawDark(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(0,0,0,.38)';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.82, r * 0.82, r * 0.3, 0, 0, 6.283);
    ctx.fill();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, '#2a3044');
    g.addColorStop(1, '#0a0d15');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.30)';
    ctx.font = '700 ' + (r * 0.9).toFixed(1) + 'px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', x, y + 1);
  }

  function drawStone(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.beginPath();
    ctx.ellipse(x, y + r * 0.82, r * 0.8, r * 0.28, 0, 0, 6.283);
    ctx.fill();
    ctx.fillStyle = '#5a6377';
    ctx.beginPath();
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * 6.283;
      const rr = r * (0.82 + ((i * 37) % 5) * 0.04);
      i === 0 ? ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
              : ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#3b4356';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  /* ---------- the weight readout ---------- */

  /**
   * Per-column totals, plus - on each see-saw - the DIFFERENCE. That number is
   * the launch distance, so without it the player subtracts pairs by eye every
   * single turn.
   */
  function drawWeights(ctx, weights, tilts, critical) {
    for (let s = 0; s < tilts.length; s++) {
      const l = s * 2, r = l + 1;
      const d = weights[r] - weights[l];
      const mid = (colX(l) + colX(r)) / 2;
      if (d === 0) {
        ctx.fillStyle = 'rgba(255,255,255,.30)';
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('level', mid, G.railY - 28);
      } else {
        ctx.fillStyle = '#ffb02e';
        ctx.font = '700 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText((d > 0 ? '\u25b6 ' : '\u25c0 ') + Math.abs(d), mid, G.railY - 28);
      }
    }
    for (let c = 0; c < G.cols; c++) {
      const x = colX(c);
      const crit = critical[c];
      ctx.fillStyle = crit ? 'rgba(255,84,112,.22)' : 'rgba(255,255,255,.05)';
      roundRect(ctx, x - G.pitch / 2 + 5, G.weightY - 13, G.pitch - 10, 26, 6);
      ctx.fill();
      ctx.strokeStyle = crit ? 'rgba(255,84,112,.7)' : 'rgba(255,255,255,.10)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = crit ? '#ff8b96' : '#c3ccdf';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(weights[c], x, G.weightY + 1);
    }
  }

  /* ---------- depot and crane ---------- */

  /**
   * Drawn bottom-up. Index 0 is the marble the crane will be handed NEXT, so it
   * hangs in the LOWEST slot, nearest the claw, with the rest of the queue
   * stacked above it. Drawing it at the top instead reads as "this one is next"
   * to anyone used to a preview queue, and it contradicts the gravity they then
   * watch happen when the marble above drops into the vacated slot.
   */
  function drawDepot(ctx, depot, K, craneCol, depth) {
    for (let c = 0; c < G.cols; c++) {
      const x = colX(c);
      // A column can hold one more than the drawn depth when every marble in
      // it is special and nothing plain could make way; the queue simply
      // stacks one higher rather than losing an earned extra.
      const slots = Math.max(depth || 2, depot[c].length);
      // A third marble squeezes the queue rather than hanging below it: at the
      // normal spacing it sat under the crane and outside the highlight box.
      const gap = Math.min(G.depotGap, Math.floor(42 / (slots - 1)));
      for (let d = depot[c].length - 1; d >= 0; d--) {
        const y = G.depotY + (slots - 1 - d) * gap;
        const s = d === 0 ? 0.7 : 0.58;
        ctx.globalAlpha = d === 0 ? 1 : 0.82;
        drawMarble(ctx, depot[c][d], x, y, s, K);
        ctx.globalAlpha = 1;
      }
      if (c === craneCol) {
        ctx.strokeStyle = 'rgba(255,176,46,.7)';
        ctx.lineWidth = 2;
        roundRect(ctx, x - G.pitch / 2 + 4, G.depotY - 22, G.pitch - 8, G.depotGap + 42, 8);
        ctx.stroke();
      }
    }
  }

  function drawCrane(ctx, col, held, K) {
    const x = colX(col);
    ctx.strokeStyle = '#68739a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(originX + 20, G.craneY - 22);
    ctx.lineTo(originX + G.W - 20, G.craneY - 22);
    ctx.stroke();

    ctx.fillStyle = '#4d5773';
    roundRect(ctx, x - 22, G.craneY - 30, 44, 18, 4);
    ctx.fill();
    ctx.strokeStyle = '#68739a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 12, G.craneY - 12); ctx.lineTo(x - 12, G.craneY - 2);
    ctx.moveTo(x + 12, G.craneY - 12); ctx.lineTo(x + 12, G.craneY - 2);
    ctx.stroke();

    if (held) drawMarble(ctx, held, x, G.craneY + 12, 1, K);
  }

  /** An empty crane, before the first press: where the marble will hang, and what to do. */
  function drawPickHint(ctx, col) {
    const x = colX(col), y = G.craneY + 12;
    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = 'rgba(255,176,46,.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, G.ballR - 2, 0, 6.283);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ffb02e';
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('pick', x, y - 6);
    ctx.fillText('up', x, y + 7);
    ctx.restore();
  }

  /** A label on a dark plate, so it reads over marbles. Near the ceiling it
      goes BELOW its anchor: above would put it on the crane and the depot. */
  function plateLabel(ctx, text, x, anchorY, colour) {
    const above = anchorY - G.ballR - 13;
    const y = above >= G.ceilingY + 14 ? above : anchorY + G.ballR + 13;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const w = ctx.measureText(text).width + 12;
    const px = Math.min(Math.max(x, w / 2 + 4), G.W - w / 2 - 4);
    ctx.fillStyle = 'rgba(12,16,28,.86)';
    roundRect(ctx, px - w / 2, y - 10, w, 20, 6);
    ctx.fill();
    ctx.fillStyle = colour;
    ctx.fillText(text, px, y + 0.5);
  }

  /* ---------- the ghost preview ---------- */

  /**
   * Before you commit: where it lands, whether that kills you, which marble the
   * tip will throw, and where that one ends up. The original made the player do
   * all of this in their head, which is the best-documented reason people
   * played it for years without understanding it.
   */
  function drawGhost(ctx, info, K) {
    const x = colX(info.col);
    const y = rowY(animCupY(info.cupTilt, info.col), info.row);

    ctx.save();
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = info.fatal ? 'rgba(255,84,112,.95)' : 'rgba(255,176,46,.75)';
    ctx.lineWidth = info.fatal ? 3 : 2;
    ctx.beginPath();
    ctx.arc(x, y, G.ballR - 2, 0, 6.283);
    ctx.stroke();
    ctx.setLineDash([]);

    if (info.fatal) {
      // The pan that overflows is often NOT the one being dropped into: a drop
      // can raise a neighbour below its own height, level a see-saw so a full
      // pan loses its eighth slot, or catapult a marble into a pan that is
      // already full. Mark the pan that actually dies, or the warning points at
      // the wrong end of the board.
      const fc = info.fatalCol == null || info.fatalCol < 0 ? info.col : info.fatalCol;
      const elsewhere = fc !== info.col;
      const fx = colX(fc);
      const fy = elsewhere ? rowY(animCupY(info.fatalCupTilt, fc), info.fatalRow) : y;

      if (elsewhere) {
        // Still show where the marble itself goes, then draw a line to the pan
        // it kills, so the connection is visible rather than a guess.
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255,84,112,.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y); ctx.lineTo(fx, fy);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.strokeStyle = 'rgba(255,84,112,.95)';
      ctx.lineWidth = 3;
      const k = G.ballR * 0.4;
      ctx.beginPath();
      ctx.moveTo(fx - k, fy - k); ctx.lineTo(fx + k, fy + k);
      ctx.moveTo(fx + k, fy - k); ctx.lineTo(fx - k, fy + k);
      ctx.stroke();
      plateLabel(ctx, elsewhere ? 'overloads that pan' : 'overloads this pan', fx, fy, '#ff8b96');
      ctx.restore();
      return;
    }

    if (info.tip) {
      const t = info.tip;
      const fx = colX(t.from);
      const fy = rowY(animCupY(t.fromCupTilt, t.from), t.marbleRow);
      const tx = colX(t.to);
      const ty = rowY(animCupY(t.toCupTilt, t.to), t.landRow);

      // Ring the marble that is about to be thrown.
      ctx.strokeStyle = 'rgba(255,176,46,.95)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(fx, fy, G.ballR + 3, 0, 6.283);
      ctx.stroke();

      // And the arc it will travel.
      ctx.strokeStyle = 'rgba(255,176,46,.5)';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      if (t.wrapped) {
        const edge = t.dir < 0 ? -G.ballR : G.W + G.ballR;
        ctx.moveTo(fx, fy);
        ctx.quadraticCurveTo((fx + edge) / 2, fy - 60, edge, fy - 30);
        ctx.stroke();
        ctx.beginPath();
        const inEdge = t.dir < 0 ? G.W + G.ballR : -G.ballR;
        ctx.moveTo(inEdge, ty - 30);
        ctx.quadraticCurveTo((inEdge + tx) / 2, ty - 60, tx, ty);
      } else {
        ctx.moveTo(fx, fy);
        ctx.quadraticCurveTo((fx + tx) / 2, Math.min(fy, ty) - 70, tx, ty);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Landing marker.
      ctx.strokeStyle = t.landFatal ? 'rgba(255,84,112,.95)' : 'rgba(255,176,46,.85)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(tx, ty, G.ballR - 4, 0, 6.283);
      ctx.stroke();

      plateLabel(ctx, 'throws ' + t.distance + (t.wrapped ? ' (wraps)' : ''), fx, fy, '#ffb02e');
    }
    ctx.restore();
  }

  return {
    G, COLOURS, EXTRA_GLYPH, MARBLE_INFO, marbleCard, marbleList,
    setOrigin, fieldWidth,
    colX, cupY, animCupY, rowY,
    drawBackground, drawScale, drawPillar, drawMarble, drawWeight, drawStone, drawDark,
    drawWeights, drawDepot, drawCrane, drawGhost, drawPickHint
  };
})();
