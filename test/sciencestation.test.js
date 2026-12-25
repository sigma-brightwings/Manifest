/* sciencestation.test.js - the science station, and what consoles are made
 * of (2026-12-24).
 *
 *     node test/sciencestation.test.js
 *
 * Astra: "There should be a dedicated science station, for example, on a
 * survey vessel. These should have proper textures for the room and the
 * console. And the console itself should have a window that opens upon
 * interaction." Pinned here:
 *  - a ship with a survey instrument has the room and one without does not,
 *    and the room goes when the instrument does;
 *  - having it costs her nothing: every other room is still there, still
 *    inside her and no smaller, on every hull from M up;
 *  - you can walk to it, and E at it opens the survey scanner in its own
 *    window, with that screen's keys, and Esc stands you up;
 *  - where it does not fit, it is a page of the engineering station;
 *  - every console on every hull is drawn from materials gl.js knows, stays
 *    inside its room, and costs less than the room round it.
 */
'use strict';
var fs = require('fs'), path = require('path');
var H = require('./headless-boot.js');
var G = H.G, V = global.V, C = global.Combat, R = global.Render, W = global.Walk, CK = global.ConsoleKit;
var DL = require('../src/devlaunch.js') && global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function said(re) { return H.texts.some(function (t) { return re.test(t); }) || re.test(String(G.message || '')); }
function her(id, sci, tur) { return { hullId: id, turret: tur ? 'turret' : null, cargo: {}, crew: [], fwd: V.zero(), fit: sci ? { utility0: sci } : {} }; }
function deckOf(plan, dk) { return plan.decks ? plan.decks[dk] : plan; }
function sizes(plan) {
  var o = {};
  /* Not the fleet room (2026-12-24): where there is one free space for the
   * two of them the science station has it, and its seat runs the fleet
   * from there instead. fleetdesk.test.js holds that nobody loses the desk. */
  plan.rooms.forEach(function (r) { if (r.kind !== 'science' && r.kind !== 'passage' && r.kind !== 'fleet') o[r.id] = (r.x1 - r.x0) * (r.z1 - r.z0); });
  return o;
}

