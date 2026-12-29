# The FTL link buoy, and radio that routes along the chain: design

Date: 2026-12-29. Status: **design, not yet approved. The four things
under "What was decided" are the owner's decisions of 2026-12-29. Everything
else is this design's call, listed under "For the owner to check" for her to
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
3. Reach is by routing along the whole chain: a signal must hop from star to
   star along lit links, and a buoy at the far end alone is not enough. Her
   reason: a war should be able to cut systems off.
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

Two readings this design made of her words, both hers to overrule: "worth
developing" is read as "claimed by a power" (owner item 3), and the
system-wide channel as the F4 system frequencies and the distress call (owner
item 8).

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
- **The radio's "<Star> relay" row** (`src/radio.js:1339-1359` `relayRows`),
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

*Found 2026-12-29 by a check.* 12 ly is one large network, not the whole map.
With every buoy lit, 11 / 26 / 16 claimed stars can never be raised from the
start. On kawartha all 11 are Syndicate holds; six of them need five com-sats
in a row to join, the rest one. On the other seeds they include four stars of
a lawful power and a pirate capital. Worst single cuts from the kawartha
start: Goraq 66 stars and Noven 65 (the two ends of that one link), then Zuis
9. The worst on ontario is 11 stars, on manifest 17.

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
years). Noven's first lapse, day 354 to 403, would be the first time a third
of the kawartha map went quiet: 131 days before the first war.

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

The RTG columns are what lapses would cut if a lapse broke the chain; in this
design it does not (section 2). At 12 ly the war column is 5 / 3 / 4 spells
in thirteen years, median 18 / 38 / 9 days, longest 37 / 42 / 29. Buoys
destroyed per war: median 7 / 12 / 11, most 13 / 18 / 16. *Found 2026-12-29 by a check:* in those thirteen years
on kawartha the rule puts no span on Goraq or on Noven. No war is fought
within 16 ly of either.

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
2. Every radio contact she opens, and every word her own ships send her, is
   carried by the chain, or refused or held with a reason that names the star
   where it fails.
3. Delay comes from hops, at about today's size.
4. A war takes buoys off the net by rule, the same in every replay of a seed,
   and the player can take one off herself and answer for it.
5. A cut-off ship keeps working. Nothing is lost by a cut; her letters are
   late.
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
- Money. Her purse, wages, every ship's sales, the houses' runs and her
  stations' takings move from any star at once, as today (section 5).
- What others open to her: the rival's ring, the Syndicate's demand, a
  call-sign letter, calendar letters (`Radio.update`, `src/radio.js:2700-2766`).
  They arrive anywhere, as today. Each carries a clock of its own (a price
  that rises, a call that rings out) which a held letter would change without
  saying so.

## What would make this a failure

- The radio feels broken rather than cut: a refusal that does not say where
  and why, or a cut nobody announced and nobody can cure.
