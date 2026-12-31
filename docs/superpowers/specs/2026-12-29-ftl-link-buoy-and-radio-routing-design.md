# The FTL link buoy, and radio that routes along the chain: design

Date: 2026-12-29. Status: **approved by the owner on 2026-12-29, as it
stands.** The five things under "What was decided" are her decisions of that
day. Every other call is this design's, listed under "For the owner to
check"; her approval lets them stand and none of them is thereby hers, so
each stays open for her to overrule. Amended before approval for the fifth
decision, her ruling on where wars are fought (section 5a), and mended after
two checks of the amended rule ("Reviewed").

Branch `ftl-link-buoy`, on top of stage 1 of the fleet Trade order.

## What was decided, and by whom

Decided by the owner on 2026-12-29, in plain words:

1. Stage 2 of the fleet Trade order goes ahead: the order can be given by FTL
   radio, to one ship or to several
   (`docs/superpowers/specs/2026-12-28-fleet-trade-order-design.md`, section 7).
2. Every star system that merits building up is to have its own FTL relay, a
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

5. **Ruled 2026-12-29, after the first draft of this design.** What a system
   holds decides where the fighting gathers: fissiles, AI cores, or a part of
   an economy that lets a power go on to take more. That is the general rule
   for where wars are fought. It is not only a rule for which buoys are cut.

*Ruled 2026-12-29.* The first draft took the fifth as background and left
the wars where they are. Her ruling makes it an instruction, and a wider one
than this design had asked about: it changes `src/wars.js` and the war
history of every new career, and the buoys only follow. Section 5a is the
rule. "The numbers", sections 6, 9, 10, 11 and 12, owner item 5 and "What
this changes in designs already agreed" are rewritten for it.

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
6 months, and the winner takes the star (`ownerAt`). The star is the rival's
richest in ore that the attacker can reach (`pickTarget`; section 5a, which
replaces it). Only the star chart reads a war (`src/screens.js:12900` on).
Comsats and the radio read `star.factionId` and never ask `ownerAt`. `src/warstory.js` holds relay-speed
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

**Wars, thirteen years, no player deeds, by the ore rule the game has
today.** 27 / 18 / 18 wars over 14 / 9 / 6
stars; the first at year 1.33 / 1.50 / 1.58; a war on 58.5 / 28.3 / 40.5% of
days.
The same stars are fought over again and again (on kawartha Perostai 8 times; *corrected
2026-12-29, counted again from the game's own history: the draft said 9;*
Aelis 4). Kawartha has three empires; the other two seeds have two, so every
war there is between the same pair.

What a war cuts under three whole-war rules, as stars the start loses (median
/ 90th percentile / most), at 12 ly:

| rule | kawartha | ontario | manifest |
|---|---|---|---|
| contested star's buoy out | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| and the border between the two closed | 8 / 10 / 11 | 99 / 103 / 104 | 120 / 120 / 121 |
| and every belligerent buoy within 16 ly out | 12 / 58 / 62 | 1 / 157 / 159 | 0 / 4 / 4 |

The rule section 6 first proposed (the contested buoy destroyed, front buoys
raided by a coin toss), under the ore rule's wars, day by day, as days on
which the start is cut from 5 or more stars:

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

**The same thirteen years by the worth rule** (*ruled 2026-12-29;* section
5a for the wars, section 6 for the raids, which are now weighted by worth).
26 / 18 / 17 wars over 24 / 17 / 15 stars; the first in the same month as
today on every seed; a war on 48.2 / 36.6 / 47.6% of days. At 12 ly, the ore
rule with coin-toss raids before the arrow, the worth rule with raids by
worth after. A median in this table and in every war table of this document
is the lower of the two middle values when the count is even:

| thirteen years, 12 ly | kawartha | ontario | manifest |
|---|---|---|---|
| buoys destroyed per war, median / most | 7 / 13 > 9 / 18 | 12 / 18 > 8 / 19 | 11 / 16 > 10 / 17 |
| days the start is cut from 5 or more stars | 2.2% > 2.3% | 2.1% > 0.7% | 1.2% > 9.9% |
| such spells | 5 > 4 | 3 > 2 | 4 > 7 |
| a spell's days, median / longest | 18 / 37 > 25 / 40 | 38 / 42 > 12 / 20 | 9 / 29 > 36 / 206 |
| most stars parted from the largest piece | 63 > 22 | 9 > 6 | 12 > 17 |
| days the start's own buoy is gone | 0 > 40 | 58 > 20 | 0 > 97 |
| the start's 12 ly neighbours ever gone | 0 > 6 of 15 | 13 > 16 of 18 | 0 > 11 of 15 |
| spans on a capital's buoy | 5 > 7 | 2 > 2 | 0 > 3 |

