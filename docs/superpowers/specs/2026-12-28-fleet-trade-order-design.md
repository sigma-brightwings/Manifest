# The fleet Trade order: design

Date: 2026-12-28. Status: **draft for the owner's approval. Nothing is built.**

## What was asked

On 2026-12-28 the owner asked for two things, in this order:

1. A ship of yours that you are not flying can trade by itself for the best
   return on investment in the star system it is in.
2. That is the basis of a fleet-wide Trade order, which can be sent to one
   ship or to several over the FTL radio.

This is the Trade order from the list of fleet orders asked for on
2026-12-21 (the Follow me design, section "What was asked", names it and
says it needs a market analyser). Follow me was the first of that list.
This is the second.

## Why

*My reading, for the owner to correct.* A fleet today can be sent to a
port, set to skim or cut, put on your wing, or handed to a trading house.
The first three do not use a merchant ship as a merchant. The fourth does,
but only where a house has an office, only in person, on the house's
account, at the house's judgment and for the house's cut. There is no way
to say "you are a trader, you know this system, go and make money" to
your own ship on your own purse, and no way at all to say it from another
star. The Trade order is that.

## What exists today

- **Orders.** Send to a port, put to work (skim, cut), recall, Follow me,
  Hold, Come to me (`src/fleet.js`, `src/wing.js`, `src/fleetdesk.js`).
  Each refuses in words.
- **The trading house** (`src/tradingfirm.js`). The only automatic trading.
  A house at about one civilian port in eight takes your hulls and a
  budget, trades them in this system and up to four others on its own
  account, reads boards that are days old with a clerk's error (by its
  rating), keeps 8 to 22 % of a quarter's profit, and pays the hull's wages
  and berths meanwhile. It picks the run with the most profit per second.
  It is opened and closed only in person at its office.
- **Prices** (`src/economy.js`). A port sells only what it exports (and
  hydrogen) and buys anything it lists. A price is a closed-form function
  of the port, the good and the time, plus the footprint of trades made
  there. `Economy.lotPrice` prices a lot down the shelf. There is no tax or
  docking fee on a trade.
- **Every claimed system has trade to do.** Measured on two galaxies (445
  systems): the smallest has 6 market ports, the median about 15, and every
  one has between 17 and 25 goods with a positive margin between two of its
  ports. The best bid-to-ask ratio in a system has a median of 3.7.
- **Legs.** `Fleet.planLeg` gives time and reaction mass between two ports
  for a given ship. A Talon's leg has a median of 33 to 67 hours across a
  home system and about an hour between two ports of one world.
- **The radio** (`src/radio.js`). Orders go by letter or call to one ship:
  come, make for a port, stand down, hold, report. `Radio.mailOrder` takes
  one ship and needs no window. Nothing anywhere addresses several ships.
- **Two fittings could be "the market analyser".** The Market survey array
  (`tradescan`, 7,800 cr, development 0.45 or better): reads every market
  in the system and shows the best run. The Trade analyser (`portanalyser`,
  1,000 cr): one port's month on a graph; it ranks nothing.
- **No ship of yours is ever robbed, stopped or lost while trading for a
  house.** One-way legs are not prey, and nothing off stage touches a fleet
  ship.

## Goals

1. A fleet ship ordered to trade buys, carries and sells inside her own
   system, again and again, choosing each run for the best return on the
   money laid out, until she is stood down.
2. It is your money: you give her a stake, and what she makes is yours.
3. The order can be given at the fleet desk to a ship under your star, and
   over the FTL radio to one ship or several at any star.
4. She keeps trading while you are in another system, and the result is
   the same whatever you do meanwhile, whatever the frame rate, and across
   a save and a load.
5. You can always see what she is doing and what she has made, and every
   refusal says why.

## Not in this design

- Trading between stars. The house does that; a later stage of this order
  could ("best route" across stars), and nothing here prevents it.
- Contraband, waste and military fuel. She trades what a house trades.
- Passengers, contracts and missions.
- Danger. A trading ship is not attacked, inspected or lost in this design.
  See "For the owner" 5.
- The other fleet orders (hire crew, upgrade, orbit, land and mine).

## What would make this a failure

- **Free money.** The house's first draft made 1.8 million a quarter from a
  50,000 budget, and the first skimmer paid for itself in four days. Both
  were mended by making the ship keep the lanes' hours. A Trade order that
  out-earns flying the run yourself, or that makes the house pointless, has
  failed. The brake is time, as it is for work and for the house.
- **A different answer after a load**, or one that depends on where you
  were standing.
- **A ship that silently does nothing**, or loses the stake with no word.

## Approaches

**A. A new order of the ship's own, beside the house (chosen).** A small
module of its own holds the order, the choosing and the booking. It uses
the same market functions the house uses and leaves the same kind of saved
footprint, so the two see each other's trades. The house is left as it is.

