/* crewstation.test.js - sitting down at a crew station (2026-12-24).
 *
 *     node test/crewstation.test.js
 *
 * Astra: "The players should be able to sit at one of those consoles and
 * operate a turret remotely from that station." Pinned here, through the
 * real main.js booted headless (test/headless-boot.js):
 *  - E at a gunnery station sits you down; E again, or Esc, stands you up
 *    where you were, and Esc does not also open the menu;
 *  - the mount fires where YOU point it, and only when you say: it holds
 *    fire on a hostile it is not pointed at, and hits a ship it would never
 *    have picked for itself;
 *  - the automatic mount stands down while you have it and is back when you
 *    get up, and a turret with nobody hired to it fires for you;
 *  - a seeker in the sights can be shot, on the clamps nothing can, and
 *    each no is said in words;
 *  - the engineer's console opens the systems board, works the mount as
 *    well on a one-console bridge, and cannot patch from the bridge with no
 *    engineer aboard;
 *  - the hand in the seat gets up for you and sits back down;
 *  - nobody else's console opens, nothing of it is saved, and it shuts when
 *    the walk ends any other way;
 *  - on every hull both sights are outside her plating. */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, C = global.Combat, CS = global.CrewStation, DL = require('../src/devlaunch.js') && global.DevLaunch;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function said(re) { return H.texts.some(function (t) { return re.test(t); }) || re.test(String(G.message || '')); }

/* Her, in orbit or on the clamps, through the developer's launcher: the
 * game's own fitting, so a turret is one the yard would have fitted. */
function ship(hull, turret, crew, docked) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: docked ? 'docked' : 'orbit', radii: 1.7, pose: 'seat' },
    ship: { hull: hull }, fit: { standard: true, stock: true, items: turret ? ['turret'] : [], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0;
  G.ship.crew = crew || []; G.sys.missiles = []; G.beams = [];
  H.frame();
}
function gunner(n) { return { id: 'g' + n, name: 'Hand ' + n, role: 'gunner', rating: 3, wage: 1 }; }
function engineer() { return { id: 'e1', name: 'Wrench', role: 'engineer', rating: 2, wage: 1 }; }
function stand() { G.walk = null; G.station = null; G.panel = 0; G.viewMode = 'cockpit'; H.key(';'); H.frame(); return !!G.walk; }
function goTo(kind, role) {
  var it = G.walk.plan.items.filter(function (i) { return i.kind === kind && (!role || i.role === role); })[0];
  if (!it) return null;
  var side = it.x < 0 ? 1 : -1, seat = it.yaw !== undefined;
  G.walk.x = seat ? it.x : it.x + side * 0.7; G.walk.z = seat ? it.z - Math.cos(it.yaw) * 0.9 : it.z;
  G.walk.yaw = seat ? it.yaw : -side * Math.PI / 2; G.walk.pitch = 0;
  H.frame();
  return it;
}
function press(k) { H.key(k); H.keyup(k); }
/* A patrol, woken at an offset from her in her own axes (km). */
function foe(r, u, f, hostile) {
  var s = G.ship, p = G.sys.patrols.filter(function (q) { return !q.dead && !q.live && q.kind === 'police'; })[0];
  var pos = global.Render.localToWorld(s, r, u, f);
  global.Sim.wakeNpc(p, { pos: pos, vel: V.clone(s.vel), fwd: V.scale(s.fwd, -1), up: V.clone(s.up), right: V.scale(s.right, -1) }, G.sys);
  p.hostileToPlayer = !!hostile; p.mode = 'shadow'; p.nextFire = 1e18; G.sys._ships = null;
  return p;
}
/* Held where they were put: this is a test of the gun, not of the pilot. */
function hold(list) {
  list.forEach(function (q) { var pos = global.Render.localToWorld(G.ship, q.at[0], q.at[1], q.at[2]); q.p.live.pos = pos; q.p.live.vel = V.clone(G.ship.vel); });
  G.sys._ships = null;
}
function lay(r, u, f) {
  var m = G.station.m; m.wantYaw = m.yaw = Math.atan2(r, f); m.wantPitch = m.pitch = Math.atan2(u, Math.hypot(r, f));
}

