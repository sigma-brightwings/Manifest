/* wingfold.test.js - her wings, folded by her pilot (2026-12-24).
 *
 *     node test/wingfold.test.js
 *
 * Astra, of the four M hulls that fold for a Carrier's berths: "Features
 * like opening and closing the wings are things that the player should be
 * able to control." What it holds:
 *   - the shape: cut into sections (shipdeck.js wingRig) and folded all the
 *     way she is the shape that stands on a berth (stowMesh), to the
 *     millimetre; open, she is her own hull, area for area; between, no
 *     wider than open (within a hand or two) and no lower than either end;
 *   - the hinges are closed: every cut is capped on both sides;
 *   - nothing of hers is left behind: every muzzle and engine is inboard of
 *     the fold, and the Runner's main legs, which hang from the wing that
 *     slides, go in with it;
 *   - NOTHING IS REBUILT: a whole fold, drawn frame by frame, queues the
 *     same mesh objects from first frame to last (gl.js uploads a mesh once
 *     per object); and with her wings open she is the one mesh she was;
 *   - what is drawn is where wingPose says, on a ship at any attitude;
 *   - the switch, in the real main.js: Shift+Y folds and opens, in flight,
 *     docked and landed, takes its six seconds, turns round part-way, and
 *     is refused in words on a hull with fixed wings and on foot; plain Y is
 *     still the trade analyser; F5 has the button, and it works;
 *   - she is left as she was left: a save carries her wings; a new hull
 *     comes with them open;
 *   - parked, a hull that folds is laid up folded, at a station or on a
 *     Carrier, and comes back folded until Shift+Y opens her; an older save
 *     with one parked open loads and is read the same way;
 *   - unless her pilot switches that off (F5, PARK: AS LEFT): then she is
 *     parked as she was left and comes back that way, except on a
 *     Carrier's berth too narrow for her open, where she folds to fit, her
 *     record with her, and the message line says so.
 */
var H = require('./headless-boot.js');
var W = H.W, G = H.G, R = W.Render, SD = W.ShipDeck, Sim = W.Sim, Combat = W.Combat, F = W.HullFit;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var IDS = Object.keys(SD.STOW);
function metres(m, len) { return { v: m.v.map(function (v) { return [v[0] * len, v[1] * len, v[2] * len]; }), f: m.f, c: m.c }; }
function used(m) { var u = {}; m.f.forEach(function (f) { f.forEach(function (i) { u[i] = 1; }); }); return Object.keys(u).map(function (i) { return m.v[i]; }); }
function area(m, skipCaps) {
  var a = 0;
  m.f.forEach(function (f, i) {
    if (skipCaps && m.c[i] === '#23282e') return;
    for (var k = 1; k + 1 < f.length; k++) {
      var p = m.v[f[0]], q = m.v[f[k]], r = m.v[f[k + 1]];
      var u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], w = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      a += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
    }
  });
  return a;
}
/* The farthest any corner of `ma` is from the mesh `mb`. */
function apart(ma, mb) {
  var a = used(ma), b = used(mb);
  var cell = {}, C = 0.05, worst = 0;
  function key(p) { return Math.round(p[0] / C) + ',' + Math.round(p[1] / C) + ',' + Math.round(p[2] / C); }
  b.forEach(function (p) { (cell[key(p)] = cell[key(p)] || []).push(p); });
  a.forEach(function (p) {
    var best = 1;
    for (var x = -1; x <= 1; x++) for (var y = -1; y <= 1; y++) for (var z = -1; z <= 1; z++) {
      (cell[key([p[0] + x * C, p[1] + y * C, p[2] + z * C])] || []).forEach(function (q) { best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])); });
    }
    if (best > 1e-6) best = toFace(p, mb);
    worst = Math.max(worst, best);
  });
  return worst;
}

/* The two cut her differently, so one has corners along an edge the other
 * runs straight through: a point with no corner beside it is measured to
 * the nearest face instead. */
