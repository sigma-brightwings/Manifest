/* wingplay.test.js - a fleet ship flying on your wing, in the whole game
 * (2026-12-23).
 *
 * Astra: "they should fly beside you, and either above, behind or
 * alongside, flying in formation that the ship attempts to keep,
 * regardless of pilot maneuvering".
 *
 * wing.test.js pins the rules a ship at a time. This boots the real game
 * (headless-boot.js) and flies: you undock, she lifts, she finds her slot
 * and holds it through a turn and a burn, she is carried in cruise, your
 * own weapons do not touch her, and she goes back to being a record when
 * you dock, land or jump.
 *
 *     node test/wingplay.test.js
 */
'use strict';
var T = require('./wing-helpers.js');
var H = T.H, G = T.G;
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
/* `watch` is a follower's record: every frame it is set, "was she ever
 * falling behind?" is asked of her (section 2). */
var watch = null, everBehind = false;
function frames(n, dt) {
  for (var i = 0; i < n; i++) {
    H.frame(dt || 16); T.seen();
    if (watch && global.Wing.fallingBehind) {
      var ws = global.Wing.specOf(G.sys, watch);
      if (ws && global.Wing.fallingBehind(G, ws)) everBehind = true;
    }
  }
}
/* Long waits run at 20 frames a second: a third of the frames of 60, so
 * the file runs in two minutes and not six, and it is the coarser step,
 * which is the harder one for a ship holding a place. */
function seconds(sec) { frames(Math.round(sec * 20), 50); }

H.start(); G.tutorial = null;
frames(5);
var Sim = global.Sim, V = global.V, Wing = global.Wing, Fleet = global.Fleet, Combat = global.Combat, Save = global.Save;
var s = G.ship, port = G.sys.byId[s.docked], world = port.parentBody;
var HOOKS = { say: function () {}, sound: function () {} };

/* Flying, with nothing of a port or a pad still holding you. */
function flying() {
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
  if (G.cruise) H.key('z');
}
/* `km` clear of the port's hull, on the side away from its world, moving
 * with it: where you are a little after you have undocked. */
function offPort(p, km) {
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var ps = Sim.bodyState(p, G.sys, G.t), hs = Sim.bodyState(p.parentBody, G.sys, G.t);
  var out = V.norm(V.sub(ps.pos, hs.pos));
  s.pos = V.addScaled(ps.pos, out, p.radius + km); s.vel = V.clone(ps.vel);
  flying();
}
/* You and everyone on your wing, moved together to open space 5 AU from
 * the star: nothing else in the sky, and only the star's pull. */
function deepSpace() {
  var star = (G.sys.stars || [G.sys.root])[0];
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  var dp = V.sub(o.pos, s.pos), dv = V.sub(o.vel, s.vel);
  (G.sys.patrols || []).forEach(function (sp) {
    if (sp.follower && sp.live) { sp.live.pos = V.add(sp.live.pos, dp); sp.live.vel = V.add(sp.live.vel, dv); }
  });
  s.pos = o.pos; s.vel = o.vel;
  flying();
  frames(2);
}
function spec(rec) { return Wing.specOf(G.sys, rec); }
function off(rec) { var sp = spec(rec); return sp ? Wing.outOfPlaceKm(G, sp) : NaN; }
function burn(sec) { H.key('w'); seconds(sec); H.keyup('w'); }

console.log('\n1. she lifts when you do');
var rec = T.park('talon', 'Kestrel');
var fr = Wing.follow(G, rec, G.sys, G.t);
check('told to follow while berthed with you', fr.ok === true, fr.why);
frames(3);
check('on her clamp she is not in the sky', !spec(rec) && !rec.follow.live);
/* The review's finding (2026-12-23): three weeks on the clamp, not yet
 * settled, were forgiven the moment she lifted. The port is paid as she
 * leaves it. */
