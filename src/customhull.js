/* customhull.js - a ship you designed: what she costs, and what she is
 * (2026-12-28; docs/superpowers/specs/2026-12-28-custom-hulls-design.md).
 *
 * WHAT SHE COSTS. Every room by its floor, every door, ladder, lift stop
 * and extra deck, on top of the frame, drive and tanks of her size. Each
 * part is some materials and some labour. The yard takes what you choose
 * from your hold and charges its own price for the rest; the labour is
 * always credits. The yard's price for a material is the game's base price
 * for it, so a quote does not move with the market, and bringing in what
 * you bought cheaply is worth doing.
 *
 * The numbers are set so a copy of a game ship comes out at about what
 * ships of her size sell for (test/customhull.test.js holds them to it).
 * One ship's own price cannot be matched: a Wren at 23,000 cr and a Lance at 60,000
 * have the same rooms, and what is between them is guns and thrust.
 */
(function (global) {
  'use strict';
  var SP = function () { return global.StationPlans; };

  /* What the yard asks for a tonne: Economy's base price. */
  var MATERIALS = ['alloys', 'computers', 'robotics', 'fusion', 'chemicals', 'textiles', 'rare', 'medical'];
  function matName(id) { var c = global.Economy && global.Economy.BY_ID && global.Economy.BY_ID[id]; return c ? c.name : id; }
  function matPrice(id) { var c = global.Economy && global.Economy.BY_ID && global.Economy.BY_ID[id]; return c ? c.base : 0; }

  /* Per square metre of floor: labour in credits, materials in tonnes. */
  var PLAIN = { labour: 90, alloys: 0.25 };
  var ROOM = {
    airlock: { labour: 180, alloys: 0.35, robotics: 0.05 },
    cockpit: { labour: 350, alloys: 0.3, computers: 0.25, rare: 0.05 },
    bridge: { labour: 350, alloys: 0.3, computers: 0.3 },
    reactor: { labour: 700, alloys: 0.6, fusion: 0.6, rare: 0.2 },
    reactorctl: { labour: 400, alloys: 0.3, computers: 0.4 },
    engine: { labour: 500, alloys: 0.6, robotics: 0.2, rare: 0.2 },
    lifesupport: { labour: 300, alloys: 0.3, chemicals: 0.5, robotics: 0.1 },
    quarters: { labour: 200, alloys: 0.25, textiles: 0.2 },
    cargo: { labour: 90, alloys: 0.45 },
    hangar: { labour: 90, alloys: 0.45, robotics: 0.02 },
    tram: { labour: 200, alloys: 0.4, robotics: 0.05 },
    'ship:medbay': { labour: 350, alloys: 0.25, medical: 0.4, computers: 0.1 },
    'ship:radio': { labour: 300, alloys: 0.25, computers: 0.3 },
    'ship:fleet': { labour: 300, alloys: 0.25, computers: 0.25 },
    'ship:mess': { labour: 200, alloys: 0.25, textiles: 0.1 },
    'ship:lounge': { labour: 250, alloys: 0.25, textiles: 0.3 },
    'ship:office': { labour: 180, alloys: 0.25, computers: 0.05 },
    'ship:workshop': { labour: 200, alloys: 0.35, robotics: 0.1 },
    'ship:magazine': { labour: 200, alloys: 0.6 }
  };
  /* A module room is the mounting for a fitting: trunking, coolant and a
   * console. The fitting itself is bought off the shelf as ever. */
  var MODULE = { labour: 400, alloys: 0.4, computers: 0.15, robotics: 0.1 };
  /* Each lift, stair or ladder, for every deck it joins to the next. */
  var CLIMB = {
    lift: { labour: 1500, alloys: 1, robotics: 0.6 }, cargolift: { labour: 2500, alloys: 3, robotics: 1 },
    crewelevator: { labour: 1500, alloys: 1, robotics: 0.6 }, stairs: { labour: 500, alloys: 0.8 }, ladder: { labour: 250, alloys: 0.3 }
  };
  var DOOR = { door: { labour: 250, alloys: 0.2, robotics: 0.05 }, hatch: { labour: 150, alloys: 0.15 }, airlock: { labour: 900, alloys: 0.6, robotics: 0.2 } };
  var DECK = { labour: 4000, alloys: 6 };            // each deck past the first
  var FRAME = {                                       // keel, drive, tanks and gear, by size
    S: { labour: 12000, alloys: 18, robotics: 2, rare: 4 },
    M: { labour: 26000, alloys: 48, robotics: 6, rare: 12 },
    L: { labour: 112000, alloys: 130, robotics: 18, rare: 32, fusion: 8 },
    XL: { labour: 450000, alloys: 500, robotics: 70, rare: 120, fusion: 40 }
  };

  function times(rate, k) {
    var out = { labour: 0, mats: {} };
    for (var id in rate) if (id === 'labour') out.labour = Math.round(rate.labour * k); else out.mats[id] = Math.round(rate[id] * k * 100) / 100;
    return out;
  }
  function worth(p) { var c = p.labour; for (var id in p.mats) c += p.mats[id] * matPrice(id); return Math.round(c); }

  /* What one piece costs, whether it is on the plan yet or only in hand. */
  function pieceCost(p) {
    var def = SP().PIECES[p.id], area = (p.x1 - p.x0) * (p.z1 - p.z0);
    if (!def || !SP().isWalk(p)) return times({}, 1);
    var rate = ROOM[p.id] || (def.group === 'modules' ? MODULE : PLAIN), c = times(rate, area * p.decks.length), j = CLIMB[p.id];
    if (j && p.decks.length > 1) add(c, times(j, p.decks.length - 1));
    return c;
  }
  function add(a, b) { a.labour += b.labour; for (var id in b.mats) a.mats[id] = Math.round(((a.mats[id] || 0) + b.mats[id]) * 100) / 100; return a; }
  /* A ladder is a way through the deck, kept with the doors (axis 'y'). */
  function doorCost(q) { return times(q.axis === 'y' ? CLIMB.ladder : DOOR[q.kind] || DOOR.door, 1); }

  /* The whole bill: { size, parts: [{ label, n, labour, mats, cr }], labour,
   * mats, total }. Parts of one kind share a line. */
  function cost(plan) {
    var sp = SP(), size = global.ShipPlans.sizeClass(plan).size, lines = {}, order = [], sum = times({}, 1);
    function line(key, label, c, group) {
      var l = lines[key];
      if (!l) { l = lines[key] = { label: label, group: group, n: 0, labour: 0, mats: {} }; order.push(l); }
      l.n++; add(l, c); add(sum, c);
    }
    line('frame', 'Frame, drive and tanks, size ' + size, times(FRAME[size], 1), 'frame');
    plan.pieces.forEach(function (p) { if (sp.isWalk(p)) line('p/' + p.id, sp.PIECES[p.id].label, pieceCost(p), 'rooms'); });
    plan.doors.forEach(function (q) { var y = q.axis === 'y'; line('d/' + (y ? 'ladder' : q.kind), y ? 'Ladder' : q.kind === 'airlock' ? 'Airlock door' : q.kind === 'hatch' ? 'Hatch' : 'Door', doorCost(q), 'ways'); });
    for (var i = 1; i < plan.decks.length; i++) line('deck', 'Extra deck', times(DECK, 1), 'ways');
    order.forEach(function (l) { l.cr = worth(l); });
    return { size: size, parts: order, labour: sum.labour, mats: sum.mats, total: worth(sum) };
  }

  /* The bill once `use` tonnes of each material come out of the hold:
   * { credits, taken, saved, total }. `use` is clamped to what is needed
   * and what there is, so nothing that called this can overdraw either. */
  function settle(bill, have, use) {
    var taken = {}, saved = 0;
    MATERIALS.forEach(function (id) {
      var need = bill.mats[id] || 0, want = use ? +use[id] : 0, got = have ? +have[id] : 0;
      var t = Math.min(need, want > 0 ? want : 0, got > 0 ? got : 0);
      if (t > 0) { taken[id] = t; saved += t * matPrice(id); }
    });
    saved = Math.min(bill.total - bill.labour, Math.round(saved));
    return { credits: Math.max(0, bill.total - saved), taken: taken, saved: saved, total: bill.total };
  }

  var CustomHull = { MATERIALS: MATERIALS, matName: matName, matPrice: matPrice, pieceCost: pieceCost, doorCost: doorCost, worth: worth, cost: cost, settle: settle };
  global.CustomHull = CustomHull;
  if (typeof module !== 'undefined' && module.exports) module.exports = CustomHull;
})(typeof window !== 'undefined' ? window : globalThis);
