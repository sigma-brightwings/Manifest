# The fleet Trade order: design

Date: 2026-12-28. Status: **approved by the owner on 2026-12-28, with the
ship trading on the trading house's terms ("For the owner" 2). The other
items under "For the owner" stand as this design's calls until she rules
otherwise. Stage 1's plan is
`docs/superpowers/plans/2026-12-28-fleet-trade-order-stage-1.md`.**

**Stage 1 was built and measured on 2026-12-28 and 29: see "Stage 1 as
built" at the end. The measurement corrected some figures below; each is
marked where it stands, with the old figure kept. The least stake, and
whether she stays on the terms she trades on, were put to the owner with
the tables; she ruled on 2026-12-29 that the terms stand and the least
stake is 5,000 cr.**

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

> **Found 2026-12-29 (stage 1's measurement, `tools/measure-trade.cjs`,
> 20 careers, 91 days).** The table above was not taken on the terms the
> owner ruled for on 2026-12-28. On the house's terms, with berth paid,
> the same four hulls on 20,000 cr make a median of:
>
> | Hull (price) | cr a day on a 20,000 stake | Hull price earned back in |
> |---|---|---|
> | Talon (40,000) | 2,219 | 18 days |
> | Mule (169,000) | 2,478 | 68 days |
> | Longhaul (315,000) | 2,577 | 122 days |
> | Leviathan (975,000) | 2,187 | 446 days |
>
> That is about half the table. With the house's depth and memory put
> back to the counter's, the same tool gives a Talon 5,298 cr a day on
> 50,000 cr and four ships 60 % each, which is where the old table and
> its 65 % sit: they are read as taken on the counter's terms, and the
> 265,000 cr a quarter below as taken on the house's. The old table is
> kept above as it was written.

What that says:

- **Income follows the stake, not the hull.** On 20,000 cr all four hulls
  earn the same, and a Leviathan sails 4 to 13 % full. On 50,000 cr they
  earn about 6,300 to 7,700 cr a day.
  *(Found 2026-12-29: income still follows the stake and not the hull,
  but on the house's terms the hulls make 2,187 to 2,577 cr a day on
  20,000 cr and 2,836 to 3,369 on 50,000, not 6,300 to 7,700.)*
- **This is not new to the game.** A Talon handed to a house with 50,000
  cr already makes a median 505,000 cr a quarter at rating 3 and 710,000
  at rating 5 before commission (`tools/measure-firms.cjs`, run today),
  which is about 440,000 and 554,000 after it. Flying the same runs
  yourself every hour of the quarter makes about 5.9 million.
  *(Found 2026-12-29: those are houses free to trade between stars.
  Kept to one system, as she is, the same Talon and 50,000 cr make a
  median 165,421 cr at rating 3 and 323,410 at rating 5 before
  commission, 143,916 and 252,260 after it, and 6,773 after it at rating
  2; the same runs flown by hand in one system make about 3.0 million.)*
- **The terms she trades on decide where she lands.** For a Talon on
  50,000 cr over a quarter: priced as you are at the counter, 569,000 cr
  (a rating-5 house, with none of its conditions); priced as the house
  prices its own trades, 265,000 cr (between a rating-2 house at about
  105,000 and a rating-3 house).
  *(Found 2026-12-29: her figure holds, 262,028 cr measured with berth
  paid. The houses it was set between were not confined to one system.
  Beside houses that are, at 6,773, 143,916 and 252,260 cr after
  commission for ratings 2, 3 and 5, she is above the rating-3 house and
  level with the rating-5 one.)*
- **Turn times alone do not change the picture.** At four times the
  house's turns a Talon still earns its price back in 24 days.
- **Several ships.** Four Talons in one system each make about 65 % of
  what one makes alone.
  *(Found 2026-12-29: on the house's terms it is about 44 % each, and
  the four lose money on about 9 % of their runs where one alone loses
  on none. The 65 % is read as a counter-terms figure; see the note
  under the table.)*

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

> **Found 2026-12-29.** Measured, she makes 262,028 cr a quarter after
> berth, so the figure stands. "More than a poor house, less than a
> sound one" does not: beside houses kept to one system she is above the
> rating-3 house (143,916 cr after commission) and level with the
> rating-5 one (252,260). Whether she stays on these terms is with the
> owner; nothing was tuned.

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

