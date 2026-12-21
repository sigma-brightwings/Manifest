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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
