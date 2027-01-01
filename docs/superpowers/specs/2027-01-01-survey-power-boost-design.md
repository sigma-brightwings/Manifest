# Survey power boost

Design, 2027-01-01. Status: **decided by the owner 2026-12-31 and
2027-01-01; built on branch `survey-power-boost`.** Several calls in here
are the builder's, not the owner's. Each is marked **Builder's call** and
says what it costs if it is wrong. The first of them changes the mechanism
as it was put to her, and should be read before anything else.

## What, and why

The owner decided that sending more power to the ship's survey systems
during a survey improves the survey's yield, by a chance proportional to
the amount of extra power sent. She was then asked what "yield" should
mean and chose **faster coverage**: a boosted survey maps a world in fewer
orbits. Nothing about the ground changes. Deposits and grades are the
world's own, and a boosted map of a world reads exactly what an unboosted
map of the same ground reads.

It gives a ship with a big reactor and a small instrument something to do
with the difference, and it gives the player a decision during the long
quiet of an orbit: spend the reactor's margin on the survey, or keep it.

## Approaches considered

1. **Faster coverage. Chosen by the owner.** Extra power resolves ground
   beside the swath as well as under it.
2. **Deeper readings.** Extra power would let a low-grade instrument read
   classes above its grade, or tonnage. Declined: it would undercut the
   better instruments, which exist to give exactly that, and the Guild's
   chain reward with them.

## The design

1. **A setting on the survey page: OFF, HALF or ALL** of the ship's spare
   reactor power goes to the survey instruments. Spare power is what the
   reactor has left with everything fitted and the survey switch on
   (`Combat.fitSummary(ship).powerFreeOn`, floored at zero).
2. **The chance** is `p = min(CAP, K x extraMW / instrumentMW)`.
   `extraMW` is the power sent; `instrumentMW` is what the instruments that
   map ground normally draw. K and CAP are measured, not guessed
   (`tools/measure-surveyboost.cjs`; the table is below).
3. **It is not a dice roll.** Every cell of a world carries one fixed
   number in [0, 1), a hash of the world, the instrument family and the
   cell. A cell in reach of the boost resolves when its number is under p.
   This is the "same hash, moved threshold" rule `survey.js` already uses
   for deposits: more power resolves a superset of what less power would,
   and the same world flown the same way gives the same map.
4. **It holds under time warp** the way plain coverage does: the step
   walks the arc swept in the frame and applies the same rule at every
   sample. The rule depends only on which ground was covered, never on the
   order it was covered in.
5. **The setting is a plain field on the ship,** saved and restored beside
   the survey switch, with no save version bump (it stays 6). A save from
   before it loads with the boost OFF. It is the player's ship only: NPC
   ships and fleet ships never reach `Survey.step`, and the fleet record
   does not copy the field.
6. **The page says** how much power is spare, how much is being sent, the
   chance as a percentage, and, when it cannot boost, why.

## Builder's calls

### 1. The boost reads an outer band, not one adjoining cell

As put to the owner, each cell the instrument sweeps has the chance of also
resolving **a neighbouring cell**. Built literally, that does nothing, and
this was measured before anything else was written:

| Rule tried | Chance | Orbits to 90%, polar, 1.3 R (four worlds) |
|---|---|---|
| none | 0 | 3.6 / 4.4 / 10.9 / 4.4 |
| one adjoining cell per swept cell | 1.0 | 3.6 / 4.4 / 10.9 / 4.4 |
| one hashed cell within 12 degrees per swept cell | 1.0 | 3.5 / 4.1 / 10.4 / 4.3 |
| outer band, each cell by its own number | 0.75 | 2.9 / 3.3 / 7.9 / 3.4 |

The reason is geometry. A swath is 9 to 34 cells either side of the track,
so every interior cell's neighbours are swept anyway, and only the
outermost ring of cells can add ground. Throwing each swept cell's one
extra cell further out does not help much either, because most throws land
on ground already swept and the rest are scattered too thinly to close the
gap between two passes.

What was built instead: **with the boost on, the instrument also reads a
thin outer band, from the edge of its swath outward as far again as the
swath is wide and never past the horizon, and each cell in that band
resolves if its own fixed number is under p.** The band holds about as
many cells as the swath does, so a pass resolves about p extra cells for
every cell it sweeps, each of them beside swept ground, which is the yield
the wording promised. What changed is who holds the number: the cell that
is resolved, not the swept cell next to it.

