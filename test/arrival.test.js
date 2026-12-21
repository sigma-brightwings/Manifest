/* arrival.test.js — a ship braking out of slipspace on her shield, and the
 * rift she leaves behind her (2026-12-17).
 *
 *     node test/arrival.test.js
 *
 * Astra asked for the shield to "light up like UV and then visible and then"
 * infrared as she sheds the corridor's speed, and for "the sort of arcing,
 * torn open rift behind the ship" in the arrival wake's colour. The curves
 * are pure functions of the seconds since she came out (Slipspace.
 * arrivalBrake, arrivalRift) and the colour is Render.arrivalGlow, so the
 * whole look can be pinned here without a screen. Whether it LOOKS right is
 * a playtest; this proves the order of the colours, that it ends, and that
 * the shell takes the colour it is given.
 */
var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }

global.window = global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
var Slip = require('../src/slipspace.js');

console.log('--- the brake ---');
(function () {
  var b0 = Slip.arrivalBrake(0);
  check('she comes out at full corridor speed', b0.u === 1, b0.u);
  /* Sample the whole curve and record each band in the order it appears,
   * with how long it lasts. */
  var seq = [], last = null, since = 0, prevU = 1, uOk = true, peakT = 0, peakAt = 0;
  var dt = 0.02, end = Slip.ARRIVAL_SECONDS + 1;
  for (var t = 0.2; t <= end; t += dt) {
    var b = Slip.arrivalBrake(t);
    if (b.u > prevU + 1e-12) uOk = false;
    prevU = b.u;
    if (b.T > peakT) { peakT = b.T; peakAt = t; }
    if (b.band !== last) { if (last) seq.push([last, t - since]); last = b.band; since = t; }
  }
  seq.push([last, end - since]);
  var order = seq.map(function (s) { return s[0]; }).join(' > ');
  check('ultraviolet, then visible, then infrared, then cold', order === 'uv > visible > ir > cold', order);
  var len = {}; seq.forEach(function (s) { len[s[0]] = s[1]; });
  check('a few seconds in the ultraviolet', len.uv > 3 && len.uv < 9, (len.uv || 0).toFixed(1) + ' s');
  check('long enough in the visible to see it', len.visible > 1.5 && len.visible < 5, (len.visible || 0).toFixed(1) + ' s');
  check('and an infrared glow as she cools', len.ir > 2 && len.ir < 8, (len.ir || 0).toFixed(1) + ' s');
  check('her speed only ever falls', uOk);
  check('and she stops', Slip.arrivalBrake(Slip.ARRIVAL_SECONDS).u === 0);
  check('the shield goes far past white-hot', peakT > 20000, Math.round(peakT) + ' K');
  check('and peaks as she comes out, not later', peakAt < 1.5, peakAt.toFixed(2) + ' s');

  var cooling = true, prevT = Infinity;
  for (var t2 = 1.5; t2 <= end; t2 += dt) {
    var T = Slip.arrivalBrake(t2).T;
    if (T > prevT + 1e-9) cooling = false;
    prevT = T;
  }
  check('after the peak it only cools', cooling);
  check('it ends', Slip.arrivalBrake(Slip.ARRIVAL_SECONDS).done && !Slip.arrivalBrake(Slip.ARRIVAL_SECONDS - 0.1).done);
  check('it is the same every time (no Math.random)',
        JSON.stringify(Slip.arrivalBrake(3.21)) === JSON.stringify(Slip.arrivalBrake(3.21)));
  check('time before the rift is the moment of it', Slip.arrivalBrake(-5).u === 1);
})();

/* THE BRAKE BY DRAG FACTOR (2026-12-21). Astra: "can we have the shields
 * turned up higher for faster braking". The shield pips she holds as she
 * comes out scale the drag (shieldbrake.js has the table and the price);
 * here the curve itself: factor 1 is the curve as it was, value for value,
 * and the five factors stop her when tools/measure-brake.js said they do. */
