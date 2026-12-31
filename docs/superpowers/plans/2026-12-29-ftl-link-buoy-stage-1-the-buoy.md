# FTL link buoy, stage 1: the buoy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every claimed star system has one FTL link buoy: a generated body that can be
seen, locked, flown to and read on the COMMS list, that says whether it is lit or dark, and
that nothing can dock with. The per-star uplink rule gets a body and a name. Nothing else
in play differs: no port, lane, worker, relay, platform, patrol, price or war moves, the
radio is untouched and no save gains a field.

**Architecture:** The buoy is a `kind: 'station'` body that is not a port. One late
function in the generator, `attachLinkBuoy`, makes it from a substream of its own and puts
it in `sys.bodies`, `sys.byId`, its host's `children` and a new `sys.buoy`, never in
`sys.ports`. The rule that picks the system's main port moves into the generator as
`Gen.mainPort`, and the uplink fuel contract reads the same function, so buoy and contract
cannot disagree. `src/comsats.js` gains the buoy's state and its words (the buoy *is* the
uplink, so its state is the uplink's existing RTG cycle). Every place that treats "a
station" as "a port" and would change play gains a test for `buoy`. `main.js` draws it from
the mesh primitives the relay sats use, so it draws in the software path.

**Tech Stack:** Plain JS IIFE modules on `window`, also run under node. Tests are plain
node files using `check(name, cond, detail)`, listed in `tools/run-tests.js` groups. Rules
tests load modules the way `test/islands.test.js` does; page tests boot the game through
`test/headless-boot.js`.

