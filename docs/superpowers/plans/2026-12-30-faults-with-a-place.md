# Faults With a Place (slice 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every loss of system health on the player's ship exists at a spot aboard that can be walked to, seen, mended by hand, and read off the repair console.

**Architecture:** A new pure module, `src/faults.js`, keeps `ship.faults` in step with `ship.sys` by reconciling the two after anything changes health (`Faults.sync`). `systems.js` is not edited: it stays the one figure combat, power and the yard read. `main.js` calls `sync` once a frame, turns faults into things the walk can use, and draws them at the console; `save.js` carries them.

**Tech Stack:** Plain JS IIFE modules on `window`, the same files under node via `module.exports`. No framework. Tests are `node test/<name>.test.js`.

**Spec:** `docs/superpowers/specs/2026-12-30-faults-and-pressure-doors-design.md`, Part 1 and "Old saves". Parts 2 to 4 are later plans.

## Global Constraints

- Save version stays **6**. New fields only, defaulted on load.
- `systems.js` promises every effect is exactly 1 on a whole ship with balanced power. A ship with no missing health must have no faults and behave as before.
- Live dice take an injectable `rnd` defaulting to `Math.random`. Anything that must repeat (loading an old save) uses its own forked seeded stream.
- A save file is input from a stranger: validate every field of `faults` on load; never put fault text in `innerHTML`.
- Refusals carry reasons, in words.
- No number below marked **measure** is chosen without the measurement step that precedes it.
- Run single test files only, one at a time: `node test/<name>.test.js`. Lint is `npm run lint`.
- Comments explain why and keep their history. Never quote the owner word for word. No network calls.
- A new test file must be added to a group in `tools/run-tests.js`. A new source file needs its `<script>` tag in `index.html` beside `src/systems.js`, and must pass `test/release.test.js`, `test/offline.test.js` and `test/packed-browser.test.js`.
- NPC ships and fleet ships the player is not aboard are untouched.

## One decision this plan makes beyond the spec

The spec says a fault mended in the field keeps a small remainder. Today's field cap is per **system** (`FIELD_CAP = 0.7`): a system at 0.8 cannot be field-patched at all, which would leave most marks on the wall unmendable. So by hand the cap is per **fault**: a fault can be mended down to `REMAIN = 1 - FIELD_CAP` (0.3) of its original loss, and no further. The console is unchanged and still stops the system at 0.7. Mending by hand therefore recovers more than the console as well as faster. The owner has been told.

## File structure

| File | Responsibility |
|---|---|
| `src/faults.js` (new) | Fault records, the reconcile rule, placement on a deck plan, mending, save packing. Pure and headless. |
| `src/main.js` | Calls `sync` each frame; says where; makes faults usable on foot; the console list. |
| `src/save.js` | Packs and restores `faults`. |
| `src/shipdeck.js` / `src/render.js` | The mark on the wall. |
| `test/faults.test.js` (new) | The module alone. |
| `test/faultwalk.test.js` (new) | A play test through `test/headless-boot.js`. |

## Review Focus

1. **Damage with no deck plan to hand** (in the seat before any walk, or a hull with no interior): the fault is recorded unplaced and placed at the next `sync` that has a plan. Nothing throws. Test in Task 2.
2. **A hostile or damaged save**: `faults` not an array, a `loss` of `NaN` or 50, an unknown `sys`, ten thousand entries. Bad entries are dropped, the rest clamped, and `sync` restores the rule. Test in Task 4.
3. **The hull changes under the faults** (a new ship bought): rooms named in old faults no longer exist. They are re-placed, not lost. Test in Task 2.
4. **Health raised by something this module did not do** (yard, console, `setHealth`): faults shrink to match, never below zero; a full system has none. Test in Task 1.
5. **A very large time step while mending** (time acceleration): the fault stops exactly at its remainder; health never passes 1. Test in Task 3.

---

### Task 1: Fault records and the reconcile rule

**Files:**
- Create: `src/faults.js`
- Test: `test/faults.test.js` (add to the `ships` group in `tools/run-tests.js`)
- Modify: `index.html` (script tag after `src/systems.js`)

**Interfaces:**
- Consumes: `ShipSystems.SYSTEMS`, `ShipSystems.health(ship, id)`, `ShipSystems.FIELD_CAP`.
- Produces:
  - `Faults.list(ship[, sysId]) -> fault[]`, where a fault is `{ id: string, sys: string, loss: number, loss0: number, kind: 'strike'|'hit'|'wear'|'breach', found: boolean, room: string|null, deck: string|null, x: number, z: number }`
  - `Faults.sync(ship, plan, opts) -> { added: fault[], cleared: string[] }`; `opts` is `{ rnd?: () => number, kind?: string }`; `plan` may be `null`
  - `Faults.missing(ship, sysId) -> number` (sum of `loss` for that system)
  - `Faults.EPS = 1e-6`, `Faults.REMAIN = 1 - ShipSystems.FIELD_CAP`

