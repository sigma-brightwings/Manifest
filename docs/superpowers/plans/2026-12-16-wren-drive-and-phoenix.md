# Wren's Drive and Wren's Phoenix: Build Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** draft for Astra to read. Nothing built. Spoils the whole hunt.

**Goal:** A late-game hunt for ten lost pieces of Wren Okafor's slipspace drive, ending in one unique ship, Wren's Phoenix, that can go into slipspace anywhere and come out anywhere, and that her pilot can build into whatever their career needs.

**Architecture:** Three new modules that own no other module's state: `ruins.js` (where the sites are; pure function of the galaxy seed), `pax.js` (the Pax Scientifica as a buyer and a rival) and `wren.js` (the pieces, leads, bonuses and the ship). Everything the player has changed lives in one saved object, `G.wren`. The Phoenix is a hull like any other plus one ability, the dive.

**Tech Stack:** plain JS modules on `window`, plain node tests, WebGL2 with a 2D fallback.

**Spec:** `LORE.md` sections 3 and 8; `docs/superpowers/specs/2026-12-16-slipspace-tunnel-design.md` (the ordinary tunnel and braking, which this breaks the rules of).

**Where it is built:** Astra has a separate feature-testing branch for slipspace and Wren. This plan is for that branch, after it has 1.7.3 merged in. Tasks 8 and 9 need the tunnel and the braking front from the slipspace design; tasks 1 to 7 do not.

## Global Constraints

- Same seed, same universe: no `Math.random` in generation; every new draw uses a stream of its own (`new RNG('ruins|' + seed)` and the like). No existing galaxy fingerprint may change.
- Save version stays 6. `G.wren` is additive; a save without it is a career that has found nothing.
- Nothing is stored in absolute space: a site is a body id plus latitude and longitude, or a rock's `{beltId, fieldId, i}`.
- Refusals carry reasons in words.
- Guardrail (Astra): not No Man's Sky. Nothing crosses the galaxy on a tonne of hydrogen; no cosmic reveal.
- Relativistic kill missiles are talk only. Nothing here lets anybody build one.
- About 10% of systems have ruins, differing by galaxy: 6% to 14%. Each has **4 to 8 sites**, on rock or in ice.
- Ten pieces: nine in ruins, never two in one system; the tenth, the heart, in the Pax vault.
- All ten fitted: trackability halved, fuel efficiency doubled, transit time down 10%.
- Wren's Phoenix is "player configurable into anything they would use it for" (Astra), and a working drive must be worth having in **every** career path, not only to fighters.
- Selling any piece to the Pax ends the full set for that career.
- A new test file must be in a group in `tools/run-tests.js`. Never read or grep `src/hulls.js`, `src/ports.js`, `src/itemmodels.js`.
- Numbers marked (first guess) are measured and then set, not defended.

## Review Focus

1. The player sells a piece, saves, reloads and sells it again: it must be gone, and the lock-out must hold.
2. A site on a rock that has been destroyed (torpedo, laser): a piece there must move to another holder, not vanish.
3. Diving with less fuel than the path needs: the ship comes up early and alive, with the existing reserve rule, never stranded.
4. Diving to a point inside a star, a planet or a station: the exit moves to the nearest safe point and says so.
5. The Phoenix destroyed, sold, or swapped for another ship: the hunt can still be finished or replayed to its end, and no second Phoenix can exist.

## The ten pieces

| # | Piece | Alone it gives |
|---|---|---|
| 1 | The throat ring | fuel |
| 2 | The port field coil | fuel |
| 3 | The starboard field coil | fuel |
| 4 | The keel resonator | transit |
| 5 | The governor housing that never held a governor | transit |
| 6 | The beacon mount that was never drilled | trackability |
| 7 | The quiet baffle | trackability |
| 8 | Wren's navigation log | leads: shows which of your leads are false |
| 9 | The star glass | leads: ruins show from orbit without a full survey |
| 10 | The heart (Pax vault) | the rest of every bonus; makes the Phoenix possible |

Pieces 1 to 7 fit any ship with a slipspace drive, in no slot, weighing 1 t each. Together, 1 to 9 give 60% of each full bonus (first guess); the heart gives the rest. **Only the Phoenix can dive.**

