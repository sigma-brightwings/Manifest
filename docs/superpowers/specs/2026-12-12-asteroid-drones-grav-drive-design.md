# Asteroid drones, the grav-drive, and drop pips

Design, 2026-12-12. Asked for by Astra the same day: "make drones work on
asteroids as well as planets. Build into the game a grav-drive to make the
force of N-bodies directly adjacent to you higher so you can land on them",
then "require a claim on the belt", then "a drone deploy on X/Y co-ordinates
for the flat map and polar ones for the spherical one as a placeable pip that
will release the drone next time the ship orbits just behind it.
Alternatively, plan a landing computer into the game so we don't have people
getting mad when they don't slow down or enter a safe glide slope."

## Intent

Mining in a belt should have the loop a world has: land, plant a drone, come
back for the hopper. Today it cannot, because a rock has no gravity and
nothing to land on, and a belt cannot be claimed. The mining link start
(`?start=mining`) carries two drones that do nothing where it opens.

Separately, planting a drone on a world should not require a landing that a
new player will get wrong. A pip on the survey map that drops the pod on the
next pass removes the landing from the job.

It is a science-fiction game and this is allowed to be the less sober kind:
the grav-drive has no physical justification and does not need one.

## Goals

1. A fitted grav-drive that lets a ship set down on a rock or a very small
   moon and stay there.
2. Belts and Trojan swarms can be claimed, on the same terms as a world.
3. A drone planted on a rock digs, fills its hopper, is emptied and picked
   up with the same keys as on a world.
4. A drop pip on the survey map, flat or globe, that releases a drone pod
   by itself the next time the ship's orbit carries it over the pip.
5. The mining start opens able to do goal 3 at once.

## Not in this piece of work

- **The landing computer.** Planned here (last section), built as its own
  project afterwards. The pip covers the complaint for drones; the computer
  covers it for the ship.
- Walking on a rock, outposts on rocks, NPC prospectors' drones on rocks.
- Any change to what a planet drone earns.

## Would make this a failure

- A seed that generates differently. Nothing here may add or reorder a draw
  in generation; anything hashed for a rock uses the rock's existing id.
- An old save that fails to load, or loads with a drone or a landing gone.
  The save version stays 6; every field is additive.
- A landed ship or a drone that stays at a point in space while the rock
  moves on (the bug family fixed in 1.7.2). A landed ship and a rock drone
  are re-derived from the rock's rail every frame.
- A ship that visibly floats off, or sits inside, the rock it is "on".

## How it works today (verified in source)

- Rocks are `Rings.fieldMember(field, i, sys, t)`: id `<field.id>:<i>`,
  position and velocity on a closed-form rail, `size` a radius of 0.015 to
  2.5 km, a shape index and a spin. They are not in `sys.bodies`.
- `Mining.rocksNear` tags each with `key = <star>:<belt.id>`, the survey
  and extraction ledger key, and `source = belt`.
- Open-ground landing (`sim.js`, the loop over `sys.bodies` near
  `landSpot`) sets `ship.landed`, `ship.landedOn = body`, `ship.landedAt =
  { body, lat, lon, elevation, fwdB }`; `updateLandedShip` re-derives pose
  each frame from `bodyState` + `surfaceOffset`; `liftOff` needs thrust
  above `surfaceG`.
- `Claims.claimable` refuses anything that is not a planet or moon.
  `Claims.act` (N) needs `landedWorld`; `deploy` reads deposits via
  `Survey.remaining(G, key, Survey.deposits(world, sys))`, and
  `Survey.deposits` already answers for `kind: 'belt' | 'trojan'`.
- `Claims.deployAt(G, sys, t, world, cell)` already drops a pod on a map
  cell at once from anywhere within `Survey.RANGE_R` radii, for 0.3 t of
  reaction mass.
- There is no landing computer or autoland anywhere in the source.

## Approaches

**A. The rock as a stand-in body (chosen).** When the player lands on a
rock or has a drone on one, a body-shaped record for that rock (`kind:
'rock'`, id = the rock's id, radius = its size, a rotation matching the
spin the renderer draws, no atmosphere) is resolvable through `sys.byId`
but is never in `sys.bodies`. `bodyState` answers for it from the rail.
Landing, the landed pose, liftoff, the save, the drone's ground point and
the HUD pointers then work through the code they already use. Cost: every
reader of `ship.landedOn` has to be checked for assumptions that only hold
on a planet.

**B. A second, parallel "clamped to a rock" state.** Nothing existing is
touched, so nothing existing can break; but the pose update, save, drone
position, pointers and N-key logic are each written a second time and can
drift apart, which is the fault `landingDamage` was unified to end.

**C. Promote big rocks to generated bodies.** Rejected: it changes what a
seed generates.

A is chosen for the single code path. Its risk is handled by an explicit
audit task in the plan: list every reader of `landedOn` / `landedAt` /
`sys.byId[...]` on a landed body and decide each.

## Design

### Grav-drive

- A module, id `gravdrive`, shown as "Grav-drive", sold where the mining
  laser is sold. (The id avoids the existing gravimeter `gravIV`.)
- A key toggles it; the key is chosen in the plan from those free in
  flight, and goes on FLIGHT-CARD.md. Refusals say why: not fitted, no
  power, "nothing close enough to hold".
- While on, if the nearest eligible surface is within `GRAV_REACH`
  (0.5 km) it adds an acceleration of `GRAV_PULL` (2 m/s²) on the player
  ship toward that body's centre, in the integrated step only. Eligible:
  a rock of radius >= `ROCK_LAND_MIN` (0.05 km), or a moon whose own
  surface gravity is below `GRAV_PULL`. Near anything heavier it does
  nothing and says so once.
