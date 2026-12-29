# The ship designer, made usable

Approved by Astra in conversation, 2026-12-28.

## Why

The designer (plan 1, 2026-12-19) could not in practice lay out a ship.
Rooms joined only if their walls touched to the millimetre, and a gap was
accepted without a word. Every door was made by hand. Nothing could be moved
or undone. A lift reached only the decks that existed when it was placed.
Opening a plan was a key nobody could see, and the game's ships could not be
opened at all.

## Goals

- **Rooms connect.** A room being placed or moved snaps to the nearest wall
  and gets its doors. Its outline is green if it will connect, amber if it
  stands alone, red with the reason if it cannot go there.
- **Everything can be edited.** Move, resize, copy, delete, undo, redo.
  Doors follow their rooms.
- **Hallways route themselves** from one room to another, with doors at both
  ends, round whatever is in the way.
- **Decks join.** Lifts and stairs have a top and a bottom deck, set at any
  time. A ladder can stand in one room and lead to the room above or below.
  Decks are listed, the next deck down shows faintly, and there is a side
  view of the whole ship.
- **Buttons for everything**, pictures of the parts, and problems that take
  you to the room at fault when clicked.
- **Open any design:** saved plans, a file, or any ship in the game. A game
  ship opens as a copy; the original cannot be changed from here.

The station designers share the screen and get the same tools.

## Not in this change

- The game building or flying a ship from a plan. That stays its own job.
- Hull shape and looks, local pricing, a test flight, walking between decks.

## Rules

- The plan format stays 1. New fields are optional: a piece's `name`, a
  deck's `name`, and a door with `axis: "y"`, which is a ladder. Files are
  untrusted: every new field is checked in `StationPlans.parse`.
- Nothing is fetched and nothing is written except by Save.
- Saving over a different design with the same name asks first.
- In a ship plan, rooms start at the size the game's ships use and can be
  stretched. The grid is 0.1 m for ships and 1 m for stations.
- Existing keys keep working.
- Automatic doors: a new room gets a door to each hallway, lift or stair it
  touches; if it touches none, one door to the neighbour it shares most wall
  with. Moving a room keeps the doors that still fit.

## Approaches

- **Overhaul the designer in place (chosen).** It keeps the checks, the
  files, the launcher button and walking the plan.
- **A separate page in HTML.** Easier widgets, but a second program to keep
  in step with the game's rules, and it could not walk the plan.
- **A 3D editor.** Closest to the finished ship, but slow to place rooms in,
  and it needs the game to build from plans first.

## Size (added 2026-12-28)

A ship design is sorted into S, M, L or XL by what the game's own hulls of each
size have in common. Measured over all 23, with every deck counted:

| Size | Floor area | Rooms |
|------|-----------|-------|
| S | 56 to 68 m2 | 5 or 6 |
| M | 105 to 132 m2 | 11 |
| L | 147 to 186 m2 | 12 |
| XL | 309 m2 and up | 18 and up |

Floor area decides it, because no two sizes overlap. Length does not work: the
longest M is longer than the shortest L. The lines sit halfway across each gap
(86, 140 and 248 m2). The designer also names any room that every hull of that
size has and the design lacks. That is advice, not a problem.