rec.berthTo = G.t - 3 * Fleet.BERTH_WEEK - 60;
var owedAtLift = Fleet.berthDue(rec, G.t).cr, crAtLift = (s.credits = 50000);
T.forget();
offPort(port, 5);
frames(3);
var sp = spec(rec);
check('she lifts when you do', !!sp && !!sp.live && rec.follow.live === true);
check('the berth she leaves is paid as she lifts', owedAtLift > 0 && s.credits === crAtLift - owedAtLift && !(rec.arrears > 0),
      'owed ' + owedAtLift + ', paid ' + (crAtLift - s.credits) + ', arrears ' + rec.arrears);
check('and you are told', T.said(new RegExp('^Berth ' + owedAtLift + ' cr .*Kestrel')));
if (!sp) { console.log('\n' + pass + ' passed, ' + (fail) + ' failed'); process.exit(1); }
check('and is one of the ships in the sky', Sim.shipsAll(G.sys, G.t).some(function (x) { return x.spec === sp; }));
check('she comes out at the port, not on top of you',
      V.dist(sp.live.pos, Sim.bodyState(port, G.sys, G.t).pos) < port.radius + 1.5 && V.dist(sp.live.pos, s.pos) > 2,
      V.dist(sp.live.pos, s.pos).toFixed(2) + ' km from you');
check('she is yours, and says what she is', sp.follower === true && sp.owned === true && sp.kind === 'fleet' &&
      sp.fleetId === rec.id && sp.live.name === 'Kestrel' && sp.live.className === Combat.HULLS.talon.name);
check('her thrust is her hull and her load',
      Math.abs(sp.accel - Combat.HULLS.talon.thrustKN / Fleet.massOf(rec) / 1000) < 1e-12, (sp.accel * 1000).toFixed(1) + ' m/s2');
check('she is drawn at her hull\'s own length', sp.size === Wing.hullLenKm('talon') && sp.live.size === sp.size, (sp.size * 1000).toFixed(0) + ' m');
check('her hull is the record\'s', sp.hullHp === rec.hullHp && sp.hullMax === Combat.HULLS.talon.hullMax);
check('she is off her berth now', Fleet.offBerth(rec) && !Fleet.berthedWithYou(G, rec) && Fleet.at(G, port.id).indexOf(rec) < 0);
check('the tab says she is on your wing', Fleet.overview(G, G.sys, G.t).ships[0].where.indexOf('on your wing') === 0);
seconds(90);
check('beside the port, a minute and a half on, she is in her slot', off(rec) < 0.1, off(rec).toFixed(3) + ' km');

console.log('\n2. holding formation');
deepSpace();
sp = spec(rec);
check('still on your wing in open space', !!sp && V.dist(sp.live.pos, s.pos) < 10, sp && V.dist(sp.live.pos, s.pos).toFixed(2));
/* Thrown 30 km out of place, she comes back. */
sp.live.pos = V.addScaled(sp.live.pos, s.right, 30);
seconds(120);
check('thrown 30 km off, two minutes later she is within 100 m of her slot', off(rec) < 0.1, off(rec).toFixed(3) + ' km');
check('astern at 2 km: she is 2 km behind you', Math.abs(V.dot(V.sub(sp.live.pos, s.pos), s.fwd) + 2) < 0.1);
check('lying the way you lie', V.dot(sp.live.fwd, s.fwd) > 0.99 && V.dot(sp.live.up, s.up) > 0.99, V.dot(sp.live.fwd, s.fwd).toFixed(3));
check('her velocity is yours', V.dist(sp.live.vel, s.vel) < 0.005, (V.dist(sp.live.vel, s.vel) * 1000).toFixed(2) + ' m/s');
check('thrown 30 km off she was falling behind, and in her slot she is not', typeof Wing.fallingBehind === 'function' && !Wing.fallingBehind(G, sp));
/* From here to the end of the burn: steady flight, a quarter turn and 30 s
 * of your full burn. A matched hull is never "falling behind" in any of it. */
