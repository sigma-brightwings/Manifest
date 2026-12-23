/* greebles.test.js — the lit fittings in the cockpit (2026-10-15).
 *
 *     node test/greebles.test.js
 *
 * What it holds: each hull has its own panel, two ships of one hull are not
 * wired identically, the same ship always is, the bars that can read the
 * ship do, and master caution means something. The look and the frame cost
 * were checked in the running game; see claude/cockpit-greebles.md.
 */
global.window = global.window || global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
require('../src/generate.js');
require('../src/sim.js');
var Combat = require('../src/combat.js');
require('../src/hulls.js');
require('../src/render.js');
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

function ship(hullId, bornId) {
  var h = Combat.HULLS[hullId];
  return { hullId: hullId, bornId: bornId || hullId + '-1', dryMass: h.dryMass,
           fuel: 30, fuelCap: 37, thrusterFuel: 16, thrusterCap: 16,
           hull: h.hullMax, hullMax: h.hullMax, shield: 0, shieldCap: 0, throttle: 0 };
}
function layout(s) { return R.greebleLayout(s, R.cockpitSpec(s)); }
function sig(L) { return JSON.stringify(L.items.map(function (i) { return [i.pts, i.fill || i.on, i.mode]; })); }

console.log('--- layouts ---');
var hulls = ['dart', 'talon', 'peregrine', 'mule'], L = {};
hulls.forEach(function (h) { L[h] = layout(ship(h)); });
check('every hull has a panel', hulls.every(function (h) { return L[h].items.length > 300; }),
      hulls.map(function (h) { return h + ' ' + L[h].items.length; }).join(', '));
check('and no two hulls share one', new Set(hulls.map(function (h) { return sig(L[h]); })).size === 4);
check('the Mule is busier than the Dart',
      L.mule.items.filter(function (i) { return i.led; }).length >
      L.dart.items.filter(function (i) { return i.led; }).length);
check('only the Dart guards its switches',
      L.dart.items.some(function (i) { return i.fill === '#7a2a24'; }) &&
      !L.mule.items.some(function (i) { return i.fill === '#7a2a24'; }));
check('the same ship is wired the same way every time', sig(layout(ship('mule'))) === sig(L.mule));
check('two Mules are not wired identically', sig(layout(ship('mule', 'mule-2'))) !== sig(L.mule));

console.log('--- bound to the ship ---');
var bound = {};
hulls.forEach(function (h) {
  L[h].items.forEach(function (i) { if (i.bind) bound[h + ':' + i.bind] = true; });
});
var counts = hulls.map(function (h) {
  return ['throttle', 'fuel', 'mass', 'hull', 'shield'].filter(function (b) { return bound[h + ':' + b]; }).length;
});
check('every hull carries live bars, throttle among them',
      counts.every(function (c) { return c >= 2; }) && hulls.every(function (h) { return bound[h + ':throttle']; }),
      counts.join(', ') + ' of 5');

var s = ship('talon');
var r0 = R.greebleReadings(s);
check('a healthy, fuelled ship raises no caution', r0.caution === false);
s.hull = s.hullMax * 0.5;
check('a damaged hull does', R.greebleReadings(s).caution === true);
s.hull = s.hullMax; s.fuel = 2;
check('so does low jump fuel', R.greebleReadings(s).caution === true);
s.fuel = 30; s.throttle = 0.5;
var r1 = R.greebleReadings(s);
check('throttle reads straight through', Math.abs(r1.throttle - 0.5) < 1e-9 && Math.abs(r1.fuel - 30 / 37) < 1e-9);

console.log('--- in the room ---');
/* Every quad on its slab: within the cockpit's own walls, so nothing floats
 * out through the hull. Each ship's OWN walls since 2026-10-24, when the
 * room started scaling with the glass and the bulkhead moved aft to make
 * room for a door (Render.cockpitGeometry); this used to be one fixed box,
 * the Talon's, with the bulkhead at -0.6 m. */