**B. Teach the trading house to take orders.** Give the house a "local
only, perfect information, no commission" contract that the desk and the
radio can open. Least new code. Rejected: the house's whole shape is an
account at an office with a quarterly review, and its ship refuses your
orders by design. The owner asked for an order to a ship, and money that
is plainly the player's. Bending the house to that would break what its
tests pin.

**C. One fixed run, repeated.** You name the good and the two ports, and
she shuttles. Simplest, and exact. Rejected as the whole answer because
the ask is for her to find the best return herself; a fixed run goes stale
in days as her own trades move the prices. It could be added later as a
second mode.

## The design

### 1. What she needs

- **A Market survey array fitted to her** (`tradescan`). It is the fitting
  that reads every market in a system, which is exactly what choosing the
  best run needs, and three of the four merchant hulls carry one from new.
  Without it: "she has no market survey array fitted". *My call; see "For
  the owner" 1.*
- A pilot, as every order needs.
- To be on a berth at a port with a market, in a system with at least two.
- An empty hold, or a hold she can sell: cargo aboard is hers to sell on
  the first run where a port lists it. Contract freight is never sold.
- Not already under way, working, following, lent to a house, or held for
  arrears. Each has its existing refusal.

### 2. The stake

The order carries a sum: the **stake**. It leaves your credits when she
takes the order and is hers to buy cargo with. After each sale, anything
she holds above the stake is paid to your credits at that moment, with a
line in the ledger. So the stake stays whole while she profits, and your
purse grows as she goes. A run that loses money comes out of the stake.
When she stands down, what is left of the stake comes back to you.

- The desk offers stakes in steps (the house's dialogue does the same)
  with the most she could use, which is her hold filled with the dearest
  good on offer in the system.
- "you have N cr, and the stake is M cr" when you cannot cover it.
- By radio the stake is a number in the order ("trade, stake 20000"); with
  none given she asks for the least that fills her hold with the best run
  she can see, and refuses if you have not got it.
- You pay her crew's wages as you do now. She pays no berth fee while she
  trades, as a working ship does not.

### 3. Choosing a run

Each time she is free at a port she looks at every run in the system that
she could make from where she is: every good this port sells, to every
other market port that lists it, in the quantity her hold, the shelf and
the stake allow.

For each she works out:

- **cost**: the lot priced down the shelf here, now;
- **proceeds**: the lot priced into the shelf there, at the time she would
  arrive;
- **profit** = proceeds less cost;
- **return** = profit ÷ cost;
- **days** = her turn at the clamp plus the leg.

She takes the run with the highest **return per day**. That is the reading
of "best return on investment" this design uses: money laid out earns the
most for each day it is tied up. Raw return alone would send her five days
across the system for a 300 % run when a 250 % run next door takes six
hours. *See "For the owner" 2.*

- A run must clear a floor, as the house's must (there, 150 cr and 4 % of
  the cost). The figures here are to be measured, not copied.
- If nothing from this port clears the floor she may run empty to the port
  whose best run is best, if the trip is worth it by the same measure.
  Otherwise she waits a day and looks again, and says so once.