console.log('--- the brake by drag factor ---');
(function () {
  var same = true;
  for (var t = 0; t <= 18; t += 0.37) {
    var a = Slip.arrivalBrake(t), b = Slip.arrivalBrake(t, 1);
    if (a.u !== b.u || a.T !== b.T || a.run !== b.run || a.band !== b.band || a.done !== b.done) same = false;
  }
  check('factor 1 is the curve as it was', same);
  function peak(f) { var m = 0; for (var t = 0; t < 20; t += 0.05) m = Math.max(m, Slip.arrivalBrake(t, f).T); return m; }
  var want = [[0.4, 16.3], [0.65, 13.5], [1, 11.3], [1.5, 9.5], [2.2, 8.0]];
  want.forEach(function (w) {
    var s = Slip.arrivalStop(w[0]);
    check('drag x' + w[0] + ' stops her at ' + w[1] + ' s', Math.abs(s - w[1]) <= 0.1, s.toFixed(2));
    check('drag x' + w[0] + ': stopped means u is 0', Slip.arrivalBrake(s + 0.05, w[0]).u === 0);
    check('drag x' + w[0] + ': still moving just before', Slip.arrivalBrake(s - 0.3, w[0]).u > 0);
    var end = Slip.arrivalSeconds(w[0]), b = Slip.arrivalBrake(end, w[0]);
    check('drag x' + w[0] + ': done at arrivalSeconds, and cold', b.done && b.band === 'cold', end + ' s ' + Math.round(b.T) + ' K');
    check('drag x' + w[0] + ': not done before she has stopped', !Slip.arrivalBrake(s - 0.1, w[0]).done);
  });
  check('a harder brake burns hotter', peak(2.2) > peak(1) && peak(1) > peak(0.4), [peak(0.4), peak(1), peak(2.2)].map(Math.round).join(' '));
  check('the plain length is unchanged', Slip.arrivalSeconds(1) === Slip.ARRIVAL_SECONDS && Slip.arrivalSeconds() === Slip.ARRIVAL_SECONDS);
})();

console.log('--- the rift ---');
(function () {
  var r = Slip.arrivalRift(0.4);
  check('it rips open in under half a second', r.open > 0.99, r.open.toFixed(3));
  check('and gapes', r.gape > 0.99);
  check('arcs reach her as she comes clear', Slip.arrivalRift(0.3).reach > 0.5);
  check('and snap once she is away', Slip.arrivalRift(1.8).reach === 0);
  var mid = Slip.arrivalRift(6);
  check('it is closing a few seconds on', mid.gape > 0.1 && mid.gape < 0.9, mid.gape.toFixed(2));
  var shut = Slip.arrivalRift(11.5);
  check('and shut by the time the shield is cold', shut.gape < 1e-9 && shut.alpha < 1e-9 && shut.done);
  var ok = true;
  for (var t = 0; t < 13; t += 0.05) { var q = Slip.arrivalRift(t); if (q.alpha > 1 || q.gape > 1 || q.alpha < 0) ok = false; }
  check('never more than fully open, never negative', ok);
})();

console.log('--- the colour ---');
global.document = { createElement: function () { return { getContext: function () { return null; } }; } };
var Render = require('../src/render.js');
(function () {
  var g = Render.arrivalGlow;
  var uv = g(20000), vis = g(5800), ir = g(2000), cold = g(500);
  check('in the ultraviolet it reads violet', uv.rgb[2] > uv.rgb[1] && uv.rgb[0] > uv.rgb[1], uv.rgb.join(','));
  check('through the visible it is near white at the peak', Math.min.apply(null, vis.rgb) > 200, vis.rgb.join(','));
  check('in the infrared it reads crimson', ir.rgb[0] > 2 * ir.rgb[1] && ir.rgb[0] > ir.rgb[2], ir.rgb.join(','));
  check('cold is nothing', cold.k === 0);
  check('dimmer as it cools', uv.k > vis.k && vis.k > ir.k && ir.k > 0, [uv.k, vis.k, ir.k].map(function (k) { return k.toFixed(2); }).join(' > '));
  check('full brightness at the hottest', g(30000).k === 1);
})();

