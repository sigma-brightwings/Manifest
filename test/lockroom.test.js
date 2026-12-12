/* lockroom.test.js — nothing of the ship stands in her airlock or in her
 * lift's way, and nothing in there is drawn twice (2026-12-12).
 *
 *     node test/lockroom.test.js
 *
 * Astra, in the Crawler's airlock in flight, looking up: big slabs with
 * hazard stripes through the walls and ceiling at odd angles, and where
 * faces met, jagged black and yellow sawtooth that crawled as she looked
 * round (Claude outputs/crawler-airlock-zfight.png). What was in there:
 *   - her engineering deck's junction passage, built in place 0.4 m under
 *     the airlock, ran 0.29 m into the lift's well for its whole length: a
 *     wall, a ceiling, a floor and a light the platform rode down through
 *     (shipdeck.js THE WELL IS THE LIFT'S);
 *   - the platform was drawn a twentieth of its travel at a time - 2.3 m
 *     steps on a 46 m Crawler lift - so you stood up to a metre above or
 *     below the platform you could see (render.js roomRamp);
 *   - riding the platform down, or stepping off it part-way down (which
 *     left the eye down there, main.js rideLift), draws her from outside:
 *     her bay's own copy of the airlock (sunlit, a different ceiling
 *     colour) laid exactly over the room's, and the platform's edges and
 *     hazard face exactly on the bay's walls (render.js rampParts,
 *     shipdeck.js RAMP_GAP); the airlock's controls housing flush on its
 *     wall, and the ramp's posts sharing faces with its rails and slab;
 *   - the ramp was built with the palette's NAME for a palette, so every
 *     face was the renderer's fallback grey or garbage (render.js
 *     rampPalette).
 *
 * What it holds, on every hull with a ramp (the lift hulls first among
 * them), at every state of the ramp from raised to down:
 *   - no face of her rooms, her lift shaft, her cues and gates or her lift
 *     car reaches into the airlock away from its walls, or into the well
 *     the platform travels;
 *   - no face of the ramp or platform crosses the airlock's walls or its
 *     ceiling;
 *   - in the airlock and its well, as drawn from inside her and as drawn
 *     from below with her outside around you, no two faces of different
 *     colours lie over each other in one plane.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js');
require('../src/hulls.js');
require('../src/walk.js');
var SD = require('../src/shipdeck.js');
require('../src/airlock.js');
require('../src/render.js');
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(id, t) {
  var h = Combat.HULLS[id];
  return { hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {}, airlock: { ramp: t || 0 } };
}

/* ---- geometry ---------------------------------------------------------- */
function tris(m, off) {
  var out = [], o = off || [0, 0, 0];
  if (!m || !m.f) return out;
  m.f.forEach(function (f, i) {
    for (var k = 1; k + 1 < f.length; k++) {
      var a = m.v[f[0]], b = m.v[f[k]], c = m.v[f[k + 1]];
      out.push({ p: [a, b, c].map(function (v) { return [v[0] + o[0], v[1] + o[1], v[2] + o[2]]; }),
                 c: String(m.c ? m.c[i] : '') });
    }
  });
  return out;
}
/* Clip a polygon to one side of an axis plane (keep where sign*(v[ax]-val) >= 0). */
function clip(P, ax, val, sign) {
  var out = [];
  for (var i = 0; i < P.length; i++) {
    var A = P[i], B = P[(i + 1) % P.length], da = sign * (A[ax] - val), db = sign * (B[ax] - val);
    if (da >= 0) out.push(A);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      var t = da / (da - db);
      out.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
    }
  }
  return out;
}
function area(P) {
  var s = [0, 0, 0];
  for (var i = 1; i + 1 < P.length; i++) {
    var u = [P[i][0] - P[0][0], P[i][1] - P[0][1], P[i][2] - P[0][2]];
    var w = [P[i + 1][0] - P[0][0], P[i + 1][1] - P[0][1], P[i + 1][2] - P[0][2]];
    s[0] += u[1] * w[2] - u[2] * w[1]; s[1] += u[2] * w[0] - u[0] * w[2]; s[2] += u[0] * w[1] - u[1] * w[0];
  }
  return Math.hypot(s[0], s[1], s[2]) / 2;
}
/* How much of the triangle lies strictly inside the box (m^2). */
function inBox(T, b) {
  var P = T.p.slice();
  P = clip(P, 0, b.x0, 1); if (P.length < 3) return 0;
  P = clip(P, 0, b.x1, -1); if (P.length < 3) return 0;
  P = clip(P, 1, b.y0, 1); if (P.length < 3) return 0;
  P = clip(P, 1, b.y1, -1); if (P.length < 3) return 0;
  P = clip(P, 2, b.z0, 1); if (P.length < 3) return 0;
  P = clip(P, 2, b.z1, -1); if (P.length < 3) return 0;
  return area(P);
}
function bbox(T) {
  var b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  T.p.forEach(function (v) { for (var k = 0; k < 3; k++) { b[k] = Math.min(b[k], v[k]); b[k + 3] = Math.max(b[k + 3], v[k]); } });
  return b;
}
function touches(T, b, pad) {
  var q = bbox(T);
  return q[3] >= b.x0 - pad && q[0] <= b.x1 + pad && q[4] >= b.y0 - pad && q[1] <= b.y1 + pad && q[5] >= b.z0 - pad && q[2] <= b.z1 + pad;
}
function where(T) {
  var q = bbox(T);
  return T.c + ' x ' + q[0].toFixed(2) + '..' + q[3].toFixed(2) + ' y ' + q[1].toFixed(2) + '..' + q[4].toFixed(2) + ' z ' + q[2].toFixed(2) + '..' + q[5].toFixed(2);
}