**Spec:** `docs/superpowers/specs/2026-12-29-ftl-link-buoy-and-radio-routing-design.md`:
the head, "Constraints", section 1 (with its note "Found 2026-12-29 by two checks of the
stage 1 plan"), section 9 (nothing of it lands here), section 10 (the per-frame line),
section 11 item 1, section 12 item 1 and its "Stage 1" note, owner item 22, "Left to the
builder". This plan is stage 1 only.

**Code map:** line numbers below were read from this worktree (branch `ftl-link-buoy` at
`4e38835`) on 2026-12-29. Open the file before trusting one: they move.

**Mended 2026-12-29 after two checks,** one against the spec and one against the code.
Every finding was run again before anything was changed. What changed: no browser and no
Electron is run by the building session, and the stage ends with a request for the look
(Task 7); the universe pin is not recorded until the owner has looked and has said to
(Task 8); the wars build without a buoy; the speed hold takes a buoy as its reference, as
the spec says; `test/twilight.test.js` builds without a buoy; the tests that could not
have passed as written are rewritten. **Every test block in this plan was then run** against
a prototype of the stage kept outside the repo: `test/linkbuoy.test.js` 78 passed,
`test/linkbuoyplay.test.js` 44 passed, `test/textoverlap.test.js` 341 passed, and
`tools/probe-linkbuoy.js` run to its end under the headless boot with its camera stubbed.
The prototype's mesh and marks are stand-ins: they prove the tests can pass, not what the
buoy looks like.

## Global Constraints

- **Approved 2026-12-29.** The owner approved the design as it stands on 2026-12-29. Her
  decisions are the five under "What was decided" in the spec. Every other call in the
  spec is the design's, and every call under "Decisions this plan made" below is this
  plan's. Neither kind is hers, and nothing written in this stage may say it is.
- **No browser and no Electron from an agent session** (spec, Constraints and section 11
  item 1). Suites are blind to layout, so the stage ends with the look handed over and
  asked for (Task 7), never with a claim that it was seen.
- **Seed determinism.** The same seed and options give the same buoy. No `Math.random`.
- **New draws in a late forked substream.** `base.fork('linkbuoy')`, exactly three draws
  in this order: `m0 = rng.angle()`, `inc = rng.range(0, 5) * DEG`, `lan = rng.angle()`.
  `argp` is 0 and is not drawn. A fourth draw later means a new label, never a fourth
  draw on this one (`src/rng.js:76-80`: a fork depends on the parent's seed and the label
  only).
- **Existing systems must not move.** The buoy never enters `sys.ports`, never passes
  through `settleLatePorts` or `attachPort` (which pushes to `sys.ports`,
  `src/generate.js:6358`), and has `market: null`. It is attached after `attachFab` and
  immediately before `buildLanes` (`src/generate.js:1735-1740`).
- **Exact values.** Main port (`Gen.mainPort`): of the entries of `sys.ports`, in that
  array's order, those with `p.market && !p.classified && !p.dug && !p.playerStation &&
  !p.fleet && p.market.role !== 'carrier'`; the first of them whose
  `p.market.role === 'highport'`, else the first of them, else `null`. Host: the planet
  (never a moon) the main port is on. With no main port: the innermost planet, which is
  the body with `kind === 'planet'` and an `orbit` whose `orbit.a` is smallest, each
  measured about its own parent (a companion star's planets are counted with the
  primary's), ties going to the earlier in `sys.bodies`. Never the primary star. Orbit:
  circular, `a = 14` host radii; where that is more than `0.4` of the host's Hill radius,
  `a = max(3 radii, 0.4 Hill)`. `radius` 0.03 km, `mass` 0, `mu` 0, `e` 0, `argp` 0, `inc`
  0 to 5 degrees. Id `<hostId>lb`. Name `'Link buoy'`, fixed; `typeName`
  `'FTL link buoy'`. Runs when `opts.faction && !opts.empty && !opts.noBuoy`.
- **Measured, and the tests hold them** (kawartha / ontario / manifest): 221 / 216 / 222
  buoys; the innermost-planet fallback taken 0 / 0 / 0 times; lowest orbit 7.96 / 5.87 /
  6.43 host radii; no id clash; the contract's port moves in 0 / 1 / 0 systems (Belolm,
  ontario); finding a black site moves no buoy (39 / 22 / 21 sites); the nearest any buoy
  comes to the orbit of a station of its own world is 86.7 km clear of that station's hull
  (Lantern Relay, Gamma Sefran, kawartha).
- **Its name, and where the star's name is added.** The body's name is `Link buoy`, and
  the pages that list one system's bodies print it bare, as they print every body: the nav
  list, the bodies page, the focus line, the lock's box on the glass, the NAV page,
  `Alongside`, `SET SPEED ... against`, the aft view. Where a reader could be thinking of
  another star, or where the game speaks of it as a thing in the world, the star's name is
  composed from `G.here` as `<Star> link buoy`: the COMMS row, the hail, the label in
  space and on the map, the fuel contract.
- **No save-version bump, and no saved field.** `VERSION` stays 6 (`src/save.js:104`).
  Stage 1 touches `src/save.js` not at all: `G.buoys` is stage 5.
- **`nodeStar`, `nodeState`, `RELAY_LY` and `src/radio.js` are unchanged.** The radio's
  dark-uplink sentence (`src/radio.js:1327`) keeps its words until stage 2 rewrites it.
- **Additive.** A system with no buoy is the object it was, key for key: `sys.buoy` is set
  only when a buoy is attached.
- **Refusals carry reasons.** Asking to dock gives exactly `No berth on a link buoy.`
- **`test/wars-pin.json` is byte for byte the same.** The proof is
  `test/wars.test.js:135-140`, which reads the pin and holds the engine to it on ten
  seeds; `git status` only shows that nobody edited the file. `test/milsats.test.js`,
  `test/wars.test.js`, `test/warstory.test.js`, `test/islands.test.js` and
  `test/comsats.test.js` pass with no edit. A red one means the buoy leaked into a list:
  a bug here, not a test to update.
- **The universe pin** may gain lines and may not move or lose one (Task 1). The building
  session does **not** record it again. Task 8 does, once, and only after the owner has
  looked at the buoy and has said to: the pin on disk dates from 2026-11-23, and recording
  it also freezes 418 things that are not this work's (Decision 1).
- **Every new test file joins a group in `tools/run-tests.js` in the task that creates
  it.** A file in no group makes every group fail at the start.
- **Tests are run one file at a time:** `node test/<name>.test.js`. Never the whole
  runner from an agent session, never `require('./tools/run-tests.js')`. Whole groups are
  for the target machine (CLAUDE.md, "Toolchain quirks"). A fresh worktree needs
  `npm run unpack` before any test that boots the game.
- **Text never overlaps, and the full wording is drawn.** `test/textoverlap.test.js`
  passes on clipped text, so each new or changed line of words also has a check that the
  whole sentence was drawn or said.
- **Comments explain why and keep their history.** Extend the comment blocks at the lines
  this plan changes. The header of `src/comsats.js` says relays are not bodies and the
  generator is not touched: it gains a dated paragraph saying the uplink now is one.
- **Never quote the owner word for word** in code, comments, tests, the changelog or the
  spec. State her decision in plain prose with its date. No model names anywhere.
- **Commits** are by path:
  `git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -m "<message>" -- <paths>`,
  the message ending with the session's two trailer lines. No push, no history rewrite.

## Not in this stage

- Routing, reach, delay, `route`, `carries`, `netStamp`, 12 ly links (stage 2).
- The Trade order by radio (stage 3). The worth rule (stage 4).
- A buoy that is gone: hull, shots, the crime, war spans, replacement, `G.buoys`, the map's
  broken ring, the core contract (stage 5). The `DESTROYED` words and the wreck mesh are
  built here because the spec's stage 1 test names three states, but nothing in play
  reaches them except the legacy `G.relaysGone`, which nothing writes. The tests set it by
  hand.
- The System channel row (stage 6).
- The "Comms relay" station crate (`src/construction.js:79-80`): unchanged.

## Review Focus

Five conditions most likely to bite a player that the ordinary tests of a task would not
meet. Each has its test in the task that owns the code.

1. **The same star built through another door.** The game builds a system with
   `Galaxy.systemOpts` plus `reveal` (`src/main.js:524`), the chart and the dev launcher
   with `systemOpts` alone (`src/screens.js:11871`, `src/devlaunch.js:230-232`). Through
   those doors the buoy must be one body on one orbit, or a career would see it jump the
   day a black site was found. Test in Task 1, on every claimed star of three seeds that
   hides a site (82 of them), and on a sample under `noFab` and with no lanes, workers or
   escorts. **It is not the same through every door, and the plan no longer says so.** An
   option that changes which ports exist or which are classified changes the main port,
   and the buoy goes with it, by the rule: `noBlackSites` moves Belolm's (ontario),
   `noResorts` moves Draost's (ontario), `noTwilight` moves 40 / 35 / 42. Only tests pass
   those three. The one caller in `src/` that builds another way is the wars
   (`src/wars.js:151`, its own options, no restriction), where Belolm's buoy would stand
   over another world; the wars read nothing of a buoy, so they build without one
   (Decision 5).
2. **The world where the buoy is the only thing in orbit.** On kawartha 7 host planets
   have no orbital station but the buoy (measured for this plan). Every reader that asks
   "is there a station over this world" meets the buoy alone there: the home station, a
   crime's witness, a wing ship's stowing, the focus camera. Tests in Task 4, on those
   systems by search.
3. **The buoy as the thing she points at.** Locked, tracked by the camera, selected on
   COMMS, hailed, forced, intercepted and then asked for a berth, held against at a set
   speed, each with a frame drawn in the 2D path. A body with `mass: 0`, `mu: 0` and
   `market: null` in the nav lock is new, and an approach flown at it puts the ship at NaN
   on the first frame (`st.dockCaptureRadius` is undefined, `src/main.js:6711-6712`).
   Tests in Tasks 3, 4 and 5.
4. **The state at its edges.** One second before a lapse, on it, one second before the
   tender; a lapse ended early by fuel (`G.rtgFixed`); her own live com-sat over a star
   whose buoy is dark (`nodeStar` is true, the buoy is still dark); an unclaimed star with
   her com-sat (no buoy, no row); deep space with `G.here` null. Tests in Task 3.
5. **The contract where the ports are odd.** The main port on a moon (the buoy is on the
   planet above it); a Syndicate hold, where no port wears civilian livery; Belolm, where
   today's contract names a classified naval berth; a system whose every market is
   classified or the fleet's (none measured: built by hand), where the buoy falls back to
   the innermost planet and no contract is posted. Tests in Tasks 1 and 2.

## File structure

| File | Stage 1 change |
|---|---|
| `src/generate.js` | `LINK_BUOY`, `mainPort`, `attachLinkBuoy`, one call before `buildLanes`, three exports (`hillRadius` is exported already, 7170) |
| `src/wars.js` | `noBuoy: true` on the one build at 151 |
| `src/missions.js` | the uplink contract reads `Gen.mainPort`; its words |
| `src/comsats.js` | `buoyState`, `buoyName`, `buoyWho`, `buoyFlag`, `buoyRow`; header note |
| `src/icons.js` | `buoy`, `buoy-down`, `buoy-gone` |
| `src/screens.js` | COMMS: the buoy's own row and its one option; the com-sat row's words |
| `src/combat.js` | `witnessNear` skips a buoy |
| `src/wing.js` | `nearestBody` skips a buoy |
| `src/main.js` | start and home walks, dock candidates, the T hint, the speed hold's walk, the focus camera, the hail, the NAV page, the scope blip, the RELAY page's words, the draw branch and mesh |
| `test/linkbuoy.test.js` | new, rules: generation, invariance, contract, words, witness, wing, icons |
| `test/linkbuoyplay.test.js` | new, the booted game: keys, pages, frames |
| `test/twilight.test.js`, `test/textoverlap.test.js`, `test/tutorial.test.js` | one change each |
| `tools/run-tests.js` | the two new files, in `economy` and `view` |
| `tools/probe-linkbuoy.js`, `tools/electron-probe.cjs` | the look, for whoever may take it (Task 7) |
| `CHANGELOG.md`, the spec | Tasks 6 and 7 |
| `test/universe-pin.json` | not in this build: Task 8, held for the owner |

**Every line of the spec's grep, and why it is left alone.** `grep -n "kind === 'station'\|kind !== 'station'\|isStation(" src/*.js`
gives 65 lines. Those this plan changes are in the tasks. The cockpit seats
(`src/main.js:2465-2482`, `shipdeck.js`, `customdeck.js`) share the word and are not it. The
rest, read on 2026-12-29:

- *Right as they are for a buoy.* `src/main.js:15168` (`fieldLocal` climbs from a station
  to its world); `6987` and `7101` (the intercept treats it as a station and stands off
  4.8 km; Decision 17); `8411` and `src/screens.js:621` (the nav list and the bodies page
  list it, on purpose); `6108` (`autoGate` runs only in a docking approach, which a buoy
  never gets); `9183` (forcing a panel asks `contact.kind`, and the buoy's contact is of
  its own kind, so it answers that nothing there has a ground channel); `9931` (the orbit
  hold wants `mu > 0`); `10329, 10368, 10379, 10554` (the set speed's `ref.kind`, which is
  `'station'` for a buoy, on purpose: Task 4); `27545` (asks whether she is docked there);
  `src/sim.js:6709` (no impact with a station, so none with a 60 m mast) and `6912` (wants
  `mass > 0`); `src/devlaunch.js:519` (a station's host is its parent).
- *Ask for a market, a surface, or a port.* `src/main.js:14313` and `27926` (world-only);
  `src/combat.js:6727`, `src/devlaunch.js:263` and `src/rumours.js:329` (`market`, or the
  rumour net's port list); `src/reentry.js:79` and `src/survey.js:156` (`surface`, a
  latitude, or a market); `src/sim.js:1042, 2952, 5719, 5826, 6211, 10115` and
  `src/main.js:2246, 9367` (honour `docking: false` already, and walk `sys.ports`);
  `src/generate.js:2917` (`orbitalPort`, asked only of ports).
- *Run before the buoy exists.* `src/generate.js:1147, 1558, 1593, 4152` and
  `src/rings.js:194` (rings are built at `src/generate.js:1642`, so no ring lane is cut for
  it). Task 1's comparison of all 512 systems whole is the proof.
- *Not what the spec took it for.* `src/main.js:5266` is not a dock-candidate walk: it
  preselects the row of the port she is docked at when COMMS opens, by `kind === 'station'`
  and the docked id. A buoy's row has its own kind and nothing docks at one, so it needs
  no filter (Decision 19; noted in the spec).
- *Draw it as a station-coloured mark, and that is meant* (Decision 13): the orbit-line
  pass (`src/main.js:14185-14221`, a teal ring 14 radii out, in the window of zoom where a
  station's ring is drawn); the aft view (`24315-24333`, a green dot, and `Link buoy` only
  when it is more than 3 px across); the second scope (`27062-27068`) and the radar
  (`31018`), which colour by `bodyDotColor('station')`, `#7dffb0` (`30970`). The first
  scope (`24213`) gets a shape of its own in Task 4; its colour is that same green.
  `src/screens.js:1056` is the glyph drawn when `Icons` is absent: a barred square.

---

### Task 1: The buoy is generated, and nothing else moves

**Files:**
- Modify: `src/generate.js` (new functions above `generateSystem`, 1168; the call at 1735;
  the export object, 7078)
- Modify: `src/wars.js` (151)
- Create: `test/linkbuoy.test.js`
- Modify: `tools/run-tests.js` (`economy` group, after `test/comsats.test.js`, line 127)
- Modify: `test/twilight.test.js` (46-47, and the comment at 41-45)

**Interfaces:**
- Produces, on `Gen`:
  - `LINK_BUOY = { A_RADII: 14, HILL_FRAC: 0.4, MIN_RADII: 3, RADIUS_KM: 0.03, INC_MAX_DEG: 5, COLOR: '#9fd8ff' }`.
  - `mainPort(sys) -> port | null`: the rule under "Exact values", word for word.
    Generator data only: it must not read `global.Combat`. A highport is told by
    `p.market.role === 'highport'` and nothing else, as the contract told it
    (`src/missions.js:1112`).
  - `attachLinkBuoy(sys, base, opts) -> body | null`. Returns null and changes nothing when
    `!opts.faction || opts.empty || opts.noBuoy`, when there is no planet, or when
    `sys.byId[hostId + 'lb']` exists. The host is `mainPort(sys).parentBody`, climbed
    through `parentBody` (else `sys.byId[orbit.parent]`) until `kind === 'planet'`; with no
    main port, or a climb that ends anywhere but a planet, the innermost planet as "Exact
    values" defines it. Hill radius: `hillRadius(host.mass, P.mass, host.orbit.a, host.orbit.e)`
    with `P = host.parentBody || sys.byId[host.orbit.parent] || sys.root`. The three draws
    are taken before the host is looked for, so the stream does not depend on the host.
  - The body, exactly:
    `{ id: host.id + 'lb', name: 'Link buoy', kind: 'station', type: 'station', typeName: 'FTL link buoy', buoy: true, docking: false, market: null, faction: opts.faction.id, radius: 0.03, mass: 0, color: LINK_BUOY.COLOR, children: [], depth: (host.depth || 0) + 1, mu: 0, parentBody: host, orbit: { parent: host.id, a, e: 0, inc, lan, argp: 0, m0, period: K.period(a, host.mu) } }`.
  - It joins `host.children`, `sys.bodies` (pushed last), `sys.byId` and `sys.buoy`, and
    clears `sys._cache.t`, `sys._traffic` and `sys._ships` as `attachPort` does
    (`src/generate.js:6359-6360`). Not `sys.ports`, not `sys.pads`.
- `src/wars.js:151`: the claimed star's options become
  `{ faction: fac, allFactions: gal.factions, noFab: true, noBuoy: true }`, with a line added
  to the comment above it (Review Focus 1: the wars read ore rows of ports with markets and
  nothing of a buoy; built with these options and no restriction, one star's buoy would
  stand over another world than the game's).
- `test/twilight.test.js:46-47`: both builds gain `noBuoy: true` beside `noResorts` and
  `noFab`, and the comment at 41-45 gains a sentence: the link buoy (2026-12-29) stands over
  the main port's world, which a twilight port can change (40 of 221 on kawartha), so its id
  differs between the two builds; `linkbuoy.test.js` holds it. Without this the file fails
  at `every old body keeps its id`. Line 100 is not changed.
- Consumes: `hillRadius` (309), `K.period`, `DEG`, `isStation` (5727).

- [ ] **Step 0: The baseline, before any edit.** `node test/universe-pin.test.js`.
  Expected: `added since the pin (additive, fine): 148`, `grown on purpose where it
  stands (STATION_MIN): 17`, `5 passed, 0 failed`. `node test/wars.test.js`: `53 passed,
  0 failed`. Write the three figures into the commit message of Step 5.

- [ ] **Step 1: Write the failing tests.** `test/linkbuoy.test.js`, whole. Its head:

```js
/* linkbuoy.test.js - the FTL link buoy, stage 1: the rules (2026-12-29).
 *
 *     node test/linkbuoy.test.js
 *
 * Every claimed system has one buoy, generated, and nothing else in the
 * system moves for it. The booted game is asked in linkbuoyplay.test.js. */
'use strict';
global.window = global.window || global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
require('../src/rings.js');
var Sim = require('../src/sim.js');
require('../src/rumours.js');
var Cs = require('../src/comsats.js');
require('../src/tradeanalyser.js');
var Ms = require('../src/missions.js');
var Mil = require('../src/milsats.js');
var Sv = require('../src/survey.js');
var F = require('../tools/universe-fingerprint.js');
var fs = require('fs'), path = require('path');
var RNG = global.RNG, V = global.V, DAY = 86400, DEG = Math.PI / 180;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
```

  Then the body for this task, and last in the file, always, the two lines
  `console.log('\n' + pass + ' passed, ' + fail + ' failed');` and
  `process.exit(fail ? 1 : 0);` (later tasks append above them):

```js
function opts(gal, st, extra) { var o = {}, b = Galaxy.systemOpts(gal, st); for (var k in b) o[k] = b[k]; for (var e in (extra || {})) o[e] = extra[e]; return o; }
function build(gal, st, extra) { var s = Gen.generateSystem(st.seed, opts(gal, st, extra)); s.starId = st.id; return s; }
function planetOf(b) { while (b && b.kind !== 'planet') b = b.parentBody; return b; }
function mark(sys) { return sys.buoy ? JSON.stringify([sys.buoy.id, sys.buoy.orbit]) : 'none'; }
/* The contract's rule as it stood before this stage (src/missions.js:1111-1112), with
 * Combat.fleetPort written out; it had no not-classified test. */
function oldMain(sys) {
  var civ = (sys.ports || []).filter(function (p) { return p.market && !p.dug && !p.playerStation && !p.fleet && p.market.role !== 'carrier'; });
  return civ.filter(function (p) { return p.market.role === 'highport'; })[0] || civ[0] || null;
}
/* The whole object, cycles cut at the first visit, caches left out. */
function canon(root) {
  var seen = new Map();
  function w(x, at) {
    if (x === null || typeof x !== 'object') return typeof x === 'function' ? undefined : (typeof x === 'number' && !isFinite(x) ? String(x) : x);
    if (seen.has(x)) return { $ref: seen.get(x) };
    seen.set(x, at);
    if (Array.isArray(x) || ArrayBuffer.isView(x)) { var a = []; for (var i = 0; i < x.length; i++) a.push(w(x[i], at + '/' + i)); return a; }
    var o = {}; Object.keys(x).sort().forEach(function (k) { if (k === '_cache' || k === '_traffic' || k === '_ships' || k === '_relays' || k === '_relaysStar' || k === '_plats' || k === '_platsStar') return; var v = w(x[k], at + '/' + k); if (v !== undefined) o[k] = v; });
    return o;
  }
  return JSON.stringify(w(root, ''));
}
function strip(sys) { var b = sys.buoy, h = b.parentBody; h.children.splice(h.children.indexOf(b), 1); sys.bodies.splice(sys.bodies.indexOf(b), 1); delete sys.byId[b.id]; delete sys.buoy; return b; }

console.log('--- one buoy in every claimed system ---');
var L = Gen.LINK_BUOY;
check('the numbers are the design\'s', L.A_RADII === 14 && L.HILL_FRAC === 0.4 && L.MIN_RADII === 3 && L.RADIUS_KM === 0.03 && L.INC_MAX_DEG === 5);
/* claimed stars, lowest orbit in host radii, the systems where the contract's port moves,
 * and the stars whose buoy has another host under noBlackSites and under noResorts. */
var MEASURED = { kawartha: [221, 7.96, '', '', ''], ontario: [216, 5.87, 'Belolm', 'Belolm', 'Draost'], manifest: [222, 6.43, '', '', ''] };
var kaw = null, kawSys = {}, gals = {}, nearest = Infinity, nearestAt = '';
Object.keys(MEASURED).forEach(function (seed) {
  var gal = gals[seed] = Galaxy.build(seed), n = 0, bad = [], fallback = 0, lowest = Infinity, unclaimedWith = 0;
  var portMoved = [], revealMoved = [], gameDoorMoved = [], noSites = [], noResorts = [], offRule = [], sites = 0;
  if (seed === 'kawartha') kaw = gal;
  gal.stars.forEach(function (st) {
    var sys = build(gal, st), b = sys.buoy;
    if (seed === 'kawartha') kawSys[st.id] = sys;
    if (!st.factionId) { if (b || sys.bodies.some(function (x) { return x.buoy; })) unclaimedWith++; return; }
    n++;
    var main = Gen.mainPort(sys), host = b && b.parentBody;
    if (!main) fallback++;
    var ok = b && sys.bodies.filter(function (x) { return x.buoy; }).length === 1 &&
      b.id === host.id + 'lb' && sys.byId[b.id] === b && sys.bodies[sys.bodies.length - 1] === b &&
      host.kind === 'planet' && host.children.indexOf(b) >= 0 && (!main || planetOf(main) === host) &&
      sys.ports.indexOf(b) < 0 && (sys.pads || []).indexOf(b) < 0 && !/^b\d+$/.test(b.id) &&
      b.name === 'Link buoy' && b.kind === 'station' && b.type === 'station' && b.typeName === 'FTL link buoy' &&
      b.buoy === true && b.docking === false && b.market === null && b.faction === st.factionId &&
      b.radius === 0.03 && b.mass === 0 && b.mu === 0 && Array.isArray(b.children) && b.children.length === 0 &&
      b.depth === (host.depth || 0) + 1 && b.color === L.COLOR &&
      b.orbit.parent === host.id && b.orbit.e === 0 && b.orbit.argp === 0 &&
      b.orbit.inc >= 0 && b.orbit.inc <= 5 * DEG && b.orbit.period > 0 && isFinite(b.orbit.period);
    if (!ok) { bad.push(st.name); return; }
    var P = host.parentBody || sys.byId[host.orbit.parent] || sys.root;
    var hill = Gen.hillRadius(host.mass, P.mass, host.orbit.a, host.orbit.e);
    var want = 14 * host.radius; if (want > 0.4 * hill) want = Math.max(3 * host.radius, 0.4 * hill);
    if (Math.abs(b.orbit.a - want) > 1e-9 * want) bad.push(st.name + ' orbit');
    lowest = Math.min(lowest, b.orbit.a / host.radius);
    host.children.forEach(function (c) { if (c !== b && c.kind === 'station' && !c.surface && c.orbit) { var gap = Math.abs(c.orbit.a - b.orbit.a) - (c.radius || 0); if (gap < nearest) { nearest = gap; nearestAt = seed + ' ' + st.name + ' ' + c.name; } } });
    if (oldMain(sys) !== main) portMoved.push(st.name);
    /* Review Focus 1: the doors. */
    var here = mark(sys);
    if (st.blackSite) { sites++; var rv = {}; rv[st.blackSite.id] = true; if (mark(build(gal, st, { reveal: rv })) !== here) revealMoved.push(st.name); }
    if (n % 9 === 0 && (mark(build(gal, st, { noFab: true })) !== here || mark(build(gal, st, { noLanes: true, noWorkers: true, noEscorts: true })) !== here)) gameDoorMoved.push(st.name);
    if (st.blackSite || st.restricted || n % 9 === 0 || st.name === MEASURED[seed][4]) {
      [[{ noBlackSites: true }, noSites], [{ noResorts: true }, noResorts]].forEach(function (d) {
        var s = build(gal, st, d[0]), m = Gen.mainPort(s);
        if (!s.buoy || (m && planetOf(m) !== s.buoy.parentBody)) offRule.push(st.name);
        if (mark(s) !== here) d[1].push(st.name);
      });
    }
  });
  check(seed + ': ' + MEASURED[seed][0] + ' claimed stars, each with exactly one buoy as specified', n === MEASURED[seed][0] && bad.length === 0, n + ' claimed; bad: ' + bad.slice(0, 5).join(', '));
  check(seed + ': no unclaimed system has one', unclaimedWith === 0, String(unclaimedWith));
  check(seed + ': the innermost-planet fallback is never taken', fallback === 0, String(fallback));
  check(seed + ': the lowest stands ' + MEASURED[seed][1] + ' radii up, never under 3', Math.abs(lowest - MEASURED[seed][1]) < 0.01 && lowest >= 3, lowest.toFixed(3));
  check(seed + ': the main port is the port the contract named before, but for ' + (MEASURED[seed][2] || 'none'), portMoved.join(',') === MEASURED[seed][2], portMoved.join(','));
  check(seed + ': finding a system\'s black site does not move its buoy (' + sites + ' sites)', sites > 10 && revealMoved.length === 0, revealMoved.join(', '));
  check(seed + ': nor does building without the fab, or without lanes, workers and escorts', gameDoorMoved.length === 0, gameDoorMoved.join(', '));
  check(seed + ': under noBlackSites and noResorts the buoy still stands over that build\'s own main port', offRule.length === 0, offRule.join(', '));
  check(seed + ': and its host differs from the game\'s only where measured (' + (MEASURED[seed][3] || 'none') + '; ' + (MEASURED[seed][4] || 'none') + ')', noSites.join(',') === MEASURED[seed][3] && noResorts.join(',') === MEASURED[seed][4], noSites.join(',') + ' ; ' + noResorts.join(','));
});
check('no buoy shares an orbit with a station of its world: the nearest is tens of kilometres clear', nearest > 50, nearest.toFixed(1) + ' km, ' + nearestAt);
/* Wars.summaries builds with its own options and no restriction, so Belolm's buoy would stand
 * over another world there. It reads nothing of a buoy, so it builds without one. */
check('the wars build every star without a buoy', /noFab: true, noBuoy: true \}/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'wars.js'), 'utf8')));