Two consequences worth knowing:

- Because a cell's number is fixed, the band never resolves more than a p
  share of any ground however many times it passes over. The rest needs a
  real pass. Boosted maps are speckled at the edges until flown over.
- The better instruments gain less. The Guild's shielded array and the
  best sounder already use more of the view to the horizon, so their band
  is narrower. That seemed right rather than a fault.

**If this call is wrong** the fix is contained: the rule lives in
`markAt` and its table in `survey.js`, nothing is stored about how a cell
came to be resolved, and a map made under this rule stays a valid map
under any other. What cannot be undone is ground a player has already
mapped faster than the owner intended.

### 2. One number per instrument family, not per coverage class

The three ore classes (common, fissile, rare) share one table. The game
assumes each higher class lies inside the one below: the claims office and
the outpost builder ask only whether ground is in the common class. A
table per class would resolve a tonnage on ground the claims office calls
unmapped. The magnetometer has its own table and the sounder has its own;
the sounder's season map and its all-seasons map share one, so the second
stays the union of the first. **If wrong:** a later change to per-class
tables would have to mark the lower classes too.

### 3. The gravimeter is outside this

It keeps no coverage. `gravity.js` reads slices and contacts as pure
functions of the world and the gravimeter's tier, so there is nothing to
speed up and nothing was forced. Its draw is also left out of
`instrumentMW`, because counting it would make a ship boost worse for
carrying one. Belts are mapped field by field, with no cells, and are
outside it too. A ring takes its coverage from its planet's equatorial
band, so it follows the boost without any code of its own. **If wrong:**
the gravimeter needs a design of its own; nothing here blocks one.

### 4. Boost power is "used", but it cannot brown the guns out by itself

The power sent is added to what the ship is drawing now (`powerUsed`,
`powerFree`), so the reactor rows, the field sweep's charge time and the
gun brown-out rule all see it. It is kept out of the figures the yard
judges a fit by (`powerUsedOn`, `powerFreeOn`), because otherwise a ship
left on ALL would have every purchase refused for want of power.

The existing brown-out rule only acts when the ship draws more than the
reactor makes. Spare power is by definition what is left, so ALL brings
free power to exactly zero and never below. Guns therefore do not slow
because of the boost alone. What the boost does cost today: the field
sweep's coil charges up to twice as slowly, and the ship has no margin.
Making boosted guns cycle slower would be a new rule, and that is the
owner's to decide. **If she expected guns to slow:** one rule in
`fireGroup`, and the summary already carries the figure it would need.

### 5. The cheapest scanner gets the most

`extraMW / instrumentMW` runs backwards to price: 10 to 40 for the 0.8 MW
survey scanner on almost any hull, 0.3 to 2 for the 6 and 7 MW arrays. So
a scanner ship sits on the CAP at HALF and the Guild's array often gets
the least. This follows directly from "proportional to the extra power"
over the instrument's own draw, and the CAP is what stops it being silly.
**If wrong:** the denominator could be a fixed reference draw instead, so
every megawatt is worth the same to every instrument.

### 6. Smaller calls

- **The setting can be chosen with the instruments off.** It takes effect
  when they are switched on, and the page says so. It is refused, with the
  reason, when no ground-mapping instrument is fitted or there is no spare
  power.
- **Changing the setting mid-survey** does not revisit ground already
  flown. Ground passed at a lower chance keeps what it got until it is
  passed again.
- **"Never more than halves the time"** was judged on orbits to 90%, the
  figure that means a world is mapped. Orbits to 50% can more than halve,
  because the first pass of a boosted survey is nearly twice as wide.
  *Corrected 2027-01-01 after review:* it holds on the sweep's 24 flights
  and not on a wider sample. See "The wider check" under Measured, which
  is a question for the owner.
- **`Survey.step` takes an optional fifth argument** that states the
  chance outright, for the measuring tool and the tests. The game never
  passes it.

## Measured

`node tools/measure-surveyboost.cjs`, 2027-01-01. Six worlds that turn
under the orbit, from three galaxies (days of 19.5 to 89 hours, one
retrograde; radii 3,100 to 9,000 km), flown through `Survey.step` on
circular orbits at 120 steps an orbit.

### The chance sweep

A survey scanner at a stated chance. Orbits to 90% coverage / to 50%.

