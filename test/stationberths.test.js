/* THE STATION'S OWN BERTHS, ON FOOT (2026-12-21).
 *
 * Astra: "do not spawn a walkable berth around the ship once it lands;
 * station berths should already be walkable and with either an elevator
 * or sliding door access the rest of the station. Berths should be
 * labeled with whose ship is docked there, or if it is empty, when on
 * foot. Ship ID number, and the name of the captain."
 *
 * What is held here, on the whole game booted headless at real station
 * art (the trick in autodockgate.test.js: the library loaded before the
 * harness, whose stubbed `document` would otherwise leave every station
 * the unmodelled hall):
 *   - a port has as many berths on foot as it has berths, in its order,
 *     and you are in the one you were cleared to;
 *   - the building does not depend on who is in it: the same rooms with
 *     you in another berth, and with the timetable hours on;
 *   - every berth says who is in it - ID and captain - or that it is
 *     empty, on its sign, its title and its lift panel;
 *   - a berth is shut off by a sliding door that opens for you, and you
 *     can walk from your ramp to the concourse through it;
 *   - the lift takes you from a berth to the lobby and back to any berth;
 *   - no hull stands through a wall or off its stand, and a stranger's
 *     hull is solid;
 *   - the deck without a port to ask (the old list) is untouched;
 *   - the stand over a lift is gone while the lift runs (2026-12-23). */
global.window = global;
require('../src/ports.js');
['spine-m', 'ring-m', 'yard-m'].forEach(function (id) { if (global.PortLib && global.PortLib[id]) global.PortGeo.load(id); });
var H = require('./headless-boot.js');
var G = H.G, Sim = global.Sim, Render = global.Render, Walk = global.Walk, Gen = global.Gen;

var failed = 0;
function ok(c, msg) { console.log((c ? 'ok   ' : 'FAIL ') + msg); if (!c) failed++; }

H.start('kawartha');
for (var i = 0; i < 3; i++) H.frame(16);

function portOf(model) { return G.sys.ports.filter(function (p) { return Render.portModelFor(p) === model; })[0]; }
function stepOut(port) {
  G.walk = null; G.aboard = null;
  Sim.dockShip(G.ship, port, G.sys, G.t);
  G.startWalk();
  return G.walk && G.walk.plan;
}
function shape(plan) {
  return plan.rooms.map(function (r) { return [r.id, r.kind, r.x0, r.x1, r.z0, r.z1, r.y1].map(function (v) { return typeof v === 'number' ? v.toFixed(3) : v; }).join(','); }).join(';') +
         '|' + plan.doors.length + '|' + Object.keys(plan.dress || {}).map(function (k) { return k + ':' + plan.dress[k].length; }).join(',');
}
/* Walk the deck's own graph, room to room through its doors, opening the
 * sliding ones as a walker would: is `to` reached from `from`? */
function reach(plan, from, to) {
  var seen = {}, q = [from];
  seen[from] = true;
  while (q.length) {
    var id = q.shift();
    if (id === to) return true;
    plan.doors.forEach(function (d) {
      var nx = d.a === id ? d.b : d.b === id ? d.a : null;
      if (nx && !seen[nx]) { seen[nx] = true; q.push(nx); }
    });
  }
  return false;
}