The rule `sync` enforces, per system, with `gap = (1 - health) - missing`:
- `gap > EPS`: add one fault with `loss = loss0 = gap`, `kind = opts.kind || 'strike'`, `found = true`, unplaced.
- `gap < -EPS`: shrink that system's faults in proportion to their `loss` until the sum matches; remove any fault whose `loss` falls under `EPS` and report its id in `cleared`.
- Fault ids are `sys + '-' + n` with `n` counting up per ship (`ship.faultSeq`), so they are stable and never reused.

- [ ] **Step 1: Write the failing tests** in `test/faults.test.js`, in the style of `test/systems.test.js` (`check(name, ok, detail)`, a final `N passed, M failed` line, non-zero exit on failure):
  - a whole ship: `sync` adds nothing, `list` is empty, and `ship.faults` is left absent or empty
  - `ShipSystems.damage(ship, 'reactor', 0.25)` then `sync`: one fault, `sys` `'reactor'`, `loss` 0.25 within `EPS`, `kind` `'strike'`
  - a second `damage` of 0.1 then `sync` with `{ kind: 'hit' }`: two faults, `missing` 0.35, the new one `kind` `'hit'`
  - `ShipSystems.setHealth(ship, 'reactor', 0.9)` then `sync`: `missing` 0.1, both faults shrunk in the ratio 25:10
  - `ShipSystems.yardRepair(ship)` then `sync`: no faults, both ids in `cleared`
  - after every step above, for all five systems: `Math.abs((1 - health) - missing) < 1e-6`
  - ids are never reused after a clear