## File Structure

- Create `src/ruins.js`, `src/pax.js`, `src/wren.js`, `src/dive.js`.
- Create `test/ruins.test.js`, `test/pax.test.js`, `test/wrenhunt.test.js`, `test/wrenfit.test.js`, `test/paxheist.test.js`, `test/phoenix.test.js`, `test/dive.test.js`, `test/wrencareers.test.js`.
- Modify `index.html`, `test/headless-boot.js`, `tools/run-tests.js` (load order and groups); `src/save.js`; `src/legends.js` (lead lines); `src/slipspace.js` (bonuses, baffle); `src/galaxy.js` (range); `src/combat.js` (the hull); `src/fixer.js` (the heist); `src/screens.js` (star map marks, Pax desk, hunt page); `src/main.js` (dive controls and sequence); `src/render.js` (the eruption).

---

### Task 1: Where the ruins are

**Files:** Create `src/ruins.js`, `test/ruins.test.js`.

**Interfaces — Produces:**
- `Ruins.starsWith(galaxy) -> [starId]`, cached per galaxy
- `Ruins.sitesIn(galaxy, star, sys) -> [{ id, starId, bodyId, lat, lon, rock, kind, depth, state }]`; `kind` is `'rock'` or `'ice'`; `depth` in metres; `state` is `'fragments'` or `'stripped'`; `rock` is `{beltId, fieldId, i}` or null, in which case `bodyId`, `lat`, `lon` are set
- `Ruins.pieces(galaxy) -> [{ n: 1..9, siteId, starId }]`

- [ ] **Step 1: Write the failing test.** Over seeds `kawartha`, `beaverton`, `driftwood` and 20 numbered ones assert: `starsWith` is 6% to 14% of stars and not the same count in every seed; every listed system has 4 to 8 sites; every site is on a landable body (`Gen.surfaceGravity(b) <= Gen.MAX_SURFACE_G`) or a real rock over 100 m; `kind === 'ice'` only on icy worlds and ice rocks; nine pieces, nine different stars, none `'stripped'`; no piece within 15 light years of the starting star; two calls are deep-equal; the galaxy and system fingerprints in the existing generator tests are unchanged.
- [ ] **Step 2:** Run `node test/ruins.test.js`. Expected: FAIL, `ruins.js` missing.
- [ ] **Step 3:** Implement from streams `'ruins|' + galaxy.seed` and `'ruins|' + star.id`. Half of sites on worlds and moons, half on rocks (first guess).
- [ ] **Step 4:** Run it again. Expected: PASS. Print the count of sites per seed; expect 100 to 520.
- [ ] **Step 5: Commit** `Precursor ruins: where they are`.

### Task 2: Finding and digging a site

**Files:** Modify `src/survey.js`, `src/screens.js`, `src/rockwalk.js`; extend `src/ruins.js`; test in `test/ruins.test.js`.

**Interfaces — Consumes:** Task 1. **Produces:**
- `Ruins.seen(G, site) -> bool`: its survey cell has been covered by a grade 3 scan, or you are within 2 km of its rock
- `Ruins.digRefusal(G, sys, t, site) -> string|null`
- `Ruins.startDig(G, sys, t, site) -> {ok, doneAt, why}`, `Ruins.finishDig(G, t, site) -> {fragments: tonnes, piece: n|null}`
- `G.wren.digs[siteId] = {startedAt, doneAt, done}`

- [ ] **Step 1: Failing tests.** A site is unseen until covered; refusal in words for: no drone or crew of two, not landed beside it, already dug, somebody else's claim; a dig takes 4 to 20 days by depth (first guess) and finishes under any time warp; finishing twice yields nothing the second time; a piece comes only from its own site.
- [ ] **Step 2:** Run. Expected: FAIL on `Ruins.seen`.
- [ ] **Step 3:** Implement. Sites draw on the survey map as broken right angles, in the port markers' style but dull violet. On foot, a dig is started at the site with `F`, as an outpost is.
- [ ] **Step 4:** Run, then look at one rock site and one ice site in the game.
- [ ] **Step 5: Commit** `Ruins can be seen and dug`.

### Task 3: The Pax Scientifica buys