| World, orbit | 0 | 0.25 | 0.5 | 0.7 | 0.75 | 1 |
|---|---|---|---|---|---|---|
| Mirven V, polar 1.3 R | 11.5 / 3.9 | 10.9 / 2.5 | 9.8 / 1.0 | 8.6 / 0.7 | 8.4 / 0.7 | 7.0 / 0.6 |
| Mirven V, inclined 60, 1.3 R | 14.6 / 4.3 | 13.5 / 2.7 | 11.6 / 1.0 | 10.4 / 0.8 | 10.0 / 0.7 | 8.0 / 0.6 |
| Mirven V, polar 1.05 R | 19.1 / 9.2 | 18.5 / 8.4 | 17.9 / 7.5 | 17.2 / 6.9 | 17.0 / 6.6 | 16.4 / 5.8 |
| Mirven V, polar 2 R | 5.3 / 0.9 | 4.9 / 0.7 | 4.0 / 0.5 | 3.0 / 0.4 | 2.9 / 0.4 | 1.4 / 0.3 |
| Linethor V, polar 1.3 R | 3.6 / 1.6 | 3.5 / 1.3 | 3.1 / 0.9 | 2.9 / 0.7 | 2.9 / 0.7 | 2.4 / 0.6 |
| Linethor V, inclined 60, 1.3 R | 4.6 / 1.9 | 4.2 / 1.4 | 3.9 / 0.9 | 3.5 / 0.8 | 3.2 / 0.8 | 2.9 / 0.6 |
| Linethor V, polar 1.05 R | 11.0 / 3.7 | 9.5 / 3.3 | 6.5 / 2.9 | 5.6 / 2.5 | 5.5 / 2.5 | 4.9 / 2.1 |
| Linethor V, polar 2 R | 2.0 / 0.8 | 1.9 / 0.6 | 1.8 / 0.5 | 1.4 / 0.4 | 1.4 / 0.4 | 0.8 / 0.3 |
| Ishex V, polar 1.3 R | 10.9 / 3.6 | 10.1 / 2.4 | 9.1 / 1.0 | 8.1 / 0.7 | 7.9 / 0.7 | 6.5 / 0.6 |
| Ishex V, polar 1.05 R | 18.0 / 8.6 | 17.4 / 7.9 | 16.8 / 7.0 | 16.1 / 6.5 | 16.0 / 6.3 | 15.3 / 5.4 |
| Tayshis III, polar 1.3 R | 4.4 / 1.9 | 4.1 / 1.4 | 3.9 / 0.9 | 3.4 / 0.7 | 3.4 / 0.7 | 2.9 / 0.6 |
| Tayshis III, polar 2 R | 2.4 / 0.9 | 2.0 / 0.7 | 1.9 / 0.5 | 1.5 / 0.4 | 1.4 / 0.4 | 0.9 / 0.3 |
| Cyven II, polar 1.3 R | 6.5 / 2.5 | 6.3 / 1.8 | 5.5 / 0.9 | 5.0 / 0.7 | 4.9 / 0.7 | 4.0 / 0.6 |
| Vedor VII, polar 1.3 R | 13.6 / 4.4 | 12.9 / 2.8 | 11.5 / 1.0 | 10.1 / 0.7 | 9.9 / 0.7 | 8.1 / 0.6 |
| Vedor VII, polar 2 R | 6.0 / 0.9 | 5.5 / 0.7 | 4.6 / 0.5 | 3.5 / 0.4 | 3.1 / 0.4 | 1.4 / 0.3 |
| any world, equatorial 1.3 R | never (34%) | never (42%) | never (49%) | never (55%) | never (57%) | never (64%) |

(Fifteen of the twenty-four rows that reach 90%; the tool prints them all.
An equatorial orbit maps a band and never a world, boosted or not.)

Orbits to 90% as a share of the unboosted figure, over all 24 rows:

| Chance | Mean | Least saved | Most saved |
|---|---|---|---|
| 0.25 | 0.93 | 0.98 | 0.86 |
| 0.5 | 0.83 | 0.94 | 0.59 |
| 0.6 | 0.78 | 0.93 | 0.54 |
| 0.7 | 0.73 | 0.90 | 0.51 |
| 0.75 | 0.71 | 0.89 | 0.50 |
| 0.8 | 0.68 | 0.89 | 0.47 |
| 0.9 | 0.62 | 0.88 | 0.36 |
| 1 | 0.57 | 0.86 | 0.24 |

### K and CAP