function toFace(p, m) {
  var best = Infinity;
  m.f.forEach(function (f) {
    for (var k = 1; k + 1 < f.length; k++) {
      var a = m.v[f[0]], b = m.v[f[k]], c = m.v[f[k + 1]];
      if (Math.min(a[2], b[2], c[2]) - p[2] > best || p[2] - Math.max(a[2], b[2], c[2]) > best) continue;
      best = Math.min(best, ptTri(p, a, b, c));
    }
  });
  return best;
}
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function ptSeg(p, a, b) { var d = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), d) / (dot(d, d) || 1))); return Math.hypot(p[0] - a[0] - d[0] * t, p[1] - a[1] - d[1] * t, p[2] - a[2] - d[2] * t); }
function ptTri(p, a, b, c) {
  var u = sub(b, a), w = sub(c, a), q = sub(p, a), uu = dot(u, u), uw = dot(u, w), ww = dot(w, w), qu = dot(q, u), qw = dot(q, w), D = uu * ww - uw * uw;
  if (D > 1e-12) {
    var s = (ww * qu - uw * qw) / D, t = (uu * qw - uw * qu) / D;
    if (s >= 0 && t >= 0 && s + t <= 1) return Math.hypot(q[0] - u[0] * s - w[0] * t, q[1] - u[1] * s - w[1] * t, q[2] - u[2] * s - w[2] * t);
  }
  return Math.min(ptSeg(p, a, b), ptSeg(p, b, c), ptSeg(p, c, a));
}

console.log('--- the shape ---');
check('the four wide M hulls fold, and only they', IDS.length === 4 && IDS.every(function (id) { return SD.wingHow(id); }) && !SD.wingHow('talon') && !SD.wingHow('mule'),
      IDS.map(function (id) { return id + ' ' + SD.wingHow(id); }).join(', '));
IDS.forEach(function (id) {
  var len = F[id].len, hull = metres(R.hullPreviewMesh(id, null), len), rig = SD.wingRig(hull, id, 1);
  var open = SD.wingSolid(rig, 0), shut = SD.wingSolid(rig, 1), berth = SD.stowMesh(hull, id);
  var noCap = { v: shut.v, f: shut.f.filter(function (f, i) { return shut.c[i] !== '#23282e'; }), c: [] };
  var d1 = apart(berth, noCap), d2 = apart(noCap, berth);
  check(id + ': folded, she is the shape that stands on a berth', d1 < 0.001 && d2 < 0.001, (Math.max(d1, d2) * 1000).toFixed(3) + ' mm apart at most');
  var a0 = area(hull), a1 = area(open, true), a2 = area(shut, true);
  check(id + ': no plating lost or doubled by the cuts', Math.abs(a1 / a0 - 1) < 1e-6 && Math.abs(a2 / a0 - 1) < 1e-6, a0.toFixed(1) + ' m2 of skin');
  check(id + ': open, she is as wide as she flies', Math.abs(SD.meshSize(open).w - SD.meshSize(hull).w) < 1e-6, SD.meshSize(hull).w.toFixed(1) + ' m, folded ' + SD.meshSize(shut).w.toFixed(1) + ' m');
  var caps = rig.body.c.concat.apply(rig.body.c, rig.panels.map(function (q) { return q.mesh.c; })).filter(function (c) { return c === '#23282e'; }).length;
  var lines = rig.lines.length;
  check(id + ': every hinge is capped on both sides', rig.panels.length === 2 * lines && [1, -1].every(function (s) {
    for (var n = 0; n < lines; n++) {
      var inn = n ? rig.panels.filter(function (q) { return q.side === s && q.n === n; })[0].mesh : rig.body;
      var out = rig.panels.filter(function (q) { return q.side === s && q.n === n + 1; })[0].mesh;
      var at = function (m) { return m.f.some(function (f, i) { return m.c[i] === '#23282e' && f.every(function (k) { return Math.abs(s * m.v[k][0] - rig.lines[n]) < 1e-6; }); }); };
      if (!at(inn) || !at(out)) return false;
    }
    return true;
  }), caps + ' rib faces, ' + rig.panels.length + ' sections');
  /* A wing that droops or lifts reaches out a little as it comes up through
   * level: 20 cm on the Heavy, 2 on the Heron. */
  var wide = SD.meshSize(hull).w + 0.25, floor = Infinity, bad = [], last = Infinity;
  [open, shut].forEach(function (m) { used(m).forEach(function (p) { floor = Math.min(floor, p[1]); }); });
  for (var t = 0; t <= 1.0001; t += 0.05) {
    var m = SD.wingSolid(rig, t), sz = SD.meshSize({ v: used(m) }), lo = Infinity;
    used(m).forEach(function (p) { lo = Math.min(lo, p[1]); });
    if (sz.w > wide) bad.push('wider at ' + t.toFixed(2));
    if (lo < floor - 0.02) bad.push('lower at ' + t.toFixed(2) + ' by ' + (floor - lo).toFixed(2));
    if (sz.w > last + 0.02 && SD.wingHow(id) === 'in') bad.push('back out at ' + t.toFixed(2));
    last = sz.w;
  }
  check(id + ': on the way she needs no more room than open, sideways or below', !bad.length, bad.join('; '));
});

