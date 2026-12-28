# The fleet Trade order, stage 1: she trades — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fleet ship with a Market survey array and a pilot, given a stake at the fleet
desk or a yard's FLEET tab, buys, carries and sells inside her own system for the most
profit per day until she is stood down, with the same result at any frame rate, from any
star and across a save and a load.

**Architecture:** One new rules module, `src/fleettrade.js` (global `FleetTrade`), owns the
order: who may take it, the stake, the choosing, the booking of each buy and sale, the
words, the ending and the check of an untrusted record. Her run state lives on her fleet
record as `rec.merchant`. She prices through primitives the trading house lends out
(`src/tradingfirm.js`) on the house's own terms and writes the same saved footprint
(`G.firms.foot`), and `TradingFirm.book` stays the one entry point and becomes the one
time-ordered loop for house hulls and Trade ships together. Everything else that tests for
a house hull (`rec.trade`) gains a sibling test for `rec.merchant`.

**Tech Stack:** Plain JS IIFE modules on `window`, also run under node. Tests are plain node
files using `check(name, cond, detail)`, listed in `tools/run-tests.js` groups. Rules tests
build a career with the `world()` harness of `test/tradingfirm.test.js`; page tests boot the
game through `test/headless-boot.js`.

**Spec:** `docs/superpowers/specs/2026-12-28-fleet-trade-order-design.md`, sections 1 to 10,
"Stages" item 1, "For the owner" and "Left to the builder". This plan is stage 1 only. The
radio order and the group rows are stage 2.

**Code map:** line numbers below were read from this worktree (branch `fleet-trade-order`
at `55b01a8`) on 2026-12-28. Open the file before trusting one: they move.

## Global Constraints

- **The owner's ruling of 2026-12-28:** the design is approved with the ship trading on the
  trading house's terms. That is the house's turn at a clamp (`TURN_LOCAL` 12 hours between
  two ports of one world, `TURN_SYSTEM` a day and a half across the system), its depth
  (`TUNE.depthMul`, 1.7), its footprint half-life (`TUNE.footHalfLife`, 16 days), and berth
  charged at each stop and for each waiting day as the house's `runCosts` charges it. The
  player pays her crew's wages as now. These are not this plan's to tune: a measurement
  that lands her outside the target goes to the owner, it does not move a term.
- **The measure is the most profit per day**, shown as a percentage of the stake a day.
- **The fitting is the Market survey array**: item `tradescan`, kind `'analyser'`, on the
  ship herself, checked at the order and at every decision.
- **Legal goods only**: `TradingFirm.legalGood(cid)`.
- **Save version stays 6** (`src/save.js:104`). Additive only. The order is `rec.merchant`
  on the fleet record (saved whole, `save.js:631`); the footprint is `G.firms.foot`, always
  made through `book0` so `G.firms.contracts` is an array (a `G.firms` without one is
  dropped on load, `save.js:1382`). No new top-level `G.` field.
