# Station Designer, Plan 1 of 3: the launcher, the plan format, and the designer

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Astra opens a developer launcher and picks Ground, Orbit, Floating or Ship. In a designer inside the game she lays out a plan from sections built from every hull, module kind and subsystem in the game, sees the power flow from the reactor outward, and sees the plan checked (every room reachable, every berth flyable) with reasons in words. She walks it, sets a few generator rules, and saves it to `data/stations/` in the repo.

**Architecture:** A pure module `src/stationplans.js` (the plan format, the piece catalogue, the checks, the rules) carries everything the player version will reuse. `src/designer.js` is the editor drawn on the game's 2D canvas, entered with `?design=`. The Electron shell gains a launcher window and, on a developer's run only, a narrow bridge for plan files. Plans are baked into `src/station-plans.js` for the browser build.

**Tech Stack:** plain JS modules on `window` (no bundler), Electron main process (Node), node test scripts (`node test/x.test.js`), `test/headless-boot.js` for the real `main.js` under node.

**Spec:** `docs/superpowers/specs/2026-12-19-station-designer-design.md`

**The other two plans (written after this one lands):**
- Plan 2: the game builds stations from plans: the bay you fly into follows the plan (replacing `generate.js` `bayGeometry` for code-built stations), your ship rides the pad lift down the shaft in view, the deck is the plan's deck, multi-deck walking through lifts, and the designer's real **Fly in**.
- Plan 3: cloud stations at gas giants, in old universes too.

## Global Constraints

- Same seed, same universe: no `Math.random` in anything generated; any new draw is a forked stream of its own.
- Saves additive; save version stays 6. Plans are not save data.
- Every refusal carries its reason in words (`{ ok: false, why: '...' }`).
- Plain JS modules on `window`: `(function (global) { ... global.X = X; if (typeof module !== 'undefined') module.exports = X; })(this)` as the other modules do.
- Comments carry why, history and date, quoting Astra where she set a rule.
- Every new test file goes in a group in `tools/run-tests.js`; run tests as `node test/x.test.js`.
- Visual things are looked at before they are called done.
- Never read or grep `src/hulls.js`, `src/ports.js`, `src/itemmodels.js` (loading them in node is fine).
- The released game never shows the launcher, the designer or the bridge (spec anti-goal).
- The game page has no Node and no file system; only a developer's Electron run gets the plans bridge, and it reaches one folder only.
- Spec order rule, Astra 2026-12-19: "After the entryway and ship pathing, then crew elevators and catwalks can be added."
- Measure before thresholds: ship envelopes come from measured hulls, recorded with the date.

## Review Focus

1. **A broken plan file** (hand-edited, truncated, unknown piece, an older or newer `format`): loading refuses with a reason naming what is wrong; the designer and the game never throw.
2. **Rotated and negative-coordinate pieces**: overlap, shared-wall and door tests are right for pieces turned 90° and placed west/south of the origin.
3. **Deleting or moving a piece a door or the ship path depends on**: its doors go with it, the checks rerun, and crew elevators and catwalks already placed are flagged (and the plan stops being finished) when the entry or a ship path breaks.
4. **A plan name with path characters** (`../x`, `a/b`, `con`, `.`, empty, 200 chars): the bridge refuses with a reason and never writes outside `data/stations/<kind>/`.
5. **Power through a removed or rerouted conduit**: deleting a hallway that carried power marks every section beyond it as carried, not usable, naming each and the break; a second reactor or a loop does not count power twice or hang the search.
6. **Default rules leave every generated station identical**: with no plans and the default rules, `Walk.layout` returns exactly what it returns today for the same port and seed.

---

### Task 1: The plan format and the piece catalogue

**Files:**
- Create: `src/stationplans.js`
- Create: `test/stationplans.test.js`
- Modify: `tools/run-tests.js` (new group `design: ['test/stationplans.test.js']`, later tasks add to it)
- Modify: `index.html` (load `src/stationplans.js` after `src/walk.js`)