var stray = 0;
hulls.forEach(function (h) {
  var g = R.cockpitGeometry(R.cockpitSpec(ship(h))), e = 0.02;
  L[h].items.forEach(function (i) {
    i.pts.forEach(function (p) {
      if (Math.abs(p[0]) > g.sideX + e || p[1] > g.ceilY + e || p[1] < g.floorY - e ||
          p[2] > g.frontZ + e || p[2] < g.bulkZ - e) stray++;
    });
  });
});
check('nothing is mounted outside the cockpit', stray === 0, stray + ' corners out');
/* And nothing on the door. */
var onDoor = 0;
hulls.forEach(function (h) {
  var g = R.cockpitGeometry(R.cockpitSpec(ship(h)));
  L[h].items.forEach(function (i) {
    var allOn = i.pts.every(function (p) {
      return Math.abs(p[2] - g.bulkZ) < 0.02 && Math.abs(p[0]) < g.doorHW && p[1] < g.floorY + g.doorH;
    });
    if (allOn) onDoor++;
  });
});
check('nothing is mounted on the door', onDoor === 0, onDoor + ' fittings on it');
var sizes = [];
L.mule.blocks.forEach(function (b) { sizes.push(b.rad); });
check('no fitting is bigger than a panel', Math.max.apply(null, sizes) < 0.22,
      'largest half-diagonal ' + (Math.max.apply(null, sizes) * 100).toFixed(1) + ' cm');

/* ---- THE LAMPS THAT SAY NOTHING ARE QUIET (2026-12-20) -------------------
 * Astra: "cockpit textures that are not actually conveying information to
 * the player blink too often, are too bright, and there are too many of
 * them."
 *
 * Measured before the change, over 23 hulls and three ships of each: a
 * cockpit carried 1,249 lamps on average, 33 of them reading the ship; 531
 * were at full brightness at any moment and a lamp changed 1,238 times a
 * second (the Mule: 1,742 lamps, 749 lit, 1,604 changes a second). The
 * numbers held here are Astra's three complaints, in her order. */
console.log('--- the lamps that say nothing are quiet ---');
function says(i) { return i.mode === 'level' || i.mode === 'caution'; }
var quiet = hulls.map(function (h) {
  var s0 = ship(h), read = R.greebleReadings(s0);
  var deco = L[h].items.filter(function (i) { return i.led && !says(i); });
  var prev = deco.map(function (i) { return R.ledLevel(i, 0, read); });
  var changes = 0, litSum = 0, steps = 0, peak = 0, hashLit = 0;
  for (var t = 0.05; t <= 60.0001; t += 0.05) {
    steps++;
    for (var k = 0; k < deco.length; k++) {
      var v = R.ledLevel(deco[k], t, read);
      if (Math.abs(v - prev[k]) > 0.2) changes++;
      prev[k] = v;
      if (v >= 0.3) litSum++;
      if (v > peak) peak = v;
      if (steps % 200 === 0) { var c = R.ledColour(deco[k], t, read); if (c && c.charAt(0) === '#') hashLit++; }
    }
  }
  var fastest = Infinity;
  deco.forEach(function (i) { if (i.mode === 'blink' || i.mode === 'activity' || i.mode === 'chase') fastest = Math.min(fastest, i.period); });
  return { h: h, deco: deco.length, lit: litSum / steps, cps: changes / 60, peak: peak, fastest: fastest, hashLit: hashLit };
});
var qd = quiet.map(function (q) { return q.h + ' ' + q.lit.toFixed(0) + ' of ' + q.deco + ' lit, ' + q.cps.toFixed(1) + '/s, peak ' + q.peak.toFixed(2); }).join('; ');
check('too often: across the whole room a lamp changes fewer than five times a second',
      quiet.every(function (q) { return q.cps < 5; }), qd);
check('and nothing that changes does so in under a second',
      quiet.every(function (q) { return q.fastest >= 1; }), quiet.map(function (q) { return q.h + ' ' + (isFinite(q.fastest) ? q.fastest.toFixed(2) + ' s' : 'none'); }).join(', '));
check('too bright: none of them is ever above half strength',
      quiet.every(function (q) { return q.peak <= 0.5 + 1e-9; }));
check('and none is drawn as a full colour, so none throws a glow on its panel',
      quiet.every(function (q) { return q.hashLit === 0; }));
check('too many: fewer than one in six is lit at a time',
      quiet.every(function (q) { return q.lit < q.deco / 6; }));
check('but the room is not dead: every hull keeps some lit and something that changes',
      quiet.every(function (q) { return q.lit >= 20 && q.cps > 0.2; }));