**CAP = 0.7.** The target was a clear gain at ALL on a well-powered survey
ship, roughly a quarter to a half fewer orbits to 90%, and never more than
halving the time. At 0.7 the mean saving is 27% and no flight in the sample
is more than halved (the closest is 0.51; a wider sample, below, found
flights that are). At 0.75 one flight is halved
exactly, and with no cap a high orbit maps a world in a quarter of the
time. The low orbits gain least (about 10%), because at 1.05 R the swath
and its band are both narrow against the ground the world turns by.

**K = 0.7.** With K equal to CAP the rule can be said in a sentence: a
megawatt sent for every megawatt the instruments draw is the whole boost,
and less is less in proportion.

This sample is six worlds. "Never more than halves" is what was measured on
it, not a proof for every world and orbit.

### The wider check (2027-01-01, after review)

A reviewer flew worlds and orbits the sweep had not, and found flights
more than halved at 0.7. The check is now part of the tool
(`node tools/measure-surveyboost.cjs --wide`): three more galaxies at the
sweep's orbits (polar and inclined 60 at 1.05, 1.3 and 2 R), and the
sweep's own six worlds at 1.1, 1.2, 1.5 and 3 R and at 90, 75 and 45
degrees. 3 R is the edge of a scanner's reach. 96 flights reach 90%.

Orbits to 90% as a share of the unboosted figure:

| Chance | Mean | Most saved | Flights more than halved |
|---|---|---|---|
| 0.5 | 0.80 | 0.53 | 0 of 96 |
| 0.6 | 0.75 | 0.41 | 2 of 96 |
| 0.7 | 0.67 | 0.28 | 10 of 96 |

The ten at 0.7:

| World (day), orbit | Unboosted | At 0.7 | Share |
|---|---|---|---|
| Tayshis III (24.6 h), inclined 75, 3 R | 3.91 | 1.08 | 0.28 |
| Tayshis III (24.6 h), polar 3 R | 3.35 | 1.01 | 0.30 |
| Aeleth I (9.9 h), polar 1.3 R | 5.45 | 2.06 | 0.38 |
| Linethor V (19.5 h), polar 3 R | 2.54 | 0.98 | 0.39 |
| Vedor VII (89.2 h), inclined 45, 3 R | 5.02 | 2.10 | 0.42 |
| Linethor V (19.5 h), inclined 75, 3 R | 2.55 | 1.07 | 0.42 |
| Ishran VI (16.5 h), polar 1.05 R | 12.05 | 5.10 | 0.42 |
| Mirven V (74.5 h), inclined 45, 3 R | 4.17 | 1.95 | 0.47 |
| Ishex V (69.6 h), inclined 45, 3 R | 4.06 | 1.93 | 0.48 |
| Cyven II (39.9 h), inclined 45, 3 R | 2.73 | 1.35 | 0.49 |

Eight are at 3 R, where the swath is so wide that a boosted ship maps a
world in about one orbit. The other two are at ordinary heights over
worlds with short days. The mean saving holds up (33% here, 27% on the
sweep), so "a quarter to a half fewer orbits" is met on average
everywhere measured. The upper bound is what fails.

Why no cap fixes it cleanly: orbits-to-90% is not a smooth figure. Where
the plain swaths of successive passes overlap badly, the band fills what
they leave, and the count drops by more than the band's share of the
ground. The bound therefore depends on the world and the orbit as well as
on the chance.

**A question for the owner.** The two halves of the target cannot both be
had from this one number:

- **CAP 0.7 (as built).** A quarter to a third fewer orbits on average.
  About one flight in ten is more than halved, nearly all of them at the
  far edge of the scanner's reach.
- **CAP 0.5.** Nothing measured is more than halved (the closest is
  0.53), but the average saving falls to about a fifth (17% on the sweep,
  20% here), under the quarter the design asked for.
- **Keep 0.7 and narrow the band on high orbits**, so the gain at 3 R is
  held down without touching ordinary heights. This is a new rule, not
  built and not measured, and it would not catch the two short-day cases.

The build keeps 0.7, because the clear gain is what the feature is for,
and the changelog now states what was measured instead of a bound.
Changing to 0.5 is one number in `src/survey.js`; the real-ships table
below would need flying again.

*Decided 2027-01-01 by the owner, shown both figures: the cap stays at 0.7.*

### Real ships

