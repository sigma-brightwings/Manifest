/* stationburn.test.js - the limit on burning inside a station, in the whole
 * game: what trips it, what must never trip it, and that a pilot can land and
 * leave by hand well inside it.
 *
 *     node test/stationburn.test.js
 *
 * The keys are held as a pilot holds them and the game's own frame does the
 * rest, so what is tested is what is flown (stationburn.js has the rule and
 * where its numbers came from). */
'use strict';
global.window = global;
require('../src/ports.js');
['ring-m', 'cradle-m', 'cylinder-m', 'spine-m', 'yard-m', 'yard-s', 'cradle-s'].forEach(function (id) { if (global.PortLib[id]) global.PortGeo.load(id); });
const H = require('./headless-boot.js');
const G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, R = global.Render, Combat = global.Combat, SB = global.StationBurn, RULE = SB.RULE;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}

H.start('kawartha');
G.tutorial = null;
for (let i = 0; i < 3; i++) H.frame(16);
const s = G.ship;
/* Not what is asked here, and slow through the canvas stub (handfly.test.js). */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });
const port = G.sys.ports.filter(function (p) {
  return !p.surface && !p.seaPlatform && p.docking && global.PortGeo.loaded(R.portModelFor(p)) && Gen.berthRoute(p, Sim.assignBerth(s, p));
})[0];
check('kawartha has a station with a lift to her berth, and its art is loaded', !!port, port && port.name + ', ' + R.portModelFor(port));
if (!port) process.exit(1);
const berth = Sim.assignBerth(s, port), fac = port.faction || 'civil';
const T0 = (function () { const L = Sim.legsFor(port, berth); return L[0].dur + L[1].dur + L[2].dur; })();
const poseAt = function (el, out) { return Sim.shipArrivalPose(s, port, G.sys, G.t, berth, el, out); };
/* The last place on the way in that is a room with some of the way left. */
const IN = (function () { for (let t = 0; t < T0; t += 0.1) if (Sim.insideStation(poseAt(t).pos, G.sys, G.t) === port) return t + 1; return null; })();
check('and the way in to it goes through a room', IN !== null && IN < T0);

let told = 0, fined = 0;
const step = SB.step;
SB.step = function () { const r = step.apply(null, arguments); if (r === 'warned') told++; else if (r) fined++; return r; };

function keys(list) { ['w', 's', 'a', 'd', 'r', 'f', 'shift'].forEach(function (k) { G.keys[k] = list.indexOf(k) >= 0; }); }
function fresh() {
  if (G.ship !== s || G.sys.byId[port.id] !== port) check('she is still the same ship at the same station', false);
  keys([]);
  s.docked = null; s.arrival = null; s.departed = null; s.cleared = {}; s.lentBay = null; s.landed = false; s.crashed = false; s.hullHp = s.hullMax || 100;
  G.autodock = null; G.nodeBurn = null; G.cruise = null; G.dockTarget = null; G.walk = null; G.assist = false; G.vector = false; G.flightMode = 'ship'; G.paused = false;
  G.viewMode = 'orbit'; G.warpIndex = 0; G.fugitive = null; G.wanted = {}; G.workoff = {}; G.hotBurns = {}; G.standing = {}; G.stationBurn = null; G.hitAt = 0;
  G.focus = port; s.credits = 7000; s.thrusterFuel = s.thrusterCap || 9; Sim.refreshShip(s);
  told = fined = 0;
}
function put(pose, vrel) {
  s.pos = pose.pos; s.fwd = pose.fwd; s.up = pose.up; s.right = pose.right;
  s.vel = V.addScaled(Sim.bodyState(port, G.sys, G.t).vel, pose.fwd, vrel || 0);
}
/* Hold these keys for so long, with her put back where she was each frame:
 * the burn is what is asked about here, and a bay is not long enough for the
 * worst of them. */
function burn(list, secs, vrel) {
  for (let k = 0, n = Math.round(secs / 0.05); k < n; k++) { put(poseAt(IN), vrel); keys(list); H.frame(50); }
}
const over = s.maxAccel > RULE.limit;
check('full burn is over the limit in the ship you start with, and 8% is under it', over && s.maxAccel * 0.08 < RULE.limit, (s.maxAccel * 1000).toFixed(1) + ' and ' + (s.maxAccel * 80).toFixed(1) + ' m/s2');

console.log('--- told first, then fined ---');
fresh();
burn(['w'], 0.4); burn([], 3);
check('a tap at full power is nobody\'s business', !told && !fined);
burn(['w', 'shift'], 20);
check('nor is any length of fine burn', !told && !fined);
/* A light hull with little in her tanks, and three keys at once: 8% of her is
 * 14 m/s2, and it was fined (2026-12-26). */