watch = rec; everBehind = false;
/* You turn 90 degrees to starboard: her slot swings round with your stern. */
var f0 = V.clone(s.fwd), r0 = V.clone(s.right);
s.fwd = r0; s.right = V.scale(f0, -1);
check('the turn moved her slot under her', off(rec) > 2);
seconds(60);
check('her slot turns with your ship and she follows it', off(rec) < 0.1, off(rec).toFixed(3) + ' km');
/* A matched hull keeps station through your full burn. */
var worst = 0;
H.key('w'); for (var b = 0; b < 30; b++) { seconds(1); worst = Math.max(worst, off(rec)); } H.keyup('w');
check('a Talon behind a Talon holds within 500 m through 30 s of your full burn', worst < 0.5, worst.toFixed(3) + ' km');
seconds(30);
check('and is back inside 100 m after it', off(rec) < 0.1, off(rec).toFixed(3) + ' km');
check('a matched hull through steady flight, your turn and your burn is never falling behind', !everBehind);
watch = null;
check('she is no encounter: nothing is "active", and she holds no time warp',
      G.encounter.active.indexOf(sp) < 0 && G.encounter.active.length === 0 && G.encounter.warpCap === Infinity,
      G.encounter.active.length + ' active, cap ' + G.encounter.warpCap);
check('her hull goes back to the record each frame', (sp.hullHp = 77, frames(1), rec.hullHp === 77));
check('and her shield', typeof rec.shieldHp === 'number' && rec.shieldHp === spec(rec).shieldHp, String(rec.shieldHp));
sp.hullHp = rec.hullHp = Combat.HULLS.talon.hullMax;

/* F4: she is on the list as a ship in the sky, and she is yours. Her
 * channel is her own bridge, not the menu a stranger gets (directions,
 * gossip, and the piracy rows: demand her cargo, board her). */
console.log('\n   hailing her');
H.key('F4'); frames(2);
var cc = global.Screens.commsContacts();
var mine = cc.filter(function (c) { return c.obj && c.obj.spec === sp; })[0];
check('she is on the comms list, marked as yours', !!mine && /your wing/i.test(mine.who), mine && mine.who);
G.commsSel = cc.indexOf(mine); frames(2);
var txt = (H.texts || []).join(' | ');
check('her channel offers her bridge', /Raise the bridge/.test(txt));
check('and none of what you would ask or do to a stranger', !/Heave to|Ask for directions|Ask around|Demand|Trade with/i.test(txt),
      (txt.match(/Heave to|Ask for directions|Ask around|Demand[^|]*|Trade with[^|]*/i) || [''])[0]);
flying(); frames(1);

console.log('\n   a heavier ship');
var heavy = T.park('meridian', 'Meridian');
heavy.orbit = null;
/* Told to follow from alongside in open space: placed as a save would. */
heavy.follow = { t0: G.t + 1, live: true };
frames(1);
check('put on your wing, she is in her slot that frame, not a frame of travel ahead of it',
      !!spec(heavy) && off(heavy) < 0.005, spec(heavy) && (off(heavy) * 1000).toFixed(1) + ' m');
frames(2);
var hs = spec(heavy);
check('a second ship takes the second place: 4 km astern', !!hs && Math.abs(V.dot(V.sub(hs.live.pos, s.pos), s.fwd) + 4) < 0.2,
      hs && V.dot(V.sub(hs.live.pos, s.pos), s.fwd).toFixed(2));
check('she is slower than you, by her own hull and weight', hs.accel < s.maxAccel * 0.8,
      (hs.accel * 1000).toFixed(1) + ' against your ' + (s.maxAccel * 1000).toFixed(1) + ' m/s2');
burn(30);
check('a heavier ship is left behind under your full burn', off(heavy) > 1, off(heavy).toFixed(2) + ' km');
check('while the matched one is still with you', off(rec) < 0.5, off(rec).toFixed(3));
/* FALLING BEHIND (measured, tools/measure-wing.js): out of place by more
 * than twice her slot's distance for more than Wing.BEHIND_S. She is in
 * the second place, 4 km astern, so her limit is 8 km: 30 s of burn puts
 * her about 3 km out and is not it; 20 s more is. */
