/* guidance.test.js - three seekers that fail differently (2026-11-23).
 *
 *     node test/guidance.test.js
 *
 * Astra: "these are missile upgrades. The hawk missile is heat seeker, one
 * of these is a semi-active radar homing missile, and one is a dumbfire
 * missile" - the Starling (no seeker in its model), the Kestrel (radome and
 * datalink); the Osprey, by her choice, an active radar homer; and for the
 * Kestrel, by her choice, the launcher must hold the lock with the target
 * within 60 degrees of the nose. What this holds (combat.js MISSILES,
 * GUIDANCE; fireMissile, flyRocket, sarhLit, spawnDecoy,
 * updateCountermeasures; screens.js shelf through missileSoldAt):
 *   - the table: each has its guide, its model, and a place on the ladder;
 *   - THE ROCKET fires with no lock, goes where the nose was, hits what is
 *     in its path (lock or not), misses what is off it, and is assault on
 *     whoever it finds;
 *   - THE KESTREL hits while you paint the target, goes blind if you look
 *     away or change the lock, and out-tracks a Hawk;
 *   - THE OSPREY needs nothing from you after launch;
 *   - decoys and the law's decoys lure only heat seekers; the jammer cannot
 *     touch a rocket and drowns a semi-active seeker fastest;
 *   - the yard stocks the better seekers only where the port is developed.
 */
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
var V = require(path.join(SRC, 'vec3.js'));
require(path.join(SRC, 'kepler.js'));
require(path.join(SRC, 'rng.js'));
require(path.join(SRC, 'economy.js'));
var Gen = require(path.join(SRC, 'generate.js'));
require(path.join(SRC, 'galaxy.js'));
var Sim = require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
require(path.join(SRC, 'crew.js'));
global.window = global.window || global;
require(path.join(SRC, 'itemmodels.js'));
var fs = require('fs');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var seed = 4242;
Math.random = function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
var HOOKS = { say: function () {}, sound: function () {} };
var M = Combat.MISSILES;

function makeG() {
  var sys = Gen.generateSystem('kawartha');
  var planet = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  var ship = Sim.circularOrbit(planet, sys, 0, planet.radius * 0.6, 0.1, 0);
  ship.credits = 5000; ship.cargo = {};
  Combat.initShip(ship);
  Sim.refreshShip(ship);
  return { ship: ship, sys: sys, t: 0, keys: {}, panel: 0, wanted: {}, standing: {}, missions: [],
           doneMissions: {}, beams: [], explosions: [], navTarget: null };
}
function victim(G, range, opts) {
  opts = opts || {};
  var dir = opts.dir || { x: 0, y: 1, z: 0 };
  var spec = { id: 'v' + Math.random().toFixed(6), kind: opts.kind || 'trader', cls: 'freighter', className: 'freighter',
    name: 'Test Prey', faction: 'testfac', size: 0.12, accel: 0.004, rail: { type: 'lifted' },
    manifest: [{ cid: 'grain', tonnes: 20 }], mode: 'shadow', modeSince: 0,
    live: { pos: V.addScaled(V.clone(G.ship.pos), dir, range), vel: V.add(V.clone(G.ship.vel), opts.vel || { x: 0, y: 0, z: 0 }),
            fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 } } };
  spec.live.spec = spec; spec.live.id = spec.id; spec.live.name = spec.name;
  spec.hullHp = spec.hullMax = 1e6; spec.shieldHp = spec.shieldMax = 0;
  (G.sys.patrols = G.sys.patrols || []).push(spec);
  G.sys._ships = null;
  return spec;
}
function arm(G, id) {
  G.ship.missileId = id; G.ship.racks = {}; G.ship.racks[id] = { id: id, n: 4, batch: null };
  G.ship.missiles = 4; G.ship.missileBatch = null;
}
/* Fly everything for up to `secs`; `each(t)` may move the target or the
 * ship. Returns the victims' hull lost. */
function fly(G, secs, vs, each) {
  var hp0 = vs.map(function (v) { return v.hullHp; }), t = 0;
  while (t < secs && (G.sys.missiles || []).length) {
    vs.forEach(function (v) { v.live.pos = V.addScaled(v.live.pos, v.live.vel, 0.1); });
    if (each) each(t);
    Combat.updateMissiles(G.sys, G, t, 0.1, HOOKS);
    t += 0.1;
  }
  return vs.map(function (v, i) { return hp0[i] - v.hullHp; });
}
/* One shot at a target `range` km dead ahead, crossing at `cross` km/s;
 * the ship's nose follows the target unless `look` says otherwise. */
