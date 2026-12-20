# Slipspace as an artery: the tunnel, the open far end, and braking — design

Date: 2026-12-16. Status: **approved by Astra 2026-12-16
("this design captures what I want for it"). Nothing built.**
For the release after 1.7.3. Part 1 of four (the whole arc is at the end).

## Intent

Astra: "slipspace is really just a kind of arterial line from one massive
body to another, with branches where interdictions will take place". The
journey "needs some kind of additional texture on its hyperbolic shape as
you approach the other end." And ships stop by "charging [their shields] to
be as positively statically charged as possible and using the solar wind
itself as a plasma parachute, but on the front of your ship."

So a jump should look like travelling down something that was already there,
towards light you can see from the moment you go in, and end with the ship
doing something physical to stop.

Why it comes first: Wren's drive is only special if the ordinary one has
rules. This part sets the rules that part 4 breaks.

## Goals

- The tunnel is a place with walls, a shape and a far end.
- The far end is open from the moment of entry: to the pilot inside, and to
  anybody waiting in the destination system.
- Interdictors come from somewhere you can see.
- Arriving costs your shields something, and where you point matters.

## Non-goals

- Wren's drive, its violet eruption and the blindness (part 4).
- Relativistic kill missiles. Astra: "a bit of scary lore that we don't
  actually use in game". People talk about them; nobody has or meets one.
- Longer jumps. An empty lane still takes about seven seconds of real time.
- Changing transit times, fuel, range or interdiction odds.

## How it works today

- A jump is a 1.5 s charge, a 4.4 s tunnel and a 1.3 s exit. If the
  timetable says somebody else is in the corridor, the tunnel instead lasts
  the crossing and you fly it.
- Inside is drawn flat: rings and streaks about a vanishing point. The blue
  tear appears only in the last fifth.
- A blue wake appears in a system when a ship arrives, and fades over
  sixteen hours.
- A hunter enters 6% of the corridor behind you and runs you down.
- You arrive past the frost line on the same bearing as the main world, with
  your nose on it. Arriving does nothing to your shields.

## Approaches considered for the tunnel

1. **More detail on the flat drawing.** Cheap, works everywhere. It cannot
   bend, and a branch would only ever be a picture of a hole.
2. **A real tube on the graphics card (picked).** A textured tube with bends
   and openings, which the ship travels down. Nothing else is drawn inside
   slipspace, so the card has the whole frame for it. Machines without
   WebGL2 keep the flat drawing, with the new shape and the far light added.
3. **Looking out through a glassy tunnel at real stars going by.** Pretty,
   but it says you are in space moving fast. You are not in space.

Astra left the choice to Claude ("determine which works best").

## The tunnel

- **Shape.** Wide at the red mouth, narrowing to a throat, flaring again at
  the blue mouth: a hyperbola turned about its length. It bends gently, like
  a vessel, so the far mouth swings in and out of view.
- **Each lane is always itself.** Bends, branches and texture come from the
  pair of stars, so the same run looks the same every time, and the way back
  is the same tunnel the other way round.
- **Walls.** Long fibres running with the direction of travel, over slower
  ring-like ridges. The wall turns slowly; pulses of light run along the
  fibres in both directions. The lightning already on the walls stays.
- **Colour.** Dark wine near the red end, violet in the throat, blue towards
  the far end. What has gone past you still turns red.
- **The far end.** Light from the star you are going to, pushed blue. It is
  there from the first frame as a point, and swells as you close. A red
  dwarf's is a dimmer, more violet blue; a hot star's is nearly white.
- **Branches.** Openings in the wall where other lanes join, each on the
  side a neighbouring star lies, three to six to a tunnel. Most are dark.

## Interdiction from the branches

- A hunter shows first as light in a branch, then comes out of it and falls
  in behind you. It gets the same gap, speed and lock time as now, so the
  odds do not move: this changes what you see, not who wins.
- If you are torn out, you go through the wall at the nearest branch.
- Other traffic joining or leaving the lane may also use one.

## Both ends open at once

- A civilian or military drive opens the far mouth as it enters the near one.
  In the destination system a blue tear appears **when the ship sets off**,
  not when it arrives. It starts as a pinprick, swells over the last six
  hours, and the ship comes out of it. It then fades as it does now.
- Scanning one that is still opening gives the hull class and roughly how
  long until it arrives, read as well as today's wakes are. A wake baffle
  hides who it is, as now; it cannot hide that somebody is coming.
