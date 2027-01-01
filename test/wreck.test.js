/* wreck.test.js - a ship coming apart (src/wreck.js, 2026-12-31): the pieces
 * are the whole of her, they start as her and fly apart the same way twice,
 * the fire is bounded, your own death is shown and changes no rule, and the
 * whole of it fits the frame. What it looks like has to be looked at. */
var H = require('./headless-boot.js');
var W = global.window || global, G = H.G, V = W.V, Wreck = W.Wreck, Render = W.Render, Sim = W.Sim, Combat = W.Combat;
var fails = 0;
function check(name, ok, extra) { console.log((ok ? 'ok    ' : 'FAIL  ') + name + (extra !== undefined ? '  (' + extra + ')' : '')); if (!ok) fails++; }
function area(m) {
  return m.f.reduce(function (s, f) {
    var a = m.v[f[0]], b = m.v[f[1]], c = m.v[f[2]];
    var x = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], y = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return s + 0.5 * Math.hypot(x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]);
  }, 0);
}
H.start(); H.frame(16); H.frame(16);
G.ship.docked = null; G.ship.dockOffset = null; G.ship.landed = false;

/* ---- the cut ---- */
['trader', 'fighter', 'liner', 'freighter'].forEach(function (k) {
  var mesh = Render.wreckMesh({ kind: k }), cut = Wreck.cut(mesh);
  /* Scorched wall colours are the wreck's own; the rest must add up to her. */
  var skin = cut.pieces.reduce(function (s, p) {
    var keep = { v: p.mesh.v, f: p.mesh.f.filter(function (f, i) { return p.mesh.c[i] !== '#221d1a' && p.mesh.c[i] !== '#2c2521'; }) };
    return s + area(keep);
  }, 0);
  check(k + ': the pieces are all of her and nothing twice', Math.abs(skin / area(mesh) - 1) < 1e-6, cut.pieces.length + ' pieces');
  check(k + ': cut into several', cut.pieces.length >= 6 && cut.pieces.length <= Wreck.PIECES);
  check(k + ': torn edges glow, and no lamp is left lit', cut.pieces.some(function (p) { return p.rim; }) &&
    cut.pieces.every(function (p) { return p.mesh.c.every(function (c) { return c.charAt(0) !== '!'; }); }));
  check(k + ': one cut a model', Wreck.cut(mesh) === cut);
});

/* ---- a kill ---- */
function victim(id, size) {
  var s = { id: id, name: id, kind: 'trade', cls: 'trader', className: 'trader', size: size || 0.05, manifest: [],
    live: { pos: V.addScaled(G.ship.pos, G.ship.fwd, 1), vel: V.clone(G.ship.vel), fwd: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } } };
  return s;
}
G.explosions = []; G.wrecks = [];
var v1 = victim('v1');
Combat.killNpc(G.sys, G, v1, G.t, null, null);
var w = G.wrecks[0], cut = Wreck.cut(Render.wreckMesh(w));
check('a kill leaves a wreck, and its blast is the wreck\'s', G.wrecks.length === 1 && G.explosions[0].wreck === w);
check('and still the plates you can scoop', Sim.debrisAll(G.sys).length >= 6);
var worst = 0;
cut.pieces.forEach(function (p, i) {
  var f = Wreck.pieceAt(w, cut, i, w.t), want = V.add(w.pos, V.add(V.add(V.scale(w.right, p.at[0] * w.len), V.scale(w.up, p.at[1] * w.len)), V.scale(w.fwd, p.at[2] * w.len)));
  worst = Math.max(worst, V.dist(f.pos, want));
});
check('at the first instant the pieces are the ship', worst < 1e-7, (worst * 1e6).toFixed(3) + ' mm');
var d10 = cut.pieces.map(function (p, i) { return V.dist(Wreck.pieceAt(w, cut, i, w.t + 10).pos, w.pos); });
check('ten seconds on they are spread', Math.max.apply(null, d10) > w.len * 3 && Math.max.apply(null, d10) < 2, Math.max.apply(null, d10).toFixed(2) + ' km');
var again = Wreck.pieceAt(w, cut, 3, w.t + 7);
G.wrecks = []; v1 = victim('v1'); v1.live.pos = V.clone(w.pos); Wreck.from(G, G.sys, v1, null, w.t);
check('the same ship breaks the same way', V.dist(again.pos, Wreck.pieceAt(G.wrecks[0], cut, 3, w.t + 7).pos) < 1e-9);
for (var i = 0; i < 20; i++) Wreck.from(G, G.sys, victim('m' + i), null, G.t);
check('never more wrecks than the cap', G.wrecks.length === Wreck.MAX_WRECKS);
Wreck.step(G, G.sys, G.t + Wreck.LIFE + 1, 0);
check('and none for ever', G.wrecks.length === 0);

