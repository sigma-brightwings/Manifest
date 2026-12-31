/* fleettrade.js - the fleet's Trade order (2026-12-28).
 *
 * WHAT IT IS. A ship of your own fleet, with a Market survey array fitted
 * and a pilot aboard, given a stake and told to trade: she buys, carries
 * and sells inside her own system for the most profit a day until she is
 * stood down, and what she makes is yours. This module is the rules of
 * that order. Its global is `FleetTrade`.
 *
 * THE REQUEST AND THE RULING (both 2026-12-28). The owner asked for the
 * ships of her fleet that she is not flying to be able to trade on their
 * own, for the best return to be had in the system they are in, as the
 * basis of a fleet Trade order. (That it is her own money and no trading
 * house's commission is the design's reading of why, put to her to
 * correct; an earlier wording of this header stated it as her request.)
 * The design was approved the same
 * day on one condition, which is the ruling this file is built on: she
 * trades on the trading house's own terms. Its hours at a clamp (twelve
 * between two ports of one world, a day and a half across the system),
 * its depth (her lot moves a price 1.7 times as far as yours does at the
 * counter) and its memory of those dents (a half-life of sixteen days),
 * with berth charged at each stop as the house's run costs charge it. So
 * a ship you stake yourself is held by the same brake a house's hull is
 * (tradingfirm.js, TURN_LOCAL; fleet.js, "THE BRAKE IS TIME") and is no
 * faster a way to money than the house was. None of those terms is this
 * file's to tune: they are read from TradingFirm.orderTerms() at each
 * call, and a measurement that lands her off target goes to the owner.
 *
 * WHAT SHE PRICES THROUGH. Only what the house lends: stockAt (the
 * market's closed form plus the saved footprint in G.firms.foot), lotValue
 * (a lot priced slice by slice down the shelf) and, from the task that
 * books her, trade. She never reads the market's live stepped state or
 * your ledger: both depend on where you were standing and neither
 * survives a save, so a ship that read them would trade differently after
 * a reload than she would have without one. test/fleettrade.test.js greps
 * this file for the names.
 *   HISTORY (2026-12-29, the first review). The grep was not enough: the
 * house's closed form itself read the market's unsaved ledger, for the
 * pace of a port's chip-fed factories (economy.js chipPace), so her price
 * for computers, robotics and AI cores did change after a reload (seed
 * mirven, four ships: 3 of 18 careers ended on a different purse). Her
 * terms are now marked `bare` (TradingFirm.orderTerms) and stockAt asks
 * the closed form without that ledger. The house's own hulls still price
 * with it, as they did before this order existed; that is left for the
 * owner, since mending it changes what a house earns. What her prices no
 * longer feel is chips bought or sold at the counter in the last days;
 * chips moved by fleet and house hulls are still in the saved footprint.
 *
 * WHY THE MEASURE IS PROFIT A DAY, and not profit over what the lot cost.
 * The stake is set aside whether she spends it or not, so the return that
 * matters is on the whole stake per day, which is profit per day. Profit
 * over the lot's cost was the first draft of the design, and the check
 * showed what it does: at Mirven it sends a Mule out with 160 t of
 * hydrogen for about 10,000 cr a day when 160 t of robotics would make
 * about 70,000, because hydrogen is cheap and the rest of the stake sits
 * idle. It chose a different run in 30 to 49 % of decisions.
 *
 * WHY THE TONNAGE IS SEARCHED, and the hold not simply filled. A lot is
 * priced as it moves the shelf: each tonne bought costs more than the
 * last and each tonne sold fetches less, and a heavier ship is slower.
 * A full hold walks the price down its own shelf, and past some tonnage
 * the last tonnes lose more than they make. So the lot is tried at each
 * eighth of the most she could take, each timed with that lot aboard,
 * and the tonnage that pays most a day is the one she takes.
 *
 * WHAT IS BUILT SO FAR. Stage 1, task 2: the CHOOSING alone. It is pure:
 * it puts nothing on her record, buys nothing and moves no clock. Task 3
 * (the same day): TAKING THE ORDER, the stake and every way out. Who may
 * take it, each refusal a sentence; the stake leaving your purse with the
 * order; her state on her record as `rec.merchant`; and the one ending
 * (endFor) that every way out of the order goes through, so that what
 * she holds is paid back exactly once however she stops. Task 4 (the
 * same day): THE BOOKING. `step` books the one event of hers that is due,
 * a decision at a clamp or an arrival, at that event's own instant, from
 * inside the house's loop. Task 5 (the same day): THE UNTRUSTED RECORD.
 * Her order is saved whole on her fleet record, and a save is a file
 * anybody can have edited: it is read field by field when a save is
 * loaded (onLoad) and again, with her system in hand, before every
 * booking (check), and an order that cannot be what it says is ended in
 * words with only the cash it could really have held paid back. Task 6
 * (the same day): WHAT SHE SAYS. Her line for the fleet's pages (phaseOf,
 * madeWords, lastRuns), her leg for the sky (routeLeg), and what she
 * writes while she is booked: a line in your trade ledger for a sale in
 * the system you are in, a journal line for each day she sold and one
 * when the order ends, and four letters, for trouble or an ending only.
 * Everything else that would take her refuses in one sentence (BUSY);
 * those tests live where the doors are (fleet.js, wing.js, tradingfirm.js,
 * combat.js, missions.js, radio.js).
 *
 * It reaches TradingFirm, Fleet and Economy through `global` when it is
 * called, so its place in the load order is not something it depends on,
 * and it touches no DOM. No random draw is made anywhere in it; if one is
 * ever needed it is a forked substream keyed to her id (doctrine 2).
 */