H.start('kawartha');
console.log('--- sitting down, and getting up ---');
ship('longhaul', true, []);
check('you can stand up under way', stand());
var it = goTo('station', 'gunner');
check('at the gunnery station, that is what is in front of you', G.walk.near === it, G.walk.near && G.walk.near.label);
var bx = G.walk.x, bz = G.walk.z;
press('e'); H.frame();
check('E sits you down and the console opens on the sight', G.station && G.station.kind === 'gunnery' && said(/^GUNNERY  ·  TURRET$/) && said(/NOTHING IN THE SIGHTS/));
var sx = G.walk.x, sz = G.walk.z;
H.key('w'); for (var i = 0; i < 20; i++) H.frame(); H.keyup('w');
check('W does not walk you out of the chair', G.walk.x === sx && G.walk.z === sz);
H.listeners.keydown.forEach(function (f) { f({ key: 'e', repeat: true, preventDefault: function () {}, stopPropagation: function () {} }); });
check('a held E is one press', !!G.station);
press('Escape'); H.frame();
check('Esc stands you up where you were, and no menu opens', !G.station && !G.menu && Math.hypot(G.walk.x - bx, G.walk.z - bz) < 0.02);

console.log('--- your hand on the mount ---');
var neutral = foe(0.4, 0.6, 3, false), after = foe(-3, 0.5, 1, true);
var held = [{ p: neutral, at: [0.4, 0.6, 3] }, { p: after, at: [-3, 0.5, 1] }];
G.turretCoolUntil = 0; hold(held);
for (i = 0; i < 60; i++) { H.frame(50); hold(held); }
check('nobody hired, nobody seated: the mount is cold', !(after.lastHitAt > 0) && global.Crew.turretCrewing(G.ship).mode === 'unmanned');
goTo('station', 'gunner'); press('e');
lay(0, 0.3, 1); H.frame(); hold(held);
check('with you on it the crew page says whose it is', global.Crew.turretCrewing(G.ship).mode === 'hand');
for (i = 0; i < 60; i++) { H.frame(50); hold(held); }
check('it holds fire until you say', !(after.lastHitAt > 0) && !(neutral.lastHitAt > 0));
lay(-3, 0.5, 1); H.key(' ');
var warm = 0;
for (i = 0; i < 30; i++) { H.frame(50); hold(held); lay(-3, 0.5, 1); warm = Math.max(warm, G.ship.heat); }
H.keyup(' ');
check('pointed at the one who is after you, it hits', after.lastHitAt > 0 && !(neutral.lastHitAt > 0), 'hull ' + Math.round(after.hullHp));
check('and it costs heat', warm > 0, warm.toFixed(2));
var t0 = G.t, cool = G.turretCoolUntil;
check('at the mount\'s own rate of fire', cool - t0 <= C.TURRETS.turret.cooldown + 1e-9);
G.turretCoolUntil = 0; lay(0.4, 0.6, 3); H.key(' '); H.keyup(' ');
H.frame(16); hold(held);
check('a tap is a shot, and a ship that did you no harm can be hit: your aim, your doing', neutral.lastHitAt > 0 && said(/HIT  -  /));
after.lastHitAt = 0; G.turretCoolUntil = 0; lay(0, 0.3, 1);
press('e'); H.frame();
check('stood up, it is nobody\'s again', !G.turretHand && !G.ship.turretByHand && global.Crew.turretCrewing(G.ship).mode === 'unmanned');

