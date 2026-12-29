# Follow me, stage 2: fights beside you — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A ship on your wing fights the ship that is attacking you with the guns fitted to
her, stands clear when she should not fight and says why, can be hit and lost, and what
becomes of her people is a pod you can save, a tender that lands them, or names on a roll.

**Architecture:** Two new rules modules beside `src/wing.js`. `src/wingfight.js` (global
`WingFight`) owns her weapons, the comparison, whom she engages, her fight state, her fire
loop, what a hit does to her and her loss. `src/shippod.js` (global `ShipPod`) owns the one
pod a lost ship leaves: a saved record on a clock plus a live, hittable spec while you are
near. `src/wing.js` keeps flying her and asks `WingFight` once a frame what her slot is.
`src/combat.js` changes at its seams only: who a shot belongs to, the follower guard, the
kill booking, and the NPC fire loop's choice of target. Nothing new steers a ship: fighting
and standing clear are both done by giving the stage 1 formation law a different slot.

**Tech Stack:** Plain JS IIFE modules on `window`, also run under node. Tests are node files
in `tools/run-tests.js` groups; play tests boot the real game through `test/headless-boot.js`
and build fleet ships with `test/wing-helpers.js`.

**Spec:** `docs/superpowers/specs/2026-12-23-fleet-follow-me-design.md`, section 8 "Fighting
beside you", "Stages" item 2, "My calls" 12 to 14 and 20 to 24, and "Stage 1 as built". This
plan covers stage 2 only: guns. Racks and missiles are stage 3.

**Code map:** line numbers below were read from this worktree (branch `follow-me-stage-2`,
cut from master at `ea27ed7`) on 2026-12-28. Open the file before trusting one: they move.

## Global Constraints

- **Save version stays 6** (`src/save.js:104`). Every new field is additive and has a
  default when absent: `rec.follow.fight`, `rec.shieldHp`, `rec.shots`, person fields
  `signedT` and `signedAt`, and career fields `G.pods`, `G.ashore`, `G.lost`. A career field
  goes in three places in `save.js`: `snapshot` (285), `blank` (825) and `restore` (904);
  `test/newcareer.test.js` fails if one survives New career. Never store a live spec on a
  record: `sys.patrols` is not saved. Two fields are deliberately not saved and are cleared
  in `blank`: `G.hitBy` and `G.lockFiredOn` (Task 3). A loaded game starts with no fight.
- **A new source file is loaded in two places**: `index.html`, and `test/headless-boot.js`,
  which requires each file by name on its own line beside `src/wing.js` (line 126) and does
  not read `index.html`. A module missing there is `undefined` in every test and in
  `tools/measure-wingfight.js`.
- **`Math.random` is a bug in anything this plan adds.** Every new draw is
  `WingFight.roll(sys, label)`: `new RNG(sys.seed).fork(label).next()` (`src/rng.js:78`),
  with a label that names the question and carries a counter, so the answer depends on the
  seed and the label and on nothing drawn before it. Task 5 has a test that greps the two
  new files for `Math.random`. The old roll for an NPC's shot at you (`combat.js:9728`) is
  `Math.random` and stays; a test that needs such a shot to land stubs it for that section
  and restores it.
- **A fight left running in a test kills the test's player.** Hostile specs a section made
  stay in `sys.patrols` and keep firing through every later `seconds(...)`; if you die,
  `Wing.rescuer` boards Kestrel and her record is gone. Each test file's `seconds` and
  `frames` helpers put `G.ship.hullHp` back to `G.ship.hullMax` every frame unless called
  with `{ mortal: true }`, and each section starts with `fresh()`: its own hostile specs
  spliced out of `sys.patrols`, `sys._ships = null`, `G.hitBy = null`,
  `G.lockFiredOn = null`, `G.navTarget = null`.
- **Every threshold is measured.** Four numbers in this plan are decided by a measuring
  step or pinned to a table by a test, and the rule that decides each is written in its
  task: the stand-clear distance (Task 4), the pod's hull points (Task 6), the line-up time
  (Task 7), and the share of attackers that turn on a pod (Task 7, which is a rate and is
  put to the owner as a call). Task 8 adds a fifth measurement that chooses no number: how
  often a ship that breaks off gets clear, which the owner needs to judge Decision 14. Two
  are reused, not new: 1.25 is the target panel's own line and 0.4 is `PIRATE_RUN_HULL`
  (`src/aggression.js:41`). Write each measured table into the comment beside its
  constant, with the date.
- **Refusals and states carry reasons in the player's words.** `rec.follow.fight.why` is a
  lower-case clause a player can act on; every place that shows the state shows the reason.
- **Text never overlaps** (`test/textoverlap.test.js`). That test passes on clipped text, so
  each new line also has a check that its full wording was drawn.
- **Comments explain why and keep their history.** Extend the existing comment blocks at
  the lines this plan changes (the stage 1 note above `damageNpc`, the stale note near
  `combat.js:3330` that says no NPC attacks another); do not tidy them away.
- **Never quote the owner word for word** in code, comments, tests, the changelog or the
  spec. State her decision in plain prose with its date. No model names anywhere.
- **Test ships need their own ids.** `Fleet.record` builds an id from the game clock, the
  hull and the number of fitted items (`fleet.js:60`), so three Talons parked in one
  instant share one id, and `Fleet.byId`, `WingFight.recOf`, a pod's id and a roll's label
  would all name the first of them. Every test file here parks through a local
  `park(hull, name)` that calls `T.park` and then appends `'|' + name` to `rec.id`. (That
  two ships can share an id at all is an older fault, not this plan's to mend; it is noted
  for the owner in Task 9.)
- **Your own weapons still cannot hurt a follower, and cannot hurt her pod.** The four
  friendly-fire guards on `follower` (`combat.js:8342`, `8884`, `9084`, `9517`) stay. Three
  of them are widened to `follower || pod` in Task 6: your guns' pick of what a shot stops
  at (8342), the guided missile's lock (9084) and the rocket's fuse (9517). The turret
  (8884) picks only ships hostile to you, which a pod never is.
- **A follower and a pod never cap time warp and are never an encounter.**
- **No new keys.** Stage 2 adds nothing a player presses.
- Every new test file goes in a group in `tools/run-tests.js` in the task that creates it
  (the wing line of `ships`, line 75). A test file in no group fails every group at start.
  A helper that is not named `.test.js` (`test/wingfight-scenario.js`, Task 5) is exempt.
- Run one group at a time: `node tools/run-tests.js <group>`. A fresh worktree needs
  `gunzip -kf src/ports/*.js.gz` before any play test. Commit by path, with the author
  identity the earlier commits on this branch carry. No commit rewrites history.

## Decisions this plan makes (2026-12-28)

Each is a call the spec left to the builder or that reading the code forced. They go to the
owner in the "Stage 2 as built" section (Task 9).

1. **She fights from her place in the formation.** She fires whenever her target is inside
   a gun's range; she does not leave her slot to close on it. Closing on a target is the
   "attack my target" wing command, which the spec lists as a non-goal.
2. **Her shield comes from her fit**: the capacity of a fitted shield generator
   (`MODULES.shield.cap`), none if she has none. It is set on her live spec when she is
   lifted, so the class table `NPC_SHIELD`, which is keyed by her hull mesh and gives an
   unknown mesh nothing (`combat.js:4696`), is never consulted for her.
3. **Whether she is armed is her fit, not her mesh.** A Samaritan (mesh `tender`) or a
   converted Wren (mesh `shuttle`) with a gun is armed; `UNARMED_CLASSES` is not asked.
4. **The comparison uses the target panel's own figure for the attacker**
   (`Combat.npcArmament(...).dps`), as the spec says, and her own guns less mining lasers.
   The panel understates lawful police (it reads `NPC_GUN`, they fire `POLICE_GUN`). Task 1
   measures both readings; see what it finds there.
5. **An attacker shoots at whichever of you hit it last.** That is the targeting rule: a
   follower draws fire by fighting, and you draw it back by hitting the attacker. It needs
   no new number and no new draw. It is narrower than the spec's sentence "other ships can
   target her as they target any ship": the game has no rule by which a ship hostile to you
   picks any other ship (`choosePrey` weighs you and traders on a route; a ship hostile to
   you fires only at you), so a follower who is unarmed, carrying passengers, holding fire
   or has not yet landed a hit is not shot at. It goes to the owner by name (Task 9).
6. **A mass driver fitted to her, and a naval mass driver fired at her, are resolved as a
   hit roll, not a flown slug.** Slugs are tested only against your ship today
   (`src/massdriver.js`); ship-to-ship slugs are not built here.
7. **She cannot be disabled, surrender, or overheat.** A hit on her runs none of an NPC's
   answers. She has hull, shield, and a break-off line.
8. **Freight contracts she carried** follow the rule already written for your own lost hull
   (`Missions.lostWithHull`, `src/missions.js:1939`): the debt stands and passes to you.
   Only passage contracts ride in the pod.
9. **Passengers have no names** in the game (`rec.passengers` is a count). The pod carries
   crew by name and passengers by number and by contract. The spec says "by name" of both.
10. **No cash bounty exists for a kill.** "A bounty she earns" is the pirate-mark credit
    (`Combat.creditPirateKill`) and the standing a kill earns, both booked to you.
11. **Passengers a tender lands have their passage ended with no fee and no penalty.** The
    spec grants that only when the pod is destroyed (call 23) and is silent on passengers
    landed alive at a port that is not theirs. They did not arrive, so no fee; you did not
    lose them, so no penalty.
12. **"Unless you already have" is read a ship at a time.** She fires on a lawful ship only
    once you have hit that ship. Each cutter she hits is a fresh assault booked to you, and
    each she kills a fresh charge, so she takes your own shot at a ship as her leave for
    that ship and no other. The other reading (once you have fired on any ship of that
    force, she fires on all of them) is the owner's to choose.
13. **A pod at a star with no port that has a hiring hall gets no tender.** The existing
    rescue refuses the same way ("nothing in this system can reach you",
    `combat.js startRescue`). The pod's call says so, its people wait (a pod's air does not
    run down, `outside.js:434`), and only you can bring them in. A tender from another star
    belongs with stage 4, which builds the route across the stars.
14. **Breaking off protects her by distance, not by rule.** An attacker she hit last keeps
    firing at her while she is inside its gun's range; out of range its fire goes back to
    you; and your own hit on it draws its fire at once. Task 8 measures how often she gets
    clear. The other reading (a ship standing clear is never aimed at) leaves little that
    can destroy her: the heaviest NPC shot is `NPC_DRIVER`'s 26 points, so from the 40 %
    line no single shot ends a hull of more than 65.
15. **Passengers come aboard from the pod a whole contract at a time, while you have
    seats** (`Combat.seatsFree`). Those there is no seat for stay in the pod for the tender.
16. **The pod rides the orbit the ship died on**, closed form, by the rule a fleet order
    already uses for "where you are" (`Fleet.meetHere`, `fleet.js:816`).

## Not in this stage

- Missiles and racks, hers or anyone's at her (spec section 9): stage 3. A police missile
  still aims only at you.
- Racks in the comparison (call 20, first half): stage 3.
- Her closing on a target, or any wing command beyond Follow and Hold.
- Her fighting when you are not there.
- Names for passengers.
- Ship-to-ship slugs.

## Review Focus

Six risks no existing test covers. Each has a test in the task that owns it.

1. **A dead follower lifted again.** `killNpc` nulls `spec.live`; `Wing.sync` (`wing.js:563`)
   drops a spec with no `live` and then lifts any record whose `follow.live` is still set
   (`:589`). A save made in the frame between her death and the next sync must not bring her
   back either, and `Wing.rescuer` (`:698`) must not hand your pod to a ship that is gone.
   Test in Task 8.
2. **Booked twice, or not at all.** A kill she makes with a thermal gun goes through the
   heat path (`combat.js:4881`, `4897`), which today marks the victim dead with no kill
   booked. A ship you and she both hit must cost one assault, and one kill charge or one
   pirate credit. Test in Task 5.
3. **A pod in `sys.patrols` among modules that expect a ship.** `Aggression.update`,
   `ShipAI.tick`, `Sim.updateEncounters` and the contacts list all walk the patrols. A pod
   must not be steered, woken, slept, made an encounter, chosen as prey, or throw; and it
   must survive your jumping away and back. Test in Task 6.
4. **A save from this build opened without these modules, and an older save opened by this
   build.** With `WingFight` and `ShipPod` undefined the fleet still lists and the game
   still runs, with a follower flying and lifted again while they are gone (that is where
   the guarded lines are: `specFor`, `Wing.sync`, the follower branch of `npcArmament`); a
   save with no `pods`, `ashore`, `lost`, `shieldHp` or `fight` loads with defaults. Test
   in Task 6.
5. **The reason clipped away at the narrowest desk.** "standing clear: out-gunned by" plus
   a long ship name is past 40 characters, and both forms of the Fleet tab clip that line
   today. The reason and the roll of the lost must be readable in full and overlap nothing
   at 760x640. Tests in Task 4 and Task 7.
6. **A fight state that outlives the fight.** `rec.follow.fight` is saved on the record and
   written only while she is flying. Docking, landing, cruise (which returns from the frame
   before `Wing.sync`, `main.js:10809`), a jump, Hold and a stow each end the fight without
   a frame of `step`; and `G.hitBy` holds an id that another star's patrols reuse
   (`'n' + id++`, `generate.js:4857`). The tab must never say "fighting" of a ship that is
   not. Tests in Task 3 and Task 4.

---

### Task 1: Her weapons are her fit, and the comparison

Rules only. Nothing in the sky changes.

**Files:**
- Create: `src/wingfight.js`
- Modify: `index.html` (one script line directly after `src/wing.js`, line 159, with a
  one-line comment saying why it follows it)
- Modify: `test/headless-boot.js` (`require(ROOT + '/src/wingfight.js');` on its own line
  directly after the `src/wing.js` line, 126, with the same kind of comment that line has)
- Modify: `src/combat.js` (`playerDps` neighbourhood, 4662; exports)
- Modify: `src/main.js` (target panel, 25917 to 25922)
- Create: `tools/measure-wingfight.js`
- Create: `test/wingfight.test.js`
- Modify: `tools/run-tests.js` (`ships` group, the wing line)

**Interfaces:**
- Consumes: `Combat.fittedList(ship)` (2257; a fleet record is ship-shaped enough: it needs
  `hullId`, `fit`, `conv`), `Combat.npcArmament(spec, sys, ship)` (4671),
  `Combat.EQUIPMENT`, the gun tables `NPC_GUN`, `POLICE_GUN`, `SYNDICATE_GUN`, `NPC_DRIVER`,
  `TRADER_GUN`.
