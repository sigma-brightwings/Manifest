# Shield Brake Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shield pips held at emergence set how hard the slipspace exit brakes the player's ship; the drives are held until she has stopped; a brake harder than balanced is paid for out of the shield, which rings afterwards.

**Architecture:** The arrival curve in `src/slipspace.js` takes a drag factor and stays a pure function. A new rules module, `src/shieldbrake.js`, owns the tables, the price, the ring and the wind strength, with no DOM and no clock of its own. `src/combat.js` holds the recharge and silent running while the shield rings and runs the ring down; `src/main.js` applies the brake at emergence, holds the drives, and draws the ring; `src/screens.js` quotes the brake on the jump page.

**Tech Stack:** Plain JS IIFE modules on `window`, also run under node. Tests are plain node files listed in `tools/run-tests.js`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-21-shield-brake-design.md`

**Release:** lands under **Unreleased** in `CHANGELOG.md`. Astra, 2026-12-21: it goes out with everything else unreleased as **1.9.0**. The version bump and the release heading are a separate change after this merges, not part of this plan.

## Global Constraints

- Additive only, and no save-version bump (CLAUDE.md doctrine 4). An old save loads as a ship that is not ringing.
- Refusals say why and for how long (doctrine 5).
- No `Math.random` and no new random draw anywhere in this work.
- Balanced pips (2) must give today's arrival curve, value for value: `Slip.arrivalBrake(sec)` with no second argument returns exactly what it returns on master `db356ec`.
- Only the player's ship. No other ship's arrival changes.
- Comments explain why and keep their history; a changed rule keeps the old comment and dates the new one.
- Run test groups one at a time: `node tools/run-tests.js <group>`. A test file listed in no group makes every group fail at start. Never `require('./tools/run-tests.js')` to check it.
- Commit with `git -c user.name="Claude" -c user.email="noreply@anthropic.com"`. No model identifier in any commit or PR text.
- The tables below are the spec's first table. They are to be checked in play before they are called fixed (doctrine 6); Task 5 records that.

| Shield pips | Drag factor | Stopped at | Shield spent (of cap) | Rings for |
|---|---|---|---|---|
| 0 | 0.4 | 16.3 s | 0 | 0 |
| 1 | 0.65 | 13.5 s | 0 | 0 |
| 2 | 1 | 11.3 s | 0 | 0 |
| 3 | 1.5 | 9.5 s | 0.25 | 12 s |
| 4 | 2.2 | 8.0 s | 0.5 | 24 s |

## Review Focus

1. **A ship with no shield generator, or an empty shield, and four pips.** Expected: she brakes at balanced (or only as much harder as she could pay for), never a free hard brake. Pinned in Task 2.
2. **The autopilot during the hold.** The auto-dock approach and the intercept assist try the cruise drive about once a second. Expected: they wait without repeating the refusal every second. Pinned in Task 4.
3. **Pause and time warp during the hold.** Expected: a pause does not run the hold down; warp does not shorten it. Pinned in Task 4.
4. **Arriving while already ringing** (two jumps in a row, or torn out straight after an arrival). Expected: the ring left is the longer of the old and the new, never the sum, and the price is taken again from whatever charge is left. Pinned in Task 2.
5. **The jump page with a long brake line.** Expected: no text drawn through other text (`test/textoverlap.test.js` reads every page). Pinned in Task 5.

---

### Task 1: The arrival curve takes a drag factor

**Files:**
- Modify: `src/slipspace.js` (the block from `ARRIVAL_K` to `arrivalBrake`, about lines 1664 to 1698, and the export list)
- Test: `test/arrival.test.js`

**Interfaces:**
- Produces:
  - `Slip.arrivalBrake(sec, f)` → `{ u, T, run, band, done }`. `f` is the drag factor; absent, `1`. With `f` absent or `1` the result is exactly today's.
  - `Slip.arrivalStop(f)` → real seconds at which `u` first reaches 0.
  - `Slip.arrivalSeconds(f)` → real seconds at which `done` becomes true. `Slip.arrivalSeconds(1) === Slip.ARRIVAL_SECONDS`.

- [ ] **Step 1: Write the failing tests** in `test/arrival.test.js`, in a new section `--- the brake by drag factor ---` after the existing brake section:

```js
(function () {
  var same = true;
  for (var t = 0; t <= 18; t += 0.37) {
    var a = Slip.arrivalBrake(t), b = Slip.arrivalBrake(t, 1);
    if (a.u !== b.u || a.T !== b.T || a.run !== b.run || a.band !== b.band || a.done !== b.done) same = false;
  }
  check('factor 1 is the curve as it was', same);
  var want = [[0.4, 16.3], [0.65, 13.5], [1, 11.3], [1.5, 9.5], [2.2, 8.0]];
  want.forEach(function (w) {
    var s = Slip.arrivalStop(w[0]);
    check('drag x' + w[0] + ' stops her at ' + w[1] + ' s', Math.abs(s - w[1]) <= 0.1, s.toFixed(2));
    check('drag x' + w[0] + ': stopped means u is 0', Slip.arrivalBrake(s + 0.05, w[0]).u === 0);
    check('drag x' + w[0] + ': still moving just before', Slip.arrivalBrake(s - 0.3, w[0]).u > 0);
    var end = Slip.arrivalSeconds(w[0]), b = Slip.arrivalBrake(end, w[0]);
    check('drag x' + w[0] + ': done at arrivalSeconds, and cold', b.done && b.band === 'cold', end + ' s ' + Math.round(b.T) + ' K');
    check('drag x' + w[0] + ': not done before she has stopped', !Slip.arrivalBrake(s - 0.1, w[0]).done);
  });
  check('a harder brake burns hotter', peak(2.2) > peak(1) && peak(1) > peak(0.4), [peak(0.4), peak(1), peak(2.2)].map(Math.round).join(' '));
  check('the plain length is unchanged', Slip.arrivalSeconds(1) === Slip.ARRIVAL_SECONDS && Slip.arrivalSeconds() === Slip.ARRIVAL_SECONDS);
  function peak(f) { var m = 0; for (var t = 0; t < 20; t += 0.05) m = Math.max(m, Slip.arrivalBrake(t, f).T); return m; }
})();
```

- [ ] **Step 2: Run it and see it fail**

Run: `node test/arrival.test.js`
Expected: FAIL lines for `arrivalStop` not being a function (a thrown TypeError counts; fix the test only if it throws for another reason).

- [ ] **Step 3: Implement.** `arrivalTable(f)` builds and caches one table per factor (key the cache on the number). The drag term becomes `f * ARRIVAL_K * uu * uu + ARRIVAL_B`; `P0` stays `ARRIVAL_K + ARRIVAL_B` so the peak temperature rises with `f`. For `f === 1` the table length stays `ARRIVAL_SIM` (11 curve seconds) so the curve is unchanged. For any other factor the table runs until the curve is both stopped and under 800 K, plus 0.2 curve seconds, capped at 14 curve seconds. `arrivalBrake(sec, f)` reads the table for `f`; `done` is `!(sec < arrivalSeconds(f))`. Clamp `f` to 0.2..4 so a bad caller cannot build an endless table. Export `arrivalStop` and `arrivalSeconds`. Add a dated comment (2026-12-21) above the table saying why a factor exists, and leave the existing comments in place.

- [ ] **Step 4: Run it and see it pass**

Run: `node test/arrival.test.js`
Expected: every line passes, 0 failed, and the count is higher than before by the new checks.

- [ ] **Step 5: Commit**

```bash
git add src/slipspace.js test/arrival.test.js
git commit -m "The arrival curve takes a drag factor"
```

---

### Task 2: The rules module

**Files:**
- Create: `src/shieldbrake.js`
- Create: `test/shieldbrake.test.js`
- Modify: `index.html` (a `<script src="src/shieldbrake.js">` after `src/systems.js` and `src/combat.js`, before `src/main.js`), `tools/run-tests.js` (add the test to the `view` group, beside `test/arrival.test.js`), and `tools/lint-globals.js` only if lint asks for the new global to be declared.

**Interfaces:**
- Consumes: `Slip.arrivalStop(f)` (Task 1); `ShipSystems.pips(ship).shd`; `Combat.MODULES.shield.cap`; `Sim.bodyState(body, sys, t).pos`.
- Produces (as `ShieldBrake` on `window` and as `module.exports`):
  - `FACTOR = [0.4, 0.65, 1, 1.5, 2.2]`, `COST = [0, 0, 0, 0.25, 0.5]`, `RING = [0, 0, 0, 12, 24]`, `WIND_K_AU = 0.6`
  - `quote(ship)` → `{ pips, hasShield, factor, cost, paid, ring, stopS }`. Reads only. No generator (`!ship.shield`): `pips` reported as held, `factor 1`, `cost 0`, `paid 0`, `ring 0`. Otherwise `cost = COST[pips] * cap`, `paid = min(cost, ship.shieldHp)`, `share = cost > 0 ? paid / cost : 1`, `factor = pips > 2 ? 1 + (FACTOR[pips] - 1) * share : FACTOR[pips]`, `ring = RING[pips] * share`, `stopS = Slip.arrivalStop(factor)`.
  - `apply(ship)` → the same object, after `ship.shieldHp -= paid` and `ship.shieldRing = Math.max(ship.shieldRing || 0, ring)`.
  - `stepRing(ship, k, dt)` → `ship.shieldRing = Math.max(0, ring - dt / (1 + clamp(k, 0, 1)))`; returns the seconds left.
  - `ringing(ship)` → `(ship.shieldRing || 0) > 0`.
  - `ringGlow(ship)` → `Math.min(1, (ship.shieldRing || 0) / 24)`.
  - `windAt(pos, sys, t)` → `{ k, dir }` or `null`: the body of `stellarWind` in `src/main.js` (about line 24001), moved here unchanged except that `sys` and `t` are arguments.
  - `line(ship)` → the jump page's words: no generator `'11 s (no shield to drive it)'`; no cost `'<stopS, whole seconds> s, no cost'`; otherwise `'<stop> s, costs <paid, whole> shield, rings <ring, whole> s'`.

- [ ] **Step 1: Write the failing tests** in `test/shieldbrake.test.js` (load `vec3, rng, kepler, economy, generate, sim`, then `combat.js`, `hulls.js`, `systems.js`, `slipspace.js`, `shieldbrake.js`, the way `test/stellar.test.js` loads its modules; a ship is `{ hullId: 'talon', cargo: {}, credits: 5000, fittings: [] }` after `Combat.initShip` and `Sim.refreshShip`). Set pips by writing `ship.pips = { wep: a, eng: b, shd: n, sys: c }` summing to 8. Checks:

  - Balanced ship, full shield: `quote` gives `factor 1, cost 0, ring 0`, `stopS` within 0.1 of 11.3.
  - 0 pips: `factor 0.4`, `cost 0`, `ring 0`, `stopS` within 0.1 of 16.3. 1 pip: `0.65`, 13.5.
  - 3 pips, full 40: `cost 10, paid 10, ring 12, factor 1.5`. 4 pips: `cost 20, paid 20, ring 24, factor 2.2`, `stopS` within 0.1 of 8.0.
  - `quote` does not change `shieldHp` or `shieldRing`.
  - `apply` at 4 pips from 40 leaves `shieldHp === 20` and `shieldRing === 24`.
  - 4 pips with `shieldHp = 5`: `paid 5`, `factor` is `1 + 1.2 * 0.25 = 1.3`, `ring 6`, and after `apply`, `shieldHp === 0`.
  - 4 pips with `shieldHp = 0`: `factor 1`, `ring 0`.
  - No generator (`ship.shield = null`) at 4 pips: `factor 1, cost 0, ring 0`; at 0 pips: `factor 1` as well.
  - Already ringing 30 s, then `apply` at 3 pips: `shieldRing === 30` (the longer, not the sum), and 10 more charge is spent.
  - `stepRing(ship, 0, 6)` from 24 leaves 18; `stepRing(ship, 1, 6)` from 24 leaves 21; `k = 5` is treated as 1; never below 0.
  - `ringGlow` is 1 at 24 and above, 0.5 at 12, 0 at 0.
  - `windAt`: in a generated system (`Galaxy.build('kawartha')`, first star), `k` at 1 AU from a star of luminosity `L` equals `min(1, 0.6 * sqrt(L))` within 1e-9; `null` far out where `k < 0.004`; `dir` has length 1 and points at the star.
  - `line`: `'11 s, no cost'` balanced; `'8 s, costs 20 shield, rings 24 s'` at four pips full; `'11 s (no shield to drive it)'` with no generator.

- [ ] **Step 2: Run it and see it fail**

Run: `node test/shieldbrake.test.js`
Expected: FAIL, cannot find module `../src/shieldbrake.js`.

- [ ] **Step 3: Implement `src/shieldbrake.js`** to the Interfaces block. Head comment: Astra's three sentences of 2026-12-21 from the spec's Intent, what the module owns, and that the numbers are a first table (doctrine 6). Register it in `index.html` and add the test to `tools/run-tests.js`.

- [ ] **Step 4: Run it and see it pass**

Run: `node test/shieldbrake.test.js` then `npm run lint`
Expected: 0 failed; lint clean.

- [ ] **Step 5: Commit**

```bash
git add src/shieldbrake.js test/shieldbrake.test.js index.html tools/run-tests.js tools/lint-globals.js
git commit -m "Shield brake: the rules (price, ring, wind), no game wired to them yet"
```

---

### Task 3: The ring in the shield's own rules, and in the save

**Files:**
- Modify: `src/combat.js` (`update`, the player's regen block about line 9285; the `s.silent =` line about 8950; `toggleSilent` about 9028), `src/save.js` (the ship's `shieldHp` field, about lines 456 and 1030)
- Test: `test/shieldbrake.test.js` (new sections), `test/saveroundtrip.test.js` (one new check)

**Interfaces:**
- Consumes: `ShieldBrake.ringing`, `ShieldBrake.stepRing`, `ShieldBrake.windAt` (Task 2).
- Produces: `ship.shieldRing` (seconds, game time) is run down by `Combat.update(sys, G, t, dtSim, hooks)`; saved and loaded as `shieldRing`.

- [ ] **Step 1: Write the failing tests.**

  In `test/shieldbrake.test.js`, driving `Combat.update(sys, G, t, dt, {})` with a minimal `G = { ship: ship, t: 0 }` (copy the smallest working `G` from `test/combat.test.js`'s regen checks):
  - Ringing 12 s in deep space (ship placed 500 AU out so `windAt` is `null`), shield at 30 of 40, last hit long ago: after 11 s of updates `shieldHp` is still 30; after 13 s it has started to rise.
  - The same at 1 AU from the star when `0.6 * sqrt(L) >= 1` (pick the system's distance so `k` is 1): the ring takes 24 s to run out, within one step.
  - A ship that is not ringing recharges exactly as before (compare against a run with `ShieldBrake` absent from `global`, restored afterwards).
  - With a shroud fitted, `G.silentOn = true` and ringing: after `update`, `ship.silent === false`; once the ring is out, `true`.
  - `Combat.toggleSilent(G, hooks)` while ringing with silent off: returns `false`, leaves `G.silentOn` false, and says a line containing `'ringing'` and the whole seconds left.

  In `test/saveroundtrip.test.js`: a ship with `shieldRing = 17.5` saves and loads with `17.5`; a save object with no `shieldRing` loads as `0`; the save's version number is what it was.

- [ ] **Step 2: Run them and see them fail**

Run: `node test/shieldbrake.test.js; node test/saveroundtrip.test.js`
Expected: the new checks FAIL (the shield recharges while ringing; `silent` stays true; `shieldRing` is not in the save).

- [ ] **Step 3: Implement.**
  - `Combat.update`: before the regen block, `if (global.ShieldBrake && ShieldBrake.ringing(s)) { var w = ShieldBrake.windAt(s.pos, sys, t); ShieldBrake.stepRing(s, w ? w.k : 0, Math.max(0, dtSim || 0)); }`. The quiet count goes on as before; the recharge line gains `&& !(global.ShieldBrake && ShieldBrake.ringing(s))`. Dated comment: the ring holds the recharge, the quiet count is not reset, so recharge starts as the ring ends.
  - `s.silent`: add `&& !(global.ShieldBrake && ShieldBrake.ringing(s))`.
  - `toggleSilent`: turning ON while ringing is refused: `'Shield still ringing from the brake, no cover for ' + Math.ceil(s.shieldRing) + ' s'`, return `false`. Turning off is never refused.
  - `save.js`: `shieldRing: s.shieldRing || 0` beside `shieldHp`; `s.shieldRing = d.shieldRing || 0` on load. No version change.

- [ ] **Step 4: Run and see them pass**

Run: `node test/shieldbrake.test.js; node test/saveroundtrip.test.js; node test/combat.test.js; npm run lint`
Expected: 0 failed in each; lint clean.

- [ ] **Step 5: Commit**

```bash
git add src/combat.js src/save.js test/shieldbrake.test.js test/saveroundtrip.test.js
git commit -m "A ringing shield holds its recharge and gives no cover; the ring is saved"
```

---

### Task 4: The brake at emergence, the hold, and the look

**Files:**
- Modify: `src/main.js`: `startArrival` and `arrivalNow` (about 12126), `portHasYou` (about 4727), the two autopilot calls of `toggleCruise(true)` (about 5637 and 6364), `update` (about 8883), `stellarWind` and `playerShieldShell` (about 24001)
- Create: `test/shieldbrakeplay.test.js` (the whole game through `test/headless-boot.js`, as `test/portleave.test.js` does); add it to the `ground` group in `tools/run-tests.js`, beside `test/portleave.test.js`

**Interfaces:**
- Consumes: `ShieldBrake.apply`, `windAt`, `ringGlow` (Task 2); `Slip.arrivalBrake(sec, f)`, `Slip.arrivalStop(f)` (Task 1).
- Produces:
  - `G.arrival = { at, fwd, up, f, stopS }`.
  - `G.corridorHold`: seconds left before the drives are free; 0 or absent when free.
  - `G.startArrival = startArrival` exported for the test, with a comment naming the test, the way `G.exitTransfer` is exported.

- [ ] **Step 1: Write the failing tests** in `test/shieldbrakeplay.test.js`. Boot (`H.start(); G.tutorial = null;` and a few frames), undock or place the ship in open space clear of any world (use `Sim.circularOrbit` about the star at 5 AU; clear `docked`, `arrival`, `padHold`), fit a shield with full charge. Helper `arrive(pips)` sets `G.ship.pips`, refills the shield, clears `shieldRing`, calls `G.startArrival()`.
  - `arrive(2)`: `G.arrival.f === 1`; `G.corridorHold` within 0.1 of 11.3; `shieldHp` unchanged; not ringing.
  - `arrive(4)`: `G.arrival.f === 2.2`; hold within 0.1 of 8.0; `shieldHp === 20`; `shieldRing === 24`.
  - `arrive(0)`: hold within 0.1 of 16.3.
  - During the hold, pressing the cruise key (drive it as `portleave.test.js` drives keys) leaves `G.cruise` falsy and `G.message` contains `'shedding the corridor'` and a number of seconds; the same for the jump key with a course laid in (message contains `'no jump'`), and for the intercept assist with a target locked.
  - Thrust still works during the hold: with the drive hot and R held for 30 frames, the ship's velocity has changed.
  - After `H.frame(16)` for the hold's length plus half a second, `G.corridorHold === 0` and cruise engages.
  - Paused (`G.paused = true`) for 30 s of frames: the hold has not moved. At `G.warpIndex` above 0 for 2 s of frames: the hold has fallen by 2 s within 0.1, not more.
  - With the auto-dock approach or the intercept autopilot asking for cruise during the hold (set the state the way the nearest existing autopilot test does), over 5 s of frames the refusal is said at most once: count the frames on which `G.message` newly becomes the corridor line.
  - `arrive(4)` then, after 3 s, `arrive(3)` (torn out straight after): `shieldRing` is the longer of the two, and the hold restarts at 9.5 or the paid-for value.
  - The look: at 0.5 s after `arrive(4)` and after `arrive(0)`, the arrival's `brake.T` differs, hotter at 4 (read through `G.arrivalNow`, exported with `G.startArrival` for this test).

- [ ] **Step 2: Run it and see it fail**

Run: `node test/shieldbrakeplay.test.js`
Expected: FAIL at the first check (`G.startArrival` is not a function).

- [ ] **Step 3: Implement.**
  - `startArrival`: `var q = global.ShieldBrake ? ShieldBrake.apply(G.ship) : { factor: 1, stopS: Slip.arrivalStop(1) };` then `G.arrival = { at, fwd, up, f: q.factor, stopS: q.stopS }; G.corridorHold = q.stopS;`.
  - `arrivalNow`: `Slip.arrivalBrake(sec, a.f || 1)`. The rift is unchanged.
  - `update(dtReal)`: after the menu's early return, `if (G.corridorHold > 0 && !G.paused) G.corridorHold = Math.max(0, G.corridorHold - dtReal);`. `dtReal` is real seconds, so warp does not shorten it. Dated comment saying both.
  - `portHasYou`: after the two existing lines, `if (G.corridorHold > 0) return 'Still shedding the corridor, ' + Math.ceil(G.corridorHold) + ' s to go';`. The callers' own endings ("cruise when you are clear of it", "no jump until you are clear of it") read correctly after it; check each of the four callers and adjust only if one does not.
  - The two autopilot calls of `toggleCruise(true)`: do not call while `portHasYou()` is non-empty, so the autopilot waits in silence.
  - `stellarWind(pos)` becomes `return global.ShieldBrake ? ShieldBrake.windAt(pos, G.sys, G.t) : null;` with the old comment kept above it and a dated line saying where the body went.
  - `playerShieldShell`: with `var ring = global.ShieldBrake ? ShieldBrake.ringGlow(s) : 0`, raise the idle floor to `SHIELD_IDLE_LIT + RING_LIT * ring` and multiply the wind's `k` by `1 + RING_WIND * ring` (capped at 1). Start from `RING_LIT = 0.25`, `RING_WIND = 1.5`.
  - Export `G.startArrival` and `G.arrivalNow`.

- [ ] **Step 4: Run and see it pass**

Run: `node test/shieldbrakeplay.test.js; node test/arrival.test.js; node test/portleave.test.js; npm run lint`
Expected: 0 failed in each; lint clean.

- [ ] **Step 5: Look at it.** In the browser (`python3 -m http.server` in the worktree, the session's probe runner, software renderer), jump at 0, 2 and 4 pips and take one picture each at 1 s and at 12 s after emergence, and one of the ringing glow beside the idle glow. Adjust `RING_LIT` and `RING_WIND` by eye so the ring is plainly brighter than idle and plainly dimmer than a hit. Record the three stop times read from `G.corridorHold` in the commit message.

- [ ] **Step 6: Commit**

```bash
git add src/main.js test/shieldbrakeplay.test.js tools/run-tests.js
git commit -m "Shield pips set the slipspace brake: the drives wait until she has stopped"
```

---

### Task 5: Said before the jump, written down, and the whole suite

**Files:**
- Modify: `src/screens.js` (`drawJumpScreen`, about line 7469: the `rows` list and the `by` that follows it), `CHANGELOG.md` (under **Unreleased**), `FLIGHT-CARD.md` (the slipspace lines), `docs/superpowers/specs/2026-12-21-shield-brake-design.md` (status line, and a "Built" note)
- Test: `test/shieldbrakeplay.test.js` (a jump-page section), `test/textoverlap.test.js` (must still pass)

**Interfaces:**
- Consumes: `ShieldBrake.line(ship)`, `ShieldBrake.quote(ship)` (Task 2).

- [ ] **Step 1: Write the failing test** in `test/shieldbrakeplay.test.js`: with a course laid in and the jump page open (`H.texts` holds the frame's strings), at 4 pips full shield the page shows `'shield brake'` and `'8 s, costs 20 shield, rings 24 s'`; at balanced `'11 s, no cost'`; with the generator removed `'11 s (no shield to drive it)'`. Moving a pip changes the line on the next frame.

- [ ] **Step 2: Run it and see it fail**

Run: `node test/shieldbrakeplay.test.js`
Expected: FAIL, the page has no `'shield brake'` line.

- [ ] **Step 3: Implement.** Add `['shield brake', ShieldBrake.line(G.ship), colour]` as a seventh row (amber `#ffb86b` when it costs, the plain value colour otherwise) and change `6 * 20` to `7 * 20` in `by`. Guard on `global.ShieldBrake`.

