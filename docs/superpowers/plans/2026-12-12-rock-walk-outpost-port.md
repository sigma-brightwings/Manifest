# Rock walk, rock outpost and one-pad port - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Step off the ship onto a belt rock, walk its real surface, found an outpost there on foot, let a drone level a site beside it, and dig a one-pad crew port into the rock.

**Architecture:** The walker is a state of the existing spacewalk (`G.eva.on`), so the suit's drawing, ramp-grab and fallback already work around it. A levelled site is a pure "shelf" (a tilted plane cutting the rock's mesh) used by both the ground query and the draw. The port is a dug station whose body is marked `rockPad`, with its own one-berth open-pad table instead of the shaft and town a world port gets.

**Tech Stack:** Plain JS modules on `window`, also run under node; no framework, no bundler. Tests are plain node scripts.

**Spec:** `docs/superpowers/specs/2026-12-12-rock-walk-outpost-pad-design.md` (approved by Astra 2026-12-12, destroyed-rock rule included). Its last section overrides its body.

## Global Constraints

- Branch `rock-walk-outpost`. Never commit to `master`, never push without asking Astra.
- No `Math.random()` in anything the player can revisit; a new draw gets its own forked substream.
- The walker, outpost, site and pad are stored in the rock's own frame and derived from the rail each frame.
- Saves are additive; the version stays 6; an old save reads as "no rock outposts".
- Every refusal returns its reason in words.
- Distances are km and speeds km/s unless a name ends in `_M`.
- Comments say why, with the date, in the file's existing voice. New test files go in the `ground` group of `tools/run-tests.js`. New source files go in `index.html`, the module list in `test/headless-boot.js`, and wherever `node test/packed.test.js` says one is missing.
- Never read or grep `src/hulls.js`, `src/ports.js`, `src/itemmodels.js`.
- Run tests as `node test/<name>.test.js`. Do not run the full suite beside other heavy work.

**Measured 2026-12-12** (40 systems of 'kawartha', 30,268 landable rocks, 93 belts):

- Rock radius: p10 62 m, median 167 m, p90 559 m. Mesh edge is about 0.13 of the radius; faces lean 21-30 degrees off the radial (median by shape), 65 at worst.
- Longest hull 25 m. One `rockSurface` query: 23 us.
- Cut needed to lay a 20 m-radius shelf at the best of 32 sites beside an outpost: median 2.7 m, worst 3.9 m on a 100 m rock; 4.2 and 6.0 on a 50 m one.
- One drone on a belt's best grade digs 0.20 / 0.34 / 0.40 t a day (p10 / median / p90).

**Numbers fixed from that:** `ROCK_MIN = 0.10` km radius for an outpost; `SHELF_R = 0.020` km; `LEVEL_T = 3.5` t (10 days for one drone at the median belt, 17 at p10). From the spec: 5 days to stand (`POD_BUILD_DAYS`), 15,000 cr (`OUTPOST_FEE`), two crew.

## Review Focus

1. The rock is destroyed, or the hold fails, while you are out on foot far from the ramp: you get a suit with a line long enough to come home on, outside the rock and not inside it. (Task 3)
2. Save and load at every stage (building, levelling, dug, docked on the pad), including into a fresh system where the rock's stand-in does not exist yet. (Tasks 4, 5, 7)
3. The claim lapses while the drone is levelling, then is renewed: progress stops at the lapse and resumes, without digging the gap. (Task 5)
4. Two rock outposts in one belt, plus loose drones on a third rock: no shared bins, pauses or collections. (Task 4)
5. A port with no market and no shaft meets code that assumes both: comms, missions, autopilot, charts, docked screens. (Task 7)

---

### Task 1: The shelf - a flat site cut into a rock

**Files:** Create `src/rockshelf.js`, `test/rockshelf.test.js`. Modify `src/sim.js` (`rockGroundDir`, `rockGround`, `rockOffset`), `src/main.js` (the rock loop that calls `GLW.queueMesh`, near 11075), `index.html`, `test/headless-boot.js`, `tools/run-tests.js`.