- It draws reactor power while pulling. The figure is set in the plan
  against the Sump's fit, measured, not guessed.
- Touchdown on a rock uses the existing rule and the existing
  `landingDamage`: gear down, slow, or it costs hull. With the drive off
  a rock is what it is today.
- Once down, the ship is held with or without the drive (she is on her
  gear on a surface; the stand-in body's gravity is negligible, so any
  thrust lifts her). Switching the drive off does not throw her off.
- The contact height is the rock's drawn surface along that direction, not
  the bare `size` sphere, wherever the mesh gives it; this has to be
  looked at in the browser on at least three rock shapes.

### Belt claims

- `claimable` accepts a belt or Trojan swarm. Same fee, same term, same
  desk. The survey requirement is the belt's own survey record under the
  same key the laser books to; the threshold is chosen in the plan after
  reading how a belt's coverage is recorded.
- One claim covers every rock in that belt.

### Drones on rocks

- Landed on a rock in a claimed belt, N plants a drone at the ship's spot.
  It digs the most valuable deposit the belt's survey has read, weighted
  by the rock's kind with the laser's own `LEAN` table. Rate and hopper
  are the planet drone's.
- N beside it empties the hopper; Shift+N picks it up. The on-screen drone
  pointers show it. Tonnes are booked to the belt's ledger, as the
  laser's are.
- No per-rock exhaustion. (My call, and a change from what I first said:
  a 100 m rock is millions of tonnes and a drone digs under half a tonne
  a day, so a per-rock tally would be bookkeeping no player could reach.
  The belt's own total still depletes.)
- If the rock is destroyed (torpedo, or cut away to nothing) the drone on
  it is lost, and the player is told when and where.
- A drone on a rock rides the rock: its position is the rail plus its
  spot, every time it is asked for.

### Drop pips

- On the survey map of a world with a live claim, clicking a cell the
  survey has read places a pip instead of dropping at once. The readout
  names it in the map's own terms: X/Y on the flat map, latitude and
  longitude on the globe. Clicking a pip removes it.
- At most as many pips as drones aboard. Pips are saved.
- Each frame in flight, for each pip on the world being orbited: when the
  ship is within `Survey.RANGE_R` radii and the point under the ship comes
  within `PIP_RELEASE` of the pip while closing on it, the pod goes: the
  existing `deployAt` runs for that cell (same 0.3 t, same refusals), the
  pip is removed, and a line says so. "Just behind it" is read as:
  release on the approach, so the pod comes down on the pip rather than
  past it. The test steps time coarsely enough to cover warp, so a pass
  cannot be skipped between two frames.
- A refusal at release time (no reaction mass, claim lapsed) keeps the pip
  and says why, once per pass.
- Landed on that world, a click still walks a drone over at once, as now.
- Rocks have no map; a rock drone is planted by landing.

### Mining start

- The Sump's fit gains the grav-drive (dropping whichever fitted item the
  plan finds least useful to the demo if the slots are full), the belt's
  claim is pre-filed and its survey pre-read enough to plant, and the
  start rock is one large enough to land on whose first cut pieces are
  still ore. The opening line mentions the drive and N.

### Saves

Additive: the grav-drive's on/off, `landedAt` on a rock (it already
stores a body id; a rock's id resolves through the stand-in), rock drones
(a drone record with the field id and index), and `G.pips`. A 1.7.2 save
loads unchanged.

### Tests

New files, each added to a group in `tools/run-tests.js`: grav-drive pull
and its refusals; rock touchdown, the landed pose staying on the rock over
a long warp, liftoff; belt claim; rock drone plant / dig / collect /
recover / rock destroyed; pip release on a pass, at warp, and its
refusals; save round trip of all of it and a 1.7.2 save loading. The
mining start's checks extend `test/showcase.test.js`. The landing and the
pips are also looked at in the browser.

## Later: the landing computer (planned, not built here)

A fitted module that flies the descent: from a low orbit, pick a pad or a
spot on the ground, and it runs the de-orbit, the braking burn and the
final flare inside `landingDamage`'s free band, gear down, and refuses in
words when the drive cannot hold the world's gravity. The parts exist:
`polarPlan` style burn planning, the autodock, and the liftoff rule. It
gets its own design once this lands.

## Settled after review (2026-12-12, my calls unless marked)

These override the text above where they differ.

1. **The pull is gentle by construction.** A free fall from 0.5 km at
   2 m/s² arrives at about 45 m/s, and `landingDamage` charges from 20.
   So the drive also limits the closing speed on the held rock to
   `GRAV_SETTLE` (3 m/s) inside its reach: it brakes as well as pulls. A
   hands-off settle is free. And it will not pull with the gear up: "gear
   down first".
2. **Only the held rock is solid.** There is no ship-to-rock collision in
   the source today (the impact loop walks `sys.bodies` only), and this
   work does not add one in general. With the drive on and holding, the
   one rock it holds is solid for the ship; every other rock, and every
   rock when the drive is off, stays as it is now. Rocks under
   `ROCK_LAND_MIN` are never held.
3. **Ring chunks are not held.** Belt and Trojan field members only. In a
   ring the drive says "ring ice will not hold a ship" and does nothing.
4. **`LEAN` picks what a rock drone digs, not how fast.** The rate uses
   the belt's own grade for that commodity, never more, so a rock drone
   cannot out-earn the belt's survey.
5. **Pips release at closest approach, and the instant drop stays.**
   A pip releases at the pass's closest approach if that is within
   `PIP_CROSS` (15 degrees of arc over the ground), which a pod can cover.
   If the pass is wider, nothing drops and one line says by how much:
   "your orbit passes 40 degrees north of the pip". Placing a pip under an
   orbit that will not cross it says so at once. Shift-click keeps
   today's immediate drop from anywhere in range.
