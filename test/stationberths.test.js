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
 *   - the deck without a port to ask (the old list) is untouched. */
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
  ok(Walk.roomAt(plan, G.walk.x, G.walk.z) === mb && Walk.standable(plan, G.walk.x, G.walk.z), tag + 'you step out standing in it');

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
    if (s[0] < br.x0 - 0.01 || s[2] > br.x1 + 0.01 || s[1] < br.z0 - 0.01 || s[3] > br.z1 + 0.01) return true;
    var b = br.block;
    return !!(b && (b[0] < s[0] - 0.01 || b[2] > s[2] + 0.01 || b[1] < s[1] - 0.01 || b[3] > s[3] + 0.01));
  });
  ok(off.length === 0, tag + 'every stand is inside its bay and every hull inside its stand');
  if (others.length) {
    var ob = others[0], bx = ob.block;
    ok(!Walk.standable(plan, (bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2), tag + 'a stranger\'s hull is solid where it stands');
    var hi = ob.hatchItem;
    ok(hi.kind === 'other' && !hi.silent && Walk.standable(plan, hi.x + (ob.side < 0 ? 1.4 : -1.4), hi.z), tag + 'and there is somewhere to stand astern of her to board');
  }

  /* The doors. */
  ok(plan.bays.every(function (br) { return br.door && br.door.slide && br.door.shut; }), tag + 'every berth is behind a sliding door, shut');
  var d = mb.door, dz = (d.z0 + d.z1) / 2, into = mb.side < 0 ? -1 : 1;
  ok(!Walk.standable(plan, d.at, dz), tag + 'a shut door is a wall');
  G.walk.x = d.at + into * 1.5; G.walk.z = dz;
  for (i = 0; i < 40; i++) Walk.updateDoors(plan, G.walk, 0.05, {});
  ok(!d.shut && d.open === 1 && Walk.standable(plan, d.at, dz), tag + 'it opens for you, and is a way through');
  var far = plan.bays.filter(function (br) { return br !== mb; })[0];
  ok(!far || far.door.shut, tag + 'and nobody else\'s opens with it');
  G.walk.x = 0; G.walk.z = dz + 12;
  for (i = 0; i < 40; i++) Walk.updateDoors(plan, G.walk, 0.05, {});
  ok(d.shut && d.open === 0, tag + 'it shuts behind you');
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
  ok(Walk.roomAt(plan, G.walk.x, G.walk.z) === dest && Walk.standable(plan, G.walk.x, G.walk.z), tag + 'the lobby\'s panel for berth ' + (dest.index + 1) + ' takes you into it, on your feet');

  /* THE BUILDING IS THE PORT'S. In another berth, hours later, with
   * other ships in: the same rooms, plate for plate. */
  var before = shape(plan), labels = plan.bays.map(function (b) { return b.label; }).join('|');
  var bays0 = JSON.stringify(G.walkBerths(port, -1, null));
  G.t += 9 * 3600;
  var bays1 = JSON.stringify(G.walkBerths(port, -1, null));
  ok(bays0 === bays1, tag + 'the port\'s berths measure the same nine hours on');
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

/* THE OLD LIST IS UNTOUCHED: a deck built with no port to ask is what it
 * was (walk.test.js, dressing.test.js and the rest build theirs so). */
var old = Walk.layout('p-old', { seed: 's', ships: [{ id: 'current', size: 'S', name: 'Kestrel', current: true }], others: [] });
ok(!old.bays && !old.lobby && old.doors.every(function (d) { return !d.slide; }), 'a deck laid out without a port\'s berths has none of this');

console.log(failed ? '\n' + failed + ' FAILED' : '\nall ok');
process.exit(failed ? 1 : 0);