**Interfaces:**
- Consumes: `Rings.rockMesh(shape, kind, 2)` -> `{v, f, c}` in unit radii; `Rings.rockSurface(shape,x,y,z)` -> `{r, n}`. `rockSurface` returns a shared memo: copy `n` before calling it again.
- Produces, on `global.RockShelf`:
  - `SHELF_R = 0.020`, `STEPS = 20`.
  - `plan(shape, radiusKm, dir) -> spec | null`. `spec = { c:[x,y,z], n:[x,y,z], lo, hi, rim:[[x,y,z] x 24] }`, in unit radii, plain numbers, saveable. `c` is the unit direction of the centre, `n` the mean facet normal over the site, `hi` and `lo` the highest and lowest `p . n` of natural ground inside the rim. Null when `c . n < 0.7` or `lo < 0.3`.
  - `site(shape, radiusKm, dir, avoid) -> spec | null`: tries 16 bearings at 0.032 and 0.045 km from `dir`, skips any whose rim comes within 0.018 km of a direction in `avoid`, returns the shallowest `hi - lo`. Deterministic; ties go to the first.
  - `quant(p)`: rounded down to 1/STEPS, clamped to 0..1.
  - `ground(spec, p, x, y, z, natural{r,n}) -> {r, n}`: inside the rim's pyramid from the rock's centre, `r = min(natural.r, L/(e.n))` with `L = hi - quant(p)*(hi - lo)`; `n` is the plane's where the plane wins. Outside, `natural`.
  - `mesh(base, spec, p) -> {v, f, c}`.
- Produces on a stand-in body: `body.shelf = { spec, p }` or absent. `Sim.rockGroundDir`, `rockGround` and `rockOffset` all read it.

**The mesh.** Clip each base triangle by the 24 rim planes (each through the origin and two neighbouring rim points). Pieces outside stay. Pieces inside are clipped again by the floor plane: what is below stays, what is above is projected along its own rays onto the floor. Each clip edge on a rim plane whose ground dropped gets a wall quad down to the floor, so the mesh is closed by construction. The floor is the base colour x 0.8, the walls x 0.65.

- [ ] **Step 1: Failing tests** in `test/rockshelf.test.js`, over 6 shapes x 12 directions at R = 0.10 and 0.30:

```js
ok('every site is found', misses === 0);
ok('done, the ground is flat', maxOff * R * 1000 < 0.01);          // m off the plane, 200 rays inside the rim, p = 1
ok('nothing is ever raised', raised === 0);                         // ground().r <= natural.r + 1e-9, at p = 0, .3, 1
ok('outside is untouched', changedOutside === 0);
ok('p = 0 is the natural rock', changedAtZero === 0);
ok('the floor takes the longest hull', rimRadiusKm >= 0.0199);      // at L = lo
ok('drawn is stood on', worstM < 0.05);                             // ray-cast mesh() vs ground(), 500 hashed rays, p = .5 and 1
ok('the mesh is closed', openEdges === 0);                          // vertices welded at 1e-7
ok('same answer twice', JSON.stringify(a) === JSON.stringify(b));
ok('a ship stands level on it', V.dot(Sim.surfaceOffset(rock, at, t).up, planeNormalWorld) > 0.99999);   // body.shelf set
ok('and off it as before', sameOffsetWithoutShelf);
```

- [ ] **Step 2: Run** `node test/rockshelf.test.js`. Expected: fails, `RockShelf` undefined.
- [ ] **Step 3: Implement** `src/rockshelf.js`, the three Sim readers, and the draw: a rock whose stand-in has `shelf` is drawn with `RockShelf.mesh(wornMesh || rockMesh(shape, kind, 2), spec, p)`, cached on the stand-in and rebuilt only when `quant(p)` or the wear version changes.
- [ ] **Step 4: Run** `rockshelf`, `rockbody`, `rocklanded`, `gravdrive`, `mining`. Expected: 0 failed.
- [ ] **Step 5: Commit** `Rock shelf: a flat site cut into a rock's drawn surface and its ground`.

### Task 2: The walker on a rock

**Files:** Create `src/rockwalk.js`, `test/rockwalk.test.js`. Modify `index.html`, `test/headless-boot.js`, `tools/run-tests.js`.