check('about 3 km out of an 8 km limit, she is not yet falling behind', !Wing.fallingBehind(G, hs), off(heavy).toFixed(2) + ' km');
burn(20);
seconds(Wing.BEHIND_S + 2);
check('left further than any turn of yours could put her, she is falling behind', off(heavy) > 8 && Wing.fallingBehind(G, hs),
      off(heavy).toFixed(2) + ' km out');
var hrow = Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === heavy.id; })[0];
check('and the tab says so', /falling behind/.test(hrow.doing), hrow.doing);
check('the matched one is not', !Wing.fallingBehind(G, sp) &&
      !/falling behind/.test(Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === rec.id; })[0].doing));
seconds(300);
check('and works back into place once you stop', off(heavy) < 0.1, off(heavy).toFixed(3) + ' km');
check('in her slot again, she is no longer falling behind', !Wing.fallingBehind(G, hs));

/* TIME WARP. Above Sim.FORMATION_SNAP_DT of simulated time a frame she
 * cannot be flown (measured: 25 s steps put a Talon 6.8 km out of a 2 km
 * slot) and is held in her place; at 1x she is flown again. */
console.log('\n   time warp');
check('the hold is a measured step, in seconds', Sim.FORMATION_SNAP_DT > 0 && Sim.FORMATION_SNAP_DT < 25, Sim.FORMATION_SNAP_DT);
G.warpIndex = 9;
var warpWorst = 0, warpDt = 0;
for (var wf = 0; wf < 600; wf++) { H.frame(50); warpWorst = Math.max(warpWorst, off(rec), off(heavy)); warpDt = Math.max(warpDt, G.lastDtSim || 0); }
check('600 frames at the highest warp really were warp', warpDt > Sim.FORMATION_SNAP_DT, warpDt.toFixed(0) + ' s a frame');
check('at the highest warp both are still in their slots', warpWorst < 1, warpWorst.toFixed(4) + ' km at worst');
check('and neither is "falling behind" for it', !Wing.fallingBehind(G, sp) && !Wing.fallingBehind(G, hs));
G.warpIndex = 0; frames(3);
sp.live.pos = V.addScaled(sp.live.pos, s.right, 5);
frames(2);
check('back at 1x she is flown again, not pinned: thrown 5 km off she is still off', off(rec) > 4, off(rec).toFixed(2) + ' km');
seconds(60);
check('and flies back', off(rec) < 0.1, off(rec).toFixed(3) + ' km');

console.log('\n3. cruise');
var before = V.dist(sp.live.pos, s.pos), pos0 = V.clone(s.pos);
H.key('z'); frames(2);
check('cruise engages with ships on your wing', !!G.cruise);
seconds(5);
check('you have gone somewhere', V.dist(s.pos, pos0) > 100, Math.round(V.dist(s.pos, pos0)) + ' km');
check('and cruise carried her: still 2 km off', Math.abs(V.dist(sp.live.pos, s.pos) - before) < 0.01,
      V.dist(sp.live.pos, s.pos).toFixed(3) + ' km');
check('and the heavier one too', Math.abs(V.dist(hs.live.pos, s.pos) - 4) < 0.2, V.dist(hs.live.pos, s.pos).toFixed(3));
H.key('z'); frames(3);
check('out of cruise she has your velocity, not the bubble\'s', !G.cruise && V.dist(sp.live.vel, s.vel) < 0.05,
      V.dist(sp.live.vel, s.vel).toFixed(4) + ' km/s');
seconds(20);
check('and is in her slot', off(rec) < 0.1, off(rec).toFixed(3));

/* Review Focus 5: YOUR OWN FIRE. Nothing you shoot hurts her or is a
 * crime, and a shot goes through her to what it was aimed at. */
console.log('\n4. your own weapons');
/* A record that leaves the fleet while its ship is flying (sold, lost to
 * a lien, a career swapped under her) takes the ship out of the sky. */