(function (global) {
  'use strict';

  var DAY = 86400;

  /* The three limits of the order. Read live at each call and never
   * captured, so a test or the tool may move one.
   *
   * History. All three were guesses, and marked so, from the day this file was
   * written (2026-12-28) until the measuring tool had run (doctrine 6,
   * measure before choosing a threshold): the least stake a guess at
   * 5,000 cr, the floor the house's own. On 2026-12-29 stage 1's task 8
   * read the tables of tools/measure-trade.cjs (20 seeds, seed0 to
   * seed19, 91 days, a rating-3 pilot, the home system's most developed
   * civilian port, on the house's terms as ruled on 2026-12-28) and what
   * follows is what they settled and what they did not.
   *
   *   the floor   FIXED 2026-12-29 at 150 cr and 4 % of what the lot
   *               cost: a run must clear both after its stop's berth.
   *               They are the house's own (TradingFirm.MARGIN_MIN and
   *               MARGIN_FRAC), and the plan's rule lets them stand if
   *               fewer than 5 % of runs lose money at 4 %.
   *               `node tools/measure-trade.cjs floor`, one ship alone
   *               on 20,000 cr, the share moved for each row:
   *                 share  talon cr/day  runs lost   mule cr/day  runs lost
   *                  2 %      2,514      0 of 1,253     2,937     0 of 1,276
   *                  4 %      2,219      0 of 1,201     2,478     0 of 1,218
   *                  6 %      2,289      0 of 1,133     2,433     0 of 1,114
   *                  8 %      2,379      0 of 1,080     2,290     0 of 1,081
   *               No run lost money at any share, half the house's
   *               included, so the row that decides is the 4 % one and
   *               the answer does not turn on the open question below.
   *               What the rule does not read, kept here so it is not
   *               lost: four ships in one system on 50,000 cr each
   *               (`four`) lose on 8.5 to 15 % of their runs, a ship,
   *               where one alone loses on none. Whether a higher floor
   *               would mend that was not measured.
   *
   *   leastStake  FIXED 2026-12-29 at 5,000 cr, by the owner's ruling. It
   *               was left open on that day's first pass, because the
   *               measurement put her above the design's target and the
   *               terms were hers to rule on. She ruled the same day,
   *               with these tables in front of her: the house's terms
   *               stand, and the least stake is 5,000 cr, where a Talon
   *               makes about 1,038 cr a day, not the 2,000 cr the rule
   *               below would allow with 17 cr a day to spare.
   *               The plan's rule is the smallest listed stake at which
   *               a Talon's median income a day is more than her berth
   *               and wages a day together and, in at least 90 % of
   *               seeds, she is idle on fewer than a quarter of days.
   *               `node tools/measure-trade.cjs least` (the least stake
   *               lowered to 1 cr for the table and put back):
   *                 stake   median cr/day   p10   parked berth + wages   seeds idle < 1/4   ended
   *                  1,000        -4         -9          282                3 of 20        17 of 20
   *                  2,000       299        145          282               20 of 20         0 of 20
   *                  5,000     1,038        412          282               20 of 20         0 of 20
   *                 10,000     1,557        485          282               20 of 20         0 of 20
   *                 20,000     2,219        544          282               20 of 20         0 of 20
   *               (282 is what the harbour bills the same hull a day
   *               lying idle, 214, and her one rating-3 pilot, 68. Her
   *               income is already net of the berth she paid at her
   *               stops, 132 cr a day at 2,000.) By that rule the figure
   *               is 2,000 cr. It is not set, because it clears its line
   *               by 17 cr a day on terms that are themselves in
   *               question: `beside` (17 seeds, a Talon on 50,000 cr for
   *               a quarter) has her at 262,028 cr after berth and
   *               255,840 after her crew's wages, where a house kept to
   *               one system makes 6,773 at rating 2, 143,916 at rating
   *               3 and 252,260 at rating 5, each after commission. The
   *               design's target is between the rating-2 and rating-3
   *               houses; she is above the rating-3 one. The plan's
   *               answer to that is to tune nothing and put the table to
   *               the owner, and any term changed in reply moves the
   *               2,000 row first. 5,000 cr meets the rule too, with
   *               room, so it stays until the ruling; then this entry is
   *               fixed from a `least` table run on the terms as ruled.
   *
   * The cost of a decision, judged against the plan's limits (one
   * decision under 5 ms, a desk refresh of five previews under 16 ms).
   * `node tools/measure-trade.cjs cost`, 2026-12-29, on a cloud machine
   * (linux, node 22), NOT the machine the game is played on, where
   * stage 1's task 10 reads it again:
   *     one decision (best), by hull   median 3.17 to 3.34 ms, worst 4.89 to 7.06
   *     one preview, a Talon           median 2.98 ms, worst 17.49
   *     a desk refresh, five previews  median 15.23 ms, worst 35.88
   *     first systemFor of a system    median 10.43 ms, worst 24.12
   * The medians are inside both limits and the worst calls are not.
   * Nothing is cached for it here: a memo of preview would outlive
   * another ship's purchase on the same shelf, and the preview and her
   * first run must agree; the desk's own one-second cache is the only
   * one. A figure over a limit on the target machine goes to the owner,
   * it is not mended in this stage. */
  var TUNE = { leastStake: 5000, floorMin: 150, floorFrac: 0.04 };

  /* The one refusal everything else gives while she trades. A sentence,
   * and the same sentence everywhere, so it can be tested for. */
  var BUSY = 'she is trading on your account - stand her down first';
  /* The most a stake may be. A bound for an untrusted record as much as a
   * limit on the order; mostUseful asks what she would do with all of it. */
  var STAKE_MAX = 10000000;
  /* Strictly better means by more than this, in credits a second: the
   * house's own tie rule (tradingfirm.js bestCarry). A tie therefore
   * stays with what was tried first, which is the smaller lot and the
   * earlier good and port, so the answer does not hang on float noise. */
  var EPS = 1e-9;
  var EIGHTHS = 8;
  /* How many of her last runs the desk is shown. */
  var LOG_KEPT = 5;

  function TFm() { return global.TradingFirm; }
  function FleetM() { return global.Fleet; }
  function Eco() { return global.Economy; }

  /* Her as she would be somewhere else or with something else aboard: a
   * shallow copy with `port` and `cargo` replaced, as the house makes one
   * to ask about a port she is not at (tradingfirm.js bestReposition).
   * The record itself is never written to. The lot goes on top of what
   * she already carries, since that mass crosses with it. */
  function ghostOf(rec, portId, cid, qty) {
    var g = {}, k, cargo = {};
    for (k in rec) g[k] = rec[k];
    for (k in (rec.cargo || {})) cargo[k] = rec.cargo[k];
    if (cid && qty > 0) cargo[cid] = (cargo[cid] || 0) + qty;
    g.port = portId;
    g.cargo = cargo;
    return g;
  }

  /* A leg that takes no time, or a time that is not a number, would leave
   * her clock where it was: the booking loop would then book the same
   * event again until its guard stopped it, silently. Such a leg is never
   * a run, and whoever asked is told (`stuck`). */
  function timed(s) { return typeof s === 'number' && isFinite(s) && s > 0; }

  /* What the stop costs in berth: the berth term of the house's runCosts,
   * a day at least and the turn if it is longer. */
  function berthFor(rec, turn) {
    var T = TFm();
    return T.berthPerDay(rec) * Math.max(T.TUNE.berthMinDays, turn / DAY);
  }

  /* Every run out of port A at instant t that she could pay for with
   * `cash` and that clears the floor, best first: one for each good and
   * port, at the tonnage that pays most a day.
   *
   * The desk in front of her is read as it is now; the far shelf as the
   * closed form says it will be when she gets there, with the footprint
   * seen in full (her array reads every board in the system; what she
   * cannot know is the future, so she uses the forecast). `burnt` is her
   * own list of runs that lost money, port|good to the time it is
   * forgotten. The returned array carries `stuck = true` when a leg had
   * no time; the property is absent otherwise. */
  function runsFrom(G, rec, sys, starId, A, t, cash, burnt) {
    var T = TFm(), F = FleetM(), E = Eco(), out = [];
    if (!T || !F || !E || !sys || !A || !A.market) return out;
    var P = T.orderTerms();
    burnt = burnt || {};
    var cap = F.capacityOf(rec), free = cap.cargoCap - cap.holdUsed;
    var perBerth = T.berthPerDay(rec);
    var ports = sys.ports.filter(function (B) { return B !== A && B.market && !B.dark; });
    /* The crossing's length does not depend on what is aboard, only its
     * time does: one planned leg a port, as she lies, gives the distance
     * and whether the hop is local, and each lot is then timed over that
     * distance at its own mass (Fleet.legTimes, the arithmetic planLeg
     * itself uses). The run that is kept gets planLeg's own object. */
    var base = ports.map(function (B) { return F.planLeg(ghostOf(rec, A.id), sys, B.id); });
    for (var bi = 0; bi < base.length; bi++) {
      if (!base[bi] || !timed(base[bi].cruise)) { out.stuck = true; base[bi] = null; }
    }
    if (!(cash > 0) || !(free >= 1)) return out;
    var goods = A.market.order.filter(function (cid) {
      var row = A.market.rows[cid];
      return row && (row.exporter || cid === E.FUEL_ID) && T.legalGood(cid);
    });
    for (var gi = 0; gi < goods.length; gi++) {
      var cid = goods[gi];
      var stA = T.stockAt(G, starId, A, cid, t, 1, P);
      if (!(stA >= 2)) continue;
      /* The top of the book: one tonne unsliced. */
      var ask = T.lotValue(A, cid, stA, 1, +1, false, P.mul, t);
      if (!(ask > 0)) continue;
      for (var pi = 0; pi < ports.length; pi++) {
        var B = ports[pi], leg0 = base[pi];
        if (!leg0 || !B.market.rows[cid]) continue;
        if (burnt[B.id + '|' + cid] > t) continue;
        var turn = T.turnFor({ kind: 'local', leg: leg0 }, P.pace), berth = perBerth * Math.max(T.TUNE.berthMinDays, turn / DAY);
        /* THE STOP'S BERTH IS SET ASIDE FIRST: what she may spend on the
         * lot is her cash less the berth this stop will take when she
         * casts off (castOff, in whole credits). HISTORY: until the first
         * review (2026-12-29) the lot could take all her cash. The berth
         * was counted in `net` all the same and then taken as "whatever
         * is left", which on a run that used the whole stake was nothing:
         * about a tenth of the berth on small stakes was charged to
         * nobody, and the run read better on her log than it was. */
        var spend = cash - Math.round(berth);
        /* The most she could take: her free hold, the shelf less a tonne,
         * and what that buys at the top ask. */
        var qmax = Math.floor(Math.min(free, stA - 1, spend / ask));
        if (!(qmax >= 1)) continue;
        var best = null, last = 0;
        for (var k = 1; k <= EIGHTHS; k++) {
          var qty = Math.floor(qmax * k / EIGHTHS);
          if (qty < 1 || qty === last) continue;
          last = qty;
          var travel = F.legTimes(ghostOf(rec, A.id, cid, qty), leg0.distance).cruise;
          if (!timed(travel)) { out.stuck = true; continue; }
          var buyV = T.lotValue(A, cid, stA, qty, +1, true, P.mul, t);
          if (buyV === null) continue;
          var cost = Math.round(buyV);
          /* A lot that costs nothing or less is never a run (a shelf
           * that pays her to take it is a fault, not a trade), and she
           * spends only what she holds once the berth is set aside. */
          if (!(cost > 0) || cost > spend) continue;
          var stB = T.stockAt(G, starId, B, cid, t + turn + travel, 1, P);
          if (stB === null) continue;
          var sellV = T.lotValue(B, cid, stB, qty, -1, true, P.mul, t + turn + travel);
          if (sellV === null) continue;
          var proceeds = Math.round(sellV), profit = proceeds - cost, net = profit - berth;
          if (net < Math.max(TUNE.floorMin, TUNE.floorFrac * cost)) continue;
          var rate = net / (turn + travel);
          if (!best || rate > best.rate + EPS) {
            best = { rate: rate, qty: qty, cost: cost, proceeds: proceeds, profit: profit, net: net };
          }
        }
        if (!best) continue;
        var leg = F.planLeg(ghostOf(rec, A.id, cid, best.qty), sys, B.id);
        if (!leg || !timed(leg.cruise)) { out.stuck = true; continue; }
        out.push({ cid: cid, qty: best.qty, to: B.id, toName: B.name, cost: best.cost, proceeds: best.proceeds,
                   profit: best.profit, turn: turn, travel: leg.cruise,
                   perDay: best.net / ((turn + leg.cruise) / DAY), leg: leg });
      }
    }
    /* Best first, and among equals the one found first (the earlier good
     * of market.order, then the earlier port of sys.ports). The index is
     * carried so the order does not rest on the engine's sort. */
    var stuck = out.stuck;
    out = out.map(function (r, i) { return { r: r, i: i }; })
      .sort(function (a, b) { return b.r.perDay - a.r.perDay || a.i - b.i; })
      .map(function (x) { return x.r; });
    if (stuck) out.stuck = true;
    return out;
  }

  /* What she does next from port A: carry the best run; or, with none,
   * run empty to the port whose own best run makes the hop worth it; or
   * nothing (null: she waits a day and looks again).
   *
   * `stuck` is answered before anything else that was found. A planner
   * that gave one leg no time is not trusted with the others, so the
   * order ends in words rather than fly a leg beside a broken one. */
  function best(G, rec, sys, starId, A, t, cash, burnt) {
    var T = TFm(), F = FleetM();
    if (!T || !F || !sys || !A) return null;
    var runs = runsFrom(G, rec, sys, starId, A, t, cash, burnt);
    if (runs.stuck) return { kind: 'stuck' };
    if (runs.length) return { kind: 'carry', run: runs[0] };
    if (!(cash > 0)) return null;
    /* Nothing worth carrying from here. Is there a port in this system
     * whose best run, asked as she would be there when she got there and
     * as light as she is now, pays for the empty hop as well? Both stops
     * are charged their berth and the days are the hop's and the run's
     * together: the same measure, over the pair. */
    var P = T.orderTerms(), found = null, stuck = false;
    var ports = sys.ports.filter(function (C) { return C !== A && C.market && !C.dark; });
    for (var i = 0; i < ports.length; i++) {
      var C = ports[i];
      var leg = F.planLeg(ghostOf(rec, A.id), sys, C.id);
      if (!leg || !timed(leg.cruise)) { stuck = true; continue; }
      var turn = T.turnFor({ kind: 'local', leg: leg }, P.pace), travel = leg.cruise;
      /* The hop's own berth is gone from her cash by the time she asks
       * at the far port (castOff takes it here), so the run she is
       * promised is asked on what is left. */
      var left = cash - Math.round(berthFor(rec, turn));
      if (!(left > 0)) continue;
      var then = runsFrom(G, rec, sys, starId, C, t + turn + travel, left, burnt);
      if (then.stuck) stuck = true;
      if (!then.length) continue;
      var run = then[0];
      var net = run.profit - berthFor(rec, turn) - berthFor(rec, run.turn);
      var secs = turn + travel + run.turn + run.travel;
      var rate = net / secs;
      if (rate > 0 && (!found || rate > found.rate + EPS)) {
        found = { rate: rate, plan: { kind: 'empty', to: C.id, toName: C.name, leg: leg, turn: turn, travel: travel,
                                      then: run, perDay: net / (secs / DAY) } };
      }
    }
    if (stuck) return { kind: 'stuck' };
    return found ? found.plan : null;
  }

  /* ---- the words of a plan -------------------------------------------------- */
  function thousands(n) { return Math.round(n).toLocaleString('en-US'); }
  /* "64 t of alloys to Carrow Ring: 1,840 cr in 14 h  ·  9 % of the stake
   * a day". The credits are what the run leaves after its berth, and the
   * percentage is that per day against the whole stake, which is how the
   * desk states the measure she chooses by. Whole, or one decimal when it
   * is under one, where a whole number would read as nothing. */
  function carryText(rec, run, stake, hop) {
    var T = TFm();
    var net = run.profit - berthFor(rec, run.turn), secs = run.turn + run.travel, perDay = run.perDay;
    /* After an empty hop the line states the PAIR, hop and run together
     * with both berths, because that is what she chose the hop by
     * (best, plan.perDay). HISTORY: until the first review (2026-12-29)
     * it gave the second leg's own figures after "she runs empty ...
     * first", about twice the return the choice was made on. */
    if (hop) { net -= berthFor(rec, hop.turn); secs += hop.turn + hop.travel; perDay = hop.perDay; }
    var pct = stake > 0 ? perDay / stake * 100 : 0;
    return run.qty + ' t of ' + T.goodName(run.cid) + ' to ' + run.toName + ': ' + thousands(net) + ' cr in ' +
           T.fmtSpan(secs) + '  \u00b7  ' + (pct < 1 ? pct.toFixed(1) : String(Math.round(pct))) +
           ' % of the stake a day';
  }

  /* Where she lies, for a question asked of her record alone: her star's
   * system (the house's own lookup, which is the one you are in or
   * Fleet.systemFor's) and her port in it. Null when she is at no market. */
  function lies(G, rec) {
    var T = TFm(), F = FleetM();
    if (!T || !F || !rec) return null;
    if (F.offBerth && F.offBerth(rec)) return null;
    var starId = rec.star != null ? rec.star : (G.here ? G.here.id : null);
    var sys = T._systemOf(G, starId);
    var A = sys && sys.byId ? sys.byId[rec.port] : null;
    if (!A || !A.market) return null;
    return { sys: sys, starId: starId, port: A };
  }
  function burntOf(rec) { return (rec.merchant && rec.merchant.burnt) || {}; }

  /* What she would do first on this stake, before any credit moves: the
   * same question the booking will ask, so the desk can show the run and
   * its return, or say in words why there is none. */
  function preview(G, rec, stake, t) {
    var at = lies(G, rec);
    if (!at) return { ok: false, why: 'she is not berthed at a port with a market' };
    var plan = best(G, rec, at.sys, at.starId, at.port, t, stake, burntOf(rec));
    if (!plan) {
      return { ok: false, why: 'nothing in this system pays from ' + (rec.portName || at.port.name) + ' on that stake' };
    }
    if (plan.kind === 'stuck') return { ok: false, why: 'her clock stopped' };
    var text = plan.kind === 'carry' ? carryText(rec, plan.run, stake)
      : 'she runs empty to ' + plan.toName + ' first, then ' + carryText(rec, plan.then, stake, plan);
    return { ok: true, plan: plan, text: text };
  }

  /* The most money she could put to work from where she lies: what her
   * best run would cost with a stake too large to bind. The desk uses it
   * to leave out stakes she has no use for. 0 when there is no run. */
  function mostUseful(G, rec, t) {
    var at = lies(G, rec);
    if (!at) return 0;
    var runs = runsFrom(G, rec, at.sys, at.starId, at.port, t, STAKE_MAX, burntOf(rec));
    return runs.length ? runs[0].cost : 0;
  }

  /* THE STAKES THE DESK AND THE YARD OFFER (decision 13 of the stage 1
   * plan, 2026-12-28; built 2026-12-29). The least stake, then each of
   * five round sums above it. Of those five, the ones above your purse
   * are left out, since a row that can only refuse is noise beside one
   * that cannot; and so are the ones above the most she could put to work
   * from where she lies, rounded up to the next of the five, since the
   * rest of a larger stake would sit in her safe earning nothing. When
   * more than five steps are left, the least stake and the four largest
   * are kept. The least stake is always first, whatever your purse, so the
   * list is never empty and its one row can say what you are short of.
   *
   * "The most she could use" is mostUseful's answer. Where that is nothing
   * because her best start is an empty hop to another port (mostUseful
   * asks only about runs from her own clamp), the run after the hop is
   * what she would spend on, and its cost is used; where there is no hop
   * either, nothing pays from here on any stake and only the least stake
   * is offered, whose row then says so.
   *
   * mostUseful is asked through the exported object, so a test can hold
   * it still. */
  var STEPS = [10000, 20000, 50000, 100000, 200000];
  function stakeSteps(G, rec, t) {
    var least = TUNE.leastStake;
    var purse = G && G.ship && fin(G.ship.credits) ? G.ship.credits : 0;
    var most = FleetTrade.mostUseful(G, rec, t);
    if (!(most > 0)) {
      var pv = preview(G, rec, STAKE_MAX, t);
      most = pv.ok && pv.plan.kind === 'empty' && pv.plan.then && pv.plan.then.cost > 0 ? pv.plan.then.cost : 0;
    }
    var cap = 0;
    if (most > 0) {
      cap = STEPS[STEPS.length - 1];
      for (var i = 0; i < STEPS.length; i++) if (STEPS[i] >= most) { cap = STEPS[i]; break; }
    }
    var more = STEPS.filter(function (s) { return s > least && s <= purse && s <= cap; });
    if (more.length > 4) more = more.slice(more.length - 4);
    return [least].concat(more);
  }

  /* ---- what the house's booking loop asks -------------------------------------
   * TradingFirm.book is the one loop for house hulls and Trade ships (see
   * its comment), and from the moment this file is loaded it asks here
   * whether anyone trades and when each is due. Both are answered from
   * the first task that loads the file into the game, although nothing
   * sets `rec.merchant` until the order can be taken: with the file
   * loaded and these missing, the loop threw on every frame of every
   * career (found 2026-12-28 by test/fleetdesk.test.js, the same day the
   * file was added). `step`, which books her, comes with the booking
 * (task 4, below the ending it calls). */
  function any(G) {
    var l = G && Array.isArray(G.fleet) ? G.fleet : [];
    for (var i = 0; i < l.length; i++) if (l[i] && l[i].merchant) return true;
    return false;
  }
  function nextAt(rec) { return rec && rec.merchant ? rec.merchant.next : undefined; }

  /* ---- taking the order (task 3) ----------------------------------------------
   * May she take the order on this stake, and if not, why not, in words: a
   * greyed row that will not say what is wrong reads as a bug (fleet.js
   * canOrder says the same of its own). The refusals come in a fixed
   * order, what she is before what she lacks before the money, so the
   * same ship always gives the same first reason; where the fleet already
   * has the sentence (canOrder, planWork) it is that sentence, so a ship
   * says one thing about herself at every desk.
   *
   * `stake: true` marks the three refusals another stake or a fuller
   * purse would change. The desk reads it to tell "not this sum" from
   * "not this ship".
   *
   * Nothing here asks whether you are at her star: the order is about her
   * system, not yours (the radio gives it from afar in stage 2). */
  function canTrade(G, rec, stake) {
    var T = TFm(), F = FleetM();
    if (!rec || !G || !T || !F) return { ok: false, why: 'no such ship' };
    if (rec.partner) return { ok: false, why: rec.partner.name + '\'s ship: she is not yours to command' };
    if (rec.merchant) return { ok: false, why: 'she is trading already' };
    if (rec.trade) return { ok: false, why: F.tradeWhy(G, rec) };
    if (rec.work) return { ok: false, why: 'she is working ' + rec.work.siteName + ' - recall her first' };
    if (rec.follow) return { ok: false, why: 'she is following you - tell her to hold first' };
    if (rec.order) {
      /* Holding station where you called her is an order that has ended
       * its flying: she is not under way, but she is at no clamp. */
      if (!F.onStation(rec)) return { ok: false, why: 'she is already under way' };
      return { ok: false, why: 'she is on station ' + ((rec.order.meet && rec.order.meet.name) || 'where you called her') +
                               ' - order her to a port first' };
    }
    if (rec.orbit) {
      return { ok: false, why: 'she is ' + (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name +
                               ' - order her to a port first' };
    }
    if (!F.pilotOf(rec)) return { ok: false, why: 'nobody aboard can helm her' };
    if (rec.arrears > 0) return { ok: false, why: 'the harbour will not release her \u2014 ' + rec.arrears + ' cr owed' };
    if (!F.fitted(rec, 'analyser')) return { ok: false, why: 'she has no market survey array fitted' };
    var cap = F.capacityOf(rec);
    if (!(cap.cargoCap >= 1)) return { ok: false, why: 'she has no hold to trade with' };
    /* She buys only into free hold, and what is already aboard is sold
     * only where a run of her own takes her (decision 7), so with no free
     * tonne she has no run and never will have. Until the first review
     * (2026-12-29) such a ship took the order and waited her stake away
     * in berth: a Talon with 64 t of water aboard, 20,000 cr gone in 93
     * days and no run made. Refused here instead, in words. */
    if (!(cap.cargoCap - cap.holdUsed >= 1)) return { ok: false, why: 'her hold is full - unload her first' };
    var starId = rec.star != null ? rec.star : (G.here ? G.here.id : null);
    var sys = T._systemOf(G, starId);
    var A = sys && sys.byId ? sys.byId[rec.port] : null;
    if (!A) return { ok: false, why: 'her clamp is not in this system' };
    if (!A.market || A.dark) return { ok: false, why: 'her port has no market to trade at' };
    var lit = (sys.ports || []).filter(function (q) { return q && q.market && !q.dark; });
    if (lit.length < 2) return { ok: false, why: 'there is only one market in this system' };
    /* What is already aboard. Contraband, waste and military fuel are not
     * hers to sell (the house's own rule, legalGood), and she would carry
     * them from desk to desk for ever; freight on a contract is somebody
     * else's, and her hold would be sold out from under it. */
    for (var cid in (rec.cargo || {})) {
      if (rec.cargo[cid] > 0 && !T.legalGood(cid)) {
        return { ok: false, why: 'she has ' + rec.cargo[cid] + ' t of ' + T.goodName(cid) +
                                 ' aboard that she may not trade - unload her first' };
      }
    }
    /* Asked of the contracts module only when it is loaded: a harness
     * without it has no contracts for her to be carrying. */
    var M = global.Missions, held = M && M.carriedBy ? M.carriedBy(G, rec.id) : [];
    for (var i = 0; i < held.length; i++) {
      var m = held[i];
      if (m.souls > 0) return { ok: false, why: 'she is carrying ' + m.souls + ' passengers on contract - land them first' };
      if (m.cid) {
        return { ok: false, why: 'she is carrying ' + m.tonnes + ' t of ' + T.goodName(m.cid) +
                                 ' on contract - deliver it first' };
      }
    }
    if (!Number.isSafeInteger(stake)) return { ok: false, why: 'a stake is a whole number of credits', stake: true };
    if (stake < TUNE.leastStake) return { ok: false, why: 'the least stake is ' + thousands(TUNE.leastStake) + ' cr', stake: true };
    if (stake > STAKE_MAX) return { ok: false, why: 'the most a ship can be staked is ' + thousands(STAKE_MAX) + ' cr', stake: true };
    var purse = G.ship && typeof G.ship.credits === 'number' && isFinite(G.ship.credits) ? G.ship.credits : 0;
    if (purse < stake) {
      return { ok: false, why: 'you have ' + thousands(Math.floor(purse)) + ' cr, and the stake is ' + thousands(stake) + ' cr', stake: true };
    }
    return { ok: true };
  }

  /* She takes the order: the stake leaves your purse and her state goes on
   * her record. Nothing is decided here. She is due at once (`next = t`),
   * and her first decision is booked by the one loop (TradingFirm.book)
   * at that instant like every decision after it, so the first run is
   * chosen by the same code, at the same kind of moment, as the rest.
   *
   * THE SAVED STATE, `rec.merchant` (never `rec.trade`, the house's):
   *   v       1, the shape's version.
   *   stake   what you gave her; cash, what she holds of it now; paid,
   *           what has come back to you; basis, the cargo aboard at cost.
   *           All whole credits.
   *   since   when the order was given; next, when she is next due.
   *   phase   'idle' at a clamp, or 'leg' with `leg` the crossing.
   *   stop    you have stood her down and she is finishing a leg.
   *   runs, waits   loads sold, days waited.
   *   burnt   port|good to the time a losing run is forgotten.
   *   log     her last runs, for the desk.
   *   day     null, or the day she last sold on that the journal has not
   *           had yet: { d, n, cr, t }.
   *   told    the letters already written that must not repeat. */
  function give(G, rec, stake, t) {
    var can = canTrade(G, rec, stake);
    if (!can.ok) return can;
    G.ship.credits -= stake;
    rec.merchant = { v: 1, stake: stake, cash: stake, paid: 0, basis: 0, since: t, next: t, phase: 'idle', leg: null,
                     stop: false, runs: 0, waits: 0, burnt: {}, log: [], day: null, told: {} };
    return { ok: true, at: t };
  }

  /* THE ONE LINE THAT PAYS YOU. Every credit this module puts in your
   * purse goes through here, so there is one place to look and one rule:
   * only a real sum, zero or more, into a purse that is itself a number.
   * A record that has been edited by hand may hold anything in `cash`;
   * what is not a sum is not paid, and nothing is changed. */
  function pay(G, amt) {
    if (typeof amt !== 'number' || !isFinite(amt) || amt < 0) return false;
    if (!G || !G.ship || typeof G.ship.credits !== 'number' || !isFinite(G.ship.credits)) return false;
    G.ship.credits += amt;
    return true;
  }

  /* ---- what she says (task 6) -------------------------------------------------
   * Her words for the fleet's pages, all off her record: nothing here is
   * read from the sky or the market, so her row reads the same from any
   * star and after a load. */
  function signed(n) { return (n >= 0 ? '+' : '-') + thousands(Math.abs(n)); }
  function nameOf(rec) { return (typeof rec.name === 'string' && rec.name) || 'A ship'; }
  /* THE ONE WAY A TIME OF THE ORDER IS SAID (exported as `span` since
   * 2026-12-29): the house's fmtSpan, minutes, then hours, then days past
   * two of them. HISTORY: her row always used it, but the desk said her
   * arrival through the fleet's fmtEta, which never leaves hours, and the
   * yard's click through the message log's age, which drops the fraction,
   * so a look at the running game found one arrival read "alongside in
   * 4.5 d" on her row, "Alongside in 108 h" in her answer and on the
   * desk's NO ORDERS line, and "in 1d" from the yard under a row that
   * said "41 h". Every page that states a time of this order asks here
   * (fleetdesk.js portOrders, screens.js drawYardFleet, radio.js), so one
   * instant reads one way wherever it is said. */
  function span(s) { return TFm().fmtSpan(fin(s) && s > 0 ? s : 0); }

  /* "trading → Carrow Ring, 64 t of alloys, alongside in 9 h" on a leg,
   * with ", then standing down" once you have told her to; at a clamp
   * "trading at Carrow Ring, next run in 3 h". */
  function phaseOf(rec, t) {
    var m = rec && rec.merchant, T = TFm();
    if (!m || !T) return '';
    if (m.phase === 'leg' && m.leg) {
      var L = m.leg;
      return 'trading \u2192 ' + L.toName + ', ' + (L.cid ? L.qty + ' t of ' + T.goodName(L.cid) : 'running empty') +
             ', alongside in ' + span(L.arrive - t) + (m.stop ? ', then standing down' : '');
    }
    return 'trading at ' + (rec.portName || 'her port') + ', next run in ' + span(m.next - t);
  }

  /* "made 12,400 cr in 6 runs in 9.0 d  ·  stake 20,000 cr". The sum is
   * madeOf's; a loss reads "lost". The time is a span since the order was
   * given and not a date: the game has no calendar of months to name one
   * in (decision 11 of the stage 1 plan, 2026-12-28).
   *
   * UNTIL HER FIRST RUN IS FINISHED she says "no run finished yet  ·
   * stake 20,000 cr" (2026-12-29). HISTORY: the first stop's berth is
   * charged when she casts off (castOff), so a minute after the order was
   * given her row and the yard's HER RUNS read "lost 214 cr in 0 runs in
   * 1 min", which a look at the running game took for a fault in the
   * order, and fairly: a loss before any run is not what happened, a
   * berth was paid on the way to one. Only the sentence changed. madeOf
   * is the same sum, the berth is charged as before, and from her first
   * sale the sentence above stands.
   *
   * `ended` is the same question asked for the papers written when the
   * order ends (endFor: the journal line and the letter). There is no
   * "yet" then, and what the berth came to is the whole of the account,
   * so it is said as what it is: "no run finished, 642 cr of berth paid
   * in 2.0 d". A record with no run and a sum above nothing is not one
   * this module makes; it gets the plain sentence. */
  function madeWords(rec, t, ended) {
    var m = rec && rec.merchant;
    if (!m || !TFm()) return '';
    var made = madeOf(rec), runs = m.runs || 0, stake = '  \u00b7  stake ' + thousands(m.stake) + ' cr';
    if (runs === 0 && made <= 0) {
      if (!ended) return 'no run finished yet' + stake;
      return 'no run finished' + (made < 0 ? ', ' + thousands(-made) + ' cr of berth paid in ' + span(t - m.since) : '') + stake;
    }
    return (made < 0 ? 'lost ' : 'made ') + thousands(Math.abs(made)) + ' cr in ' + runs + (runs === 1 ? ' run' : ' runs') +
           ' in ' + span(t - m.since) + stake;
  }

  /* Her last runs, newest first: a copy, so a page cannot write to her. */
  function lastRuns(rec) {
    var m = rec && rec.merchant;
    return m && Array.isArray(m.log) ? m.log.slice() : [];
  }

  /* Her leg for the sky, once she has cast off. Before `t0` she is still
   * at the clamp, turning round, and the bay has her; the house's hulls
   * answer the same way (tradingfirm.js routeLeg). */
  function routeLeg(rec, t) {
    var m = rec && rec.merchant, L = m && m.phase === 'leg' ? m.leg : null;
    return L && fin(L.t0) && t >= L.t0 ? L : null;
  }

  /* Journal lines are stamped with the event's own time and with her star,
   * not with where you are when the booking happens to run. */
  function journal(G, rec, text, t) {
    var J = global.Journal;
    if (!J || !J.add) return;
    var o = {};
    if (fin(t)) o.t = t;
    if (typeof rec.starName === 'string' && rec.starName) o.at = rec.starName;
    J.add(G, 'trade', text, o);
  }
  /* A letter, when the radio is loaded: it decides the wording (radio.js
   * noteFleet), this only reports. Posted wherever she is: these are
   * trouble or an ending, which a ship writes down even when you are in
   * her system. */
  function letter(G, rec, what, info, t) {
    var R = global.Radio;
    if (R && R.noteFleet) R.noteFleet(G, rec, what, info, t);
  }

  /* One line in your six-line trade ledger for a sale, and only for a
   * sale in the system you are in: it is the record of what you could
   * have seen from where you stood. It is saved, so it differs with where
   * you were; that is why it is never an input. Nothing in this file
   * reads it (test/fleettrade.test.js greps for a read), so the same sale
   * booked from another star writes no line and changes nothing else
   * (decision 16). */
  function ledgerSale(G, rec, starId, portName, cid, qty, net, t) {
    if (!Array.isArray(G.ledgerLog)) return;
    if (!G.here || G.here.id !== starId) return;
    G.ledgerLog.unshift({ text: nameOf(rec) + ' sold ' + qty + ' t of ' + TFm().goodName(cid) + ' at ' + portName + ', ' +
                                signed(net) + ' cr', t: t });
    if (G.ledgerLog.length > 6) G.ledgerLog.length = 6;
  }

  /* The journal's line for the day she last sold on, written when that
   * day is over (her first sale on a later day) or the order ends, and
   * stamped with the time of that day's last sale (decision 10). One line
   * a day and not one a sale: four ships writing every sale would push
   * everything else out of the log in a few weeks.
   *
   * HISTORY: until task 6 this was a stub that only cleared `day`; the
   * ending called it from task 3 on, so giving it words changed nothing
   * about when it runs. */
  function flushDay(G, rec) {
    var m = rec && rec.merchant;
    if (!m) return;
    var d = m.day;
    m.day = null;
    if (!plain(d) || !(d.n > 0) || !fin(d.cr)) return;
    journal(G, rec, nameOf(rec) + ' sold ' + d.n + (d.n === 1 ? ' load' : ' loads') + ' for ' + signed(d.cr) + ' cr', d.t);
  }
  /* A sale goes on her day's count; a sale on a later day closes the
   * earlier day first. */
  function daySale(G, rec, t, net) {
    var m = rec.merchant, d = Math.floor(t / DAY);
    if (m.day && m.day.d !== d) flushDay(G, rec);
    if (!m.day) m.day = { d: d, n: 0, cr: 0, t: t };
    m.day.n += 1; m.day.cr += net; m.day.t = t;
  }

  /* HER WEEKLY BERTH CLOCK AT AN ENDING. While she trades the weekly bill
   * passes her over (fleet.js settle: she pays by the stop, out of the
   * stake), so the time she traded must not be billed when the order
   * ends. But the bill is in arrears, in whole weeks, and whatever was on
   * her clock when the order was GIVEN is still owed: the clock comes
   * back holding exactly that, as if the order had taken no time.
   *
   * HISTORY: until the first review (2026-12-29) every ending set the
   * clock to the instant of the ending. Giving the order and standing
   * her down at once then wiped the clock for nothing (the stake comes
   * straight back), and a Mule parked ten weeks, with that done before
   * each docking, paid none of her 13,500 cr of berth. A clock already
   * past the ending (paid ahead) is left alone. `since` comes off a
   * record nobody can vouch for: later than now it is read as now, so an
   * edited one can owe at most what a ship that never traded would. */
  function berthResume(rec, since, t) {
    var old = rec.berthTo;
    if (!fin(t)) return old;
    if (!fin(old) || !fin(since)) return t;
    since = Math.min(since, t);
    if (old >= since) return Math.max(old, t);
    return t - (since - old);
  }

  /* THE ENDING, from any state and for any reason. What she holds is paid
   * to you, her berth clock resumes (berthResume, above: the weekly berth
   * she was spared while she traded is not billed, and what she owed
   * before the order still is), and the order is taken off her record. She stays where she
   * is with what is aboard, and her wages were never interrupted. Taking
   * `merchant` off is what makes a second call pay nothing: every way out
   * comes here, and whichever comes first is the only one that pays.
   *
   * `why` is a lower-case clause ("stood down", "her port has no market
   * to trade at"). Until task 6 nothing read it; every caller stated it
   * from the start so that task had no caller to go back to. It is now
   * the reason her journal line and her letter give. "stood down" is left
   * unsaid in both: it is what the line already says.
   *
   * WHAT IS WRITTEN, in this order and at this instant: the journal line
   * for her last selling day, the journal line that she stands down with
   * what she made, and one letter. With nobody aboard to fly her the
   * letter is the deck's and says what is still in her hold (the sale
   * that came before it was completed; decision 8); otherwise it is her
   * pilot's. The letter is written however the order ended, also when
   * you ended it yourself a moment ago: it is the one paper that states
   * what came back. */
  function endFor(G, rec, t, why) {
    var m = rec && rec.merchant;
    if (!m) return { ok: false, paid: 0 };
    var back = 0;
    if (pay(G, m.cash)) { back = m.cash; m.paid = (typeof m.paid === 'number' && isFinite(m.paid) ? m.paid : 0) + back; }
    m.cash = 0;
    flushDay(G, rec);
    var port = rec.portName || 'her port', made = madeWords(rec, t, true), said = why && why !== 'stood down' ? why : null;
    journal(G, rec, nameOf(rec) + ' stands down at ' + port + ': ' + made + (said ? ' (' + said + ')' : ''), t);
    if (why === 'nobody aboard can helm her') {
      var tons = 0;
      for (var ck in (rec.cargo || {})) if (rec.cargo[ck] > 0) tons += rec.cargo[ck];
      letter(G, rec, 'tradeNoHelm', { returned: thousands(back),
                                      aboard: tons > 0 ? Math.round(tons) + ' t of cargo is still aboard.' : 'Her hold is empty.' }, t);
    } else {
      letter(G, rec, 'tradeEnded', { why: said, made: made, returned: thousands(back) }, t);
    }
    rec.berthTo = berthResume(rec, m.since, t);
    var F = FleetM();
    if (F && F.forgetRoute) F.forgetRoute(rec.id);
    rec.merchant = null;
    return { ok: true, paid: back };
  }

  /* You stand her down. At a clamp the order ends now. On a leg she
   * finishes it: the lot aboard was bought with your money and is worth
   * most where she was taking it, so she sells it there and the order
   * ends at the decision that follows. Asked twice on a leg, the answer
   * is the same arrival. */
  function standDown(G, rec, t) {
    var m = rec && rec.merchant;
    if (!m) return { ok: false, why: 'she is not trading' };
    if (m.phase === 'leg' && m.leg && typeof m.leg.arrive === 'number' && isFinite(m.leg.arrive)) {
      m.stop = true;
      return { ok: true, at: m.leg.arrive };
    }
    endFor(G, rec, t, 'stood down');
    return { ok: true, at: t };
  }

  /* What she has made you so far, as one sum: what has been paid to you,
   * what she holds, and the cargo aboard at what it cost, less the stake. */
  function madeOf(rec) {
    var m = rec && rec.merchant;
    if (!m) return 0;
    return (m.paid || 0) + (m.cash || 0) + (m.basis || 0) - (m.stake || 0);
  }

  /* ---- the booking (task 4) --------------------------------------------------
   * TradingFirm.book takes her events from one queue with the house's
   * hulls and hands each to `step` at its own instant, so everything here
   * is written against `t`, the event's time, and never against the
   * caller's clock: a month booked in one call and in thirty is then the
   * same month, wherever you were standing while it passed. */

  /* ---- the record nobody can vouch for (task 5) -------------------------------
   * `rec.merchant` is saved whole with her fleet record (save.js), and a
   * save is a file anybody can have edited or half written (doctrine 7).
   * So nothing below trusts it: it is read field by field, twice.
   *
   *   shapeWhy   numbers and shapes only. It needs no system, so it can be
   *              asked on the load, where a far system is not built.
   *   check      shapeWhy, then her ports and her good against her own
   *              system. Asked by `step` before every booking, when that
   *              system is in hand anyway.
   *
   * Each answers null when nothing is wrong, or a lower-case clause naming
   * the first thing that is: the reason the order ends.
   *
   * THE HISTORY. Until this task `check` was a stub that answered null
   * (task 4 called it from `step` before either branch, so that this task
   * had no caller to go back to), and the booking believed whatever the
   * record said. What that would have let through, each now a test in
   * test/fleettrade.test.js: a stake of "1e9" paid back as a sum, cash
   * above the stake paid to your purse, a clock of null that never comes
   * due, a leg to a port that is not there. */

  var PAID_MAX = 1e12;
  var own = Object.prototype.hasOwnProperty;
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function count(x) { return Number.isSafeInteger(x) && x >= 0; }
  function plain(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  /* The two tests the money rests on, apart from the rest: on a load,
   * cash is paid back only if BOTH pass, whatever else is wrong with the
   * record (see `scrap`). */
  function stakeOk(m) { return Number.isSafeInteger(m.stake) && m.stake >= 1 && m.stake <= STAKE_MAX; }
  /* WHOLE CREDITS (2026-12-29, the first review). Every sum she keeps is
   * made of rounded trades and rounded berth, so a fraction can only have
   * come from an edited save; until this was asked, 0.4 of a credit on a
   * saved `cash` was paid into the purse with the next profit, and a buy
   * rounded up past a fractional cash left her a fraction below nothing. */
  function whole(x) { return Number.isSafeInteger(x); }
  function cashOk(m) { return whole(m.cash) && m.cash >= 0 && m.cash <= m.stake; }

  function shapeWhy(rec) {
    var m = rec && rec.merchant;
    if (!plain(m)) return 'her order is not an order';
    /* A hull the house also holds, or one working a site, flying to a
     * meeting or on your wing. TradingFirm.book takes a record with
     * `trade` for a house hull and would never hand her to `step`: the
     * stake would sit on her record, unreachable, with no word said. */
    if (rec.trade || rec.work || rec.order || rec.follow) return 'she has two sets of orders';
    if (!stakeOk(m)) return 'her stake is not a sum';
    if (!cashOk(m)) return 'what she holds is not a sum within her stake';
    if (!whole(m.paid) || Math.abs(m.paid) > PAID_MAX) return 'what she has paid you is not a sum';
    if (!whole(m.basis) || m.basis < 0) return 'what her cargo cost is not a sum';
    if (!fin(m.since) || !fin(m.next) || m.next < m.since) return 'her clock is not a time';
    if (m.phase !== 'idle' && m.phase !== 'leg') return 'she is neither at a clamp nor on a leg';
    /* At a clamp she has no leg: every path that sets 'idle' sets `leg`
     * to null with it. The fleet's pages, the sky and the radio's row all
     * read `merchant.leg` without asking the phase, so a leg left on an
     * idle order would be drawn unchecked (2026-12-29: a `toName` that
     * was an object printed as "[object Object]" in her line). */
    if (m.phase === 'idle' && m.leg != null) return 'her leg is not a leg';
    if (typeof m.stop !== 'boolean') return 'whether she is stood down is not yes or no';
    if (!count(m.runs) || !count(m.waits)) return 'her count of runs is not a count';
    if (!plain(m.burnt)) return 'her list of losing runs is not a list';
    for (var bk in m.burnt) if (own.call(m.burnt, bk) && !fin(m.burnt[bk])) return 'her list of losing runs is not a list';
    if (!Array.isArray(m.log)) return 'her log is not a log';
    for (var i = 0; i < m.log.length; i++) if (typeof m.log[i] !== 'string') return 'her log is not a log';
    if (!plain(m.told)) return 'her letters are not a list of letters';
    if (m.day != null) {
      var d = m.day;
      if (!plain(d) || !count(d.d) || !count(d.n) || !fin(d.cr) || Math.abs(d.cr) > PAID_MAX || !fin(d.t)) {
        return 'her day\'s takings are not a sum';
      }
    }
    if (m.phase === 'leg') {
      var leg = m.leg;
      if (!plain(leg)) return 'her leg is not a leg';
      if (typeof leg.from !== 'string' || typeof leg.to !== 'string') return 'her leg does not name its ports';
      /* The names are not asked of her system; they are written on her
       * record at the arrival (portName) and into her log, both of which
       * are drawn, so they are words or the leg is not one. */
      if (typeof leg.fromName !== 'string' || typeof leg.toName !== 'string') return 'her leg does not name its ports';
      if (!fin(leg.t0) || !fin(leg.depart) || !fin(leg.arrive) || !fin(leg.cruise) || !fin(leg.distance)) return 'her leg is not timed';
      if (!(m.since <= leg.t0 && leg.t0 <= leg.arrive) || !(leg.cruise > 0)) return 'her leg is not timed';
      if (!count(leg.qty)) return 'her lot is not a tonnage';
      if (!whole(leg.cost) || leg.cost < 0 || !whole(leg.berth) || leg.berth < 0) return 'what her run cost is not a sum';
      if (leg.cid !== null && typeof leg.cid !== 'string') return 'her lot is not a good';
    }
    return null;
  }

  /* With her system in hand. EVERY MEMBERSHIP IS ASKED AS AN OWN KEY,
   * never as a truthy read: '__proto__' and 'constructor' are truthy on
   * any plain object, so `sys.byId[leg.to]` answers for a port named
   * 'constructor', and the house's legalGood('__proto__') is true (it
   * asks what a good is NOT). A leg's tonnage above what her hold has is
   * not an error here: the arrival sells what is there, held to what her
   * hold could carry (see `arrive`), and no more. */
  function check(G, rec, sys) {
    var bad = shapeWhy(rec);
    if (bad) return bad;
    var T = TFm(), E = Eco(), m = rec.merchant;
    var byId = sys && sys.byId;
    if (!byId || typeof rec.port !== 'string' || !own.call(byId, rec.port)) return 'her clamp is not in this system';
    if (m.phase === 'leg') {
      var leg = m.leg;
      if (!own.call(byId, leg.from) || !byId[leg.from] || !byId[leg.from].market) return 'her leg began at a port that is not there';
      var B = own.call(byId, leg.to) ? byId[leg.to] : null;
      if (!B || !B.market || !B.market.rows) return 'her leg ends at a port that is not there';
      if (leg.cid !== null) {
        if (!E || !own.call(E.BY_ID, leg.cid)) return 'her lot is not a good';
        if (!T.legalGood(leg.cid)) return 'her lot is not hers to trade';
        if (!own.call(B.market.rows, leg.cid)) return 'the port she is bound for does not list her lot';
      }
    }
    return null;
  }

  /* An order that cannot be read is ended without being believed. This
   * is NOT endFor, which trusts the record it ends (it pays `cash` if it
   * is any sum at all, and from the task that gives her her words it
   * writes the day's journal line from `day`). Here the order may be a
   * list, a word or nothing like an order, so only two of its fields are
   * read, each by its own test: what comes back is her cash if her stake
   * is a real stake and her cash a sum within it, and otherwise nothing.
   * Nothing is paid that was not held (review focus 3 of the stage 1
   * plan): an edited `cash` can at most return a stake's worth, and a
   * stake is bounded.
   *
   * Her berth clock resumes as it does at any ending (berthResume), or
   * the weekly berth she was spared while she traded would all fall due
   * at once; with no readable `since` it restarts from now. */
  function scrap(G, rec, t, fromSave) {
    var m = rec.merchant, back = 0;
    if (plain(m) && stakeOk(m) && cashOk(m) && pay(G, m.cash)) back = m.cash;
    if (fin(t)) rec.berthTo = berthResume(rec, plain(m) ? m.since : null, t);
    var F = FleetM();
    if (F && F.forgetRoute) F.forgetRoute(rec.id);
    rec.merchant = null;
    var line = ((typeof rec.name === 'string' && rec.name) || 'A ship') + '\'s trade order could not be read' +
               (fromSave ? ' from the save' : '') + ' and is ended: ' + thousands(back) + ' cr returned';
    if (global.Journal && global.Journal.add) global.Journal.add(G, 'trade', line, fin(t) ? { t: t } : null);
    return line;
  }

  /* The footprint, G.firms.foot: a list of [time, tonnes] pairs under
   * each shelf's key (tradingfirm.js footAdd), read by every price she
   * and the house make. An entry that is not a pair of finite numbers
   * would turn a shelf's stock, and every price from it, into NaN; a
   * value that is not a list would throw in the house's own reader. So
   * what is not a pair is dropped, a key left with nothing goes, and
   * nothing else on G.firms is touched. A good entry is left exactly as
   * it was: a load changes no price. */
  function mendFoot(G) {
    var foot = G && G.firms && G.firms.foot;
    if (!foot || typeof foot !== 'object') return;
    Object.keys(foot).forEach(function (k) {
      var kept = Array.isArray(foot[k]) ? foot[k].filter(function (e) {
        return Array.isArray(e) && e.length === 2 && fin(e[0]) && fin(e[1]);
      }) : [];
      if (kept.length) foot[k] = kept; else delete foot[k];
    });
  }

  /* When a save has been loaded (save.js restore, once the fleet and the
   * footprint are both back). Only shapes are asked: no far system is
   * built on a load, so her ports and her good wait for `check` at her
   * next booking. Returns a line for each order ended, for whoever loaded
   * the save to show; each is in the journal as well. */
  function onLoad(G) {
    var lines = [], l = G && Array.isArray(G.fleet) ? G.fleet : [];
    for (var i = 0; i < l.length; i++) {
      var rec = l[i];
      if (!rec || typeof rec !== 'object' || rec.merchant == null) continue;
      if (shapeWhy(rec)) lines.push(scrap(G, rec, G.t, true));
    }
    mendFoot(G);
    return lines;
  }

  /* Berth out of the cash she holds, in whole credits and never below
   * nothing: she can lose her stake to the harbour, never more (the
   * house's own rule for its account, tradingfirm.js `charge`, without
   * the debt it carries forward: she has no account to owe from).
   * Returns what was actually taken, which is what the run is charged. */
  function takeBerth(m, amt) {
    var due = Math.round(amt);
    if (!(due > 0)) return 0;
    var took = Math.min(m.cash, due);
    if (!(took > 0)) return 0;
    m.cash -= took;
    return took;
  }

  /* A day on the clamp, paid for like any other (the house's words for
   * its own waiting day, tradingfirm.js decide). */
  function waitDay(rec, t) {
    var T = TFm(), m = rec.merchant;
    takeBerth(m, T.berthPerDay(rec) * T.WAIT / DAY);
    m.phase = 'idle'; m.leg = null;
    m.waits = (m.waits || 0) + 1;
    m.next = t + T.WAIT;
  }

  /* She casts off: the leg goes on her record in the shape the sky reads
   * a route from (fleet.js routeFor: kind, from, to, parentId, local,
   * distance, cruise, t0), with what is aboard for the sale and what the
   * stop cost. She leaves after the house's turn at the clamp and is due
   * again when she arrives. */
  function castOff(rec, A, t, toId, toName, pl, turn, cruise, cid, qty, cost) {
    var m = rec.merchant;
    var berth = takeBerth(m, berthFor(rec, turn));
    var depart = t + turn;
    m.leg = { kind: 'local', from: A.id, fromName: A.name, to: toId, toName: toName,
              parentId: pl.parentId, local: pl.local, distance: pl.distance, cruise: cruise,
              t0: depart, depart: depart, arrive: depart + cruise, cid: cid, qty: qty, cost: cost, berth: berth };
    m.phase = 'leg'; m.next = m.leg.arrive; m.waits = 0;
  }

  /* A DECISION at a clamp. First whether she may go on at all, in a fixed
   * order (who is aboard, what is fitted, where she lies, what you told
   * her), each ending the order with its reason and the stake paid back;
   * then the same question the preview asked, on the cash she holds now.
   *
   * WHEN NOTHING PAYS she waits a day and looks again, and the day's
   * berth comes out of the stake. Two things end the order instead
   * (decision 4 of the stage 1 plan, 2026-12-28): she can no longer pay
   * a day's berth, or she holds less than her stake and a run WOULD clear
   * on the whole of it, which says the wear is what stops her and no
   * amount of waiting will mend that. The line is deliberately not "below
   * the least stake": a ship staked at exactly the least stake would then
   * be ended by her first idle day's berth, and the design has her wait
   * and look again. Since each idle day costs berth, a ship with nothing
   * to do always reaches the first of the two: no order waits for ever. */
  function decide(G, rec, sys, starId, t) {
    var T = TFm(), F = FleetM(), m = rec.merchant;
    if (!F.pilotOf(rec)) return endFor(G, rec, t, 'nobody aboard can helm her');
    if (!F.fitted(rec, 'analyser')) return endFor(G, rec, t, 'she has no market survey array fitted');
    var A = sys.byId ? sys.byId[rec.port] : null;
    if (!A || !A.market || A.dark) return endFor(G, rec, t, 'her port has no market to trade at');
    if (m.stop) return endFor(G, rec, t, 'stood down');
    /* The same rule canTrade refuses on, asked again at every clamp: a
     * hold with no free tonne has no run, and waiting cannot empty it.
     * It can come about under the order (a lot the far desk would not
     * take stays aboard) or from a save. Ended with what she holds paid
     * back, rather than left to pay berth until the stake is gone. */
    var cap = F.capacityOf(rec);
    if (!(cap.cargoCap - cap.holdUsed >= 1)) return endFor(G, rec, t, 'her hold is full');
    var plan = best(G, rec, sys, starId, A, t, m.cash, m.burnt);
    /* A planner that gave a leg no time: ended in words before anything
     * is bought, or the loop would book this same decision until its
     * guard stopped it, silently. */
    if (plan && plan.kind === 'stuck') return endFor(G, rec, t, 'her clock stopped');
    if (plan && plan.kind === 'carry') {
      var run = plan.run;
      /* Never past her cash less this stop's berth, which castOff takes
       * next (runsFrom planned it so; the desk is held to the same). */
      var got = T.trade(G, T.orderTerms(), starId, A, run.cid, run.qty, t, +1, m.cash - Math.round(berthFor(rec, run.turn)));
      /* A buy the desk would not fill (the shelf moved under her in this
       * same instant, or the lot would not fit her cash once sliced) is
       * a day's wait, as it is for the house. */
      if (!got || !(got.qty > 0)) waitDay(rec, t);
      else {
        m.cash -= got.cr; m.basis = got.cr;
        if (!rec.cargo || typeof rec.cargo !== 'object') rec.cargo = {};
        /* On top of what is there if that is a tonnage; a saved cargo
         * that is a word ("3") would otherwise be joined to the lot as
         * text ("38"), found by a test on 2026-12-29. */
        var had = rec.cargo[run.cid];
        rec.cargo[run.cid] = (typeof had === 'number' && isFinite(had) && had > 0 ? had : 0) + got.qty;
        /* The leg was timed with the lot the plan named. If the desk cut
         * it, she is lighter than that: timed again as she is, and the
         * plan's own time kept if the planner will not answer. */
        var pl = run.leg, cruise = run.travel;
        if (got.qty !== run.qty) {
          var again = F.planLeg(ghostOf(rec, A.id), sys, run.to);
          if (again && timed(again.cruise)) { pl = again; cruise = again.cruise; }
        }
        castOff(rec, A, t, run.to, run.toName, pl, run.turn, cruise, run.cid, got.qty, got.cr);
      }
    } else if (plan && plan.kind === 'empty') {
      castOff(rec, A, t, plan.to, plan.toName, plan.leg, plan.turn, plan.travel, null, 0, 0);
    } else {
      var worn = m.cash < Math.round(T.berthPerDay(rec));
      if (!worn && m.cash < m.stake) {
        var whole = best(G, rec, sys, starId, A, t, m.stake, m.burnt);
        worn = !!whole && (whole.kind === 'carry' || whole.kind === 'empty');
      }
      if (worn) return endFor(G, rec, t, 'her stake is worn down to ' + thousands(m.cash) + ' cr and nothing clears it');
      /* Said once, at the first day nothing pays, and not again until
       * she has sold something: a letter a day would be the filler the
       * radio's own rule is against (radio.js, letters from your ships). */
      if (!plain(m.told)) m.told = {};
      if (!m.told.idle) {
        m.told.idle = true;
        letter(G, rec, 'tradeIdle', { portName: A.name, berth: Math.round(T.berthPerDay(rec) * T.WAIT / DAY) }, t);
      }
      waitDay(rec, t);
    }
    /* The second line of defence behind `stuck`, which nothing should
     * reach: an order left standing must be due later than now, or the
     * loop would take this event again at the same instant. */
    if (rec.merchant && !(typeof m.next === 'number' && isFinite(m.next) && m.next > t)) {
      return endFor(G, rec, t, 'her clock stopped');
    }
  }

  /* AN ARRIVAL. She is moved to the far end of the leg, sells the lot she
   * carried there, and then any other legal good aboard that this port
   * lists: cargo she already had when she took the order has no cost on
   * her books, so whatever it fetches is profit (decision 7).
   *
   * WHY THE PROFIT IS PAID SALE BY SALE. Anything she holds above her
   * stake after a sale goes to your purse at that instant, and she starts
   * the next run on the stake and no more. This is the design's own call, the
   * fourth of the items it put to the owner on 2026-12-28, and it stands
   * until she rules otherwise: the stake leaves your purse, and profit is
   * paid as it is made, not kept aboard to compound. (An earlier wording
   * of this comment gave the point as hers; she has ruled only on the
   * house's terms.)
   * A stake that grew with every run would be an account, and the house
   * already is one; it would also make the order a faster way to money
   * with every week it ran, which the ruling on the house's terms exists
   * to prevent. So the stake is the most she ever holds, and a loss wears
   * it down until a later profit fills it again.
   *
   * WHY THE BURNT LIST IS HERS, and keyed on the far port and the good. A
   * run that lost money is not tried again for the house's own week
   * (BURN_DAYS): the forecast said it would pay and it did not, and asking
   * the same forecast tomorrow gets the same answer. The house keeps its
   * list on the account, shared by its hulls and keyed with the star,
   * because its hulls cross between systems. She has no account and
   * never leaves her system, so the list rides on her own record (it is
   * saved with her and ends with the order), and the far port and the
   * good are the whole of what went wrong: the lot fetched too little
   * THERE, wherever it was bought. Expired entries are dropped when one
   * is written, at the event's time, so the list cannot grow. */
  function arrive(G, rec, sys, starId, t) {
    var T = TFm(), E = Eco(), m = rec.merchant, leg = m.leg;
    var P = T.orderTerms(), proceeds = 0, got;
    var B = sys.byId ? sys.byId[leg.to] : null;
    rec.port = leg.to; rec.portName = leg.toName;
    if (!rec.cargo || typeof rec.cargo !== 'object') rec.cargo = {};
    /* `spent` is what this lot cost her, with the stop's berth: her own
     * lot is charged it, and anything else aboard cost her nothing, so
     * the ledger lines of one arrival add up to the run's line in her log. */
    /* WHAT SHE SELLS IS BOUNDED BY HER HOLD, not by what her saved cargo
     * says. `rec.cargo` is not part of her order and nothing checks it on
     * a load, and a sale is clamped to nothing by the house (only a buy
     * is held to the shelf). Until the first review (2026-12-29) a good
     * saved as the string "1e9" was sold as that many tonnes and paid to
     * the purse, the one path where an edited record paid out more than
     * the stake's bound. So a tonnage is a finite number or it is not
     * sold, and one arrival sells at most one hold's worth in all. */
    var sold = 0, room = FleetM().capacityOf(rec).cargoCap;
    function tons(cid) { var q = rec.cargo[cid]; return typeof q === 'number' && isFinite(q) && q > 0 ? q : 0; }
    function sell(cid, qty, spent) {
      qty = Math.min(qty, room);
      if (!(qty > 0)) return;
      got = T.trade(G, P, starId, B, cid, qty, t, -1);
      if (!got) return;
      proceeds += got.cr; sold++; room -= got.qty;
      rec.cargo[cid] -= got.qty;
      if (!(rec.cargo[cid] > 0)) delete rec.cargo[cid];
      ledgerSale(G, rec, starId, B.name, cid, got.qty, got.cr - spent, t);
    }
    if (B && B.market && B.market.rows) {
      if (leg.cid && own.call(B.market.rows, leg.cid) && own.call(rec.cargo, leg.cid)) {
        sell(leg.cid, Math.min(leg.qty, tons(leg.cid)), leg.cost + leg.berth);
      }
      /* In the port's own listing order, so the sales fall in the same
       * order however her cargo happens to be keyed. */
      var order = B.market.order || [];
      for (var i = 0; i < order.length; i++) {
        var cid = order[i];
        if (cid === leg.cid || !own.call(rec.cargo, cid) || !own.call(E.BY_ID, cid) || !own.call(B.market.rows, cid)) continue;
        if (!T.legalGood(cid)) continue;
        sell(cid, tons(cid), 0);
      }
    }
    m.cash += proceeds;
    var net = proceeds - leg.cost - leg.berth;
    m.basis = 0;
    /* Anything sold is a load on her day's journal line and ends the
     * silence that "nothing pays here" began: the letter may be written
     * again the next time she finds nothing. */
    if (sold > 0 || leg.cid) daySale(G, rec, t, net);
    if (sold > 0 && plain(m.told)) delete m.told.idle;
    if (leg.cid) {
      m.runs = (m.runs || 0) + 1;
      if (!Array.isArray(m.log)) m.log = [];
      m.log.unshift(leg.qty + ' t ' + T.goodName(leg.cid) + ' ' + leg.fromName + ' \u2192 ' + leg.toName + '  ' +
                    (net >= 0 ? '+' : '') + thousands(net) + ' cr');
      if (m.log.length > LOG_KEPT) m.log.length = LOG_KEPT;
      if (net < 0) {
        if (!m.burnt || typeof m.burnt !== 'object') m.burnt = {};
        m.burnt[leg.to + '|' + leg.cid] = t + T.BURN_DAYS * DAY;
        for (var bk in m.burnt) if (!(m.burnt[bk] > t)) delete m.burnt[bk];
        letter(G, rec, 'tradeLoss', { run: m.log[0] }, t);
      }
    }
    if (m.cash > m.stake) {
      var over = m.cash - m.stake;
      if (pay(G, over)) { m.paid += over; m.cash = m.stake; }
    }
    /* She sells and looks at the boards at once: the decision that
     * follows is booked in the same call at this same instant, as the
     * house's is, and the turn at this clamp is charged on the next run. */
    m.leg = null; m.phase = 'idle'; m.next = t;
  }

  /* The one event of hers that is due at `t`. Nothing is pushed to `out`
   * (decision 9: two of the loop's four callers throw its lines away and
   * the other two turn each into a journal entry, so she writes her own
   * journal lines, ledger lines and letters inside the booking; since
   * task 6 they are written, by `arrive`, `decide` and `endFor`).
   *
   * Her system and the check of her record come before either branch, so
   * a record that cannot be trusted is ended before an arrival moves her
   * or sells anything, and not only before a decision. */
  function step(G, rec, t, out) {
    var T = TFm(), F = FleetM(), m = rec && rec.merchant;
    if (!m || !G || !T || !F) return;
    /* Her shape before her system: which system is hers is read off the
     * same record, and an order that is not an order (a word, a list)
     * cannot be ended by endFor, which writes to it. On a load onLoad has
     * already done this; here it is the second line of defence. */
    if (shapeWhy(rec)) { scrap(G, rec, t, false); return; }
    var starId = rec.star != null ? rec.star : (G.here ? G.here.id : null);
    var sys = T._systemOf(G, starId);
    if (!sys) { endFor(G, rec, t, 'her clamp is not in this system'); return; }
    var bad = check(G, rec, sys);
    if (bad) { endFor(G, rec, t, bad); return; }
    if (m.phase === 'leg' && m.leg) arrive(G, rec, sys, starId, t);
    else decide(G, rec, sys, starId, t);
  }

  var FleetTrade = {
    TUNE: TUNE, BUSY: BUSY, STAKE_MAX: STAKE_MAX,
    runsFrom: runsFrom, best: best, preview: preview, mostUseful: mostUseful, stakeSteps: stakeSteps,
    any: any, nextAt: nextAt,
    shapeWhy: shapeWhy, check: check, onLoad: onLoad, mendFoot: mendFoot,
    canTrade: canTrade, give: give, pay: pay, endFor: endFor, standDown: standDown, madeOf: madeOf,
    phaseOf: phaseOf, madeWords: madeWords, span: span, lastRuns: lastRuns, routeLeg: routeLeg,
    step: step
  };
  global.FleetTrade = FleetTrade;
  if (typeof module !== 'undefined' && module.exports) module.exports = FleetTrade;
})(typeof window !== 'undefined' ? window : globalThis);
