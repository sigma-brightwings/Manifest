# Faults with a place, and pressure doors

Design, 2026-12-30. Status: **approved by the owner 2026-12-30. Part 1 (faults) is built, 2026-12-30; parts 2 to 4 are not.**
Plan for Part 1: `docs/superpowers/plans/2026-12-30-faults-with-a-place.md`.

## Why

A crossing has long quiet stretches, and the ship gives the player nothing
to look after during them. The owner asked for a standing sense of having
something to take care of: corridors worth walking and checking, and
pressure doors that can close a section off, including for a spacewalk.

Most of the machinery exists. `systems.js` keeps five systems with a health
each, a repair console, micrometeoroid strikes by distance flown and one
figure for the ship's air. `outside.js` sends an engineer onto the hull.
`shipdeck.js` gives every hull rooms, sliding doors and an airlock. What is
missing is **place**: a system is at 60% everywhere at once, so there is
nothing to go and find, and the air is one number, so there is nothing to
shut a door against.

## Goals

1. Damage to a system exists at a spot aboard that can be walked to, seen
   and mended by hand.
2. Walking the ship is worth doing: trouble found early is cheap, trouble
   met late is not.
3. The ship's air is held room by room, and a shut door holds it.
4. A sealed, emptied section can stand in for the airlock.

## Not in this design

- Crew who walk the ship, keep watches or have needs of their own. Crew
  stay at their stations; they only report what is in their own room.
- Cargo that shifts, sick passengers, filters to change. Worth doing later
  on top of this; not needed for it.
- Leaving the ship through a hole in the hull.
- Fire.
- Any change to NPC ships, or to fleet ships the player is not aboard.
  They keep a health per system and nothing else.

## What would make this a failure

- **A chore list.** A clean crossing must be the normal crossing. If a
  player feels obliged to walk every corridor before every burn, it failed.
- **Any change to an undamaged ship.** `systems.js` promises that every
  effect is exactly 1 on a whole ship with balanced power. That holds.
- **Trouble the player never sees** because a long cruise went by in
  seconds of time acceleration.
- **A door that will not open and will not say why.**

## Constraints from the project

- Save version stays 6. New fields only, defaulted on load (doctrine 4).
- Live dice may use `Math.random` through an injectable `rnd`, as
  `Systems.travel` and `Systems.hullDamage` do. Where a fault sits is part
  of the same live roll, not of the generated world. Anything drawn from a
  seed gets its own forked stream (doctrines 1 and 2).
- Every rate and threshold below marked **measure** is chosen from a
  sample, not from a guess (doctrine 6).
- Refusals say why, in words (doctrine 5).
- The per-frame budget is four mobile cores with the predictor already
  taking most of a frame. This design's per-frame work is a loop over a
  ship's rooms and doors, a few dozen at most, and has to be timed on the
  Crawler before it is called free.
- Tests are blind to layout. The fault markers and the door lights have to
  be looked at in the running game.

## Approaches considered

**A. Faults are where the missing health is. (Chosen.)** `ship.sys[id]`
stays the one figure everything reads. Each time a system loses health on
the player's ship, a fault is recorded carrying that loss and a position.
Mending a fault gives its share back. The rule that holds it together:
*a system's missing health equals the sum of its faults.* Combat, power
and the yard keep reading and writing what they always did.

**B. Faults are the truth, health is worked out from them.** Tidier on
paper. It would mean every reader of `ship.sys` across combat, fleet, NPCs
and old saves going through a new function, for no gain the player could
see. Rejected: a large change to tested code to reach the same game.

**C. Scripted events** ("coolant leak on B deck", picked from a table).
Cheapest, and the player would learn the table within a few hours. It also
gives the doors nothing physical to hold. Rejected.

For the air, the same choice in small: keep `ship.air` as the figure the
rest of the game reads, and hold the real air per section underneath it.

## Part 1: faults

### What a fault is

A record on the player's ship, in `ship.faults`:

| Field | Meaning |
|---|---|
| `sys` | which of the five systems it belongs to |
| `loss` | how much of that system's health it accounts for |
| `room`, `deck`, `x`, `z` | where it is, in the deck plan's own metres |
| `kind` | `strike` (dust), `hit` (combat), `wear` (see Part 2), `breach` (Part 4) |
| `found` | whether the player knows about it |
| `id` | a stable name, for the console and for tests |

