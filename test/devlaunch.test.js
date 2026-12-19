/* devlaunch.test.js - the developer's launcher (2026-12-19).
 *
 *     node test/devlaunch.test.js
 *
 * A scenario is a test written down, so the things pinned here are the
 * things that would make a written-down test lie:
 *  - a scenario survives being a link: encode/decode and the address's
 *    plain parameters (the station workshop's portModel among them);
 *  - the launcher lists what the game would build for the seed, and its
 *    fit preview refuses exactly what the launch refuses, in canFit's words;
 *  - each kind of start puts her where it says: docked in a berth, on the
 *    orbit asked for (height, inclination, polar), off the rock asked for,
 *    held off a body; standing aboard, or on the station deck in the room;
 *  - the same scenario launched twice is the same start - position, fit,
 *    crew names - and naming a crew moves no draw anything else relies on;
 *  - the port model is assigned before the berth and taken back after;
 *  - "keep as scenario" launches back to where it was kept;
 *  - nothing a launch does is saved over the seed's career.
 * Run against the real main.js, booted headless (test/headless-boot.js).
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
var H = require('./headless-boot.js');
var D = require(path.join(ROOT, 'src', 'devlaunch.js'));
var G = H.G, Sim = global.Sim, C = global.Combat, V = global.V;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function rel(ship, body) { var bs = Sim.bodyState(body, G.sys, G.t); return { pos: V.sub(ship.pos, bs.pos), vel: V.sub(ship.vel, bs.vel) }; }
/* Checked before a frame runs: a frame is the clock moving, and the start
 * is what is being pinned. `runs` then flies a few frames of it. */
function launch(s) { return D.apply(G, s, global.GameDev, { fresh: true }); }
function runs(name) {
  try { for (var i = 0; i < 5; i++) H.frame(50); check(name + ': five frames run', true); }
  catch (e) { check(name + ': five frames run', false, e && e.stack ? e.stack.split('\n').slice(0, 3).join(' / ') : String(e)); }
}

H.start('kawartha');

console.log('--- a scenario as text ---');
var s0 = D.defaults();
s0.ship.hull = 'cutter'; s0.fit.items = ['shield', 'phpulse']; s0.state.cargo = { water: 12 }; s0.name = 'round trip ü';
var back = D.decode(D.encode(s0));
check('encode/decode round trip', JSON.stringify(back) === JSON.stringify(D.normalize(s0)));
check('base64url: nothing a query string would mangle', /^[A-Za-z0-9_-]+$/.test(D.encode(s0)));
check('a JSON scenario decodes too', D.decode(JSON.stringify(s0)).ship.hull === 'cutter');
check('rubbish decodes to null, not a half scenario', D.decode('not a scenario') === null);
var n = D.normalize({ where: { kind: 'teleport', radii: -4 }, state: { hullPct: 400 }, crew: { rating: 9 } });
check('normalize puts an unknown kind back, and clamps', n.where.kind === 'docked' && n.where.radii > 1 && n.state.hullPct === 100 && n.crew.rating === 5);
check('an address with no scenario in it is not a launch', D.fromLocation({ search: '?dev=1&start=dev', hash: '#kawartha' }) === null);
var q = D.fromLocation({ search: '?dev=1&start=dev&portModel=spine-m&pose=deck', hash: '#beaverton' });
check('?portModel= alone is a docked launch wearing it, seed from the fragment',
      q && q.where.kind === 'docked' && q.where.portModel === 'spine-m' && q.where.pose === 'deck' && q.seed === 'beaverton');
var q2 = D.fromLocation({ search: '?' + D.query(s0) + '&hull=capital', hash: '#kawartha' });
check('a plain parameter overrides one field of a scn=', q2.ship.hull === 'capital' && q2.fit.items.length === 2);

console.log('--- what the form lists ---');
var sys = D.systemOf('kawartha', null), pl = D.places(sys);
check('the home system, built as the game builds it', sys.name === G.galaxy.home.name || sys.starId === G.galaxy.home.id, sys.name);
check('worlds, ports and belt fields listed', pl.worlds.length > 5 && pl.ports.length > 5 && pl.fields.length >= 1,
      pl.worlds.length + ' worlds, ' + pl.ports.length + ' ports, ' + pl.fields.length + ' fields');
check('stars by name, home first', D.stars('kawartha', '', 5)[0].id === G.galaxy.home.id);
check('the default port is an orbital one with a market', !D.defaultPort(sys).surface && !!D.defaultPort(sys).market, D.defaultPort(sys).name);
var fpBad = D.fitPreview({ ship: { hull: 'fighter' }, fit: { items: ['shield', 'phbeam', 'phint'] } });
check('the preview refuses what the yard refuses, with its reason', fpBad.refused.length > 0 && /:/.test(fpBad.refused[0]), fpBad.refused.join(' | '));
var fpForce = D.fitPreview({ ship: { hull: 'fighter' }, fit: { items: ['shield', 'phbeam', 'phint'], force: true } });
check('fit anyway puts it in a free slot and says so', fpForce.forced.length > 0 && fpForce.refused.length < fpBad.refused.length, fpForce.forced.join(' | '));

