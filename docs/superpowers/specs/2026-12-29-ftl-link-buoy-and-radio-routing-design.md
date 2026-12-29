# The FTL link buoy, and radio that routes along the chain: design

Date: 2026-12-29. Status: **design, not yet approved. Two things in it are
the owner's decisions of 2026-12-29 and are marked as such. Everything else
is this design's call, listed under "For the owner to check" for her to
overrule.**

Branch `ftl-link-buoy`, on top of stage 1 of the fleet Trade order.

## What was decided, and by whom

Decided by the owner on 2026-12-29, in plain words:

1. Stage 2 of the fleet Trade order goes ahead: the order can be given by FTL
   radio, to one ship or to several
   (`docs/superpowers/specs/2026-12-28-fleet-trade-order-design.md`, section 7).
2. Every star system that is worth developing is to have its own FTL relay, a
   communications satellite or link buoy, designed as a kind of station. Her
   observation with it: the system-wide channel can be raised today, but what
   is said on it is carried no further.
3. Reach is by **full chain routing**: a signal hops from star to star along
   lit links. Her reason: a war should be able to cut systems off.
4. The game is mostly built for Electron. 3D must still work without a GPU.

**Decision 3 supersedes the ruling of 2026-12-24** (recorded at
`docs/superpowers/specs/2026-12-19-ftl-radio-design.md`, the amendment near its
end, and in the comment at `src/radio.js:2310`), which was that the basic radio
reaches everywhere and a better set only buys time. From 2026-12-29 the half
about reach no longer holds: reach is the chain's. The half about time is kept
by this design (section 3): a fitted set still only divides the delay.

Background she gave, which this design uses but which is not an instruction:
some systems become the focus of conflict because of what is there (fissiles,
AI cores, an economy that supports taking more).

## Why (my reading)

The radio is the one tool that lets a fleet owner be in two places. While it
reaches everywhere at once, distance and war cost her nothing: a ship behind a
front answers as quickly as one next door. Making the signal travel a real
chain of real objects gives the map a second geography, the one the wars are
fought across, and gives her three new things to do about it: fuel a buoy,
bridge a gap with a com-sat of her own, or go there herself. It also gives the
empty word "uplink" a thing you can fly to and shoot.

## What exists today

Three things are called a relay, and only one is an object.

- **In-system relay sats.** Six round each world that has a port, records in
  `sys._relays`, drawn from `'relays|' + starId` (`src/comsats.js:55-66`
  `worldsWithPorts`, `relaysFor`). They decide whether a port is an island and
  whether your position is `connectedTo` the system.
- **The uplink.** One per claimed star, a pure rule with no body: a star is a
  node when you have a live com-sat there or `star.factionId && !uplinkDark`
  (`Comsats.nodeStar`). Its RTG runs out on a hashed cycle keyed
  `'uplink'` (`cycleOf`, `lapse`, `darkSpan`); a fuel contract is posted 30
  days ahead (`RTG_POST`) and delivered to the first civilian highport, else
  the first civilian port (`src/missions.js:1107-1124`).
- **The radio's "<Star> relay" row** (`src/radio.js:1343-1363` `relayRows`),
  refused by `relayRefusal` (`src/radio.js:1324-1331`), which tests
  `star.factionId` before `nodeStar`, so your own com-sat at an unclaimed star
  cannot be called.

