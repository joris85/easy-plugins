# Easy Games - handoff

State as of the end of the Swing/Tilt work. Everything below is verified, not
assumed: `node games/tilt/test/rules.test.js` is the check, and it passes 272.

---

## What this project is

A static browser games site. No dependencies, no build step, no image or audio
files - every graphic is canvas paths, every sound is synthesised WebAudio. Plain
`<script>` tags rather than ES modules, so any game runs from `file://`.

**27 games, all built.** Nothing is queued any more. The bulk of the deep work
has been on **Easy Tilt**, a rebuild of the 1997 Software 2000 puzzle game
*Swing* / *Marble Master*, in solo and two-player versions.

## Running it

```bash
python3 -m http.server 8899
```

Then `http://localhost:8899/`. There is a `.claude/launch.json` entry named
`easy-games` that does the same thing; it takes whatever port it is given
(`autoPort`), since 8899 is often held by a `php -S` from another project.

```bash
node games/tilt/test/rules.test.js      # 368 checks, exits non-zero on failure

# every suite at once: 1612 checks across nine games
for g in tilt missiles invaders words sudoku picture blocks solitaire muncher; do
  printf '%-10s ' "$g"; node "games/$g/test/rules.test.js" | tail -1
done
```

---

## Easy Tilt: how it is built

| File | Lines | What it is |
|---|---|---|
| `games/tilt/js/rules.js` | ~1700 | The engine. Pure logic, no DOM, seeded randomness |
| `games/tilt/js/render.js` | ~690 | All drawing, plus the marble catalogue |
| `games/tilt/js/tilt.js` | ~1000 | Single player controller |
| `games/tilt/js/versus.js` | ~1040 | Two player controller |
| `games/tilt/test/rules.test.js` | - | The suite |

**The architecture that makes it testable.** The engine resolves an entire drop
instantly and returns an ordered list of events. The controller replays that list
as animation against a *display copy* of the board. So the simulation never waits
on the animation, and the two can never disagree - and `verifyView()` asserts
exactly that after every settled move.

That is also why the whole game can be tested in node with no browser, and why
the preview can answer "would this drop kill me?" by cloning the board and simply
playing the drop.

### The rules, in one paragraph

Eight columns on four see-saws. Each marble has a colour and a weight. A see-saw
tips when its pans hold unequal weight; **the pan that RISES catapults its top
marble**, and it flies **towards the heavy side** a number of columns equal to
the weight difference. Three or more of a colour side by side clear, and the
clear floods to every connected marble of that colour. Five of a colour stacked
in one pan merge into one carrying their combined weight. A pan tilted down holds
8, level 7, raised only 6 - overload any pan and the game ends.

### Things that were wrong and are now right

Each of these was a real defect found by measurement or by reading the manual,
and each has a regression test:

- Throws go **towards the heavy side**, not outward. Getting this backwards
  mirrors every throw on the board while looking entirely plausible.
- The crane **holds one marble** and keeps it; where you drop decides which
  marble you are handed next, from that column's depot.
- **Only an ordinary marble carries a matchable colour.** Extras have a colour
  field but are drawn as glyphs, so matching on it clears things for reasons the
  player cannot see. This one rule fixed four separate bugs.
- The **preview plays the drop on a clone** rather than reasoning about it. The
  old capacity check was wrong in both directions - 0.17% false alarms and 5.6%
  of fatal drops unwarned.
- An extra **must land on top of something**; on an empty pan it does nothing.
  Passive kinds (Heart, Joker, Stars) are never "wasted" this way.
- Any special ball thrown off the field **returns as a Bomb**, Stars and Stones
  included.
- **A marble thrown across can end the opponent's game the moment it lands.**
  Overflow used to be checked only on the dropping board.
- **Score weighs the marbles** (manual: weight x count x level x bonus), and the
  bonus is the original's real-time lamps x1..x4, not the cascade depth. The
  engine has no clock: the controller passes `now` (seconds) into
  `dropFromDepot` and calls `tickBonus` each frame.
- **A landing over capacity loses at once**, judged at the tilt it causes.
- **Shapes stop at the walls**; nothing reaches round the edge of a field.
- **The first press picks up** a marble from wherever the crane stands.

---

## Two player