/* The scanner paints its map on a canvas of its own. */
global.document.createElement = function () {
  return { width: 1, height: 1, style: {}, addEventListener: function () {}, getContext: function () { return H.ctx || new Proxy({}, { get: function (o, k) {
    if (k === 'createImageData' || k === 'getImageData') return function (w, h) { return { data: new Uint8ClampedArray(4 * (w || 1) * (h || 1)), width: w, height: h }; };
    if (k === 'measureText') return function (t) { return { width: String(t).length * 6 }; };
    return function () { return { addColorStop: function () {} }; };
  }, set: function () { return true; } }); } };
};
H.start('kawartha');
console.log('--- which ships have one ---');
var ids = Object.keys(C.HULLS), room = [], page = [], none = [], lost = [], cut = [], tooBig = [], spill = [], unknown = [], bare = [], afloat = [], kits = {};
var gl = fs.readFileSync(path.join(__dirname, '..', 'src', 'gl.js'), 'utf8'), known = {};
gl.slice(gl.indexOf('vec3 consMat(')).replace(/mi == (\d+)/g, function (_, n) { known[n] = 1; return _; });
known[CK.MAT.spectrum] = 1;                    // the last one is the `else`
ids.forEach(function (id) {
  [false, true].forEach(function (tur) {
    var tag = id + (tur ? ' with a turret' : '');
    var a = R.shipInterior(her(id, null, tur)).plan, dk = R.shipInterior(her(id, 'surveyscan', tur)), b = dk.plan;
    if (a.science) none.push(tag);
    var S = C.HULLS[id].size === 'S';
    if (S) { if (b.science) none.push(tag); return; }
    (b.science ? room : page).push(tag);
    var had = sizes(a), got = sizes(b);
    for (var k in had) if (!(got[k] > had[k] - 0.05)) lost.push(tag + ': ' + k + ' ' + had[k].toFixed(1) + ' to ' + (got[k] || 0).toFixed(1));
    if (((b.fitted || {}).misfit || []).length > ((a.fitted || {}).misfit || []).length) lost.push(tag + ': outside her');
    if (b.science) {
      /* On foot, from where you leave the seat (or that deck's lift). */
      var r = b.rooms.filter(function (q) { return q.kind === 'science'; })[0], p = deckOf(b, r.deck), it = b.science.console;
      var car = p.decks || b.decks ? p.rooms.filter(function (q) { return q.kind === 'lift'; })[0] : null;
      var at = car ? [0, (car.z0 + car.z1) / 2] : [b.spawn.x, b.spawn.z];
      p.doors.forEach(function (d) { d.open = 1; d.shut = false; });
      var N = 0.1, seen = {}, q = [[Math.round(at[0] / N), Math.round(at[1] / N)]], hit = false, n = 0;
      while (q.length && !hit && n++ < 600000) {
        var c = q.pop(), key = c[0] + ',' + c[1];
        if (seen[key]) continue;
        seen[key] = 1;
        if (!W.standable(p, c[0] * N, c[1] * N)) continue;
        hit = Math.hypot(c[0] * N - it.x, c[1] * N - it.z) < 0.95 && c[1] * N < r.z1 && W.roomAt(p, c[0] * N, c[1] * N) === r;
        q.push([c[0] + 1, c[1]], [c[0] - 1, c[1]], [c[0], c[1] + 1], [c[0], c[1] - 1]);
      }
      if (!hit) cut.push(tag);
    }
    var m = dk.meshes.kit;
    if (!m) { bare.push(tag); return; }
    kits[tag] = m.f.length;
    if (m.f.length > dk.meshes.room.f.length) tooBig.push(tag);
    if (m.mat.length !== m.f.length || m.uvq.length !== m.v.length || m.c.length !== m.f.length) bare.push(tag + ' arrays');
    m.mat.forEach(function (x) { if (x && !known[Math.floor(x)]) unknown.push(tag + ' ' + x); });
    /* On the floor your feet are on there: the lowest thing at a station is
     * its mat, and a raised cockpit's hull has two floors to pick from. */
    b.stations.forEach(function (st) {
      var x = st.side * (dk.geom.sideX - 0.55), low = Infinity, foot = b.floorY + global.ShipDeck.floorAt(b, x, st.z);
      m.v.forEach(function (v) { if (Math.abs(v[2] - st.z) < 0.4 && Math.abs(v[0] - x) < 0.5 && v[1] > foot - 1 && v[1] < foot + 1.6) low = Math.min(low, v[1]); });
      if (Math.abs(low - foot) > 0.02) afloat.push(tag + ' ' + st.role + ' ' + (low - foot).toFixed(2));
    });
    /* Every corner inside some room of hers. */
    var bad = m.v.filter(function (v) {
      return !v.every(isFinite) || !b.rooms.some(function (q2) { return v[0] > q2.x0 - 0.02 && v[0] < q2.x1 + 0.02 && v[2] > q2.z0 - 0.02 && v[2] < q2.z1 + 0.02; });
    });
    if (bad.length) spill.push(tag + ' ' + bad.length + ' ' + bad[0].map(function (x) { return x.toFixed(2); }));
  });
});
check('no instrument, no science station; and never on an S hull', !none.length, none.join(', ') || undefined);
check('with one, most hulls from M up have the room', room.length >= 30, room.length + ' of ' + (room.length + page.length) + '; not on ' + page.join(', '));
check('it takes no other room, nor any of one', !lost.length, lost.slice(0, 4).join('; ') || undefined);
check('it can be walked to on every one', !cut.length, cut.join(', ') || undefined);
console.log('--- what they are made of ---');
check('every hull from M up has its consoles', !bare.length, bare.slice(0, 4).join(', ') || undefined);
check('every material is one the shader draws', !unknown.length && Object.keys(known).length >= 13, unknown.slice(0, 3).join(', ') || undefined);
check('every station stands on the floor you do', !afloat.length, afloat.slice(0, 4).join(', ') || undefined);
check('nothing of them is outside the rooms', !spill.length, spill.slice(0, 4).join('; ') || undefined);
check('they are lighter than the room they stand in', !tooBig.length, 'most ' + Math.max.apply(null, Object.keys(kits).map(function (k) { return kits[k]; })) + ' triangles');
check('two scopes side by side are not one scope twice', (function () {
  var m = R.shipInterior(her('leviathan', 'surveyscan')).meshes.kit, s = {};
  m.mat.forEach(function (x) { if (Math.floor(x) === CK.MAT.table) s[x] = 1; });
  return Object.keys(s).length > 2;
})());

