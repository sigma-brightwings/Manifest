/* landkeys.test.js - can a first-time player land on what the guide says?
 *
 *     node test/landkeys.test.js
 *
 * The landing guide names the keys that do what its top line asks
 * (LandGuide.advise). Here a pilot who presses those, and nothing else, a
 * third of a second late, lands a ship taken from the auto-dock part-way in
 * (guide-pilot.js). And the flight assist, which is on from the start, lets
 * the fine burn move her: it took every push down or across for drift, and
 * held her at 0.08 m/s with Shift + F down.
 */
'use strict';
global.window = global;
require('../src/ports.js');
const WANT = new RegExp('^(' + (process.argv[2] || 'ring-m|spine-m|cylinder-m|cradle-m|yard-m') + ')$');     // one design at a time, if asked
Object.keys(global.PortLib).forEach(function (id) { if (WANT.test(id)) global.PortGeo.load(id); });
global.PortGeo.unload = function () { return false; };
const H = require('./headless-boot.js');
const G = H.G, V = global.V, Sim = global.Sim, R = global.Render, LG = global.LandGuide, HULLS = global.Combat.HULLS;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
H.start('kawartha');
G.tutorial = null;
H.frame(16);
const s = G.ship, P = require('./guide-pilot.js')(H);
function fly(id, laden) {
  const h = HULLS[id];
  s.hullId = id; s.cls = h.cls;
  ['dryMass', 'thrustKN', 'thrusterCap', 'fuelCap', 'cargoCap', 'hullMax'].forEach(function (k) { s[k] = h[k]; });
  s.hullHp = h.hullMax; s.fit = {}; s.thrusterFuel = h.thrusterCap * (laden ? 1 : 0.4); s.fuel = h.fuelCap * (laden ? 1 : 0.4);
  s.cargo = laden ? { ore: h.cargoCap } : {};
  Sim.refreshShip(s);
}
function fresh(p) {
  Object.keys(G.keys).forEach(function (k) { G.keys[k] = false; });
  s.docked = null; s.arrival = null; s.departed = null; s.deckRest = null; s.landed = false; s.crashed = false;
  s.cleared = {}; s.cleared[p.id] = true; s.lentBay = null; s.gear = true;
  G.autodock = null; G.walk = null; G.aboard = null; G.assist = true; G.vector = false; G.flightMode = 'ship'; G.viewMode = 'cockpit';
  G.panel = 0; G.dockTarget = p; G.navTarget = { kind: 'body', id: p.id }; G.warpIndex = 0;
  G.stationBurn = null; G.hotBurns = {}; G.wanted = {}; G.fugitive = null; s.credits = 7000; G._guideKeys = null;
}
const ports = {};
G.sys.ports.forEach(function (p) {
  const m = !p.surface && !p.seaPlatform && p.docking && R.portModelFor(p);
  if (m && WANT.test(m) && !ports[m]) ports[m] = p;
});

console.log('--- landed on nothing but what the guide says ---');
/* Hull, laden or not, how late the hands are, how far into the ride she is
 * taken, and the frame. Two of them at the quick designs and one at the long
 * ones, so as not to take all day. */
const RUNS = [['talon', false, 0.35, 0, 'ship'], ['talon', false, 0.6, 1, 'orbital'], ['mule', true, 0.35, 0, 'ship']];
let flown = 0;
Object.keys(ports).forEach(function (m, n) {
  const p = ports[m];
  (/^(spine|cradle)/.test(m) ? [RUNS[0], RUNS[1 + n % 2]] : [RUNS[1 + n % 2]]).forEach(function (run) {
    const from = run[3] + (/^ring/.test(m) ? 8 : 0);      // a ring's is a long shaft
    fly(run[0], run[1]); fresh(p);
    const berth = Sim.assignBerth(s, p), q = Sim.landingMark(s, p) ? Sim.shipArrivalPose(s, p, G.sys, G.t, berth, 0) : null;
    if (!q) return;
    s.pos = q.pos; s.vel = q.vel; s.fwd = q.fwd; s.up = q.up; s.right = q.right;
    if (!Sim.beginArrival(s, p, G.sys, G.t)) return;
    while (s.arrival && G.t - s.arrival.at < (s.arrival.lead || 0) + from) H.frame(100);
    G.flightMode = run[4];                          // 'orbital' is what a burn leaves her in
    H.key('t');
    for (let k = 0; k < 120 && s.arrival; k++) H.frame(100);
    if (s.arrival || s.docked) return;
    const hp = s.hullHp, got = P.land(run[2], 300);
    flown++;
    check(m + ', ' + (run[1] ? 'a full ' : 'a light ') + HULLS[run[0]].name + ', hands ' + run[2] + ' s late' + (run[4] === 'orbital' ? ', from the ORBITAL frame' : '') + ': down on the outline, unscratched and unfined',
          got.down && s.hullHp === hp && s.credits === 7000, got.took.toFixed(0) + ' s, hull ' + s.hullHp + '/' + hp + ', ' + s.credits + ' cr' + (got.down ? '' : ', last said ' + JSON.stringify(P.shown)));
    s.arrival = null; s.docked = null;
  });
});

console.log('--- taken over far out, and in a bad way ---');
/* The flight assist takes off all her way but what is along her nose, so a
 * ship 20 degrees down goes under the station as she goes ahead, and the guide
 * let her: it asked for level only inside 300 m, and once the outline was out
 * of sight it named no key. Here she is taken a second into the ride, about a
 * kilometre and a half out, and turned (pitch, yaw and roll, in degrees), moved
 * (m to her right, over her and ahead) or set drifting (m/s, the same way). */
