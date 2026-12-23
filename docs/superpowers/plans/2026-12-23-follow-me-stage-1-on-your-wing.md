# Follow me, stage 1: on your wing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the F5 Fleet tab, tell an owned ship that is near you to follow, pick a
formation and a keep-off distance, and have her fly beside you as a real ship until you tell
her to hold.

**Architecture:** A new rules module, `src/wing.js` (global `Wing`), owns formations, who may
follow, the live ship built from a fleet record, and writing her back. `src/sim.js` gains one
steering mode, `'formation'`, on the existing alongside law. `src/main.js` calls `Wing` from
three places: the frame, the cruise branch and the jump. The Fleet tab in `src/screens.js`
becomes a page with a selection, two actions and a Formations frame.

**Tech Stack:** Plain JS IIFE modules on `window`, also run under node. Tests are node files
in `tools/run-tests.js` groups; play tests boot the real game through `test/headless-boot.js`.

**Spec:** `docs/superpowers/specs/2026-12-23-fleet-follow-me-design.md` (approved by Astra,
2026-12-23). This plan covers its stage 1 only: sections 1, 2, 3 and 3a, less the parts
listed under "Not in this stage".

## Global Constraints

- Additive save fields only: `rec.follow`, `rec.orbit`, `G.formation`. **Do not bump the save
  version.** A record or career without them behaves exactly as today.
- No new random draw anywhere. `Math.random()` in anything that decides state is a bug.
- Refusals carry reasons: every `{ ok: false }` has a `why` a player can act on.
- Measure before choosing thresholds (CLAUDE.md doctrine 6). Two numbers in this plan are
  measured in Task 6, not chosen: the "falling behind" limit and the warp step above which
  she is held in her slot. Record the measured table in the comment beside each constant.
- Comments explain why and keep their history; quote Astra's words where a rule is hers.
- A follower never caps time warp and never counts as an encounter.
- Astra's rule (main.js, case `'ship'`): F is the down thrusters "and must reach the ship from
  every screen". W, A, S, D, Q, E, R, F, H and space are flight keys. **No Fleet tab action may
  use them.** The tab uses arrows, Enter, Backspace/Delete, PageUp and PageDown.
- Run test groups one at a time: `node tools/run-tests.js <group>`. Never
  `require('./tools/run-tests.js')`. A test file in no group makes every group fail at start.
- A fresh worktree needs `gunzip -kf src/ports/*.js.gz` before any play test.
- Commit with `git -c user.name="Claude" -c user.email="noreply@anthropic.com"`, by path.

## Not in this stage

Each is in the spec and comes with a later stage. None may be half-built here.

- Calling a ship that is not near you (spec sections 4, 5, 6): stage 4. Here she is refused
  with the reason.
- Following your jumps (section 7): stage 5. Here she waits and says so.
- Fighting, taking damage, loss and the pod (section 8): stage 2. Here nothing targets her,
  and her live ship has her hull points and thrust but not yet her shield, guns or gunnery.
- "You pull away from her … she takes up orbit … then comes after you" (section 3a): needs
  the stage 4 leg. Here a follower is never put to sleep by range, as a hunter is not: she
  keeps chasing, and the tab reads "falling behind".
- Missiles and racks (section 9): stage 3.
- "A follower with a failed drive cannot cruise … she follows on the timetable": needs the
  stage 4 leg. Here every follower is carried in cruise.
