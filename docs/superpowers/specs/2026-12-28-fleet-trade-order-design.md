# The fleet Trade order: design

Date: 2026-12-28. Status: **approved by the owner on 2026-12-28, with the
ship trading on the trading house's terms ("For the owner" 2). The other
items under "For the owner" stand as this design's calls until she rules
otherwise. Stage 1's plan is
`docs/superpowers/plans/2026-12-28-fleet-trade-order-stage-1.md`.**

Checked the same day by three independent readers against the code (a
builder's read, a balance and exploit read with a 90-day simulation over
20 systems, and a read for saves and determinism). What they found is in
this version; the figures in "The numbers" are theirs.

## What was asked

On 2026-12-28 the owner asked for two things, in this order:

1. A ship of yours that you are not flying can trade by itself for the best
   return on investment in the star system it is in.
2. That is the basis of a fleet-wide Trade order, which can be sent to one
   ship or to several over the FTL radio.

This is the Trade order from the list of fleet orders asked for on
2026-12-21 (the Follow me design names it and says it needs a market
analyser). Follow me was the first of that list. This is the second.

## Why

*My reading, for the owner to correct.* A fleet today can be sent to a
port, set to skim or cut, put on your wing, or handed to a trading house.
The first three do not use a merchant ship as a merchant. The fourth does,
but only where a house has an office, only in person, on the house's
account, at the house's judgment and for the house's cut. There is no way
to say "you are a trader, you know this system, go and make money" to
your own ship on your own purse, and none at all from another star. The
Trade order is that.

**What the house is still for** once this exists: it trades between stars,
it needs no fitting on the ship, and a good house out-earns your own
ship's order (see "The numbers").

## What exists today

- **Orders.** Send to a port, put to work (skim, cut), recall, Follow me,
  Hold, Come to me (`src/fleet.js`, `src/wing.js`). They are given at the
  fleet desk (`src/fleetdesk.js`), on a yard's FLEET tab
  (`src/screens.js`) and, for some, over the radio. Each refuses in words.
- **The trading house** (`src/tradingfirm.js`). The only automatic trading.
  A house at about one civilian port in eight takes your hulls and a
  budget, trades them in this system and up to four others on its own
  account, reads boards that are days old with a clerk's error (by its
  rating), keeps about 8 to 22 % of a quarter's profit, and pays the
  hull's wages and berths meanwhile. It picks the run with the most profit
  per second. It is opened and closed only in person at its office.
- **Prices** (`src/economy.js`). A port sells only what it exports (and
  hydrogen) and buys anything it lists. A price is a closed-form function
  of the port, the good and the time. The house prices its own lots from
  that closed form plus a saved footprint of fleet trades
  (`G.firms.foot`), which it reads 1.7 times as deep as the counter does
  and remembers on a 16-day half-life. There is no tax or docking fee on a
  trade.
- **Every claimed system has trade to do.** On two galaxies (445 systems)
  the smallest has 6 market ports, the median about 15, and every one has
  17 to 25 goods with a positive margin between two of its ports.
- **Legs.** `Fleet.planLeg` gives time and reaction mass between two ports
  for a given ship: a median of 33 to 67 hours for a Talon across a home
  system, about an hour between two ports of one world.
- **The radio** (`src/radio.js`). Orders go by letter or call to one ship:
  come, make for a port, stand down, hold. `Radio.mailOrder` takes one
  ship and needs no window. Nothing anywhere addresses several ships.
  "Stand down" today only knows a working ship.
- **Two fittings could be "the market analyser".** The Market survey array
  (`tradescan`, 7,800 cr, sold where development is 0.45 or better): reads
  every market in the system and shows the best run; the Mule, Longhaul,
  Leviathan and Trader carry one from new, a Talon does not. The Trade
  analyser (`portanalyser`, 1,000 cr, in the easy and normal trade
  starts): one port's month on a graph; it ranks nothing.
- **No ship of yours is robbed, stopped or lost while trading for a
  house.** One-way legs are not prey, and nothing off stage touches a
  fleet ship.

## The numbers