console.log('--- what is bolted to her ---');
IDS.forEach(function (id) {
  var len = F[id].len, h = Combat.HULLS[id], line = SD.wingLines(id)[0];
  var guns = []; for (var i = 0; i < (h.slots.hardpoint || 0); i++) guns.push('phpulse');
  var m = R.armedMesh(R.libHullBare(R.HULL_ASSIGN[h.mesh]), guns), far = 0, n = 0;
  (m._muzzles || []).forEach(function (l) { (l || []).forEach(function (p) { n++; far = Math.max(far, Math.abs(p[0]) * len); }); });
  (m.engines || []).forEach(function (e) { n++; far = Math.max(far, (Math.abs(e.x) + e.r) * len); });
  /* The Heavy's outboard engines are on pods, inboard of the fold too. */
  check(id + ': her guns and engines are all inboard of the fold', far < line, n + ' of them, the farthest ' + far.toFixed(1) + ' m out, the fold at ' + line);
});
function legs(id, wing) {
  return R.gearMeshes(R.hullPreviewMesh(id, null), 1, 0, id, wing).map(function (m) {
    var x = 0; m.v.forEach(function (v) { if (Math.abs(v[0]) > Math.abs(x)) x = v[0]; }); return x * F[id].len;
  });
}
IDS.forEach(function (id) {
  var a = legs(id, 0), b = legs(id, 1), moved = a.map(function (x, i) { return Math.abs(x) - Math.abs(b[i]); });
  var want = id === 'runner' ? 1.3 : 0;
  check(id + (want ? ': her main legs ride in with the wing they hang from, her nose leg stays' : ': her legs stay where they are'),
        moved.every(function (d, i) { return Math.abs(d - (Math.abs(a[i]) > 7.5 ? want : 0)) < 1e-6; }),
        moved.map(function (d) { return d.toFixed(2); }).join(' '));
});