console.log('--- a gunner\'s seat ---');
G.ship.crew = [gunner(1)]; G.turretCoolUntil = 0; var shot0 = G.turretCoolUntil;
for (i = 0; i < 80; i++) { H.frame(50); hold(held); }
check('a hired gunner works the mount without you', G.turretCoolUntil > shot0 && !G.turretHand);
goTo('station', 'gunner'); press('e'); lay(0, 0.8, 1); shot0 = G.turretCoolUntil;
for (i = 0; i < 40; i++) { H.frame(50); hold(held); }
check('and leaves it alone while you have it', !!G.station && G.turretCoolUntil === shot0);
press('e');
for (i = 0; i < 80; i++) { H.frame(50); hold(held); }
check('and is back on it when you get up', G.turretCoolUntil > shot0);

console.log('--- a seeker ---');
goTo('station', 'gunner'); press('e');
after.hostileToPlayer = false;
var real = Math.random; Math.random = function () { return 0.5; };
var sk = { atPlayer: true, pos: global.Render.localToWorld(G.ship, 0, 1.2, 2.4), vel: V.clone(G.ship.vel), born: G.t, dies: G.t + 60, fuse: 0.01, accel: 0, dmg: 1, target: null, track: 0 };
G.sys.missiles = [sk]; lay(0, 1.2, 2.4); G.turretCoolUntil = 0; H.frame(16);
check('one coming for you is named on the glass', said(/SEEKER/));
H.key(' '); H.frame(16); H.keyup(' ');
check('and can be shot down', sk.dead === true, G.turretHand && G.turretHand.last && G.turretHand.last.what);
Math.random = real;
G.silentOn = true; G.turretCoolUntil = 0; H.key(' '); H.frame(16); H.keyup(' ');
check('running silent it holds its fire and says so', /silent/i.test(String(G.message)) && G.turretCoolUntil === 0);
G.silentOn = false;