var checked = 0;
['spine-m', 'ring-m', 'yard-m'].forEach(function (model) {
  var port = portOf(model);
  if (!port) { console.log('skip ' + model + ': no such port in kawartha'); return; }
  checked++;
  var plan = stepOut(port), cap = Sim.berthCapacity(port), tag = port.name + ' (' + model + '): ';
  ok(!!(plan && plan.bays), tag + 'the deck is built on the port\'s own berths');
  if (!plan || !plan.bays) return;
  ok(plan.bays.length === cap, tag + cap + ' berths in port, ' + plan.bays.length + ' on foot');
  var mine = (G.ship.dockOffset && G.ship.dockOffset.berth) || 0;
  ok(plan.mineAt === mine % cap, tag + 'you are in berth ' + (plan.mineAt + 1) + ', the one the port gave you');
  var mb = plan.bays[plan.mineAt];
  ok(mb.occ && mb.occ.kind === 'mine' && mb.label.indexOf(G.ship.reg) > 0, tag + 'your berth is signed with your ID  -  ' + mb.label);
  /* An L berth has no air in it (docktube.test.js): you come out of the tube on
   * the spine's side of its door, the lifts let you out there, and the door
   * opens for nobody. */
  var vac = mb.bay.airless, spine = plan.rooms.filter(function (q) { return q.id === 'spine'; })[0];
  var foot = function (br) {
    var in0 = Walk.roomAt(plan, G.walk.x, G.walk.z), up0 = Walk.standable(plan, G.walk.x, G.walk.z);
    return up0 && (br.bay.airless ? in0 === spine && Math.hypot(G.walk.x - br.door.at, G.walk.z - (br.door.z0 + br.door.z1) / 2) < 3 : in0 === br);
  };
  ok(foot(mb), tag + (vac ? 'you step out of the tube, at its door' : 'you step out standing in it'));

  /* Every berth says who, or that nobody. */
  var bad = plan.bays.filter(function (br) {
    var n = 'Berth ' + (br.index + 1);
    if (br.label.indexOf(n) !== 0 || !br.sign || br.sign.lines[0] !== 'BERTH ' + (br.index + 1)) return true;
    if (!br.occ) return !/empty$/.test(br.label) || br.sign.lines[1] !== 'EMPTY' || !/empty$/.test(br.callItem.label);
    return !br.occ.reg || br.label.indexOf(br.occ.reg) < 0 || br.sign.lines.length < 3 || br.sign.lines[1] !== br.occ.reg ||
           (br.occ.kind === 'other' && !(br.occ.captain && br.label.indexOf(br.occ.captain) > 0));
  });
  ok(bad.length === 0, tag + 'every berth is labelled with a ship\'s ID and her captain, or as empty' +
     (bad.length ? '  -  not: ' + bad.map(function (b) { return b.label; }).join(' / ') : ''));
  var others = plan.bays.filter(function (br) { return br.occ && br.occ.kind === 'other'; });
  var inPort = Sim.berthOccupants(port, G.sys, G.t).filter(function (o) { return o.route; });
  ok(others.length <= inPort.length && (inPort.length === 0 || others.length > 0 || cap <= 1),
     tag + others.length + ' of the ' + inPort.length + ' ships the timetable has in are in a berth of their own');
  var names = {};
  ok(others.every(function (br) { var k = br.occ.reg; if (names[k]) return false; names[k] = true; return true; }), tag + 'no ship is in two berths');

  /* Hulls on their stands, stands on their floors, strangers solid. */
  var off = plan.bays.filter(function (br) {
    var s = br.stand;
    /* A stand the station's own plate is too small for is CUT to it (the
     * heavy berth's: a 200 m hull overhangs a 110 m plate at the real
     * berth too), and says so; every other stand is inside its bay. */
    if (!(br.bay && br.bay.cut) && (s[0] < br.x0 - 0.01 || s[2] > br.x1 + 0.01 || s[1] < br.z0 - 0.01 || s[3] > br.z1 + 0.01)) return true;
    var b = br.block;
    return !!(b && (b[0] < s[0] - 0.01 || b[2] > s[2] + 0.01 || b[1] < s[1] - 0.01 || b[3] > s[3] + 0.01));
  });
  ok(off.length === 0, tag + 'every stand is inside its bay (or cut to the station\'s plate) and every hull inside its stand');
  if (others.length) {
    var ob = others[0], bx = ob.block;
    ok(!Walk.standable(plan, (bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2), tag + 'a stranger\'s hull is solid where it stands');
    var hi = ob.hatchItem;
    ok(hi.kind === 'other' && !hi.silent && Walk.standable(plan, hi.x + (ob.side < 0 ? 1.4 : -1.4), hi.z), tag + 'and there is somewhere to stand astern of her to board');
  }

  /* THE BAY IS THE STATION'S OWN (2026-12-21, Astra: "These berths spawn
   * in around the ship once it is moved on rail to its destination").
   * The deck no longer brings a room: a bay is the model's stand, the
   * plate inside its kerb, with a lock stood on it. */
  var role = Render.portModelFor(port);
  var plated = 0;
  var noPlate = plan.bays.filter(function (br) {
    var st = (Render.berthDressing(role, br.index, port.radius || 1) || {}).stand, P = br.bay && br.bay.plate;
    /* A berth the model gives no square stand has a gangway laid from its
     * lock to the ship instead. The ring's heavy bay was the one that did,
     * for want of a stand that lay flat (2026-12-23): none of these does now. */
    if (!P) return !(br.gangway && br.gangway.length);
    plated++;
    /* The dressing is in the model's units (station radii); the deck
     * is in metres. A stand lies either way round to her nose. */
    var km = (port.radius || 1) * 1000, big = st && Math.max(st.a, st.b) * km, small = st && Math.min(st.a, st.b) * km;
    return !(st && P.x > 10 && P.z > 10 && Math.max(P.x, P.z) <= big && Math.min(P.x, P.z) <= small && br.bay.gate > 0 && (br.bay.way ? br.bay.gate > P.x : br.bay.gate < Math.max(P.x, P.z)));
  });
  ok(noPlate.length === 0 && plated === cap, tag + plated + ' of ' + cap + ' bays are the plate of the station\'s own stand, inside its kerb, with room on it for the lock');
  ok(plan.bays.every(function (br) {
    var gw = !br.bay.plate && br.gangway[0];
    return gw ? G.bayFloorOk(plan, br.index, (gw[0] + gw[2]) / 2, (gw[1] + gw[3]) / 2) : G.bayFloorOk(plan, br.index, (br.x0 + br.x1) / 2, (br.z0 + br.z1) / 2);
  }), tag + 'and plate and gangway are floor');
  /* Where the deck's bay is stood on the station. Yours is stood by her
   * own hull (her ramp must meet it); any other by the berth's point.
   * Asked both ways of your own berth, they must be the same place, or
   * every other berth's lock is somewhere its ship is not. */
  var T = mb.park, Mk = Render.M, V = global.V;
  var parkOf = function (F) { return V.add(F.pos, V.scale(V.add(V.scale(F.right, T.X0), V.scale(F.fwd, T.Z0)), Mk)); };
  var Fa = G.bayFrame(plan, plan.mineAt), keepMine = plan.mineAt;
  plan.mineAt = -1;
  var Fb = G.bayFrame(plan, keepMine);
  plan.mineAt = keepMine;
  var gapM = Fa && Fb ? V.len(V.sub(parkOf(Fa), parkOf(Fb))) / Mk : Infinity;
  ok(Fa && Fb && Fa !== Fb && gapM < 0.05 && V.dot(Fa.up, Fb.up) > 0.9999 && V.dot(Fa.fwd, Fb.fwd) > 0.9999,
     tag + 'the bay stands where her hull says and where the berth says: ' + gapM.toFixed(3) + ' m apart');
  var vw = G.bayView(plan);
  ok(vw.k === plan.mineAt && (vac ? !vw.inBay && !vw.world : vw.inBay && vw.world), tag + (vac ? 'none of the bay is in view past its shut door' : 'stood in your bay, the view is stood on your berth with the station in it'));
  /* What is drawn of a bay is its fittings, not a room; and the deck
   * behind the doors is drawn without the bays. */
  var fit = Walk.bayMesh(plan, plan.mineAt), inner = Walk.meshFor(plan, 'interior'), whole = Walk.meshFor(plan);
  ok(fit && fit.f.length > 0 && fit.f.length < 400 && Walk.bayMesh(plan, plan.mineAt) === fit, tag + 'a bay\'s own mesh is its lock and fittings (' + fit.f.length + ' faces), built once');
  ok(inner.f.length > 0 && inner.f.length < whole.f.length, tag + 'the deck behind the doors is drawn without the bays');
  ok(Walk.liveMesh(plan, plan.mineAt).f.length > 0 && Walk.liveMesh(plan, 'interior').f.length > 0, tag + 'each bay carries its own sign and door, and the spine its side of them');

  /* The doors. */
  ok(plan.bays.every(function (br) { return br.door && br.door.slide && br.door.shut; }), tag + 'every berth is behind a sliding door, shut');
  var d = mb.door, dz = (d.z0 + d.z1) / 2, into = mb.side < 0 ? -1 : 1;
  ok(!Walk.standable(plan, d.at, dz), tag + 'a shut door is a wall');
  G.walk.x = d.at + into * 1.5; G.walk.z = dz;
  for (i = 0; i < 40; i++) Walk.updateDoors(plan, G.walk, 0.05, {});
  ok(vac ? d.shut && d.open === 0 : !d.shut && d.open === 1 && Walk.standable(plan, d.at, dz), tag + (vac ? 'it stays shut on a berth with no air in it' : 'it opens for you, and is a way through'));
  var far = plan.bays.filter(function (br) { return br !== mb; })[0];
  ok(!far || far.door.shut, tag + 'and nobody else\'s opens with it');
  var panes = Walk.doorPanes(plan);
  /* A station with its own walk has stairs behind the door, not a lift's car
   * (stationwalks.js, 2027-01-02), and the bay is seen up them. */
  var lifted = mb.bay.link === 'lift' && !plan.shape;
  ok(vac || lifted ? !(panes && panes.f.length) : panes && panes.f.length > 0, tag + (vac ? 'so there is no pane to see it through' : lifted ? 'it opens on a lift\'s car, so the bay is not seen through it from the corridor' : 'the open doorway is a pane the bay is seen through from the corridor'));
  G.walk.x = 0; G.walk.z = dz + 12;
  for (i = 0; i < 40; i++) Walk.updateDoors(plan, G.walk, 0.05, {});
  ok(d.shut && d.open === 0, tag + 'it shuts behind you');
  ok(!Walk.doorPanes(plan), tag + 'and with every door shut nothing of a bay shows in the corridor');
  var vs = G.bayView(plan);
  ok(!vs.inBay && !vs.world, tag + 'so none of the station outside is drawn from there');
  ok(reach(plan, mb.id, 'concourse') && reach(plan, mb.id, 'lifts'), tag + 'your berth connects to the concourse and to the berth lifts');

  /* The lift: out of your bay to the lobby, and into another berth. */
  G.walk.x = mb.liftItem.arrive.x; G.walk.z = mb.liftItem.arrive.z;
  G.walk.near = mb.liftItem;
  G.useNear();
  ok(G.walk.ride && G.walk.ride.kind === 'berthlift', tag + 'E at the panel in your bay calls the lift');
  for (i = 0; i < 80 && G.walk.ride; i++) H.frame(50);
  ok(!G.walk.ride && Walk.roomAt(plan, G.walk.x, G.walk.z) === plan.lobby, tag + 'and it lets you out in the lobby off the cargo hall');
  var dest = plan.bays[(plan.mineAt + 1) % cap];
  G.walk.near = dest.callItem;
  G.useNear();
  for (i = 0; i < 80 && G.walk.ride; i++) H.frame(50);
  ok(foot(dest), tag + 'the lobby\'s panel for berth ' + (dest.index + 1) + ' takes you into it, on your feet');

  /* THE BUILDING IS THE PORT'S. In another berth, hours later, with
   * other ships in: the same rooms, plate for plate. */
  var before = shape(plan), labels = plan.bays.map(function (b) { return b.label; }).join('|');
  var bays0 = JSON.stringify(G.walkBerths(port, -1, null));
  G.t += 9 * 3600;
  var bays1 = JSON.stringify(G.walkBerths(port, -1, null));
  ok(bays0 === bays1, tag + 'the port\'s berths measure the same nine hours on');
  /* THE HALL ROUND YOU IS DRAWN (2026-12-26). A docked view is cut down to
   * the compartment your ship is in. Stood in another berth that is a hall
   * somewhere else in the station, and this one was a lit stand in black. */
  var walkX = G.walk.x, walkZ = G.walk.z, halls = 0, dark = [];
  var ownHall = Render.berthStandIn && Render.berthStandIn(model, plan.mineAt) ? null : plan.mineAt;
  plan.bays.forEach(function (br) {
    G.walk.x = (br.x0 + br.x1) / 2; G.walk.z = (br.z0 + br.z1) / 2;
    var v = G.bayView(plan);
    if (!v.inBay || !v.world) return;
    halls++;
    if (G.shipSection(port) !== (br.index === plan.mineAt ? ownHall : null)) dark.push(br.index + 1);
  });
  G.walk.x = walkX; G.walk.z = walkZ;
  ok(halls > 1 && !dark.length, tag + 'your own hall is drawn in your berth, and the whole hull on foot in any other (' + halls + ' berths)' + (dark.length ? ', not in ' + dark.join(' ') : ''));
  /* ...and in another hull of yours (which is also what makes main.js
   * build the deck again rather than hand back the one it kept). */
  var was = G.ship.hullId;
  G.ship.hullId = was === 'mule' ? 'trader' : 'mule';
  var plan2 = stepOut(port);
  ok(plan2 !== plan && shape(plan2) === before, tag + 'and the deck is the same building with a ' + G.ship.hullId + ' in your berth and ' +
     (plan2.bays.map(function (b) { return b.label; }).join('|') === labels ? 'the same ships' : 'different ships') + ' in the others');
  G.ship.hullId = was;
  /* A ship that sails takes her name off the sign and nothing else. */
  var tk = plan2.bays.filter(function (br) { return br.occ && br.occ.kind === 'other'; })[0];
  if (tk) {
    var meshBefore = Walk.meshFor(plan2);
    Walk.setBerth(plan2, tk.index, null);
    ok(/empty$/.test(tk.label) && !tk.block && tk.hatchItem.silent && Walk.meshFor(plan2) === meshBefore, tag + 'a berth emptied says EMPTY, is clear to walk, and the deck is not rebuilt');
    ok(Walk.liveMesh(plan2).f.length > 0, tag + 'the signs and door leaves are their own mesh');
  }
});
ok(checked >= 2, 'checked at ' + checked + ' modelled stations');

/* ---- THE WAY IN (2026-12-31): A COVERED WALKWAY, OR A LIFT -----------------
 * The way to the concourse was a shed alone in the middle of the bay with
 * the whole station behind its door. Astra's design: a walkway to the station
 * and a lift, both. Every berth with air in it has one
 * or the other; a walkway ends at the station's own wall, and its floor is
 * the plate, the walkway and nothing beside it. */
(function () {
  H.start('var-1');
  for (var i = 0; i < 3; i++) H.frame(16);
  var port = portOf('spine-m'), plan = port && stepOut(port);
  ok(!!(plan && plan.bays), 'var-1 has a spine to walk');
  if (!plan || !plan.bays) return;
  var air = plan.bays.filter(function (b) { return !b.bay.airless; }), ways = air.filter(function (b) { return b.bay.way; });
  ok(air.every(function (b) { return b.bay.link === 'lift' || (b.bay.link === 'walkway' && b.bay.way); }) && ways.length > 0,
     'every berth with air in it has a lift or a walkway (' + ways.length + ' walkways of ' + air.length + ')');
  var bad = [];
  ways.forEach(function (b) {
    var T = b.park, sx = b.bay.gateDir[0], w = b.bay.way, G0 = b.bay.gate;
    var at = function (u, v) { var q = Walk.hangarToStation(T, sx * u, w.z + v); return G.bayFloorOk(plan, b.index, q.x, q.z); };
    var mid = (w.x + G0) / 2, d = Walk.hangarToStation(T, sx * G0, w.z);
    if (!at(0, 0) || !at(w.x, 0) || !at(mid, 0) || !at(mid, 1.2) || !at(G0 - 1, 3)) bad.push(b.index + ' has a gap in its floor');
    if (at(mid, w.half + 0.5) || at(mid, -w.half - 0.5) || at(w.x + 0.5, 5)) bad.push(b.index + ' has floor off its walkway');
    if (Math.abs(d.x - b.door.at) > 0.01 || Math.abs(d.z - (b.door.z0 + b.door.z1) / 2) > 0.01) bad.push(b.index + ' does not end at its door');
    if (!G.bayFloorOk(plan, b.index, b.liftItem.arrive.x, b.liftItem.arrive.z)) bad.push(b.index + ' lets the lift out over nothing');
    /* The lock's back is at the wall: there is one within a metre of it. */
    var st = Render.berthDressing('spine-m', b.index, port.radius).stand;
    if (!st.way || Math.abs(st.way.wall - G0 - (Walk.GATE_D + 0.15)) > 0.01) bad.push(b.index + ' stops short of the wall');
    var m = Walk.wayMouth(b);
    if (!G.bayFloorOk(plan, b.index, m.x, m.z)) bad.push(b.index + ' turns the crew off the plate');
  });
  ok(!bad.length, 'each walkway is floor from the stand to its door against the wall, and only that' + (bad.length ? '  -  ' + bad.join(', ') : ''));
}());

/* ---- THE STAND OVER A LIFT (2026-12-23, Astra's playtest: a grey sheet
 * standing on edge across the ring station's lift car) ----------------------
 *
 * That was the heavy bay's stand, laid out along a normal that points
 * straight up. That every stand lies the way the ship on it lies is held by
 * liftrecess.test.js, which already builds every orbital model; here, that
 * the levelled one is NOT IN THE LIFT'S WAY. The ring's heavy bay stands on
 * its lift platform: level, the plate lies across the shaft and the ship
 * would ride down through it. Gone while that car is called, there
 * otherwise. */
['ring-m', 'yard-m'].forEach(function (id) {
  var cars = global.PortLib[id].cars || [], hid = [], up = [];
  for (var k = 0; k < global.PortLib[id].anchors.berths.length; k++) {
    var dm = Render.berthDressing(id, k, 3);
    if (Render.standAway(dm, null) || Render.standAway(dm, { car: null }) || Render.standAway(dm, { car: { node: 'someOtherCar', f: 0.5 } })) up.push(k);
    cars.forEach(function (c) { if (Render.standAway(dm, { car: { node: c.node, f: 0 } })) hid.push(k + ' ' + c.node); });
  }
  /* A yard's carriage runs up a slope with its berth's own bay on it: it is
   * not a shaft under the plate. */
  ok(cars.length > 0 && !up.length && hid.join() === (id === 'ring-m' ? '2 ringLiftPlatform' : ''),
     id + ': ' + (id === 'ring-m' ? 'the heavy bay\'s stand is away while its lift platform is called, and only it, and only then' : 'no stand goes for a carriage'));
});
/* AND THE STATION IS DRAWN SO, not only judged so: standAway could be right
 * with nothing asking it. What drawStationModel hands the graphics card,
 * the stands picked out of it: from outside, and from in the heavy bay's
 * compartment, whether the doors that run are the heavy bay's or another
 * bay's. */
(function () {
  var had = global.GLWorld, seen;
  var v3 = global.V.v3 || function (x, y, z) { return { x: x, y: y, z: z }; }, sun = v3(0, 0, 1);
  var frame = { pos: v3(0, 0, 0), right: v3(1, 0, 0), up: v3(0, 1, 0), fwd: v3(0, 0, 1) };
  global.GLWorld = { available: true, queueMesh: function (cam, frame, mesh) { seen.push(mesh); return true; } };
  function drawn(doors, section) {
    seen = [];
    Render.drawStationModel(null, null, frame, 3, sun, 'ring-m', null, doors, section);
    return [0, 1, 2, 3, 4].filter(function (k) { return seen.indexOf(Render.berthDressing('ring-m', k, 3)) >= 0; }).join();
  }
  var called = { node: 'ringLiftPlatform', f: 0 }, sec = Render.sectionAt('ring-m', Render.berthDressing('ring-m', 2, 3).stand.o);
  try {
    var still = [0, 2].map(function (b) { return drawn({ open: 0, inner: 0, berth: b, car: null }); });
    var ride = [0, 2].map(function (b) { return drawn({ open: 0, inner: 0, berth: b, car: called }); });
    ok(still.join('|') === '0,1,2,3,4|0,1,2,3,4' && ride.join('|') === '0,1,3,4|0,1,3,4', 'ring-m drawn whole: every stand, and all but the heavy bay\'s while its lift is called (' + still.join('|') + ' then ' + ride.join('|') + ')');
    var inStill = [0, 2].map(function (b) { return drawn({ open: 0, inner: 0, berth: b, car: null }, sec).split(',').indexOf('2') >= 0; });
    var inRide = [0, 2].map(function (b) { return drawn({ open: 0, inner: 0, berth: b, car: called }, sec).split(',').indexOf('2') >= 0; });
    ok(sec >= 0 && inStill.join() === 'true,true' && inRide.join() === 'false,false', 'and the same drawn from in its own compartment');
  } finally { global.GLWorld = had; }
}());
/* The Syndicate yards' floor throats: the stand lies on the bay's own
 * doors, and she comes in up through them. (Which stands do: liftrecess.) */
var onDoors = { overCar: null, onDoorsOf: 2 };
ok(Render.standAway(onDoors, { berth: 2, open: 0.5 }) && Render.standAway(onDoors, { berth: 2, open: 1 }), 'a stand on its bay\'s own doors is away while they are open');
ok(!Render.standAway(onDoors, { berth: 2, open: 0 }) && !Render.standAway(onDoors, { berth: 1, open: 1 }), 'and there when they are shut, or when it is another bay\'s that open');
ok(!Render.standAway(null, { car: { node: 'ringLiftPlatform', f: 0 } }), 'a berth with no stand has none to take away');

/* THE OLD LIST IS UNTOUCHED: a deck built with no port to ask is what it
 * was (walk.test.js, dressing.test.js and the rest build theirs so). */
var old = Walk.layout('p-old', { seed: 's', ships: [{ id: 'current', size: 'S', name: 'Kestrel', current: true }], others: [] });
ok(!old.bays && !old.lobby && old.doors.every(function (d) { return !d.slide; }), 'a deck laid out without a port\'s berths has none of this');

console.log(failed ? '\n' + failed + ' FAILED' : '\nall ok');
process.exit(failed ? 1 : 0);