/* The lamps that DO say something are left exactly as they were. */
var full = ship('mule'), fr = R.greebleReadings(full);
var bars = L.mule.items.filter(function (i) { return i.mode === 'level'; });
var litBars = bars.filter(function (i) { return R.ledLevel(i, 0, fr) === 1; });
check('the bars that read the ship are at full strength, in a full colour',
      litBars.length > 0 && litBars.every(function (i) { return R.ledColour(i, 0, fr).charAt(0) === '#'; }),
      litBars.length + ' of ' + bars.length + ' pips lit');
var hurt = ship('mule'); hurt.hull = hurt.hullMax * 0.5;
var cau = L.mule.items.filter(function (i) { return i.mode === 'caution'; })[0];
check('master caution still flashes at full strength when something is wrong',
      !!cau && R.ledLevel(cau, 0.1, R.greebleReadings(hurt)) === 1 && R.ledLevel(cau, 0.1, fr) < 0.2);
/* And nothing moved: the calming re-reads what the layout already drew from
 * its seed and draws nothing more from it, so every fitting is where it
 * was. Counts and a position sum taken on the tree before the change. */
var PIN = { dart: [787, 491, -94411.012505], talon: [1062, 757, -127011.239814],
            peregrine: [1608, 1204, -143929.845589], mule: [2323, 1742, -159502.619722] };
var movedF = hulls.filter(function (h) {
  var sum = 0;
  L[h].items.forEach(function (it, k) { it.pts.forEach(function (p) { sum += (p[0] * 3 + p[1] * 5 + p[2] * 7) * ((k % 13) + 1); }); });
  return L[h].items.length !== PIN[h][0] || L[h].items.filter(function (i) { return i.led; }).length !== PIN[h][1] ||
         Math.abs(sum - PIN[h][2]) > 1e-4;
});
check('no fitting moved and none was added or taken away', movedF.length === 0, movedF.join(', '));

/* ---- NOBODY WEARS THE CONSOLE (2026-12-23) ---------------------------------
 * Astra's playtest: the switch panels were drawn across the pilot's helmet
 * and the back of the chair. The fittings were on the 2D canvas, which lies
 * on top of the GPU's, and the room and the people are on the GPU's. With
 * the room there, every one of them has to go to gl.js's depth-tested pass
 * and nothing may be painted up here - only erased. */