- Typed `order.follow` at the radio set: stage 4, with the rest of the radio work.
- A follower already on a port-to-port order: refused here ("she can join you when she is
  alongside"); stage 4 lets the new order replace the old.

## Review Focus

1. **A save made by this build, opened by the build before it.** The older build must read a
   following or orbiting ship as berthed at `rec.port`, with no error. Test in Task 3.
2. **Docking with a follower whose hull the port cannot take** (an XL hull at an ordinary
   port). She must hold orbit, not berth and not vanish. Test in Task 4.
3. **Changing formation or keep-off with ships already in their slots.** They move; nobody is
   left on the old slot. Test in Task 5.
4. **Berth rent while she is flying or in orbit.** None accrues, and the first dock after does
   not bill the gap. Test in Task 3.
5. **Your own fire.** Guns, turret, missiles, rockets and a torpedo's blast with a follower in
   the line or the radius: no damage to her, no crime booked. Test in Task 4.

---

### Task 1: The Fleet tab takes its own keys

The fault on master: on the Fleet tab, arrows move the hidden cargo selection and Delete or
Backspace jettisons cargo you cannot see (`src/main.js`, `case 'ship'`, about line 4606).

**Files:**
- Modify: `src/main.js` (case `'ship'` in the mode key switch)
- Modify: `src/screens.js` (`drawFleetTab`, exports)
- Create: `test/wingtab.test.js`
- Modify: `tools/run-tests.js` (add `'test/wingtab.test.js'` to the `ships` group)

**Interfaces:**
- Produces: `Screens.fleetKey(key, e) -> boolean` (true when the key was the tab's);
  `G.fleetSel` (integer index into `Fleet.overview(...).ships`, clamped on every draw and key).

- [ ] **Step 1: Write the failing tests** in `test/wingtab.test.js`, on `test/headless-boot.js`
  (`H.start()`, `H.key`, `H.frame`, `H.G`). Give the ship 5 t of any cargo and two parked
  records (`Fleet.park` with a ship-shaped object, as `test/fleet.test.js` builds one). Set
  `G.shipTab = 'fleet'` on the F5 screen.

```js
check('Delete on the Fleet tab throws nothing out', totalCargo(G.ship) === before);
check('Backspace on the Fleet tab throws nothing out', totalCargo(G.ship) === before);
check('Down does not move the hidden cargo selection', G.invSel === invBefore);
check('Down selects the next ship', G.fleetSel === 1);
check('Down stops at the last ship', G.fleetSel === 1);   // after a second press
check('Up goes back', G.fleetSel === 0);
check('the selected ship is marked in the drawn text', H.texts.some(function (s) { return s.indexOf('› ') === 0; }));
```

- [ ] **Step 2: Run it.** `node test/wingtab.test.js`. Expected: FAIL on the first four checks
  (cargo drops by 1, `G.invSel` moves, `G.fleetSel` undefined).
- [ ] **Step 3: Implement.** In `case 'ship'`, beside the `survey` and `notes` early returns:
  `if (G.shipTab === 'fleet') return global.Screens.fleetKey(key, e);`. `fleetKey` handles
  `arrowup`/`arrowdown` and returns true for `backspace` and `delete` (consumed, no effect yet).
  `drawFleetTab` clamps `G.fleetSel`, prefixes the selected ship's name line with `› ` and
  draws it white. Replace the comment's "Nothing here is a button" with what is now true and
  the date.
- [ ] **Step 4: Run it.** `node test/wingtab.test.js`, then `node test/fleettab.test.js`.
  Expected: both pass, 0 failed.
- [ ] **Step 5: Commit** `test/wingtab.test.js tools/run-tests.js src/main.js src/screens.js`:
  "Fleet tab: its own keys, and Delete no longer jettisons unseen cargo".

---

### Task 2: Formations, slots and the least safe distance

**Files:**
- Create: `src/wing.js`
- Modify: `index.html` (one `<script src="src/wing.js"></script>` line directly after
  `src/fleet.js`, with a one-line comment saying why it follows it)
- Modify: `src/save.js` (save `formation: G.formation || null`; load
  `G.formation = data.formation || null`, beside `fleet`)
- Create: `test/wing.test.js`
- Modify: `tools/run-tests.js` (`ships` group)

**Interfaces (all on `global.Wing`):**
- `FORMATIONS`: array, in this order, `dir` in the player's frame `[right, up, forward]`:

| id | name | dir |
|---|---|---|
| `astern` | Astern | `[0, 0, -1]` |
| `abeam-s` | Abeam, starboard | `[1, 0, 0]` |
| `abeam-p` | Abeam, port | `[-1, 0, 0]` |
| `above` | Above | `[0, 1, 0]` |
| `echelon` | Echelon | `[0.6, 0, -0.8]` |

- `MAX = 3`, `DEFAULT = { id: 'astern', keepKm: 2.0 }`, `KEEP_STEP = 0.1`, `KEEP_MAX = 20`.
- `hullLenKm(hullId) -> number`: `Render.hullLength(hullId)` when present, else `0.025`.
- `leastKm(herHullId, bigHullId) -> number`:
  `max(0.2, ceilTo0.1(1.25 * (3.8 * Lher + 0.5 * Lbig)))`. 3.8 is the reach of her arrival
  rift in her own hull lengths (it trails 0.4 to 3.0 lengths, `ARRIVAL_RIFT_RUN` in main.js,
  and stands 1.6 tall, so 0.8 either side). 1.25 is the margin. Say so in the comment.
- `followers(G) -> rec[]`: records with `rec.follow`, ordered by `follow.t0`, then `id`.
- `leastFor(G) -> number`: the largest `leastKm(rec.hullId, big)` over `followers(G)`, where
  `big` is the longest hull among `G.ship` and the followers; `0.2` with no followers.
- `formation(G) -> { id, keepKm }`: `G.formation` or `DEFAULT`; never writes.
- `setFormation(G, id, keepKm) -> { ok, formation } | { ok: false, why }`: unknown id is
  refused (`'no such formation'`); `keepKm` is rounded to `KEEP_STEP` and clamped to
  `[leastFor(G), KEEP_MAX]`; writes `G.formation`.
- `slotOff(id, index, keepKm) -> [r, u, f]`: `dir * keepKm * (index + 1)`.

- [ ] **Step 1: Write the failing tests** in `test/wing.test.js` (boot through
  `test/headless-boot.js` so `Render` and `Combat.HULLS` are the game's own):

```js
check('five formations, in the order the frame lists them',
  Wing.FORMATIONS.map(function (f) { return f.id; }).join() === 'astern,abeam-s,abeam-p,above,echelon');
check('a Talon behind a Talon: 0.2 km', Wing.leastKm('talon', 'talon') === 0.2);
check('a Capital with a Carrier in the formation: 1.4 km', Wing.leastKm('capital', 'carrier') === 1.4);
var ids = Object.keys(Combat.HULLS), bad = [];
ids.forEach(function (a) { ids.forEach(function (b) {
  var L = Wing.leastKm(a, b), need = 3.8 * Wing.hullLenKm(a) + 0.5 * Wing.hullLenKm(b);
  if (!(L >= need && L >= 0.2 && Math.abs(L * 10 - Math.round(L * 10)) < 1e-9)) bad.push(a + '/' + b);
}); });
check('every hull pair: the least clears her rift and the biggest hull, in tenths', !bad.length, bad.join(' '));
check('second ship astern at 2 km sits 4 km back', Wing.slotOff('astern', 1, 2).join() === '0,0,-4');
check('echelon is astern and to starboard', Wing.slotOff('echelon', 0, 1)[0] > 0 && Wing.slotOff('echelon', 0, 1)[2] < 0);
check('a career with no setting flies astern at 2 km', Wing.formation({}).id === 'astern' && Wing.formation({}).keepKm === 2);
check('keep-off cannot go under the least', Wing.setFormation(g, 'above', 0.01).formation.keepKm === Wing.leastFor(g));
check('nor over 20 km', Wing.setFormation(g, 'above', 99).formation.keepKm === 20);
check('an unknown formation is refused with a reason', Wing.setFormation(g, 'vee', 2).why === 'no such formation');
check('the setting survives a save and a load', /* Save round trip, as test/fleet.test.js does one */ loaded.formation.id === 'above');
check('an older save loads with none', /* delete data.formation, load */ loadedOld.formation === null);
```

- [ ] **Step 2: Run it.** `node test/wing.test.js`. Expected: FAIL, `Wing` is undefined.
- [ ] **Step 3: Implement** `src/wing.js` to the interfaces above, the `index.html` line and
  the two `save.js` lines. Header comment: what the module is, Astra's request in her words,
  the date, and that stage 1 is formation flying only.
- [ ] **Step 4: Run it.** `node test/wing.test.js`. Expected: all pass, 0 failed.
- [ ] **Step 5: Commit** the five files: "Wing: formations, slots and the least safe distance".

---

### Task 3: The order, and where she is when she is not berthed

**Files:**
- Modify: `src/wing.js`
- Modify: `src/fleet.js` (`canOrder`, `planLeg`, `tick`, `berthDue`, `berthedWithYou`, `at`,
  `report`, `overview`, and export `tradeWhy`)
- Modify: `test/wing.test.js`

**Interfaces:**
- Consumes: `Wing.followers`, `Wing.leastFor`, `Wing.formation`, `Wing.setFormation` (Task 2);
  `Fleet.pilotOf`, `Fleet.berthedWithYou`, `Fleet.tradeWhy`; `Sim.WAKE_RANGE`, `Sim.bodyState`.
- Produces:
  - Record fields. `rec.follow = { t0, live?: true, why?: string }`: she is following.
    `rec.orbit = { body, name }`: she is off a berth, in orbit about that body of her star.
    `rec.port` always stays her last real port.
  - `Wing.homeBody(rec) -> id`: `rec.orbit ? rec.orbit.body : rec.port`.
  - `Wing.parkedState(rec, sys, t, nearPos) -> { pos, vel }`: at a port, the port's
    `Sim.bodyState`. In orbit, a point `1.5 * body.radius + 50` km from the body's centre, on
    the line from the centre toward `nearPos` (toward `+x` with no `nearPos`), with the body's
    velocity: she holds orbit above wherever you are on that world, so a ship you left in
    orbit is overhead when you lift off the far side.
  - `Wing.canFollow(G, rec, sys, t) -> { ok: true } | { ok: false, why }`.
  - `Wing.follow(G, rec, sys, t) -> { ok: true, raisedTo: km | null } | { ok: false, why }`.
  - `Wing.hold(G, rec, sys, t) -> { ok: true, at: name } | { ok: false, why }` (this task: a
    follower that is not live; Task 4 adds the live case).
  - `Wing.words(G, rec, sys, t) -> { where, doing } | null`.

`canFollow` refuses in this order, with these words (`N`, names and distances filled in):

| When | why |
|---|---|
| no record | `no such ship` |
| `rec.partner` | `<partner name>'s ship: she is not yours to command` |
| `rec.follow` | `she is following you already` |
| `rec.trade` | `Fleet.tradeWhy(G, rec)` |
| `rec.work` | `she is working <site> - recall her first` |
| `rec.order` | `she is under way for <port> - she can join you when she is alongside` |
| no crew aboard | `nobody is aboard to answer` |
| no pilot | `nobody aboard can helm her` |
| `rec.arrears > 0` | `the harbour will not release her — N cr owed` |
| another star | `she is at <star>: she cannot cross the stars to you yet` |
| three following | `three ships are on your wing already` |
| not berthed with you and `parkedState(rec, sys, t, G.ship.pos)` farther than `Sim.WAKE_RANGE` from `G.ship.pos` | `she is at <place>, N km off: she can only join you from close by, for now` |

`follow` sets `rec.follow = { t0: t }` and, if `Wing.leastFor(G)` is now above the keep-off,
raises `G.formation.keepKm` to it and returns the new value in `raisedTo`.

`hold` (not live): clears `rec.follow`; `rec.orbit` is left as it is.

`fleet.js` changes, each one line of rule:
- `planLeg` starts from `sys.byId[Wing.homeBody(rec)]`; `canOrder`'s "her clamp is not in this
  system" test reads the same body, and "she is already there" applies only with no `rec.orbit`.
- `canOrder` refuses a following ship: `she is following you - tell her to hold first`.
- `tick`, on arrival: `rec.orbit = null`.
- `berthDue`: with `rec.follow` or `rec.orbit`, `{ weeks: 0, cr: 0, berthTo: t }`.
- `berthedWithYou` is false with `rec.orbit` or `rec.follow.live`; `at(G, portId)` leaves
  those records out.
- `overview` and `report` take `where`/`doing` from `Wing.words` when it returns one:

| State | where | doing |
|---|---|---|
| following, berthed with you | port name | `following: she lifts when you do` |
| following, live | `on your wing` | `following: <formation name, lower case>` (Task 6 adds `, falling behind`) |
| following, waiting in orbit | `in orbit about <body>` | `following: waiting` + (`: ` + `follow.why` when set) |
| held in orbit | `in orbit about <body>` | `holding` |

- [ ] **Step 1: Write the failing tests** in `test/wing.test.js`: one check per row of the
  refusal table (exact `why`); `follow` on a berthed-with-you Talon is `ok` and sets
  `rec.follow.t0`; a Capital joining raises a 0.5 km keep-off and returns `raisedTo`; `hold`
  clears it; a held ship in orbit can be ordered to a port and `planLeg(...).from` is the
  orbit body; on arrival `rec.orbit` is null; `berthDue` is zero for six weeks in orbit and
  `rec.berthTo` is the arrival time after re-berthing; each row of the words table.
  And Review Focus 1:

```js
/* The build before this one: no Wing. It must read her as berthed at rec.port. */
var W = global.Wing; global.Wing = undefined;
try {
  var ov = Fleet.overview(G, G.sys, G.t);
  check('without Wing, a following ship still lists at her last port, no throw',
        ov.ships[0].where.indexOf(portName) === 0);
} finally { global.Wing = W; }
```

  (So every `fleet.js` call into `Wing` is guarded: `global.Wing && ...`.)
- [ ] **Step 2: Run it.** Expected: FAIL, `Wing.canFollow` is not a function.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node test/wing.test.js`, `node test/fleet.test.js`,
  `node test/fleettab.test.js`. Expected: all pass.
- [ ] **Step 5: Commit**: "Wing: the follow order, holding, and a ship in orbit off a berth".

---

### Task 4: On your wing: the live ship

**Files:**
- Modify: `src/wing.js`, `src/sim.js`, `src/combat.js`, `src/main.js`
- Create: `test/wingplay.test.js`
- Modify: `tools/run-tests.js` (`ships` group)

**Interfaces:**
- Consumes: Task 3's fields and functions; `Sim.steerNpc`'s alongside branch; `Combat.HULLS`;
  `Fleet.massOf`; `Combat.dockRefusal(G, port)`.
- Produces:
  - `Wing.specFor(G, rec, sys, state) -> spec`. Fields: `id: 'wing|' + rec.id`,
    `kind: 'fleet'`, `follower: true`, `owned: true`, `fleetId: rec.id`, `name`, `reg`,
    `cls: hull.mesh`, `className: hull.name`, `sizeLetter`, `size: Wing.hullLenKm(rec.hullId)`,
    `color: '#ffd27f'`, `faction: null`,
    `accel: hull.thrustKN / Fleet.massOf(rec) / 1000` (km/s², her real thrust and weight),
    `hullHp: rec.hullHp`, `hullMax: hull.hullMax`, `rail: { type: 'lifted' }`,
    `mode: 'formation'`, `modeSince: 0`, `slot: { off, flip: false }`, and `live` built as
    `Hunters.dispatchSquad` builds one (pos, vel, fwd, up, right, then spec, kind, id, name,
    cls, className, size, color, faction, reg copied on).
  - `Wing.specOf(sys, rec) -> spec | null`: her live spec in `sys.patrols`.
  - `Wing.sync(G, sys, t) -> string[]` (lines to say). Each call, for each follower at this
    star, in `Wing.followers` order (her index is her place in the formation):
    1. Live: `rec.hullHp = spec.hullHp`; `spec.slot.off = slotOff(...)`. If `G.ship.docked`:
       stow at that port unless `Combat.dockRefusal` for her hull says she does not fit, then
       stow in orbit about the port's parent body. If `G.ship.landed`: stow in orbit about
       that body.
    2. Not live, you are not docked or landed, and (`rec.follow.live` is set, or her
       `parkedState(rec, sys, t, G.ship.pos)` is within `Sim.WAKE_RANGE` of you): lift her.
       With `rec.follow.live` set (a loaded save) she is placed in her slot at your velocity
       and attitude; otherwise at that parked state. Lifting sets `rec.follow.live = true`
       and clears `rec.follow.why` and `rec.orbit`.
  - `Wing.outOfPlaceKm(G, spec) -> km`: how far her live position is from her slot now.
  - `Wing.stow(G, sys, rec, where)`: `where` is `{ port: id }` or `{ body: id, why?: string }`.
    Removes her spec from `sys.patrols`, sets `sys._ships = null`, clears `rec.follow.live`.
    Port: `rec.port`, `rec.portName`, `rec.portFaction = Fleet.flagOf(sys, id)`,
    `rec.berthTo = G.t`, `rec.orbit = null`. Body: `rec.orbit = { body, name }`,
    `rec.follow.why = where.why || null`.
  - `Wing.carry(G, sys)`: for each live follower, keep her offset from you as it was on the
    first carried frame (`spec.carryOff`), your velocity and attitude. `Wing.sync` clears
    `carryOff`.
  - `Wing.onJump(G, sys, t) -> string[]`: stow every live follower in orbit about the body
    nearest you, `why: 'she cannot follow a jump yet'`; one line each:
    `<name> cannot follow a jump yet: she waits at <body>`.
  - `Wing.hold`, live case: stow in orbit about the body nearest her, then clear `rec.follow`.

`src/sim.js`:
- `steerNpc`: `'formation'` joins the alongside/chase branch. It differs in three ways: she
  falls under gravity as a chase does; her acceleration is `accelOf(spec)` with no 0.03 floor
  (so a heavy hull lags as her thrust says); her closing speed is capped at
  `FORMATION_CLOSE = 1.5` km/s (the chase figure) rather than 0.4.
- `updateEncounters`: at the top of the per-spec loop, a follower is steered at you and
  nothing else: `if (spec.follower) { if (spec.live) { steerNpc(spec, sys, t, dtSim, ship); spec.live._stepT = t; } continue; }`.
  She is never woken or slept by range, never pushed onto `result.active`, never the
  `closest`. Comment: Astra's design, "A follower does not count toward the 500x cap".

`src/combat.js`: your own weapons do not touch her. `damageNpc` returns at once for
`spec.follower` with no `by`. The three places that pick what a shot of yours hits skip a
follower: the rocket fuse's candidate list (`cands`, about line 9060), the turret's `best`
(about 8560), and the fixed guns' `hit` (about 8300). A torpedo's `blastAt` reaches her only
through `damageNpc`, so it is covered.

`src/main.js`: `Wing.sync` immediately before `Sim.updateEncounters` (say each line);
`Wing.carry` in the cruise branch beside `advanceCruise`; `Wing.onJump` in `doJump`
immediately before `Sim.sleepAll` (say each line). All three guarded by `global.Wing`.

- [ ] **Step 1: Write the failing tests** in `test/wingplay.test.js` (headless boot; a crewed
  Talon record parked at the port you start docked at; `Wing.follow`; then undock as
  `test/shieldbrakeplay.test.js` gets a ship into free flight):

```js
check('she lifts when you do', !!Wing.specOf(G.sys, rec) && Wing.specOf(G.sys, rec).live);
check('and is one of the ships in the sky', Sim.shipsAll(G.sys, G.t).some(function (s) { return s.spec && s.spec.follower; }));
/* fly straight for 120 s of frames */
check('she settles within 100 m of her slot', Wing.outOfPlaceKm(G, spec) < 0.1, km);
check('lying the way you lie', V.dot(spec.live.fwd, G.ship.fwd) > 0.99);
/* yaw 90 degrees, 60 s */
check('her slot turns with your ship and she follows it', Wing.outOfPlaceKm(G, spec) < 0.1);
/* full burn 30 s in a Peregrine while she is a loaded Mule */
check('a heavier ship is left behind under your full burn', Wing.outOfPlaceKm(G, spec) > 1);
/* cut thrust, 180 s */
check('and works back into place', Wing.outOfPlaceKm(G, spec) < 0.1);
check('she is no encounter and holds no warp', G.encounter.active.indexOf(spec) < 0 && G.encounter.warpCap === Infinity);
check('her thrust is her hull and her load', Math.abs(spec.accel - 2700 / Fleet.massOf(rec) / 1000) < 1e-9);
check('cruise carries her', /* engage cruise, 5 s */ Math.abs(V.dist(spec.live.pos, G.ship.pos) - before) < 1e-6);
check('docking berths her with you', !Wing.specOf(G.sys, rec) && rec.port === G.ship.docked && !rec.orbit && rec.follow);
check('an XL follower at a port too small holds orbit instead', xl.orbit && xl.orbit.body === parentId);   // Review Focus 2
check('landing leaves her in orbit above', rec.orbit && rec.orbit.body === G.ship.landed);
check('a jump leaves her waiting, and says so', rec.orbit && rec.follow.why === 'she cannot follow a jump yet' && said(/cannot follow a jump yet/));
check('hold on your wing puts her in orbit and ends the order', !rec.follow && rec.orbit && !Wing.specOf(G.sys, rec));
check('a save on your wing loads with her in her slot', Wing.outOfPlaceKm(G2, spec2) < 1e-6);
/* Review Focus 5: fire guns with her on the nose, a rocket past her, a torpedo blast over her */
check('your guns do not hurt her', spec.hullHp === hp0);
check('your rocket does not fuse on her', spec.hullHp === hp0);
check('your blast does not hurt her', spec.hullHp === hp0);
check('and none of it is a crime', wantedTotal(G) === wanted0);
check('her hull is the record\'s, and goes back to it', rec.hullHp === spec.hullHp);
check('300 frames beside a live pirate: nobody targets her, nothing throws', spec.hullHp === hp0 && !someoneTargets(spec));
```

- [ ] **Step 2: Run it.** `node test/wingplay.test.js`. Expected: FAIL at "she lifts when you
  do" (`Wing.specOf` is not a function).
- [ ] **Step 3: Implement** `wing.js`, then `sim.js`, `combat.js`, `main.js`, in that order,
  running the test after each file.
- [ ] **Step 4: Run** `node test/wingplay.test.js`, then the groups this touches, one at a
  time: `node tools/run-tests.js ships`, `combat`, `story`. Expected: exit 0 each. If "settles
  within 100 m" fails at a small margin, do not loosen it: read `steerNpc`'s one-tick-behind
  note (2026-10-29) first.
- [ ] **Step 5: Commit**: "Wing: a fleet ship lifts from her record and holds formation".

---

### Task 5: The Fleet tab acts, and the Formations frame

**Files:**
- Modify: `src/screens.js` (`drawFleetTab`, `fleetKey`, exports)
- Modify: `test/wingtab.test.js`

**Interfaces:**
- Consumes: `Wing.canFollow`, `follow`, `hold`, `formation`, `setFormation`, `leastFor`,
  `FORMATIONS`, `KEEP_STEP`; `Fleet.report`; `hot(x, y, w, h, fn, label)`.
- Produces: `Screens.fleetAct(action)` with `action` one of `'follow'`, `'hold'`,
  `'formation:<id>'`, `'keep:+'`, `'keep:-'`; called by keys and by clicks alike. It says the
  result (`say`), including a refusal's `why`.

Keys on the tab: Up/Down choose a ship. **Enter** sends Follow me. **Backspace or Delete**
sends Hold. **Left/Right** step the formation. **PageUp/PageDown** move keep-off by
`KEEP_STEP`. Every one is also a `hot()` click on its own text.

What the tab draws, in addition to today's rows:
- Under the selected ship: her report (`Fleet.report`, wrapped to the column), then one
  action line. Not following and may follow: `ENTER  Follow me`. May not: the reason, dim,
  e.g. `cannot follow: nobody aboard can helm her`. Following: `BACKSPACE  Hold`.
- A frame titled `FORMATIONS` to the right of the list when the panel is at least 760 px
  wide, otherwise below it: five rows, `(o)` on the chosen one; then
  `keep off  2.0 km   least 0.2 km` and `←/→ formation   PgUp/PgDn distance`. When `follow`
  raised the keep-off, say `<name>'s least is 1.4 km: keep-off raised for the formation`.
- Nothing may overlap: the existing `test/textoverlap.test.js` covers F5 tabs; add the Fleet
  tab with one following ship to its cases if it is not already walked.

- [ ] **Step 1: Write the failing tests** (append to `test/wingtab.test.js`):

```js
check('Enter on a ship berthed with you sends Follow me', rec.follow && said(/following/i));
check('Enter on a ship that cannot follow says why and changes nothing', !far.follow && said(/cannot cross the stars/));
check('the reason is on the tab before you press anything', H.texts.some(function (s) { return /cannot follow: /.test(s); }));
check('Backspace sends Hold', !rec.follow);
check('Right steps the formation', Wing.formation(G).id === 'abeam-s');
check('Left steps it back, and wraps', Wing.formation(G).id === 'echelon');   // from astern
check('PageUp widens keep-off by a tenth', Math.abs(Wing.formation(G).keepKm - 2.1) < 1e-9);
check('PageDown stops at the least', Wing.formation(G).keepKm === Wing.leastFor(G));
check('the frame is drawn with the chosen formation marked', H.texts.some(function (s) { return s.indexOf('(o) Echelon') >= 0; }));
check('and shows the least', H.texts.some(function (s) { return /least \d+\.\d km/.test(s); }));
check('her report is on the tab', H.texts.some(function (s) { return s.indexOf(rec.name + ' (') >= 0; }));
/* Review Focus 3: two ships live in their slots, then change formation and keep-off */
check('changing formation moves ships already on your wing', /* 120 s */ Wing.outOfPlaceKm(G, specA) < 0.1 && Wing.outOfPlaceKm(G, specB) < 0.1);
check('F, H and R still reach the ship from this tab', G.keys.f === true);   // press F: no follow sent
```

- [ ] **Step 2: Run it.** Expected: FAIL at the first new check.
- [ ] **Step 3: Implement.** Update `drawFleetTab`'s header comment: the tab was read-only
  (2026-12-12); now it sends fleet orders (Astra, 2026-12-23: "The "Fleet" tab on the F5 menu
  should allow you to send an FTL radio message and have the ship come to you"), and typed
  calls and mail still open only from the set in the radio room (her rule of 2026-12-19).
- [ ] **Step 4: Run** `node test/wingtab.test.js`, `node test/fleettab.test.js`,
  `node test/textoverlap.test.js`. Expected: all pass.
- [ ] **Step 5: Commit**: "Fleet tab: Follow me, Hold and the Formations frame".

---

### Task 6: Two measured numbers: falling behind, and holding her at high warp

**Files:**
- Create: `tools/measure-wing.js` (a measuring script, kept, as the repo keeps its others)
- Modify: `src/wing.js`, `src/sim.js`, `test/wingplay.test.js`

**Interfaces:**
- Produces: `Wing.BEHIND_KM`, `Wing.BEHIND_S`; `Wing.fallingBehind(G, spec) -> boolean`
  (out of place by more than `max(BEHIND_KM, 2 * keepKm)` for longer than `BEHIND_S`, tracked
  on `spec.behindSince`); `Sim.FORMATION_SNAP_DT`; in `steerNpc`, a formation step with
  `dtSim > FORMATION_SNAP_DT` places her in her slot at your velocity and attitude.

- [ ] **Step 1: Measure.** `tools/measure-wing.js` boots headless and prints two tables.
  (a) For each of five hulls (Talon, Mule, Longhaul, Leviathan, Capital) following a Talon in
  each formation at 2 km: the largest slot error over a fixed script (60 s steady, 30 s full
  burn, 60 s coast, 90° yaw, 60 s) and the seconds to come back under 100 m.
  (b) For a Talon following a Talon, steady flight, at each warp step in main.js `WARPS`:
  the frame's `dtSim` and the largest slot error over 600 frames.
  Run: `node tools/measure-wing.js`. Expected: two tables, no throw.
- [ ] **Step 2: Choose from the tables, by these rules.**
  `BEHIND_KM`, `BEHIND_S`: the smallest round pair for which a Talon following a Talon is
  never "falling behind" in script (a), and a Capital is within 30 s of the full burn.
  `FORMATION_SNAP_DT`: the largest `dtSim` in table (b) at which the error stays under 1 km
  (half the default keep-off); above it she is held.
  Write both tables into the comments beside the constants, with the date.
- [ ] **Step 3: Write the failing tests** in `test/wingplay.test.js`:

```js
check('a matched hull in steady flight is never falling behind', !everBehind);
check('a Capital under your full burn is, within half a minute', Wing.fallingBehind(G, cap));
check('and the tab says so', Fleet.overview(G, G.sys, G.t).ships[0].doing.indexOf('falling behind') >= 0);
check('at the highest warp she is still in her slot', /* 600 frames at max warp */ Wing.outOfPlaceKm(G, spec) < 1);
check('and back at 1x she is flying again, not pinned', /* burn hard */ Wing.outOfPlaceKm(G, spec) > 0);
```

- [ ] **Step 4: Run it** (FAIL: `Wing.fallingBehind` is not a function), **implement, run it
  again** (pass), then `node tools/run-tests.js ships`. Expected: exit 0.
- [ ] **Step 5: Commit**: "Wing: falling behind, and held in her slot at high warp (measured)".

---

### Task 7: Changelog, every test group, the pull request

**Files:**
- Modify: `CHANGELOG.md` (under **Unreleased**)
- Modify: `docs/superpowers/specs/2026-12-23-fleet-follow-me-design.md` (a "Stage 1 as built"
  note listing any ruling that changed the design)

- [ ] **Step 1: CHANGELOG**, in the file's own voice: what a player can now do (Fleet tab,
  Enter and Backspace, the five formations, keep-off and its least), what she does at a dock,
  a landing and a jump, the jettison fault fixed, and what is not here yet (calling from afar,
  following a jump, fighting).
- [ ] **Step 2: Lint.** `npm run lint`. Expected: clean.
- [ ] **Step 3: Every group, one at a time:** `transfer`, `core`, `render`, `view`, `ships`,
  `combat`, `economy`, `ground`, `story`, `berths` (background, `timeout: 7200000`, never two
  at once, no edits in the worktree while one runs). Expected: exit 0 for each. A red group
  is a finding: systematic-debugging, a failing test first, then the fix.
- [ ] **Step 4: Look at it.** Boot the game in the pre-installed Chromium on the built tree,
  park a second ship, send Follow me, undock, and take screenshots of the Fleet tab and of her
  in each of the five formations from the chase camera. Look at each picture. A follower that
  is not where the formation says, or text that overlaps, is a failure of this task.
- [ ] **Step 5: Commit, push, draft PR** against master with the per-group results and the
  screenshots described. Do not merge: merging needs Astra's ask.