/* COPLANAR AND OVERLAPPING, IN DIFFERENT COLOURS: the faces hashed by
 * their plane (unit normal, sign fixed, and distance, to the millimetre,
 * with the neighbouring distance bucket looked in too), and within a
 * plane each pair tested for an overlap of more than a sliver. */
function planeOf(T) {
  var a = T.p[0], b = T.p[1], c = T.p[2];
  var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  var n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  var l = Math.hypot(n[0], n[1], n[2]);
  if (l < 1e-9) return null;
  n = n.map(function (x) { return x / l; });
  var s = Math.abs(n[0]) > 1e-6 ? Math.sign(n[0]) : Math.abs(n[1]) > 1e-6 ? Math.sign(n[1]) : Math.sign(n[2]);
  n = n.map(function (x) { return x * s; });
  return { n: n, d: n[0] * a[0] + n[1] * a[1] + n[2] * a[2] };
}
function to2d(T, n) {
  var ax = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
  var i = (ax + 1) % 3, j = (ax + 2) % 3;
  return T.p.map(function (v) { return [v[i], v[j]]; });
}
function sat(A, B, eps) {
  var polys = [A, B];
  for (var pi = 0; pi < 2; pi++) {
    var P = polys[pi];
    for (var e = 0; e < 3; e++) {
      var p0 = P[e], p1 = P[(e + 1) % 3], nx = p1[1] - p0[1], ny = p0[0] - p1[0], nl = Math.hypot(nx, ny);
      if (nl < 1e-12) return false;
      nx /= nl; ny /= nl;
      var a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      A.forEach(function (q) { var d = q[0] * nx + q[1] * ny; a0 = Math.min(a0, d); a1 = Math.max(a1, d); });
      B.forEach(function (q) { var d = q[0] * nx + q[1] * ny; b0 = Math.min(b0, d); b1 = Math.max(b1, d); });
      if (a1 <= b0 + eps || b1 <= a0 + eps) return false;
    }
  }
  return true;
}
function coplanarClashes(list) {
  var buckets = {}, out = [];
  list.forEach(function (T) {
    var pl = planeOf(T);
    if (!pl) return;
    T.pl = pl;
    T.nk = pl.n.map(function (x) { return Math.round(x * 1000); }).join(',');
    T.dk = Math.round(pl.d * 1000);
    var k = T.nk + '|' + T.dk;
    (buckets[k] = buckets[k] || []).push(T);
  });
  list.forEach(function (T) {
    if (!T.pl) return;
    [T.dk, T.dk + 1].forEach(function (dk) {
      var bk = buckets[T.nk + '|' + dk];
      if (!bk) return;
      bk.forEach(function (U) {
        if (U === T || U.c === T.c || (dk === T.dk && U.id <= T.id)) return;
        if (Math.abs(U.pl.d - T.pl.d) > 0.0006) return;
        var a = bbox(T), b = bbox(U);
        if (a[3] < b[0] || b[3] < a[0] || a[4] < b[1] || b[4] < a[1] || a[5] < b[2] || b[5] < a[2]) return;
        if (sat(to2d(T, T.pl.n), to2d(U, T.pl.n), 0.002)) out.push([T, U]);
      });
    });
  });
  return out;
}

