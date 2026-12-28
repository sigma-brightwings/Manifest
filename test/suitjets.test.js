/* suitjets.test.js - the suit's jets, on foot (2026-12-27, src/walk.js jet).
 *
 *     node test/suitjets.test.js
 *
 * The key that lifts the ship lifts you when you are out of the seat. The
 * arithmetic first (what it costs, how far it goes, what stops it), then the
 * real game with the key held: a station's deck, your own ship, the seat. */
'use strict';
var pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('ok   ' + m); } else { fail++; console.log('FAIL ' + m); } }
var H = require('./headless-boot.js'), W = global.window, G = H.G, Walk = W.Walk, FF = W.FabFloor, Eva = W.Eva;

/* ---- what the pack holds ------------------------------------------------------ */
ok(Math.abs(Walk.JET_DV - Eva.THRUST * 1000 * Eva.GAS_S) < 1e-9, 'it is the spacewalk\'s pack: ' + Walk.JET_DV + ' m/s of gas');
ok(Math.abs(Walk.JET_FLOAT - Eva.THRUST * 1000) < 1e-9, 'and with no weight it pushes as hard as it does out there');
var P = Walk.layout('port-7', { seed: 'kawartha', ships: [{ id: 'me', size: 'M', name: 'Long Haul', current: true }] });
function at(kind) {
  var w = Walk.start(P), r = P.rooms.filter(function (q) { return q.kind === kind; })[0];
  w.x = (r.x0 + r.x1) / 2; w.z = (r.z0 + r.z1) / 2; w.room = r;
  return w;
}
/* Held for `hold` seconds, until you are down again. */
function hop(w, g, hold, hz) {
  var t = 0, out = { top: 0, air: 0 }, dt = 1 / hz;
  w.g = g;
  while (t < 60) {
    Walk.step(w, { r: t < hold }, dt);
    t += dt;
    if (w.hop) { out.air += dt; out.top = Math.max(out.top, w.hop); }
    else if (out.air) break;
  }
  return out;
}
var tops = [20, 60, 144].map(function (hz) { return hop(at('berth'), 9.81, 1, hz).top; });
ok(tops[0] > 0.8 && Math.max.apply(0, tops) - Math.min.apply(0, tops) < 0.25, 'a second of it at 1 g lifts you about a metre, whatever the frame rate (' + tops.map(function (t) { return t.toFixed(2); }).join(', ') + ')');
var full = hop(at('berth'), 9.81, 30, 60), moon = hop(at('berth'), 1.6, 30, 60);
ok(full.air > 3 && full.air < 4.5, 'held until it is dry, you are up ' + full.air.toFixed(1) + ' s at 1 g');
ok(moon.air > full.air * 3, 'and ' + moon.air.toFixed(1) + ' s at a moon\'s 0.16');
var w = at('berth');
hop(w, 9.81, 30, 60);
Walk.step(w, { r: true }, 1 / 60);
ok(!w.hop && w.jetWhy === 'dry' , 'dry, it says so and leaves you on the floor');
for (var i = 0; i < 7 * 60; i++) Walk.step(w, {}, 1 / 60);
ok(Walk.gasOf(w) === Walk.JET_DV, 'standing a few seconds fills it');

/* ---- what stops you ------------------------------------------------------------ */
['berth', 'corridor', 'bar'].forEach(function (k) {
  var q = at(k), high = hop(q, 1.6, 8, 60).top;
  ok(Math.abs(high - (q.room.y1 - Walk.CROWN)) < 0.02, k + ': your head stops short of the ceiling (up ' + high.toFixed(2) + ' m under ' + q.room.y1 + ' m)');
});
var low = JSON.parse(JSON.stringify(P));
low.rooms.forEach(function (r) { r.low = true; });
var cr = Walk.start(P); cr.plan = low;
Walk.step(cr, { r: true }, 1 / 60);
ok(!cr.hop && cr.jetWhy === 'low' && Walk.gasOf(cr) === Walk.JET_DV, 'in a crawlspace it will not lift you, says why, and burns nothing');
var under = at('berth'); under.over = 2.2;
ok(Math.abs(hop(under, 1.6, 8, 60).top - (2.2 - Walk.CROWN)) < 0.02, 'nor up into the belly of a ship over you');
/* Every door, from both sides, flown at with the jets held: through it only
 * with your head under its top. */
var bad = 0, through = 0;
P.doors.forEach(function (d) {
  [1, -1].forEach(function (s) {
    var q = Walk.start(P), z = d.axis === 'z';
    q.x = z ? (d.x0 + d.x1) / 2 : d.at + s * 1.6; q.z = z ? d.at + s * 1.6 : (d.z0 + d.z1) / 2;
    q.yaw = z ? (s > 0 ? Math.PI : 0) : (s > 0 ? -Math.PI / 2 : Math.PI / 2); q.g = 1.6;
    var was = d.shut; d.shut = false;
    for (var n = 0; n < 60 * 14; n++) {
      Walk.step(q, { r: n < 60 * 5, w: true }, 1 / 60);
      var off = (z ? q.z : q.x) - d.at;
      if (Math.abs(off) < 0.05) { through++; if (q.hop > Math.max(0, d.h - Walk.CROWN) + 1e-6) bad++; }
    }
    d.shut = was;
  });
});
ok(through > 0 && !bad, 'no door on the deck is flown through above its top (' + P.doors.length + ' doors, both ways)');