*Found 2026-12-29 by a check:* the figures after each arrow were measured
again under the rule as the checks left it (section 5a: every lawful
power's capital shut, the floor counted over stars that can be fought over;
section 6: a pirate hold's buoy is not raided). Kawartha and ontario barely
move; manifest's wars changed and its column with them.

Three things in that table are new and are the ruling at work, not noise.
On manifest the second worthiest star, Beta Kaaq, is also the buoy whose
loss cuts the most (17 stars): it is besieged twice, for 107 days from day
1,745 and for 206 days from day 3,227, and raided twice more. That is 375
of the 472 days behind the 9.9%; the rest are the raids on her own buoy. On
kawartha and manifest the start's own buoy is raided for the first time
(kawartha once, day 4,445 to 4,485, in the war for Cyira 15 ly away;
manifest three times in thirteen years, for 36, 22 and 39 days), and while
it is gone she reaches nobody outside her system. On ontario it was raided
three times in fifteen years under the ore rule and is raided once under
worth. And on kawartha Goraq and Noven still get no span: they hold little
(150th and 196th of 221 by worth), their two powers are not rivals of each
other, and the nearest war to Goraq in fifteen years is 24 ly off (45
today). A link that matters to the map is not thereby a star worth a war.
Not measured again under the worth rule: the 10 ly row, and war and fuel
together.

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
   and the player can take one off herself and answer for it. *Ruled
   2026-12-29:* the buoys that fall are where the war is, and the war is
   where the worth is.
5. A cut-off ship keeps working. Nothing is lost by a cut; her letters are
   late.
6. The Trade order by radio, to one ship and to several, as approved.
7. The system channel and a mayday go somewhere: to her own ships.
8. *Ruled 2026-12-29.* Wars are fought over what stars hold: fissiles, AI
   cores, and the yards, fuel and open ground that let a power take more
   (section 5a). No war that has begun in an existing career moves.

## Not in this design

- Contracts to destroy a buoy for a power, or blockade play around one.
- Listening in on, jamming or forging traffic.
- NPC traffic slowed by cuts (prices, convoys, the trading houses). Only the
  player's own contacts and her standing price feed are routed.
- Wars that move because of buoys. Buoys follow the wars, never the reverse.
  *Ruled 2026-12-29:* the wars do move in this design, because of what stars
  hold (section 5a). No buoy, cut or route is an input to that rule.
- The rule for when a war starts, how long it lasts and who wins. Scarcity,
  chaos, the rest year, the length and the result's draw are as they are;
  only the choice of star changes, and a power's strength by a bounded
  amount. *Found 2026-12-29 by a check:* the rule is untouched and the dates
  are not. Once other stars have changed hands each empire's count, its
  scarcity and its pressure differ, so later wars fall in other months; and
  an empire whose only rival stands at its floor rests longer than twelve
  months (section 5a, "What the rule does not do"). The first war of every
  measured galaxy keeps its month.
- Wars at unclaimed stars, and powers claiming new ones.
- Anything else that might read a war. Patrols, pirate raids, prices,
  missions and rumours read none today and read none after this. *Found
  2026-12-29 by a check,* one exception: the relay's own war answer, which
  today says at every star that no fighting is reported there. Stage 5
  feeds that one line (section 6), or the radio would deny the war that has
  just cut it.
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
- *Ruled 2026-12-29, for section 5a:* one power always wins, an empire is
  ground down to nothing, a war already begun in a saved career changes its
  star, its dates or its result on load.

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
  *Found 2026-12-29 by a check, and changed:* the amendment had this file
  recorded again in stage 4. It is not. The file is the pin of the ore
  rule, it is read with a bare career as it is today, and in every stage it
  must be byte for byte the same; stage 4 adds a second file for the worth
  rule beside it (section 12). The worth rule's sums are over ports with
  markets too, so the buoy is as invisible to them as to the ore sum.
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
  removed, on both seeds. `test/wars-pin.json` byte for byte the same (the
  buoy never moves it, and no stage does). The universe pin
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
  (the nav page's flag, from the flag reader of section 6),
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

*Found 2026-12-29 by two checks of the stage 1 plan,* one against this design
and one against the code with the stage prototyped outside the repo. Where a
line above is wrong for stage 1 it is corrected here, and the plan follows
this note.

- **The pin is older than this design knew, so recording it is not a step of
  the build.** The pin on disk was recorded 2026-11-23. Before any buoy the
  pin test already lists 148 things added and 17 yards grown where they
  stand; with the buoys it lists 177. The print now covers 35 systems and 512
  stars a seed where the pin holds 30 and 450, and the comparison passes over
  a system the pin does not hold, so it shows 29 of the 30 buoy lines as
  added: "exactly one added line in every sampled claimed system" is held
  instead by a count in the fresh print. Recording the pin would take in 448
  new things, 30 of them buoys; the other 418 (124 stars, 10 whole systems,
  24 bodies) are not this work's. So stage 1 as built ends with the pin as it
  is and the buoys held by its own test, and the pin is recorded only after
  the owner has looked at the buoy and has said to. That is hers to decide;
  nothing here decides it for her.
- **The same buoy through the game's doors, not through every option.** An
  option that changes which ports exist or which are classified changes the
  main port and the buoy with it: `noBlackSites` at Belolm (ontario),
  `noResorts` at Draost (ontario), `noTwilight` at 40 / 35 / 42 stars. Only
  tests pass those. Finding a black site (`reveal`) moves no buoy, measured
  on all 82 sites of three seeds. `Wars.summaries` builds with its own
  options and no restriction (`src/wars.js:151`), where Belolm's buoy would
  stand over another world; it reads nothing of a buoy, so stage 1 has it
  build with `noBuoy: true`. `test/twilight.test.js` builds each star with
  and without twilight ports and fails on an id that differs, so it gains
  `noBuoy` in both builds, as it has `noResorts` and `noFab`.
- **Speed hold.** "Kept" is wrong: the hold picks its reference by walking
  `sys.ports` (`src/main.js:10225`), which the buoy never joins. Stage 1 adds
  the buoy to that one walk, so that it is held against like a station.
- **`main.js:5266` is not a dock-candidate walk.** It preselects the COMMS
  row of the port she is docked at. It needs no filter. Nor does `6987`,
  which names the intercept's kind: the buoy stays a station to the
  intercept, and only the hint at `7503` is withheld.
- **Wing.** Of the three lines only `nearestBody` (`:497-505`) needs the
  filter; with it no caller hands the other two a buoy.
- **Its orbit is not spaced from the ports'.** A port is placed clear of
  every other port's radius (`src/generate.js:5744-5752`); the buoy at 14
  radii is not, and 11 / 4 / 11 sit within 3% of a station's orbit, the
  nearest 86.7 km clear of the hull. Kept as it is, and put to the owner with
  the look, since it is free to move only until the pin is recorded.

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

Its colour and flag come from the flag reader of section 6, which is
`star.factionId`, not from the generated `faction`.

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
  of 2% (measured under the ore rule's wars, and not again under worth).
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

### 5a. Where a war is fought: strategic worth

**Ruled 2026-12-29.** The owner ruled, after this design was drafted, that
what a system holds decides where the fighting gathers, and that this is the
rule that decides where every war is fought, not a rule for buoys. So the rule
lives in `src/wars.js`, it moves the wars themselves, and section 6 only
follows it. Everything in this section is the design's call on how to carry
the ruling out; the calls are listed for her under owner item 5.

**What the game does today, for comparison.** The contested star is the
rival's star with the most ore that the attacker can reach: the largest
`(1 - scarcity) * max(1, ore) / (1 + d / 20)` over the rival's stars within
30 ly, pirate-held stars left out, where `ore` is the tonnes a day of ores,
rare metals and fissiles made at the star's ports with markets
(`src/wars.js` `pickTarget`). Ore measures what is dug. It says nothing of AI
cores, yards or fuel, and it sends an empire back to one star again and
again: in fifteen years Perostai is fought over 8 times on kawartha, Linade 4
times on ontario, Karanis 6 times on manifest, and of the 25 stars that hold
the most by the measure below the wars touch 1 / 1 / 0.

**The worth of a claimed star** is one number, in thousandths of everything
the claimed stars of the galaxy hold between them, so the mean is about 4.5.
It is the weighted mean of five shares, each the star's part of the galaxy's
total:

| share | read from | weight |
|---|---|---|
| fissiles made | `rows.fissile.prod`, summed over the star's ports with markets | 1 |
| AI cores made | `rows.aicores.prod`, the same ports | 1 |
| yards | one for each port whose market role is `shipyard`, and three more for a warship yard (`star.restricted.kind === 'yard'`) | 1 |
| fuel | the mean of the star's share of hydrogen made and of military fuel made (`rows.hydrogen.prod`, `rows.milfuel.prod`) | 1 |
| the frontier it opens | the ground worth, below, of every unclaimed star within one link (12 ly) that has this star for its nearest claimed star | 0.25 |

`worth = (fissiles + AI cores + yards + fuel + 0.25 * frontier) / 4.25`.

Fissiles and AI cores are the two things she named. Yards and fuel are the
part of an economy that supports taking more: a power takes stars with hulls
and the fuel to move them. The frontier is the other half of that phrase:
the unclaimed ground a star is the door to.

**The worth of an unclaimed star** is its ground: the mean of its share,
among the unclaimed stars, of fissile deposit (megatonnes, `Survey.deposits`
over its worlds, moons and belts), of gas and ice giants, and of habitable
worlds. 285 / 290 / 284 unclaimed stars have one (the pass skips the six
magnetars a galaxy, as it does today); the median is 3.2 / 3.0 / 3.1
thousandths and the largest 18.6 / 24.7 / 22.8 (Aeluun, 6,275 Mt of fissile
ground; Gamma Orul, 8,276 Mt; Seftaren, 8,011 Mt). **No war is fought at an
unclaimed star.** A war's prize is a star changing hands, and an unclaimed
star has no holder, no port and no buoy; claiming new stars is the
frontiers work of PLAN.md Phase 8 and is not here. Unclaimed ground counts
through the claimed star that is its door: 104 / 89 / 76 unclaimed stars
have one, and 48 / 51 / 47 claimed stars are a door to at least one (9 at
most behind one door on kawartha, 6 on the others).

**Where it is read, and why it is a pure function of the seed.** In the one
pass `Wars.summaries` already makes: every star generated once with
`{ faction, allFactions, noFab: true }` (claimed) or `{ empty: true }`
(unclaimed), cached per galaxy. The worth adds four more rows read from the
same port loop, one test of the market's role, one field of the star, and
for an unclaimed star its deposits. No draw is made: generation and
`Survey.deposits` are functions of the star's seed, and nothing here reads
the clock, the player or any saved field. `wars.js` therefore comes to
depend on `survey.js`, and takes it the way `generate.js` takes its own
modules (`global.Survey || require('./survey.js')`, `src/generate.js:17-20`),
so that no tool and no test has to remember to load it: `index.html`
already loads it first (line 90 before line 105), and under node
`tools/pin-wars.cjs`, `tools/measure-warstory.cjs` and the war tests get it
through `wars.js`. *Found 2026-12-29 by a check:* the amendment listed the
files that must load it and missed one.
The buoy has no market, so it stays out of every one of these sums (the
constraint under "Existing systems must not move" holds as written).

The worth is what the wars' own lean pass reads, and that is not quite what
a visit shows: with `noFab` the pass reads AI cores differently on 53 / 48 /
30 stars and hydrogen on 38 / 22 / 23 (fissiles, military fuel and yards
never differ). The 25 worthiest by the lean pass are the 25 worthiest by the
whole system for 23 / 24 / 23 of them. Any page that later shows a star's
worth reads this record (`Wars.worthOf(gal, starId)`), never a sum of its
own, so the map and the war cannot disagree.

**Why these weights** (measured on the three seeds; the probes and their
output are kept outside the repo with the rest):

- *Equal weights for the four holdings.* Their largest single shares are
  alike: 15.8 / 23.2 / 18.1 thousandths for fissiles, 27.5 / 21.1 / 30.3 for
  AI cores, 17.2 / 22.4 / 15.5 for yards, 22.8 / 29.8 / 23.9 for fuel, and
  the ten largest stars hold 13 to 20% of each. None swamps the rest.
  Dropping any one keeps 13 to 22 of the top 25 (AI cores and fuel matter
  most, fissiles and yards least), so each ingredient is felt and none is
  the whole answer.
- *0.25 for the frontier.* Only 48 / 51 / 47 stars have any, so the share is
  concentrated: the largest is 102 / 78 / 106 thousandths, about four times
  the largest share of any holding, and the ten largest hold about half of
  it. At weight 1 it would rule the list; at 0.25 its largest share weighs
  what a holding's does, and removing it keeps 22 / 19 / 21 of the top 25.
- *Three for a warship yard.* A guess, and the only one in the score. There
  are few (Rhoost on kawartha, Belolm and Noex on ontario are the ones
  the wars reach) and the stage measures it.
- *What was measured and left out:* the flow of the whole economy through a
  star (every row summed). It ranks the stars by size, not by what the
  ruling names, and it is the costliest to read. Deposits in the ground of a
  claimed star are left out because what is made there already counts.

Where the worth lies on kawartha, the ten worthiest: Beta Sefade (a pirate
hold), Aelost, Linolm (hold), Beta Thaluun (hold), Sydorai (hold), Unis,
Oruun, Noira (hold), Lindoren (hold), Belame. On ontario: Ishaq, Belysh,
Dratar (hold), Beta Unaq (hold), Belolm, Thalran (hold), Goreth (hold),
Ishadeen, Beta Aelolm, Unis (hold). On manifest: Taranor (hold), Beta Kaaq,
Sytaror (hold), Beta Veynx, Unost, Veynx, Veadeai, Ishostis, Thalvenen
(hold), Taade (hold). The start's own star ranks 122nd of 221, 150th of 216
and 60th of 222.

**How a war picks its ground.** The rule for *when* an empire declares is
untouched: scarcity times chaos against the line at 0.55, the twelve months
of rest, the player's deeds and bribes, the length and the result, all as
today. Only the choice of star changes. In the month an empire declares,
for each rival:

1. *The candidates* are the rival's stars within 30 ly of any star the
   attacker holds that month (today's reach), less four kinds: a pirate-held
   star (today's rule, kept); the capital of any lawful power, an empire's
   or a minor power's; a star with a war still running over it; and every
   star of a rival that stands at its floor. *The floor:* a rival is not
   attacked in a month in which three times the stars it holds is no more
   than twice the stars it began the game with, counting on both sides only
   stars that can be fought over. Pirate holds are counted on neither side:
   no war can take them, so they are no cushion. An empire at its floor
   still attacks. The floor stops new declarations only; a war already
   running when a rival reaches it runs on, so a rival can end one star
   under it for each war then running.
2. *The pull* of a candidate is `worth * 0.5 ^ n / (1 + d / 20)`: `n` is the
   number of wars already fought over that star, whoever began them, and `d`
   the distance from the attacker's nearest star.
3. *The contested star* is the candidate with the largest pull. Between two
   rivals, the attacker goes for the one whose best candidate has the larger
   `worth * 0.5 ^ n`. Every tie, in the pick and between rivals, goes to the
   lower star number. (*Found 2026-12-29 by a check:* the rule was given for
   the pick alone. No tie arises on the measured seeds.)

There is nothing random in the choice, so it needs no stream at all. The
only draws in a war remain the two it has today, the length (`seed + '|len|'
+ id`) and the result (`seed + '|win|' + id`), each a hash of a name of its
own and untouched. A tie is broken by star number, never by a draw. Nothing
read is unsaved play state: the seed, the month, the one saved month below,
and the history so far, which is itself the seed, the clock, her dated
deeds (`G.warDeeds`) and her bribes.

*Fronts and follow-on targets.* There is no stored front. A front is what
the distance term makes: when an empire takes a star it is from then on one
of its own, so `d` to everything round it falls and the next pick leans
there; a star it failed to take has had a war fought over it, so its pull is
halved and the empire looks along the border for the next best. On kawartha
the median distance between one empire's consecutive wars falls from 21 ly
to 13. On the two-empire seeds it rises (16 to 23 ly, 4 to 24): today's rule
has those empires hammering one star, and the worth rule walks the border.

*What each term is for, as measured* (kawartha / ontario / manifest, fifteen
years, eleven seeds where said):

- *The halving.* With no fall-off the worth rule is today's fault again:
  11 / 5 / 4 stars fought over, one of them 6 / 10 / 13 times. At 0.7: 24 /
  12 / 13 stars, three wars at most over one. At 0.5: 28 / 19 / 18
  stars and never more than two wars over one star on any of eleven seeds.
  At 0.35: never more than one. 0.5 is chosen: a star worth fighting for is
  worth a second war, and not an eighth.
- *The floor.* **The first rule tried had none, and it was changed for this
  reason.** With no floor the smallest empire on kawartha, the Notar Union,
  holds 39% of its stars at year 40 (54 to 21); under today's rule it holds
  57%. With the floor it holds 67% (36 of 54). The worst on any of eleven
  seeds is the Gorath Concord on halden, 66% (43 of 65), and the median
  seed's weakest holds 89% (today 95%). Three seeds reach a floor in forty
  years (kawartha in year 21, beaverton and halden in year 34) and none in
  the first fifteen, so nothing in the fifteen-year tables depends on it.
  It answers PLAN.md Phase 8's note that a power should have a floor.
  *Found 2026-12-29 by a check, twice.* The amendment said no empire falls
  under two thirds. It can, by one star for each war running when it gets
  there: 35 of 54 on kawartha in its worst month, 43 of 65 on halden. And
  the floor first counted pirate holds, which no war can take: the Mirysh
  Charter's floor of 63 stars was then met by its 53 holds and 10 others.
  It now counts only what can be fought over (42 stars for the Charter, so
  a floor of 28). On the eleven seeds the empires that reach a floor have
  no holds, so the figures here are the same either way. What the floor
  costs is under "What the rule does not do", below.
- *Capitals.* Shut, for every lawful power. Open, two fall on kawartha in
  fifteen years (Thalis, the Thalun Council's seat, in year 5, and Beta
  Linex, a minor power's, in year 12), none on ontario, and on manifest
  Ishostis, a minor power's capital and the 8th worthiest star, is taken
  twice. They are shut because a capital that falls takes its power's
  office, courts and fleet home with it, and nothing in the game is written
  for that. *Found 2026-12-29 by a check, and changed:* the amendment shut
  only the empires' capitals, and a minor power keeps an office at its
  capital like any other (`src/radio.js:1435`).
- *Pirate holds.* Shut, as today: a hold is where the law has already gone,
  and its buoy, platforms and police follow other rules (section 6). The
  cost is real and is the owner's to weigh: 10 / 9 / 12 of the 25 worthiest
  stars are holds, so on kawartha the wars reach only 4 of the top 25. Open,
  they reach 7 / 15 / 14 instead of 4 / 13 / 9.
- *A star with a war running* is never picked for a second. It changes
  nothing in fifteen years on the three seeds; it is a guard, so that two
  sieges of one buoy are never one war's doing.

**What a power does with a star it wins.** Two things, both bounded, and
one thing it does not.

- *It is stronger.* An empire's strength in a war is today the count of its
  stars where the law still holds. It becomes the sum over those stars of
  `clamp(0.5 + 0.5 * worth / mean worth, 0.5, 2)`: a poor star counts half,
  an average star one, the richest two. Taking a rich star therefore helps
  in the next war, a little: over 289 wars on eleven seeds the chance of
  winning moves by 0.009 at the median and 0.041 at the most, against the
  0.12 that the player's own deeds may move it (`ODDS_CAP`). In fifteen years it
  changes one result on one of eleven seeds and no choice of star.
- *It is nearer.* Its next targets are measured from the new star.
- *It is not hastier.* The twelve months of rest stand, and a win adds no
  appetite. A rule that doubled the pull of stars within 16 ly of a star
  just taken was measured and refused: it buys nothing on kawartha (5 of the
  top 25 against 4) and on manifest an earlier form of it let one empire win
  ten wars of eleven.

**Does one power always win, does the map collapse.** Measured on eleven
seeds, today's rule before the arrow, the worth rule after:

| seed | wars in 15 y | stars fought over | of the 25 worthiest | most wars over one star | first war, year | attacker wins, by empire | weakest empire keeps, year 15 | year 40 |
|---|---|---|---|---|---|---|---|---|
| kawartha | 30 > 32 | 14 > 28 | 1 > 4 | 8 > 2 | 1.33 > 1.33 | 9/10 4/9 5/11 > 7/11 6/10 8/11 | 81% > 85% | 57% > 67% |
| ontario | 21 > 21 | 11 > 19 | 1 > 13 | 4 > 2 | 1.50 > 1.50 | 2/10 8/11 > 8/11 5/10 | 93% > 98% | 95% > 98% |
| manifest | 21 > 20 | 7 > 18 | 0 > 9 | 6 > 2 | 1.58 > 1.58 | 7/11 4/10 > 5/10 6/10 | 98% > 99% | 99% > 100% |
| driftwood | 31 > 32 | 14 > 28 | 2 > 15 | 5 > 2 | 1.25 > 1.25 | 8/10 4/10 3/11 > 9/11 8/10 6/11 | 95% > 94% | 97% > 91% |
| beaverton | 31 > 31 | 14 > 26 | 3 > 11 | 5 > 2 | 1.33 > 1.33 | 8/10 5/10 7/11 > 6/10 6/11 5/10 | 84% > 91% | 67% > 67% |
| alpha | 21 > 21 | 7 > 20 | 1 > 13 | 5 > 2 | 1.42 > 1.42 | 5/10 4/11 > 8/10 3/11 | 99% > 96% | 92% > 89% |
| halden | 31 > 30 | 10 > 26 | 1 > 9 | 7 > 2 | 1.42 > 1.42 | 8/10 5/11 6/10 > 4/9 4/10 7/11 | 95% > 89% | 80% > 66% |
| orrery | 30 > 30 | 9 > 29 | 2 > 12 | 11 > 2 | 1.42 > 1.42 | 8/10 4/10 4/10 > 2/10 7/10 4/10 | 99% > 87% | 95% > 69% |
| tallyman | 20 > 21 | 7 > 18 | 1 > 10 | 6 > 2 | 1.42 > 1.42 | 4/10 5/10 > 2/10 8/11 | 99% > 93% | 98% > 95% |
| sydorai | 21 > 20 | 12 > 18 | 3 > 12 | 4 > 2 | 1.50 > 1.50 | 6/10 8/11 > 5/10 5/10 | 98% > 100% | 99% > 98% |
| wren | 30 > 31 | 12 > 29 | 4 > 17 | 5 > 2 | 1.42 > 1.42 | 5/10 2/10 2/10 > 7/10 6/10 7/11 | 98% > 93% | 84% > 78% |

*Found 2026-12-29 by a check:* the table was run again under the rule as
mended. Seven seeds' rows moved by a war, a win or a few points; the first
war's month and the two wars at most over one star did not.

No power always wins: the best record of any attacker is 9 of 11 (today 9 of
10), and the records move both ways (on ontario the Ishor Order wins 2 of 10
today and 8 of 11 under worth; on orrery one empire goes from 8 of 10 to 2
of 10). That is the hash of each war's new name, not a lean in the rule: a
war over another star is another war, with another draw. No map collapses:
with the floor the worst empire on any seed holds 66% of its stars at year
40 (halden) and 65% in its worst month (kawartha, 35 of 54). The first war
of every galaxy keeps its month.

**What the rule does not do.** *Found 2026-12-29 by a check of the amended
rule, each measured again and each put to the owner (owner item 5).* None
is mended by a change of rule here, because each cure is a choice about
what kind of galaxy this is.

- *Conquest is nearly one-way.* The halving makes a star just lost a poor
  thing to fight for again. In thirty years 34 / 23 / 20 stars are taken
  and 4 / 1 / 1 of them are back with the power that began with them; 18 /
  12 / 9 stars stand under another empire than their seed's at year 15 and
  30 / 22 / 19 at year 30 (today 10 / 6 / 3 and 17 / 7 / 4). PLAN.md Phase 8
  asks that a flip can be flipped back, because a map that only moves one
  way has an end state. The floor bounds the loss; nothing reverses it. A
  cure was measured: doubling a star's pull for the empire that lost it.
  It brings the wars to take a star back from 4 / 2 / 1 in fifteen years to
  7 / 6 / 8, which is where today's rule has them, at the cost of three wars
  over one star on six of eleven seeds and 10 and 8 of the top 25 reached
  on ontario and manifest where the rule here reaches 13 and 9.
- *The halving never fades, and worth never runs out.* A star's worth is a
  fact of the seed, the same in year 40 as on day one, and a star's count
  of wars is never forgotten. So the fighting works down the list as a
  career ages: the median rank of a contested star by decade is 52, 66, 80
  on kawartha, 19, 27, 59 on ontario and 15, 38, 54 on manifest, and the
  wars over a top-25 star on ontario number 10, 6 and 3. A count of recent
  wars only (the last twenty years, say) would bring them back; it is not
  measured.
- *A truce can stretch.* An empire whose only rival stands at its floor
  has nobody to declare on, and waits. On kawartha, after the Notar Union
  reaches its floor in year 21, 9 of 67 rests between an empire's wars are
  longer than twelve months (20 to 61 months), and forty years hold 70 wars
  where today's rule has 87 (by decade 20, 22, 15, 13 against 19, 22, 23,
  23). On halden 2 rests stretch; on the other nine seeds none. The Mirysh
  Charter is attacked twice in forty years on kawartha and not once in the
  first thirty: the Notar Union has little of its ground in reach.
- *The frontier is fought for before anybody can take it.* No power can
  claim a star until PLAN.md Phase 8 is built, and the door to unclaimed
  ground counts now. It is the largest part of the contested star's worth
  in 0 of 57 / 2 of 44 / 5 of 43 wars in thirty years (7 of 64 on halden);
  on manifest Unost is the 5th worthiest star by its door alone (104th
  without it) and is fought over twice in fifteen years. With the frontier
  at 0 the list itself changes and the wars reach 6 / 16 / 11 of its top 25.
- *The cause and the prize are now different things.* An empire still goes
  to war because it is short of ore (scarcity, unchanged); what it goes for
  is no longer ore. The stories may say so in those words.
- *The start is not sheltered.* Below, under the home region.

**The three seeds, fifteen years.** The wars themselves, every one with its
dates, its belligerents, the star and what it holds, are in the appendix at
the end of this document, before and after.

| fifteen years | kawartha | ontario | manifest |
|---|---|---|---|
| wars / stars fought over | 30 / 14 > 32 / 28 | 21 / 11 > 21 / 19 | 21 / 7 > 20 / 18 |
| a war running, share of days | 56% > 52% | 29% > 37% | 38% > 46% |
| contested stars among the 25 / 50 worthiest | 1 / 2 > 4 / 10 | 1 / 3 > 13 / 17 | 0 / 1 > 9 / 15 |
| median worth rank of a contested star | 89 > 60 | 137 > 19 | 97 > 25 |
| most wars over one star | 8 (Perostai) > 2 | 4 (Linade) > 2 | 6 (Karanis) > 2 |
| wars to take back a star the attacker held at the start | 7 > 4 | 7 > 2 | 6 > 1 |
| stars held at year 15, of those at year 0 | Thalun Council 79 > 72 of 72; Notar Union 44 > 46 of 54; Mirysh Charter 98 > 103 of 95 | Ishor Order 85 > 93 of 91; Orax Mandate 131 > 123 of 125 | Draven Empire 88 > 84 of 85; Pereth Mandate 134 > 138 of 137 |

*Found 2026-12-29 by a check:* the take-back row counts a war whose
attacker held the star when the game began. Counting any attacker that had
lost the star earlier gives 10 > 4, 7 > 2 and 10 > 1.

**The three seeds, fifteen years.** The wars themselves, every one with its
dates, its belligerents, the star and what it holds, are in the appendix at
the end of this document, before and after.

| fifteen years | kawartha | ontario | manifest |
|---|---|---|---|
| wars / stars fought over | 30 / 14 > 32 / 28 | 21 / 11 > 21 / 19 | 21 / 7 > 22 / 18 |
| a war running, share of days | 56% > 52% | 29% > 37% | 38% > 37% |
| contested stars among the 25 / 50 worthiest | 1 / 2 > 4 / 10 | 1 / 3 > 13 / 17 | 0 / 1 > 10 / 16 |
| median worth rank of a contested star | 89 > 60 | 137 > 19 | 97 > 17 |
| most wars over one star | 8 (Perostai) > 2 | 4 (Linade) > 2 | 6 (Karanis) > 2 |
| wars to take back a star once lost | 7 > 4 | 7 > 2 | 6 > 2 |
| stars held at year 15, of those at year 0 | Thalun Council 79 > 72 of 72; Notar Union 44 > 47 of 54; Mirysh Charter 98 > 102 of 95 | Ishor Order 85 > 93 of 91; Orax Mandate 131 > 123 of 125 | Draven Empire 88 > 87 of 85; Pereth Mandate 134 > 135 of 137 |

*The focal systems,* the three stars each power would go for first, and why:

- kawartha. Thalun Council against Notar Union: Rhoolm (hydrogen, AI
  cores), Noame, Syost. Notar Union against Thalun Council: Peraq (14th
  worthiest: AI cores, yards, hydrogen), Unis (6th: everything, and the door
  to three unclaimed stars), Aelysh (fissiles). Mirysh Charter against Notar
  Union: Noame, Drauuna (17th: AI cores, fissiles), Rhoost (22nd: a warship
  yard). Notar Union has nothing of the Charter's in reach.
- ontario. Ishor Order against Orax Mandate: Seftar (19th: AI cores),
  Belolm (5th: a warship yard and fissiles), Mirran. Orax Mandate against
  Ishor Order: Ishadeen (8th: hydrogen, AI cores, yards), Noex (a warship
  yard), Belran (fissiles).
- manifest. Draven Empire against Pereth Mandate: Veadeai (7th: fissiles,
  AI cores), Beta Orora (15th), Beta Kaaq (2nd: hydrogen, yards, AI cores).
  Pereth Mandate against Draven Empire: Veynx (6th: 520 t of AI cores a
  day), Untar (16th), Unost (5th: the door to three unclaimed stars).

The stars fought over twice in fifteen years: Aelysh, Ishost, Cyira and Taul
on kawartha; Ishadeen and Belysh on ontario; Unost and Beta Kaaq on
manifest.

*How often her home region is touched.* More. This is the largest change in
play and it is the owner's to weigh (owner item 5).

| fifteen years, from the start | kawartha (Mirven) | ontario (Noven) | manifest (Ishex) |
|---|---|---|---|
| nearest war, ly | 26.5 > 7.9 | 12.3 > 7.1 | 27.5 > 10.9 |
| wars within 16 ly / 30 ly | 0 / 3 > 3 / 15 | 4 / 15 > 6 / 12 | 0 / 6 > 4 / 11 |
| days with a war within 16 ly, of 5,475 | 0 > 337 | 367 > 764 | 0 > 611 |
| days with a war within 30 ly | 398 > 1,557 | 1,314 > 1,558 | 794 > 1,374 |

Under today's rule the kawartha start never has a war within 26 ly in
fifteen years. Under worth the Notar Union comes for the Thalun Council's
rich stars, which are the ones round her: Peraq at 18.8 ly in year 2.8, Unis
at 22.2 in year 4.1, Syvena at 17.8 in year 8.1, Cyira at 15.0 in years 12
and 13, Kauunen at 7.9 at the end of year 14.

*The start is not sheltered. Found 2026-12-29 by a check.* On these three
seeds the start is never the contested star: on kawartha and ontario it
holds little, and on manifest it is a capital. That is the luck of the
three and not the rule. On two of eleven seeds the start is fought over. On
tallyman it is the 4th worthiest star of its galaxy and is besieged in the
fifth war, from day 1,527 for 95 days, and held. On halden it is taken in
year 18 after a siege of 178 days, and her home star changes hands on the
chart. Under today's rule neither happens. Her own buoy is
first destroyed, by a raid or a siege, between day 642 (manifest) and day
9,710 (alpha), and by day 2,505 on eight of the eleven; in thirty years it
is gone for 20 days (ontario) to 546 (halden). The design shelters nothing:
the ruling is a general rule, and a start that war cannot touch would be
the one exception to it. The other answer is cheap and is hers (owner item
5a).

**An existing career.** A war in progress must not jump, and neither may
the past. One additive saved field, `G.warsWorthFrom`, a month number: a
war that fell due in a month up to and including it is picked by the ore
rule the game has today, and a war that fell due later is picked by worth.
A new career is begun with 0. A save that has no such field is given the
month it is loaded in, `floor(G.t / MONTH)`, and keeps it. So every war
that has begun in an old save, running or over, keeps its star, its dates
and its result, and the first war that falls due after the load is the
first to be picked by worth. Checked on the prototype: with the switch
after each of the first 180 months in turn, on the three seeds, every war
begun by that month is the same to the byte (id, dates, odds, result);
saved in a month with wars running (kawartha month 34, two running; month
103, two; ontario month 37, two; manifest month 34, one) each ends on its
own date with its own result, and the next war after it is the first to
differ (kawartha, month 41: the Thalun Council goes for another star than
it would have, in the same month).

*Found 2026-12-29 by a check, and settled here.* Five things the amendment
left open or had wrong.

- *What "no field" means, and to whom.* To the engine a career with no
  `G.warsWorthFrom` is read by the ore rule for every month: the engine
  told nothing is today's engine. That is the safe way to fail (a caller
  that forgets the career, a read before the loader has run, a test's bare
  `{}` all give today's history) and it is why `test/wars-pin.json` stands
  unchanged. Only two places write the field: the place a new career is
  begun writes 0, and the loader writes the saved value if it is a whole
  number of 0 or more, and otherwise the load month.
- *The loader assigns; it does not fill in.* A load passes through the
  new-career path first (`src/main.js:343-345`), so "set it if absent"
  would leave an old save holding the new career's 0 and replace its whole
  past. The loader assigns the field after `G.t` is restored, every time,
  and `blank` clears it with the deeds (`src/save.js:845-851`).
- *Which values are good.* Any whole number of 0 or more, including one
  later than the present month: that is how a career that keeps the ore
  rule for good would be written. Not a number, negative or fractional is
  bad and gets the load month. The cost of a spoiled field is said plainly:
  a career begun under worth has its past re-read by the ore rule, up to
  the month of that load.
- *Due, not begun.* A deed can put a war off. If the rule went by the month
  a war begins, a war due before the switch and put off past it would be
  picked again by worth and become another war. So the rule goes by the
  month the war fell due (the month in its id). Checked on the prototype:
  the first 12 wars of each seed, each put off three months and the save
  loaded in the month it was due, are the same war after the load in 12 of
  12 on every seed; by the month of beginning they were another war in 10,
  12 and 12. No shipped build can hold such a deed today: `Wars.addDeed` is
  called only from `src/warstory.js`, which nothing calls.
- *The old war must be told.* `Wars.targetOf(gal, att, def, t, skip)` takes
  no career, and `Warstory.oldWars(gal)` is cached on the galaxy alone
  (`src/wars.js:509`, `src/warstory.js:558-575`), so neither can know the
  field. Stage 4 gives `targetOf` the month as one more argument and
  `oldWars` the career, and caches the old wars by galaxy and month.

The field joins the history's cache key beside the deeds and the bribes
(`src/wars.js:209-221`). Halving counts every earlier war over a star,
whichever rule picked it, and the floor counts from the stars of the seed,
so a career that crosses the switch needs nothing else. The old war of the
stories (`Wars.targetOf` at day 0, read by `warstory.js`) is read by worth
when the field is 0 and by the ore rule otherwise, so the lost star an
existing career's people remember stays the one they remembered. The save
version stays 6. Section 9 has the row.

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

*Found 2026-12-29 by a check:* a buoy can be destroyed and out of fuel at
once (377 / 404 / 300 buoy-days in thirty years), and the amendment did not
say which it is. **`'gone'` wins.** While a buoy is gone its fuel contract
is not posted and its lapse is not announced. The lapse's dates do not
move, being hashed. A replacement, and a core carried in, arrive fuelled:
if the day falls inside a dark spell that spell is ended as a tonne of fuel
would end it (`fixLapse`), so a buoy never comes back from a war only to be
dark.

**By simulation.** *Design's call, on the owner's ruling of 2026-12-29 that
the cuts follow the wars and the wars follow worth.* Derived, never stored:
a function of the galaxy seed, the clock and the war history (which depends
on the seed, the player's recorded deeds, and the one saved month of section
5a, and on nothing else). This rule does not choose where anything happens.
Section 5a chooses the contested star; the siege is at that star and the
raids are round it.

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
  contested star is a candidate, except a buoy at a pirate-held star.
  (*Found 2026-12-29 by a check, and changed:* holds are never fought over,
  yet the amendment raided their buoys, and a hold was the worthiest
  candidate of 1 / 8 / 7 wars of 57 / 44 / 43 in thirty years.) *Ruled
  2026-12-29:* the chance is no longer a coin toss. The candidates of a war
  are ranked by worth (section 5a; a tie to the lower star number), and
  a buoy is raided when `hash01(k + 'raid|' + starId) < p`, with `p` running
  evenly from **0.75** for the worthiest candidate down to **0.25** for the
  least (0.5 when there is only one), so the mean stays one half. It falls at
  `w.t0 + (0.1 + 0.7 * hash01(k + 'when|' + starId)) * (w.t1 - w.t0)`, and is
  gone for `20 + 25 * hash01(k + 'out|' + starId)` days.

The hashes are the house form the RTG cycle uses (`hash01('rtg-late|' + k)`),
under their own `'|buoy|'` label, so no existing draw is touched. War ids are
stable across a reload (`src/wars.js:446`), so nothing but `G.buoys` needs
saving. A bribe or a deed of hers can change which wars happen from that day
on, which is the existing rule for wars, and so which buoys fall. 16 ly and
a mean of one half were measured against the alternatives under the ore
rule's wars (section "The numbers"), and not again under worth. Under the
worth rule: 9 / 8 / 10 buoys destroyed in a median war (18 / 19 / 17 at
most), and from the start's own seat a cut of 5 or more stars 4 / 2 / 7
times in thirteen years, median 25 / 12 / 36 days, longest 40 / 20 / 206.
Weighting the raids by worth, against the coin toss on the same wars, is a
small thing: 2.3 against 2.7% of days on kawartha, no difference on ontario
(0.7%) or manifest (9.9%), one or two buoys fewer in the worst war. It is
kept because the ruling asks that worth decide which buoys are cut, and the
siege, which is where the weight is, already obeys it.
14, 10 to 30 and 20 to 45 days are guesses, measured in stage 5 against how
long a contract to replace one takes to fly.

Honest reading of those numbers. *Ruled 2026-12-29, and changed by it.* Under
the ore rule the war was felt at the front and never from home: from the
start she lost 5 or more stars for 1 to 2% of days. Under worth **the front
comes to where the worth is, and on two of the three seeds that is near
her.** Every war still silences the star being fought over and about half of
the buoys round it, for weeks, and a ship of hers there is out of reach. The
net behind the front still has other ways round on kawartha and ontario (2.3
and 0.7% of days). Two things are new. A star can be both rich and a
chokepoint, and then the siege, which lasts the war and 10 to 30 days more,
is a long cut: Beta Kaaq on manifest, 17 stars for 107 days and again for
206. Over thirty years a siege keeps its buoy down for a median 133 / 145 /
135 days and 210 at most. And her own buoy can be among the raided: 40 / 20
/ 97 days in thirteen years, against 0 / 58 / 0. Both can be cured by her (a com-sat bridges a
gap; a core carried in ends a span), and both are what the first decision
asked for, a war that can cut systems off. Whether a siege should be capped
is owner item 5. Two stronger rules were measured under the ore rule and not
chosen:

- *Closing the border*: no link passes between a buoy of one belligerent and
  one of the other while they are at war. On the three-empire seed she loses
  a median 8 stars per war. On the two-empire seeds she loses 99 and 120
  stars, half the map, for the whole of every war: 28 and 40% of all days.
- *10 ly links*: the same rule cuts the kawartha start off on 21% of days,
  at the costs given in section 2.

*Found 2026-12-29 by a check, and ruled on the same day.* The check found
that on kawartha the rule never touches the place where a cut matters most:
Goraq and Noven, either of which parts a third of the map from the start,
get no span in thirteen years. The owner has since ruled that what a star
holds draws the fighting. That rule is section 5a, it is in `wars.js`, and
the sieges follow it with no change here; the raids were given their second
look and are weighted by worth, above. **It does not bring a war to Goraq or
Noven,** and should not be expected to: they hold little, and the Thalun
Council and the Mirysh Charter, whose stars they are, are not rivals. What
cuts is decided by worth. What a cut costs the map is decided by where the
stars lie. The two meet where a rich star is also a narrow place, as at Beta
Kaaq. A rule that sent raiders for whatever would cut the most is not what
was ruled, is not measured, and is left out.

Capitals are never the star a war is fought over (section 5a), and their
buoys are raided like any other: 7 / 2 / 3 spans on a capital's buoy in
thirteen years. A power's office cannot be raised for those weeks and the
refusal names its capital. That is the rule working, not a fault.

**Whose buoy it is.** *Found 2026-12-29 by a check, and changed.* The
amendment had one reader, which gave a conquered star's buoy to the empire
that took it, for the flag, the crime and the contract alike. But nothing
else in a taken system changes sides: its ports, its platforms and its
police read `star.factionId` (`src/milsats.js`), so she would shoot one
power's buoy and be chased by another's platforms, and by year 30 that
would be so at 30 / 22 / 19 stars. There are two readers.

- `Buoys.flagOf(star)` is `star.factionId`, always: the flag, the COMMS
  colour, whose alarm the first hit raises and with whom the kill is a
  crime. A buoy flies what its system flies. That a taken star flies its
  seed's flag everywhere but the chart is a gap older than this design
  (section 12), and the buoy does not open a second one.
- `Buoys.holderOf(gal, G, star, t)` is who replaces the buoy after a war
  and at whose ports the core contract is posted: the empire `Wars.ownerAt`
  names, unless that empire is the one `star.factionId` belongs to
  (`empireOf`), and then `star.factionId` itself. So a minor power's star
  taken by a rival and taken back by its own empire is the minor power's
  again (4 / 5 / 2 minor powers' stars are taken in thirty years, and one,
  Ishadeen on ontario, is taken and retaken).

`Wars.ownerAt` alone will not do for either. It answers with the parent
empire, never a minor power, the Syndicate or a pirate band
(`src/wars.js:476-482`), and so disagrees with `star.factionId` on 74
claimed stars a seed before any war. For the war rule only, "belligerent"
means empire membership (`empireOf`), which is what was measured. The
generated `faction` on the body is never rewritten and nothing shown reads
it. Whether a star *has* a buoy stays on `star.factionId`, which generation
fixed.

**By the player.** *Design's call.*

- **Hull 300** (a platform is 400 and shoots back; a guess, measured in
  stage 5 as seconds under the starting ship's guns).
- Hit through the same hook the platforms use (`Combat.api.platformOnRay`
  chained, or a `buoyOnRay` beside it): the buoy is a `station` body that
  ships already fly through (`sim.js:6709`), so only shots touch it.
- **The first hit is an assault on the power whose flag it flies**, as on a
  platform, and raises
  the same alarm and warship response where a platform would.
- **Destroying it is a crime of its own**, at the weight of a navy-class
  kill with that power, and it is always witnessed, lit or dark: the buoy's
  last act is to report who was there. HUD:
  `<Star> link buoy destroyed. <Power> will know who was here.`
- **In an outlaw hold** there are no platforms and no police
  (`src/milsats.js:15`), and 53 of 221 kawartha buoys stand in one. There
  the first hit raises nothing, and the kill is a grudge with the Syndicate
  at its sabotage weight (`src/hunters.js:240`), the form that house already
  uses. What a pirate band does about it is settled in stage 5's plan.
- **Who gains: nobody, yet.** Only her own traffic is routed, so until NPC
  traffic rides the chain a buoy she destroys inconveniences her and nobody
  else. The design keeps the hull because a thing that can be flown to and
  not shot reads as scenery; it does not claim a reason to do it.
- State: `G.buoys[starId] = { hull, dead: t }`, written only for buoys she
  has damaged or destroyed, like `G.milsats`.
- **It comes back.** Its holder replaces it `30 + 30 * hash01(...)` days
  after its death (a guess; stage 5), sooner if somebody carries a core.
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
- The relay's war answer. *Found 2026-12-29 by a check.* Today a `<Star>
  relay` asked about the war says `No fighting reported at <Star>.` at
  every star (`src/radio.js:1961`). Stage 5 feeds that line from
  `Wars.contested`: at a contested star it names the war and who came, and
  elsewhere it stands. She will mostly meet the war as a refusal instead,
  since the contested star's buoy falls within 14 days and its relay
  cannot then be raised; the refusal names the war (section 4).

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
  (`missions.js` `relayOffers`), posted while a buoy is gone at its
  holder's nearest port whose own buoy is lit, and at the ports of the
  system whose buoy is gone (*found 2026-12-29 by a check:* with her own
  buoy gone she stood in the one system that could not hear of the
  contract; a port's board is in the system and needs no chain): `'A link buoy core, 8 t, for <Star>, to
  <port> - the chain is BROKEN there'`. Delivery relights it that day and
  writes `G.buoys[starId].back = t`. It is not offered to her for a buoy
  she destroyed (`G.buoys[starId].dead` is her mark), so she cannot be paid
  to mend what she broke. Pay and tonnage are guesses for stage 5.
- **Escort a repair.** The owner's tender is a hull on a route that ends at
  the buoy (a route may end at any body in `sys.byId`,
  `generate.js:1780-1789`, and such hulls ride in `sys.patrols`). At a
  front it can be attacked on the way; escorting it in is a contract of the
  existing escort kind. This is the last piece of stage 5 and can be left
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
  `not sent to "Wren" — cut at Beta Kaaq till day 1,852 — buoy lost, the war for Beta Kaaq`
  (a span the worth rule really makes, on manifest; *found 2026-12-29 by a
  check:* the draft's example named a war the worth rule does not fight)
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
| `G.warsWorthFrom` (stage 4) | a whole number of months, 0 or more: the last month whose wars are picked by the ore rule | absent: the loader assigns `floor(G.t / MONTH)` | not a number, negative or fractional: as absent |

`G.buoys` joins the saved keys beside `milsats` (`src/save.js:728-730, 848,
1398`). `G.relaysGone` is not saved and is not read any more. War spans, the
route and the net stamp are never saved. `G.warsWorthFrom` is saved beside
`warDeeds` (`src/save.js:616, 851, 1331`): a new career writes 0, the loader
assigns it on every load after `G.t` is restored, `blank` clears it, and it
is the only thing about the worth rule that is stored (section 5a, "An
existing career", has why each of those is as it is). The worth of every star,
the wars and their stars are worked out again from the seed each time.

**An existing save.** Nothing is rewritten. On load: a ship at a star with no
node, or with no chain to the player, is out of reach and her row says
why; orders already on the wire land; no cut letters are written for what was
already so. A player who saved at an unclaimed star loads with a radio
that reaches only that system, and the first line the set shows says so.

*Ruled 2026-12-29: an existing save and the wars.* Every war that has begun,
finished or still running, keeps its star, its dates and its result; the
star chart shows the same past. The first war that falls due after the load
is picked by worth (section 5a, "An existing career"). The buoys that fall
in a running war are that war's, round the star it already has.

*Found 2026-12-29 by a check:* three ways a past is read again, none with a
cheap cure inside "additive, version 6", so each is said here.

- A spoiled field gets the load month (above).
- A career begun under worth, opened and saved by an older build, has lost
  the field. The older build shows the ore rule's history, as it would have
  anyway; loaded again by the new build the career gets its load month, and
  its past up to then is the ore rule's.
- Two saves of one old career, first loaded in different months, get
  different switch months and from then on are different histories. Each
  is steady in itself: once a save has been loaded and saved again it
  carries its month.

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
- **War spans:** one pass over the wars (28 at most in thirteen years, on ten
  seeds under the worth rule) and the claimed
  stars near each, cached on the war history's own career key
  (`src/wars.js:209-221`; a bribe or a deed changes the key).
- **The cold war history.** The first `Wars.summaries` in a galaxy generates
  every star (`src/warstory.js:41`). Today the galaxy map pays that. Stage 5
  must not let the first radio call pay it: it is warmed where the map warms
  it or behind the load. *Found 2026-12-29 by a check:* a cold history to
  year 13 took 2.5 to 3.4 s over two runs on a cloud machine, so `warSpans` is never
  called cold from a draw path or a radio call. No war begins before year
  1.3 on any measured seed, which is room, not an excuse.
- **The worth** (*ruled 2026-12-29;* stage 4). It rides the cold pass above
  and adds no second generation of anything. *Found 2026-12-29 by a check,*
  timed again in a fresh process with the generator warm, three runs on
  three seeds on a cloud machine: the cold `Wars.summaries` takes 2.35 to
  3.07 s as it is and 2.58 to 3.12 s with the worth (the amendment's own
  runs: 2.3 to 3.2 and 2.5 to 3.6), which is inside the run-to-run spread
  of either. The new work that can be timed alone: the fissile ground of
  the 284 to 290 unclaimed systems, 13 to 20 ms a galaxy, once; the shares
  and the doors, 2.4 to 5.6 ms, once. A history to year 15, warm, is 4.5 to
  7.5 ms today and 6.2 to 10.7 ms under worth; to year 40, 10.4 to 19.3 and
  15.8 to 27.5 ms. A history is built again from month 1 each time a later
  month is asked for (`src/wars.js:389` on), today and after, so the warm
  figure is paid once a game month and not once a career. Nothing is added
  per frame or per tick: the worth is cached with the summaries, per
  galaxy, and never changes.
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
   *Found 2026-12-29 by a check of the stage 1 plan:* the pin is therefore
   recorded after that look and on the owner's word, not by the session that
   builds the stage (section 1, the note of that date, says what recording
   it takes in).
2. **Routing: reach and delay.** `RELAY_LY` 12, `route`, `carries`,
   `netStamp`, every contact routed, refusals, `HOP_LAG_S`, the com-sat
   callable, held letters, the reach probe in `tools/`. No buoy is ever gone
   yet, so what changes is reach from unclaimed stars and to the stars off
   the main chain, and the delays. The stage also amends what it supersedes:
   the comment at `src/radio.js:2309-2311`, a dated note at the amendment in
   the 2026-12-19 radio design, and goal 3 of the Trade design.
3. **The Trade order by radio and group rows.** Section 8. It does not wait
   for a follow order.
4. **Where wars are fought: worth.** *Ruled 2026-12-29; a stage of its own.*
   Section 5a: the worth read in `Wars.summaries`, the pick, strength by
   worth, the floor, `G.warsWorthFrom`, `Wars.worthOf`, the second pin
   (section 12). *Found 2026-12-29 by a check:* the amendment said
   `src/wars.js` alone. The files are `src/wars.js`; `src/save.js` (the
   field saved, shape-checked, assigned on load, cleared by `blank`); the
   place a new career is begun; `src/warstory.js` (the old wars take the
   career, and the words that say what a war is over);
   `tools/pin-wars.cjs` and `tools/measure-warstory.cjs`; and
   `test/wars.test.js`, `test/warstory.test.js` and
   `test/saveroundtrip.test.js`. The star chart is not touched. The stage
   touches no buoy, no radio and no route, and nothing in stages 1 to 3
   depends on it, so it may be built beside them or before them. It must
   land **before stage 5**, for three reasons: the sieges of stage 5 are at
   the stars this stage picks; the stage 5 guesses (how long a buoy is
   gone, what a core pays) are measured against these wars, not the ore
   rule's; and the worth pin should be recorded in a stage that changes
   nothing else. It ends with the three before-and-after tables of the
   appendix run again from the repo's own code.
5. **War and destruction.** `nodeState` with `'gone'`, `Buoys.warSpans` with
   raids by worth, `G.buoys`, the hull and the crime, replacement, the map
   mark, the core contract, the relay's war answer; the tender and its
   escort last.
6. **The system channel and distress.** Section 7.

*Ruled 2026-12-29:* the stages were five and are six. What was stage 4 is
stage 5 and what was stage 5 is stage 6, here and wherever a stage is named
in this document.

Stage 2 is the one that changes how the radio plays for everybody, on the day
it lands, with no war needed. It should not ship without the owner having
seen owner items 1 to 4, 6 and 7. Stage 4 changes the war history of every
new career and the future of every saved one. It should not ship without her
having seen owner item 5, all of it, and the appendix.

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
4. Worth (*ruled 2026-12-29*): the worth of every claimed star of a seed
   sums to 1,000 within 1e-6 on the ten seeds (a hand-built galaxy that
   lacks an ingredient sums to less) and is the same on a second build of
   the galaxy; a hand-built galaxy of six stars in which each ingredient in
   turn decides the pick; a tie goes to the lower star number; the halving
   (a star fought over once is picked again only when its halved pull still
   leads); no capital of a lawful power, no pirate hold and no star with a
   war running is ever the contested star, on ten seeds and thirteen years;
   no star sees more than three wars in thirteen years (two is the most
   measured); an empire at its floor is not attacked and still attacks, a
   war running when it gets there runs on, and pirate holds count on
   neither side of the floor; the first war of each of the ten seeds is in
   the month the ore pin has it; strength by worth lies between half and
   twice the star count; a bare career gives today's history (the existing
   pin, untouched) and a career with the field at 0 gives the second pin;
   the switch (below); `Wars.worthOf` answers for a claimed and an
   unclaimed star and gives nothing for a magnetar; the history asked in
   steps equals the history asked at once.
5. War: `warSpans` is the same for the same seed, clock and deeds, and
   different deeds change it only through the wars; the contested star is
   gone inside its dates; a route through it is refused naming it; the
   player's kill writes `G.buoys`, is a crime, and is undone by a core or by
   time; a core inside a war span ends that span and not an overlapping
   one; no core contract is offered to her for her own kill; the flag
   reader answers `star.factionId` for a Syndicate star and for a conquered
   one, and the holder reader answers the conqueror, and the minor power
   again once its own empire has the star back; no hold's buoy is raided;
   a buoy gone and out of fuel reads `'gone'` and comes back lit; the core
   contract is on the board in the system whose buoy is gone; the relay at
   a contested star says so; a damaged
   buoy mends; nothing here is saved but `G.buoys`; the worthiest candidate
   of a war is raided at 0.75 and the least at 0.25, and a lone candidate
   at 0.5.
6. Distress: a free ship in system answers and comes; a trading one answers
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
- `test/comsats.test.js:194-196` sets `G.relaysGone` (stage 5). Instead:
  `G.buoys` with `dead`, and a war span, each give `'gone'`.
- `test/comsats.test.js:243-258` (hubs and `SAT_HOPS`): the rule stands;
  counts change.
- `tools/probe-relays.js:55-63` writes `G.relaysGone` (stage 5): moves to
  `G.buoys`. `tools/probe-comsats.js` walks the chain and is read in stage 2.
- `test/universe-pin.test.js`: passes, lists the added ids, then the pin is
  recorded again.
- `test/milsats.test.js`, `test/wars.test.js`, `test/warstory.test.js`,
  `test/islands.test.js`: must pass unchanged in stages 1 to 3, 5 and 6. If
  one does not, the buoy has leaked into a list it was kept out of, and that
  is a bug in stage 1, not a test to update. *Ruled 2026-12-29:* stage 4 is
  the one stage that changes the two war tests, in the ways listed next.

**What stage 4 moves, and how** (*ruled 2026-12-29*). Found by running the
single test files against the prototype (the game's `wars.js` patched at
load, outside the repo) and by grep of `src`, `test` and `tools` for `Wars`,
`targetOf` and `wars-pin`.

- **`test/wars-pin.json` does not move.** *Found 2026-12-29 by a check, and
  changed:* the amendment copied this file to a second name and recorded it
  again. There is no need. The tool and the test read each history with a
  bare career (`tools/pin-wars.cjs:37-39`), and to the engine a career with
  no `G.warsWorthFrom` is the ore rule for every month (section 5a). So
  the file and its test stand byte for byte, and from stage 4 on they are
  the proof that an existing career's past cannot move, which is the test
  the wars-with-faces design asked for. It holds only while a war's record
  and a quarter's stats row gain no new key, because the pin hashes the
  JSON of both the wars and `h.stats`: the builder stores neither the
  strength nor the rule on a record. Checked on the prototype: with the
  rule off, the ten histories are the repo engine's line for line.
- **A second pin, `test/wars-pin-worth.json`, is recorded,** with the field
  at 0, by a flag the tool gains, in a commit of its own. What its reviewer
  should expect, as measured: in thirteen years the wars number 27, 26, 18,
  27, 17, 26, 25, 18, 17, 26 under ore and 26, 27, 17, 28, 18, 26, 25, 18,
  17, 27 under worth (kawartha, driftwood, manifest, beaverton, alpha,
  halden, orrery, tallyman, sydorai, wren). Not one line of the ore pin
  survives on any seed. Three wars keep their id, their dates and their
  result (one each on driftwood, tallyman and sydorai), and their odds
  still move because strength is by worth: tallyman's `gf1>s27@17` goes
  from 0.472050 to 0.461185. The quarterly stats part from the ore pin's
  between quarter 6 and quarter 13 of 52, as soon as another star changes
  hands.
- **It is reviewed as a table, not as hashes.** The tool gains a `--compare`
  that prints, for each seed, both pins side by side: wars, the month of
  the first, stars fought over, most wars over one star, each empire's
  wins, the least and greatest odds, and the stars each holds at year 13.
  The reviewer checks the table against the eleven-seed table of section 5a
  and the bounds in test 4 above, and reads the kawartha, ontario and
  manifest wars one by one against the appendix. The header's warning
  stands: a pin is recorded only on purpose, and this is the purpose, dated.
- **`test/wars.test.js` and `test/warstory.test.js` build bare careers,**
  so under the rule for an absent field they run the ore rule and pass as
  they are. Run against the prototype with worth forced on for every
  career, 51 of 53 and 98 of 99 passed, and the three that failed say what
  the worth cases stage 4 adds beside them, with the field at 0, must do
  differently: `war for war, on ten seeds, thirteen years` reads the second
  pin; `a new deed is a new history without anybody resetting the cache`
  hangs its deed on a war found in the history it is given, not on a date
  from the ore rule's kawartha; `and the war is called by its number`
  asserts the name for the count it finds, since under worth a star has two
  wars at most in the years it reads, three with the old war.
- **`test/saveroundtrip.test.js`** (82 checks) passes untouched against the
  prototype and gains the field: kept through a save; 0 in a new career; an
  old save loaded straight after a new career gets its load month and not
  the 0; a new career begun after an old save was loaded gets 0; a spoiled
  value gets the load month; a value later than the present month is kept.
  `test/growth.test.js` passes too, and that says nothing: it names `Wars`
  only in a comment (*found 2026-12-29 by a check*).
- **A switch test, new.** For each of the first 180 load months on three
  seeds the wars begun by that month are the same to the byte. A career
  saved in a month with two wars running (kawartha, month 34): each ends on
  its date with its result, and the next war that falls due is the worth
  rule's. A war due before the load and put off past it by a deed is the
  same war after the load.
- **`tools/measure-warstory.cjs`** calls `Wars.targetOf` and reports the
  stories' figures; it is run again and its figures in the wars-with-faces
  design are dated.
- **Readers of a war in `src`.** One today: the star chart
  (`src/screens.js:12900` on), which draws the war cross, the taken star
  and the LAST WAR line from `Wars.history`. It shows other stars, and for
  the first time a war may be on her own sheet in the first years. Its
  words need no change. `src/warstory.js` is built and not wired to
  anything; what it would say changes in three places, listed under "What
  this changes in designs already agreed".
- **Everything else that might read a war reads none, before and after:**
  pirate raids and aggression, patrols and their routes, defence platforms
  (`src/milsats.js` reads `star.factionId`, never `Wars.ownerAt`), missions,
  rumours, the relay's war answer (always that no fighting is reported,
  until stage 5 feeds it), prices and the economy. `src/houses.js` and `src/save.js` name `Wars` only
  for the record of deeds. So nothing in those systems is different on the
  day stage 4 lands, and a taken star still flies its seed's flag everywhere
  but the chart, as today. That gap is older than this design and is not
  closed by it.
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
  stages 2 and 6, the out-of-reach words at 760 px and the System channel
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
- Stage 5: `test/doctrine.test.js`, `test/seams.test.js` load `milsats`;
  read for what a new `Buoys` module and a new saved key owe them.
- Stage 6: `test/messages.test.js`, `test/rescue.test.js` (the distress
  call's responders).

## For the owner to check

Every question that is hers, most consequential first. Each is answered here
by the design so the work is not blocked, and each answer is the design's,
not hers, until she rules.

**Decided since the first draft.** On 2026-12-29 the owner ruled on what was
item 5: what a system holds (fissiles, AI cores, a part of an economy that
supports taking more) makes it a focal point of conflict, and that is the
rule that decides where every war is fought, not only for which buoys are cut.
It is recorded as decision 5 at the head of this document and carried out
in section 5a. It is no longer a question. What follows under item 5 is
what the design had to decide in order to carry it out, and each of those is
still hers to overrule.

1. **Links are 12 ly, not her 8 ly of 2026-11-19.** If wrong: at 8 ly the start
   reaches 58 of 220 claimed stars and no war can cut anything; at 10 ly the
   net is more fragile but one capital is off it and the war rule cuts her
   home off on a fifth of days on her own seed (measured under the ore
   rule's wars; not measured again under worth).
2. **At an unclaimed star with no com-sat of hers, the radio reaches nobody
   outside the system, and that includes calling a ship to her.** If wrong:
   exploring some 290 of 512 stars means silence from the fleet and no
   rescue by her own ships, where today it means nothing. The two ways out:
   let a come-to-me order alone go from a star with no buoy to a ship within
   one link, or let a fitted set be a link end, which lets ships talk past
   a cut.
3. **A system that merits a relay is read as one claimed by a power, and the station type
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
5. **How the ruling of 2026-12-29 is carried out** (section 5a). The ruling
   is hers and is decided. These are the design's calls under it, the ones
   that change most first. Items a, b, e, g, i, m and n were added or
   changed on 2026-12-29 by the checks of the amended rule.
   - *a. Her home region sees war, and the start is not sheltered.* On her
     own seed no war comes within 26 ly of the start in fifteen years
     today; under worth three are fought within 16 ly and fifteen within
     30, the nearest at 7.9 ly, and her own buoy is raided once (40 days
     with no radio out of the system). On two of the eleven seeds measured
     the start itself is besieged, and on one of them taken, in year 18. The
     design's answer: no shelter, because the ruling is a general rule. If
     wrong, the cheap answer is that the start is never the contested star
     (it changes nothing on her seed, ontario or manifest); sheltering the
     region for some years is a rule the design has not written.
   - *b. A star once taken mostly stays taken.* In thirty years 34 / 23 /
     20 stars change hands and 4 / 1 / 1 come back; today fewer are taken
     (18 / 12 / 10) and on the two-empire seeds about half come back (1 / 5
     / 6). PLAN.md Phase 8 asks for a map that can be flipped
     back. The design's answer: keep the rule, bounded by the floor, and
     leave taking back to the player's own work in Phase 8. If wrong: a
     star's pull is doubled for the empire that lost it (measured: wars to
     take a star back return to today's number, and a star can see three
     wars), or the halving counts only recent wars (not measured).
   - *c. A siege lasts the war.* Where a rich star is also a narrow place
     the cut is long: on manifest 17 stars for 107 days and again for 206,
     and a siege's median is 133 to 145 days. If wrong: the holder relights
     a besieged buoy after a set number of days, and the war goes on
     without the cut.
   - *d. What worth is made of, and the weights.* Fissiles made, AI cores
     made, yards, fuel, each counted once, and the unclaimed ground a star
     is the door to, counted a quarter. It is a fact of the seed and never
     runs out: a star is worth in year 40 what it was on day one. If wrong:
     the list of focal systems changes; the stars named in section 5a are
     the ones to look at.
   - *e. The door to unclaimed ground counts now, before any power can
     claim a star.* It is the largest part of the prize in 0 / 2 / 5 wars of
     thirty years, and on manifest one star is fought over twice for it.
     The design's answer: keep it at a quarter, since her ruling names an
     economy that supports taking more. If wrong: it counts nothing until
     Phase 8 lets a power claim, and the wars lean a little further toward
     fissiles and AI cores.
   - *f. Pirate holds are never fought over,* as today, and their buoys are
     not raided. 10 / 9 / 12 of the 25 worthiest stars are holds, so on her
     seed the wars reach 4 of the top 25 where they would reach 7. If
     wrong: empires go to war over Syndicate ground, and what a hold is
     after it is taken has to be written.
   - *g. No capital of a lawful power is ever fought over,* an empire's or a
     minor power's. If wrong: two capitals fall on her seed in fifteen
     years, one of them an empire's seat, and a power can lose its office.
   - *h. A star's pull halves with each war fought over it,* for the whole
     career. No star sees more than two wars in fifteen years, where today
     one sees eight, and the fighting works down the list as the decades
     pass. If wrong: at 0.7 a star sees three and the stories' "third war
     for" a place comes back, over fewer stars.
   - *i. An empire at two thirds of the stars it can lose is not attacked.*
     It never binds in fifteen years. Without it one empire on her seed is
     at 39% by year 40. With it that empire stops at 35 or 36 of 54, and
     from year 21 her seed has fewer wars (70 in forty years against 87)
     because the others have nobody to declare on and rest for up to five
     years. If wrong: no floor and a power ground down slowly, or a floor
     with some other outlet for the idle empires, not designed.
   - *j. A power is stronger for what it holds,* each star counting between
     half and twice. It moves a war's odds by 0.04 at most. If wrong:
     strength stays a count of stars and one result in eleven seeds changes
     back.
   - *k. A win does not hasten the next war.* The rest year stands. If
     wrong: a rule for pressing on was measured, and an earlier form of it
     let one empire win ten wars of eleven on one seed.
   - *l. No war is fought at an unclaimed star.* Unclaimed ground counts
     only through the claimed star beside it. If wrong: powers must be able
     to claim stars, which is PLAN.md Phase 8.
   - *m. A saved career keeps its past and takes the worth rule from the
     next war that falls due.* If wrong, one of two things: old careers
     keep the ore rule for good (the saved month is written far ahead), or
     they take worth from day one and the wars on their chart are replaced.
     With it go three small costs (section 9): a spoiled field, an older
     build in between, and two saves of one career can each re-read a past.
   - *n. A taken star's buoy keeps its system's flag.* Shooting it is a
     crime with the power whose ports and platforms stand there, and only
     the contract to replace it comes from the conqueror. If wrong: the
     buoy alone in its system changes sides, and its platforms defend a
     buoy that is not theirs.
   - *o. Raids are weighted by worth,* 0.75 to 0.25, in place of the coin
     toss. A small effect. If wrong: the coin toss returns and nothing else
     changes.
   - *p. A warship yard counts as three more yards.* A guess.
   - *q. Goraq and Noven are still never cut by a war* on her seed. Worth
     does not send a war to a star that holds little. If she wants the
     narrow places fought over as such, as PLAN.md's notes on beacons lean,
     that is a second rule (a star's worth gaining from what its loss would
     cut), not measured here.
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
    hurts only her; the alternative is to leave the hull out of stage 5.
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
23. **Hull 300, mends in 10 days, core 8 t.** Guesses, each measured in stage 5.

## What this changes in designs already agreed

*Ruled 2026-12-29.* The ruling reaches into two things agreed before it: the
war engine as decided with the owner on 2026-10-18 (the header of
`src/wars.js`, and CHANGELOG.md's account of it) and the wars-with-faces
design of 2026-12-19, which holds the stories. Each place is marked here for
her, with what the design did about it. None of those documents is edited by
this one; stage 4 dates a note in each.

| what was agreed | where | what happens to it |
|---|---|---|
| A war starts from scarcity times chaos; first wars in years two to three | `src/wars.js` header, 2026-10-18; wars-with-faces non-goal "retuning when wars start" | **The rule is kept; later dates move.** The first war of all eleven seeds is in the same month. After it other stars have changed hands, so each empire's count and scarcity differ and its wars fall in other months (*found 2026-12-29 by a check;* the amendment said "kept whole"). |
| Every later war starts twelve months after the last one ends; the rest year is the truce | wars-with-faces "How it works today" and its truce | **Kept for fifteen years on eleven seeds; stretched later on two.** An empire whose only rival is at its floor waits: on kawartha 9 of 67 rests after year 21 run 20 to 61 months, on halden 2 (owner item 5i). |
| Empires go to war because they are short of ore | `src/wars.js` header; CHANGELOG.md | **Kept.** Scarcity is still the cause and the clock. |
| What they go for is ore: the richest border star in reach | `pickTarget`; CHANGELOG.md | **Replaced** by worth, for wars that fall due after `G.warsWorthFrom`. Ore still counts through fissiles; common ores and rare metals no longer draw a war. |
| No existing war may move, and a test must show the wars of today's seeds unchanged | wars-with-faces, Constraints | **Changed for new careers, kept for saved ones.** The test is kept as the ore pin and a second pin is added (section 12). With an empty list of deeds the history is no longer today's in a new career. This is the constraint her ruling overrides, and the largest thing for her to see. |
| The past is pinned: a deed changes only wars that have not ended | wars-with-faces section 8 | **Kept,** and the switch is built the same way: a dated field, never a rewrite. |
| The same stars are fought over again and again (5 to 11 a galaxy; 229 of 409 wars over a star already fought over), and a war is called the second or third war for its star | wars-with-faces "How it works today" and its battlegrounds | **Weakened.** 18 to 29 stars a galaxy in fifteen years and two wars at most over one, so "the third war for" a place needs the old war and both new ones. Owner item 5h is the dial. |
| The old war: each pair of rivals fought once before the game, over the star the engine would go for first | wars-with-faces section 3; `Wars.targetOf` | **Moves in new careers:** on kawartha the Notar Union's lost war was for Aelysh and is for Peraq, the Charter's for Rhoolm and is for Noame; on ontario Gamma Draost becomes Ishadeen; on manifest Beta Veuun becomes Veadeai and Ishostis becomes Veynx. **Unchanged in saved careers.** |
| The war is over ore, and what the star is really worth is the secret the player can survey and tell | wars-with-faces section 6, the third job; the words in `src/warstory.js` | **The words change, the job gets better.** A war is over what the star holds, and the worth is a thing with parts she can go and count. Wherever the stories say ore they say the star's largest share: its fissiles, its AI cores, its yards, its fuel, or the ground beyond it. |
| A push on the odds is capped at 0.12 | `ODDS_CAP` | **Kept.** Strength by worth moves the odds before the cap, by 0.04 at most. |
| Pirate-held stars are never a war's target | `pickTarget` | **Kept** (owner item 5f). |
| Powers should have a floor; worlds change hands as saved state, never generated state | PLAN.md Phase 8 | **Met in part:** the two-thirds floor. Nothing generated is rewritten; a taken star is still only `Wars.ownerAt`'s answer. |
| A flip must be reversible; a galaxy that can only be conquered has an end state | PLAN.md Phase 8, "The flip, and the flip back" and "Keep it reversible and bounded" | **Strained.** That passage is about the player's own flips, which this design does not build, but the principle is the map's. Under worth a taken star seldom comes back (4 / 1 / 1 of 34 / 23 / 20 in thirty years). Bounded, by the floor; not reversed (owner item 5b). |
| A comms channel that cannot be jammed is the sort of thing Phase 8's wars should be fought over | PLAN.md, the notes on beacons | **Not met, on purpose.** Worth counts what a star holds, not what its loss would cut (owner item 5q). |
| AI cores exist and may not be traded privately | LORE.md section 1 | **Agrees.** Worth counts the cores a star's ports make, which is the powers' own making; nothing here puts one in private hands. |
| A call to a system's comms sat gives that system's war news as of now | wars-with-faces, "By radio" | **Narrowed from stage 5.** A contested star's buoy is gone for most of its war, so that relay cannot be raised; the refusal names the war, and the relay's own war answer is fed for the days it can (section 6). |
| Minor powers and the Syndicate fold into the empire they operate inside | `empireOf`; the factions' hierarchy | **Kept.** A minor power's rich star is its empire's to lose, as today; its capital is not (section 5a). Taken back by its own empire, the star's buoy is the minor power's to replace again (section 6). |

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
- For stage 4: the name of the reader (`Wars.worthOf` here) and the shape of
  its record; whether the door of an unclaimed star is found by a plain
  double loop or the neighbour cache; a hand-built tie for the test of the
  lower star number; where a new career writes `G.warsWorthFrom = 0`; the
  name of the second pin and of the tool's flag for it; the layout of the
  `--compare` table.
- For stage 5: the names of the two buoy readers (`flagOf` and `holderOf`
  here); the relay's words at a contested star.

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

*Amended 2026-12-29 for the owner's ruling on where wars are fought.* The
worth rule was prototyped outside the repo by patching `src/wars.js` as it
is loaded, leaving the file untouched: with the rule switched off the
patched engine gives the game's own history war for war on three seeds and
the pinned hashes on ten, which is the check that the prototype measures the
rule and not itself. Measured on eleven seeds to fifteen and forty years.
One rule was changed by its own measurement (the floor, section 5a). The
three war tests and the save round trip were run singly against the
prototype. Not checked by anyone: the star chart with a war on the start's
own sheet, the stories' words once they name what a star holds, and any
career longer than forty years.

*Mended 2026-12-29 after two checks of the amended rule,* one of its
determinism and cost and one of the world it makes. Every finding was run
again from the prototype before anything was changed, and the checks' own
figures reproduced. Three rules were changed and everything measured again
under them: every lawful power's capital is shut, not only an empire's;
the floor counts the stars that can be fought over and is stated as what
it is, a stop on new declarations; a pirate hold's buoy is not raided. Two
calls were reversed: the existing wars pin stays as it is with a second
pin beside it, and a buoy keeps its system's flag. The saved month was
settled (what an absent field means, who writes it, which values are good,
due and not begun). One finding was set aside with its evidence: that the
engine should read an absent field as 0. That would make every bare career
a worth career, move the existing pin, and replace an old save's past
whenever the engine was asked before the loader had run; the other check
found the same hazard from the loader's side, and absent is the ore rule.
What no rule here cures is listed in section 5a under "What the rule does
not do" and put to the owner. Not checked by anyone, still: the things
listed above, the worth rule at 10 ly links, and war and fuel together.

## Stage 1 as built (2026-12-31)

The design and the stage 1 plan are of 2026-12-29, and the comments in the
code carry that date because it is the date of the decision they explain.
The stage was built on 2026-12-31, on this branch after `master` had been
merged into it (2026-12-30 and 31), from the plan
`docs/superpowers/plans/2026-12-29-ftl-link-buoy-stage-1-the-buoy.md`, its
Tasks 1 to 7. Task 8, recording the universe pin, was held through the build
and was run on 2026-12-31, after the owner had been shown the buoy and said
the pin was to be recorded (item 1 below).

Two of the owner's decisions of 2026-12-29 bear on this stage, restated
here: every star system that merits building up is to have its own FTL
relay, a link buoy designed as a kind of station; and the game is built
mostly for Electron, while 3D must still work with no GPU. Everything else
in this section is a call of this design, of the plan, or of the build.
None of it is hers, and each stays open for her to overrule.

**Nobody has seen the buoy.** No browser and no Electron was run by the
session that built it. What follows was built to the tests, and the tests
are blind to how a thing looks.

### What was built, decision by decision

The plan made thirty calls the design had left open or had got wrong for
stage 1 ("Decisions this plan made"). Each as it was actually built:

1. **The pin was not recorded.** `test/universe-pin.json` is byte for byte
   the file of 2026-11-23. The buoys are held by `test/linkbuoy.test.js`
   instead: a count in the fresh print, and a whole comparison of all 512
   kawartha systems with and without the buoy.
   *Recorded 2026-12-31, on the owner's word, after she was shown the buoy
   in Electron.* `node tools/pin-universe.js` pinned 3,731 things at epoch 6
   (3,283 before). All 3,283 keys of the old pin are in the new one with
   the same hash, except the 17 navy yards grown where they stand, which
   now hold the grown hash. The 448 new keys are 30 link buoys and 418
   things that were already there and not yet pinned: 124 stars, 271 in 10
   systems the old pin never held, and 24 ports and planets in systems it
   did hold. Nothing moved and nothing went. `test/universe-pin.test.js`
   now lists nothing added and nothing grown, and from here a buoy that
   moves or goes fails it. `LINK_BUOY`'s orbit figures, the name, the type
   and the host rule are therefore no longer free to change without a
   save version bump.
2. **The look was not taken.** The stage ends with a probe,
   `tools/probe-linkbuoy.js`, and the request under "The look, asked of the
   owner" below.
3. **The main-port rule lives in the generator** as `Gen.mainPort(sys)`, and
   the uplink fuel contract in `src/missions.js` reads it. The contract no
   longer asks `Combat.fleetPort`: the rule tells a fleet port from `p.fleet`
   and the carrier role.
4. **A star is claimed, to the generator, when** `opts.faction &&
   !opts.empty && !opts.noBuoy`. A bare `generateSystem(seed)` has no buoy,
   and a magnetar handed a faction has none.
5. **The wars build without a buoy:** `noBuoy: true` on the one build in
   `src/wars.js`.
6. **One body through the game's doors, not through every option.** Finding
   a black site (`reveal`), `noFab`, and building with no lanes, workers or
   escorts move no buoy. `noBlackSites` moves Belolm's and `noResorts`
   Draost's (both ontario), and the test names exactly those two.
7. **Its orbit is not kept clear of the ports' orbits.** It is 14 host radii,
   or `max(3 radii, 0.4 Hill)` where 14 will not fit, and nothing more.
8. **It is drawn and labelled inside 25,000 km** (`BUOY_MARK_KM` in
   `src/main.js`), at any range when it is the lock or what the camera
   tracks, and on the map once it stands 12 px clear of its world's dot.
   Otherwise the 3D view draws nothing of it.
   Corrected 2026-12-31 after the look in Electron: the name used to stop
   when the mesh reached 3 px (about 13 km off in a 1440-wide window),
   which left a few dark pixels and no name until about 1.5 km. The name
   now stays until the mast spans 36 px (`BUOY_NAME_PX`, about 1.1 km),
   and the mark stays over the mesh while it is under 12 px
   (`BUOY_MARK_PX`).
9. **A speed can be held against it:** the buoy is added by hand to the one
   walk in `pickSpeedRef`, which is over `sys.ports`.
10. **It witnesses nothing:** `witnessNear` in `src/combat.js` skips it.
11. **Its COMMS contact is of kind `'buoy'`,** with one disabled option, `No
    desk on a link buoy`, whose note repeats its row. Enter says its name
    and its row: `Mirven link buoy  —  FTL link buoy  ·  LIT`.
12. **`Link buoy`, bare, inside one system:** the nav list, the bodies page,
    the focus line, the lock's box on the glass, the NAV page, `Alongside`,
    `SET SPEED ... against`, the aft view. `<Star> link buoy`, composed from
    `G.here` by `Comsats.buoyName`, on the COMMS row, in the hail, on the
    label in space and on the map, and in the fuel contract.
13. **Four passes draw it as any station, untouched:** its orbit ring on the
    map, a green dot in the aft view, on the second scope and on the radar.
14. **The mesh** (`buoyMesh` in `src/main.js`): a mast along the line from
    the host world, a dish on the outward end, four radiator panels in a
    cross near the foot, a lamp at the foot. Lit and dark are one shape and
    differ only in the lamp's colour (`#7dffb0` lit, `#2a2f36` out). The
    wreck is the mast and two panels, no dish and no lamp, and turns once in
    90 game seconds about a fixed axis, from the clock alone. It is queued
    to the GL layer when that is live and painted by `Render.paintMesh` when
    it is not.
15. **The state and its words are in `src/comsats.js`:** `buoyState`,
    `buoyName`, `buoyWho`, `buoyFlag`, `buoyRow`. There is no `Buoys` module.
16. **The `DESTROYED` words and the wreck mesh exist,** and nothing in play
    reaches them. `buoyWho('gone')` with no day prints `FTL link buoy  ·
    DESTROYED`.
17. **The intercept treats it as a station** (its rails keep `kind:
    'station'`); only the `T docks from here` hint is withheld beside one.
18. **Of the wing's three lines only `nearestBody` skips a buoy.**
19. **The COMMS preselection of the docked port's row has no filter.**
20. **Three marks in `src/icons.js`** (`buoy`, `buoy-down`, `buoy-gone`: the
    relay's shape on a mast with a foot bar), the COMMS glyph following the
    state, and a scope shape `mast` (an upright with a dot on top).
21. **A locked buoy's label in space is left to the box on the glass**
    (`holoNames`), and its label's priority is a belt's, 3, so its world's
    own label wins a clash.
22. **The com-sat row and the RELAY page say "link buoy".** The radio's
    dark-uplink sentence in `src/radio.js` is untouched.
23. **The contract reads `4t RTG fuel for the <Star> link buoy, to <port>`,**
    with no space in `4t`, then ` - the price chain is BROKEN here` or ` - it
    fails in <N> days`.
24. **`sys.buoy` is absent, not null,** where there is no buoy.
25. **The three draws** (`m0`, `inc`, `lan`, from `base.fork('linkbuoy')`)
    **are taken before the host is looked for.**
26. **`dug` and `playerStation` ports are excluded in `Gen.mainPort`.**
27. **Three lines no key reaches are held by a test that reads the source:**
    the start host's walk, the home station's filter, and the refusal inside
    `startAutodock`.
28. **`test/twilight.test.js` builds without a buoy** in both of its builds.
29. **`test/linkbuoy.test.js` is in the `economy` group and
    `test/linkbuoyplay.test.js` in `view`.**
30. **`tools/probe-linkbuoy.js` is committed, and `tools/electron-probe.cjs`
    reads `PROBE_ARGS`.**

One call the build added, recorded in its ledger: `Comsats.buoyWho('down')`
asked with no day prints `FTL link buoy  ·  DARK - on reserve, no desk` and
leaves the tender clause off. `buoyRow` always supplies the day, so this
only guards a caller that passes none, and no test holds that form.

### The measured figures the tests hold

kawartha / ontario / manifest, held by `test/linkbuoy.test.js`:

- 221 / 216 / 222 claimed stars, each with exactly one buoy; no unclaimed
  system has one.
- The innermost-planet fallback is taken 0 / 0 / 0 times in a generated
  system on these three seeds (not on every seed: see Beta Noynx below,
  added 2026-12-31). It is held on a system built by hand, whose every
  market is classified, and on Beta Noynx (seed `tut-3`) as generated: the
  buoy stands over the innermost planet there and no fuel contract is
  posted.
- The lowest orbit is 7.96 / 5.87 / 6.43 host radii; none is under 3.
- The contract's port is the one it named before in every system but one:
  Belolm (ontario), where it named the classified naval berth Terminus
  Downport and now names Lowgate Landing.
- Finding a black site moves no buoy, on 39 / 22 / 21 sites.
- The main port is on a moon in 7 systems and in a hold where no port wears
  civilian livery in 54 (kawartha); contract and buoy share a planet in all
  of them.
- The nearest a buoy comes to the orbit of a station of its own world is
  86.7 km clear of that station's hull (Lantern Relay, Gamma Sefran,
  kawartha).
- All 512 kawartha systems are the same, whole, with the buoy taken back
  out: ports, traffic, lanes, workers, relays, platforms, every hull's
  place, the host world's survey.
- In the pin's fresh print 30 sampled claimed systems have exactly one
  `b:<host>lb` line each, none is a `p:` line, and nothing the pin holds has
  moved or gone.
- The start, Mirven (kawartha, `b1lb` over Mirven I at 14.00 radii), is dark
  from day 499 to day 565.
- On kawartha 7 host worlds have nothing in orbit but the buoy.

Run singly on 2026-12-31, each with 0 failed: `test/linkbuoy.test.js` (78
passed), `test/linkbuoyplay.test.js` (44), and the single files the plan's
Task 6 lists, among them `test/universe-pin.test.js`, `test/wars.test.js`
(which holds the engine to `test/wars-pin.json` on ten seeds),
`test/milsats.test.js`, `test/warstory.test.js`, `test/islands.test.js`,
`test/comsats.test.js` and `test/textoverlap.test.js`. `npm run lint` is
clean.

### What of the design was not built as written, and why

- **The pin was not recorded** (section 1 says stage 1 records it once).
  It is older than the design knew and recording it freezes 418 things that
  are not this work's. It waits for the owner's look and her word (the
  plan's Task 8). *Recorded 2026-12-31 on her word; see item 1 under "What
  was built".*
- **The stage does not end with a look in Electron with the GPU disabled**
  (section 1, "What you see"). The Constraints forbid a browser to an agent
  session, so it ends with the probe and the request below.
- **`main.js:5266` and `6987` were given no filter.** The first is the COMMS
  page preselecting the docked port's row, not a dock-candidate walk; the
  second names the intercept's kind, which stays a station's so that the
  stand-off and every other branch on that word are unchanged.
- **Two of the three wing lines were given no filter.** With `nearestBody`
  skipping a buoy no caller hands `orbitOf` or `orbitRadiusKm` one.
- **The speed hold was changed, where section 1 first said "kept".** Its
  walk is over `sys.ports`; the buoy is added to it by hand.
- **The `DESTROYED` row is drawn only from the legacy mark set by hand**
  (`G.relaysGone`, which nothing in play writes), once, in
  `test/textoverlap.test.js`. It carries no replacement day, because
  nothing yet schedules one.
- **The scope's `mast` shape is held by no test, and the three marks only
  so far as that each draws in strokes.** What they look like is unheld.
- **`<N> t RTG fuel` is written `4t`,** the board's own form.
- **The contract's last clause is not readable on the board's row, so the
  long form says it too** (found by the whole-branch review, 2026-12-31).
  Section 1 fixes the headline, which runs 76 to about 98 characters; the
  row holds about 60 at 1280 wide and 19 at 760, so ` - the price chain is
  BROKEN here` and ` - it fails in <N> days` were cut at every size. The
  headline is kept as section 1 writes it. The fact is also a sentence of
  the long form behind DETAILS, which wraps: `The <Star> link buoy is DARK:
  the price chain is broken here until it is fuelled.` and `The <Star> link
  buoy runs out of fuel in <N> days, and the price chain breaks here when
  it does.` Held as drawn at 1280 and 760 by `test/textoverlap.test.js`,
  with the com-sat row's dark line, which the channel pane already wrapped.
  Putting the state first in a shorter headline was the review's other
  remedy; it was not taken because it rewrites words section 1 fixes, and
  no headline fits 19 characters. With it the board gained a rule of its
  own: an open DETAILS pane moves the board up until it is clear of the
  foot.
- **"The innermost-planet fallback is taken 0 / 0 / 0 times" is true of
  the three seeds and not of the generator** (the same review). A
  restricted star whose every market wears navy or Syndicate livery has
  all of them classified, so it has no main port: Beta Noynx on seed
  `tut-3` and Unranai on seed `x2`, two in nine other seeds. There the
  buoy stands over the innermost planet and no fuel contract is posted,
  as section 1 says for a system with no such port; before stage 1 such a
  system got the contract, to a classified berth, so a lapse there can now
  only be waited out. The rule is kept as designed and is held on Beta
  Noynx as generated (`test/linkbuoy.test.js`). Whether such a system
  should name one of its standing classified berths (`classified.host`,
  which no `reveal` gates) is a design question for the owner.
- **The NAV page's flag** is read by `Comsats.buoyFlag`, which is
  `star.factionId`; the flag reader of section 6 is a later stage's, and
  this is the one line it takes over.

### What was not run here

- Any browser, and Electron.
- `tools/probe-linkbuoy.js` through Electron, and `tools/electron-probe.cjs`
  with `PROBE_ARGS`. The probe's text was run once as a function body under
  `test/headless-boot.js`, with its `shot` and `wait` each drawing one
  stubbed frame and its keys handed to the boot's key reader: it returned
  its twelve lines (`state up`, `down` and `gone` as the names say; `Mirven
  link buoy / FTL link buoy  ·  LIT`; `... DARK - on reserve, no desk;
  tender due day 565`) and threw nothing. That checks the script, not the
  look, and it did not ask a real page for its renderer.
- The whole test groups (`node tools/run-tests.js <group>`). The files were
  run one at a time. The groups are for the target machine.
- The pin tool, `tools/pin-universe.js`.

### The pin, in plain figures

Recorded 2026-11-23 and not since. Against it `test/universe-pin.test.js`
prints `added since the pin: 177` and `grown: 17`, with nothing moved and
nothing gone, and passes (5 passed). Before any buoy it printed 148 added;
29 of the 177 are buoys. The comparison passes over a system the pin does
not hold, which is why it shows 29 of the 30 sampled buoys.

Recording it now would take in 448 new things, of which 30 are buoys. The
other 418 are 124 stars, 10 whole systems the pin never held, and 24 bodies
in systems it did hold; and 17 yards would be frozen at the size they have
since grown to. Until it is recorded, a change that moved a buoy's orbit or
host while keeping the measured figures above would pass the pin test as
an addition. Once it is recorded, changing the buoy's radius, orbit, name,
type or host moves 30 pinned lines on purpose.

### For the owner to check

What was built, the other reading, and what a change would take.

1. **The mesh and its three marks.** Built: mast, dish outward, four panels,
   one lamp at the foot, steady; the relay's shape on a mast as the mark,
   hollow and slashed when dark, dashed with drifting wings when gone. The
   other reading: any other shape within "mast, dish, four panels, one
   lamp", a lamp that blinks, a mark less like a relay's. To change: one
   function for the mesh, one case each for the marks; the pin hashes none
   of it.
2. **The label's range, and the lock's box.** Built: a mark and `<Star> link
   buoy` inside 25,000 km, nothing beyond unless locked or tracked; locked
   in the cockpit, the box on the glass reads `Link buoy` and no second
   label is drawn, so `<Star> link buoy` is nowhere on that view. The other
   reading: marked from across the system like a station, which doubles
   every main world's label; or the box carrying the star's name. To
   change: one constant for the range; the box needs `holoNames` taught the
   composed name.
3. **One disabled row on COMMS, and the hail's words.** Built: `No desk on a
   link buoy`, greyed, and Enter reads back name and state. The other
   reading: no option at all, or a hail refused as to any body with nobody
   aboard. To change: the words, in two places.
4. **The buoy is no witness.** Built: a crime near a buoy is seen by whoever
   saw it before. The other reading: a mast full of antennas reports what
   it hears, which made it a new witness in 16 of 106 systems on the
   design's prototype. To change: one condition; stage 5 already makes it
   report its own destruction.
5. **The orbit ring on the map, and the green blip on the scopes and
   radar.** Built: drawn as any station is, a teal ring 14 radii out round
   every main world and a station-green dot. The other reading: the ring is
   clutter and the dot should be the buoy's own blue. To change: one
   condition in each of the four passes.
6. **14 radii, among the ports.** Built: not spaced from the ports' orbits;
   11 / 4 / 11 buoys are within 3% of a station's orbit and the nearest is
   86.7 km clear of the hull. The other reading: kept clear as a port is,
   or further out. To change: free now, a pinned move for 30 lines once the
   pin is recorded.
7. **`Link buoy`, bare, on the in-system pages.** Built: the star's name is
   added only on COMMS, in the hail, on the label in space and in the
   contract. The other reading: `<Star> link buoy` everywhere. To change:
   the nav list, the lock's box, the NAV page and four lines of words each
   take the composed name.
8. **The pin.** Built: left as it is. The other reading: recorded now, with
   the 418 other things it takes in. To change: the plan's Task 8, on her
   word.

### The look, asked of the owner

Nobody has seen the buoy, and the stage is not done until somebody has.
The look is two commands, run on a machine with Electron installed (on
Linux put `ELECTRON_EXE=node_modules/electron/dist/electron` in front: the
probe's default is the Windows path):

```
node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>"
PROBE_ARGS="--disable-gpu" node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>-nogpu"
```

Each writes twelve pictures and prints one line for each. What to look for:

- the mast readable and rightly sized beside a relay sat or a port, the
  dish away from the world, four panels, the lamp green when lit and out
  when dark, the wreck plainly a wreck;
- with the GPU off, the same, drawn by the 2D painter (the first line the
  probe prints names the renderer the page got);
- from 2,000 km a mark and `Mirven link buoy`; from 60,000 km nothing until
  it is locked;
- no station diamond on it anywhere, and no second name beside the lock's
  box;
- the map uncluttered at its world, and whether the teal ring 14 radii out
  earns its place;
- the COMMS line whole at the window's width, lit and dark;
- any console error the probe printed.

Two questions are the owner's and are asked here: whether the look passes,
and whether the pin is to be recorded with what else that takes in, or left
as it is.

## Appendix: the wars of the first fifteen years, before and after

*Added 2026-12-29 for section 5a.* No player deeds. "Before" is the ore rule
the game has today; "after" is the worth rule as section 5a has it. A row is
one war: its years, who attacked whom, the contested star (and which war
over that star it is), whether the star was taken or held and the attacker's
chance of winning, the star's rank by worth among the claimed stars with its
worth in thousandths, what its ports make in tonnes a day with its count of
yards (a warship yard counting three more) and the unclaimed stars it is
the door to ("gate to" in the rows), and its distance from the start. Run
from the game's own modules with `src/wars.js` patched at load; stage 4 runs
them again from the repo. *Found 2026-12-29 by a check:* the "after" tables
were run again under the rule as mended. Kawartha's differs in three rows
near the end, ontario's in none, and manifest's from year 5 on, where a
minor power's capital is no longer fought over.

### kawartha (start Mirven, Thalun Council)

**Before (today's rule)**: 30 wars over 14 stars.

| years | attacker > defender | star | result | worth rank (per mille) | holds (t/day) | ly from start |
|---|---|---|---|---|---|---|
| 1.33-1.58 | Mirysh Charter > Notar Union | Rhoolm | taken 0.50 | 82 (4.9) | fis 5, AI 188, yards 0, H2 1388, milfuel 27 | 28.2 |
| 1.92-2.42 | Thalun Council > Notar Union | Noame | taken 0.58 | 56 (5.7) | fis 9, AI 147, yards 4, H2 526, milfuel 12 | 44.7 |
| 2.58-2.92 | Mirysh Charter > Notar Union | Delta Aelaq | held 0.51 | 95 (4.5) | fis 66, AI 0, yards 3, H2 949, milfuel 14 | 61.8 |
| 2.75-3.17 | Notar Union > Thalun Council | Aelysh | held 0.51 | 45 (6.1) | fis 208, AI 39, yards 3, H2 618, milfuel 0 | 26.5 |
| 3.42-3.75 | Thalun Council > Notar Union | Perostai | held 0.55 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 3.92-4.25 | Mirysh Charter > Notar Union | Perostai (war 2) | taken 0.50 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 4.17-4.58 | Notar Union > Thalun Council | Aelysh (war 2) | held 0.55 | 45 (6.1) | fis 208, AI 39, yards 3, H2 618, milfuel 0 | 26.5 |
| 4.75-5.08 | Thalun Council > Notar Union | Taolmai | taken 0.56 | 149 (3.3) | fis 174, AI 0, yards 1, H2 203, milfuel 0 | 57.3 |
| 5.25-5.42 | Mirysh Charter > Notar Union | Drauuna | held 0.55 | 17 (7.4) | fis 128, AI 334, yards 2, H2 61, milfuel 0 | 60.9 |
| 5.58-6.00 | Notar Union > Thalun Council | Taolmai (war 2) | held 0.51 | 149 (3.3) | fis 174, AI 0, yards 1, H2 203, milfuel 0 | 57.3 |
| 6.08-6.25 | Thalun Council > Notar Union | Beta Noolm | taken 0.58 | 60 (5.5) | fis 106, AI 35, yards 4, H2 19, milfuel 26 | 53.9 |
| 6.42-6.67 | Mirysh Charter > Notar Union | Drauuna (war 2) | taken 0.56 | 17 (7.4) | fis 128, AI 334, yards 2, H2 61, milfuel 0 | 60.9 |
| 7.00-7.50 | Notar Union > Mirysh Charter | Perostai (war 3) | held 0.53 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 7.25-7.50 | Thalun Council > Notar Union | Gorame | taken 0.59 | 209 (1.9) | fis 110, AI 17, yards 0, H2 108, milfuel 0 | 62.4 |
| 7.67-8.00 | Mirysh Charter > Notar Union | Aelis | held 0.56 | 193 (2.6) | fis 69, AI 0, yards 2, H2 214, milfuel 0 | 54.3 |
| 8.50-8.67 | Thalun Council > Notar Union | Beta Zuysh | taken 0.59 | 84 (4.8) | fis 53, AI 88, yards 3, H2 797, milfuel 0 | 55.3 |
| 8.50-9.00 | Notar Union > Mirysh Charter | Perostai (war 4) | taken 0.53 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 9.00-9.42 | Mirysh Charter > Notar Union | Perostai (war 5) | taken 0.55 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 9.67-10.17 | Thalun Council > Notar Union | Aelis (war 2) | taken 0.61 | 193 (2.6) | fis 69, AI 0, yards 2, H2 214, milfuel 0 | 54.3 |
| 10.00-10.42 | Notar Union > Mirysh Charter | Perostai (war 6) | taken 0.50 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 10.42-10.75 | Mirysh Charter > Notar Union | Perostai (war 7) | held 0.57 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 11.17-11.67 | Thalun Council > Notar Union | Perostai (war 8) | taken 0.62 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 11.42-11.92 | Notar Union > Thalun Council | Aelis (war 3) | held 0.47 | 193 (2.6) | fis 69, AI 0, yards 2, H2 214, milfuel 0 | 54.3 |
| 11.75-11.92 | Mirysh Charter > Notar Union | Delta Peruun | taken 0.58 | 89 (4.6) | fis 44, AI 88, yards 3, H2 10, milfuel 26 | 64.1 |
| 12.67-13.17 | Thalun Council > Notar Union | Delta Gorame | taken 0.64 | 197 (2.4) | fis 25, AI 106, yards 1, H2 0, milfuel 0 | 64.9 |
| 12.92-13.17 | Notar Union > Thalun Council | Aelis (war 4) | taken 0.45 | 193 (2.6) | fis 69, AI 0, yards 2, H2 214, milfuel 0 | 54.3 |
| 12.92-13.25 | Mirysh Charter > Notar Union | Beta Ishran | held 0.58 | 212 (1.8) | fis 113, AI 0, yards 0, H2 170, milfuel 0 | 51 |
| 14.17-14.33 | Thalun Council > Notar Union | Aelis (war 5) | taken 0.64 | 193 (2.6) | fis 69, AI 0, yards 2, H2 214, milfuel 0 | 54.3 |
| 14.17-14.58 | Notar Union > Thalun Council | Delta Gorame (war 2) | taken 0.45 | 197 (2.4) | fis 25, AI 106, yards 1, H2 0, milfuel 0 | 64.9 |
| 14.25-14.75 | Mirysh Charter > Notar Union | Aelis (war 6) | held 0.58 | 193 (2.6) | fis 69, AI 0, yards 2, H2 214, milfuel 0 | 54.3 |

**After (worth)**: 32 wars over 28 stars.

| years | attacker > defender | star | result | worth rank (per mille) | holds (t/day) | ly from start |
|---|---|---|---|---|---|---|
| 1.33-1.58 | Mirysh Charter > Notar Union | Noame | taken 0.51 | 56 (5.7) | fis 9, AI 147, yards 4, H2 526, milfuel 12 | 44.7 |
| 1.92-2.08 | Thalun Council > Notar Union | Rhoolm | held 0.60 | 82 (4.9) | fis 5, AI 188, yards 0, H2 1388, milfuel 27 | 28.2 |
| 2.58-2.75 | Mirysh Charter > Notar Union | Drauuna | taken 0.52 | 17 (7.4) | fis 128, AI 334, yards 2, H2 61, milfuel 0 | 60.9 |
| 2.83-3.08 | Notar Union > Thalun Council | Peraq | held 0.51 | 14 (7.8) | fis 41, AI 249, yards 4, H2 715, milfuel 17 | 18.8 |
| 3.08-3.33 | Thalun Council > Notar Union | Syost | taken 0.56 | 135 (3.7) | fis 94, AI 0, yards 3, H2 347, milfuel 0 | 31.2 |
| 3.75-4.17 | Mirysh Charter > Notar Union | Rhoost | taken 0.50 | 22 (7) | fis 77, AI 237, yards 4 (warship yard), H2 250, milfuel 0 | 55.9 |
| 4.08-4.42 | Notar Union > Thalun Council | Unis | held 0.55 | 6 (10) | fis 122, AI 221, yards 4, H2 476, milfuel 22, gate to 3 | 22.2 |
| 4.33-4.83 | Thalun Council > Notar Union | Beta Sefameai | taken 0.54 | 144 (3.5) | fis 98, AI 0, yards 0, H2 1903, milfuel 0 | 32.1 |
| 5.17-5.42 | Mirysh Charter > Notar Union | Beta Noolm | taken 0.55 | 60 (5.5) | fis 106, AI 35, yards 4, H2 19, milfuel 26 | 53.9 |
| 5.42-5.67 | Notar Union > Thalun Council | Aelysh | taken 0.52 | 45 (6.1) | fis 208, AI 39, yards 3, H2 618, milfuel 0 | 26.5 |
| 5.83-6.08 | Thalun Council > Notar Union | Linosta | taken 0.57 | 118 (4) | fis 125, AI 76, yards 1, H2 601, milfuel 0 | 34.3 |
| 6.42-6.92 | Mirysh Charter > Notar Union | Ishuunis | held 0.56 | 52 (5.8) | fis 57, AI 180, yards 1, H2 1817, milfuel 0 | 49.8 |
| 6.67-7.08 | Notar Union > Thalun Council | Ishost | taken 0.52 | 40 (6.3) | fis 88, AI 290, yards 2, H2 44, milfuel 0 | 23.3 |
| 7.08-7.25 | Thalun Council > Notar Union | Aelysh (war 2) | taken 0.57 | 45 (6.1) | fis 208, AI 39, yards 3, H2 618, milfuel 0 | 26.5 |
| 7.92-8.17 | Mirysh Charter > Notar Union | Nooraa | taken 0.56 | 64 (5.4) | fis 119, AI 218, yards 1, H2 267, milfuel 0 | 63.4 |
| 8.08-8.58 | Notar Union > Thalun Council | Syvena | held 0.52 | 39 (6.3) | fis 56, AI 157, yards 3, H2 1354, milfuel 0 | 17.8 |
| 8.25-8.42 | Thalun Council > Notar Union | Perostai | taken 0.59 | 141 (3.6) | fis 47, AI 0, yards 3, H2 426, milfuel 14 | 35.5 |
| 9.17-9.50 | Mirysh Charter > Notar Union | Sydor | held 0.59 | 71 (5.2) | fis 96, AI 0, yards 3, H2 1675, milfuel 0 | 63.4 |
| 9.42-9.83 | Thalun Council > Notar Union | Ishost (war 2) | held 0.61 | 40 (6.3) | fis 88, AI 290, yards 2, H2 44, milfuel 0 | 23.3 |
| 9.58-9.75 | Notar Union > Thalun Council | Oruuna | taken 0.48 | 87 (4.6) | fis 62, AI 69, yards 1, H2 0, milfuel 66 | 24.4 |
| 10.50-10.92 | Mirysh Charter > Notar Union | Delta Peruun | taken 0.61 | 89 (4.6) | fis 44, AI 88, yards 3, H2 10, milfuel 26 | 64.1 |
| 10.75-11.08 | Notar Union > Thalun Council | Sefostis | taken 0.46 | 91 (4.6) | fis 101, AI 38, yards 3, H2 38, milfuel 0, gate to 1 | 26.2 |
| 10.83-11.00 | Thalun Council > Notar Union | Sefexa | taken 0.63 | 142 (3.6) | fis 45, AI 68, yards 0, H2 276, milfuel 54 | 31.2 |
| 11.92-12.08 | Mirysh Charter > Notar Union | Perven | taken 0.60 | 57 (5.6) | fis 48, AI 176, yards 0, H2 1146, milfuel 42 | 67.5 |
| 12.00-12.25 | Thalun Council > Notar Union | Rhoran | held 0.61 | 162 (3.2) | fis 75, AI 41, yards 1, H2 446, milfuel 0, gate to 1 | 30.1 |
| 12.08-12.50 | Notar Union > Thalun Council | Cyira | taken 0.48 | 35 (6.4) | fis 127, AI 144, yards 3, H2 660, milfuel 0 | 15 |
| 13.08-13.33 | Mirysh Charter > Notar Union | Zuameor | held 0.59 | 66 (5.4) | fis 102, AI 20, yards 4, H2 0, milfuel 29 | 70 |
| 13.25-13.67 | Thalun Council > Notar Union | Cyira (war 2) | held 0.58 | 35 (6.4) | fis 127, AI 144, yards 3, H2 660, milfuel 0 | 15 |
| 13.50-13.92 | Notar Union > Thalun Council | Taul | taken 0.51 | 27 (6.7) | fis 77, AI 291, yards 1, H2 0, milfuel 25, gate to 1 | 20.5 |
| 14.33-14.67 | Mirysh Charter > Notar Union | Beta Oruun | taken 0.57 | 112 (4.2) | fis 75, AI 193, yards 1, H2 10, milfuel 0 | 67 |
| 14.67-15.17 | Thalun Council > Notar Union | Taul (war 2) | taken 0.55 | 27 (6.7) | fis 77, AI 291, yards 1, H2 0, milfuel 25, gate to 1 | 20.5 |
| 14.92-15.08 | Notar Union > Thalun Council | Kauunen | held 0.54 | 30 (6.5) | fis 90, AI 150, yards 3, H2 334, milfuel 28 | 7.9 |

### ontario (start Noven, Ishor Order)

**Before (today's rule)**: 21 wars over 11 stars.

| years | attacker > defender | star | result | worth rank (per mille) | holds (t/day) | ly from start |
|---|---|---|---|---|---|---|
| 1.50-2.00 | Orax Mandate > Ishor Order | Gamma Draost | held 0.52 | 16 (8.2) | fis 42, AI 380, yards 2, H2 0, milfuel 38 | 16.1 |
| 1.83-2.08 | Ishor Order > Orax Mandate | Ordoren | taken 0.57 | 137 (3.9) | fis 109, AI 18, yards 1, H2 525, milfuel 0, gate to 1 | 40.6 |
| 3.00-3.25 | Orax Mandate > Ishor Order | Ordoren (war 2) | taken 0.55 | 137 (3.9) | fis 109, AI 18, yards 1, H2 525, milfuel 0, gate to 1 | 40.6 |
| 3.08-3.33 | Ishor Order > Orax Mandate | Beta Sefynx | held 0.55 | 166 (3) | fis 60, AI 0, yards 2, H2 584, milfuel 0 | 34.2 |
| 4.25-4.42 | Orax Mandate > Ishor Order | Linade | held 0.57 | 96 (4.6) | fis 23, AI 17, yards 4, H2 1017, milfuel 0 | 20.4 |
| 4.33-4.75 | Ishor Order > Orax Mandate | Beta Sefynx (war 2) | held 0.52 | 166 (3) | fis 60, AI 0, yards 2, H2 584, milfuel 0 | 34.2 |
| 5.42-5.92 | Orax Mandate > Ishor Order | Linade (war 2) | taken 0.57 | 96 (4.6) | fis 23, AI 17, yards 4, H2 1017, milfuel 0 | 20.4 |
| 5.75-5.92 | Ishor Order > Orax Mandate | Beta Sefynx (war 3) | held 0.52 | 166 (3) | fis 60, AI 0, yards 2, H2 584, milfuel 0 | 34.2 |
| 6.92-7.25 | Ishor Order > Orax Mandate | Linade (war 3) | held 0.49 | 96 (4.6) | fis 23, AI 17, yards 4, H2 1017, milfuel 0 | 20.4 |
| 6.92-7.17 | Orax Mandate > Ishor Order | Cyranor | taken 0.60 | 165 (3) | fis 78, AI 0, yards 1, H2 337, milfuel 0, gate to 1 | 34.5 |
| 8.17-8.58 | Orax Mandate > Ishor Order | Noadea | taken 0.60 | 75 (5.1) | fis 137, AI 0, yards 3, H2 815, milfuel 0 | 20.9 |
| 8.25-8.67 | Ishor Order > Orax Mandate | Linade (war 4) | held 0.49 | 96 (4.6) | fis 23, AI 17, yards 4, H2 1017, milfuel 0 | 20.4 |
| 9.58-9.83 | Orax Mandate > Ishor Order | Delta Tador | taken 0.61 | 181 (2.6) | fis 115, AI 15, yards 1, H2 0, milfuel 0 | 23.2 |
| 9.67-9.83 | Ishor Order > Orax Mandate | Noadea (war 2) | held 0.48 | 75 (5.1) | fis 137, AI 0, yards 3, H2 815, milfuel 0 | 20.9 |
| 10.83-11.08 | Ishor Order > Orax Mandate | Noadea (war 3) | held 0.46 | 75 (5.1) | fis 137, AI 0, yards 3, H2 815, milfuel 0 | 20.9 |
| 10.83-11.08 | Orax Mandate > Ishor Order | Noulai | taken 0.63 | 142 (3.7) | fis 120, AI 37, yards 1, H2 567, milfuel 0 | 13.5 |
| 12.08-12.50 | Ishor Order > Orax Mandate | Noulai (war 2) | taken 0.43 | 142 (3.7) | fis 120, AI 37, yards 1, H2 567, milfuel 0 | 13.5 |
| 12.08-12.50 | Orax Mandate > Ishor Order | Beta Taven | taken 0.66 | 27 (7.4) | fis 56, AI 77, yards 0, H2 2306, milfuel 72 | 12.3 |
| 13.50-14.00 | Ishor Order > Orax Mandate | Delta Tador (war 2) | held 0.45 | 181 (2.6) | fis 115, AI 15, yards 1, H2 0, milfuel 0 | 23.2 |
| 13.50-13.83 | Orax Mandate > Ishor Order | Beta Aelis | taken 0.64 | 213 (1.3) | fis 16, AI 28, yards 1, H2 28, milfuel 0 | 14 |
| 14.83-15.08 | Orax Mandate > Ishor Order | Sefolm | held 0.66 | 41 (6.4) | fis 32, AI 107, yards 0, H2 0, milfuel 0, gate to 1 | 28.6 |

**After (worth)**: 21 wars over 19 stars.

| years | attacker > defender | star | result | worth rank (per mille) | holds (t/day) | ly from start |
|---|---|---|---|---|---|---|
| 1.50-2.00 | Orax Mandate > Ishor Order | Ishadeen | taken 0.51 | 8 (9) | fis 22, AI 214, yards 4, H2 1355, milfuel 42 | 12.3 |
| 1.83-2.17 | Ishor Order > Orax Mandate | Seftar | held 0.57 | 19 (8.1) | fis 90, AI 314, yards 2, H2 121, milfuel 33 | 33.9 |
| 3.00-3.42 | Orax Mandate > Ishor Order | Noex | held 0.54 | 33 (6.9) | fis 142, AI 0, yards 7 (warship yard), H2 101, milfuel 0 | 14.5 |
| 3.17-3.50 | Ishor Order > Orax Mandate | Belolm | taken 0.54 | 5 (9.5) | fis 173, AI 15, yards 8 (warship yard), H2 380, milfuel 26 | 55.3 |
| 4.42-4.58 | Orax Mandate > Ishor Order | Belran | held 0.55 | 21 (7.6) | fis 362, AI 0, yards 3, H2 155, milfuel 0 | 16.6 |
| 4.50-4.92 | Ishor Order > Orax Mandate | Beta Aelolm | taken 0.55 | 9 (8.8) | fis 82, AI 269, yards 1, H2 1658, milfuel 35 | 57.1 |
| 5.58-6.08 | Orax Mandate > Ishor Order | Belysh | taken 0.55 | 2 (10.3) | fis 71, AI 191, yards 2, H2 1404, milfuel 39, gate to 3 | 27.8 |
| 5.92-6.08 | Ishor Order > Orax Mandate | Karan | held 0.55 | 40 (6.5) | fis 142, AI 138, yards 3, H2 404, milfuel 0 | 60.5 |
| 7.08-7.42 | Ishor Order > Orax Mandate | Miryshai | taken 0.54 | 25 (7.6) | fis 71, AI 326, yards 1, H2 1178, milfuel 0 | 57.3 |
| 7.08-7.33 | Orax Mandate > Ishor Order | Beta Belran | taken 0.55 | 14 (8.3) | fis 163, AI 200, yards 2, H2 717, milfuel 28 | 12.7 |
| 8.33-8.75 | Orax Mandate > Ishor Order | Ishysh | taken 0.53 | 24 (7.6) | fis 77, AI 353, yards 0, H2 354, milfuel 39 | 11.1 |
| 8.42-8.58 | Ishor Order > Orax Mandate | Zuira | taken 0.56 | 67 (5.4) | fis 117, AI 98, yards 1, H2 929, milfuel 0, gate to 1 | 59.7 |
| 9.58-9.92 | Ishor Order > Orax Mandate | Beta Draost | taken 0.58 | 43 (6.4) | fis 55, AI 202, yards 1, H2 1091, milfuel 23 | 50.4 |
| 9.75-10.17 | Orax Mandate > Ishor Order | Gamma Draost | held 0.51 | 16 (8.2) | fis 42, AI 380, yards 2, H2 0, milfuel 38 | 16.1 |
| 10.92-11.25 | Ishor Order > Orax Mandate | Belysh (war 2) | held 0.58 | 2 (10.3) | fis 71, AI 191, yards 2, H2 1404, milfuel 39, gate to 3 | 27.8 |
| 11.17-11.50 | Orax Mandate > Ishor Order | Ishaq | held 0.52 | 1 (10.3) | fis 182, AI 177, yards 2, H2 2954, milfuel 0 | 7.1 |
| 12.25-12.58 | Ishor Order > Orax Mandate | Mirran | taken 0.57 | 64 (5.5) | fis 178, AI 0, yards 3, H2 236, milfuel 17 | 37.2 |
| 12.50-12.92 | Orax Mandate > Ishor Order | Linul | taken 0.52 | 37 (6.6) | fis 124, AI 162, yards 3, H2 474, milfuel 0 | 24 |
| 13.58-13.83 | Ishor Order > Orax Mandate | Beta Syven | taken 0.55 | 15 (8.3) | fis 7, AI 217, yards 5, H2 1126, milfuel 16 | 54.1 |
| 13.92-14.33 | Orax Mandate > Ishor Order | Kataris | held 0.51 | 18 (8.1) | fis 82, AI 362, yards 1, H2 0, milfuel 43 | 26.6 |
| 14.83-15.17 | Ishor Order > Orax Mandate | Ishadeen (war 2) | taken 0.58 | 8 (9) | fis 22, AI 214, yards 4, H2 1355, milfuel 42 | 12.3 |

### manifest (start Ishex, Draven Empire)

**Before (today's rule)**: 21 wars over 7 stars.

| years | attacker > defender | star | result | worth rank (per mille) | holds (t/day) | ly from start |
|---|---|---|---|---|---|---|
| 1.58-1.75 | Pereth Mandate > Draven Empire | Karanis | held 0.60 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 2.17-2.50 | Draven Empire > Pereth Mandate | Mirdor | held 0.50 | 56 (5.6) | fis 126, AI 158, yards 2, H2 662, milfuel 0 | 49.1 |
| 2.75-3.25 | Pereth Mandate > Draven Empire | Karanis (war 2) | taken 0.59 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 3.50-3.92 | Draven Empire > Pereth Mandate | Karanis (war 3) | taken 0.49 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 4.25-4.75 | Pereth Mandate > Draven Empire | Karanis (war 4) | held 0.60 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 4.92-5.08 | Draven Empire > Pereth Mandate | Mirdor (war 2) | held 0.49 | 56 (5.6) | fis 126, AI 158, yards 2, H2 662, milfuel 0 | 49.1 |
| 5.75-5.92 | Pereth Mandate > Draven Empire | Karanis (war 5) | held 0.58 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 6.08-6.25 | Draven Empire > Pereth Mandate | Mirdor (war 3) | held 0.51 | 56 (5.6) | fis 126, AI 158, yards 2, H2 662, milfuel 0 | 49.1 |
| 6.92-7.33 | Pereth Mandate > Draven Empire | Karanis (war 6) | held 0.58 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 7.25-7.50 | Draven Empire > Pereth Mandate | Beta Zuolma | taken 0.51 | 113 (4.1) | fis 11, AI 12, yards 5, H2 605, milfuel 13 | 37.7 |
| 8.33-8.58 | Pereth Mandate > Draven Empire | Beta Zuolma (war 2) | taken 0.56 | 113 (4.1) | fis 11, AI 12, yards 5, H2 605, milfuel 13 | 37.7 |
| 8.50-8.92 | Draven Empire > Pereth Mandate | Vetar | taken 0.53 | 59 (5.6) | fis 225, AI 29, yards 0, H2 1949, milfuel 0 | 38.7 |
| 9.58-9.92 | Pereth Mandate > Draven Empire | Vetar (war 2) | taken 0.56 | 59 (5.6) | fis 225, AI 29, yards 0, H2 1949, milfuel 0 | 38.7 |
| 9.92-10.25 | Draven Empire > Pereth Mandate | Veex | taken 0.51 | 97 (4.5) | fis 56, AI 51, yards 4, H2 30, milfuel 26 | 40.8 |
| 10.92-11.25 | Pereth Mandate > Draven Empire | Veex (war 2) | taken 0.56 | 97 (4.5) | fis 56, AI 51, yards 4, H2 30, milfuel 26 | 40.8 |
| 11.25-11.42 | Draven Empire > Pereth Mandate | Veex (war 3) | taken 0.51 | 97 (4.5) | fis 56, AI 51, yards 4, H2 30, milfuel 26 | 40.8 |
| 12.25-12.75 | Pereth Mandate > Draven Empire | Veex (war 4) | held 0.56 | 97 (4.5) | fis 56, AI 51, yards 4, H2 30, milfuel 26 | 40.8 |
| 12.42-12.67 | Draven Empire > Pereth Mandate | Nodor | held 0.53 | 145 (3.3) | fis 59, AI 53, yards 2, H2 62, milfuel 0, gate to 1 | 54.5 |
| 13.67-13.83 | Draven Empire > Pereth Mandate | Nodor (war 2) | taken 0.53 | 145 (3.3) | fis 59, AI 53, yards 2, H2 62, milfuel 0, gate to 1 | 54.5 |
| 13.75-14.00 | Pereth Mandate > Draven Empire | Veex (war 5) | held 0.56 | 97 (4.5) | fis 56, AI 51, yards 4, H2 30, milfuel 26 | 40.8 |
| 14.83-15.00 | Draven Empire > Pereth Mandate | Kaorais | taken 0.53 | 107 (4.3) | fis 31, AI 129, yards 4, H2 56, milfuel 0 | 38.8 |

**After (worth)**: 20 wars over 18 stars.

| years | attacker > defender | star | result | worth rank (per mille) | holds (t/day) | ly from start |
|---|---|---|---|---|---|---|
| 1.58-1.83 | Pereth Mandate > Draven Empire | Veynx | held 0.58 | 6 (10.3) | fis 17, AI 520, yards 1, H2 0, milfuel 68 | 12.8 |
| 2.17-2.33 | Draven Empire > Pereth Mandate | Veadeai | held 0.51 | 7 (9) | fis 203, AI 292, yards 2, H2 136, milfuel 0, gate to 1 | 35.8 |
| 2.83-3.08 | Pereth Mandate > Draven Empire | Untar | taken 0.58 | 16 (8.2) | fis 263, AI 303, yards 1, H2 0, milfuel 0 | 28.8 |
| 3.33-3.75 | Draven Empire > Pereth Mandate | Beta Orora | taken 0.48 | 15 (8.3) | fis 34, AI 259, yards 3, H2 0, milfuel 78 | 35.9 |
| 4.08-4.42 | Pereth Mandate > Draven Empire | Unost | taken 0.57 | 5 (10.3) | fis 7, AI 28, yards 3, H2 934, milfuel 27, gate to 3 | 24.8 |
| 4.75-5.00 | Draven Empire > Pereth Mandate | Beta Kaaq | held 0.51 | 2 (11.2) | fis 34, AI 201, yards 6, H2 2680, milfuel 52 | 48.8 |
| 5.42-5.58 | Pereth Mandate > Draven Empire | Karanis | taken 0.58 | 43 (6.3) | fis 318, AI 76, yards 1, H2 409, milfuel 0 | 27.5 |
| 6.00-6.50 | Draven Empire > Pereth Mandate | Beta Veynx | taken 0.52 | 4 (10.8) | fis 152, AI 313, yards 5, H2 922, milfuel 0, gate to 1 | 51.1 |
| 6.58-7.08 | Pereth Mandate > Draven Empire | Draost | held 0.57 | 25 (7.5) | fis 34, AI 154, yards 7, H2 1110, milfuel 0 | 17.5 |
| 7.50-7.83 | Draven Empire > Pereth Mandate | Zuolm | held 0.52 | 32 (7) | fis 126, AI 123, yards 4, H2 1401, milfuel 0 | 40.5 |
| 8.08-8.42 | Pereth Mandate > Draven Empire | Mirost | held 0.56 | 17 (8.2) | fis 42, AI 267, yards 1, H2 1101, milfuel 19, gate to 2 | 20.3 |
| 8.83-9.33 | Draven Empire > Pereth Mandate | Beta Kaaq (war 2) | held 0.53 | 2 (11.2) | fis 34, AI 201, yards 6, H2 2680, milfuel 52 | 48.8 |
| 9.42-9.92 | Pereth Mandate > Draven Empire | Syynx | held 0.56 | 27 (7.3) | fis 96, AI 99, yards 1, H2 2058, milfuel 50 | 14.8 |
| 10.33-10.67 | Draven Empire > Pereth Mandate | Unost (war 2) | taken 0.53 | 5 (10.3) | fis 7, AI 28, yards 3, H2 934, milfuel 27, gate to 3 | 24.8 |
| 10.92-11.33 | Pereth Mandate > Draven Empire | Uname | taken 0.56 | 37 (6.5) | fis 0, AI 289, yards 2, H2 0, milfuel 42 | 15.8 |
| 11.67-12.08 | Draven Empire > Pereth Mandate | Linynx | taken 0.53 | 69 (5.1) | fis 94, AI 157, yards 3, H2 90, milfuel 0 | 38.3 |
| 12.33-12.83 | Pereth Mandate > Draven Empire | Seful | taken 0.56 | 28 (7.2) | fis 128, AI 204, yards 3, H2 1024, milfuel 0 | 10.9 |
| 13.08-13.25 | Draven Empire > Pereth Mandate | Veaq | taken 0.51 | 109 (4.3) | fis 144, AI 74, yards 2, H2 279, milfuel 0 | 39.4 |
| 13.83-14.00 | Pereth Mandate > Draven Empire | Syost | taken 0.59 | 38 (6.5) | fis 114, AI 117, yards 4, H2 0, milfuel 36 | 23.8 |
| 14.25-14.58 | Draven Empire > Pereth Mandate | Vetar | held 0.48 | 59 (5.6) | fis 225, AI 29, yards 0, H2 1949, milfuel 0 | 38.7 |