function shot(id, range, cross, look) {
  var G = makeG(); arm(G, id);
  var v = victim(G, range, { vel: { x: cross || 0, y: 0, z: 0 } });
  G.ship.fwd = { x: 0, y: 1, z: 0 };
  G.navTarget = { kind: 'ship', id: v.id };
  Combat.fireMissile(G.sys, G, 0, HOOKS);
  var ms = (G.sys.missiles || [])[0];
  var dmg = fly(G, 90, [v], function (t) {
    if (look === 'away') { if (t > 3) G.ship.fwd = { x: 1, y: 0, z: 0 }; }
    else if (look === 'relock') { if (t > 3) G.navTarget = { kind: 'ship', id: 'someone-else' }; }
    else G.ship.fwd = V.norm(V.sub(v.live.pos, G.ship.pos));
  })[0];
  return { hit: dmg > 0, ms: ms, G: G };
}
function rate(id, cross, n, look) {
  var h = 0;
  for (var k = 0; k < n; k++) if (shot(id, 10, cross, look).hit) h++;
  return h / n;
}

console.log('--- the table ---');
check('three new rounds, each with its guidance', M.starling.guide === 'none' && M.kestrel.guide === 'sarh' && M.osprey.guide === 'arh');
check('and the old two are heat seekers', M.hawk.guide === 'ir' && M.bootleg.guide === 'ir');
check('each has its model', ['starling', 'kestrel', 'osprey'].every(function (k) { return !!global.ItemModels['con_' + k]; }));
check('a ladder: price up, rack down, from rocket to Osprey',
      M.starling.price < M.hawk.price && M.hawk.price < M.kestrel.price && M.kestrel.price < M.osprey.price &&
      M.starling.rack > M.hawk.rack && M.hawk.rack > M.kestrel.rack && M.kestrel.rack > M.osprey.rack);
check('the radar seekers track better than the Hawk', M.kestrel.track > M.hawk.track && M.osprey.track > M.hawk.track);
check('certified, all three', !M.starling.grey && !M.kestrel.grey && !M.osprey.grey);

console.log('--- the rocket ---');
(function () {
  var G = makeG(); arm(G, 'starling'); G.ship.fwd = { x: 0, y: 1, z: 0 };
  var ahead = victim(G, 8);
  Combat.fireMissile(G.sys, G, 0, HOOKS);
  check('fires with no lock at all', (G.sys.missiles || []).length === 1 && G.sys.missiles[0].guide === 'none');
  var d = fly(G, 30, [ahead])[0];
  check('and hits a ship in its path, locked or not', d > 0, d.toFixed(0) + ' hull');
  /* Read from the source: crime() is internal, and only leaves a mark on
   * the victim when a witness is in range, which this scene has none of. */
  var csrc = fs.readFileSync(path.join(SRC, 'combat.js'), 'utf8');
  check('which is assault on whoever it found (source)',
        /if \(who !== ms\.target\) crime\(sys, G, t, 'assault', who, hooks\);/.test(csrc) &&
        /if \(target\) crime\(sys, G, t, 'assault', target, hooks\);/.test(csrc));
})();
(function () {
  var G = makeG(); arm(G, 'starling'); G.ship.fwd = { x: 0, y: 1, z: 0 };
  var off = victim(G, 8, { dir: V.norm({ x: 0.5, y: 0.866, z: 0 }) });   // 30 degrees off the nose
  G.navTarget = { kind: 'ship', id: off.id };
  Combat.fireMissile(G.sys, G, 0, HOOKS);
  var d = fly(G, 30, [off])[0];
  check('a lock does not steer it: 30 degrees off the nose, it misses', d === 0);
})();
(function () {
  var G = makeG(); arm(G, 'starling'); G.ship.fwd = { x: 0, y: 1, z: 0 };
  victim(G, 8);
  Combat.fireMissile(G.sys, G, 0, HOOKS);
  var ms = G.sys.missiles[0], d0 = V.norm(V.sub(ms.vel, G.ship.vel));
  check('it leaves along the nose', V.dot(d0, G.ship.fwd) > 0.999);
})();

console.log('--- the Kestrel (semi-active radar) ---');
var kLit = rate('kestrel', 0.3, 12);
check('nose on the target, it hits', kLit >= 0.9, Math.round(kLit * 100) + '%');
var away = shot('kestrel', 20, 0.1, 'away');
check('look away and it goes blind', !away.hit && away.ms && away.ms.lost);
var relock = shot('kestrel', 20, 0.1, 'relock');
check('change the lock and it goes blind', !relock.hit && relock.ms && relock.ms.lost);
var kFast = rate('kestrel', 0.8, 30), hFast = rate('hawk', 0.8, 30);
check('it holds a fast crosser better than a Hawk', kFast > hFast + 0.15,
      'Kestrel ' + Math.round(kFast * 100) + '%, Hawk ' + Math.round(hFast * 100) + '%');
(function () {
  var G = makeG(), v = victim(G, 5), ms = { lockId: v.id };
  G.navTarget = { kind: 'ship', id: v.id };
  var to = V.norm(V.sub(v.live.pos, G.ship.pos)), side = V.norm(V.cross(to, { x: 0, y: 0, z: 1 }));
  function at(deg) { var a = deg * Math.PI / 180; G.ship.fwd = V.norm(V.add(V.scale(to, Math.cos(a)), V.scale(side, Math.sin(a)))); return Combat.sarhLit(G, ms, v); }
  check('the cone is 60 degrees off the nose', at(55) && !at(65));
  G.ship.fwd = to; G.ship.docked = 'x';
  check('and a docked ship paints nothing', !Combat.sarhLit(G, ms, v));
})();