> **Found 2026-12-29.** On the house's terms, four Talons on 50,000 cr
> each make about 44 % of one alone (four Mules 45 %), and lose money on
> 9 to 12 % of their runs where a ship alone loses on none. The 65 % was
> not taken on these terms; with depth and memory put back to the
> counter's the same tool gives 60 %. The mechanism above is as built:
> no planner, each ship in the loop's order.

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
  20,000 cr". (As built the time is a span, and until her first run is
  finished the sentence is "no run finished yet · stake 20,000 cr": see
  decision 11 under "Stage 1 as built".)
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

> **Found 2026-12-29.** The target was not met: she is above it (255,840
> cr a quarter after berth and her pilot's wages, against 6,773 at
> rating 2 and 143,916 at rating 3). The plan's answer to a measurement
> outside the target is to tune nothing and put it to the owner, which
> is what was done. The floor was set (150 cr and 4 %); the least stake
> was not, and stayed provisional at 5,000 cr until she had ruled.
>
> **Ruled 2026-12-29.** With the tables in front of her the owner kept
> the house's terms as they are and set the least stake at 5,000 cr. The
> reasoning put to her: in play a house is not kept to one system, and a
> sound one trading between stars still out-earns her; and four ships in
> one system each make about 44 % of one alone.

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
   *(Found 2026-12-29: at the measured 44 % and not 65 %, four Talons
   on 50,000 cr bring in about 456,000 cr a quarter between them, 1,253
   cr a day a ship, not 700,000.)*

## Left to the builder

File and function names; the record field's name (not `rec.trade`, which
is the house's); how the shared loop is lifted out of the house; the
exact strings, within the examples here; the stake steps; where the group
rows sit in the call list; who is in "All your ships" (every ship the
call list would let you write to).

## Stage 1 as built (2026-12-28 and 29)

Stage 1 was built from its plan on 2026-12-28 and 29, reviewed once on
the 29th, and measured the same day. This section is what was actually
built, where it differs from the design or the plan, and what waits for
the owner. Rulings are restated in plain prose; the code and its tests
are the authority where this section and the plan differ.

