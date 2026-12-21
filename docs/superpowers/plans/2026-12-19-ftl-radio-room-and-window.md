# FTL Radio, slice 1: the room and the window. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every one of the 23 flyable hulls has a radio room you can walk to from the pilot's seat, and pressing E at its console opens a window of its own (an inbox and a call list, both empty for now) that no F-key opens.

**Architecture:** The room is one more side room in `src/shipdeck.js`'s generated deck plan, fitted to the hull by the fitter that already narrows every other room. The window's state and rules live in a new pure module, `src/radio.js`, tested under node; `src/main.js` only opens it from `walkUse`, hands it the keyboard and draws what it returns, the way the life-support console already works.

**Tech Stack:** Plain JS IIFE modules on `window`, the same files under node via `module.exports`. Plain-node test files, no framework, grouped in `tools/run-tests.js`.

**Spec:** `docs/superpowers/specs/2026-12-19-ftl-radio-design.md` (approved by Astra 2026-12-19). This plan covers build-order item 1 only. Items 2 to 5 (relay calls and your own ships, the inbox's letters, captains and the rival, the wars speaking through it) each get a plan of their own once this one is flying; each is working software without the next.

**Branches:** the spec and this plan are on `stories-wars-with-faces` (draft PR #7). The code goes on `ftl-radio`, cut from `master` at c08739d, in the worktree `/tmp/claude-0/s/105167369693/scratchpad/wt-radio`.

## Global Constraints

- The same seed is the same universe. No `Math.random()`. The radio room takes **no random draw at all**: it is placed by the rooms already there.
- Do not bump the save version. **This slice saves nothing**: `G.radio` is the open window and is never written to a save.
- Refusals carry reasons, in words, on screen.
- A cross-module name is `global.X` or aliased at the top of the file, never bare (`npm run lint`).
- Comments say why, and keep the history. Every new block is dated 2026-12-19 and quotes Astra where her words decided it: "an instrument you interact with on the top deck", "a reachable room on all models", "its own window which you can't really easily get to from the F 1-F12 menus".
- A new test file goes in exactly one group in `tools/run-tests.js`. Run groups one at a time: `node tools/run-tests.js <group>`.
- The suite is blind to layout. Task 5 is looking at it, and is not optional.
- Commit with `git -c user.name="Claude" -c user.email="noreply@anthropic.com"`. Draft PR only. No merge without Astra's ask.

## What was measured first (doctrine 6, 2026-12-19)

A throwaway copy of the planner was given the room below and run over all 23 hulls through `Render.shipInterior` and the real hull fitter. These numbers are what the tasks pin.

| | |
|---|---|
| Room, width by length | S 1.3 x 1.8, M 1.6 x 1.8, L 2.0 x 2.0, XL 2.2 x 2.2; 2.25 high |
| Narrowest it may be fitted to | 1.1 m. Never left out. |
| The five lift hulls (capital, carrier, meridian, leviathan, crawler) | Bridge deck, off the **port** wall of the lift lobby, running aft beside the lift car |
| The other 18 | Main deck, off the **starboard** wall of the passage, aft of everything else to starboard (the crawlspace on an S, life support on an M or L, the reactor block on peregrine, cutter, longhaul and tanker) |
| Result | 23 of 23 placed, inside the hull, reached upright from where you stand up out of the seat. Nothing omitted, nothing misfit. |
| What gave way | Crawler: the radio room itself narrowed to 1.9. Sump and Heavy Tug: no free wall, so the passage grows (8.51 to 10.68 m, 8.56 to 10.73 m) and the hold's deckhead comes down from 2.9 to 2.7. On the other 20 nothing existing moves. |

The S booth is 1.8 m long, not the spec's "about 1.2": with a console on the aft wall and a body 0.3 m from every wall, anything shorter cannot be stepped into through its own door.

## Review Focus

1. **A ship that is not the default of her hull**: a fitted turret, another `bornId` (the passage's length is a seeded draw), reactor-block layout A or B. She still has exactly one radio room and it is still reached. Test in Task 1.
2. **A plan made with no hull to fit to** (`ShipDeck.plan(geom, opts)` with no `fit`, as several tests and tools call it). It still has the room and does not throw. Test in Task 1.
3. **The window is up when the walk ends some other way**: you sit down, ride the lift, the walk is cleared by a load. The window shuts; it never floats over the cockpit. Test in Task 4.
4. **Standing at the radio of a ship that is not yours** (boarded, or a guest aboard). She refuses in words; your window does not open. Test in Task 4.
5. **A save made with the window open.** It holds no trace of it and loads to a shut window. Test in Task 4.

---

### Task 1: The radio room in the deck plan

**Files:**
- Modify: `src/shipdeck.js` (constants beside `LS`; `plan()`; `FIT_MIN_W`; the export object)
- Test: `test/shipdeck.test.js` (new block after the life-support block, which ends at the check `and from her airlock its console can be walked to`)

**Interfaces:**
- Consumes: `plan()`'s own `sideRoom`, `item`, `W`, `rooms`, `passage`, `lobby`, `pTop`, `p0`, `stbdNeed`, `decked`, `big`, `omit`.
- Produces, on every plan:
  - a room `{ id: 'radio', kind: 'radio', side: 1 | -1, deck: 'main' | 'bridge', label: 'Radio room' }`
  - a door `{ id: 'radio', a: 'passage' | 'lobby', b: 'radio', axis: 'x', slide: true, label: 'Radio room door' }`
  - an item `{ kind: 'radio', label: 'FTL radio', yaw: Math.PI, counter: [cx - 0.4, z0, cx + 0.4, z0 + 0.45], desk: 0.84, top: 1.6 }`, `cx` the room's centre line, `z0` its aft wall
  - `plan.radio = { room: 'radio', console: <that item> }`
  - `ShipDeck.RADIO` (the size table) and `ShipDeck.RADIO_H = 2.25`

- [ ] **Step 1: Write the failing tests.** In `test/shipdeck.test.js`, using the file's own `ids`, `ship`, `check`, `fill`, `R`, `SD`, `Walk`, `Combat`:

```js
/* THE RADIO ROOM (2026-12-19). Astra: "an instrument you interact with on
 * the top deck"; "make sure it is a reachable room on all models". */
var LIFT = { capital: 1, carrier: 1, meridian: 1, leviathan: 1, crawler: 1 };
var RW = { S: 1.3, M: 1.6, L: 2.0, XL: 2.2 }, RL = { S: 1.8, M: 1.8, L: 2.0, XL: 2.2 };
function radioOf(shp) {
  var d = R.shipInterior(shp), p = d.plan;
  return { d: d, p: p, bp: p.decks ? p.decks.bridge : p,
           its: p.items.filter(function (i) { return i.kind === 'radio'; }),
           rooms: p.rooms.filter(function (r) { return r.kind === 'radio'; }), dr: SD.doorById(p, 'radio') };
}
function radioFaults(shp, tag) {
  var o = radioOf(shp), out = [];
  if (o.its.length !== 1 || o.rooms.length !== 1 || !o.dr || !o.dr.slide) return [tag + ' has ' + o.its.length + ' consoles, ' + o.rooms.length + ' rooms'];
  var it = o.its[0], rr = o.rooms[0];
  var has = fill(o.bp, o.p.spawn, true);            // upright, from where you stand up out of the seat
  if (!has(it.x, it.counter[3] + 0.35)) out.push(tag + ' cut off');
  o.bp.doors.forEach(function (d0) { if (d0.slide) { d0.open = 0; d0.shut = true; } });
  var w = Walk.start({ rooms: o.bp.rooms, doors: o.bp.doors, items: o.bp.items, spawn: { x: it.x, z: it.counter[3] + 0.4, yaw: Math.PI } });
  if (Walk.facing(w) !== it) out.push(tag + ' E is not the radio');
  return out;
}
var rdOne = [], rdPlace = [], rdSize = [], rdHull = [], rdCost = [];
ids.forEach(function (id) {
  var shp = ship(id), o = radioOf(shp), p = o.p, size = Combat.HULLS[id].size;
  rdOne = rdOne.concat(radioFaults(shp, id));
  if (o.rooms.length !== 1 || o.its.length !== 1) return;
  var rr = o.rooms[0], it = o.its[0], pas = p.rooms[1];
  if (it.label !== 'FTL radio' || rr.label !== 'Radio room' || p.radio.room !== 'radio' || p.radio.console !== it) rdOne.push(id + ' names');
  if (LIFT[id]) {
    if (rr.deck !== 'bridge' || rr.side !== -1 || o.dr.a !== 'lobby') rdPlace.push(id + ' not off the lobby to port');
  } else {
    if (rr.side !== 1 || o.dr.a !== 'passage' || rr.low || (p.decks && rr.deck !== 'main')) rdPlace.push(id + ' not off the passage to starboard');
    p.rooms.forEach(function (q) {
      if (q !== rr && q.deck === rr.deck && q.x0 >= pas.x1 - 1e-9 && q.z1 > pas.z0 && rr.z1 > q.z0 - 0.3 - SD.WALL_T + 1e-9) rdPlace.push(id + ' not aft of ' + q.id);
    });
  }
  var wd = rr.x1 - rr.x0, ln = rr.z1 - rr.z0;
  if (Math.abs(ln - RL[size]) > 1e-9 || wd > RW[size] + 1e-9 || wd < 1.1 - 1e-9) rdSize.push(id + ' ' + wd.toFixed(2) + 'x' + ln.toFixed(2));
  var fitr = R.hullFitter(shp), fy = p.decks ? p.deckY[rr.deck] : p.floorY, outN = 0;
  if (fitr) for (var x = rr.x0 + 0.1; x <= rr.x1 - 0.1 + 1e-9; x += 0.2)
    for (var z = rr.z0 + 0.1; z <= rr.z1 - 0.1 + 1e-9; z += 0.25)
      [fy + 0.1, fy + SD.RADIO_H - 0.1].forEach(function (y) { if (!fitr.inside(x, y, z)) outN++; });
  if (outN) rdHull.push(id + ' ' + outN + ' samples out');
  var f = p.fitted || { omitted: [], misfit: [] };
  if (f.omitted.length || f.misfit.length) rdCost.push(id + ' lost ' + f.omitted.concat(f.misfit).join('+'));
  if (size !== 'S' && !p.rooms.some(function (q) { return q.kind === 'cargo'; })) rdCost.push(id + ' has no hold');
});
check('every hull has one radio room, one FTL radio in it, reached on foot from the seat, and E there is the radio', !rdOne.length, rdOne.join(', '));
check('lift hulls: off the lobby to port on the bridge deck; every other hull: last down the starboard wall of the passage', !rdPlace.length, rdPlace.join(', '));
check('sized for her class, and never fitted narrower than 1.1 m', !rdSize.length, rdSize.join(', '));
check('every radio room is inside her hull, floor to deckhead', !rdHull.length, rdHull.join(', '));
check('and it cost no hull a room', !rdCost.length, rdCost.join(', '));
/* Review focus 1: not the default of her hull. */
var rdVar = [];
ids.forEach(function (id) {
  [{ turret: 'turret' }, { bornId: id + '-2' }, { bornId: id + '-3' }, { blockVariant: 'A' }, { blockVariant: 'B' }].forEach(function (v, i) {
    rdVar = rdVar.concat(radioFaults(Object.assign(ship(id), v), id + '#' + i));
  });
});
check('with a turret fitted, another ship of her class, or either reactor-block layout, she still has it and it is still reached', !rdVar.length, rdVar.slice(0, 8).join(', '));
/* Review focus 2: no hull to fit to. */
var rdBare = [];
['S', 'M', 'L', 'XL'].forEach(function (sz) {
  var pb = SD.plan(t.geom, { hullId: 'talon', size: sz, key: 'x' });
  if (pb.rooms.filter(function (r) { return r.kind === 'radio'; }).length !== 1 || !pb.radio) rdBare.push(sz);
});
check('a plan made with no hull to fit to still has its radio room', !rdBare.length, rdBare.join(', '));
```

- [ ] **Step 2: Run it and watch it fail.**

Run: `node test/shipdeck.test.js 2>&1 | grep -E "FAIL|passed|failed"`
Expected: the eight new checks FAIL (`talon has 0 consoles, 0 rooms`, and so on) and every older check is still `ok`.

- [ ] **Step 3: Implement in `src/shipdeck.js`.**

  - Beside `LS_H`: `var RADIO = { S: [1.3, 1.8], M: [1.6, 1.8], L: [2.0, 2.0], XL: [2.2, 2.2] };` and `var RADIO_H = 2.25;`, with the comment block that records the measurement table above.
  - `sideRoom(id, kind, side, z1, width, length, h, label, doorLabel, host, hostHW)`: two new optional parameters, defaulting to `passage` and `PASSAGE_HW`, used wherever it now says `passage.id` and `PASSAGE_HW`.
  - Where `stbdNeed` is worked out, after the `if (block) ... else if (lsd) ...` pair: `rdo = RADIO[size].slice()`, `rdo[0] = W('radio', rdo[0])`, and `if (big && !decked) stbdNeed += SIDE_GAP + WALL_T + rdo[1]`. This is the only thing that can lengthen a passage, and it does so on two hulls.
  - The room itself goes **after the S crawlspace block and before `THE DECKS`**, because on an S hull it has to stand clear of a crawlspace that is fitted late:
    - lift hulls (`decked`): `sideRoom('radio', 'radio', -1, lobby.z1 - SIDE_GAP, rdo[0], rdo[1], RADIO_H, 'Radio room', 'Radio room door', lobby, LOBBY_HW)`
    - all others: forward wall `z1 = pTop - SIDE_GAP`, then for every room already made with `x0 >= PASSAGE_HW` and `z1 > p0`, `z1 = Math.min(z1, thatRoom.z0 - SIDE_GAP - WALL_T)`; then `sideRoom('radio', 'radio', 1, z1, ...)`.
    - set `itemDeck` to `'bridge'` on a lift hull and `'main'` otherwise before making the item.
  - `ORDER` gains `radio: 16`; `BRIDGE_KINDS` gains `radio: 1` (it only applies on lift hulls); `out.radio`; `FIT_MIN_W.radio = 1.1` (and it stays out of `FIT_DROP`); export `RADIO`, `RADIO_H`.

- [ ] **Step 4: Run it and watch it pass.**

Run: `node test/shipdeck.test.js 2>&1 | grep -E "FAIL|passed|failed"`
Expected: the eight new checks pass. **Some older checks in this file will now fail because they list an S hull's rooms** (for one, `t.plan.rooms.slice(3).every(... 'lifesupport')`). Change each such check to allow the radio room and nothing else, and say which in the commit message. A check that fails for any other reason is a bug in Step 3.

- [ ] **Step 5: Run the groups this touches, one at a time.**

Run: `node tools/run-tests.js ships`, then `berths`, `render`, `view`, `ground`, `story`.
Expected: all green. The same rule as Step 4 for any test that pinned the old room list.

- [ ] **Step 6: Commit.**

```bash
git add src/shipdeck.js test/
git commit -m "A radio room on every hull, fitted to her and reached on foot"
```

---

### Task 2: Draw it

**Files:**
- Modify: `src/shipdeck.js` (`meshesIn`, `towerGlass`, a new `radioRoomMesh`)
- Test: `test/shipdeck.test.js` (continue the Task 1 block)

**Interfaces:**
- Consumes: Task 1's room, door and `plan.radio`; `sideShell`, `wallDoors`, `sideDoorFrame`, `sideLeaves`, `boxRoom`, `box`, `quad`.
- Produces: `meshes.leaves.radio` (two leaves, like every side door); the room's shell and furniture in `meshes.room`; no glass pane where the room stands.

- [ ] **Step 1: Write the failing tests** (inside the Task 1 `ids.forEach`, collecting into `rdMesh`, and a second loop for the glass):

```js
var lv = o.d.meshes.leaves.radio;
if (!lv || lv.length !== 2) rdMesh.push(id + ' leaves');
if (o.d.meshes.room.v.some(function (v) { return !v.every(isFinite); })) rdMesh.push(id + ' NaN');
/* Drawn where the plan says, at her own deck's height: a shell and a console are at least 24 corners. */
var inBox = o.d.meshes.room.v.filter(function (v) {
  return v[0] > rr.x0 - 0.02 && v[0] < rr.x1 + 0.02 && v[2] > rr.z0 - 0.02 && v[2] < rr.z1 + 0.02 && v[1] > fy - 0.02 && v[1] < fy + SD.RADIO_H + 0.02;
}).length;
if (inBox < 24) rdMesh.push(id + ' only ' + inBox + ' corners in the room');
```

```js
check('its door has its leaves, its meshes are finite, and it is drawn in its own room at its own deck', !rdMesh.length, rdMesh.join(', '));
/* The Capital's and the Carrier's lobby and bridge are glazed: not where the radio room now stands. */
var rdGlass = [];
['capital', 'carrier'].forEach(function (id) {
  var o = radioOf(ship(id)), rr = o.rooms[0], P = o.d.meshes.portals, fy = o.p.deckY.bridge;
  P.f.forEach(function (f) {
    var xs = f.map(function (i) { return P.v[i][0]; }), zs = f.map(function (i) { return P.v[i][2]; }), ys = f.map(function (i) { return P.v[i][1]; });
    var hit = Math.min.apply(null, xs) < rr.x1 + SD.WALL_T + 0.05 && Math.max.apply(null, xs) > rr.x0 &&
              Math.min.apply(null, zs) < rr.z1 + 0.6 && Math.max.apply(null, zs) > rr.z0 &&
              Math.min.apply(null, ys) < fy + SD.RADIO_H && Math.max.apply(null, ys) > fy;
    if (hit) rdGlass.push(id);
  });
});
check('no window of a glazed bridge looks into the radio room\'s wall', !rdGlass.length, rdGlass.slice(0, 2).join(', '));
```

- [ ] **Step 2: Run it and watch it fail.** `node test/shipdeck.test.js 2>&1 | grep -E "FAIL|passed|failed"`. Expected: both new checks FAIL (18 hulls with too few corners, the five lift hulls with no leaves or a cut in the wrong wall, capital and carrier with glass).

- [ ] **Step 3: Implement.**

  - `sideDoors` (the doors cut through the **passage's** side walls) must not take the lobby's door: add `&& d.a !== 'lobby'` to its filter. The leaves are still wanted: after `sideDoors.forEach(... lv[d.id] = sideLeaves(d))`, add the radio door's when it was left out.
  - In the `if (p.decks && p.carZ)` block, before `room = mesh()` moves everything else down a deck: when `p.radio` is there, build the lobby with `'x0'` added to its skipped walls, then `wallDoors(room, -LOBBY_HW, lob.z0, lob.z1, fy, fy + PASSAGE_H, [door.zc], pal.passWall)`, `sideDoorFrame(...)` and `radioRoomMesh(room, pal, fy, radioRoom, door, p)`. On every other hull call `radioRoomMesh` beside the `lifeRoomMesh` call.
  - `towerGlass(room, portals, pal, fy, cy, r, aftDoor, aft, keepOut)`: a new last argument, the radio room or null. A side pane is left out where its z-run overlaps `[keepOut.z0, keepOut.z1]` on the port wall; an aft pane is left out where its x-run overlaps `[keepOut.x0, keepOut.x1 + WALL_T]`. Pass it from both call sites.
  - `radioRoomMesh(m, pal, fy, r, door, p)`: `sideShell(m, pal, fy, r, door, fy + RADIO_H, pal.lockWall, pal.passFloor)`; a light down the deckhead; the console on the aft wall at the item's `counter` (a desk to `desk`, a raked face to `top`, a screen quad in `LS_SCREEN[p.palette] || LS_SCREEN.civil`); on the outboard wall, forward of the console, a rack of three sets (boxes 0.3 deep, with a row of small lit quads each) and a cable trunk from the rack to the deckhead. The rack is furniture you can walk into at 1.1 m wide, so it is **drawn no deeper than 0.12 m when the room is under 1.5 m wide** and is never a counter. The look beyond that is the builder's.

- [ ] **Step 4: Run it and watch it pass**, then `node tools/run-tests.js ships` and `render`. Expected: green.

- [ ] **Step 5: Check nothing reads an exported interior.** Run: `grep -rn "export-interior\|interiors/.*\.glb" test tools/run-tests.js | head`. Expected: no test compares against a committed interior export. If one does, regenerate that export in this commit and say so.

- [ ] **Step 6: Commit.** `git add src/shipdeck.js test/shipdeck.test.js && git commit -m "The radio room drawn: its door, its console, its rack"`

---

### Task 3: The window's rules, as a module of its own

**Files:**
- Create: `src/radio.js`
- Create: `test/radio.test.js`
- Modify: `index.html` (a `<script src="src/radio.js">` after `src/comsats.js`, with a one-line comment), `tools/run-tests.js` (add `'test/radio.test.js'` to `story`)

**Interfaces:**
- Produces `global.Radio` (and `module.exports`):
  - `Radio.open(G) -> { ok: true } | { ok: false, why: string }`. Sets `G.radio = { tab: 'inbox', sel: 0, note: null }`. Refuses when `G.hyper` is set, with `'No carrier in slipspace'`.
  - `Radio.close(G)`. Sets `G.radio = null`.
  - `Radio.key(G, key) -> true`. `key` is `KeyboardEvent.key`. The tab is `'inbox'` or `'calls'`. Any key first clears `note`. `Tab` swaps the tab and zeroes `sel`; `ArrowUp`/`ArrowDown` move `sel` within the tab's rows and stop at the ends; `Enter` calls `Radio.act(G)`; `Escape` or `e`/`E` closes. Every other key is taken and does nothing.
  - `Radio.act(G) -> { ok, why }`. No rows: `{ ok: false, why: 'Nothing to open' }`. A row with `ready === false`: `{ ok: false, why: row.why }`. Otherwise calls `row.open(G)` if it has one and returns `{ ok: true }`. A refusal's `why` is also put in `G.radio.note`.
  - `Radio.view(G) -> { title: 'FTL RADIO', tab, sel, inbox: { rows, empty: 'No mail' }, calls: { rows, empty: 'No call signs on file' }, note, keys: '[Tab] inbox / call    [Enter] open    [Esc] leave' }`
  - `Radio.addSource(kind, fn)`, `kind` `'inbox'` or `'calls'`, `fn(G) -> rows[]`. This is the seam the later slices fill; this slice registers none. An inbox row is `{ from, subject, when, unread, open }`; a call row is `{ name, where, ready, why, open }`.
  - `Radio._reset()` for tests: forgets every source.

- [ ] **Step 1: Write the failing test** `test/radio.test.js` (plain node, the usual `check`, exit non-zero on a failure):

```js
var Radio = require('../src/radio.js');
var G = { t: 0, hyper: null };
check('it opens on the inbox', Radio.open(G).ok === true && G.radio.tab === 'inbox' && G.radio.sel === 0);
var v = Radio.view(G);
check('titled, and an empty inbox says so', v.title === 'FTL RADIO' && v.inbox.rows.length === 0 && v.inbox.empty === 'No mail');
check('an empty call list says so', v.calls.rows.length === 0 && v.calls.empty === 'No call signs on file');
check('Enter on nothing refuses in words, and the window shows it',
      Radio.act(G).why === 'Nothing to open' && Radio.view(G).note === 'Nothing to open');
Radio.key(G, 'Tab');   check('Tab goes to the call list', G.radio.tab === 'calls');
Radio.key(G, 'Tab');   check('and back', G.radio.tab === 'inbox');
check('every key is the console\'s while it is up', Radio.key(G, 'F4') === true && Radio.key(G, 'w') === true && G.radio.tab === 'inbox');
Radio.key(G, 'Escape'); check('Esc leaves', G.radio === null);
Radio.open(G); Radio.key(G, 'e'); check('so does E', G.radio === null);
G.hyper = {}; var r = Radio.open(G);
check('in slipspace it will not open, and says why', r.ok === false && r.why === 'No carrier in slipspace' && !G.radio);
G.hyper = null;
/* The seam the later slices fill. */
var opened = 0;
Radio.addSource('calls', function () { return [
  { name: 'Relay, Rhoolm', where: 'Rhoolm', ready: true, open: function () { opened++; } },
  { name: 'Capt. Tariq Dusk', where: 'Karanis', ready: false, why: 'you lied to him at Karanis' }]; });
Radio.open(G); Radio.key(G, 'Tab');
check('a source\'s rows are listed', Radio.view(G).calls.rows.length === 2);
Radio.key(G, 'ArrowUp'); check('the list stops at its top', G.radio.sel === 0);
Radio.key(G, 'Enter');  check('a ready line opens', opened === 1);
Radio.key(G, 'ArrowDown'); Radio.key(G, 'ArrowDown'); check('and stops at its bottom', G.radio.sel === 1);
Radio.key(G, 'Enter');
check('a line that is not ready says why, in its own words', opened === 1 && Radio.view(G).note === 'you lied to him at Karanis');
Radio._reset(); check('sources can be forgotten', Radio.view(G).calls.rows.length === 0);
```

- [ ] **Step 2: Run it and watch it fail.** `node test/radio.test.js`. Expected: `Cannot find module '../src/radio.js'`.

- [ ] **Step 3: Write `src/radio.js`** to the interface above: an IIFE taking `global`, no other module needed, opening with a comment that quotes Astra's three messages from the spec's Intent and says why this is not in `main.js` (it has to be testable under node, and four more slices land here).

- [ ] **Step 4: Run it and watch it pass**, add the script tag and the group entry, then `npm run lint` and `node tools/run-tests.js story`. Expected: 16 checks pass; lint clean; the group green with one more file.

- [ ] **Step 5: Commit.** `git add src/radio.js test/radio.test.js index.html tools/run-tests.js && git commit -m "The radio's window: its rules, apart from the screen"`

---

### Task 4: Walk up, press E

**Files:**
- Modify: `src/main.js` (`walkUse` at both places the life-support console is handled; the keydown route beside `if (G.lsConsole && !G.hyper)`; the two draw calls beside `drawLsConsole`; the two mouse-look guards that test `!G.lsConsole`)
- Create: `test/radioroom.test.js` (boots the real `main.js` headless: copy the harness from `test/fleettab.test.js` lines 19 to 88, which gives `key(k)`, `frame()`, `texts`, `errors` and `G`)
- Modify: `tools/run-tests.js` (add to `ships`)

**Interfaces:**
- Consumes: `global.Radio` (Task 3); the item `kind: 'radio'` (Task 1).
- Produces: `G.radio` set only by `walkUse` at your own ship's radio; `drawRadio(ctx, w, h)`.

- [ ] **Step 1: Write the failing test.**

```js
G.newGame('kawartha'); G.tutorial = null; G.title = null; G.menu = null;
function standUp() { G.walk = null; G.panel = 0; G.viewMode = 'cockpit'; key('o'); frame(); return !!G.walk; }
function atRadio() {
  var it = G.walk.plan.items.filter(function (i) { return i.kind === 'radio'; })[0];
  G.walk.x = it.x; G.walk.z = it.counter[3] + 0.4; G.walk.yaw = Math.PI; G.walk.pitch = 0;
  frame(); return it;
}
function has(re) { return texts.some(function (t) { return re.test(t); }); }

['F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12'].forEach(function (f) { key(f); frame(); });
check('no F-key opens the radio', !G.radio);
G.panel = 0;
check('you can stand up', standUp());
var it = atRadio();
check('standing at it, the thing in front of you is the FTL radio', G.walk.near === it && it.label === 'FTL radio');
key('e'); texts.length = 0; var e0 = errors.length; frame();
check('E opens its window, drawn cleanly', !!G.radio && has(/FTL RADIO/) && has(/No mail/) && errors.length === e0);
var x0 = G.walk.x, z0 = G.walk.z, pn = G.panel;
key('F4'); key('w'); frame(); frame();
check('while it is up the keyboard is the radio\'s: no panel changes and you do not walk off', !!G.radio && G.panel === pn && G.walk.x === x0 && G.walk.z === z0);
key('Tab'); texts.length = 0; frame();
check('Tab shows the call list', G.radio.tab === 'calls' && has(/No call signs on file/));
/* Review focus 5. */
check('a save made now holds no trace of the window', JSON.stringify(global.Save.snapshot(G)).indexOf('"radio"') < 0);
key('Escape'); frame();
check('Esc shuts it and leaves you standing there', !G.radio && !!G.walk);
/* Review focus 3. */
key('e'); frame(); G.walk = null; frame();
check('and it shuts by itself when you are no longer on the deck', !G.radio);
```

Review focus 4, in the same file: get aboard another ship the way `test/boarding.test.js` does, stand at her radio, press E, and check `!G.radio` and `has(/Her radio/)`.

- [ ] **Step 2: Run it and watch it fail.** `node test/radioroom.test.js`. Expected: `E opens its window` FAILS (nothing handles the item), and the checks after it.

- [ ] **Step 3: Implement in `src/main.js`.**

  - `walkUse`, the branch for a ship that is not yours, beside `Her life support`: `if (it.kind === 'radio') { say('Her radio  —  her master\'s set, not yours', 4); return; }`
  - `walkUse`, your own ship, beside `openLsConsole()`: `if (it.kind === 'radio') { openRadio(); return; }`
  - `openRadio()`: `var r = global.Radio.open(G); if (!r.ok) { say(r.why, 3); return; } G.keys = {}; HOOKS.sound('click');`
  - keydown, on the line after the life-support console's: `if (G.radio && !G.hyper) { e.preventDefault(); global.Radio.key(G, e.key); return; }`
  - `drawRadio(ctx, w, h)`: first line, the same guard `drawLsConsole` has, `if (!G.walk || !G.walk.ship || G.aboard) { global.Radio.close(G); return; }`. Then a centred panel in the life-support console's style: the title, the two tab names with the open one lit, the open tab's rows (or its `empty` line), the selected row marked, a row that is not ready dimmed with its `why` under it, `note` above the footer, `keys` as the footer. It draws only what `Radio.view(G)` returns.
  - Call `drawRadio` at both places `drawLsConsole` is called; add `&& !G.radio` beside both `!G.lsConsole` mouse-look guards.

- [ ] **Step 4: Run it and watch it pass**, then `npm run lint`, `node tools/run-tests.js ships`. Expected: green.

- [ ] **Step 5: Commit.** `git add src/main.js test/radioroom.test.js tools/run-tests.js && git commit -m "Walk up to the radio and press E: its own window, and no F-key"`

---

### Task 5: Look at it on every hull, then write it down

**Files:**
- Create: `tools/probe-radio.js` (the body of an async function with `shot(name)` and `wait(ms)`, as `tools/probe-lifesupport.js` is, so it runs under `tools/electron-probe.cjs` on the Crawler and under a Playwright page here)
- Modify: `CHANGELOG.md`, `FLIGHT-CARD.md`, `PLAN.md` (Status section)

- [ ] **Step 1: Write the probe.** For each of the 23 ids in `Combat.HULLS`: put the hull under you the way `probe-lifesupport.js` does when a hull is not sold nearby (`G.ship.hullId = id; G.ship.bornId = 'probe-radio|' + id`), stand up with `o`, and take four pictures by setting `G.walk.x`, `.z`, `.yaw`, `.pitch`: from the passage (or the lobby) looking at the door; in the doorway looking in; at the console; and with the window open. Names `radio-<id>-1-door` to `-4-window`.

- [ ] **Step 2: Run it here.** Serve the worktree (`python3 -m http.server 8732`), open `http://127.0.0.1:8732/` in the pre-installed Chromium with `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`, hard reload, evaluate the probe body with `shot` mapped to `page.screenshot` at `deviceScaleFactor: 2`, into `out/radio/`. Expected: 92 pictures and no page errors.

- [ ] **Step 3: Look at all 92.** For each hull, written down in the PR: the door is in a wall and has a frame; the room has four walls, a floor and a deckhead with no gap to space; the console faces you; nothing of another room shows through; on the Capital and the Carrier no window looks at the room's wall; on Sump and Heavy Tug the hold still looks like a hold at 2.7 m. Anything wrong goes back to Task 2, with a test first wherever a test can see it.

- [ ] **Step 4: The words.**
  - `CHANGELOG.md`, under `## Unreleased` (make the section if this branch does not have one; PR #9 adds the same heading, so expect to keep both entries when the two meet): **Added (2026-12-19, the FTL radio's room)** in the file's own voice, saying what it is, that it is walked to, that Sump and Heavy Tug are 2.2 m longer inside for it, and that nothing can be called yet. **Saves:** unaffected; nothing new is saved.
  - `FLIGHT-CARD.md`, beside the life-support line: **E** at the FTL radio, in its own room on every ship.
  - `PLAN.md` Status: the radio's room and window built; calls, mail and the rival not yet.

- [ ] **Step 5: Every group, one at a time.** `node tools/run-tests.js core`, then `render`, `view`, `berths`, `ships`, `transfer`, `combat`, `economy`, `ground`, `story`; `npm run lint`. Expected: all green. Report any red file by name, whoever caused it.

- [ ] **Step 6: Commit, push, open the draft PR**, with the contact sheet of pictures and the per-hull notes in its body. Then ask Astra to run the suite on the Crawler and to walk to the radio herself.

---

## Not in this plan

- Anything that can be called, any letter, the lamp and the chime, the line on F4, the rival, the saved mail list, a parked ship recording its star. Those are slices 2 to 4 of the spec, and the lamp has nothing to light until one of them lands.
- A life-support room on the four reactor-block hulls. They still have none; the radio room goes aft of the block and does not decide that.