The chain: `RELAY_LY = 8` (the owner's number, 2026-11-19), `HOP_H = 1` hour a
hop, `SAT_HOPS = 3` (the owner's, 2026-11-20), `neighbours` cached on
`gal._relayNbr`, `hopsFrom`, `reachFrom`, `chainPath`, `nodeState`
(`'up' | 'down' | 'gone'`, the last read from `G.relaysGone`, which nothing in
play ever writes and the save does not keep). **The chain is used for one
thing only: the age of prices on the standing feed.** No radio contact asks it
anything except the one dark-uplink line above.

What the radio does instead:

- Your own ships: `shipLag = max(2, (7 + 2 * 0.25 * ly) / speed)` seconds
  (`src/radio.js:2323-2327`), straight-line distance, any star. `mailOrder`
  (`:2413`) queues an order with no reach test; `landOrder` (`:2444`) carries
  it out. `noteFleet` (`:2594`) writes her letters at once.
- Mail to a registration: `mailDelay = 2 * hops * 3600 / speed + 12 h`, with
  `hops = max(1, ceil(ly / 8))` (`:2303-2308`): a count from distance, not from
  the chain.
- Sets: built-in speed 1; Fleet FTL set 2.5 (M hulls, 18,500 cr); Command FTL
  array 8 (L hulls, 64,000 cr) (`setOf`, `:2314`).
- Relay price answers read live prices past the chain
  (`src/radio.js:1562-1578`). The relay's war answer is always that no
  fighting is reported: nothing feeds it.
- `ly()` returns 0 for a missing star (`:314`), so a ship whose star is
  unknown is treated as next door.

Distress: `Messages.sendDistress` (`src/messages.js:936-1000`) is heard by
captains in the system. Your own ships cannot answer: `Cap.hasCaptain` is false
for fleet records. Nothing leaves the system.

War: `src/wars.js` steps a history monthly from the seed and the player's own
recorded deeds. A war is `{ id, att, def, star, t0, t1, won }` between two
empires (minors and outlaws fold into a parent through `empireOf`), lasts 2 to
6 months, and the winner takes the star (`ownerAt`). Comsats and the radio read
`star.factionId` and never ask `ownerAt`. `src/warstory.js` holds relay-speed
news (`relayLines`, a hop map from `Comsats.reachFrom`) that nothing calls
yet. Defence platforms (`src/milsats.js`) are the precedent for a thing with a
hull that is not a ship: hull 400, hit through `Combat.api.platformOnRay`,
state in `G.milsats`, first hit an assault on the owner, a kill a navy-class
kill, and their own `BORDER_LY = 8`.

A market-less, non-dockable station already exists: the crew habitat at
`src/outposts.js:865-872` (`kind: 'station'`, `docking: false`,
`market: null`, in `sys.byId` only).

## The numbers

Measured before anything was chosen, on seeds kawartha, ontario and manifest,
by node probes that load the game's own modules. They are not in the repo; the
session kept them with a file of results, `measured.md`, sections (a) to (h).
Stage 2 should bring the reach probe into `tools/` so the figures can be run
again. Where three figures are given they are kawartha / ontario / manifest.

**The stars.** 512 in each galaxy; 221 / 216 / 222 claimed. Nearest neighbour:
median 5.26 ly, largest 8.80.

**8 ly cannot carry a routed radio.** With every public uplink lit, the claimed
stars fall into 68 / 65 / 56 separate chains at 8 ly; the largest holds 59 /
60 / 67 stars; 9 / 9 / 12% of pairs of claimed stars can reach each other.
From the kawartha start (Mirven) 58 of 220 other claimed stars answer. No two
major powers' capitals are joined, so there is no link between powers for a
war to cut. It is the spacing of stars, not the borders: with all 512 stars
made nodes there are still 119 chains at 8 ly.

| link | chains | largest | pairs that reach | from the start |
|---|---|---|---|---|
| 8 ly  | 68 / 65 / 56 | 59 / 60 / 67    | 9 / 9 / 12%   | 58 / 59 / 66 |
| 10 ly | 19 / 11 / 11 | 134 / 168 / 185 | 41 / 61 / 70% | 133 / 167 / 184 |
| 12 ly | 5 / 4 / 6    | 210 / 190 / 206 | 90 / 78 / 86% | 209 / 189 / 205 |

At 10 ly on kawartha one major power's capital (Syame, Mirysh Charter) sits on
a separate chain of 45. At 12 ly it is joined, by a single link (Goraq to
Noven). Hops from the start at 12 ly: median 7, worst 14.

**Chokepoints** (kawartha; buoys whose loss cuts 5 or more stars from the
rest): 9 at 8 ly, 17 at 10, 3 at 12. Least buoys to part two capitals (Cyex
from Thalis): 0 / 1 / 3 at 8 / 10 / 12 ly.

**Sets as link ends.** Letting the caller's own set reach r ly to the first
buoy adds nothing until r is 24 ly at link 8. Letting both ends do it, at link
12, puts 247 / 287 / 322 / 382 of 512 stars in reach of the kawartha start for
r of 8 / 12 / 16 / 24 ly, against 209 with buoys only.

**Unclaimed stars near the net.** Of 291 / 296 / 290 unclaimed stars, 105 /
91 / 76 lie within 12 ly of a claimed one.

**Ordinary RTG lapses, ten years.** A dark spell lasts 12 to 75 days, median
about 42; about 5 uplinks are dark on a typical day (most 15); 2.3% of all
uplink-days. Three are dark at the first moment of a kawartha game (Mirost,
Cyula, Zuolma). The cycle is keyed by star id alone, so the dates are the same
in every galaxy; the start, always `s0`, is dark once, from day 499 to day
565. Days on which the start cannot raise 5 or more lit stars that it could
raise with everything lit, from lapses alone: 12.1 / 2.4 / 11.9% at 8 ly,
12.2 / 23.7 / 17.5% at 10 ly (ten years); at 12 ly 7.6 / 9.9 / 5.7% (thirteen
years).

**Wars, thirteen years, no player deeds.** 27 / 18 / 18 wars over 14 / 9 / 6
stars; the first at year 1.33 / 1.50 / 1.58; a war on 58 / 28 / 40% of days.
The same stars are fought over again and again (on kawartha Perostai 9 times,
Aelis 4). Kawartha has three empires; the other two seeds have two, so every
war there is between the same pair.

What a war cuts under three whole-war rules, as stars the start loses (median
/ 90th percentile / most), at 12 ly:

| rule | kawartha | ontario | manifest |
|---|---|---|---|
| contested star's buoy out | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| and the border between the two closed | 8 / 10 / 11 | 99 / 103 / 104 | 120 / 120 / 121 |
| and every belligerent buoy within 16 ly out | 12 / 58 / 62 | 1 / 157 / 159 | 0 / 4 / 4 |

The rule section 6 proposes (the contested buoy destroyed, front buoys raided
by chance), day by day, as days on which the start is cut from 5 or more
stars:

| link | war alone | RTG alone | both |
|---|---|---|---|
| 10 ly | 20.7 / 3.7 / 2.0% | 15.7 / 21.6 / 18.7% | 36.6 / 26.0 / 20.8% |
| 12 ly | 2.2 / 2.1 / 1.2%  | 7.6 / 9.9 / 5.7%    | 10.9 / 11.7 / 7.5% |

At 12 ly that is 5 / 3 / 4 spells in thirteen years, median 18 / 38 / 9 days,
longest 37 / 42 / 29. Buoys destroyed per war: median 7 / 12 / 11, most 13 /
18 / 16.

**In-system line of sight** (the game's own `connectedTo` and `linked`, 12
claimed systems, 20 dates): no live relay in sight when docked at an orbital
port 0.05% of the time; on a surface pad 3.25 / 2.34 / 2.31%; at a random
point in flight never in 1,440 samples; in low orbit round a world with no
port 2.74 / 2.27 / 1.18%.

**Delay.** A per-hop time that keeps today's median lag to your own ships is
about 1 s each way at 8 ly, 1.4 s at 10, 1.75 s at 12. At 12 ly the typical
route from the kawartha start is 7 hops: 29.3 s today, 31.5 s by hops; the
worst, 14 hops, 56 s.

## Goals

1. One FTL link buoy in every claimed star: seen, flown to, targeted, with a
   hull.
2. Every radio contact is carried by the chain or refused with a reason that
   names the star where it fails.
3. Delay comes from hops, at about today's size.
4. A war takes buoys off the net by rule, the same in every replay of a seed,
   and the player can take one off herself and answer for it.
5. A cut-off ship keeps working. Nothing is lost by a cut; things are late.
6. The Trade order by radio, to one ship and to several, as approved.
7. The system channel and a mayday go somewhere: to her own ships.

## Not in this design

- Contracts to destroy a buoy for a power, or blockade play around one.
- Listening in on, jamming or forging traffic.
- NPC traffic slowed by cuts (prices, convoys, the trading houses). Only the
  player's own contacts and her standing price feed are routed.
- Wars that move because of buoys. Buoys follow the wars, never the reverse.
- Relay-speed war news (`warstory.js` `relayLines`). It can be wired to the
  same route later; this design only makes sure the hop map it wants exists.
- The "Comms relay" station crate (`src/construction.js:79-80`): unchanged,
  and still not a node.

## What would make this a failure

- The radio feels broken rather than cut: a refusal that does not say where
  and why, or a cut nobody announced and nobody can cure.
- Ordinary lapses, not wars, are what cut her off most. (The numbers above say
  this is the present risk at any link length. See section 6 and owner item 3.)
- A buoy moves an existing port, platform, worker or lane in any system.
- An order, a letter or a credit vanishes because a link was down.
- Reach depends on something the player cannot see on a page.
- The first call after load stalls while the war history is built.

## Constraints

From the repo's doctrines, with the exact hazards here.

- **Seed determinism; new draws in their own substreams.** `RNG.fork(label)`
  is a function of the parent's seed and the label only, not of how many
  numbers the parent has produced (`src/rng.js:76-80`), so a fork taken late
  disturbs nothing.
- **Existing systems must not move.** Late in `generateSystem`
  (`src/generate.js:1690-1800`) `buildLanes`, `buildWorkers`
  (`:5621-5637`) and `Milsats.platformsFor` (`src/milsats.js:90-110`, which
  sorts ids matching `/^b\d+$/` first) take every port **with a market**.
  `worldsWithPorts` (`src/comsats.js:55-66`) has **no** market test: a buoy in
  `sys.ports` would give its host world six relay sats where there were none,
  or change which worlds have them. `settleLatePorts` always builds a market.
  `sys.ports` is computed once at `generate.js:5796`, before late attaches.
  So the buoy must never enter `sys.ports` and must never pass through
  `settleLatePorts`.
- **The universe pin** (`tools/universe-fingerprint.js`,
  `test/universe-pin.test.js`) hashes every `sys.bodies` entry as `b:<id>` and
  every `sys.ports` entry as `p:<id>` in every 15th system and the home of two
  seeds. Added ids pass and are listed; a moved or removed id fails.
- **`test/wars-pin.json`** pins the war histories. `Wars.summaries` generates
  every star with `{ faction, allFactions, noFab: true }` and sums ore rows of
  ports with markets; a market-less buoy leaves it unchanged, and it must.
- **Far things keep moving on rails.** The buoy has a Kepler orbit like any
  body. Its state (lit, dark, gone) is a function of the clock, the seed and
  saved facts, never of whether her system is built.
- **Saves are additive; the version stays 6** (`src/save.js:104`).
- **Refusals carry reasons.** Every one is written out below.
- **Measure before choosing thresholds.** Done for link length, the war rule
  and line of sight; the rest are marked as guesses with the stage that
  measures them.
- **Offline, trust nothing.** Every saved field is shape-checked on load and
  a bad one falls back to its default.
- **Never to be run for this work:** the whole test runner in one go from an
  agent session, or a browser; single test files and node probes are how it
  was measured.

## Approaches considered

**A. Flavour only.** Draw a buoy in each claimed system; leave the radio as it
is. Cheapest, breaks no test, and gives the uplink a body. It does not do what
was asked: nothing can be cut off.

**B. A buoy at the far end only.** A contact needs a lit buoy where the other
party is, and nothing in between. A war or a lapse can silence one system, and
the rule is easy to say. But a system is only ever cut off by its own buoy:
there are no chokepoints, a front does nothing to the systems behind it, and
the com-sat has no gap to bridge.

**C. Full chain routing.** A contact needs an unbroken chain of lit nodes from
her star to the other party's. Cuts are geographic: lose the right buoy and
everything behind it goes quiet. It costs the most: a longer link than the
owner's 8 ly (the numbers leave no choice), every delay formula, a state model
for buoys, held letters, and a list of tests.

**Chosen: C, by the owner, on 2026-12-29**, because it is the only one of the
three in which a system can be cut off by something that happens elsewhere,
which is what a war does.

## The design

### 1. The buoy

*Design's call.* The existing per-star uplink rule becomes an object: one
**FTL link buoy** in every claimed star. Where the rule said "uplink", the
game now says "link buoy" and can point at it.

It is a body of `kind: 'station'` that is not a port:

```
{ id: <hostId> + 'lb', name: <Star name> + ' link buoy',
  kind: 'station', typeName: 'FTL link buoy', buoy: true,
  docking: false, market: null, faction: <the star's faction id>,
  radius: 0.03, mass: 0, parentBody: <host>,
  orbit: { parent: <hostId>, a, e: 0, inc, lan, argp, m0, period } }
```

`radius` is in km (a 60 m mast and dish); a guess, settled when it is drawn in
stage 1.

**Generation recipe.**

- **Where in the pipeline.** A new function, `attachLinkBuoy(sys, base, opts)`,
  called in `generateSystem` after the resort pads and `attachFab` and
  immediately before `buildLanes`. It runs when the star is claimed (the
  same faction option the generator already has) and `!opts.noBuoy`.
- **Substream.** `base.fork('linkbuoy')`. Three draws, in this order: `m0`
  (an angle), `inc` (0 to 5 degrees), `lan` (an angle). `argp` is 0. Nothing
  else is drawn, so adding a draw later means a new label, not a fourth draw.
- **Host.** From generator data only, so it does not depend on Combat being
  loaded: the world of the system's main civilian port, where a civilian port
  is one with a market, not classified, in civilian livery; the first such
  highport, else the first such port. If the system has no such port: the
  innermost planet. If it has no planet: the primary star. (Stage 1 counts
  how many claimed systems take each fallback; the count is not known.)
- **Orbit.** Circular, `a = 14` host radii, above the in-system relay ring at
  6 to 10 radii, clamped to 0.4 of the host's Hill radius the way
  `buildBlackSites` clamps its sites (`generate.js:6255` on). Round a star:
  0.5 of the innermost planet's `a`, or 0.3 AU when there is none. `period`
  and `mu` are set as `attachPort` sets them.
- **Id.** `<hostId>lb`, after the house form `<world>fab`, `<world>rs`. It does
  not match `/^b\d+$/`, so the platform sort cannot take it for a first port.
- **Lists joined.** `host.children`, `sys.bodies` (pushed last), `sys.byId`,
  and a new `sys.buoy` (the body itself). **Not `sys.ports`.** Caches that
  `attachPort` clears are cleared the same way.
- **What it is therefore invisible to, by construction:** `buildLanes`,
  `buildWorkers`, `Milsats.platformsFor`, `addPortRoutes`, `worldsWithPorts`
  and so `relaysFor`, the radio's port counts and price reads, `isIsland`,
  `Wars.summaries`.
- **What the universe pin must show.** In every sampled claimed system exactly
  one added line, `b:<host>lb`. No `p:` line added. Nothing moved, nothing
  removed, on both seeds. `test/wars-pin.json` byte for byte the same. The pin
  is then recorded again with the buoys in it.

**Filters needed** (every place that walks `sys.bodies` for stations; found by
grep, to be gone through one by one in stage 1's plan):

- Docking: the guards at `src/sim.js:1042, 5719, 6211` and
  `src/main.js:2246, 9367` already honour `docking: false`. The dock-candidate
  walks at `main.js:4205, 4209, 5837` and the "T docks from here" hint at
  `main.js:6987, 7503` must skip `buoy`.
- COMMS list (`src/screens.js:1208-1229`): its own row, below.
- Draw (`main.js:27552`): a buoy branch before the station branch.
- Scope blip (`main.js:24213`): keep, with its own glyph.
- The uplink fuel contract (`missions.js:1107-1124`) keeps its port; its text
  changes (below).
- `Comsats.nodeStar` is unchanged in meaning: the buoy *is* the uplink.

**What you see.** A mast with a dish, four radiator panels and one lamp, built
from the primitives the relay sats and platforms use, so it draws in the
software path with no GPU. The lamp is the state: steady green when lit, out
when dark, and a tumbling wreck with no lamp when destroyed. Stage 1 ends with
a look at it in Electron with the GPU disabled.

COMMS row, range by distance like any station:

- `Mirven link buoy` / `FTL link buoy  ·  LIT - 15 links`
- `FTL link buoy  ·  DARK - RTG fuel out, tender due day 565`
- `FTL link buoy  ·  DESTROYED - a replacement is due day 1,203`

It can be targeted and flown to. It cannot be docked with: asking gives
`"No berth on a link buoy."`.

The fuel contract's text becomes
`'<N> t RTG fuel for the <Star> link buoy, to <port> - the chain is BROKEN here'`
and `'... - it fails in <N> days'`.

### 2. Nodes and links

*Design's call, and the most consequential one in the document.*

- **A node** is a star with a lit public buoy or a live com-sat of the
  player's. Unchanged from `nodeStar`, except that "lit" now means: not dark
  for want of fuel, and not destroyed (section 6).
- **A link** joins two nodes within **12 ly**. `RELAY_LY` goes from 8 to 12.

  This overrides the owner's number of 2026-11-19. The measurement leaves no
  smaller figure that works: at 8 ly the start can raise 58 of 220 claimed
  stars and no two powers are joined; at 10 ly a major capital on one seed is
  off the net and ordinary lapses alone cut the start off on 16 to 22% of
  days; at 12 ly there is one network on each seed (90 / 78 / 86% of pairs)
  that still has chokepoints (3 on kawartha, and 3 buoys part two capitals).
  10 ly is the alternative if she wants a more fragile net: 17 chokepoints,
  and the war rule below cuts the kawartha start off on 21% of days instead
  of 2%.
- **One network, one length.** The standing price feed uses the same links.
  Its `SAT_HOPS = 3` rule stays, on the feed only. With 12 ly links one
  com-sat at the start reads 69 / 82 / 93 stars within three hops where today
  it reads 28 / 43 / 24: the feed gets more generous. Keeping the feed at 8
  ly would mean two maps of one network on the RELAY page; this design does
  not.
- **`SAT_HOPS` does not apply to calls, letters or orders.** They travel any
  number of hops.
- **`Milsats.BORDER_LY` stays 8** and stays its own constant, so no platform
  moves.
- **Her com-sat is the buoy she places.** A live com-sat makes its star a
  node whoever owns the star, and it becomes callable: `relayRefusal` tests
  `nodeStar` first, and `relayRows` lists the stars of her own sats. At an
  unclaimed star the row reads `Your com-sat, <Star>` and answers only what
  a sat can: it carries traffic, it has no desk, so price, news and war
  questions get `"Your com-sat carries traffic. There is nobody here to ask."`
  76 to 105 unclaimed stars on each seed are within one link of a claimed
  one.

### 3. Both ends on the net

*Design's call.* A contact between two stars needs a node at each end and an
unbroken chain between them. Two stars the same: always in reach, no buoy
asked (in-system traffic rides the in-system relays, as now), at today's 2 s.

**The in-system leg is not tested.** Being in a system with a lit node is
enough; where you are in it does not matter. Reasons:

- A far ship's line of sight cannot be tested without building her system,
  about 10 ms each (stage 1 of the Trade order measured 10.43 ms median).
- It would refuse a ship on a surface pad 2 to 3% of the time and one in open
  flight never, and the cure is to wait an hour: a refusal with nothing to do
  about it.
- One refusal that names one star is clearer than two kinds of "no".

The RELAY page still draws the in-system path for the look of it.

**A fitted set is not a link end.** Only nodes carry. A better set still only
divides the time, which keeps that half of the 2026-12-24 ruling. Reason: if a
set could reach a neighbouring buoy by itself, a ship at a cut-off star would
talk straight past the cut, and the owner's purpose is defeated. The cost of
this call, measured: at 12 ly, sets that reached 12 ly at both ends would put
287 stars in reach of the kawartha start instead of 209, almost all of them
unclaimed. **So with this rule, at an unclaimed star with no com-sat of hers
overhead, the radio reaches nobody outside that system.** About 290 of 512
stars are unclaimed. Today the radio works from all of them. The remedy is the com-sat
(85,000 cr, `SAT_PRICE`), within 12 ly of a lit node.

In slipspace: unchanged, `'no carrier in slipspace'`. A fleet ship in
slipspace is, as today, at her origin star until she arrives.

**The route.**

```
Comsats.route(G, gal, fromStar, toStar, t)
  -> { ok: true, hops, path: [star, ...] }
   | { ok: false, why, at: star, state: 'none'|'down'|'gone'|'gap' }
Comsats.netStamp(G, gal, t) -> a value that changes only when some node's
  state changes
```

### 4. Everything routes, and delay is by hops

*Design's call.* Every contact asks `route` first:

| contact | today | routed |
|---|---|---|
| a `<Star> relay` call | dark-uplink test only | route from here to that star |
| a call or order to your own ship | none | route to the star she is at |
| a captain's call sign | none | route to the star they are at |
| a power's office, the Syndicate | none | route to their capital |
| a letter to a registration | none | route to the star the hull is at |
| her letters to you (`noteFleet`) | at once | route from her star, else held |
| the standing price feed | chain, 3 hops | unchanged, 12 ly links |
| relay price answers | live | the chain's age: `hops * HOP_H` |

**Delay.**

- Your own ship, there and back, seconds:
  `max(NEAR_S, (LINK_S + 2 * HOP_LAG_S * hops) / speed)` with `NEAR_S = 2`,
  `LINK_S = 7` as now and a new `HOP_LAG_S = 1.75`. Same star: `NEAR_S`.
  Measured: the typical route goes from 29.3 s to 31.5 s; the worst is 56 s.
  `LY_S` is retired.
- Mail to a desk: `2 * hops * HOP_S / speed + DESK_S`, as now, with `hops`
  the route's real count in place of `ceil(ly / 8)`. Seven hops is 26 h on
  the built-in set.
- A fitted set divides both, as now (1, 2.5, 8).
- The fee for raising a far relay stays a function of distance
  (`relayFee`): it is a price, not a physics.

### 5. Out of reach

*Design's call.* A contact that has no route is refused before anything is
sent or charged. The reason is found by walking the chain as it would be with
every buoy lit (`chainPath` already does this) and naming the first node on it
that is not up. Exact words, as the call list's `why` and as the set's answer:

At her own end:

- `no link buoy at <Here> — nobody lives here, and you have no com-sat over it`
- `the link buoy at <Here> is dark — its RTG fuel is out; the tender is due day <N>`
- `the link buoy at <Here> is gone — destroyed in the fighting for <Contested>; a replacement is due day <N>`
- `the link buoy at <Here> is gone — you destroyed it on day <N>`
- `your com-sat at <Here> is dark — out of fuel`

At the far end:

- `no link buoy at <There> — nobody lives there`
- `"<Ship>" is at <There>, where there is no link buoy`
- `the link buoy at <There> is dark — its RTG fuel is out; the tender is due day <N>`
- `the link buoy at <There> is gone — destroyed in the fighting for <Contested>`

In between:

- `the chain to <There> is broken at <X> — its link buoy is dark; the tender is due day <N>`
- `the chain to <There> is broken at <X> — its link buoy was destroyed in the fighting for <Contested>`
- `the chain to <There> is broken at <X> — you destroyed its link buoy on day <N>`
- `no chain of buoys reaches <There> — the nearest on your side is <X>, <d> ly short of it`

A ship's row in the call list reads `out of reach — ` and the reason. The
Fleet pages say the same after her status. `ly()` no longer answers 0 for a
missing star: a ship whose star is unknown keeps today's refusal
(`UNPLACED`).

**An unreachable ship keeps working.** Her order stands; a trading ship goes
on trading, a working ship working. Nothing about her simulation asks the net.

**Her letters are held and delivered late, dated when written.** `noteFleet`
asks for a route from her star to the player's. With none, the letter goes to
`G.ftl.held` with the day it was written. The radio's own tick (at most once a
real second) looks at the held letters only when `netStamp` or the player's
star has changed, and delivers those that now have a route, oldest first,
after the usual lag. A delivered letter carries one extra first line:

`Written day <W>. Held <N> days at <Star> — the chain was down.`

Being in her system delivers them at once (that is carrying the mail by
hand). The held list keeps 200; past that the oldest are folded into one
letter per ship, `<N> earlier reports from "<Ship>" were not kept.`, so a
ten-year cut cannot grow a save without bound.

**Orders are not queued.** An order to a ship out of reach is refused, not
held: an order that lands weeks late, in a situation she did not see, is worse
than a refusal she can read. An order already on the wire when a link fails
lands as it would have: it was sent.

**Her earnings are held aboard.** Today a trading ship pays everything above
her stake into the purse the moment she sells (`src/fleettrade.js:1269-1272`).
With no route to the player, that sum stays with her, in a new
`merchant.held`, and is paid through the one paying line (`pay`) with her
next delivered letter or when the player is in her system. Standing her down
pays it with the rest.

- Cost of holding: a war can keep money out of her hands for weeks, which is
  the point of a cut; her books show it (`held aboard: 12,400 cr`), so it is
  late, never lost.
- Cost of not holding: credits arrive instantly from a ship that cannot send
  a word, and the player learns to read her purse as the radio. The cut would
  cost her nothing.

### 6. War, and the player, take buoys down

**What a buoy can be.** `Comsats.nodeState(G, star, t)` answers:

- `'up'` — lit.
- `'down'` — dark: the RTG lapse, exactly today's hashed cycle
  (`darkSpan(G, starId, 'uplink', t)`), posted 30 days ahead, ended by a
  tonne of fuel (`fixLapse`, `G.rtgFixed`). Unchanged.
- `'gone'` — destroyed, by the war rule or by the player. This replaces
  `G.relaysGone`, which nothing ever wrote and no save kept; the name is
  retired.

**By simulation.** *Design's call.* Derived, never stored: a function of the
galaxy seed, the clock and the war history (which already depends on the
seed and the player's recorded deeds, and on nothing else).

```
Buoys.warSpans(gal, G, t) -> [{ star, from, to, war, how: 'siege'|'raid' }]
```

For each war `w` in `Wars.history`, with owners as `Wars.ownerAt` has them on
its first day and `k = gal.seed + '|buoy|' + w.id + '|'`:

- **Siege.** The contested star's buoy is destroyed
  `hash01(k + 'siege') * 14` days after `w.t0`, and replaced
  `10 + 20 * hash01(k + 'rep')` days after `w.t1`, by whoever holds the star
  then.
- **Raids.** Each other buoy of either belligerent within **16 ly** of the
  contested star is raided when `hash01(k + 'raid|' + starId) < 0.5`, at
  `w.t0 + (0.1 + 0.7 * hash01(k + 'when|' + starId)) * (w.t1 - w.t0)`, and is
  gone for `20 + 25 * hash01(k + 'out|' + starId)` days.

The hashes are the house form the RTG cycle uses (`hash01('rtg-late|' + k)`),
under their own `'|buoy|'` label, so no existing draw is touched. 16 ly and
0.5 were measured against the alternatives (section "The numbers"): 7 / 12 /
11 buoys destroyed in a median war, and from the start's own seat a cut of 5
or more stars 5 / 3 / 4 times in thirteen years, median 18 / 38 / 9 days.
14, 10 to 30 and 20 to 45 days are guesses, measured in stage 4 against how
long a contract to replace one takes to fly.

Honest reading of that number: **at 12 ly the war rule is felt at the front,
not from home.** Every war silences the star being fought over and about half
of the buoys round it, for weeks. A ship of hers there is out of reach. But
the net behind the front has other ways round, and from the start she loses 5
or more stars for 1 to 2% of days. Two stronger rules were measured and not
chosen:

- *Closing the border*: no link passes between a buoy of one belligerent and
  one of the other while they are at war. On the three-empire seed she loses
  a median 8 stars per war. On the two-empire seeds she loses 99 and 120
  stars, half the map, for the whole of every war: 28 and 40% of all days.
- *10 ly links*: the same rule cuts the kawartha start off on 21% of days,
  at the costs given in section 2.

Because the buoy now belongs to whoever holds the star, a buoy's owner is
`Wars.ownerAt`, not `star.factionId`. Whether a star *has* a buoy stays on
`star.factionId`, which generation fixed.

**By the player.** *Design's call.*

- **Hull 300** (a platform is 400 and shoots back; a guess, measured in
  stage 4 as seconds under the starting ship's guns).
- Hit through the same hook the platforms use (`Combat.api.platformOnRay`
  chained, or a `buoyOnRay` beside it): the buoy is a `station` body that
  ships already fly through (`sim.js:6709`), so only shots touch it.
- **The first hit is an assault on its owner**, as on a platform, and raises
  the same alarm and warship response where a platform would.
- **Destroying it is a crime of its own**, at the weight of a navy-class
  kill with that power, and it is witnessed by default: the buoy reports its
  own death up the chain it was part of. HUD:
  `<Star> link buoy destroyed. <Power> will know who was here.`
- State: `G.buoys[starId] = { hull, dead: t }`, written only for buoys she
  has damaged or destroyed, like `G.milsats`.
- **It comes back.** The owner replaces it `30 + 30 * hash01(...)` days
  after its death (a guess; stage 4), sooner if the player carries the core
  herself. During a war the war's own dates win where they are later.
- A buoy she has damaged but not destroyed mends to full hull in 10 days.

**What the player sees.**

- The RELAY page's chain strip already shows a node `up`, `down` or `gone`
  (`main.js:25492-25539`); it now tells the truth, and draws the whole
  route to the star she has selected with the break marked.
- The galaxy map: a claimed star whose buoy is not lit wears a small broken
  ring, on stars she holds the sheet for, as the war cross does
  (`screens.js:12895` on).
- A letter when a ship of hers goes out of reach, written by the radio, not
  by her (she cannot): `"<Ship>" is out of reach. The chain is broken at <X>
  — <reason>. She will carry on with her orders.` One per ship per cut.
- A line on arrival in a system whose buoy is not lit:
  `<Star> link buoy is dark. Nothing you send leaves this system.`

**What she can do.**

- **Fuel it**, when it is dark: the existing contract, the existing tonne.
- **Bridge it** with a com-sat of her own at the star, or at any star that
  rejoins the chain within 12 ly on both sides. Her sat is not a public
  buoy: a war does not target it by rule (nobody is at war with her), and
  it carries only her traffic.
- **Carry the mail**: go there. In the system, held letters are handed over,
  held earnings paid, and orders given in person.
- **Carry a replacement.** A new contract in the form of the fuel one
  (`missions.js` `relayOffers`), posted at the owner's nearest lit port
  while one of its buoys is gone: `'A link buoy core, 8 t, for <Star>, to
  <port> - the chain is BROKEN there'`. Delivery relights it that day and
  writes `G.buoys[starId].back = t`. Pay and tonnage are guesses for
  stage 4.
- **Escort a repair.** The owner's tender is a hull on a route that ends at
  the buoy (a route may end at any body in `sys.byId`,
  `generate.js:1780-1789`, and such hulls ride in `sys.patrols`). At a
  front it can be attacked on the way; escorting it in is a contract of the
  existing escort kind. This is the last piece of stage 4 and can be left
  out of it without harm.

**The RTG cycle, reconciled.** It stays as it is, on the buoy. Two things
about it are flagged rather than changed, because changing dates that
existing careers have lived with is the owner's call:

- The start's own buoy goes dark on day 499 for 66 days, in every galaxy,
  because the cycle is keyed by star id and the start is always `s0`. Routed,
  that is 66 days with no radio from home unless she brings a tonne of fuel.
  It is announced 30 days ahead and is the cheapest possible lesson in the
  mechanic; it may also be the first time the radio "breaks".
- Lapses cut the start off from 5 or more stars on 6 to 10% of days at 12
  ly, three to five times as often as the proposed war rule. If the war is
  meant to be the main thing that cuts systems off, lapses should become
  rarer or shorter for buoys. Not done here.

### 7. The system channel and the mayday

*Design's call.*

**In the system.** A distress call is heard by her own ships there. A fleet
ship with a pilot answers on the HUD, in her pilot's voice, after `NEAR_S`:

- free (berthed with no order, in orbit, or on her wing):
  `<Pilot>, "<Ship>": "We hear you. Coming."` and she is given the same
  come-to-me order the radio gives, with its own refusals;
- trading or working: `<Pilot>, "<Ship>": "We hear you. Say the word and we
  drop this."` and she does not move until ordered;
- no pilot: silence.

**Out of the system.** The call goes through the in-system relays to the
buoy and along the chain. Each of her ships that has a route gets it as a
letter after her own lag, and answers with one:
`Mayday received, day <N>: "<the call as read>". We are at <port>, <Star>,
<H> hops off. Standing by for orders.` No ship crosses between stars without
an order.

With no lit node here the HUD says, once per call:

- `The link buoy here is dark. Your call goes no further than this system.`
- `No link buoy here. Only ships in this system hear you.`

The F4 list gains one row at range 0, with the other frequencies:
`System channel` / `<Star> link buoy  ·  LIT - reaches <N> stars, <M> of your
ships` or `·  DARK - this system only`. It is the mayday's address and the
place the reach is stated; it opens the same draft the mayday key does.

### 8. The Trade order by radio

As approved on 2026-12-28 (that design's section 7) and confirmed on
2026-12-29. This design adds only what routing changes and what the reader
needs.

- **A trade intent**, `order.trade`, with phrases ("trade", "go and trade",
  "trade on", "work the markets") and a place in `PRIORITY` after
  `order.recall`. It is weighty: `{ say: 'an ORDER to trade on your account',
  ask: 'as an order to trade' }`. `order.recall`'s words already cover
  standing her down.
- **A number slot.** The reader's tokens break on commas today. The slot
  reads one whole number written as `20000`, `20,000`, `20 000` or `20k`,
  and nothing with a decimal point. No figure: `trade on what stake?` and
  nothing is sent. Two figures: `trade on what stake? I read 20,000 and
  5,000.`
- **Read back** before sending: `an order: trade on a stake of 20,000 cr`.
- **The stake is snapped when it lands**, not when it is sent: to the
  highest of her own stake steps (`FleetTrade.stakeSteps`) not above the
  figure named. Her steps depend on her system's markets, which are only
  built where she is. Her letter says so when it differs: `Trading on 15,000
  cr of the 20,000 you named: that is the most a run from here can use.`
- **Refusals are `FleetTrade.canTrade`'s own words**, in her letter, when the
  order lands: `the least stake is 5,000 cr`, `she has no market survey array
  fitted`, `you have 3,100 cr, and the stake is 20,000 cr`, and the rest.
  The stake leaves the purse when the order lands.
- **Group rows** in the call list: `All your ships`, and `Your ships at
  <Star>` wherever two or more are at one star. Trade, stand down and a
  request for a report can go to a group. Come-to-me and make-for-a-port are
  refused before sending: `that order needs one ship: a place named in one
  system means nothing in another`. A live call to a group:
  `a group gets a letter, not a call`.
- **Reach is per ship.** The group's read-back counts only those with a
  route and names the rest:
  `an order to 3 ships: trade, 20,000 cr each, 60,000 cr in all`
  `not sent to "Wren" — the chain to Goraq is broken at Noven`
  With none in reach the row is not ready: `none of them can be raised`, and
  the first reason.
- **Each answers for herself**, after her own lag, in her own letter.
- The order record gains `stake` (a safe whole number) and `group` (the
  group order's id, for the letters' subject line); `landOrder` learns the
  intent.

### 9. Saved state

All additive. `VERSION` stays 6.

| field | shape | old save | bad value |
|---|---|---|---|
| `G.buoys` | `{ [starId]: { hull: number, dead?: t, back?: t } }` | `{}` | entry dropped |
| `G.ftl.held` | `[{ letter, from: starId, ship, written: t }]`, at most 200 | `[]` | `[]` |
| `G.ftl.cutTold` | `{ [shipId]: stamp }`, the cut already written about | `{}` | `{}` |
| `rec.merchant.held` | whole number, 0 or more | `0` | `0`, nothing paid |
| order `.stake`, `.group` | inside `G.ftl.orders`, saved whole already | absent | order refused on landing |

`G.buoys` joins the saved keys beside `milsats` (`src/save.js:728-730, 848,
1398`). `G.relaysGone` is not saved and is not read any more. War spans, the
route and the net stamp are never saved.

**An existing save.** Nothing is rewritten. On load: a ship at a star with no
lit node, or with no chain to the player, is out of reach and her row says
why; orders already on the wire land; `merchant.held` is 0 and her next sale
starts the rule. A player who saved at an unclaimed star loads with a radio
that reaches only that system, and the first line the set shows says so.

### 10. Cost

- **Per frame:** one more body on rails in a claimed system (one
  `bodyPosition`), one small mesh when it is in view. Nothing else.
- **Per radio tick** (at most once a real second, `tickRadio`): `netStamp`,
  which is one hashed lapse test per claimed star (about 220), an interval
  test per war span (a few hundred), and a walk of `G.buoys`. Recomputed
  only when the game clock has crossed an hour. Held letters are looked at
  only when the stamp or her star changes.
- **Per route:** one breadth-first walk from her star over at most 512 nodes
  with about 15 links each, cached on the stamp and her star; every row of
  the call list then reads its hop count from that one walk. The call list's
  own cache (`CACHE_S = 5`) stands. Expected well under a millisecond; to be
  measured in stage 2 on the slowest seed, with the figure written here.
- **War spans:** one pass over the wars (27 at most measured) and the claimed
  stars near each, cached on the history object.
- **The cold war history.** The first `Wars.summaries` in a galaxy generates
  every star (`src/warstory.js:41`). Today the galaxy map pays that. Stage 4
  must not let the first radio call pay it: it is warmed where the map warms
  it or behind the load, and the cost measured. No war begins before year
  1.3 on any measured seed, which is room, not an excuse.
- **Bounded by construction:** 200 held letters; one cut letter per ship per
  cut; no per-frame walk of the galaxy.

### 11. Stages

Each ships alone. The order differs from the one first sketched in one place:
the Trade order by radio is put **before** war. It needs only routing, it is
the thing already approved, and it is how a cut will first be felt; war then
arrives into a game where being out of reach already means something.

1. **The buoy: object and look.** Generation, filters, COMMS row, target,
   drawing, the contract's words. `nodeStar` unchanged; the radio unchanged.
   Nothing in play differs except that the uplink can be seen.
2. **Routing: reach and delay.** `RELAY_LY` 12, `route`, `netStamp`, every
   contact routed, refusals, `HOP_LAG_S`, the com-sat callable, held letters,
   held earnings, the reach probe in `tools/`. Only RTG lapses cut anything.
3. **The Trade order by radio and group rows.** Section 8.
4. **War and destruction.** `nodeState` with `'gone'`, `Buoys.warSpans`,
   `G.buoys`, the hull and the crime, replacement, the map mark, the core
   contract; the tender and its escort last.
5. **The system channel and distress.** Section 7.

Stage 2 is the one that changes how the game plays for everybody, on the day
it lands, with no war needed. It should not ship without the owner having
seen owner items 1 to 4.

### 12. Tests

**Each stage needs:**

1. Buoy: every claimed system has exactly one, with the id form, not in
   `sys.ports`, `docking: false`, no market; unclaimed systems have none;
   `opts.noBuoy` gives none; ports, relays, platforms, workers and lanes of
   ten systems identical with and without it (ids and orbits compared); it
   keeps its orbit; the pin shows only added `b:` lines; `wars-pin`
   unchanged; the COMMS row's three states.
2. Routing: same star always reaches; a route's hop count equals the walk's;
   each refusal string, with the right star named, from a hand-built galaxy
   of five stars; a com-sat bridges a gap and is callable at an unclaimed
   star; lag and mail delay by hops, divided by the set; a letter written
   while cut is held, then delivered dated when written; 201 held letters
   fold; earnings held and paid once; a bad `held` pays nothing; an old save
   loads with every new field at its default.
3. Trade by radio: the number slot's four spellings and its refusals; the
   read-back; the stake snapped at landing; each `canTrade` refusal reaches
   her letter; the purse is untouched until landing; a group's read-back
   counts only ships in reach; the two orders a group refuses.
4. War: `warSpans` is the same for the same seed, clock and deeds, and
   different deeds change it only through the wars; the contested star is
   gone inside its dates; a route through it is refused naming it; the
   player's kill writes `G.buoys`, is a crime, and is undone by a core or by
   time; a damaged buoy mends; nothing here is saved but `G.buoys`.
5. Distress: a free ship in system answers and comes; a trading one answers
   and stays; a far one writes; with no node the call stays in the system
   and says so.

**Existing tests the routing breaks, and what each should assert instead**
(found by grep for `shipLag`, `mailDelay`, `HOP_LY`, `RELAY_LY`, `nodeStar`,
`nodeState`, `relaysGone` and the dark-uplink words; each stage's plan runs
the grep again):

- `test/fleetmail.test.js:247-265` asserts `shipLag` from straight distance.
  Instead: `max(NEAR_S, (LINK_S + 2 * HOP_LAG_S * hops) / speed)` with `hops`
  from `Comsats.route`; same star `NEAR_S`; a fitted set divides it.
- `test/fleetmail.test.js:110` on (orders to a far ship): the fixture's two
  stars must be on one chain. Add the case where they are not: refused, with
  the reason, nothing queued.
- `test/radiocalls.test.js:122-137` (an order's lag) as above.
- `test/radiocalls.test.js:335-339` asserts
  `mailDelay === 2 * ceil(d / HOP_LY) * HOP_S + DESK_S`. Instead:
  `2 * hops * HOP_S + DESK_S` with the route's hops; "further is later"
  becomes "more hops is later".
- `test/radiocalls.test.js:47-94, 592-612` open a far relay row and read its
  refusals. The far star must be routable; the dark refusal's words become
  `the link buoy at <Star> is dark — ...`.
- `test/radiomarket.test.js:87, 159` open the far relay and read prices
  live. The star must be routable, and the price's age is the chain's.
- `test/comsats.test.js:106-117` (an hour a hop to a far star): hop counts
  change with 12 ly links; assert against the walk, not a literal.
- `test/comsats.test.js:174-193` (a dark uplink breaks the chain, a com-sat
  bridges it): keeps its meaning; neighbours are those within 12 ly.
- `test/comsats.test.js:194-196` sets `G.relaysGone`. Instead: `G.buoys`
  with `dead`, and a war span, each give `'gone'`.
- `test/comsats.test.js:243-258` (hubs and `SAT_HOPS`): the rule stands;
  counts change.
- `tools/probe-relays.js:55-63` writes `G.relaysGone`: moves to `G.buoys`.
- `test/universe-pin.test.js`: passes, lists the added ids, then the pin is
  recorded again.
- `test/milsats.test.js`, `test/wars.test.js`, `test/warstory.test.js`,
  `test/islands.test.js`: must pass unchanged. If one does not, the buoy has
  leaked into a list it was kept out of, and that is a bug in stage 1, not a
  test to update.
- `test/radiomail.test.js`, `test/radioread.test.js`, `test/fleetdesk.test.js`,
  `test/fleettab.test.js`: not found by the grep; to be run singly at the end
  of stage 2, since any fixture that puts the player at an unclaimed star
  will now be refused.

## For the owner to check

Every call this design made, most consequential first. Each is the design's,
not hers, until she rules.

1. **Links are 12 ly, not her 8 ly of 2026-11-19.** If wrong: at 8 ly the start
   reaches 58 of 220 claimed stars and no war can cut anything; at 10 ly the
   net is more fragile but one capital is off it and lapses cut her off 16 to
   22% of days.
2. **At an unclaimed star with no com-sat of hers, the radio reaches nobody
   outside the system.** If wrong: exploring some 290 of 512 stars means silence
   from the fleet, where today it means nothing; the fix would be to let a
   fitted set be a link end, which lets ships talk past a cut.
3. **Ordinary RTG lapses stay as they are.** If wrong: fuel, not war, is what
   cuts her off most (6 to 10% of days against 1 to 2%), and the start's own
   buoy dies on day 499 for 66 days in every career.
4. **The war rule: the contested star's buoy destroyed, half the buoys within
   16 ly raided.** If wrong: too weak, and a war is felt only at the front;
   the stronger rule measured (closing the border) takes half the map for
   the whole of every war on two-empire seeds.
5. **Earnings of a ship out of reach are held aboard until word gets through.**
   If wrong: a cut delays money she was counting on; the other way, a cut
   costs her nothing.
6. **Orders to a ship out of reach are refused, not queued.** If wrong: she
   must try again when the chain is back, instead of the order waiting for it.
7. **A fitted set still only buys time, never reach.** If wrong: the 18,500 and
   64,000 cr sets are worth less than she intends once reach is what matters.
8. **Where in a system you are does not matter for reach.** If wrong: a ship
   behind a world with no relay in sight talks as freely as one in the open;
   testing it would refuse pads 2 to 3% of the time with nothing to do but
   wait.
9. **The standing price feed moves to 12 ly links with its 3-hop rule kept.**
   If wrong: one com-sat at the start reads 69 to 93 stars instead of 24 to
   43, and the feed is worth more than she priced it at.
10. **Destroying a buoy weighs as a navy-class kill and is always witnessed.**
    If wrong: too light and cutting a power's net is free; too heavy and
    nobody ever does the thing the feature exists for.
11. **Her com-sat is never a target of the war rule.** If wrong: 85,000 cr buys
    a bridge no war can touch, and the answer to every cut is the same.
12. **A destroyed buoy comes back by itself, in 30 to 60 days out of war.** If
    wrong: too fast and her sabotage is a shrug; too slow and one bad
    afternoon silences a region for a season.
13. **The Trade order by radio ships before war does.** If wrong: the approved
    feature waits on the larger one.
14. **The stake named by radio is snapped down to her own steps when the order
    lands.** If wrong: she stakes less than was said and the difference is
    only in her letter.
15. **Her free ships in the system come to a mayday without being told; busy
    ones and far ones only answer.** If wrong: a ship leaves a berth on her
    own, or a ship that could have saved her waits to be asked.
16. **Letters held past 200 are folded into a count.** If wrong: a very long
    cut loses the detail of old reports, never money or orders.
17. **A buoy's host is the main civilian port's world, 14 radii up.** If wrong:
    it sits somewhere odd in a few systems; moving it later moves a body the
    pin has recorded.
18. **Hull 300, mends in 10 days, core 8 t.** Guesses, each measured in stage 4.

## Left to the builder

- The exact option that tells `generateSystem` a star is claimed, and the
  count of claimed systems that take each host fallback.
- Whether the buoy's shots hook is the platforms' own or a second one beside
  it.
- The buoy's mesh, within "mast, dish, four panels, one lamp", and its scope
  glyph.
- Where the war history is warmed so the first call never pays for it.
- Whether `netStamp` is a string or a counter.
- The phrases for `order.trade` in `test/radio-phrases.json`, and its
  examples for the model reader.
- Pay for the core contract, by the method the fuel contract's pay was set.

## Reviewed

Not yet. Written from eight fact reports and their checks (where a check
corrected a report, the check was followed), the repo at `b8037d5`, and the
measurements described under "The numbers".