var ghost = spec(heavy);
G.fleet = G.fleet.filter(function (r) { return r !== heavy; });
frames(2);
check('a ship no longer in your fleet is no longer in the sky', !!ghost && G.sys.patrols.indexOf(ghost) < 0 && !ghost.live);
sp = spec(rec);
var hp0 = sp.hullHp, wanted0 = Combat.bountyTotal(G);
function ahead(km) {
  sp.live.pos = V.addScaled(s.pos, s.fwd, km); sp.live.vel = V.clone(s.vel);
  G.sys._ships = null;
}
ahead(1);
var shot = Combat.fireGun(G.sys, G, G.t, HOOKS);
check('your guns do not hurt her', sp.hullHp === hp0, sp.hullHp + ' of ' + hp0);
check('the shot did not stop at her', !shot || shot !== sp);
Combat.damageNpc(G.sys, G, sp, 40, G.t, HOOKS);
check('nothing of yours damages her', sp.hullHp === hp0);
Combat.blastAt(G.sys, G, G.t, V.clone(sp.live.pos), 5, 500, HOOKS);
check('your blast does not hurt her', sp.hullHp === hp0);
/* A rocket down the line she is on. */
ahead(1.5);
s.missileId = 'starling'; s.missiles = 4;
Combat.fireMissile(G.sys, G, G.t, HOOKS);
var flew = (G.sys.missiles || []).length;
for (var rk = 0; rk < 120; rk++) { ahead(1.5); H.frame(16); }
check('a rocket was in the air', flew >= 1, flew);
check('your rocket does not fuse on her', sp.hullHp === hp0, sp.hullHp);
/* A guided missile will not take her as a lock. */
var MIDS = Object.keys(Combat.MISSILES).filter(function (k) {
  var m = Combat.MISSILES[k]; return m.guide && m.guide !== 'none' && !m.torpedo;
});
s.missileId = MIDS[0]; s.missiles = 2;
G.navTarget = { kind: 'ship', id: sp.id };
T.forget();
Combat.fireMissile(G.sys, G, G.t, { say: function (m) { G.message = m; }, sound: function () {} });
check('a missile will not leave the rail at one of yours, and says so', s.missiles === 2 && T.said(/one of yours/i), s.missiles);
G.navTarget = null;
check('and none of it is a crime', Combat.bountyTotal(G) === wanted0, Combat.bountyTotal(G));
s.missiles = 0;
seconds(30);

/* Stage 1 called this section "other ships leave her alone", and its
 * last three checks pinned that another ship's stray hit did nothing to
 * her. Stage 2 (2026-12-28) lets another ship's fire reach her, so the
 * section is retitled and those three are rewritten below. The first
 * three stand as they were: a pirate she has not hit still does not take
 * her for a target, because an attacker aims at her only once she has hit
 * it (wingfight.js aimAt). */
console.log('\n5. other ships and her');
var pir = { id: 'test-pirate', kind: 'pirate', faction: 'outlaw', cls: 'pirate', name: 'Test Pirate', className: 'Pirate',
            color: '#f55', size: 0.05, accel: 0.03, mode: 'intercept', modeSince: 0, rail: { type: 'lifted' },
            live: { pos: V.addScaled(s.pos, s.right, 40), vel: V.clone(s.vel), fwd: V.clone(s.fwd), up: V.clone(s.up), right: V.clone(s.right) } };