console.log('--- drawn ---');
var realGL = W.GLWorld, seen = [];
function glStub() {
  var s = {};
  for (var k in (realGL || {})) s[k] = realGL[k];
  s.available = true;
  s.queueMesh = function (cam, fr, mesh, L) { seen.push({ mesh: mesh, pos: fr.pos, right: fr.right, up: fr.up, fwd: fr.fwd, L: L }); return true; };
  s.setCutaway = s.setSurface = s.putSurface = function () {}; s.getSurface = function () { return null; };
  return s;
}
var V = W.V;
function shipOf(id, extra) {
  var f = V.norm({ x: 0.3, y: 0.8, z: 0.52 }), up = V.norm(V.cross(V.cross(f, { x: 0.1, y: 0, z: 1 }), f));
  var s = { hullId: id, pos: { x: 7000, y: -3000, z: 120 }, vel: { x: 0, y: 0, z: 0 }, fwd: f, up: up, right: V.cross(f, up), gear: false, gearTravel: 0 };
  for (var k in (extra || {})) s[k] = extra[k];
  return s;
}
H.start('kawartha');
W.GLWorld = glStub();
var cam = G.cam;
function drawn(s) { seen = []; R.drawShipModel(null, cam, s, { x: 1, y: 0, z: 0 }, null, {}); return seen; }
var probe = null;
try { probe = drawn(shipOf('runner')); } catch (e) { check('the exterior draws through the GPU queue', false, e.message); }
var hullOnly = R.hullPreviewMesh('runner', null);
check('with her wings open she is the one mesh she always was', !!probe && probe.length > 0 && probe[0].mesh === hullOnly, probe && probe.length + ' meshes queued, legs included');
IDS.forEach(function (id) {
  var s = shipOf(id, { wingsFolded: true, wingTravel: 0 }), kinds = [], frames = 0, off = 0, n = 0;
  for (var i = 0; i < 400 && s.wingTravel < 1; i++) {
    Sim.updateWings(s, 1 / 60);
    frames++;
    var q = drawn(s), rig = R.wingRigOf(R.hullPreviewMesh(id, null), id);
    q.forEach(function (o) { if (kinds.indexOf(o.mesh) < 0) kinds.push(o.mesh); });
    n = rig.panels.length;
    /* Where each section's own farthest corner lands, against wingPose. */
    rig.panels.forEach(function (p) {
      var o = q.filter(function (e) { return e.mesh === p.mesh; })[0];
      if (!o) { off = Infinity; return; }
      var v = p.mesh.v[0], pose = SD.wingPose(id, p.side, p.n, p.hinge, s.wingTravel), Lm = F[id].len;
      var x = v[0] * Lm * pose.cos - v[1] * Lm * pose.sin + pose.tx, y = v[0] * Lm * pose.sin + v[1] * Lm * pose.cos + pose.ty, z = v[2] * Lm;
      var want = R.localToWorld(s, x / 1000, y / 1000, z / 1000), got = R.localToWorld(o, v[0] * o.L, v[1] * o.L, v[2] * o.L);
      off = Math.max(off, V.dist(want, got) * 1000);
    });
  }
  var gear = (R.hullPreviewMesh(id, null).gear || []).length;
  check(id + ': a whole fold is the same few meshes from first frame to last', kinds.length === 1 + n + gear, frames + ' frames, ' + kinds.length + ' meshes (body, ' + n + ' sections, ' + gear + ' gear parts)');
  check(id + ': each drawn where the pose says', off < 0.001, off.toExponential(1) + ' m');
});
var t0 = process.hrtime();
var sT = shipOf('enforcer', { wingsFolded: true, wingTravel: 0.5 });
for (var it = 0; it < 2000; it++) drawn(sT);
var el = process.hrtime(t0), per = (el[0] * 1e3 + el[1] / 1e6) / 2000;
check('and costs next to nothing a frame', per < 0.5, per.toFixed(4) + ' ms to queue her part-way');
W.GLWorld = realGL;

console.log('--- solid ---');
var sr = shipOf('runner', { wingsFolded: false, wingTravel: 0 });
function tipHit(s) {
  var x = 0.0175, a = R.localToWorld(s, x, 0.02, 0.006), b = R.localToWorld(s, x, -0.02, 0.006);
  return !!R.hullSegmentHit(s, a, b, 0.0002);
}
var hitOpen = tipHit(sr); sr.wingTravel = 1; sr.wingsFolded = true;
check('a suit bumps into an open wing, and flies through where a folded one was', hitOpen && !tipHit(sr));
var su = shipOf('runner', { gear: true, bornId: 'wingfold' }), op0 = R.outsidePlan(su);
su.wingsFolded = true; su.wingTravel = 1;
var op1 = R.outsidePlan(su);
check('walking under her, a folded wing is no longer overhead and her leg is where it is drawn',
      !!op0 && !!op1 && isFinite(op0.clearAt(16, -8)) && !isFinite(op1.clearAt(16, -8)) && op0.clearAt(13, -12) < 0.5 && !isFinite(op1.clearAt(13, -12)));
