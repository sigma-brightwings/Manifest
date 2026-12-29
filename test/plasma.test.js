/* plasma.test.js - the light round a ship meeting air at speed, and the trail
 * she leaves in it (src/plasma.js, 2026-12-29). The shape and the colours are
 * asked for directly; that the game lays it, ages it, freezes it and paints it
 * is asked of the whole game, flown under node.
 *
 *     node test/plasma.test.js
 */
'use strict';
var fs = require('fs'), path = require('path');
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, P = global.Plasma, Render = global.Render;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function sum(c) { return c[0] + c[1] + c[2]; }
function rgb(s) { return s.split(',').map(Number); }

console.log('--- when the air shines ---');
(function () {
  check('nothing at an aircraft\'s speed, however thick the air', P.burning(1, 0.7).power === 0 && P.burning(1, 0.9).show === 0);
  check('nothing where there is no air to heat', P.burning(0, 9).power === 0);
  var last = -1, up = true;
  for (var g = 0; g <= 1.0001; g += 0.05) { var b = P.burning(g, 6).power; if (b < last) up = false; last = b; }
  check('and more light the harder she burns, never less', up && last > 0.9, 'at the most ' + last.toFixed(2));
  check('it starts from a wisp, not a switch', P.burning(0.1, 6).power < 0.03, P.burning(0.1, 6).power.toFixed(3));
  var body = { atmosphere: { seaDensity: 1 } }, slow = P.glowOf(body, 0.02, 3), fast = P.glowOf(body, 0.02, 6);
  check('the hull\'s own scale: faster is hotter, thicker is hotter', fast > slow && P.glowOf(body, 0.08, 3) > slow && P.glowOf(body, 0, 6) === 0);
})();

console.log('--- the colour is the air\'s ---');
(function () {
  var words = { 'thin carbon dioxide, trace argon': 'carbon', 'a thin CO2 haze, bone dry': 'carbon', 'hydrogen/helium/methane': 'hydrogen',
                'sulfur dioxide and ash, superheated': 'sulphur', 'a whisper of methane over ice': 'methane', 'nitrogen/oxygen, humid': 'nitrogen',
                'thin nitrogen/carbon dioxide': 'nitrogen' };
  Object.keys(words).forEach(function (w) { check(w + ' burns as ' + words[w], P.airOf({ composition: w }) === words[w], P.airOf({ composition: w })); });
  check('a world with no words for its air is taken as nitrogen', P.airOf({}) === 'nitrogen' && P.airOf(null) === 'nitrogen');
  /* What the spectrograph can really say, in the systems the game makes. */
  var seen = {}, odd = [];
  ['kawartha', 'beaverton', 'driftwood', 'manifest'].forEach(function (seed) {
    global.Gen.generateSystem(seed).bodies.forEach(function (b) {
      if (!b.atmosphere) return;
      var k = P.airOf(b); seen[k] = (seen[k] || 0) + 1;
      if (!P.AIRS[k]) odd.push(b.composition);
    });
  });
  check('every air in four systems has a colour, and they are not all one', !odd.length && Object.keys(seen).length > 1, JSON.stringify(seen));
  var n = rgb(P.colour({}, 7)), c = rgb(P.colour({ composition: 'thin carbon dioxide' }, 7)), n0 = rgb(P.colour({}, 1.5));
  check('carbon dioxide burns bluer than it is red, nitrogen the other way', c[2] > c[0] && n[0] > n[2], c.join() + ' / ' + n.join());
  check('nitrogen starts orange and gains blue with speed', n0[2] < 40 && n[2] > n0[2], n0.join() + ' -> ' + n.join());
})();