pir.live.spec = pir; pir.live.kind = 'pirate'; pir.live.id = pir.id; pir.live.name = pir.name; pir.live.cls = 'pirate';
pir.live.className = pir.className; pir.live.size = pir.size; pir.live.color = pir.color; pir.live.faction = 'outlaw';
Combat.npcHull(pir);
G.sys.patrols.push(pir); G.sys._ships = null;
var threw = null, targeted = false;
try {
  for (var pf = 0; pf < 300; pf++) {
    H.frame(16);
    (G.sys.patrols || []).forEach(function (o) { if (o.target === sp || o.pursuing === sp || o.fugitive === sp) targeted = true; });
  }
} catch (e) { threw = e; }
check('300 frames beside a live pirate: nothing throws', !threw, threw && (threw.message + ' ' + String(threw.stack).split('\n')[1]));
check('nobody takes her for a target', !targeted);
check('and she is unhurt', sp.hullHp === hp0, sp.hullHp);
/* Another ship's shot now lands (stage 2, 2026-12-28): shield first, then hull. */
var sh0 = sp.shieldHp, hpA = sp.hullHp;
Combat.damageNpc(G.sys, G, sp, 60, G.t, HOOKS, null, null, pir);
frames(2);
check('a hit from another ship hurts her', sp.hullHp + sp.shieldHp < hpA + sh0 && !sp.dead, sp.hullHp);
check('and her record knows', rec.hullHp === sp.hullHp && rec.shieldHp === sp.shieldHp);
check('it does not turn her on the one who fired: she never starts a fight', sp.mode === 'formation' && !sp.target && !sp.defendTarget && !sp.hostileToPlayer);
check('nor disable her, nor have her strike', !sp.disabled && !sp.surrendered && !sp.surrenderWeighed && !(sp.driveDmg > 0));
check('nor heat her', !(sp.heat > 0) && sp.heatBy === undefined);
check('she is still a ship in formation', sp.mode === 'formation' && !!sp.live);
var hpB = sp.hullHp, shB = sp.shieldHp;
Combat.damageNpc(G.sys, G, sp, 40, G.t, HOOKS);
check('your own shot still does nothing', sp.hullHp === hpB && sp.shieldHp === shB, sp.hullHp + ' was ' + hpB);
/* Mended to what she had, for the sections after this one. */
sp.hullHp = hpA; rec.hullHp = hpA; sp.shieldHp = sh0; rec.shieldHp = sh0;
G.sys.patrols = G.sys.patrols.filter(function (o) { return o !== pir; }); G.sys._ships = null;
s.hullHp = s.hullMax || s.hullHp; if (s.shieldHp !== undefined) s.shieldHp = s.shieldHp;
seconds(20);

console.log('\n6. a save on your wing');
flying(); frames(2);
var wire = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save holds her as following and live', wire.fleet[0].follow && wire.fleet[0].follow.live === true && wire.v === 6);
check('and nothing of the live ship itself', JSON.stringify(wire.fleet).indexOf('"live":{') < 0);
Save.restore(G, wire, { enterSystem: G.enterSystem });
s = G.ship; flying();
frames(3);
rec = G.fleet[0]; sp = spec(rec);
check('loaded, she is back on your wing', !!sp && !!sp.live);
check('in her slot, not at her last port', sp && off(rec) < 0.05, sp && off(rec).toFixed(4) + ' km');
port = G.sys.byId[port.id]; world = port.parentBody;

console.log('\n7. hold');
offPort(port, 5);
sp.live.pos = V.addScaled(s.pos, s.fwd, -2); sp.live.vel = V.clone(s.vel);
frames(3);
T.forget();
var hd = Wing.hold(G, rec, G.sys, G.t);
check('Hold on your wing ends the order', hd.ok && !rec.follow, hd.why);
check('and she takes station off the nearest body: here, the port', !spec(rec) && rec.orbit && rec.orbit.body === port.id &&
      rec.orbit.off === true && hd.at === 'lying off ' + port.name, hd.at);
frames(3);
check('held, she does not lift again', !spec(rec));
check('her record still names her last port', rec.port === port.id);
var again = Wing.follow(G, rec, G.sys, G.t);
frames(3);
check('told to follow from lying off the port, she is back on your wing', again.ok && !!spec(rec) && !rec.orbit, again.why);
sp = spec(rec);

console.log('\n8. docking, landing');
/* You dock while she is still coming in from 50 km off: she flies the
 * rest of the way and berths when she arrives, not by magic. */
var bt = G.t;
Sim.dockShip(s, port, G.sys, G.t);
frames(3);
check('docked with her still 50 km out, she is still flying in', !!s.docked && !!spec(rec) &&
      V.dist(spec(rec).live.pos, Sim.bodyState(port, G.sys, G.t).pos) > 20, spec(rec) && V.dist(spec(rec).live.pos, s.pos).toFixed(1) + ' km');