const BAD = {
  'spine-m': [{ hull: 'dart', pitch: -40 }, { pitch: -15, gearUp: true }, { drift: [4, 0, 0], noAssist: true }, { pitch: -25, frame: 'orbital' }, { off: [250, -150, 0] }],
  'cylinder-m': [{ pitch: -20 }, { hull: 'dart', pitch: 30, roll: 50, yaw: 120 }],
  'yard-m': [{ pitch: -20 }, { roll: 180, drift: [-3, -3, 0] }],
  'ring-m': [{ gearUp: true, noAssist: true, drift: [4, 4, 0] }],
  /* Right through the station and out of the sight of its doors. */
  'cradle-m': [{ pitch: -90 }, { off: [0, 0, 3300] }]
};
const turn = function (v, k, deg) {
  const a = deg * Math.PI / 180;
  return V.addScaled(V.addScaled(V.scale(v, Math.cos(a)), V.cross(k, v), Math.sin(a)), k, V.dot(k, v) * (1 - Math.cos(a)));
};
Object.keys(ports).forEach(function (m) {
  (BAD[m] || []).forEach(function (c) {
    const p = ports[m], what = m + ', ' + JSON.stringify(c).replace(/["{}]/g, '');
    fly(c.hull || 'talon', false); fresh(p);
    const q = Sim.shipArrivalPose(s, p, G.sys, G.t, Sim.assignBerth(s, p), 0);
    s.pos = q.pos; s.vel = q.vel; s.fwd = q.fwd; s.up = q.up; s.right = q.right;
    Sim.beginArrival(s, p, G.sys, G.t);
    while (s.arrival && G.t - s.arrival.at < (s.arrival.lead || 0) + 1) H.frame(100);
    H.key('t');
    for (let k = 0; k < 120 && s.arrival; k++) H.frame(100);
    if (s.arrival || s.docked) { check(what + ': taken over', false); s.arrival = null; s.docked = null; return; }
    if (c.yaw) { s.fwd = turn(s.fwd, s.up, c.yaw); s.right = turn(s.right, s.up, c.yaw); }
    if (c.pitch) { s.fwd = turn(s.fwd, s.right, c.pitch); s.up = turn(s.up, s.right, c.pitch); }
    if (c.roll) { s.up = turn(s.up, s.fwd, c.roll); s.right = turn(s.right, s.fwd, c.roll); }
    const by = function (v, d) { return V.addScaled(V.addScaled(V.addScaled(v, s.right, d[0] / 1000), s.up, d[1] / 1000), s.fwd, d[2] / 1000); };
    if (c.off) s.pos = by(s.pos, c.off);
    if (c.drift) s.vel = by(s.vel, c.drift);
    if (c.gearUp) s.gear = false;
    if (c.noAssist) G.assist = false;
    if (c.frame) G.flightMode = c.frame;
    const hp = s.hullHp, got = P.land(0.4, 480);
    check(what + ': down on the outline, unscratched and unfined', got.down && s.hullHp === hp && s.credits === 7000,
          got.took.toFixed(0) + ' s, hull ' + s.hullHp + '/' + hp + ', ' + s.credits + ' cr' + (got.down ? '' : ', last said ' + JSON.stringify(P.shown)));
    s.arrival = null; s.docked = null;
  });
});

if (!process.argv[2]) check('it was flown at every kind of station here', Object.keys(ports).length >= 4 && flown >= 6, Object.keys(ports).join(' ') + ', ' + flown + ' landings');

console.log('--- the fine burn, with the assist on ---');
fly('talon', false);
const p0 = ports['cradle-m'] || ports[Object.keys(ports)[0]];
[['f', 'down'], ['d', 'across'], ['w', 'ahead']].forEach(function (k) {
  fresh(p0);
  const mk = Sim.landingMark(s, p0), r = p0.radius, hull = Sim.railHull(s, p0), h = global.Gen.bayGeometry(p0).standoff * r + hull.rise + 0.030;
  const at = function (t) {
    const b = Sim.portBasis(p0, G.sys, t);
    return V.addScaled(V.addScaled(V.addScaled(b.entrance.pos, b.east, mk.deck.x * r), b.north, mk.deck.y * r), b.up, mk.deck.z * r + h);
  };
  const b = Sim.portBasis(p0, G.sys, G.t), F = V.addScaled(V.scale(b.east, Math.cos(mk.a)), b.north, Math.sin(mk.a));
  s.pos = at(G.t); s.vel = V.sub(at(G.t + 0.5), at(G.t - 0.5)); s.fwd = F; s.up = b.up; s.right = V.norm(V.cross(F, b.up));
  s.angRate = { pitch: 0, yaw: 0, roll: 0 };
  const pace = function () { const S = LG.read(s, p0, mk, G.sys, G.t); return S ? S.pace * 1000 : NaN; };
  G.keys.shift = true; G.keys[k[0]] = true;
  for (let i = 0; i < 20; i++) H.frame(50);
  const going = pace();
  G.keys.shift = false; G.keys[k[0]] = false;
  for (let i = 0; i < 40; i++) H.frame(50);
  const after = pace();
  check('a second of Shift + ' + k[0].toUpperCase() + ' moves her ' + k[1], going > 1, going.toFixed(2) + ' m/s');
  if (k[0] !== 'w') check('...and let go of it, the assist stops her over the deck', after < 0.3, after.toFixed(2) + ' m/s');
});

console.log('\n' + (fail ? fail + ' FAILED, ' : 'all ') + pass + ' passed');
process.exit(fail ? 1 : 0);