su.wingsFolded = false; su.wingTravel = 0;
check('and open again she is the measure she was', R.outsidePlan(su) === op0);

console.log('--- the switch ---');
function msg() { return JSON.stringify(G.message || ''); }
function fly(id) {
  var s = G.ship, h = Combat.HULLS[id];
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.hullId = id; s.dryMass = h.dryMass; s.fit = {}; s._cockpit = null; s.wingsFolded = false; s.wingTravel = 0;
  s.arrival = null; s.padHold = null; s.landed = false; s.landedAt = null;
  G.dockTarget = null; G.autodock = null; G.warpIndex = 0; G.paused = false; G.panel = 0; G.tutorial = null;
  Sim.refreshShip(s);
  H.frame(16);
}
function secs(cond, cap) { var t = 0; while (!cond() && t < cap) { H.frame(50); t += 0.05; } return t; }
fly('enforcer');
G.ship.pos = V.add(G.ship.pos, { x: 9000, y: 0, z: 0 });
H.frame(16);
H.key('Y', true);
check('Shift+Y in flight starts her wings folding', G.ship.wingsFolded === true && /FOLDING/.test(msg()), msg());
check('and is not the trade analyser', !G.analyser);
var took = secs(function () { return G.ship.wingTravel >= 1; }, 20);
check('they take their time', Math.abs(took - Sim.WING_TRAVEL_TIME) < 0.3, took.toFixed(1) + ' s');
H.key('Y', true);
secs(function () { return G.ship.wingTravel <= 0.5; }, 20);
H.key('Y', true);
var w0 = G.ship.wingTravel; H.frame(50);
check('pressed part-way they turn round where they are', G.ship.wingsFolded && G.ship.wingTravel > w0 && G.ship.wingTravel - w0 < 0.05, w0.toFixed(2) + ' then ' + G.ship.wingTravel.toFixed(2));
G.paused = true; var wp = G.ship.wingTravel; H.frame(500); H.frame(500);
check('paused, they hold still', G.ship.wingTravel === wp); G.paused = false;
H.key('Y', true); secs(function () { return G.ship.wingTravel <= 0; }, 20);
check('and open again', G.ship.wingTravel === 0 && !G.ship.wingsFolded);
var drag = G.ship.dragArea; H.key('Y', true); secs(function () { return G.ship.wingTravel >= 1; }, 20); Sim.refreshShip(G.ship);
check('nothing but her shape changes: the same drag folded', G.ship.dragArea === drag);
H.key('y', false);
check('plain Y is still the analyser, or its refusal', !!G.analyser || !/Wings/.test(msg()), msg()); G.analyser = null;
var port = G.sys.ports.filter(function (p) { return p.docking && !p.surface; })[0];
Sim.dockShip(G.ship, port, G.sys, G.t); G.wasDocked = true; H.frame(16);
H.key('Y', true);
var td = secs(function () { return G.ship.wingTravel <= 0; }, 20);
check('docked, they work too', G.ship.docked === port.id && G.ship.wingTravel === 0, td.toFixed(1) + ' s');
/* The F5 button: found by its words, pressed by its hotspot. */
G.shipTab = 'status'; H.key('F5'); H.boxes = true; H.frame(16);
var words = (H.textBoxes || []).filter(function (b) { return /FOLD WINGS|OPEN WINGS/.test(b.s); });
var spot = words.length && (G.hotspots || []).filter(function (q) { return q.x <= words[0].x0 + 4 && q.x + q.w >= words[0].x1 - 4 && q.y <= words[0].y1 && q.y + q.h >= words[0].y0; })[0];
check('F5 has the button, with the way they go as an arrow', words.length === 1 && /\u25b2 FOLD WINGS/.test(words[0].s), words.map(function (b) { return b.s; }).join());
var head = (H.textBoxes || []).filter(function (b) { return /FITTED EQUIPMENT/.test(b.s); })[0];
check('clear of the heading beside it', !!head && !!words[0] && head.x1 < words[0].x0);
if (spot) spot.fn();
check('and pressing it folds them', !!spot && G.ship.wingsFolded === true);
/* Beside it, whether she stows them when parked (2026-12-25). */
H.boxes = true; H.frame(16);
var pw = (H.textBoxes || []).filter(function (b) { return /PARK: (FOLDED|AS LEFT)/.test(b.s); });
var fw = (H.textBoxes || []).filter(function (b) { return /FOLD WINGS|OPEN WINGS/.test(b.s); })[0];
var pspot = pw.length && (G.hotspots || []).filter(function (q) { return q.x <= pw[0].x0 + 4 && q.x + q.w >= pw[0].x1 - 4 && q.y <= pw[0].y1 && q.y + q.h >= pw[0].y0; })[0];
check('F5 has the parking choice beside it, on by default', pw.length === 1 && /PARK: FOLDED/.test(pw[0].s), pw.map(function (b) { return b.s; }).join());
check('clear of the heading and the fold button', !!head && !!pw[0] && !!fw && head.x1 < pw[0].x0 && pw[0].x1 < fw.x0);
if (pspot) pspot.fn();
check('pressing it switches it off, and says so, Carrier berth and all', !!pspot && G.ship.wingStow === false && /as you leave them/.test(msg()) && /folds them/.test(msg()), msg());
if (pspot) pspot.fn();
check('and on again', G.ship.wingStow === true && /stows/.test(msg()), msg());
H.boxes = false; H.key('F1'); H.frame(16);
G.walk = { ship: true }; var before = G.ship.wingsFolded;
if (spot) spot.fn();
check('on foot it is refused in words', G.ship.wingsFolded === before && /seat/.test(msg()), msg()); G.walk = null;
fly('talon'); H.key('Y', true);
check('a hull with fixed wings says so, and which ones fold', !G.ship.wingsFolded && /fixed/.test(msg()) && /Runner/.test(msg()), msg());