console.log('--- it shuts when it should ---');
var rec = JSON.stringify(global.Save.pack ? global.Save.pack(G) : global.Save.snapshot ? global.Save.snapshot(G) : {});
check('a save holds no trace of it', !/turretByHand|turretHand|"station":\{"kind"/.test(rec), rec.length + ' chars');
G.walk = null; H.frame();
check('the walk ends and so does it', !G.station && !G.turretHand && !G.ship.turretByHand);

console.log('--- on the clamps ---');
ship('longhaul', true, [gunner(1), gunner(2)], true);
stand(); goTo('station', 'gunner');
for (i = 0; i < 40; i++) H.frame(50);
goTo('station', 'gunner');
var who = G.walk.near && G.walk.near.talkTo;
check('with a hand in the seat, E still takes it, and T talks', G.walk.near && (G.walk.near.kind === 'station') && (!who || /T  —  Talk to Hand/.test(G.walk.near.label)), G.walk.near && G.walk.near.label);
press('e'); H.frame();
check('the board opens, and says why the sight is dark', G.station && said(/^MOUNT LOCKED$/) && said(/on the clamps/) && said(/^FORWARD GUNS$/));
G.turretCoolUntil = 0; H.key(' '); H.frame(); H.keyup(' ');
check('and nothing fires', G.turretCoolUntil === 0 && !(G.beams || []).length);
if (who) {
  check('they get up', !!who.holdAt && !!G.station.who);
  press('e'); check('and have it back when you do', !who.holdAt);
} else press('e');
G.aboard = { ship: G.ship, how: 'berth', route: null };
G.walk.near = G.walk.plan.items.filter(function (i) { return i.kind === 'station'; })[0];
press('e');
check('somebody else\'s console is hers', !G.station && /not yours/.test(String(G.message)), G.message);
G.aboard = null;

console.log('--- no turret, and one console for everything ---');
ship('longhaul', false, []); stand(); goTo('station', 'gunner'); press('e'); H.frame();
check('no turret: the console still opens, and says so', G.station && said(/^NO TURRET FITTED$/));
press('e');
ship('trader', true, []); stand();
check('the Tallyman\'s bridge has one station, the engineer\'s', !goTo('station', 'gunner') && !!goTo('station', 'engineer'));
press('e'); H.frame();
check('it opens the systems board', G.station && G.station.kind === 'systems' && said(/ENGINEERING/) && said(/REACTOR POWER/));
G.ship.sys = G.ship.sys || {}; global.ShipSystems.init(G.ship); G.ship.sys.drive = 0.4; G.ship.repairJob = null;
H.key('Enter');
check('with no engineer aboard it cannot patch from here, and says where', !G.ship.repairJob && /No engineer aboard/.test(String(G.message)), G.message);
press('Tab'); H.frame();
check('Tab is the turret\'s sight', G.station.kind === 'gunnery' && !G.lsConsole && !!G.turretHand && said(/^GUNNERY  ·  TURRET$/));
press('Tab'); H.frame();
check('and Tab is back', G.station.kind === 'systems' && !!G.lsConsole && !G.turretHand);
press('Escape'); H.frame();
check('Esc leaves both', !G.station && !G.lsConsole && !G.menu);
G.ship.crew = [engineer()]; stand(); goTo('station', 'engineer'); press('e');
G.lsConsole.sel = global.ShipSystems.SYSTEMS.map(function (q) { return q.id; }).indexOf('drive'); H.key('Enter');
check('an engineer can be sent from it', G.ship.repairJob === 'drive', G.message);
press('Escape');
goTo('engine'); if (G.walk.near && G.walk.near.kind === 'engine') { press('e'); H.frame(); }
check('the drive console has the same board', !!G.lsConsole && said(/^DRIVE/));
press('Escape');

console.log('--- the mount itself ---');
var m = CS.begin(G.ship, null);
CS.look(m, 1.2, 0); CS.step(m, 0.1, 2.4);
check('it comes round no faster than a gunner turns it', Math.abs(m.yaw - 0.24) < 1e-9, m.yaw.toFixed(3) + ' rad in 0.1 s');
CS.look(m, 0, 9); for (i = 0; i < 40; i++) CS.step(m, 0.1, 2.4);
check('and stops short of straight up', Math.abs(m.pitch - CS.PITCH_MAX) < 1e-9);
CS.look(m, 0, -9); for (i = 0; i < 40; i++) CS.step(m, 0.1, 2.4);
check('looking down is the belly\'s sight', m.belly && m.pitch < -1);
var bad = [], deepest = 0;
Object.keys(C.HULLS).forEach(function (id) {
  var s = { hullId: id }, mt = CS.mountOf(s), L = global.Render.hullLength(s);
  var mesh = global.Render.hullPreviewMesh(id, s), top = -1, bot = 1;
  /* Ray up the mount's own line: nothing of hers above the spine sight or
   * under the belly one. */
  mesh.f.forEach(function (f) {
    for (var k = 1; k < f.length - 1; k++) {
      var a = mesh.v[f[0]], b = mesh.v[f[k]], c = mesh.v[f[k + 1]], z = mt.spine.f / L;
      var d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
      if (Math.abs(d) < 1e-12) continue;
      var u = ((b[2] - c[2]) * -c[0] + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * -c[0] + (a[0] - c[0]) * (z - c[2])) / d;
      if (u < 0 || w < 0 || u + w > 1) continue;
      var y = u * a[1] + w * b[1] + (1 - u - w) * c[1];
      top = Math.max(top, y); bot = Math.min(bot, y);
    }
  });
  if (!(mt.spine.u > top * L) || !(mt.belly.u < bot * L) || top < bot) bad.push(id);
  deepest = Math.max(deepest, (mt.spine.u - mt.belly.u) * 1000);
});
check('on every hull both sights are outside her plating', bad.length === 0, bad.length ? bad.join(', ') : Object.keys(C.HULLS).length + ' hulls, up to ' + Math.round(deepest) + ' m apart');

console.log('');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