- **The record field is `rec.merchant`, never `rec.trade`** (the house's).
- **No `Math.random`.** No draw is needed. If one turns out to be, it is a forked substream
  keyed to her id. Task 2's test greps the new file.
- **She never reads the live market or the player's ledger**: not `Economy.stock`, `price`,
  `lotPrice`, `priceAt`, `ledgerAt`, `systemAnalysis`, `analyticStock` or `quoteStock`, and
  not `G.ledgerLog` (she may write to it). Only `TradingFirm.stockAt`, `lotValue` and
  `trade`. Task 2's test greps for the forbidden names and for any read of the ledger.
- **Refusals are sentences.** The one used everywhere else while she trades is exactly
  `she is trading on your account - stand her down first` (exported as `FleetTrade.BUSY`).
- **Thresholds come from the measuring tool.** The least stake and the floor are provisional
  in `FleetTrade.TUNE` until Task 8 fixes them from Task 7's table and writes the table
  beside them with its date. Tests before Task 8 read `FT.TUNE.*`, never a literal.
- **A new source file is loaded in three places**: `index.html` (directly after
  `src/tradingfirm.js`, line 196), `test/headless-boot.js` (its own `require` line after
  the `shippod.js` line, 128, and before `fleetdesk.js`, 129, which consumes it from Task
  9), and it is named in `tools/lint-globals.js` `MODULES` (line 33).
  It reaches every other module through `global.X` at call time and touches no DOM at load.
- **`test/tradingfirm.test.js` never loads `fleettrade.js`** and must stay green: every use
  of `global.FleetTrade` outside the new module is guarded for its absence.
- **Every new test file joins a group in `tools/run-tests.js` in the task that creates it.**
  Inside a task run one file: `node test/<name>.test.js`. The group runner is used only in
  Task 10.
- **Text never overlaps, and the full wording is drawn.** `test/textoverlap.test.js` passes
  on clipped text, so each new line also has a check that the whole sentence is in
  `H.texts` and nothing matching it ends in `…`.
- **Comments explain why and keep their history.** Extend the comment blocks at the lines
  this plan changes; do not tidy them away.
- **Never quote the owner word for word** in code, comments, tests, the changelog or the
  spec. State her decision in plain prose with its date. No model names anywhere.
- **Commits** are by path: `git -c user.name="Claude" -c user.email="noreply@anthropic.com"
  commit <paths> -m "<message>"`. No commit rewrites history.

## Decisions this plan makes (2026-12-28)

Calls the spec left to the builder or did not settle. Each goes to the owner in the "Stage
1 as built" section (Task 10).

1. **No desk edge.** A house's rating buys it a better price at the desk (`EDGE`). The
   ruling names turn, depth and memory; a Trade ship gets edge 0.
2. **No insurance.** The house charges hull and cargo premiums (`TUNE.insHullDay`,
   `insCargoRun`); the spec's cost for her is berth alone, so she pays none.
3. **Berth comes out of the cash she holds**, never below zero: at each run
   `berthPerDay × max(TUNE.berthMinDays, turn in days)` (the berth term of `runCosts`), and
   `berthPerDay × 1` for each day waited. While she trades `Fleet.settle` charges her no
   weekly berth.
4. **A worn-down stake ends the order** when no run clears the floor on the cash she holds
   and either (a) one would clear it on her whole stake (the wear is what stops her), or
   (b) she holds less than one day's berth. Otherwise she waits. Waiting costs berth each
   day, so a ship with nothing to do always reaches (b): the order cannot wait for ever.
   The line is not "below the least stake": a ship staked at exactly the least stake would
   then be ended by her first idle day's berth, and the design has her wait a day and look
   again.
5. **Tonnage is searched on eighths.** The most she could take, `qmax`, is the least of her
   free hold, the shelf less one tonne, and her cash over the top ask; the candidates are
   `floor(qmax × k / 8)`, k = 1 to 8, each timed laden; the first strictly better (by more
   than 1e-9 cr a second) wins, so a tie goes to the smaller lot and the earlier good and
   port in `market.order` × `sys.ports` order.
6. **What she has made is one sum**: `paid + cash + basis − stake` (paid to you so far, what
   she holds, the cargo aboard at cost, less the stake).
7. **Legal cargo already aboard** has no cost basis. At every arrival she sells her lot and
   then any other legal good aboard that the port lists.
8. **A sale completes even if her crew left during the leg**; the order then ends at the
   decision that follows, in the same instant, with the letter.
9. **Booking returns no lines.** Two of the four callers of `TradingFirm.book` throw lines
   away and the other two turn each into a journal entry. She writes her own journal lines,
   ledger lines and letters inside the booking.
10. **The journal's daily line is written when the day is over**: at her first sale on a
    later day, or when the order ends, stamped with her star and the time of that day's
    last sale.
11. **"Since" is a span, not a date.** The game has no calendar of months; her row reads
    "made 12,400 cr in 6 runs in 9.0 d  ·  stake 20,000 cr".
12. **Bounds for an untrusted record**: stake at most 10,000,000 cr; cash between 0 and the
    stake; `paid` within ±1e12. On load only numbers and shapes are checked (no far system
    is built at load); ports and goods are checked before each booking, when her system is
    in hand.
13. **Stake steps** at the desk and yard: the least stake, then each of 10,000, 20,000,
    50,000, 100,000 and 200,000 cr that is greater than the least stake. Of those five,
    the ones above your purse are dropped, and so are the ones above the most she could
    use from her port rounded up to the next of the five. If more than five steps remain,
    the least stake and the four largest are kept. The least stake itself is always in
    the list, so the list is never empty and no two steps are equal.
14. **Standing down an idle ship ends the order at once**; on a leg she finishes it.
15. **The footprint's shortfalls are not pruned on load** (Task 5), so a load changes no
    price. They are still pruned when you enter a system, which leaves a difference of
    about 0.002 % of one old delivery between a career that entered a system and one that
    did not. Known and left.
16. **The ledger line is a record, never an input.** The six-line ledger is saved
    (`save.js:791`, restored at 1408), and a line is written only for a sale in the system
    you are in, so the saved ledger differs by where you stood. Nothing in `fleettrade.js`
    reads it (Task 2's test), so no price, purse or order depends on it.

## Not in this stage

- The radio order to trade, the read-back, the group rows (stage 2). "Stand down" by radio
  is understood here because `Fleet.recall` is shared, and Task 6 gives the radio the two
  sentences a Trade ship answers it with (it would otherwise answer with the miner's).
- Trading between stars; a fixed run; danger.
- Hiding a ship under way from the bay she left (`main.js:18059` and `18528`,
  `render.js:24482` and `24521`): an older gap for house hulls that she inherits, at all
  four sites. Noted for the owner in Task 10.

## Review Focus

Five conditions the spec implies and no ordinary test would meet. Each has its test in the
task that owns the code.

1. **A Trade ship with no house account ever opened.** `G.firms` is absent or has an empty
   `contracts`; `TradingFirm.book` returns before its loop today. She must be booked.
   Test in Task 1 and Task 4.
2. **An event that does not move her clock.** A leg time that is not a finite positive
   number would spin 20,000 passes on every call, silently. The chooser reports it
   (`stuck`) and the order ends in words before anything is bought. Tests in Task 2 and
   Task 4.
3. **A hand-edited save.** A stake of `"1e9"`, a negative cash, a leg to a port that does
   not exist, a good that is contraband, a sale of more tonnes than the hold has, a
   footprint entry that is a string. Nothing throws, nothing is paid that was not held.
   Tests in Task 5.
4. **The purse changes between the preview and Enter**, and a stake row built a second ago
   is pressed with less money than it names. The order is refused with both figures; no
   credits leave. Test in Task 9.
5. **Her port goes dark, or her array is taken out, while she trades.** At her next
   decision the order ends with the reason and the stake comes back. Test in Task 4.

---

### Task 1: One loop for both kinds of hull, and the house's primitives lent out

Behaviour-neutral for the house: its test passes unchanged before and after.

**Files:**
- Modify: `src/tradingfirm.js` (`execute` 617, `book` 959, export object 1250, the comment
  above `prof` 211)
- Modify: `src/fleet.js` (export object 1880: add `fitted`)
- Modify: `test/tradingfirm.test.js` (append one section)

**Interfaces:**
- Produces, on `TradingFirm` (additions only; no existing key changes):
  - `orderTerms() -> { edge: 0, mul: TUNE.depthMul, hl: TUNE.footHalfLife, pace: { turnLocal, turnSystem, turnJump } }`.
    Built at each call, because `tools/measure-firms.cjs` mutates `TUNE`.
  - `stockAt(G, starId, port, cid, t, withFoot, P) -> number | null` (417, as it is).
  - `lotValue(port, cid, stock0, qty, side, depth, mul) -> number | null` (429, as it is).
  - `trade(G, P, starId, port, cid, qty, t, side, maxCr) -> { cr, qty } | null`: the body
    of `execute` taking a profile instead of a contract. `execute` becomes a one-line call
    of it with `prof(c)`; the arithmetic and the order of `footAdd` and `applyTrade` do not
    change. `side` is +1 to buy, −1 to sell.
  - `turnFor(d, pace) -> seconds` (94, as it is), `MARGIN_MIN` (150), `MARGIN_FRAC` (0.04).
- Produces, on `Fleet`: `fitted(rec, kind) -> boolean` (1080, as it is).
- `TradingFirm.book(G, T)` consumes, through `global.FleetTrade` and only when it exists:
  - `any(G) -> boolean`: some fleet record carries `merchant`.
  - `nextAt(rec) -> number | undefined`: `rec.merchant.next`, or `undefined`.
  - `step(G, rec, t, out) -> undefined`: books her one due event at `t`.
- The three edits in `book`: (a) return early only when there are no contracts and
  `!(FT && FT.any(G))`, and read the contract list through a local that is `[]` when
  `G.firms` is absent; (b) in the fleet scan a record with no `trade` is due at
  `FT.nextAt(rec)`, compared exactly as a house hull is (kind 0, ties by `rec.id`); (c) at
  dispatch a record with no `trade` goes to `FT.step(G, rec, bestT, out)`.

- [ ] **Step 1: Write the failing tests** (append to `test/tradingfirm.test.js`, before its
  final exit; `world`, `T0`, `DAY`, `TF` are the file's own):

```js
console.log('\nthe one loop, and what the house lends');
(function () {
  var P = TF.orderTerms();
  check('order terms are the house\'s depth and memory, no edge', P.edge === 0 && P.mul === 1.7 && P.hl === 16 * DAY);
  check('and its turns', P.pace.turnLocal === 12 * 3600 && P.pace.turnSystem === 1.5 * DAY);
  var keep = TF.TUNE.depthMul; TF.TUNE.depthMul = 2;
  check('read at call time', TF.orderTerms().mul === 2); TF.TUNE.depthMul = keep;
  check('the floor is lent', TF.MARGIN_MIN === 150 && TF.MARGIN_FRAC === 0.04);
  check('the primitives are lent', [TF.stockAt, TF.lotValue, TF.trade, TF.turnFor].every(function (f) { return typeof f === 'function'; }));
  check('Fleet says what is fitted', Fleet.fitted({ fit: { utility1: 'tradescan' } }, 'analyser') && !Fleet.fitted({ fit: {} }, 'analyser'));

  var w = world('kawartha'); w.use();
  var a = w.hull('z-late', 'talon', 3), b = w.hull('a-early', 'talon', 3), c = w.hull('m-mid', 'talon', 3);
  a.merchant = { next: T0 + 2 * DAY }; b.merchant = { next: T0 + DAY }; c.merchant = { next: T0 + DAY };
  var seen = [];
  global.FleetTrade = {
    any: function (G) { return G.fleet.some(function (r) { return !!r.merchant; }); },
    nextAt: function (r) { return r.merchant ? r.merchant.next : undefined; },
    step: function (G, r, t) { seen.push(r.id + '@' + (t - T0) / DAY); r.merchant = null; }
  };
  check('no account was ever opened', !w.G.firms);
  check('nothing is due yet', TF.book(w.G, T0 + DAY - 1).length === 0 && seen.length === 0);
  TF.book(w.G, T0 + 3 * DAY);
  check('earliest first, ties by id, with no contracts at all', seen.join(' ') === 'a-early@1 m-mid@1 z-late@2', seen.join(' '));
  check('booking her did not invent an account', TF.contracts(w.G).length === 0);
  delete global.FleetTrade;
  a.merchant = { next: T0 };
  check('without the module a marked record is left alone', TF.book(w.G, T0 + DAY).length === 0 && a.merchant.next === T0);
})();
```

- [ ] **Step 2: Run it.** `node test/tradingfirm.test.js`. Expected: FAIL at
  `TF.orderTerms is not a function`.
- [ ] **Step 3: Implement** the additions and the three edits above. Extend the comment
  above `prof` with a third paragraph: what `orderTerms` is, the ruling of 2026-12-28 in
  plain prose, and why it has no edge and no stale board. Extend the comment above `book`:
  why one loop (a house hull deciding on day 5 must have seen a Trade ship's purchase on
  day 3, whatever a frame covers).
- [ ] **Step 4: Run** `node test/tradingfirm.test.js`. Expected: every check passes, the
  old ones included, 0 failed.
- [ ] **Step 5: Commit** the three files: "Trading house: one booking loop for both kinds
  of hull, and its pricing lent out".

---

### Task 2: Choosing a run

The chooser alone: pure, no state on the record, nothing bought.

**Files:**
- Create: `src/fleettrade.js`
- Modify: `index.html` (one script line after `src/tradingfirm.js`, with a comment in the
  style of line 158: what the file is and that it reads the house at call time)
- Modify: `test/headless-boot.js` (its own `require` line after the `shippod.js` line, 128,
  and before `fleetdesk.js`, 129)
- Modify: `tools/lint-globals.js` (`'FleetTrade'` added to `MODULES`)
- Create: `test/fleettrade.test.js`
- Modify: `tools/run-tests.js` (`economy` group, beside `test/tradingfirm.test.js`)

**Interfaces:**
- Consumes: Task 1's `TradingFirm.orderTerms`, `stockAt`, `lotValue`, `turnFor`,
  `legalGood`, `berthPerDay`, `TUNE`; `Fleet.planLeg(rec, sys, destId)` (655),
  `Fleet.legTimes(rec, dist)` (698), `Fleet.capacityOf(rec)` (554).
- Produces, on `FleetTrade`:
  - `TUNE = { leastStake: 5000, floorMin: 150, floorFrac: 0.04 }`, each marked PROVISIONAL
    in its comment until Task 8. Read live, never captured.
  - `BUSY = 'she is trading on your account - stand her down first'`.
  - `STAKE_MAX = 10000000`.
  - `runsFrom(G, rec, sys, starId, A, t, cash, burnt) -> [run]`, best first. A `run` is
    `{ cid, qty, to, toName, cost, proceeds, profit, turn, travel, perDay, leg }`: `cost`
    and `proceeds` are whole credits; `turn` and `travel` are seconds; `perDay` is
    `(profit − berth) / ((turn + travel) / 86400)` where `berth` is Decision 3's charge for
    this stop; `leg` is `Fleet.planLeg`'s object for a ghost of her at `A` with the lot
    (and whatever she already carries) aboard. Goods are `A.market.order` rows that are
    `exporter` or `Economy.FUEL_ID`, legal, with a desk stock of at least 2. Ports are
    every `B` of `sys.ports` with `B !== A && B.market && !B.dark` and a row for the good,
    whatever its livery. Desk stock is `stockAt(G, starId, A, cid, t, 1, P)`; the far stock
    is `stockAt(..., t + turn + travel, 1, P)` (the forecast at arrival, footprint seen in
    full). Lots are priced with `lotValue(..., depth true, P.mul)`. Tonnage by Decision 5.
    A run is left out when its cost is not above 0, when it costs more than `cash`, when
    `profit − berth < max(TUNE.floorMin, TUNE.floorFrac × cost)`, or when
    `burnt[B.id + '|' + cid] > t`. A leg `Fleet.planLeg` returns whose `cruise` is not a
    finite number above 0 is never a run: it is left out and the returned array carries
    `stuck = true` (a property on the array; absent otherwise).
  - `best(G, rec, sys, starId, A, t, cash, burnt) -> { kind: 'carry', run } | { kind: 'empty', to, toName, leg, turn, travel, then: run, perDay } | { kind: 'stuck' } | null`.
    `stuck` when `runsFrom(...)` from `A`, or from any port asked for an empty hop, or the
    hop's own leg, was stuck; it is tested first, whatever else was found (Review Focus 2:
    a planner that gives one leg no time is not trusted with the others). Otherwise
    `carry` is `runsFrom(...)[0]`. With none, `empty` is the port `C` whose own best run
    (asked of a ghost at `C`, at the time she would get there, light) gives the most
    `(then.profit − both berths) / total days` over hop and run together, if that is above
    0. Otherwise `null`.
  - `preview(G, rec, stake, t) -> { ok: true, plan, text } | { ok: false, why }`: `best` for
    her as she lies, with `cash = stake` and her own burnt list; `why` is
    `'nothing in this system pays from ' + portName + ' on that stake'` when `best` is
    null, and `'her clock stopped'` when it is `stuck`. `text` for a carry is exactly
    `qty + ' t of ' + good + ' to ' + toName + ': ' + N + ' cr in ' + TradingFirm.fmtSpan(turn + travel) + '  ·  ' + pct + ' % of the stake a day'`
    (`N` is `profit − berth` with thousands separators; `pct` is `perDay / stake × 100`,
    whole, or one decimal under 1); for an empty hop
    `'she runs empty to ' + toName + ' first, then ' + <the carry text of then>`.
  - `mostUseful(G, rec, t) -> cr`: the `cost` of her best carry with `cash = STAKE_MAX`, 0
    when there is none.

- [ ] **Step 1: Write the failing tests** in `test/fleettrade.test.js`. Head the file with
  the loading block and the `check`, `world` and `w.hull` helpers of
  `test/tradingfirm.test.js` (lines 22 to 84), with two lines added to its loading block:
  `var Missions = require(path.join(SRC, 'missions.js'));` after the `fleet.js` line (that
  harness does not load it, and Task 3's contract-freight refusal asks
  `Missions.carriedBy`), and `require(path.join(SRC, 'fleettrade.js'))` after the
  `tradingfirm.js` line (`var FT = global.FleetTrade`). Add a local
  `ship(w, id, hull, at)` that calls `w.hull(id, hull, 3, at)` and sets
  `rec.fit.utility1 = 'tradescan'`.

```js
var w = world('kawartha'); w.use();
var G = w.G, sys = w.sys, A = w.port, star = w.home.id;
var kes = ship(w, 'kes', 'talon');
var runs = FT.runsFrom(G, kes, sys, star, A, T0, 20000, {});
check('a home system has runs from its best port', runs.length > 0, runs.length);
var r = runs[0];
check('best first', runs.every(function (x, i) { return i === 0 || runs[i - 1].perDay >= x.perDay; }));
check('a legal export of this port', TF.legalGood(r.cid) && (A.market.rows[r.cid].exporter || r.cid === Eco.FUEL_ID));
check('to another lit market that lists it', r.to !== A.id && !!sys.byId[r.to].market.rows[r.cid] && !sys.byId[r.to].dark);
check('inside hold, shelf and stake', r.qty >= 1 && r.qty <= Fleet.capacityOf(kes).cargoCap && r.cost > 0 && r.cost <= 20000);
check('the cost is the house\'s sliced price', r.cost === Math.round(TF.lotValue(A, r.cid, TF.stockAt(G, star, A, r.cid, T0, 1, TF.orderTerms()), r.qty, +1, true, 1.7)));
check('the turn is the house\'s', r.turn === (r.leg.local ? 12 * 3600 : 1.5 * DAY));
var ghost = JSON.parse(JSON.stringify(kes)); ghost.cargo = {}; ghost.cargo[r.cid] = r.qty;
check('the leg is timed with the load aboard', r.travel === Fleet.planLeg(ghost, sys, r.to).cruise && r.travel > Fleet.planLeg(kes, sys, r.to).cruise);
check('her own record was not touched', Object.keys(kes.cargo || {}).length === 0);
var berth = TF.berthPerDay(kes) * Math.max(1, r.turn / DAY);
check('profit per day counts the berth', Math.abs(r.perDay - (r.profit - berth) / ((r.turn + r.travel) / DAY)) < 1e-6);
check('every run clears the floor', runs.every(function (x) { return x.profit - TF.berthPerDay(kes) * Math.max(1, x.turn / DAY) >= Math.max(FT.TUNE.floorMin, FT.TUNE.floorFrac * x.cost); }));
check('asked twice, the same answer', JSON.stringify(FT.runsFrom(G, kes, sys, star, A, T0, 20000, {})[0]) === JSON.stringify(r));

/* Not simply a full hold: a Mule on a small stake leaves room. */
var mule = ship(w, 'mule', 'mule');
var m = FT.runsFrom(G, mule, sys, star, A, T0, 20000, {})[0];
check('the lot is one of the eighths of the most she could take', m.qty < Fleet.capacityOf(mule).cargoCap);
check('a bigger stake never does worse', FT.runsFrom(G, mule, sys, star, A, T0, 100000, {})[0].perDay >= m.perDay - 1e-6);

var b = {}; b[r.to + '|' + r.cid] = T0 + DAY;
check('a burnt run is not offered', !FT.runsFrom(G, kes, sys, star, A, T0, 20000, b).some(function (x) { return x.to === r.to && x.cid === r.cid; }));
b[r.to + '|' + r.cid] = T0 - 1;
check('until it is forgotten', FT.runsFrom(G, kes, sys, star, A, T0, 20000, b)[0].cid === r.cid);
check('no stake, no run', FT.runsFrom(G, kes, sys, star, A, T0, 0, {}).length === 0 && FT.best(G, kes, sys, star, A, T0, 0, {}) === null);
var keepFloor = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9;
check('nothing clears an impossible floor', FT.best(G, kes, sys, star, A, T0, 20000, {}) === null);
FT.TUNE.floorMin = keepFloor;
sys.byId[r.to].dark = true;
check('a dark port is nowhere to sell', !FT.runsFrom(G, kes, sys, star, A, T0, 20000, {}).some(function (x) { return x.to === r.to; }));
sys.byId[r.to].dark = false;

/* Running empty. Every port of this system has runs, so the case is forced: every run
 * from A is burnt, and she must hop to the port whose best run is best. */
var allBurnt = {}; runs.forEach(function (x) { allBurnt[x.to + '|' + x.cid] = T0 + 1; });
check('with every run from here burnt there is nothing to carry', FT.runsFrom(G, kes, sys, star, A, T0, 20000, allBurnt).length === 0);
var e = FT.best(G, kes, sys, star, A, T0, 20000, allBurnt);
check('so she runs empty to a port that has one', e && e.kind === 'empty' && e.to !== A.id && e.then.cost > 0 && e.perDay > 0, JSON.stringify(e));
var atC = JSON.parse(JSON.stringify(kes)); atC.port = e.to;
check('and the run she is promised is that port\'s best when she gets there, light', e.travel === Fleet.planLeg(kes, sys, e.to).cruise &&
  JSON.stringify(e.then) === JSON.stringify(FT.runsFrom(G, atC, sys, star, sys.byId[e.to], T0 + e.turn + e.travel, 20000, allBurnt)[0]));

/* A planner that gives a leg no time (Review Focus 2). */
var pl0 = Fleet.planLeg; Fleet.planLeg = function () { var l = pl0.apply(this, arguments); if (l) l.cruise = NaN; return l; };
var stuckRuns = FT.runsFrom(G, kes, sys, star, A, T0, 20000, {}), stuckBest = FT.best(G, kes, sys, star, A, T0, 20000, {}), stuckPv = FT.preview(G, kes, 20000, T0);
Fleet.planLeg = pl0;
check('a leg with no time is never a run, and the chooser says so', stuckRuns.length === 0 && stuckRuns.stuck === true && stuckBest.kind === 'stuck' && !stuckPv.ok && stuckPv.why === 'her clock stopped');
check('an honest planner is not stuck', !runs.stuck);

var pv = FT.preview(G, kes, 20000, T0);
check('the preview is the same run', pv.ok && pv.plan.kind === 'carry' && pv.plan.run.cid === r.cid && pv.plan.run.qty === r.qty);
check('and reads as the design has it', /^\d+ t of [a-z ]+ to .+: [\d,]+ cr in [\d.]+ (min|h|d)  ·  [\d.]+ % of the stake a day$/.test(pv.text), pv.text);
check('the most she could use is a real sum', FT.mostUseful(G, kes, T0) >= r.cost);

var src = require('fs').readFileSync(require('path').join(__dirname, '../src/fleettrade.js'), 'utf8');
check('no Math.random', !/Math\.random/.test(src));
var code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
check('she never reads the live market', !/\.\s*(stock|price|lotPrice|priceAt|ledgerAt|systemAnalysis|analyticStock|quoteStock)\s*\(/.test(code));
/* The ledger is written (Task 6), never read: the guard, an unshift, and the cut to six lines. */
check('nor your ledger', (code.match(/ledgerLog[^\n]{0,12}/g) || []).every(function (s) { return /^ledgerLog(\)|\.unshift\(|\.length\s*[>=] )/.test(s); }));
```

- [ ] **Step 2: Run it.** `node test/fleettrade.test.js`. Expected: FAIL, cannot find
  module `fleettrade.js`.
- [ ] **Step 3: Implement.** The module's header comment says what it is, the request of
  2026-12-28 and the ruling of the same day in plain prose, why the measure is profit per
  day and not profit over the lot's cost (the Mirven hydrogen case from the spec, section
  3), and why the tonnage is searched (a full hold walks the price down its own shelf).
  The ghost is a shallow copy of the record with `port` and `cargo` replaced, as
  `bestReposition` makes one (`tradingfirm.js:598`).
- [ ] **Step 4: Run** `node test/fleettrade.test.js`, then `node tools/lint-globals.js`.
  Expected: 0 failed; `lint-globals: clean`.
- [ ] **Step 5: Commit** the six files: "Trade order: choosing the run with the most profit
  a day".

---

### Task 3: Taking the order, the stake, and every way out

**Files:**
- Modify: `src/fleettrade.js`
- Modify: `src/fleet.js` (`remove` 178, `recall` 1325, `settle` 442)
- Modify: `test/fleettrade.test.js`

**Interfaces:**
- Consumes: Task 2's `best`, `TUNE`, `STAKE_MAX`; `Combat.hasTradeAnalyser(rec)` or
  `Fleet.fitted(rec, 'analyser')`; `Fleet.onStation(rec)` (779, exported);
  `Fleet.capacityOf(rec).cargoCap`; `Missions.carriedBy(G, rec.id)` (missions.js:1463,
  each mission has `cid` and `tonnes`, or `souls`), asked through `global.Missions` and
  skipped when that module is not loaded (the test file loads it, Task 2);
  `TradingFirm._systemOf(G, starId)`; `TradingFirm.goodName(cid)` for every `good` below
  (the lower-cased name: `'alloys'` reads `'structural alloys'`).
- Produces, on `FleetTrade`:
  - `rec.merchant`, the saved state:
    `{ v: 1, stake, cash, paid, basis, since, next, phase: 'idle' | 'leg', leg: null | {…}, stop: false, runs: 0, waits: 0, burnt: {}, log: [], day: null, told: {} }`.
    `stake`, `cash`, `paid`, `basis` are whole credits. `day` is null or the day she last
    sold on and not yet written to the journal,
    `{ d: floor(t / 86400), n: <loads sold that day>, cr: <their net, whole credits>, t: <the last sale> }`.
    `told` is `{ idle?: true }`: the letters already written that must not repeat.
  - `flushDay(G, rec)`, private to the module: writes `rec.merchant.day` to the journal and
    sets it null. A no-op stub in this task; Task 6 writes its body.
  - `canTrade(G, rec, stake) -> { ok: true } | { ok: false, why } | { ok: false, why, stake: true }`.
    `stake: true` is set on refusals 18, 19 and 20 only, the ones another stake or purse
    would change, and is absent on every other; Task 9's desk reads it. The refusals, in
    this order, exactly:
    1. `'no such ship'`
    2. `rec.partner.name + '\'s ship: she is not yours to command'`
    3. `'she is trading already'` (has `merchant`)
    4. `Fleet.tradeWhy(G, rec)` (has `trade`)
    5. `'she is working ' + rec.work.siteName + ' - recall her first'`
    6. `'she is following you - tell her to hold first'`
    7. `'she is already under way'` (`rec.order && !Fleet.onStation(rec)`, as `canOrder`
       tests it, `fleet.js:589`); for a ship holding station where you called her,
       `'she is on station ' + rec.order.meet.name + ' - order her to a port first'`
    8. `'she is ' + (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name + ' - order her to a port first'`
       (the wording of `planWork`, `fleet.js:1146`)
    9. `'nobody aboard can helm her'`
    10. `'the harbour will not release her — ' + rec.arrears + ' cr owed'`
    11. `'she has no market survey array fitted'`
    12. `'she has no hold to trade with'` (`Fleet.capacityOf(rec).cargoCap` under 1)
    13. `'her clamp is not in this system'` (no system for her star, or her port not in it)
    14. `'her port has no market to trade at'` (no market, or dark)
    15. `'there is only one market in this system'` (fewer than two lit market ports)
    16. `'she has ' + N + ' t of ' + good + ' aboard that she may not trade - unload her first'`
        (the first cargo id that fails `legalGood`)
    17. `'she is carrying ' + m.tonnes + ' t of ' + good + ' on contract - deliver it first'`,
        or `'she is carrying ' + m.souls + ' passengers on contract - land them first'`
    18. `'a stake is a whole number of credits'` (not a safe integer)
    19. `'the least stake is ' + N + ' cr'`; `'the most a ship can be staked is ' + N + ' cr'`
    20. `'you have ' + N + ' cr, and the stake is ' + M + ' cr'`
    Her system is `TradingFirm._systemOf(G, rec.star || G.here.id)`; nothing asks whether
    you are at her star (stage 2 gives the order from afar).
  - `give(G, rec, stake, t) -> { ok: true, at } | { ok: false, why }`: `canTrade`, then
    `G.ship.credits -= stake`, `rec.merchant` made with `cash = stake`, `since = next = t`,
    `phase 'idle'`. `at` is `t`. It decides nothing itself: her first decision is booked by
    the loop at `t`.
  - `pay(G, amt) -> boolean`: the only line in the module that adds to `G.ship.credits`.
    It adds `amt` and returns true only when `amt` is a finite number ≥ 0 and
    `G.ship.credits` is a finite number; otherwise it changes nothing and returns false.
  - `endFor(G, rec, t, why) -> { ok, paid }`: ends the order from any state. Pays `cash`
    through `pay`, adds it to `paid` for the words, calls `flushDay(G, rec)`, sets
    `rec.berthTo = t`, calls `Fleet.forgetRoute(rec.id)`, sets `rec.merchant = null`, and
    leaves her port, her cargo and `rec.wagesTo` as they are. A record with no `merchant`
    returns `{ ok: false, paid: 0 }`. `why` is a lower-case clause, kept for the words.
  - `standDown(G, rec, t) -> { ok: true, at } | { ok: false, why }`: no `merchant` →
    `'she is not trading'`. Idle → `endFor(G, rec, t, 'stood down')`, `at: t`. On a leg →
    `stop = true`, `at: leg.arrive` (asked twice, the same answer).
  - `any(G)`, `nextAt(rec)` as Task 1 names them.
  - `madeOf(rec) -> cr`: Decision 6.
- Changes in `fleet.js`:
  - `remove(G, id)`: before the splice,
    `if (global.FleetTrade && rec.merchant) global.FleetTrade.endFor(G, rec, (G && G.t) || 0, 'she left your fleet')`.
    One hook covers all six callers (`fleet.js:465`, `screens.js:6014`, `combat.js:12010`
    and `12089`, `favours.js:481`, `wingfight.js:945`; the spec says five).
  - `recall(G, rec, t)`: first line,
    `if (rec && rec.merchant && global.FleetTrade) return global.FleetTrade.standDown(G, rec, t);`.
  - `settle`: `if (rec.merchant) continue;` beside `if (rec.order) continue;` (442), with a
    comment: her berth is charged by the stop and by the waiting day (fleettrade.js), and
    this also keeps her out of arrears and foreclosure. Her wages above it are unchanged.

- [ ] **Step 1: Write the failing tests** (append to `test/fleettrade.test.js`):

```js
console.log('\ntaking the order');
var w3 = world('kawartha'); w3.use();
var G3 = w3.G, LEAST = FT.TUNE.leastStake;
function fresh(id, hull) { return ship(w3, id, hull || 'talon'); }
function why(rec, stake) { var r = FT.canTrade(G3, rec, stake === undefined ? LEAST : stake); return r.ok ? 'OK' : r.why; }
var k = fresh('k1');
check('a fitted, crewed ship on a clamp may', why(k) === 'OK');
check('no ship', why(null) === 'no such ship');
var p = fresh('p1'); p.partner = { name: 'Ines Okoro' };
check('a partner\'s ship', why(p) === 'Ines Okoro\'s ship: she is not yours to command');
var h = fresh('h1'); h.trade = { contract: 'x' };
check('lent to a house', /^she trades for .* - stand her down first$/.test(why(h)));
var wk = fresh('w1'); wk.work = { siteName: 'Brann' };
check('working', why(wk) === 'she is working Brann - recall her first');
var fo = fresh('f1'); fo.follow = {};
check('following', why(fo) === 'she is following you - tell her to hold first');
var uw = fresh('u1'); uw.order = { to: 'x', toName: 'X' };
check('under way', why(uw) === 'she is already under way');
var os = fresh('s1'); os.order = { kind: 'come', on: true, meet: { name: 'high over Mirven IV' } };
check('holding station where you called her is not "under way"', why(os) === 'she is on station high over Mirven IV - order her to a port first');
var ob = fresh('o1'); ob.orbit = { body: 'b1', name: 'Mirven IV' };
check('in orbit', why(ob) === 'she is in orbit about Mirven IV - order her to a port first');
var lo = fresh('o2'); lo.orbit = { off: true, name: 'Carrow Ring' };
check('lying off a port', why(lo) === 'she is lying off Carrow Ring - order her to a port first');
var np = fresh('n1'); np.crew = [];
check('no pilot', why(np) === 'nobody aboard can helm her');
var ar = fresh('a1'); ar.arrears = 300;
check('in arrears', why(ar) === 'the harbour will not release her — 300 cr owed');
var na = fresh('na'); na.fit = {};
check('no array', why(na) === 'she has no market survey array fitted');
var nh = fresh('nh'), cap0 = Fleet.capacityOf;
Fleet.capacityOf = function () { var c = cap0.apply(this, arguments); c.cargoCap = 0; return c; };
check('no hold', why(nh) === 'she has no hold to trade with'); Fleet.capacityOf = cap0;
var gone = fresh('g1'); gone.port = 'nowhere';
check('no clamp here', why(gone) === 'her clamp is not in this system');
var dk = fresh('d1'); w3.port.dark = true;
check('a dark port', why(dk) === 'her port has no market to trade at'); w3.port.dark = false;
var others = w3.sys.ports.filter(function (q) { return q !== w3.port && q.market && !q.dark; });
others.forEach(function (q) { q.dark = true; });
check('one market is no trade', why(dk) === 'there is only one market in this system');
others.forEach(function (q) { q.dark = false; });
var cb = fresh('c1'); var bad = Object.keys(Eco.BY_ID).filter(function (c) { return Eco.BY_ID[c].contraband; })[0]; cb.cargo = {}; cb.cargo[bad] = 4;
check('contraband aboard, named', why(cb) === 'she has 4 t of ' + TF.goodName(bad) + ' aboard that she may not trade - unload her first');
var fr = fresh('m1'); G3.missions.push({ id: 'mm', carrier: 'm1', cid: 'alloys', tonnes: 12 });
check('the harness has the contracts module', typeof Missions.carriedBy === 'function');
check('contract freight aboard, named', why(fr) === 'she is carrying 12 t of ' + TF.goodName('alloys') + ' on contract - deliver it first'); G3.missions.length = 0;
check('not a whole number', why(k, 5000.5) === 'a stake is a whole number of credits' && why(k, '5000') === 'a stake is a whole number of credits' && why(k, NaN) === 'a stake is a whole number of credits');
check('below the least stake', why(k, LEAST - 1) === 'the least stake is ' + LEAST.toLocaleString('en-US') + ' cr');
check('above the most', why(k, FT.STAKE_MAX + 1) === 'the most a ship can be staked is 10,000,000 cr');
check('a refusal says whether another stake would change it', FT.canTrade(G3, k, LEAST - 1).stake === true && FT.canTrade(G3, k, 0.5).stake === true && !FT.canTrade(G3, na, LEAST).stake && !FT.canTrade(G3, null, LEAST).stake);
G3.ship.credits = LEAST - 1;
check('more than your purse, both figures', why(k) === 'you have ' + (LEAST - 1).toLocaleString('en-US') + ' cr, and the stake is ' + LEAST.toLocaleString('en-US') + ' cr');
check('a refused order takes nothing', !FT.give(G3, k, LEAST, T0).ok && G3.ship.credits === LEAST - 1 && !k.merchant);

console.log('\nthe stake, and every way out');
G3.ship.credits = 100000;
var g = FT.give(G3, k, 20000, T0);
check('the stake leaves your purse when she takes the order', g.ok && G3.ship.credits === 80000 && k.merchant.cash === 20000 && k.merchant.stake === 20000);
check('she is due at once and has decided nothing', FT.nextAt(k) === T0 && k.merchant.phase === 'idle' && FT.any(G3));
check('twice is refused', why(k, 20000) === 'she is trading already');
check('pay refuses what is not a sum', !FT.pay(G3, NaN) && !FT.pay(G3, -1) && !FT.pay(G3, Infinity) && !FT.pay(G3, '5') && G3.ship.credits === 80000);
check('and pays what is', FT.pay(G3, 0) && FT.pay(G3, 5) && G3.ship.credits === 80005); G3.ship.credits = 80000;
var sd = Fleet.recall(G3, k, T0 + 60);
check('stood down idle: the order ends at once and the stake is back', sd.ok && sd.at === T0 + 60 && !k.merchant && G3.ship.credits === 100000 && k.berthTo === T0 + 60);
check('a ship that is not trading still says so', Fleet.recall(G3, k, T0).why === 'she is not working');

/* Every way she can leave the fleet returns what she holds first. */
['sold', 'taken', 'boarded', 'partner', 'lost', 'foreclosed'].forEach(function (how, i) {
  var r = fresh('out' + i); G3.ship.credits = 50000;
  FT.give(G3, r, 20000, T0); r.merchant.cash = 13000; r.merchant.phase = 'leg';
  r.merchant.leg = { kind: 'local', from: r.port, to: r.port, t0: T0, arrive: T0 + DAY, cid: null, qty: 0, cost: 0 };
  var out = Fleet.remove(G3, r.id);
  check('removed (' + how + '): what she held is yours first', out === r && G3.ship.credits === 43000 && !r.merchant, G3.ship.credits);
});
var f2 = fresh('fc'); G3.ship.credits = 20000; FT.give(G3, f2, 20000, T0); f2.arrears = 0; f2.berthTo = T0 - 400 * DAY;
/* Nothing is due: Fleet.settle books the trading house's loop (fleet.js:359), which would
 * send a due ship to FT.step, and step is Task 4's. Only the berth rule is under test. */
f2.merchant.next = T0 + 2 * DAY;
G3.ship.credits = 0; Fleet.settle(G3, T0 + DAY);
check('a trading ship is not billed weekly berth and is not foreclosed', !!Fleet.byId(G3, 'fc') && !(f2.arrears > 0));
check('ending twice pays once', FT.endFor(G3, f2, T0, 'x').ok && !FT.endFor(G3, f2, T0, 'x').ok);
```

- [ ] **Step 2: Run it.** `node test/fleettrade.test.js`. Expected: FAIL at
  `FT.canTrade is not a function`.
- [ ] **Step 3: Implement** the functions and the three `fleet.js` changes. The comment at
  `Fleet.remove` says why the hook is there and not at the callers (six of them, and every
  test that removes a ship directly).
- [ ] **Step 4: Run** `node test/fleettrade.test.js`, `node test/tradingfirm.test.js`,
  `node test/fleet.test.js`. Expected: 0 failed in each.
- [ ] **Step 5: Commit** the three files: "Trade order: the stake goes out with the order
  and comes back by every way she can leave".

---

### Task 4: The run booked: buy, leg, sale, berth, waiting

**Files:**
- Modify: `src/fleettrade.js`
- Modify: `test/fleettrade.test.js`

**Interfaces:**
- Consumes: Tasks 1 to 3; `TradingFirm.trade`, `WAIT` (one day), `BURN_DAYS` (7).
- Produces, on `FleetTrade`:
  - `step(G, rec, t, out)`: books the one event due at `t`. It pushes nothing to `out`
    (Decision 9). Before either branch, in this order: `sys = TradingFirm._systemOf(G,
    rec.star || G.here.id)`, and no system → `endFor(..., 'her clamp is not in this
    system')`; then `check(G, rec, sys)` (Task 5; in this task a stub returning null) and a
    reason → `endFor(G, rec, t, reason)`. So an untrusted record is ended before an
    arrival moves her or sells anything, not only before a decision. Then `phase 'leg'` →
    arrive, otherwise decide.
  - **Decide**, in this order: No pilot → `endFor(..., 'nobody aboard can helm her')`.
    No array → `endFor(..., 'she has no market survey array fitted')`. Her port gone, dark
    or without a market → `endFor(..., 'her port has no market to trade at')`. `stop` set
    → `endFor(..., 'stood down')`. Then `best(...)` with her cash and her burnt list.
    - `stuck` → `endFor(..., 'her clock stopped')`, before anything is bought (Review
      Focus 2).
    - A carry: `TradingFirm.trade(G, P, star, A, cid, qty, t, +1, cash)`; a failed buy is a
      wait. Otherwise `cash -= got.cr`, `basis = got.cr`, the lot is added to `rec.cargo`,
      the stop's berth is charged, and
      `leg = { kind: 'local', from, fromName, to, toName, parentId, local, distance, cruise, t0, depart, arrive, cid, qty, cost, berth }`
      with `depart = t0 = t + turn`, `arrive = depart + cruise`, `cruise` the laden time
      (`parentId`, `local`, `distance` from `Fleet.planLeg`'s object: the shape
      `Fleet.routeFor` reads, `fleet.js:1469`). `phase = 'leg'`, `next = arrive`, `waits = 0`.
    - An empty hop: the same leg with `cid: null, qty: 0, cost: 0`, berth charged.
    - Neither (Decision 4): the order ends with
      `endFor(..., 'her stake is worn down to ' + N + ' cr and nothing clears it')` (`N`
      is her cash) when `cash < Math.round(berthPerDay)`, or when `cash < stake` and
      `best(...)` asked again with `cash = stake` is a carry or an empty hop. Otherwise
      one day's berth is charged, `waits += 1`, `next = t + WAIT`.
    - After any decision that left the order standing: `next` must be a finite number
      greater than `t`, or `endFor(..., 'her clock stopped')`. This is the second line of
      defence behind `stuck`; nothing should reach it.
  - **Arrive**: move `rec.port`, `rec.portName` to the leg's far end. Sell
    `min(leg.qty, rec.cargo[leg.cid] || 0)` tonnes with `trade(..., −1)`, then every other
    legal good aboard that this port lists (Decision 7: an own key of `Economy.BY_ID` that
    passes `legalGood` and is an own key of the port's `market.rows`). `cash += proceeds`;
    `net = proceeds − leg.cost − leg.berth`; `basis = 0`; `runs += 1` for a leg with cargo;
    the run goes on her log, newest first, five kept, as
    `leg.qty + ' t ' + good + ' ' + fromName + ' → ' + toName + '  ' + (net >= 0 ? '+' : '') + N + ' cr'`;
    a leg with `net < 0` writes `burnt[leg.to + '|' + leg.cid] = t + BURN_DAYS × 86400`
    and drops entries that have expired. Then anything above the stake is paid:
    `if (cash > stake) { pay(G, cash − stake); paid += cash − stake; cash = stake; }`.
    `leg = null`, `phase = 'idle'`, `next = t` (the decision that follows is booked in the
    same call, as the house's is).
  - Berth is `Math.round(...)` whole credits and is taken as `min(cash, berth)`.

- [ ] **Step 1: Write the failing tests** (append):

```js
console.log('\na run, booked');
function digest(w) {
  var G = w.G;
  return JSON.stringify([Math.round(G.ship.credits),
    (G.firms ? G.firms.contracts : []).map(function (c) { return [c.firmKey, Math.round(c.cash), c.legs, JSON.stringify(c.log)]; }),
    G.fleet.slice().sort(function (a, b) { return a.id < b.id ? -1 : 1; }).map(function (r) { return [r.id, r.port, JSON.stringify(r.cargo), JSON.stringify(r.trade), JSON.stringify(r.merchant)]; }),
    Object.keys((G.firms && G.firms.foot) || {}).sort().map(function (k) { return [k, G.firms.foot[k]]; })]);
}
var w4 = world('kawartha'); w4.use();
var G4 = w4.G, s4 = ship(w4, 'kes', 'talon');
var pv4 = FT.preview(G4, s4, 20000, T0);
FT.give(G4, s4, 20000, T0);
check('no account has ever been opened here', !G4.firms);
TF.book(G4, T0);
var L = s4.merchant.leg, run = pv4.plan.run;
check('her first run is the one the preview showed', s4.merchant.phase === 'leg' && L.cid === run.cid && L.qty === run.qty && L.to === run.to && L.cost === run.cost);
check('the cargo is aboard and paid for from the stake', s4.cargo[L.cid] === L.qty && s4.merchant.cash === 20000 - L.cost - L.berth && s4.merchant.basis === L.cost);
check('the stop\'s berth is the house\'s', L.berth === Math.round(TF.berthPerDay(s4) * Math.max(1, run.turn / DAY)));
check('she casts off after the turn and arrives after the laden leg', L.t0 === T0 + run.turn && L.arrive === L.t0 + run.travel && s4.merchant.next === L.arrive);
check('the leg is a route the sky can draw', L.kind === 'local' && L.from === w4.port.id && typeof L.parentId !== 'undefined' && L.distance > 0 && L.cruise === run.travel);
check('the market felt it', w4.port.market.ledger[L.cid].q === -L.qty);
check('and the footprint has it, in the shape the save keeps', Array.isArray(G4.firms.contracts) && G4.firms.contracts.length === 0 && Object.keys(G4.firms.foot).length === 1);
check('your purse has only lost the stake', G4.ship.credits === 500000 - 20000);
check('booking again does nothing', TF.book(G4, L.arrive - 1).length === 0 && s4.merchant.leg === L);
var before = G4.ship.credits;
TF.book(G4, L.arrive);
var M = s4.merchant;
check('she sold where she said', s4.port === L.to && M.runs === 1 && !(L.cid in s4.cargo && s4.cargo[L.cid] > 0));
check('the stake is whole again and the profit is yours', M.cash + M.basis <= 20000 && G4.ship.credits - before === M.paid && M.paid >= 0);
check('made is one sum', FT.madeOf(s4) === M.paid + M.cash + M.basis - M.stake);
check('the run is on her log', M.log.length === 1 && /^\d+ t .+ → .+  [+-][\d,]+ cr$/.test(M.log[0]), M.log[0]);
check('and she has already decided again', M.next > L.arrive);

console.log('\na month in one call and in thirty, a house hull and a Trade ship on one lane');
function lane(seed) {
  var w = world(seed, { rating: 3, capacity: 3, minAccount: 0 }); w.use();
  var hh = w.hull('h-a', 'talon', 3), mm = ship(w, 'm-a', 'talon'), m2 = ship(w, 'm-b', 'mule');
  TF.engage(w.G, w.firm, w.port, w.sys, { hulls: [hh.id], budget: 40000 }, T0);
  FT.give(w.G, mm, 20000, T0); FT.give(w.G, m2, 50000, T0);
  return w;
}
var END = T0 + 30 * DAY, one = lane('kawartha'), many = lane('kawartha'), rev = lane('kawartha');
one.use(); TF.book(one.G, END);
check('booked again at the same instant: nothing', TF.book(one.G, END).length === 0);
many.use(); for (var d = 1; d <= 30; d++) TF.book(many.G, T0 + d * DAY);
check('a month in one call is a month in thirty', digest(one) === digest(many));
rev.use(); rev.G.fleet.reverse(); TF.book(rev.G, END);
check('and the fleet list\'s order does not matter', digest(one) === digest(rev));
/* Wherever you are (Goal 4): the same month booked with you at another star, so her system
 * comes from Fleet.systemFor and not from G.sys. */
var away = lane('kawartha'); away.use();
var elsewhere = away.gal.stars.filter(function (s) { return s.id !== away.home.id; })[0];
away.G.here = elsewhere; away.G.sys = away.sysFor(elsewhere); TF.book(away.G, END);
check('and it is the same month with you at another star', digest(one) === digest(away));
var mm1 = Fleet.byId(one.G, 'm-a'), hh1 = Fleet.byId(one.G, 'h-a');
check('both really traded', mm1.merchant.runs > 2 && TF.contractFor(one.G, hh1).legs > 2, mm1.merchant.runs);
check('she never held more than her stake, nor less than nothing', mm1.merchant.cash >= 0 && mm1.merchant.cash <= 20000);
check('all three wrote one footprint', Object.keys(one.G.firms.foot).length > 2);

console.log('\nsaved in the middle of a run');
var A5 = lane('kawartha'); A5.use(); TF.book(A5.G, T0 + 9.3 * DAY);
var mid = Fleet.byId(A5.G, 'm-a');
check('she is saved in the middle of a run', mid.merchant.phase === 'leg' && mid.merchant.leg.arrive > T0 + 9.3 * DAY, mid.merchant.phase);
var snap = JSON.parse(JSON.stringify(Save.snapshot(A5.G)));
var B5 = world('kawartha', { rating: 3, capacity: 3, minAccount: 0 });
B5.G.fleet = snap.fleet; B5.G.firms = snap.firms; B5.G.t = snap.t; B5.G.ship.credits = snap.ship.credits;
A5.use(); TF.book(A5.G, T0 + 40 * DAY); B5.use(); TF.book(B5.G, T0 + 40 * DAY);
check('a reload trades exactly as no reload would have', digest(A5) === digest(B5));
check('on save version 6', snap.v === 6);

console.log('\nwhat ends her, and waiting');
var w6 = world('kawartha'); w6.use(); var G6 = w6.G;
function going(id) { var r = ship(w6, id, 'talon'); G6.ship.credits = 100000; FT.give(G6, r, 20000, T0); return r; }
var a6 = going('a'); a6.crew = []; TF.book(G6, T0);
check('nobody at the helm: the order ends there and the stake is back', !a6.merchant && G6.ship.credits === 100000);
var b6 = going('b'); b6.fit = {}; TF.book(G6, T0);
check('her array taken out: ended, stake back', !b6.merchant && G6.ship.credits === 100000);
var c6 = going('c'); w6.port.dark = true; TF.book(G6, T0);
check('her port gone dark: ended, stake back', !c6.merchant && G6.ship.credits === 100000); w6.port.dark = false;
var d6 = going('d'); var fm = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9; TF.book(G6, T0);
check('nothing pays: she waits a day and pays a day\'s berth', d6.merchant.next === T0 + DAY && d6.merchant.waits === 1 && d6.merchant.cash === 20000 - Math.round(TF.berthPerDay(d6)));
TF.book(G6, T0 + 30 * DAY);
check('she goes on waiting while she can pay her berth', !!d6.merchant && d6.merchant.waits === 31, d6.merchant && d6.merchant.waits);
TF.book(G6, T0 + 400 * DAY);
check('and a stake worn below a day\'s berth ends the order with what is left', !d6.merchant && G6.ship.credits >= 80000 && G6.ship.credits < 80000 + Math.round(TF.berthPerDay(d6)), G6.ship.credits);
/* Staked at the least stake, her first idle day must not end the order (Decision 4). */
var d7 = ship(w6, 'd7', 'talon'); G6.ship.credits = 100000; FT.give(G6, d7, FT.TUNE.leastStake, T0 + 400 * DAY);
TF.book(G6, T0 + 402 * DAY);
check('on the least stake she waits more than one day', !!d7.merchant && d7.merchant.waits === 3, d7.merchant && d7.merchant.waits);
TF.book(G6, T0 + 800 * DAY);
check('and still ends, with what is left', !d7.merchant && G6.ship.credits >= 100000 - FT.TUNE.leastStake && G6.ship.credits < 100000 - FT.TUNE.leastStake + Math.round(TF.berthPerDay(d7)));
FT.TUNE.floorMin = fm;
/* The wear is what stops her: a run would clear on her whole stake, not on what is left. */
var d8 = going('d8'); d8.merchant.cash = 250; TF.book(G6, T0);
check('worn down with runs she can no longer afford: ended at once, not left waiting', !d8.merchant && G6.ship.credits === 80250, G6.ship.credits);
var e6 = going('e'); TF.book(G6, T0); var at6 = Fleet.recall(G6, e6, T0 + 60);
check('stood down on a leg: she finishes it', at6.ok && at6.at === e6.merchant.leg.arrive && e6.merchant.stop === true);
var to6 = e6.merchant.leg.to, c0 = G6.ship.credits; TF.book(G6, at6.at);
check('sells, berths where she sold, and the stake and the last profit are paid', !e6.merchant && e6.port === to6 && G6.ship.credits > c0 && e6.berthTo === at6.at);
var f6 = going('f'); var pl = Fleet.planLeg; Fleet.planLeg = function () { var l = pl.apply(this, arguments); l.cruise = NaN; return l; };
var passes = 0, st = FT.step; FT.step = function () { passes++; return st.apply(this, arguments); };
TF.book(G6, T0 + DAY); Fleet.planLeg = pl; FT.step = st;
check('a clock that would not move ends the order in a handful of passes, with nothing bought', !f6.merchant && passes < 5 && G6.ship.credits === 100000 && Object.keys(f6.cargo || {}).length === 0, passes + ' ' + G6.ship.credits);
var g6 = going('g'); TF.book(G6, T0 + 2 * DAY); var lg = g6.merchant.leg;
if (lg && lg.cid) { g6.merchant.leg.cost = 1e7; TF.book(G6, lg.arrive);
  check('a run that lost money is not tried again for a week', g6.merchant.burnt[lg.to + '|' + lg.cid] === lg.arrive + 7 * DAY); }
var h6 = going('h'); h6.cargo = { alloys: 3 }; TF.book(G6, T0);
check('legal cargo already aboard rides with her first lot', h6.cargo.alloys >= 3);
/* ...and is sold where a port lists it, as profit (Decision 7). Two careers, alike but for
 * 3 t of a good her first port of call lists and does not sell. */
function landed(extra) {
  var w = world('kawartha'); w.use(); var r = ship(w, 'h', 'talon'); FT.give(w.G, r, 20000, T0); TF.book(w.G, T0);
  var lg = r.merchant.leg, rows = w.sys.byId[lg.to].market.rows;
  var x = w.sys.byId[lg.to].market.order.filter(function (c) { return TF.legalGood(c) && c !== lg.cid && c !== Eco.FUEL_ID && !rows[c].exporter; })[0];
  if (extra) r.cargo[x] = extra;
  TF.book(w.G, lg.arrive); return { r: r, x: x };
}
var plain = landed(0), laden = landed(3);
check('what she had aboard is sold at her first port that lists it', !!laden.x && !(laden.r.cargo[laden.x] > 0));
check('and counts as profit', FT.madeOf(laden.r) > FT.madeOf(plain.r), FT.madeOf(laden.r) + ' ' + FT.madeOf(plain.r));

console.log('\nseveral ships');
var w7 = world('kawartha'); w7.use();
var x1 = ship(w7, 'x1', 'mule'), x2 = ship(w7, 'x2', 'mule');
FT.give(w7.G, x1, 100000, T0); FT.give(w7.G, x2, 100000, T0); TF.book(w7.G, T0);
var l1 = x1.merchant.leg, l2 = x2.merchant.leg;
check('the second sees the first\'s purchase', !l1 || !l2 || l1.cid !== l2.cid || l1.to !== l2.to || l2.qty < l1.qty || l2.cost / l2.qty > l1.cost / l1.qty);
```

- [ ] **Step 2: Run it.** Expected: FAIL at "her first run is the one the preview showed".
- [ ] **Step 3: Implement** `step`. If the save section's ship is not on a leg at
  `T0 + 9.3 × DAY`, move that instant in the test, not the code. A comment above arrive
  says why the profit is paid sale by sale (the owner's item 4, as the design's call) and
  why the burnt list is hers and keyed on the far port and good.
- [ ] **Step 4: Run** `node test/fleettrade.test.js` and `node test/tradingfirm.test.js`.
  Expected: 0 failed in each.
- [ ] **Step 5: Commit** the two files: "Trade order: each buy, leg and sale booked at its
  own instant, in the house's loop".

---

### Task 5: A load changes nothing: the untrusted record, the footprint, the shortfalls

**Files:**
- Modify: `src/fleettrade.js`
- Modify: `src/save.js` (`restore`: 1314, 1378, after 1382)
- Modify: `src/shiptrade.js` (`attach` 284)
- Modify: `src/main.js` (`systemFor` 536)
- Modify: `test/fleettrade.test.js`, `test/saveroundtrip.test.js`, `test/shiptrade.test.js`

**Interfaces:**
- Produces, on `FleetTrade`:
  - `shapeWhy(rec) -> string | null`: numbers and shapes only, no system needed. Null when
    `rec.merchant` is an object whose `stake` is a safe integer in
    `[1, STAKE_MAX]`; `cash` a finite number in `[0, stake]`; `paid` finite within ±1e12;
    `basis` finite ≥ 0; `since` and `next` finite with `next >= since`; `phase` `'idle'` or
    `'leg'`; `runs` and `waits` safe integers ≥ 0; `burnt` an object of finite numbers;
    `log` an array of strings; and, on a leg, `leg` an object with string `from` and `to`,
    finite `t0`, `depart`, `arrive`, `cruise`, `distance` with
    `since <= t0 <= arrive` and `cruise > 0`, `qty` a safe integer ≥ 0, `cost` and `berth`
    finite ≥ 0, and `cid` null or a string; `stop` a boolean; `told` a plain object (not
    an array); `day` null or an object whose `d` and `n` are safe integers ≥ 0 and whose
    `cr` and `t` are finite, `|cr|` within 1e12. A record that carries `merchant` and also
    `trade`, `work`, `order` or `follow` fails with `'she has two sets of orders'`
    (`TradingFirm.book` would otherwise treat her as a house hull and the stake would sit
    unreachable with no word). Otherwise a lower-case clause naming the first thing wrong
    (`'her stake is not a sum'`, `'her clock is not a time'`, …).
  - `check(G, rec, sys) -> string | null`: replaces Task 4's stub; `step` already calls it
    before both arrive and decide. `shapeWhy`, then, with her system in hand, every
    membership asked as an own key (`Object.prototype.hasOwnProperty.call`), never as a
    truthy read: `'__proto__'` and `'constructor'` are truthy on any plain object, and
    `TradingFirm.legalGood('__proto__')` is true. `rec.port` is an own key of `sys.byId`;
    on a leg, `leg.from` and `leg.to` are own keys of `sys.byId` whose ports have markets,
    and `leg.cid` (when set) is an own key of `Economy.BY_ID`, passes
    `TradingFirm.legalGood`, and is an own key of `sys.byId[leg.to].market.rows`. A leg's
    `qty` above what the hold has is not an error: arrive sells what is there.
  - `onLoad(G) -> [string]`: for each fleet record with a `merchant` that fails
    `shapeWhy`, the order is ended: what is returned is `cash` only if `stake` and `cash`
    both passed their own tests, else nothing; `rec.merchant = null`; a journal line and
    the returned line
    `name + '\'s trade order could not be read from the save and is ended: ' + N + ' cr returned'`.
    Then `mendFoot(G)`.
  - `mendFoot(G)`: when `G.firms.foot` is an object, each key's value is kept only if it is
    an array, and each entry only if it is an array of exactly two finite numbers; a key
    left with no entries is deleted. Anything else on `G.firms` is untouched.
- `save.js` `restore`: `G.fleet = Array.isArray(data.fleet) ? data.fleet : [];`; after
  `G.firms` is set, `if (global.FleetTrade) global.FleetTrade.onLoad(G);`; and the
  shortfall call at 1378 passes `{ keep: true }`.
- `ShipTrade.attach(G, sys, t, opt)`: `opt.star` is the star whose entries are attached
  (default `G.here.id`); `opt.keep` true attaches without pruning the saved list. With no
  `opt` it behaves exactly as today.
- `main.js` `systemFor(star)`: beside the other injectors,
  `ShipTrade.attach(G, sys, G.t || 0, { star: star.id, keep: true })`, skipped when the
  system already carries this list (a non-enumerable stamp on the system of the list
  object and its length: `systemFor` is called on every booking, and the list is replaced
  on a load and on a prune, so the stamp goes stale exactly when it should).

- [ ] **Step 1: Write the failing tests.** In `test/fleettrade.test.js`:

```js
console.log('\na save is a stranger\'s file');
function loaded(change) {
  var a = world('kawartha'); a.use(); var s = ship(a, 'kes', 'talon');
  FT.give(a.G, s, 20000, T0); TF.book(a.G, T0);
  var snap = JSON.parse(JSON.stringify(Save.snapshot(a.G))); change(snap.fleet[0], snap);
  var b = world('kawartha'); b.use(); b.G.ship.credits = 1000;
  b.G.fleet = snap.fleet; b.G.firms = snap.firms; b.lines = FT.onLoad(b.G); return b;
}
var ok5 = loaded(function () {});
check('a good record loads with her order standing and says nothing', !!ok5.G.fleet[0].merchant && ok5.lines.length === 0 && ok5.G.ship.credits === 1000);
[['a stake that is a string', function (r) { r.merchant.stake = '1e9'; }, 0],
 ['a stake past the bound', function (r) { r.merchant.stake = 1e9; r.merchant.cash = 1e9; }, 0],
 ['negative cash', function (r) { r.merchant.cash = -5; }, 0],
 ['cash above the stake', function (r) { r.merchant.cash = 5e6; }, 0],
 ['a clock that is null', function (r) { r.merchant.next = null; }, null],
 ['a leg that arrives before it began', function (r) { r.merchant.leg.arrive = 0; }, null],
 ['a phase nobody wrote', function (r) { r.merchant.phase = 'x'; }, null],
 ['a stop that is not yes or no', function (r) { r.merchant.stop = 'soon'; }, null],
 ['letters told that are a list', function (r) { r.merchant.told = [1]; }, null],
 ['a day\'s sum that is not a number', function (r) { r.merchant.day = { d: 10, n: 1, cr: 'lots', t: T0 }; }, null],
 ['a day with a count that is not a count', function (r) { r.merchant.day = { d: 10, n: -1, cr: 5, t: T0 }; }, null],
 ['two sets of orders', function (r) { r.trade = { contract: 'x' }; }, null],
 ['an order that is an array', function (r) { r.merchant = [1]; }, 0]
].forEach(function (c) {
  var b = loaded(c[1]), rec = b.G.fleet[0];
  check(c[0] + ': the order is ended in words and nothing throws', !rec.merchant && b.lines.length === 1 && /could not be read from the save and is ended: [\d,]+ cr returned$/.test(b.lines[0]), b.lines[0]);
  if (c[2] === 0) check(c[0] + ': nothing is paid that was not held', b.G.ship.credits === 1000);
  else check(c[0] + ': the cash she really held comes back', b.G.ship.credits >= 1000 && b.G.ship.credits <= 21000);
});
[['a leg to a port that does not exist', function (r) { r.merchant.leg.to = 'nowhere'; }],
 ['a leg to a port that is a prototype\'s', function (r) { r.merchant.leg.to = '__proto__'; }],
 ['a leg from a port that is a prototype\'s', function (r) { r.merchant.leg.from = 'constructor'; }],
 ['a berth that is a prototype\'s', function (r) { r.port = '__proto__'; }],
 ['a good that is contraband', function (r) { r.merchant.leg.cid = Object.keys(Eco.BY_ID).filter(function (c) { return Eco.BY_ID[c].contraband; })[0]; }],
 ['a good that is not a good', function (r) { r.merchant.leg.cid = '__proto__'; }],
 ['another that is not a good', function (r) { r.merchant.leg.cid = 'constructor'; }]
].forEach(function (c) {
  var b = loaded(c[1]), rec = b.G.fleet[0], t = rec.merchant ? rec.merchant.next : T0, port0 = rec.port, foot0 = JSON.stringify(b.G.firms.foot);
  check(c[0] + ': the shape passes on load', !!rec.merchant);
  TF.book(b.G, t);
  check(c[0] + ': ended before it is booked, and what she held comes back', !rec.merchant && b.G.ship.credits >= 1000);
  check(c[0] + ': she was not moved and nothing was sold', rec.port === port0 && JSON.stringify(b.G.firms.foot) === foot0);
});
var odd = loaded(function (r) { r.cargo.constructor = 2; }), orec = odd.G.fleet[0], oleg = orec.merchant.leg;
TF.book(odd.G, oleg.arrive);
check('cargo that is not a good is not sold as one (Decision 7)', orec.port === oleg.to && orec.cargo.constructor === 2);
var big = loaded(function (r) { r.merchant.leg.qty = 99999; }), br = big.G.fleet[0], had = br.cargo[br.merchant.leg.cid];
TF.book(big.G, br.merchant.next);
check('a sale is never more than her hold has', big.G.firms.foot && Object.keys(big.G.firms.foot).every(function (k) { return big.G.firms.foot[k].every(function (e) { return Math.abs(e[1]) <= had; }); }));
var ft = loaded(function (r, s) { s.firms.foot.junk = 'x'; s.firms.foot.half = [[1, 2], ['a', 3], [4], [5, Infinity], null]; });
check('footprint entries are pairs of finite numbers, or they are dropped', ft.G.firms.foot.junk === undefined && JSON.stringify(ft.G.firms.foot.half) === '[[1,2]]');

/* Wherever you are, with the mend in the comparison: a shortfall on the shelf she first
 * buys from, attached as entering her system attaches it in one career, and as a far
 * system's is attached (`{ star, keep }`, what main.js systemFor now does) in the other. */
var ST = require(path.join(SRC, 'shiptrade.js'));
function short(w) { w.G.shipTrade = { shorts: [{ star: w.home.id, port: w.port.id, cid: pv4.plan.run.cid, qty: 40, at: T0 - DAY, period: DAY }] }; }
var atHome = lane('kawartha'); short(atHome); ST.attach(atHome.G, atHome.sys, T0);
atHome.use(); TF.book(atHome.G, END);
var afar = lane('kawartha'); short(afar);
var star2 = afar.gal.stars.filter(function (s) { return s.id !== afar.home.id; })[0];
afar.G.here = star2; afar.G.sys = afar.sysFor(star2);
Fleet.systemFor = function (st) { var s = afar.sysFor(st); ST.attach(afar.G, s, afar.G.t, { star: st.id, keep: true }); return s; };
TF.book(afar.G, END);
check('a shortfall at her star is priced the same from home and from afar', digest(atHome) === digest(afar));
check('and it was felt', digest(atHome) !== digest(one));
check('booking from afar pruned nothing', afar.G.shipTrade.shorts.length === 1);
```

  If "and it was felt" fails because that shelf is full at `T0`, raise the entry's `qty`
  until it passes: the test is of the comparison, and a shortfall that moves no price
  compares nothing.

  In `test/saveroundtrip.test.js`, in the sanitising section, using its `back(change)`:

```js
var bf = back(function (d) { d.fleet = 'not a list'; });
check('a fleet that is not a list loads as no fleet', Array.isArray(bf.fleet) && bf.fleet.length === 0);
var bm = back(function (d) { d.fleet = [{ id: 'a', merchant: { stake: 20000, cash: 20000 } }]; });
check('a record with an order loads without the module and keeps it untouched', bm.fleet[0].merchant.stake === 20000);
```

  In `test/shiptrade.test.js`, as a section of its own before the final count, with the
  file's `galaxy`, `systemFor`, `makeG` and `section` (the second system is `farSys`: the
  file already has a top-level `far`, line 183):

```js
section('shortfalls at a star you are not in');
(function () {
  var home = galaxy.home, G = makeG(home), t0 = 1000;
  var away = galaxy.stars.filter(function (s) { return s.id !== home.id && systemFor(s).ports.some(function (p) { return p.market; }); })[0];
  var farSys = systemFor(away), P = farSys.ports.filter(function (p) { return p.market; })[0], C = P.market.order[0];
  farSys.ports.concat(G.sys.ports).forEach(function (p) { if (p.market) p.market.shorts = []; });
  G.shipTrade = { shorts: [{ star: away.id, port: P.id, cid: C, qty: 10, at: t0, period: 86400 }] };
  ST.attach(G, farSys, t0, { star: away.id, keep: true });
  check('a far star\'s shortfalls are attached to its own markets', farSys.byId[P.id].market.shorts.length === 1);
  ST.attach(G, G.sys, t0);
  check('and not to the star you are in', G.sys.ports.every(function (p) { return !p.market || !(p.market.shorts || []).length; }));
  ST.attach(G, farSys, t0 + 100 * 86400, { star: away.id, keep: true });
  check('attached without pruning: the saved list is as it was', G.shipTrade.shorts.length === 1 && farSys.byId[P.id].market.shorts.length === 1);
  ST.attach(G, G.sys, t0 + 100 * 86400);
  check('entering a system still prunes', G.shipTrade.shorts.length === 0);
})();
```

- [ ] **Step 2: Run** the three files. Expected: FAIL at `FT.onLoad is not a function`,
  "a fleet that is not a list", and "a far star's shortfalls".
- [ ] **Step 3: Implement.** The comment at `save.js` extends the block at 1132 to 1144:
  a fleet record's order is read field by field by its own module, and why. The comment at
  `attach` records the fault (after a load only the star you are in had its shortfalls, so
  a far ship or a house hull priced a little differently) and why the load path no longer
  prunes (Decision 15).
- [ ] **Step 4: Run** `node test/fleettrade.test.js`, `node test/saveroundtrip.test.js`,
  `node test/shiptrade.test.js`, `node test/newcareer.test.js`. Expected: 0 failed in each.
- [ ] **Step 5: Commit** the seven files: "Trade order: a save's order is checked field by
  field, and a load changes no price".

---

### Task 6: Everyone else refuses her, and what she says

**Files:**
- Modify: `src/fleettrade.js` (`phaseOf`, `madeWords`, `routeLeg`, journal, ledger, letters)
- Modify: `src/fleet.js` (`tradeWhy` 511, `canOrder` 594, `planCome` 926, `eta` 1030,
  `planWork` 1143, `sigOf` 1423, `routeFor` 1469, `tradeLeg` 1510, `report` 1681,
  `describe` 1746, `berthedWithYou` 1768, `overview` 1826 and 1867)
- Modify: `src/wing.js` (220, 289, 631), `src/tradingfirm.js` (`hullRefusal` 997),
  `src/combat.js` (`commandRefusal` 11925, `boardFromPod` 12089), `src/missions.js`
  (`loadRefusal` 1476, `unloadRefusal` 1550), `src/favours.js` (481), `src/radio.js`
  (`noteFleet` 2569, the board test 2101, `shipRows` 1376, `shipReply`'s `order.recall`
  2048)
- Create: `test/fleettradewords.test.js`
- Modify: `tools/run-tests.js` (`story` group, beside `test/fleetmail.test.js`)

**Interfaces:**
- Consumes: Task 3's `rec.merchant.day` and `told` (their shapes are there), the stub
  `flushDay(G, rec)` that `endFor` already calls, `endFor`, `madeOf`; Task 4's `step`.
- Produces, on `FleetTrade`:
  - `phaseOf(rec, t) -> string`: on a leg
    `'trading → ' + toName + ', ' + (cid ? qty + ' t of ' + good : 'running empty') + ', alongside in ' + fmtSpan(arrive − t) + (stop ? ', then standing down' : '')`;
    otherwise `'trading at ' + portName + ', next run in ' + fmtSpan(max(0, next − t))`.
  - `madeWords(rec, t) -> string`:
    `'made ' + N + ' cr in ' + runs + (runs === 1 ? ' run' : ' runs') + ' in ' + fmtSpan(t − since) + '  ·  stake ' + S + ' cr'`
    (a loss reads `'lost N cr in …'`).
  - `lastRuns(rec) -> [string]`: her log, newest first.
  - `routeLeg(rec, t) -> leg | null`: her leg once `t >= leg.t0`.
- The words written inside the booking (Decisions 9 and 10):
  - **Ledger**, per sale, only when `Array.isArray(G.ledgerLog)` and her star is the one
    you are in: `{ text: name + ' sold ' + qty + ' t of ' + good + ' at ' + port + ', ' + sign + N + ' cr', t: <the sale> }`
    unshifted, six kept. The ledger is saved (`save.js:791`), so this line is a record of
    what you could have seen from where you stood and never an input (Decision 16): the
    same sale booked from another star writes no line and changes nothing else.
  - **Journal**, kind `'trade'`, with `{ t, at: rec.starName }`: one line for each day she
    sold, `name + ' sold ' + n + (n === 1 ? ' load' : ' loads') + ' for ' + sign + N + ' cr'`,
    written by `flushDay(G, rec)` from `merchant.day` (`n`, `cr`, stamped `t`) and called
    by a sale whose `floor(t / 86400)` is not `day.d`, before that sale is added to a new
    `day`, and by `endFor`;
    and one when the order ends,
    `name + ' stands down at ' + port + ': ' + madeWords + (why && why !== 'stood down' ? ' (' + why + ')' : '')`.
  - **Letters**, through `Radio.noteFleet(G, rec, what, info, t)` when the radio is loaded,
    posted wherever she is. Four new kinds in `noteFleet`, each with
    `replyTo { kind: 'ship', id }`:
    - `'tradeIdle'` (at her first waiting day, once an order: kept in `merchant.told.idle`
      and cleared by a sale):
      subject `'Nothing pays here'`, body
      `['Nothing in this system clears our costs from ' + port + ' today.', 'We are waiting and will look again each day. The berth is ' + N + ' cr a day.']`.
    - `'tradeLoss'`: subject `'A run lost money'`, body
      `[info.run, 'We will leave that run alone for a week.']`.
    - `'tradeEnded'`: subject `'Stood down at ' + port`, body
      `['The trade order is ended' + (info.why ? ': ' + info.why : '') + '.', info.made, info.returned + ' cr of the stake is back in your account.']`.
    - `'tradeNoHelm'`: from `'The deck, "' + name + '"'`, subject `'Nobody at the helm'`,
      body `['There is nobody aboard who can fly her, so the trade order is ended where she lies.', info.returned + ' cr of the stake is back in your account.', info.aboard]`
      where `info.aboard` is `'N t of cargo is still aboard.'` or `'Her hold is empty.'`.
- The sibling tests, all on `rec.merchant` (shown as `M`):
  - `Fleet.tradeWhy`: first line `if (rec.merchant) return FleetTrade.BUSY` (through
    `global`, with the literal as the fallback), and `canOrder`, `planCome`, `planWork` and
    `Wing.canFollow` test `rec.trade || M`.
  - `Wing.words` and the live-wing loop: `|| M`. `berthedWithYou`: `&& !M`.
  - `sigOf`: `'x|' + leg.t0 + '|' + leg.to`. `routeFor`: `|| (M && M.leg)`. `tradeLeg`:
    her `FleetTrade.routeLeg`. `eta`: time to `leg.arrive`.
  - `report`: a first branch, `'trading  ·  '`-free:
    `FT.phaseOf(rec, t) + '  ·  ' + FT.madeWords(rec, t)` then
    `'last runs: ' + lastRuns.slice(0, 3).join('; ')` when there are any.
  - `describe`: `'trading' + (leg ? ' → ' + leg.toName : ' at ' + portName)`.
  - `overview`: `where` as the house branch; `doing = 'trading on your account: ' + FT.phaseOf(rec, t).replace(/^trading /, '') + '  ·  ' + FT.madeWords(rec, t)`;
    `command = 'to take command, stand her down first'`.
  - `TradingFirm.hullRefusal`: `'the ' + name + ' is trading on your account — stand her down first'`.
  - `Combat.commandRefusal`, before the berth tests: the same sentence.
    `Combat.boardFromPod` and `Favours.partnerLeaves` need no line: `Fleet.remove` ends the
    order (Task 3). Say so in a comment at each.
  - `Missions.loadRefusal` and `unloadRefusal`: `FleetTrade.BUSY`.
  - `radio.js:2101`: `M && M.leg && t >= M.leg.t0 ? M.leg.toName`. `shipRows`:
    `'trading' + (leg ? ' → ' + leg.toName : ' at ' + portName)`.
  - `radio.js` `shipReply`, `case 'order.recall'` (2048): today every success answers
    `'Standing down after this run. Home in …'`, the miner's sentence, which for an idle
    Trade ship would read "after this run. Home in 1 min" and for one on a leg calls the
    port she sells at "home". Note `var wasM = !!rec.merchant` before `F.recall`; on
    success, when `wasM`, the line is
    `who + (rr.at <= t ? ': "Standing down. The stake is back with you."' : ': "Standing down after this run. Alongside in ' + F.fmtEta(rr.at - t) + '."')`
    (Task 9's desk says the same two sentences). A working ship's answer is unchanged.

- [ ] **Step 1: Write the failing tests** in `test/fleettradewords.test.js`. It boots the
  game through `test/wing-helpers.js` (a docked career; `T.park` parks a crewed hull on
  your own clamp). This is the whole file, less its header comment and the closing count
  and exit of `test/wing.test.js`:

```js
'use strict';
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
var FT = global.FleetTrade, TF = global.TradingFirm, Fleet = global.Fleet, Wing = global.Wing, Combat = global.Combat, Missions = global.Missions, Radio = global.Radio;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start();
var DAY = 86400, BUSY = 'she is trading on your account - stand her down first';
/* A parked Talon with the array, given the order now on 20,000 cr. */
function trader(name, change) {
  var r = T.park('talon', name); r.fit.utility1 = 'tradescan'; if (change) change(r);
  G.ship.credits = 200000; FT.give(G, r, 20000, G.t); return r;
}
/* Booked for `days` with nothing clearing the floor, so whoever is due waits. */
function waiting(days) { var keep = FT.TUNE.floorMin; FT.TUNE.floorMin = 1e9; try { TF.book(G, G.t + days * DAY); } finally { FT.TUNE.floorMin = keep; } }
function letters(subject, rec) { return (G.mail || []).filter(function (m) { return m.kind === 'fleet' && m.subject === subject && m.replyTo && m.replyTo.id === rec.id; }); }
function lines(name) { return (G.journal || []).filter(function (e) { return e.text.indexOf(name) === 0; }); }
/* "Stand down" by letter through the radio's own door, landed and answered. */
function byRadio(rec) {
  var m = Radio.mailOrder(G, rec, { intent: 'order.recall', slots: { place: null }, readAs: 'order.recall' }, 'stand down', G.t);
  if (!m.ok) return 'not sent: ' + m.why;
  G.t = m.due + 0.1; Fleet.tick(G, G.sys, G.t); Radio.update(G, G.sys, G.t, { now: 0 });
  return JSON.stringify((G.mail || []).filter(function (x) { return x.kind === 'reply'; }));
}

console.log('\nwaiting, and stood down by radio');
check('the sentence', FT.BUSY === BUSY);
G.mail = []; G.journal = []; G.ledgerLog = [];
var idle = trader('Idle'); waiting(30);
check('nothing pays: one letter, not one a day', idle.merchant.waits === 31 && letters('Nothing pays here', idle).length === 1, idle.merchant.waits);
check('at a port', /^trading at .+, next run in [\d.]+ (min|h|d)$/.test(FT.phaseOf(idle, G.t)), FT.phaseOf(idle, G.t));
check('what she has made', /^(made|lost) [\d,]+ cr in \d+ runs? in [\d.]+ (min|h|d)  ·  stake 20,000 cr$/.test(FT.madeWords(idle, G.t + 30 * DAY)), FT.madeWords(idle, G.t + 30 * DAY));
check('taking command, either way', ['keep', 'tradein'].every(function (m) { return /is trading on your account — stand her down first$/.test(Combat.commandRefusal(G, idle, m)); }));
check('loading a contract', Missions.loadRefusal(G, idle, { cid: 'alloys', tonnes: 1 }, G.sys.byId[idle.port]) === BUSY);
check('an idle trading ship on your own clamp is not "berthed here"', idle.port === G.ship.docked && !Fleet.berthedWithYou(G, idle));
var wren = trader('Wren'); waiting(0);
check('by radio, an idle ship stands down at once and says so', /Standing down\. The stake is back with you\./.test(byRadio(wren)) && !wren.merchant);

console.log('\neverything else refuses her');
var kes = trader('Kestrel'); TF.book(G, G.t);
var L = kes.merchant.leg;
check('she is on a leg', kes.merchant.phase === 'leg' && !!L);
var other = G.sys.ports.filter(function (p) { return p.market && p.id !== kes.port; })[0];
check('a port order', Fleet.canOrder(G, kes, G.sys, other.id).why === BUSY);
check('come to me', Fleet.planCome(G, kes, G.sys, Fleet.meetHere(G, G.sys)).why === BUSY);
check('work', Fleet.planWork(G, kes, G.sys, (Fleet.skimSites(G.sys)[0] || {}).id, 'sell', 'skim').why === BUSY);
check('follow me', Wing.canFollow(G, kes, G.sys, G.t).why === BUSY);
check('a house', /is trading on your account — stand her down first$/.test(TF.hullRefusal(G, kes, {}, G.here.id)));
check('the wing says nothing of her', Wing.words(G, kes, G.sys, G.t) === null);
check('by radio, stand down on a leg is understood and answered with when', /Standing down after this run\. Alongside in /.test(byRadio(kes)) && kes.merchant.stop === true);

console.log('\nwhat she says');
check('on a leg', FT.phaseOf(kes, L.t0) === 'trading → ' + L.toName + ', ' + L.qty + ' t of ' + TF.goodName(L.cid) + ', alongside in ' + TF.fmtSpan(L.arrive - L.t0) + ', then standing down');
check('her report', /trading → /.test(Fleet.report(G, kes, G.t)) && /stake 20,000 cr/.test(Fleet.report(G, kes, G.t)));
check('her line in the yard', /trading → /.test(Fleet.describe(kes, G.sys)));
var row = Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === kes.id; })[0];
check('her row', /^under way → /.test(row.where) && /^trading on your account: → /.test(row.doing) && row.berthedHere === false && row.command === 'to take command, stand her down first');
check('in the sky only once she has cast off', FT.routeLeg(kes, L.t0 - 1) === null && FT.routeLeg(kes, L.t0) === L);
G.t = L.t0 + 1; Fleet.syncRoutes(G, G.sys);
check('as a freighter on a one-way leg', G.sys.traffic.some(function (r) { return r.kind === 'fleet' && r.oneWay && r.to === L.to; }));

console.log('\nwhat is written when she sells and stands down');
check('the idle ship is stood down first, at once, so only Kestrel is counted below', Fleet.recall(G, idle, G.t).ok && !idle.merchant && lines('Idle stands down at ').length === 1);
G.ledgerLog = []; G.journal = [];
TF.book(G, L.arrive);
check('the ledger has the sale', G.ledgerLog.length === 1 && /^Kestrel sold \d+ t of .+ at .+, [+-][\d,]+ cr$/.test(G.ledgerLog[0].text) && G.ledgerLog[0].t === L.arrive);
check('the journal has her day and her standing down, not each sale', lines('Kestrel').length === 2 && /^Kestrel sold 1 load for [+-][\d,]+ cr$/.test(lines('Kestrel sold')[0].text) && lines('Kestrel stands down at ').some(function (e) { return /: (made|lost) /.test(e.text) && e.t === L.arrive; }));
var ended = letters('Stood down at ' + L.toName, kes);
check('a letter says it is ended and what came back', !kes.merchant && ended.length === 1 && /cr of the stake is back in your account\.$/.test(ended[0].body[2]));

console.log('\nthe same at a star you are not in');
/* Her system is this one, answered for another star's id, so only "where you are" differs. */
var star2 = G.galaxy.stars.filter(function (s) { return s.id !== G.here.id; })[0], sysFor0 = Fleet.systemFor;
Fleet.systemFor = function () { return G.sys; };
var far = trader('Farrow', function (r) { r.star = star2.id; r.starName = star2.name; });
TF.book(G, G.t); far.merchant.stop = true;
var FL = far.merchant.leg, led0 = JSON.stringify(G.ledgerLog); TF.book(G, FL.arrive); Fleet.systemFor = sysFor0;
check('a sale at another star writes no ledger line here', far.port === FL.to && JSON.stringify(G.ledgerLog) === led0);
check('and her journal and her letter are what they are at home', !far.merchant && lines('Farrow').length === 2 && lines('Farrow stands down at ')[0].at === star2.name && letters('Stood down at ' + FL.toName, far).length === 1);

console.log('\ntrouble');
var nh = trader('Helmless'); TF.book(G, G.t); var NL = nh.merchant.leg; nh.crew = []; TF.book(G, NL.arrive);
var deck = letters('Nobody at the helm', nh)[0];
check('a lost pilot: the sale completes, the order ends, the deck writes', !nh.merchant && nh.port === NL.to && !!deck && deck.from === 'The deck, "Helmless"' && /still aboard\.$|is empty\.$/.test(deck.body[2]));
var ls = trader('Loser'); TF.book(G, G.t); var LL = ls.merchant.leg; LL.cost = 1e7; TF.book(G, LL.arrive);
var loss = letters('A run lost money', ls)[0];
check('a losing run: a letter that names it', !!loss && /^\d+ t .+ → .+  -[\d,]+ cr$/.test(loss.body[0]) && loss.body[1] === 'We will leave that run alone for a week.', loss && loss.body[0]);
```

- [ ] **Step 2: Run it.** `node test/fleettradewords.test.js`. Expected: FAIL at "nothing
  pays: one letter, not one a day" (no such letter yet), and at "a port order" (the
  reason is not yet the sentence).
- [ ] **Step 3: Implement** the words and each sibling test. At each site the existing
  comment about a house hull gains a sentence saying a ship trading on your own account is
  refused the same way, since 2026-12-28.
- [ ] **Step 4: Run** `node test/fleettradewords.test.js`, `node test/fleettrade.test.js`,
  `node test/tradingfirm.test.js`, `node test/fleet.test.js`, `node test/wing.test.js`,
  `node test/fleetmail.test.js`, `node test/fleettab.test.js`. Expected: 0 failed in each.
- [ ] **Step 5: Commit** the ten files: "Trade order: everything else refuses a trading
  ship in one sentence, and she says what she is doing".

---

### Task 7: The measuring tool

No game code changes except one measurement-only read.

**Files:**
- Create: `tools/measure-trade.cjs`
- Modify: `src/tradingfirm.js` (`prof`, the `c.hand` branch: `jumps: c.hand.jumps != null ? c.hand.jumps : 3`,
  with a sentence in the comment that it is measurement only)

**Interfaces:**
- Consumes: Tasks 1 to 4; the career builder of `tools/measure-firms.cjs` (`run`, lines 82
  to 137) as the model; `FleetTrade.TUNE`, `TradingFirm.TUNE`, `TradingFirm.JUMP_STARS`
  (zeroed and restored to confine a rated house to one system; `c.hand.jumps = 0` for the
  hand baseline); `Fleet.planWork`, `startWork`, `bookAllWork` for the skimmer.
- Produces: `node tools/measure-trade.cjs <mode> [seeds=20] [days=91]`, seeds
  `'seed' + n`, each mode printing one table and exiting 0:
  - `order`: for each of talon, mule, longhaul, leviathan, trader × stake 5,000, 10,000,
    20,000, 50,000, 100,000: cr a day paid to the player (min, p10, median, p90, max over
    seeds), the share of days waited, the share of runs that lost money, the share of runs
    on her two busiest lanes, and the days to earn the hull's price.
  - `four`: four Talons in one system on 50,000 each, and again four Mules: each ship's
    median as a share of one alone (the spec asks for each merchant hull alone, which is
    `order`, and four ships together; two hulls are measured together and the as-built
    section says so).
  - `beside`: a Talon on 50,000 for a quarter, one line each: the Trade order, after berth
    and again after berth and her crew's wages for the quarter (the house pays its hulls'
    crews from the account, `payWages`, so its after-commission figure is already net of
    wages; hers is not until they are taken off); a rating-2,
    rating-3 and rating-5 house confined to the system, before and after commission; the
    same runs flown by hand confined to the system; a Talon with a skimmer on its best
    site, sell mode.
  - `least`: for a Talon, by stake 1,000, 2,000, 5,000, 10,000, 20,000: median cr a day,
    berth and wages a day, and the share of seeds in which she waited on fewer than a
    quarter of days.
  - `floor`: with `floorFrac` 0.02, 0.04, 0.06, 0.08 (and `floorMin` 150): median cr a day
    and the share of runs that lost money, Talon and Mule on 20,000.
  - `cost`: milliseconds for one decision (`FleetTrade.best`, median and worst of 200) by
    hull at the home port, for one `preview` at each of five stakes, and for the first
    `Fleet.systemFor` of a system not yet built.

- [ ] **Step 1: Write the tool.** Header comment: doctrine 6, the modes, and that the
  game's constants are mutated and restored (`try`/`finally`), never left changed.
- [ ] **Step 2: Run each mode** with the defaults: `node tools/measure-trade.cjs order`,
  then `four`, `beside`, `least`, `floor`, `cost`. Expected: six tables, no throw. Save the
  output of all six to paste into Task 8's comment and Task 10's section.
- [ ] **Step 3: Check the tool against the spec's own figures.** On 20,000 cr the four
  hulls of the spec's table should land within the same order (about 5,000 cr a day before
  berth) and `four` near 65 %. A figure several times off is a fault in the tool or in
  Tasks 2 to 4: find it before going on.
- [ ] **Step 4: Run** `node test/tradingfirm.test.js`. Expected: 0 failed (the `hand` read
  changed nothing a game contract can reach).
- [ ] **Step 5: Commit** the two files: "Trade order: a tool that measures it beside the
  houses, a hand and a skimmer".

---

### Task 8: The least stake and the floor, fixed from the table; the cost judged

**Files:**
- Modify: `src/fleettrade.js` (`TUNE` and its comment)
- Modify: `test/fleettrade.test.js` (one section)

**Interfaces:**
- Consumes: Task 7's tables.
- Produces: `FleetTrade.TUNE` with its three values final and no longer marked
  provisional, and the tables' headline figures in the comment beside them, dated.

The rules that choose each number:

- **`floorMin`, `floorFrac`:** the house's 150 cr and 0.04 stand if, in `floor`, fewer than
  5 % of runs lose money at 0.04. Otherwise the smallest of 0.06 and 0.08 that brings it
  under 5 %; if neither does, stop and put the table to the owner.
- **`leastStake`:** from `least`, the smallest listed stake at which a Talon's median
  income a day is more than her berth and wages a day together, and in at least 90 % of
  seeds she waits on fewer than a quarter of days. If no listed stake meets both, stop
  and put the `least` table to the owner; `leastStake` stays provisional and Step 1's test
  is not written until she rules.
- **The target** (`beside`): after berth and her crew's wages, the Trade order clears more
  than the confined rating-2 house and less than the confined rating-3 house, each after
  commission. If it does not, nothing is tuned: the table goes to the owner with the
  as-built section, and the terms stay the house's, as ruled on 2026-12-28.
- **The cost** (`cost`, read on the target machine in Task 10 Step 5; the cloud figure is
  recorded meanwhile and marked as such): one decision under 5 ms and one desk refresh of
  five previews under 16 ms. Nothing is cached for it here: the desk's one-second cache
  (`fleetdesk.js` `current`, `REFRESH_MS`) is the only cache, because a memo of `preview`
  would outlive another ship's purchase on the same shelf and the preview and the first
  run must agree (spec, section 5). A figure over either limit goes to the owner in the
  as-built section; it is not mended in this stage.

- [ ] **Step 1: Write the failing test** (append to `test/fleettrade.test.js`), with the
  three chosen values written in as literals:

```js
console.log('\nthe measured limits');
check('the least stake is the measured one', FT.TUNE.leastStake === /* from `least` */ 0);
check('the floor is the measured one', FT.TUNE.floorMin === /* from `floor` */ 0 && FT.TUNE.floorFrac === /* from `floor` */ 0);
var srcT = require('fs').readFileSync(require('path').join(__dirname, '../src/fleettrade.js'), 'utf8');
check('nothing is still provisional', !/PROVISIONAL/.test(srcT));
check('the table is written beside them', /measure-trade\.cjs/.test(srcT) && /2026-12-\d\d/.test(srcT));
```

  The three `0` placeholders are replaced by the numbers the rules above give before the
  step is run; a `0` left in is this step unfinished.
- [ ] **Step 2: Run it.** Expected: FAIL at "nothing is still provisional".
- [ ] **Step 3: Set the values and write the comment**: for each, the rule, the row of the
  table that decided it, and the date.
- [ ] **Step 4: Run** `node test/fleettrade.test.js` and `node test/fleettradewords.test.js`.
  Expected: 0 failed.
- [ ] **Step 5: Commit** the two files: "Trade order: least stake and floor set from the
  measurement".

---

### Task 9: The desk and yard rows

**Files:**
- Modify: `src/fleettrade.js` (`stakeSteps`)
- Modify: `src/fleetdesk.js` (`orders` 128, `portOrders` 141 and 181, `current` 220)
- Modify: `src/screens.js` (`drawFleetBody` 4387; `drawYardFleet` 5920 and before 6157)
- Modify: `test/fleetdesk.test.js`, `test/textoverlap.test.js`

**Interfaces:**
- Consumes: `FleetTrade.canTrade`, `give`, `preview`, `mostUseful`, `phaseOf`,
  `madeWords`, `lastRuns`, `TUNE.leastStake`; `Fleet.recall`; fleetdesk's private
  `said(rec, text)`, `why(text)`, `span(s)`.
- Produces:
  - `FleetTrade.stakeSteps(G, rec, t) -> [cr]`: Decision 13. Never empty: with a purse
    below the least stake it is `[TUNE.leastStake]`.
  - **Desk, a trading ship** (`portOrders`, a branch before the house's): once `stop` is
    set, `why('She is standing down after this run, alongside in ' + span(leg.arrive − t) + '.')`;
    otherwise one row
    `{ id: 'standdown', head: 'TRADE', label: 'STAND HER DOWN', ok: true, detail: <on a leg> 'she finishes the run she is on, sells, and berths at ' + leg.toName : 'she ends the order where she lies and the stake comes back', go }`.
    `go(t1)` calls `Fleet.recall(G, rec, t1)` and answers
    `said(rec, 'Standing down after this run. Alongside in ' + span(r.at − t1) + '.')`, or,
    when `r.at === t1`, `said(rec, 'Standing down. The stake is back with you.')`.
    `orders`' `busy` gains `|| !!rec.merchant`.
  - **Desk, a free ship**: a TRADE group placed before the holding-station return (181)
    and after SEND HER TO. One row for each of `stakeSteps`:
    `{ id: 'trade:' + stake, head: 'TRADE' on the first, label: 'TRADE ON ' + N + ' cr', ok, detail, go }`.
    `ok` and `detail` come from `canTrade` then `preview`: a refusal's `why`, or the
    preview's `text`. The desk first asks `canTrade(G, rec, TUNE.leastStake)` once: when
    that refuses for a reason that no stake changes (a refusal without `stake`, Task 3),
    the group is one row
    `{ id: 'notrade', head: 'TRADE', label: 'NOT YET', detail: why, ok: false }`. `go(t1)`
    calls `FleetTrade.give(G, rec, stake, t1)` and answers
    `said(rec, 'Trading on ' + N + ' cr. ' + <first sentence of the preview text, as "First run: …">)`,
    or returns the refusal as it is.
  - `current`'s key gains `!!rec.merchant, rec.merchant && rec.merchant.phase, rec.merchant && rec.merchant.stop, G.ship.credits, Object.keys(rec.fit || {}).length`.
  - `drawFleetBody` 4387: a row whose id starts `trade:` or is `standdown` wraps its detail
    as `wing:hold` does (the design's line is about 70 characters; the F5 tab at 760 wide
    has about 45).
  - **Yard, a trading ship** (a branch beside the house hull's at 5920, returning early so
    no sell, take-command, load or send row is built): three rows through `row(...)`:
    `NAME + '  ·  TRADING'` with sub `FleetTrade.phaseOf(rec, G.t).replace(/^trading /, '')`;
    `'   HER RUNS'` with sub `FleetTrade.madeWords(rec, G.t)`, whose click says her last
    three runs; `'   ■ STAND HER DOWN'` with sub as the desk's detail (disabled, with
    `'standing down after this run'`, once `stop` is set), whose click calls `Fleet.recall`
    and says `rec.name + ' will stand down at ' + port + ' in ' + span`.
  - **Yard, a free ship in this system**: after the work rows and before `sendRows()`, one
    row for each stake step: `'   ⇄ TRADE ON ' + N + ' cr'`, sub the preview's text or the
    refusal, disabled when refused; click `FleetTrade.give`, answer
    `rec.name + ' trades on ' + N + ' cr'`, refusal `'She stays: ' + r.why`.

- [ ] **Step 1: Write the failing tests.** In `test/fleetdesk.test.js`, as a section of its
  own after the "one you called to you" section (`:240`) and before "--- its page ---"
  (`:254`), with the file's `board`, `owned`, `goTo`, `press` and `said`. Not inside the
  "at the desk" section: its lines 198 to 203 go on to test W and Esc at the console that
  section opened, and this block opens its own. The file declares no `FT` (`:21`), so the
  block does. It ends by standing its ship down, leaving the purse and the fleet list for
  the section after it (which opens with its own `board(...)`).

```js
console.log('--- TRADE at the desk ---');
var FT = global.FleetTrade;
board('longhaul'); G.ship.credits = 60000;
var here = G.sys.ports.filter(function (p) { return p.market; })[0];
var tr = owned('talon', 'Tradewind of the Outer Reach', here, { fit: { utility1: 'tradescan' } });
var bare = owned('talon', 'Bare', here);
var rows = FD.orders(G, tr, G.t), trade = rows.filter(function (o) { return /^trade:/.test(o.id); });
check('a TRADE heading with a row a stake step', trade.length >= 1 && trade.length <= 5 && trade[0].head === 'TRADE' && trade[0].id === 'trade:' + FT.TUNE.leastStake);
check('no step above your purse', trade.every(function (o) { return +o.id.slice(6) <= 60000; }));
check('no step twice, none below the least stake, and the steps are the function\'s', new Set(trade.map(function (o) { return o.id; })).size === trade.length && trade.every(function (o) { return +o.id.slice(6) >= FT.TUNE.leastStake; }) &&
  trade.map(function (o) { return +o.id.slice(6); }).join() === FT.stakeSteps(G, tr, G.t).join());
var keepLeast = FT.TUNE.leastStake, big = G.ship.credits; G.ship.credits = 1e7;
[1000, 10000, 20000].forEach(function (least) {
  FT.TUNE.leastStake = least; var st = FT.stakeSteps(G, tr, G.t);
  check('least stake ' + least + ': first, rising, no step twice, at most five', st[0] === least && st.length <= 5 && st.every(function (s, i) { return i === 0 || s > st[i - 1]; }), st.join());
});
FT.TUNE.leastStake = keepLeast; G.ship.credits = keepLeast - 1;
check('a purse below the least stake still shows the one step', FT.stakeSteps(G, tr, G.t).join() === String(keepLeast));
G.ship.credits = big;
check('the detail is the run she would start with', trade[0].ok && /% of the stake a day$/.test(trade[0].detail), trade[0].detail);
check('and it is the same run the order then starts', (function () { var pv = FT.preview(G, tr, FT.TUNE.leastStake, G.t); return pv.text === trade[0].detail; })());
var nb = FD.orders(G, bare, G.t).filter(function (o) { return o.head === 'TRADE'; })[0];
check('no array: one row that says why', nb.id === 'notrade' && nb.ok === false && nb.detail === 'she has no market survey array fitted');
/* The purse changes between the preview and Enter (Review Focus 4). */
var stale = trade[trade.length - 1], want = +stale.id.slice(6); G.ship.credits = want - 1;
var ans = stale.go(G.t);
check('pressed with less than it names: refused with both figures, nothing taken', !ans.ok && ans.why === 'you have ' + (want - 1).toLocaleString('en-US') + ' cr, and the stake is ' + want.toLocaleString('en-US') + ' cr' && G.ship.credits === want - 1 && !tr.merchant);
G.ship.credits = 60000; goTo(); FD.pick(G, tr.id); press('ArrowRight');
var i = FD.current(G, G.t).map(function (o) { return o.id; }).indexOf('trade:' + FT.TUNE.leastStake);
G.fleetUI.sel = i; press('Enter');
check('Enter gives it, in her pilot\'s voice', !!tr.merchant && G.ship.credits === 60000 - FT.TUNE.leastStake && /: "Trading on [\d,]+ cr\. First run: /.test(G.fleetUI.note.text), G.fleetUI.note.text);
var after = FD.orders(G, tr, G.t);
check('a trading ship shows STAND HER DOWN and nothing else', after.length === 1 && after[0].id === 'standdown' && after[0].label === 'STAND HER DOWN' && after[0].head === 'TRADE');
global.TradingFirm.book(G, G.t); var r2 = FD.orders(G, tr, G.t)[0].go(G.t);
check('on a leg she answers with when', r2.ok && /Standing down after this run\. Alongside in /.test(r2.text));
check('and then the row says so and cannot be pressed twice', /^She is standing down after this run, alongside in /.test(FD.orders(G, tr, G.t)[0].detail) && FD.orders(G, tr, G.t)[0].ok === false);
check('the house hull\'s line is as it was', (function () { var two = owned('talon', 'Lent', here); two.trade = { firm: 'x' }; return /their orders/.test(FD.orders(G, two, G.t)[0].detail); })());
var hold = owned('talon', 'Out', here, { fit: { utility1: 'tradescan' } }); hold.orbit = { body: G.sys.bodies[0].id, name: 'a world' };
check('a ship off a berth gets the reason, not silence', FD.orders(G, hold, G.t).some(function (o) { return o.id === 'notrade' && /in orbit about|lying off/.test(o.detail); }));
global.TradingFirm.book(G, tr.merchant.leg.arrive);
check('she sells, stands down, and what she held is home: nobody is left trading for the next section', !tr.merchant && G.ship.credits > 60000 - FT.TUNE.leastStake && !FT.any(G));
```

  In `test/textoverlap.test.js`, a section after the fleet pages (`:262` onward), in that
  file's own style, with two more parked ships: `wTr` (array fitted, free) and `wRun`
  (given the order and booked onto a leg, and named so that "Runner" is in her name and in
  no other ship's). At 1280x720 and 760x640, at the console with
  `FleetDesk.ui(G).col = 'orders'` for each of the two ships, and docked on the yard's
  FLEET tab. The file's assertion is `ok(name, cond, detail)` (`:29`; it has no `check`),
  and `page(tag)` (`:57`) asserts "no text over text" for itself and returns nothing, so
  it is called as a statement:

```js
page(tag + ' TRADE rows at the desk');
ok('the whole of the run line is drawn, not clipped', H.texts.join(' ').indexOf('% of the stake a day') >= 0 && !H.texts.some(function (s) { return /of the stake|TRADE ON/.test(s) && /…$/.test(s); }));
page(tag + ' STAND HER DOWN at the desk');
ok('STAND HER DOWN and her detail are drawn whole', H.texts.indexOf('STAND HER DOWN') >= 0 && !H.texts.some(function (s) { return /she finishes the run/.test(s) && /…$/.test(s); }));
ok('her row says what she is doing, whole', H.texts.join(' ').indexOf('trading on your account:') >= 0 && H.texts.join(' ').indexOf('stake ') >= 0);
page(tag + ' the yard\'s FLEET tab with a trading ship and a free one');
ok('the yard: TRADING, HER RUNS and STAND HER DOWN rows', H.texts.some(function (s) { return /·  TRADING/.test(s); }) && H.texts.some(function (s) { return /HER RUNS/.test(s); }) && H.texts.some(function (s) { return /STAND HER DOWN/.test(s); }));
ok('the yard: no sell, trade-in, take-command, load or send row for her', !G.hotspots.some(function (h) { return /SELL|TRADE HER IN|TAKE COMMAND|LOAD|SEND/.test(h.hint) && /Runner/.test(h.hint); }), G.hotspots.filter(function (h) { return /Runner/.test(h.hint); }).map(function (h) { return h.hint; }).join(' | '));
ok('the yard: a TRADE ON row for the free ship', H.texts.some(function (s) { return /⇄ TRADE ON [\d,]+ cr/.test(s); }));
```

  The first two lines run with `wTr` picked at the console, the next three with `wRun`,
  the last four on the yard's tab. If a yard hint for her own three rows names her and
  one of those five words (her STAND HER DOWN row does not), narrow the pattern to the
  rows the yard really draws for a free ship, read from `drawYardFleet`, rather than
  dropping the check.

  A yard row is one clipped line by construction (`screens.js:5194`); if the run line does
  not fit the yard's row at 1100 wide, the yard's sub is the short form
  `qty + ' t ' + good + ' → ' + port + '  ·  ' + pct + ' % a day'` and the test's "whole"
  check for the yard reads that form. Decide by running the test, and say which in the
  as-built section.
- [ ] **Step 2: Run** `node test/fleetdesk.test.js` and `node test/textoverlap.test.js`.
  Expected: FAIL at "a TRADE heading with a row a stake step".
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `node test/fleetdesk.test.js`, `node test/textoverlap.test.js`,
  `node test/fleettab.test.js`, `node test/tutorialfleet.test.js`,
  `node test/render.test.js`. Expected: 0 failed in each.
- [ ] **Step 5: Commit** the five files: "Trade order: TRADE and STAND HER DOWN at the fleet
  desk and on a yard's FLEET tab".

---

### Task 10: The changelog, the spec, lint, the groups, and a look

**Files:**
- Modify: `CHANGELOG.md` (directly under `## Unreleased`, line 41)
- Modify: `docs/superpowers/specs/2026-12-28-fleet-trade-order-design.md` (append "Stage 1
  as built (2026-12-28)" after "Left to the builder")

- [ ] **Step 1: CHANGELOG**, headed
  `### Added (2026-12-28, the Trade order: a ship of yours trades her own system on your stake)`,
  player-facing, in the file's voice: what she needs (the Market survey array, a pilot, a
  berth at a market); the stake, that profit is paid sale by sale and the stake comes back
  when she stands down or leaves your fleet by any road; how she chooses; that she trades
  on the trading house's terms and what that means for her income, with the measured
  figures beside a house; berth by the stop and the waiting day, wages yours as before;
  where the order is given and how she is stood down (the desk, the yard, and "stand down"
  by radio, which Task 6's test sends through the radio for an idle ship and one on a
  leg); what she refuses and what refuses her, with the sentence; what you see and
  what letters she writes. Then `### Fixed (2026-12-28, ship-trade shortfalls at a star you
  are not in)`: what was wrong and for whom (a far house hull too). Then
  `### Saves (2026-12-28)`: older careers load unchanged with nobody trading; the save
  version is still 6; one additive field, a ship's `merchant`; a save made here and opened
  by an older build shows her as an ordinary parked ship with her cargo aboard, the order
  and stake carried untouched and resumed when the save returns to a build that knows
  them, unless she was sold there; and that the order by radio is not in this build.
- [ ] **Step 2: The spec.** Append "Stage 1 as built (2026-12-28)": one bullet for each of
  the sixteen decisions above as it was actually built; the three measured values with the
  row and rule that chose each; the `beside`, `four` and `cost` tables' headline figures
  and whether the target was met; the six callers of `Fleet.remove` against the design's
  five. Then a list headed "For the owner to check", each item saying what was built, what
  the other reading is, and what it would take to change:
  1. No desk edge and no insurance (Decisions 1 and 2): both would lower her income.
  2. Where she lands beside the confined rating-2 and rating-3 houses, with the figures.
  3. The least stake and the floor, with their rows.
  4. A worn-down stake ends the order when a run would clear on the whole stake but not
     on what is left, or when she cannot pay a day's berth; a ship with nothing to carry
     otherwise waits, at a day's berth a day, for as long as her stake lasts (Decision 4).
     The other reading ends her below the least stake, which ends a ship staked at the
     least stake after one idle day.
  5. Standing down an idle ship is immediate (Decision 14).
  6. A sale completes after her crew have left mid-leg (Decision 8).
  7. Her row says a span, not a date (Decision 11).
  8. The stake steps (Decision 13).
  9. The yard's short run line, if Task 9 needed it.
  10. Cargo already aboard is sold as pure profit (Decision 7).
  11. Hold over the radio answers a trading ship "Holding at …" and changes nothing.
  12. A trading ship under way is still drawn in the bay she left, as a house hull is, at
      four sites (`main.js:18059` and `18528`, `render.js:24482` and `24521`).
  13. The shortfall residue of Decision 15.
  14. The cost figures are from the cloud until read on the target machine (Step 5), and
      nothing caches a preview beyond the desk's one second.
  15. Her last few runs are in her report and under the yard's HER RUNS, not on a row's
      detail at the desk, where the design also puts them.
  16. The saved six-line ledger holds her sales only for the system you were in when they
      were booked (Decision 16).
  17. `four` measured Talons and Mules together, not every merchant hull.
  18. The comparison with the houses takes her crew's wages off her side.

  No quotation of the owner; her rulings are restated in plain prose with their dates.
- [ ] **Step 3: Lint.** `npm run lint`. Expected:
  `lint-globals: clean — every cross-module name is aliased or qualified`.
- [ ] **Step 4: Commit** the two files: "Trade order stage 1: changelog and the spec as
  built".
- [ ] **Step 5: The groups, one at a time**, in this order, never two at once and with no
  edits in the worktree while one runs: `node tools/run-tests.js economy`, then `ships`,
  `story`, `view`, `core`, `render`, `combat`. Expected: exit 0 for each. `berths`,
  `transfer`, `ground` and `design` are run once after them for a clean bill. A fresh
  worktree needs `gunzip -kf src/ports/*.js.gz` before any play test. A red file is a
  finding: a failing rule test first, then the fix, in a commit of its own. Then
  `node tools/measure-trade.cjs cost`, on the target machine when it is to hand and on
  this one otherwise: the figures, and which machine they are from, go into the as-built
  section's cost line (item 14) in a commit of its own.
- [ ] **Step 6: Look at it.** In the pre-installed Chromium on the built tree, hard
  reloaded: buy a second hull with a survey array, park her, and at the fleet desk give
  her a stake. Screenshots of the TRADE rows (1600x900 and the 760-wide F5 tab of a small
  ship), of her row while she is on a leg and while she waits, of STAND HER DOWN, of the
  yard's FLEET tab with a trading ship and a free one, of the six-line ledger after a
  sale, of a letter, and of the map with her leg in the sky. Look at each. A clipped run
  line, a sell or take-command row beside a trading ship, or a ship that says nothing of
  what she is doing is a failure of this task.
