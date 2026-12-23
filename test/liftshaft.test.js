/* liftshaft.test.js — inside the deck lift you are inside her (2026-12-18).
 *
 *     node test/liftshaft.test.js
 *
 * Astra, riding the Crawler's deck lift (user_bugs_found, 2026-12-12):
 * "riding the lift you can see out into open space. It should feel like
 * being inside a vessel: an enclosed car in an enclosed shaft." The shaft
 * went in that day (shipdeck.js THE LIFT SHAFT) and entrances.test.js
 * holds that its walls are solid across the car's doorway between stops.
 * But a wall being there is not the same as nothing being seen past it:
 * on 2026-12-18, casting rays out of the car found that on every naval
 * deck's landing (the Carrier's and Capital's lower decks, the Meridian's
 * and Leviathan's) the doorway from the landing wall to the car had no
 * sill, jambs or head - a slot and two slits through which, stopped there
 * with the doors open, a ray went out into nothing (shipdeck.js AND THE
 * LIFT'S LANDINGS ON THESE DECKS).
 *
 * So this looks the way you do. On every hull with a deck lift:
 *   - from inside the car, between every pair of stops, its doors drawn
 *     as the renderer draws them while it moves, every ray out through
 *     either doorway (the vision panels included) hits something of hers:
 *     no line of sight to space;
 *   - stopped at every deck with its doors open, the same, except a ray
 *     that reaches her glass (the bridge's canopy, `portals`), which is a
 *     window and meant to be looked out of;
 *   - round the shaft and its landings, no two faces of different colours
 *     lie over each other in one plane (lockroom.test.js's measure: they
 *     shimmer);
 * and, booting the game headless (liftpanel.test.js's way) and riding
 * the lift from her top stop to her bottom and back on each such hull:
 *   - at every frame the car is off a stop, the renderer is told it is
 *     moving (plan.live.moving), which is what draws its doors shut
 *     (render.js); and once it is at a stop, it is not.
 * Like every suite here it is blind to how it looks: it proves a ray is
 * stopped, not that what stops it reads as a shaft.
 */
var H = require('./headless-boot.js');
var W = H.W, G = H.G, R = W.Render, SD = W.ShipDeck, Walk = W.Walk, Combat = W.Combat;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(id) {
  var h = Combat.HULLS[id];
  return { hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {} };
}

/* ---- geometry ---------------------------------------------------------- */
/* Triangles flat in one Float64Array (9 numbers each) with their colours,
 * so a few hundred thousand ray tests a hull stay quick. */