console.log('\n--- its own stream, its own switch ---');
var home = kaw.home, hs = kawSys[home.id], hb = hs.buoy;
var r = new RNG(home.seed).fork('linkbuoy'), m0 = r.angle(), inc = r.range(0, 5) * DEG, lan = r.angle();
check('three draws from linkbuoy, in the order m0, inc, lan', hb.orbit.m0 === m0 && hb.orbit.inc === inc && hb.orbit.lan === lan);
check('the same on a second build', JSON.stringify(build(kaw, home).buoy.orbit) === JSON.stringify(hb.orbit));
check('noBuoy leaves it out, and no key behind', !('buoy' in build(kaw, home, { noBuoy: true })));
check('a bare generateSystem(seed) has none', !Gen.generateSystem(home.seed).bodies.some(function (x) { return x.buoy; }));
var mag = kaw.stars.filter(function (s) { return Gen.starPreview(s.seed).exotic === 'mag'; })[0];
check('a magnetar handed a faction still has none', !!mag && !Gen.generateSystem(mag.seed, { faction: kaw.factions[0], allFactions: kaw.factions }).bodies.some(function (x) { return x.buoy; }));
check('it keeps its orbit: on its radius at three dates', [0, 3.3 * DAY, 4000 * DAY].every(function (t) {
  return Math.abs(V.dist(Sim.bodyPosition(hb, hs, t), Sim.bodyPosition(hb.parentBody, hs, t)) / hb.orbit.a - 1) < 1e-9; }));

console.log('\n--- nothing else moves ---');
var differ = [], relayDiff = 0, platDiff = 0, shipDiff = 0, oreDiff = 0, compared = 0;
kaw.stars.forEach(function (st) {
  var A = build(kaw, st, { noBuoy: true }), B = build(kaw, st);
  var rA = JSON.stringify(Cs.relaysFor(A, st.id)), rB = JSON.stringify(Cs.relaysFor(B, st.id)); if (rA !== rB) relayDiff++;
  var pA = JSON.stringify(Mil.platformsFor(A, st, kaw)), pB = JSON.stringify(Mil.platformsFor(B, st, kaw)); if (pA !== pB) platDiff++;
  if (st.factionId && compared % 4 === 0) {
    var ids = function (s) { return JSON.stringify(Sim.shipsAll(s, 3 * DAY).map(function (x) { return [x.id, x.pos.x, x.pos.y, x.pos.z]; })); };
    if (ids(A) !== ids(B)) shipDiff++;
    var host = B.buoy.parentBody; if (JSON.stringify(Sv.deposits(A.byId[host.id], A)) !== JSON.stringify(Sv.deposits(host, B))) oreDiff++;
  }
  if (B.buoy) strip(B);
  if (canon(A) !== canon(B)) differ.push(st.name);
  compared++;
});
check('all 512 kawartha systems, whole, are the same with the buoy taken back out', compared === 512 && differ.length === 0, differ.slice(0, 5).join(', '));
check('the relay sats are the same', relayDiff === 0, String(relayDiff));
check('the defence platforms are the same', platDiff === 0, String(platDiff));
check('every hull is where it was', shipDiff === 0, String(shipDiff));
check('the host world\'s survey is the same', oreDiff === 0, String(oreDiff));

console.log('\n--- what a career stands on ---');
var pin = JSON.parse(fs.readFileSync(path.join(__dirname, 'universe-pin.json'), 'utf8'));
var now = F.fingerprint(), res = F.compare(pin.print, now), dealt = F.compare(pin.print, F.fingerprint(true)).moved;
/* The pin test's own rule (test/universe-pin.test.js:38-46): a yard grown where it stands
 * differs from the pin in one print or the other, never in both. A real move is in both. */
