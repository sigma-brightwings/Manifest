/* hullwindows.test.js — glass in the rooms against her skin (2026-12-22).
 *
 *     node test/hullwindows.test.js
 *
 * Astra: "larger ships should have glass windows in hull-side internal
 * spaces, like crew quarters." hullwindows.js finds the panes; this
 * holds, on every hull:
 *   - only the L and XL hulls have any, and only in living rooms;
 *   - every pane reaches her skin within DEPTH at every corner, and the
 *     box from wall to skin is clear of every other room;
 *   - every pane the plan asks for was cut in the room's wall (none
 *     `dropped`);
 *   - looking out from the middle of the room through a pane, nothing of
 *     the room is in the way before the glass, and the glass (a portal)
 *     is there; a hand's width past the pane's edge, the wall is still
 *     there;
 *   - from inside, the glass is at the nearest of her skin across the
 *     pane; from outside, the lit pane is on the furthest, a few
 *     centimetres proud of it, and never further off her than SPREAD;
 *   - the same ship planned twice has the same panes;
 *   - on the Capital and the Carrier, the outboard lounges off the
 *     officers' rooms can be walked to, stand inside her, clear of every
 *     other room, and have windows;
 * and it prints, per hull, how many panes and how much they add, which
 * is the cost on the Crawler (the laptop). Blind to how it looks, as
 * every suite here is.
 */
var H = require('./headless-boot.js');
var W = H.W, R = W.Render, Combat = W.Combat, HW = W.HullWindows;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(id) {
  var h = Combat.HULLS[id];
  return { hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {} };
}
/* The nearest hit along o + t*dir over a mesh's triangles, or null. */
function rayHit(m, o, dir) {
  var best = null;
  m.f.forEach(function (f) {
    for (var k = 1; k + 1 < f.length; k++) {
      var a = m.v[f[0]], b = m.v[f[k]], c = m.v[f[k + 1]];
      var e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      var p = [dir[1] * e2[2] - dir[2] * e2[1], dir[2] * e2[0] - dir[0] * e2[2], dir[0] * e2[1] - dir[1] * e2[0]];
      var det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
      if (Math.abs(det) < 1e-12) continue;
      var inv = 1 / det, tv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
      var u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) * inv;
      if (u < 0 || u > 1) continue;
      var q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
      var v = (dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]) * inv;
      if (v < 0 || u + v > 1) continue;
      var t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
      if (t > 1e-6 && (best === null || t < best)) best = t;
    }
  });
  return best;
}