/* ---- in the fab ----------------------------------------------------------------- */
var F = FF.layout('x', { size: 'm' }), f = FF.start(F), y0 = f.y;
f.vx = f.vy = f.vz = 0;
for (i = 0; i < 60; i++) FF.step(f, { r: true }, 1 / 60);
ok(f.y > y0 + 0.2 && f.vy > 0.4, 'floating, R takes you up (' + (f.y - y0).toFixed(2) + ' m in a second)');
for (i = 0; i < 150; i++) FF.step(f, { f: true }, 1 / 60);
ok(f.vy < 0, 'and F takes you down again');
ok(Walk.gasOf(f) > Walk.JET_DV * 0.9, 'for next to no gas, with no weight to hold up');
var car = [0.05, 1].map(function (g) {
  var c = FF.start(F), n = 0, up = 0;
  c.vx = c.vy = c.vz = 0;
  for (; n < 60 * 3; n++) FF.ride(c, {}, 1 / 60, g);
  var floor = c.y;
  for (n = 0; n < 30; n++) { FF.ride(c, { r: true }, 1 / 60, g); up = Math.max(up, c.y - floor); }
  return { up: up, used: Walk.JET_DV - Walk.gasOf(c) };
});
ok(car[0].up > 0.1 && car[1].up > 0.1 && car[1].used > car[0].used * 3, 'in the crew lift it lifts you at any weight, and costs more the more you weigh (' + car.map(function (c) { return c.used.toFixed(1); }).join(' and ') + ' m/s)');

/* ---- out in space ---------------------------------------------------------------- */
function suit(k) {
  var keys = {}, e = Eva.start({ pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } });
  keys[k] = true;
  Eva.step(e, keys, 1, {});
  return e.vel.z;
}
ok(suit('r') === suit(' ') && suit('f') === suit('crouch') && suit('r') > 0 && suit('f') < 0, 'on a spacewalk R and F are up and down as well');

/* ---- the game ---------------------------------------------------------------------- */
H.start('kawartha');
for (i = 0; i < 3; i++) H.frame(16);
G.viewMode = 'cockpit';
var port = G.sys.ports.filter(function (p) { return p.market && !p.surface && !p.seaPlatform; })[0];
W.Sim.dockShip(G.ship, port, G.sys, G.t);
function press(k, o) {
  var stopped = false;
  o = o || {};
  H.listeners.keydown.forEach(function (fn) { fn({ key: k, code: o.code || '', repeat: false, shiftKey: false, ctrlKey: !!o.ctrl, preventDefault: function () { stopped = true; }, stopPropagation: function () {} }); });
  return stopped;
}
function frames(s) { for (var n = 0; n < Math.round(s * 20); n++) H.frame(50); }
function heard(run) {
  var n = 0, fx = W.Sound.fx;
  W.Sound.fx = function (name) { if (name === 'jet') n++; return fx.apply(this, arguments); };
  run();
  W.Sound.fx = fx;
  return n;
}
function deck(name, least) {
  var g = G.walk, eye = Walk.eyeOf(g), hiss, gas = G.ship.fuel;
  H.boxes = true;
  hiss = heard(function () { press('r'); frames(0.6); });
  ok(g.hop > least && Walk.eyeOf(g) > eye + least * 0.9, name + ': R lifts you (' + g.hop.toFixed(2) + ' m)');
  ok(hiss > 1, name + ': you hear it');
  ok(H.texts.some(function (t) { return t === 'SUIT JETS'; }), name + ': the pack\'s gauge is up');
  var mine = H.textBoxes.filter(function (b) { return b.s === 'SUIT JETS' || /^(\d+%|DRY)$/.test(b.s) && b.y0 > H.textBoxes.filter(function (q) { return q.s === 'SUIT JETS'; })[0].y0 - 2; }), over = [];
  mine.forEach(function (a) { H.textBoxes.forEach(function (b) { if (a !== b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) over.push(a.s + ' / ' + b.s); }); });
  H.boxes = false;
  ok(mine.length > 0 && !over.length, name + ': with nothing written over it (' + over.join('; ') + ')');
  H.keyup('r'); frames(3);
  ok(!g.hop, name + ': let go, you are back on the deck');
  ok(G.ship.docked === port.id && G.ship.fuel === gas, name + ': and the ship has not stirred');
  frames(6); H.texts = []; H.frame(50);
  ok(!H.texts.some(function (t) { return t === 'SUIT JETS'; }), name + ': and full again, it is put away');
}
G.startWalk();
/* Out from under her, where she is not in the way. */
var spine = G.walk.plan.rooms.filter(function (r) { return r.id === 'spine'; })[0];
G.walk.x = (spine.x0 + spine.x1) / 2; G.walk.z = (spine.z0 + spine.z1) / 2; H.frame(50); H.frame(50);
deck('on a station', 0.3);
press('Control', { code: 'ControlLeft' });
ok(press('r', { ctrl: true }), 'ducked, Ctrl and R is not the browser\'s reload');
H.keyup('r'); H.keyup('Control');
G.walk = null; G.keys = {};
H.frame(50); press('o'); H.keyup('o'); H.frame(50);
ok(G.walk && G.walk.ship, 'out of the seat, aboard');
if (G.walk) deck('aboard your ship', 0.05);      // as far as her ceiling lets it

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