console.log('--- in the room, not on the glass (2026-12-23) ---');
require('../src/crew.js');
require('../src/walk.js');
require('../src/shipdeck.js');
(function () {
  var layer = 'mark', rec = [], started = 0;
  var fit = {
    layer: function (n) { layer = n; },
    poly: function (p, c) { rec.push({ l: layer, k: 'poly', p: p, c: c }); },
    line: function (a, b, c, px, light) { rec.push({ l: layer, k: 'line', p: [a, b], c: c, px: px, light: light }); },
    outline: function (p, c) { rec.push({ l: layer, k: 'outline', p: p, c: c }); },
    dot: function (p, px, c) { rec.push({ l: layer, k: 'dot', p: [p], c: c }); },
    glow: function (c, u, v, r, css) { rec.push({ l: layer, k: 'glow', p: [c, u, v, [r, r, r]], c: css }); }
  };
  var painted, erased;
  function ink(ctx) { if (ctx.globalCompositeOperation === 'destination-out') erased++; else painted++; }
  function context() {
    var ctx = { globalCompositeOperation: 'source-over' }, stack = [];
    ['beginPath', 'moveTo', 'lineTo', 'closePath', 'arc', 'rect', 'clip'].forEach(function (k) { ctx[k] = function () {}; });
    ctx.save = function () { stack.push(ctx.globalCompositeOperation); };
    ctx.restore = function () { ctx.globalCompositeOperation = stack.pop() || 'source-over'; };
    ctx.fill = ctx.stroke = ctx.fillRect = function () { ink(ctx); };
    ctx.createRadialGradient = ctx.createLinearGradient = function () { return { addColorStop: function () {} }; };
    return ctx;
  }
  function camera(yaw, pitch) {
    var f = { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
    var r = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
    var u = { x: f.y * r.z - f.z * r.y, y: f.z * r.x - f.x * r.z, z: f.x * r.y - f.y * r.x };
    var c = { eye: { x: 0, y: 0, z: 0 }, r: r, u: u, f: f, flen: 400, cx: 640, cy: 360, look: { yaw: yaw } };
    c.project = function (p) {
      var d = p.x * f.x + p.y * f.y + p.z * f.z;
      if (d < 1e-4) return null;
      var k = c.flen / d;
      return { x: 640 + k * (p.x * r.x + p.y * r.y + p.z * r.z), y: 360 - k * (p.x * u.x + p.y * u.y + p.z * u.z), depth: d, scale: k };
    };
    return c;
  }
  var LOOKS = [[0, 0], [1.2, -0.4], [-1.2, -0.4], [Math.PI, 0], [0, 0.9], [2.6, 0.5], [-2.6, 0.5], [2.6, -0.4], [-2.6, -0.4]];
  function draw(s, world, opts) {
    rec = []; painted = erased = started = 0;
    global.GLWorld = world;
    LOOKS.forEach(function (l) {
      var c = camera(l[0], l[1]);
      if (world.available) R.queueCockpitRoom(c, s, {});
      R.drawCockpitInterior(context(), c, s, 1280, 720, opts);
    });
  }
  function placed(id) {
    var s = ship(id);
    s.pos = { x: 0, y: 0, z: 0 }; s.right = { x: 1, y: 0, z: 0 }; s.up = { x: 0, y: 1, z: 0 }; s.fwd = { x: 0, y: 0, z: 1 };
    s.fuel = 2; s.docked = true; s.capGlow = { fitted: true, k: 0.6 };
    return s;
  }
  var gpu = { available: true, panels: true, queueCockpit: function () { return true; }, fittings: function () { started++; return fit; } };
  var had = global.GLWorld;

  var m = placed('mule');
  draw(m, gpu);
  check('with the room on the GPU nothing is painted on the canvas in front of it', painted === 0 && erased > 20,
        painted + ' painted, ' + erased + ' erased, ' + rec.length + ' in the room');
  var sigs = {};
  rec.forEach(function (r) { sigs[r.k + JSON.stringify(r.p)] = r; });
  var missing = R.greebleLayout(m, R.cockpitSpec(m)).items.filter(function (i) { return !sigs['poly' + JSON.stringify(i.pts)]; });
  check('every fitting is in the room', missing.length === 0, missing.length + ' missing');
  check('and every seam', R.greebleLayout(m, R.cockpitSpec(m)).items.every(function (i) { return !i.line || sigs['outline' + JSON.stringify(i.pts)]; }));
  function some(f) { return rec.some(f); }
  check('and the lit lamps and the light they spill', some(function (r) { return r.k === 'poly' && r.c === '#7dffb0'; }) &&
        some(function (r) { return r.k === 'glow' && r.c.indexOf('255,255,255') > 0; }));
  check('and the glow of the live bars', some(function (r) { return r.k === 'glow' && r.c.indexOf('255,255,255') < 0 && r.c.indexOf('255,70,40') < 0; }));
  check('and the accent strips, as light, at the widths they had',
        some(function (r) { return r.k === 'line' && r.light && r.px === 6; }) && some(function (r) { return r.k === 'line' && r.light && r.px === 1.4; }));
  check('and the four screws and the stalks\' bolts', some(function (r) { return r.k === 'dot' && r.l === 'wide'; }) && some(function (r) { return r.k === 'dot' && r.l === 'trim'; }));
  check('and the cannon\'s capacitors, hot, with their glow', some(function (r) { return r.c === '#262c33'; }) && some(function (r) { return r.k === 'glow' && r.c.indexOf('255,70,40') > 0; }));
  check('the housings and stalks are solid: they hide what is behind them',
        some(function (r) { return r.l === 'solid' && r.c === '#0a0f16'; }) && some(function (r) { return r.l === 'solid' && r.c === '#141c27'; }));
  check('every corner is a number', rec.every(function (r) { return r.p.every(function (p) { return p.length === 3 && p.every(isFinite); }); }));

  draw(m, gpu, { clip: [], walking: true });
  check('with the bridge door shut on you none of it is drawn at all', started === 0 && rec.length === 0);
  draw(m, { available: true, panels: true, queueCockpit: function () { return true; } });
  check('a gl.js without the pass still gets the painted panels', painted > 200 && rec.length === 0, painted + ' painted');
  draw(m, { available: false });
  check('and so does a machine without WebGL', painted > 200 && rec.length === 0, painted + ' painted');

  /* NOTHING SUNK IN ITS SLAB. On the 2D canvas a fitting a little inside its
   * console still showed; in the room's depth it is gone. So from the seat,
   * and from standing behind it, no surface of the room may be found just in
   * front of a fitting. One behind something else altogether - the bulkhead
   * behind an aft screen - is hidden, and ought to be. */
  var BIAS = { solid: 1.001, trim: 0.9995, mark: 0.997, wide: 0.975 };
  function hit(e, d, t) {
    var a = t[0], b = t[1], c = t[2];
    var e0 = b[0] - a[0], e1 = b[1] - a[1], e2 = b[2] - a[2], g0 = c[0] - a[0], g1 = c[1] - a[1], g2 = c[2] - a[2];
    var p0 = d[1] * g2 - d[2] * g1, p1 = d[2] * g0 - d[0] * g2, p2 = d[0] * g1 - d[1] * g0, det = e0 * p0 + e1 * p1 + e2 * p2;
    if (Math.abs(det) < 1e-12) return Infinity;
    var s0 = e[0] - a[0], s1 = e[1] - a[1], s2 = e[2] - a[2], u = (s0 * p0 + s1 * p1 + s2 * p2) / det;
    if (u < 0 || u > 1) return Infinity;
    var q0 = s1 * e2 - s2 * e1, q1 = s2 * e0 - s0 * e2, q2 = s0 * e1 - s1 * e0, v = (d[0] * q0 + d[1] * q1 + d[2] * q2) / det;
    if (v < 0 || u + v > 1) return Infinity;
    return (g0 * q0 + g1 * q1 + g2 * q2) / det;
  }
  var sunk = [], looked = 0, nh = 0;
  Object.keys(Combat.HULLS).forEach(function (id) {
    var s = placed(id), d = R.shipInterior(s);
    if (!d) return;
    nh++;
    draw(s, gpu);
    var g = d.geom, tris = [], uniq = {}, k = 0;
    ['room', 'fittings'].forEach(function (n) {
      var me = d.meshes[n];
      if (me) me.f.forEach(function (f) {
        var ix = f.i || f.v || f;
        for (var j = 1; j + 1 < ix.length; j++) {
          var t = [me.v[ix[0]], me.v[ix[j]], me.v[ix[j + 1]]];
          if (Math.max(t[0][2], t[1][2], t[2][2]) > g.bulkZ - 0.3) tris.push(t);
        }
      });
    });
    rec.forEach(function (r) { if (r.k !== 'glow' && r.k !== 'outline') uniq[r.l + JSON.stringify(r.p)] = r; });
    Object.keys(uniq).forEach(function (key) {
      var r = uniq[key];
      if (r.l === 'mark' && k++ % 9) return;                       // one in nine is plenty of plates
      var mid = [0, 1, 2].map(function (a) { return r.p.reduce(function (z, p) { return z + p[a]; }, 0) / r.p.length; });
      [[0, 0, 0], [0, g.floorY + 1.65, g.bulkZ + 0.35]].forEach(function (e) {
        var dir = mid.map(function (v, a) { return v - e[a]; }), len = Math.hypot(dir[0], dir[1], dir[2]), near = Infinity;
        tris.forEach(function (t) { var x = hit(e, dir, t); if (x > 0.05 && x < near) near = x; });
        looked++;
        if (near < BIAS[r.l] && (1 - near) * len < 0.04) sunk.push(id + ' ' + r.l + ' ' + mid.map(function (v) { return v.toFixed(2); }));
      });
    });
  });
  /* The Bollard has a box standing against the bulkhead, its top on a line with
   * a strip of one panel: hidden from above, and it is behind it. */
  var real = sunk.filter(function (x) { return !/^bollard mark .*-1\.38$/.test(x); });
  check('no fitting on any hull is sunk in the slab it is mounted on', nh > 20 && !real.length,
        nh + ' hulls, ' + looked + ' sight lines; ' + real.slice(0, 4).join('  '));
  global.GLWorld = had;
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