### Where it goes

Each system has rooms it prefers, taken from the deck plan the hull
already has: life support in the life-support room or crawlspace, reactor
and drive in their own rooms on hulls that have them, shields and weapons
near their consoles. Where a hull has no such room, the fault goes in the
nearest passage. It sits against a wall, clear of doors and of anything the
player uses, so it never blocks a walk and never hides a console.

On the smallest hulls the whole ship is a cockpit and a crawlspace. Faults
still have a place there; there is simply less ship to search.

### How one is mended

- **By hand, at the spot.** Stand at the fault, hold the use key. Fast.
  (As built: the use key starts and stops the work, and it goes on while
  you face the fault. The key only reports its press, and a typical fault
  is a minute and a half of work. Holding instead is the owner's to ask for.)
  An engineer aboard makes it faster, as engineers already speed repairs.
- **From the repair console.** As today: slow, one system at a time, and
  now only on faults that have been found. The console lists each found
  fault with its room and deck, so it is also the map.
- **Neither is a full repair.** The console stops a system at the field
  cap, as today. A fault mended by hand keeps a remainder, the same
  fraction of its own loss as the field cap leaves of a system, that only
  a yard clears. (Settled while planning: with the cap left on the system
  alone, a system above it could not be touched by hand at all, and most
  marks on the wall would have been unmendable.) So going there recovers
  more than the console, as well as sooner. The yard clears all faults
  and restores every system, on the same bill as now.

The balance to hold: the console alone must still get a ship home, so
nobody is forced to walk. Walking has to be clearly quicker. Rates:
**measure**, against how long today's console repair takes.

Measured (`tools/measure-faults.js`, 2026-12-30): the median fault after
dust or a fight is 0.31 of a system; the console takes 784 s over it (523 s
with an engineer); by hand, at 1/400 of a system a second, 87 s (dust 104 s,
a fight 54 s, the worst seen 154 s). The remainder hands leave is 30% of
the fault's own first size.

### What the player sees

- A mark on the wall at a found fault: scorched panel, weeping joint,
  sparking run of cable, by `kind`. One small mesh each, drawn with the
  room.
- A line when one appears, as today's damage line, now with a place:
  the system, then the room and deck.
- At the console, a list:

```
REACTOR            72%
  scorched bus     Reactor room, lower deck      found
  worn coupling    Aft passage, lower deck       found
LIFE SUPPORT       100%
```

### Old saves

A save from before this has systems below full health and no faults. On
load, the missing health of each system is turned into one found fault in
that system's preferred room. Its position comes from a stream forked for
the purpose and keyed by the ship, so the same save always loads the same
way. Nothing is lost and nothing is repaired for free.

## Part 2: the walk-round

Small faults of kind `wear` appear on their own, by distance flown, the
way dust strikes are already rolled. A wear fault starts **hidden** and
small, and grows slowly, again by distance. Because both are by distance,
a cruise skipped under time acceleration still ages the ship.

A hidden fault is found when:

- the player walks within a few metres of it with a clear line to it;
- a crew member whose station is in that room is aboard, in which case it
  is reported after a delay, as a line from that person naming the room;
- it grows past the point where the system visibly suffers, at which point
  it announces itself the hard way.

A wear fault found small is a few seconds' work by hand. Left alone it
becomes an ordinary fault with an ordinary repair time.

Rates, growth and the finding distance: **measure**. The target to
measure against: on a ship kept in order, most crossings show nothing, and
a player who never walks the ship meets a self-announced fault only now
and then, never a fatal one from wear alone.

## Part 3: sections, air and doors

### Sections

The deck plan's rooms are grouped into **sections**: every set of rooms
joined by an open doorway or an arch. The doors that already slide between
rooms are the boundaries. No new doors are added to any hull in this
design; hulls with few doors have few sections, and the smallest have one.

### Air

`ship.airBy` holds air per section. Each frame:

- life support feeds every section it can reach through open doors, at
  today's recovery rate shared by volume;
- sections joined by an open door even out, quickly;
- a section with a breach loses air to space, quickly;
- failing life support drains reachable sections, as it drains the ship
  today.

`ship.air`, which the rest of the game reads, becomes the volume-weighted
figure across sections. With every door open and no breach it behaves as
it does today, to within rounding. That equivalence gets its own test.

The update has to stay correct under time acceleration: a large step must
not overshoot or go negative.

### Who suffers

The pilot never does; her suit is on the seat's supply, as now. Each crew
member breathes the air of the section their station is in. Passengers
breathe the ship's overall figure, as now.

### Doors

Every door between rooms gains three states, shown by a light on its
frame:

| Light | State | Behaviour |
|---|---|---|
| green | free | opens as you approach, as today |
| amber | sealed | stays shut; use the door to release it |
| red | sealed against vacuum | stays shut; says why; a deliberate second press opens it |

- Sealing is done at the door, or for any door from the life-support
  console, which shows the sections and their air.
- A door between a breathable section and an empty one refuses to open on
  approach and on a single press, and says which side has no air. The
  second, deliberate press opens it and lets the air go. This is the
  refusal-with-a-reason rule applied to a door.
- Sealing a door with a crew member's station on the airless side says so,
  by name, before it shuts.

`ship.sealed` holds which doors are sealed. Absent in old saves, meaning
none.

## Part 4: breaches, venting and the spacewalk

### Breaches

A hull hit in combat, or a dust strike on an unshielded ship, may leave a
fault of kind `breach` in a room against the outer hull. A breach drains
its section until it is patched. It is always found at once: the air
going is its own announcement. Patching is by hand at the spot, or by the
engineer outside, which `outside.js` already models.

The play it creates: shut the doors either side, and the rest of the ship
keeps its air while one section is mended. Leave them open and the whole
ship drains at the breach's rate.

How often a hit breaches: **measure**, against how often hits already
damage a system.

### Venting

A sealed section can be emptied on purpose from the life-support console
or from the panel of any of its doors. It refuses, with the reason, if a
crew station is inside, unless confirmed.

### The section as an airlock

The airlock's rule today is that its two doors never open together. With
this design, when the section on the inboard side of the airlock is sealed
from the rest of the ship and empty, that rule is already satisfied by the
sealed doors further in. So the airlock stands open at both ends: the
player, the engineer and anything being carried go straight out and in
without a cycle each time. Repressurising the section afterwards costs
time, which is the price.

On hulls where the airlock opens straight off the only passage, sealing
that passage cuts the ship in two for as long as it is open. That is
intended, and the console says which stations are cut off.

## Saves

New fields on the ship, all optional: `faults`, `airBy`, `sealed`. Version
stays 6. A save from this build loaded by an older build loses them and
keeps its system health, which is still correct.

## Order of building

Each slice is playable alone and leaves the game whole.

1. **Faults with a place**: records, placement, the mark on the wall,
   mending by hand, the console list, old saves.
2. **The walk-round**: wear, hidden faults, finding, crew reports.
3. **Sections, air and doors**: air by section, the three door states,
   the console's section view.
4. **Breaches, venting, the section as an airlock.**

## Tests

New files, each added to a group in `tools/run-tests.js`:

- the missing-health rule holds through damage, mending and the yard;
- placement never lands in a doorway or on something usable, on every
  hull's plan;
- old saves load into found faults and load the same way twice;
- wear by distance gives the same ageing at any time acceleration;
- air with all doors open matches today's single figure;
- a large time step leaves air between 0 and 1;
- every door refusal carries its reason;
- a play test: take a breach, seal two doors, mend it, release them.

## Calls made here that the owner may want to change

1. **The console keeps working** as a slow remote repair, so walking is a
   choice. The alternative is that mending always means going there.
2. **No new doors on any hull.** Sections follow the doors that exist. If
   some hulls turn out to be one big section, adding bulkhead doors to
   them is a follow-up.
3. **Crew do not move.** Someone whose station is in an airless section
   stays there and suffers, as crew already do when the air fails.
4. **Wear cannot kill anyone by itself.** It costs performance and repair
   time; only breaches and failed life support threaten people.
5. **Going out through a breach is left out**, in favour of the sealed
   section acting as the airlock.

## Left to the builder

Mesh and colour of the fault marks and door lights; the wording of lines;
how the console lays out its lists; the exact form of the air update, so
long as it meets the two air tests above.
