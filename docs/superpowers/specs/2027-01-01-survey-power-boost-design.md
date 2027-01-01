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
- **"Never more than halves the time"** is held on orbits to 90%, the
  figure that means a world is mapped. Orbits to 50% can more than halve,
  because the first pass of a boosted survey is nearly twice as wide.
- **`Survey.step` takes an optional fifth argument** that states the
  chance outright, for the measuring tool and the tests. The game never
  passes it.

## Measured

Filled in with `tools/measure-surveyboost.cjs` in the commit that adds it.

## Not in this design

- Any change to deposits, grades, tonnage or what a survey sells for per
  unit of coverage.
- NPC or fleet ships surveying.
- A new penalty for boosting (see call 4).