/* ---- the fire ---- */
var bl = { at: 1000 }; w = Wreck.from(G, G.sys, victim('fire'), bl, G.t);
var most = 0, bad = 0;
for (var ms = 0; ms <= bl.life + 100; ms += 50) {
  var L = Wreck.lights(bl, V.add(w.pos, { x: 0.3, y: 0, z: 0 }), G.t, 1000 + ms, []);
  most = Math.max(most, L.length);
  L.forEach(function (l) { if (!(l.a >= 0) || !(l.r > 0) || !(l.heat >= 0) || !isFinite(l.p.x + l.p.y + l.p.z)) bad++; });
}
check('every light is a number, and there are never too many', bad === 0 && most < 90, most + ' at once');
check('and it goes out', Wreck.lights(bl, w.pos, G.t, 1000 + bl.life + 1, []).length === 0);

/* ---- your own ---- */
var credits = G.credits, old = G.ship;
G.ship.crashed = true; H.frame(16);
check('your own death: the ship is replaced in the same frame as before', G.ship !== old && !G.ship.crashed);
check('and the camera stays with the one you lost', G.deathView && V.dist(G.cam.target, G.deathView.wreck.pos) < 0.001 && V.dist(G.cam.target, G.ship.pos) > 1);
check('nothing of the hold can be scooped back', Sim.debrisAll(G.sys).every(function (c) { return !c.good || c.good === 'scrap' || /scrap/i.test(String(c.good)); }));
check('the plates are not culled for being far from the new ship', Sim.debrisAll(G.sys).length >= 6, Sim.debrisAll(G.sys).length);
H.key(' ');
check('a key held from the fight does not skip it', !!G.deathView);
for (i = 0; i < 80; i++) H.frame(16);
H.key(' '); H.frame(16);
check('SPACE does, a second later, and you are with your new ship', !G.deathView && V.dist(G.cam.target, G.ship.pos) < 0.001);
G.ship.crashed = true; H.frame(16);
for (i = 0; i < 420; i++) H.frame(16);
check('left alone it ends by itself', !G.deathView);
check('and it is not saved', !/"wrecks"|"deathView"/.test(JSON.stringify(W.Save && W.Save.capture ? W.Save.capture(G) : {})));

/* ---- what it costs ----
 * The per-frame budget is the four mobile cores' (CLAUDE.md). Best of many,
 * since a busy machine only ever makes a number worse. */
var cam = G.cam; Wreck.from(G, G.sys, victim('cost'), bl = { at: 0, life: 0 }, G.t); w = bl.wreck;
var c2 = Wreck.cut(Render.wreckMesh(w)), best = 1e9;
for (i = 0; i < 60; i++) {
  var t0 = process.hrtime.bigint();
  for (var j = 0; j < c2.pieces.length; j++) Wreck.pieceAt(w, c2, j, G.t + 1);
  Wreck.lights(bl, cam.eye, G.t, 600, []);
  best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6);
}
check('one wreck and its fire cost well under half a millisecond a frame', best < 0.5, best.toFixed(3) + ' ms');
var fresh = JSON.parse(JSON.stringify({ v: Render.wreckMesh({ kind: 'liner' }).v, f: Render.wreckMesh({ kind: 'liner' }).f, c: Render.wreckMesh({ kind: 'liner' }).c }));
t0 = process.hrtime.bigint(); Wreck.cut(fresh); var ct = Number(process.hrtime.bigint() - t0) / 1e6;
console.log('      the first cut of a liner: ' + ct.toFixed(0) + ' ms for ' + fresh.f.length + ' faces');

console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
process.exit(fails ? 1 : 0);