console.log('--- the shape of the wake ---');
(function () {
  var half = 0.01, at = function (x) { return P.widthAt(half, x * 2 * half, 0) / half; };
  check('as wide as her at her middle', at(0) > 0.95 && at(0) < 1.2, at(0).toFixed(2));
  check('closing to a neck behind her', at(1.3) < 0.5 && at(1.3) < at(0.5), at(1.3).toFixed(2));
  check('and spreading again from there, slowly', at(10) > at(1.3) && at(200) > at(10) && at(200) < 5, at(10).toFixed(2) + ', ' + at(200).toFixed(2));
  check('what is left in the sky goes on widening', P.widthAt(half, 100, 20) > 2 * P.widthAt(half, 100, 2));
  var b = P.burning(0.8, 6.5), q = { air: 'nitrogen', power: b.power, ion: b.ion, half: half, life: P.lifeOf(b, half) };
  function lum(a) { return sum(P.lightAt(q, a * 6.5, a, [0, 0, 0])); }
  check('brightest at her, dimmer down the wake', lum(0.002) > lum(0.05) && lum(0.05) > lum(3));
  check('the trail comes up after she has passed, then fades', lum(1.4) > lum(0.25) && lum(1.4) > lum(6) && lum(6) > lum(15), [0.25, 1.4, 6, 15].map(function (a) { return lum(a).toFixed(2); }).join(' '));
  check('and is out when its time is up', lum(q.life) < 0.01 * lum(1.4), 'after ' + q.life.toFixed(0) + ' s');
  var end = P.lightAt(q, 60, 9, [0, 0, 0]), near = P.lightAt(q, 0.001, 0, [0, 0, 0]);
  check('orange at her, pale green where it is dying', near[0] > near[1] && end[1] > end[0], end.map(function (x) { return x.toFixed(2); }).join());
  check('a hard entry in a big ship leaves the longest one, and there is a most', P.lifeOf(P.burning(1, 9), 0.2) > P.lifeOf(P.burning(0.3, 3), 0.004) && P.lifeOf(P.burning(1, 9), 9) <= P.LIFE_MAX);
})();

/* ---- the whole game ------------------------------------------------------ */
H.start(); G.tutorial = null; H.frame();
var s = G.ship, world = G.sys.bodies.filter(function (b) { return b.atmosphere && b.type === 'terran'; })[0] ||
                        G.sys.bodies.filter(function (b) { return b.atmosphere && b.kind === 'planet'; })[0];
/* Put her in the air of it, going across at `v` km/s through that air. */
function place(alt, v) {
  s.docked = null; s.dockedAt = null; s.tether = null; s.landed = false; s.landedOn = null; s.landedAt = null; s.arrival = null;
  G.aboard = null; G.walk = null; G.navTarget = null; G.warpIndex = 0; G.paused = false; G.menu = null; G.title = null; G.message = null;
  s.hullMax = s.hullHp = 1e9; s.heat = 0; s.crashed = false; s.thrust = V.zero(); s.throttle = 0;
  var bs = Sim.bodyState(world, G.sys, G.t);
  s.pos = V.add(bs.pos, { x: 0, y: 0, z: world.radius + alt });
  hold(v);
}
var WAY = { x: 1, y: 0, z: 0 };
function hold(v) {
  var a = Sim.atmosphereContext(s.pos, G.sys, G.t), av = a ? Sim.airVelocity(a, s.pos) : V.zero();
  s.vel = V.add(av, V.scale(WAY, v));
  s.fwd = V.clone(WAY); s.up = { x: 0, y: 0, z: 1 }; s.right = V.norm(V.cross(s.fwd, s.up));
}
function fly(sec, v, ms) { for (var i = 0, n = Math.round(sec * 1000 / ms); i < n; i++) { hold(v); H.frame(ms); } }
var alt = world.atmosphere.top * 0.35;
function me() { return G.plasma && G.plasma.by.player; }

