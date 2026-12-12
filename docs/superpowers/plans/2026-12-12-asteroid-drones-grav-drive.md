# Asteroid Drones, Grav-Drive and Drop Pips Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ship with a grav-drive can land on a belt rock, plant a drone there under a belt claim, and drop drones on a world from orbit by placing a pip on the survey map.

**Architecture:** A landed-on rock becomes a stand-in body (`kind: 'rock'`) resolvable through `sys.byId` but never in `sys.bodies`, so the existing landing, drone, save and pointer code runs unchanged on it. The grav-drive is a catalogue module whose per-frame step pulls and brakes the player ship toward one held rock and makes that rock solid. Pips are saved records checked each flight frame against the ship's ground track.

**Tech Stack:** Plain JS modules on `window` / `module.exports`; tests are plain node scripts (`node test\<name>.test.js`), no framework; `test/headless-boot.js` boots the real `main.js`.

**Spec:** `docs/superpowers/specs/2026-12-12-asteroid-drones-grav-drive-design.md` (the "Settled after review" section overrides the body where they differ).

## Global Constraints

- No new or reordered random draw in generation. Anything per-rock is hashed from the rock's existing id.
- Save version stays 6. Every new field is additive and absent-safe; a 1.7.2 save loads unchanged.
- Nothing stored as an absolute point: a landed ship, a rock drone and the held rock are re-derived from `Rings.fieldMember` each time.
- Refusals carry reasons in words (`{ ok: false, why }`).
- Constants, exact: `GRAV_REACH = 0.5` km, `GRAV_PULL = 0.002` km/s², `GRAV_SETTLE = 0.003` km/s, `ROCK_LAND_MIN = 0.05` km, `PIP_CROSS = 15` degrees, pod fuel unchanged (`POD_FUEL`).
- Comments carry the why and the date, in the file's existing voice.
- Every new test file is added to a group in `tools/run-tests.js`.
- npm does not run under PowerShell here; run tests as `node test\x.test.js`.
- Do not grep `src/hulls.js` or `src/ports.js` (megabytes of generated data).
- Nothing is pushed. Commits stay on `crawler-playtest-fixes`.

## Review Focus

