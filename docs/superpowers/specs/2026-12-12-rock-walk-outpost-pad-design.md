# Walking a rock, a rock outpost, and its pad — design

Date: 2026-12-12. Follows `2026-12-12-asteroid-drones-grav-drive-design.md`
(the grav-drive, landing on a rock, belt claims, rock drones), which is
built on branch `crawler-playtest-fixes`.

## Intent

Astra: "let the crew walk out onto the rock to set up a mining outpost,
upon which a landing pad with elevator can be set up." And, correcting a
first sketch that kept the walker on a flat patch round the hull: "we want
the crew to be able to walk off the flat patch, and that allows there to be
minable rock without a landing strip set up. The mining drone will FLATTEN
it out on its own later for construction."

So a rock stops being somewhere a drone sits and becomes somewhere you
stand, work, and come back to. The order of things is the point:

1. You land on raw rock with the grav-drive. No pad, no strip.
2. You walk out over the rock as it really is, lumps and all.
3. On foot you found a mining outpost where you choose.
4. A mining drone flattens a site by itself, later.
5. On the flat site a landing pad with an elevator is built.

## Goals

- Step off the lift onto a rock and walk its real surface, anywhere on it.
- Found an outpost on a rock, on foot, at the spot you stand on.
- A drone on that rock levels a building site without being flown or told
  how; the levelled ground is real (drawn, and stood on).
- A pad with an elevator goes up on the levelled site, and under it a
  port dug into the rock: one landing pad, and a habitat where the mining
  crew live out of the radiation of deep space. A ship can set down on the
  pad without a grav-drive. The elevator runs between the pad and the port.

## Non-goals

- A trading port. Astra, asked what is at the bottom of the elevator: "I
  will want the port itself but it will only have one landing pad and be
  mostly for just mining crew to habitate in out of the radiation of deep
  space." So it is a port, and a small private one: no public market, no
  second berth, no shipyard.
- NPC traffic to rock ports, NPC outposts on rocks.
- Walking on planets beyond the existing flat patch.
- The landing computer (designed in outline in the earlier spec).

## Anti-goals

- A flat plain to the horizon drawn where there is a boulder. This is why
  walking a rock was refused until now.
- A walker lost for good. Losing the rock's hold must cost time, never the
  career (the spacewalk's safety line already works this way).
- A pad a ship is parked inside of. The pad's ground and the drawn ground
  must be the same surface.

## Constraints (project doctrines that bite here)

- Same seed, same universe: nothing here draws from `Math.random()`; any
  new generated quantity gets its own forked substream.
- Nothing frozen in absolute space: the walker, the outpost, the site and
  the pad are all held in the rock's own frame (lat/lon on the rock, or
  mesh-local), and re-derived from the rail each frame.
- Saves are additive; the version stays 6; old saves read as "no rock
  outposts".
- Every refusal says why, in words.
- Thresholds are measured over 20-40 seeds before they are chosen: the
  smallest rock that can take an outpost, the tonnes a site costs to level.
- Per-frame cost is counted against four mobile cores. The walker asks the
  rock's surface every frame; that query is about 30 microseconds today.

## Approaches

**How the walker is held.**

- *A. The flat-patch walk, tilted onto the face.* Cheapest: the existing
  outside-walk in the ship's frame. Rejected by Astra: it cannot leave the
  patch, and it draws a plain.
- *B. A surface walker in the world frame (chosen).* The walker has a real
  position, as the spacewalk does (`eva.js`), and is held to the rock's
  drawn mesh by the grav-drive: feet on the surface `Rings.rockSurface`
  gives, head along the face's normal, eased across a facet's edge so the
  view does not snap. Drawn the way the spacewalk is drawn - the real rock
  and the real ship - so there is no patch to fall off.
- *C. Fly the suit along the rock.* The spacewalk as it is, near a rock. No
  new walker, but it is not walking, and founding "where you stand" has
  nowhere to stand.

**How the site is levelled.**

- *A. A timer, then a pad appears.* Rejected: nothing is seen to happen
  and the ground does not change.
- *B. The drone digs the site flat (chosen).* Levelling is digging: the
  spoil goes in the drone's bin as ore at the rock's grade, the site is
  flat when a measured tonnage is out, and the rock's mesh shows a level
  shelf there. Ground queries read the shelf, so what is drawn is what is
  stood on.

## The design

**Walking.** With the grav-drive on and the ship landed on a rock, the
lift at the surface lets you step off (suit on; it is vacuum). You walk on
the rock's drawn surface, anywhere round it. The drive is your weight: the
HUD says so. If the drive goes off, the ship lifts, or the rock is
destroyed while you are out, the walk becomes the existing spacewalk with
its safety line home - a nuisance, not a loss. Back at the lift's foot,
the usual prompt takes you up. With the drive off, the lift still comes
down and refuses the step with the reason.

**Founding.** Out on the rock, with a live claim on its belt, two crew
aboard and the frame's price (15,000 cr, as on a world), a key founds an
outpost where you stand. The two crew stay and it stands in five days, as
the crewed pod's does. It is the existing outpost record, on a rock: it
keeps bins, it gathers the bins of your drones **on the same rock**, and
it is marked on the HUD. Refusals: no claim, too few crew, not enough
credits, rock too small (threshold to be measured), already one on this
rock, too close to the ship's own feet.