**Interfaces:**
- Produces (global `StationPlans`):
  - `FORMAT = 1`
  - `KINDS = ['ground', 'rock', 'orbit', 'sea', 'cloud']`; `MODES = { ground: ['ground', 'rock'], orbit: ['orbit'], floating: ['sea', 'cloud'] }` (designer mode → plan kinds)
  - `GROUPS = ['entry', 'berths', 'elevators', 'concourses', 'interstitial', 'crewways']`, `GROUP_LABEL` (Entry, Berths, Elevators, Concourses, Interstitial, Crew ways)
  - `PIECES[id] = { id, group, label, w, d, h, layer: 'walk'|'flight'|'both', kinds: [...], size?: 'S'|'M'|'L', joinsDecks?: true }`
  - `blank(kind, name) -> plan`: `{ format: 1, kind, name, decks: [{ id: 'd0', y: 0 }], pieces: [], doors: [], suits: { roles: [], sizes: [] }, share: 0.25 }`
  - `place(plan, pieceId, x, z, deckId, rot) -> { ok, why?, piece? }` (piece gets `uid`, `x0 x1 z0 z1` worked out from `w d rot`; `rot` is 0 or 90)
  - `remove(plan, uid) -> { ok, why? }` (removes its doors too)
  - `addDoor(plan, uidA, uidB) -> { ok, why?, door? }` (door on the shared wall's middle)
  - `parse(text) -> { ok, why?, plan? }`, `stringify(plan) -> string` (stable key order, 2-space indent, so git diffs are readable)
- **The catalogue is built from the game** (Astra, 2026-12-19: "taking every current ship type, module type, and ship subsystem, and turning each of them into its own section"):
  - `SUBSYSTEMS`: reactor, reactorctl, engine, lifesupport, quarters, cargo, airlock, cockpit, bridge, hangar, lift, tram (the room kinds `shipdeck.js` and `navaldeck.js` already use).
  - `sectionsFromGame(Combat)`: one section per `Combat.HULLS` id (`hull:<id>`, a berth or hangar fitted to that hull, its box from `Render.hangarSpec` when present, else the size class's berth) and one per module kind (`mod:<slot>/<kind>` from `Combat.EQUIPMENT`, e.g. `mod:utility/survey`, `mod:hardpoint/gun`); merged into `PIECES` at load.
  - `ROOM_TYPES[id] = { label, consoles: [...] }` and `consoleRoom(kind) -> roomTypeId`. Stellar cartography and geophysics share the survey room: the `survey`, `magnet`, `gravity` and `sounder` kinds all map to room type `survey`. A section declares its room type; a console works only in a room of its type.
  - Module sections with an outside part (guns, turret, scanners, survey, magnet, gravity, sounder, skimmer, scoop, drives) carry `exterior: true`: they need a mount on the hull edge, which Task 3's power chart has to reach.
  - Ship mode: `KINDS` gains `'ship'`, `MODES.ship = ['ship']`; a ship's entry is its airlock.
- Pieces at minimum besides those (sizes in metres; berth walk rooms from `walk.js` `BERTH_ROOM`):
  - entry: `lport` (orbit, both), `shafthead` (ground, rock; flight, `joinsDecks`), `padhub` (sea, cloud; both), `approach` (flight volume, all kinds)
  - berths: `berthS`, `berthM`, `berthL` (both: a walk airlock room plus a flight slot sized by the measured envelope, Task 2)
  - elevators: `cargolift`, `padlift` (ground), `crewlift_goods` (walk, `joinsDecks`)
  - concourses: `concourse`, `bar`, `market`, `yardcounter`, `crewhall`, `cargohall`, `freight`
  - interstitial: `spine`, `junction`, `vestibule`, `service`
  - crewways: `crewelevator` (`joinsDecks`), `catwalk`

- [ ] **Step 1: Write the failing tests** in `test/stationplans.test.js` (the repo's `check(name, cond, detail)` style):
  - every `Combat.HULLS` id and every `slot/kind` in `Combat.EQUIPMENT` has a section (loaded with the game modules as `test/arms.test.js` does), so a new hull or module cannot be forgotten.
  - `consoleRoom('survey')`, `consoleRoom('magnet')`, `consoleRoom('gravity')` and `consoleRoom('sounder')` are all `'survey'`.
  - `blank('orbit', 'x')` has `format 1`, one deck, no pieces.
  - placing `berthM` at (0,0) then another at (4,0) is refused, `why` matches `/overlap/`.
  - a `berthM` rotated 90 at (-20,-20) gets `x1 - x0 === PIECES.berthM.d`.
  - `addDoor` between two pieces that share a wall succeeds; between two that do not is refused with `/share a wall/`.
  - placing `catwalk` on a blank plan is refused with `/after the entry and the ship paths/` (Astra's order rule; Task 2 makes it unlock).
  - `remove` of a piece takes its doors with it.
  - `parse('{')`, `parse('{"format":2}')`, and a plan with piece `"nonsense"` each refuse with a reason naming the problem; `parse(stringify(p))` round-trips.
- [ ] **Step 2: Run** `node test/stationplans.test.js`. Expected: fails (`Cannot find module` / `StationPlans` undefined).
- [ ] **Step 3: Implement** `src/stationplans.js` with the interface above. The crew-ways lock calls `crewUnlocked(plan)`, which returns `false` until Task 2 replaces it.
- [ ] **Step 4: Run** `node test/stationplans.test.js`. Expected: all pass. Run `node tools/lint-globals.js`. Expected: clean.
- [ ] **Step 5: Commit** `git add src/stationplans.js test/stationplans.test.js tools/run-tests.js index.html && git commit -m "Station plans: the format and the pieces"`

### Task 2: The checks, and measuring the ships they check for

**Files:**
- Create: `tools/measure-envelopes.js`
- Modify: `src/stationplans.js`
- Modify: `test/stationplans.test.js`

**Interfaces:**
- Consumes: Task 1's plan and `PIECES`.
- Produces:
  - `ENVELOPE = { S: { w, d, h }, M: {...}, L: {...} }`: the largest measured hull box per size class plus the hangar margin, from `tools/measure-envelopes.js` (loads the modules as the tests do and reads `Render.hangarSpec({ hullId })` for every `Combat.HULLS` entry; XL hulls take L berths, as `walk.js` `sizeClass` rules). Record the numbers and the date in the comment above `ENVELOPE`.
  - `check(plan) -> { ok, entry: { ok, why? }, ships: { ok, paths: { [berthUid]: [[deck, x, z], ...] }, why? }, reach: { ok, why? }, problems: [{ uid?, why }] }`
  - `crewUnlocked(plan) -> bool` (entry and ships both pass)
  - `finished(plan) -> { ok, why? }` (`check` passes AND no crew-ways piece sits on a plan whose crew ways are locked)
- Rules of the check:
  - **entry**: exactly one entry piece of the plan's kind.
  - **ships**: on a 1 m grid of flight cells (pieces with layer `flight` or `both`), a breadth-first search from the entry's mouth cells to each berth's flight slot, passing only where a box of that berth's `ENVELOPE` fits; between decks only through `joinsDecks` flight pieces (the shaft, the pad lift). Each berth without a path is a problem: `'Berth 3 (M): no way in for an M ship, narrowest gap 6 m at x 12, z 40'`.
  - **reach**: every walk room reachable from the entry through doors; between decks only through `joinsDecks` walk pieces that sit on both decks. Each unreachable room is a problem naming it.
  - a `joinsDecks` piece on fewer than two decks is a problem.

- [ ] **Step 1: Write and run** `node tools/measure-envelopes.js`. Expected: prints one line per size class (S, M, L) with its largest hull and box. Put the numbers into `ENVELOPE`.
- [ ] **Step 2: Write the failing tests:** a hand-built orbit plan (`lport`, `approach`, one berth of each size off a `spine`, doors) passes all three checks; narrowing the `approach` below `ENVELOPE.L.w` fails `ships` for the L berth only, and the reason names the L berth and the gap; deleting the door to the bar fails `reach` naming the bar; `crewUnlocked` is false until entry and ships pass, then `place(... 'catwalk' ...)` succeeds; breaking the approach after a catwalk is placed makes `finished` refuse with `/crew ways/`; a ground plan whose berths are reached only down a `shafthead` spanning two decks passes `ships`.
- [ ] **Step 3: Run** `node test/stationplans.test.js`. Expected: the new checks fail.
- [ ] **Step 4: Implement** `check`, `crewUnlocked`, `finished` and the grid search.
- [ ] **Step 5: Run** `node test/stationplans.test.js`. Expected: all pass.
- [ ] **Step 6: Commit** `git add src/stationplans.js test/stationplans.test.js tools/measure-envelopes.js && git commit -m "Station plans: every room reachable, every berth flyable"`

### Task 3: The power flow chart

**Files:**
- Modify: `src/stationplans.js`
- Modify: `test/stationplans.test.js`

**Interfaces:**
- Consumes: Task 1's sections (`exterior`, room types), Task 2's grid and doors.
- Produces:
  - Every piece may carry power through its doors; interstitial pieces (hallways) are the conduits. A hallway's `serves` is worked out as the sections its doors lead to, so a corridor knows it is the reactor trunk or the survey passage (Astra: hallways "should match what part of the ship is served by them").
  - `power(plan) -> { powered: { [uid]: true }, carried: [{ uid, why }], flow: [[fromUid, toUid], ...] }`: a breadth-first walk from every reactor section through doors, each piece visited once (loops and second reactors count once). A section not reached is carried: `'Survey room: no power - nothing joins it to the reactor'`. An exterior section must also touch the plan's outer edge (its mount): `'Gun (hardpoint 2): powered, but no mount on the hull edge'`.
  - `check(plan)` gains `power: { ok, why? }`, where carried things are listed but do not stop a plan being finished (a ship may carry an instrument it cannot use; Astra: "to be useful or just carried").
  - For stations without a reactor section, power is taken as supplied from the entry (the port's mains) so station plans need no reactor. *(ruling: the spec's power chart is written for ships)*
- [ ] **Step 1: Write the failing tests:** a ship plan (airlock, cockpit, reactor, a hallway, a survey room, a gun section on the edge) has everything powered and `flow` runs reactor → hallway → survey room; deleting the hallway makes the survey room and the gun carried, each reason naming it; a gun section moved off the edge is powered but carried for want of a mount; two reactors joined in a loop give each piece once in `powered`; a hallway between the reactor and the survey room has `serves` containing both.
- [ ] **Step 2: Run** `node test/stationplans.test.js`. Expected: the power checks fail.
- [ ] **Step 3: Implement** `power`, `serves`, and the `check` addition.
- [ ] **Step 4: Run** `node test/stationplans.test.js`. Expected: all pass.
- [ ] **Step 5: Commit** `git add src/stationplans.js test/stationplans.test.js && git commit -m "Station plans: power from the reactor outward"`

### Task 4: The rule settings, read by the generator

**Files:**
- Modify: `src/stationplans.js`
- Modify: `src/walk.js` (`layout` berth counts)
- Create: `test/planrules.test.js` (add to the `design` group)

**Interfaces:**
- Produces:
  - `RULES_DEFAULT[kind] = { berths: { L: [1, 1], M: [2, 3], S: [2, 4] }, largestNearEntry: true, rooms: { bar: true, market: true, yardcounter: 'shipyard', crewhall: true }, share: 0.25 }` (today's numbers, from `walk.js` `layout`)
  - `rules(kind) -> rules` (the baked rules from Task 5 when present, else `RULES_DEFAULT[kind]`)
  - `suits(plan, port) -> { ok, why? }`: the plan's kind matches the port's, the port's role and size are in `plan.suits`, and a role that needs a room the plan lacks is refused (`'a shipyard plan needs a yard counter'`)
  - `walk.js` `layout` reads `StationPlans.rules('orbit').berths` for the M and S ranges and the L floor, asking the rng the same questions in the same order, so default rules change nothing.
- [ ] **Step 1: Write the failing tests:** for 40 port ids under seed `kawartha`, `JSON.stringify(Walk.layout(id, opts))` is identical with `StationPlans` absent and present-with-defaults (record today's output first, in the test, by loading `walk.js` without `stationplans.js`); with `berths.S = [6, 6]` every orbit layout has 6 S berths; `suits` refuses a shipyard role for a plan with no `yardcounter`, with the reason.
- [ ] **Step 2: Run** `node test/planrules.test.js`. Expected: fails.
- [ ] **Step 3: Implement** `RULES_DEFAULT`, `rules`, `suits`, and the `walk.js` read.
- [ ] **Step 4: Run** `node test/planrules.test.js`, `node test/stationplans.test.js`, `node test/interiors.test.js`, `node test/seaplatform.test.js`, `node test/rockwalk.test.js`. Expected: all pass.
- [ ] **Step 5: Commit** `git add src/stationplans.js src/walk.js test/planrules.test.js tools/run-tests.js && git commit -m "Station rules: the generator reads them, defaults change nothing"`

### Task 5: Plan files, the bridge, and the bake

**Files:**
- Create: `electron/plansfs.js` (pure Node: path checks, list, load, save)
- Create: `electron/game-preload.js` (developer runs only)
- Modify: `electron/main.js` (dev-only preload and IPC handlers)
- Create: `tools/bake-plans.js`, `src/station-plans.js` (generated), `data/stations/.gitkeep`
- Modify: `index.html` (load `src/station-plans.js` before `src/stationplans.js`), `package.json` (`"plans": "node tools/bake-plans.js"`)
- Create: `test/plansfs.test.js`, `test/bakeplans.test.js` (add to `design`)

**Interfaces:**
- `plansfs.safePath(root, kind, name) -> { ok, why?, file? }`: `kind` in `StationPlans.KINDS`; `name` matches `/^[a-z0-9][a-z0-9 _-]{0,47}$/i` and is not a Windows device name; the resolved file is inside `root/data/stations/<kind>/`.
- `plansfs.list(root, kind)`, `load(root, kind, name)`, `save(root, kind, name, text)` (save parses with `StationPlans.parse` first and refuses an unparseable plan), each `{ ok, why?, ... }`.
- Game page, developer runs only: `window.PlansBridge = { folder(), list(kind), load(kind, name), save(kind, name, text), openLauncher() }`, each returning a Promise of the `{ ok, why? }` shape. No other Node reaches the page.
- `main.js` attaches `game-preload.js` only when `dev` (the same test that adds `?dev=1` now). The plans root is the launcher's plans-folder setting (Task 6), defaulting to the repo root when run from source.
- `tools/bake-plans.js` writes `src/station-plans.js`: `global.STATION_PLANS = { plans: [...finished plans only...], rules: {...from data/stations/rules.json if present} }`, sorted by kind then name, with a header saying it is generated.
- [ ] **Step 1: Write the failing tests:** `safePath` refuses `../x`, `a/b`, `con`, `.`, `''` and a 200-character name, each with a reason, and accepts `Ring Yard 2`; `save` then `load` round-trips in a temp folder and never writes outside it; `save` refuses `'{'`; the bake leaves out a plan whose `finished` is false and the output is byte-identical on a second run.
- [ ] **Step 2: Run** `node test/plansfs.test.js` and `node test/bakeplans.test.js`. Expected: fail.
- [ ] **Step 3: Implement** `plansfs.js`, `game-preload.js` (`contextBridge.exposeInMainWorld`), the `ipcMain.handle` calls in `main.js`, and the bake.
- [ ] **Step 4: Run** both tests. Expected: pass. Run `node tools/bake-plans.js`. Expected: writes `src/station-plans.js` with zero plans.
- [ ] **Step 5: Commit** `git add electron/ tools/bake-plans.js src/station-plans.js data/stations/.gitkeep index.html package.json test/plansfs.test.js test/bakeplans.test.js tools/run-tests.js && git commit -m "Plan files: a bridge to one folder, on developer runs only"`

### Task 6: The launcher

**Files:**
- Create: `electron/launcher.html`, `electron/launcher.js` (renderer), `electron/launcher-preload.js`, `electron/launch-url.js` (pure)
- Modify: `electron/main.js`
- Create: `tools/make-dev-shortcut.ps1`
- Create: `test/launcher.test.js` (add to `design`)

**Interfaces:**
- `launchUrl({ seed, start, dev, design, plan }) -> 'game://psg/index.html?...#seed'` (start in `normal|mining|showcase|arrival`; `normal` adds nothing; `design` in `ground|orbit|floating|ship`).
- Launcher prefs in `userData/launcher.json`: `{ seed, start, dev, plansFolder }`, read and written by `main.js`.
- `window.Launcher` (launcher page only): `prefs()`, `setPrefs(p)`, `play(opts)`, `design(mode)`, `runTests(group)` (streams lines via `onTestLine(cb)`), `openCrashLog()`, `pickPlansFolder()`.
- `main.js`: on a developer's run it opens the launcher first; Play and the designer buttons open the game window with `launchUrl(...)`, reusing it if open. A packaged run without `--dev` opens the game directly, as today.
- Run tests spawns `node tools/run-tests.js <group>` with `cwd` = the plans folder; if `node` cannot be started, the launcher says so in words.
- `src/devharness.js` gains a "Launcher" button calling `PlansBridge.openLauncher()` when the bridge exists.
- `tools/make-dev-shortcut.ps1` makes a "Manifest (dev)" shortcut on the desktop to `dist\win-unpacked\Manifest.exe --dev`.
- [ ] **Step 1: Write the failing tests:** `launchUrl` for each start mode and each design mode; seeds with spaces and `#` are encoded; an unknown start mode throws with a reason.
- [ ] **Step 2: Run** `node test/launcher.test.js`. Expected: fails.
- [ ] **Step 3: Implement** the launcher files and the `main.js` changes.
- [ ] **Step 4: Run** `node test/launcher.test.js`. Expected: pass. Then `npm start` from `X:\Manifest`: the launcher opens; Play opens the game; a second Play reuses the window; Run tests `design` streams green lines. Take a screenshot of the launcher and look at it.
- [ ] **Step 5: Commit** `git add electron/ src/devharness.js tools/make-dev-shortcut.ps1 test/launcher.test.js tools/run-tests.js && git commit -m "The launcher: seed, start, designers, tests"`

### Task 7: The designer: editing on the grid

**Files:**
- Create: `src/designer.js`
- Modify: `src/main.js` (parse `design=` and `plan=`; hand input and drawing to the designer while it is open)
- Modify: `index.html` (load `src/designer.js` after `src/stationplans.js`)
- Create: `test/designer.test.js` (headless, add to `design`)

**Interfaces:**
- Consumes: `StationPlans` (Tasks 1 to 4), `PlansBridge` when present (Task 5).
- Produces (global `Designer`):
  - `open(G, mode, planName?)`, `close(G)`, `isOpen(G)`
  - `G.designer = { mode, plan, deck, group, pieceId, rot, sel, cam: { x, z, scale }, check, msg }`
  - `key(G, k)`, `mouse(G, ev)` (`ev`: `{ type: 'down'|'move'|'up'|'wheel', x, y, button, dy }`), `draw(ctx, G, W, H)`
  - Actions behind the keys and clicks, callable from tests: `pick(G, pieceId)`, `stamp(G, stampId)`, `placeAt(G, x, z)`, `rotate(G)`, `del(G)`, `door(G, uidA, uidB)`, `deck(G, step)`, `newDeck(G)`
  - `STAMPS`: `berthRow` (L, M, S off a spine, L nearest the entry), `concourseBlock` (hall with bar, market, crew hall), `liftCore` (cargo lift beside crew lift)
- The screen: the palette across the top in `GROUPS` order (crew ways shown greyed with "after the entry and the ship paths" until `crewUnlocked`), the grid with pieces drawn by group colour and their labels, the side panel (selected piece, the check's problems in words, the deck list), the ship paths drawn as lines from the entry to each berth. Every refusal goes to `G.designer.msg` in words.
- A power layer (key `P`): the flow chart drawn over the plan, conduits lit from the reactor outward, carried sections greyed with their reason in the side panel.
- `main.js`: `?design=(ground|orbit|floating|ship)` (with `&plan=` optional) boots the seed as now, then `Designer.open`; no save is read or written while it is open.
- [ ] **Step 1: Write the failing tests** (headless boot with `?design=orbit`): the designer is open and no save was written; `stamp('berthRow')` then `placeAt` adds three berths and a spine; picking `catwalk` before an entry gives a `msg` matching `/after the entry/`; after an `lport` and an `approach` that reaches all berths, `catwalk` can be placed; `del` of a piece clears its doors; `rotate` then place gives a 90° piece.
- [ ] **Step 2: Run** `node test/designer.test.js`. Expected: fails.
- [ ] **Step 3: Implement** `src/designer.js` and the `main.js` hand-off.
- [ ] **Step 4: Run** `node test/designer.test.js`, `node test/start.test.js`, `node test/tutorialgate.test.js`. Expected: pass. Open `index.html?dev=1&design=orbit` in the preview browser, lay out a small station, and screenshot it.
- [ ] **Step 5: Commit** `git add src/designer.js src/main.js index.html test/designer.test.js tools/run-tests.js && git commit -m "The designer: pieces, stamps, doors and decks on the grid"`

### Task 8: The designer: rules, suits, saving, and Walk it

**Files:**
- Modify: `src/designer.js`, `src/stationplans.js`, `src/main.js`
- Modify: `test/designer.test.js`

**Interfaces:**
- `StationPlans.toWalk(plan, deckId) -> walkPlan` with the `{ rooms, doors, items }` shape `Walk.start` takes (rooms `y0: 0`; berths carry `size` and `side` as `walk.js` rooms do; the entry becomes the start room). Multi-deck walking through lifts is Plan 2; here Walk it walks the deck on screen, and a lift is a room you can stand in.
- Designer side panel: a rules page (the `RULES_DEFAULT` fields for this mode's kinds, saved to `data/stations/rules.json` through the bridge), the plan's suits (roles, sizes) and share, Save, Save as, Open (bridge list), and in a plain browser Download and Load file.
- **Walk it** (key `W`): `G.walk = Walk.start(StationPlans.toWalk(plan, deck))`; Escape returns to the designer with the plan unchanged.
- Saving a plan whose `finished` refuses saves it as a draft and says why it is a draft.
- [ ] **Step 1: Write the failing tests:** `toWalk` of the Task 2 orbit plan gives rooms whose boxes equal the pieces' boxes and one door per plan door; `Walk.start(toWalk(...))` stands you in the entry; in the headless designer, `W` sets `G.walk`, Escape clears it and the designer is still open with the same plan; saving with no bridge offers the download path and does not throw; a draft save's message says what is unfinished.
- [ ] **Step 2: Run** `node test/designer.test.js`. Expected: new checks fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node test/designer.test.js` and `node test/stationplans.test.js`. Expected: pass. In the Electron dev run, design a plan, save it, check the file landed in `X:\Manifest\data\stations\orbit\`, run `npm run plans`, reload, and walk it. Screenshot the rules page and the walk.
- [ ] **Step 5: Commit** `git add src/designer.js src/stationplans.js src/main.js test/designer.test.js && git commit -m "The designer: rules, suits, saving, and walking the plan"`

### Task 9: Notes and the suite

**Files:**
- Modify: `CHANGELOG.md` (Unreleased: the launcher and the designers), `PLAN.md` (a status row naming the files and what Plan 2 and 3 still owe)

- [ ] **Step 1:** Write the CHANGELOG and PLAN.md entries.
- [ ] **Step 2: Run** `node tools/run-tests.js design ground berths core` in the background. Expected: all green.
- [ ] **Step 3: Commit** `git add CHANGELOG.md PLAN.md && git commit -m "Notes: the launcher and the station designers"`