function soup(parts) {
  var n = 0;
  parts.forEach(function (pt) { pt.mesh.f.forEach(function (f) { n += f.length - 2; }); });
  var A = new Float64Array(n * 9), C = new Array(n), k = 0;
  parts.forEach(function (pt) {
    var m = pt.mesh, o = pt.off || [0, 0, 0];
    m.f.forEach(function (f, i) {
      for (var j = 1; j + 1 < f.length; j++) {
        [f[0], f[j], f[j + 1]].forEach(function (ix, q) {
          var v = m.v[ix];
          A[k * 9 + q * 3] = v[0] + o[0]; A[k * 9 + q * 3 + 1] = v[1] + o[1]; A[k * 9 + q * 3 + 2] = v[2] + o[2];
        });
        C[k++] = String(m.c[i]);
      }
    });
  });
  return { A: A, C: C, n: n };
}
/* Nearest hit along o + t d (t > 0), Moller-Trumbore; Infinity for none. */
function cast(S, o, d) {
  var A = S.A, best = Infinity;
  for (var i = 0; i < S.n; i++) {
    var b = i * 9;
    var ax = A[b], ay = A[b + 1], az = A[b + 2];
    var e1x = A[b + 3] - ax, e1y = A[b + 4] - ay, e1z = A[b + 5] - az;
    var e2x = A[b + 6] - ax, e2y = A[b + 7] - ay, e2z = A[b + 8] - az;
    var px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    var det = e1x * px + e1y * py + e1z * pz;
    if (det > -1e-12 && det < 1e-12) continue;
    var inv = 1 / det, sx = o[0] - ax, sy = o[1] - ay, sz = o[2] - az;
    var u = (sx * px + sy * py + sz * pz) * inv;
    if (u < -1e-7 || u > 1 + 1e-7) continue;
    var qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    var v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
    if (v < -1e-7 || u + v > 1 + 1e-7) continue;
    var t = (e2x * qx + e2y * qy + e2z * qz) * inv;
    if (t > 1e-5 && t < best) best = t;
  }
  return best;
}
function unit(a, b) {
  var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

/* The rays: from three eyes in the car (standing, either side), through a
 * grid over each doorway's opening - every way out of the car there is,
 * since its walls, floor and roof are solid. */
function rays(p, carY) {
  var cz = (p.carZ[0] + p.carZ[1]) / 2, out = [];
  var eyes = [[0, 1.65, cz], [-0.6, 1.5, cz + 0.4], [0.6, 1.2, cz - 0.4]];
  [p.carZ[0], p.carZ[1]].forEach(function (z) {
    for (var i = 0; i <= 8; i++) for (var j = 0; j <= 8; j++) {
      var tgt = [-SD.DOOR_HW + 0.02 + (2 * SD.DOOR_HW - 0.04) * i / 8, carY + 0.02 + (SD.DOOR_H - 0.04) * j / 8, z];
      eyes.forEach(function (e) {
        var o = [e[0], carY + e[1], e[2]];
        out.push({ o: o, d: unit(o, tgt) });
      });
    }
  });
  return out;
}

/* ---- coplanar overlap (lockroom.test.js's, in brief) ---------------------- */
function tris(m, off) {
  var out = [], o = off || [0, 0, 0];
  m.f.forEach(function (f, i) {
    for (var k = 1; k + 1 < f.length; k++) {
      out.push({ p: [m.v[f[0]], m.v[f[k]], m.v[f[k + 1]]].map(function (v) { return [v[0] + o[0], v[1] + o[1], v[2] + o[2]]; }), c: String(m.c[i]) });
    }
  });
  return out;
}
function bbox(T) {
  var b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  T.p.forEach(function (v) { for (var k = 0; k < 3; k++) { b[k] = Math.min(b[k], v[k]); b[k + 3] = Math.max(b[k + 3], v[k]); } });
  return b;
}
function planeOf(T) {
  var a = T.p[0], b = T.p[1], c = T.p[2];
  var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  var n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(n[0], n[1], n[2]);
  if (l < 1e-9) return null;
  n = n.map(function (x) { return x / l; });
  var s = Math.abs(n[0]) > 1e-6 ? Math.sign(n[0]) : Math.abs(n[1]) > 1e-6 ? Math.sign(n[1]) : Math.sign(n[2]);
  n = n.map(function (x) { return x * s; });
  return { n: n, d: n[0] * a[0] + n[1] * a[1] + n[2] * a[2] };
}
function to2d(T, n) {
  var ax = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
  return T.p.map(function (v) { return [v[(ax + 1) % 3], v[(ax + 2) % 3]]; });
}
function sat(A, B, eps) {
  for (var pi = 0; pi < 2; pi++) {
    var P = pi ? B : A;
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
function clashes(list) {
  var buckets = {}, out = [];
  list.forEach(function (T, i) {
    T.id = i; T.pl = planeOf(T);
    if (!T.pl) return;
    T.nk = T.pl.n.map(function (x) { return Math.round(x * 1000); }).join(',');
    T.dk = Math.round(T.pl.d * 1000);
    (buckets[T.nk + '|' + T.dk] = buckets[T.nk + '|' + T.dk] || []).push(T);
  });
  list.forEach(function (T) {
    if (!T.pl) return;
    [T.dk, T.dk + 1].forEach(function (dk) {
      (buckets[T.nk + '|' + dk] || []).forEach(function (U) {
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
function where(T) {
  var q = bbox(T);
  return T.c + ' x ' + q[0].toFixed(2) + '..' + q[3].toFixed(2) + ' y ' + q[1].toFixed(2) + '..' + q[4].toFixed(2) + ' z ' + q[2].toFixed(2) + '..' + q[5].toFixed(2);
}

/* ---- the hulls with a deck lift ------------------------------------------ */
var all = {};
Object.keys(Combat.HULLS).forEach(function (id) {
  var d = R.shipInterior(ship(id));
  if (d && d.plan && d.plan.decks && d.plan.carZ) all[id] = d;
});
var ids = Object.keys(all);
check('there are hulls with a deck lift to ride', ids.length >= 5, ids.join(', '));

console.log('--- from inside the car, nothing of space ---');
var midOut = [], stopOut = [], nRay = 0, nAt = 0;
ids.forEach(function (id) {
  var d = all[id], p = d.plan, m = d.meshes;
  var stops = p.deckOrder.map(function (dk) { return p.deckY[dk]; }).sort(function (a, b) { return a - b; });
  var room = { mesh: m.room }, glass = m.portals && m.portals.f.length ? soup([{ mesh: m.portals }]) : null;
  /* Between stops: a quarter, half and three quarters of the way, doors
   * drawn as render.js draws them while live.moving. */
  var at = [];
  for (var i = 0; i + 1 < stops.length; i++) [0.25, 0.5, 0.75].forEach(function (f) { at.push({ y: stops[i] + (stops[i + 1] - stops[i]) * f, moving: true }); });
  stops.forEach(function (y) { at.push({ y: y, moving: false }); });
  at.forEach(function (a) {
    nAt++;
    var parts = [room, { mesh: m.car.body, off: [0, a.y, 0] }];
    if (a.moving) parts.push({ mesh: m.car.doors, off: [0, a.y, 0] });
    var S = soup(parts), seen = 0, ex = null;
    rays(p, a.y).forEach(function (r) {
      nRay++;
      if (cast(S, r.o, r.d) < Infinity) return;
      if (!a.moving && glass && cast(glass, r.o, r.d) < Infinity) return;
      seen++;
      if (!ex) ex = r;
    });
    if (seen) (a.moving ? midOut : stopOut).push(id + ' ' + (a.moving ? 'moving' : 'stopped') + ' at y ' + a.y.toFixed(2) + ': ' + seen
      + ' rays out, e.g. from ' + ex.o.map(function (x) { return x.toFixed(2); }).join(',') + ' along ' + ex.d.map(function (x) { return x.toFixed(2); }).join(','));
  });
});
check('riding between decks, no line of sight out of the car to space, its doors shut', !midOut.length,
      ids.length + ' hulls, ' + nAt + ' car positions, ' + nRay + ' rays' + (midOut.length ? ': ' + midOut.slice(0, 6).join('; ') : ''));
check('stopped at any deck, doors open, nothing of space but through her glass', !stopOut.length, stopOut.slice(0, 6).join('; '));

console.log('--- the shaft and its landings draw each face once ---');
var shimmer = [];
ids.forEach(function (id) {
  var d = all[id], p = d.plan, S = SD.liftShaft(p), pad = 0.6;
  var B = { x0: S.x0 - pad, x1: S.x1 + pad, y0: S.y0 - pad, y1: S.y1 + pad, z0: S.z0 - pad, z1: S.z1 + pad };
  var near = tris(d.meshes.room).filter(function (T) {
    var q = bbox(T);
    return q[3] >= B.x0 && q[0] <= B.x1 && q[4] >= B.y0 && q[1] <= B.y1 && q[5] >= B.z0 && q[2] <= B.z1;
  });
  /* The car at each stop, and its doors (drawn between stops; at a stop
   * they would sit inside it, so at the stop is where they could fight). */
  /* Of the shaft: inside its walls (a centimetre's slack). A pair is
   * counted when one of its two is the shaft's or the car's - the
   * passage's own fittings meeting its bulkheads are passage business. */
  var inShaft = function (T) {
    var q = bbox(T), e = 0.01;
    return q[0] >= S.x0 - e && q[3] <= S.x1 + e && q[1] >= S.y0 - e && q[4] <= S.y1 + e && q[2] >= S.z0 - e && q[5] <= S.z1 + e;
  };
  near.forEach(function (T) { T.ours = inShaft(T); });
  p.deckOrder.forEach(function (dk) {
    var y = p.deckY[dk], car = tris(d.meshes.car.body, [0, y, 0]).concat(tris(d.meshes.car.doors, [0, y, 0]));
    car.forEach(function (T) { T.ours = true; });
    clashes(near.concat(car)).filter(function (pr) { return pr[0].ours || pr[1].ours; }).forEach(function (pr) {
      var key = id + ' ' + [pr[0].c, pr[1].c].sort().join('/');
      if (shimmer.some(function (s) { return s.indexOf(key) === 0; })) return;
      shimmer.push(key + ' at ' + dk + ': ' + where(pr[0]) + '  /  ' + where(pr[1]));
    });
  });
});
check('round the shaft, no two faces of different colours share a plane', !shimmer.length, shimmer.slice(0, process.env.LIFTSHAFT_ALL ? 1e9 : 6).join('; '));

/* ---- riding it, in the running game ------------------------------------- */
console.log('--- riding the lift: its doors are shut whenever it is between decks ---');
H.start('kawartha');
var rode = [], openWhileMoving = [], shutAtStop = [], neverMoved = [], panelPick = [];
ids.forEach(function (id) {
  var s = G.ship, h = Combat.HULLS[id];
  G.walk = null; G.talk = null; G.eva = null; G.aboard = null;
  s.docked = null; s.dockOffset = null; s.landed = false; s.arrival = null;
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null;
  s.airlock = { side: 'in', ramp: 0, want: 0, hatch: 0, cycle: null };
  H.frame();
  var d = R.shipInterior(s), p = d.plan;
  var order = p.deckOrder.slice().sort(function (a, b) { return p.deckY[b] - p.deckY[a]; });
  var stopsY = order.map(function (dk) { return p.deckY[dk]; });
  /* Top to bottom, and back. */
  [[order[0], order[order.length - 1]], [order[order.length - 1], order[0]]].forEach(function (leg) {
    var deck = p.decks[leg[0]], btn = deck && deck.items.filter(function (it) { return it.kind === 'liftbtn' && it.to === leg[1]; })[0];
    if (!btn) { rode.push(id + ' ' + leg[0] + ': no button for ' + leg[1]); return; }
    G.walk = Walk.start(deck);
    G.walk.ship = true; G.walk.outside = false; G.walk.underway = true;
    G.walk.x = 0; G.walk.z = (p.carZ[0] + p.carZ[1]) / 2; G.walk.yaw = 0;
    H.frame();
    G.walk.near = btn;
    /* E at a button opens the lift's panel with its deck picked
     * (main.js openLiftPanel, 2026-12-22); Enter rides. */
    H.key('e');
    if (!G.liftPanel) { rode.push(id + ' ' + leg[0] + ': E did not open the lift panel'); return; }
    var pick = G.liftPanel.rows[G.liftPanel.sel];
    if (!pick || pick.to !== leg[1]) panelPick.push(id + ' ' + leg[0] + ': picked ' + (pick && pick.to) + ' not ' + leg[1]);
    H.key('Enter');
    var ride = G.walk && G.walk.ride;
    if (!ride || ride.kind !== 'lift') { rode.push(id + ' ' + leg[0] + '->' + leg[1] + ' did not start'); return; }
    var live = ride.from.ship.live = ride.from.ship.live || {}, moved = false;
    for (var f = 0; f < 4000 && G.walk && G.walk.ride; f++) {
      H.frame(33);
      var y = live.carY, off = stopsY.every(function (sy) { return Math.abs(sy - y) > 0.005; });
      if (off) moved = true;
      if (off && !live.moving) { openWhileMoving.push(id + ' ' + leg[0] + '->' + leg[1] + ' at y ' + y.toFixed(2)); break; }
    }
    if (G.walk && G.walk.ride) { rode.push(id + ' ' + leg[0] + '->' + leg[1] + ' never arrived'); return; }
    if (!moved) neverMoved.push(id + ' ' + leg[0] + '->' + leg[1]);
    if (live.moving || Math.abs(live.carY - p.deckY[leg[1]]) > 0.005) shutAtStop.push(id + ' at ' + leg[1] + ' moving ' + live.moving + ' y ' + live.carY);
  });
});
check('E at a button opens the panel with that button\'s deck picked', !panelPick.length, panelPick.join('; '));
check('every lift hull\'s car rides top to bottom and back', !rode.length && !neverMoved.length, rode.concat(neverMoved).join('; '));
check('between decks the car\'s doors are drawn shut (live.moving), every frame', !openWhileMoving.length, openWhileMoving.slice(0, 6).join('; '));
check('at the stop it is not moving, and is at the deck', !shutAtStop.length, shutAtStop.slice(0, 6).join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
