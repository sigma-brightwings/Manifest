/* works.js - a works of your own, from the owner's side (2026-12-26).
 *
 * Decided with Astra: a late-game player can own the whole chain, which matters
 * most in a war, and all four works arrive together. What each
 * works makes and from what is Economy.WORKS; what founds one is a Crawler
 * with its crate aboard (construction.js, stations.js). This file is the part
 * that needs an owner:
 *
 *   WHERE YOU MAY PUT ONE   the same reasons that place everybody else's
 *                           (generate.js attachWorks).
 *   YOUR HALF OF THE LINE   half of what she can make goes to her market and
 *                           pays you by the week like any station's trade.
 *                           The other half is yours: put the feed in her
 *                           bins from your hold, come back, take what it
 *                           became. No charge, because the plant, the people
 *                           and the power are already on her weekly bill.
 *   MISSILE CRATES          a tonne of munitions, opened, fills a rack.
 *
 * HOW MUCH OF THAT YOU DO is the career's war rules (supply.js, 2027-01-01),
 * and only that: the works, its size and its share are the same under all
 * three. As QUARTERMASTER it is as above, tonne by tonne. Under SUPPLY LINES
 * she buys her own feed and you pay for it when you take what it became; in a
 * war she stops while the line that feeds her is dry. Under HEADLINES your
 * half is sold for you, in her weekly pay. The rule she is running under is
 * on her own record (st.rules), and changing it settles the line first
 * (follow), so what was made under one rule is never counted under another.
 *
 * THE LINE IS A RAIL. A bin is what was in it when it was last touched and
 * when that was; what has been made since is worked out from the clock, so
 * skipping a month gets the right answer and nothing ticks.
 *
 * Saved on the station's own record, as st.lines[role] = { feed, out, at }.
 */