`games/tilt/versus.html`. Two ordinary eight-column boards told they are
neighbours - so all the local rules needed no change at all. The two fields are
one closed ring of sixteen columns, and **the only thing that crosses is a
throw**.

- **Arcade**: survival. A marble thrown across arrives as a **Stone** (cannot
  match, blocks). Nothing is dealt into the supply; every extra is **earned by
  clearing**, and the parity decides whose it is: an **odd** clear pays you
  something helpful, an **even** clear pays you an **attack** extra which does
  nothing in your own field and must be catapulted into theirs. Last one
  standing wins. The extra earned depends on the clear size (`REWARD_TABLE`).
- **Competition**: a scoring race. Plays exactly like solo; a marble thrown
  across arrives as a **Heart**. An eliminated player drops out and the other
  plays on alone; the round ends when both have fallen and the **higher score**
  wins it, whoever fell first.

`applyMode()` in versus.js is the single place these differences live.

> An earlier build had clears automatically spraying stones at the opponent. That
> is nowhere in the manual - it was invented to solve a frequency problem and has
> been removed. Do not reintroduce it without saying so.

## Saving

Both modes save after every settled move, including the generator's position, so
a resumed game continues with exactly the marbles that were coming. Keys:
`easygames.tilt.save` and `easygames.tilt.match`. A refresh mid-game asks for
confirmation; leaving deliberately via the back links does not.

---

## Reviews, 2026-09-08 and 09

Three fresh-context agents reviewed and played Easy Tilt: one read it against
the German manual's own text, one played it solo to destruction (656k drops),
one played it as both players (1.26M drops). Verdict of the first: solo solid,
two-player not. Everything any of them found as a bug or a source contradiction
is fixed and has a regression test under `== REVIEW: ... ==` or
`== SOLO REVIEW: ... ==` in the suite.

The three worth remembering, because they were all invisible in play:

- A **Joker could only see left**. One left-to-right pass claimed it for the run
  it had just closed, so "green Joker red red" never cleared while the mirror
  image did: 710 incidents across 300 games. The fix carries trailing Jokers
  into the next run - but only when a real marble broke it, never across a gap,
  which is the bug the first fix introduced (scattered Jokers cleared as a trio).
- **Competition mode collapsed into survivor-wins**, because the loser sat
  watching for 200 to 750 drops. The survivor now plays on for 50 drops with a
  countdown, then the higher score takes the round.
- A **Blocker earned at home sealed its own see-saw's partner column**, so it
  could never be launched. Brute force: 119,808 attempts, zero escapes.

Left deliberately as documented departures: matching in visual rows, and "throw
towards the heavy side" (OBSERVED from the original running, not in any
document). The Joker-every-15 counter is Joris's own observation from
screenshots (the manual only says "next extra"). Reward tables follow the
manual's legible fragments ordered by clear size (INFERRED).

## Play-test round, 2026-09-28

Five browser agents played every game with every option for a few minutes
each (ball and block games; puzzles in two halves; arcade; the grid
multiplayer games; Tilt). Everything they reported as a defect is fixed and
pushed; the commit messages from `fa55f135` onward carry the detail. The
shared causes were worth more than any single game:

- **Keys reached paused games.** Every game listened on `window` and checked
  only for its menu state, so R, arrows and digits worked behind the pause
  and rules cards. The shell now swallows game keys in the capture phase while
  the loop is paused; Escape closes the rules card or toggles pause.
- **A restart from behind a card froze the game.** `Shell.hide()` now resumes
  the loop when the card it hides was the shell's own pause or rules card.
- **Mouse clicks on start cards died in Bricks and Invaders**, because
  `Touch.drag` took pointer capture on the stage. It ignores presses that
  begin on a card or the d-pad.
- **Wall-clock timers.** Mines, Picture, Slide, Bricks, Rocks, Pong and Puck
  timed things with `performance.now()`, so clocks ran and CPUs "thought"
  through a pause. They use `Loop.time` now. Rule of thumb: nothing in a game
  reads `performance.now()` except sound rate limiting and double-tap timing.
- **Match winner by list order.** Curve, Cycles and Tanks gave the match to
  the first slot at the target score. Top scorer wins; ties play on; players
  dying in the same frame score nothing off each other.