console.log('--- docked, in the seat ---');
var dk = D.defaults();
dk.ship.hull = 'trader'; dk.fit.items = ['phint', 'phpulse', 'shield', 'portanalyser']; dk.fit.stock = false;
dk.where.port = 'b26'; dk.state.credits = 4321; dk.state.cargo = { water: 5 }; dk.crew.mode = 'none';
var r = launch(dk);
check('launched', r.ok, r.notes.join('; '));
check('docked at the port asked for', G.ship.docked === 'b26');
check('in the hull asked for, fitted', G.ship.hullId === 'trader' && C.hasPortAnalyser(G.ship), C.fittedList(G.ship).map(function (f) { return f.item.id; }).join(','));
check('nothing refused that the preview passed', r.refused.length === D.fitPreview(dk).refused.length);
check('credits and cargo as written', G.ship.credits === 4321 && G.ship.cargo.water === 5);
check('a launch is unsaved (G.showcase) and has no lessons', G.showcase === true && !G.tutorial);
runs('docked');
var mem = {}, realLS = global.localStorage;
global.localStorage = { setItem: function (k, v) { mem[k] = v; }, getItem: function (k) { return mem[k] || null; }, removeItem: function (k) { delete mem[k]; } };
check('Save.store refuses it', global.Save.store(G) === false && Object.keys(mem).length === 0);
global.localStorage = realLS;

console.log('--- in orbit ---');
var ob = D.defaults();
ob.where.kind = 'orbit'; ob.where.body = 'b2'; ob.where.radii = 2; ob.where.inclDeg = 30; ob.ship.hull = 'cutter';
r = launch(ob);
var b2 = G.sys.byId.b2, rr = rel(G.ship, b2), rad = V.len(rr.pos);
check('at the height asked: 2 radii', Math.abs(rad / b2.radius - 2) < 0.01, (rad / b2.radius).toFixed(4));
check('circular: v = sqrt(mu/r)', Math.abs(V.len(rr.vel) - Math.sqrt(b2.mu / rad)) / V.len(rr.vel) < 0.01);
var hv = V.cross(rr.pos, rr.vel), inc = Math.acos(hv.z / V.len(hv)) * 180 / Math.PI;
check('inclined 30 degrees', Math.abs(inc - 30) < 0.5, inc.toFixed(2));
check('the world locked as the target', G.navTarget && G.navTarget.id === 'b2');
ob.where.polar = true; ob.where.altKm = 800;
r = launch(ob);
rr = rel(G.ship, G.sys.byId.b2);
var pole = Sim.spinPole(G.sys.byId.b2), hp = V.norm(V.cross(rr.pos, rr.vel));
check('polar against her own spin axis', Math.abs(V.dot(hp, pole)) < 0.01, V.dot(hp, pole).toFixed(4));
check('an altitude in km beats radii', Math.abs(V.len(rr.pos) - G.sys.byId.b2.radius - 800) < 1);
runs('polar orbit');

console.log('--- off a rock, near a body ---');
var rk = D.defaults();
rk.where.kind = 'rock'; rk.where.field = pl.fields[0].id; rk.where.rock = 3; rk.where.standKm = 0.5; rk.ship.hull = 'sump';
r = launch(rk);
var at = D.rockStand(G.sys, G.t, (function () { var f = null; G.sys.belts.forEach(function (b) { b.fields.forEach(function (x) { if (x.id === rk.where.field) f = x; }); }); return f; })(), 3, 0.5);
check('stood off the rock asked for', at && V.dist(G.ship.pos, at.rock.pos) - at.rock.size > 0.45 && V.dist(G.ship.pos, at.rock.pos) - at.rock.size < 0.55,
      at ? (V.dist(G.ship.pos, at.rock.pos) - at.rock.size).toFixed(3) + ' km off its face' : 'no rock');
check('matched to it', at && V.len(V.sub(G.ship.vel, at.rock.vel)) < 1e-9);
runs('off a rock');
var nr = D.defaults(); nr.where.kind = 'near'; nr.where.body = 'b26'; nr.where.distKm = 25;
r = launch(nr);
var nrel = rel(G.ship, G.sys.byId.b26);
check('held 25 km off the station, matched', Math.abs(V.len(nrel.pos) - 25 - (G.sys.byId.b26.radius || 0)) < 0.01 && V.len(nrel.vel) < 1e-9);
check('nose on it', V.dot(V.norm(G.ship.fwd), V.norm(V.scale(nrel.pos, -1))) > 0.999);
runs('near');