console.log('--- flown: ' + world.name + ', ' + alt.toFixed(0) + ' km up ---');
place(alt, 6); fly(6, 6, 50);
(function () {
  var tr = me();
  check('a ship at 6 km/s in the air is alight and leaves a trail', !!tr && !!tr.live && tr.pts.length >= 10, tr && tr.pts.length + ' points, glow ' + s.reentryGlow.toFixed(2));
  if (!tr) return;
  var far = V.dist(tr.pts[0].p, s.pos), len = Render.hullLength(s);
  check('miles of it, not a few ship lengths', far > 20 && far > 200 * len, far.toFixed(0) + ' km');
  /* The world is going round its star at tens of km/s: a trail left where it
   * was made, and not carried along, would be in space by now. */
  var q0 = tr.pts[0], now = V.addScaled(q0.p, q0.v, G.t - q0.t), w0 = Sim.bodyState(world, G.sys, q0.t).pos, w1 = Sim.bodyState(world, G.sys, G.t).pos;
  check('what is laid stays in the air it was laid in', V.dist(V.sub(now, w1), V.sub(q0.p, w0)) < 0.5, (1000 * V.dist(V.sub(now, w1), V.sub(q0.p, w0))).toFixed(0) + ' m in ' + (G.t - q0.t).toFixed(1) + ' s');
  /* The eye beside her, as the outside view has it. */
  var f = WAY, eye = V.add(s.pos, { x: -3 * len, y: -4 * len, z: len });
  var cam = { eye: eye, f: V.norm(V.sub(s.pos, eye)), flen: 800 };
  cam.r = V.norm(V.cross(cam.f, { x: 0, y: 0, z: 1 })); cam.u = V.cross(cam.r, cam.f);
  var ss = P.samples(G, tr, eye, false), bad = ss.filter(function (q) { return !(q.w > 0) || !isFinite(q.p.x + q.p.y + q.p.z + sum(q.c)); });
  check('it reaches the painters whole', ss.length > 20 && !bad.length, ss.length + ' samples');
  var n = P.build(G, cam, {}), again = P.build(G, cam, {}), seat = P.build(G, cam, { seat: true });
  check('and the GPU as a few hundred corners, one draw', n > 300 && n < 2000 && n === again, n + '');
  check('with no skin of light round your own head in the seat', seat < n, seat + '');
})();

console.log('--- frozen, sped up, gone ---');
(function () {
  G.paused = true;
  var c0 = G.plasma.clock, k = me().pts.length, t0 = G.t;
  for (var i = 0; i < 20; i++) H.frame(50);
  check('a paused game holds it still', G.plasma.clock === c0 && me().pts.length === k && G.t === t0);
  G.paused = false;
  function lay(ms) { G.plasma = null; place(alt, 6); fly(5, 6, ms); return me().pts.length; }
  var a = lay(16), b = lay(50);
  check('the same trail at 60 frames a second and at 20', Math.abs(a - b) <= 1, a + ' and ' + b);
  /* Straight up out of the air, and wait. */
  place(alt, 6); fly(3, 6, 50);
  var hadLife = Math.max.apply(null, me().pts.map(function (q) { return q.life; }));
  place(world.atmosphere.top * 4, 0.1);
  H.frame(50);
  check('a jump out of it draws no line across the sky', !me() || !me().live);
  place(alt, 6); fly(3, 6, 50);
  var kept = me();
  G.ship.docked = null; s.pos = V.add(s.pos, { x: 0, y: 0, z: world.atmosphere.top * 4 });
  for (i = 0; i < Math.ceil(hadLife) + 2; i++) { for (var j = 0; j < 20; j++) H.frame(50); }
  check('and what she left fades away by itself', kept.pts.length === 0 && !me(), 'inside ' + Math.ceil(hadLife) + ' s');
  place(alt, 6); fly(2, 6, 50);
  G.t -= 500; P.age(G);
  check('an older save of the same system does not keep a trail from its future', !me());
  G.t += 500;
  place(alt, 6); fly(2, 6, 50);
  var other = { sys: G.sys, t: G.t, plasma: G.plasma }; other.sys = {};
  check('nor another system the one you left', P.store(other).order.length === 0);
})();