- **Fake bests.** Measuring CPUs headlessly needs `Loop.time` advanced by
  hand (`Loop.time += 1/60` per step), or a CPU thinks once and never again.
  The Pong levels were re-tuned against three model players that way.

### Phone layout, same day

- **The controls are a strip under the stage, never on it.** `Touch.mount`
  still takes the same options, but on a touch device it adds `hasDeck` to
  the body and the `#touchpad` element sits after the stage, not inside it.
  The stage's height budget subtracts `--deck-h` (168px for a full d-pad,
  96px for a left-right pad or buttons only), so board and controls fit one
  screen. Swept on a 375x812 phone: 15 games, no overlap, nothing off screen,
  every button at least 45px. Blocks' in-canvas band is gone.
- **On a phone held sideways** the strip splits into the two margins beside
  the stage; the stage takes the full height and the score boxes follow a
  scroll below, in the stage's column so the buttons never cover them.
- **Two players on one phone**: `Touch.mount({players: 2})` builds a split
  strip, player two's input in `Touch.p2.dir` / `Touch.p2.held`. Volley uses
  it for a duel and a single set against the CPU.
- **Bomber has touch controls** for the first human player (it had none).
- **Every game-over card** has "Hide this card to see the game": the card
  steps aside, one "Show the result" button brings it back.
- Tool buttons wrap to a second row instead of squeezing labels.

Not done: Tilt Versus on a phone (two 8-column boards side by side for two
players on one keyboard; there is no sensible phone form of it yet).
Solitaire's phone layout was called roomy but it works.

## Easy Tilt round, 2026-11-21 to 2026-12-23

Solo and Versus were each play-tested in the browser (Sonnet) and audited by
code and simulation (Opus: 4.27M solo drops, then 1M Versus drops through the
real controller). The engine came through clean both times; the work was in
the controllers. Commits `7c2a8f4f` (solo) and the one after it (Versus).

- **Versus runs one animation queue per side.** There used to be one queue and
  one `state = 'anim'` for both players, and player one was always served
  first: with both tapping four times a second player two got 0 drops to 16.
  Now a press waits only while that player's OWN board is moving, an incoming
  throw included; a crossed `land` waits for its `launch` (`_gate` / `_wait`).
  Measured after: 42 and 41 drops in 12 s. `EasyTiltVersus.state` still
  reports `'anim'` for old harnesses; the real test is `busy(side)`.
- Both games: one press is one drop (`e.repeat` ignored), a held arrow stops
  at the wall, R asks first, a buffered drop is refused if the preview says it
  overloads, a press during an animation plays the rest at double speed, falls
  and throws are timed by distance, the lamps run on `Loop.time`.
- Display holds are looked up in the picture on screen (and in what is still
  queued), and carry weight as well as colour.
- Marbles returns to whatever card was open; pressed twice it does nothing.
- Engine, three hunks, each with a test that fails without it: a board that is
  out no longer runs extras, clears or scoring when a marble lands on it;
  `convertTo` always disarms; the Twister never drops into a sealed column.
  Also `tickBonus` is clamped (rounding could light a fifth lamp of four).
- Versus draws name, score, level and the play-on countdown in a 30px strip
  above the boards (`TOP`); they used to sit on the depot marbles.

**To test any of this in the built-in browser** the pane must be driven on a
virtual clock, because a hidden pane draws about three frames a second:
cancel `Loop._raf`, replace `requestAnimationFrame` with a no-op, and call
`Loop._frame(t)` with `t` advancing 1000/60 ms. A screenshot fires a
visibility change that opens the Pause card; define `document.hidden` as
false first. Real on-screen smoothness is therefore still unjudged.

**Rule questions for Joris, not applied** (numbers from the Versus audit):
1. Competition is still "survivor wins": 88 to 98% of rounds, because of the
   50-drop play-on. With 0 to 10 play-on drops it would be 59 to 72%.
2. Only 4 to 10% of Arcade weapons earned are ever delivered, since they have
   to be catapulted across. About 6% of rounds are decided by one.
3. A weapon that fizzles on an empty pan stays live and can be thrown back at
   the player who earned it.