console.log('hull-side windows');
var rows = [], ids = Object.keys(Combat.HULLS);
ids.forEach(function (id) {
  var hull = Combat.HULLS[id], s = ship(id), d = R.shipInterior(s);
  if (!d) return;
  var p = d.plan, panes = p.hullWindows || [];
  var big = !!HW.SIZES[hull.size];
  if (!big) { check(id + ' (' + hull.size + '): no hull-side glass', !panes.length); return; }
  var fit = R.hullFitter(s), ray = R.hullRayX(s);
  var roomOf = {};
  p.rooms.forEach(function (r) { roomOf[r.id] = r; });
  var bad = [];
  panes.forEach(function (w, i) {
    var r = roomOf[w.room], tag = w.room + '#' + i;
    if (!r) { bad.push(tag + ' no room'); return; }
    if (!(r.kind === 'quarters' || (r.kind === 'naval' && HW.LIVING[r.sub]))) bad.push(tag + ' not a living room (' + r.kind + '/' + r.sub + ')');
    if (w.dropped) bad.push(tag + ' dropped: ' + w.dropped);
    if (!(w.gin > 0) || w.gout > HW.DEPTH || w.gout - w.gin > HW.SPREAD) bad.push(tag + ' skin out of reach or uneven');
    if (!(w.oy0 <= w.y0 && w.oy1 >= w.y1 && w.oz0 <= w.z0 && w.oz1 >= w.z1)) bad.push(tag + ' glass smaller than the hole in the wall');
    if (Math.abs(w.x - (w.side < 0 ? r.x0 : r.x1)) > 1e-9) bad.push(tag + ' not in her side wall');
    /* The box from the wall to her skin: no other room in it. */
    var far = w.gout, xa = Math.min(w.x, w.x + w.side * far), xb = Math.max(w.x, w.x + w.side * far);
    p.rooms.forEach(function (q) {
      if (q === r) return;
      var fy = p.deckY && p.deckY[q.deck] !== undefined ? p.deckY[q.deck] : p.floorY;
      var qy0 = fy + (q.y0 || 0), qy1 = fy + (q.y1 || 2.4);
      if (qy1 <= w.oy0 || qy0 >= w.oy1 || q.z1 <= w.oz0 || q.z0 >= w.oz1) return;
      if (q.x1 > xa + 0.05 && q.x0 < xb - 0.05) bad.push(tag + ' tunnel through ' + q.id);
    });
    /* Looking out from the room, through the middle of the pane. */
    var yc = (w.y0 + w.y1) / 2, zc = (w.z0 + w.z1) / 2, back = Math.min(1.0, (r.x1 - r.x0) / 2 - 0.05);
    var eye = [w.x - w.side * back, yc, zc], out = [w.side, 0, 0];
    var hitRoom = rayHit(d.meshes.room, eye, out), hitGlass = rayHit(d.meshes.portals, eye, out);
    if (hitGlass === null) bad.push(tag + ' no glass');
    else if (hitRoom !== null && hitRoom < hitGlass - 1e-4) bad.push(tag + ' something of the room before the glass at ' + hitRoom.toFixed(3) + ' m (glass ' + hitGlass.toFixed(3) + ')');
    else if (Math.abs(hitGlass - (back + w.gin - HW.IN_SKIN)) > 0.01) bad.push(tag + ' glass not at her skin');
    /* A hand's width past its aft edge, the wall is still there. */
    var eye2 = [eye[0], yc, w.z0 - 0.12];
    var h2 = rayHit(d.meshes.room, eye2, out);
    if (h2 === null || Math.abs(h2 - back) > 0.02) bad.push(tag + ' wall missing beside the pane (' + h2 + ')');
    /* From outside: on her skin. */
    var gx = w.x + w.side * (w.gout + HW.ON_SKIN);
    var inward = ray(gx, yc, zc, -w.side);
    if (inward === null || inward > HW.SPREAD + HW.ON_SKIN + 0.02 || inward < 0.01) bad.push(tag + ' lit pane not on her skin (' + inward + ')');
    var further = ray(gx, yc, zc, w.side);
    if (further !== null && (further < HW.BEYOND || (fit && fit.inside(gx + w.side * 1.0, yc, zc)))) bad.push(tag + ' lit pane looks into her, not out of her');
  });
  check(id + ' (' + hull.size + '): ' + panes.length + ' panes, each against her skin, cut and glazed', !bad.length, bad.slice(0, 4).join('; '));
  var ext = R.hullWindowsOutside(s, d);
  check(id + ': lit panes outside for every pane inside', panes.length ? !!ext && ext.f.length === panes.length * 4 : !ext);
  /* The same ship, planned again from scratch, has the same panes. */
  var s2 = ship(id), d2 = R.shipInterior(s2);
  check(id + ': the same panes planned twice', JSON.stringify((d2.plan.hullWindows || []).map(function (w) { return [w.room, w.side, w.z0, w.y0, w.g]; })) ===
                                                 JSON.stringify(panes.map(function (w) { return [w.room, w.side, w.z0, w.y0, w.g]; })));
  var byKind = {};
  panes.forEach(function (w) { byKind[w.kind] = (byKind[w.kind] || 0) + 1; });
  rows.push(id + ' ' + hull.size + ': ' + panes.length + ' panes ' + JSON.stringify(byKind) +
            (panes.length ? ', depth ' + Math.min.apply(null, panes.map(function (w) { return w.gin; })).toFixed(2) + '-' +
              Math.max.apply(null, panes.map(function (w) { return w.gout; })).toFixed(2) + ' m' : '') +
            ', room ' + d.meshes.room.f.length + ' tris, outside +' + (ext ? ext.f.length : 0) + ' tris');
});
/* Hulls that a big ship's crew live in: some of them have glass. */
['meridian', 'leviathan', 'tanker', 'cutter'].forEach(function (id) {
  var d = R.shipInterior(ship(id));
  check(id + ' has hull-side windows', d && d.plan.hullWindows && d.plan.hullWindows.length > 0);
});
/* THE WARSHIPS' OUTBOARD LOUNGES (2026-12-22): on the Capital and the
 * Carrier, off an officers' room, a passageway out through her side to a
 * lounge against her skin, with windows; walked from the room to the
 * lounge with the doors open, inside her all the way, and clear of every
 * other room. */