/* ---- the hulls ----------------------------------------------------------- */
var ids = Object.keys(Combat.HULLS).filter(function (id) {
  var d = R.shipInterior(ship(id));
  return d && d.plan && d.plan.ramp;
});
var lifts = ids.filter(function (id) { return R.shipInterior(ship(id)).plan.ramp.mode === 'lift'; });
check('there are lift hulls and ramp hulls to look at', lifts.length >= 8 && ids.length > lifts.length,
      lifts.length + ' lifts (' + lifts.join(', ') + ') of ' + ids.length);

/* The states: raised, a little way down (the platform barely clear of
 * the floor, rails just showing), and on to down, finer for a lift. */
function states(rp) {
  var ts = [0, 0.004, 0.01, 0.02, 0.03];
  for (var t = 0.05; t < 1.0001; t += rp.mode === 'lift' ? 0.025 : 0.05) ts.push(Math.min(1, Math.round(t * 1000) / 1000));
  return ts;
}
/* The ramp, as the room draws it from inside her (render.js roomRamp),
 * as parts { mesh, off }. Before 2026-12-12 there was no roomRamp: the
 * room drew SD.rampMesh(plan.palette, ...) at a twentieth of the travel,
 * which is what this falls back to, so the suite measures the old code
 * as it was drawn. */
function roomRamp(d, t) {
  if (R.roomRamp) return R.roomRamp(d, t);
  var p = d.plan, rt = Math.round(t * 20) / 20;
  return [{ mesh: SD.rampMesh(p.palette || {}, p.ramp, p.decks ? p.decks.main.floorY : p.floorY, rt) }];
}
/* Her outside, as drawn round you from below her deck (main.js
 * drawOutsideView, the room in place), in the room's metres. Falls back
 * to the old [bay, ramp] the same way. */
function outsideParts(s, d) {
  var mesh = R.hullPreviewMesh(s.hullId, s), L = R.hullLength(s), Lm = L * 1000, at = R.cockpitAt(s) || [0, 0, 0];
  var ext = R.rampExterior(s, mesh, L);
  if (!ext) return [];
  var parts = R.rampParts ? R.rampParts(ext, { roomInPlace: true }) : [{ mesh: ext.bay }, { mesh: ext.ramp }];
  return parts.map(function (pt) {
    var o = pt.off || [0, 0, 0];
    return { mesh: { v: pt.mesh.v.map(function (v) { return [(v[0] + o[0]) * Lm - at[0], (v[1] + o[1]) * Lm - at[1], (v[2] + o[2]) * Lm - at[2]]; }),
                     f: pt.mesh.f, c: pt.mesh.c } };
  });
}