- A run that lost money is not tried again for a week (the house's rule).
- Her information is the survey array's: every board in the system, as it
  is now. No stale boards and no clerk's error. That is what the fitting
  is for, and it is the Trade order's edge over a poor house. What she
  cannot know is what the price will be when she arrives; she uses the
  closed-form forecast, which is right unless someone else trades there
  first.

### 4. Time is the brake

She keeps the lanes' hours: the house's turn at a clamp (12 hours between
two ports of one world, a day and a half across the system) plus the leg
from `Fleet.planLeg` for her hull, her load and her pilot. These are the
starting figures. The final ones are set by measurement (section 9), to
meet the targets the owner agrees there.

Reaction mass is refilled free at each clamp, as work and the house have
it.

### 5. On rails

She is a timetable, not a simulated ship. A trading ship's record holds
what she is doing now and when it ends; a single time-ordered queue books
each buy, departure, arrival and sale at its own instant, in her own
system, whether or not you are there. This is the house's booking pattern,
and it runs from the same place (`Fleet.tick`, and at a desk).

- Prices come from the closed-form stock plus the saved footprint of fleet
  trades. Not from the live stepped market near your ship, and not from
  your own trading ledger: neither is saved, and reading them would give a
  different answer after a load. Her trades are added to the saved
  footprint, the same one the house's are in, so every fleet ship sees
  what the others have done to a price.
- No random draw is needed. If one turns out to be, it comes from a
  forked substream keyed to her, never `Math.random`.
- While you are in her system she is in the sky as a freighter on a
  one-way leg, as an ordered ship is now.

### 6. Several ships

Each ship chooses for herself, in the order the queue reaches her. Because
the first ship's purchase is in the footprint before the second looks, two
ships do not both fill up on the same thin shelf: the second sees the
price the first left and takes it only if it is still the best she has.
No fleet-level planner is needed for that.

### 7. Giving the order

**At the fleet desk** (a ship under your star): a new heading TRADE, with
one row per stake step. The detail line is the run she would start with
and what it should make: "64 t of alloys to Carrow Ring: 4,100 cr on
9,800 cr in 14 h". Enter gives it. The answer is in her pilot's voice.

**Over the FTL radio**, at the set, by letter or by call:

- To one ship: a new order the reader understands ("trade", "trade for me",
  "go and trade", "trade, stake 20000"), read back before it is sent, with
  the existing delay, reply letter and "Cannot do it: why".
- **To several ships: a new row in the call list, "All your ships" (and one
  per star where you have two or more: "Your ships at Mirven").** M writes
  one letter to all of them. Trade, stand down, hold and report can go to
  a group; come-to-me and make-for-a-port stay one ship at a time, because
  a port named in one system means nothing in another. Each ship gets the
  order after her own delay and answers in her own letter, so one who
  cannot do it says why and the others carry on. A stake in a group order
  is each ship's stake, and the read-back says the total: "an order to 4
  ships: trade, 20,000 cr each, 80,000 cr in all".

**Standing her down** is the existing order ("stand down", or RECALL at
the desk). She finishes the run she is on, sells, and berths where she
sold; the stake and the last profit are paid. A ship lost to arrears or to
her crew leaving ends the same way with what she has.

### 8. What you see

- Her row on the Fleet tab and the desk: "trading → Carrow Ring, 64 t of
  alloys, alongside in 9 h" or "trading at Carrow Ring, next run in 3 h",
  then "made 12,400 cr in 6 runs since 3 Mar · stake 20,000 cr".
- The ledger and journal, per sale: "Kestrel sold 64 t of alloys at Carrow
  Ring: 4,100 cr on 9,800 cr".
- On a call or in answer to "report": the same, and her last few runs.
- Letters without being asked, only for trouble or an ending: nothing in
  this system pays (once, not daily); a run that lost money; stood down.
  A sale is not a letter; the inbox would drown.

### 9. Measured before it is fixed

A measuring tool runs the order on 20 to 40 seeds for a quarter, for each
merchant hull, alone and four ships together, and reports income per day,
the return on the stake, how often she waits, and how prices move.

It is compared with three things the game already has:

1. flying the same hull on the best runs yourself;
2. the same hull handed to a house of rating 3 and rating 5;
3. the same hull skimming.

*Proposed targets, for the owner:* a Trade ship earns less than you would
flying her, more than a poor house and about what a good house clears
after its commission inside one system; and no hull pays back its own
price in under a quarter of a year. The turn times and the floor are tuned
to those and written down with the measurement.

### 10. Saves

Additive, and the save version stays at 6. The order lives on the ship's
record, which is saved whole. An older save loads with nobody trading. A
save made with a ship trading, opened in an older build, shows a ship with
an unknown field and is otherwise sound: the stake would be stranded on
her, which the changelog must say.

Everything read back from a save is checked: a stake or a clock that is
not a finite number ends the order and returns what can be returned.

### 11. Stages

1. **She trades.** The choosing, the stake, the booking, the desk row, the
   words, standing down, the measurement. One ship, under your star or
   left behind.
2. **By radio, to one or several.** The new order in the reader, the group
   rows, the letters.

Each is a plan of its own and ends with working, tested software.

## For the owner

1. **Which fitting is "the market analyser"?** This design uses the Market
   survey array (7,800 cr), fitted to the ship that trades. The other
   reading is the Trade analyser (1,000 cr), which every start kit has but
   which reads one port only.
2. **"Best return on investment" is read as return per day.** The other
   reading is the highest return on a single run however long it takes.
   The desk can show both figures either way.
3. **The stake leaves your purse and profit comes back sale by sale.** The
   other way is for her to draw on your credits directly with a ceiling,
   so nothing is set aside; simpler to explain, but a bad day elsewhere
   could leave her unable to buy, and a ship at another star spending your
   purse while you shop is hard to follow.
4. **Legal goods only.** She will not carry contraband, waste or military
   fuel even where they pay best.
5. **Nothing can happen to her.** No piracy, inspection or loss while she
   trades, because nothing off stage touches any fleet ship today. Risk
   would be a design of its own and would apply to the house's ships too.
6. **She is on the lanes' hours**, so she is slower than you would be.
   The targets in section 9 are the proposal.
7. **Group orders cover trade, stand down, hold and report**, not
   come-to-me or make-for-a-port.
8. **The desk can give Trade free under your own star; the radio is for
   other stars.** That is the rule every other order follows.

## Left to the builder

File and function names; the record field's name (not `rec.trade`, which
is the house's); whether the choosing shares code with the house or
stands beside it; the exact strings, within the examples here; the stake
steps; where the group rows sit in the call list.