- Ordinary lapses, not wars, are what cut her off most. (The numbers say they
  would be, three to five times over, at any link length. So in this design a
  lapse does not break the radio's chain: section 2, owner item 4.)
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

**C. Routing along the whole chain.** A contact needs an unbroken chain of nodes from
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
{ id: <hostId> + 'lb', name: 'Link buoy',
  kind: 'station', type: 'station', typeName: 'FTL link buoy', buoy: true,
  docking: false, market: null, faction: <the star's faction id>,
  radius: 0.03, mass: 0, color, children: [], depth, mu, parentBody: <host>,
  orbit: { parent: <hostId>, a, e: 0, inc, lan, argp: 0, m0, period } }
```

`radius` is in km (a 60 m mast and dish); a guess, settled when it is drawn in
stage 1. `children`, `type`, `depth` and `color` are there because existing
code reads them off every station with no guard (`cycleFocus`,
`src/main.js:4952`).

The name is fixed. `generateSystem` is not handed the galaxy's star, and
`sys.name` lacks the galaxy's Greek-letter prefix in 45 / 55 / 60 claimed
systems, so a name built there would be wrong in those. Every "<Star> link
buoy" below is composed where it is shown, from `G.galaxy`.

`name`, `type`, `mass`, `radius`, the host and the orbit are all in the pin's
line for the body. Stage 1 records the pin once, after the buoy has been drawn
and looked at.

**Generation recipe.**

- **Where in the pipeline.** A new function, `attachLinkBuoy(sys, base, opts)`,
  called in `generateSystem` after the resort pads and `attachFab` and
  immediately before `buildLanes`. It runs when
  `opts.faction && !opts.empty && !opts.noBuoy`: a magnetar is forced empty
  but keeps `faction` on its options (`src/generate.js:1177`), and a bare
  `generateSystem(seed)` gets no buoy, which leaves the tests that call it
  that way as they are.
- **Substream.** `base.fork('linkbuoy')`. Three draws, in this order: `m0`
  (an angle), `inc` (0 to 5 degrees), `lan` (an angle). `argp` is 0. Nothing
  else is drawn, so adding a draw later means a new label, not a fourth draw.
- **Host.** From generator data only, so it does not depend on Combat being
  loaded: the **planet** that carries the system's main port, never a moon.
  The main port is picked by the fuel contract's own rule
  (`src/missions.js:1111-1112`), written without Combat: a port with a
  market, not classified, not a fleet port (`!p.fleet` and
  `market.role !== 'carrier'`, which is all `Combat.fleetPort` reads); the
  first such highport, else the first such port. With no such port: the
  innermost planet. There is no fallback to the primary star: a body whose
  parent is the root would move the jump ring
  (`src/slipspace.js:952-972`).

  *Found 2026-12-29 by a check.* The first draft asked for civilian livery,
  which no port in a Syndicate hold wears: 54 / 47 / 51 buoys fell back to
  the innermost planet, most of them worlds with no port, and the fuel
  contract named a port on another world in about a quarter of systems.
  Under the rule above the fallback is taken 0 / 0 / 0 times, and buoy and
  contract port share a planet in every system but one (Belolm on ontario,
  where today's contract names a classified naval berth; stage 1 adds the
  not-classified test at `missions.js:1112`, a fix to the contract).
- **Orbit.** Circular. `a = 14` host radii; where that is more than 0.4 of
  the host's Hill radius, `a = max(3 radii, 0.4 Hill)`. `period` and `mu` are
  set as `attachPort` sets them.

  *Found 2026-12-29 by a check.* The first draft clamped with no floor and
  hosted on moons, which put 4 / 8 / 12 buoys below 3 radii and the lowest
  under the ground. With a planet for host: lowest 7.96 / 5.87 / 6.43 radii,
  none outside the Hill sphere, none across a moon's orbit. 5 / 13 / 14 sit
  inside the relay ring's 6 to 10 radii, so the buoy is at or above the
  ring's floor, not clear of it, and among the ports (which go out to 22
  radii). The black sites' own clamp, the precedent, is at
  `src/generate.js:6302-6305`.
- **Id.** `<hostId>lb`, after the house form `<world>fab`, `<world>rs`. It does
  not match `/^b\d+$/`, so the platform sort cannot take it for a first port.
- **Lists joined.** `host.children`, `sys.bodies` (pushed last), `sys.byId`,
  and a new `sys.buoy` (the body itself). **Not `sys.ports`.** `attachPort`
  cannot be used as it is, because it pushes to `sys.ports`
  (`src/generate.js:6358`); the buoy sets the same fields and clears the
  same caches by hand.
- **What it is therefore invisible to, by construction:** `buildLanes`,
  `buildWorkers`, `Milsats.platformsFor`, `addPortRoutes`, `worldsWithPorts`
  and so `relaysFor`, the radio's port counts and price reads, `isIsland`,
  `Wars.summaries`.
- **What the universe pin must show.** In every sampled claimed system exactly
  one added line, `b:<host>lb`. No `p:` line added. Nothing moved, nothing
  removed, on both seeds. `test/wars-pin.json` byte for byte the same. The pin
  is then recorded again with the buoys in it. *Found 2026-12-29 by a check,*
  on a prototype outside the repo: all 512 systems of three seeds compared
  whole, with and without the buoy, differ in nothing (ports, traffic, lanes,
  workers, patrols, relays, platforms); the print gains 30 `b:` lines and
  moves none; the wars pin does not move on ten seeds. The pin does not cover
  traffic, lanes, workers, relays or platforms, so stage 1's test compares
  the whole object, not the print.

**Filters needed.** Stage 1's plan starts from the whole grep of `src/` for
`kind === 'station'`, `kind !== 'station'` and `isStation(` (about sixty
lines; the cockpit seats in `main.js:2465-2482`, `shipdeck.js` and
`customdeck.js` share the word and are not it) and reads each. The ones that
would change play, so that "nothing in play differs" holds for stage 1:

- Start and home: `src/main.js:753` (`startHost`) and `:923`
  (`G.homeStation`) take the first orbital station; both skip `buoy`. Latent
  today, not live: the buoy is pushed last, and on three seeds the arrival
  host never has the buoy as its only orbital station.
- Witness: `src/combat.js:6634` takes any station within 150,000 km as a
  witness to a crime; it skips `buoy`. A buoy witnesses nothing but its own
  destruction (section 6). Unfiltered, a prototype made the buoy a new
  witness in 16 of 106 systems.
- Docking: the guards at `src/sim.js:1042, 2952, 5719, 6211` and
  `src/main.js:2246, 9367` already honour `docking: false`. The dock-candidate
  walks at `main.js:4205, 4209, 5266, 5837` and the "T docks from here" hint
  at `main.js:6987, 7503` skip `buoy`.
- Focus camera: `main.js:4952-4956` frames a world at three times its
  farthest child, and the buoy is the farthest child of more than a hundred
  host worlds a seed; that loop skips `buoy`.
- Wing: `src/wing.js:161, 176` give a station a port's offing, and
  `:497-505` stows a wing ship off the nearest surface; all three skip
  `buoy`.
- Speed hold and approach (`main.js:7101, 10201-10279`): kept; a buoy is
  held against like a station, standing off by its radius.
- Read in stage 1, each with its line in the plan: `main.js:15168, 26198`
  (the nav page's flag, from the owner reader of section 6),
  `src/screens.js:1056, 2532` (a station's channel options: a buoy has its
  row and no desk), `src/icons.js:51` (`portKind`: its own glyph),
  `src/survey.js:156`, `src/devlaunch.js:519`.
- Kept on purpose: the nav list (`main.js:8411`), the bodies page
  (`screens.js:621`), the scope blip (`main.js:24213`) with its own glyph.
- COMMS list (`src/screens.js:1208-1229`): its own row, below.
- Draw (`main.js:27552`): a buoy branch before the station branch.
- The fuel contract (`missions.js:1107-1124`) keeps its port; its text
  changes (below).
- `Comsats.nodeStar` is unchanged in meaning: the buoy *is* the uplink.

**What you see.** A mast with a dish, four radiator panels and one lamp, built
from the primitives the relay sats and platforms use, so it draws in the
software path with no GPU. The lamp is the state: steady green when lit, out
when dark, and a tumbling wreck with no lamp when destroyed. Stage 1 ends with
a look at it in Electron with the GPU disabled.

COMMS row, range by distance like any station:

- `Mirven link buoy` / `FTL link buoy  ·  LIT` (from stage 2, when links
  are 12 ly: `LIT - 15 links`)
- `FTL link buoy  ·  DARK - on reserve, no desk; tender due day 565`
- `FTL link buoy  ·  DESTROYED - a replacement is due day 1,203`

Its colour and flag come from the owner reader of section 6, not from the
generated `faction`.

It can be targeted and flown to. It cannot be docked with: asking gives
`"No berth on a link buoy."`.

The fuel contract's text becomes
`'<N> t RTG fuel for the <Star> link buoy, to <port> - the price chain is BROKEN here'`
and `'... - it fails in <N> days'`.

### 2. Nodes and links

*Design's call, and the most consequential one in the document.*

- **A node** is a star with a public buoy that has not been destroyed
  (section 6), or a live com-sat of the player's.
- **A dark buoy still carries.** When its RTG lapses a buoy runs on a
  reserve cell: calls, letters and orders pass through it. Its own desk is
  shut and the standing price feed stops at it, both exactly as today, so
  `nodeStar` keeps today's meaning for the feed and the route asks a second
  question, `carries`. Fuel therefore never breaks the radio's chain. Only a
  war, the player, or there being no buoy does.

  *Changed 2026-12-29 after a check.* The first draft let a lapse break the
  chain, and flagged that lapses would then outweigh the war rule three to
  five times. Played through on the owner's own seed it was worse than that:
  the first and the largest cut would have been fuel (Noven, day 354, 65
  stars), her home buoy would have been out for 66 days from day 499, and
  stage 2 would have shipped both before any war existed. That is this
  design's own second measure of failure. Owner item 4.
- **A link** joins two nodes within **12 ly**. `RELAY_LY` goes from 8 to 12.

  This overrides the owner's number of 2026-11-19. The measurement leaves no
  smaller figure that works: at 8 ly the start can raise 58 of 220 claimed
  stars and no two powers are joined; at 10 ly a major capital on one seed is
  off the net; at 12 ly each seed has one large network (90 / 78 / 86% of
  pairs) that still has chokepoints (3 on kawartha, and 3 buoys part two
  capitals). It is not the whole map: 11 / 26 / 16 claimed stars stay off it
  for good unless she bridges them (owner item 7).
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
The relay desk of her own star follows the desk rule like any other: shut
while its buoy is dark, as today.

**The in-system leg is not tested.** Being in a system with a node is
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
(85,000 cr, `SAT_PRICE`), within 12 ly of a node.

*Found 2026-12-29 by a check:* that includes calling a ship to her.
Come-to-me across the stars has no door but the radio
(`src/fleetdesk.js:43-50`), and it has a rule written for exactly this case,
a ship called to a star with no port (`test/fleetmail.test.js:160-171`). From
an unclaimed star she can call no ship of hers unless she has put a com-sat
there first, and an empty system has no police channel, so no mayday tender
either. Owner item 2.

In slipspace: sending is unchanged, `'no carrier in slipspace'`. While she
is in slipspace she is at no star, so nothing from another star is delivered
to her: it is held (section 5) and released when she emerges, if there is a
route then. Today such letters post in the middle of a jump
(`src/radio.js:2599`). A fleet ship in slipspace is, as today, at her origin
star until she arrives.

**The route.**

```
Comsats.route(G, gal, fromStar, toStar, t)
  -> { ok: true, hops, path: [star, ...] }
   | { ok: false, why, at: star, state: 'none'|'gone'|'gap'|'nostar' }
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
| a power's office | none | route to its capital |
| the Syndicate | none | route to the nearest of its holds that has one |
| a letter to a registration | none | route to the star the hull is at |
| her letters to you (`noteFleet`) | at once | route from her star, else held |
| answers on the wire (the outbox) | when due | route from the sender's star when due, else held |
| the standing price feed | chain, 3 hops | unchanged, 12 ly links |
| relay price answers | live | the chain's age: `hops * HOP_H` |
| a far ship's price and board answers | live, free | the same age |
| what others open to her | at once | not routed ("Not in this design") |

The Syndicate has no capital: its record holds `holdIds` only
(`src/galaxy.js:682-696`) and its row reads "no fixed address". A captain or
a registered hull can be in the book with no star (`src/radio.js:1779, 2501`);
there is then nothing to route to, and the refusal says so (section 5). A far
ship's board is aged because otherwise a parked ship is a better price
terminal than the relay she lies beside, at no fee and past the feed's
three-hop rule.

**Delay.**

- Your own ship, there and back, seconds:
  `max(NEAR_S, (LINK_S + 2 * HOP_LAG_S * hops) / speed)` with `NEAR_S = 2`,
  `LINK_S = 7` as now and a new `HOP_LAG_S = 1.75`. Same star: `NEAR_S`.
  Measured: the typical route goes from 29.3 s to 31.5 s; the worst is 56 s.
  `LY_S` is retired, and with it the comment at `src/radio.js:204-206` tying
  it to a branch that is not in this repository.
- Mail to a desk: `2 * hops * HOP_S / speed + DESK_S`, as now, with `hops`
  the route's real count, at least 1, in place of `ceil(ly / 8)`. A letter in
  her own system stays 14 h; seven hops is 26 h on the built-in set.
- A fitted set divides both, as now (1, 2.5, 8).
- The fee for raising a far relay stays a function of distance
  (`relayFee`): it is a price, not a physics.

### 5. Out of reach

*Design's call.* A contact that has no route is refused before anything is
sent or charged. The reason is found by walking the chain as it would be with
every buoy standing (`chainPath` already does this) and naming the first node
on it that does not carry. Exact words, as the call list's `why` and as the
set's answer:

At her own end:

- `no link buoy at <Here>, and no com-sat of yours over it`
- `<Here>'s buoy is gone till day <N> — the fighting for <Contested>`
- `<Here>'s buoy is gone till day <N> — you destroyed it`
- `your com-sat at <Here> is out of fuel`

At the far end (the same two "gone" lines with `<There>`, and):

- `no link buoy at <There> — nobody lives there`
- `no link buoy at <There>, where she lies` (a ship, a captain or a hull)
- `your com-sat at <There> is out of fuel`
- `no star on file for <Name> — meet her again and it will be`

In between:

- `cut at <X> till day <N> — buoy lost, the war for <Contested>`
- `cut at <X> till day <N> — you destroyed its buoy`
- `cut at <X> — your com-sat there is out of fuel`
- `no chain reaches <There> — nearest buoy <X>, <d> ly short`
- `no chain reaches a Syndicate hold — nearest buoy <X>, <d> ly short`

A relay desk whose buoy is dark (the one refusal a lapse still gives, today's
with the day added):

- `the desk at <There> is shut — its buoy is dark; tender due day <N>`

A ship's row in the call list reads `out of reach — ` and the reason. That
line is one line of 11 px type, clipped and never wrapped (`src/main.js:3344`):
100 characters in a 760 px window. So the day comes first, because it is what
she can act on, and every line above is 95 characters or fewer behind the
prefix with the longest star names on the three seeds (15 characters).
*Found 2026-12-29 by a check:* the first draft's two longest ran to 119
characters with ordinary names and lost their day off the end. The Fleet
pages say the same after her status. `ly()` no longer answers 0 for a missing
star: a ship whose star is unknown keeps today's refusal (`UNPLACED`).

**An unreachable ship keeps working.** Her order stands; a trading ship goes
on trading, a working ship working. Nothing about her simulation asks the net.

**Her letters are held and delivered late, dated when written.** `noteFleet`
asks for a route from her star to the player's. With none, or with the player
in slipspace, the letter goes to `G.ftl.held` with the day it was written. An
answer on the wire goes the same way when it falls due with no route back.
The radio's own tick (at most once a real second) looks at the held letters
only when `netStamp`, the player's star or a fleet ship's star has changed,
and delivers those that now have a route, oldest first, after the usual lag.
A delivered letter carries one extra first line:

`Written day <W>. Held <N> days at <Star> — the chain was down.`

Being in her system delivers them at once (that is carrying the mail by
hand). The held list keeps 200; past that the oldest are folded into one
letter per sender, `<N> earlier reports from "<Ship>" were not kept.`, which
counts as one of the 200, so a ten-year cut cannot grow a save without bound.

**Orders are not queued.** An order to a ship out of reach is refused, not
held: an order that lands weeks late, in a situation she did not see, is worse
than a refusal she can read. An order already on the wire when a link fails
lands as it would have: it was sent. Her answer to it is a letter like any
other, held if it has no way back.

**Money does not wait for the chain.** *Design's call, changed 2026-12-29
after a check.* The first draft held a trading ship's takings aboard while she
was out of reach. Read against the code it could not stand as one rule:

- the record it lived on is deleted when an order ends by itself (`endFor`,
  `src/fleettrade.js:814-836`, reached from nine places with no order of
  hers), and `endFor` sends the whole stake home across the cut;
- a ship trading at a profit writes no letter (`fleettrade.js:826, 829, 1163,
  1266` are the only four), so nothing would carry the money back;
- her crew's wages are drawn from the purse wherever she lies
  (`src/fleet.js:425-431`), so she could lose her crew while sitting on the
  cash that would have paid them;
- a working ship's sales, the houses' runs and her stations pay in at once
  from any star (`fleet.js:366-370, 1416`);
- it amended goal 4 of the Trade design approved on 2026-12-28 (the result
  is the same wherever she is), which `test/fleettrade.test.js:367-372` pins.

So here a cut costs her words: she cannot order, call or be written to. Her
purse, her journal and the fleet pages stay live, which is goal 5 of that
design (she can always see what a ship is doing). A held letter can therefore
arrive after its news is already on her Fleet tab; it says when it was
written.

If the owner wants a cut to cost money as well, it is a rule for all money
from afar and a stage of its own: a sum held on the ship record, not on the
order; wages drawn from it first; paid on the tick that releases held
letters; every fleet sale through the same door; the pages showing a cut-off
ship as last heard, with the day; goal 4 amended. Owner item 6.

### 6. War, and the player, take buoys down

**What a buoy can be.** `Comsats.nodeState(G, star, t)` answers:

- `'up'` — lit.
- `'down'` — dark: the RTG lapse, exactly today's hashed cycle
  (`darkSpan(G, starId, 'uplink', t)`), posted 30 days ahead, ended by a
  tonne of fuel (`fixLapse`, `G.rtgFixed`). Unchanged. It shuts the desk and
  stops the price feed; it does not stop the radio (section 2).
- `'gone'` — destroyed, by the war rule or by the player. This replaces
  `G.relaysGone`, which nothing ever wrote and no save kept; the name is
  retired. A buoy is gone at `t` when a war span covers `t` and
  `G.buoys[star].back` is not later than that span's start, or when
  `G.buoys[star].dead` is set, its replacement day has not come and no later
  `back` is written. Two wars can hold one buoy at once (two such overlaps
  on kawartha in thirteen years); a core delivered inside a span ends that
  span only.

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
under their own `'|buoy|'` label, so no existing draw is touched. War ids are
stable across a reload (`src/wars.js:446`), so nothing but `G.buoys` needs
saving. A bribe or a deed of hers can change which wars happen from that day
on, which is the existing rule for wars, and so which buoys fall. 16 ly and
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

*Found 2026-12-29 by a check.* On kawartha the rule never touches the place
where a cut matters most. Goraq and Noven, either of which parts a third of
the map from the start, get no span in thirteen years: no war is fought
within 16 ly of them, and the raids are picked by a hash, not by what a break
would cut. The siege always follows the war, so if the owner rules on where
wars are fought (what a star holds drawing the fighting), that rule belongs
in `wars.js` and the sieges follow it with no change here; only the raids
would need a second look. Owner item 5.

Capitals are raided like any other buoy (Thalis five times in thirteen years
on kawartha). A power's office cannot be raised for those weeks and the
refusal names its capital. That is the rule working, not a fault.

**Whose buoy it is.** One reader, `Buoys.ownerOf(gal, G, star, t)`, for the
flag, the COMMS colour, the crime and the core contract: `star.factionId`,
unless a won war has moved the star, and then the empire that took it.
`Wars.ownerAt` alone will not do. It answers with the parent empire, never a
minor power, the Syndicate or a pirate band (`src/wars.js:476-482`), and so
disagrees with `star.factionId` on 74 claimed stars a seed before any war.
For the war rule only, "belligerent" means empire membership (`empireOf`),
which is what was measured. The generated `faction` on the body is never
rewritten and nothing shown reads it. Whether a star *has* a buoy stays on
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
  kill with that power, and it is always witnessed, lit or dark: the buoy's
  last act is to report who was there. HUD:
  `<Star> link buoy destroyed. <Power> will know who was here.`
- **In an outlaw hold** there are no platforms and no police
  (`src/milsats.js:15`), and 53 of 221 kawartha buoys stand in one. There
  the first hit raises nothing, and the kill is a grudge with the Syndicate
  at its sabotage weight (`src/hunters.js:240`), the form that house already
  uses. What a pirate band does about it is settled in stage 4's plan.
- **Who gains: nobody, yet.** Only her own traffic is routed, so until NPC
  traffic rides the chain a buoy she destroys inconveniences her and nobody
  else. The design keeps the hull because a thing that can be flown to and
  not shot reads as scenery; it does not claim a reason to do it.
- State: `G.buoys[starId] = { hull, dead: t }`, written only for buoys she
  has damaged or destroyed, like `G.milsats`.
- **It comes back.** The owner replaces it `30 + 30 * hash01(...)` days
  after its death (a guess; stage 4), sooner if somebody carries a core.
- A buoy she has damaged but not destroyed mends to full hull in 10 days.

**What the player sees.**

- The RELAY page's chain strip already shows a node `up`, `down` or `gone`
  (`main.js:25492-25539`); it now tells the truth, and draws the whole
  route to the star she has selected with the break marked.
- The galaxy map: a claimed star whose buoy is gone wears a small broken
  ring, on stars she holds the sheet for, as the war cross does
  (`screens.js:12895` on).
- A letter when a ship of hers goes out of reach, written by the radio, not
  by her (she cannot): `"<Ship>" is out of reach: <the route's reason>. She
  will carry on with her orders.` One per ship per cut, and only when a
  node's state changed while the player's own end was on the net. Never
  because the player moved (each jump to an unclaimed star would write one
  per ship, to a set that reaches nobody), and never on load: an old save
  fills `G.ftl.cutTold` silently on its first tick.
- When her own end is the break, one line on arrival instead:
  `<Star> link buoy is gone. Nothing you send leaves this system.`
  `No link buoy at <Star>. Your set reaches this system only.`
  and, for a dark one, `<Star> link buoy is dark: no desk, no price feed.
  Calls still pass.`

**What she can do.**

- **Fuel it**, when it is dark: the existing contract, taken at a port in
  that system with a tonne of RTG fuel aboard (`missions.js:1108-1123`; it
  is not offered anywhere else). That reopens the desk and the price feed.
- **Bridge it** with a com-sat of her own at the star, or at any star that
  rejoins the chain within 12 ly on both sides. Her sat is not a public
  buoy: a war does not target it by rule (nobody is at war with her), and
  it carries only her traffic.
- **Carry the mail**: go there. In the system, held letters are handed over
  and orders given in person.
- **Carry a replacement.** A new contract in the form of the fuel one
  (`missions.js` `relayOffers`), posted at the owner's nearest lit port
  while one of its buoys is gone: `'A link buoy core, 8 t, for <Star>, to
  <port> - the chain is BROKEN there'`. Delivery relights it that day and
  writes `G.buoys[starId].back = t`. It is not offered to her for a buoy
  she destroyed (`G.buoys[starId].dead` is her mark), so she cannot be paid
  to mend what she broke. Pay and tonnage are guesses for stage 4.
- **Escort a repair.** The owner's tender is a hull on a route that ends at
  the buoy (a route may end at any body in `sys.byId`,
  `generate.js:1780-1789`, and such hulls ride in `sys.patrols`). At a
  front it can be attacked on the way; escorting it in is a contract of the
  existing escort kind. This is the last piece of stage 4 and can be left
  out of it without harm.

**The RTG cycle, reconciled.** It stays as it is, on the buoy, and no date an
existing career has lived with moves. What changes is only that the radio
does not ask it (section 2). The start's own buoy still goes dark on day 499
for 66 days in every galaxy, because the cycle is keyed by star id and the
start is always `s0`: that costs her the home desk and the price feed, as
today, and not the radio.

### 7. The system channel and the mayday

*Design's call.*

**In the system.** A distress call is heard by her own ships there. A fleet
ship with a pilot answers on the HUD, in her pilot's voice, after `NEAR_S`:

- free (berthed with no order, in orbit, or on her wing):
  `<Pilot>, "<Ship>": "We hear you. Coming."` and she is given the same
  come-to-me order the radio gives, with its own refusals;
- trading or working: `"<Ship>": "We hear you. Say the word and we drop
  this."` and she does not move until ordered (no pilot's name: the HUD line
  is one line of bold 14 px type, never wrapped, `src/main.js:22875-22881`,
  and with long names the first draft's was wider than a 760 px window);
- no pilot: silence.

**Out of the system.** The call goes through the in-system relays to the
buoy and along the chain. Each of her ships that has a route gets it as a
letter after her own lag, and answers with one:
`Mayday received, day <N>: "<the call as read>". We are at <port>, <Star>,
<H> hops off. Standing by for orders.` No ship crosses between stars without
an order, and a far ship answers once a day at most however often the call
is sent.

With no node here the HUD says, once per call:

- `The link buoy here is gone. Your call goes no further than this system.`
- `No link buoy here. Only ships in this system hear you.`

The F4 list gains one row at range 0, with the other frequencies,
`System channel`, whose second line is one of:

- `<Star> link buoy  ·  LIT - reaches <N> stars, <M> of your ships`
- `<Star> link buoy  ·  DARK, on reserve - reaches <N> stars, <M> of your ships`
- `<Star> link buoy  ·  DESTROYED - this system only`
- `your com-sat  ·  LIVE - reaches <N> stars, <M> of your ships`
- `no link buoy  ·  this system only`

It is the mayday's address and the place the reach is stated; it opens the
same draft the mayday key does.

### 8. The Trade order by radio

As approved on 2026-12-28 (that design's section 7) and confirmed on
2026-12-29. This design adds only what routing changes and what the reader
needs.

- **A trade intent**, `order.trade`, with phrases ("trade", "go and trade",
  "trade on", "work the markets") and a place in `PRIORITY` after
  `order.recall`. It is weighty: `{ say: 'an ORDER to trade on your account',
  ask: 'as an order to trade' }`. `order.recall`'s words already cover
  standing her down. It is read ahead of the place-slot fallback: today a
  port named in the line captures the whole read as a question about that
  port.
- **It does not wait for a follow order.** The 2026-12-28 design says its
  stage 2 is built after Follow me's radio follow order. There is no
  `order.follow` in `src` or `test`, and the stage that design names is a
  different one; the trade intent takes its place in the tables first. Goal
  3 of that design ("at any star") now reads: at any star the chain reaches.
- **A number slot.** The reader's tokens break on commas today. The slot
  reads one whole number written as `20000`, `20,000`, `20 000` or `20k`,
  and nothing with a decimal point. A space joins digits only before a group
  of exactly three, so `20 000` is one figure and `20000 5000` is two. No figure: `trade on what stake?` and
  nothing is sent. Two figures: `trade on what stake? I read 20,000 and
  5,000.`
- **Read back** before sending: `an order: trade on a stake of 20,000 cr`.
- **The stake is settled when it lands**, not when it is sent, in three
  steps, and nothing leaves the purse unless all three pass.
  1. The figure named is lowered to what she can use, and only to that: the
     cap the desk already works out for her (her best run's cost from where
     she lies, rounded up to the next of 10,000 / 20,000 / 50,000 / 100,000 /
     200,000, `src/fleettrade.js:467-484`), exported for the radio. A figure
     above 200,000 therefore lands as 200,000, the most the desk offers.
     Her letter says so when it differs: `Trading on 10,000 cr of the 20,000
     you named: that is the most a run from here can use.` It is never
     lowered to fit the purse.
  2. `FleetTrade.canTrade` is asked with that figure, and its refusals are
     her letter's words: `the least stake is 5,000 cr`, `she has no market
     survey array fitted`, `you have 3,100 cr, and the stake is 20,000 cr`,
     and the rest.
  3. `FleetTrade.preview` is asked, as the desk asks it at the press
     (`src/fleetdesk.js:130-136, 173-174`): where nothing pays she refuses
     with `nothing in this system pays from <port> on that stake` and takes
     nothing.

  *Found 2026-12-29 by a check.* The first draft snapped to
  `FleetTrade.stakeSteps`, which is also bounded by the purse and always
  offers the least stake. A short purse would have lowered the stake under a
  false reason where it should refuse, and a ship with nothing to trade
  would have taken 5,000 cr and waited at her clamp paying berth.
- **Group rows** in the call list: `All your ships`, and `Your ships at
  <Star>` wherever two or more are at one star. Trade, stand down and a
  request for a report can go to a group. Come-to-me and make-for-a-port are
  refused before sending: `that order needs one ship: a place named in one
  system means nothing in another`. A live call to a group:
  `a group gets a letter, not a call`.
- **Reach is per ship.** The group's read-back counts only those with a
  route and names the rest:
  `an order to 3 ships: trade, up to 20,000 cr each, 60,000 cr at most`
  `not sent to "Wren" — cut at Noven till day 1,203 — buoy lost, the war for Perostai`
  A ship with nobody aboard is named the same way. "Up to", because each
  stake is settled where it lands.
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
| `G.ftl.held` | `[{ letter, from: starId, ship?, written: t }]`, at most 200 | `[]` | `[]` |
| `G.ftl.cutTold` | `{ [shipId]: stamp }`, the cut already written about; an entry goes when its ship leaves the fleet | `{}` | `{}` |
| order `.stake`, `.group` | inside `G.ftl.orders`, saved whole already | absent | order refused on landing |

`G.buoys` joins the saved keys beside `milsats` (`src/save.js:728-730, 848,
1398`). `G.relaysGone` is not saved and is not read any more. War spans, the
route and the net stamp are never saved.

**An existing save.** Nothing is rewritten. On load: a ship at a star with no
node, or with no chain to the player, is out of reach and her row says
why; orders already on the wire land; no cut letters are written for what was
already so. A player who saved at an unclaimed star loads with a radio
that reaches only that system, and the first line the set shows says so.

### 10. Cost

- **Per frame:** one more body on rails in a claimed system (one
  `bodyPosition`), one small mesh when it is in view. Nothing else.
- **Per radio tick** (at most once a real second, `tickRadio`): `netStamp`,
  which is one hashed lapse test per claimed star (about 220), an interval
  test per war span (a few hundred), and a walk of `G.buoys`. Recomputed
  when the game clock has crossed an hour, and at once after the writes that
  change a node: a com-sat launched or refuelled, a buoy fuelled, a write to
  `G.buoys`. Held letters are looked at only when the stamp, her star or a
  fleet ship's star changes.
- **Per route:** one breadth-first walk from her star over at most 512 nodes
  with about 15 links each, cached on the stamp and her star; every row of
  the call list then reads its hop count from that one walk. The call list's
  own cache (`CACHE_S = 5` game seconds) stands, and its key
  (`src/radio.js:1482`: time bucket, ring, purse) gains the stamp and her
  star, or a row says "will answer" for five seconds after a link fails. Expected well under a millisecond; to be
  measured in stage 2 on the slowest seed, with the figure written here.
- **War spans:** one pass over the wars (27 at most measured) and the claimed
  stars near each, cached on the war history's own career key
  (`src/wars.js:209-221`; a bribe or a deed changes the key).
- **The cold war history.** The first `Wars.summaries` in a galaxy generates
  every star (`src/warstory.js:41`). Today the galaxy map pays that. Stage 4
  must not let the first radio call pay it: it is warmed where the map warms
  it or behind the load. *Found 2026-12-29 by a check:* a cold history to
  year 13 took 2.5 to 3.4 s over two runs on a cloud machine, so `warSpans` is never
  called cold from a draw path or a radio call. No war begins before year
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
   Nothing in play differs except that the uplink can be seen. The pin is
   recorded last. The look in Electron with the GPU off is the owner's or a
   later session's to take: an agent session may not run a browser, so the
   stage ends with that request, not with a claim.
2. **Routing: reach and delay.** `RELAY_LY` 12, `route`, `carries`,
   `netStamp`, every contact routed, refusals, `HOP_LAG_S`, the com-sat
   callable, held letters, the reach probe in `tools/`. No buoy is ever gone
   yet, so what changes is reach from unclaimed stars and to the stars off
   the main chain, and the delays. The stage also amends what it supersedes:
   the comment at `src/radio.js:2309-2311`, a dated note at the amendment in
   the 2026-12-19 radio design, and goal 3 of the Trade design.
3. **The Trade order by radio and group rows.** Section 8. It does not wait
   for a follow order.
4. **War and destruction.** `nodeState` with `'gone'`, `Buoys.warSpans`,
   `G.buoys`, the hull and the crime, replacement, the map mark, the core
   contract; the tender and its escort last.
5. **The system channel and distress.** Section 7.

Stage 2 is the one that changes how the game plays for everybody, on the day
it lands, with no war needed. It should not ship without the owner having
seen owner items 1 to 4, 6 and 7.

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
   star; a dark buoy carries and its desk refuses; the Syndicate by its
   nearest hold; a contact with no star on file; lag and mail delay by hops,
   divided by the set, one hop at least; a letter written while cut, or
   while she is in slipspace, is held, then delivered dated when written; an
   answer on the wire likewise; 201 held letters fold; a jump to an
   unclaimed star and a load each write no cut letter; a far ship's board is
   aged; every refusal fits 100 characters behind its prefix; an old save
   loads with every new field at its default.
3. Trade by radio: the number slot's four spellings and its refusals; the
   read-back; a port named in the line does not capture it; the stake
   lowered to use and never to the purse; a short purse and a port where
   nothing pays each refuse and take nothing; each `canTrade` refusal
   reaches her letter; the purse is untouched until landing; a group's
   read-back counts only ships in reach; the two orders a group refuses.
4. War: `warSpans` is the same for the same seed, clock and deeds, and
   different deeds change it only through the wars; the contested star is
   gone inside its dates; a route through it is refused naming it; the
   player's kill writes `G.buoys`, is a crime, and is undone by a core or by
   time; a core inside a war span ends that span and not an overlapping
   one; no core contract is offered to her for her own kill; one owner
   reader answers for a Syndicate star and for a conquered one; a damaged
   buoy mends; nothing here is saved but `G.buoys`.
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
  `the desk at <Star> is shut — its buoy is dark; tender due day <N>`.
- `test/radiomarket.test.js:87, 159` open the far relay and read prices
  live. The star must be routable, and the price's age is the chain's.
- `test/comsats.test.js:106-117` (an hour a hop to a far star): hop counts
  change with 12 ly links; assert against the walk, not a literal.
- `test/comsats.test.js:174-193` (a dark uplink breaks the chain, a com-sat
  bridges it): keeps its meaning; neighbours are those within 12 ly.
- `test/comsats.test.js:194-196` sets `G.relaysGone` (stage 4). Instead:
  `G.buoys` with `dead`, and a war span, each give `'gone'`.
- `test/comsats.test.js:243-258` (hubs and `SAT_HOPS`): the rule stands;
  counts change.
- `tools/probe-relays.js:55-63` writes `G.relaysGone` (stage 4): moves to
  `G.buoys`. `tools/probe-comsats.js` walks the chain and is read in stage 2.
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

*Found 2026-12-29 by a check:* tests the grep does not find, by stage.

- **The shared fixture.** `test/radiokit.js` `makeG` starts every radio test
  on day 400 at Mirven with Orysh and Noolm for neighbours, and their buoys
  lapse on days 405 and 438 (Mirven's on 499). Because a dark buoy still
  carries, those fixtures keep their routes when the clock runs on. Any
  later change that lets a lapse cut the radio meets this fixture first.
- Stage 1: `test/tutorial.test.js:57-60` gains an assertion that the start's
  home station is never the buoy; `test/twilight.test.js:100` counts a
  world's orbital station children and must not count the buoy;
  `test/textoverlap.test.js` draws F4 COMMS and so the buoy row (and, in
  stages 2 and 5, the out-of-reach words at 760 px and the System channel
  row).
- Stage 2, each read for a ship, captain or relay at a second star:
  `test/fleettradewords.test.js:42-260`, `test/fleetmail.test.js:160-171`
  (come-to-me to a bare star, which now needs a com-sat there) and `:240`,
  `test/radiocalls.test.js:375-576`, `test/radiomail.test.js:164-261`,
  `test/radiomarket.test.js:170-172`, `test/readerrules.test.js:228-300`,
  `test/wing.test.js:313`, `test/wingtab.test.js:369-372`.
  `test/fleettrade.test.js:367-372` (the same month wherever she is) must
  pass unchanged: money is not routed.
- Stage 3: `test/radio.test.js`, `test/radioread.test.js` (the intent
  tables, `PRIORITY`, the phrase file, `tokens`).
- Stage 4: `test/doctrine.test.js`, `test/seams.test.js` load `milsats`;
  read for what a new `Buoys` module and a new saved key owe them.
- Stage 5: `test/messages.test.js`, `test/rescue.test.js` (the distress
  call's responders).

## For the owner to check

Every question that is hers, most consequential first. Each is answered here
by the design so the work is not blocked, and each answer is the design's,
not hers, until she rules.

1. **Links are 12 ly, not her 8 ly of 2026-11-19.** If wrong: at 8 ly the start
   reaches 58 of 220 claimed stars and no war can cut anything; at 10 ly the
   net is more fragile but one capital is off it and the war rule cuts her
   home off on a fifth of days on her own seed.
2. **At an unclaimed star with no com-sat of hers, the radio reaches nobody
   outside the system, and that includes calling a ship to her.** If wrong:
   exploring some 290 of 512 stars means silence from the fleet and no
   rescue by her own ships, where today it means nothing. The two ways out:
   let a come-to-me order alone go from a star with no buoy to a ship within
   one link, or let a fitted set be a link end, which lets ships talk past
   a cut.
3. **"Worth developing" is read as "claimed by a power", and the station type
   as a generated buoy nobody builds.** Her own part is the com-sat she
   already has; the "Comms relay" station crate is left alone. If wrong: she
   meant the systems the player chooses to build up, and the buoy should be
   something she founds, a station type in the builder's list. Sections 2 to
   8 stand either way; section 1 would gain a player-built form.
4. **Fuel never breaks the radio's chain.** A dark buoy shuts its desk and
   stops the price feed, as today, and still passes calls. If wrong (a lapse
   should cut too): fuel cuts her off three to five times as often as war,
   the first and largest cut on her own seed is fuel on day 354, her home
   buoy is out for 66 days from day 499 in every career, and the routing
   stage ships cuts before any war exists.
5. **Which buoys a war takes: the contested star's, and by a coin toss half of
   the belligerents' within 16 ly.** If wrong: on her own seed no war in
   thirteen years touches the one link whose loss would part a third of the
   map, and a war is felt at the front only. Two other rules were measured:
   closing the border takes half the map for the whole of every war on
   two-empire seeds; picking raids by what a break would cut is not
   measured. This design does not change where wars are fought. If what a
   star holds is to decide that, it is a rule for `wars.js` (it moves the
   wars pin), and the sieges here follow it unchanged.
6. **Money and the fleet pages do not wait for the chain.** A cut costs her
   orders, calls and letters; her purse, journal and Fleet tab stay live, as
   the Trade design approved on 2026-12-28 has them. If wrong: a cut costs
   her no money and her purse tells her what the radio cannot. The other
   way is a stage of its own (section 5) and amends that design's goal 4.
7. **Some claimed stars are off the net for good.** 11 / 26 / 16 on the three
   seeds, Syndicate holds on hers, cannot be raised from the start at 12 ly
   with everything lit; today each answers a relay call. If wrong: she
   bridges them with com-sats (five in a row for the worst six on kawartha)
   or the link must be longer than 12 ly for them.
8. **The system-wide channel is read as the F4 system frequencies and the
   distress call** (section 7). If wrong: she meant the radio's `<Star>
   relay` row, which answers from the generated system and carries what is
   said to it nowhere; under this design that is still so.
9. **Orders to a ship out of reach are refused, not queued.** If wrong: she
   must try again when the chain is back, instead of the order waiting for it.
10. **A fitted set still only buys time, never reach.** If wrong: the 18,500 and
    64,000 cr sets are worth less than she intends once reach is what matters.
11. **Where in a system you are does not matter for reach.** If wrong: a ship
    behind a world with no relay in sight talks as freely as one in the open;
    testing it would refuse pads 2 to 3% of the time with nothing to do but
    wait.
12. **The standing price feed moves to 12 ly links with its 3-hop rule kept.**
    If wrong: one com-sat at the start reads 69 to 93 stars instead of 24 to
    43, and the feed is worth more than she priced it at.
13. **Destroying a buoy weighs as a navy-class kill, is always witnessed, and
    gains her nothing yet.** If wrong: too light and cutting a power's net is
    free; too heavy and nobody ever does it. Until NPC traffic is routed it
    hurts only her; the alternative is to leave the hull out of stage 4.
14. **Her com-sat is never a target of the war rule.** If wrong: 85,000 cr buys
    a bridge no war can touch, and the answer to every cut is the same.
15. **A destroyed buoy comes back by itself, in 30 to 60 days out of war.** If
    wrong: too fast and her sabotage is a shrug; too slow and one bad
    afternoon silences a region for a season.
16. **What others open to her still arrives anywhere**: the rival's ring, the
    Syndicate's demand, call-sign and calendar letters. If wrong: at a
    cut-off star she still hears from them; routing them means deciding what
    each one's own clock does while the letter is held.
17. **The Trade order by radio ships before war does, and does not wait for a
    follow order.** If wrong: the approved feature waits on the larger one.
18. **The stake named by radio is lowered to what a run can use when the order
    lands, and never to fit the purse.** If wrong: she stakes less than was
    said and the difference is only in her letter.
19. **Her free ships in the system come to a mayday without being told; busy
    ones and far ones only answer.** If wrong: a ship leaves a berth on her
    own, or a ship that could have saved her waits to be asked.
20. **A far ship's price answers are as old as the chain makes them.** If
    wrong: a parked ship is a free, live price terminal past the feed's
    three-hop rule.
21. **Letters held past 200 are folded into a count.** If wrong: a very long
    cut loses the detail of old reports, never money or orders.
22. **A buoy's host is the planet of the system's main port, 14 radii up.** If
    wrong: moving it later moves a body the pin has recorded.
23. **Hull 300, mends in 10 days, core 8 t.** Guesses, each measured in stage 4.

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
- Her answer to a trade order by radio (the desk's words serve: "Trading on
  N cr. First run: <run>."); the threshold for "All your ships" (two); a
  group's report composed at arrival, not at sending; a ship neither trading
  nor working left out of a group stand-down before it is sent.
- `<d>` in "ly short": the gap from `<X>` to the far star, less 12.
- The fee for raising her own com-sat (a relay's at that distance).
- A live call that is open when a link fails carries on; the next contact
  is refused.

## Reviewed

Written from eight fact reports and their checks (where a check corrected a
report, the check was followed), the repo at `b8037d5`, and the measurements
described under "The numbers".

Checked on 2026-12-29 three ways: read as its builder would, built as a
prototype of the generator outside the repo, and played through on the
owner's seed. Each finding was read against the code again and either mended
in place, marked where a number or a claim changed, passed to the owner
above, or set aside. Nothing found blocks the design. Not checked by anyone:
how the buoy looks, the Fleet tab's layout with the out-of-reach words, the
mission board's width for the two longer contract lines, and whether a fuel
scoop always frees a ship at an empty star.