**Files:** Create `src/pax.js`, `test/pax.test.js`; modify `src/screens.js`.

**Interfaces — Produces:**
- `Pax.campuses(galaxy) -> [{starId, portId}]`: one at each empire's capital, one in each minor power
- `Pax.purse(G, campus, t) -> credits`: 150,000, refilled over 30 days (first guess)
- `Pax.offer(G, campus, t, {kind, n|tonnes|surveyKey}) -> {price, why}` and `Pax.sell(...)`
- `Pax.progress(G, t) -> 0..1`: how near the Pax is to its own drive

The Pax holds no territory, so it is **not** added to `galaxy.factions`; standing with it is `G.standing.pax`, read by the same labels.

- [ ] **Step 1: Failing tests.** One campus per empire; a sale pays, empties the purse and refuses in words when it is dry; survey data pays more for unvisited systems and only once per system; fragments pay 8,000 to 60,000 a lot (first guess); a piece pays 400,000 (first guess), sets `G.wren.sold[n] = 'pax'` and adds 0.1 to `progress`; the galaxy's faction list is unchanged.
- [ ] **Step 2:** Run. Expected: FAIL, `pax.js` missing.
- [ ] **Step 3:** Implement, with a desk at the campus port. Before buying a piece the desk says in full what selling it costs you, and takes two presses.
- [ ] **Step 4:** Run `node test/pax.test.js` and `node test/economy.test.js`. Then measure: a year of selling only fragments must earn less than a year of the best trade route by the same ship (`tools/measure-economy.cjs`). Adjust the purse, not the price.
- [ ] **Step 5: Commit** `The Pax Scientifica: campuses that buy`.

### Task 4: Leads

**Files:** Create `src/wren.js`, `test/wrenhunt.test.js`; modify `src/legends.js`, `src/screens.js`, `src/save.js`.

**Interfaces — Produces:**
- `Wren.leadFor(G, port, personId, t) -> {id, starId, text, true: bool}|null`
- `Wren.hear(G, lead, t)`; `G.wren.leads[id] = {starId, heardAt, searched}`
- `Wren.targets(G) -> [{starId, leads, searched}]` for the star map

- [ ] **Step 1: Failing tests.** No leads before the career has visited 25 systems (first guess), so it is a late-game thing; 4 in 10 leads are true (first guess); a true lead names a star that still holds a piece; a false one names a star with ruins and no piece, or none; every unfound piece has at least one true lead somewhere within 20 light years of it at any date; the same person tells the same lead; heard leads survive a save; with piece 8 fitted false leads are marked.
- [ ] **Step 2:** Run. Expected: FAIL, `wren.js` missing.
- [ ] **Step 3:** Implement. Lead lines are bar talk ("My uncle dug on the ice at {star}. He came back rich and would not say why."), at most one a visit. Target stars get a hollow ring on the star map, struck through once searched, and a list on a HUNT page beside the missions.
- [ ] **Step 4:** Run, and look at the map and the page at 900x600.
- [ ] **Step 5: Commit** `Rumours that name a star to search`.

### Task 5: Other people are looking

**Files:** Modify `src/wren.js`, `src/rumours.js`; tests in `test/wrenhunt.test.js`.

**Interfaces — Produces:** `Wren.holder(G, n, t) -> {kind: 'site'|'you'|'collector'|'syndicate'|'navy'|'pax', portId|shipId|siteId}`.

- [ ] **Step 1: Failing tests.** The seed gives each piece a day a rival reaches it, none before day 300 (first guess), and what they do with it; digging it first wins; after a rival has it the site is `'stripped'`; a piece is always with exactly one holder at any date; a collector sells for about 600,000 (first guess), the Syndicate trades it for a job, a navy ship must be boarded; a piece on a destroyed rock moves to a collector; new leads name the new holder; a rival never sells to the Pax, so the set can always be finished unless you sell.
- [ ] **Step 2:** Run. Expected: FAIL on `Wren.holder`.
- [ ] **Step 3:** Implement as a pure function of seed and date, overridden by `G.wren`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `Rivals for the pieces, and who has them now`.

### Task 6: Fitting pieces

**Files:** Modify `src/wren.js`, `src/slipspace.js`, `src/galaxy.js`; create `test/wrenfit.test.js`.