**Interfaces:**
- Produces, on `global.RockWalk` (pure: no Sim, no DOM):
  - `EYE_M = 1.65`, `WALK_KMS = 0.0017`, `RUN_KMS = 0.0036` (walk.js's own speeds), `EASE = 6` (1/s).
  - `start(bodyId, dir, fwd, ground) -> w`, `w = { body, d:{x,y,z}, n:{x,y,z}, f:{x,y,z}, pitch }`, all in the rock's frame.
  - `look(w, dyaw, dpitch)`: yaw about `w.n`, pitch clamped to +1.2 / -1.45.
  - `step(w, keys, dt, ground, blocked) -> { moved }`. Keys `w a s d shift`. `ground(x,y,z) -> {r, n}` in km. `blocked(fromFoot, toFoot)` is optional; true cancels the step.
  - `foot(w, ground) -> {x,y,z}` and `eye(w, ground) -> {x,y,z}`, rock frame, km.
- Movement: move along the eased face, project back to the surface, then scale once so the distance covered over the ground is `speed * dt`. `w.n` eases toward the facet normal at `EASE`. `w.f` is kept tangent to `w.n`, never re-derived from a pole.

- [ ] **Step 1: Failing tests** (6 shapes, R = 0.10 and 0.30, 60 fps):

```js
ok('feet on the drawn ground', worstFootM < 0.001);                 // every step of a 600 s walk
ok('all the way round and back', closestReturnM < 5);               // straight ahead, one great circle, smooth sphere ground
ok('walks at 1.7 m/s over lumps', Math.abs(meanMs - 1.7) < 0.1);
ok('runs at 3.6', Math.abs(runMs - 3.6) < 0.2);
ok('the view never snaps', worstTurnDegPerFrame < 6);
ok('the eye is never in the rock', minClearM > 0.3);                // eye radius minus ground in the eye's direction
ok('no pole: heading holds over the spin axis', Math.abs(headingDriftDeg) < 1);   // smooth sphere ground
ok('standing still stands still', driftM === 0);
ok('down a shelf wall and up it', crossedRimTwice);                 // ground = RockShelf.ground at p = 1
ok('blocked stops the step', heldM === 0);
ok('one step is cheap', usPerStep < 150);
```

- [ ] **Step 2: Run**; expected: fails, `RockWalk` undefined.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node test/rockwalk.test.js`; 0 failed.
- [ ] **Step 5: Commit** `Rock walker: feet on the drawn surface of a rock, anywhere round it`.

### Task 3: Stepping off, and coming home

**Files:** Modify `src/main.js` (`noGroundHere` 14443, `refuseRockWalk`, `rampWalk`, `rideLift`, `startEva`, `evaUpdate`, `evaCollide`, the suit's keys near 2423 and mouse near 3037, `drawEvaView`), `src/eva.js` (line length), `src/claims.js` (`act`, `deployRock`). Create `test/rockstep.test.js` on `test/headless-boot.js`.

**Interfaces:**
- Consumes: `RockWalk.*`; `Sim.rockGroundDir`; `Sim.bodyFixedDir(body, t, v, toBody)`; `Sim.surfaceVelocity`.
- Produces:
  - `G.eva.on`: a `RockWalk` state while you are held to a rock; null is the spacewalk as it was. `G.eva.pos/vel/f/u` are derived from it each frame, so everything that reads the suit still works.
  - `G.rockHold(body) -> null | why`. Null when held: the ship is landed on that rock with a drive fitted and `gravOn`. Otherwise `The grav-drive is off  -  nothing would hold you to <name>. Shift+K, then step off.` Task 7 adds a second way to be held.
  - `G.startRockWalk(hull)`, and a suit field `lineKm` (default `LINE_KM`) that `Eva.step` and the HUD use.
  - `Claims.act(G, sys, t, at?)`: `at = {lat, lon}` plants a rock drone there instead of under the ship.

**Behaviour:**
- Ramp foot and lift foot both call `G.startRockWalk` when the hull is landed on a rock and `rockHold` is null. Otherwise they say the refusal, at most once in 6 s.
- While `on`: WASD and Shift walk, the mouse looks, E takes the ramp within 4 m, N is `Claims.act` at your feet. `blocked` is `Render.hullSegmentHit` against your own hull.
- Hold lost: `on = null`, position is the eye, velocity is the ground's there, `lineKm = max(0.3, distance to the ramp x 1.02)`, and it says `The hold is gone  -  you are off the rock. H reels you in.`
- The suit is solid against the nearest rock: pushed out to the ground + 1 m, inward velocity removed.
- `evaUpdate` no longer ends the suit because the ship is landed, when what she is landed on is a rock.
- The HUD reads `ON <ROCK>  -  held by the grav-drive`, the distance to the ramp, and the walking keys in place of the jets.

- [ ] **Step 1: Failing tests** (the mining start, landed on its rock, driven through the real `update`):

```js
ok('drive off: refused, in words', G.eva == null && /grav-drive is off/.test(G.message));
ok('drive on: you are out on it', G.eva && G.eva.on && G.eva.on.body === rockId);
ok('a ramp hull and a lift hull both', bothOut);
ok('60 s on W covers ground', walkedM > 90 && walkedM < 110);
ok('and you are still on the rock', footErrM < 0.01);               // after G.t has moved with the spin
ok('not through your own hull', !insideHull);
ok('E at the ramp takes you in', G.eva === null && G.walk && G.walk.ship);
ok('N plants at your feet', spotErrM < 1 && G.drones.length === before + 1);
// 150 m out round the far side, then: drive off
ok('hold lost: a suit, with line enough', G.eva.on === null && G.eva.lineKm >= distKm);
ok('never inside the rock', minAltM > 0.5);                         // the whole reel home, H held
ok('home within 10 minutes', homeS < 600);
// again, with G.shattered set for the rock
ok('rock gone: a suit, and the ship is adrift', G.eva && !G.eva.on && !G.ship.landed);
ok('a planet still uses its own walk', planetWalkUnchanged);
```

- [ ] **Step 2: Run**; expected: `drive on: you are out on it` fails.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `rockstep`, `gravkey`, `rampride`, `boarding3`, `airlock`, `rockdrone`. Update the gravkey assertion that pins the old refusal; 0 failed elsewhere.
- [ ] **Step 5: Look at it:** `?start=mining`, hard reload, land, step off, walk away and round. Check that the ground is not clipped by the near plane at eye height, that the close mesh is used, and that the ship reads right from below. Screenshot for Astra.
- [ ] **Step 6: Commit** `Step off onto a rock and walk it; the suit's line if the hold goes`.

### Task 4: An outpost on a rock, founded on foot

**Files:** Modify `src/outposts.js`, `src/claims.js` (103, 108, 143, 257), `src/outside.js` (`statusOf`), `src/screens.js` (9263, 9505), `src/main.js` (F while walking). Create `test/rockoutpost.test.js`.

**Interfaces:**
- Produces, on `Outposts`:
  - A rock record is an ordinary one plus `rock: { beltId, fieldId, i }` and `site` (a shelf spec). `body` is the rock's id, `key` the belt's claim key, `founded: 'foot'`, plus `founders` and `at`.
  - `onClaim(G, key)` now skips rock records. New: `onRock(G, rockId)`, `forDrone(G, d)` (a rock drone's rock, else its claim), `dronesOf(G, op)`.
  - `bodyOf(G, sys, op)`: through `Claims.bodyOf`, then sets `radius` from `Mining.worn`, so a reloaded cut rock is the size that is left of it.
  - `ROCK_MIN = 0.10`, `footRefusal(G, sys, t, rock, at)`, `foundOnFoot(G, sys, t, rock, at) -> { ok, outpost, text | why }`.
  - `near(G, sys, t)`: for a rock record, the ship is landed on that rock or `G.eva.on.body` is it.

**Refusals, in this order, in these words:**
1. `no live claim on <belt> - file one at any desk`
2. `your people are already on this rock`
3. `<rock> is too small to dig into - it wants 100 m of rock all round`
4. `a frame takes two of your crew - there is 1 aboard` (or `there are 0`)
5. `the frame is 15,000 cr`
6. `too close to the ship - walk 30 m clear of her`
7. `no ground here will level for a pad` (`RockShelf.site` returned null)

Founding stores `op.site = RockShelf.site(...)` with the ship's spot in `avoid`, pays the fee, marks the two crew out (picked by `foundersFrom`), and re-bases the rock's own drones to `doneAt` as `order` does. `order` and `found` (the pod) refuse a rock: `found it on foot - land there, step off and press F`. `statusOf` reads `at the outpost on <name>` until that person is on the dig team.

- [ ] **Step 1: Failing tests:** one check per refusal with its exact words; then

```js
ok('founded where you stand', spotErrM < 1 && op.rock.i === rockIndex);
ok('it costs the frame and two crew', paid === 15000 && Cw.present(G.ship).length === crew0 - 2);
ok('stands in five days', Op.standing(op, t + 5 * DAY) && !Op.standing(op, t + 4.9 * DAY));
// drones A1, A2 on rock A (outpost); B1 on rock B (outpost); C1 on rock C (none)
ok('bins are the rock\'s own', Op.capFor(G, A1) === 90 && Op.capFor(G, C1) === 30);   // both re-based after doneAt
ok('only its own drones wait', A1.baseT === opA.doneAt && C1.baseT === c0);
ok('two outposts in one belt', opA && opB && Op.onRock(G, rockA) === opA && Op.onRock(G, rockB) === opB);
ok('collecting empties only this rock', tonnes(B1) === b0 && tonnes(C1) === c0t);
ok('a world outpost in the same save is unchanged', worldOpSame);
ok('the walker counts as there', Op.near(G, sys, t) === opA);
ok('saved and loaded into a fresh system', Op.bodyOf(G2, sys2, op2) && Op.near(G2, sys2, t) === op2);
```

- [ ] **Step 2: Run**; expected: fails, `foundOnFoot` undefined.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `rockoutpost`, `outposts`, `crewpod`, `claims`, `rockdrone`, `pips`, `saveroundtrip`, `outside`; 0 failed.
- [ ] **Step 5: Commit** `Found an outpost on a rock, on foot, scoped to that rock`.

### Task 5: The drone levels the site

**Files:** Modify `src/outposts.js`, `src/claims.js` (`deployRock`), `src/sim.js` (`stepGravDrive`), `src/main.js` (once a frame). Extend `test/rockoutpost.test.js` and `test/gravdrive.test.js`.

**Interfaces:**
- Produces:
  - `op.level = { work, at, rate, until }` (t, s, t/day, the claim's end) and `LEVEL_T = 3.5`.
  - `levelled(op, t) -> 0..1`, closed form: `(work + rate * max(0, min(t, until) - at) / DAY) / LEVEL_T`, clamped.
  - `tickLevel(G, sys, t, hooks)`, called from `tick`: re-bases when the rock's drones or the claim's end have changed, and says once `The site on <rock> is level  -  a pad can go down there`.
  - `refreshShelves(G, sys, t)`: sets `body.shelf = { spec: op.site, p: levelled(op, t) }` on each rock outpost's stand-in and clears it elsewhere.
- The rate is the sum of `DRONE_RATE * grade` over the drones on the rock, from the day the outpost stands. A full bin does not stop the levelling (the spoil goes over the side); say so in the comment.
- While the site is being levelled (`0 < levelled < 1`) nothing touches down on it: `stepGravDrive` holds the ship 60 m above it and returns `why: 'the drone is levelling that ground - come down clear of it'`. `deployRock` refuses the site at any level: `that ground is kept for the pad - plant it clear of the site`.

- [ ] **Step 1: Failing tests:**

```js
ok('no drone, no levelling', Op.levelled(op, t0 + 100 * DAY) === 0);
ok('one drone, median belt: about ten days', days > 9 && days < 11);
ok('two drones, half the time', Math.abs(days2 / days - 0.5) < 0.01);
ok('its ore is in its bin as well', tonnesInBin > 3);
ok('skipping a year is the same as living it', Math.abs(jumped - stepped) < 1e-9);
ok('a lapsed claim stops it; renewing resumes', atLapse === atRenewal && later > atRenewal);
ok('picking the drone up keeps the work', afterRecover === beforeRecover);
ok('the rock shows it', body.shelf.p > 0 && Sim.rockGroundDir(body, cx, cy, cz) < naturalR);
ok('no landing on it while it digs', !ship.landed && /levelling that ground/.test(why));
ok('level: she sets down flat on it', ship.landed && upDotPlane > 0.99999);
ok('loaded mid-dig, the same shelf', sameP);
```

- [ ] **Step 2: Run**; expected: fails, `levelled` undefined.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `rockoutpost`, `gravdrive`, `gravkey`, `saveroundtrip`; 0 failed.
- [ ] **Step 5: Commit** `A drone on an outpost's rock levels the site by itself`.

### Task 6: Seeing it - the model, the mark and the screen

**Files:** Modify `src/render.js` (`outpostMesh`), `src/main.js` (the draw, the HUD marks in `drawEvaView` and beside the rock-drone pointers, E), `src/screens.js` (`drawRockOutpost`). Create `test/rockoutpostscreen.test.js`.

**Interfaces:**
- Produces:
  - `Render.outpostMesh(built) -> {v, f, c}` in metres, base at z = 0, inside a 4 m radius and 5 m tall: a drum hut, a tank, a mast and a lamp. `built` false is the hut alone.
  - `G.rockOutpostPanel = opId | null`.
  - `Screens.rockOutpostRows(G, sys, t, op) -> [{ label, value, button?, why? }]`, pure; the test reads this.
- The rows:

| Label | Value | Button |
|---|---|---|
| Bins | tonnes by commodity | EMPTY |
| Crew | names | FETCH BACK |
| Site | `levelling 43%, 6 days` / `needs a drone on this rock` / `claim lapsed` / `level` | none |
| Dig | the existing `statusLine` words | SET ENGINEERS DOWN |
| Stores | tonnes of 40 | UNLOAD, or GUILD BRINGS STORES IN |

- Each button calls the existing `Outposts` function and shows its refusal beside it.
- It opens on E within 6 m of the outpost on foot, or from a console button while landed on that rock. Esc closes it.
- The mark reads `OUTPOST <dist>  <status>`, inside 400 km and in the suit. The model is drawn only inside 20 km.
- The walker is kept 5 m off the outpost's centre.

- [ ] **Step 1: Failing tests:** the five rows at each of building, standing with no drone, levelling, level, digging and stalled; each refusal shown equals the function's own `why`; E within 6 m opens it and Esc closes it; the mesh is inside its box with its base at 0 and every face wound outward.
- [ ] **Step 2: Run**; expected: fails, `rockOutpostRows` undefined.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** it plus `panels` and `rockstep`; 0 failed.
- [ ] **Step 5: Look at it:** the outpost from 10 m, 200 m and the cockpit; a shelf at 0, 50 and 100%; the screen at 1366 x 768 and 1920 x 1080. Screenshots for Astra.
- [ ] **Step 6: Commit** `A rock outpost you can see, find and run`. This is a playable stopping point: walk, found, level.

### Task 7: The pad and the port

**Files:** Modify `src/outposts.js` (`postRefusal`, `postTeam`, `tickDig`), `src/stations.js` (`hostOf`, `foundDug`, `makePort`, `portFor`, the unload and upgrade refusals), `src/generate.js` (`rockBay`, `bayGeometry`, `berthOffset`), `src/sim.js` (`groundBasis`, `assignBerth`, `gravCandidate`, `stepGravDrive`, `dockShip`, `undockShip`), `src/render.js` (`portRole` -> `'rockpad'`, and its mesh), `src/main.js` (draw gates, autopilot and clearance words, launch). Create `test/rockport.test.js`.

**Interfaces:**
- Produces:
  - The station record: `kind: 'surface'`, `dug: true`, `habitat: true`, `rock`, `at` = the site's centre, name from `nameFor`.
  - The port body: `surface: true`, `rockPad: true`, `radius: 0.020`, `elevation: 0`, `market: null`, no routes, no up-port and no books, so `settleOne` already returns null and it has no weekly bill.
  - `Gen.rockBay(port)`: the shape `seaBay` returns, with `depth 0, floorZ 0, lift 0, berths 1, rockPad true`. `berthOffset` is `{x: 0, y: 0, z: standoff}`.
  - `Sim.padHere(sys, body) -> port | null`. On a rock, `groundBasis` uses the shelf's plane normal as `up`, not the radial.
- **The dig.** On a rock `postRefusal` adds `the site is not level yet - <n> days` and skips the station licence. Work, stores and stalls keep their existing numbers.
- **Coming in.** A rock with a pad is a `gravCandidate` for any hull, drive or not, gear down, within `GRAV_REACH`, with the drive's own pull, brake and settle. Contact within 0.020 km of the centre is `dockShip(ship, port, sys, t, 0)`. Contact elsewhere is an ordinary landing if she has a drive that is on; without one she is carried toward the pad first, sideways at no more than `GRAV_SETTLE`.
- **Leaving.** U undocks, lifts her 30 m along `up`, and sets `gravQuietUntil`.
- **Words.** No clearance is asked for and none can be refused. The autopilot says `<port> has no tug  -  fly her to within 500 m, gear down, and the pad takes her`. A second berth or a module is refused: `<port> has one pad, and no room for more`. The market desk is absent rather than empty.
- Code that assumes a market, a shaft or an orbit of every `sys.ports` entry is found by the sweep test below and fixed at that reader.

- [ ] **Step 1: Failing tests:**

```js
ok('not before it is level', /not level yet/.test(Op.postRefusal(G, sys, t)));
ok('the dig opens a port', st.habitat && sys.byId[portId].rockPad && sys.byId[portId].parentBody === rock);
ok('one pad, no market, no traffic, no bill', berths === 1 && !port.market && routes === 0 && creditsAfterYear === credits0);
ok('a hull with no grav-drive is taken in', ship.docked === portId);
ok('each hull that can use it stands on the deck', worstGapM < 0.3);   // every HULL_ASSIGN id under 25 m, feet vs deck
ok('and stays there as the rock turns', driftAfterMonthM < 0.01);
ok('the deck is the drawn ground', deckErrM < 0.05);
ok('U and she is away', !ship.docked && altM > 25);
ok('and is not pulled straight back', stillFreeAfter60s);
ok('saved docked, loaded docked, in a fresh system', docked2 === portId);
ok('a world port is unchanged', sameWorldPort);                     // record, bay table and berth state
// The sweep. With the port in the system: run 2 game days of update(), open every F screen and
// chart page, build mission boards at each port, lock it, hail it, engage the autopilot on it.
ok('nothing throws', threw.length === 0, threw[0]);
```

- [ ] **Step 2: Run**; expected: fails at the first check.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `rockport`, `rockoutpost`, `outposts`, `stations`, `digs`, `seaplatform`, `gravdrive`, `comsats`, `guild`, then `berths` and `transfer` one at a time; 0 failed.
- [ ] **Step 5: Look at it:** the pad from 2 km, from 200 m and from the deck, with the hull's feet on it. Screenshots for Astra.
- [ ] **Step 6: Commit** `A one-pad port of yours, dug into the rock`.

### Task 8: The elevator and the habitat

**Files:** Modify `src/walk.js` (`rockLayout`, chosen by `opts.rockPad` beside `opts.sea`), `src/main.js` (`startWalk`, `rockHold`, `lockCtx`, `berthHangar`, E on foot). Create `test/habitat.test.js`.

**Interfaces:**
- `Walk.rockLayout(portId, opts) -> plan`, in the plan shape `seaLayout` returns, with `habitat: true`. Rooms: `lift` (4 x 4 m), `commons`, `bunks` (one bunk per founder and engineer, at least 4), `stores`, `workshop`. Items: `lift` (`Elevator  -  up to the pad`), `stores` (opens the outpost screen), `crew` (who is down there; FETCH). No bar, market, yard or freight item.
- A ship on the pad opens her ramp onto Task 3's surface walk, not into a hangar: `lockCtx` treats a `rockPad` berth as landed in vacuum, and `berthHangar` is null there.
- `rockHold(body)` is also null on any rock with a pad: the pad's own drive holds you. The HUD then reads `held by the pad`.
- The elevator head is a 3 m box on the pad's edge, 16 m from its centre, solid to the walker and clear of every hull's box. E within 3 m goes down by the existing lift ride, into `rockLayout`. The habitat's lift brings you back to the head, facing the ship.
- Founders and engineers stand in the commons or bunks by a hash of their id. Their crew-screen line is `at <port>`.

- [ ] **Step 1: Failing tests:**

```js
ok('out of the ship is the pad, on foot', G.eva && G.eva.on && !G.walk);
ok('no grav-drive needed', G.rockHold(rock) === null);
ok('the elevator head clears every hull', minGapM > 1);
ok('E at the head: down to the habitat', G.walk && G.walk.plan.habitat);
ok('every room is reachable on foot', unreachable.length === 0);
ok('no market, bar, yard or freight', badItems.length === 0);
ok('your people are there', seen.sort().join() === expected.sort().join());
ok('fetching them back works from here', Cw.present(G.ship).length === crew0);
ok('and up again beside the ship', G.eva && G.eva.on && distToHeadM < 3);
```

- [ ] **Step 2: Run**; expected: fails at the first check.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `habitat`, `walk`, `rampride`, `airlock`, `seaplatform`, `rockstep`; 0 failed.
- [ ] **Step 5: Look at it:** ship to pad to elevator to every room and back, in one unbroken walk. Screenshots for Astra.
- [ ] **Step 6: Commit** `The elevator, and the crew's habitat under the pad`.

### Task 9: If the rock is destroyed

**Files:** Modify `src/mining.js` (`cut`), `src/combat.js` (torpedo launch), `src/outposts.js` (`occupied`, `sweepRocks`), `src/outside.js` (`castAdrift`, `stepAdrift`, `statusOf`, `recover`), `src/stations.js` (`lose`), `src/main.js` (`sweepRockDrones`). Create `test/rocklost.test.js`.

**Interfaces:**
- `Outposts.occupied(G, rockId) -> 'your people are on it' | null`, for any outpost or port of yours there, whether or not anyone is down at that moment.
- `Mining.cut` on an occupied rock returns `{ end, rock, chunk: null, refused: why }` and removes nothing. A torpedo will not launch with that rock ahead within its range: `Torpedo held  -  your people are on it`.
- `Outside.castAdrift(G, people, pos, vel, t)`: pushes ordinary adrift records with `pod: true`. A pod's air does not run down, so nobody in one dies. Their line reads `adrift in a rescue pod`. They are picked up by the existing fly-close rule, with no change to your reputation.
- `Stations.lose(G, sys, id)`: takes the port out of `sys.bodies`, `sys.byId`, `sys.ports`, `sys.pads` and `G.stations`.
- `Outposts.sweepRocks(G, sys, t) -> [lines]`: for each rock outpost whose rock is gone, casts its people adrift 200 m apart at the rock's last position and velocity, calls `lose`, removes the outpost, and undocks the ship if she was on the pad. Line: `<rock> is destroyed. The outpost is lost; <names> got out in rescue pods - fly to them.`

- [ ] **Step 1: Failing tests:**

```js
ok('your laser will not cut it', r.refused === 'your people are on it' && wear === wear0);
ok('nor a torpedo launch', torps === torps0 && /your people are on it/.test(G.message));
ok('the next rock along still cuts', !other.refused && otherWear > 0);
// G.shattered set by hand; two founders and two engineers down there
ok('outpost and port are gone', G.outposts.length === 0 && !sys.byId[portId] && G.stations.length === 0);
ok('everyone is adrift, nobody dead', G.adrift.length === 4 && G.adrift.every(function (p) { return p.pod && !p.dead; }));
ok('still alive a year on', G.adrift.length === 4 && !G.adrift.some(function (p) { return p.dead; }));
ok('flown to, they come aboard', Cw.present(G.ship).length === crew0);
ok('docked there: adrift, not inside nothing', !G.ship.docked && isFinite(G.ship.pos.x));
ok('a hand cast off the hull still runs out of air', ordinaryAdriftDies);
ok('saved and loaded with pods out', G2.adrift.length === 4 && G2.adrift.every(function (p) { return p.pod; }));
```

- [ ] **Step 2: Run**; expected: fails at the first check.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `rocklost`, `outside`, `mining`, `combat`, `rockdrone`, `saveroundtrip`; 0 failed.
- [ ] **Step 5: Commit** `An occupied rock is not cut; if it is lost, its people are adrift and alive`.

### Task 10: Writing it down, and the whole suite

- [ ] **Step 1:** CHANGELOG `## Unreleased`: what is added, that the old "nothing to walk on out here" refusal is gone, and that saves survive with nothing to do. FLIGHT-CARD: walking a rock (WASD, Shift, E, N, F). PLAN.md Status: the new row, with the landing computer still `designed in outline, not built`.
- [ ] **Step 2:** Play it through once in the browser from `?start=mining`, using warp to pass time: land, walk, plant, found, level, dig, pad, elevator, habitat, leave, return. Fix anything that reads wrong at its cause.
- [ ] **Step 3:** With nothing else heavy running, `node tools/run-tests.js` in the background (about an hour). Expected: 183 files, 183 green (175 plus the eight new ones).
- [ ] **Step 4:** Commit, report the counts, and ask before merging or pushing.
