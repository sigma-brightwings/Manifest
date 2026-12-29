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
tests load modules the way `test/islands.test.js` does (lines 17 to 38); page tests boot
the game through `test/headless-boot.js`.

**Spec:** `docs/superpowers/specs/2026-12-29-ftl-link-buoy-and-radio-routing-design.md`:
the head, "Constraints", section 1, section 9 (nothing of it lands here), section 10 (the
per-frame line), section 11 item 1, section 12 item 1 and its "Stage 1" note, owner item
22, "Left to the builder". This plan is stage 1 only.

**Code map:** line numbers below were read from this worktree (branch `ftl-link-buoy` at
`4e38835`) on 2026-12-29. Open the file before trusting one: they move.

## Global Constraints

- **Approved 2026-12-29.** The owner approved the design as it stands on 2026-12-29. Her
  decisions are the five under "What was decided" in the spec. Every other call in the
  spec is the design's, and every call under "Decisions this plan made" below is this
  plan's. Neither kind is hers, and nothing written in this stage may say it is.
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
- **Exact values.** Host: the planet (never a moon) of the main port; main port: a port
  with a market, not classified, not dug, not a player station, not a fleet port
  (`!p.fleet && p.market.role !== 'carrier'`), the first such highport, else the first
  such port; with none, the innermost planet; never the primary star. Orbit: circular,
  `a = 14` host radii; where that is more than `0.4` of the host's Hill radius,
  `a = max(3 radii, 0.4 Hill)`. `radius` 0.03 km, `mass` 0, `mu` 0, `e` 0, `argp` 0, `inc`
  0 to 5 degrees. Id `<hostId>lb`. Name `'Link buoy'`, fixed; `typeName`
  `'FTL link buoy'`. Runs when `opts.faction && !opts.empty && !opts.noBuoy`.
- **Measured, and the tests hold them** (kawartha / ontario / manifest): 221 / 216 / 222
  buoys; the innermost-planet fallback taken 0 / 0 / 0 times; lowest orbit 7.96 / 5.87 /
  6.43 host radii; no id clash; the contract's port moves in one system (Belolm, ontario).
- **No save-version bump, and no saved field.** `VERSION` stays 6 (`src/save.js:104`).
  Stage 1 touches `src/save.js` not at all: `G.buoys` is stage 5.
- **`nodeStar`, `nodeState`, `RELAY_LY` and `src/radio.js` are unchanged.** The radio's
  dark-uplink sentence (`src/radio.js:1327`) keeps its words until stage 2 rewrites it.
- **Additive.** A system with no buoy is the object it was, key for key: `sys.buoy` is set
  only when a buoy is attached.
- **Refusals carry reasons.** Asking to dock gives exactly `No berth on a link buoy.`
- **`test/wars-pin.json` is byte for byte the same**, and `test/milsats.test.js`,
  `test/wars.test.js`, `test/warstory.test.js`, `test/islands.test.js` and
  `test/comsats.test.js` pass with no edit. A red one means the buoy leaked into a list:
  a bug here, not a test to update.
- **The universe pin** may gain lines and may not move or lose one (Task 1). It is
  recorded again once, last, in a commit of its own (Task 7).
- **Every new test file joins a group in `tools/run-tests.js` in the task that creates
  it.** A file in no group makes every group fail at the start.
- **Tests are run one file at a time:** `node test/<name>.test.js`. Never the whole
  runner from an agent session, never `require('./tools/run-tests.js')`. Whole groups are
  for the target machine (CLAUDE.md, "Toolchain quirks").
- **Text never overlaps, and the full wording is drawn.** `test/textoverlap.test.js`
  passes on clipped text, so each new line also has a check that the whole sentence is in
  `H.texts`.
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
  reaches them except the legacy `G.relaysGone`, which nothing writes.
- The System channel row (stage 6).
- The "Comms relay" station crate (`src/construction.js:79-80`): unchanged.

## Review Focus

Five conditions most likely to bite a player that the ordinary tests of a task would not
meet. Each has its test in the task that owns the code.

1. **The same star built through another door.** The game builds a system with
   `Galaxy.systemOpts` plus `reveal` (`src/main.js:524`), the chart with `systemOpts`
   alone (`src/screens.js:11871`), the wars with `noFab` (`src/wars.js:151`), the dev
   launcher with its own options. If the buoy's host or orbit differed between them, a
   career would see the buoy jump the day a black site was found. Test in Task 1: one id
   and one orbit under `noFab`, `noBlackSites`, `noResorts`, `noLanes`, `noWorkers` and a
   `reveal` of the star's own site.
2. **The world where the buoy is the only thing in orbit.** On kawartha 7 host planets
   have no orbital station but the buoy (measured for this plan). Every reader that asks
   "is there a station over this world" meets the buoy alone there: the home station, a
   crime's witness, a wing ship's stowing, the focus camera. Tests in Task 4, on those
   systems by search.
3. **The buoy as the thing she points at.** Locked, tracked by the camera, selected on
   COMMS, hailed, forced, intercepted and asked for a berth, each with a frame drawn in the
   2D path. A body with `mass: 0`, `mu: 0` and `market: null` in the nav lock is new.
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
| `src/generate.js` | `LINK_BUOY`, `mainPort`, `attachLinkBuoy`, one call before `buildLanes`, three exports |
| `src/missions.js` | the uplink contract reads `Gen.mainPort`; its words |
| `src/comsats.js` | `buoyState`, `buoyName`, `buoyWho`, `buoyFlag`, `buoyRow`; header note |
| `src/icons.js` | `buoy`, `buoy-down`, `buoy-gone` |
| `src/screens.js` | COMMS: the buoy's own row and its one option; the com-sat row's words |
| `src/combat.js` | `witnessNear` skips a buoy |
| `src/wing.js` | `nearestBody` skips a buoy |
| `src/main.js` | start and home walks, dock candidates, the T hint, the focus camera, the hail, the nav page, the scope blip, the RELAY page's words, the draw branch and mesh |
| `test/linkbuoy.test.js` | new, rules: generation, invariance, contract, words, witness, wing, icons |
| `test/linkbuoyplay.test.js` | new, the booted game: keys, pages, frames |
| `test/tutorial.test.js`, `test/twilight.test.js`, `test/textoverlap.test.js` | one addition each |
| `tools/run-tests.js` | the two new files, in `economy` and `view` |
| `tools/electron-probe.cjs` | `PROBE_ARGS` (Task 7) |
| `test/universe-pin.json` | recorded again, last (Task 7) |
| `CHANGELOG.md`, the spec | Task 6 |