**Levelling.** Once the outpost stands, one of your drones on that rock
(there must be one; the outpost screen says so if not) levels a site
beside the outpost on its own. Its spoil is ore in its bin. Progress shows
on the outpost screen and on the rock: the shelf grows as it digs.

**The pad and the port.** On the finished site, engineers posted to the
outpost dig down from it and build the pad over the shaft, from stores you
bring - the same dig that turns a world's outpost into a mining port today
(`outposts.js` tickDig, `Stations.foundDug`). What it opens is a port of
yours, in the rock: it has a name, it is a nav target, and a ship that
sets down on its pad is berthed and held without a grav-drive (the pad has
its own), so any hull you own can use it. It has **one pad** and no more
can be added. The elevator on the pad goes down to it.

What is down there is a habitat, not a market: the crew's quarters, under
enough rock to be out of the radiation; the outpost's bins and stores; and
your people - founders and engineers live there and are fetched or posted
from there. It draws no traffic and sells nothing to the public. Whether
you can sell your own ore or buy stores there is left to the builder, on
the rule that it must not become a second trading port by the back door.

**My call:** the habitat is walked the way your other ports are, using
whatever the existing mining port already gives a visitor; nothing new is
modelled for it beyond the pad, the lift and the one berth. If radiation
is already a mechanic for crew, the habitat is shelter from it; if it is
not, this is description and no new mechanic is added here.

## Left to the builder

- The walker's speed, eye height, and how facet edges are eased.
- The key for founding, the HUD wording, the outpost screen's new rows.
- The shelf's size (it must take the largest hull that can land on a
  rock) and how the mesh is cut; whether cut-rock craters join the ground
  at the same time (a deferred minor from the earlier branch).
- Measured numbers: minimum rock size, levelling tonnage, pad stores.
- Whether the pad model is procedural or a `ref/ports` model.
- How a one-pad port is told apart from a world's dug port in
  `stations.js` (traffic off, berths fixed at one, upgrades refused with
  a reason).

## Settled after the builder check (overrides the body where they differ)

A fresh reader checked this against the code. What it found, and how each
is settled. "My call" marks a decision Astra has not made.

**Found in the code - the plan must carry these:**

- *Outposts are one per claim, and a belt's claim is the whole belt.*
  Unchanged, a rock outpost would raise every drone's bin in the belt,
  pause them all while it builds, empty them all at once and block a second
  outpost anywhere in the belt. A rock outpost is scoped to its **rock**:
  the record carries the drone's `rock: { beltId, fieldId, i }`, and every
  reader of `onClaim` / `dronesOn` is audited (`claims.js`, `screens.js`).
- *"Near" is forty kilometres and needs a landed ship.* On a rock, near
  means on that rock (the rule `dronesNear` already took), and the walker
  counts as there, not only a landed ship.
- *A rock's stand-in body is absent after a load.* The outpost resolves its
  rock the way a drone does (`Claims.bodyOf`).
- *There is no outpost screen and nothing draws an outpost.* Both are new
  work here: a screen for a rock outpost (bins, crew, stores, the levelling
  and the dig), a model for it on the rock, and its HUD mark.
- *The spacewalk fallback is not free.* Today the suit is deleted while the
  ship is landed, its line is 300 m and snaps to length, and a suit passes
  through rock. For the fallback: the line is as long as the walker is far
  at the moment the hold is lost, reeling in is the cost, and the suit is
  solid against that one rock. "The ship lifts while you are out" is
  dropped - you are the pilot.
- *Craters only move existing vertices, and the ground query is shared by
  every rock of a shape.* The shelf is its own mesh laid into the face, and
  it joins the ground per rock in `Sim.rockGroundDir` / `rockOffset` and in
  the draw, not inside `Rings.rockSurface`.
- *Only a grav-drive makes a rock solid.* "The pad has its own" is a second
  way into `stepGravDrive`: a rock with a pad is a candidate for any hull,
  gear down, with the same pull, brake and settle.
- *Ramps as well as lifts.* Both let you off onto a rock.
- *The walker is stored in the rock's frame* and its world position derived
  each frame; "world frame" in Approach B describes how it is drawn.

**My calls:**

- *Levelling is a nominal tonnage, not the shelf's real volume.* The real
  volume is thousands of tonnes on a small rock (centuries at 0.45 t a day)
  and nothing on a big one, whose faces are already 100 m flat. So the site
  is level when the drone has dug a set tonnage of its ordinary ore since
  the outpost stood - aimed at about ten days for one drone, the number
  measured. The drone goes on earning, the spoil is its normal ore, and it
  is booked to the belt's ledger like any other.
- *No station licence for a rock's port*, and the Guild's stores contract
  works there as on a world. It is a crew habitat, not a trading station;
  its upkeep is the builder's to set low and say plainly.
- *Founding on foot needs no pod, no drone and no ore-grade test.* The
  drone is needed later, for the levelling. Founders are picked as the
  crewed pod picks them (engineers first).
- *Nothing lands on, or is founded on, a site while it is being levelled*;
  the refusal says so.

**Astra's to decide:** what happens to the people if the rock is destroyed.
A rock can be cut to nothing by a laser or broken by a torpedo, and today a
drone on it is simply lost. My recommendation, written here as the default
until Astra says otherwise: your own laser and torpedoes **refuse** an
occupied rock, in words ("your people are on it"); if it is destroyed
anyway, the outpost and port are lost and everyone on it becomes hands
adrift to be picked up, never dead.
