# The shield brake — design

Date: 2026-12-21. Status: **approved by Astra, 2026-12-21** ("Approve brake design", answering
whether a faster brake should free the cruise and jump drives sooner, with every arrival held
until she has stopped). **Built the same day** to the plan at
`docs/superpowers/plans/2026-12-21-shield-brake.md`. Astra the same day: it goes out with
everything else unreleased as 1.9.0.

### Built (2026-12-21): what the build found and decided

- **A jump did not carry the ship.** The first whole jump in the play test came out on the
  plain brake at four pips. On master every jump handed back a factory Talon with only
  credits, fuel, reaction mass and cargo copied onto it, so there were no pips and no shield
  to read. Fixed on its own branch (`fix/jump-keeps-ship`, `test/jumpkeeps.test.js`) and
  merged into this one; the brake cannot work without it.
- **Read from the game:** the hold is 11.3 s balanced, 8.0 s at four pips, 16.3 s at none.
- **The glow, measured** (software renderer, a Talon 0.8 AU from Mirven, wind 0.51; mean
  light over the shell beside the hull): idle 64.6; ringing 24 s, 82.0 at `RING_LIT` 0.25 and
  88.1 at 0.40; ringing 12 s, 74.4 and 77.6. `RING_LIT` is 0.40, `RING_WIND` 1.5. What shows
  is mostly the wind's rose, so far from a star the field barely changes.
- **So the STATUS panel says it too** (not in the plan): the shield row reads
  "20 / 40 ring 18s" in amber while it rings. A shield that will not recharge has to say why
  somewhere she is already looking.
- **The autopilot's refusal was every frame, not every second.** Without the guard the
  auto-dock approach was refused aloud 313 times in five seconds of the hold; with it, none.
- **The jump page's seventh row is covered by the overlap test** at three screen sizes with
  its longest text.
- **After the whole-branch review:** silent running now says "SHIELD RINGING n s" when the
  ring drops cover she already had; the ring runs down in cruise (my ruling: section 3 says
  it "runs down in game time", and running straight in to a world is what a fast brake is
  for); the drag factor is taken to the nearest 0.05 so the curve cache is bounded at 77
  tables; a new career, a load and a replacement hull start with no hold and no glow.
- **After the whole-suite run:** the arrival watch (`?start=arrival`) waits out the hold as
  well as the glow. Before, a hidden tab ended the glow with the hold still on, and the watch
  counted a jump the drive refused and stalled a minute. Found by `render.test.js`.
- **For Astra to rule on:** time warp. The hold is real seconds and the ring and recharge are
  game seconds, so two real seconds at 100x clear a 24 s ring and refill the shield while six
  seconds of hold remain. On an empty arrival that makes four pips free.
- **Still to do, and needing a person:** the three play checks below, and a look on a real
  GPU. The prices and ring times stay a first table until then.

## Intent

Astra, 2026-12-21:

- "for the braking can we have the shields turned up higher for faster
  braking, but at the cost of brightening or lengthening the amount of time
  the shields respond to being impinged upon by solar wind?"
- Asked whether that should be a look only at first or matter in play:
  "Matter in play".
- Asked what a hard brake should cost: "Paid in shield".

So: the shield pips you hold as you come out of slipspace decide how hard the
exit field brakes you. More pips, a faster brake. The price is taken out of
the shield, which comes out of a hard brake "ringing": brighter under the
solar wind, and slow to settle.

## How it works today (surveyed 2026-12-21, master `db356ec`)

- The arrival brake is **something you see and nothing else**. The curve is
  `Slip.arrivalBrake(sec)` in `src/slipspace.js`: pure, on the wall clock,
  17 seconds long, stopped at 11.3 s. `startArrival()` in `src/main.js`
  starts it as she passes through the blue rift; `arrivalNow()` feeds the
  glow, the halo, the arcs and the canopy wash.
- Where she comes out is fixed by `enterSystem` and does not depend on the
  brake: a circular orbit about the star, out past the frost line and
  1.6 times the habitable zone's outer edge.
- The cruise drive, the jump drive and the intercept assist are free the
  moment the tunnel ends. They already share one refusal, `portHasYou()`,
  for "the port has you on its rail".
- The shield: 40 points, recharges 1.2 a second once 6 seconds have been
  quiet (`Combat.update`, counted in game time). Pips are in
  `src/systems.js`: eight across four channels, two each when balanced,
  four at most in one.
- Silent running (`ship.silent`, the shroud suite) is worked out each frame
  in `combat.js`.
- Nothing about an arrival is saved. Shield charge is.

## Goals

- Shield pips at the moment of emergence set the brake: four pips is
  visibly and usefully faster than none.
- A hard brake costs shield, in a way the player can read before the jump
  and feel after it.
- Balanced pips look exactly as an arrival looks today.

## Non-goals

- Other ships' arrivals. Only the player's brake changes in this cut.
- New detection rules (who notices whom, and from how far).
- Moving where she comes out. Measured below: it buys about a second.

## Anti-goals

- A setting with one right answer. If four pips is always best, or never
  worth it, the design has failed.
- A cost the player only finds out about afterwards. The jump page says the
  price before she goes.
- A free hard brake for a ship with no shield, or an empty one.

## Constraints

- Additive, and no save-version bump (doctrine 4). An old save loads as a
  ship that is not ringing.
- Refusals say why, and for how long (doctrine 5).
- Numbers are measured, and the ones below are a first table to be checked
  in play before they are fixed (doctrine 6).
- No random draws anywhere in this. Nothing generated changes.

## Approaches

**What the brake buys.** Two ways were weighed.