4. A board that is out still catches throws (it no longer scores from them).
5. There is no "first to N" and no match-over card; rounds just count up.
6. Solo: an overload is judged before the merge or clear the landing causes,
   which ends about 2% of games on a board that looks legal afterwards.
7. Solo: blue and purple are indistinguishable under red-green colour
   blindness, and both are on the board from level 7.

Not yet re-tested in that pass: every game other than Tilt. Puck, Pong and
Volley followed, see the next section.

## Puck, Pong and Volley round, 2026-12-23

One browser tester (Sonnet) and one simulator review (Opus), then fixes by hand.

- **The simulator is kept**, in `tools/sim/`. It loads the real game files
  against stubs for the shell, input, touch, loop and sound, and plays them
  with model players at any frame rate. `node tools/sim/harness.js` is the
  self-check; `puck.js`, `pong.js` and `volley.js` print win rate, goals, match
  length and the longest time without a point per level and model
  (`--n= --hz= --seed= --model=`); `states.js` is 40 pass/fail checks;
  `puck-inv.js` and `vforce.js` are the physics invariants. A new game file
  needs only a hook object like `window.EasyPuck` to be added to it.
- **Stuck balls were the main defect.** Puck: a mallet pressing the puck
  against a wall, a corner or the other mallet kept it inside the mallet for
  good. Now the mallet gives way and the puck squirts out sideways
  (`hitMallet`), and "at rest" is measured by distance travelled, not speed.
  Volley: a ball wedged between a blob and its wall, or the net below the tape,
  pops up and back over the blob; a ball already leaving a blob is not
  reflected back into it; the CPU jumps when the ball comes to rest on its
  head. Longest point in 1,000 simulated matches: 93 s, was "never ends" in
  about a quarter of them.
- **Puck's dragged mallet had no speed** (the previous position was read after
  the pointer had already moved it), so a thumb or a mouse could only nudge.
  It now sweeps across the frame's physics steps, and what a drag can pass on
  is capped at 1200 px/s.
- **Puck CPU rewritten** (`cpuMove`): guards the goal during the serve and
  when the puck is out of reach, goes round a puck that is behind it, blocks
  shots at the predicted spot, otherwise lines up and drives at the corner the
  human leaves open. Own goals "by its own doing" fell from about 2 per match
  to 0.1. Against the `casual` model (250 ms reaction, misjudges by up to
  80 px) the human wins 88-94 / 56-63 / 22-35 % on Easy / Normal / Hard,
  measured at 30, 60 and 144 Hz. Against a
  frame-perfect player every level is still a walkover: a mallet covers most
  of the goal, and no CPU tried could beat that without endless 0-0 games.
  The bands rest on one model, not on people.
- **Volley CPU** has one strength: it beats a player who never jumps 11-0 and
  loses about two matches in three to one who moves to the ball and jumps.
  Its landing prediction is still 36 px off while the ball is on the far side
  (the net clamp in `cpuIntent` runs too early). Fixing it was measured and
  made the CPU no stronger, so it was left.
- **Pong** needed no re-tune. Evenly matched games on Hard run about eight
  minutes; `ballGain` 22 to 28 would shorten them to under seven.
- **Shared changes, all games.** `Shell.askRestart(midGame, restart)` is the
  ask-first R, for any game to use. With the result card hidden, Escape or
  Pause brings it back instead of replacing it with a pause card. A best of
  "--" prints no "Your best" line. On a phone (or any window under 600 px
  wide or 520 px high) a card covers the whole screen under the top bar
  instead of scrolling inside a stage shorter than itself (`underBar()` in
  `utils.js` measures the bar into `--bar-bottom`, so Games, Sound and How to
  play stay in reach), and card buttons are 44 px on a touch screen. Card rows have space under their text. Pong has a pad per player on
  a phone, and the two-player pads fit the margins of a phone held sideways.