Read in stage 1 and left alone, each for the reason given: `src/main.js:15168`
(`fieldLocal` climbs from a station to its world, which is right for a buoy);
`src/main.js:6987` and `7101` (the intercept treats it as a station and stands off 4.8 km);
`src/main.js:10201-10279` (the speed hold picks its reference from `sys.ports`, so a buoy
is never one; see Decision 9); `src/main.js:14313` and `27926` (world-only tests);
`src/main.js:5266` (matches the docked port's row, and a buoy's row has its own kind);
`src/main.js:8411` and `src/screens.js:621` (the nav list and the bodies page list it, on
purpose); `src/survey.js:156` (`portsOn` feeds ground ports and mining heads, both of which
need `surface` or a market); `src/devlaunch.js:519` (a station's host is its parent);
`src/wing.js:161, 176` (see Decision 10); `src/sim.js:1042, 2952, 5719, 5826, 6211, 10115`
and `src/main.js:2246, 9367` (already honour `docking: false`, and walk `sys.ports`).

---

### Task 1: The buoy is generated, and nothing else moves

**Files:**
- Modify: `src/generate.js` (new functions above `generateSystem`, 1168; the call at 1735;
  the export object, 7078)
- Create: `test/linkbuoy.test.js`
- Modify: `tools/run-tests.js` (`economy` group, after `test/comsats.test.js`, line 127)

**Interfaces:**
- Produces, on `Gen`:
  - `LINK_BUOY = { A_RADII: 14, HILL_FRAC: 0.4, MIN_RADII: 3, RADIUS_KM: 0.03, INC_MAX_DEG: 5, COLOR: '#9fd8ff' }`.
  - `mainPort(sys) -> port | null`: the rule under "Exact values". Generator data only: it
    must not read `global.Combat`.
  - `attachLinkBuoy(sys, base, opts) -> body | null`. Returns null and changes nothing when
    `!opts.faction || opts.empty || opts.noBuoy`, when there is no planet, or when
    `sys.byId[hostId + 'lb']` exists. The host is `mainPort(sys).parentBody`, climbed
    through `parentBody` (else `sys.byId[orbit.parent]`) until `kind === 'planet'`; with no
    main port, or a climb that ends anywhere but a planet, the planet with the smallest
    `orbit.a`. Hill radius: `hillRadius(host.mass, P.mass, host.orbit.a, host.orbit.e)`
    with `P = host.parentBody || sys.byId[host.orbit.parent] || sys.root`. The three draws
    are taken before the host is looked for, so the stream does not depend on the host.
  - The body, exactly:
    `{ id: host.id + 'lb', name: 'Link buoy', kind: 'station', type: 'station', typeName: 'FTL link buoy', buoy: true, docking: false, market: null, faction: opts.faction.id, radius: 0.03, mass: 0, color: LINK_BUOY.COLOR, children: [], depth: (host.depth || 0) + 1, mu: 0, parentBody: host, orbit: { parent: host.id, a, e: 0, inc, lan, argp: 0, m0, period: K.period(a, host.mu) } }`.
  - It joins `host.children`, `sys.bodies` (pushed last), `sys.byId` and `sys.buoy`, and
    clears `sys._cache.t`, `sys._traffic` and `sys._ships` as `attachPort` does
    (`src/generate.js:6359-6360`). Not `sys.ports`, not `sys.pads`.
- Consumes: `hillRadius` (309), `K.period`, `DEG`, `isStation` (5727).

- [ ] **Step 0: The baseline, before any edit.** `node test/universe-pin.test.js`.
  Expected: `added since the pin (additive, fine): 148`, `grown on purpose where it
  stands (STATION_MIN): 17`, `5 passed, 0 failed`. `git status --short test/wars-pin.json`
  prints nothing. Write both figures into the commit message of Step 5.

- [ ] **Step 1: Write the failing tests.** `test/linkbuoy.test.js`, headed with the
  loading block and `check` of `test/islands.test.js` (lines 17 to 38: vec3, rng, kepler,
  economy, generate, galaxy, rings, sim, rumours, comsats, tradeanalyser, missions), then
  `var Mil = require('../src/milsats.js'); var Sv = require('../src/survey.js');
  var F = require('../tools/universe-fingerprint.js'); var fs = require('fs');
  var RNG = global.RNG, V = global.V, DAY = 86400, DEG = Math.PI / 180;`

```js
function opts(gal, st, extra) { var o = {}, b = Galaxy.systemOpts(gal, st); for (var k in b) o[k] = b[k]; for (var e in (extra || {})) o[e] = extra[e]; return o; }
function build(gal, st, extra) { var s = Gen.generateSystem(st.seed, opts(gal, st, extra)); s.starId = st.id; return s; }
function planetOf(b) { while (b && b.kind !== 'planet') b = b.parentBody; return b; }
/* The whole object, cycles cut at the first visit, caches left out. */
function canon(root) {
  var seen = new Map();
  function w(x, path) {
    if (x === null || typeof x !== 'object') return typeof x === 'function' ? undefined : (typeof x === 'number' && !isFinite(x) ? String(x) : x);
    if (seen.has(x)) return { $ref: seen.get(x) };
    seen.set(x, path);
    if (Array.isArray(x) || ArrayBuffer.isView(x)) { var a = []; for (var i = 0; i < x.length; i++) a.push(w(x[i], path + '/' + i)); return a; }
    var o = {}; Object.keys(x).sort().forEach(function (k) { if (k === '_cache' || k === '_traffic' || k === '_ships' || k === '_relays' || k === '_relaysStar' || k === '_plats' || k === '_platsStar') return; var v = w(x[k], path + '/' + k); if (v !== undefined) o[k] = v; });
    return o;
  }
  return JSON.stringify(w(root, ''));
}
function strip(sys) { var b = sys.buoy, h = b.parentBody; h.children.splice(h.children.indexOf(b), 1); sys.bodies.splice(sys.bodies.indexOf(b), 1); delete sys.byId[b.id]; delete sys.buoy; return b; }

console.log('--- one buoy in every claimed system ---');
var L = Gen.LINK_BUOY;
check('the numbers are the design\'s', L.A_RADII === 14 && L.HILL_FRAC === 0.4 && L.MIN_RADII === 3 && L.RADIUS_KM === 0.03 && L.INC_MAX_DEG === 5);
var MEASURED = { kawartha: [221, 7.96], ontario: [216, 5.87], manifest: [222, 6.43] };
var kaw = null, kawSys = {};
Object.keys(MEASURED).forEach(function (seed) {
  var gal = Galaxy.build(seed), n = 0, bad = [], fallback = 0, lowest = Infinity, unclaimedWith = 0;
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
  });
  check(seed + ': ' + MEASURED[seed][0] + ' claimed stars, each with exactly one buoy as specified', n === MEASURED[seed][0] && bad.length === 0, n + ' claimed; bad: ' + bad.slice(0, 5).join(', '));
  check(seed + ': no unclaimed system has one', unclaimedWith === 0, String(unclaimedWith));
  check(seed + ': the innermost-planet fallback is never taken', fallback === 0, String(fallback));
  check(seed + ': the lowest stands ' + MEASURED[seed][1] + ' radii up, never under 3', Math.abs(lowest - MEASURED[seed][1]) < 0.01 && lowest >= 3, lowest.toFixed(3));
});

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

console.log('\n--- the same buoy through every door (Review Focus 1) ---');
var doors = [{ noFab: true }, { noBlackSites: true }, { noResorts: true }, { noLanes: true, noWorkers: true, noEscorts: true }];
var sample = kaw.stars.filter(function (s, i) { return s.factionId && (i % 15 === 0 || s.blackSite || s.restricted); });
var moved = [];
sample.forEach(function (st) {
  var want = JSON.stringify([kawSys[st.id].buoy.id, kawSys[st.id].buoy.orbit]);
  var all = doors.slice(); if (st.blackSite) { var rv = {}; rv[st.blackSite.id] = true; all.push({ reveal: rv }); }
  all.forEach(function (d) { var s = build(kaw, st, d); if (JSON.stringify([s.buoy.id, s.buoy.orbit]) !== want) moved.push(st.name + ' ' + JSON.stringify(Object.keys(d))); });
});
check('one id and one orbit under noFab, noBlackSites, noResorts, no lanes or workers, and a revealed site', sample.length > 20 && moved.length === 0, sample.length + ' stars; ' + moved.slice(0, 4).join(', '));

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
var pin = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'universe-pin.json'), 'utf8'));
var now = F.fingerprint(), res = F.compare(pin.print, now), dealt = F.compare(pin.print, F.fingerprint(true));
var sampled = 0; F.SEEDS.forEach(function (seed) { Galaxy.build(seed).stars.forEach(function (s, i) { if ((i === 0 || i % 15 === 0) && s.factionId && Gen.starPreview(s.seed).exotic !== 'mag') sampled++; }); });
var inPrint = 0; F.SEEDS.forEach(function (seed) { Object.keys(now[seed].systems).forEach(function (sid) { Object.keys(now[seed].systems[sid]).forEach(function (k) { if (/^b:.*lb$/.test(k)) inPrint++; else if (/lb$/.test(k)) inPrint = NaN; }); }); });
check('the print holds one b: line for each sampled claimed system, and no p: line for a buoy', sampled === 30 && inPrint === 30, sampled + ' sampled, ' + inPrint + ' in the print');
check('nothing in the pin has moved as dealt, and nothing has gone', dealt.moved.length === 0 && res.removed.length === 0, dealt.moved.slice(0, 4).join(', '));
```

  The pin check counts buoy lines in the fresh print, not lines "added since the pin", so
  it holds before and after Task 7 records the pin again.

- [ ] **Step 2: Register and run.** Add `'test/linkbuoy.test.js'` to the `economy` group
  after `'test/comsats.test.js'`. `node test/linkbuoy.test.js`. Expected: FAIL at
  `Cannot read properties of undefined (reading 'A_RADII')`.
- [ ] **Step 3: Implement** `LINK_BUOY`, `mainPort` and `attachLinkBuoy` above
  `generateSystem`; the call `attachLinkBuoy(sys, base, opts);` on its own line between
  `if (!opts.noFab) attachFab(sys);` and `if (!opts.noLanes) buildLanes(sys);`; the three
  exports. The comment above the call says why here (after every port exists, before the
  three passes that take ports with markets), why it is not a port, and that
  `opts.noBuoy` leaves it out so the suite can prove nothing else moved. The comment above
  `attachLinkBuoy` says why the name is fixed (the generator is not handed the galaxy's
  star, and `sys.name` lacks the Greek-letter prefix in 45 / 55 / 60 claimed systems), why
  a planet and never a moon (0.4 Hill of a small moon is under its ground), why never the
  primary star (a body whose parent is the root moves the jump ring,
  `src/slipspace.js:952-972`), and why `children`, `type`, `depth` and `color` are set
  (`cycleFocus` reads them unguarded).
- [ ] **Step 4: Run.** `node test/linkbuoy.test.js`: every check passes, 0 failed (about
  half a minute: it builds three galaxies' systems). Then, each alone and each expected
  green with no edit: `node test/universe-pin.test.js` (now
  `added since the pin: 178`, `grown: 17`, `5 passed`), `node test/milsats.test.js`,
  `node test/comsats.test.js`, `node test/islands.test.js`, `node test/wars.test.js`,
  `node test/warstory.test.js`, `node test/blacksites.test.js`, `node test/icons.test.js`,
  `node test/physics.test.js`, `node test/galaxy.test.js`, `node test/navsystem.test.js`.
  `git status --short test/wars-pin.json` prints nothing.
- [ ] **Step 5: Commit** the three files: "Link buoy: one generated in every claimed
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

- [ ] **Step 1: Write the failing tests** (append):

```js
console.log('\n--- the fuel contract ---');
function uplinkOffer(gal, st, sys, t) {
  var port = sys.ports.filter(function (p) { return p.market && !p.classified; })[0];
  return Ms.boardAt(port, sys, gal, st, t, {}).filter(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; })[0];
}
function firstLapse(st) { for (var j = 0; j < 60; j++) { var x = Cs.lapse(st.id, Cs.UPLINK, j); if (x) return x; } return null; }
var ont = Galaxy.build('ontario'), bel = ont.stars.filter(function (s) { return s.name === 'Belolm'; })[0], bs = build(ont, bel), bl = firstLapse(bel);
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
- [ ] **Step 4: Run.** `node test/linkbuoy.test.js`, then `node test/islands.test.js` and
  `node test/comsats.test.js`. Expected: 0 failed in each.
- [ ] **Step 5: Commit** the two files: "Link buoy: the fuel contract names the buoy, by
  the generator's own main-port rule".

---

### Task 3: Its state, its words, its mark, and its row on COMMS

**Files:**
- Modify: `src/comsats.js` (after `uplinkDark`, 402; export object 661; header)
- Modify: `src/icons.js` (`portKind` 21-36, `kindOf` 47-57, `draw` beside `'sat'` 205, the
  key list if `'sat'` is in it)
- Modify: `src/screens.js` (`commsContacts`: the com-sat row 1171, the station loop 1210;
  `commsOptions` before the pod branch, 2515)
- Modify: `src/main.js` (`hailSelected` 9266; the RELAY page's line 25474)
- Modify: `test/linkbuoy.test.js` (append), `test/textoverlap.test.js` (append a section
  after the pod section, 268-300)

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
    null; for `'down'` the day is `Math.ceil(darkSpan(G, star.id, UPLINK, t).to / DAY)`.
- Produces, on `Icons`: kinds `'buoy'` (the sat shape on a mast, filled), `'buoy-down'`
  (hollow with a slash, as `'sat-down'`), `'buoy-gone'` (as `'sat-gone'`).
  `kindOf({ kind: 'buoy' })` and `kindOf({ kind: 'body', obj: <buoy> })` are `'buoy'`.
- COMMS contact: `{ kind: 'buoy', obj: sys.buoy, name: row.name, range, who: row.who, state: row.state, color }`,
  `color` from `G.sys.factionById[row.flag]`, else `G.galaxy.factionById[row.flag]`, else
  `'#9fd8ff'`. Pushed where the station loop would have pushed it; the loop itself skips
  `b.buoy`. Only when `G.here`, `G.sys.buoy` and `global.Comsats` all exist.
- `commsOptions(c)` for `c.kind === 'buoy'`: one row
  `{ label: 'No desk on a link buoy', enabled: false, note: c.who, fn: function () {} }`,
  returned before the pod and station branches (an unhandled kind falls through to the
  rows for a stranger's hull).
- `hailSelected` for `contact.kind === 'buoy'`: `say(contact.name + '  —  ' + contact.who, 5)`.
- Words: the com-sat row's `'  ·  uplink here DARK - chain broken'` becomes
  `'  ·  link buoy here DARK - price chain broken'`; the RELAY page's `'  ·  UPLINK DARK'`
  and `'  ·  uplink lit'` become `'  ·  LINK BUOY DARK'` and `'  ·  link buoy lit'`.

- [ ] **Step 1: Write the failing tests.** In `test/linkbuoy.test.js` add
  `var Ic = require('../src/icons.js');` to the head, and append:

```js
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
check('the legacy gone mark reads as destroyed, as the RELAY strip has it', Cs.buoyState({ relaysGone: { s0: true } }, mir, 0) === 'gone' && Cs.nodeState({ relaysGone: { s0: true } }, mir) === 'gone');
var empty = kaw.stars.filter(function (s) { return !s.factionId; })[0];
check('an unclaimed star has no buoy to speak of, com-sat or no', Cs.buoyState({ comsats: [{ star: empty.id, body: 'b1', at: 0 }], t: DAY }, empty, DAY) === null && Cs.buoyRow({}, empty, DAY) === null && Cs.buoyRow({}, null, DAY) === null);
check('nodeStar and the 8 ly link are as they were', Cs.RELAY_LY === 8 && Cs.nodeStar({ t: ml.from + DAY }, mir) === false && Cs.nodeStar({ t: 0 }, mir) === true);

console.log('\n--- its mark ---');
check('a buoy has its own mark, in the nav list and on COMMS', Ic.kindOf({ kind: 'body', obj: hb }, hs) === 'buoy' && Ic.kindOf({ kind: 'buoy', obj: hb }, hs) === 'buoy');
var drawn = ['buoy', 'buoy-down', 'buoy-gone'].map(function (k) {
  var n = 0, c = { globalAlpha: 1, lineWidth: 1, save: function () {}, restore: function () {}, beginPath: function () { n++; }, closePath: function () {}, moveTo: function () {}, lineTo: function () {}, arc: function () {}, quadraticCurveTo: function () {}, fill: function () {}, stroke: function () {}, fillRect: function () { n++; }, strokeRect: function () { n++; }, translate: function () {}, rotate: function () {}, setLineDash: function () {}, fillText: function () { n = NaN; } };
  Ic.draw(c, k, 10, 10, 5, '#9fd8ff'); return n; });
check('all three draw, in strokes and not in text', drawn.every(function (n) { return n > 0; }), drawn.join(' '));
```

  In `test/textoverlap.test.js`, after the pod section and in its form (the test is
  flying in the home system, kawartha, by then), a section that: saves `G.t`; for each of
  `[ml.from - DAY, 'FTL link buoy  ·  LIT']` and
  `[ml.from + DAY, 'FTL link buoy  ·  DARK - on reserve, no desk; tender due day 565']`
  (with `ml` the first uplink lapse of `G.here`, found as above) sets `G.t`, and at each
  of 1280x720 and 760x640 opens F4, finds the contact whose `kind === 'buoy'`, selects
  it, draws a frame, and checks:
  `ok(size + ': the buoy is on the comms list as Mirven link buoy', at >= 0 && list[at].name === 'Mirven link buoy')`,
  `ok(size + ': its line is drawn in full', all.indexOf(want.replace(/\s+/g, ' ')) >= 0)`,
  `ok(size + ': not cut with an ellipsis', !(H.texts || []).some(function (t) { return /link buoy.*\u2026$/.test(t); }))`,
  `ok(size + ': one row, no desk, and none of a stranger\'s', (H.texts || []).some(function (t) { return /No desk on a link buoy/.test(t); }) && !(H.texts || []).some(function (t) { return /docking permission|Piracy|Request market/.test(t); }))`,
  `ok(size + ': no station row named Link buoy beside it', list.filter(function (c) { return c.obj && c.obj.buoy; }).length === 1)`,
  then `page(size + ' comms, the link buoy ' + state)`; and restores `G.t` in a `finally`.

- [ ] **Step 2: Run.** `node test/linkbuoy.test.js`: FAIL at
  `Cs.buoyWho is not a function`. `node test/textoverlap.test.js`: FAIL at
  `the buoy is on the comms list as Mirven link buoy`.
- [ ] **Step 3: Implement** the five `Comsats` functions and the header paragraph; the
  three icons; the COMMS row, option and words; the hail. If the DARK line does not fit
  the 760-wide channel pane on one line, wrap it the way the pod's line is wrapped
  (`src/screens.js`, the change of 2026-12-28): never shorten the sentence.
- [ ] **Step 4: Run.** `node test/linkbuoy.test.js`, `node test/textoverlap.test.js`,
  `node test/icons.test.js`, `node test/comsats.test.js`. Expected: 0 failed in each.
  `npm run lint`: `lint-globals: clean`.
- [ ] **Step 5: Commit** the six files: "Link buoy: lit or dark in words, its own mark, and
  its own row on COMMS".

---

### Task 4: A buoy is not a port: the readers that would change play

**Files:**
- Modify: `src/combat.js` (`witnessNear`, 6634)
- Modify: `src/wing.js` (`nearestBody`, 500)
- Modify: `src/main.js` (`startHost` 753; `G.homeStation` 923; the T key 4205-4209;
  `startAutodock` 5839; the alongside hint 7503; `cycleFocus` 4954; the nav page 26198;
  the scope blip 24186 and 24213)
- Create: `test/linkbuoyplay.test.js`
- Modify: `tools/run-tests.js` (`view` group, after `test/navsystem.test.js`)
- Modify: `test/linkbuoy.test.js` (append), `test/tutorial.test.js` (54-60),
  `test/twilight.test.js` (100)

**Interfaces (each is one condition added; no signature changes):**
- `witnessNear`: `if (b.kind !== 'station' || b.buoy) continue;`. A buoy witnesses nothing
  in stage 1.
- `Wing.nearestBody`: also skips `b.buoy`.
- `startHost`: `&& !body.buoy`. `G.homeStation`'s filter: `&& !c.buoy`.
- T key: a locked buoy answers `say('No berth on a link buoy.', 5)` and stops, in the
  place and form of the `rockPad` line (4207); `G.focus` is a dock candidate only when
  `!G.focus.buoy`. `startAutodock`: the same sentence after its `rockPad` line (5839).
- The alongside hint offers `T docks from here` only when `!rails.obj.buoy`.
- `cycleFocus`: the farthest-child loop skips `children[j].buoy`.
- Nav page, for a locked buoy: the `port` row reads `FTL link buoy`; the `flag` row is the
  faction of `Comsats.buoyFlag(G.here)`, by the colour lookup of Task 3.
- Scope: `blip` gains the shape `'mast'` (a 5 px upright with a dot on top) and the body
  loop passes it for `b.buoy`.

- [ ] **Step 1: Write the failing tests.** Rules, appended to `test/linkbuoy.test.js`
  (add `var Cb = require('../src/combat.js'); var Wg = require('../src/wing.js');` to the
  head, after `sim.js`):

```js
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
var mainSrc = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
/* This plan found no start that reaches these two lines with a buoy to choose (it did not
 * measure every seed), so no career can be made to test them: the source is read. */
check('the start host walk passes over a buoy', /body\.kind === 'station' && !body\.surface && !body\.buoy && !stationHost/.test(mainSrc));
check('the home station is never the buoy', /c\.kind === 'station' && !c\.surface && c\.orbit && !c\.buoy/.test(mainSrc));
```

  `test/tutorial.test.js`: the two walks at 57 and 60 gain `&& !b.buoy` and `&& !c.buoy`,
  and where the helper's result is first used a check
  `check(seed + ': the start\'s home station is never the buoy', !!w.sys.buoy && (!w.station || !w.station.buoy) && w.port !== w.sys.buoy)`
  (named for the variables that file uses). `test/twilight.test.js:100`: the filter gains
  `&& !c.buoy` with a one-line comment (that system is built with a faction, so it has a
  buoy; the count is of ports).

  `test/linkbuoyplay.test.js`, booted as `test/throttle.test.js` boots (its first 70
  lines: `var H = require('./headless-boot.js')`, `H.start('kawartha')`, `var G = H.G`,
  the `said(re)` helper reading `G.message`, undocked and flying):

```js
var b = G.sys.buoy, host = b.parentBody;
check('the booted home system has its buoy', !!b && b.id === host.id + 'lb');
check('she did not start at it', G.homeStation && !G.homeStation.buoy && G.spawnHost && !G.spawnHost.buoy);
/* Review Focus 3: locked, asked for a berth, hailed, forced, tracked, each with a frame. */
G.navTarget = { kind: 'body', id: b.id }; G.dockTarget = null; G.autodock = null; G.message = '';
H.frame(16);
check('locked, the frame draws', true);
H.key('t');
check('T on a locked buoy says there is no berth', said(/^No berth on a link buoy\.$/), G.message);
check('and assigns no clamp and starts no approach', G.dockTarget === null && !G.autodock);
H.key('t');
check('a second T is the same answer', said(/^No berth on a link buoy\.$/) && !G.autodock, G.message);
G.panel = 0; H.key('F4'); H.frame(16);
var list = global.Screens.commsContacts(), at = -1; list.forEach(function (c, k) { if (c.kind === 'buoy') at = k; });
G.commsSel = at; H.frame(16);
check('on COMMS it is one row of its own kind', at >= 0 && list.filter(function (c) { return c.obj === b; }).length === 1);
G.message = ''; H.key('Enter');
check('Enter says what it is', said(/^Mirven link buoy  \u2014  FTL link buoy  \u00b7  (LIT|DARK)/), G.message);
G.message = ''; H.key('h');
check('H finds no panel to force', said(/Nothing there answers to a ground channel/), G.message);
check('no clearance was asked or given', !(G.ship.cleared && G.ship.cleared[b.id]));
G.panel = 0; H.frame(16);
var guard = 0; G.followShip = true; G.focus = null;
do { H.key('Tab'); H.frame(16); guard++; } while (G.focus !== b && guard < 200);
check('Tab reaches it, and the frame draws with the camera on it', G.focus === b && said(/^Link buoy  \u2014  FTL link buoy$/), G.message);
guard = 0; do { H.key('Tab'); H.frame(16); guard++; } while (G.focus !== host && guard < 200);
var far = 0; host.children.forEach(function (c) { if (c.orbit && !c.buoy) far = Math.max(far, c.orbit.a); });
check('its world is framed by its ports, not by the buoy', G.focus === host && Math.abs(G.cam.dist - (far > 0 ? far * 3 : Math.max(host.radius * 6, host.radius * 8))) < 1e-6, G.cam.dist + ' against buoy ' + b.orbit.a * 3);
G.navTarget = { kind: 'body', id: 'nowhere-lb' }; H.frame(16);
check('a lock on a body this system does not have draws a frame and holds nothing', true);
```

  The keys are the game's own (`'t'`, `'Tab'`, `'Enter'`, `'h'`, `'F4'`); if a case differs
  from what `src/main.js:4124` on reads, use the game's and say so in the commit.

- [ ] **Step 2: Register and run.** Add `'test/linkbuoyplay.test.js'` to `view` after
  `'test/navsystem.test.js'`. `node test/linkbuoyplay.test.js`: FAIL at
  `T on a locked buoy says there is no berth   Docking clamp assigned: Link buoy  —  T again to auto-dock`.
  `node test/linkbuoy.test.js`: FAIL at `a crime 20,000 km off the buoy ...` and the two
  source checks.
- [ ] **Step 3: Implement** the conditions above, each with a line of comment saying what
  a buoy would otherwise have done there (a new witness in 16 of 106 kawartha systems; a
  start beside a mast instead of low over the port; a camera pulled back to 42 radii).
- [ ] **Step 4: Run**, each alone: `node test/linkbuoy.test.js`,
  `node test/linkbuoyplay.test.js`, `node test/tutorial.test.js`,
  `node test/twilight.test.js`, `node test/wing.test.js`, `node test/combat.test.js`,
  `node test/throttle.test.js`, `node test/start.test.js`. Expected: 0 failed in each.
  `npm run lint`: clean.
- [ ] **Step 5: Commit** the eight files: "Link buoy: not a port to the witness, the wing,
  the start, the clamp or the camera".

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
  `Render.tube` and `Render.mergeMesh`, in mesh units where 1 is 30 m and the mast lies
  along z from -1 to +1. `'up'` and `'down'`: a mast, a dish at the +z end, four radiator
  panels in a cross near the foot, one lamp at the -z end; the two differ in the lamp's
  face colour alone, `'#7dffb0'` lit and `'#2a2f36'` dark. `'gone'`: the mast and two
  panels, no dish and no lamp.
- `G.linkBuoyMesh = function (state) { return buoyMesh(state); };` with the comment
  `G.dashPage` has: read-only, the handle for a test and for the eyes.
- `drawBuoy(ctx, cam, item)`, called as `if (b.buoy) { drawBuoy(ctx, cam, item); return; }`
  before `if (b.kind === 'station')`. State from `Comsats.buoyState(G, G.here, G.t)`
  (`'up'` when there is no `G.here` or no `Comsats`). When
  `BUOY_HALF_KM * 2 * sp.scale > 3`: the mesh, queued to `GLWorld.queueMesh` when
  `glLive()` and painted by `Render.paintMesh` otherwise, exactly as `drawRelays` does
  (17365-17366), in a frame whose mesh +z points away from the host world; for `'gone'`
  the frame turns about a fixed axis once every 90 game seconds. Otherwise, inside
  `BUOY_MARK_KM`, or at any range when it is the nav lock or the camera's focus, or on the
  map once it stands 12 px clear of its world: the icon `'buoy'`, `'buoy-down'` or
  `'buoy-gone'` in `'#9fd8ff'`, `'#7f8c96'` or `'#7f8c96'`, and the label
  `Comsats.buoyName(G.here)` through `queueLabel`. Beyond that, nothing: no station
  diamond and no label from across the system.

- [ ] **Step 1: Write the failing tests** (append to `test/linkbuoyplay.test.js`):

```js
console.log('\n--- drawn ---');
var mu = G.linkBuoyMesh('up'), md = G.linkBuoyMesh('down'), mg = G.linkBuoyMesh('gone');
function span(m, ax) { var lo = Infinity, hi = -Infinity; m.v.forEach(function (p) { var x = Array.isArray(p) ? p[ax] : p['xyz'[ax]]; lo = Math.min(lo, x); hi = Math.max(hi, x); }); return [lo, hi]; }
check('a mesh for each state, built once', mu.f.length > 0 && G.linkBuoyMesh('up') === mu && md !== mu && mg !== mu);
check('the mast is the long axis and fits the body\'s 30 m radius', Math.abs(span(mu, 2)[1] - span(mu, 2)[0]) >= 1.9 && [0, 1, 2].every(function (ax) { return span(mu, ax)[0] >= -1.2 && span(mu, ax)[1] <= 1.2; }));
check('lit and dark are one shape', md.v.length === mu.v.length && md.f.length === mu.f.length);
check('and differ only in the lamp: steady green lit, out when dark', mu.c.indexOf('#7dffb0') >= 0 && md.c.indexOf('#7dffb0') < 0 && md.c.filter(function (c, i) { return c !== mu.c[i]; }).length === mu.c.filter(function (c) { return c === '#7dffb0'; }).length);
check('the wreck has no lamp and less to it', mg.c.indexOf('#7dffb0') < 0 && mg.f.length < mu.f.length);
function standOff(km) {
  var s = G.ship, st = global.Sim.bodyStateAt(b, G.sys, G.t), hp = global.Sim.bodyPosition(host, G.sys, G.t), out = global.V.norm(global.V.sub(st.pos, hp));
  s.pos = global.V.addScaled(st.pos, out, km); s.vel = global.V.clone(st.vel); s.fwd = global.V.scale(out, -1);
  G.followShip = true; G.focus = null; G.navTarget = null; G.panel = 0;
}
standOff(0.4); H.frame(16);
check('400 m off, the frame draws in the 2D path with no error', true);
standOff(2000); H.frame(16);
check('2,000 km off it is marked and named for its star', (H.texts || []).indexOf('Mirven link buoy') >= 0, (H.texts || []).filter(function (t) { return /buoy/i.test(t); }).join(' / '));
check('and never as a bare station label', (H.texts || []).indexOf('Link buoy') < 0);
standOff(60000); H.frame(16);
check('60,000 km off, unlocked, it is not labelled at all', !(H.texts || []).some(function (t) { return /link buoy/i.test(t); }));
G.navTarget = { kind: 'body', id: b.id }; H.frame(16);
check('locked, it is labelled at any range', (H.texts || []).indexOf('Mirven link buoy') >= 0);
```

  If the mesh stores its face colours under another key than `c`, or its vertices in
  another shape, than `relayMesh()` does after `Render.mergeMesh`, read
  `src/render.js:25543` (`mergeMesh`) and write the checks to that shape; the assertions
  stay the same.

- [ ] **Step 2: Run.** `node test/linkbuoyplay.test.js`. Expected: FAIL at
  `G.linkBuoyMesh is not a function`.
- [ ] **Step 3: Implement.** The comment above `buoyMesh` says what it is (a 60 m mast
  and dish), why it is built from the relay's primitives (it must draw with no GPU, a
  requirement the owner restated on 2026-12-29), and that the lamp is the whole of its
  state.
- [ ] **Step 4: Run.** `node test/linkbuoyplay.test.js`, `node test/textoverlap.test.js`,
  `node test/glquiet.test.js`, `node test/perfskips.test.js`. Expected: 0 failed in each.
  `npm run lint`: clean.
- [ ] **Step 5: Commit** the two files: "Link buoy: drawn from the relay's primitives, its
  lamp lit or out".

---

### Task 6: The changelog, the spec as built, lint, and the files run singly

**Files:**
- Modify: `CHANGELOG.md` (directly under `## Unreleased`, line 41)
- Modify: `docs/superpowers/specs/2026-12-29-ftl-link-buoy-and-radio-routing-design.md`
  (append "Stage 1 as built (2026-12-29)" after "Reviewed", before the appendix)

- [ ] **Step 1: CHANGELOG**, three headings in the file's voice, player-facing:
  `### Added (2026-12-29, the FTL link buoy: the uplink has a body)`: every claimed system
  has one, over the world of its main port; it can be locked, flown to and read on COMMS
  as `<Star> link buoy`, lit or dark with the day its tender is due; nothing docks with
  it and asking says so; what it looks like and that its lamp is its state; that it is
  the same uplink on the same fuel cycle, so no date an existing career has lived with
  moves; that the radio is unchanged in this build and routing along the chain comes in
  a later one. `### Fixed (2026-12-29, the uplink fuel contract could name a berth nobody
  files)`: what was wrong and for whom (Belolm, on seed ontario), and that the contract
  now names the buoy and says the price chain is what breaks. `### Saves (2026-12-29)`:
  older careers load unchanged; the save version is still 6; no field is added; the
  buoy is a new body in each claimed system and moves nothing a career stands on; a save
  made here opens in an older build with no buoy and nothing missing.
- [ ] **Step 2: The spec.** Append "Stage 1 as built (2026-12-29)": one bullet for each
  decision under "Decisions this plan made" as it was actually built; the measured
  counts the tests hold; the readers left alone and why; and a list headed "For the owner
  to check", each item saying what was built, what the other reading is and what it would
  take to change: the mesh and its three marks; the label's range; one disabled row on
  COMMS and the hail's words; the buoy as no witness; the pin recorded again with 148
  earlier additions in it (Task 7); the Electron look as it was or was not taken. No
  quotation of the owner; her decisions restated in plain prose with their date, and no
  call of the design's or the plan's given to her.
- [ ] **Step 3: Lint.** `npm run lint`. Expected:
  `lint-globals: clean — every cross-module name is aliased or qualified`.
- [ ] **Step 4: The files, one at a time**, with no edits in the worktree while one runs
  (a fresh worktree needs `npm run unpack` before any play test): the two new files; then
  `test/universe-pin.test.js`, `test/comsats.test.js`, `test/islands.test.js`,
  `test/milsats.test.js`, `test/wars.test.js`, `test/warstory.test.js`,
  `test/icons.test.js`, `test/textoverlap.test.js`, `test/tutorial.test.js`,
  `test/twilight.test.js`, `test/blacksites.test.js`, `test/physics.test.js`,
  `test/economy.test.js`, `test/saveroundtrip.test.js`, `test/navsystem.test.js`,
  `test/claims.test.js`, `test/gravdrive.test.js`, `test/fieldswitch.test.js`,
  `test/rendezvous.test.js`, `test/npctraffic.test.js`, `test/lanes.test.js`,
  `test/radiocalls.test.js`, `test/radiomarket.test.js`, `test/doctrine.test.js`,
  `test/seams.test.js`. Expected: 0 failed in each. A red file is a finding: a failing
  rule test first, then the fix, in a commit of its own. `node tools/run-tests.js --list`
  is not run (it loads the runner); instead
  `grep -c "linkbuoy" tools/run-tests.js` prints `2`. The whole groups are for the target
  machine, and the as-built section says they have not been run here.
- [ ] **Step 5: Commit** the two files: "Link buoy stage 1: changelog and the spec as
  built".

---

### Task 7: Look at it, in Chromium and in Electron under software rendering; then record the pin

The owner builds mostly for Electron now (2026-12-29), and 3D must still work without a
GPU. Suites are blind to layout. This task ends with pictures looked at, or with a plain
statement of which look could not be taken and a request to the owner for it; never with
a claim.

**Files:**
- Modify: `tools/electron-probe.cjs` (the spawn's argument list, line 37: append
  `(process.env.PROBE_ARGS || '').split(' ').filter(Boolean)`; one comment line in the
  header)
- Modify: `test/universe-pin.json` (recorded by the tool, last)
- Scratch only, never committed: the look scripts and the screenshots.

- [ ] **Step 1: Chromium, software rendering.** Serve the worktree
  (`npm run serve`, or `python3 -m http.server` in it), open it in the installed Chromium
  through Playwright with
  `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`,
  viewport 960x540 at device scale 2, hard reloaded. `Game.newGame('kawartha')`, undock.
  Screenshots, each looked at: the buoy from 300 m lit (dish outward, four panels, green
  lamp); from 300 m dark (`Game.t` set inside the lapse of days 499 to 565: lamp out);
  the wreck (`Game.relaysGone = { s0: true }`, taken back out afterwards); from 3 km and
  from 2,000 km (mark and `Mirven link buoy`); the F2 map at its world (no clutter on
  the world's dot) and at system zoom; F4 COMMS with the row selected, lit and dark, at
  1600x900 and 760 wide; the nav page with it locked; the RELAY page's line. Then the
  same close shots with the world layer off (the 2D painter: the page option or
  `GLWorld` made unavailable), since that is the path with no GPU at all. Report whether
  `GLWorld.available` was true in each set.
- [ ] **Step 2: Electron, software rendering.** `npm install` in the worktree if
  `node_modules/electron` is absent (the registry is reachable; the binary download may
  not be). Then
  `ELECTRON_EXE=node_modules/electron/dist/electron PROBE_ARGS="--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --disable-gpu-sandbox --no-sandbox" xvfb-run -a node tools/electron-probe.cjs <look script> <outdir>`,
  the look script taking the same shots through the probe's `shot(name)`. Report the
  renderer string the page got (`WEBGL_debug_renderer_info`): it must name SwiftShader or
  llvmpipe for the run to count as software. If Electron cannot be installed or will not
  start here, say so in the as-built section with the error, and leave the Electron look
  as a request to the owner on the Crawler, with the commands above.
- [ ] **Step 3: Judge.** A failure of this task, each fixed by a failing rule test first
  where a rule is wrong: the mast unreadable or wrongly scaled beside a relay sat or a
  port; the lamp not telling lit from dark; a station diamond or a bare `Link buoy` label
  anywhere; the map cluttered at its world; a clipped COMMS line; any console error. If
  the look changes `radius`, `LINK_BUOY.A_RADII` or anything else the pin hashes, Task 1's
  tests change first, and Steps 1 to 3 are taken again.
- [ ] **Step 4: Commit** `tools/electron-probe.cjs`: "Electron probe: extra switches, for
  a look under software rendering".
- [ ] **Step 5: Record the pin, once, last.** Before: `node test/universe-pin.test.js`
  prints `added since the pin: 178`, `grown: 17`, `5 passed`, and Task 1's pin checks
  pass. Keep a copy of the old pin outside the repo. `node tools/pin-universe.js`. After,
  by a node probe outside the repo: every key of the old pin is in the new one; every
  such key has the same hash, except the 17 grown stations, which have the hash
  `F.fingerprint(true)` gave before and the grown one now; the new pin has exactly 178
  keys the old one lacked, 30 of them `b:<host>lb`. `node test/universe-pin.test.js`
  prints no `added` line, `5 passed`. `node test/linkbuoy.test.js` passes unchanged.
  `git diff --stat` shows `test/universe-pin.json` alone.
- [ ] **Step 6: Commit** `test/universe-pin.json` alone: "Universe pin: recorded again with
  the link buoys in it", the message stating the three figures (148 additions that were
  already there, 17 yards grown where they stand, 30 buoys), that nothing moved or went,
  and that from here a buoy that moves fails the suite.

---

## Decisions this plan made

Calls the spec left to the builder or did not settle. None is the owner's. Each goes to
her in "Stage 1 as built" (Task 6).

1. **How the generator knows a star is claimed:** `opts.faction && !opts.empty && !opts.noBuoy`,
   with `faction` the object `Galaxy.systemOpts` hands in. If wrong: a caller that passes
   a faction by another road (a test's hand-made options) gets a buoy it did not expect;
   Task 6's single files are the net for that.
2. **The main-port rule lives in the generator (`Gen.mainPort`) and the contract reads
   it.** If wrong: `missions.js` comes to depend on `global.Gen` at call time (it is
   always loaded first, `index.html`), and a later change to the contract's port moves
   the buoy's host unless the two are parted again.
3. **`dug` and `playerStation` ports are excluded in `Gen.mainPort`,** as the contract
   excluded them. They do not exist at generation, so the host cannot move. If wrong:
   nothing; it is the contract's existing behaviour.
4. **`sys.buoy` is absent, not null, where there is no buoy.** If wrong: a reader must
   write `sys.buoy` and not `sys.buoy !== null`; in exchange an unclaimed system is the
   same object key for key.
5. **The three draws are taken before the host is found.** If wrong: nothing visible; it
   keeps the stream independent of the host rule should that rule ever change.
6. **The contract keeps the board's own form `4t RTG fuel`,** with no space, beside the
   relay contract that reads the same way; the spec writes `<N> t`. If wrong: one
   character on one line.
7. **The buoy's COMMS contact has its own kind, `'buoy'`, one disabled option
   (`No desk on a link buoy`), and Enter says its name and state.** The spec gives it a
   row and no desk and no words for the hail. If wrong: the words change; the kind keeps
   it out of every `kind === 'station'` branch, which is the point.
8. **The state reader and its words live in `src/comsats.js`** (`buoyState`, `buoyName`,
   `buoyWho`, `buoyFlag`, `buoyRow`), not in a new `Buoys` module. Stage 5 names a
   `Buoys` module for the hull and the war spans. If wrong: stage 5 moves five small
   functions and their callers.
9. **The speed hold is left as it is: it never holds against a buoy.** The spec says a
   buoy is held against like a station, but the hold picks its reference from `sys.ports`
   (`src/main.js:10225`), which the buoy must not join. The intercept does stand off it.
   If wrong: stage 2 or 5 adds the buoy to that one walk.
10. **`Wing.orbitOf` and `orbitRadiusKm` are not changed; only `nearestBody` skips a
    buoy.** With that filter no caller hands either a buoy, and their two answers for a
    30 m body differ by metres. The spec lists all three. If wrong: two more one-line
    conditions.
11. **The intercept's rails keep `kind: 'station'` for a buoy; only the `T docks from
    here` hint is withheld.** A kind of its own would change the stand-off and every
    other branch on that word. If wrong: the hint logic moves to the kind.
12. **Three marks (`buoy`, `buoy-down`, `buoy-gone`) and a scope shape (`mast`),** after
    the relay's three. If wrong: redrawn; nothing reads them but the eye.
13. **The mesh, and the frame it is drawn in:** mast along the line from the host world,
    dish outward, the lamp at the foot, steady; the wreck turns once in 90 game seconds.
    If wrong: the look task shows it and it is redrawn before the pin is recorded.
14. **It is labelled inside 25,000 km, when locked, when tracked, and on the map once
    clear of its world; from further off it is not drawn at all.** A station is marked
    from across the system; a buoy would double every main world's label. If wrong: she
    must lock it from the nav list to find it from far off, and the range is one constant.
15. **A buoy witnesses nothing in stage 1.** The spec chose this. Said here because it is
    the one filter with a rule behind it: stage 5 makes the buoy report its own killer.
16. **The two latent filters (start host, home station) are held by a test that reads the
    source,** because this plan found no start that reaches them. If wrong: a refactor of those lines
    fails a test that was only checking their spelling.
17. **The new rules test is in the `economy` group, the play test in `view`.** If wrong:
    they run in another group's time.
18. **The pin is recorded again by an agent session, after its own look in both
    renderers, in a commit of its own.** The spec says the pin is recorded once, after
    the buoy has been drawn and looked at, and also that the Electron look is the owner's
    or a later session's. If her look changes the radius or the orbit: 30 lines move and
    the pin is recorded a second time, on purpose.
19. **Recording the pin takes in 148 additions and 17 grown yards that are not this
    work's.** The pin has not been recorded since 2026-11-23 and the tool records
    everything. Task 7 proves that every old key survives. If wrong: those earlier
    additions become things that may no longer move, sooner than anybody chose; the
    other course is to leave the pin as it is and let the buoys stay "added", where a
    later move of one would pass unseen.
20. **`tools/electron-probe.cjs` gains `PROBE_ARGS`.** The probe passes no switch but the
    debugging port, and a software-rendered Electron needs four. If wrong: a tool gains
    an unused variable.
21. **The `DESTROYED` words and the wreck mesh are built now** though nothing in play
    reaches them until stage 5, because the spec's stage 1 test names three states. If
    wrong: stage 5 redraws a wreck nobody has yet seen.
22. **The com-sat row and the RELAY page say "link buoy" now; the radio's dark sentence
    waits for stage 2,** which rewrites it with the day. If wrong: for one stage two
    pages say "link buoy" and one refusal says "uplink".