console.log('--- standing ---');
var on = D.defaults(); on.where.port = 'b26'; on.where.pose = 'deck'; on.where.room = 'concourse';
r = launch(on);
var room = G.walk && global.Walk.roomAt(G.walk.plan, G.walk.x, G.walk.z);
check('on the station deck, in the concourse', G.walk && !G.walk.ship && room && room.kind === 'concourse', room ? room.id : (r.notes.join('; ') || 'no walk'));
runs('on the deck');
var ab = D.defaults(); ab.where.port = 'b26'; ab.where.pose = 'aboard'; ab.ship.hull = 'capital'; ab.crew.mode = 'needed';
r = launch(ab);
check('standing aboard her', !!G.walk && (!!G.walk.ship || !!(G.walk.plan && G.walk.plan.ship)), r.notes.join('; '));
var need = global.Crew.crewNeeded(G.ship, true);
check('"what she needs" is crewNeeded, by role', G.ship.crew.length === need.total && G.ship.crew.filter(function (p) { return p.role === 'gunner'; }).length === need.gunner,
      G.ship.crew.length + ' aboard');
runs('aboard a Capital');

console.log('--- the same scenario is the same start ---');
var cs = D.defaults(); cs.where.kind = 'orbit'; cs.where.body = 'b6'; cs.ship.hull = 'capital'; cs.crew.mode = 'needed'; cs.state.clockDays = 12.5;
launch(cs);
var a1 = { pos: V.clone(G.ship.pos), names: G.ship.crew.map(function (p) { return p.name; }).join(','), fit: JSON.stringify(G.ship.fit), sysName: G.sys.name };
var traffic1 = JSON.stringify((G.sys.traffic || []).slice(0, 3).map(function (t) { return t.id; }));
launch(cs);
check('same position', V.dist(a1.pos, G.ship.pos) === 0);
check('same fit', a1.fit === JSON.stringify(G.ship.fit));
check('same crew names', a1.names === G.ship.crew.map(function (p) { return p.name; }).join(','), a1.names.slice(0, 60));
check('the clock is the scenario\'s', Math.abs(G.t - 12.5 * 86400) < 1e-6);
check('the world it names is unmoved by naming a crew', traffic1 === JSON.stringify((G.sys.traffic || []).slice(0, 3).map(function (t) { return t.id; })));

console.log('--- the port model ---');
var R = global.Render, pm = D.defaults();
var lib = global.PortLib ? Object.keys(global.PortLib).filter(function (k) { return global.PortLib[k].kind === 'orbital'; }) : [];
if (R && R.assignPort && R.PORT_ASSIGN) {
  var model = lib[0] || 'spine-m';
  pm.where.port = 'b26'; pm.where.portModel = model;
  launch(pm);
  var role = R.portRole(G.sys.byId.b26);
  check('assigned to the port\'s role before the berth', R.PORT_ASSIGN[role] && R.PORT_ASSIGN[role][0] === model, role + ' -> ' + model);
  launch(D.defaults());
  check('taken back by the next launch', !R.PORT_ASSIGN[role]);
} else check('Render.assignPort is there', false);

console.log('--- keep as scenario ---');
launch(ob);
for (var i = 0; i < 20; i++) H.frame(50);
var kept = D.capture(G), keptPos = V.clone(G.ship.pos), keptT = G.t;
check('kept as the exact state', kept.where.kind === 'state' && kept.where.rel && kept.state.clockDays === keptT / 86400);
launch(kept);
check('launches back to the same place', V.dist(G.ship.pos, keptPos) < 1e-6, V.dist(G.ship.pos, keptPos).toExponential(2) + ' km');
check('in the same hull and fit', G.ship.hullId === 'cutter');
launch(on);
var keptDeck = D.capture(G);
check('on the deck, kept as docked + deck + room', keptDeck.where.kind === 'docked' && keptDeck.where.pose === 'deck' && keptDeck.where.room === 'concourse',
      keptDeck.where.pose + '/' + keptDeck.where.room);

console.log('--- ready-made ---');
var ready = D.builtIns();
check('the showcase and the mining start are there', ready.some(function (s) { return /Showcase/.test(s.name); }) && ready.some(function (s) { return /Mining/.test(s.name); }));
var show = ready.filter(function (s) { return /Showcase/.test(s.name); })[0];
r = launch(show);
check('the showcase scenario launches with nothing refused', r.ok && r.refused.length === 0 && G.ship.hullId === 'cutter', r.refused.join(' | '));
var allOk = ready.every(function (s) { var x = launch(s); return x.ok; });
check('every ready-made scenario launches', allOk);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