for (var w8 = 0; w8 < 240 && spec(rec); w8++) seconds(1);
check('and berths when she gets there, inside four minutes', !spec(rec), w8 + ' s');
check('docking berths her with you', !!s.docked && !spec(rec) && rec.port === port.id && !rec.orbit && !!rec.follow && !rec.follow.live);
check('her berth clock starts at the dock', rec.berthTo >= bt && rec.berthTo <= G.t);
check('and she is on your clamp again', Fleet.berthedWithYou(G, rec) && Fleet.at(G, port.id).indexOf(rec) >= 0);
offPort(port, 5); frames(3);
check('undock, and she lifts again', !!spec(rec));
/* Review Focus 2: an XL hull at a port that takes none. */
var small = G.sys.ports.filter(function (p) { return !p.surface && !p.underground && !Combat.takesXL(p); })[0];
var big = T.park('leviathan', 'Leviathan');
big.follow = { t0: G.t + 5, live: true };
if (small) {
  offPort(small, 5);
  (G.sys.patrols || []).forEach(function (o) { if (o.follower) { o.live.pos = V.addScaled(s.pos, s.fwd, -3); o.live.vel = V.clone(s.vel); } });
  frames(3);
  check('the Leviathan is on your wing', !!spec(big));
  Sim.dockShip(s, small, G.sys, G.t);
  frames(3);
  check('at a port too small for her, an XL follower lies off it instead', !spec(big) && big.orbit && big.orbit.body === small.id &&
        big.orbit.off === true && !!big.follow, big.orbit && big.orbit.name);
  check('she is not in a berth there', Fleet.at(G, small.id).indexOf(big) < 0 && !Fleet.berthedWithYou(G, big));
  check('while the Talon berthed', rec.port === small.id && !rec.orbit && Fleet.berthedWithYou(G, rec));
  offPort(small, 5); frames(3);
  check('and both lift when you do', !!spec(big) && !!spec(rec));
} else {
  check('(every orbital port here takes XL: no small port to test at)', true);
}
Wing.hold(G, big, G.sys, G.t);
G.fleet = G.fleet.filter(function (r) { return r !== big; });
/* Landing: she takes up orbit above. */
var ground = (small || port).parentBody;
sp = spec(rec);
var gs = Sim.bodyState(ground, G.sys, G.t);
var up = V.norm(V.sub(s.pos, gs.pos));
s.pos = V.addScaled(gs.pos, up, ground.radius + 0.01); s.vel = V.clone(gs.vel);
sp.live.pos = V.addScaled(s.pos, up, 2); sp.live.vel = V.clone(s.vel);
s.landed = true; s.landedOn = ground;
frames(3);
check('landing leaves her in orbit above', !spec(rec) && rec.orbit && rec.orbit.body === ground.id && !rec.orbit.off && !!rec.follow,
      rec.orbit && rec.orbit.name);
check('the tab says she is waiting', /^following: waiting/.test(Fleet.overview(G, G.sys, G.t).ships[0].doing));
s.landed = false; s.landedOn = null;
s.pos = V.addScaled(gs.pos, up, ground.radius + 30); flying();
frames(3);
check('lift off, and she comes down to you', !!spec(rec) && !rec.orbit);

console.log('\n9. a jump');
deepSpace();
if (s.fuelCap) s.fuel = s.fuelCap;
sp = spec(rec);
check('on your wing before the jump', !!sp);
T.forget();
H.key('F6'); frames(1); H.key('F8'); frames(1); H.key('Enter'); frames(2);
check('the jump starts', !!G.hyper);
check('a jump leaves her waiting', !!rec.follow && !rec.follow.live && !!rec.orbit && rec.follow.why === 'she cannot follow a jump yet',
      rec.orbit && rec.orbit.name);
check('and you are told', T.said(/Kestrel cannot follow a jump yet: she waits/), '');
check('she is still at the star you left', rec.star === wire.fleet[0].star);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