(function () {
  const was = {}, dart = Combat.HULLS.dart, tank = s.thrusterFuel, main = s.fuel;
  ['dryMass', 'thrustKN', 'thrusterCap', 'fuelCap'].forEach(function (k) { was[k] = s[k]; s[k] = dart[k]; });
  s.thrusterFuel = dart.thrusterCap * 0.2; s.fuel = 0; Sim.refreshShip(s);
  const hard = s.maxAccel * 0.08 * Math.sqrt(3);
  let most = 0;
  for (let k = 0; k < 200; k++) { put(poseAt(IN)); keys(['w', 'd', 'r', 'shift']); H.frame(50); most = Math.max(most, V.len(s.thrust)); }
  check('nor in a light ship near empty, on three keys at once', hard > RULE.limit * 2 && !told && !fined && Math.abs(most - RULE.limit) < 1e-6, (hard * 1000).toFixed(1) + ' m/s2 asked for, ' + (most * 1000).toFixed(1) + ' given');
  put(poseAt(0)); s.pos = V.addScaled(s.pos, s.fwd, -3); keys(['w', 'd', 'r', 'shift']); H.frame(50);
  check('and out in the open the fine burn is what it was', !Sim.insideStation(s.pos, G.sys, G.t) && Math.abs(V.len(s.thrust) - s.maxAccel * 0.08 * Math.sqrt(3)) < 1e-4, (V.len(s.thrust) * 1000).toFixed(1) + ' m/s2');
  Object.keys(was).forEach(function (k) { s[k] = was[k]; });
  s.thrusterFuel = tank; s.fuel = main; Sim.refreshShip(s);
})();
burn(['w'], 0.7);
check('half a second of full burn, and the station speaks', told === 1 && !fined && G.msgLog.some(function (m) { return /Ease off.*limit in here is 5 m/.test(m.text); }));
check('the meter counts down', SB.readout(G).level === 2 && /\u25bc EASE OFF/.test(SB.readout(G).text), SB.readout(G).text);
check('and the HUD draws it', H.texts.some(function (t) { return /EASE OFF/.test(t); }));
burn(['w'], 2);
burn([], 16);
check('eased off in time, it costs nothing', told === 1 && !fined && s.credits === 7000 && SB.readout(G).level === 0);
burn(['w'], 3.3);
check('not before the three seconds are up', told === 2 && !fined);
burn(['w'], 0.4);
check('then 250 cr, and no mark on the record for a first', fined === 1 && s.credits === 6750 && !(G.standing[fac]), G.message);
burn(['w'], 3.2);
check('carry on, and the next is twice that, with a point of standing', fined === 2 && s.credits === 6250 && G.standing[fac] === -1, G.message);
fresh();
for (let k = 0; k < 60 && !fined; k++) { burn(['w'], 0.4); burn([], 0.4); }
check('a hard burn chopped into taps is still a hard burn, and was warned of', fined === 1 && told >= 1);

console.log('--- how it grows, and who cannot pay ---');
fresh();
const costs = [];
for (let k = 0; k < 5; k++) { const c = s.credits; s.credits = 7000; burn(['w'], 0.05); G.stationBurn.held = 3.6; G.stationBurn.told = true; burn(['w'], 0.05); costs.push(7000 - s.credits); }
check('250, 500, 1000, 2000 and no further', costs.join() === '250,500,1000,2000,2000', costs.join());
G.hotBurns[fac].t = G.t - RULE.forget - 1;
check('thirty clean days and it starts again', SB.nextFine(G, fac).cost === 250);
fresh();
s.credits = 100;
burn(['w'], 3.7);
check('short of it, she pays what she has and works off the rest', fined === 1 && s.credits === 0 && G.workoff[fac] === 150 && /work off the 150/.test(G.message), G.message);
G.hotBurns[fac].n = 9; s.credits = 0;
burn(['w'], 3.5);
check('however much it is, no door shuts on her', G.workoff[fac] === 2150 && !G.wanted[fac] && !Combat.wantedHere(G, fac) && !Combat.dockRefusal(G, port));
const saved = JSON.parse(JSON.stringify({ hotBurns: G.hotBurns }));
check('what is on the record is plain data a save can hold', saved.hotBurns[fac].n === 10);

