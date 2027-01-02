/* warfront.js - what a war eats, and what cutting it off does (2026-12-26).
 *
 * Decided with Astra: a war consumes fuel and the goods ships and stations are
 * built from. Prices rise, supplies run short, and a side that wants to win has
 * to starve the other of what it needs and keep its own supplies coming.
 *
 * Until this a war (wars.js) was a line on the star chart and two flags that
 * might change over. Now:
 *
 *   IT EATS       while two empires fight, every port in both their spaces is
 *                 short of what a fleet is built and fed on, worst over the
 *                 star they are fighting for and less with every light year
 *                 from it. The shelf is thinner and the price is higher
 *                 (Economy.WAR_EATS, warLevel). Factories short of chips or
 *                 motors slow, so the shortage runs down the chain by itself.
 *   EACH SIDE     is short of one thing more than the rest: whatever its own
 *                 space makes least of. That is what to bring it, or to stop.
 *   YOUR HAND     selling a side war goods helps it; buying its shelves out,
 *                 or stopping a ship on the way to its ports, hurts it. Both
 *                 become dated pushes on the odds (Wars.addDeed), under the
 *                 cap that has been there since the wars were (ODDS_CAP): one
 *                 pilot can turn a close war and never decides them all.
 *
 * A RAIL, like the wars. How hungry a port is at time t is worked out from
 * when the war began and ended; nothing ticks, and a reload finds the same
 * prices. The economy cannot see the galaxy, so the wars that touch a system
 * are written on its markets when the system is handed out (apply).
 *
 * With no war on, or none within the last few months, nothing here changes
 * anything: every price is the one it was.
 *
 * Saved: G.warWork, the loads not yet big enough to be a push.
 */