var foreign = [], crossing = [], clashIn = [], clashOut = [], looked = 0;
/* One line per hull and pair of colours, at the first state it shows. */
function note(list, id, t, pr) {
  var key = id + '|' + [pr[0].c, pr[1].c].sort().join('/');
  list.seen = list.seen || {};
  if (list.seen[key]) return;
  list.seen[key] = 1;
  list.push(id + ' at ' + t + ': ' + where(pr[0]) + '  /  ' + where(pr[1]));
}
ids.forEach(function (id) {
  var s = ship(id), d = R.shipInterior(s), p = d.plan, rp = p.ramp;
  var lk = SD.roomByKind(p, 'airlock'), fy = p.decks ? p.decks.main.floorY : p.floorY, top = fy + (lk.y1 || 2.3);
  var zf = Math.min(rp.foot, rp.hinge), zh = Math.max(rp.foot, rp.hinge);
  var B = { x0: lk.x0, x1: lk.x1, y0: fy, y1: top, z0: lk.z0, z1: lk.z1 };
  /* Away from the walls: the airlock's own fittings (the controls, the
   * lamp, the lights, the rim) all stand within 0.1 m of its faces. */
  var Bin = { x0: lk.x0 + 0.1, x1: lk.x1 - 0.1, y0: fy + 0.1, y1: top - 0.1, z0: lk.z0 + 0.1, z1: lk.z1 - 0.1 };
  /* The well the platform travels, a lift's whole drop; a ramp's well
   * through her floor, as deep as she is above the ground. */
  var C = { x0: rp.x0 + 0.005, x1: rp.x1 - 0.005, y0: fy - rp.drop, y1: fy - 0.005, z0: zf + 0.005, z1: zh - 0.005 };
  var room = tris(d.meshes.room);
  /* The moving things that live in the room: the cues' gates and lamps,
   * the lift car at each of her stops, the tram. */
  var movers = [];
  (d.meshes.cues || []).forEach(function (e) {
    e.leaves.forEach(function (lm) { movers = movers.concat(tris(lm)); });
    ['on', 'a', 'b', 'red'].forEach(function (k) { if (e.lamps && e.lamps[k]) movers = movers.concat(tris(e.lamps[k])); });
  });
  if (d.meshes.car && p.deckY) Object.keys(p.deckY).forEach(function (dk) {
    movers = movers.concat(tris(d.meshes.car.body, [0, p.deckY[dk], 0]), tris(d.meshes.car.doors, [0, p.deckY[dk], 0]));
  });
  room.concat(movers).forEach(function (T) {
    var a = inBox(T, Bin), b = inBox(T, C);
    if (a > 1e-4 || b > 1e-4) foreign.push(id + ': ' + where(T) + (a > 1e-4 ? ' (in the airlock)' : ' (in the well)'));
  });
  /* What is drawn round the airlock: the room's faces near it. */
  var near = { x0: Math.min(B.x0, C.x0), x1: Math.max(B.x1, C.x1), y0: C.y0, y1: B.y1, z0: Math.min(B.z0, C.z0), z1: Math.max(B.z1, C.z1) };
  var roomNear = room.filter(function (T) { return touches(T, near, 0.005); });
  states(rp).forEach(function (t) {
    s.airlock.ramp = t; looked++;
    var rampT = [];
    roomRamp(d, t).forEach(function (pt) { rampT = rampT.concat(tris(pt.mesh, pt.off)); });
    /* Through the airlock's walls or ceiling: any of it above the floor
     * and outside the walls, or over the ceiling. */
    rampT.forEach(function (T) {
      var up = { x0: -1e9, x1: 1e9, y0: fy + 0.002, y1: 1e9, z0: -1e9, z1: 1e9 };
      var total = inBox(T, up);
      if (total < 1e-5) return;
      var inside = inBox(T, { x0: B.x0, x1: B.x1, y0: fy + 0.002, y1: top, z0: B.z0, z1: B.z1 });
      if (total - inside > 1e-5) crossing.push(id + ' at ' + t + ': ' + where(T));
    });
    var k = 0;
    var inList = roomNear.concat(rampT).map(function (T) { return { p: T.p, c: T.c, id: k++, src: T }; });
    coplanarClashes(inList).forEach(function (pr) { note(clashIn, id, t, pr); });
    var outT = [];
    outsideParts(s, d).forEach(function (pt) { outT = outT.concat(tris(pt.mesh)); });
    outT = outT.filter(function (T) { return touches(T, near, 0.005); });
    var outList = roomNear.concat(outT).map(function (T) { return { p: T.p, c: T.c, id: k++ }; });
    coplanarClashes(outList).forEach(function (pr) { note(clashOut, id, t, pr); });
  });
});
function show(list) { return list.length ? list.length + ': ' + list.slice(0, process.env.LOCKROOM_ALL ? 1e9 : 6).join('; ') : ''; }
check('nothing of her rooms, shaft, cues, gates or car stands in her airlock or her lift\'s well', !foreign.length, show(foreign));
check('no ramp or platform crosses the airlock\'s walls or ceiling, raised, lowering or down', !crossing.length, show(crossing));
check('from inside her, no two faces of different colours share a plane in the airlock or its well', !clashIn.length, show(clashIn));
check('from below her deck, her outside round you, no two faces of different colours share a plane there', !clashOut.length, show(clashOut));
console.log('  (' + ids.length + ' hulls, ' + looked + ' ramp states)');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