- [ ] **Step 4: Run and see it pass**

Run: `node test/shieldbrakeplay.test.js; node test/textoverlap.test.js; npm run lint`
Expected: 0 failed in each; lint clean.

- [ ] **Step 5: Write it down.** `CHANGELOG.md` under **Unreleased**, a `### Added (2026-12-21, the shield brake)` entry with Astra's words, the table, what the hold is and that it is new for every arrival, the ring, the no-shield rule, and **Saves**: one added number, old saves load as not ringing. `FLIGHT-CARD.md`: one line where slipspace arrival is described. The spec: status to "approved by Astra, 2026-12-21; built" with the plan's path, and what was measured in Task 4 Step 5.

- [ ] **Step 6: Every group, one at a time, on a clean checkout of the head commit**

Run: for each of `transfer core render view ships combat economy ground story berths`: `node tools/run-tests.js <group>`
Expected: every group exits 0. A red group is debugged at its root before anything else.

- [ ] **Step 7: Commit**

```bash
git add src/screens.js test/shieldbrakeplay.test.js CHANGELOG.md FLIGHT-CARD.md docs/superpowers/specs/2026-12-21-shield-brake-design.md
git commit -m "The jump page quotes the shield brake; changelog and flight card"
```

---

## After the last task

- Update PR #25's title and description: it is now the feature, not only the design. Tests section lists each group's result on the head commit.
- Not done by this plan, and to be said in the PR: the three play checks in the spec's "To measure before fixing the numbers" need a person at the controls; the prices and ring times stay a first table until Astra has flown them.
- The 1.9.0 release (version in `package.json`, `package-lock.json`, `src/release.js`, and the changelog heading with its polytope name) is a separate change after this merges, at Astra's word.
