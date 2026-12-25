/* fleetdesk.js - running your fleet from aboard (2026-12-24).
 *
 * Astra: "there should be a room on board any ship from which fleet
 * management can be performed", and of the hulls with no space for one:
 * "Console on small ships". Until today an order could be given in two
 * places: a yard's FLEET tab, with your own ship on a clamp, or a call on
 * the FTL radio, typed. F5's FLEET tab listed them all and moved none.
 *
 * This is what the desk knows and does; it draws nothing (screens.js
 * drawFleetScreen) and has no place of its own (shipdeck.js FLEET puts the
 * room or the console aboard, main.js openStation sits you at it).
 *
 * THE ORDERS ARE THE FLEET'S OWN. Every one goes through fleet.js, which
 * prices it, refuses it in words and flies it, so a ship sent from here and
 * a ship sent from a yard are the same ship on the same timetable. What
 * stays where the thing is, stays: selling her, taking command of her and
 * passing her crates need you on her clamp.
 *
 * AND THEY REACH AS FAR AS THIS STAR. A ship in the system you are in hears
 * you at once. One at another star does not: that is what the FTL radio is
 * for, with its own reach and its own delays, and a desk that quietly gave
 * the same order for nothing would make the radio worth nothing. So her row
 * says where she is and to use the set (`reach`). That one function is the
 * whole of the rule. */