Orbits to 90%, mean of polar and inclined-60 orbits at 1.3 R over the six
worlds. Each boosted cell: orbits, MW sent, chance, orbits saved.

| Ship and fit | Spare / instrument MW | OFF | HALF | ALL |
|---|---|---|---|---|
| Talon, survey scanner | 6.4 / 0.8 | 9.5 | 7.0, 3.2 MW, 70%, -27% | 7.0, 6.4 MW, 70%, -27% |
| Sump, survey scanner | 11.4 / 0.8 | 9.5 | 7.0, 5.7 MW, 70%, -27% | 7.0, 11.4 MW, 70%, -27% |
| Talon, deep array | 1.2 / 6.0 | 9.5 | 9.4, 0.6 MW, 7%, -1% | 9.2, 1.2 MW, 14%, -3% |
| Sump, deep array | 6.2 / 6.0 | 9.5 | 8.5, 3.1 MW, 36%, -11% | 7.0, 6.2 MW, 70%, -27% |
| Sump, deep array, second reactor | 11.2 / 6.0 | 9.5 | 7.2, 5.6 MW, 65%, -25% | 7.0, 11.2 MW, 70%, -27% |
| Mule, deep array | 10.2 / 6.0 | 9.5 | 7.5, 5.1 MW, 59%, -22% | 7.0, 10.2 MW, 70%, -27% |
| Cutter, deep array | 26.2 / 6.0 | 9.5 | 7.0, 13.1 MW, 70%, -27% | 7.0, 26.2 MW, 70%, -27% |
| Cutter, deep array, magnetometer, gravimeter III, sounder III | 19.1 / 9.1 | 9.5 | 7.0, 9.6 MW, 70%, -27% | 7.0, 19.1 MW, 70%, -27% |
| Sump, shielded array, magnetometer, second reactor | 9.6 / 7.6 | 8.2 | 7.1, 4.8 MW, 44%, -13% | 6.4, 9.6 MW, 70%, -22% |
| Heavy tug, magnetometer only (its own map) | 11.6 / 0.6 | 9.5 | 7.0, 5.8 MW, 70%, -27% | 7.0, 11.6 MW, 70%, -27% |

The fits are the hull's stock fit plus the instruments named, so the spare
figures are what a player would see after buying them.

## As built

- **Rule:** `src/survey.js`, under THE POWER BOOST above `markAt`
  (`boostChance`, `boostReach`, `boostTable`, `boostWords`). `markAt` takes
  an optional last argument; without it the maps are pinned, cell for cell,
  to digests taken from the code before the boost existed
  (`test/surveyboost.test.js`).
- **Power and the setting:** `src/combat.js`, THE SURVEY POWER BOOST above
  `fitSummary` (`ship.surveyBoost`, `setSurveyBoost`, `cycleSurveyBoost`,
  `surveyBoost`). `fitSummary` gained `powerSpare`, `powerBoost`,
  `powerMap` and `boost`.
- **Save:** `src/save.js`, one line each way beside the survey switch. Only
  1 and 2 are taken from a file; anything else is OFF.
- **Page:** one button on the scanner's bottom row (`drawSurveyBoost` in
  `src/screens.js`), on Shift+F3, the F5 SURVEY tab and the science
  station. Its label is the readout: megawatts sent of megawatts spare and
  the chance, or the reason it cannot boost. Shift+B is its key on that
  screen. In the 1440 px window the game opens in it sits on the switch's
  row; narrower, it stacks above the switch. Looked at in headless Chrome
  at 1440 x 900, 1280 x 720, 900 x 640 and 760 x 640, and held by
  `test/textoverlap.test.js` at those sizes and 1100 x 640.
- **Cost:** a boosted cap walks up to four times the cells of a plain one:
  about 0.2 ms a frame for a scanner and a magnetometer at 1.3 radii, about
  2 ms in the worst case (five arrays, widest swath, fresh ground), on the
  cloud workspace. Not measured on the Crawler.
- **Found on the way and fixed:** with a world on the scanner in a window
  under about 1150 px, the line under the world's name was printed through
  the second row of buttons. It is now drawn after that row and cut short
  of it. At 900 px and below the row leaves it no room at all and it is not
  drawn; that row running off the left edge of a narrow window is older
  than this work and was left alone.

## Not in this design

- Any change to deposits, grades, tonnage or what a survey sells for per
  unit of coverage.
- NPC or fleet ships surveying.
- A new penalty for boosting (see call 4).