console.log('--- the shell takes the heat ---');
(function () {
  var fills = [];
  var ctx = { save: function () {}, restore: function () {}, beginPath: function () {}, moveTo: function () {},
              lineTo: function () {}, closePath: function () {}, fill: function () { fills.push(this.fillStyle); },
              set fillStyle(v) { this._f = v; }, get fillStyle() { return this._f; } };
  var frame = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  var cam = { eye: { x: 0, y: 0, z: -10 },
              project: function (p) { return { x: 400 + p.x * 1000, y: 300 - p.y * 1000, scale: 1000, depth: p.z + 10 }; } };
  var heat = { rgb: [153, 97, 255], k: 1, u: 1 };
  /* No charge and no hit: dark, as any idle stranger's field is. */
  var n0 = Render.drawShellField(ctx, cam, frame, 0.03, 'fighter', 0, 0, [], 0);
  check('an idle field with no heat draws nothing', n0 === 0, n0);
  fills = [];
  var n1 = Render.drawShellField(ctx, cam, frame, 0.03, 'fighter', 0, 0, [], 0, heat);
  check('a hot field draws even with nothing else lighting it', n1 > 0, n1);
  check('in the colour it was given', fills.length && fills.every(function (f) { return f.indexOf('rgba(153,97,255,') === 0; }), fills[0]);
  /* The braking face: lit harder while she is still fast. */
  var sum = function (list) { return list.reduce(function (a, f) { return a + parseFloat(f.split(',')[3]); }, 0); };
  var fast = sum(fills);
  fills = [];
  Render.drawShellField(ctx, cam, frame, 0.03, 'fighter', 0, 0, [], 0, { rgb: heat.rgb, k: 1, u: 0 });
  check('brighter while she is still shedding speed', fast > sum(fills) * 1.2, fast.toFixed(1) + ' vs ' + sum(fills).toFixed(1));

  /* AT REST IN A STAR'S WIND (2026-12-17): a faint rose, mostly on the side
   * the wind comes from, and nothing when there is no wind. */
  var rgbOf = function (f) { return f.slice(5).split(',').slice(0, 3).map(Number); };
  fills = [];
  /* 0.45 is SHIELD_IDLE_LIT in main.js, the field as it actually rests.
   * At 0.12 most calm faces fall under the draw cutoff, and the ratio
   * mostly counted faces that only exist because of the wind. */
  Render.drawShellField(ctx, cam, frame, 0.03, 'fighter', 1, 0.45, [], 0);
  var calm = fills.slice(), calmSum = sum(calm);
  fills = [];
  Render.drawShellField(ctx, cam, frame, 0.03, 'fighter', 1, 0.45, [], 0, null, { k: 0.8, dir: { x: 1, y: 0, z: 0 } });
  var windy = fills.slice();
  var redder = function (list) { return list.reduce(function (a, f) { var c = rgbOf(f); return a + (c[0] - c[2]); }, 0) / Math.max(1, list.length); };
  check('a field at rest in a star\'s wind turns rose', redder(windy) > redder(calm) + 40,
        redder(calm).toFixed(0) + ' -> ' + redder(windy).toFixed(0) + ' (red minus blue)');
  check('and glows a little more for it, not a lot', sum(windy) > calmSum && sum(windy) < calmSum * 3,
        calmSum.toFixed(2) + ' -> ' + sum(windy).toFixed(2));
  fills = [];
  Render.drawShellField(ctx, cam, frame, 0.03, 'fighter', 1, 0.45, [], 0, heat, { k: 0.8, dir: { x: 1, y: 0, z: 0 } });
  check('a working field shows its heat, not the wind', fills.every(function (f) { return f.indexOf('rgba(153,97,255,') === 0; }));
})();

/* THE TABLES ARE COUNTED (2026-12-21, review). A part-paid brake gives a
 * factor anywhere between 1 and the full one, and the jump page asks for
 * its stopping time every frame while the shield recharges: six hundred
 * frames made six hundred tables, 20 MB of them. The factor is now taken
 * to the nearest twentieth, which keeps the five on the table exact
 * (0.4, 0.65, 1, 1.5, 2.2) and means there are at most 77 tables ever. */
console.log('--- the tables are counted ---');
(function () {
  var seen = {}, n = 0;
  for (var i = 0; i < 600; i++) {
    var st = Slip.arrivalStop(1 + 1.2 * i / 599);
    if (!seen[st]) { seen[st] = true; n++; }
  }
  check('six hundred factors between 1 and 2.2 make at most 25 curves', n <= 25, n + ' distinct stopping times');
  check('and still more than a handful, so a part-paid brake is a part brake', n >= 20, String(n));
  check('a factor a hair off a step is that step', Slip.arrivalStop(1.51) === Slip.arrivalStop(1.5) && Slip.arrivalBrake(3, 1.51).T === Slip.arrivalBrake(3, 1.5).T);
  var exact = [[0.4, 16.3], [0.65, 13.5], [1, 11.3], [1.5, 9.5], [2.2, 8.0]];
  check('the five on the table stop when they did', exact.every(function (e) { return Math.abs(Slip.arrivalStop(e[0]) - e[1]) < 0.06; }),
        exact.map(function (e) { return Slip.arrivalStop(e[0]).toFixed(2); }).join(' '));
  var prev = Infinity, mono = true;
  for (var f = 0.2; f <= 4.0001; f += 0.05) { var sv = Slip.arrivalStop(f); if (sv > prev + 1e-9) mono = false; prev = sv; }
  check('a harder brake never stops later', mono);
})();

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