A read-only simulation of this order: 20 systems, 90 days, a rating-3
pilot, the house's turn times (12 hours between two ports of one world, a
day and a half across the system), her real leg times, prices walked down
the shelf, and her own trades remembered. No wages or fees charged.

| Hull (price) | cr a day on a 20,000 stake | Hull price earned back in |
|---|---|---|
| Talon (40,000) | 4,954 | 8 days |
| Mule (169,000) | 5,046 | 33 days |
| Longhaul (315,000) | 5,209 | 60 days |
| Leviathan (975,000) | 4,905 | 199 days |

What that says:

- **Income follows the stake, not the hull.** On 20,000 cr all four hulls
  earn the same, and a Leviathan sails 4 to 13 % full. On 50,000 cr they
  earn about 6,300 to 7,700 cr a day.
- **This is not new to the game.** A Talon handed to a house with 50,000
  cr already makes a median 505,000 cr a quarter at rating 3 and 710,000
  at rating 5 before commission (`tools/measure-firms.cjs`, run today),
  which is about 440,000 and 554,000 after it. Flying the same runs
  yourself every hour of the quarter makes about 5.9 million.
- **The terms she trades on decide where she lands.** For a Talon on
  50,000 cr over a quarter: priced as you are at the counter, 569,000 cr
  (a rating-5 house, with none of its conditions); priced as the house
  prices its own trades, 265,000 cr (between a rating-2 house at about
  105,000 and a rating-3 house).
- **Turn times alone do not change the picture.** At four times the
  house's turns a Talon still earns its price back in 24 days.
- **Several ships.** Four Talons in one system each make about 65 % of
  what one makes alone.

## Goals

1. A fleet ship ordered to trade buys, carries and sells inside her own
   system, again and again, choosing each run for the best return on her
   stake, until she is stood down.
2. It is your money: you give her a stake, and what she makes is yours.
3. The order can be given under your own star at the fleet desk and a
   yard's FLEET tab, and over the FTL radio to one ship or several at any
   star.
4. She keeps trading while you are in another system. For the same orders
   and the same purse the result is the same whatever the frame rate, the
   time warp or where you are, and across a save and a load.
5. You can always see what she is doing and what she has made, and every
   refusal says why.

## Not in this design

- Trading between stars. The house does that; a later stage of this order
  could, and nothing here prevents it.
- Contraband, waste and military fuel. She trades what a house trades
  (`TradingFirm.legalGood`).
- Passengers, contracts and missions.
- Danger. A trading ship is not attacked, inspected or lost. See "For the
  owner" 5.
- The other fleet orders (hire crew, upgrade, orbit, land and mine).

## What would make this a failure

- **Better than the house in every way.** An order that needs no office,
  takes no cut, reaches every system by radio and also out-earns a good
  house leaves the house with nothing to offer. See "For the owner" 2.
- **A different answer after a load**, or one that depends on where you
  were standing or how long a frame was.
- **A ship that silently does nothing**, sits rent-free, or loses the
  stake with no word.
- **A stake that vanishes** when she is sold, boarded, foreclosed or lost.

## Approaches

**A. A new order of the ship's own, booked with the house's hulls
(chosen).** A module of its own holds the order, the choosing and the
words. It prices from the same closed form and the same saved footprint
as the house, on the same terms, so the two see each other's trades. The
one change to the house: its booking loop becomes the one loop for both
kinds of hull, in time order. Two separate loops would make the result
depend on how much time one frame covers, because a house hull deciding
on day 5 must already have seen a Trade ship's purchase on day 3.

**B. Teach the trading house to take orders.** A "local only, no
commission" contract that the desk and radio can open. Least new code.
Rejected: the house's shape is an account at an office with a quarterly
review, and its ship refuses your orders by design. The ask is for an
order to a ship and money that is plainly the player's.

**C. One fixed run, repeated.** You name the good and the two ports and
she shuttles. Rejected as the whole answer: the ask is for her to find the
best return herself, and a fixed run goes stale in days as her own trades
move the prices. It could be a second mode later.

## The design

### 1. What she needs, and what refuses

