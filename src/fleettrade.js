/* fleettrade.js - the fleet's Trade order (2026-12-28).
 *
 * WHAT IT IS. A ship of your own fleet, with a Market survey array fitted
 * and a pilot aboard, given a stake and told to trade: she buys, carries
 * and sells inside her own system for the most profit a day until she is
 * stood down, and what she makes is yours. This module is the rules of
 * that order. Its global is `FleetTrade`.
 *
 * THE REQUEST AND THE RULING (both 2026-12-28). The owner asked for a way
 * to send her own ships trading on her own money, without handing them to
 * a trading house and its commission. The design was approved the same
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
 * WHAT IS BUILT SO FAR (stage 1, task 2): the CHOOSING alone. It is pure:
 * it puts nothing on her record, buys nothing and moves no clock. Taking
 * the order, the booking, the words and the check of an untrusted record
 * come in the tasks after, in this file.
 *
 * It reaches TradingFirm, Fleet and Economy through `global` when it is
 * called, so its place in the load order is not something it depends on,
 * and it touches no DOM. No random draw is made anywhere in it; if one is
 * ever needed it is a forked substream keyed to her id (doctrine 2).
 */
(function (global) {
  'use strict';

  var DAY = 86400;

  /* PROVISIONAL, all three, until the measuring tool has run (stage 1,
   * task 8 fixes them from its table and writes the table here with its
   * date; doctrine 6, measure before choosing a threshold). Read live at
   * each call and never captured, so a test or the tool may move one.
   *   leastStake  PROVISIONAL: the smallest stake she will take.
   *   floorMin    PROVISIONAL: a run must clear this many credits after
   *               berth. The house's own floor (TradingFirm.MARGIN_MIN).
   *   floorFrac   PROVISIONAL: and this fraction of what the lot cost.
   *               The house's own (TradingFirm.MARGIN_FRAC). */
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
      var ask = T.lotValue(A, cid, stA, 1, +1, false, P.mul);
      if (!(ask > 0)) continue;
      /* The most she could take: her free hold, the shelf less a tonne,
       * and what her cash buys at the top ask. */
      var qmax = Math.floor(Math.min(free, stA - 1, cash / ask));
      if (qmax < 1) continue;
      for (var pi = 0; pi < ports.length; pi++) {
        var B = ports[pi], leg0 = base[pi];
        if (!leg0 || !B.market.rows[cid]) continue;
        if (burnt[B.id + '|' + cid] > t) continue;
        var turn = T.turnFor({ kind: 'local', leg: leg0 }, P.pace), berth = perBerth * Math.max(T.TUNE.berthMinDays, turn / DAY);
        var best = null, last = 0;
        for (var k = 1; k <= EIGHTHS; k++) {
          var qty = Math.floor(qmax * k / EIGHTHS);
          if (qty < 1 || qty === last) continue;
          last = qty;
          var travel = F.legTimes(ghostOf(rec, A.id, cid, qty), leg0.distance).cruise;
          if (!timed(travel)) { out.stuck = true; continue; }
          var buyV = T.lotValue(A, cid, stA, qty, +1, true, P.mul);
          if (buyV === null) continue;
          var cost = Math.round(buyV);
          /* A lot that costs nothing or less is never a run (a shelf
           * that pays her to take it is a fault, not a trade), and she
           * spends only what she holds. */
          if (!(cost > 0) || cost > cash) continue;
          var stB = T.stockAt(G, starId, B, cid, t + turn + travel, 1, P);
          if (stB === null) continue;
          var sellV = T.lotValue(B, cid, stB, qty, -1, true, P.mul);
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
      var then = runsFrom(G, rec, sys, starId, C, t + turn + travel, cash, burnt);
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
  function carryText(rec, run, stake) {
    var T = TFm();
    var net = run.profit - berthFor(rec, run.turn);
    var pct = stake > 0 ? run.perDay / stake * 100 : 0;
    return run.qty + ' t of ' + T.goodName(run.cid) + ' to ' + run.toName + ': ' + thousands(net) + ' cr in ' +
           T.fmtSpan(run.turn + run.travel) + '  \u00b7  ' + (pct < 1 ? pct.toFixed(1) : String(Math.round(pct))) +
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
      : 'she runs empty to ' + plan.toName + ' first, then ' + carryText(rec, plan.then, stake);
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

  /* ---- what the house's booking loop asks -------------------------------------
   * TradingFirm.book is the one loop for house hulls and Trade ships (see
   * its comment), and from the moment this file is loaded it asks here
   * whether anyone trades and when each is due. Both are answered from
   * the first task that loads the file into the game, although nothing
   * sets `rec.merchant` until the order can be taken: with the file
   * loaded and these missing, the loop threw on every frame of every
   * career (found 2026-12-28 by test/fleetdesk.test.js, the same day the
   * file was added). `step`, which books her, comes with the booking. */
  function any(G) {
    var l = G && Array.isArray(G.fleet) ? G.fleet : [];
    for (var i = 0; i < l.length; i++) if (l[i] && l[i].merchant) return true;
    return false;
  }
  function nextAt(rec) { return rec && rec.merchant ? rec.merchant.next : undefined; }

  var FleetTrade = {
    TUNE: TUNE, BUSY: BUSY, STAKE_MAX: STAKE_MAX,
    runsFrom: runsFrom, best: best, preview: preview, mostUseful: mostUseful,
    any: any, nextAt: nextAt
  };
  global.FleetTrade = FleetTrade;
  if (typeof module !== 'undefined' && module.exports) module.exports = FleetTrade;
})(typeof window !== 'undefined' ? window : globalThis);