['capital', 'carrier'].forEach(function (id) {
  var s = ship(id), d = R.shipInterior(s), p = d.plan, fit = R.hullFitter(s);
  var made = p.outboard || [], bad = [];
  var byId = {};
  p.rooms.forEach(function (r) { byId[r.id] = r; });
  made.forEach(function (o) {
    var L = byId[o.lounge], P = byId[o.passage], h = byId[o.host], dv = p.decks[o.deck];
    if (!L || !P || !h || !dv) { bad.push(o.lounge + ' missing a room or its deck'); return; }
    if (HW.OUTBOARD.hosts[h.sub] === undefined) bad.push(o.lounge + ' off a ' + h.sub);
    if (dv.rooms.indexOf(L) < 0 || dv.rooms.indexOf(P) < 0) bad.push(o.lounge + ' not on its deck\'s walk plan');
    var ds = dv.doors.filter(function (x) { return x.outboard && (x.a === P.id || x.b === P.id); });
    if (ds.length !== 2) { bad.push(o.lounge + ' has ' + ds.length + ' doors'); return; }
    ds.forEach(function (x) { x.shut = false; });
    var zc = ds[0].zc, xa = (h.x0 + h.x1) / 2, xb = (L.x0 + L.x1) / 2, stuck = 0;
    for (var i = 0; i <= 300; i++) if (!W.Walk.standable(dv, xa + (xb - xa) * i / 300, zc)) stuck++;
    ds.forEach(function (x) { x.shut = true; });
    if (stuck) bad.push(o.lounge + ': ' + stuck + ' of 301 steps from the ' + h.sub + ' blocked');
    var fy = p.deckY[o.deck];
    [L, P].forEach(function (r) {
      for (var x = r.x0 + 0.1; x <= r.x1 - 0.1; x += 0.5) for (var z = r.z0 + 0.1; z <= r.z1 - 0.1; z += 0.5) {
        if (!fit.inside(x, fy + 0.1, z) || !fit.inside(x, fy + r.y1 - 0.1, z)) { bad.push(r.id + ' leaves her at ' + x.toFixed(1) + ',' + z.toFixed(1)); return; }
      }
      p.rooms.forEach(function (q) {
        if (q === r || q === h || q === L || q === P) return;
        var qy = (p.deckY[q.deck] !== undefined ? p.deckY[q.deck] : p.floorY);
        if (qy + (q.y1 || 2.4) <= fy || qy >= fy + r.y1) return;
        if (q.x1 > r.x0 && q.x0 < r.x1 && q.z1 > r.z0 && q.z0 < r.z1) bad.push(r.id + ' overlaps ' + q.id);
      });
    });
    var panes = (p.hullWindows || []).filter(function (w) { return w.room === L.id && !w.dropped; });
    if (!panes.length) bad.push(o.lounge + ' has no windows');
  });
  check(id + ': ' + made.length + ' outboard lounges, walked to, inside her, glazed', made.length >= 1 && !bad.length, bad.slice(0, 4).join('; '));
});
check('no other hull gets outboard lounges', ids.every(function (id) {
  if (id === 'capital' || id === 'carrier') return true;
  var d = R.shipInterior(ship(id));
  return !d || !(d.plan.outboard && d.plan.outboard.length);
}));
/* minusRect: a square less a hole in the middle is the square's area less the hole's. */
(function () {
  var t1 = [[0, 0, 0], [0, 0, 4], [0, 2, 4]], t2 = [[0, 0, 0], [0, 2, 4], [0, 2, 0]];
  var hole = { y0: 0.5, y1: 1.5, z0: 1, z1: 3 }, a = 0;
  [t1, t2].forEach(function (t) {
    HW.minusRect(t, hole).forEach(function (q) {
      for (var i = 1; i + 1 < q.length; i++) {
        var A = q[0], B = q[i], C = q[i + 1];
        a += Math.abs((B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1])) / 2;
      }
    });
  });
  check('a wall less a pane keeps the rest of the wall', Math.abs(a - (8 - 2)) < 1e-9, a.toFixed(6) + ' m2');
})();
console.log('\n  per hull:');
rows.forEach(function (r) { console.log('    ' + r); });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