var movedBoth = res.moved.filter(function (k) { return dealt.indexOf(k) >= 0; });
var sampled = 0, wrong = [];
F.SEEDS.forEach(function (seed) {
  var gal = gals[seed] || Galaxy.build(seed);
  Object.keys(now[seed].systems).forEach(function (sid) {
    var st = gal.stars.filter(function (s) { return s.id === sid; })[0], keys = Object.keys(now[seed].systems[sid]);
    var b = keys.filter(function (k) { return /^b:.*lb$/.test(k); }).length, other = keys.filter(function (k) { return /lb$/.test(k) && !/^b:/.test(k); }).length;
    var claimed = !!(st && st.factionId) && Gen.starPreview(st.seed).exotic !== 'mag';
    if (claimed) sampled++;
    if (b !== (claimed ? 1 : 0) || other !== 0) wrong.push(seed + '/' + sid);
  });
});
check('in the print every sampled claimed system has exactly one b: line for its buoy, no other system has one, and none is a p: line', sampled === 30 && wrong.length === 0, sampled + ' sampled; wrong: ' + wrong.join(', '));
check('nothing in the pin has moved, and nothing has gone', movedBoth.length === 0 && res.removed.length === 0, movedBoth.slice(0, 4).join(', ') + ' ' + res.removed.slice(0, 4).join(', '));
```

  The pin check counts buoy lines in the fresh print, system by system, not lines "added
  since the pin": the pin holds 30 systems a seed and the print has 35, so one of the 30
  buoys (`manifest/s450`) is in a system the pin has never held, and `compare` passes over
  it. And it counts a move only when it is in both comparisons, by the pin test's own
  rule. So the check holds today and would hold after Task 8.

- [ ] **Step 2: Register and run.** Add `'test/linkbuoy.test.js'` to the `economy` group
  after `'test/comsats.test.js'`. `node test/linkbuoy.test.js`. Expected: FAIL at
  `Cannot read properties of undefined (reading 'A_RADII')`.
- [ ] **Step 3: Implement** `LINK_BUOY`, `mainPort` and `attachLinkBuoy` above
  `generateSystem`; the call `attachLinkBuoy(sys, base, opts);` on its own line between
  `if (!opts.noFab) attachFab(sys);` and `if (!opts.noLanes) buildLanes(sys);`; the three
  exports; the option at `src/wars.js:151`; the two options in `test/twilight.test.js`. The
  comment above the call says why here (after every port exists, before the three passes
  that take ports with markets), why it is not a port, and that `opts.noBuoy` leaves it out
  so the suite can prove nothing else moved. The comment above `attachLinkBuoy` says why
  the name is fixed (the generator is not handed the galaxy's star, and `sys.name` lacks
  the Greek-letter prefix in 45 / 55 / 60 claimed systems), why a planet and never a moon
  (0.4 Hill of a small moon is under its ground), why never the primary star (a body whose
  parent is the root moves the jump ring, `src/slipspace.js:952-972`), why `children`,
  `type`, `depth` and `color` are set (`cycleFocus` reads them unguarded), and that its
  14 radii is not kept clear of the ports' orbits the way a port's is
  (`src/generate.js:5744-5752`) and why that is accepted (Decision 7).
- [ ] **Step 4: Run.** `node test/linkbuoy.test.js`: `43 passed, 0 failed` (about half a
  minute: it builds three galaxies' systems, some several times). Then, each alone and
  each expected green: `node test/universe-pin.test.js` (now `added since the pin: 177`,
  which is the 148 and 29 buoys; `grown: 17`; `5 passed`), `node test/wars.test.js`
  (`53 passed`: this is the proof that the wars pin has not moved),
  `node test/twilight.test.js` (`20 passed`), `node test/milsats.test.js`,
  `node test/comsats.test.js`, `node test/islands.test.js`, `node test/warstory.test.js`,
  `node test/blacksites.test.js`, `node test/icons.test.js`, `node test/physics.test.js`,
  `node test/galaxy.test.js`, `node test/navsystem.test.js`.
- [ ] **Step 5: Commit** the five files: "Link buoy: one generated in every claimed
  system, and nothing else moves".

---

### Task 2: The fuel contract names the buoy, and never a classified port

**Files:**
- Modify: `src/missions.js` (`relayOffers`, 1104-1126; the delivery words at 1241-1242
  need no edit, they print `bodyName`)
- Modify: `test/linkbuoy.test.js` (append)

**Interfaces:**
- Consumes: `Gen.mainPort(sys)` through `global.Gen`.
- Changes in the uplink offer (id `'rt|' + U.key`, unchanged): `main` is
  `global.Gen.mainPort(sys)`; `relayLapse.bodyName` is `'the ' + here.name + ' link buoy'`;
  `core` is `ut + 't RTG fuel for the ' + here.name + ' link buoy, to ' + main.name` then
  `' - the price chain is BROKEN here'` or `' - it fails in ' + N + ' days'`. Pay, tonnes,
  deadline, `bring` and `faction` are as they are.

- [ ] **Step 1: Write the failing tests** (append, above the file's last two lines):

```js
console.log('\n--- the fuel contract ---');
function uplinkOffer(gal, st, sys, t) {
  var port = sys.ports.filter(function (p) { return p.market && !p.classified; })[0];
  return Ms.boardAt(port, sys, gal, st, t, {}).filter(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; })[0];
}
function firstLapse(st) { for (var j = 0; j < 60; j++) { var x = Cs.lapse(st.id, Cs.UPLINK, j); if (x) return x; } return null; }
var ont = gals.ontario, bel = ont.stars.filter(function (s) { return s.name === 'Belolm'; })[0], bs = build(ont, bel), bl = firstLapse(bel);
var early = uplinkOffer(ont, bel, bs, bl.from - 5 * DAY), late = uplinkOffer(ont, bel, bs, bl.from + DAY);
check('Belolm: the contract no longer names the classified naval berth', !!early && !bs.byId[early.toPortId].classified && early.toName === 'Lowgate Landing', early && early.toName);
check('and its port is on the buoy\'s planet', planetOf(bs.byId[early.toPortId]) === bs.buoy.parentBody);
check('ahead of the lapse it says so', early.core === '4t RTG fuel for the Belolm link buoy, to Lowgate Landing - it fails in 5 days', early.core);
check('in the lapse it says the price chain is broken', late.core === '4t RTG fuel for the Belolm link buoy, to Lowgate Landing - the price chain is BROKEN here', late.core);
check('the lapse it fixes is the same one, named for the buoy', early.id === 'rt|' + bl.key && early.relayLapse.bodyName === 'the Belolm link buoy' && early.tonnes === Cs.RTG_LOAD_T);
/* Review Focus 5. */
var odd = { moon: 0, hold: 0, wrong: [] };
kaw.stars.forEach(function (st) {
  if (!st.factionId) return;
  var sys = kawSys[st.id], main = Gen.mainPort(sys), lp = firstLapse(st);
  var onMoon = main.parentBody.kind === 'moon', hold = !sys.ports.some(function (p) { return p.livery === 'civ'; });
  if (!onMoon && !hold) return;
  if (onMoon) odd.moon++; if (hold) odd.hold++;
  var o = lp && uplinkOffer(kaw, st, sys, lp.from + DAY);
  if (!o || o.toPortId !== main.id || planetOf(sys.byId[o.toPortId]) !== sys.buoy.parentBody) odd.wrong.push(st.name);
});
check('a main port on a moon, and a hold with no civilian livery: contract and buoy share a planet', odd.moon > 0 && odd.hold > 0 && odd.wrong.length === 0, JSON.stringify(odd).slice(0, 160));
var bare = build(kaw, kaw.home, { noBuoy: true });
bare.ports.forEach(function (p) { if (p.market) p.classified = { kind: 'works', unlisted: true }; });
check('a system whose every market is classified has no main port', Gen.mainPort(bare) === null);
var fb = Gen.attachLinkBuoy(bare, new RNG(kaw.home.seed), opts(kaw, kaw.home));
var inner = bare.bodies.filter(function (b) { return b.kind === 'planet' && b.orbit; }).sort(function (a, b) { return a.orbit.a - b.orbit.a; })[0];
check('there the buoy stands over the innermost planet', !!fb && fb.parentBody === inner);
check('and no fuel contract is posted', !Ms.boardAt(bare.ports[0], bare, kaw, kaw.home, firstLapse(kaw.home).from + DAY, {}).some(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; }));
```

- [ ] **Step 2: Run.** `node test/linkbuoy.test.js`. Expected: FAIL at
  `Belolm: the contract no longer names the classified naval berth   Terminus Downport`,
  and the two wording checks.
- [ ] **Step 3: Implement.** Replace the `civ` and `main` lines (1111-1112) with
  `var main = global.Gen && global.Gen.mainPort ? global.Gen.mainPort(sys) : null;` and
  drop the now unused `Cb`. Extend the comment: the rule lives in the generator since
  2026-12-29 so the buoy and its contract cannot name different worlds; what was wrong
  before (a classified berth could be named, found at Belolm on seed ontario) and for
  whom; that the uplink is now a body, the link buoy.
- [ ] **Step 4: Run.** `node test/linkbuoy.test.js` (`52 passed`), then
  `node test/islands.test.js` and `node test/comsats.test.js`. Expected: 0 failed in each.
- [ ] **Step 5: Commit** the two files: "Link buoy: the fuel contract names the buoy, by
  the generator's own main-port rule".

---

### Task 3: Its state, its words, its mark, and its row on COMMS

**Files:**
- Modify: `src/comsats.js` (after `uplinkDark`, 402; export object 661; header)
- Modify: `src/icons.js` (`kindOf` 47-57, `draw` beside `'sat'` 205, the key list if
  `'sat'` is in it)
- Modify: `src/screens.js` (`commsContacts`: the com-sat row 1171, the station loop 1210;
  `commsOptions` before the pod branch, 2515)
- Modify: `src/main.js` (`hailSelected` 9266; the RELAY page's line 25474)
- Modify: `test/linkbuoy.test.js` (append), `test/textoverlap.test.js` (a section after
  the pod section, which ends at 303)
- Create: `test/linkbuoyplay.test.js`
- Modify: `tools/run-tests.js` (`view` group, after `'test/navsystem.test.js'`, line 87)

**Interfaces:**
- Produces, on `Comsats`:
  - `buoyState(G, star, t) -> 'up' | 'down' | 'gone' | null`: null when
    `!star || !star.factionId`; `'gone'` when `G.relaysGone && G.relaysGone[star.id]`
    (the same legacy test `nodeState` makes, so the row and the RELAY strip agree);
    `'down'` when `uplinkDark(G, star.id, t)`; else `'up'`. Her own com-sat does not
    change it.
  - `buoyName(star) -> star.name + ' link buoy'` (`star` is the galaxy's star, so the name
    carries its Greek-letter prefix).
  - `buoyWho(state, day) -> string`, with `day` a whole number printed with thousands
    separators:
    `'FTL link buoy  ·  LIT'`,
    `'FTL link buoy  ·  DARK - on reserve, no desk; tender due day ' + day`,
    `'FTL link buoy  ·  DESTROYED - a replacement is due day ' + day`, and
    `'FTL link buoy  ·  DESTROYED'` when no day is given.
  - `buoyFlag(star) -> star.factionId || null`. One line and a comment: the flag is the
    star's, never the generated `faction` on the body; stage 5's flag reader takes over.
  - `buoyRow(G, star, t) -> { name, who, state, flag } | null`: null when `buoyState` is
    null; for `'down'` the day is `Math.ceil(darkSpan(G, star.id, UPLINK, t).to / DAY)`;
    for `'gone'` no day is given in this stage.
- Produces, on `Icons`: kinds `'buoy'` (the sat shape on a mast, filled), `'buoy-down'`
  (hollow with a slash, as `'sat-down'`), `'buoy-gone'` (as `'sat-gone'`). In `kindOf`,
  before the station line (51), so a buoy never reaches `portKind`: an entry with
  `e.kind === 'buoy'`, or whose `obj.buoy` is set, is `'buoy-down'` when
  `e.state === 'down'`, `'buoy-gone'` when `e.state === 'gone'`, else `'buoy'`. The COMMS
  contact carries `state`, so its glyph is the buoy's state; the nav list's entry carries
  none and shows `'buoy'`.
- COMMS contact: `{ kind: 'buoy', obj: sys.buoy, name: row.name, range, who: row.who, state: row.state, color }`,
  `color` from `G.sys.factionById[row.flag]`, else `G.galaxy.factionById[row.flag]`, else
  `'#9fd8ff'`. In the station loop, as its first statement after
  `if (b.kind !== 'station') continue;` and **before** `if (!shown(b)) continue;` (1212):
  a body with `b.buoy` pushes this row when `G.here`, `G.sys.buoy` and `global.Comsats`
  all exist and `buoyRow` is not null, and then `continue`s either way, so no station row
  is ever made of it.
- `commsOptions(c)` for `c.kind === 'buoy'`: one row
  `{ label: 'No desk on a link buoy', enabled: false, note: c.who, fn: function () {} }`,
  returned before the pod branch (2515) and the station branch (an unhandled kind falls
  through to the rows for a stranger's hull).
- `hailSelected` for `contact.kind === 'buoy'`: `say(contact.name + '  —  ' + contact.who, 5)`
  and return, placed **before** `if (contact.kind !== 'station')` (9269), which would
  otherwise answer `No channel open to <name>`.
- Words: the com-sat row's `'  ·  uplink here DARK - chain broken'` becomes
  `'  ·  link buoy here DARK - price chain broken'`; the RELAY page's `'  ·  UPLINK DARK'`
  and `'  ·  uplink lit'` become `'  ·  LINK BUOY DARK'` and `'  ·  link buoy lit'`.

- [ ] **Step 1: Write the failing tests.** Append to `test/linkbuoy.test.js`:

```js
var Ic = require('../src/icons.js');
console.log('\n--- lit, dark, and what it says ---');
check('lit', Cs.buoyWho('up') === 'FTL link buoy  \u00b7  LIT');
check('dark, with the tender\'s day', Cs.buoyWho('down', 565) === 'FTL link buoy  \u00b7  DARK - on reserve, no desk; tender due day 565');
check('destroyed, with the day in thousands', Cs.buoyWho('gone', 1203) === 'FTL link buoy  \u00b7  DESTROYED - a replacement is due day 1,203');
check('destroyed, with no day known', Cs.buoyWho('gone') === 'FTL link buoy  \u00b7  DESTROYED');
var mir = kaw.home, ml = firstLapse(mir);
check('the start is s0, Mirven, dark from day 499 to day 565', mir.id === 's0' && mir.name === 'Mirven' && Math.ceil(ml.from / DAY) === 499 && Math.ceil(ml.to / DAY) === 565);
check('named from the galaxy\'s star', Cs.buoyName(mir) === 'Mirven link buoy');
check('flagged by the star', Cs.buoyFlag(mir) === mir.factionId);
/* Review Focus 4. */
check('a second before the lapse it is lit', Cs.buoyState({}, mir, ml.from - 1) === 'up' && Cs.buoyRow({}, mir, ml.from - 1).who === 'FTL link buoy  \u00b7  LIT');
check('on the lapse it is dark, tender due day 565', Cs.buoyRow({}, mir, ml.from).who === 'FTL link buoy  \u00b7  DARK - on reserve, no desk; tender due day 565');
check('a second before the tender it is still dark', Cs.buoyState({}, mir, ml.to - 1) === 'down');
check('at the tender it is lit', Cs.buoyState({}, mir, ml.to) === 'up');
var fixed = {}; Cs.fixLapse(fixed, ml, ml.from + DAY);
check('fuel ends the lapse the day it lands', Cs.buoyState(fixed, mir, ml.from + 2 * DAY) === 'up');
var sat = { comsats: [{ star: mir.id, body: 'b1', at: ml.from, fuelTo: ml.to + 300 * DAY }], t: ml.from + DAY };
check('her own live com-sat keeps the star a node and leaves the buoy dark', Cs.nodeStar(sat, mir) === true && Cs.buoyState(sat, mir, sat.t) === 'down');
check('the legacy gone mark reads as destroyed, as the RELAY strip has it', Cs.buoyState({ relaysGone: { s0: true } }, mir, 0) === 'gone' && Cs.nodeState({ relaysGone: { s0: true } }, mir) === 'gone' && Cs.buoyRow({ relaysGone: { s0: true } }, mir, 0).who === 'FTL link buoy  \u00b7  DESTROYED');
var empty = kaw.stars.filter(function (s) { return !s.factionId; })[0];
check('an unclaimed star has no buoy to speak of, com-sat or no', Cs.buoyState({ comsats: [{ star: empty.id, body: 'b1', at: 0 }], t: DAY }, empty, DAY) === null && Cs.buoyRow({}, empty, DAY) === null && Cs.buoyRow({}, null, DAY) === null);
check('nodeStar and the 8 ly link are as they were', Cs.RELAY_LY === 8 && Cs.nodeStar({ t: ml.from + DAY }, mir) === false && Cs.nodeStar({ t: 0 }, mir) === true);

console.log('\n--- its mark ---');
check('a buoy has its own mark, in the nav list and on COMMS', Ic.kindOf({ kind: 'body', obj: hb }, hs) === 'buoy' && Ic.kindOf({ kind: 'buoy', obj: hb }, hs) === 'buoy');
check('and on COMMS the mark is its state', Ic.kindOf({ kind: 'buoy', obj: hb, state: 'up' }, hs) === 'buoy' && Ic.kindOf({ kind: 'buoy', obj: hb, state: 'down' }, hs) === 'buoy-down' && Ic.kindOf({ kind: 'buoy', obj: hb, state: 'gone' }, hs) === 'buoy-gone');
var drawn = ['buoy', 'buoy-down', 'buoy-gone'].map(function (k) {
  var n = 0, c = { globalAlpha: 1, lineWidth: 1, save: function () {}, restore: function () {}, beginPath: function () { n++; }, closePath: function () {}, moveTo: function () {}, lineTo: function () {}, arc: function () {}, quadraticCurveTo: function () {}, fill: function () {}, stroke: function () {}, fillRect: function () { n++; }, strokeRect: function () { n++; }, translate: function () {}, rotate: function () {}, setLineDash: function () {}, fillText: function () { n = NaN; } };
  Ic.draw(c, k, 10, 10, 5, '#9fd8ff'); return n; });