- **Not done:** toolbar buttons are still 29 px high on a phone (growing them
  needs the height budget of all 27 games re-swept); Puck on a phone held
  sideways is a 100 px table; Curve's start card scrolls a little in a 700 px
  high laptop window (Bomber's did too, fixed in the round below); nobody has
  played any of this by hand.
- **For Joris to decide:** difficulty levels for Volley; a touch limit in
  Volley; faster Pong; whether Puck's Hard should be made harder still once
  he has played it.

## Bomber, Tanks and Rocks round, 2026-12-23

Same method as the round above: one agent played the three games in the browser,
one ran the real game files headlessly and measured, the fixes were applied and
measured again.

**The simulator grew.** `tools/sim/h.js` is a second harness (the first,
`harness.js`, still serves Puck, Pong and Volley). It loads Tanks, Rocks and
all of Bomber's files, including Bomber's own `main.js` loop. Scripts:
`tanks-play.js`, `bomber-play.js`, `rocks-play.js` (model players against every
CPU level, `--n= --hz= --set=`), `tanks-inv.js`, `rocks-inv.js` (physics
checks at 20 to 144 Hz), `tanks-states.js`, `bomber-states.js` (scoring, pause,
help, kicks). `bomber-states.js` has one expected FAIL, "remote with no
detonate key": it strips a key by hand, which a player can no longer do.

**Game clocks.** Tanks and Bomber timed things with `performance.now()`, so
fire delays, flames, illnesses and bot thinking ran on through a pause. Tanks
now uses `Loop.time`; Bomber, which has no Loop, has `Clock.ms` in `config.js`,
moved forward by `Game.update` except while paused. A headless Bomber run must
call `game.update`, or nothing ages.

**Tanks.**
- Bots: they shoot bricks that box them in, give up a shot after six tries
  from one spot, drive off any mine before aiming, and roam the same at every
  frame rate. Rounds over three minutes against a player who does nothing went
  from 97-157 per 1000 to 3-10; rounds decided by a bot's own mine from 22-30%
  to about 0.5%. Easy was made easier (think 450 ms, aim error 0.30). Measured
  at 60 Hz, a simple model player beats Easy 47%, Normal 18%, Hard 15%; a
  decent one 65 / 40 / 33%.
- A human can now drive and turn at once (the keys were read as "last key
  wins"; bots always could).
- Everything destroyed in one step dies together (`killAll`), so two tanks
  caught by one mine no longer score off each other by list order, and the
  round's survivor cannot be taken by a leftover mine after the card.
- The pillar grid is mirrored. With four equal bots Blue won 34% of rounds; now
  28 / 27 / 22 / 22. Not fully even.
- Not changed: nose against steel, your own shell passes back through you
  unarmed. The rules card says a bounced shell kills its owner. A decision for
  Joris, see below.

**Rocks.**
- The field wraps exactly at its edges and anything crossing an edge is drawn
  on both sides (`eachCopy`). It wrapped 30 px outside the screen, where a ship
  and a rock could meet unseen: about 6% of deaths in the model runs, now 0.4%
  or less.
- A new wave keeps clear of the ship wherever it is. Hyperspace no longer lands
  in a rock (13% of jumps did); the one-in-four failure is unchanged.
- Long frames are split, so shots no longer pass through small rocks on a slow
  screen (15-27% at 20 Hz, now 0.3%).
- Shots in flight still count while the ship is dead. R asks first.
- Not changed: the game goes flat from about wave 6 (twelve rocks, same
  speeds, one extra ship a wave). A measured fix exists: 5% more rock speed per
  wave from wave 6, to +50%. It is a difficulty change, so it waits for Joris.

**Bomber.**
- Sudden death: a falling block that clipped a player left him alive inside
  the steel, unable to move. He is now shoved back onto his own tile. The same
  for a kicked bomb that stops against a player.
- A kicked bomb stops when a player, a bomb or a block gets in its way. It used
  to be checked only on arriving at a tile and slid through all three.
- Bots: Remote no longer paralyses them (they set bombs off after a fuse's
  length, and stand still for it), they skip brick tiles they could not escape
  from, the better two cope with reversed controls, they think at the same pace
  at 30 Hz as at 60, and they read chain reactions (deaths in a chain roughly
  halved for Easy). Bots standing still over 5 s: from 10-25% of rounds to 1-8%.
  The levels were already in order and kept their numbers.
- Pause works during the countdown and on the round card. How to play pauses
  the match in every state and Back returns to where you were, including the
  match result. Menu mid-match opens the pause card (Quit to menu is there).
- Not fixed, cause not found: in mirrored one-against-one, the first seat wins
  7-12 points more often than the second.

**Shared.**
- `Shell.togglePause` works over a countdown or a round card (any transparent
  overlay) and puts the notice back on resume. Rules opened over one return it
  as a notice, not as a blurred card.
- `Input`: rebinding to a key you already use swaps the two actions. It used to
  leave the other action without a key.
- `Shell.banner(text, true)` shows a message above the open card ("Pick at
  least two" was hidden behind the start card in Tanks, Bomber, Curve and
  Cycles). Every other banner stays under cards, as before. The player rows of the Tanks and Bomber
  start cards live here now; Tanks had none of that styling. One line per
  player from 640 px wide, tighter on a phone. Bomber's card now fits a 700 px
  high laptop window (391 of 450) and a phone (669 of 720).

**Not done.**
- Bomber's bots still blow themselves up. One against one, their own bomb is
  45-53% of bot deaths, and a player who does nothing still wins about 29% of
  rounds against Easy (7% against Normal and Hard). The escape check does not
  see bombs laid after its own.
- Tanks has no screen to change keys; it uses the keys set in Bomber
  (`easybomber.bindings` in localStorage, shared by every game using `Input`).
- Touch controls serve the first human only (both games now say so on the
  card). The down arrow of the pad does nothing in Rocks.
- Tanks: with four tanks a match to 5 can be over in two rounds, because every
  kill pays each survivor a point.
- Bomber: an illness passed on starts its 13 seconds again. Two players in the
  middle at the very end of sudden death always draw.

**Decisions for Joris.** Rocks: faster rocks from wave 6 (recommended: yes).
Tanks: should a shell fired with the nose against steel kill its owner, as the
rules card says (recommended: no, and change the card instead)? Tanks: a longer
match with three or four tanks (recommended: first to 10).

## Open items

1. **Nobody has judged how Swing FEELS.** Everything is verified correct;
   nothing is verified enjoyable. A browser play-test agent was running when the
   session ended and was stopped mid-way, so there is no report. That is the one
   real gap: animation pacing (launch 0.46s + landing 0.34s - too slow for a
   fast player?), whether the first-press pick-up is discoverable, whether a
   two-player match reads at a glance, and how it behaves on a phone. Relaunch a
   browser agent for this, or just play it yourself for ten minutes.
2. **Arcade vs Competition default.** Currently Arcade. A play decision, not a
   code one, and now a fairer comparison since Competition was fixed.
3. **The manual's reward tables are only half recovered.** The pairs and their
   75/25 odds are legible; the clear sizes they sit at are my reading. A clean
   scan of those two pages would settle it.
4. Not implemented: the Question Mark resolving into arcade extras during solo
   (deliberate - they would do nothing there).
5. **Easy Missiles, Invaders, Words, Sudoku, Picture, Blocks, Solitaire and
   Muncher** were each built by their own agent, verified headlessly, smoke
   tested in a browser by me and, on 2026-09-28, played by an agent for a few
   minutes each. No human has played them yet. Each has its own
   `test/rules.test.js` and its own known-gaps note in the commit message.

## Two traps this project has already sprung

- **Exit codes lied.** Every suite ended with `process.exit()`, and on node 24.7
  that segfaults about one run in ten when the file was loaded with an indirect
  `(0, eval)` - which is how all of them load a plain browser script. The crash
  lands after the summary prints, so the tests pass, the output looks perfect,
  and the shell sees 139. All nine now set `process.exitCode` instead. If a
  suite ever exits non-zero with a clean summary again, suspect this first.
- **The git root is `~/Sites`**, a checkout shared with other projects and
  sessions. Always stage this directory by path; never `git add -A`.

## Sources

`docs/Swing Rules Reference.md` is the research, with every claim graded by how
well it is sourced (SCREENSHOT / OBSERVED / CONFIRMED / MANUAL / INFERRED /
UNKNOWN). The two primary sources are the German manual, which has a full text
layer at `archive.org/details/swing-1997-handbuch`, and a player guide on
GameFAQs which is the only complete enumeration of the 31 extras anybody has
published.

**A warning that costs time if ignored**: the open-source remake *XSwing Plus* is
the obvious reference and is a trap. Its weight function is an empty stub and its
see-saws never move - the one mechanic that makes Swing distinctive is the one
the remake does not have.