- **A Market survey array fitted to her.** Checked on her own record at
  each decision, not only when the order is given: "she has no market
  survey array fitted". *See "For the owner" 1.*
- A pilot. On a berth at a lit port with a market, in a system with at
  least two.
- **Nothing aboard she may not trade.** Contraband, waste, military fuel
  or contract freight in the hold refuses the order and names the cargo.
  Legal cargo already aboard is sold on her first run where a port lists
  it and counts as profit.
- Not a partner's ship (the house and the wing refuse those too).
- Not under way, working, following, lent to a house, or in arrears. Each
  has its existing refusal.

**And while she trades, everything else refuses her in turn**, in one
sentence used everywhere: "she is trading on your account - stand her
down first". That covers a port order, work, Follow me, Come to me,
handing her to a house, loading a contract onto her, taking command of
her, trading her in and selling her. About twenty-five places test for a
house hull today and each gains this sibling.

### 2. The stake

The order carries a sum, the **stake**. It leaves your credits when she
takes the order and is hers to buy cargo with. After each sale, anything
she holds above the stake is paid to your credits at that moment. So the
stake stays whole while she profits and your purse grows as she goes. A
run that loses money comes out of the stake. When the order ends, what is
left comes back to you.

- A whole number of credits, at least a least stake (measured: enough for
  a worthwhile lot) and at most your purse at the instant she takes the
  order. "you have N cr, and the stake is M cr" otherwise.
- The desk offers stakes in steps, up to the most she could use from the
  port she lies at.
- A stake worn down until no run clears the floor ends the order with a
  letter and returns the rest.
- **You pay her crew's wages as now, and she pays berth as the house's
  hulls do**: at each stop, and for each day she waits. So an order with
  nothing to do is not free storage. *This is part of "For the owner" 2.*
- **Every way she can leave your fleet returns the stake first**: sold,
  foreclosed, lost, given away. One function ends the order and pays back
  what she holds, and all five places that remove a ship call it.

### 3. Choosing a run

Each time she is free at a port she looks at every run she could make
from where she is: every legal good this port sells, to every other lit
market port in the system that lists it, whatever its livery.

For each she finds the tonnage that does best, not simply the most she
can carry (a full hold walks the price down its own shelf), within her
hold, the shelf and the stake, and works out:

- **profit** = proceeds there when she arrives, less cost here now;
- **days** = her turn at the clamp plus the leg, timed with the load
  aboard.

She takes the run with the most **profit per day**. Since the stake is
set aside whether she spends it or not, that is the best return on the
stake per day, which is how the desk shows it: "9 % of the stake a day".

*Why not profit divided by the cost of the lot.* That rule was the first
draft, and the check showed what it does: at Mirven it sends a Mule out
with 160 t of hydrogen for 10,066 cr a day when 160 t of robotics would
make 70,784, because the hydrogen is cheap and the rest of the stake sits
idle. It picks a different run in 30 to 49 % of decisions.

- A run must clear a floor, as the house's must (there, 150 cr and 4 % of
  the lot's cost). A lot whose cost is zero or less is never a run.
- If nothing from this port clears it she may run empty to the port whose
  best run is best, by the same measure. Otherwise she waits a day and
  looks again.
- A run that lost money is not tried again for a week; the list is hers.
- Her information is the survey array's: every board in the system as it
  is now. No stale boards, no clerk's error. What she cannot know is the
  price when she arrives; she uses the closed-form forecast.

### 4. The terms she trades on

**The house's own, in full**: its turn at a clamp (12 hours between two
ports of one world, a day and a half across the system), its depth (her
trades dent a price 1.7 times as deeply as yours at the counter) and its
memory of those dents (16 days). With her legs from `Fleet.planLeg` and
berth as in section 2.

On those terms a Talon on 50,000 cr makes about 265,000 cr a quarter:
more than a poor house, less than a sound one, with the stake back in
your hands the moment you stand her down. *This is "For the owner" 2,
and the one decision that moves her income most.*

Reaction mass is not charged, as the house does not charge it.

### 5. On rails