(function (global) {
  'use strict';
  var REFRESH_MS = 1000;       // real: a quote is worked out again this often, not every frame

  function F() { return global.Fleet; }
  function now() { return global.performance ? performance.now() : Date.now(); }

  /* G.fleetUI: whose orders are up, which column the keys are in, which
   * order is picked, and the last answer. Never saved. */
  function ui(G) {
    var u = G.fleetUI || (G.fleetUI = { ship: null, col: 'ships', sel: 0, note: null });
    var l = F().list(G);
    if (!l.some(function (r) { return r.id === u.ship; })) { u.ship = l.length ? l[0].id : null; u.col = 'ships'; u.sel = 0; }
    return u;
  }
  function open(G) { var u = ui(G); u.col = 'ships'; u.sel = 0; u.note = null; u.cache = null; return u; }

  /* Why no order gets to her from here, or null when one does. */
  function reach(G, rec) {
    if (G.hyper) return 'Nothing you say gets out of slipspace. She will hear you when you arrive.';
    if (rec.star && G.here && rec.star !== G.here.id) {
      return 'She is at ' + (rec.starName || 'another star') + '. Orders to another star go by FTL radio: use the set in your radio room.';
    }
    if (!G.sys || !G.sys.byId || (!F().onStation(rec) && !G.sys.byId[rec.port])) return 'Her clamp is not in this system.';
    return null;
  }

  function span(s) { return F().fmtEta(Math.max(0, s)); }
  function good(cid) { var E = global.Economy; return ((E && E.BY_ID && E.BY_ID[cid] && E.BY_ID[cid].name) || cid).toLowerCase(); }
  function said(rec, text) { var p = F().pilotOf(rec); return (p ? p.name : rec.name) + ': "' + text + '"'; }

  /* What you can tell her now: [{ id, head, label, detail, ok, go }], best
   * first, or one row with `ok` false that says why there is nothing.
   * `head` starts a group. */
  function orders(G, rec, t) {
    var Fl = F(), out = [], no = reach(G, rec);
    function why(text) { return [{ id: 'none', label: 'NO ORDERS', detail: text, ok: false }]; }
    if (no) return why(no);
    if (rec.trade) {
      var TF = global.TradingFirm, c = TF && TF.contractFor ? TF.contractFor(G, rec) : null;
      return why('She trades for ' + (c ? c.firmShort : 'a trading house') + ' and takes their orders. Stand her down at their office first.');
    }
    /* Holding station where you called her to ("come to me", fleet.js), she
     * is not under way: she can be sent on from there. */
    var holding = Fl.onStation(rec);
    if (rec.order && !holding) return why('She is under way for ' + rec.order.toName + (rec.order.meet ? ', there in ' : ', alongside in ') + span(Fl.eta(rec, t)) + '. She takes a new order when she is in.');
    if (rec.work) {
      if (rec.work.stopAfter !== undefined) return why('She is standing down after this run, home in ' + span(Fl.workArrival(rec.work, rec.work.stopAfter) - t) + '.');
      return [{ id: 'recall', head: 'WORK', label: 'RECALL HER', ok: true,
                detail: 'she finishes the run she is on and stays at ' + rec.work.portName,
                go: function (t1) {
                  var r = Fl.recall(G, rec, t1);
                  return r.ok ? { ok: true, text: said(rec, 'Standing down after this run. Home in ' + span(r.at - t1) + '.') } : r;
                } }];
    }
    var ports = (G.sys.ports || []).filter(function (p) { return holding || p.id !== rec.port; });
    var first = ports.length ? Fl.canOrder(G, rec, G.sys, ports[0].id) : { ok: false, why: 'there is nowhere else to send her' };
    /* SEND HER. Where you are docked comes first, since that is the order
     * most often wanted from a ship's own deck, then the soonest. */
    if (first.ok) {
      ports.map(function (p) { return { p: p, q: Fl.quote(G, rec, G.sys, p.id) }; })
        .filter(function (x) { return x.q.ok || x.q.fuel; })
        .sort(function (a, b) {
          var ha = a.p.id === G.ship.docked, hb = b.p.id === G.ship.docked;
          return ha !== hb ? (ha ? -1 : 1) : a.q.ok !== b.q.ok ? (a.q.ok ? -1 : 1) : a.q.cruise - b.q.cruise;
        })
        .forEach(function (x, i) {
          out.push({ id: 'send:' + x.p.id, head: i ? null : 'SEND HER TO', label: x.p.name + (x.p.id === G.ship.docked ? '  (you are here)' : ''), ok: !!x.q.ok,
                     detail: x.q.ok ? span(x.q.cruise) + ', ' + x.q.fuel.toFixed(1) + ' t of reaction mass' : x.q.why,
                     go: function (t1) {
                       var r = Fl.order(G, rec, G.sys, x.p.id, t1);
                       return r.ok ? { ok: true, text: said(rec, 'Making for ' + x.p.name + '. Alongside in ' + span(r.arriveAt - t1) + '.') } : r;
                     } });
        });
    } else out.push({ id: 'nosend', head: 'SEND HER TO', label: 'NOWHERE', detail: first.why, ok: false });
    /* PUT HER TO WORK: the giants and rings of this system, best paid
     * first, as the yard lists them. One reason for all of them is said
     * once. */
    if (holding) {
      out.push({ id: 'nowork', head: 'PUT HER TO WORK', label: 'NOT FROM HERE', detail: 'She works out of a port. Send her to one first.', ok: false });
      return out;
    }
    var sites = Fl.workSites ? Fl.workSites(G.sys) : [], E = global.Economy, home = G.sys.byId[rec.port], whys = {}, okd = [];
    sites.forEach(function (st) {
      var p = Fl.planWork(G, rec, G.sys, st.body.id, 'sell', st.kind);
      if (!p.ok) { whys[p.why] = 1; return; }
      var v = 0;
      Fl.loadOf(p).forEach(function (l) { var b = E ? E.price(home, l.cid, t) : null; v += l.qty * (b && b.sell !== null ? b.sell : 0); });
      okd.push({ st: st, p: p, day: Math.round(v * 86400 / p.period) });
    });
    okd.sort(function (a, b) { return b.day - a.day; });
    okd.forEach(function (x, i) {
      var cut = x.st.kind === 'cut', what = Fl.loadOf(x.p).map(function (l) { return good(l.cid); }).join(', ');
      var name = (cut ? 'Cut ' + x.st.body.name + '\'s ring' : 'Skim ' + x.st.body.name);
      ['sell', 'keep'].forEach(function (mode) {
        out.push({ id: 'work:' + x.st.kind + ':' + x.st.body.id + ':' + mode, head: !i && mode === 'sell' ? 'PUT HER TO WORK' : null, ok: true,
                   label: name + (mode === 'sell' ? ', sell at ' + x.p.portName : ', keep one load'),
                   detail: mode === 'sell' ? x.p.tonnes + ' t of ' + what + ' a run, about ' + x.day.toLocaleString('en-US') + ' cr a day'
                                           : x.p.tonnes + ' t of ' + what + ', home in ' + span(2 * x.p.cruise + x.p.lay),
                   go: function (t1) {
                     var r = Fl.startWork(G, rec, G.sys, x.st.body.id, mode, t1, x.st.kind);
                     return r.ok ? { ok: true, text: said(rec, 'Away to ' + x.st.body.name + '. First load home in ' + span(Fl.workArrival(r.work, 0) - t1) + '.') } : r;
                   } });
      });
    });
    if (sites.length && !okd.length) out.push({ id: 'nowork', head: 'PUT HER TO WORK', label: 'NOTHING FOR HER', detail: Object.keys(whys)[0], ok: false });
    return out;
  }

  /* The picked ship's orders, worked out at most once a second. */
  function current(G, t) {
    var u = ui(G), rec = u.ship ? F().byId(G, u.ship) : null;
    if (!rec) return [];
    var key = [rec.id, rec.port, !!rec.order, !!(rec.order && rec.order.on), !!rec.work, rec.work && rec.work.stopAfter, !!rec.trade, G.ship.docked, G.here && G.here.id, !!G.hyper].join('|');
    if (!u.cache || u.cache.key !== key || now() - u.cache.at > REFRESH_MS || now() < u.cache.at) u.cache = { key: key, at: now(), list: orders(G, rec, t) };
    u.sel = Math.max(0, Math.min(u.sel, u.cache.list.length - 1));
    return u.cache.list;
  }

  function pick(G, id) { var u = ui(G); if (u.ship !== id) { u.ship = id; u.sel = 0; u.cache = null; u.note = null; } }
  /* Give order `i` to the picked ship. The answer is hers, or the reason. */
  function give(G, i, t) {
    var u = ui(G), o = current(G, t)[i];
    if (!o) return null;
    var r = o.go ? o.go(t) : { ok: false, why: o.detail };
    u.note = { ok: r.ok, text: r.ok ? r.text : r.why };
    if (r.ok) { u.col = 'ships'; u.sel = 0; }
    u.cache = null;
    return u.note;
  }

  /* The keys, `k` lower case. True for one it used. */
  function key(G, k, t) {
    var u = ui(G), l = F().list(G), n = current(G, t).length;
    var d = k === 'arrowup' || k === 'w' ? -1 : k === 'arrowdown' || k === 's' ? 1 : 0;
    if (d) {
      if (!l.length) return true;
      if (u.col === 'orders') { u.sel = (u.sel + d + n) % n; return true; }
      var i = l.map(function (r) { return r.id; }).indexOf(u.ship);
      pick(G, l[(i + d + l.length) % l.length].id);
      return true;
    }
    if (k === 'arrowright' || k === 'd') { if (n) u.col = 'orders'; return true; }
    if (k === 'arrowleft' || k === 'a') { u.col = 'ships'; return true; }
    if (k === 'enter') {
      if (!n) return true;
      if (u.col === 'ships') u.col = 'orders'; else give(G, u.sel, t);
      return true;
    }
    return false;
  }

  /* Where aboard her the fleet is run from, for the F5 tab: words, and
   * whether it is at the pilot's hand. */
  function where(plan) {
    var f = plan && plan.fleet;
    if (!f) return null;
    if (f.cockpit) return { hand: true, text: 'the fleet console, beside your seat' };
    var r = plan.rooms.filter(function (q) { return q.id === f.room; })[0];
    var dk = r && plan.decks && plan.deckName && plan.deckName[r.deck];
    return { hand: false, text: (f.shared ? 'the science and fleet station (Tab there)' : 'the fleet room') + (dk ? ', ' + dk : '') };
  }

  var api = { ui: ui, open: open, reach: reach, orders: orders, current: current, pick: pick, give: give, key: key, where: where };
  global.FleetDesk = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