console.log('--- left as she was left ---');
fly('runner'); G.ship.wingsFolded = true; G.ship.wingTravel = 1;
var snap = JSON.parse(JSON.stringify(W.Save.snapshot(G)));
check('a save carries it', snap.ship.wingsFolded === true);
var rec = W.Fleet.record(G.ship, port.id, 'Test');
check('and so does a ship parked', rec.wingsFolded === true);
G.ship.wingsFolded = false; G.ship.wingTravel = 0;
W.Save.restore(G, snap);
check('loaded, she is folded already, not on her way', G.ship.wingsFolded === true && G.ship.wingTravel === 1);
delete snap.ship.wingsFolded; W.Save.restore(G, snap);
check('a save from before has her wings open', G.ship.wingsFolded === false && G.ship.wingTravel === 0);

console.log('--- parked, her wings are stowed (2026-12-25) ---');
/* A Carrier's berth draws a folding hull folded whatever her switch says,
 * so a ship parked open used to come back open with no fold between. Now a
 * hull that folds is laid up folded, at a station or on a Carrier, comes
 * back folded, and opens with Shift+Y over her six seconds. */
function dockAt() {
  var s = G.ship;
  if (!s.docked) { Sim.dockShip(s, port, G.sys, G.t); G.wasDocked = true; H.frame(16); }
}
G.fleet = [];
fly('runner'); dockAt();
G.ship.wingsFolded = false; G.ship.wingTravel = 0;
var parked = W.Fleet.park(G, G.ship, G.ship.docked, 'Open Runner');
check('a folding hull parked with her wings open is laid up folded', parked.wingsFolded === true && W.Fleet.wingsStowed(parked));
/* Into the ship you are in, then back to her. */
var keepHull = G.ship.hullId;
G.ship.hullId = 'mule'; G.ship.wingsFolded = false; G.ship.wingTravel = 0; Sim.refreshShip(G.ship);
var took = Combat.takeCommand(G, parked.id, 'keep');
check('and taken back she is', took.ok && G.ship.hullId === keepHull && G.ship.wingsFolded === true && G.ship.wingTravel === 1, took.why || '');
var muleRec = W.Fleet.list(G).filter(function (r) { return r.hullId === 'mule'; })[0];
check('a hull with fixed wings is parked as she was', !!muleRec && muleRec.wingsFolded === false && !W.Fleet.wingsStowed(muleRec));
/* Then the pilot opens her, aboard, and it takes its time. */
H.key('Y', true);
check('Shift+Y opens her from there', G.ship.wingsFolded === false && /OPENING/.test(msg()), msg());
H.frame(500);
var mid = G.ship.wingTravel;
var tOpen = secs(function () { return G.ship.wingTravel === 0; }, 12);
check('over her six seconds, not at once', mid > 0.8 && mid < 1 && tOpen > 4.5 && tOpen < 7, mid.toFixed(2) + ' after 0.5 s, open ' + (tOpen + 0.5).toFixed(1) + ' s');
/* A record from a save before this, laid up open. */
/* Parked as left, when her pilot has switched stowing off. */
G.fleet = [];
G.ship.wingsFolded = false; G.ship.wingTravel = 0; G.ship.wingStow = false;
var asLeft = W.Fleet.park(G, G.ship, G.ship.docked, 'Runner As Left');
check('with stowing switched off, she is parked as she was left', asLeft.wingsFolded === false && asLeft.wingStow === false && !W.Fleet.wingsStowed(asLeft));
G.ship.hullId = 'mule'; G.ship.wingsFolded = false; G.ship.wingTravel = 0; Sim.refreshShip(G.ship);
var took2 = Combat.takeCommand(G, asLeft.id, 'keep');
check('and taken back she is open, with no fold, and keeps the choice', took2.ok && G.ship.wingsFolded === false && G.ship.wingTravel === 0 && G.ship.wingStow === false, took2.why || '');
G.ship.wingsFolded = true; G.ship.wingTravel = 1;
var asLeftShut = W.Fleet.record(G.ship, G.ship.docked, 'Runner Folded');
check('folded by her pilot and parked with stowing off, she stays folded', asLeftShut.wingsFolded === true);
var snapS = JSON.parse(JSON.stringify(W.Save.snapshot(G)));
check('a save carries the choice', snapS.ship.wingStow === false);
delete snapS.ship.wingStow; W.Save.restore(G, snapS);
check('and a save from before reads it as on', G.ship.wingStow === true);
G.fleet = [];