(function (global) {
  'use strict';
  var DAY = 86400;

  function W() { return global.Wars; }
  function E() { return global.Economy; }

  /* ---- how near ------------------------------------------------------------
   * 1 over the contested star; about two thirds at 15 ly; never under FAR
   * anywhere in either empire, because the whole of it is paying for the war.
   * The front is 32 ly from home at the median, where this is 0.52. */
  var FAR = 0.35, NEAR_LY = 25;
  function dist(a, b) { var x = a.x - b.x, y = a.y - b.y, z = a.z - b.z; return Math.sqrt(x * x + y * y + z * z); }
  function nearness(ly) { return FAR + (1 - FAR) * Math.exp(-ly / NEAR_LY); }

  /* ---- the wars that touch a star ------------------------------------------
   * [{ id, star, side, foe, t0, t1, near }], for every war this star's owner
   * is a side of that could still move a price between a year ago and now. */
  function touching(gal, G, star, t) {
    var Wr = W(), out = [];
    if (!Wr || !gal || !gal.rivals || !star) return out;
    Wr.history(gal, G, t).wars.forEach(function (w) {
      if (w.t0 > t || w.t1 < t - Wr.YEAR) return;
      var own = Wr.ownerAt(gal, G, star.id, w.t0);
      if (own !== w.att && own !== w.def) return;
      var front = gal.stars.filter(function (s) { return s.id === w.star; })[0];
      if (!front) return;
      var rec = { id: w.id, star: w.star, side: own, foe: own === w.att ? w.def : w.att,
                  t0: w.t0, t1: w.t1, near: nearness(dist(front, star)) };
      /* When that side's lines are dry, its ports pay as if they stood that
       * much nearer the front (supply.js, 2027-01-01). */
      var dry = global.Supply && global.Supply.dryOf(gal, G, w, own);
      if (dry) rec.dry = dry;
      out.push(rec);
    });
    return out;
  }

  /* Write them on a system's markets. Cheap when nothing has changed: the key
   * is the month, the deeds and the bribes, which is all the history reads.
   * Before the galaxy has been summed up (Wars.ready) it does nothing unless
   * `now`: that sum is a second or more of work and main.js spreads it. */
  function apply(gal, G, sys, star, t, now) {
    var Wr = W();
    if (!Wr || !sys || !star || !gal || !gal.rivals) return null;
    if (t < Wr.EARLIEST) return null;
    if (!now && Wr.ready && !Wr.ready(gal)) return null;
    var key = Math.floor(t / Wr.MONTH) + '|' + ((G.warDeeds || []).length) + '|' + (sys.ports || []).length + '|' +
              Object.keys(G.corruptionLog || {}).reduce(function (n, k) { return n + G.corruptionLog[k].length; }, 0);
    if (sys._warKey === key) return sys.wars;
    sys._warKey = key;
    sys.wars = touching(gal, G, star, t);
    (sys.ports || []).forEach(function (p) {
      if (p.market) { if (sys.wars.length) p.market.wars = sys.wars; else delete p.market.wars; }
    });
    return sys.wars;
  }
  /* Finish the sum now if it is not done, for a caller that cannot wait for
   * tick to get there: a ship trading for you (tradingfirm.js book). A second
   * or two, once a load, and only if a run falls due in the first minute
   * after it. */
  function settle(G) {
    var Wr = W();
    if (!Wr || !G || !G.galaxy || !G.galaxy.rivals || !(G.t >= Wr.EARLIEST) || Wr.ready(G.galaxy)) return false;
    Wr.summaries(G.galaxy);
    apply(G.galaxy, G, G.sys, G.here, G.t);
    return true;
  }
  /* The war this system is in now, the nearest front first, or null. */
  function here(sys, t) {
    var l = ((sys && sys.wars) || []).filter(function (w) { return w.t0 <= t && t < w.t1; });
    l.sort(function (a, b) { return b.near - a.near; });
    return l[0] || null;
  }

  /* ---- what each side is shortest of ---------------------------------------
   * Its own output of the raw thing behind each, a system, against the whole
   * galaxy's. An empire with no chemicals has no motors and so no missiles. */
  var NEED_OF = { alloys: 'alloys', hydrogen: 'hydrogen', fissile: 'fissile', shipparts: 'rare', munitions: 'chemicals' };
  var needCache = {};
  function needs(gal, empire) {
    var key = gal.seed + '|' + empire;
    if (needCache[key]) return needCache[key];
    var sum = W().summaries(gal), mine = {}, all = {}, nM = 0, nA = 0, best = 'munitions', low = Infinity;
    sum.list.forEach(function (r) {
      if (!r.makes || !r.empire) return;
      nA++; if (r.empire === empire) nM++;
      for (var g in NEED_OF) {
        var q = r.makes[NEED_OF[g]] || 0;
        all[g] = (all[g] || 0) + q;
        if (r.empire === empire) mine[g] = (mine[g] || 0) + q;
      }
    });
    for (var g2 in NEED_OF) {
      var share = all[g2] > 0 && nM ? ((mine[g2] || 0) / nM) / (all[g2] / nA) : 1;
      if (share < low) { low = share; best = g2; }
    }
    needCache[key] = best;
    return best;
  }

  /* ---- your hand -----------------------------------------------------------
   * WORTH, a tonne, in tonnes of alloy; twice that for the thing a side is
   * shortest of. STEP of it is one push of PUSH on the odds, and twelve of
   * them reach the cap. So over one war a pilot who does nothing else can
   * reach the cap with about 600 t of munitions, or 300 t if munitions are
   * what that side lacks: ten hauls in a mid-size freighter. A guess at how
   * much one captain should matter, to be moved once somebody has fought one. */
  var WORTH = { hydrogen: 0.25, alloys: 1, motors: 2, fissile: 3, shipparts: 4, munitions: 5, chips: 6, milfuel: 8 };
  var STEP = 250, PUSH = 0.01;

  /* `tonnes` of `cid` got to `side` (positive), or never will (negative).
   * Returns what to tell the pilot, or null. */
  function supplied(gal, G, sys, cid, tonnes, t) {
    var w = here(sys, t), worth = WORTH[cid], Su = global.Supply, star = starOf(gal, sys, G);
    if (!worth || !tonnes) return null;
    if (!w) return Su && t >= W().EARLIEST && gal && gal.rivals ? lineSaid(Su.neutralTrade(gal, G, star, cid, tonnes, t)) : null;
    var line = Su ? Su.traded(gal, G, star, w, cid, tonnes, t) : null;
    var v = tonnes * worth * (needs(gal, w.side) === cid ? 2 : 1);
    var book = G.warWork = G.warWork || {};
    /* Counted for the attacker or against it, so a load carried from one of a
     * side's ports to another of its ports comes to nothing, as it should. */
    var rec = book[w.id] = book[w.id] || { at: t, v: 0, side: w.side, foe: w.foe };
    rec.v += w.side === rec.side ? v : -v;
    rec.at = t;
    var steps = Math.floor(Math.abs(rec.v) / STEP);
    if (!steps) return lineSaid(line);
    var side = rec.v > 0 ? rec.side : rec.foe;
    var r = W().addDeed(G, { t: t, kind: 'odds', star: w.star, side: side, v: Math.min(W().ODDS_CAP, steps * PUSH), war: w.id, what: 'supply' });
    if (!r.ok) return lineSaid(line);
    rec.v -= (rec.v > 0 ? 1 : -1) * steps * STEP;
    for (var k in book) if (t - book[k].at > W().YEAR) delete book[k];
    return { war: w, side: side, steps: steps, line: line || undefined };
  }
  function lineSaid(l) { return l ? { line: l } : null; }
  function starOf(gal, sys, G) {
    if (G && G.here && (!sys || !G.sys || G.sys === sys)) return G.here;
    return ((gal && gal.stars) || []).filter(function (s) { return sys && s.seed === sys.seed; })[0] || null;
  }
  /* The push in words, once it has happened. */
  function word(gal, r) {
    if (!r) return null;
    /* A line cut or opened is the news; the odds follow from it. */
    if (r.line) return global.Supply.word(gal, r.line);
    var f = function (id) { var x = gal.factionById && gal.factionById[id]; return x ? x.name : id; };
    var st = gal.stars.filter(function (s) { return s.id === r.war.star; })[0];
    return 'Your cargoes are telling: ' + f(r.side) + '\u2019s chances at ' + (st ? st.name : 'the front') + ' are better for it';
  }

  /* Once a frame from main.js. Two jobs, both small: sum the galaxy up a star
   * at a time once wars are close (a star is about 10 ms, one every few
   * frames), and keep the system you are in up to date as the months turn. */
  var frame = 0, named = false;
  function tick(G, hooks) {
    var Wr = W();
    if (!Wr || !G.galaxy || !G.galaxy.rivals || !(G.t >= Wr.EARLIEST)) return;
    frame++;
    if (!Wr.ready(G.galaxy)) { if (frame % 4 === 0) Wr.warm(G.galaxy, 1); return; }
    var Su = global.Supply;
    if (Su && frame % 4 === 0 && !named) named = Su.warm(G.galaxy, G, G.t);
    if (frame % 30) return;
    if (Su) {
      named = false;                       // a new war, or a new career: look again
      Su.standBy(G.galaxy, G, G.t);
      if (Su.rules(G) !== 'headlines' && Su.warm(G.galaxy, G, G.t)) {
        Su.news(G.galaxy, G, G.t, ((G.sys && G.sys.wars) || []).map(function (x) { return x.id; })).slice(0, 2)
          .forEach(function (l) { if (hooks && hooks.say) hooks.say(l, 9); });
      }
    }
    var was = here(G.sys, G.t - 1), key = G.sys && G.sys._warKey;
    apply(G.galaxy, G, G.sys, G.here, G.t);
    if (!G.sys || G.sys._warKey === key) return;
    var w = here(G.sys, G.t);
    if (w && !was && hooks && hooks.say) hooks.say(line(G.galaxy, G.sys, G.t) + '. Prices here will show it', 9);
  }

  /* One line for the market screen and the chart. */
  function line(gal, sys, t) {
    var w = here(sys, t);
    if (!w) return null;
    var f = gal.factionById && gal.factionById[w.side], c = E().BY_ID[needs(gal, w.side)];
    return 'AT WAR  ·  ' + (f ? f.name : w.side) + ' is shortest of ' + (c ? c.name.toLowerCase() : 'supplies');
  }

  var Warfront = {
    FAR: FAR, NEAR_LY: NEAR_LY, WORTH: WORTH, STEP: STEP, PUSH: PUSH, nearness: nearness,
    touching: touching, apply: apply, settle: settle, tick: tick, here: here, needs: needs, supplied: supplied, word: word, line: line,
    _reset: function () { needCache = {}; named = false; }
  };
  global.Warfront = Warfront;
  if (typeof module !== 'undefined' && module.exports) module.exports = Warfront;
})(typeof window !== 'undefined' ? window : globalThis);