console.log('--- the Osprey (active radar) ---');
var oAway = shot('osprey', 20, 0.1, 'away'), oRe = shot('osprey', 20, 0.1, 'relock');
check('fire and forget: look away or relock, it still hits', oAway.hit && oRe.hit);

console.log('--- decoys ---');
function lured(id, n) {
  var c = 0;
  for (var k = 0; k < n; k++) {
    var G = makeG(); arm(G, id); var v = victim(G, 10); G.ship.fwd = { x: 0, y: 1, z: 0 };
    G.navTarget = { kind: 'ship', id: v.id };
    Combat.fireMissile(G.sys, G, 0, HOOKS);
    var ms = G.sys.missiles[0];
    Combat.spawnDecoy(G.sys, 0, ms.pos, ms.vel, 1, 8, function () { return true; });
    if (ms.decoy) c++;
  }
  return c;
}
check('a decoy lures a Hawk', lured('hawk', 10) >= 8);
check('and nothing else', lured('kestrel', 10) === 0 && lured('osprey', 10) === 0 && lured('starling', 10) === 0);
var pHawk = 0, pOsp = 0;
for (var k = 0; k < 12; k++) {
  var Gp = makeG(); arm(Gp, 'hawk'); var cop = victim(Gp, 10, { kind: 'police' }); Gp.ship.fwd = { x: 0, y: 1, z: 0 };
  Gp.navTarget = { kind: 'ship', id: cop.id }; Combat.fireMissile(Gp.sys, Gp, 0, HOOKS);
  if (fly(Gp, 90, [cop])[0] > 0) pHawk++;
  var Go = makeG(); arm(Go, 'osprey'); var cop2 = victim(Go, 10, { kind: 'police' }); Go.ship.fwd = { x: 0, y: 1, z: 0 };
  Go.navTarget = { kind: 'ship', id: cop2.id }; Combat.fireMissile(Go.sys, Go, 0, HOOKS);
  if (fly(Go, 90, [cop2])[0] > 0) pOsp++;
}
check('the law\'s decoys save a cutter from Hawks, not from an Osprey', pOsp === 12 && pHawk < pOsp, 'Hawk ' + pHawk + '/12, Osprey ' + pOsp + '/12');

console.log('--- the jammer ---');
(function () {
  var G = makeG(), keys = Combat.slotKeys(G.ship), ik = keys.filter(function (k) { return /internal/.test(k); })[0];
  G.ship.fit = G.ship.fit || {}; G.ship.fit[ik] = 'ecm'; G.ecmOn = true;
  var lost = { ir: 0, sarh: 0, arh: 0, none: 0 }, N = 300;
  ['ir', 'sarh', 'arh', 'none'].forEach(function (gd) {
    for (var i = 0; i < N; i++) {
      G.sys.missiles = [{ atPlayer: true, guide: gd, pos: V.addScaled(G.ship.pos, { x: 1, y: 0, z: 0 }, 5), vel: V.clone(G.ship.vel), dies: 1e9 }];
      Combat.updateCountermeasures(G.sys, G, 0, 1, HOOKS);
      if (G.sys.missiles[0].lost) lost[gd]++;
    }
  });
  check('ECM cannot touch a rocket', lost.none === 0);
  check('and drowns a semi-active seeker fastest', lost.sarh > lost.ir * 1.4 && lost.sarh > lost.arh * 1.4,
        'per second: ir ' + (lost.ir / N).toFixed(2) + ', arh ' + (lost.arh / N).toFixed(2) + ', sarh ' + (lost.sarh / N).toFixed(2));
})();

console.log('--- the shelf ---');
(function () {
  var G = makeG(), ports = (G.sys.ports || []).filter(function (p) { return !Combat.fleetPort(p); });
  var ok = true, lo = 0, hi = 0;
  ports.forEach(function (p) {
    var d = Combat.effectiveDev(G, p);
    if (d < 0.65) lo++; else hi++;
    if (Combat.missileSoldAt(G, p, M.osprey) !== (d >= 0.65)) ok = false;
    if (Combat.missileSoldAt(G, p, M.kestrel) !== (d >= 0.40)) ok = false;
    if (!Combat.missileSoldAt(G, p, M.starling) || !Combat.missileSoldAt(G, p, M.hawk)) ok = false;
    if (Combat.missileSoldAt(G, p, M.bootleg)) ok = false;
  });
  check('Kestrels at 0.40 development, Ospreys at 0.65, rockets and Hawks anywhere', ok && ports.length > 0,
        ports.length + ' ports (' + lo + ' under 0.65, ' + hi + ' over)');
  var scr = fs.readFileSync(path.join(SRC, 'screens.js'), 'utf8');
  check('the yard asks it, and says what each guidance is beaten by',
        /Combat\.missileSoldAt\(G, port, m\)/.test(scr) && /Combat\.GUIDE_WORDS\[m\.guide\]/.test(scr));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