**Interfaces — Produces:** `Wren.bonus(ship) -> {range: 1..2, transit: 0.9..1, wake: 0.5..1}`, read by `Galaxy` range and fuel, `Slipspace.hoursPerLyFor`, and wake strength. Pieces are `ship.wren = [n]`.

- [ ] **Step 1: Failing tests.** No pieces: every existing range, time and wake number identical; each piece moves only its own number; 1 to 9 give 60%; all ten give exactly 2, 0.9 and 0.5; pieces move with you when you change ships; sold pieces stay gone after a reload; after a sale to the Pax the heart cannot be fitted, and it says why.
- [ ] **Step 2:** Run. Expected: FAIL on `Wren.bonus`.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run with `node test/slipspace.test.js`. Expected: both PASS.
- [ ] **Step 5: Commit** `Pieces of Wren's drive, fitted one at a time`.

### Task 7: The vault

**Files:** Modify `src/fixer.js`, `src/pax.js`; create `test/paxheist.test.js`.

**Interfaces — Consumes:** `Wren.holder`, boarding, station walking. **Produces:** `Pax.vault(galaxy) -> campus`, `Pax.heistOffer(G, port, t)`, `Pax.takeHeart(G, t)`.

- [ ] **Step 1: Failing tests.** The fixer offers the job only with nine pieces held; the heart is one 1 t crate, cargo that can be scanned, dropped and taken; walking out with it sets Pax standing to its lowest and starts a rumour at the campus; telling the Pax instead raises standing, angers the Syndicate and ends the set; failing once leaves the job open after 60 days (first guess).
- [ ] **Step 2:** Run. Expected: FAIL on `Pax.heistOffer`.
- [ ] **Step 3:** Implement: the campus port's deck gains a locked archive room; in by forged pass or by force; out by your own ship.
- [ ] **Step 4:** Run, then play it through once each way.
- [ ] **Step 5: Commit** `The heart of the drive, and how to steal it`.

### Task 8: Wren's Phoenix, built how you like

**Files:** Modify `src/combat.js` (the hull; `slotKeys` near line 2063 is the one place slot counts are read), `src/wren.js`, `src/screens.js`, `src/save.js`; create `test/phoenix.test.js`.

**Interfaces — Produces:**
- `Combat.HULLS.phoenix`, with `bays: 10`
- `Wren.BAYS`, the table below; `ship.bays = [bayId x 10]`
- `Combat.hullOf(ship)` (exists) returns the hull with her bays added in; every other ship gets its own hull object back unchanged. Code that reads `HULLS[ship.hullId]` directly must be moved onto it where it can meet the Phoenix
- `Wren.bayRefusal(G, ship, i, bayId) -> why|null`, `Wren.setBay(G, ship, i, bayId)`
- `Wren.canBuild(G, port) -> why|null`; `Wren.build(G, port, t)`; `Wren.phoenix(G) -> {state: 'none'|'building'|'yours'|'wreck'|'given', ...}`

She is rebuilt from a **Wren Shuttle** you bring to a shipyard with all ten pieces: 1,500,000 cr and 60 days (first guess). Not for sale in any yard; in the encyclopedia once built.

**Ten open bays.** Bare, she is a small fast ship: 90 t dry, 60 t fuel, 20 t cargo, two utility and three internal slots (first guess). Each bay becomes one of these, any mix, changed at any shipyard for 15,000 cr and a day (first guess):

| Bay | Adds (first guess) |
|---|---|
| Hold | 28 t of cargo |
| Gun | 1 hardpoint and the power to run it; four at most |
| Systems | 1 utility and 1 internal slot |
| Mining | a cutting-laser mount, a scoop and 15 t of ore room |
| Works | racks for 2 drones, or 1 outpost frame, or 1 crewed pod |
| Cabin | 6 passengers, with the comfort liners are judged by |
| Sick bay | 4 rescued people, kept alive |
| Survey | one large instrument at no cost in slots |
| Hidden | 15 t that a customs scan does not find, at the odds the game already uses |
| Tank | 30 t of fuel |