She is a timetable, not a simulated ship. Her record holds what she is
doing now and when it ends, and every buy, departure, arrival and sale is
booked at its own instant in her own system.

- **One loop books house hulls and Trade ships together**: earliest
  instant first, a hull before a review at the same instant, ties by the
  ship's id. It runs every tick for every star and again at a desk, as
  the house's does now, so there is never a backlog to work off when you
  come home. Every decision moves her clock forward by a positive, finite
  amount.
- **She prices only from the closed form plus the saved footprint**, with
  the house's own depth and half-life for reading and for writing, so the
  footprint really is one. The chooser, the booking and the desk's
  preview all use the same function, so the preview and the first run
  agree.
- **She never reads the live market near your ship or your own trading
  ledger.** Neither is saved, and reading them would give a different
  answer after a load. She does press her trades into the real market, as
  the house does, so you see her dent at the counter.
- **Known and accepted, as it is for the house:** she does not see your
  own trades. If you empty a thin shelf beside her she still buys at the
  price she forecast.
- **One mend to existing code:** a far system's ship-trade shortfalls are
  attached only at the star you are in, so a far ship can price slightly
  differently after a load. This work attaches them for any star, which
  mends the same fault for the house.
- No random draw is needed. If one turns out to be, it comes from a
  forked substream keyed to her, never `Math.random`.
- While you are in her system she is in the sky as a freighter on a
  one-way leg, as an ordered ship is now.
- **Cost.** One decision is some hundreds of price quotes. The plan
  measures the milliseconds for one, and the hitch of building a far
  system the first time after a load, on the target machine.

### 6. Several ships

Each ship chooses for herself, in the order the loop reaches her. The
first ship's purchase is in the footprint before the second looks, so two
ships do not both fill up on the same thin shelf. No fleet-level planner
is needed. Measured: four Talons in one system each make about 65 % of
one alone.

### 7. Giving the order

**Under your own star**, at the fleet desk and on a yard's FLEET tab: a
new heading TRADE with one row per stake step. The detail line is the
run she would start with: "64 t of alloys to Carrow Ring: 4,100 cr in 14
h · 9 % of the stake a day". Enter gives it; the answer is in her pilot's
voice. A trading ship shows STAND HER DOWN where a working ship shows
RECALL. Not from the seat's own Fleet tab, which keeps to the wing.

**Over the FTL radio**, at the set, by letter or by call:

- To one ship: a new order the reader understands ("trade, stake 20000",
  "go and trade with 20000"). It moves a ship and spends credits, so it
  is read back in full before it is sent: "an order: trade on a stake of
  20,000 cr". **By radio the stake must be named**: an order with no
  figure is answered "trade on what stake?" and nothing is sent. The
  stake is taken when the order lands, never when it is sent, and a ship
  that finds the purse short then says so in her reply.
- **To several ships: new rows in the call list, "All your ships" and,
  where you have two or more at one star, "Your ships at Mirven".** M
  writes one letter to all of them. Trade and stand down can go to a
  group, and a request for a report can. Come-to-me and make-for-a-port
  cannot (a port named in one system means nothing in another) and are
  refused in words before anything is sent; so is a live call to a group.
  Each ship gets the order after her own delay and answers in her own
  letter, so one who cannot do it says why and the others carry on. The
  read-back gives the total: "an order to 4 ships: trade, 20,000 cr each,
  80,000 cr in all".

**Standing her down.** "Stand down" by radio and STAND HER DOWN at the
desk learn the Trade order. She finishes the run she is on, sells, and
berths where she sold; the stake and the last profit are paid. Hold does
not end trading. If her pilot is gone at her next decision the order ends
there, with a letter, and any cargo stays aboard at what it cost.

### 8. What you see

- Her row on the Fleet tab, the desk and the yard: "trading → Carrow
  Ring, 64 t of alloys, alongside in 9 h" or "trading at Carrow Ring,
  next run in 3 h", then "made 12,400 cr in 6 runs since 3 Mar · stake
  20,000 cr".