console.log('--- how much there can be ---');
(function () {
  var g = { sys: {}, t: 0, plasma: null }, box = [0.02, 0.01, 0.05], air = { x: 0, y: 0, z: 0 }, most = 0;
  for (var i = 0; i < 400; i++) {
    g.t = i * 0.25;
    for (var j = 0; j < 20; j++) {
      P.lay(g, { key: j ? 's' + j : 'player', ship: { pos: { x: g.t * 6, y: j, z: 0 }, right: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 0, z: 1 }, fwd: { x: 1, y: 0, z: 0 } },
                 box: box, body: {}, flow: { x: 1, y: 0, z: 0 }, speed: 6, glow: 1, drift: air, sparks: 1 });
    }
    P.age(g);
    g.plasma.order.forEach(function (k) { most = Math.max(most, g.plasma.by[k].pts.length); });
  }
  check('twenty ships at once are held to ' + P.MAX_TRAILS + ' trails, and yours is one', g.plasma.order.length === P.MAX_TRAILS && !!g.plasma.by.player);
  check('a trail never outgrows its share', most <= P.MAX_PTS, most + ' points');
  var cam = { eye: { x: g.t * 6 - 0.1, y: -0.2, z: 0.1 }, f: { x: 0, y: 1, z: 0 }, r: { x: 1, y: 0, z: 0 }, u: { x: 0, y: 0, z: 1 }, flen: 800 };
  check('nor all of them the buffer', P.build(g, cam, {}) <= P.CAP);
})();

console.log('--- the others ---');
(function () {
  /* The velocity a ship on the timetable is listed with is not how she moves
   * near a port, so this one says she is standing still and is not. */
  var real = Sim.shipsAll, t0 = null;
  place(world.atmosphere.top * 0.6, 0.2); s.pos.y += 40;
  Sim.shipsAll = function (sys, t) {
    if (t0 === null) { t0 = t; }
    return [{ id: 'plasma-test', name: 'Test Runner', pos: V.add(Sim.bodyState(world, sys, t).pos, { x: 6 * (t - t0), y: 0, z: world.radius + alt }), vel: V.zero(), fwd: WAY, up: { x: 0, y: 0, z: 1 },
              right: { x: 0, y: -1, z: 0 }, size: 0.03, type: 'freighter', hull: s.hullId, spec: {}, faction: null }];
  };
  var threw = null;
  try { G.plasma = null; for (var i = 0; i < 60; i++) H.frame(50); } catch (e) { threw = e; }
  Sim.shipsAll = real;
  var tr = G.plasma && G.plasma.by['splasma-test'];
  check('another ship coming in lights up as you do', !threw && !!tr && tr.pts.length > 3, threw ? threw.stack.split('\n').slice(0, 2).join(' ') : tr ? tr.pts.length + ' points' : 'none');
  check('at the speed she really moves, not the one she is listed with', !!tr && Math.abs(tr.pts[tr.pts.length - 1].speed - 6) < 1, tr && tr.pts[tr.pts.length - 1].speed.toFixed(2) + ' km/s');
})();

console.log('--- it only looks ---');
(function () {
  function run(on) {
    var lay = P.lay; if (!on) P.lay = function () { return null; };
    G.plasma = null; G.t = Math.round(G.t); place(alt, 6); s.heat = 0; s.heatShed = 5; s.hullHp = 1000;
    var t = G.t;
    for (var i = 0; i < 40; i++) H.frame(50);
    P.lay = lay; G.t = t;
    return [s.heat, s.hullHp, s.reentryGlow, s.heatFlux].map(function (x) { return (x || 0).toPrecision(9); }).join();
  }
  var a = run(true), b = run(false);
  check('heat, damage and glow are the same with it and without it', a === b, a);
  check('and nothing of it is written into the ship', Object.keys(s).sort().join().indexOf('plasma') < 0);
  var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'plasma.js'), 'utf8');
  check('no random numbers in it', !/Math\.random|Date\.now|performance/.test(src));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