Eight ready layouts are offered by name ("Trader", "Miner", "Fighter", "Surveyor", "Rescue", "Liner", "Runner", "Builder"), and any can be changed bay by bay. Ten holds make 300 t, under the Longhaul's 320, and she never carries more guns than the Cutter's four: she is the best at going places, not the best at everything once there.

**Her model is designed** (2026-12-16, Astra: "a cross between a syndicate enforcer and a courier and a mining ship minus the grab arms"): `ref/glb-design/phoenix.glb.gz`, built by `tools/make-phoenix.js`. Courier's nose and cockpit, enforcer's body, guns and gear, the tug's three engines, and new: five feathers a side with a lit hatch on each, one to a bay, and Wren's drive as a ring round her waist with ten lights, one to a piece. It passes `tools/glb2hulls.js` (engines, gear, cockpit, glass, muzzles found). To put her in the game, copy the `.glb` into `ref/glb` and rerun the converter; then `hullfit` and the cockpit, as for any new hull. Let a hatch's colour show what its bay is fitted as, and light only as many of the ten as are aboard.

- [ ] **Step 1: Failing tests.** Never in any yard's stock or any NPC's hands; build refused in words for each thing missing; building uses up the shuttle and the pieces; never two; `hullOf` returns the identical object for all 23 other hulls; each bay adds exactly its row; all eight layouts are legal, powered and within mass; a bay cannot be changed while it holds cargo, people, fitted gear or ore, and says which; layouts survive save, swap and parking; if destroyed she leaves a wreck with the heart in it at that place, which you can return to and rebuild for half the price, same layout: she is a phoenix; the endings (sell to a power, give to the Pax, publish) each end her being yours, once, and say what follows.
- [ ] **Step 2:** Run. Expected: FAIL on `Combat.HULLS.phoenix`.
- [ ] **Step 3:** Implement. Every reader of hull capacity goes through `hullOf`; list them first and test each one.
- [ ] **Step 4:** Run with `node test/combat.test.js`, `node test/fleet.test.js` and `node test/economy.test.js`. Expected: PASS.
- [ ] **Step 5:** Look at the bay page at 900x600, and at three layouts in flight.
- [ ] **Step 6: Commit** `Wren's Phoenix, with ten bays of your choosing`.

### Task 9: The dive

**Files:** Create `src/dive.js`, `test/dive.test.js`; modify `src/main.js`, `src/render.js`, `src/gl.js`, `src/screens.js`.

**Interfaces — Consumes:** `enterInterstellar` and `Slip.dropPoint` (empty space is already a place), the tunnel and braking front from the slipspace design. **Produces:**
- `Dive.refusal(G, target) -> why|null`
- `Dive.plan(G, target) -> {ly, fuel, seconds, exit}`; `target` is a point on the star map or a point in this system
- `Dive.step(dive, dt, input, ship) -> {progress, outcome: null|'surfaced'|'dry'}`; the pilot may surface at any moment

- [ ] **Step 1: Failing tests.** Only the Phoenix, and not landed or docked; no wake is left going in, and none appears at the far end before arrival; hunters and traffic never appear under way; fuel is the ordinary jump's at doubled efficiency, plus 0.2% of the tank an hour while holding still (first guess); running dry surfaces you there with the ordinary reserve; an exit within two radii of any body, or 50 km of a station, moves to the nearest clear point and says so; on arrival a wake three times as bright as her tonnage earns (first guess), in violet; instruments are dead for 8 s and shields start at zero (first guess); other ships in the system react to the flash, not before it.
- [ ] **Step 2:** Run. Expected: FAIL, `dive.js` missing.
- [ ] **Step 3:** Implement the rules.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Draw it. Under: the artery's walls seen from outside, dim, with no mouths. Surfacing: violet and magenta round white, a particle shower, then the view white, Cherenkov blue, green, clear over the 8 s. One flash, no strobing; respect the reduced-motion setting if there is one, and add nothing that flickers faster than three times a second.
- [ ] **Step 6:** Look at it in the game, with and without WebGL2, and measure the frame rate.
- [ ] **Step 7: Commit** `Under anywhere, up anywhere`.

### Task 10: A working drive in every career