(function (global) {
  'use strict';
  var DAY = 86400;
  var OWN_SHARE = 0.5;       // of a works' line, the owner's
  var BIN_DAYS = 30;         // a bin holds this many days of the line, feed or product

  function eco() { return global.Economy; }
  function stations() { return global.Stations; }
  function clean(q) { return Math.round(q * 1000) / 1000; }

  /* ---- where one may stand ------------------------------------------------ */
  /* Why this works cannot go here, or null. `kind` is 'surface' or 'orbital'.
   * Said before anything is spent. */
  function siteRefusal(role, kind, host, sys, ownIds) {
    var E = eco();
    if (!E || !E.WORKS[role] || !host) return null;
    if (role === 'foundry' && kind !== 'surface') {
      return 'slag will not float off a melt with no weight under it - a foundry goes on the ground';
    }
    if (role === 'powdermill') {
      var by = (sys.ports || []).filter(function (p) {
        return p.parentBody === host && !(ownIds && ownIds.indexOf(p.id) >= 0);
      })[0];
      if (by) return 'one day a powder mill goes up, and ' + by.name + ' is over the same world - find one with no port';
    }
    return null;
  }

  /* ---- your half of the line ---------------------------------------------- */
  /* Tonnes a day of the owner's half, from the size her market was built at. */
  function rate(st, role) { return ((st.books && st.books.works && st.books.works[role]) || 0); }
  function rolesOf(st) {
    var E = eco(), w = st && st.books && st.books.works;
    return w ? Object.keys(w).filter(function (r) { return E && E.WORKS[r]; }) : [];
  }
  /* What the line holds at t: { feed, out, short } - short names the input it
   * has stopped for, or 'room' when its own product has filled the bin. */
  function auto(st) { return st.rules === 'lines' || st.rules === 'headlines'; }
  function lineAt(st, role, t, G) {
    var W = eco().WORKS[role], L = (st.lines && st.lines[role]) || { feed: {}, out: 0, at: t };
    var r = rate(st, role), days = Math.max(0, (t - L.at) / DAY);
    /* A dark station makes nothing, for you or for anybody. */
    if (G && st.rules === 'lines' && global.Supply) days -= global.Supply.unfed(G.galaxy, G, st.star, role, L.at, t);
    var can = st.dark ? 0 : r * days, feedFor = Infinity, first = null, f;
    if (auto(st)) {
      if (st.rules === 'headlines') can = 0;
      var left = Math.max(0, r * BIN_DAYS - L.out), got = Math.min(can, left);
      return { feed: L.feed, out: L.out + got, made: got, short: got >= left - 1e-6 && can > 0 ? 'room' : null,
               days: r > 0 ? (left - got) / r : 0 };
    }
    for (f in W.feed) {
      var q = (L.feed[f] || 0) / W.feed[f];
      if (q < feedFor) { feedFor = q; first = f; }
    }
    var room = Math.max(0, r * BIN_DAYS - L.out);
    var made = Math.min(can, feedFor, room), feed = {};
    for (f in W.feed) feed[f] = Math.max(0, (L.feed[f] || 0) - made * W.feed[f]);
    return { feed: feed, out: L.out + made, made: made,
             short: made >= feedFor - 1e-6 ? first : made >= room - 1e-6 ? 'room' : null,
             days: r > 0 ? Math.min(feedFor - made, room - made) / r : 0 };
  }
  /* Bring the record up to now, and hand it back to be changed. */
  function touch(st, role, t, G) {
    var n = lineAt(st, role, t, G);
    st.lines = st.lines || {};
    st.lines[role] = { feed: n.feed, out: n.out, at: t };
    return st.lines[role];
  }
  /* Put a station under the career's rules (stations.js update, every frame;
   * it does something only when they have changed). */
  function follow(G, st, t) {
    var S = global.Supply, r = S ? S.rules(G) : 'tonnes';
    if (st.rules === r || !rolesOf(st).length) return false;
    rolesOf(st).forEach(function (role) { touch(st, role, t, G); });
    st.rules = r;
    return true;
  }
  /* What a tonne's feed costs her, which is what you owe her for it. */
  function feedCost(role) {
    var E = eco(), W = E.WORKS[role], cr = 0;
    for (var f in W.feed) cr += W.feed[f] * E.BY_ID[f].base;
    return Math.round(cr);
  }
  /* Your half of every line sold for you, a week, when that is the rule. */
  var SOLD_AT = 0.85;      // of list, for letting somebody else sell it
  function soldWeek(st) {
    if (st.rules !== 'headlines' || st.dark) return 0;
    return Math.round(rolesOf(st).reduce(function (n, role) {
      return n + rate(st, role) * 7 * (eco().BY_ID[eco().WORKS[role].makes].base * SOLD_AT - feedCost(role));
    }, 0));
  }
  function binRoom(st, role, cid, t) {
    var W = eco().WORKS[role];
    return Math.max(0, rate(st, role) * BIN_DAYS * W.feed[cid] - (lineAt(st, role, t).feed[cid] || 0));
  }
  function deskRefusal(G, st) {
    var S = stations();
    if (!st || st.seized) return 'not yours';
    if (!S.dockedAt(G, st)) return 'dock at ' + st.name;
    return null;
  }

  /* Everything in your hold her line eats, as far as the bins have room. */
  function feedFromHold(G, st, role, t) {
    var why = deskRefusal(G, st);
    if (why) return { ok: false, why: why };
    if (auto(st)) return { ok: false, why: 'she buys her own feed under these rules' };
    var W = eco().WORKS[role], s = G.ship, L = touch(st, role, t), put = {}, any = 0, held = 0;
    for (var f in W.feed) {
      var have = (s.cargo && s.cargo[f]) || 0;
      held += have;
      var q = clean(Math.min(have, binRoom(st, role, f, t)));
      if (!(q > 0)) continue;
      L.feed[f] = (L.feed[f] || 0) + q;
      s.cargo[f] = clean(have - q);
      if (!(s.cargo[f] > 0)) delete s.cargo[f];
      put[f] = q; any += q;
    }
    if (!any) {
      return { ok: false, why: held > 0 ? 'her bins are full of what you have'
        : 'nothing in your hold she uses - she wants ' + feedWords(role) };
    }
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(s);
    return { ok: true, put: put, tonnes: any };
  }
  /* What she has made for you, into your hold, whole tonnes. */
  function takeProduct(G, st, role, t) {
    var why = deskRefusal(G, st);
    if (why) return { ok: false, why: why };
    var W = eco().WORKS[role], s = G.ship, L = touch(st, role, t, G), each = st.rules === 'lines' ? feedCost(role) : 0;
    var free = Math.max(0, (s.cargoCap || 0) - (global.Sim && global.Sim.cargoMass ? global.Sim.cargoMass(s) : 0));
    var q = Math.floor(Math.min(L.out, free) + 1e-6);
    if (!(q > 0)) return { ok: false, why: L.out < 1 ? 'less than a tonne made yet' : 'no room in your hold' };
    if (each) {
      q = Math.min(q, Math.floor((s.credits || 0) / each));
      if (!(q > 0)) return { ok: false, why: 'her feed is ' + each + ' cr a tonne and you have not got it' };
      s.credits -= q * each;
    }
    L.out = Math.max(0, L.out - q);
    s.cargo = s.cargo || {};
    s.cargo[W.makes] = (s.cargo[W.makes] || 0) + q;
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(s);
    return { ok: true, tonnes: q, cid: W.makes, paid: q * each };
  }
  /* "2.0 t of metal ore and 0.05 t of hydrogen a tonne" */
  function feedWords(role) {
    var E = eco(), W = E.WORKS[role];
    var l = Object.keys(W.feed).map(function (f) {
      return W.feed[f] + ' t ' + E.BY_ID[f].name.toLowerCase();
    });
    return l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] + ' to the tonne';
  }

  /* ---- opening a crate of munitions ---------------------------------------
   * The tonne is the unit because the hold's is. A tonne of the cheap rounds
   * fills a rack; the radar seekers take two, for the boards in their heads.
   * Either way it beats the counter: a rack of Hawks is 3,360 cr there and a
   * crate lists at about a third of that, which is what buying wholesale and
   * hauling it yourself is worth. Seekers from a licensed line are certified,
   * so nothing here opens into bootlegs or rock torpedoes. */
  var CRATES_FOR = { hawk: 1, starling: 1, goshawk: 2, osprey: 2 };
  function crateRefusal(G, what) {
    var C = global.Combat, s = G.ship, have = (s.cargo && s.cargo.munitions) || 0;
    if (what === 'defence') {
      var d = C.decoyRackSize ? C.decoyRackSize(s) : 0, k = C.sinkRackSize ? C.sinkRackSize(s) : 0;
      if (!d && !k) return 'no launcher aboard for decoys or heat sinks';
      if ((s.decoys || 0) >= d && (s.sinks || 0) >= k) return 'decoys and heat sinks are full';
      return have >= 1 ? null : 'no munitions in your hold';
    }
    var m = C.MISSILES[what], need = CRATES_FOR[what];
    if (!m || !need) return 'the crates hold nothing for that rack';
    var racks = C.rackList(s), r = racks.filter(function (x) { return x.id === what; })[0];
    if (r && r.n >= m.rack) return 'rack full';
    if (!r && racks.length >= C.rackSlots(s)) return C.rackSlots(s) ? 'no rack free' : 'this hull carries no missiles';
    return have >= need ? null : have > 0 ? 'takes ' + need + ' t and you have ' + clean(have) : 'no munitions in your hold';
  }
  function openCrate(G, what) {
    var why = crateRefusal(G, what), C = global.Combat, s = G.ship;
    if (why) return { ok: false, why: why };
    var used = what === 'defence' ? 1 : CRATES_FOR[what], out = { ok: true, used: used };
    if (what === 'defence') {
      if (C.decoyRackSize(s)) s.decoys = Math.max(s.decoys || 0, C.decoyRackSize(s));
      if (C.sinkRackSize(s)) s.sinks = Math.max(s.sinks || 0, C.sinkRackSize(s));
    } else {
      var racks = s.racks, m = C.MISSILES[what];     // crateRefusal's rackList has put them there
      var r = racks[what] || (racks[what] = { id: what, n: 0, batch: null });
      if (!s.missiles) s.missileId = what;
      r.n = m.rack;
      C.syncRacks(s);
      out.n = r.n;
    }
    s.cargo.munitions = clean(s.cargo.munitions - used);
    if (!(s.cargo.munitions > 0)) delete s.cargo.munitions;
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(s);
    return out;
  }

  var Works = {
    OWN_SHARE: OWN_SHARE, BIN_DAYS: BIN_DAYS, CRATES_FOR: CRATES_FOR,
    follow: follow, feedCost: feedCost, soldWeek: soldWeek,
    siteRefusal: siteRefusal, rolesOf: rolesOf, rate: rate, lineAt: lineAt, binRoom: binRoom,
    feedFromHold: feedFromHold, takeProduct: takeProduct, feedWords: feedWords,
    crateRefusal: crateRefusal, openCrate: openCrate
  };
  global.Works = Works;
  if (typeof module !== 'undefined' && module.exports) module.exports = Works;
})(typeof window !== 'undefined' ? window : globalThis);