- This is true of your own jumps. Nobody reacts to yours yet; that arrives
  with later work.
- To measure first: how many are open at once in a busy system. If it
  clutters the sky, only the last six hours are drawn.

## Braking on the shields

- **What you see.** The flash, then your shields visible ahead of the bow as
  a bright curved front, streaming back past you for about three seconds
  while your speed falls to what it is today. Other ships arriving nearby
  show the same front.
- **Why it works.** The solar wind is mostly protons, so a positively charged
  shield is pushed back by it. You have to be facing the star.
- **What it costs.** You arrive with your shields drained, and they recharge
  in the ordinary way. A quiet star gives less wind to push on, so it costs
  more. First numbers, to be tuned against fights at arrival:

  | Star | Shields left |
  |---|---|
  | M (red dwarf) | 25% |
  | K | 35% |
  | G | 45% |
  | F | 55% |
  | A | 65% |

- **No shields, or shields already below that:** you take longer to stop and
  come out half again as far from the main world. Never hull damage: a new
  pilot in a ship without shields must be able to jump.

## Where you point

Your braking front throws hard radiation ahead of you, towards the star.
Today every arrival is lined up with the main world, so every jump would
fire it at somebody.

- **By default the drive offsets your arrival** so the line to the star
  misses every inhabited world. The cruise in is slightly longer.
- **"Straight in" is a choice on the jump page.** It puts you on today's
  bearing, nose on the world.
- **Straight in at a world people live on, with thin air or none, costs 2
  standing** with whoever holds it, and traffic control says why. It is not
  a crime: no fine, no bounty. Thick air stops it, so there is no cost there.
- The jump page says which case it is before you commit.

## Constraints

- Same seed, same galaxy: nothing here draws from an existing random stream.
- Saves stay at version 6. "Straight in" is one added setting.
- Must hold its frame rate on an RX 540. Measured before and after.
- No fast full-screen flicker. Flashes are single and no brighter than now.

## How we will know it works

- The same lane drawn twice is identical, and reversed on the way back.
- Interdiction: same catches and escapes as before over a large run of
  simulated jumps.
- No ship arrives without its tear having been open for the whole crossing.
- The default arrival line misses every inhabited world, for every system in
  three seeds.
- A ship with no shield can jump anywhere it can today, unharmed.
- Looked at in the running game: entry, throat, a branch with a hunter in it,
  the flare, the braking front; and the flat version with WebGL2 off.

## Claude's calls, for Astra to change

The shield numbers, the six hours, three to six branches, 2 standing, the
default offset with "straight in" as the choice, and no hull damage ever.

---

## The whole arc, as agreed so far

**1. Slipspace** (this document).

**2. The Pax Scientifica and the ruins.**
- The Pax is a faction that buys science data and precursor artefacts.
- About one system in ten has ruins. The number differs by galaxy (Claude's
  range: 25 to 65 systems of 450).
- **Each of those has four to eight sites** (Astra), "strewn across rock or
  embedded in ice, and often in fragments, but still worth a fortune". So
  landing on rocks, walking them and digging are how you work a site.
- That makes 100 to 520 sites in a galaxy. A fortune at each would swamp the
  economy, so finding and digging have to be slow and costly, and what the
  Pax can pay has to be limited. To be measured in part 2's own design.

**3. The hunt.**
- Rumours mark target stars to search. Some are wrong.
- Late-game: the fuel and the time are the price.
- Almost everything found is fragments. A few sites hold a whole working
  part. Ten parts build a drive of Wren's kind.
- **The Pax has Wren's original** (Astra) and likely means to build the real
  thing, maybe better. So you and the Pax want the same parts.
- Proposed by Claude, not yet confirmed: nine whole parts are out there, no
  more than one to a system; the tenth is only in the Pax vault, which makes
  the heist the finale; parts others find change hands and can be followed.
- Already agreed on 2026-12-14: selling a part to the Pax ends your chance at
  the full set.

**4. Wren's drive.**
- Choose any point in space, even empty, along a path. No tear at either end
  while under: "like a superluminal submarine".
- Coming out is violent: violet, magenta and white, with a particle shower,
  "a localized, momentary white hole that pukes out a starship".
- You are blind at first: shields white, then Cherenkov blue, then green,
  then clear.