**Files:** Modify `src/wren.js`, `src/missions.js`, `src/mining.js`, `src/outside.js`, `src/survey.js`, `src/combat.js`, `src/outposts.js`, `src/tradingfirm.js`; create `test/wrencareers.test.js`.

**Interfaces — Consumes:** `Wren.bonus`, `Dive.plan`. **Produces:** `Wren.CAREERS = [{id, name, gain, test}]`, which the HUNT page and the encyclopedia both read, so what the game says the drive does is what is tested.

Everybody gets double range per tonne of fuel, 10% off transit, half the trackability, and no interdiction while under. What the dive adds to each:

| Career | What a working drive does for it |
|---|---|
| Trade | Surfaces at the clear point nearest the port instead of past the frost line, and nothing can pull you out on the way, so urgent and valuable loads arrive. |
| Passengers | Same, and a shorter trip, which passengers judge you by. The exit is violent, so they must be warned (one key) or they mark you down. |
| Mining | Goes straight to a claimed rock and home again with the ore, not past everybody who wants it. |
| Outposts and stations | Frames, crews and supplies delivered beside the site, in systems with no port. |
| Surveying and exploring | Can stop between stars, and can come up in a survey orbit. Systems beyond ordinary range are in reach. |
| Rescue | Reaches a mayday in the time its people have left; the search page shows which ones only you can reach. |
| Bounties and navy work | Comes up on the target with no warning. Then it is blind for 8 s with no shields: a first strike that can go wrong. |
| Smuggling | No wake at either end to be followed from, and no approach past the patrols. The flash brings them, so you have to be gone from it. |
| Piracy and the Syndicate | Comes up in front of traffic. Witnesses remember the light: it is worse for your name than an ordinary robbery. |
| Salvage and ruins | Comes up at the wreck or the site. |
| Fleets and trading firms | The captain's own runs get all of it. Your other ships do not, and cannot: there is one drive. |

- [ ] **Step 1: Failing tests.** For each row, play the same job twice with the same seed, once in an ordinary ship of equal capacity and once in the Phoenix in that career's layout, and assert the Phoenix is better on the number named: days taken, jobs that arrive, distance from the port at exit, people alive, warning given. Assert also the price: no career's yearly income is more than 1.6 times the best ordinary ship's (first guess); the passenger warning, the blind 8 s and the witnesses each bite when ignored.
- [ ] **Step 2:** Run. Expected: FAIL, one line per career.
- [ ] **Step 3:** Implement the gaps: exits chosen by purpose (port, rock, orbit, wreck, mayday), the passenger warning, the witness weight.
- [ ] **Step 4:** Run. Expected: PASS for all eleven.
- [ ] **Step 5: Commit** `What Wren's drive is worth to everybody`.

### Task 11: If the Pax gets there first, and the write-up

**Files:** Modify `src/pax.js`, `src/legends.js`, `src/lore.js`, `LORE.md`, `PLAN.md`, `CHANGELOG.md`, `FLIGHT-CARD.md`; tests in `test/pax.test.js`.

- [ ] **Step 1: Failing tests.** `Pax.progress` rises only by pieces sold to it and by 0.02 a year on its own (first guess); at 1.0 a Pax ship arrives unannounced in about one system visit in forty, violet flash and all; your own set still works; the HISTORY tab gains a page on the Phoenix only once she is built.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement, and write the notes.
- [ ] **Step 4: Measure the whole hunt** with a script that plays it fairly: target 100 to 250 game days and about 40 jumps from the first lead to the Phoenix, finishable in all of 50 seeds.
- [ ] **Step 5:** Full suite. Expected: all green.
- [ ] **Step 6: Commit** `The Pax's own drive, and the hunt measured end to end`.

## Decisions made here, for Astra to change

1. **The original is missing nine pieces Wren hid.** It joins "the Pax got the original" to "the lost pieces".
2. **Only the Phoenix can dive;** pieces fitted elsewhere give the plain bonuses.
3. **She is rebuilt from a Wren Shuttle,** with ten open bays the pilot fills. "Anything" is every career, not every size: she never out-hauls a Longhaul or out-guns a Cutter.
4. **If she is destroyed she can be rebuilt** from her wreck.
5. **Rivals never sell to the Pax,** so only you can close off the full set.
6. Every number marked (first guess).