console.log('--- what must never trip it ---');
fresh();
burn(['s'], 8, 0.03);
check('braking, however hard', s.maxAccel > RULE.limit && !told && !fined);
fresh();
burn(['w'], 8, -0.03);
check('either way round', !told && !fined);
fresh();
burn(['w'], 4, 0.03);
check('but burning faster the way she is going is not braking', told && fined);
fresh();
global.ShipSystems.damage(s, 'lifesupport', 1);
burn(['w'], 8);
check('the air failing', global.ShipSystems.emergency(s) && !told && !fined);
s.sys.lifesupport = 1; Sim.refreshShip(s);
fresh();
burn([], 0.1); G.hitAt = H.clock;
burn(['w'], 8);
check('under fire', !told && !fined);
fresh();
for (let k = 0; k < 100; k++) { put(poseAt(IN)); s.vel = V.addScaled(s.vel, s.fwd, 0.01 * (k % 2)); H.frame(50); }
check('being shoved about', !told && !fined);
fresh();
s.thrusterFuel = 0;
burn(['w'], 8);
check('a key held on a dry tank', !told && !fined);
fresh();
G.assist = true; G.dockTarget = port;
let assisted = 0;
for (let k = 0; k < 160; k++) { put(poseAt(IN)); s.vel = V.addScaled(s.vel, s.right, 0.01); H.frame(50); if (V.len(s.thrust) > RULE.limit) assisted++; if (s.arrival || s.docked) { s.arrival = null; s.docked = null; } }
check('the flight assist, though it burns harder than that', assisted > 20 && !told && !fined, assisted + ' frames over');
fresh();
put(poseAt(0)); s.pos = V.addScaled(s.pos, s.fwd, -3);
for (let k = 0; k < 160; k++) { keys(['w']); H.frame(50); s.vel = V.clone(Sim.bodyState(port, G.sys, G.t).vel); s.pos = V.addScaled(poseAt(0).pos, s.fwd, -3); }
check('full burn outside', !Sim.insideStation(s.pos, G.sys, G.t) && !told && !fined && SB.limitFor(s, G.sys, G.t) === Infinity);

fresh();
put(poseAt(0)); s.cleared[port.id] = true; s.gear = true;
G.navTarget = { kind: 'body', id: port.id }; G.dockTarget = port;
H.key('t');
const flown = !!G.autodock;
for (let k = 0; k < 6000 && !s.docked; k++) H.frame(100);
check('the autopilot, the rail and the lift, all the way to the berth', flown && s.docked === port.id && !told && !fined);
H.key('u');
let rode = 0, shown = 0;
for (let k = 0; k < 6000 && (s.docked || s.arrival); k++) { keys(['w']); H.frame(100); if (s.arrival) { rode++; if (SB.readout(G)) shown++; } }
check('and the ride out, even with a hand on the burn key', rode > 50 && !told && !fined && !shown, (rode / 10).toFixed(0) + ' s, no meter');

console.log('--- flown by hand, in and out, on keys ---');
/* A careful pilot on the fine burn: at each frame, push whichever way closes
 * the gap between how she is moving and how she ought to be. */
function fly(path, dt, vmax, done) {
  let i = 0, el = 0, top = 0, most = 0;
  while (el < 600 && !done()) {
    const st = Sim.bodyState(port, G.sys, G.t).vel;
    while (i < path.length - 1 && V.dist(poseAt(path[i]).pos, s.pos) < 0.012) i++;
    const to = V.sub(poseAt(path[i]).pos, s.pos), d = V.len(to), end = V.dist(poseAt(path[path.length - 1]).pos, s.pos);
    const v = Math.min(vmax, Math.sqrt(0.6 * s.maxAccel * 0.08 * Math.max(0, end - 0.002)) + 0.0015);
    const err = V.sub(V.scale(to, d > 0 ? v / d : 0), V.sub(s.vel, st)), hold = ['shift'], dead = 0.0004;
    const f = V.dot(err, s.fwd), rr = V.dot(err, s.right), u = V.dot(err, s.up);
    if (f > dead) hold.push('w'); if (f < -dead) hold.push('s');
    if (rr > dead) hold.push('d'); if (rr < -dead) hold.push('a');
    if (u > dead) hold.push('r'); if (u < -dead) hold.push('f');
    keys(hold);
    H.frame(dt * 1000); el += dt;
    top = Math.max(top, V.dist(s.vel, st)); most = Math.max(most, V.len(s.thrust));
  }
  keys([]);
  return { s: el, top: top * 1000, most: most * 1000 };
}
fresh();
put(poseAt(0)); s.cleared[port.id] = true; s.gear = true; G.dockTarget = port;
for (let k = 0; k < 120; k++) { put(poseAt(0)); H.frame(50); }      // the doors
const way = []; for (let t = 0; t <= T0; t += 0.25) way.push(t);
const hp = s.hullHp, inn = fly(way, 0.05, 0.02, function () { return s.arrival || s.docked; });
check('in to the outline, and the lift takes her', !!(s.arrival || s.docked) && s.hullHp === hp, inn.s.toFixed(0) + ' s, never over ' + inn.top.toFixed(0) + ' m/s or ' + inn.most.toFixed(1) + ' m/s2');
check('with nothing said', !told && !fined, G.stationBurn ? 'held ' + G.stationBurn.held : '');

console.log('--- who else asks ---');
fresh();
burn([], 0.1);
check('a set speed can read the limit here', SB.limitFor(s, G.sys, G.t) === RULE.limit);
G.paused = true; const held = G.stationBurn.held;
for (let k = 0; k < 40; k++) { keys(['w']); H.frame(50); }
check('nothing runs down while the game is paused', G.stationBurn.held === held && !told);
G.paused = false;
fresh();
port.player = true;
burn(['w'], 8);
check('your own station tells you, and does not fine you', told >= 1 && !fined && s.credits === 7000, G.message);
port.player = false;

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
