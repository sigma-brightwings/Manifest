# Custom hulls: ordering a ship you designed

Status: agreed with Astra, 2026-12-28. Builds on the ship designer.

## What it is for
A design drawn in the ship designer can be walked deck to deck, priced as it
is drawn, ordered at a shipyard, and flown when it is delivered.

## What was decided
- **Between decks.** Walk it goes to every deck, by the design's own lifts,
  stairs and ladders.
- **Ordering.** A shipyard offers "Design your own", which opens the designer.
  An order needs a design with no problems. She is built over days and
  delivered to the fleet like any other ordered ship.
- **What costs.** Every room by type and size, and every door, lift, ladder
  and extra deck.
- **Paying.** Each part lists materials. The yard takes what the player
  chooses from the hold and charges credits for the rest, plus labour. With no
  materials the whole price is credits.
- **Balance.** A copy of a game ship costs about what ships of her size do.
- **Outside.** Built from her rooms. Plain and boxy to begin with.

## Approaches to the outside
1. Wear an existing hull's model. Least work, but the outside would not match
   the rooms. Not chosen.
2. **Build it from the rooms (chosen by Astra).** The outside always fits the
   inside. Landing gear, docking and damage need a generated model.

## How it is built (builder's calls)
- `src/customhull.js` holds pricing, order checks, her figures, her interior
  plan and her generated outside.
- Each designed ship is her own row in `Combat.HULLS`, kept non-enumerable, so
  lists of hulls for sale, traffic and wrecks never pick her up.
- The game's glass cockpit stands ahead of the designed cockpit room and joins
  it by an arch. The designer draws it, and refuses a room in front of it.
- Sizes S, M and L can be ordered. XL is refused for now: those hulls berth,
  launch craft and ride trams in ways a drawn plan does not describe yet.
- The save keeps the design's plan beside the order and the ship. It is
  untrusted input: read by the strict plan parser, never run, and a plan that
  does not parse is dropped without breaking the load. No save version bump.

## Not in this piece
Shaped or styled outsides, power routing, telescoping legs, XL designs.