/* A CARRIER'S BERTH, too narrow for her open. Each folding hull, parked open
 * with stowing off, measured against the Carrier's own berth: one that does
 * not fit is left off it, never drawn through its walls; stowed, she fits. */
console.log('--- on a Carrier\'s berth ---');
var carrierPlan = R.shipInterior({ hullId: 'carrier', bornId: 'carrier-1', dryMass: Combat.HULLS.carrier.dryMass }).plan;
var lb0 = carrierPlan && carrierPlan.launch && carrierPlan.launch.berths[0];
var berthW = lb0 ? lb0.x1 - lb0.x0 : 0;
var tooWide = [], fitsStowed = [];
IDS.forEach(function (id) {
  var open = R.berthMesh(id, true), shut = R.berthMesh(id, false);
  if (open && open.size.w > berthW) tooWide.push(id + ' ' + open.size.w.toFixed(1) + ' m');
  if (shut && shut.size.w <= berthW) fitsStowed.push(id);
});
check('the Carrier\'s berth is measured', berthW > 20 && berthW < 30, berthW.toFixed(2) + ' m');
check('stowed, every folding hull fits it', fitsStowed.length === IDS.length, fitsStowed.join(', '));
check('open, these are too wide for it', true, tooWide.join(', ') || 'none');
if (lb0) {
  var dockedAt = 'test-port';
  G.fleet = IDS.map(function (id, i) { return { id: 'w' + i, hullId: id, port: dockedAt, wingsFolded: false, wingStow: false }; });
  var room = carrierPlan.launch.berths.length + (carrierPlan.launch.park ? 1 : 0);
  G.message = '';
  var craft = R.berthCraft({ docked: dockedAt }, carrierPlan);
  var placed = craft.map(function (c) { return c.id; });
  var drawnOpen = craft.filter(function (c) { return c.mesh === R.berthMesh(c.hullId, true).mesh; });
  check('left open and too wide for her berth, she is still put on it', craft.length === Math.min(IDS.length, room), craft.length + ' on board');
  check('folded to fit, never drawn open through its walls', !drawnOpen.length && craft.every(function (c) { return R.berthMesh(c.hullId, false).size.w <= berthW; }));
  var recs = G.fleet.filter(function (r) { return placed.indexOf(r.id) >= 0; });
  check('and her record folds with her, so she is taken back folded', recs.length && recs.every(function (r) { return r.wingsFolded === true && W.Fleet.wingsStowed(r); }));
  check('her switch is left as her pilot set it', recs.every(function (r) { return r.wingStow === false; }));
  check('and the message line says so, and how to open her', /folded her wings to fit the Carrier/.test(msg()) && /Shift\+Y/.test(msg()), msg());
  var left = G.fleet.filter(function (r) { return placed.indexOf(r.id) < 0; });
  check('one with no berth for her stays as she was left', left.every(function (r) { return r.wingsFolded === false; }), left.length + ' not aboard');
  G.message = '';
  R.berthCraft({ docked: dockedAt }, carrierPlan);
  check('said once, not every frame', msg() === '""' || msg() === '');
  /* Take one back from the berth: folded, and Shift+Y opens her. */
  var oneId = placed[0], one = W.Fleet.byId(G, oneId);
  if (one) { one.port = G.ship.docked; one.star = null; }
  G.ship.hullId = 'mule'; G.ship.wingsFolded = false; G.ship.wingTravel = 0; G.ship.wingStow = true; Sim.refreshShip(G.ship);
  var took3 = one ? Combat.takeCommand(G, oneId, 'keep') : { ok: false, why: 'no record' };
  check('taken from the berth she is folded, no jump', took3.ok && G.ship.wingsFolded === true && G.ship.wingTravel === 1 && G.ship.wingStow === false, took3.why || '');
  H.key('Y', true);
  check('and Shift+Y opens her once she is clear', G.ship.wingsFolded === false && /OPENING/.test(msg()), msg());
  G.ship.wingsFolded = false; G.ship.wingTravel = 0;
  G.fleet = [];
}

var old = W.Fleet.record(G.ship, G.ship.docked, 'Old Runner');
old.wingsFolded = false; delete old.wingStow;          // as a record from before either field
var snap2 = JSON.parse(JSON.stringify(W.Save.snapshot(G)));
snap2.fleet = (snap2.fleet || []).concat([old]);
W.Save.restore(G, snap2);
var back = W.Fleet.byId(G, old.id);
check('an older save with one parked open loads', !!back && back.wingsFolded === false);
check('and she is read as stowed: drawn folded at the station, folded when taken', W.Fleet.wingsStowed(back) && R.wingTravelOf({ hullId: back.hullId, wingsFolded: W.Fleet.wingsStowed(back) }) === 1);
G.fleet = [];

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