**Two things were not settled by the build and were put to the owner:
the least stake, and whether she stays on the terms she trades on. She
ruled on 2026-12-29: the house's terms stand, and the least stake is
5,000 cr.** The measurement puts
a Talon on 50,000 cr at 262,028 cr a quarter after berth (255,840 after
her pilot's wages) against houses kept to one system at 6,773, 143,916
and 252,260 cr after commission (ratings 2, 3 and 5). The target in
section 9 was between the rating-2 and rating-3 houses; she is above the
rating-3 house and level with the rating-5 one. Four ships in one system
each make about 44 % of one alone. Nothing was tuned in answer.

### The plan's sixteen decisions, as built

1. **No desk edge.** Built so: her terms carry edge 0
   (`TradingFirm.orderTerms`). She also reads no stale board and no
   clerk's error, as the design has it.
2. **No insurance.** Built so. Berth is her only cost out of the stake.
3. **Berth out of the cash she holds.** Built, and tightened by the
   review: the stop's berth is set aside before the lot is bought, so the
   most she is tried at for each far port is worked out from her cash
   less that stop's berth, and the whole berth is always there to take.
   (As first built the lot could take all her cash and about a tenth of
   the berth on small stakes was charged to nobody.) A waiting day's
   berth takes what she holds and never more. The weekly bill passes her
   over while she trades, and when the order ends her berth clock comes
   back holding what it held when the order was given, so no berth owed
   before the order is forgiven by giving it and standing her down.
4. **A worn-down stake ends the order** as the plan has it: no run clears
   on what she holds and either one would on the whole stake, or she
   cannot pay a day's berth. Otherwise she waits. Two additions: a buy
   the desk will not fill is a plain day's wait, with the worn-stake
   question asked at the next decision and not at that instant; and a
   hold with no free tonne ends the order with what she holds paid back
   (see 7).
5. **Tonnage on eighths.** Built so, ties to the smaller lot and the
   earlier good and port. Each candidate lot is timed over the distance
   of one planned leg a port at its own mass, and only the kept run gets
   a planned leg of its own; the times are the same as eight plans a
   pair. Where the desk cuts the lot she bought, the leg is timed again
   with what she carries.
6. **What she has made is one sum**: paid to you, plus what she holds,
   plus the cargo aboard at cost, less the stake. Built so.
7. **Legal cargo already aboard has no cost basis** and is sold at every
   arrival where the port lists it, in the port's own listing order,
   after her own lot. One arrival sells at most one hold's worth in all,
   and only a tonnage that is a finite number, so an edited cargo cannot
   pay out. A ship whose hold has no free tonne is refused the order
   ("her hold is full - unload her first"): she buys only into free hold,
   so she would have no first run on which to sell what is aboard.
8. **A sale completes even if her crew left during the leg**, and the
   order ends at the decision that follows, with a letter from the deck
   that says what is still aboard. Built so.
9. **Booking returns no lines.** Built so: she writes her own journal
   lines, ledger lines and letters inside the booking.
10. **The journal's daily line is written when the day is over.** Built
    so. An arrival that sells anything counts as one load on that line,
    also an empty leg that sold cargo she already had.
11. **"Since" is a span, not a date.** Built so: "made 12,400 cr in 6
    runs in 9.0 d  ·  stake 20,000 cr"; a loss reads "lost". Until her
    first run is finished it reads "no run finished yet  ·  stake 20,000
    cr" (2026-12-29, see "What a look at the running game found").
12. **Bounds for an untrusted record.** Built, and wider than the plan's
    list: every sum she keeps must be a whole number of credits; an idle
    order has no leg; a leg names its ports in words; a record that also
    carries a house's, a work, a port or a follow order "has two sets of
    orders". An order that cannot be read at all is ended by a separate,
    narrower ending that believes only her stake and her cash, each by
    its own test, writes one journal line and no letter. On a load only
    shapes are asked; her ports and her good are asked before each
    booking.
13. **Stake steps.** Built as planned. One case the plan did not cover:
    where her best start is an empty hop, the run after the hop gives
    the most she could use; with no run and no hop only the least stake
    is offered, and its row says nothing pays.
14. **Standing down an idle ship ends the order at once**; on a leg she
    finishes it. Built so. A leg with no arrival time is read as idle.
15. **Shortfalls are not pruned on a load.** Built so, with the residue
    the plan names. The attaching now also survives a saved list that is
    not a list.
16. **The ledger line is a record, never an input.** Built so. The line
    for her own lot shows its proceeds less its cost and the stop's
    berth; any other good sold at the same arrival has its own line at
    what it fetched, so one arrival's lines add up to the run's line in
    her log.

### Rulings made while building, beyond the sixteen

Each was the smallest change that satisfied this design where the plan
was silent or wrong against the source.

- **The loop's two questions came a task early.** `any` and `nextAt`
  were exported with the choosing, since the house's loop asks them from
  the moment the file is loaded.
- **A preview with no market port** answers "she is not berthed at a port
  with a market". The chooser returns one run for each good and port.
- **An ending pays only a real sum.** A holding that is not a finite sum
  of zero or more is not paid and the order still ends.
- **Refusal wording for cases the plan gave none**: a ship on station
  with no meeting named reads "where you called her"; a purse that is not
  a number reads as nothing; the clauses for a leg that cannot be
  believed ("her clamp is not in this system", "her leg ends at a port
  that is not there", "her lot is not hers to trade" and the like).
- **Her system** is found from her own star where her record names one,
  and from where you are only where it does not.
- **The burnt list and the log** take only a run with cargo. An arrival
  at a port that is gone or has no market sells nothing and does not
  throw.
- **The letters.** The ending letter is written for every ending, also
  one you ordered at the desk a moment ago and "she left your fleet";
  "stood down" is left unsaid as a reason. The "nothing pays" letter is
  written only when nothing pays, not for a buy the desk would not fill,
  and may be written again only after she has sold something.
- **One sentence from one place.** `Fleet.tradeWhy` answers the sentence
  for a trading ship and the wing's four doors ask it. A trading ship at
  a clamp has no time to arrival (`Fleet.eta` answers 0). Two doors keep the shape of
  their house sibling and name her: taking command and handing her to a
  house say "the *Name* is trading on your account — stand her down
  first".
- **The radio** adds her star's name to her row in the call list, and
  answers "stand down" with her own two sentences in place of the
  miner's.
- **Her prices and the unsaved ledger** (the review's one critical
  finding). The house's closed form read the market's unsaved ledger for
  the pace of chip-fed factories, so her price for computers, robotics
  and AI cores changed after a reload. Her terms are now marked so that
  the closed form is asked without that ledger. A house's own hulls are
  not marked and still read it.
- **The hop's preview** states the pair, hop and run together with both
  berths, since that is what she chose the hop by. As first built it gave
  the second leg alone, about twice the return.
- **The desk.** The row for a refusal no stake would change (NOT YET)
  stands last in her list, under the wing order and the formations, not
  with the stake rows: placed as planned it pushed FOLLOW ME off the foot
  of the desk for every ship without an array. A TRADE row asks both the
  refusals and the preview again when pressed. Her answer is the run
  without its percentage. The desk's answer line is drawn on up to four
  lines, where it was cut at two.
- **The yard** uses a short form for a free ship's TRADE ON row ("6 t
  medical supplies → Aubade Array  ·  30 % a day"), a shorter line under
  STAND HER DOWN than the desk's, one disabled row "cannot trade on your
  account" with the reason, and HER RUNS with her last three runs. Its
  rows are worked out once a second for each ship and at once when the
  purse, her clamp, fittings, hold or crew change.
- **The measuring tool.** Where a home system has no civilian port (3 of
  the 20 careers) she is parked at its most developed market of any kind,
  and `beside` leaves those careers out of every row, since a house needs
  a civilian port. "Idle" counts waiting days and every day after an
  order ended by itself. `least` judges her median against what the
  harbour bills the same hull parked, plus wages. The skimmer row is a
  Talon with the skimmer alone at the best site of those she may work.
  The tool counts ships whose runs, hops and waits do not add up to what
  she made: 0 of 977.
- **Tests.** The words file loads the radio itself; each test ship has
  her name in her id (see "For the owner to check" 20); the load's
  wiring has a file of its own that goes through the game's own save,
  restore and system lookup; and the review's removals were each tried
  and each now fails a named check. Not pinned, and said so: the journal
  wording of an unreadable order ended at a booking rather than on a load.

### What a look at the running game found (2026-12-29)

Three faults of wording; nothing she does changed, and no save is
touched.

- **A loss before any run.** The first stop's berth is charged when she
  casts off, so a minute into the order her row and the yard's HER RUNS
  read "lost 214 cr in 0 runs in 1 min". While no run is finished she
  now says "no run finished yet  ·  stake 20,000 cr". The sum underneath
  is the same and the berth is charged as before; from her first sale
  "made/lost N cr in R runs in T" stands. The journal line and the
  letter written when an order ends with no run behind it say "no run
  finished, 642 cr of berth paid in 2.0 d  ·  stake 20,000 cr", or only
  "no run finished  ·  stake 20,000 cr" where nothing was charged.
- **One arrival, three ways of saying when.** Her row used the house's
  span ("alongside in 4.5 d"), her answer and the desk's NO ORDERS line
  the fleet's ("108 h"), her answer by radio the same, and the yard's
  click the message log's age ("in 1d" under a row that said "41 h").
  All of them now ask `FleetTrade.span`, the one her row used: minutes,
  then hours, then days with one decimal past two days.
- **Her answer to TRADE a credit off the row it was pressed from**
  ("4,690 cr" under "4,689 cr", seen once). Not two roundings: the row
  is up to a second old when pressed, the order is given at the press,
  and the forecast of the far shelf had moved one credit of proceeds in
  between (measured on a Talon at 20,000 cr: 858 of 20,000 pairs of
  previews one second apart differ, each by a credit). Her answer is
  the run as the booking asks it at the instant the stake is taken,
  which is the run she flies, so it is left as the later figure and
  not forced to the row's. Pressed at the row's own instant the two
  agree to the credit, and a test holds both.

### The three limits, and the measurement

Measured 2026-12-29 with `node tools/measure-trade.cjs`: 20 careers
(seed0 to seed19), 91 days, a rating-3 pilot, the home system's most
developed civilian port, on the house's terms as ruled on 2026-12-28.

- **The floor's least sum: 150 cr. Final.** The house's own.
- **The floor's share: 4 % of what the lot cost. Final.** The rule: the
  house's own stands if fewer than 5 % of runs lose money at 4 %. The row
  that chose it (`floor`, one ship alone on 20,000 cr): at 4 % a Talon
  lost on 0 of 1,201 runs and a Mule on 0 of 1,218; none lost at 2, 6 or
  8 % either.
- **The least stake: 5,000 cr, fixed by the owner's ruling of 2026-12-29
  (it was left open until then).** The
  rule: the smallest listed stake at which a Talon's median income a day
  is more than parked berth and wages together (282 cr) and she is idle
  on under a quarter of days in at least nine careers of ten. By the
  `least` table that is 2,000 cr (299 cr a day, 20 of 20 careers; at
  1,000 cr the median is -4 and 17 of 20 orders ended by themselves).
  It was not set, because 2,000 cr clears its line by 17 cr a day on
  terms that are themselves in question, and any term changed in reply
  moves that row first. 5,000 cr (1,038 cr a day) meets the rule with
  room. The code marked it provisional and two checks held that mark
  until the ruling; they are now the plan's own two.

Headline figures:

- **`order`** (one ship alone). A Talon's median a day after berth:
  1,038 on 5,000 cr, 1,557 on 10,000, 2,219 on 20,000, 2,879 on 50,000,
  3,250 on 100,000. On 50,000 cr the five merchant hulls make 2,836 to
  3,369. No order ended by itself, no day was waited and no run lost
  money at 5,000 cr and up.
- **`beside`** (a Talon, 50,000 cr, a quarter, 17 careers, each kept to
  one system). The Trade order 262,028 cr after berth at the median
  (60,226 at the tenth percentile, 398,645 at the ninetieth), 255,840
  after her pilot's wages. Houses after commission: rating 2, 6,773; rating 3,
  143,916; rating 5, 252,260. The same runs flown by hand every hour,
  3,006,711. A Talon skimming, 28,165. **The target was not met: she is
  above it.**
- **`four`** (four ships, 50,000 cr each, one port, one instant). Four
  Talons each make 44 % of one alone and lose money on 9.2 % of runs;
  four Mules 45 % and 12 %. One alone loses on none.
- **`cost`** (a cloud machine, linux, node 22; **not** the machine the
  game is played on). One decision 3.17 to 3.34 ms at the median, 4.89
  to 7.06 at worst, against a limit of 5. A desk refresh of five previews
  15.23 ms at the median, 35.88 at worst, against 16. The first building
  of a far system 10.43 ms, 24.12 at worst. The medians are inside both
  limits and the worst calls are not.

### Every way out of the fleet

The design counts five places that remove a ship. The source has **six**
callers of `Fleet.remove`: sold at the yard, taken as your own, boarded
from a pod, lost in a wing fight, handed to a partner, and foreclosed. The ending is hooked inside `Fleet.remove` itself, not at
the callers, so a seventh cannot forget it.

### Deferred, and known

- The order by radio, the read-back and the group rows are stage 2.
- A trading ship under way is still drawn in the bay she left (item 12
  below).
- The shortfall residue of decision 15 (item 13).
- A house's hull still reads the unsaved ledger for chip-fed factories
  (item 19).
- The cost has not been read on the target machine (item 14).
- Whether a higher floor would help four ships in one system was not
  measured (item 3).

### For the owner to check

Each item says what was built, what the other reading is, and what it
would take to change.

1. **No desk edge and no insurance** (decisions 1 and 2). Built: she
   gets neither a house's better price at the desk nor its premiums. The
   other reading gives her both, as the house's terms in full. They pull
   opposite ways: the edge is a better price (0.8 % each way for a
   rating-3 house) and would raise her income a little, the premiums (on
   the hull by the day out of port, and 2 % of each lot) would lower it.
   The plan's note that both would lower it is wrong about the edge. To
   change: one field of her terms for the edge, a charge at each run
   beside the berth for the premiums, then the tables again.
2. **Where she lands beside the houses.** Built on the house's turn,
   depth and memory, unchanged. Measured, each kept to one system: she
   262,028 cr a quarter after berth and 255,840 after wages; a rating-2
   house 6,773, a rating-3 house 143,916, a rating-5 house 252,260. That
   is about 1.8 times the rating-3 house, with no office, no commission
   and no minimum. **Whether she stays on these terms was the owner's
   call: on 2026-12-29 she kept them.** The other readings this design already
   names: harder terms (a cut, a shallower market, a longer turn), a
   limit on ships trading in one system, or danger. To change: a term in
   one place (`TradingFirm.orderTerms`) or a new rule, then the tables
   again; the least stake is fixed only after that.
3. **The least stake and the floor.** The floor is fixed at 150 cr and
   4 % from the `floor` row above. **The least stake is 5,000 cr, ruled
   2026-12-29**; its rule would give 2,000 cr on that day's table. To
   change it: run `least` again and set the figure. Also to know: four ships in one system lose money on about one
   run in ten, which the floor's rule (a ship alone) does not read; a
   higher floor for crowded systems was not measured.
4. **A worn-down stake** (decision 4). Built: the order ends when a run
   would clear on the whole stake but not on what is left, or when she
   cannot pay a day's berth; a ship with nothing to carry otherwise
   waits, at a day's berth a day, for as long as her stake lasts. The
   other reading ends her below the least stake, which ends a ship staked
   at the least stake after one idle day. To change: one test in her
   decision.
5. **Standing down an idle ship is immediate** (decision 14). The other
   reading has her finish a turn first. To change: one branch.
6. **A sale completes after her crew have left mid-leg** (decision 8).
   The other reading leaves the lot aboard at cost. To change: a test at
   the arrival.
7. **Her row says a span, not a date** (decision 11): "in 9.0 d", where
   section 8 has "since 3 Mar". The game has no calendar of months. To
   change: a calendar, which is not this order's.
8. **The stake steps** (decision 13): the least stake, then 10,000,
   20,000, 50,000, 100,000 and 200,000 cr where your purse covers them
   and she could use them, five rows at most. The other reading is a
   typed sum. To change: the list, or a field at the desk.
9. **The yard is the short form.** A free ship's row there reads "6 t
   medical supplies → Aubade Array  ·  30 % a day", without the credits
   and the time, and the line under STAND HER DOWN is shorter than the
   desk's; the desk's sentences did not fit a yard row at 1100 wide. The
   other reading wraps the row onto two lines. To change: the yard's row
   drawing.
10. **Cargo already aboard is sold as pure profit** (decision 7), and a
    ship with a full hold is refused until she is unloaded. The other
    reading for the full hold has her hop to a port that lists what is
    aboard; that was not built. To change: a new kind of first run.
11. **Hold over the radio** answers a trading ship "Holding at …" and
    changes nothing. The other reading refuses it in her one sentence.
    To change: one line in the radio's hold.
12. **A trading ship under way is still drawn in the bay she left**, as
    a house's hull is, at four sites (`main.js` and `render.js`, two
    each). Older than this order and inherited. To change: the same test
    at each of the four, for both kinds of hull.
13. **The shortfall residue** (decision 15): about 0.002 % of one old
    delivery between a career that entered a system and one that did
    not. To change: prune by the event's clock and not the caller's.
14. **The cost figures are from a cloud machine** until they are read on
    the machine the game is played on, and nothing caches a preview
    beyond the desk's and the yard's one second. Cloud: one decision
    3.2 to 3.3 ms (worst 7.1), five previews 15.2 ms (worst 35.9),
    against 5 and 16. A figure over a limit on the target machine comes
    to the owner; it is not mended in this stage.
15. **Her last few runs** are in her report and under the yard's HER
    RUNS, not on a row's detail at the desk, where section 8 also puts
    them. To change: a line on the desk's row.
16. **The saved six-line ledger** holds her sales only for the system
    you were in when they were booked (decision 16). Nothing reads it.
17. **`four` measured Talons and Mules together**, not every merchant
    hull.
18. **The comparison with the houses takes her crew's wages off her
    side** (the fifth column of `beside`), since a house pays its hulls'
    crews from the account and you pay hers.
19. **A house's hull still prices chip-fed goods from a ledger that is
    not saved**, so its price for computers, robotics and AI cores can
    differ a little after a reload. Older than this order; mended for
    the Trade order only, because mending it for the house changes what
    a house earns. To change: mark the house's terms the same way, and
    measure the houses again.
20. **Two ships of one hull parked in the same instant share a fleet
    id** (it is made from the clock, the hull and the count of
    fittings). Older than this order and not fixed here. With two such
    ships an order, a letter or a row can find the wrong one. To change:
    a counter in the id, with care for saved ids.
21. **The ending letter is written every time**, also when you stood her
    down in person a moment ago. The other reading leaves it out then.
    To change: a flag from the desk and the yard.
22. **The desk's NOT YET row is last in her list**, under the wing order
    and the formations, so a ship without the array has her reason at
    the foot of her orders. The other reading keeps it with TRADE. To
    change: one line of the desk's order list (and the room it takes
    above FOLLOW ME).
23. **The desk's answer line takes up to four lines**, for every answer
    and refusal there, not only hers. The orders start lower by that
    much; nothing overlaps.
24. **An empty hop's preview states the pair** (hop and run, both
    berths), which is the measure she chose by; it reads lower than the
    second leg alone would.
25. **The sentence is not letter for letter the same at two doors.**
    Taking command and handing her to a house name her and use a long
    dash, as their sentences for a house's hull do; the other doors say
    "she is trading on your account - stand her down first". To change:
    two strings, and their tests.
26. **The design's own figures were corrected in place on 2026-12-29**
    ("The numbers", sections 4, 6 and 9, and item 9 of "For the owner"),
    each with the old figure kept beside what was found.
27. **Dates.** The plan heads the changelog entries and this section
    2026-12-28; the work ran into the 29th, and they are headed with the
    days it was done.