- Produces, on `Combat`:
  - `ARMS_OUTGUN = 1.25`, `ARMS_EDGE = 0.8`: the two lines the target panel already draws.
  - `armsBand(vs) -> 'out-guns' | 'even' | 'edge' | null` (`null` for `undefined`).
  - `weaponDps(ship) -> number`: `playerDps` with `item.mining` left out. `playerDps` itself
    is not changed (your own panel is not this stage's to change); say so in the comment.
- Produces, on `WingFight`:
  - `weapons(rec) -> [{ key, item }]`: `fittedList(rec)` where `item.kind === 'gun'`,
    `!item.mining`, `item.dmg > 0`, `item.cooldown > 0`.
  - `matchUp(attacker, rec) -> { theirs, hers, ratio, band }`. `theirs` is
    `Combat.npcArmament(attacker, null).dps`, or 0 when it reports `armed: false` (`sys` is
    `null` on purpose: passing it settles the attacker's rack). `hers` is
    `Combat.weaponDps(rec)`. `ratio` is `theirs / hers`, `Infinity` when `hers` is 0 and
    `theirs` is not, 0 when both are 0. `band` is `Combat.armsBand(ratio)`. Gunnery is not
    in it, because it is not in the panel's. It reaches `Combat` through `global.Combat`
    at call time, never a reference bound at load (Task 4's test swaps `npcArmament`).
  - `outGunned(attacker, rec) -> boolean`: `matchUp(...).ratio > Combat.ARMS_OUTGUN`.

- [ ] **Step 1: Measure.** `node tools/measure-wingfight.js arms` boots headless and prints
  one table: every gun in `Combat.EQUIPMENT` (id, damage a second, `mining`) down the side,
  and across the top each attacker row twice, once with the panel's figure and once with
  the gun `updateNpcFire` really fires (pirate, lawful police, navy, Syndicate enforcer,
  armed trader). Each cell is the ratio and its band. Expected: a table and no throw.
  **What it decides:** nothing is chosen from it; 1.25 is the panel's. It answers Decision
  4. Read off the lowest damage a second of any gun that is not a mining laser and the
  highest attacker figure under each reading. If the band of every cell is the same under
  both readings, Decision 4 costs nothing and stands. If any cell differs, stop and put the
  two readings to the owner before Task 4. Whatever the table shows about how often an
  armed follower can be out-gunned at all goes in the comment beside `ARMS_OUTGUN` and in
  the as-built section, in plain figures.
- [ ] **Step 2: Write the failing tests** in `test/wingfight.test.js` (boot through
  `test/wing-helpers.js`; `check(name, cond, detail)` as `test/wingplay.test.js` defines it):

```js
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
H.start(); G.tutorial = null;
var Combat = global.Combat, WF = global.WingFight;
function park(hull, name) { var r = T.park(hull, name); r.id += '|' + name; return r; }   // see Global Constraints
var kes = park('talon', 'Kestrel');     kes.fit = { hardpoint0: 'phpulse' };
var dig = park('talon', 'Digger');      dig.fit = { hardpoint0: 'mininglaser', hardpoint1: 'miningcannon' };
var bare = park('talon', 'Bare');
check('(the test ships have ids of their own)', kes.id !== dig.id && dig.id !== bare.id);
var pirate = { id: 'p1', kind: 'pirate', faction: 'outlaw', cls: 'pirate', name: 'Scrag' };
var navy   = { id: 'n1', kind: 'navy', faction: 'mirven', cls: 'navy', name: 'Navy cutter' };
var tender = { id: 't1', kind: 'tender', cls: 'tender', name: 'Samaritan' };

check('her weapons are the guns in her fit', WF.weapons(kes).length === 1 && WF.weapons(kes)[0].item.id === 'phpulse');
check('a mining laser is not a weapon', WF.weapons(dig).length === 0);
check('and adds nothing to her side of the comparison', Combat.weaponDps(dig) === 0);
check('your own panel still counts what it counted', Combat.playerDps(dig) > 0);
check('an empty fit is no weapons', WF.weapons(bare).length === 0);
var m = WF.matchUp(pirate, kes);
check('the ratio is theirs over hers, the panel\'s figure', Math.abs(m.ratio - Combat.npcArmament(pirate, null, kes).vsYou) < 1e-9, m.ratio);
check('a pirate against a pulse laser: she has the edge', m.band === 'edge' && !WF.outGunned(pirate, kes));
check('unarmed against anything armed is out-gunned', WF.matchUp(pirate, bare).ratio === Infinity && WF.outGunned(pirate, bare));
check('mining lasers only: out-gunned, whatever your panel says', WF.outGunned(pirate, dig));
check('an unarmed attacker out-guns nobody', WF.matchUp(tender, bare).ratio === 0 && !WF.outGunned(tender, bare));
check('1.25 exactly is even, and she fights', Combat.armsBand(1.25) === 'even');
check('just over is out-gunned', Combat.armsBand(1.2501) === 'out-guns');
check('under 0.8 is the edge', Combat.armsBand(0.79) === 'edge' && Combat.armsBand(0.8) === 'even');
check('nothing to compare is no band', Combat.armsBand(undefined) === null);
check('asking did not settle the attacker\'s rack', pirate.rack === undefined);
/* The panel and the rule read one pair of numbers. */
var src = require('fs').readFileSync(require('path').join(__dirname, '../src/main.js'), 'utf8');
check('the target panel no longer carries its own 1.25', !/vs > 1\.25/.test(src) && /armsBand\(/.test(src));
```

- [ ] **Step 3: Run it.** `node test/wingfight.test.js`. Expected: FAIL, `WingFight` is
  undefined.
- [ ] **Step 4: Implement.** `combat.js` constants and two functions beside `playerDps`,
  exported. `main.js`: the ink and the tag at 25920 and 25922 read `Combat.armsBand(vs)`;
  the words on the panel do not change. `wingfight.js` header comment: what the module is,
  the owner's request stated in plain prose with its date (2026-12-23: a follower joins your fight when her
  weapons match or exceed the attacker's, measured against that attacker),
  and that stage 2 is guns only.
- [ ] **Step 5: Run** `node test/wingfight.test.js`, then `node test/analysers.test.js`
  (it pins the panel's words). Expected: both pass, 0 failed.
- [ ] **Step 6: Commit** the eight files: "Wing: her weapons are her fit, and one
  comparison for the panel and the rule".

---

### Task 2: The live ship carries her shield, and knows she is armed

The misrouting the map found: her `cls` is her hull mesh (`wing.js:349`), and three class
tables are keyed by it.

**Files:**
- Modify: `src/wing.js` (`specFor` 338, `sync` 565, `stow` 486, header comment at 313)
- Modify: `src/wingfight.js` (`recOf`)
- Modify: `src/combat.js` (`isArmedNpc` 3286, `npcArmament` 4671)
- Modify: `test/wingfight.test.js`, `test/wingplay.test.js` (one check)

**Interfaces:**
- Consumes: `WingFight.weapons` (Task 1), `Combat.MODULES.shield`, `Fleet.byId`.
- Produces:
  - `Wing.shieldCap(rec) -> number`: the `cap` of a fitted item with `kind === 'shield'`,
    else 0.
  - `specFor` adds `shieldMax: Wing.shieldCap(rec)`, `shieldHp` (the record's `shieldHp`
    when it is a number, clamped to the cap, else the cap), and
    `armed: !!global.WingFight && global.WingFight.weapons(rec).length > 0`. Both shield
    fields are always numbers, so `Combat.npcShield`'s lazy fill
    (`spec.shieldMax === undefined`) never runs for her. `WingFight` is reached through
    `global` and tested for at each use in `wing.js` and `combat.js` (Review Focus 4):
    without the module she is unarmed and reads as she did before this stage.
  - `rec.shieldHp` (additive; absent means full): written wherever `rec.hullHp` is written
    back (`sync` 565, `stow` 488). Her shield refills by the loop every NPC's does
    (`Combat.update`, on `shieldIdleAt`); nothing new is needed for that. Nothing refills
    it while she is parked: a ship stowed with her shield down lifts with it down, however
    long she sat. That is left as it is and goes to the owner (Task 9).
  - `Combat.isArmedNpc(spec)`: `if (spec.follower) return !!spec.armed;` first.
  - `Combat.npcArmament(spec, sys, ship)` for a follower, when `global.WingFight` is
    there, reports her fit: `armed`, `dps: Combat.weaponDps(rec)`, `gun` (the item's name,
    or `N guns`), `range` (her longest), `rack: null`, `vsYou`, `text`. The record is
    `WingFight.recOf(G, spec) -> rec | null` (`Fleet.byId(G, spec.fleetId)`), reached with
    `global.Game` as `crew.js` reaches it. Without the module, or with no record, the
    branch is skipped and she falls through to the rows below it.

- [ ] **Step 1: Write the failing tests** (append; these lift her with `Wing.specFor`
  directly, no flying needed):

```js
var st = { pos: G.ship.pos, vel: G.ship.vel };
var sam = park('samaritan', 'Mercy');   sam.fit = { hardpoint0: 'phpulse', internal0: 'shield' };
var wren = park('wren', 'Sparrow');
var sSam = Wing.specFor(G, sam, G.sys, st), sWren = Wing.specFor(G, wren, G.sys, st), sKes = Wing.specFor(G, kes, G.sys, st);
check('a Samaritan with a gun is armed, whatever her mesh', sSam.cls === 'tender' && Combat.isArmedNpc(sSam));
check('a Wren with none is not', !Combat.isArmedNpc(sWren));
check('a Talon with a pulse laser is', Combat.isArmedNpc(sKes));
check('her shield is the generator she has fitted', sSam.shieldMax === Combat.MODULES.shield.cap && sSam.shieldHp === sSam.shieldMax);
check('no generator, no shield', sKes.shieldMax === 0 && sKes.shieldHp === 0);
var bad = Object.keys(Combat.HULLS).filter(function (h) {
  var r = park(h, 'x-' + h), a = Wing.specFor(G, r, G.sys, st);
  r.fit = { internal0: 'shield' };
  var b = Wing.specFor(G, r, G.sys, st);
  global.Fleet.remove(G, r.id);
  return a.shieldMax !== 0 || (Combat.fittedList(r).length && b.shieldMax !== Combat.MODULES.shield.cap);
});
check('every hull: shield from the fit, never from the mesh', !bad.length, bad.join(' '));
check('asking the class table changes nothing', Combat.npcShield(sKes) === 0 && sKes.shieldMax === 0);
sam.shieldHp = 12;
check('a shield half down comes back half down', Wing.specFor(G, sam, G.sys, st).shieldHp === 12);
delete sam.shieldHp;
check('a record from before this field has it full', Wing.specFor(G, sam, G.sys, st).shieldHp === Combat.MODULES.shield.cap);
var arms = Combat.npcArmament(sKes, null, G.ship);
check('scanned, she shows her own guns, not a trader\'s', arms.armed && Math.abs(arms.dps - Combat.weaponDps(kes)) < 1e-9, arms.text);
check('and an unarmed one reads unarmed', Combat.npcArmament(sWren, null, G.ship).armed === false);
```

  And in `test/wingplay.test.js`, beside the existing check at :148 that her hull is written
  back each frame: `check('and her shield', rec.shieldHp === spec(rec).shieldHp);`.
- [ ] **Step 2: Run it.** Expected: FAIL at "a Samaritan with a gun is armed".
- [ ] **Step 3: Implement.** Replace the last sentence of the comment block above `specOf`
  ("her shield, guns and what her gunner can do come with the fighting (stage 2)") with
  what is now true and the date, and why the shield is the fit's (Decision 2).
- [ ] **Step 4: Run** `node test/wingfight.test.js`, `node test/wingplay.test.js`,
  `node test/wing.test.js`. Expected: all pass.
- [ ] **Step 5: Commit**: "Wing: her live ship has her fitted shield and knows whether she
  is armed".

---

### Task 3: Whom she engages: the ship that last hit you, else the hostile ship you have locked

**Files:**
- Modify: `src/combat.js` (`damagePlayer` 5877 and its callers at 9733 and 9639;
  `damageNpc` 5142, the player's path only)
- Modify: `src/massdriver.js` (the call at 188)
- Modify: `src/main.js` (the jump path, beside the `Wing.onJump` call at 1468)
- Modify: `src/wingfight.js`, `src/save.js` (`blank` only)
- Modify: `test/wingfight.test.js`

**Interfaces:**
- Consumes: `Combat.shootsAtYou(sp)` (9657), `Aggression.lawful(sp)` (`aggression.js:110`),
  `G.navTarget = { kind: 'ship', id }`, `G.here.id`.
- Produces:
  - `Combat.damagePlayer(G, dmg, hooks, delivery, from, by)`: `by` is optional and is the
    attacker's spec or its id. When given, `G.hitBy = { id, star: G.here && G.here.id, t: G.t }`.
    Passed by the NPC gun (9733, `sp`), the slug (`massdriver.js:188`, `sl.by`) and the NPC
    missile (9639, `ms.from`, already an id). The defence platform (`milsats.js:312`) and a
    blast (6058) have no ship and pass nothing. `G.hitBy` is not saved: a loaded game starts
    with no fight. It is cleared in `Save.blank`.
  - In `damageNpc`'s own-shot path (no `by`), three lines: `spec.firedOnByYou = t`;
    `spec.lastHitBy = null` (the last to hit her was you; the one reader outside combat,
    `main.js:20308`, tests it for truth); and, when `G.navTarget` is this ship,
    `G.lockFiredOn = { id: spec.id, star: G.here && G.here.id, t: t }`. Not saved; cleared
    in `blank`. The name is not `firedOn`: `spec.firedOn` already exists and means you shot
    a ship that had struck (`combat.js:5159`, read by `boarding.js:106`). Your fire is
    recorded when it hits, because a hit is the only place the game knows which ship a
    shot of yours was at (`fireOne` takes the nearest ship in the nose cone, not the lock).
  - `main.js`, in the jump path beside the `Wing.onJump` call: `G.hitBy = null;
    G.lockFiredOn = null;`. A patrol's id is `'n' + id++` within its own system
    (`generate.js:4857`, `:5226`), so an id carried over a jump can name a different ship,
    and a follower waiting at the far star would take up a fight with a ship that never
    touched you. `star` on both marks is the second lock on the same door: `engages`
    ignores a mark made at another star.
  - `WingFight.engages(G, sys, t) -> spec | null`.
    1. The live patrol whose id is `G.hitBy.id`, when `G.hitBy.star` is this star, if it is
       still attacking: `Combat.shootsAtYou(sp) || sp.hostileToPlayer`, or its `target` or
       `defendTarget` is a follower of yours. The last clause is for a trader that hit you
       and then turned on her when she hit it (`Aggression.onNpcHit` sets both,
       `aggression.js:1040` and `:1047`, after which `shootsAtYou` is false): without it
       she would "rejoin" while it went on firing at her.
    2. Failing that, the live patrol `G.navTarget` names, if it is attacking you
       (`Combat.shootsAtYou(sp)`; no shot from you or hit from it is needed), or if you
       have fired on it and it is hostile (`G.lockFiredOn` names it at this star, and
       `Combat.shootsAtYou(sp) || sp.hostileToPlayer`).
    Never a follower, never a pod, never a ship with no `live`, never one that is `dead`,
    `disabled` or `surrendered`. With neither, `null`: she never starts a fight. A lock on
    a ship that is not attacking you and that you have not fired on is not a fight; nor is
    a ship that is hostile, unlocked and has not hit you.
  - `WingFight.mayFire(G, attacker) -> { ok: true } | { ok: false, why }`. Refuses a lawful
    ship (`Aggression.lawful`) you have not fired on (`!attacker.firedOnByYou`):
    `why: '<the name> is the law, and you have not fired on it'`. It is asked a ship at a
    time (Decision 12): firing on one cutter is not leave to fire on the next. `lawful` is
    true of a naval hunter, so she holds fire on one until you fire. Say both in the comment.

- [ ] **Step 1: Write the failing tests** (append; build live specs the way
  `test/wingplay.test.js` builds its pirate at :279, pushed into `G.sys.patrols`):

```js
var made = [];
function ship(id, kind, faction, name) { /* a live spec 10 km off, as wingplay :279; pushed to `made` */ }
function fresh() { /* splice every spec in `made` out of G.sys.patrols; G.sys._ships = null;
                      G.hitBy = G.lockFiredOn = G.navTarget = null; G.ship.hullHp = G.ship.hullMax */ }
var HOOKS = { say: function () {}, sound: function () {} };
var pir = ship('e-pir', 'pirate', 'outlaw', 'Scrag'), cop = ship('e-cop', 'police', G.sys.faction || 'mirven', 'Mirven cutter');
check('nobody has hit you: she engages nobody', WF.engages(G, G.sys, G.t) === null);
pir.hostileToPlayer = true; pir.mode = 'attack';
check('hostile, unlocked and has not hit you: not yet her fight', WF.engages(G, G.sys, G.t) === null);
G.navTarget = { kind: 'ship', id: pir.id };
check('locked and attacking you, no hit either way: that ship', WF.engages(G, G.sys, G.t) === pir);
G.navTarget = null;
Combat.damagePlayer(G, 1, HOOKS, Combat.NPC_GUN, pir.live.pos, pir);
check('the ship that last hit you', WF.engages(G, G.sys, G.t) === pir);
check('recorded with the star it happened at', G.hitBy.id === pir.id && G.hitBy.star === G.here.id);
Combat.damagePlayer(G, 1, HOOKS, null, pir.live.pos);
check('a hit with no ship behind it (a blast, a platform) changes nothing', WF.engages(G, G.sys, G.t) === pir);
pir.dead = true;
check('dead, it is nobody', WF.engages(G, G.sys, G.t) === null);
pir.dead = false; pir.hostileToPlayer = false; pir.mode = 'shadow';
check('no longer hostile, it is nobody', WF.engages(G, G.sys, G.t) === null);
/* Review Focus 6: ids are reused from star to star. */
pir.hostileToPlayer = true; pir.mode = 'attack'; G.hitBy = { id: pir.id, star: 'another-star', t: G.t };
check('a hit recorded at another star names nobody here', WF.engages(G, G.sys, G.t) === null);
var ms = require('fs').readFileSync(require('path').join(__dirname, '../src/main.js'), 'utf8');
check('a jump forgets who hit you and whom you fired on',
      /Wing\.onJump[\s\S]{0,600}G\.hitBy = null;\s*G\.lockFiredOn = null;/.test(ms));
pir.hostileToPlayer = false; pir.mode = 'shadow';
/* Failing that: the hostile ship you have locked. */
G.hitBy = null; G.navTarget = { kind: 'ship', id: cop.id };
check('a lock alone on a ship that is not attacking is not a fight', WF.engages(G, G.sys, G.t) === null);
Combat.damageNpc(G.sys, G, cop, 1, G.t, HOOKS);
check('locked, fired on and now hostile: that ship',
      WF.engages(G, G.sys, G.t) === cop && cop.firedOnByYou === G.t && G.lockFiredOn.id === cop.id);
G.navTarget = null;
check('lock dropped: not that ship', WF.engages(G, G.sys, G.t) === null);
/* A trader that hit you and then turned on her. sKes is her live spec from Task 2. */
var trd = ship('e-trd', 'trader', 'mirven', 'Dray'); trd.defending = true;
Combat.damagePlayer(G, 1, HOOKS, Combat.TRADER_GUN, trd.live.pos, trd);
check('a trader firing as she runs from you is her fight', WF.engages(G, G.sys, G.t) === trd);
trd.defending = false; trd.target = sKes; trd.defendTarget = sKes;
check('one that has turned on your follower still is', !Combat.shootsAtYou(trd) && WF.engages(G, G.sys, G.t) === trd);
trd.target = null; trd.defendTarget = null;
check('one that has given it up is not', WF.engages(G, G.sys, G.t) === null);
/* The law. */
var cop2 = ship('e-cop2', 'police', cop.faction, 'Second cutter');
check('she will not fire on the law first, and says why',
      WF.mayFire(G, cop2).ok === false && /is the law, and you have not fired on it/.test(WF.mayFire(G, cop2).why));
check('she will once you have', WF.mayFire(G, cop).ok === true);
check('one cutter at a time: your shot at the first is no leave for the second', WF.mayFire(G, cop2).ok === false);
check('a pirate needs no asking', WF.mayFire(G, pir).ok === true);
var syn = ship('e-syn', 'police', 'outlaw', 'Enforcer');
check('a Syndicate enforcer is not the law', WF.mayFire(G, syn).ok === true);
/* The three callers pass the shooter. */
var cs = require('fs').readFileSync(require('path').join(__dirname, '../src/combat.js'), 'utf8');
check('the NPC gun names itself', /damagePlayer\(G, gun\.dmg, hooks, gun, V\.clone\(sp\.live\.pos\), sp\)/.test(cs));
check('the NPC missile names its launcher', /damagePlayer\(G, ms\.dmg, hooks, null, V\.clone\(ms\.pos\), ms\.from\)/.test(cs));
fresh();
```

  And one play check, in `test/wingfight.test.js`, after flying out with a hostile pirate
  held 6 km off and at your velocity. An NPC's shot at you is rolled with `Math.random`
  (`combat.js:9728`) and at its floor misses eight times in nine, so the roll is pinned for
  this check and put back:

```js
var rnd = Math.random; Math.random = function () { return 0; };
try { seconds(5); } finally { Math.random = rnd; }
check('a real hit names the real ship', G.hitBy && G.hitBy.id === pir.id);
fresh();
```

- [ ] **Step 2: Run it.** Expected: FAIL, `WF.engages` is not a function.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node test/wingfight.test.js`, `node test/newcareer.test.js`, then
  `node tools/run-tests.js combat`. Expected: exit 0.
- [ ] **Step 5: Commit**: "Combat: who last hit you is recorded; Wing: whom she engages".

---

### Task 4: Fighting, standing clear, and the reason on the tab

She does not fire yet (Task 5) and cannot be hit yet (Task 8). This task gives her the
state, the place she stands, and the words.

**Files:**
- Modify: `src/wingfight.js`, `src/wing.js` (`sync` 539, `words` 287, `stow` 486, `carry`
  621), `src/fleetdesk.js` (the cache key at 216), `src/screens.js` (`drawFleetTab` 4027,
  `drawFleetBody` 4183), `tools/measure-wingfight.js`
- Modify: `src/aggression.js` (export `PIRATE_RUN_HULL` on the `Aggression` object)
- Modify: `test/wingfight.test.js`, `test/wingtab.test.js`, `test/textoverlap.test.js`,
  `test/wing.test.js` (only if a pinned string changes; none should)

**Interfaces:**
- Consumes: Tasks 1 to 3; `Wing.slotOff`, `Wing.fallingBehind`; `Combat.theName(sp)`;
  `rec.passengers`; the formation law in `Sim.steerNpc`, unchanged.
- Produces:
  - `rec.follow.fight = { id, state, why, vs, broke }` or absent. `id` is the attacker's
    spec id: a fight is one attacker, and a different id is a new fight. `state` is
    `'fighting'`, `'clear'` or `'holding'`. `why` and `vs` are plain strings (`vs` is
    `Combat.theName(attacker)`). Stored on the record so that `Wing.words` works with
    `sys === null`, which is how `Fleet.report` (`fleet.js:1649`) and the radio's ship rows
    (`radio.js:1380`) call it. Saved with the record.
  - **Where it is cleared** (Review Focus 6). It is true only of a ship flying beside you
    this frame, so everything that ends that deletes it:
    - `step`, on the first frame there is no fight, which is every frame after a load
      (`G.hitBy` is not saved);
    - `step`, while you are docked or landed (`ship.docked || ship.landed`): NPC fire stops
      then (`combat.js:9668`), and a ship held out at the stand-clear slot would never
      come inside the berthing reach (`wing.js:575` to `:578`);
    - `Wing.stow`, which every berth, orbit, jump (`onJump`) and loss of your own ship goes
      through; Hold deletes the whole of `rec.follow`;
    - `Wing.carry`, each cruise frame: the cruise branch returns before `Wing.sync`
      (`main.js:10809`), so nothing else would, and the tab would read "fighting" for the
      length of a crossing. Out of cruise, `step` takes the fight up again if there is one.
  - `WingFight.BREAK_HULL = Aggression.PIRATE_RUN_HULL` (0.4; the figure pirates use,
    read, not copied).
  - `WingFight.assess(G, sys, rec, spec, t) -> { id, state, why, vs } | null` (`id` is the
    attacker's), in this order:

| When | state | why |
|---|---|---|
| `engages(...)` is null | (null) | |
| `rec.passengers > 0` | `clear` | `N passengers aboard` (`1 passenger aboard`) |
| `spec.hullHp < BREAK_HULL * spec.hullMax`, or `fight.broke` is set and `fight.id` is this attacker | `clear` | `hull at N %` |
| `weapons(rec)` is empty | `clear` | `she carries no weapon` |
| `outGunned(attacker, rec)` | `clear` | `out-gunned by <vs>` |
| `mayFire(G, attacker)` refuses | `holding` | its `why` |
| otherwise | `fighting` | (none) |

    `assess` reads and changes nothing but its arguments. Breaking off is sticky for the
    fight: `step` sets `fight.broke = true` on the frame the hull row is taken and carries
    it while `fight.id` is the same attacker, so nothing that mends her mid-fight sends her
    back in against the ship that drove her off. A new attacker is a new fight and is
    judged on her hull as it then is.
  - `WingFight.STAND_CLEAR_KM` (measured, Step 1).
  - `WingFight.clearOff(G, spec, attacker) -> [r, u, f]`: the point `STAND_CLEAR_KM` from
    the attacker on the line from the attacker through her, expressed as an offset in your
    ship's frame (right, up, forward), which is what `spec.slot.off` is.
  - `WingFight.step(G, sys, rec, spec, t) -> { off: [r,u,f] | null, line: string | null }`.
    Called by `Wing.sync`, guarded by `global.WingFight`, for each live follower,
    immediately after the reset at `:569` (which stays: she keeps `mode: 'formation'` and
    no `target`). Docked or landed it deletes `rec.follow.fight` and returns
    `{ off: null, line: null }`. Otherwise it runs `assess`, writes or deletes
    `rec.follow.fight`, and returns `off` (the stand-clear slot when `clear`, else `null`
    for her formation slot) and one `line` when the state or the attacker has changed:
    `<name>: fighting <vs>`, `<name> stands clear: <why>`, `<name> holds fire: <why>`,
    `<name> rejoins`. `Wing.sync` sets `spec.slot.off` from `off` when it is not null and
    pushes `line`; while she is `clear` it also deletes `spec.behindSince`, so a ship out
    of her formation slot on purpose is never "falling behind".
  - `Wing.words`: in the live branch (`:291`), before the falling-behind test:

| `fight.state` | doing | say |
|---|---|---|
| `fighting` | `fighting <vs>` | `fighting <vs>` |
| `clear` | `standing clear: <why>` | `standing clear: <why>` |
| `holding` | `holding fire: <why>` | `holding fire: <why>` |

    `where` stays `on your wing`.
  - Drawing: where either form of the tab draws `r.doing`, a line longer than its column is
    wrapped onto a second line instead of clipped (`wrapText`, `screens.js:8187`); in
    `drawFleetBody` that row's height grows by one line. `FleetDesk`'s cache key gains
    `rec.follow.fight ? rec.follow.fight.state + rec.follow.fight.why : ''`.

- [ ] **Step 1: Measure the stand-clear distance.** `node tools/measure-wingfight.js clear`
  prints (a) the reach of every gun an NPC fires, from the tables (`NPC_GUN`, `POLICE_GUN`,
  `SYNDICATE_GUN`, `NPC_DRIVER`, `TRADER_GUN`: each `range`), and on a line of its own,
  marked as not counted, `POLICE_MISSILE.range`; (b) for five hulls
  (Talon, Mule, Longhaul, Leviathan, Capital) following a Talon over 40 seeds of attacker
  position, the seconds to open from a 2 km slot to each of 20, 25, 30, 40 and 60 km and
  the seconds to rejoin, and the largest distance from you while clear.
  **What decides it:** `STAND_CLEAR_KM` is the smallest multiple of 5 km greater than the
  longest gun reach in (a). It is outside every gun that can be fired at her, and no
  smaller multiple is. The police missile is left out on purpose and the comment says so:
  in this stage it aims only at you ("Not in this stage"), so sizing by its 30 km would
  hold her further off for a weapon that cannot be fired at her. Stage 3, which lets a
  missile be fired at her, measures this distance again with missile reach in it. Table
  (b) is not a chooser; it is what that distance costs, and goes in the comment and the
  as-built note. If (b) shows a hull that cannot rejoin from that distance at all, stop
  and report it.
- [ ] **Step 2: Write the failing tests.** Rules, in `test/wingfight.test.js` (the follower
  flying, as `test/wingplay.test.js` gets one flying, in deep space; Task 3 ended with
  `fresh()`, so its ships are made again):

```js
var pir = ship('f-pir', 'pirate', 'outlaw', 'Scrag'); pir.hostileToPlayer = true; pir.mode = 'attack';
var cop2 = ship('f-cop2', 'police', G.sys.faction || 'mirven', 'Second cutter');
G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
check('armed and even or better: fighting', WF.assess(G, G.sys, kes, sp, G.t).state === 'fighting');
kes.passengers = 4;
var a = WF.assess(G, G.sys, kes, sp, G.t);
check('passengers aboard: she stands clear of every fight', a.state === 'clear' && a.why === '4 passengers aboard');
kes.passengers = 0;
var b = WF.assess(G, G.sys, bareLive.rec, bareLive.spec, G.t);
check('no weapon: standing clear, and says so', b.state === 'clear' && b.why === 'she carries no weapon');
var d = WF.assess(G, G.sys, digLive.rec, digLive.spec, G.t);
check('mining lasers are no weapon here either', d.state === 'clear' && d.why === 'she carries no weapon');
/* Out-gunned: an attacker figure above 1.25 of hers. Task 1's table says which pairing, if
 * any, the stock tables give; this builds one that does not depend on them. */
var big = ship('e-big', 'pirate', 'outlaw', 'Navy cutter Indomitable of Orysh');
var arm0 = Combat.npcArmament;
Combat.npcArmament = function (s, y, z) { var r = arm0(s, y, z); if (s === big) r.dps = Combat.weaponDps(kes) * 1.3; return r; };
G.hitBy = { id: big.id, star: G.here.id, t: G.t }; big.hostileToPlayer = true;
var o = WF.assess(G, G.sys, kes, sp, G.t);
check('out-gunned: standing clear, naming who', o.state === 'clear' && o.why === 'out-gunned by the Navy cutter Indomitable of Orysh');
Combat.npcArmament = arm0;
G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
sp.hullHp = sp.hullMax * 0.39;
var h = WF.assess(G, G.sys, kes, sp, G.t);
check('under 40 % hull she breaks off', h.state === 'clear' && /^hull at 39 %$/.test(h.why));
check('asking changed nothing on the record', !(kes.follow.fight && kes.follow.fight.broke));
check('the line is the pirates\' own figure', WF.BREAK_HULL === global.Aggression.PIRATE_RUN_HULL);
frames(1);                                         // step sees the low hull and marks the fight
check('the frame that sees it marks the fight', kes.follow.fight.state === 'clear' && kes.follow.fight.broke === true && kes.follow.fight.id === pir.id);
sp.hullHp = sp.hullMax; kes.hullHp = sp.hullMax; frames(2);
check('and does not go back in while that fight lasts', kes.follow.fight.state === 'clear' && /^hull at /.test(kes.follow.fight.why));
G.hitBy = { id: cop2.id, star: G.here.id, t: G.t }; cop2.hostileToPlayer = true; frames(1);
check('another attacker is another fight, judged on her hull as it now is', kes.follow.fight.id === cop2.id && !kes.follow.fight.broke);
check('the law you have not fired on: holding fire', kes.follow.fight.state === 'holding' && WF.assess(G, G.sys, kes, sp, G.t).state === 'holding');
var guns = [Combat.NPC_GUN, Combat.POLICE_GUN, Combat.SYNDICATE_GUN, Combat.NPC_DRIVER, Combat.TRADER_GUN];
var far = Math.max.apply(null, guns.map(function (g) { return g.range; }));
check('the distance is the first multiple of 5 km outside every NPC gun',
      WF.STAND_CLEAR_KM > far && WF.STAND_CLEAR_KM - 5 <= far && WF.STAND_CLEAR_KM % 5 === 0, WF.STAND_CLEAR_KM);
fresh();
```

  Flying, in the same file. The out-gunned attacker is made again and held 15 km off at
  your velocity each frame (outside `NPC_GUN`'s 12 km, so it never fires), and
  `npcArmament` is swapped for the length of the section, because the tab is drawn from
  what `step` wrote that frame and `step` asks it:

```js
big = ship('f-big', 'pirate', 'outlaw', 'Navy cutter Indomitable of Orysh'); big.hostileToPlayer = true;
Combat.npcArmament = function (s, y, z) { var r = arm0(s, y, z); if (s === big) r.dps = Combat.weaponDps(kes) * 1.3; return r; };
try {
  G.hitBy = { id: big.id, star: G.here.id, t: G.t };
  T.forget(); seconds(120, { hold: [big, 15] });
  check('she opens to the stand-clear distance from the attacker',
        Math.abs(V.dist(sp.live.pos, big.live.pos) - WF.STAND_CLEAR_KM) < 1, V.dist(sp.live.pos, big.live.pos));
  check('and it was said once', (G.msgLog || []).filter(function (l) { return /Kestrel stands clear: out-gunned by/.test(String(l.text)); }).length === 1);
  check('still a ship in formation, with no target of her own', sp.mode === 'formation' && !sp.target && !sp.defendTarget);
  check('standing clear is not falling behind', !Wing.fallingBehind(G, sp));
  check('the tab says which and why', global.Fleet.overview(G, G.sys, G.t).ships[0].doing === 'standing clear: out-gunned by the Navy cutter Indomitable of Orysh');
  check('her report says it with no system to look in', /standing clear: out-gunned by/.test(global.Fleet.report(G, kes, G.t)));
  check('a save carries the state as plain words', JSON.parse(JSON.stringify(global.Save.snapshot(G))).fleet[0].follow.fight.state === 'clear');
  big.dead = true; T.forget(); seconds(180);
  check('the fight over, she rejoins', Wing.outOfPlaceKm(G, sp) < 0.1 && !kes.follow.fight && T.said(/Kestrel rejoins/));
} finally { Combat.npcArmament = arm0; }
fresh();
```

  Review Focus 6, in the same file: every way the flying ends, ends the words too.

```js
var home = Wing.specOf(G.sys, kes).slot.off.join();             // her formation slot, no fight on
function fightOn(kind) {                                        // a ship of that kind made the one that last hit you
  pir = ship('g-' + made.length, kind, kind === 'police' ? (G.sys.faction || 'mirven') : 'outlaw', 'Scrag');
  pir.hostileToPlayer = true; G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
  frames(2, { hold: [pir, 15] }); return kes.follow.fight;
}
function silent() { return !(kes.follow && kes.follow.fight) && !/fighting|standing clear|holding fire/.test(global.Fleet.report(G, kes, G.t)); }
check('(she is fighting)', fightOn('pirate').state === 'fighting');
Wing.carry(G, G.sys);
check('carried in cruise she reports no fight', silent());
check('(and takes it up again out of cruise)', (frames(2, { hold: [pir, 15] }), kes.follow.fight.state === 'fighting'));
Wing.stow(G, G.sys, kes, { body: Wing.nearestBody(G.sys, G.ship.pos, G.t).id });
check('stowed, her record reports no fight', silent());
[['fighting', 'pirate', 0], ['clear', 'pirate', 2], ['holding', 'police', 0]].forEach(function (c) {
  fresh(); relift(); kes.passengers = c[2];
  check('(' + c[0] + ')', fightOn(c[1]).state === c[0]);
  G.ship.docked = port.id; frames(1);
  var live = Wing.specOf(G.sys, kes);
  check('you dock while she is ' + c[0] + ': the words end, and she is not held out at the stand-clear slot',
        silent() && (!live || live.slot.off.join() === home));
  G.ship.docked = null;
});
kes.passengers = 0; fresh();
```

  (`frames` and `seconds` take `{ hold: [spec, km] }`: put that spec that many km ahead of
  you at your velocity before each frame. `relift()` flies frames until
  `Wing.specOf(G.sys, kes)` has a `live`. `port` is the port you started at.)

  Review Focus 5, first half, in `test/wingtab.test.js`. The state cannot be set by hand:
  `step` deletes a fight that is not there before the tab is drawn. So the page is a real
  one: Kestrel flying on your wing, a live hostile spec named
  `Navy cutter Indomitable of Orysh` held 15 km off and made the ship that last hit you,
  `Combat.npcArmament` swapped as above, two frames, then each seat (`T.bigSeat()`, then
  `T.smallSeat()`) at 760x640 as `test/textoverlap.test.js` sizes one, with one drawn frame
  after each change of seat. `H.texts` is read from that frame:

```js
var full = 'standing clear: out-gunned by the Navy cutter Indomitable of Orysh';
function drawn() { return H.texts.join(' ').replace(/\s+/g, ' '); }
T.bigSeat(); frames(1, { hold: [big, 15] });
check('(the state is on the record this frame)', kes.follow.fight && kes.follow.fight.state === 'clear');
check('big seat: the whole reason is on the tab, not clipped', drawn().indexOf(full) >= 0, drawn().slice(0, 200));
check('big seat: nothing was cut with an ellipsis', !H.texts.some(function (s) { return /standing clear.*…$/.test(s); }));
T.smallSeat(); frames(1, { hold: [big, 15] });
check('at the console: the whole reason is on the tab, not clipped', drawn().indexOf(full) >= 0, drawn().slice(0, 200));
check('at the console: nothing was cut with an ellipsis', !H.texts.some(function (s) { return /standing clear.*…$/.test(s); }));
/* then: Combat.npcArmament = arm0; the spec spliced out; G.hitBy = null */
```

  And in `test/textoverlap.test.js`, after the fleet pages at lines 175 to 204. In that
  file Kestrel is told to follow while you are docked (:120 to :122), so she is on her
  clamp, not flying, and `Wing.words` never reaches its live branch: a fight written onto
  her record there draws nothing. The new pages therefore fly: undock as that file's own
  flying pages do, run frames until `Wing.specOf(G.sys, wKes).live`, make the same hostile
  spec the ship that last hit you with `npcArmament` swapped, and then, in each form and at
  each of the two sizes, draw and check that the words are there before the page is judged:

```js
[[1280, 720], [760, 640]].forEach(function (d) {
  ['at the console', 'from her seat'].forEach(function (form) {
    /* size(d[0], d[1]); the seat for `form`, as lines 175 to 204 choose it; G.panel = 4; G.shipTab = 'fleet'; one frame */
    ok(d.join('x') + ' ' + form + ': the reason is drawn in full', (H.texts || []).join(' ').replace(/\s+/g, ' ').indexOf(full) >= 0);
    page(d.join('x') + ' fleet tab ' + form + ', a ship standing clear');
  });
});
/* then: npcArmament restored, the spec spliced out, G.hitBy = null, and you are docked again for the pages after */
```

- [ ] **Step 3: Run it.** Expected: FAIL, `WF.assess` is not a function.
- [ ] **Step 4: Implement** `wingfight.js`, then `wing.js`, then the drawing. Then look:
  boot the game with a ship following, give her passengers from the console
  (`rec.passengers = 4`) and a long name, get hit by a pirate, and read the Fleet tab at
  760x640 in both seats while she stands clear. The state cannot be typed onto the record:
  the next frame removes it. Tests are blind to layout.
- [ ] **Step 5: Run** `node test/wingfight.test.js`, `node test/wingtab.test.js`,
  `node test/wing.test.js`, `node test/fleetdesk.test.js`, `node test/textoverlap.test.js`.
  Expected: all pass.
- [ ] **Step 6: Commit**: "Wing: fighting, standing clear and holding fire, each with its
  reason on the tab".

---

### Task 5: She fires her guns, and what she does is booked to you, once

**Files:**
- Modify: `src/wingfight.js`, `src/main.js` (one call), `src/combat.js` (`damageNpcBy`
  5228, `disableNpc` 5323, `killNpc` 5833 to 5841, the heat deaths at 4881 and 4897)
- Modify: `test/wingfight.test.js`
- Create: `test/wingfightplay.test.js`; modify `tools/run-tests.js` (`ships`, the wing line)
- Create: `test/wingfight-scenario.js` (a script the play test runs twice in a process of
  its own; not a `.test.js`, so it belongs to no group)

**Interfaces:**
- Consumes: `WingFight.weapons`, `engages`, `rec.follow.fight`; `Crew.gunnery(rec)`
  (`crew.js:575`; `Combat.gunneryOf` is private); `Combat.damageAtRange(gun, dist)` (141);
  `Combat.shotFx`; `Combat.damageNpc(sys, G, spec, dmg, t, hooks, delivery, from, by)`;
  `Combat.crime` (6145); `Combat.creditPirateKill` (6760); `Aggression.onPlayerKill`.
- Produces:
  - `WingFight.roll(sys, label) -> number` in 0..1: `new RNG(sys.seed).fork(label).next()`.
  - `rec.shots` (additive integer, absent means 0): how many shots she has ever fired. It
    is the counter in her labels, so a save and a load do not replay a sequence.
  - `WingFight.fire(sys, G, t, hooks)`. Called from `main.js` directly after the
    `Aggression.update` call (11487), guarded as that call is: `global.WingFight &&
    !G.paused`, in a `try` that logs. It returns at once when you are docked or landed,
    as `updateNpcFire` does (`combat.js:9668`): no ship in this sky fires on another over
    a dock, and a target that cannot answer is not a fight. For each live follower
    whose `rec.follow.fight.state === 'fighting'`, with target `engages(G, sys, t)` and
    distance `d`, for each of `weapons(rec)`:
    - its own cooldown: `spec.gunCool[key]`, set to `t + item.cooldown` on firing;
    - in range: `d <= item.range`;
    - hit chance, the law every NPC gun already uses with her gunner's steadiness in it:
      `max(0.12, min(0.85, 1 - d / item.range * 0.5 - transverse * 1.4 / gy.coneMul))`,
      `transverse` the length of the relative velocity, `gy = Crew.gunnery(rec)`;
    - the roll: `roll(sys, 'wing-gun|' + rec.id + '|' + key + '|' + rec.shots++) < chance`;
    - a hit: `Combat.damageNpc(sys, G, target, Combat.damageAtRange(item, d) * gy.dmgMul, t, hooks, item, V.clone(spec.live.pos), spec)`;
    - a beam drawn with `Combat.shotFx` in her colour, a miss drawn as a miss.
    A kinetic item is rolled the same way (Decision 6). Her guns cost her no heat and no
    power; say so in the comment, with the reason (stage 1 charges her no reaction mass
    either, and a ship that could cook herself would need the whole thermal model).
  - `combat.js`, booking. Each is a few lines at an existing seam:
    - `damageNpcBy`: when `by.follower`, after the hit is applied,
      `crime(sys, G, t, 'assault', spec, hooks)`. `crime` already exempts pirates, fugitives
      and a ship that fired on you, and dedupes on the victim, so a ship you both hit is
      one assault.
    - `disableNpc`: a ship she disables or forces to strike has struck to you. When
      `by.follower`, the function keeps her for the words and then goes on as if no `by`
      had been passed: no `spec.disabledBy`, so `Boarding.struck` is true and
      `Boarding.orders` does not refuse you with "she gave up to Kestrel, not to you"
      (`boarding.js:106`, `:112`). The spoken line for a drive names her (`<Her name> has
      knocked out <the victim>'s drive  -  she is dead in space. Close to under 150 m to
      board her.`), the victim's own surrender call is unchanged, and the journal line of
      kind `crime` begins with her name. This also covers the surrender
      `Aggression.onNpcHit` asks for with her as `by` (`aggression.js:1040`).
    - `killNpc`: when `by && by.follower`, say `<her name> destroyed <the victim>`, write
      one journal line of kind `kill`, and then run the tail your own kill runs (5844 to
      5863: `onPlayerKill`, `Favours.died`, the kill charge or the pirate credit) instead
      of returning at 5841. `spec.killedBy` still names her.
    - The two heat deaths (4881, 4897): a hull cooked with `heatBy` equal to a live
      follower's spec id is `killNpc(sys, G, sp, t, hooks, thatSpec)`, not a bare
      `sp.dead = true`. `WingFight.followerById(sys, id) -> spec | null` finds her.

- [ ] **Step 1: Write the failing tests.** Rules, in `test/wingfight.test.js`:

```js
/* Review Focus 2: booked once. */
var victim = ship('v-pir', 'pirate', 'outlaw', 'Cutpurse'); Combat.npcHull(victim);
var kills0 = (G.journal || []).filter(function (j) { return j.kind === 'kill'; }).length, w0 = Combat.bountyTotal(G);
Combat.damageNpc(G.sys, G, victim, 9999, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
check('a pirate she kills is dead by her hand', victim.dead && victim.killedBy === sp);
check('one kill in your journal, naming her', (G.journal || []).filter(function (j) { return j.kind === 'kill'; }).length === kills0 + 1 && /Kestrel destroyed/.test(G.journal[G.journal.length - 1].text));
check('and no charge for a pirate', Combat.bountyTotal(G) === w0);
/* A ship she beats has struck to you. */
var soft = ship('v-soft', 'trader', 'mirven', 'Dray'); Combat.npcHull(soft);
Combat.disableNpc(G.sys, G, soft, 'surrender', G.t, HOOKS, sp);
check('a ship she forces to strike is yours to give orders to', !soft.disabledBy && global.Boarding.struck(soft));
var lame = ship('v-lame', 'trader', 'mirven', 'Hobble'); Combat.npcHull(lame);
var heard = [], HEAR = { say: function (m) { heard.push(String(m)); }, sound: function () {} };
Combat.disableNpc(G.sys, G, lame, 'drive', G.t, HEAR, sp);
check('a drive she knocks out is said in her name and is not another ship\'s prize',
      !lame.disabledBy && heard.some(function (m) { return /Kestrel has knocked out the Hobble's drive/.test(m); }));
var other = ship('v-other', 'trader', 'mirven', 'Stray');
Combat.disableNpc(G.sys, G, other, 'surrender', G.t, HOOKS, pir);
check('a ship a stranger forces to strike is still the stranger\'s', other.disabledBy === pir && !global.Boarding.struck(other));
/* The same lawful ship killed by you, and by her: the same bill. For this block the test
 * puts you 50 km off the port you started at (wingplay's offPort): `crime` files nothing
 * for a dead victim nobody saw, and a station inside WITNESS_RANGE (150,000 km) is a
 * witness (combat.js witnessNear). */
check('(there is a witness: the station is in range)', V.dist(global.Sim.bodyPosition(port, G.sys, G.t), G.ship.pos) < 1000);
function bill(killer) {
  var c = ship('v-cop-' + killer, 'police', cop.faction, 'Cutter ' + killer); Combat.npcHull(c);
  G.wanted = {}; G.pendingReport = null;
  Combat.damageNpc(G.sys, G, c, 1, G.t, HOOKS);                               // you fire first
  if (killer === 'her') Combat.damageNpc(G.sys, G, c, 9999, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
  else Combat.damageNpc(G.sys, G, c, 9999, G.t, HOOKS);
  for (var i = 0; i < 700; i++) H.frame(16);                                    // the report is filed
  return Combat.bountyTotal(G);
}
var yours = bill('you'), hers = bill('her');
check('a police cutter she kills costs you what killing it yourself costs', hers === yours && hers > 0, hers + ' / ' + yours);
/* The heat path. */
var cook = ship('v-cook', 'pirate', 'outlaw', 'Ember'); Combat.npcHull(cook);
var k1 = (G.journal || []).filter(function (j) { return j.kind === 'kill'; }).length;
Combat.addNpcHeat(cook, 1e9, sp.id); for (var hf = 0; hf < 300 && !cook.dead; hf++) H.frame(16);
check('a hull she cooks is her kill too, booked once', cook.dead && cook.killedBy === sp &&
      (G.journal || []).filter(function (j) { return j.kind === 'kill'; }).length === k1 + 1);
/* No draw of chance in the new code. */
['wingfight.js', 'shippod.js'].forEach(function (f) {
  var p = require('path').join(__dirname, '../src/' + f), fs = require('fs');
  check(f + ' never calls Math.random', !fs.existsSync(p) || !/Math\.random/.test(fs.readFileSync(p, 'utf8')));
});
check('the same seed and label give the same roll', WF.roll(G.sys, 'a|1') === WF.roll(G.sys, 'a|1') && WF.roll(G.sys, 'a|1') !== WF.roll(G.sys, 'a|2'));
```

  Play, in `test/wingfightplay.test.js` (headless boot; Kestrel with one `phpulse` and a
  rating 5 gunner flying on your wing in deep space; a pirate held 6 km off that has hit
  you; `frames`/`seconds`/`flying` copied from `test/wingplay.test.js`, which keeps them
  local, with the hull top-up and `{ hold }` the Global Constraints and Task 4 describe):

```js
check('she is fighting', kes.follow.fight && kes.follow.fight.state === 'fighting');
/* Her rate, counted on a target that outlasts the count: a stock pirate (80 hull) dies in
 * under 10 s of a pulse laser, and she would stop. `seconds` steps 50 ms, and a gun that
 * cools in 0.40 s is ready on the first frame at or after that, so the shots in a window
 * are a matter of whole frames. */
pir.hullMax = pir.hullHp = 1e9;
var DT = 0.05, WIN = 20, cd = Combat.EQUIPMENT.phpulse.cooldown;
var want = Math.floor(WIN / (Math.ceil(cd / DT - 1e-9) * DT));
var hp0 = pir.hullHp + (pir.shieldHp || 0), shots0 = kes.shots || 0; seconds(WIN, { hold: [pir, 6] });
check('her guns fire', (kes.shots || 0) > shots0, kes.shots);
check('at her gun\'s own rate: one shot a cooldown, not the NPC gun\'s',
      Math.abs((kes.shots - shots0) - want) <= 1, (kes.shots - shots0) + ' against ' + want);
check('and they hurt the ship that hit you', pir.hullHp + (pir.shieldHp || 0) < hp0);
check('the damage is her fit\'s and her gunner\'s', WF.lastHit && Math.abs(WF.lastHit.dmg -
      Combat.damageAtRange(Combat.EQUIPMENT.phpulse, WF.lastHit.d) * global.Crew.gunnery(kes).dmgMul) < 1e-9);
check('out of range she holds', /* pirate held at phpulse.range + 5 km, 10 s */ kes.shots === shotsFar);
check('she stays in her slot while she fights', Wing.outOfPlaceKm(G, sp) < 0.2);
check('a mining laser beside the pulse never fires', !firedKeys['hardpoint1']);
check('standing clear, she does not fire', /* passengers = 2, 10 s */ kes.shots === shotsClear);
check('on the law you have not fired on, she does not fire', kes.shots === shotsLaw);
/* You dock in the middle of it (Review Focus 6). */
G.ship.docked = port.id; var shotsDock = kes.shots; seconds(5, { hold: [pir, 6] });
check('you are docked: she does not go on shooting a ship that cannot answer', kes.shots === shotsDock && !(kes.follow && kes.follow.fight));
G.ship.docked = null;
/* Paused. */
G.paused = true; var shotsPause = kes.shots; frames(40, { hold: [pir, 6] }); G.paused = false;
check('paused: no shot is fired', kes.shots === shotsPause);
pir.hullMax = pir.hullHp = 80; seconds(30, { hold: [pir, 6] });
check('her target dead, she stops and rejoins', pir.dead && !kes.follow.fight);
/* Determinism: the same fight in two fresh processes. Not in this one: her labels carry
 * rec.shots and the clock, which a second run here would start from somewhere else. */
var run = function () { return require('child_process').execFileSync(process.execPath,
            [require('path').join(__dirname, 'wingfight-scenario.js'), 'guns'], { encoding: 'utf8' }); };
var runA = run(), runB = run();
check('two runs of the same fight land the same shots', runA === runB && JSON.parse(runA).shots.length > 10, runA.length);
```

  (`WF.lastHit = { dmg, d, key }` is a debug field the fire loop sets for tests; note it as
  such in the code.)

  `test/wingfight-scenario.js` takes one argument and prints one line of JSON. `guns`: the
  boot above, the attacker named by hand (`G.hitBy`, so nothing in it waits on the unseeded
  roll of a shot at you), a target with a hull of 1e9 held 6 km off, 20 s; it prints
  `{ shots: [[frame, key, hit, dmg], ...] }` gathered from `WF.lastHit` and `rec.shots`
  each frame. Task 8 adds a second argument. It ends with `process.exit(0)`.

- [ ] **Step 2: Run them.** `node test/wingfight.test.js`: FAIL at "one kill in your
  journal". `node test/wingfightplay.test.js`: FAIL at "her guns fire".
- [ ] **Step 3: Implement** the fire loop, the `main.js` call, then the four booking
  seams, running the rule test after each.
- [ ] **Step 4: Run** `node test/wingfight.test.js`, `node test/wingfightplay.test.js`,
  then `node tools/run-tests.js combat` and `node tools/run-tests.js ships`. Expected: exit
  0. `test/aggression.test.js` pins NPC-to-NPC kills booking nothing to you: it must still
  pass, because the new booking is behind `by.follower`.
- [ ] **Step 5: Commit**: "Wing: she fires the guns fitted to her; her shots, crimes and
  kills are yours, booked once".

---

### Task 6: The pod: one real object for the ship, saved, collected or landed

Built and tested on its own. Nothing in the game calls `ShipPod.cast` until Task 8, so a
follower still cannot be lost.

**Files:**
- Create: `src/shippod.js`; modify `index.html` (after `src/wingfight.js`) and
  `test/headless-boot.js` (its own line after the `src/wingfight.js` line)
- Modify: `src/combat.js` (`NPC_HULL` 3139, `UNARMED_CLASSES` 3266, the `damageNpc` guard
  5152, `damageNpcBy` 5228, `witnessNear` 6334, and the three friendly-fire guards at 8342,
  9084 and 9517), `src/render.js` (`HULL_ASSIGN` 839), `src/sim.js` (`updateEncounters`,
  beside the follower branch at 4401), `src/main.js` (three calls), `src/save.js`,
  `src/crew.js` (`PERSON` 260, `sign` 344, `forHire` 283), `src/fleet.js` (`meetHere` 816;
  two exports), `src/missions.js` (two functions), `src/screens.js` (the contact row at
  1258 to 1262, and the caller of `Crew.sign` at 5251) and `src/dialogue.js` (the other
  caller of `Crew.sign`, 1008)
- Create: `test/shippod.test.js`; modify `tools/run-tests.js` (`ships`, the wing line)
- Modify: `test/crew.test.js` (hiring-list checks), `tools/measure-wingfight.js`

**Interfaces:**
- Consumes: `Outside.PICKUP_KM` (`outside.js:59`) and its engine-cold pickup rule
  (`outside.js:316` to `:324`); `Outside.bringIn(ship, person)` (112); `Crew.carry(p)`
  (262); `Fleet.legTimes(rec, dist)` (`fleet.js:680`); `Combat.RESCUE_SCRAMBLE`;
  `Combat.seatsFree(ship)` (2678); `Kepler.state(el, mu, t)` (`kepler.js:82`);
  `Sim.bodyState`; `Missions.carriedBy(G, recId)` (1449); `Journal.add(G, kind, text, opts)`.
- Produces:
  - **The pod record**, in `G.pods` (additive career list; `snapshot`, `blank`, `restore`):
    `{ id: 'pod|' + rec.id, ship, reg, hullId, star, host, el, t0, hullHp,
    people: [person], passengers: n, passages: [mission], wagesTo,
    by: { id, name, kind } | null, hunter: id | null, fireAt: t | null,
    port: id | null, portName, tenderAt: t | null, called: false }`.
    Plain JSON, no spec on it. `people` are `Crew.carry` copies.
  - **Where it is: on the orbit she died on.** `Fleet.holdOrbit(sys, pos, vel, t) ->
    { host, el }` is lifted out of `Fleet.meetHere` (`fleet.js:827` to `:844`), which then
    calls it, so a pod and a fleet order answer "what orbit is this" with one rule: the
    body whose pull governs there (`Sim.frameBody`, the star if none), and the conic
    through that position and velocity (`Kepler.elementsFromState`) when it is closed,
    clear of the ground and the air, under 0.95 eccentric and inside that body's reach;
    otherwise a round orbit at that height in the same plane. `el` carries `m0`, so it can
    be handed straight back to `Kepler.state`. `test/fleetdesk.test.js` and
    `test/fleetmail.test.js` fly through `meetHere` and must pass unchanged.
    `ShipPod.state(pod, sys, t) -> { pos, vel }` is `Kepler.state(pod.el, host.mu, t)`
    added to `Sim.bodyState(host, sys, t)`, as `sim.js:2593` evaluates a meeting point. It
    is closed form: a pod left behind is where it should be when you come back, and a save
    holds elements, not a position that goes stale.
    The comment says why it is not a fixed offset from the body, which this plan first
    wrote: the ship, her killer and you are all moving at orbital speed past any such
    point, kilometres a second, so the pod would be out of the killer's gun range and out
    of your reach within seconds and neither the hunt nor the rescue could happen. And why
    it does not coast in a straight line: `outside.js:366` records that a straight line
    off an orbit drifts millions of km in a month.
  - `ShipPod.cast(G, sys, rec, at, by, t, hooks) -> pod`. `at` is `{ pos, vel }`. Builds
    the record from `rec.crew`, `rec.passengers` and the passage contracts she carried
    (`Missions.takePassages`, below); settles wages to the moment of loss
    (`Fleet.settleWages`, below) and keeps the day they are paid to as `pod.wagesTo`;
    names the port and the tender's hour (below); pushes it to `G.pods`; and makes its one
    radio call through `hooks.say` and one journal line of kind `crew`:
    `<Ship>'s pod is away: <name>, <name> and <name>, with N passengers. Beacon lit.`
    It does not touch `G.ship.crew` (the existing `castAdrift` would sign her crew onto
    your ship at once; that is why it is not reused).
  - **The port** is the nearest port in this system that has a hiring hall: not `dark`, and
    with a `market`, because `Crew.forHire` returns nobody for a port without one
    (`crew.js:284`) and people landed there would be on no list. Nearest by straight
    distance from the pod at `t0`. **With no such port** (Decision 13) `pod.port` and
    `pod.tenderAt` are `null`, no tender ever comes, and the call and the journal line end
    `No port in this system: no tender will come.` instead of `Beacon lit.`
  - `ShipPod.tenderSeconds(sys, pod, t) -> s | null`: computed, not chosen:
    `Combat.RESCUE_SCRAMBLE` plus twice `Fleet.legTimes({ hullId: 'samaritan', fit: {}, cargo: {} }, distance).cruise`
    from that port to the pod; `null` with no port. `pod.tenderAt = t0 + tenderSeconds`.
  - `ShipPod.rowWords(pod, t) -> string`: `N aboard  ·  tender in 3 h 10 min`, or
    `N aboard  ·  no tender: no port in this system`. The F4 contact row of a pod adds it
    where a follower's row adds "on your wing" (`screens.js:1258` to `:1262`), so the
    reason nobody is coming is on the screen for as long as it is true, not only in a call
    that has scrolled away.
  - `ShipPod.specOf(sys, pod) -> spec | null`; `ShipPod.sync(G, sys, t, hooks) -> string[]`:
    called from `main.js` directly after the `Wing.sync` call (11472), guarded by
    `global.ShipPod`, its lines said as `Wing.sync`'s are. First it drops every patrol with
    `pod: true` whose record is gone, or is at another star, or which has no `live`:
    `Sim.sleepAll` nulls `live` on every patrol when you jump (`sim.js:4535`), and a spec
    left like that would otherwise sit beside the new one under the same id (the same rule
    `wing.js:563` has for a follower). Then, for each pod at this star with no spec, it
    pushes one into `sys.patrols`: `{ id: pod.id, kind: 'pod', pod: true,
    cls: 'escape_pod', sizeLetter: 's', name: pod.ship + ' pod', hullHp: pod.hullHp,
    hullMax, shieldMax: 0, shieldHp: 0, rail: { type: 'lifted' }, mode: 'adrift', live }`,
    with `live.kind === 'pod'` and `live.spec` set as a follower's are. Each frame it sets
    `live.pos` and `live.vel` from `state`, and writes `hullHp` back. Being a ship in the
    patrols is what makes it lockable, listed in contacts and hittable with no new nav
    kind. (Task 7 adds the hunt's once-a-frame check here; it returns `[]` until then.)
  - `sim.js updateEncounters`: `if (spec.pod) continue;` beside the follower branch. Not
    steered, woken, slept, an encounter or a warp cap.
  - `combat.js`:
    - `UNARMED_CLASSES.escape_pod = true`; `NPC_HULL.escape_pod` (Step 1).
    - The guard at 5152 becomes "your own shot does nothing to a follower or a pod", still
      blocking every shot at a follower until Task 8:
      `if (spec && (spec.follower || (spec.pod && !by))) return 0;`.
    - `damageNpcBy`: for `spec.pod`, after shield, hull, `lastHitAt`, `lastHitBy` and
      `markImpact`: `ShipPod.onHit(sys, G, spec, by, t, hooks); return;`. No heat, no
      `Aggression.onNpcHit`, no drive, no surrender, no `killNpc` and so no wreck or loot.
      It goes in with the guard, in this task, so there is no commit in which another
      ship's stray shot can run a ship's answers on a pod. `ShipPod.onHit` in this task
      writes `pod.hullHp` and holds it at 1 or more: nothing aims at a pod yet, and Task 7
      replaces the hold with the last call and `destroyed`.
    - The three friendly-fire guards that say `follower` say `follower || pod`: 8342 (your
      shot goes by it to what it was aimed at), 9084 (a guided missile will not lock it:
      `The Kestrel pod is one of yours - no launch`) and 9517 (a rocket does not fuse on
      it). Each comment gains a line with the date.
    - `witnessNear` (6334): `if (s.kind === 'fleet' || s.kind === 'pod') continue;`. A pod
      is a ship in `Sim.shipsAll`, and far from everything it would be the only candidate:
      your crimes "reported by Kestrel pod". The comment there already tells this story
      for a follower; add the pod to it.
  - `render.js`: `escape_pod: 'escape_pod-s'` in `HULL_ASSIGN`, and the "STILL WAITING"
    note at 978 brought up to date. `test/render.test.js` pins the assignment list; extend it.
  - `ShipPod.step(G, sys, t, hooks) -> string[]`: called from `main.js` beside the
    `Outside.step` call (11634) under the same guard, `global.ShipPod && !G.paused &&
    G.lastDtSim > 0`. Collects a pod within `Outside.PICKUP_KM` of your ship with your
    engine cold and you neither docked nor landed, by the same rule a person adrift is
    collected: no button. Only when somebody can come aboard: it has crew in it, or a
    passage whose passengers you have seats for. A pod holding only passengers you cannot
    seat is left alone, so its line is not said again every frame you sit beside it.
  - `ShipPod.recover(G, pod, t, hooks)`:
    - wages settled from `pod.wagesTo` to `t`, so nobody joins your books owed or overpaid;
    - each person through `Outside.bringIn(G.ship, p)` (they are yours still);
    - passengers a whole contract at a time, in order, while
      `Combat.seatsFree(G.ship) >= m.souls` (Decision 15): `G.ship.passengers += m.souls`,
      the contract back into `G.missions` with no `carrier`; then passengers under no
      contract, as many as there are seats for. Every other path that boards a passenger
      asks `seatsFree` (`missions.js:1357`, `:1543`); a Talon has none to give;
    - if everyone came aboard, the record is removed. One line said and one journal line
      of kind `rescue` naming everyone who did. If some could not:
      `No seats for N of <Ship>'s passengers: they wait in the pod for the tender.` (or
      `... : no tender will come here; come back with seats.` when `tenderAt` is `null`),
      and the pod stays, with no crew in it.
  - `ShipPod.tick(G, t, hooks) -> string[]`: called from `main.js` beside the `Fleet.tick`
    call (11366), guarded by `global.ShipPod`. It runs docked and at any star, but not
    every frame: the cruise branch returns before it (`main.js:10809`), as it does before
    `Fleet.tick`, so after a crossing it catches up. A pod whose `tenderAt` has passed is
    therefore landed **as of `pod.tenderAt`**, not as of the tick's `t`:
    `ShipPod.land(G, pod, pod.tenderAt, hooks)`. A pod with `tenderAt === null` is never
    landed.
  - `ShipPod.land(G, pod, at, hooks)`: `Fleet.settleWages` for its people from
    `pod.wagesTo` to `at`; each person pushed to `G.ashore` as `{ person, port, star, t: at }`;
    passage contracts ended by `Missions.endQuietly` (Decision 11); the record removed; one
    journal line of kind `crew`, dated `at`:
    `A tender landed <Ship>'s people at <port>: <names>. Paid to the day; they are on the
    hiring list there.` Said aloud only if you are at that star.
  - `Fleet.settleWages(G, crew, from, t) -> { cr, days, paidTo, unpaid }`: `payCrew`
    (`fleet.js:302`, private) with your credits, charged. Whole days, as all pay is.
  - `G.ashore` (additive career list, three places in `save.js`). `Crew.forHire(port, t)`
    takes no `G`; it reads `global.Game.ashore` and `global.Game.here.id`, as it already
    reads `global.Game.handsTaken` (`crew.js:291`), and puts the people whose `port` is
    this port's id and whose `star` is this star ahead of the hall's own, each with the
    wage they had. `Crew.sign` removes a person it signs from `G.ashore`.
    `G.handsTaken[p.id]` stays set throughout, so the hall never also offers its generated
    twin.
  - Person fields `signedT` and `signedAt` (a port's name), added to `PERSON` so
    `Crew.carry` keeps them. `Crew.sign(G, p, where)` sets both; its two callers
    (`screens.js`, `dialogue.js`) pass the port's name. Absent on older crew.
    `Crew.servedWords(p, t) -> string`: `212 days aboard, signed on at Orysh Highport`, or
    for a person with neither field `aboard since before the ledger was kept`.
  - `Missions.takePassages(G, recId) -> mission[]`: removes from `G.missions` and returns
    the contracts with `type === 'passage'` and `carrier === recId`; clears `carrier` on
    every other contract she carried (Decision 8).
  - `Missions.endQuietly(G, m, words, hooks)`: `G.doneMissions[m.id] = true`, a journal
    line of kind `mission` with `words`, no `bumpStanding`, no fee, no fine. The shape of
    `lostWithHull` without its penalty.

- [ ] **Step 1: The pod's hull points, from the tables.** `node tools/measure-wingfight.js pod`
  prints the damage of each NPC gun table and, for hull points of 10 to 60 in fives, the
  number of hits each gun needs. **What decides it:** "a few hull points" is the smallest
  multiple of 5 that the heaviest single NPC shot does not destroy outright, so the first
  hit is a warning and there is one more cooldown to act in. The test below pins that rule
  against the tables rather than a literal, so a heavier gun added later fails the test.
- [ ] **Step 2: Write the failing tests** in `test/shippod.test.js` (wing-helpers boot;
  `T.person`, the local `park`; a parked Kestrel with a pilot and a gunner and 3 passengers
  on one passage contract whose `carrier` is her id; your own ship a hull with at least 3
  free seats until the seats section says otherwise). `ship`, `fresh`, `frames`, `seconds`
  and `HOOKS` are copied from `test/wingfight.test.js`: each test file keeps its helpers
  local, as `test/wingplay.test.js` does. `at` is a point three radii from the nearest
  world's centre with the speed of a round orbit there, so the conic is kept; `host`,
  `hostR` and `hostVel` are that world, that distance and its velocity:

```js
var Pod = global.ShipPod, Crew = global.Crew, Missions = global.Missions, Save = global.Save;
var by = { id: 'squad-1-0', kind: 'police', faction: 'outlaw', name: 'Black Wake', hunter: true };
var pod = Pod.cast(G, G.sys, kes, at, by, G.t, { say: say, sound: noop });
check('one pod for the ship', G.pods.length === 1 && pod.id === 'pod|' + kes.id);
check('her crew are in it by name', pod.people.map(function (p) { return p.name; }).join() === kes.crew.map(function (p) { return p.name; }).join());
check('and her passengers by number and by contract', pod.passengers === 3 && pod.passages.length === 1 && Missions.carriedBy(G, kes.id).length === 0);
check('nobody was signed onto your ship', G.ship.crew.length === crew0);
check('it called once: who it is and how many', T.said(/Kestrel's pod is away: .* with 3 passengers/) && calls === 1);
check('her freight debt passed to you, not into the pod', G.missions.some(function (m) { return m.id === freight.id && !m.carrier; }));
check('wages were settled to the moment she was lost', G.ship.credits === cr0 - owed && pod.wagesTo === paidTo);
/* Where it is. */
var p0 = Pod.state(pod, G.sys, G.t);
check('it starts where she died, going the way she was going',
      V.dist(p0.pos, at.pos) < 0.01 && V.len(V.sub(p0.vel, at.vel)) < 1e-4, V.dist(p0.pos, at.pos));
check('the record holds an orbit, not a position', !!pod.host && typeof pod.el.a === 'number' && pod.pos === undefined && pod.off === undefined);
frames(2);
var ps = Pod.specOf(G.sys, pod);
check('it is a real object in the sky, on that orbit', !!ps && !!ps.live && V.dist(ps.live.pos, Pod.state(pod, G.sys, G.t).pos) < 1e-6);
var esc = Pod.cast(G, G.sys, park('talon', 'Stray'), { pos: at.pos, vel: V.scale(at.vel, 3) }, null, G.t, HOOKS), e0 = Pod.state(esc, G.sys, G.t);
check('a ship lost on an escaping path leaves a pod in a round orbit at that height',
      V.dist(e0.pos, at.pos) < 0.01 && Math.abs(V.len(V.sub(e0.vel, hostVel)) - Math.sqrt(host.mu / hostR)) < 1e-6);
Pod.remove(G, esc);
check('on the pod hull, unshielded, unarmed', ps.cls === 'escape_pod' && Combat.npcShield(ps) === 0 && !Combat.isArmedNpc(ps));
check('the mesh is the pod, not a courier', global.Render.HULL_ASSIGN.escape_pod === 'escape_pod-s');
var heavy = Math.max.apply(null, [Combat.NPC_GUN, Combat.POLICE_GUN, Combat.SYNDICATE_GUN, Combat.NPC_DRIVER, Combat.TRADER_GUN].map(function (g) { return g.dmg; }));
check('a few hull points: the heaviest shot is survived once, and the next 5 fewer would not be',
      ps.hullMax > heavy && ps.hullMax - 5 <= heavy && ps.hullMax % 5 === 0, ps.hullMax);
Combat.damageNpc(G.sys, G, ps, 999, G.t, HOOKS);
check('your own weapons cannot hurt it', ps.hullHp === ps.hullMax && !ps.dead);
check('your guns do not stop at it', /* pod 1 km ahead, as wingplay :250 */ shot !== ps);
check('a guided missile will not lock it', /* locked, as wingplay :272 */ T.said(/Kestrel pod is one of yours - no launch/));
check('a rocket does not fuse on it', /* as wingplay :257 */ ps.hullHp === ps.hullMax);
/* Another ship's stray shot, before anything aims at a pod: none of a ship's answers. */
var stray = ship('s-pir', 'pirate', 'outlaw', 'Scrag');
Combat.damageNpc(G.sys, G, ps, 5, G.t, HOOKS, Combat.NPC_GUN, stray.live.pos, stray);
check('a stray shot marks it and nothing more', ps.hullHp === ps.hullMax - 5 && pod.hullHp === ps.hullHp &&
      !(ps.heat > 0) && !ps.disabled && !ps.surrendered && !ps.callSent && !ps.dead && ps.mode === 'adrift');
ps.hullHp = pod.hullHp = ps.hullMax; fresh();
/* It is no witness. In deep space, with nothing else by. */
G.pendingReport = null; var vic = ship('s-vic', 'trader', 'mirven', 'Dray'); Combat.npcHull(vic);
Combat.damageNpc(G.sys, G, vic, 1, G.t, HOOKS);
check('a pod does not report your crimes', !G.pendingReport || !/pod/i.test(G.pendingReport.by));
fresh();
/* Review Focus 3: among the modules that walk the patrols. */
var threw = null, targeted = false, warp = [];
try { for (var i = 0; i < 600; i++) { H.frame(16);
  G.sys.patrols.forEach(function (o) { if (o.target === ps || o.pursuing === ps || o.defendTarget === ps || o.fugitive === ps) targeted = true; });
  warp.push(G.encounter && G.encounter.warpCap); } } catch (e) { threw = e; }
check('600 frames with a live pirate and a cutter by: nothing throws', !threw, threw && threw.stack);
check('nobody takes it for a target', !targeted);
check('it is no encounter and holds no warp', G.encounter.active.indexOf(ps) < 0 && warp.every(function (w) { return w === warp0; }));
check('it is still on its orbit', V.dist(ps.live.pos, Pod.state(pod, G.sys, G.t).pos) < 1e-6);
/* Put to sleep under it (a jump does this to every patrol). */
global.Sim.sleepAll(G.sys); frames(2);
check('slept and woken there is one pod spec, live, not two',
      G.sys.patrols.filter(function (o) { return o.id === pod.id; }).length === 1 && !!Pod.specOf(G.sys, pod).live);
ps = Pod.specOf(G.sys, pod);
/* Review Focus 4: saves. */
var wire = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save is version 6 and holds the pod as plain data', wire.v === 6 && wire.pods.length === 1 && JSON.stringify(wire.pods).indexOf('"live"') < 0);
/* load it: the pod is back in the sky where it should be */
check('a load puts it back', !!Pod.specOf(G2.sys, G2.pods[0]) && V.dist(Pod.specOf(G2.sys, G2.pods[0]).live.pos, Pod.state(G2.pods[0], G2.sys, G2.t).pos) < 1e-6);
delete wire.pods; delete wire.ashore; delete wire.lost;
check('an older save loads with none, and no throw', /* restore */ G3.pods.length === 0 && G3.ashore.length === 0 && G3.lost.length === 0);
/* Without the modules, with a ship flying on your wing and lifted again while they are
 * gone: that is where the guarded lines are (specFor, Wing.sync's step, npcArmament). */
var mer = park('talon', 'Merlin'); mer.fit = { hardpoint0: 'phpulse' };
/* Merlin follows and is flying (as wingplay gets one flying) */
var P = global.ShipPod, W = global.WingFight; global.ShipPod = undefined; global.WingFight = undefined;
try { var ok = true, why = '';
  try {
    var ms0 = Wing.specOf(G.sys, mer); G.sys.patrols.splice(G.sys.patrols.indexOf(ms0), 1); G.sys._ships = null;   // so sync lifts her again
    for (var nf = 0; nf < 5; nf++) H.frame(16);
    var ms1 = Wing.specOf(G.sys, mer);
    ok = !!ms1 && !!ms1.live && ms1 !== ms0 && ms1.armed === false;
    Combat.npcArmament(ms1, null, G.ship); Combat.isArmedNpc(ms1); global.Fleet.overview(G, G.sys, G.t); global.Fleet.report(G, mer, G.t);
  } catch (e) { ok = false; why = e.stack; }
  check('without these modules a follower is lifted, flown, scanned and listed, and nothing throws', ok, why); }
finally { global.ShipPod = P; global.WingFight = W; }
/* New career. */
check('a new career starts with no pods, nobody ashore and no roll', /* Save.blank */ Gn.pods.length === 0 && Gn.ashore.length === 0 && Gn.lost.length === 0);
/* Jump away and back. */
check('you jump away: the pod is still in the book, with no ship in a sky you have left', G.pods.length === 1 && !Pod.specOf(G.sys, pod));
check('and is there when you come back, once', G.sys.patrols.filter(function (o) { return o.id === pod.id; }).length === 1);
/* Reaching it. */
/* matched to its velocity 0.2 km off, engine cold, 2 frames */
check('you reach it engine cold: everyone comes aboard', G.pods.length === 0 && G.ship.crew.length === crew0 + 2 && T.said(/aboard/));
check('they are yours still: not back in any hall', pod.people.every(function (p) { return G.handsTaken[p.id] === 1; }) && G.ashore.length === 0);
check('the passengers ride with you and their contract is yours to finish', G.ship.passengers === pax0 + 3 && G.missions.some(function (m) { return m.id === passage.id && !m.carrier; }));
check('burning past it collects nothing', /* second pod, thrust on */ G.pods.length === 1);
check('nor does sitting beside it docked, or paused', /* G.ship.docked, then G.paused, 2 frames each */ G.pods.length === 1);
/* No seats: your ship made a stock Talon (no seats), a third pod with crew and one passage of 3. */
check('(a Talon has no seat to give)', Combat.seatsFree(G.ship) === 0);
/* alongside pod3, engine cold, 2 frames */
check('with no seats the crew come aboard and the passengers do not',
      G.ship.crew.length === crewT + 2 && G.ship.passengers === paxT && pod3.people.length === 0 && pod3.passengers === 3 && G.pods.indexOf(pod3) >= 0);
check('and it says why, once, however long you sit there',
      (frames(60), (G.msgLog || []).filter(function (l) { return /No seats for 3 of .* passengers: they wait in the pod for the tender/.test(String(l.text)); }).length === 1));
check('their passage is still in the pod, not on your books', pod3.passages.length === 1 && !G.missions.some(function (m) { return m.id === passage3.id; }));
/* Nobody collects it. */
var pod2 = G.pods[0], st0 = JSON.stringify(G.standing || {}), w0 = Combat.bountyTotal(G);
check('the tender\'s hour is computed from the port and the distance',
      Math.abs(pod2.tenderAt - pod2.t0 - Pod.tenderSeconds(G.sys, pod2, pod2.t0)) < 1e-6 && pod2.tenderAt > pod2.t0 + Combat.RESCUE_SCRAMBLE);
check('the port is one with a hiring hall', !!G.sys.byId[pod2.port].market && !G.sys.byId[pod2.port].dark);
check('the F4 row says when the tender is due', /tender in /.test(Pod.rowWords(pod2, G.t)));
/* The tender is hours out and pay is by the whole day, so "paid to that day" would be 0 cr
 * and prove nothing. For this check only, the hour is put three days on. */
pod2.tenderAt = pod2.t0 + 3 * 86400 + 60; var land = pod2.tenderAt, due = Crew.payrollDue(pod2.people, pod2.wagesTo, land);
G.t = land - 1; Pod.tick(G, G.t, HOOKS); check('not before', G.pods.indexOf(pod2) >= 0);
G.t = land + 5 * 86400; Pod.tick(G, G.t, HOOKS);            // the tick comes late, as after a cruise
check('a tender lands them at the nearest port', G.pods.indexOf(pod2) < 0 && G.ashore.length === 2 && G.ashore[0].port === pod2.port);
check('paid to the day they were landed, not the day the tick ran', due.days === 3 && due.cr > 0 && G.ship.credits === cr1 - due.cr && G.ashore[0].t === land);
check('and on the hiring list there', Crew.forHire(G.sys.byId[pod2.port], G.t).some(function (p) { return p.id === pod2.people[0].id; }));
check('not on any other port\'s', !Crew.forHire(otherPort, G.t).some(function (p) { return p.id === pod2.people[0].id; }));
check('hired back, they leave the list', (Crew.sign(G, G.ashore[0].person, pod2.portName), G.ashore.length === 1));
check('a passage aboard ended with no penalty', JSON.stringify(G.standing || {}) === st0 && Combat.bountyTotal(G) === w0 && G.doneMissions[passage2.id]);
check('the journal says where they are', /A tender landed .* people at /.test(G.journal[G.journal.length - 1].text));
/* No port with a hall: every port in a copy of the system marked dark. */
var heard = [], HEAR = { say: function (m) { heard.push(String(m)); }, sound: function () {} };
var none = Pod.cast(G, darkSys, park('talon', 'Orphan'), at, null, G.t, HEAR);
check('no port with a hiring hall: no tender, and it says so',
      none.port === null && none.tenderAt === null && Pod.tenderSeconds(darkSys, none, G.t) === null &&
      heard.some(function (m) { return /No port in this system: no tender will come/.test(m); }) &&
      /no tender: no port in this system/.test(Pod.rowWords(none, G.t)));
G.t += 400 * 86400; Pod.tick(G, G.t, HOOKS);
check('and it is never landed: they wait for you', G.pods.indexOf(none) >= 0 && none.people.length === 2);
var near = Pod.portFor(G.sys, at.pos, G.t), mk = near.market; near.market = null;
var next = Pod.portFor(G.sys, at.pos, G.t); near.market = mk;
check('the nearest port, its hall taken away, is passed over for one that has one', next !== near && (next === null || !!next.market));
/* Signing on. */
var hand = T.person('gunner', 3); Crew.sign(G, hand, 'Orysh Highport');
check('signing on records when and where', hand.signedT === G.t && hand.signedAt === 'Orysh Highport' && Crew.carry(hand).signedAt === 'Orysh Highport');
check('and reads back as service', Crew.servedWords(hand, G.t + 212 * 86400) === '212 days aboard, signed on at Orysh Highport');
check('a hand from before the field says so', Crew.servedWords(T.person('pilot', 2), G.t) === 'aboard since before the ledger was kept');
```

  (`ShipPod.remove(G, pod)` and `ShipPod.portFor(sys, pos, t) -> port | null` are the
  small pieces `cast`, `recover` and `land` are built from; export them. `darkSys` is
  `G.sys` with every port's `dark` set for the length of that one call, and put back.)

- [ ] **Step 3: Run it.** `node test/shippod.test.js`. Expected: FAIL, `ShipPod` is undefined.
- [ ] **Step 4: Implement**, in this order, running the test after each: `save.js` and the
  three lists; `crew.js`; `missions.js`; `fleet.js` (`holdOrbit` out of `meetHere`, then
  `node test/fleetdesk.test.js` and `node test/fleetmail.test.js`; `settleWages`); `shippod.js` rules (`cast`, `state`,
  `portFor`, `tenderSeconds`, `recover`, `land`, `tick`); then the live object (`sync`, the
  `sim.js` line, the `combat.js` rows, guards, pod branch and witness line, the `render.js`
  assignment, the contact row); then the three `main.js` calls, each guarded as written
  above.
- [ ] **Step 5: Run** `node test/shippod.test.js`, `node test/crew.test.js`,
  `node test/outside.test.js`, `node test/newcareer.test.js`, `node test/render.test.js`,
  `node test/combat.test.js`, `node test/fleet.test.js`, `node test/fleetdesk.test.js`,
  `node test/fleetmail.test.js`, `node test/wingplay.test.js`,
  `node test/saveroundtrip.test.js`. Expected: all pass.
- [ ] **Step 6: Look at it.** Boot the game, call `ShipPod.cast` from the console on a
  parked ship with your own position and velocity, and look at the pod from the chase
  camera and in the contacts list. It should hang beside you, not fall astern. A courier
  drawn where a pod should be is a failure of this task.
- [ ] **Step 7: Commit**: "ShipPod: a lost ship's pod is a real object, collected by you or
  landed by a tender".

---

### Task 7: The pod under fire, and how a loss is felt

**Files:**
- Modify: `src/shippod.js`, `src/wingfight.js` (`aimAt`, `shotAt`), `src/combat.js`
  (`updateNpcFire` 9666), `src/screens.js` (`drawFleetTab`, `drawFleetBody`, the contact
  row at 1258 to 1262), `src/save.js` (`lost`), `tools/measure-wingfight.js`
- Modify: `test/shippod.test.js`, `test/wingtab.test.js`, `test/textoverlap.test.js`

**Interfaces:**
- Consumes: Task 6; `WingFight.roll`; `Combat.shotFx`; `Crew.servedWords`;
  `Missions.endQuietly`; `Journal.add`.
- Produces:
  - `ShipPod.cameToKill(sp) -> boolean`: `!!sp && (sp.hunter || (sp.kind === 'police' &&
    sp.faction === 'outlaw') || sp.onSight) && sp.kind !== 'pirate'`. Hunters, the
    Syndicate's own, and a faction that fires on you on sight (`onSight`, set at
    `aggression.js:948`; the game has no flag for a faction at war with you, and this is
    the nearest thing to it). A pirate wants cargo and lawful police want an arrest:
    neither. State that reading in the comment, and its two consequences. `onSight` is set
    on every patrol of a faction whose standing with you has fallen to hostile, its lawful
    police included, so those police do turn on pods: the spec's "the law wants an arrest"
    holds for police of a faction that is not hostile to you. And a naval hunter is read
    two ways on purpose: as the law when the question is whether she may fire on it first
    (Task 3), and as one who came to kill when the question is the pod.
  - `ShipPod.POD_FIRE_P`: the share of such attackers that turn on a pod. This is a rate,
    not a threshold, and no measurement can choose it: it is how often the owner wants the
    worst to be possible. First value 0.5, **put to the owner as a call in the as-built
    section**. The test pins the realised share and that it is a pure function of the seed.
  - `ShipPod.turnsOn(sys, podId, by) -> boolean`: `cameToKill(by) &&
    WingFight.roll(sys, 'pod-fire|' + podId + '|' + by.id) < POD_FIRE_P`. The whole of the
    draw, on its own so a test can ask it of two hundred pods.
  - `ShipPod.LINEUP_S` (measured, Step 1): how long after the ship dies before her killer
    can fire on the pod.
  - In `cast`: `pod.by` is the killer's `{ id, name, kind }`. If `turnsOn(sys, pod.id, by)`,
    then `pod.hunter = by.id` and `pod.fireAt = t + LINEUP_S`. Decided once, at the loss,
    and saved; nothing else ever draws it, so a reload cannot roll again.
  - **The hunt is kept or dropped once a frame, in `ShipPod.sync`**, by looking the hunter
    up in `sys.patrols` by id. It cannot be left to the fire loop: `updateNpcFire` skips a
    dead ship (`combat.js:9674`) and does not run at all while you are docked or landed
    (`:9668`), so a hunter that died would never be asked and its hunt would never end.
    The hunt is dropped (`pod.hunter = null; pod.fireAt = null`) when the hunter is:
    - **not in this sky**: no patrol with that id, or one with no `live`. That is the case
      after every load (`sys.patrols` is not saved, and a hunter squad is dispatched again
      under a new id, `hunters.js:154` and `:314`) and when it has been left behind;
    - dead, disabled or surrendered;
    - in `breakoff`, or no longer hostile to you;
    - **hit by you since the loss** (`sp.firedOnByYou > pod.t0`), or **hit last by a ship
      on your wing since the loss** (`sp.lastHitBy` is a live follower and
      `sp.lastHitAt > pod.t0`). That is drawing its fire, the third of the spec's ways to
      save a pod, and a follower's hit counts as yours does.
    It is said once, as a line `sync` returns: `<The killer> breaks off from <Ship>'s pod`,
    or for a hunter not in this sky `<The killer> is gone: <Ship>'s pod is left alone`.
    Nothing is said for a hunter that died: its destruction has just been said.
  - `ShipPod.huntedBy(sys, G, sp, t) -> spec | null`: the pod's live spec when `sp.id` is a
    pod's `hunter` and `t >= pod.fireAt`. Pure: the dropping is `sync`'s.
  - `WingFight.aimAt(sys, G, sp, gun, t) -> spec | null`: what this ship's next shot is
    at, if not you. This task: `ShipPod.huntedBy(...)`, and only when the pod is inside
    `gun.range` of `sp`. Out of range it is `null` and the shot goes at you as it always
    has: a hunter must never stop shooting at everybody because the thing it would rather
    shoot is too far. Task 8 puts a follower ahead of the pod.
  - `WingFight.shotAt(sys, G, sp, target, gun, t, hooks)`: one NPC shot at something that
    is not you. `sp.coolUntil`, the heat of firing and the chance formula are
    `updateNpcFire`'s own, with the target's position and velocity; the roll is
    `roll(sys, 'shot-at|' + sp.id + '|' + target.id + '|' + Math.floor(t * 10))`; a hit is
    `Combat.damageNpc(sys, G, target, gun.dmg, t, hooks, gun, V.clone(sp.live.pos), sp)`.
    A kinetic gun is rolled here too and no slug is flown (Decision 6).
    `updateNpcFire` gains two lines directly after it has chosen `gun`, before the police
    missile and before its own range test:
    `var other = global.WingFight && global.WingFight.aimAt(sys, G, sp, gun, t);
    if (other) { global.WingFight.shotAt(sys, G, sp, other, gun, t, hooks); continue; }`.
    The `Math.random` at 9728 is the old roll for a shot at you and is not this plan's to
    change; note beside it that shots at anything else are seeded. While you are docked or
    landed no NPC fires at anything, a pod included; say so beside the early return.
  - `ShipPod.onHit(sys, G, spec, by, t, hooks)` (called from the pod branch Task 6 put in
    `damageNpcBy`; this replaces Task 6's hold at 1 hull): writes `pod.hullHp`; the first
    hit makes **the last call**, once (`pod.called = true`), through `hooks.say` for 9 s:
    `<Ship>'s pod: <the killer> is firing on us. <N> souls aboard.` At no hull,
    `ShipPod.destroyed(G, sys, pod, by, t, hooks)`.
  - `ShipPod.destroyed`: everyone aboard is killed in action. For each person an entry in
    `G.lost` (additive career list, three places in `save.js`; never capped, because the
    journal is capped at 300 and cannot be the roll):
    `{ name, role, rating, ship, t, star, where, served, signedAt, by, byId, byKind }`,
    and one journal line of kind `crew`:
    `Killed in action: <name>, <role> of the <Ship>. <servedWords>. Her pod was destroyed
    by <the killer> off <body>.` Passengers: one line with the number. Each passage
    contract ended by `Missions.endQuietly` (no penalty). **No crime, no standing change,
    no `Outside.died`** (which costs reputation and standing): the kill is the killer's
    and nothing is booked to you. `G.handsTaken` stays set for the dead. An explosion at
    the pod; the record and the spec removed (`spec.dead = true`, `spec.killedBy = by`,
    spliced out; `killNpc` is not called, so nothing is spilled). One line said:
    `<Ship>'s pod is gone. <N> lost.`
  - `ShipPod.killerOf(G, spec) -> entry | null`: the most recent `G.lost` entry at this
    star whose `byId` is `spec.id`, or failing that whose `by` and `byKind` are the spec's
    name and kind (a hunter squad's id is made again at each dispatch,
    `hunters.js:154` and `:314`). The F4 contact row adds `  ·  killed <name> of the
    <Ship>` for such a ship, beside where a follower's row adds "on your wing".
  - The Fleet tab shows the roll, in both forms: a heading `THE LOST` and one line a
    person, newest first, `<name>, <role>  ·  <Ship>  ·  <by>`, as many as fit and then
    `and N more`. Nothing when the roll is empty. Lines wrap; they do not clip.

- [ ] **Step 1: Measure the line-up time.** `node tools/measure-wingfight.js lineup` runs,
  over 40 seeds and for each of three killers (naval hunter, Syndicate enforcer, squad),
  a scripted player who acts the moment the pod's call is made: a stock Talon with one
  `phpulse`, starting in formation distance of where the follower died and at her
  velocity, the pod on the orbit she died on (Task 6) and the killer where the fight left
  it. Script A turns and burns for the pod, matches it, cuts the engine and coasts into
  `Outside.PICKUP_KM`. Script B turns on the killer and fires until one hit lands. The
  script first prints the pod's speed relative to the player at the call for each seed: if
  that is not small beside what a Talon can cancel in the time, the pod is not where
  Task 6 says and the measurement stops there. It prints, per seed and killer, the seconds
  each script takes, and the distribution of the quicker of the two.
  **What decides it:** `LINEUP_S` is the 75th percentile of the quicker script, rounded up
  to the next 5 s. Three players in four who act at once are in time by one route or the
  other; one who does nothing is not. If script A is never the quicker, say so in the
  as-built note (reaching the pod is then a rescue after the fight, not during it).
- [ ] **Step 2: Write the failing tests** (append to `test/shippod.test.js`):

```js
check('a hunter came to kill', Pod.cameToKill({ kind: 'navy', hunter: true, faction: 'x' }));
check('so did the Syndicate\'s own', Pod.cameToKill({ kind: 'police', faction: 'outlaw' }));
check('and a faction that fires on you on sight', Pod.cameToKill({ kind: 'navy', faction: 'x', onSight: true }));
check('a pirate wants cargo', !Pod.cameToKill({ kind: 'pirate', faction: 'outlaw', onSight: true }));
check('the law wants an arrest', !Pod.cameToKill({ kind: 'police', faction: 'mirven' }));
/* The draw's only inputs are the system's seed, the pod's id and the killer's id, so the
 * sample is two hundred pod ids against one hunter. Two hundred, not forty: the test runs
 * on fixed seeds and either always passes or always fails, and at forty a fair 0.5 lands
 * outside 0.15 about one time in seventeen. At two hundred that is four standard
 * deviations. */
var n = 0, same = true, N = 200;
for (var sd = 0; sd < N; sd++) {
  var a = Pod.turnsOn(G.sys, 'pod|t-' + sd, hunterSpec), b = Pod.turnsOn(G.sys, 'pod|t-' + sd, hunterSpec);
  if (a) n++; if (a !== b) same = false;
}
check('whether one turns on a pod is a draw on the seed, the same every time', same);
check('and about the share the constant says', Math.abs(n / N - Pod.POD_FIRE_P) <= 0.15, n + ' of ' + N);
check('another system draws differently', (function () { var d = 0; for (var k = 0; k < N; k++) if (Pod.turnsOn({ seed: G.sys.seed + '|x' }, 'pod|t-' + k, hunterSpec) !== Pod.turnsOn(G.sys, 'pod|t-' + k, hunterSpec)) d++; return d > 0; })());
check('a pirate\'s kill never hunts the pod, on any seed', (function () { for (var k = 0; k < N; k++) if (Pod.turnsOn(G.sys, 'pod|t-' + k, { id: 'p', kind: 'pirate', faction: 'outlaw', onSight: true })) return false; return true; })());
check('a cast uses that draw and no other', castHunted.hunter === hunterSpec.id && Pod.turnsOn(G.sys, castHunted.id, hunterSpec) && castSpared.hunter === null && !Pod.turnsOn(G.sys, castSpared.id, hunterSpec));
/* A hunted pod, the hunter 8 km off and hostile. */
check('before the line-up time it is not fired on', /* frames to fireAt - 1 s */ ps.hullHp === ps.hullMax && !pod.called);
check('the line-up time is the measured one', pod.fireAt - pod.t0 === Pod.LINEUP_S && Pod.LINEUP_S % 5 === 0 && Pod.LINEUP_S > 0);
/* past it, until the first hit */
check('fired on, it makes its last call once', calls(/is firing on us\. 5 souls aboard/) === 1);
/* until it is gone */
var st0 = JSON.stringify(G.standing || {}), w0 = Combat.bountyTotal(G), rep0 = G.crewRep;
check('the pod destroyed: everyone aboard is on the roll', G.lost.length === 2 && G.lost[0].ship === 'Kestrel' && G.pods.length === 0);
check('each by name, with service and where they signed on',
      G.journal.filter(function (j) { return /^Killed in action: /.test(j.text); }).length === 2 &&
      /212 days aboard, signed on at Orysh Highport/.test(G.journal.filter(function (j) { return /^Killed in action: /.test(j.text); })[0].text));
check('the killer is named', G.lost[0].by === 'Black Wake' && /destroyed by the Black Wake/i.test(G.journal[G.journal.length - 2].text + G.journal[G.journal.length - 1].text));
check('no crime, no standing lost, nothing against your name with crews',
      Combat.bountyTotal(G) === w0 && JSON.stringify(G.standing || {}) === st0 && G.crewRep === rep0 && !G.pendingReport);
check('the passage aboard ended with no penalty', G.doneMissions[passage.id] && JSON.stringify(G.standing || {}) === st0);
check('the dead do not walk back into a hall', G.lost.every(function (e) { return !Crew.forHire(port, G.t + 400 * 86400).some(function (p) { return p.name === e.name; }); }));
check('the roll survives a save and a load', /* round trip */ G2.lost.length === 2 && G2.lost[0].by === 'Black Wake');
/* Saving them. Each: a hunted pod, its hunter a live hostile spec 8 km off, then one frame
 * for ShipPod.sync to look. */
check('kill the hunter in time: the hunt ends that frame and the pod lives',
      /* hunter.dead = true before fireAt; frames(1) */ pod3.hunter === null && Pod.specOf(G.sys, pod3).hullHp === Pod.specOf(G.sys, pod3).hullMax);
check('and nothing more is said of a ship already said to be destroyed', !T.said(/breaks off from Kestrel's pod|is gone: /));
check('it ends while you are docked too', /* G.ship.docked set, hunter.dead = true, frames(1) */ pod3b.hunter === null);
check('drive it off: the pod lives', /* hunter.mode = 'breakoff'; frames(1) */ pod4.hunter === null && T.said(/breaks off from Kestrel's pod/));
check('hit it yourself and it turns back on you', /* Combat.damageNpc(sys, G, hunter, 1, t, HOOKS); frames(1) */ pod5.hunter === null && T.said(/breaks off from Kestrel's pod/));
check('a hit from a ship on your wing draws its fire as yours does',
      /* Combat.damageNpc(sys, G, hunter, 1, t, HOOKS, null, null, sKes); frames(1) */ pod5b.hunter === null);
check('the hunter gone from this sky: the hunt is dropped, and said once',
      /* hunter spliced out of sys.patrols; frames(60) */ pod5c.hunter === null &&
      (G.msgLog || []).filter(function (l) { return /Black Wake is gone: Kestrel's pod is left alone/.test(String(l.text)); }).length === 1);
check('a hunter out of range of the pod goes on shooting at you',
      /* hunter 8 km from you and gun.range + 5 km from the pod, past fireAt */
      WF.aimAt(G.sys, G, hunter, Combat.NPC_DRIVER, G.t) === null && Combat.shootsAtYou(hunter));
check('in range it aims at the pod', /* hunter moved to 8 km from the pod */ WF.aimAt(G.sys, G, hunter, Combat.NPC_DRIVER, G.t) === Pod.specOf(G.sys, pod5d));
check('a pod nobody hunts is never fired on', /* 600 frames past LINEUP_S, pirate killer */ Pod.specOf(G.sys, pod6).hullHp === Pod.specOf(G.sys, pod6).hullMax);
/* A save and a load. The save holds the draw; the loaded sky has no such hunter in it. */
check('the save holds the draw as it was made', wire7.pods[0].hunter === pod7.hunter && wire7.pods[0].fireAt === pod7.fireAt);
check('loaded, the hunter is not in the sky: the hunt is dropped, never drawn again, and the pod is not fired on',
      /* restore, 600 frames past fireAt */ G2.pods[0].hunter === null && Pod.specOf(G2.sys, G2.pods[0]).hullHp === Pod.specOf(G2.sys, G2.pods[0]).hullMax);
/* Remembered. */
check('meeting that ship again, it is known', Pod.killerOf(G, { id: 'squad-9-0', name: 'Black Wake', kind: 'police' }).ship === 'Kestrel');
check('another ship is not', Pod.killerOf(G, { id: 'x', name: 'Scrag', kind: 'pirate' }) === null);
```

  Review Focus 5, second half. In `test/wingtab.test.js`, with a roll of three (one name
  40 characters long), in both seats at 760x640:

```js
check('the roll of the lost is on the Fleet tab', H.texts.indexOf('THE LOST') >= 0);
check('each name in full', G.lost.every(function (e) { return H.texts.join(' ').replace(/\s+/g, ' ').indexOf(e.name) >= 0; }));
check('with a roll too long for the frame it says how many more', /* 30 entries */ H.texts.some(function (s) { return /^and \d+ more$/.test(s); }));
check('with nobody lost the heading is not drawn', /* G.lost = [] */ H.texts.indexOf('THE LOST') < 0);
check('the F4 row of the ship that did it says so', H.texts.some(function (s) { return /killed .* of the Kestrel/.test(s); }));
check('the F4 row of a pod says how many and when the tender is due', H.texts.join(' ').replace(/\s+/g, ' ').indexOf(Pod.rowWords(G.pods[0], G.t)) >= 0);
```

  In `test/textoverlap.test.js`: set `G.lost` to that roll (the roll is career data and no
  frame removes it, so it can be set by hand) and add
  `page('760x640 fleet tab with a roll of the lost')` and
  `page('1280x720 fleet tab with a roll of the lost')` in each form, each after an `ok`
  that `THE LOST` and the 40-character name are in `H.texts`. And one flying F4 page at
  1100x640 with a pod cast beside you and a live spec in the sky that `killerOf` knows,
  after an `ok` that both rows' added words were drawn in full.
- [ ] **Step 3: Run them.** Expected: FAIL, `Pod.cameToKill` is not a function.
- [ ] **Step 4: Implement**, then look at the Fleet tab with a roll of three and of thirty
  at 760x640 in both seats.
- [ ] **Step 5: Run** `node test/shippod.test.js`, `node test/wingtab.test.js`,
  `node test/textoverlap.test.js`, `node test/newcareer.test.js`, then
  `node tools/run-tests.js combat`. Expected: exit 0.
- [ ] **Step 6: Commit**: "ShipPod: who fires on a pod and when, the last call, the roll of
  the lost".

---

### Task 8: She can be hit, breaks off, and can be lost

The guard comes off last, when everything a hit can lead to exists.

**Files:**
- Modify: `src/combat.js` (`damageNpc` 5152, `damageNpcBy` 5228), `src/wingfight.js`
  (`aimAt`, `onHit`, `lost`), `src/wing.js` (`sync` 563 and 589, `rescuer` 698),
  `tools/measure-wingfight.js`
- Modify: `test/wingplay.test.js` (section 5, lines 278 to 303), `test/wingfight.test.js`,
  `test/wingfightplay.test.js`, `test/wingfight-scenario.js`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - The guard at `combat.js:5152`: `if (spec && (spec.follower || spec.pod) && !by) return 0;`.
    Another ship's shot (`by`) now reaches her. The comment block above it is extended, not
    replaced: stage 1's reason, then what changed on 2026-12-28 and why your own fire is
    still excluded (the owner's concern, 2026-12-23, is a ship lost by accident).
  - `damageNpcBy`, for `spec.follower`, after shield, hull, `lastHitAt`, `lastHitBy` and
    `markImpact`: `WingFight.onHit(sys, G, spec, by, t, hooks); return;`. That return is
    the explicit handling of each path the map lists: no `addNpcHeat` (5241: she cannot
    cook, and a hull cooked by another ship is marked dead with no kill at all), no
    `Aggression.onNpcHit` (5246: its trader branch would have a Wren call for help, weigh
    surrender or dump cargo, and its last line would set her to chase), no skirmish clamp,
    no `driveHit` or `disableNpc` (5249: `Wing.sync` never clears `disabled`, so she would
    coast for good), no `beatenSurrender` (5250). One comment lists them.
  - `WingFight.onHit(sys, G, spec, by, t, hooks)`: writes `rec.hullHp` and `rec.shieldHp`;
    at `spec.hullHp <= 0` calls `lost`. Breaking off below `BREAK_HULL` is `assess`'s, next
    frame (Task 4), so it also catches damage from anything else.
  - `WingFight.aimAt(sys, G, sp, gun, t)`, in this order:
    1. `sp.lastHitBy`, when that is a live follower (`follower && live && !dead`) inside
       `gun.range` of `sp`;
    2. the pod `sp` hunts (`ShipPod.huntedBy`), when it is inside `gun.range` (Task 7);
    3. `null`: the shot is at you.
    An attacker answers whichever of you hit it last; your own hit sets its `lastHitBy` to
    null (Task 3) and its fire comes back to you. A follower who has not hit it is never
    aimed at, so one holding fire, unarmed or carrying passengers is left alone
    (Decision 5). **The range test is what keeps an attacker shooting**: once she has
    broken off to the stand-clear distance its `lastHitBy` is still her, and without the
    test it would fire at nobody, you included, until you hit it. **A follower who has
    broken off is still a target while she is in range** (Decision 14): standing clear is
    getting out of reach, and until she has, the way to save her is to hit the ship that
    is shooting at her. The follower comes before the pod, and there is no case where both
    apply for long: a hit from her after the loss ends the hunt (Task 7), as a hit from
    you does.
    `Aggression.fire` reaches her by the route it reaches any ship (`aimOf`, a `target` or
    `defendTarget` set by `onNpcHit` when she hits a ship that is not hostile to you, such
    as the trader of Task 3); with the guard off, those shots land too.
  - `WingFight.lost(sys, G, spec, by, t, hooks)`, in this order, and the order is the fix
    for Review Focus 1:
    1. `rec = recOf(G, spec)`; `spec.dead = true`; `spec.killedBy = by`.
    2. `delete rec.follow` and `Fleet.remove(G, rec.id)`: before anything else can run,
       there is no record to lift.
    3. `ShipPod.cast(G, sys, rec, { pos, vel }, by, t, hooks)`.
    4. An explosion (`G.explosions`, as `killNpc` pushes one) and `Sim.spawnDebris` with an
       empty salvage list: her cargo, her fit and whatever was in her craft bay are gone,
       and no canister is spilled.
    5. The spec dropped from `sys.patrols`, `sys._ships = null`.
    6. Said: `<Name> is lost, destroyed by <the killer>`. One journal line of kind `crew`.
    7. If the formation's keep-off was raised for her hull, it is left where it is.
  - `Wing.sync`: a follower spec with `dead` is dropped and its record is not lifted this
    frame or any other (`:563`, `:589`): the lift requires the record to be in `G.fleet`.
  - `Wing.rescuer`: `spec.live && !spec.dead` at `:702`. No test here can fail without it,
    because `lost` has removed the record before `rescuer` could be asked; it is kept as
    the second lock, for a spec marked dead by some path that is not `lost`.

- [ ] **Step 1: Measure what breaking off is worth** (Decision 14).
  `node tools/measure-wingfight.js breakoff` runs, over 40 seeds and for each NPC gun table
  that can be fired at her, a Talon and a Mule on your wing breaking off at 39 % hull from
  an attacker 6 km away that she hit last, twice: with you doing nothing, and with a
  scripted player who hits the attacker with a `phpulse` as soon as she calls that she
  stands clear. It prints, per gun and hull, how many of the 40 reach the stand-clear
  distance alive each way, and the median seconds to get there. **What it decides:**
  nothing in the code. It is the figure the owner needs to judge Decision 14, and it goes
  in the as-built note beside it. If with a player who acts fewer than half survive any
  gun, say so first in the list for the owner.

- [ ] **Step 2: Rewrite the stage 1 tests that pinned immunity.** In
  `test/wingplay.test.js` section 5 (heading at :278). Keep :279 to :295 as they are: a
  pirate that has not been hit by her still does not take her for a target, and she is
  still unhurt, because the aim rule needs her to have hit it. Retitle the section
  "other ships and her". Replace :296 to :301 with:

```js
/* Another ship's shot now lands (stage 2, 2026-12-28): shield first, then hull. */
var sh0 = sp.shieldHp, hpA = sp.hullHp;
Combat.damageNpc(G.sys, G, sp, 60, G.t, HOOKS, null, null, pir);
frames(2);
check('a hit from another ship hurts her', sp.hullHp + sp.shieldHp < hpA + sh0 && !sp.dead, sp.hullHp);
check('and her record knows', rec.hullHp === sp.hullHp && rec.shieldHp === sp.shieldHp);
check('it does not turn her on the one who fired: she never starts a fight', sp.mode === 'formation' && !sp.target && !sp.defendTarget && !sp.hostileToPlayer);
check('nor disable her, nor have her strike', !sp.disabled && !sp.surrendered && !sp.surrenderWeighed && !(sp.driveDmg > 0));
check('nor heat her', !(sp.heat > 0) && sp.heatBy === undefined);
check('she is still a ship in formation', sp.mode === 'formation' && !!sp.live);
var hpB = sp.hullHp, shB = sp.shieldHp;
Combat.damageNpc(G.sys, G, sp, 40, G.t, HOOKS);
check('your own shot still does nothing', sp.hullHp === hpB && sp.shieldHp === shB, sp.hullHp + ' was ' + hpB);
sp.hullHp = sp.hullMax; rec.hullHp = sp.hullMax;
```

  The checks at :250 to :274 (your guns, blast, rocket, missile lock, no crime) stay
  untouched and must still pass.
- [ ] **Step 3: Write the failing tests.** Rules, in `test/wingfight.test.js`:

```js
var hunter = ship('h-1', 'navy', 'x', 'Black Wake'); hunter.hunter = true; hunter.hostileToPlayer = true; hunter.onSight = true;
var DRV = Combat.NPC_DRIVER;                                  // the gun a hunter fires
check('an attacker she has not hit aims at you', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
Combat.damageNpc(G.sys, G, hunter, 1, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
check('one she hit last aims at her', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
var posH = hunter.live.pos; hunter.live.pos = V.addScaled(sp.live.pos, G.ship.fwd, DRV.range + 5);
check('out of its gun\'s range of her, its fire is yours again: it never falls silent',
      WF.aimAt(G.sys, G, hunter, DRV, G.t) === null && Combat.shootsAtYou(hunter));
hunter.live.pos = posH;
kes.follow.fight = { id: hunter.id, state: 'clear', why: 'hull at 39 %', vs: 'the Black Wake', broke: true };
check('broken off but still in range, she is still its target (Decision 14)', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
delete kes.follow.fight;
/* A pod it hunts is in range as well: the ship that hit it comes first. */
var hp = huntedPodBy(hunter);       // a pod in range, t0 a minute ago, hunter and fireAt set by hand, past fireAt
check('a follower who hit it comes before a pod it hunts', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
frames(1);
check('and her hit, after the loss, has ended that hunt', hp.hunter === null);
global.ShipPod.remove(G, hp);
Combat.damageNpc(G.sys, G, hunter, 1, G.t, HOOKS);
check('hit it yourself and its fire comes back to you', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
/* A Wren hit by a pirate takes none of a shuttle's answers. */
var sw = flyingSpec(wren);
Combat.damageNpc(G.sys, G, sw, 5, G.t, HOOKS, null, null, pir);
check('a Wren on your wing does not call for help, run or strike', !sw.callSent && sw.mode === 'formation' && !sw.disabled && !sw.threat);
/* Review Focus 1. */
var id = kes.id, names = kes.crew.map(function (p) { return p.name; });
Combat.damageNpc(G.sys, G, sp, 99999, G.t, HOOKS, null, null, hunter);
check('at no hull she is gone from the fleet', !global.Fleet.byId(G, id) && sp.dead);
check('in the same call, before any frame', G.pods.length === 1 && G.pods[0].people.map(function (p) { return p.name; }).join() === names.join());
var wire = JSON.parse(JSON.stringify(global.Save.snapshot(G)));
check('a save made that instant has no such ship', !wire.fleet.some(function (r) { return r.id === id; }) && wire.pods.length === 1);
var lifted = false;
for (var f = 0; f < 120; f++) { H.frame(16); if (G.sys.patrols.some(function (o) { return o.follower && o.fleetId === id; })) lifted = true; }
check('she is never lifted again', !lifted);
check('loading that save does not bring her back', /* restore, 60 frames */ !G2.sys.patrols.some(function (o) { return o.follower; }) && G2.fleet.every(function (r) { return r.id !== id; }));
check('no wreck to loot: nothing spilled', (G.sys.canisters || []).length === cans0);
check('it was said, and written', T.said(/Kestrel is lost, destroyed by the Black Wake/) && /Kestrel/.test(G.journal[G.journal.length - 1].text));
check('nobody is left for your own pod to board', Wing.rescuer(G, G.sys, G.t) === null);
var ghost = flyingSpec(park('talon', 'Ghost')); ghost.dead = true;
check('a spec marked dead is no rescuer either', Wing.rescuer(G, G.sys, G.t) === null);
ghost.dead = false; /* Ghost held and removed */
check('the others on your wing fly on in their places', /* second follower, 60 s */ Wing.outOfPlaceKm(G, spB) < 0.1);
```

  Play, in `test/wingfightplay.test.js` (a naval hunter that has hit you, Kestrel fighting):

```js
/* until the hunter has been hit by her */
check('the ship she hits shoots back at her', sp.hullHp + sp.shieldHp < full, sp.hullHp);
/* Seeded: in two fresh processes, as Task 5's is, and for the same reason. */
var hurt = function () { return require('child_process').execFileSync(process.execPath,
             [require('path').join(__dirname, 'wingfight-scenario.js'), 'hurt'], { encoding: 'utf8' }); };
var hurtA = hurt(), hurtB = hurt();
check('seeded: the same fight twice hurts her the same', hurtA === hurtB && JSON.parse(hurtA).hits.length > 0, hurtA);
/* her hull set to 39 %, one frame */
check('under 40 % she breaks off and stands clear, and says so', kes.follow.fight.state === 'clear' && T.said(/Kestrel stands clear: hull at 39 %/));
check('and stops firing', (seconds(5, { hold: [hunter, 6] }), kes.shots === shotsThen));
/* you hit the hunter; 60 s */
check('standing clear she is not shot at once you have hit the hunter', sp.hullHp === hpThen);
check('and its guns are on you', WF.aimAt(G.sys, G, hunter, Combat.NPC_DRIVER, G.t) === null && Combat.shootsAtYou(hunter));
```

  `test/wingfight-scenario.js` gains `hurt`: Kestrel fighting a naval hunter you have fired
  on, held 6 km off, the hunter named by hand as the ship that last hit you, 30 s. It
  prints `{ hits: [[frame, hull, shield], ...] }`, one entry each time her hull or shield
  falls. Your own hull is topped up each frame, so the unseeded roll of a shot at you
  changes nothing it prints.

- [ ] **Step 4: Run them.** `node test/wingplay.test.js`: FAIL at "a hit from another ship
  hurts her" (the guard still returns 0). The others FAIL at their first new check.
- [ ] **Step 5: Implement**: `onHit` and `lost` first, then the `damageNpcBy` branch, then
  `aimAt`, then the guard, then `wing.js`.
- [ ] **Step 6: Run** `node test/wingplay.test.js`, `node test/wingfight.test.js`,
  `node test/wingfightplay.test.js`, `node test/wingtab.test.js` (its sections 7 and 8
  board a follower from your own pod), then `node tools/run-tests.js ships` and
  `node tools/run-tests.js combat`. Expected: exit 0.
- [ ] **Step 7: Commit**: "Wing: another ship's fire reaches her; below 40 % she breaks
  off; lost, she leaves a pod and no record".

---

### Task 9: The whole thing played, the changelog, the spec, the groups

**Files:**
- Modify: `test/wingfightplay.test.js`
- Modify: `CHANGELOG.md` (under `## Unreleased`, line 41)
- Modify: `docs/superpowers/specs/2026-12-23-fleet-follow-me-design.md` (append "Stage 2 as
  built (2026-12-28)" after "Stage 1 as built", before "Later ideas")

- [ ] **Step 1: The end-to-end play tests** (append to `test/wingfightplay.test.js`; each is
  one career flown under `test/headless-boot.js` from the dock, no rule called directly):

```js
console.log('\nA. a pirate attacks you; she fights; it dies');
check('she lifts with you, in her slot, saying nothing of a fight', !kes.follow.fight);
check('the pirate hits you and she is fighting it', kes.follow.fight.state === 'fighting' && /Scrag/.test(kes.follow.fight.vs));
check('the Fleet tab says so', H.texts.some(function (s) { return /^fighting the Scrag/.test(s.trim()); }));
check('F4, raising her bridge, says so', T.said(/fighting the Scrag/));
check('the pirate is destroyed and it is her kill, in your journal', pir.dead && pir.killedBy && pir.killedBy.follower);
check('she rejoins', !kes.follow.fight && Wing.outOfPlaceKm(G, Wing.specOf(G.sys, kes)) < 0.1);
check('you dock: she berths with her hull and shield as the fight left them', kes.hullHp === hullThen && kes.shieldHp === shieldThen);

console.log('\nB. passengers aboard her');
check('she stands clear of the same fight and never fires', kes.follow.fight.state === 'clear' && kes.shots === shots0);

console.log('\nC. she is lost to a hunter, and you reach the pod');
check('the ship is gone and the pod is in the sky', !global.Fleet.byId(G, id) && !!global.ShipPod.specOf(G.sys, G.pods[0]));
check('its call named her people', T.said(/Kestrel's pod is away: /));
check('you kill the hunter inside the line-up time and coast to the pod', G.pods.length === 0);
check('her crew are on your ship and nobody is on the roll', G.ship.crew.length === crew0 + 2 && G.lost.length === 0);

console.log('\nD. she is lost and you do nothing');
check('the last call comes as it is fired on', T.said(/is firing on us/));
check('everyone aboard is on the roll, by name', G.lost.length === 2);
check('and you are charged with nothing', Combat.bountyTotal(G) === w0 && JSON.stringify(G.standing || {}) === st0);
check('the Fleet tab shows the roll', H.texts.indexOf('THE LOST') >= 0);

console.log('\nE. she is lost to a pirate and you fly on');
check('the pirate leaves the pod alone', G.pods[0].hunter === null);
check('you jump away; a day on, a tender has landed them', G.pods.length === 0 && G.ashore.length === 2);
check('back at that port they are on the hiring list', global.Crew.forHire(port, G.t).some(function (p) { return p.id === G.ashore[0].person.id; }));

console.log('\nF. a save in the middle of each');
check('saved while she fights and loaded: she is on your wing with no fight, and takes it up when you are hit again', okF);
check('saved with a pod hunted and loaded: its hunter is not in the loaded sky, the hunt is dropped and said, and the pod is not fired on', okG);
check('all of it on save version 6', wire.v === 6);

console.log('\nG. the fight ends without a shot');
check('you dock mid-fight: she stops firing, the tab says nothing of a fight, and she flies in and berths', okDock);
check('you go to cruise mid-fight: the tab says nothing of a fight for the crossing', okCruise);
check('you jump mid-fight: a second ship waiting at the far star takes up no fight there', okJump && G.hitBy === null && G.lockFiredOn === null);
check('through all of A to G your own ship was never destroyed by a fight a section left running', deaths === 0);
```

- [ ] **Step 2: Run it.** `node test/wingfightplay.test.js`. Expected: all pass. A failure
  here is a finding: systematic-debugging, a failing rule test first, then the fix.
- [ ] **Step 3: CHANGELOG**, under `## Unreleased`, headed
  `### Added (2026-12-28, Follow me: a ship on your wing fights beside you)`, in the file's
  own voice and player-facing: she fires the guns fitted to her at the ship that hits you;
  when she fights and when she stands clear, with the words the tab uses; what she will
  not do (start a fight, fire on the law before you, fight with passengers aboard); that
  other ships can now hurt and destroy her and your own weapons still cannot; what a loss
  is (ship, cargo and fit gone, one pod); how to save her people, what a tender does, and
  what the roll is; that what she does is booked to you. Then what is not here (missiles).
  **Saves:** state that older saves load unchanged, the save version is still 6, and a
  save made by this build opens in the build before it with the new lists ignored.
- [ ] **Step 4: The spec.** Append "Stage 2 as built (2026-12-28)". One bullet for each of
  the sixteen decisions above as it was actually built, each measured number with the
  table's headline figures and the rule that chose it (`STAND_CLEAR_KM`, the pod's hull
  points, `LINEUP_S`), what Task 1's table showed about how often an armed follower can be
  out-gunned and about the police figure, and Task 8's break-off table. Three places where
  the build and the spec's wording differ are reconciled there in a line each:
  - **The draws.** Section 8 says the pod draw comes "from the combat stream" and the
    Constraints say combat rolls use the streams combat already uses. No shared combat
    stream exists in the code. Every new draw is a forked substream of the system's seed
    under its own label (`WingFight.roll`), which is what the house rule asks.
  - **A fight that starts by your fire** is known when your shot hits: a hit is the only
    place the game knows which ship a shot of yours was at.
  - **The stand-clear distance** is sized by guns alone in this stage; stage 3 measures it
    again with missile reach.

  Then a list headed "For the owner to check". Each item says what was built, what the
  other reading is, and what it would take to change:
  1. `POD_FIRE_P`, first value 0.5.
  2. "A faction at war" is read as `onSight`; so lawful police of a faction whose standing
     with you has fallen to hostile do turn on pods, though the spec says the law does not.
  3. A naval hunter is the law for the hold-fire rule and one who came to kill for the pod.
  4. She fights from her slot and does not close on a target.
  5. Whom other ships shoot (Decision 5): only a follower who hit them last. The spec says
     other ships can target her as they target any ship; as built, a follower who is
     unarmed, carrying passengers, holding fire or has not landed a hit cannot be hit or
     lost, and stage 1's pin that a pirate never takes her for prey stays.
  6. Breaking off protects by distance (Decision 14), with Task 8's table of how often
     she gets clear.
  7. The law is asked a ship at a time (Decision 12): after you fire on one cutter she
     still holds fire on a second that is shooting at you, until you hit that one.
  8. Passengers are carried by number, not by name (Decision 9).
  9. Passengers a tender lands: passage ended, no fee, no penalty (Decision 11).
  10. No tender at a star with no port that has a hiring hall (Decision 13).
  11. Passengers there is no seat for stay in the pod (Decision 15).
  12. Freight she carried follows the lost-hull rule (Decision 8).
  13. Her shield stays down for as long as she is parked: nothing refills a berthed ship's
      shield, so one stowed with it down lifts with it down.
  14. While you are docked or landed nothing fires on a pod, because no NPC fires at all.
  15. One thing found and left: two fleet ships of one hull, parked in the same instant
      with the same number of fitted items, are given the same record id (`fleet.js:60`).
      It is older than this work and is not mended here; a pod's id and her shot labels
      are built on that id.

  No quotation of the owner; her rulings are restated in plain prose with their dates.
- [ ] **Step 5: Lint.** `npm run lint`. Expected: clean.
- [ ] **Step 6: The affected groups, one at a time**, in this order: `ships`, `combat`,
  `view`, `core`, `economy`, `story` (background, `timeout: 7200000`, never two at once, no
  edits in the worktree while one runs). Expected: exit 0 for each. `transfer`, `berths`,
  `render`, `ground` and `design` are run once at the end for a clean bill, not because
  this stage touches them (`render` is touched by the hull assignment in Task 6).
- [ ] **Step 7: Look at it.** In the pre-installed Chromium on the built tree: park an
  armed second ship, Follow me, undock, and pick a fight. Screenshots of the Fleet tab in
  both seats while she fights and while she stands clear, of her firing from the chase
  camera, of the pod, and of the Fleet tab with a roll. Look at each. A beam from the wrong
  place, a pod drawn as a courier, or a clipped reason is a failure of this task.
- [ ] **Step 8: Commit, push, draft PR** against master with the per-group results, the
  measured tables and the list for the owner. Do not merge: merging needs her ask.