- Her last few runs, on her row's detail and in her report.
- The six-line trade ledger, per sale, when you are in her system.
- The journal: one line per ship per day she sold, and one when she
  stands down. Not a line per sale: four ships would push everything else
  out of the log in five weeks.
- Letters without being asked, only for trouble or an ending: nothing in
  this system pays (once, not daily); a run that lost money; stood down;
  nobody at the helm.

### 9. Measured before it is fixed

A measuring tool runs the order for a quarter on 20 to 40 seeds, for each
merchant hull, alone and four ships together, by stake size, and reports
income per day, how often she waits, and the share of her runs on her two
busiest lanes.

It is set beside what the game already has, each confined to one system
so the comparison is fair: the same hull at a rating-2, rating-3 and
rating-5 house, the same runs flown by hand, and the same hull skimming.

**Target** (if "For the owner" 2 is agreed): a Trade ship clears more
than a rating-2 house and less than a rating-3 house after its
commission. The least stake and the floor are set from the measurement
and written down with it.

### 10. Saves

Additive; the save version stays at 6. The order lives on the ship's
record, which is saved whole, and the footprint is created in the shape
the save already keeps. An older save loads with nobody trading.

Opened in an older build she is an ordinary parked ship with her cargo
aboard; the order and the stake are carried untouched and resume when the
save comes back to a build that knows them, unless she was sold there.
The changelog says so.

A save is untrusted input, and nothing checks a fleet record today, so
the new module does, on load and before each booking: the stake, the cash
she holds and her totals are finite, not negative and bounded; her clock
and leg times are finite and not before the order began; her ports are
real ports of her own system with markets; the good is a real, legal
good; a sale is never more than her hold really has; footprint entries
are pairs of finite numbers. Anything else ends the order in words and
returns what can be returned. Every payment to your credits goes through
one function that refuses a sum that is not a finite, non-negative
number.

### 11. Stages

1. **She trades.** The choosing, the stake, the shared booking loop, the
   desk and yard rows, the words, standing down, the refusals everywhere
   else, the measurement.
2. **By radio, to one or several.** The new order in the reader, the
   group rows, the letters. This touches the same radio tables as Follow
   me stage 2's follow order, so it is built after that lands.

Each is a plan of its own and ends with working, tested software.

## For the owner

1. **Which fitting is "the market analyser"?** This design uses the
   Market survey array (7,800 cr), fitted to the ship that trades. The
   other reading is the Trade analyser (1,000 cr), which reads one port
   only.
2. **How much should she earn?** This design puts her on the house's
   terms, which lands a Talon on 50,000 cr at about 265,000 cr a quarter:
   above a poor house, below a sound one. The other end is your own
   counter terms: about 569,000, level with the best house, with no
   office, no cut and no minimum. Either way the stake comes back in
   days, as a house account already does; I have dropped my first target
   that no hull should pay for itself inside a quarter, because the
   game's houses already break it.
3. **"Best return on investment" is the most profit per day on the
   stake.** Not profit over the cost of each lot, which the check showed
   leaves most of a stake idle.
4. **The stake leaves your purse and profit comes back sale by sale.**
   The other way is for her to draw on your credits with a ceiling.
5. **Legal goods only, and nothing can happen to her.** No piracy,
   inspection or loss while she trades, as for the house's ships. Risk
   would be a design of its own for both.
6. **By radio the stake must be named**, so the read-back always states
   what will be spent.
7. **Group orders are trade, stand down and report.**
8. **She calls at any lit market port**, Navy and Syndicate ones
   included, as the simulation assumed. A house's ships do the same.
9. **Is a fleet that earns while you do something else what you want at
   this size?** Four Talons with arrays and 50,000 cr stakes cost about
   390,000 cr and, on the terms above, would bring in roughly 700,000 cr
   a quarter between them with no risk (four times 265,000 at 65 %). The brakes available are the terms in 2, a
   limit on ships trading in one system, or danger (5).

## Left to the builder

File and function names; the record field's name (not `rec.trade`, which
is the house's); how the shared loop is lifted out of the house; the
exact strings, within the examples here; the stake steps; where the group
rows sit in the call list; who is in "All your ships" (every ship the
call list would let you write to).
