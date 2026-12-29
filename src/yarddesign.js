/* Ordering a ship of your own design at a shipyard (2026-12-28).
 *
 * The rules, with nothing drawn here (designerui.js draws the sheet):
 *
 *   - Only a shipyard takes the order, on the terms it takes any other
 *     (Combat.lienRefusal), and only for a design with nothing wrong with
 *     it (CustomHull.problems).
 *   - The bill is CustomHull.cost: materials and labour. Materials you hold
 *     can go in place of what they are worth; labour is always credits.
 *   - Only what is yours to give: tonnes a contract has bonded to it stay in
 *     the hold, and so does anything stolen.
 *   - She goes on the slip as an ordinary order (Combat.deliverOrders hands
 *     her over) and comes bare but for what every hull has.
 *
 * The designer runs over the career that opened it. Whoever was on foot is
 * put back where they stood when it closes, and the drawing is kept. */
(function (global) {
  'use strict';
  var CH = function () { return global.CustomHull; };
  var DAY = 86400;

  function portOf(G) { var s = G && G.ship; return (s && s.docked && G.sys && G.sys.byId && G.sys.byId[s.docked]) || null; }

  /* Why no design can be ordered here at all, or null. */
  function refusal(G) {
    var C = global.Combat, port = portOf(G);
    if (!port || !C || !C.isShipyard(port)) return 'only a shipyard builds to order';
    return C.lienRefusal(G);
  }

  /* Tonnes of one material you could hand over: held, less what a contract
   * has a claim on, less what is stolen. */
  function spare(G, id) {
    var s = G.ship, held = +((s.cargo || {})[id]) || 0, M = global.Missions;
    var free = M && M.sellableTonnes ? M.sellableTonnes(G, id, held) : held;
    return Math.max(0, Math.min(free, held - (+((s.hot || {})[id]) || 0)));
  }
  function holds(G) { var h = {}; CH().MATERIALS.forEach(function (id) { h[id] = spare(G, id); }); return h; }

  /* The sheet: { ok, why, bill, have, pay, days }. `use` is tonnes of each
   * material you mean to hand over. `known` is her list of problems when the
   * caller has just worked it out, since the screen asks every frame. */
  function quote(G, plan, use, known) {
    var why = refusal(G), out = { ok: false, why: why, bill: null, have: holds(G), pay: null, days: 0 };
    if (!plan || !plan.pieces.length) { out.why = why || 'nothing drawn yet'; return out; }
    out.bill = CH().cost(plan);
    out.pay = CH().settle(out.bill, out.have, use);
    out.days = global.Combat.BUILD_DAYS[out.bill.size] || 0;
    if (!out.why) {
      var bad = known || CH().problems(plan);
      if (bad.length) out.why = bad[0].why;
      else if ((G.ship.credits || 0) < out.pay.credits) out.why = 'you are ' + Math.ceil(out.pay.credits - (G.ship.credits || 0)) + ' cr short';
    }
    out.ok = !out.why;
    return out;
  }

  /* Pay for her and put her on the slip. Everything is asked again here: the
   * sheet on the screen is only what was true when it was drawn. */
  function place(G, plan, use) {
    var q = quote(G, plan, use);
    if (!q.ok) return { ok: false, why: q.why };
    var r = CH().register(plan);
    if (!r.ok) return { ok: false, why: r.why };
    var s = G.ship, port = portOf(G), t = G.t || 0, E = global.Economy;
    for (var id in q.pay.taken) {
      var tonnes = q.pay.taken[id];
      /* What that cargo cost you goes with it, as in a sale. */
      if (E && E.costSell) E.costSell(s, id, tonnes, global.Missions ? global.Missions.sellableTonnes(G, id, s.cargo[id]) : s.cargo[id]);
      s.cargo[id] -= tonnes;
      if (s.cargo[id] <= 1e-9) delete s.cargo[id];
    }
    s.credits -= q.pay.credits;
    if (global.Missions && global.Missions.patronage && q.pay.credits > 0) global.Missions.patronage(G, port, q.pay.credits, 'build');
    if (!G.orders) G.orders = [];
    var o = {
      id: 'yo' + Math.round(t) + '-' + r.id + '-' + G.orders.length, hullId: r.id, fit: {}, name: null, paint: null, livery: null, look: 0, liveryFaction: null,
      port: port.id, portName: port.name || null, star: G.here ? G.here.id : null, starName: G.here ? G.here.name : null,
      placed: t, due: t + q.days * DAY, paid: q.pay.credits
    };
    G.orders.push(o);
    if (global.Sim && global.Sim.refreshShip) global.Sim.refreshShip(s);
    return { ok: true, order: o, days: q.days, cost: q.pay.credits, taken: q.pay.taken };
  }

  /* ---- the designer, over a career ------------------------------------------ */
  function open(G) {
    var why = refusal(G), D = global.Designer;
    if (why || !D) return { ok: false, why: why || 'the designer is not loaded' };
    var back = G.walk || null;
    G.walk = null;
    D.open(G, 'ship', null);
    var d = G.designer;
    d.yard = { back: back, use: {}, port: portOf(G).name || 'the yard' };
    var kept = G.yardDraft ? global.StationPlans.parse(G.yardDraft) : null;
    if (kept && kept.ok && kept.plan.kind === 'ship' && kept.plan.pieces.length) D.resume(G, kept.plan);
    else D.openList(G);
    return { ok: true };
  }
  function leave(G) {
    var d = G.designer;
    if (!d || !d.yard) return;
    G.yardDraft = d.plan.pieces.length ? global.StationPlans.stringify(d.plan) : null;
    G.walk = d.yard.back;
    global.Designer.close(G);
  }

  /* ---- saves ------------------------------------------------------------------
   * A design is saved as its drawing, once, for every ship of it you own or
   * have ordered; her figures and her shape are worked out again on load. */
  function eachRef(ship, fleet, orders, fn) {
    [ship].concat(Array.isArray(fleet) ? fleet : [], Array.isArray(orders) ? orders : []).forEach(function (r) {
      if (r && typeof r === 'object' && CH().isCustom(r.hullId)) fn(r);
    });
  }
  function pack(G) {
    var out = {}, HL = global.Combat.HULLS;
    eachRef(G.ship, G.fleet, G.orders, function (r) {
      var h = Object.prototype.hasOwnProperty.call(HL, r.hullId) ? HL[r.hullId] : null;
      if (h && h.design && !out[r.hullId]) out[r.hullId] = { size: h.size, plan: global.StationPlans.stringify(h.design) };
    });
    return out;
  }
  /* From a save, before anything asks what hull a ship is. The save is text
   * anybody could have edited: a drawing a yard would not build is not built,
   * and the ships of it come back as a stock hull of that size, so a career
   * is never lost to one. Returns how many ships that was. */
  var STAND_IN = { S: 'talon', M: 'mule', L: 'longhaul' };
  function unpack(designs, ship, fleet, orders) {
    var made = {}, lost = 0, all = designs && typeof designs === 'object' && !Array.isArray(designs) ? designs : {};
    eachRef(ship, fleet, orders, function (r) {
      var id = r.hullId, d = Object.prototype.hasOwnProperty.call(all, id) ? all[id] : null;
      if (!Object.prototype.hasOwnProperty.call(made, id)) made[id] = d && typeof d === 'object' ? CH().registerText(d.plan) : null;
      if (made[id]) { r.hullId = made[id]; return; }
      var size = d && typeof d === 'object' && Object.prototype.hasOwnProperty.call(STAND_IN, d.size) ? d.size : 'S';
      r.hullId = STAND_IN[size];
      lost++;
    });
    return lost;
  }

  var YardDesign = { refusal: refusal, spare: spare, quote: quote, place: place, open: open, leave: leave, pack: pack, unpack: unpack };
  global.YardDesign = YardDesign;
  if (typeof module !== 'undefined' && module.exports) module.exports = YardDesign;
})(typeof window !== 'undefined' ? window : globalThis);