check('all three draw, in strokes and not in text', drawn.every(function (n) { return n > 0; }), drawn.join(' '));
```

  In `test/textoverlap.test.js`, after the pod section (the test is flying in the home
  system, kawartha, by then), with a comment block in that file's manner above it saying
  what the section is and that the `DESTROYED` state is set by hand because nothing in
  play writes it until stage 5:

```js
(function () {
  var Cs = global.Comsats, DAY = 86400, t0 = G.t, gone0 = G.relaysGone, ml = null;
  for (var j = 0; j < 60 && !ml; j++) ml = Cs.lapse(G.here.id, Cs.UPLINK, j);
  try {
    [[ml.from - DAY, 'FTL link buoy  \u00b7  LIT', 'lit'], [ml.from + DAY, 'FTL link buoy  \u00b7  DARK - on reserve, no desk; tender due day 565', 'dark'],
     [ml.from - DAY, 'FTL link buoy  \u00b7  DESTROYED', 'destroyed']].forEach(function (c) {
      G.t = c[0]; var want = c[1], state = c[2];
      /* Nothing in play writes this until stage 5: the legacy mark is set by hand. */
      if (state === 'destroyed') { G.relaysGone = {}; G.relaysGone[G.here.id] = true; } else G.relaysGone = gone0;
      [[1280, 720], [760, 640]].forEach(function (d) {
        var sz = d.join('x');
        size(d[0], d[1]); G.panel = 0; H.frame(16); H.key('F4'); H.frame(16);
        var list = Sc.commsContacts(), at = -1;
        list.forEach(function (k, n) { if (k.kind === 'buoy') at = n; });
        G.commsSel = at; H.frame(16);
        var all = (H.texts || []).join(' ').replace(/\s+/g, ' ');
        ok(sz + ': the buoy is on the comms list as Mirven link buoy', at >= 0 && list[at].name === 'Mirven link buoy');
        ok(sz + ': its line is drawn in full', all.indexOf(want.replace(/\s+/g, ' ')) >= 0, (H.texts || []).filter(function (t) { return /link buoy/i.test(t); }).join(' / '));
        ok(sz + ': not cut with an ellipsis', !(H.texts || []).some(function (t) { return /link buoy.*\u2026$/.test(t); }));
        ok(sz + ': one row, no desk, and none of a stranger\'s', (H.texts || []).some(function (t) { return /No desk on a link buoy/.test(t); }) && !(H.texts || []).some(function (t) { return /docking permission|Piracy|Request market/.test(t); }));
        ok(sz + ': no station row named Link buoy beside it', list.filter(function (k) { return k.obj && k.obj.buoy; }).length === 1);
        page(sz + ' comms, the link buoy ' + state);
      });
    });
  } finally { G.t = t0; G.relaysGone = gone0; G.panel = 0; }
})();
```

  `test/linkbuoyplay.test.js`, new. Its head and its boot, which are
  `test/throttle.test.js`'s (lines 16 to 36 and 63 to 72) with one addition, the line that
  silences the dev launcher's own message:

```js
/* linkbuoyplay.test.js - the FTL link buoy in the booted game (2026-12-29).
 *
 *     node test/linkbuoyplay.test.js
 *
 * The rules are held by linkbuoy.test.js. Here the real main.js is given the
 * keys a pilot would press at a buoy, and its pages and frames are read. */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, R = global.Render, DAY = 86400;
global.DevLaunch || require('../src/devlaunch.js');
var DL = global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function down(k, o) { o = o || {}; H.listeners.keydown.forEach(function (f) { f({ key: k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); }); }
function key(k, o) { down(k, o); H.keyup(k); }
function run(n, ms) { for (var i = 0; i < n; i++) H.frame(ms || 16); }
function said(re) { return re.test(String(G.message || '')); }
/* What a station looks like is not asked here, and painting one through the canvas stub is
 * most of a second a frame (test/throttle.test.js:34-36). */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });

H.start('kawartha');
function clear() {
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.viewMode = 'cockpit'; G.walk = null; G.eva = null;
  G.keys = {}; G.message = ''; G.warpIndex = 0; G.vector = false; G.assist = true; G.flightMode = 'ship';
  G.autodock = null; G.nodeBurn = null; G.cruise = null; G.dockTarget = null; G.speedHold = null; G.heldThrottle = null; G.paused = false;
}
/* Flying, undocked, in the home system: throttle.test.js's orbit() (its lines 69 to 72). */
DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', body: null, radii: 1.7, pose: 'seat' },
  ship: { hull: 'longhaul' }, fit: { standard: true, stock: true, items: [], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
clear(); G.ship.crew = []; G.navTarget = null; G.fine = 0.08; run(2);
/* The dev launcher says its own line 0.6 s in (src/devlaunch.js:599-600, said at
 * src/main.js:10683) and it would land on a line this test reads. */
G.startLine = null; G.message = '';
```

  Then this task's body, and last in the file, always, the two lines
  `console.log('\n' + pass + ' passed, ' + fail + ' failed');` and
  `process.exit(fail ? 1 : 0);`:

```js
console.log('--- the buoy in the booted game ---');
var b = G.sys.buoy, host = b.parentBody, Cs = global.Comsats;
function draw(id) { H.texts = []; G.dashPage(id).draw(global.document.getElementById('x').getContext('2d'), 460, 178); return (H.texts || []).join(' | '); }
function firstLapse(st) { for (var j = 0; j < 60; j++) { var x = Cs.lapse(st.id, Cs.UPLINK, j); if (x) return x; } return null; }
/* At rest `km` from the buoy, off to the side of the line from its world, nose on the buoy. */
function standOff(km) {
  var s = G.ship, st = Sim.bodyStateAt(b, G.sys, G.t), hp = Sim.bodyPosition(host, G.sys, G.t), out = V.norm(V.sub(st.pos, hp));
  var side = V.norm(V.cross(out, Math.abs(out.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }));
  s.pos = V.addScaled(st.pos, side, km); s.vel = V.clone(st.vel);
  s.fwd = V.scale(side, -1); s.right = V.clone(out); s.up = V.cross(s.right, s.fwd);
  G.followShip = true; G.focus = null; G.navTarget = null; G.dockTarget = null; G.autodock = null; G.speedHold = null; G.panel = 0; G.trajectory = null;
}
function labels() { return (G.labelQueue || []).map(function (q) { return q.text; }); }
check('the booted home system has its buoy', !!b && b.id === host.id + 'lb' && G.here.name === 'Mirven');

console.log('\n--- its words on the pages ---');
var t0 = G.t, sats0 = G.ship.comsats, ml = firstLapse(G.here);
try {
  G.t = ml.from - DAY; check('the RELAY page says the link buoy is lit', /  \u00b7  link buoy lit/.test(draw('relay')) && !/uplink/i.test(draw('relay')), draw('relay'));
  G.t = ml.from + DAY; check('and dark, in capitals', /  \u00b7  LINK BUOY DARK/.test(draw('relay')) && !/UPLINK/i.test(draw('relay')), draw('relay'));
  G.ship.comsats = 1;
  var mine = global.Screens.commsContacts().filter(function (c) { return c.kind === 'mysat'; })[0];
  check('her own com-sat row says the link buoy here is dark and the price chain broken', !!mine && /  \u00b7  link buoy here DARK - price chain broken$/.test(mine.who), mine && mine.who);
  G.t = ml.from - DAY; mine = global.Screens.commsContacts().filter(function (c) { return c.kind === 'mysat'; })[0];
  check('and nothing of it while the buoy is lit', !!mine && !/link buoy|uplink/i.test(mine.who), mine && mine.who);
} finally { G.t = t0; G.ship.comsats = sats0; }

console.log('\n--- hailed, and forced ---');
G.navTarget = null; G.panel = 0; H.key('F4'); H.frame(16);
var list = global.Screens.commsContacts(), at = -1; list.forEach(function (c, k) { if (c.kind === 'buoy') at = k; });
G.commsSel = at; H.frame(16);
check('on COMMS it is one row of its own kind', at >= 0 && list.filter(function (c) { return c.obj === b; }).length === 1);
G.message = ''; H.key('Enter');
check('Enter says what it is', said(/^Mirven link buoy  \u2014  FTL link buoy  \u00b7  (LIT|DARK)/), G.message);
G.message = ''; H.key('h');
check('H finds no panel to force', said(/Nothing there answers to a ground channel/), G.message);
check('no clearance was asked or given', !(G.ship.cleared && G.ship.cleared[b.id]));
G.panel = 0; H.frame(16);
```

- [ ] **Step 2: Register and run.** Add `'test/linkbuoyplay.test.js'` to `view` after
  `'test/navsystem.test.js'`. `node test/linkbuoy.test.js`: stops at
  `Cs.buoyWho is not a function`. `node test/textoverlap.test.js`: FAIL at
  `the buoy is on the comms list as Mirven link buoy`. `node test/linkbuoyplay.test.js`:
  FAIL first at `the RELAY page says the link buoy is lit`.
- [ ] **Step 3: Implement** the five `Comsats` functions and the header paragraph; the
  three icons and the lines in `kindOf`; the COMMS row, option and words; the hail. If the
  DARK line does not fit the 760-wide channel pane on one line, wrap it the way the pod's
  line is wrapped (`src/screens.js`, the change of 2026-12-28): never shorten the sentence.
- [ ] **Step 4: Run.** `node test/linkbuoy.test.js` (`71 passed`),
  `node test/linkbuoyplay.test.js` (`9 passed`), `node test/textoverlap.test.js`
  (`341 passed`), `node test/icons.test.js`, `node test/comsats.test.js`. Expected: 0
  failed in each. `npm run lint`: `lint-globals: clean`.
- [ ] **Step 5: Commit** the eight files: "Link buoy: lit or dark in words, its own mark,
  and its own row on COMMS".

---

### Task 4: A buoy is not a port: the readers that would change play

**Files:**
- Modify: `src/combat.js` (`witnessNear`, 6634)
- Modify: `src/wing.js` (`nearestBody`, 500)
- Modify: `src/main.js` (`startHost` 753; `G.homeStation` 923; the T key 4205-4209;
  `startAutodock` 5839; the alongside hint 7503; `pickSpeedRef` 10225; `cycleFocus` 4955;
  the NAV page 26198; the scope blip 24186 and 24213)
- Modify: `test/linkbuoy.test.js` (append), `test/linkbuoyplay.test.js` (append),
  `test/tutorial.test.js` (54-60)

**Interfaces (each is one condition added; no signature changes):**
- `witnessNear`: `if (b.kind !== 'station' || b.buoy) continue;`. A buoy witnesses nothing
  in stage 1.
- `Wing.nearestBody`: also skips `b.buoy`.
- `startHost` (753): the test becomes exactly
  `body.kind === 'station' && !body.surface && !body.buoy && !stationHost`.
  `G.homeStation`'s filter (923): exactly
  `c.kind === 'station' && !c.surface && c.orbit && !c.buoy`. A test reads the source for
  both, in these spellings.
- T key: a locked buoy answers `say('No berth on a link buoy.', 5)` and stops, as a line
  of its own directly after the `rockPad` line (4207) and so ahead of all three roads to
  an approach (the intercept's hand-over at 4221, the second press at 4229, the clamp at
  4230); `G.focus` is a dock candidate only when `!G.focus.buoy` (4209).
- `startAutodock`: directly after its `rockPad` line (5839), exactly
  `if (st.buoy) { say('No berth on a link buoy.', 5); return; }`. No key reaches it (its
  only callers are the two T branches above), so it is belt and braces against a caller
  added later, and a test reads the source for it.
- The alongside hint (7503) offers `T docks from here` only when the rails' body is not a
  buoy: `(rails.kind === 'station' || rails.kind === 'ground') && !(rails.obj && rails.obj.buoy)`.
- `pickSpeedRef` (10225): the walk is over
  `(G.sys.ports || []).concat(G.sys.buoy ? [G.sys.buoy] : [])`. Everything after it is as it
  is: within `SPEED_NEAR` (50 km) and passed slowly, a buoy is what the speed is against,
  `ref.kind` is `'station'`, and the words are `SET SPEED ... against Link buoy`. This is
  the spec's "held against like a station"; the walk is over `sys.ports`, which the buoy
  must never join, so it is added to this one walk by hand.
- `cycleFocus`: the farthest-child loop skips `children[j].buoy`.
- NAV page, for a locked buoy: the `port` row reads `FTL link buoy`; the `flag` row is the
  faction of `Comsats.buoyFlag(G.here)`, looked up in `G.sys.factionById` and then
  `G.galaxy.factionById`.
- Scope: `blip` gains the shape `'mast'` (a 5 px upright with a dot on top) and the body
  loop passes it for `b.buoy`. It is a shape and not words, so no test reads it: it is one
  of the things the look is for (Task 7).

- [ ] **Step 1: Write the failing tests.** Rules, appended to `test/linkbuoy.test.js`:

```js
var Cb = require('../src/combat.js');
require('../src/wing.js'); var Wg = global.Wing;   /* wing.js exports nothing: it puts Wing on the global */
console.log('\n--- a buoy is not a port (Review Focus 2) ---');
var lonely = kaw.stars.filter(function (st) { var s = kawSys[st.id]; return s.buoy && !s.buoy.parentBody.children.some(function (c) { return c.kind === 'station' && !c.surface && c.orbit && !c.buoy; }); });
check('worlds where the buoy is the only thing in orbit exist to test on (7 measured)', lonely.length >= 5, String(lonely.length));
var seenBy = [], stowed = [], homes = [];
lonely.forEach(function (st) {
  var B = kawSys[st.id], A = build(kaw, st, { noBuoy: true }), t = 2 * DAY, b = B.buoy;
  var at = Sim.bodyPosition(b, B, t), out = V.norm(V.sub(at, Sim.bodyPosition(b.parentBody, B, t)));
  var scene = V.addScaled(at, out, 20000);
  var wB = Cb.witnessNear(B, t, scene, {}, {}), wA = Cb.witnessNear(A, t, scene, {}, {});
  if ((wB && wB.id) !== (wA && wA.id)) seenBy.push(st.name);
  var near = Wg.nearestBody(B, V.addScaled(at, out, 0.5), t); if (!near || near.buoy) stowed.push(st.name);
  var home = b.parentBody.children.filter(function (c) { return c.kind === 'station' && !c.surface && c.orbit && !c.buoy; })[0]; if (home) homes.push(st.name);
});
check('a crime 20,000 km off the buoy is seen by whoever saw it before, never by the buoy', seenBy.length === 0, seenBy.join(', '));
check('a wing ship half a kilometre off it stows off a world, not off the buoy', stowed.length === 0, stowed.join(', '));
check('and such a world has no home station to offer', homes.length === 0);
var mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
/* Three lines no key press reaches with a buoy in hand. The start host and the home station:
 * this plan found no start that gets to them with a buoy to choose (it did not measure every
 * seed). The line in startAutodock: its only callers are the two T branches, which the T
 * key's own guard stops first; without it a caller added later would fly an approach on a
 * body with no dock and put the ship at NaN. No career can be made to test them, so the
 * source is read. */
check('the start host walk passes over a buoy', /body\.kind === 'station' && !body\.surface && !body\.buoy && !stationHost/.test(mainSrc));
check('the home station is never the buoy', /c\.kind === 'station' && !c\.surface && c\.orbit && !c\.buoy/.test(mainSrc));
check('startAutodock refuses a buoy in the same words as the T key', (mainSrc.match(/say\('No berth on a link buoy\.', 5\)/g) || []).length === 2 && /if \(st\.buoy\) \{ say\('No berth on a link buoy\.', 5\); return; \}/.test(mainSrc));
```

  `test/tutorial.test.js`: the two walks in `opening` (57 and 60) gain `&& !b.buoy` and
  `&& !c.buoy`, as `src/main.js` does. In the loop over 40 galaxies (89 on), beside its
  other tallies, `var atBuoy = [];` with a dated line of comment, and directly after
  `if (!c) { noStart++; return; }` the line
  `if (!c.o.sys.buoy || (c.o.station && c.o.station.buoy) || c.o.port === c.o.sys.buoy) atBuoy.push(sd);`.
  After the loop, ahead of `every opening gets a tutorial`:
  `check('every home system has its link buoy, and no opening is at it', atBuoy.length === 0, atBuoy.join(', '));`.
  It passes before Step 3 as well (the two filters are latent), and holds 40 starts to it.

  The booted game, appended to `test/linkbuoyplay.test.js`:

```js
console.log('\n--- not a place to start ---');
check('she did not start at it', G.homeStation && !G.homeStation.buoy && G.spawnHost && !G.spawnHost.buoy);
console.log('\n--- asked for a berth (Review Focus 3) ---');
standOff(0.4); G.navTarget = { kind: 'body', id: b.id }; G.message = ''; H.frame(16);
check('locked from 400 m, the frame draws', true);
H.key('t');
check('T on a locked buoy says there is no berth', said(/^No berth on a link buoy\.$/), G.message);
check('and assigns no clamp and starts no approach', G.dockTarget === null && !G.autodock);
H.key('t');
check('a second T is the same answer', said(/^No berth on a link buoy\.$/) && !G.autodock, G.message);
/* The camera's focus is a dock candidate too. */
G.focus = b; G.message = ''; H.key('t');
check('tracked by the camera and unlocked, T does not take it for a station', !said(/Docking clamp assigned/) && G.dockTarget === null && !G.autodock, G.message);
G.focus = null;
/* Intercepted, then T: the third road (the hand-over at src/main.js:4221). */
standOff(30); G.navTarget = { kind: 'body', id: b.id }; G.message = ''; H.key('i'); run(3);
check('I takes the buoy as an intercept', !!G.autodock && G.autodock.mode === 'intercept', G.message);
G.message = ''; H.key('t'); run(3);
check('T on the intercept is the same refusal, and the assist is still the intercept', said(/^No berth on a link buoy\.$/) && !!G.autodock && G.autodock.mode === 'intercept' && G.dockTarget === null, G.message);
check('and she is still somewhere', isFinite(G.ship.pos.x) && isFinite(G.ship.pos.y) && isFinite(G.ship.pos.z) && isFinite(G.ship.vel.x));
var seenAlong = [], k0 = 0;
standOff(4.8); G.navTarget = { kind: 'body', id: b.id }; G.autodock = null; G.message = ''; H.key('i');
for (k0 = 0; k0 < 1500 && !seenAlong.length; k0++) { H.frame(16); if (/^Alongside /.test(G.message || '')) seenAlong.push(G.message); }
check('alongside it, the hint does not offer to dock', seenAlong.length === 1 && /^Alongside Link buoy/.test(seenAlong[0]) && !/T docks from here/.test(seenAlong[0]) && /Holding until you take over/.test(seenAlong[0]), seenAlong[0] || G.message);
H.key('i', true); G.autodock = null;

console.log('\n--- a speed held against it ---');
standOff(0.4); H.frame(16); G.message = '';
key('<', { shift: true });
check('Shift with , holds her speed against the buoy, as against a station', !!G.speedHold && G.speedHold.ref.kind === 'station' && G.speedHold.ref.id === b.id && said(/SET SPEED .* against Link buoy/), G.message);
run(30);
check('and she stays beside it', !!G.speedHold && V.dist(G.ship.pos, Sim.bodyPosition(b, G.sys, G.t)) < 0.6 && isFinite(G.ship.pos.x), String(V.dist(G.ship.pos, Sim.bodyPosition(b, G.sys, G.t))));
key('x'); G.speedHold = null;

console.log('\n--- the NAV page ---');
standOff(0.4); G.navTarget = { kind: 'body', id: b.id }; H.frame(16);
var tp = draw('target');
check('the NAV page\'s port row says FTL link buoy, not Station', /\| port \| FTL link buoy \|/.test(tp + ' |') && !/\| Station( \||$)/.test(tp), tp);
var flagFac = G.sys.factionById[G.here.factionId] || G.galaxy.factionById[G.here.factionId];
check('and its flag row is the star\'s', !!flagFac && tp.indexOf('| flag | ' + flagFac.name.slice(0, 18)) >= 0, tp);

console.log('\n--- tracked by the camera ---');
var guard = 0; G.followShip = true; G.focus = null;
do { G.message = ''; H.key('Tab'); guard++; } while (G.focus !== b && guard < 200);
check('Tab reaches it, by its bare name: inside one system it needs no star', G.focus === b && said(/^Link buoy  \u2014  FTL link buoy$/), G.message);
H.frame(16);
check('and the frame draws with the camera on it', true);
guard = 0; do { H.key('Tab'); guard++; } while (G.focus !== host && guard < 200);
H.frame(16);
var far = 0; host.children.forEach(function (c) { if (c.orbit && !c.buoy) far = Math.max(far, c.orbit.a); });
check('its world is framed by its ports, not by the buoy', G.focus === host && Math.abs(G.cam.dist - (far > 0 ? far * 3 : Math.max(host.radius * 6, host.radius * 8))) < 1e-6, G.cam.dist + ' against buoy ' + b.orbit.a * 3);
G.focus = null; G.followShip = true;
G.navTarget = { kind: 'body', id: 'nowhere-lb' }; H.frame(16);
check('a lock on a body this system does not have draws a frame and holds nothing', G.navTarget === null);
```

  The keys are the game's own (`'t'`, `'i'`, `'Tab'`, `'Enter'`, `'h'`, `'F4'`, Shift with
  `'<'`); if one differs from what `src/main.js:4124` on reads, use the game's and say so in
  the commit.

- [ ] **Step 2: Run.** `node test/linkbuoyplay.test.js`: FAIL first at
  `T on a locked buoy says there is no berth   Docking clamp assigned: Link buoy  —  T again to auto-dock`.
  Further down, before the guards exist, the approach it then flies puts the ship at NaN
  and the file may stop on an error thrown in `src/sim.js` `bodyState`: that is the fault
  the guards are for. `node test/linkbuoy.test.js`: FAIL at
  `a crime 20,000 km off the buoy ...` and the three source checks.
- [ ] **Step 3: Implement** the conditions above, each with a line of comment saying what
  a buoy would otherwise have done there (a new witness in 16 of 106 kawartha systems; a
  start beside a mast instead of low over the port; a camera pulled back to 42 radii; an
  approach flown at a body with no dock).
- [ ] **Step 4: Run**, each alone: `node test/linkbuoy.test.js` (`78 passed`),
  `node test/linkbuoyplay.test.js` (`27 passed`), `node test/tutorial.test.js`
  (`165 passed`), `node test/wing.test.js`, `node test/combat.test.js`,
  `node test/throttle.test.js` (it prints `passed 77 ok, 0 failed`, its own form),
  `node test/start.test.js`. Expected: 0 failed in each. `npm run lint`: clean.
- [ ] **Step 5: Commit** the six files: "Link buoy: not a port to the witness, the wing,
  the start, the clamp or the camera, and a speed can be held against it".

---

### Task 5: Drawn: a mast, a dish, four panels and one lamp

**Files:**
- Modify: `src/main.js` (beside `relayMesh`, 17315; a branch in `drawBody` before the
  station branch, 27552; the handle beside `G.dashPage`, 33419)
- Modify: `test/linkbuoyplay.test.js` (append)

**Interfaces:**
- `var BUOY_HALF_KM = 0.03, BUOY_MARK_KM = 25000;` (the body's radius; the relays' mark
  range).
- `buoyMesh(state) -> { v, f, c }`, cached per state, built only from `Render.box`,
  `Render.tube` and `Render.mergeMesh` (`src/render.js:676, 687, 652`: `v` is a list of
  `[x, y, z]`, `c` one colour a face), in mesh units where 1 is 30 m and the mast lies
  along z from -1 to +1. `'up'` and `'down'`: a mast, a dish at the +z end, four radiator
  panels in a cross near the foot, one lamp at the -z end; the two differ in the lamp's
  face colour alone, `'#7dffb0'` lit and `'#2a2f36'` dark. `'gone'`: the mast and two
  panels, no dish and no lamp.
- `G.linkBuoyMesh = function (state) { return buoyMesh(state); };` with the comment
  `G.dashPage` has: read-only, the handle for a test and for the eyes.
- `drawBuoy(ctx, cam, item)`, called as `if (b.buoy) { drawBuoy(ctx, cam, item); return; }`
  before `if (b.kind === 'station')`. State from `Comsats.buoyState(G, G.here, G.t)`
  (`'up'` when there is no `G.here` or no `Comsats`).
  - **Whether it is shown at all.** In flight: inside `BUOY_MARK_KM` of the eye, or at any
    range when it is the nav lock or the camera's focus. On the map (`mapMode()`): when it
    is the lock or the focus, or once its screen point stands 12 px clear of its world's.
    Otherwise it draws nothing and queues nothing: no station diamond and no label from
    across the system.
  - **The mesh**, when `BUOY_HALF_KM * 2 * sp.scale > 3`: queued to `GLWorld.queueMesh`
    when `glLive()` and painted by `Render.paintMesh` otherwise, exactly as `drawRelays`
    does (17365-17366), in a frame whose `fwd` (the mesh's +z, the dish) points away from
    the host world; for `'gone'` the frame turns about a fixed axis once every 90 game
    seconds. No mark and no label with it: at that size it is the thing itself.
  - **Otherwise the mark and the name:** the icon `'buoy'`, `'buoy-down'` or `'buoy-gone'`
    in `'#9fd8ff'`, `'#7f8c96'` or `'#7f8c96'`, and
    `queueLabel(sp, Comsats.buoyName(G.here), '#9fd8ff', 8, 3)`. Priority 3 is a belt's: a
    world's own label (a marker's is 2 to 8, a disc's higher, `src/main.js:27869, 27897`)
    wins any clash, so the buoy never takes the name off its world. The label is **not**
    queued when `holoNames()` already carries `b.name` (`src/main.js:28272`): in the
    cockpit the lock and the docking target are boxed on the glass with their names, and a
    second name a few pixels off the box is what that function exists to stop.

- [ ] **Step 1: Write the failing tests** (append to `test/linkbuoyplay.test.js`):

```js
console.log('\n--- marked and named ---');
G.viewMode = 'cockpit';
standOff(2000); H.frame(16);
check('2,000 km off and unlocked it is named for its star, once', labels().filter(function (t) { return t === 'Mirven link buoy'; }).length === 1, labels().join(' / '));
check('and never by the bare name a station would get', labels().indexOf('Link buoy') < 0);
check('its world keeps its own label', labels().indexOf(host.name) >= 0, labels().join(' / '));
standOff(60000); H.frame(16);
check('60,000 km off and unlocked it has no label at all', !labels().some(function (t) { return /link buoy/i.test(t); }), labels().join(' / '));
G.navTarget = { kind: 'body', id: b.id }; H.frame(16);
check('locked in the cockpit, the box on the glass names it and no second label is queued', !labels().some(function (t) { return /link buoy/i.test(t); }) && (H.texts || []).some(function (t) { return /Link buoy/.test(t); }), labels().join(' / '));
G.navTarget = null; G.focus = b; G.followShip = false; H.frame(16);
check('tracked by the camera from any range, it is named', labels().indexOf('Mirven link buoy') >= 0, labels().join(' / '));
G.focus = null; G.followShip = true; standOff(2000);
H.key('F2'); H.frame(16);
var onMap = labels().some(function (t) { return t === 'Mirven link buoy'; });
G.focus = host; G.followShip = false; G.cam.dist = b.orbit.a * 3; H.frame(16);
check('on the map at its world, clear of the world\'s dot, it is named', labels().indexOf('Mirven link buoy') >= 0, labels().join(' / '));
G.cam.dist = b.orbit.a * 3000; H.frame(16);
check('and at system zoom, on top of its world, it is not', labels().indexOf('Mirven link buoy') < 0, labels().join(' / '));
G.panel = 0; G.focus = null; G.followShip = true; H.frame(16);

console.log('\n--- drawn ---');
var mu = G.linkBuoyMesh('up'), md = G.linkBuoyMesh('down'), mg = G.linkBuoyMesh('gone');
function span(m, ax) { var lo = Infinity, hi = -Infinity; m.v.forEach(function (p) { lo = Math.min(lo, p[ax]); hi = Math.max(hi, p[ax]); }); return [lo, hi]; }
check('a mesh for each state, built once', mu.f.length > 0 && G.linkBuoyMesh('up') === mu && md !== mu && mg !== mu);
check('the mast is the long axis and fits the body\'s 30 m radius', Math.abs(span(mu, 2)[1] - span(mu, 2)[0]) >= 1.9 && [0, 1, 2].every(function (ax) { return span(mu, ax)[0] >= -1.2 && span(mu, ax)[1] <= 1.2; }));
check('lit and dark are one shape', md.v.length === mu.v.length && md.f.length === mu.f.length);
check('and differ only in the lamp: steady green lit, out when dark', mu.c.indexOf('#7dffb0') >= 0 && md.c.indexOf('#7dffb0') < 0 && md.c.filter(function (c, i) { return c !== mu.c[i]; }).length === mu.c.filter(function (c) { return c === '#7dffb0'; }).length);
check('the wreck has no lamp and less to it', mg.c.indexOf('#7dffb0') < 0 && mg.f.length < mu.f.length);
/* The painter is stubbed above, so the mesh path is asked for by counting what it is handed. */
var painted = [], paint0 = R.paintMesh; R.paintMesh = function (ctx, cam, fr, mesh) { painted.push(mesh); return false; };
try {
  G.viewMode = 'cockpit'; standOff(0.4); H.frame(16);
  check('400 m off, the frame draws in the 2D path and hands the painter the lit mesh', painted.indexOf(mu) >= 0, painted.length + ' meshes');
  var t1 = G.t, ml2 = firstLapse(G.here); painted = []; G.t = ml2.from + DAY; standOff(0.4); H.frame(16);
  check('inside a lapse it is the dark mesh, and the lit one is not drawn', painted.indexOf(md) >= 0 && painted.indexOf(mu) < 0);
  G.t = t1; painted = []; G.relaysGone = {}; G.relaysGone[G.here.id] = true; standOff(0.4); H.frame(16);
  check('marked gone, it is the wreck', painted.indexOf(mg) >= 0 && painted.indexOf(mu) < 0);
  painted = []; G.relaysGone = null; standOff(2000); H.frame(16);
  check('2,000 km off it is a mark, not a mesh', painted.indexOf(mu) < 0);
} finally { R.paintMesh = paint0; G.relaysGone = null; }
```

  `standOff` stands the ship to the side of the line from the buoy's world and points her
  at the buoy, so the two do not project to one point (stood on that line, the world's
  label and the buoy's clash and the lower priority is dropped at every range). The label
  checks read `G.labelQueue`, which is what was asked to be drawn, not `H.texts`, which
  with a lock also holds the box's own `Link buoy`.

- [ ] **Step 2: Run.** `node test/linkbuoyplay.test.js`. Expected: FAIL first at
  `2,000 km off and unlocked it is named for its star, once` (the station branch still
  labels it `Link buoy`), and the file stops at `G.linkBuoyMesh is not a function`.
- [ ] **Step 3: Implement.** The comment above `buoyMesh` says what it is (a 60 m mast
  and dish), why it is built from the relay's primitives (it must draw with no GPU, which
  the owner decided on 2026-12-29: the game is built mostly for Electron and 3D must still
  work without one), and that the lamp is the whole of its state.
- [ ] **Step 4: Run.** `node test/linkbuoyplay.test.js` (`44 passed, 0 failed`),
  `node test/textoverlap.test.js`, `node test/glquiet.test.js`,
  `node test/perfskips.test.js`. Expected: 0 failed in each. `npm run lint`: clean.
- [ ] **Step 5: Commit** the two files: "Link buoy: drawn from the relay's primitives, its
  lamp lit or out".

---

### Task 6: The changelog, lint, and the files run singly

**Files:**
- Modify: `CHANGELOG.md` (directly under `## Unreleased`, line 41)

- [ ] **Step 1: CHANGELOG**, three headings in the file's voice, player-facing:
  `### Added (2026-12-29, the FTL link buoy: the uplink has a body)`: every claimed system
  has one, over the world of its main port; it can be locked, flown to, intercepted, held
  against at a set speed and read on COMMS as `<Star> link buoy`, lit or dark with the day
  its tender is due; nothing docks with it and asking says so; what it looks like and that
  its lamp is its state; that it is the same uplink on the same fuel cycle, so no date an
  existing career has lived with moves; that the radio is unchanged in this build and
  routing along the chain comes in a later one. `### Fixed (2026-12-29, the uplink fuel
  contract could name a berth nobody files)`: what was wrong and for whom (Belolm, on seed
  ontario), and that the contract now names the buoy and says the price chain is what
  breaks. `### Saves (2026-12-29)`: older careers load unchanged; the save version is
  still 6; no field is added; the buoy is a new body in each claimed system and moves
  nothing a career stands on; a save made here opens in an older build with no buoy and
  nothing missing.
- [ ] **Step 2: Lint.** `npm run lint`. Expected:
  `lint-globals: clean — every cross-module name is aliased or qualified`.
- [ ] **Step 3: The files, one at a time**, with no edits in the worktree while one runs:
  the two new files; then `test/universe-pin.test.js` (`added: 177`, `grown: 17`,
  `5 passed`), `test/comsats.test.js`, `test/islands.test.js`, `test/milsats.test.js`,
  `test/wars.test.js`, `test/warstory.test.js`, `test/icons.test.js`,
  `test/textoverlap.test.js`, `test/tutorial.test.js`, `test/twilight.test.js`,
  `test/blacksites.test.js`, `test/physics.test.js`, `test/economy.test.js`,
  `test/saveroundtrip.test.js`, `test/navsystem.test.js`, `test/claims.test.js`,
  `test/gravdrive.test.js`, `test/fieldswitch.test.js`, `test/rendezvous.test.js`,
  `test/npctraffic.test.js`, `test/lanes.test.js`, `test/radiocalls.test.js`,
  `test/radiomarket.test.js`, `test/doctrine.test.js`, `test/seams.test.js`,
  `test/throttle.test.js`, `test/start.test.js`, `test/wing.test.js`,
  `test/combat.test.js`, `test/resorts.test.js`, `test/microchips.test.js`,
  `test/magnetars.test.js`, `test/fleet.test.js`. Expected: 0 failed in each
  (`test/rocklost.test.js`, if run, prints TypeError noise in the untouched tree too and
  still passes). A red file is a finding: a failing rule test first, then the fix, in a
  commit of its own. `node tools/run-tests.js --list` is not run (it loads the runner);
  instead `grep -c "linkbuoy" tools/run-tests.js` prints `2`. The whole groups are for the
  target machine, and the as-built section (Task 7) says they have not been run here.
- [ ] **Step 4: Commit** `CHANGELOG.md`: "Link buoy stage 1: the changelog".

---

### Task 7: The look is handed over: a probe for it, the spec as built, and the request

No browser and no Electron is run in this task. It writes what a person, or a later
session that is allowed to, needs to take the look in one command; it records what was
built; and it ends by asking.

**Files:**
- Create: `tools/probe-linkbuoy.js` (a script for `tools/electron-probe.cjs`, in the form
  of `tools/probe-multiples.js`)
- Modify: `tools/electron-probe.cjs` (the spawn's argument list, line 37: append
  `(process.env.PROBE_ARGS || '').split(' ').filter(Boolean)`; one comment line in the
  header beside `ELECTRON_EXE`)
- Modify: `docs/superpowers/specs/2026-12-29-ftl-link-buoy-and-radio-routing-design.md`
  (append "Stage 1 as built (2026-12-29)" after "Reviewed", before the appendix)

- [ ] **Step 1: The probe.** `tools/probe-linkbuoy.js`:

```js
/* probe-linkbuoy.js - the FTL link buoy in the running game, to LOOK at
 * (2026-12-29, link buoy stage 1): its mast lit, dark and wrecked, its mark
 * and name from far off, the F2 map at its world, its row on COMMS, the NAV
 * and RELAY pages.
 *
 *     node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>"
 *     PROBE_ARGS="--disable-gpu" node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>-nogpu"
 *
 * The second is the look the design asks for: with the GPU off the world is
 * drawn by the 2D painter, and the buoy must still read. The first line it
 * prints is the renderer the page got, so nobody has to guess which path a
 * set of pictures shows. A harness, not a test: the pictures are for a
 * person, and nothing here is saved (the probe runs on a scratch profile). */
if (window.Sound && window.Sound.mute) window.Sound.mute(true);
const G = window.Game, Sim = window.Sim, V = window.V, Cs = window.Comsats, DAY = 86400;
G.title = null;
if (G.tutorial) { G.tutorial.done = true; G.tutorial.ended = true; }
const out = [];
let renderer = 'unknown';
try {
  const gl = document.createElement('canvas').getContext('webgl');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  renderer = gl ? String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no WebGL';
} catch (e) { renderer = 'not asked: ' + e.message; }
out.push('renderer: ' + renderer + '; world layer (GLWorld.available): ' + !!(window.GLWorld && window.GLWorld.available));
function press(k) { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true })); }
function undock() { const s = G.ship; s.docked = null; s.dockOffset = null; s.landed = false; G.dockTarget = null; }
if (G.here !== G.galaxy.home) { G.enterSystem(G.galaxy.home, { fresh: true }); await wait(300); }
undock(); G.paused = true; G.warpIndex = 0;
const b = G.sys.buoy, host = b.parentBody, t0 = G.t, gone0 = G.relaysGone;
let ml = null; for (let j = 0; j < 60 && !ml; j++) ml = Cs.lapse(G.here.id, Cs.UPLINK, j);
out.push(G.here.name + ': buoy ' + b.id + ' over ' + host.name + ', ' + (b.orbit.a / host.radius).toFixed(2) + ' radii up; first lapse days ' +
         Math.ceil(ml.from / DAY) + ' to ' + Math.ceil(ml.to / DAY));
/* At rest `km` off the buoy, to the side of the line from its world, nose on it. */
function off(km) {
  const s = G.ship, st = Sim.bodyStateAt(b, G.sys, G.t), hp = Sim.bodyPosition(host, G.sys, G.t), outw = V.norm(V.sub(st.pos, hp));
  const side = V.norm(V.cross(outw, Math.abs(outw.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }));
  s.pos = V.addScaled(st.pos, side, km); s.vel = V.clone(st.vel);
  s.fwd = V.scale(side, -1); s.right = V.clone(outw); s.up = V.cross(s.right, s.fwd);
  G.followShip = true; G.focus = null; G.navTarget = null; G.dockTarget = null; G.autodock = null; G.speedHold = null; G.panel = 0;
  G.viewMode = 'cockpit'; G.trajectory = null;
}
async function look(name) { await wait(1200); await shot(name); out.push(name + ': state ' + Cs.buoyState(G, G.here, G.t)); }
try {
  off(0.3); await look('01-lit-300m');
  G.t = ml.from + DAY; off(0.3); await look('02-dark-300m');
  G.t = t0; G.relaysGone = {}; G.relaysGone[G.here.id] = true; off(0.3); await look('03-wreck-300m');
  G.relaysGone = gone0;
  off(3); await look('04-lit-3km');
  off(2000); await look('05-mark-and-name-2000km');
  off(60000); await look('06-nothing-60000km-unlocked');
  G.navTarget = { kind: 'body', id: b.id }; await look('07-locked-60000km-and-NAV-page');
  /* The map: at its world, where it must not clutter the world's dot, and the whole system. */
  off(2000); press('F2'); await wait(600);
  G.focus = host; G.followShip = false; G.cam.dist = b.orbit.a * 3; await look('08-map-at-its-world');
  G.cam.dist = Math.max(host.orbit.a * 2.5, b.orbit.a * 3000); await look('09-map-whole-system');
  press('F1'); await wait(300);
  /* COMMS, its row selected, lit then dark. */
  for (const c of [['10-comms-lit', t0], ['11-comms-dark', ml.from + DAY]]) {
    G.t = c[1]; off(2000); press('F4'); await wait(600);
    const list = window.Screens.commsContacts(); let at = -1; list.forEach((k, n) => { if (k.kind === 'buoy') at = n; });
    G.commsSel = at; await look(c[0]); out.push(c[0] + ': ' + (at >= 0 ? list[at].name + ' / ' + list[at].who : 'NO BUOY ROW'));
    press('F1'); await wait(300);
  }
  /* The RELAY page, dark, on the left panel of the cockpit. */
  G.t = ml.from + DAY; off(2000); const left0 = G.dashPages && G.dashPages.left;
  if (G.dashPages) G.dashPages.left = 'relay';
  await look('12-relay-page-dark');
  if (G.dashPages) G.dashPages.left = left0;
} finally { G.t = t0; G.relaysGone = gone0; G.paused = false; }
return out.join('\n');
```

  It may not be run through Electron here. What can be checked here is that it sets the
  game up without an error: from a node file outside the repo, boot
  `test/headless-boot.js`, `H.start('kawartha')`, define `global.KeyboardEvent` and
  `global.dispatchEvent` to hand a key to `H.key`, and run the script's text as the body
  of an `async function (shot, wait, log)` whose `shot` and `wait` each draw one
  `H.frame(16)`. Expected: it returns its lines, twelve of them ending `state up`, `down`
  or `gone` as the names say, the two COMMS lines carrying `Mirven link buoy` and the lit
  and dark wording, and nothing thrown. That is a check of the script, not a look.
- [ ] **Step 2: `PROBE_ARGS`** in `tools/electron-probe.cjs`, so the same probe can be run
  with the GPU off. Read the file again after the edit: the change is one expression in
  one array and one comment line. It cannot be run here either, and the as-built section
  says so.
- [ ] **Step 3: The spec as built.** Append "Stage 1 as built (2026-12-29)":
  - one bullet for each decision under "Decisions this plan made", as it was actually
    built;
  - the measured figures the tests hold;
  - the spec lines **not** built as written, each with why: the pin not recorded
    (Task 8); `main.js:5266` and `6987` given no filter; two of the three wing lines
    given none; the `DESTROYED` row drawn only from the legacy mark set by hand; the scope's
    `mast` and the three marks held by no test;
  - what was **not run here**: any browser, Electron, the probe through Electron, the
    whole test groups;
  - the pin's state in plain figures: recorded 2026-11-23; `added 177`, `grown 17`, nothing
    moved, nothing gone; what recording it would take in (Decision 1);
  - a list headed "For the owner to check", each item saying what was built, what the
    other reading is and what it would take to change: the mesh and its three marks; the
    label's range and that the box on the glass names a locked buoy `Link buoy`; one
    disabled row on COMMS and the hail's words; the buoy as no witness; the orbit ring on
    the map and the green blip on the scopes and radar; 14 radii among the ports, the
    nearest 86.7 km off a station; `Link buoy` bare on the in-system pages; the pin.
  No quotation of the owner; her decisions restated in plain prose with their date, and no
  call of the design's or the plan's given to her.
- [ ] **Step 4: Commit** the three files: "Link buoy stage 1: a probe for the look, and
  the spec as built".
- [ ] **Step 5: Ask.** The session's last message to the owner, in plain words, is the
  request. It says that nobody has seen the buoy; gives the two commands, to be run on a
  machine with Electron installed (on Linux `ELECTRON_EXE=node_modules/electron/dist/electron`
  goes in front, since the probe's default is the Windows path, `tools/electron-probe.cjs:26-27`):
  `node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>"` and
  `PROBE_ARGS="--disable-gpu" node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>-nogpu"`;
  and says what to look for:
  - the mast readable and rightly sized beside a relay sat or a port, dish away from the
    world, four panels, the lamp green lit and out when dark, the wreck plainly a wreck;
  - with the GPU off, the same, drawn by the 2D painter (the first line the probe prints
    names the renderer the page got);
  - from 2,000 km a mark and `Mirven link buoy`; from 60,000 km nothing until it is locked;
  - no station diamond on it anywhere, and no second name beside the lock's box;
  - the map uncluttered at its world, and whether the teal ring 14 radii out earns its
    place;
  - the COMMS line whole at her window's width, lit and dark;
  - any console error the probe printed.
  And it asks the two things that are hers: whether the look passes, and whether the pin
  is to be recorded with what else that takes in (Decision 1), or left as it is.

---

### Task 8 (held): Record the pin, on the owner's word, after her look

**Not run by the session that builds Tasks 1 to 7.** It runs only when the owner has
looked at the buoy and has said the pin is to be recorded. `tools/pin-universe.js` says in
its header that it is run only on an epoch bump or when what moved has been looked at and
decided; nothing has moved, but recording freezes more than the buoys, and that is a
decision about every career's ground, not a step of a build.

**Files:**
- Modify: `test/universe-pin.json` (recorded by the tool)
- Modify: the spec ("Stage 1 as built": the pin's line)

- [ ] **Step 0: If the look changed anything the pin hashes** (`LINK_BUOY.RADIUS_KM`,
  `A_RADII`, the name, the type, the host rule): Task 1's tests change first, the single
  files are run again, and the look is taken again. Only then go on.
- [ ] **Step 1: Before.** `node test/universe-pin.test.js` prints `added since the pin:
  177`, `grown: 17`, `5 passed`. Keep a copy of the old pin outside the repo.
- [ ] **Step 2: Record.** `node tools/pin-universe.js`. Expected:
  `pinned epoch 6: 3731 things across kawartha, manifest -> test/universe-pin.json`.
- [ ] **Step 3: After,** by a node probe outside the repo against the kept copy: every
  key of the old pin is in the new one (3,283 of them); every such key has the same hash,
  except the 17 grown yards, which now hold the grown hash; the new pin has exactly 448
  keys the old one lacked: 124 stars, 271 in the 10 systems the old pin never held, and 53
  in systems it did hold, 29 of those `b:<host>lb`; 30 `b:<host>lb` in all.
  `node test/universe-pin.test.js` prints no `added` and no `grown` line, `5 passed`.
  `node test/linkbuoy.test.js` passes unchanged. `git diff --stat` shows
  `test/universe-pin.json` alone.
- [ ] **Step 4: Commit** `test/universe-pin.json` alone: "Universe pin: recorded again with
  the link buoys in it", the message stating the figures (30 buoys; 418 other things that
  were already there, of them 124 stars and 10 whole systems; 17 yards grown where they
  stand), that nothing moved or went, that the owner looked and said to on its date, and
  that from here a buoy that moves fails the suite.
- [ ] **Step 5: The spec.** The pin's line in "Stage 1 as built" is rewritten to say it
  was recorded, when, and with what in it. Commit the spec alone.

---

## Decisions this plan made

Calls the spec left to the builder, did not settle, or got wrong for stage 1. None is the
owner's. Each goes to her in "Stage 1 as built" (Task 7). Most consequential first.

1. **The pin is not recorded by the building session; it waits for the owner's look and
   her word (Task 8).** The spec has stage 1 record it last. But the pin on disk dates
   from 2026-11-23, and recording it takes in 448 new things of which 30 are buoys: the
   other 418 are 124 stars, 10 whole systems the pin never held, and 24 bodies in systems
   it did, and 17 yards are frozen at the size they have since grown to. The spec did not
   know of them. Until it is recorded the buoys are held by `test/linkbuoy.test.js`, which
   counts them in the fresh print and proves by whole comparison that nothing else moved.
   If wrong: between now and Task 8 a change that moved a buoy's orbit or host while
   keeping the measured figures would pass the pin test as an addition; and if her look
   changes the radius or the orbit after a recording, 30 lines move on purpose.
2. **The look is not taken by an agent session; the stage ends with a probe and a
   request** (Task 7). The spec forbids a browser for this work and gives the look to the
   owner or a later session. If wrong (if she would rather a session took it, which has
   been possible in a cloud session before): one dated line in the spec allows it, and
   `tools/probe-linkbuoy.js` is what that session runs. Until someone looks, the mast, the
   marks and the scope's shape are unseen.
3. **The main-port rule lives in the generator (`Gen.mainPort`) and the contract reads
   it.** If wrong: `missions.js` comes to depend on `global.Gen` at call time (it is
   always loaded first, `index.html`), and a later change to the contract's port moves
   the buoy's host unless the two are parted again.
4. **How the generator knows a star is claimed:** `opts.faction && !opts.empty && !opts.noBuoy`,
   with `faction` the object `Galaxy.systemOpts` hands in. If wrong: a caller that passes
   a faction by another road (a test's hand-made options) gets a buoy it did not expect;
   that is what broke `test/twilight.test.js`, and Task 6's single files are the net for
   the rest.
5. **The wars build without a buoy** (`noBuoy: true` at `src/wars.js:151`). They build
   with their own options and no restriction, so Belolm's buoy would stand over another
   world than the game's; they read nothing of it. If wrong: a later stage that wants a
   buoy's host from inside the wars gets none and must build its own way, which fails
   loudly, where the other course fails quietly with a wrong world.
6. **The buoy is one body through the game's doors, and not through every option.** An
   option that changes the ports changes the main port and the buoy with it; the plan
   holds the doors the game uses and names the three options that move it. If wrong: a
   door the game gains later that changes which ports are classified (not `reveal`, which
   was measured on 82 sites and moves none) would move a buoy in a living career.
7. **Its 14 radii is not kept clear of the ports' orbits.** A port is placed outside
   0.82 to 1.22 of every other port's radius (`src/generate.js:5744-5752`); the buoy is
   not, and 11 / 4 / 11 buoys sit within 3% of a station's orbit, the nearest 86.7 km
   clear of the hull. The spec says it stands among the ports. If wrong: two things on
   nearly one period that never part; moving it is free until Task 8 and a pinned move
   after, which is one more reason the pin waits.
8. **It is labelled inside 25,000 km, when locked, when tracked, and on the map once
   clear of its world; from further off the 3D view draws nothing.** A station is marked
   from across the system; a buoy would double every main world's label. If wrong: she
   must lock it from the nav list to find it from far off, and the range is one constant.
9. **A speed can be held against it now,** by adding the buoy to the one walk in
   `pickSpeedRef`. The spec says a buoy is held against like a station and took that walk
   for one that would find it; it walks `sys.ports`. If wrong: within 50 km of a buoy, at
   under 0.5 km/s past it, a set speed is against the buoy and not her world, and one line
   takes it back out.
10. **A buoy witnesses nothing in stage 1.** The spec chose this. Said here because it is
    the one filter with a rule behind it: stage 5 makes the buoy report its own killer.
11. **The buoy's COMMS contact has its own kind, `'buoy'`, one disabled option
    (`No desk on a link buoy`), and Enter says its name and state.** The spec gives it a
    row and no desk and no words for the hail. If wrong: the words change; the kind keeps
    it out of every `kind === 'station'` branch, which is the point.
12. **Inside one system it is `Link buoy`, bare; the star's name is added on COMMS, in the
    hail, on the label in space and in the contract.** The spec composes `<Star> link buoy`
    "where it is shown" and does not say which pages. If wrong: the nav list, the lock's
    box, the NAV page and four lines of words each need the composed name, and
    `holoNames` must be taught it.
13. **Four other passes draw it as any station, and that is kept:** its orbit ring on the
    map, a green dot in the aft view, on the second scope and on the radar. If wrong: one
    more teal ring round every main world on the map reads as clutter, and each pass takes
    one condition to quiet.
14. **The mesh, and the frame it is drawn in:** mast along the line from the host world,
    dish outward, the lamp at the foot, steady; the wreck turns once in 90 game seconds.
    If wrong: the look shows it and it is redrawn; the pin does not hash it.
15. **The state reader and its words live in `src/comsats.js`** (`buoyState`, `buoyName`,
    `buoyWho`, `buoyFlag`, `buoyRow`), not in a new `Buoys` module. Stage 5 names a
    `Buoys` module for the hull and the war spans. If wrong: stage 5 moves five small
    functions and their callers.
16. **The `DESTROYED` words and the wreck mesh are built now** though nothing in play
    reaches them until stage 5, because the spec's stage 1 test names three states.
    `buoyWho('gone')` with no day prints `FTL link buoy  ·  DESTROYED`, which is this
    plan's string, and the row is drawn once in `test/textoverlap.test.js` from the legacy
    mark set by hand. If wrong: stage 5 redraws a wreck nobody has yet seen.
17. **The intercept's rails keep `kind: 'station'` for a buoy (`src/main.js:6987`); only
    the `T docks from here` hint is withheld (7503).** The spec lists both lines as
    skipping a buoy. A kind of its own would change the stand-off and every other branch
    on that word. If wrong: the hint logic moves to the kind.
18. **`Wing.orbitOf` and `orbitRadiusKm` are not changed; only `nearestBody` skips a
    buoy.** With that filter no caller hands either a buoy (`src/wing.js:278, 575, 598,
    784`; `src/fleet.js:711-823`), and their two answers for a 30 m body differ by metres.
    The spec lists all three. If wrong: two more one-line conditions.
19. **`src/main.js:5266` gets no filter.** The spec lists it among the dock-candidate
    walks; it is the COMMS page preselecting the row of the port she is docked at. If
    wrong: nothing; a buoy's row is not of kind `'station'` and nothing is docked at one.
20. **Three marks (`buoy`, `buoy-down`, `buoy-gone`), the COMMS glyph following the
    state, and a scope shape (`mast`),** after the relay's three. If wrong: redrawn;
    nothing reads them but the eye, and no test holds the scope's shape.
21. **A locked buoy's label in space is left to the box on the glass, and its priority is
    a belt's (3).** In the cockpit the lock is boxed with its name, and `holoNames` exists
    to stop a second name beside the box. If wrong: locked in the cockpit it reads
    `Link buoy` on the box and nowhere `Mirven link buoy`.
22. **The com-sat row and the RELAY page say "link buoy" now; the radio's dark sentence
    waits for stage 2,** which rewrites it with the day. If wrong: for one stage two
    pages say "link buoy" and one refusal says "uplink".
23. **The contract keeps the board's own form `4t RTG fuel`,** with no space, beside the
    relay contract that reads the same way (`src/missions.js:1100`); the spec writes
    `<N> t`. If wrong: one character on one line.
24. **`sys.buoy` is absent, not null, where there is no buoy.** If wrong: a reader must
    write `sys.buoy` and not `sys.buoy !== null`; in exchange an unclaimed system is the
    same object key for key.
25. **The three draws are taken before the host is found.** If wrong: nothing visible; it
    keeps the stream independent of the host rule should that rule ever change.
26. **`dug` and `playerStation` ports are excluded in `Gen.mainPort`,** as the contract
    excluded them. They do not exist at generation, so the host cannot move. If wrong:
    nothing; it is the contract's existing behaviour.
27. **Three lines no key reaches are held by a test that reads the source:** the start
    host, the home station, and the refusal inside `startAutodock`. If wrong: a refactor of
    those lines fails a test that was only checking their spelling.
28. **`test/twilight.test.js` builds without a buoy,** as it builds without resorts and
    the fab, each held by its own test. If wrong: nothing; the other course was to exempt
    the buoy's id inside that test's loop.
29. **The new rules test is in the `economy` group, the play test in `view`.** If wrong:
    they run in another group's time.
30. **`tools/probe-linkbuoy.js` is committed, and `tools/electron-probe.cjs` gains
    `PROBE_ARGS`.** The look has to be one command for whoever takes it, and the probe
    passes no switch but the debugging port. Neither can be run through Electron by the
    session that writes them. If wrong: a tool gains an unused variable, and the probe's
    first run finds what the headless check could not.