- [ ] **Step 2: Run** `node test/faults.test.js`. Expected: fails, `Cannot find module '../src/faults.js'`.
- [ ] **Step 3: Implement** `src/faults.js` with the interface above, the header comment giving the why (the spec's "place" argument) and the date. Export on `global.Faults` and `module.exports`, requiring `./systems.js` headless the way `shipdeck.js` requires `navaldeck.js`.
- [ ] **Step 4: Run** `node test/faults.test.js`. Expected: all pass.
- [ ] **Step 5: Register and check**: add the test to `ships` in `tools/run-tests.js`, the script tag to `index.html`; run `npm run lint`, `node test/release.test.js`, `node test/offline.test.js`. Expected: clean, all pass.
- [ ] **Step 6: Commit** `src/faults.js test/faults.test.js tools/run-tests.js index.html`.

### Task 2: Where a fault goes

**Files:**
- Modify: `src/faults.js`
- Test: `test/faults.test.js`

**Interfaces:**
- Consumes: a deck plan as `Render.shipInterior(hull).plan` returns it: `rooms[]` (`id`, `kind`, `x0 x1 z0 z1`, `deck`), `doors[]` (`a`, `b`, `axis`, `at`, `w`), `items[]` (`x`, `z`, `deck`), and `plan.decks` on multi-deck hulls.
- Produces:
  - `Faults.place(plan, sysId, rnd) -> { room, deck, x, z } | null`
  - `sync` places every unplaced fault, and every fault whose `room` is not in `plan`, when `plan` is given
  - `Faults.where(fault, plan) -> string`, the room's label and deck in words, or `'not yet found aboard'` when unplaced

Placement rule: candidate rooms for a system are those whose `kind` or `id` names it (life support: `lifesupport`; reactor and drive: the reactor and engine rooms where the hull has them; shields and weapons: the room holding that station's console). With no candidate, any passage; with no passage, any room. Within the room: against a wall, at least 0.6 m from every door opening and every item, on that room's own deck. `rnd` picks among valid spots.

- [ ] **Step 1: Write the failing tests**:
  - for **every hull id** in `Combat.HULLS` (and one custom hull from `test/customhull.test.js`'s fixture): place 20 faults per system with a seeded `rnd`; each is inside a room of the plan, at least 0.6 m from every door and item, and `Walk.standable` there or within 0.5 m of a standable point
  - a life-support fault lands in a `lifesupport` room on every hull that has one
  - `sync(ship, null)` after damage leaves the fault with `room === null` and does not throw; a later `sync(ship, plan)` places it (Review Focus 1)
  - a ship with placed faults given another hull's plan: every fault ends in a room of the new plan, `loss` unchanged (Review Focus 3)
  - a hull whose `shipInterior` is `null`: `place` returns `null`, `where` says `'not yet found aboard'`
- [ ] **Step 2: Run** `node test/faults.test.js`. Expected: the new checks fail.
- [ ] **Step 3: Implement** `place`, `where`, and placement inside `sync`.
- [ ] **Step 4: Run** `node test/faults.test.js`. Expected: all pass. Note the time it takes; if the every-hull loop is over 20 s, cut the per-system count, not the hull list.
- [ ] **Step 5: Commit**.

### Task 3: Mending by hand

**Files:**
- Modify: `src/faults.js`
- Test: `test/faults.test.js`

**Interfaces:**
- Consumes: `ShipSystems.engineers(ship)`, `ShipSystems.sysMul(ship)`, `ShipSystems.REPAIR_RATE`, `ShipSystems.fit(ship)`.
- Produces:
  - `Faults.mendRefusal(ship, id) -> string | null`
  - `Faults.mend(ship, id, dt) -> { ok: boolean, why?: string, done: boolean, loss: number }`; raises `ship.sys[fault.sys]` by what it takes off the fault
  - `Faults.mendEta(ship, id) -> number` (game seconds)
  - `Faults.HAND_RATE` (per game second, before the engineer and power multipliers)

Refusals, in these words: unknown id, `'no such fault'`; at its remainder, `'patched as far as hands can take it — a yard does the rest'`.

- [ ] **Step 1: Measure before choosing `HAND_RATE`.** Write `tools/measure-faults.js` (kept in the repo, not a test): over 2,000 seeded dust strikes and 2,000 combat hits from `ShipSystems.travel` / `hullDamage`, print the distribution of loss per fault (median, 90th, worst) and what the console takes for the same repair at balanced power with 0 and 1 engineer. Choose `HAND_RATE` so the **median** fault takes 60 to 120 game seconds by hand with no engineer. Record the printed figures and the chosen value in the comment above `HAND_RATE`.
- [ ] **Step 2: Write the failing tests**:
  - a fault of `loss0` 0.2 mended in small steps ends at `loss` 0.06 (`REMAIN * loss0`) within `EPS`, `done` true, and system health rose by 0.14
  - one call with `dt = 1e7` ends at the same figures; health never exceeds 1 (Review Focus 5)
  - a further `mend` refuses with the remainder words and changes nothing
  - one engineer makes `mendEta` shorter than none; more power to subsystems makes it shorter still
  - mending a reactor fault calls through to a state where `ShipSystems.pipsAvailable` has recovered
  - after any mend, the Task 1 rule still holds for all five systems
- [ ] **Step 3: Run** to see them fail, **implement**, **run** to see them pass.
- [ ] **Step 4: Commit** `src/faults.js test/faults.test.js tools/measure-faults.js`.

### Task 4: Saves

**Files:**
- Modify: `src/faults.js`, `src/save.js` (beside the `sys` / `air` / `repairJob` lines in both the pack and the restore)
- Test: `test/faults.test.js`; run `test/save.test.js` if present, else the save checks in `test/self.test.js`

**Interfaces:**
- Produces:
  - `Faults.pack(ship) -> object[] | null`
  - `Faults.unpack(ship, data)`; validates, then leaves `ship.faults` and `ship.faultSeq` set
  - `Faults.seeded(ship) -> () => number`, a stream forked as `'faults:' + (ship.shipName || ship.hullId)`

Validation on `unpack`: not an array means none; at most 64 entries kept; each needs a `sys` in `ShipSystems.BY_ID`, a finite `loss` in `(0, 1]`, a finite `loss0 >= loss` (else `loss0 = loss`); `kind` outside the four becomes `'strike'`; `room`/`deck` kept only if strings under 64 characters; `x`/`z` finite or the fault is unplaced.

- [ ] **Step 1: Write the failing tests**:
  - pack then unpack gives the same list
  - an old save (systems below 1, no `faults`): `unpack(ship, undefined)` then `sync(ship, plan, { rnd: Faults.seeded(ship) })` gives one found fault per damaged system; doing it twice from scratch gives identical positions
  - each hostile input in Review Focus 2 leaves a valid list, and `sync` restores the rule
  - `Save.VERSION` (or however `save.js` names it) is still 6
- [ ] **Step 2: Run** to see them fail, **implement** in `faults.js` and `save.js` with the additive-field comment in the house style, **run** to see them pass, plus the existing save tests.
- [ ] **Step 3: Commit**.

### Task 5: The game knows where

**Files:**
- Modify: `src/main.js` (`stepShipSystems`, `systemsChanged`, `walkUse`, where `G.walk` is started for the player's own ship, the damage lines)
- Test: `test/faultwalk.test.js` (new, through `test/headless-boot.js`, **not** `H.lazy`; add to `ships`)

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces in `main.js`:
  - `ownPlan()`: the player's own ship's whole plan (all decks) whether or not she is on foot, cached per hull id, `null` if the hull has no interior
  - a walk item per placed, unmended-to-remainder fault on the deck being walked: `{ kind: 'fault', fault: <id>, x, z, deck, label }`, present only on the player's own ship (never while `G.aboard`)

Behaviour:
- `stepShipSystems` calls `Faults.sync(G.ship, ownPlan(), ...)` once after `SS.step`, and after load with `Faults.seeded`.
- The three damage lines (micrometeoroid, radiation upset, combat hit) end with the fault's `Faults.where(...)`.
- Holding the use key at a fault mends it (`walkUse(held)` already receives `held`); the label under the crosshair reads the fault's name, what is left, and the time to go; on release it stops. At the remainder the label is the refusal.
- A finished mend says so once, with the system's new percentage, and adds a journal line as the existing repair does.

- [ ] **Step 1: Write the failing play test**: boot, `ShipSystems.damage(G.ship, 'lifesupport', 0.3)`, one frame; the fault is placed; stand the player at it (`G.walk.x/z`); `H.texts` shows its label; hold the use key for frames until `done`; system health rose by `0.3 * (1 - REMAIN)`; the label then shows the refusal; no fault items exist while `G.aboard` is set to another ship.
- [ ] **Step 2: Run** `node test/faultwalk.test.js`. Expected: fails.
- [ ] **Step 3: Implement.** Cost the per-frame `sync` on a ship with 20 faults with `process.hrtime` in the test and print it; it must be under 0.05 ms.
- [ ] **Step 4: Run** `node test/faultwalk.test.js`, then `node test/systems.test.js`, `node test/tutorialfleet.test.js`, `node test/crewstation.test.js`. Expected: all pass.
- [ ] **Step 5: Commit**.

### Task 6: The console lists them

**Files:**
- Modify: `src/main.js` (`drawLsConsole`, the console's key handler)
- Test: `test/faultwalk.test.js`

- [ ] **Step 1: Write the failing checks**: with two reactor faults and none elsewhere, the open console's `H.texts` include each fault's name with its room and deck under the reactor's row; a whole system shows no fault rows; with eight faults the panel still fits its height (`H.textBoxes` all inside the panel rectangle), showing the largest and a count of the rest.
- [ ] **Step 2: Run** to see them fail, **implement** (rows under each system, indented, in the existing font and colours; the panel grows up to the window height, then summarises), **run** to see them pass along with `node test/textoverlap.test.js`.
- [ ] **Step 3: Commit**.

### Task 7: The mark on the wall

**Files:**
- Modify: `src/shipdeck.js` (a mesh per fault kind), `src/render.js` (drawn with the room), `src/main.js` (hands the list over)
- Test: `test/render.test.js` or `test/shipdeck.test.js`, whichever already covers interior item meshes

**Interfaces:**
- Produces: `ShipDeck.faultMark(kind, at) -> mesh` in ship-local metres, on the wall nearest `at`; the 2D fallback (`Walk.draw`) draws a small marker at the same spot.

- [ ] **Step 1: Write the failing checks**: a mark's vertices lie within 5 cm of a wall of its room and inside the room's box; each kind gives a different mesh; no fault means no extra draw call.
- [ ] **Step 2: Implement**, following how an existing small interior item is meshed and drawn.
- [ ] **Step 3: Run** the chosen test file and `node test/render.test.js`.
- [ ] **Step 4: Look at it.** Tests are blind to layout. Launch the game in the pre-installed headless Chromium, damage a system from the console, walk to the fault, and take a screenshot of each kind and of the console list. Check each is visible from the door, not buried in a wall, and not mistaken for a control. Send the screenshots to the owner.
- [ ] **Step 5: Commit**.

### Task 8: Written down

**Files:**
- Modify: `CHANGELOG.md` (Unreleased, with a **Saves** line: unaffected, version 6), `PLAN.md` (a Status row), `FLIGHT-CARD.md` (hold the use key at a fault), the spec (mark Part 1 built, and record the per-fault remainder)

- [ ] **Step 1: Write the entries.**
- [ ] **Step 2: Run** `npm run lint`, `node test/release.test.js`, `node test/offline.test.js`, `node test/packed-browser.test.js`, `node test/faults.test.js`, `node test/faultwalk.test.js`.
- [ ] **Step 3: Commit**, push, open the pull request.