console.log('--- the window ---');
function ship(hull, items, crew) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', radii: 1.7, pose: 'seat' }, ship: { hull: hull },
    fit: { standard: true, stock: true, items: items, force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0; G.ship.crew = crew || []; G.sys.missiles = [];
  H.frame();
  G.walk = null; G.station = null; G.viewMode = 'cockpit'; H.key('o'); H.frame();
}
function goTo(role) {
  var it = null, plan = null, w = G.walk, S = w.plan.ship || w.plan;
  (S.decks ? Object.keys(S.decks).map(function (k) { return S.decks[k]; }) : [S]).forEach(function (p) {
    p.items.forEach(function (i) { if (!it && i.kind === 'station' && i.role === role) { it = i; plan = p; } });
  });
  if (!it) return null;
  w.plan = plan;
  if (it.yaw !== undefined) { w.x = it.x; w.z = it.z - Math.cos(it.yaw) * 0.9; w.yaw = it.yaw; }
  else { var s = it.x < 0 ? 1 : -1; w.x = it.x + s * 0.7; w.z = it.z; w.yaw = -s * Math.PI / 2; }
  w.pitch = 0; H.frame();
  return it;
}
function press(k, x) { H.key(k, x); H.keyup(k); }
ship('longhaul', ['surveyscan', 'magnetometer']);
var it = goTo('science');
check('at it, that is what is in front of you', it && G.walk.near === it && it.label === 'Science station', G.walk.near && G.walk.near.label);
press('e'); H.texts.length = 0; H.frame();
check('E sits you down and the survey scanner opens', G.station && G.station.kind === 'science' && said(/^SCIENCE STATION  ·  /) && said(/^FIELD SWEEP  ·  /) && said(/^SURVEY OFF/));
press('j'); H.frame();
check('the scanner\'s own keys work in the seat', G.scanUI ? G.scanUI.layer === 'star' : !!G.station);
press('Enter'); H.frame();
check('Enter runs the field sweep', !!G.fieldSweep, G.message);
check('W is a layer there, not a step', (function () { var x = G.walk.x, z = G.walk.z; H.key('w'); for (var i = 0; i < 10; i++) H.frame(); H.keyup('w'); return G.walk.x === x && G.walk.z === z; })());
press('Escape'); H.frame();
check('Esc stands you up, and no menu opens', !G.station && !G.menu && !!G.walk);
goTo('science'); press('e'); H.frame(); press('e'); H.frame();
check('so does E, with nothing pinned for a pod', !G.station);
check('nothing of it is saved', JSON.stringify(global.Save.serialise ? global.Save.serialise(G) : {}).indexOf('"station":{"kind"') < 0);
/* Sold: the room is wall again. */
Object.keys(G.ship.fit).forEach(function (k) { if (C.isSurveyItem(C.EQUIPMENT[G.ship.fit[k]])) delete G.ship.fit[k]; });
check('take the instruments out and the room goes', !R.shipInterior(G.ship).plan.science);
ship('capital', ['surveyscan']);
check('where there is no room for one, the engineering station has the page', !goTo('science') && !!goTo('engineer'));
press('e'); H.frame(); press('Tab'); H.texts.length = 0; H.frame();
check('on Tab, and Tab says what is next', G.station && G.station.kind === 'science' && !G.lsConsole && said(/Tab systems/), G.station && G.station.pages.join(','));
press('Tab'); H.frame();
check('and round again to the systems', G.station && G.station.kind === 'systems' && !!G.lsConsole);
press('Escape'); H.frame();
ship('longhaul', []);
goTo('engineer'); press('e'); H.frame();
check('with no instrument aboard there is no such page', G.station && G.station.pages.join() === 'systems');
press('Escape');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