1. *Come out nearer the world.* This is what Claude first proposed to Astra.
   Measured over 88 systems of three seeds
   (`tools/measure-arrival.js`): the gap between
   the exit and the aimed world is 0.86 AU at the median, and a Talon's
   cruise drive tops out at 250c, half an AU a second. The whole gap is
   1.7 seconds of flying at the median and under 4 seconds in three
   systems out of four. Shrinking it by a third saves about a second, and
   about 60 kg of reaction mass. **Dropped: it would not be felt.**
2. *Be free of the corridor sooner.* While the exit field is still shedding
   the corridor, the cruise drive, the jump drive and the intercept assist
   will not engage. Thrusters and weapons work throughout. A faster brake
   frees her sooner. **Claude's pick; Astra approved it on 2026-12-21.** It is where brake time is worth
   something: running from whoever was waiting at the exit, chasing a wake,
   and above all after being torn out beside another ship.

**What it costs.** Three ways were put to Astra on 2026-12-21: paid in
shield, paid in being seen, paid in heat. **She picked paid in shield.**
Being seen needs detection rules the game does not have. Heat would mostly
shed unnoticed in open space.

## The design

### 1. The brake by pips

The shield pips held when `startArrival()` fires scale the drag in the
arrival curve. Measured with the curve's own constants
(`tools/measure-brake.js`):

| Shield pips | Drag | Stopped at | Peak glow |
|---|---|---|---|
| 0 | x0.4 | 16.3 s | 20,100 K |
| 1 | x0.65 | 13.5 s | 22,400 K |
| 2 (balanced) | x1 | 11.3 s | 24,700 K |
| 3 | x1.5 | 9.5 s | 27,000 K |
| 4 | x2.2 | 8.0 s | 29,300 K |

Balanced is today's curve unchanged. The glow, halo and arcs all
follow the scaled curve, so a hard brake is shorter and hotter to look at
and a soft one longer and redder. (Corrected after review, 2026-12-21: this
said the rift follows it too. As built the rift behind her opens and closes
on its own clock at every factor, `Slip.arrivalRift(sec)`, which is right:
the rift is the corridor's, not the shield's.)

### 2. Held by the corridor until she has stopped

From emergence until the brake has stopped her, the cruise drive, a new
jump and the intercept assist refuse, through the same door as
`portHasYou()`, and say how long is left: "Still shedding the corridor,
cruise in 6 s". About 0.9 s of the brake passes inside the tunnel's exit,
so the wait in the seat is roughly 7 s at four pips, 10 s balanced and
15 s at none.

This is new for every arrival, balanced included: today there is no wait.
It lasts as long as the light show already does.

A pause does not run the wait down and time warp does not shorten it.

### 3. Paid in shield

A brake harder than balanced is paid for out of shield charge at the moment
of emergence, and leaves the shield ringing.

| Shield pips | Charge spent | Rings for |
|---|---|---|
| 0, 1, 2 | nothing | not at all |
| 3 | 10 of 40 | 12 s |
| 4 | 20 of 40 | 24 s |

- **Ringing** means the shield does not recharge. It still stops hits with
  whatever charge it has left.
- **The solar wind keeps it ringing.** The ring runs down in game time, and
  runs down more slowly the harder the wind blows on her: at half speed in
  the strongest wind. The wind strength is the one the shield's idle glow
  already uses. Measured over the same 88 systems it is 0.14 at the median
  exit and at full strength at the median aimed world. So a pilot who
  brakes hard and runs straight in to a world close to its star rings for
  up to twice the times above; one who waits out in the thin wind does not.
- **Brighter while it rings.** The wind glow on the shield is drawn
  brighter in proportion to the ring left. This is the "brightening" Astra
  asked for, and it is how the player sees the state without a readout.
- **No cover while it rings.** Silent running will not hold: the shroud
  says "Shield still ringing from the brake, no cover for 14 s".
- After the ring, the shield recharges as it always has: 10 points in
  about 8 s, 20 in about 17 s.

At four pips that is roughly 40 to 65 seconds with half a shield or less,
in exchange for being free of the corridor 3 seconds sooner than balanced
and 8 sooner than none.

### 4. No charge, no hard brake

- A ship with no shield generator always brakes at balanced. Her pips do
  not change it either way.
- A shield that cannot cover the price pays what it has and brakes only as
  much harder than balanced as it paid for. An empty shield brakes at
  balanced.

### 5. Said before the jump

The jump page shows the brake she is about to get from the pips she holds:
"Shield brake: 4 pips, stopped in 8 s, costs 20 of 40 shield, rings 24 s or
longer near the star". It changes as the pips are moved.

### 6. Saved

One new number on the ship: the seconds of ring left. Absent in an old
save, which loads as not ringing. No version bump. The wait in section 2 is
not saved; a reload ends it, and it is at most 16 s.

## To measure before fixing the numbers (doctrine 6)

- Fly ten arrivals at each of 0, 2 and 4 pips and time, from the seat, how
  long until cruise engages and until the shield is full again.
- Torn out beside another ship at 0 and at 4 pips: who has the better of
  the first thirty seconds. If 4 pips never loses, raise the price; if it
  never wins, lower it.
- Check the 12 s and 24 s ring times against how long a run in to the
  aimed world really takes from the seat, spool-up included.

## Left to the builder

- How the pip factor reaches `arrivalBrake` (an argument, defaulting to 1
  so every existing caller and test is unchanged).
- The exact words on the jump page and in the refusals.
- How much brighter the ringing glow is drawn, judged by eye against the
  idle glow.

## Open for Astra

1. Answered 2026-12-21: yes, a faster brake frees the drives sooner, and
   every arrival is held until she has stopped.
2. Still open, and not blocking the build: are the prices right as a first
   table (a quarter of the shield at three pips, half at four)? To be
   settled by flying it.
