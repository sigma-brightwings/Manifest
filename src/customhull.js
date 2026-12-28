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

  /* ---- can she be built ----------------------------------------------------
   * What stops a design being ordered, as [{ why, uid }]: everything the
   * designer's own check finds, and what a ship has to have on top of it. */
  var MAX_PIECES = 300, MAX_DECKS = 8;
  function geometryFor(dryMass) { var R = global.Render; return R && R.cockpitSpec ? R.cockpitGeometry(R.cockpitSpec({ dryMass: dryMass })) : null; }
  function problems(plan) {
    var sp = SP(), D = global.CustomDeck, out = [], size = global.ShipPlans.sizeClass(plan).size;
    function say(why, uid) { out.push({ why: why, uid: uid }); }
    if (plan.pieces.length > MAX_PIECES || plan.decks.length > MAX_DECKS) { say('a yard builds up to ' + MAX_PIECES + ' rooms on ' + MAX_DECKS + ' decks, and this is more'); return out; }
    sp.check(plan).problems.forEach(function (q) { out.push(q); });
    function count(id) { return plan.pieces.filter(function (p) { return p.id === id; }); }
    [['cockpit', 'somewhere to fly her from'], ['airlock', 'a way in']].forEach(function (r) {
      var n = count(r[0]), name = sp.PIECES[r[0]].label.toLowerCase();
      if (!n.length && r[0] !== 'airlock') say('she needs a ' + name + ' - ' + r[1]);
      if (n.length > 1 && r[0] === 'cockpit') say('she has ' + n.length + ' cockpits, and one is flown from', n[1].uid);
    });
    /* Her air is run from its own room, or from the engine controls as the
     * big hulls' is. */
    if (!count('lifesupport').length && !count('engine').length && !count('reactorctl').length) say('she needs a life support room, or engine controls to run her air from');
    if (size === 'XL') say('no yard here builds to order at size XL - the most is ' + global.ShipPlans.SIZE_TOP.L + ' m\u00B2 of floor');
    if (out.length) return out;                   // the rest is worked out from a whole ship

    var ck = count('cockpit')[0], al = count('airlock')[0], nose = D.noseBox(plan);
    if (ck.decks.length > 1) say('the cockpit is on one deck', ck.uid);
    if (al.decks.length > 1) say('the airlock is on one deck', al.uid);
    if (ck.x1 - ck.x0 < 1.3) say('the cockpit is too narrow for the way through to the glass', ck.uid);
    plan.pieces.forEach(function (p) {
      if (!sp.isWalk(p)) return;
      if (p !== ck && p.decks.indexOf(nose.deck) >= 0 && p.x0 < nose.x1 - 0.01 && p.x1 > nose.x0 + 0.01 && p.z1 > nose.z0 + 0.01) say(name(p) + ' is in front of the cockpit, where her glass nose goes', p.uid);
      p.decks.forEach(function (dk) { if (D.headroom(plan, p, dk) < D.LOW - 1e-6) say(name(p) + ' has a deck too close over it to stand up in', p.uid); });
      if (Math.min(p.x1 - p.x0, p.z1 - p.z0) < 0.9) say(name(p) + ' is too narrow to walk into - make it a metre wide or more', p.uid);
    });
    function name(p) { return p.name || sp.PIECES[p.id].label; }
    if (out.length) return out;
    var f = figures(plan), g = geometryFor(f.dryMass);
    if (!g) return out;
    var L = D.lay(plan, g), ld = L.doors.filter(function (d) { return d.id === 'lock'; });
    L.dropped.forEach(function (q) { say('the wall between ' + name(sp.byUid(plan, q.a)) + ' and ' + name(sp.byUid(plan, q.b)) + ' is too short for a door', q.a); });
    if (ld.length > 1) say('the airlock has one door into the ship, and this one has ' + ld.length, al.uid);
    if (!L.lockDoor) { say('the airlock has no door into the ship', al.uid); return out; }
    var w = D.wayOut(L.lock, L.lockDoor, D.dropOf(L), f.size);
    if (!w) { say('the airlock is too small for a ramp or a lift down - about 2 by 2.5 m does it', al.uid); return out; }
    L.rooms.forEach(function (r) {
      if (L.floor[r.deck] < L.floor[L.lock.deck] - 0.01 && r.x0 < w.x1 + 0.3 && r.x1 > w.x0 - 0.3 && r.z0 < w.hinge + 0.3 && r.z1 > w.hinge - w.run - 0.3 && r.z1 > w.foot - (w.mode === 'lift' ? 0.3 : w.run)) {
        say(r.label + ' is under the airlock, in the way of the way out', r.uid);
      }
    });
    D.starved(L).forEach(function (r) { say(r.label + ' has no wall left for its console - make it bigger, or move a door', r.uid); });
    if (out.length) return out;
    var s = D.skin(plan, g), e = sp.ENVELOPE[f.size], m = s.src.span, W = m[0] * s.fit.len, H = m[1] * s.fit.len + 1.5;
    if (s.legs < 3) say('there is no room under her for her legs clear of the way out');
    if (s.fit.len > e.d + 1 || W > e.w + 1 || H > e.h) {
      say('at ' + s.fit.len.toFixed(0) + ' m long, ' + W.toFixed(0) + ' wide and ' + H.toFixed(0) + ' high she will not fit a size ' + f.size + ' berth (' + e.d.toFixed(0) + ' by ' + e.w.toFixed(0) + ' by ' + e.h.toFixed(0) + ')');
    }
    return out;
  }

  /* ---- what she is ---------------------------------------------------------
   * Her figures, from her rooms: the middle of what ships of her size have,
   * moved by the floor she gives to engines, reactor, cargo and modules,
   * and never past the best the game sells at that size. */
  var BASE = {
    S: { dry: 0.55, kN: 1500, kNper: 50, rcs: 14, fuel: 22, hold: 24, cargo: 2, cargoMax: 64, hp: 90, slots: [1, 2, 2], top: [2, 4, 3], racks: 1, MW: 7, MWper: 0.5, fm: 10, lim: { dry: [18, 50], kN: [960, 2700], MW: [4, 10], hp: [60, 140] } },
    M: { dry: 0.48, kN: 2200, kNper: 150, rcs: 17, fuel: 32, cargo: 7, cargoMax: 180, hp: 130, slots: [1, 2, 3], top: [4, 4, 5], racks: 1, MW: 12, MWper: 0.5, fm: 18, lim: { dry: [30, 80], kN: [1750, 5550], MW: [6, 18], hp: [80, 240] } },
    L: { dry: 0.60, kN: 3500, kNper: 120, rcs: 27, fuel: 75, cargo: 10, cargoMax: 320, hp: 230, slots: [2, 4, 5], top: [4, 6, 6], racks: 2, MW: 14, MWper: 1, fm: 38, lim: { dry: [60, 150], kN: [2800, 6800], MW: [14, 34], hp: [130, 320] } }
  };
  function clamp(v, r) { return Math.max(r[0], Math.min(r[1], v)); }
  function figures(plan) {
    var sp = SP(), sc = global.ShipPlans.sizeClass(plan), size = sc.size === 'XL' ? 'L' : sc.size, B = BASE[size], area = {}, mods = { hardpoint: 0, utility: 0, internal: 0 };
    plan.pieces.forEach(function (p) {
      if (!sp.isWalk(p)) return;
      area[p.id] = (area[p.id] || 0) + (p.x1 - p.x0) * (p.z1 - p.z0) * p.decks.length;
      var t = sp.PIECES[p.id].slot; if (t in mods) mods[t]++;
    });
    function a(id) { return area[id] || 0; }
    var slots = {};
    ['hardpoint', 'utility', 'internal'].forEach(function (t, i) { slots[t] = Math.min(B.top[i], B.slots[i] + mods[t]); });
    var hold = a('cargo') + a('hangar');
    return { size: size, dryMass: Math.round(clamp(B.dry * sc.area, B.lim.dry)), thrustKN: Math.round(clamp(B.kN + B.kNper * (a('engine') + a('reactor')), B.lim.kN) / 50) * 50,
             thrusterCap: B.rcs, fuelCap: B.fuel, cargoCap: Math.round(Math.max(4, Math.min(B.cargoMax, (B.hold || 0) + B.cargo * hold))),
             hullMax: Math.round(clamp(B.hp * (0.7 + 0.3 * sc.area / (global.ShipPlans.SIZE_TOP[size] * 0.75)), B.lim.hp) / 5) * 5,
             slots: slots, rackSlots: Math.min(3, B.racks + (a('ship:magazine') ? 1 : 0)), powerMW: Math.round(clamp(B.MW + B.MWper * a('reactor'), B.lim.MW) * 2) / 2, fitMass: B.fm };
  }

  /* ---- aboard the game -----------------------------------------------------
   * A design that is built is a row of Combat.HULLS like any other ship's,
   * under an id made from the plan itself: the same plan is the same ship.
   * The row is not enumerable, so a yard does not sell her, no captain
   * flies her, and nothing that counts the fleet counts her. */
  function idOf(plan) {
    var text = SP().stringify(plan), h1 = 0x811c9dc5, h2 = 0x1b873593;
    for (var i = 0; i < text.length; i++) { var c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519) ^ (h2 >>> 13); }
    return 'own-' + ('0000000' + (h1 >>> 0).toString(16)).slice(-8) + ('0000000' + (h2 >>> 0).toString(16)).slice(-8);
  }
  function isCustom(id) { return typeof id === 'string' && /^own-[0-9a-f]{16}$/.test(id); }
  /* { ok, id } or { ok: false, why }. The plan is copied, so what is drawn
   * on it afterwards changes nothing that was built. */
  function register(plan) {
    var HL = global.Combat && global.Combat.HULLS;
    if (!HL) return { ok: false, why: 'there is no yard to build her' };
    var id = idOf(plan);
    if (Object.prototype.hasOwnProperty.call(HL, id)) return { ok: true, id: id };
    var bad = problems(plan);
    if (bad.length) return { ok: false, why: bad[0].why };
    var copy = SP().parse(SP().stringify(plan)).plan, f = figures(copy), row = { id: id, name: copy.name, price: cost(copy).total, mesh: id, design: copy, stock: [],
      blurb: 'your own design', maker: 'Built to your drawings',
      about: 'There is one of these for every time you order her. The rooms are where you put them, the plating follows the rooms, and anything you do not like about her is your own doing.' };
    for (var k in f) row[k] = f[k];
    var g = geometryFor(f.dryMass), s = global.CustomDeck.skin(copy, g);
    s.fit.id = id;
    if (!global.Render.addHull(id, s.src, s.fit)) return { ok: false, why: 'her model could not be made' };
    Object.defineProperty(HL, id, { value: row, enumerable: false, configurable: true });
    return { ok: true, id: id };
  }
  /* From a save: text, trusted for nothing (doctrine 7). Null if it is not
   * a plan a yard would have built. */
  function registerText(text) {
    if (typeof text !== 'string' || text.length > 400000) return null;
    try { var r = SP().parse(text); if (!r.ok || r.plan.kind !== 'ship') return null; var q = register(r.plan); return q.ok ? q.id : null; }
    catch (e) { return null; }
  }

  var CustomHull = { problems: problems, figures: figures, idOf: idOf, isCustom: isCustom, register: register, registerText: registerText, MATERIALS: MATERIALS, matName: matName, matPrice: matPrice, pieceCost: pieceCost, doorCost: doorCost, worth: worth, cost: cost, settle: settle };
  global.CustomHull = CustomHull;
  if (typeof module !== 'undefined' && module.exports) module.exports = CustomHull;
})(typeof window !== 'undefined' ? window : globalThis);