1. Landing on a rock, then warping for days: the ship must still be on the rock (owned by Task 1's long-warp test).
2. Saving while landed on a rock and loading in a fresh process, where no stand-in exists yet (Task 6).
3. The rock under a landed ship or a drone is destroyed by a torpedo (Tasks 3 and 5).
4. A pip under an orbit that never crosses it, and a pass skipped between two frames at 500x warp (Task 7).
5. Grav-drive switched on inside a planetary ring, beside a station, or next to a full-size planet: it must refuse in words and change nothing (Task 3).

## File Structure

- `src/sim.js`: stand-in body, rock branches in `bodyState` / `bodyStateAt` / `surfaceOffset` / `landSpot` / `bodyFixedDir`, the grav-drive step, rock contact.
- `src/combat.js`: the `gravdrive` catalogue entry only.
- `src/claims.js`: belt claims, rock drones, pips.
- `src/screens.js`: claim desk accepts a belt; map click places a pip; pip drawing.
- `src/main.js`: Shift+K, the per-frame calls, HUD line, drone pointer on a rock.
- `src/save.js`: additive fields.
- `src/start.js`: mining start.
- Tests: `test/rockbody.test.js`, `test/gravdrive.test.js`, `test/rockdrone.test.js`, `test/pips.test.js` (new, group `ground`); `test/claims.test.js`, `test/saveroundtrip.test.js`, `test/showcase.test.js` (extended).

---

### Task 1: The rock as a stand-in body

**Files:** Modify `src/sim.js`. Test: create `test/rockbody.test.js`; add to `ground` in `tools/run-tests.js`.

**Interfaces:**
- Consumes: `Rings.fieldMember(field, i, sys, t)`, `Rings.rockBasis(rock, t)`, `Mining.isGone(G, rock)`.
- Produces:
  - `Sim.rockBody(sys, rockId) -> body | null`. `rockId` is `'<field.id>:<i>'`. Returns a cached record `{ id: rockId, kind: 'rock', name: '<field.name> rock <i>', radius: <size km>, mass: <kg>, atmosphere: null, rockRef: { beltId, fieldId, i, spin, shape } }`, stored in `sys.byId[rockId]` and never pushed to `sys.bodies`. `null` if the field or index does not exist.
  - `bodyState` / `bodyStateAt` answer for a `rockRef` body from `fieldMember`.
  - `surfaceOffset(body, at, t)`, `landSpot(body, sys, t, pos)`, `bodyFixedDir(body, t, v, toBody)` each take a rock branch in which the body frame is `rockBasis` (x = right, y = up, z = fwd), so `at.lat/lon` is a fixed direction in the frame the renderer draws.
  - `Sim.surfaceG(body)` exported (it exists, unexported).

- [ ] **Step 1: Write the failing tests** in `test/rockbody.test.js`, using a system generated from seed `kawartha`, star `s353`, field `trojan-b6-f2` (the mining start's):

```js
var b = Sim.rockBody(sys, 'trojan-b6-f2:42');
ok('resolves through byId', sys.byId['trojan-b6-f2:42'] === b);
ok('not in sys.bodies', sys.bodies.indexOf(b) < 0);
ok('same object twice', Sim.rockBody(sys, 'trojan-b6-f2:42') === b);
ok('unknown index is null', Sim.rockBody(sys, 'trojan-b6-f2:99999') === null);
ok('unknown field is null', Sim.rockBody(sys, 'nope:1') === null);
var m = Rings.fieldMember(field, 42, sys, 1000);
ok('bodyState is the rail', V.dist(Sim.bodyState(b, sys, 1000).pos, m.pos) < 1e-9);
// a spot rides the drawn spin
var at = Sim.landSpot(b, sys, 0, V.add(m0.pos, V.scale(basis0.right, b.radius)));
[0, 600, 86400 * 30].forEach(function (t) {
  var mt = Rings.fieldMember(field, 42, sys, t), bt = Rings.rockBasis(mt, t);
  var want = V.add(mt.pos, V.scale(bt.right, b.radius + at.elevation));
  ok('spot follows the basis at t=' + t, V.dist(V.add(Sim.bodyState(b, sys, t).pos, Sim.surfaceOffset(b, at, t).pos), want) < 1e-6);
});
// off.vel is d(off.pos)/dt
ok('offset velocity is its derivative', /* central difference over 0.01 s, relative error < 1e-3 */);
// bodyFixedDir round-trips
ok('bodyFixedDir round trip', V.dist(Sim.bodyFixedDir(b, 500, Sim.bodyFixedDir(b, 500, v, true), false), v) < 1e-9);
```

Plus the long-warp case: set `ship.landed = true; ship.landedOn = b; ship.landedAt = at`, call `Sim.updateLandedShip(ship, sys, t)` at `t = 0` and `t = 86400 * 30`; assert `V.dist(ship.pos, railCentre) - b.radius` is within 0.01 km both times and `ship.vel` equals the central difference of `ship.pos` to 1e-3.

- [ ] **Step 2: Run** `node test\rockbody.test.js`. Expected: fails on `Sim.rockBody is not a function`.
- [ ] **Step 3: Implement** the Produces list. Find the field by walking `sys.belts[].fields[]`. Mass from `Mining`'s existing rock-mass function if `global.Mining` is loaded, else density 2500 kg/m³ of a sphere. `bodyState`'s cache is keyed by `body.id`, which is unique for a rock, so no cache change is needed. Comment why rocks stay out of `sys.bodies` (the seed, and every loop over bodies).
- [ ] **Step 4: Run** `node test\rockbody.test.js`; expected all ok. Then `node test\start.test.js` and `node test\entrances.test.js`; expected unchanged counts (158/0, 4/0).
- [ ] **Step 5: Commit** `git add test/rockbody.test.js src/sim.js tools/run-tests.js; git commit -m "Rocks resolve as stand-in bodies"`.

### Task 2: Audit what reads a landed body

**Files:** Modify whichever of `src/main.js`, `src/sim.js`, `src/claims.js`, `src/screens.js`, `src/walk.js`, `src/outside.js`, `src/weather.js`, `src/survey.js`, `src/save.js` need a guard. Test: `test/rockbody.test.js`.

**Interfaces:** Produces `Sim.isRock(body) -> boolean` (`!!(body && body.kind === 'rock')`).

- [ ] **Step 1:** `grep -n "landedOn\|landedAt" src/*.js` (excluding hulls/ports). For each reader write one line in the commit message body: file:line, what it assumes, and `ok` or `guarded`. Known ones to decide: walking out onto the surface (refuse on a rock: "nothing to walk on out here"), weather and sky colour (skip), surface ports lookup (none), `Claims.landedWorld` (must return the rock body), the HUD altitude/readout line (show the rock's name), the scanner map for the locked body (no map for a rock).
- [ ] **Step 2: Write failing tests** via `test/headless-boot.js`: boot, put the ship landed on rock 42 by setting the three fields from Task 1, run `H.frame(16)` 120 times, press the walk-out key and the scanner key; assert no exception, `H.G.ship.landed === true`, and the walk-out attempt produced a message containing `nothing to walk on`.
- [ ] **Step 3: Run**; expected an exception or a missing message.
- [ ] **Step 4: Add the guards.**
- [ ] **Step 5: Run** the test, then `node test\outside.test.js`, `node test\boarding.test.js`; expected 87/0, 64/0.
- [ ] **Step 6: Commit** with the audit list in the message.

### Task 3: The grav-drive

**Files:** Modify `src/combat.js` (catalogue), `src/sim.js`, `src/main.js`, `FLIGHT-CARD.md`. Test: create `test/gravdrive.test.js` (group `ground`).

**Interfaces:**
- Consumes: Task 1's `Sim.rockBody`, `Mining.rocksNear(G, sys, point, t, range)`, `Rings.ringChunksNear`, `landingDamage`, `noteTouchdown`, `landSpot`.
- Produces:
  - Catalogue entry `gravdrive: { id: 'gravdrive', name: 'Grav-drive', slot: 'utility', kind: 'gravdrive', price: 6200, power: 1.5, mass: 3, unique: true, minDev: 0.35, minStanding: 0, minCrime: 0, grey: false, pitch: ... }`. Before fixing `power`, compute the Sump's power budget with the mining start's fit and print it in the test; if 1.5 MW does not fit, lower it to the largest 0.5 step that does and say so in the comment.
  - `ship.gravOn` (boolean, saved in Task 6), `ship.gravHold` (transient: `{ id }` of the held rock or moon, never saved).
  - `Sim.toggleGravDrive(ship, G, sys, t) -> { ok, on, text | why }`. Refusals: `no grav-drive fitted`; `not enough reactor for the grav-drive (1.5 MW)`.
  - `Sim.stepGravDrive(ship, G, sys, t, dt) -> { held: body|null, why?: string }`, called from `main.js`'s update for the player ship only, before the impact loop, only when `dt > 0`, never from the trajectory predictor.
  - Shift+K toggles it (free in `main.js`'s flight key switch).

Behaviour of `stepGravDrive`, the part the tests cannot derive:
1. If `!ship.gravOn` or landed/docked: clear `gravHold`, return.
2. Candidates: field rocks from `Mining.rocksNear` with `size >= ROCK_LAND_MIN` and not `isGone`, and moons in `sys.bodies` with `Sim.surfaceG(moon) < GRAV_PULL`. Pick the one whose surface is nearest; it must be within `GRAV_REACH` of the surface.
3. None: `gravHold = null`. `why` is `ring ice will not hold a ship` if the nearest thing in reach is a ring chunk, `too heavy to need it` if within `GRAV_REACH`-scaled altitude of a body with `surfaceG >= GRAV_PULL`, else `nothing close enough to hold`. `main.js` says a `why` once per change of reason, not every frame.
4. Gear up: hold but do not pull; `why = 'gear down first'`.
5. Otherwise, in the held body's surface frame (velocity relative to `surfaceVelocity` at the point below the ship): add `GRAV_PULL * dt` toward the centre, then clamp the inward radial speed to `GRAV_SETTLE` and damp the tangential speed toward zero at `GRAV_PULL` (so she settles, not skids).
6. Contact with the held rock: when `dist(ship, centre) < radius` use the existing open-ground touchdown path with `landedOn = Sim.rockBody(...)`; refactor that block of the impact loop into `touchDown(ship, body, sys, t)` and call it from both places so there is one rule.
7. `liftOff` already works: a rock's `surfaceG` is negligible. Lifting clears `gravHold`; the drive stays on, so add a 3 s `ship.gravQuietUntil` after liftoff during which it does not pull.
8. Landed on a rock that becomes `isGone`: `ship.landed = false`, `landedOn/landedAt = null`, velocity = the rock's rail velocity, message `The rock is gone from under you`.

- [ ] **Step 1: Write failing tests** (pure `Sim`, ship built with `Start`'s mining fit plus `gravdrive`):

```js
ok('refuses unfitted', Sim.toggleGravDrive(bare, G, sys, 0).why === 'no grav-drive fitted');
// 0.4 km above rock, at rest relative to it, gear down, drive on, step 0.05 s until landed (cap 600 s)
ok('settles and lands', ship.landed && ship.landedOn.kind === 'rock');
ok('touchdown is free', ship.hullHp === hull0);
ok('touchdown speed <= GRAV_SETTLE', lastTouch.speed <= 0.003 + 1e-6);
ok('came in from 0.4 km in under 10 minutes', tLanded < 600);
// same, gear up
ok('gear up: no pull', V.dist(ship.pos, start) < 0.001 && res.why === 'gear down first');
// 0.6 km out
ok('out of reach: nothing', res.held === null && res.why === 'nothing close enough to hold');
// rock of size 0.03
ok('small rock not held', res.held === null);
// drive off, flown through the same rock
ok('drive off: rock is not solid', !ship.landed && !ship.crashed);
// drive on, 50 m/s into the rock from 0.4 km, gear down
ok('fast arrival is braked or charged, never free above 20 m/s', ship.hullHp < hull0 || lastTouch.speed <= 0.02);
// beside a planet, in a ring, beside a station
ok('planet: too heavy to need it', ...); ok('ring: ring ice will not hold a ship', ...); ok('station: nothing close enough to hold', ...);
// liftoff
ok('lifts on any thrust', Sim.liftOff(ship, sys, t).ok);
// rock destroyed under her
ok('rock gone: adrift with the rock velocity', !ship.landed && V.dist(ship.vel, railVel) < 1e-6);
```

- [ ] **Step 2: Run** `node test\gravdrive.test.js`; expected fail on `toggleGravDrive`.
- [ ] **Step 3: Implement** catalogue entry, the two functions, `touchDown` refactor, Shift+K, the once-per-reason message, a HUD tag `GRAV` while on and `GRAV HOLD <name>` while holding, the FLIGHT-CARD line.
- [ ] **Step 4: Run** the test; then `node test\combat.test.js`, `node test\start.test.js`, `node test\frozenpoints.test.js`, `node test\outside.test.js`; expected 582/0, 158/0, 13/0, 87/0.
- [ ] **Step 5: Look at it.** Start the dev server (preview), open `?start=mining` after Task 8 or a dev-harness jump now, land on three rocks of different `shape`, and screenshot each from outside. If the hull floats or sinks by more than a few metres, add `Sim.rockSurfaceR(body, dirBody)` reading the rock mesh's radial extent in that direction (the mesh generator is the one `drawRingsAndRock` uses via `Mining.wornMesh` / the rock shape table) and use it for contact and for `landedAt.elevation`; re-screenshot.
- [ ] **Step 6: Commit.**

### Task 4: Belt claims

**Files:** Modify `src/claims.js`, `src/screens.js` (near 2348). Test: `test/claims.test.js`.

**Interfaces:** Produces: `Claims.claimable(G, sys, target, t)` accepts `target.kind === 'belt' | 'trojan'`; key `keyOf(G, belt.id)` (identical to `Mining`'s `rock.key`). Requirement: the belt's survey record `G.surveys[key].cov >= CLAIM_MIN_COV` (belts record `cov` as fields mapped over fields). Refusal text otherwise: `survey at least N% of <belt.name> first`. `Claims.beltOf(sys, rockBody) -> belt`.

- [ ] **Step 1: Failing tests:** belt with no survey refuses with that text; with `cov = 1` it is claimable at `CLAIM_FEE`; `fileClaim` charges and `claimFor` finds it; a station still refuses `lock a planet or moon, or a belt`.
- [ ] **Step 2: Run**; expected fail.
- [ ] **Step 3: Implement**, and make the desk's claim row offer the belt when the locked target is a belt or a field of one (read how the desk picks `clBody` at screens.js 2348 and extend that choice; the row's refusal shows `why`).
- [ ] **Step 4: Run** `node test\claims.test.js`; expected previous 32 plus the new ones, 0 failed.
- [ ] **Step 5: Commit.**

### Task 5: Drones on rocks

**Files:** Modify `src/claims.js`, `src/main.js` (drone pointers near 24021, panel near 19109). Test: create `test/rockdrone.test.js` (group `ground`).

**Interfaces:**
- Consumes: Tasks 1, 3, 4; `Mining.LEAN` (export it), `Mining.memberKind`/`rock.kind`, `Survey.remaining`, `Survey.deposits(belt)`.
- Produces: a rock drone record is an ordinary drone with `body: <rockId>`, `key: <belt key>`, `rock: { beltId, fieldId, i }`, `at: { lat, lon, elevation: 0 }`. `Claims.landedWorld` returns the rock body. `deploy` branches on `Sim.isRock(world)`: claim looked up under the belt key (refusal `no live claim on <belt.name> - file one at any desk`); commodity = the readable belt deposit maximising `grade * LEAN[kind][cid] * base price`; `d.grade` = that deposit's belt grade, unweighted. Every place that does `sys.byId[d.body]` for a drone first calls `Sim.rockBody(sys, d.body)` when `d.rock` is set. `Claims.sweepRocks(G, sys, t) -> [messages]` removes drones whose rock `isGone`, message `Drone lost with its rock in <field.name>`; called once a second from `main.js`.

- [ ] **Step 1: Failing tests:** landed on rock 42 with no claim, `act` refuses with the belt text; with claim and survey, `act` plants (`G.drones.length === 1`, `ship.drones` down by one, `d.grade <= ` the belt grade of `d.cid`); 20 days on, `hopper(G, d, t).tonnes` equals `DRONE_RATE * d.grade * 20` to 1e-6 (capped at `HOPPER`); `act` beside it collects into cargo and books `G.extracted[beltKey][cid]`; `recover` returns it; drone position at `t + 30 days` is within `radius + 0.01` km of the rail centre; after marking the rock shattered, `sweepRocks` removes the drone and returns one message; a planet drone in the same save is untouched by all of it.
- [ ] **Step 2: Run**; expected fail.
- [ ] **Step 3: Implement.** The drone pointer and the F-panel line show a rock drone under the field's name.
- [ ] **Step 4: Run** `node test\rockdrone.test.js`, `node test\claims.test.js`, `node test\dronedrop.test.js`, `node test\mining.test.js`; expected new file green, then 0 failed in each.
- [ ] **Step 5: Commit.**

### Task 6: Saves

**Files:** Modify `src/save.js`. Test: `test/saveroundtrip.test.js`, `test/newcareer.test.js`.

**Interfaces:** Saved additively: `ship.gravOn`; `G.pips` (Task 7's array, default `[]`, also in `Save.blank`); drones already save whole records. On load, when `landedAt.body` is not in `sys.byId`, call `Sim.rockBody(sys, landedAt.body)` before the existing `sys.byId[d.landedAt.body]` lookup at save.js 1079; if it is still null (rock gone), load the ship in flight at the saved position with the message the loader already uses for a lost landing, or none if there is none.

- [ ] **Step 1: Failing tests:** round trip while landed on rock 42 with a rock drone and `gravOn` and one pip, into a freshly generated `sys` (no stand-in cached): `ship.landed`, `ship.landedOn.kind === 'rock'`, one drone with `rock.i === 42`, `gravOn === true`, one pip. A payload without any of the new fields loads with `gravOn` falsy and `G.pips` an empty array. `newcareer.test.js`: `G.pips` is empty after `newGame`.
- [ ] **Step 2: Run**; expected fail. **Step 3: Implement.** **Step 4: Run** both files plus `node test\release.test.js`; expected 0 failed, and the save version constant still 6 (assert it). **Step 5: Commit.**

### Task 7: Drop pips

**Files:** Modify `src/claims.js`, `src/screens.js` (`scanDeploy` at 9864 and its two callers, the map draw), `src/main.js`. Test: create `test/pips.test.js` (group `ground`).

**Interfaces:**
- Consumes: `Claims.deployAt(G, sys, t, world, cell)`, `Survey.cellOfLatLon`, `Survey.LAT_BINS/LON_BINS/RANGE_R`, `Sim.landSpot` (for the point under the ship).
- Produces:
  - `G.pips = [{ id, key, star, body, cell, lat, lon, best: <deg>, bestT, closing: <bool> }]`.
  - `Claims.placePip(G, sys, t, world, cell) -> { ok, pip | why, text, warn? }`. Refusals: no live claim; `that ground is not mapped - fly over it first`; `no drone aboard to drop there` when `pips on all worlds >= ship.drones`. Clicking a cell that has a pip removes it (`text: 'Pip cleared'`). `warn` is set when the ship is in orbit of that world and its orbit plane's closest ground distance to the pip exceeds `PIP_CROSS`: `your orbit passes N degrees <north|south> of the pip`.
  - `Claims.stepPips(G, sys, t) -> [messages]`, called every flight frame with `dt > 0`. For each pip on a world the ship is within `RANGE_R` radii of: compute the arc `a` in degrees between the point under the ship and the pip. Track the running minimum; release when `a` has started increasing after decreasing (closest approach passed) and the minimum was `<= PIP_CROSS`: call `deployAt` for the cell. On `ok` remove the pip and return its text prefixed `Pip reached - `. On refusal keep the pip, return `Pip not dropped: <why>` once for that pass. Minimum above `PIP_CROSS`: return `Pip missed: your orbit passed N degrees <north|south> of it` once for that pass. A pass ends when `a > 90`.
  - Warp: when the frame's change in the sub-ship point exceeds 5 degrees of arc, subdivide the frame into steps of at most 5 degrees using the ship's state at interpolated times (`Sim` already propagates the ship on rails at warp; use the same call the survey sweep uses at warp so no pass is skipped).
  - `Screens`: plain click on a read cell places/clears a pip when not landed on that world; Shift+click calls today's `scanDeploy` (instant). Landed on that world, plain click keeps today's behaviour. The readout for a pip reads `PIP X<lo> Y<la>` on the flat map and `PIP <lat>° <N|S> <lon>° <E|W>` on the globe. Pips are drawn as a ringed dot in both projections through the same projection helper the drone glyphs use.

- [ ] **Step 1: Failing tests** (ship on a circular polar orbit at 1.5 radii of a claimed, surveyed world, built with `Sim.polarOrbit`):

```js
ok('places', Claims.placePip(G, sys, 0, world, cellUnderTrackAhead).ok && G.pips.length === 1);
ok('second click clears', Claims.placePip(G, sys, 0, world, sameCell).text === 'Pip cleared' && G.pips.length === 0);
ok('no more pips than drones', /* drones = 1, second pip */ r.why === 'no drone aboard to drop there');
ok('unmapped cell refuses', r.why === 'that ground is not mapped - fly over it first');
// fly one orbit in 1 s steps calling stepPips
ok('released once', G.drones.length === 1 && G.pips.length === 0);
ok('landed on the pip cell', G.drones[0].at.lat ~ pip.lat && G.drones[0].at.lon ~ pip.lon);
ok('released within 2 degrees of closest approach', ...);
ok('pod fuel spent once', fuel0 - G.ship.thrusterFuel === Claims.POD_FUEL);
// same at 500x: 8 s steps of game time per call -> still exactly one release
// pip 40 degrees off the track: after one orbit
ok('miss is said once, pip kept', msgs.filter(isMiss).length === 1 && G.pips.length === 1);
ok('placing it warned', placed.warn && /passes \d+ degrees (north|south)/.test(placed.warn));
// no reaction mass
ok('refusal keeps the pip and says why once per pass', ...);
// claim lapses before the pass
ok('lapsed claim: kept, said', ...);
// equatorial orbit, pip on the pole: never released, one miss line per orbit
```

- [ ] **Step 2: Run**; expected fail. **Step 3: Implement.** Export `POD_FUEL`.
- [ ] **Step 4: Run** `node test\pips.test.js`, `node test\dronedrop.test.js`, `node test\claims.test.js`; 0 failed.
- [ ] **Step 5: Look at it** in the browser: place a pip on the flat map and on the globe, check the readout in each, fly a pass, screenshot the pip before and the drone glyph after.
- [ ] **Step 6: Commit.**

### Task 8: The mining start, the changelog and the reference

**Files:** Modify `src/start.js` (`MINING_START`, `outfitMining`, `miningStand`), `src/main.js` (`miningStart`), `CHANGELOG.md` (a new `## Unreleased` section above 1.7.2), `FLIGHT-CARD.md`, `PLAN.md` Status. Test: `test/showcase.test.js`.

**Interfaces:** Consumes everything above. `MINING_START.fit` gains `'gravdrive'`; if `canFit` refuses for slots, drop `'magnetometer'` (the least use at a rock) and say so in the comment. `MINING_START.rock` becomes the lowest-index rock in the field with `size >= 0.1` whose first three cut pieces (`Mining.chunkOf`, k = 0..2) all have a `cid`; record the index found as a literal, with the measurement in a comment. `miningStart` files the belt claim free (`G.claims[key] = { until: t + CLAIM_DAYS * DAY, ... }` in the shape `fileClaim` writes) and marks the belt's survey record read (`cov = 1` and the readable flags `Survey.readable` checks for its deposits). Opening line: `Sump, 600 m off a metal Trojan. Beam is on the trigger; Shift+K is the grav-drive: gear down, let her settle, then N plants a drone.`

- [ ] **Step 1: Failing tests** added to `test/showcase.test.js`: the fit passes `canFit` and includes `gravdrive`; the start rock's `size >= 0.1`; its first three pieces have a `cid`; `Claims.claimFor(G, beltKey, t)` is live; from the opening state, drive on + gear down + stepping lands within 600 s; `Claims.act` then plants a drone.
- [ ] **Step 2: Run**; expected fail. **Step 3: Implement.** **Step 4: Run** `node test\showcase.test.js`, `node test\start.test.js`; 0 failed.
- [ ] **Step 5: Look at it:** open `?start=mining` in the preview, hard reload, Shift+K, gear down, wait, N; screenshot landed with the drone pointer showing.
- [ ] **Step 6:** Write the CHANGELOG entry (Added / Saves: "survive; nothing to do"), the FLIGHT-CARD keys, the PLAN.md Status lines, including "landing computer: designed in outline, not built".
- [ ] **Step 7: Commit.**

### Task 9: The whole suite

- [ ] **Step 1:** With nothing else heavy running, `node tools\run-tests.js` in the background (about an hour). Expected: every file green; the file count is 167 plus the four new ones.
- [ ] **Step 2:** Fix anything red at its cause, re-run that file, then that group.
- [ ] **Step 3:** Report the counts. Do not push; ask first.
