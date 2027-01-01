/* shippod.test.js - the pod a lost ship leaves (2026-12-28, Follow me
 * stage 2, Task 6).
 *
 * The owner's design (2026-12-23) is that a ship of yours that is lost
 * leaves one real pod with her people in it: you can fly to it and take
 * them aboard, or a tender lands them at a port, where they are on the
 * hiring list. This file pins src/shippod.js: the record, the orbit it
 * rides, the live object in the sky and everything that must leave it
 * alone, the save, collecting it, and the tender. Nothing in the game
 * casts a pod yet (that is the task that lets a follower be lost), so
 * every pod here is cast by hand.
 *
 * And (Task 7, the same day) the third end: which killers turn on a pod
 * and when, the pod's last call, its destruction and the roll of the
 * lost, and the three ways to save it.
 *
 * It boots the real game (wing-helpers.js -> headless-boot.js).
 *
 *     node test/shippod.test.js
 */
'use strict';
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
var Combat = global.Combat, Pod = global.ShipPod, Crew = global.Crew, Missions = global.Missions, Save = global.Save;
var Sim = global.Sim, V = global.V, Wing = global.Wing, Fleet = global.Fleet;
check('(the module is loaded)', !!Pod);
if (!Pod) { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }
/* The career as it stands docked at the home port, before anything here
 * has touched it: section 13 loads damaged copies of it (2026-12-28). */
var baseSave = JSON.stringify(Save.snapshot(G));

/* ---- helpers, local as each wing test keeps its own ----------------------- */
function noop() {}
var calls = 0;
function say(m) { calls++; (G.msgLog = G.msgLog || []).push({ text: String(m) }); }
var HOOKS = { say: function () {}, sound: noop };
/* TEST SHIPS AND TEST PEOPLE NEED THEIR OWN IDS. Fleet.record builds an id
 * from the clock, the hull and the fit, and wing-helpers' person() names
 * everyone by role and rating. Every ship here has two hands of her own. */
function hand(ship, role, rating) { return Crew.make(ship + ' ' + role, role, rating, 'test|' + ship + '|' + role); }
function park(hull, name) {
  var r = T.park(hull, name, [hand(name, 'pilot', 3), hand(name, 'gunner', 3)], portId);
  r.id += '|' + name;
  r.crew.forEach(function (p) { (G.handsTaken = G.handsTaken || {})[p.id] = 1; });
  return r;
}
var portId = G.ship.docked;            // where the test ships are parked, wherever you have flown since
var made = [];
function ship(id, kind, faction, name, km) {
  var s = G.ship;
  var sp = { id: id, kind: kind, faction: faction, cls: kind === 'police' ? 'police' : kind, name: name,
             className: name, color: '#f55', size: 0.05, accel: 0.03, mode: 'intercept', modeSince: 0, rail: { type: 'lifted' },
             live: { pos: V.addScaled(s.pos, s.right, km || 10), vel: V.clone(s.vel), fwd: V.clone(s.fwd), up: V.clone(s.up), right: V.clone(s.right) } };
  sp.live.spec = sp; sp.live.kind = kind; sp.live.id = id; sp.live.name = name; sp.live.cls = sp.cls;
  sp.live.className = name; sp.live.size = sp.size; sp.live.color = sp.color; sp.live.faction = faction;
  Combat.npcHull(sp);
  G.sys.patrols.push(sp); G.sys._ships = null;
  made.push(sp);
  return sp;
}
function fresh() {
  G.sys.patrols = (G.sys.patrols || []).filter(function (o) { return made.indexOf(o) < 0; });
  made.length = 0;
  G.sys._ships = null;
  G.hitBy = null; G.lockFiredOn = null; G.navTarget = null;
  G.ship.hullHp = G.ship.hullMax;
}
function frames(n, dt, opt) {
  if (dt && typeof dt === 'object') { opt = dt; dt = undefined; }
  for (var i = 0; i < n; i++) {
    H.frame(dt || 16);
    if (!(opt && opt.mortal)) G.ship.hullHp = G.ship.hullMax;
  }
}
function flying() {
  var s = G.ship;
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
  if (G.cruise) H.key('z');
}
function deepSpace() {
  var s = G.ship, star = (G.sys.stars || [G.sys.root])[0];
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  s.pos = o.pos; s.vel = o.vel;
  flying();
  frames(2);
}
function mission(id, type, souls, carrier) {
  return { id: id, type: type, cid: type === 'passage' ? null : 'ore', tonnes: type === 'passage' ? 0 : 5, souls: souls,
           from: port.id, fromName: port.name, toPortId: port.id, toName: port.name, faction: port.faction || null,
           pay: 1000, deadline: G.t + 400 * 86400, core: souls + ' aboard', carrier: carrier };
}
/* Your seats are read off your fit (a habitation unit is four) each time
 * the ship is settled, so the test fits or pulls one, as a yard would. */
function seats(n) {
  var s = G.ship, map = s.fit || {};
  Object.keys(map).forEach(function (k) { if (map[k] === 'habunit') Combat.unfitItem(s, k); });
  for (var i = 0; i < n / 4; i++) {
    var r = Combat.fitItem(s, 'habunit', Combat.firstFreeSlot(s, 'internal'));
    if (!r.ok) throw new Error('test: no room for a habitation unit: ' + r.why);
  }
  if (Combat.seatsOf(s) !== n) throw new Error('test: wanted ' + n + ' seats, have ' + Combat.seatsOf(s));
}
function podSpecs(id) { return G.sys.patrols.filter(function (o) { return o.id === id; }); }

/* ---- the place: three radii from the home port's world, on a round orbit --- */
var port = G.sys.byId[portId], homeStar = G.here;
var host = port.parentBody, hostR, hostVel, at;
function place() {
  port = G.sys.byId[portId]; host = port.parentBody;
  var hs = Sim.bodyState(host, G.sys, G.t);
  hostR = 3 * host.radius; hostVel = hs.vel;
  at = { pos: V.add(hs.pos, { x: hostR, y: 0, z: 0 }), vel: V.add(hs.vel, { x: 0, y: Math.sqrt(host.mu / hostR), z: 0 }) };
  return at;
}
/* You, beside that point, going its way. */
function goThere(km) {
  place();
  var s = G.ship;
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.pos = V.add(at.pos, { x: 0, y: 0, z: km === undefined ? 2 : km }); s.vel = V.clone(at.vel);
  flying();
}
/* You, `km` to one side of a pod, at its velocity, engine cold. */
function alongside(pod, km) {
  var st = Pod.state(pod, G.sys, G.t), s = G.ship;
  s.pos = V.add(st.pos, { x: 0, y: 0, z: km }); s.vel = V.clone(st.vel);
  s.thrust = V.zero(); G.keys = {};
}

/* ---- 1. the record --------------------------------------------------------- */
console.log('1. the record: who is in it, what it cost, where it is');
G.ship.credits = 500000; seats(4); G.ship.passengers = 0; G.ship.crew = G.ship.crew || [];
var kes = park('talon', 'Kestrel');
kes.passengers = 3;
var passage = mission('t-pass', 'passage', 3, kes.id), freight = mission('t-freight', 'haul', 0, kes.id);
G.missions = (G.missions || []).concat([passage, freight]);
goThere(); frames(3);
check('(you are flying beside the place she is lost)', !G.ship.docked && V.dist(G.ship.pos, place().pos) < 50);
check('(and that world is the one whose pull governs there)', Sim.frameBody(at.pos, G.sys, G.t) === host, host.name);
var warp0 = G.encounter.warpCap;
kes.wagesTo = G.t - 2 * 86400 - 5;
var owedDue = Crew.payrollDue(kes.crew, kes.wagesTo, G.t), owed = owedDue.cr, paidTo = owedDue.paidTo;
var crew0 = G.ship.crew.length, cr0 = G.ship.credits, pax0 = G.ship.passengers || 0;
var by = { id: 'squad-1-0', kind: 'police', faction: 'outlaw', name: 'Black Wake', hunter: true };
T.forget(); calls = 0; place();
var j0 = (G.journal || []).length;
var pod = Pod.cast(G, G.sys, kes, at, by, G.t, { say: say, sound: noop });
check('one pod for the ship', G.pods.length === 1 && pod.id === 'pod|' + kes.id);
check('her crew are in it by name', pod.people.length === 2 &&
      pod.people.map(function (p) { return p.name; }).join() === kes.crew.map(function (p) { return p.name; }).join());
check('as copies, wage and all', pod.people[0] !== kes.crew[0] && pod.people[0].id === kes.crew[0].id);
check('and her passengers by number and by contract', pod.passengers === 3 && pod.passages.length === 1 &&
      pod.passages[0].id === passage.id && Missions.carriedBy(G, kes.id).length === 0);
check('nobody was signed onto your ship', G.ship.crew.length === crew0);
check('it called once: who it is and how many', T.said(/Kestrel's pod is away: Kestrel pilot and Kestrel gunner, with 3 passengers\. Beacon lit\./) && calls === 1,
      (G.msgLog[G.msgLog.length - 1] || {}).text);
check('and the journal has the same line, once, under CREW',
      G.journal.slice(j0).filter(function (j) { return j.kind === 'crew' && /Kestrel's pod is away/.test(j.text); }).length === 1);
check('her freight debt passed to you, not into the pod', G.missions.some(function (m) { return m.id === freight.id && !m.carrier; }) &&
      !G.missions.some(function (m) { return m.id === passage.id; }));
check('(two whole days were owed)', owedDue.days === 2 && owed > 0, owed + ' cr');
check('wages were settled to the moment she was lost', G.ship.credits === cr0 - owed && pod.wagesTo === paidTo, (cr0 - G.ship.credits) + ' cr');
check('it knows who did it', pod.by && pod.by.id === by.id && pod.by.name === 'Black Wake' && pod.by.kind === 'police');
/* REWRITTEN (Task 7). This read "nothing hunts it yet": in Task 6 no draw
 * existed and `hunter` was always null. The Black Wake is one that came to
 * kill, so whether it turns on this pod is now the seeded draw, and the
 * check is that the record holds the draw's answer and no other. The hunt
 * is then taken off by hand: sections 2 to 5 are about a pod nobody is
 * hunting, and section 10 is the hunt. */
check('whether it is hunted is the draw\'s answer, and it has made no last call',
      pod.hunter === (Pod.turnsOn(G.sys, pod.id, by) ? by.id : null) && (pod.hunter === null) === (pod.fireAt === null) && pod.called === false);
pod.hunter = null; pod.fireAt = null;
G.missions = G.missions.filter(function (m) { return m.id !== freight.id; });
/* Where it is. */
var p0 = Pod.state(pod, G.sys, G.t);
check('it starts where she died, going the way she was going',
      V.dist(p0.pos, at.pos) < 0.01 && V.len(V.sub(p0.vel, at.vel)) < 1e-4, V.dist(p0.pos, at.pos));
check('the record holds an orbit, not a position', pod.host === host.id && typeof pod.el.a === 'number' && typeof pod.el.m0 === 'number' &&
      pod.pos === undefined && pod.off === undefined);
check('and is plain data', JSON.stringify(pod).indexOf('"live"') < 0 && JSON.parse(JSON.stringify(pod)).people.length === 2);
frames(2);
var ps = Pod.specOf(G.sys, pod);
check('it is a real object in the sky, on that orbit', !!ps && !!ps.live && V.dist(ps.live.pos, Pod.state(pod, G.sys, G.t).pos) < 1e-6,
      ps && ps.live ? V.dist(ps.live.pos, Pod.state(pod, G.sys, G.t).pos) : 'no spec');
check('a ship in the list everybody reads', Sim.shipsAll(G.sys, G.t).some(function (s) { return s.spec === ps && s.kind === 'pod' && s.name === 'Kestrel pod'; }));
check('it hangs beside you, it does not fall astern', V.dist(ps.live.pos, G.ship.pos) < 5 && V.len(V.sub(ps.live.vel, G.ship.vel)) < 0.01,
      V.dist(ps.live.pos, G.ship.pos).toFixed(3) + ' km');
var stray0 = park('talon', 'Stray');
place();
var esc = Pod.cast(G, G.sys, stray0, { pos: at.pos, vel: V.add(hostVel, V.scale(V.sub(at.vel, hostVel), 3)) }, null, G.t, HOOKS), e0 = Pod.state(esc, G.sys, G.t);
/* REWRITTEN 2026-12-28 (the review of the finished stage). This read "a
 * ship lost on an escaping path leaves a pod in a round orbit at that
 * height" and checked that the pod's speed was the round orbit's: that
 * pinned the fault. She was moving at three times that, so the pod left
 * her side at the difference, kilometres a second (measured by the
 * review: 6.8 km/s and 68 km in ten seconds at twice circular speed).
 * The pod keeps the velocity she had on any path; section 14 flies it. */
check('a ship lost on an escaping path leaves a pod where she was, moving as she was',
      V.dist(e0.pos, at.pos) < 0.01 && V.dist(e0.vel, V.add(hostVel, V.scale(V.sub(at.vel, hostVel), 3))) < 1e-6,
      V.len(V.sub(e0.vel, hostVel)) + ' against ' + 3 * Math.sqrt(host.mu / hostR));
check('with nobody to blame it names nobody', esc.by === null);
Pod.remove(G, esc); Fleet.remove(G, stray0.id);
check('removed, it is out of the book', G.pods.length === 1 && G.pods[0] === pod);

/* ---- 2. the live object, and everything that must leave it alone ---------- */
console.log('\n2. the live object');
check('on the pod hull, unshielded, unarmed', ps.cls === 'escape_pod' && ps.live.cls === 'escape_pod' && Combat.npcShield(ps) === 0 && !Combat.isArmedNpc(ps));
check('the mesh is the pod, not a courier', !global.Render || (global.Render.HULL_ADRIFT && global.Render.HULL_ADRIFT.escape_pod === 'escape_pod-s'));
check('the target panel reads it unarmed', Combat.npcArmament(ps, null, G.ship).armed === false);
var heavy = Math.max.apply(null, [Combat.NPC_GUN, Combat.POLICE_GUN, Combat.SYNDICATE_GUN, Combat.NPC_DRIVER, Combat.TRADER_GUN].map(function (g) { return g.dmg; }));
check('a few hull points: the heaviest shot is survived once, and the next 5 fewer would not be',
      ps.hullMax > heavy && ps.hullMax - 5 <= heavy && ps.hullMax % 5 === 0 && ps.hullMax === Combat.NPC_HULL.escape_pod, ps.hullMax + ' against ' + heavy);
Combat.damageNpc(G.sys, G, ps, 999, G.t, HOOKS);
check('your own weapons cannot hurt it', ps.hullHp === ps.hullMax && !ps.dead);
check('and that was not "your shot" at anything', ps.firedOnByYou === undefined && G.lockFiredOn === null);
Combat.blastAt(G.sys, G, G.t, V.clone(ps.live.pos), 5, 500, HOOKS);
check('nor your blast', ps.hullHp === ps.hullMax);
/* Your guns: you are put 1 km astern of it, nose on. */
function astern(km) {
  var st = Pod.state(pod, G.sys, G.t), s = G.ship;
  s.pos = V.addScaled(st.pos, s.fwd, -km); s.vel = V.clone(st.vel);
  ps.live.pos = st.pos; ps.live.vel = st.vel; G.sys._ships = null;
}
astern(1);
var shot = Combat.fireGun(G.sys, G, G.t, HOOKS);
check('your guns do not stop at it', (!shot || shot !== ps) && ps.hullHp === ps.hullMax);
G.ship.missileId = 'starling'; G.ship.missiles = 4;
astern(1.5);
Combat.fireMissile(G.sys, G, G.t, HOOKS);
var flew = (G.sys.missiles || []).length;
for (var rk = 0; rk < 120; rk++) { astern(1.5); H.frame(16); }
check('(a rocket was in the air)', flew >= 1, flew);
check('a rocket does not fuse on it', ps.hullHp === ps.hullMax && G.pods.indexOf(pod) >= 0, ps.hullHp);
var MIDS = Object.keys(Combat.MISSILES).filter(function (k) { var m = Combat.MISSILES[k]; return m.guide && m.guide !== 'none' && !m.torpedo; });
G.ship.missileId = MIDS[0]; G.ship.missiles = 2;
G.navTarget = { kind: 'ship', id: ps.id };
T.forget();
Combat.fireMissile(G.sys, G, G.t, { say: say, sound: noop });
check('a guided missile will not lock it', G.ship.missiles === 2 && T.said(/Kestrel pod is one of yours - no launch/));
G.navTarget = null; G.ship.missiles = 0;
alongside(pod, 3); frames(2);
ps = Pod.specOf(G.sys, pod);
/* Another ship's stray shot, before anything aims at a pod: none of a ship's answers. */
var strayer = ship('s-pir', 'pirate', 'outlaw', 'Scrag');
Combat.damageNpc(G.sys, G, ps, 5, G.t, HOOKS, Combat.NPC_GUN, strayer.live.pos, strayer);
check('a stray shot marks it and nothing more', ps.hullHp === ps.hullMax - 5 && pod.hullHp === ps.hullHp &&
      !(ps.heat > 0) && !ps.disabled && !ps.surrendered && !ps.callSent && !ps.dead && ps.mode === 'adrift' &&
      !ps.target && !ps.hostileToPlayer, ps.hullHp);
check('it remembers who', ps.lastHitBy === strayer && ps.lastHitAt === G.t);
/* REWRITTEN (Task 7). This fired 999 points and checked the hull was held
 * at 1: Task 6's rule, while nothing aimed at a pod, was that a stray shot
 * could not end one. A pod can now be destroyed (section 10), by a stray
 * shot as by an aimed one, so the second stray here is another small one
 * and what is checked is what still holds: it runs none of a ship's
 * answers and leaves no wreck. */
Combat.damageNpc(G.sys, G, ps, 5, G.t, HOOKS, Combat.NPC_GUN, strayer.live.pos, strayer);
check('a second stray shot takes its points and still runs none of a ship\'s answers', ps.hullHp === ps.hullMax - 10 && pod.hullHp === ps.hullHp &&
      !ps.dead && !ps.disabled && !(ps.heat > 0) && G.pods.indexOf(pod) >= 0 &&
      !(G.sys.wrecks || []).some(function (w) { return /pod/i.test(String(w.name)); }), ps.hullHp);
check('hit, it has called, once', pod.called === true);
ps.hullHp = pod.hullHp = ps.hullMax; pod.called = false; fresh();
frames(2);
check('its hull points are the record\'s', Pod.specOf(G.sys, pod).hullHp === pod.hullHp && pod.hullHp === ps.hullMax);

/* Review Focus 3: among the modules that walk the patrols. */
console.log('\n3. among the modules that walk the patrols');
var lawFaction = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
frames(3);
check('alone with it, nothing holds your warp that did not before', G.encounter.warpCap === warp0, G.encounter.warpCap + ' / ' + warp0);
var pir = ship('w-pir', 'pirate', 'outlaw', 'Scrag', 8), cop = ship('w-cop', 'police', lawFaction, 'Mirven cutter', 12);
pir.hostileToPlayer = true;
var threw = null, targeted = false, active = false;
try {
  for (var i = 0; i < 600; i++) {
    H.frame(16); G.ship.hullHp = G.ship.hullMax;
    G.sys.patrols.forEach(function (o) { if (o.target === ps || o.pursuing === ps || o.defendTarget === ps || o.fugitive === ps || o.prey === ps) targeted = true; });
    if (G.encounter.active.indexOf(ps) >= 0 || G.encounter.active.indexOf(ps.live) >= 0) active = true;
  }
} catch (e) { threw = e; }
check('600 frames with a live pirate and a cutter by: nothing throws', !threw, threw && threw.stack);
check('nobody takes it for a target', !targeted);
check('it is no encounter', !active);
ps = Pod.specOf(G.sys, pod);
check('it was not steered, woken into a mode or slept', !!ps && !!ps.live && ps.mode === 'adrift' && podSpecs(pod.id).length === 1);
check('it is still on its orbit', V.dist(ps.live.pos, Pod.state(pod, G.sys, G.t).pos) < 1e-6);
check('nobody hurt it', ps.hullHp === ps.hullMax);
fresh();
/* Put to sleep under it (a jump does this to every patrol). */
Sim.sleepAll(G.sys); frames(2);
check('slept and woken there is one pod spec, live, not two', podSpecs(pod.id).length === 1 && !!Pod.specOf(G.sys, pod).live);
ps = Pod.specOf(G.sys, pod);
/* It is no witness: 5 AU out, with nothing else by. */
deepSpace();
var lone = park('talon', 'Lone');
var wit = Pod.cast(G, G.sys, lone, { pos: V.add(G.ship.pos, { x: 0, y: 0, z: 1 }), vel: V.clone(G.ship.vel) }, null, G.t, HOOKS);
frames(2);
var ws = Pod.specOf(G.sys, wit);
/* Measured 2026-12-28: 5 AU out the orbit's elements alone put it 5.6 km
 * from where she was (shippod.js trim); trimmed, 0.1 km. */
check('5 AU from the star it still starts where she was, to 200 m', !!ws && Math.abs(V.dist(ws.live.pos, G.ship.pos) - 1) < 0.2, ws && V.dist(ws.live.pos, G.ship.pos));
check('a pod does not report your crimes', (function () { var w = Combat.witnessNear(G.sys, G.t, G.ship.pos, null, G); return !w || (w.spec !== ws && w !== ws); })());
ws.live.kind = 'trader'; G.sys._ships = null;
var asShip = Combat.witnessNear(G.sys, G.t, G.ship.pos, null, G);
ws.live.kind = 'pod';
check('(it would have, had it been read as a ship)', !!asShip && asShip.spec === ws);
Pod.remove(G, wit); Fleet.remove(G, lone.id);
check('removed, its ship leaves the sky with it', G.sys.patrols.indexOf(ws) < 0);

/* Review Focus 4: saves. */
console.log('\n4. saves');
goThere(3); frames(2);
var wire = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save is version 6 and holds the pod as plain data', wire.v === 6 && wire.pods.length === 1 && JSON.stringify(wire.pods).indexOf('"live"') < 0);
check('with the lists beside it', Array.isArray(wire.ashore) && Array.isArray(wire.lost));
var old = JSON.parse(JSON.stringify(wire));
delete old.pods; delete old.ashore; delete old.lost;
var oldThrew = null;
try { Save.restore(G, old, { enterSystem: G.enterSystem }); flying(); frames(3); } catch (e) { oldThrew = e; }
check('an older save loads with none, and no throw', !oldThrew && G.pods.length === 0 && G.ashore.length === 0 && G.lost.length === 0, oldThrew && oldThrew.stack);
check('and no pod is left in the sky from the career before', !G.sys.patrols.some(function (o) { return o.pod; }));
Save.restore(G, wire, { enterSystem: G.enterSystem });
flying(); frames(3);
pod = G.pods[0]; kes = Fleet.byId(G, kes.id);
check('a load puts it back', !!pod && !!Pod.specOf(G.sys, pod) && V.dist(Pod.specOf(G.sys, pod).live.pos, Pod.state(pod, G.sys, G.t).pos) < 1e-6);
check('once', podSpecs(pod.id).length === 1);
ps = Pod.specOf(G.sys, pod);
/* New career. */
var Gn = { pods: [{}], ashore: [{}], lost: [{}] };
Save.blank(Gn);
check('a new career starts with no pods, nobody ashore and no roll', Gn.pods.length === 0 && Gn.ashore.length === 0 && Gn.lost.length === 0);
/* Without the modules, with a ship flying on your wing and lifted again while they are
 * gone: that is where the guarded lines are (specFor, Wing.sync's step, npcArmament). */
port = G.sys.byId[portId];
(function () {                                  // close by her port, where she can hear you
  var s = G.ship, ps = Sim.bodyState(port, G.sys, G.t), hs = Sim.bodyState(port.parentBody, G.sys, G.t);
  s.pos = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), port.radius + 40); s.vel = V.clone(ps.vel);
  flying(); frames(2);
})();
var mer = park('talon', 'Merlin'); mer.fit = { hardpoint0: 'phpulse' };
var fr = Wing.follow(G, mer, G.sys, G.t);
frames(3);
deepSpace();
mer.follow.live = true; delete mer.orbit;
for (var mk = 0; mk < 10 && !(Wing.specOf(G.sys, mer) && Wing.specOf(G.sys, mer).live); mk++) frames(1);
check('(Merlin is flying on your wing)', fr.ok === true && !!Wing.specOf(G.sys, mer) && !!Wing.specOf(G.sys, mer).live, fr.why);
var P = global.ShipPod, W = global.WingFight; global.ShipPod = undefined; global.WingFight = undefined;
try {
  var ok = true, why = '';
  try {
    var ms0 = Wing.specOf(G.sys, mer); G.sys.patrols.splice(G.sys.patrols.indexOf(ms0), 1); G.sys._ships = null;   // so sync lifts her again
    for (var nf = 0; nf < 5; nf++) H.frame(16);
    var ms1 = Wing.specOf(G.sys, mer);
    ok = !!ms1 && !!ms1.live && ms1 !== ms0 && ms1.armed === false;
    if (!ok) why = 'not lifted again unarmed';
    Combat.npcArmament(ms1, null, G.ship); Combat.isArmedNpc(ms1); Fleet.overview(G, G.sys, G.t); Fleet.report(G, mer, G.t);
    Crew.forHire(port, G.t); Combat.damageNpc(G.sys, G, ps, 1, G.t, HOOKS, Combat.NPC_GUN, G.ship.pos, { id: 'x', kind: 'pirate', name: 'X' });
  } catch (e) { ok = false; why = e.stack; }
  check('without these modules a follower is lifted, flown, scanned and listed, and nothing throws', ok, why);
} finally { global.ShipPod = P; global.WingFight = W; }
Wing.hold(G, mer, G.sys, G.t); Fleet.remove(G, mer.id); frames(2);
ps.hullHp = pod.hullHp = ps.hullMax;
/* Jump away and back. */
var away = G.galaxy.stars.filter(function (s) { return s.id !== homeStar.id; })[0], jumpThrew = null;
try {
  Sim.sleepAll(G.sys); G.enterSystem(away); deepSpace(); frames(3);
} catch (e) { jumpThrew = e; }
check('(you are at another star)', !jumpThrew && G.here.id === away.id, jumpThrew && jumpThrew.stack);
check('you jump away: the pod is still in the book, with no ship in a sky you have left', G.pods.length === 1 && !Pod.specOf(G.sys, pod) &&
      !G.sys.patrols.some(function (o) { return o.pod; }));
Sim.sleepAll(G.sys); G.enterSystem(homeStar); goThere(3); frames(3);
check('and is there when you come back, once', G.here.id === homeStar.id && podSpecs(pod.id).length === 1 && !!Pod.specOf(G.sys, pod).live);
ps = Pod.specOf(G.sys, pod);

/* ---- 5. reaching it -------------------------------------------------------- */
console.log('\n5. reaching it');
seats(4); G.ship.passengers = pax0;
G.ship.crew = G.ship.crew || []; crew0 = G.ship.crew.length;
var names = pod.people.map(function (p) { return p.name; }), ids = pod.people.map(function (p) { return p.id; });
check('the F4 row says who is aboard and when the tender is due', /^5 aboard  \u00b7  tender in \d/.test(Pod.rowWords(pod, G.t)), Pod.rowWords(pod, G.t));
/* Not yet: burning, docked, paused. Each asked of step itself, alongside. */
alongside(pod, 0.2); G.sys._ships = null;
G.ship.thrust = V.scale(G.ship.fwd, 1);
Pod.step(G, G.sys, G.t, HOOKS);
check('burning past it collects nothing', G.pods.length === 1 && G.ship.crew.length === crew0);
G.ship.thrust = V.zero();
G.ship.docked = portId; Pod.step(G, G.sys, G.t, HOOKS); G.ship.docked = null;
G.paused = true; Pod.step(G, G.sys, G.t, HOOKS); G.paused = false;
G.ship.landed = true; Pod.step(G, G.sys, G.t, HOOKS); G.ship.landed = false;
check('nor does sitting beside it docked, landed or paused', G.pods.length === 1 && G.ship.crew.length === crew0);
alongside(pod, Combat && global.Outside ? global.Outside.PICKUP_KM * 3 : 1);
Pod.step(G, G.sys, G.t, HOOKS);
check('nor from three times the reach', G.pods.length === 1);
var j1 = G.journal.length, crB = G.ship.credits;
T.forget(); alongside(pod, 0.2); frames(2);
check('you reach it engine cold: everyone comes aboard', G.pods.length === 0 && G.ship.crew.length === crew0 + 2 && T.said(/aboard/),
      (G.msgLog || []).map(function (l) { return l.text; }).filter(function (x) { return /aboard/.test(x); })[0]);
check('by name, in what is said and in the journal under RESCUE',
      T.said(/^Taken aboard from Kestrel's pod: Kestrel pilot and Kestrel gunner, with 3 passengers\.$/) &&
      G.journal.slice(j1).filter(function (j) { return j.kind === 'rescue' && /Kestrel pilot/.test(j.text) && /Kestrel gunner/.test(j.text); }).length === 1);
check('they are yours still: not back in any hall', ids.every(function (id) { return G.handsTaken[id] === 1; }) && G.ashore.length === 0);
check('each once on your books', names.every(function (n) { return G.ship.crew.filter(function (p) { return p.name === n; }).length === 1; }));
check('the passengers ride with you and their contract is yours to finish', G.ship.passengers === pax0 + 3 &&
      G.missions.some(function (m) { return m.id === passage.id && !m.carrier; }));
check('nobody was paid twice for the days already settled', G.ship.credits === crB, crB - G.ship.credits);
check('its ship has left the sky', podSpecs('pod|' + kes.id).length === 0);
G.missions = G.missions.filter(function (m) { return m.id !== passage.id; }); G.ship.passengers = pax0;

/* No seats: you have none to give; a pod with crew and one passage of 3. */
console.log('\n6. no seats');
seats(0); G.ship.passengers = 0;
var gull = park('talon', 'Gull'); gull.passengers = 3;
var passage3 = mission('t-pass3', 'passage', 3, gull.id); G.missions.push(passage3);
goThere(3); frames(2);
var pod3 = Pod.cast(G, G.sys, gull, place(), null, G.t, HOOKS);
check('(you have no seat to give)', Combat.seatsFree(G.ship) === 0);
var crewT = G.ship.crew.length, paxT = G.ship.passengers;
T.forget(); alongside(pod3, 0.2); frames(2);
check('with no seats the crew come aboard and the passengers do not',
      G.ship.crew.length === crewT + 2 && G.ship.passengers === paxT && pod3.people.length === 0 && pod3.passengers === 3 && G.pods.indexOf(pod3) >= 0);
for (var sf = 0; sf < 60; sf++) { alongside(pod3, 0.2); frames(1); }
check('and it says why, once, however long you sit there',
      (G.msgLog || []).filter(function (l) { return /No seats for 3 of Gull's passengers: they wait in the pod for the tender/.test(String(l.text)); }).length === 1,
      (G.msgLog || []).map(function (l) { return l.text; }).filter(function (x) { return /seats/.test(x); }).join(' | '));
check('their passage is still in the pod, not on your books', pod3.passages.length === 1 && !G.missions.some(function (m) { return m.id === passage3.id; }));
check('the row counts who is left', /^3 aboard/.test(Pod.rowWords(pod3, G.t)), Pod.rowWords(pod3, G.t));
/* With seats for them, they come too and the pod is done. */
seats(4); alongside(pod3, 0.2); frames(2);
check('come back with seats and they board, a whole contract at a time', G.pods.indexOf(pod3) < 0 && G.ship.passengers === paxT + 3 &&
      G.missions.some(function (m) { return m.id === passage3.id && !m.carrier; }));
G.missions = G.missions.filter(function (m) { return m.id !== passage3.id; }); G.ship.passengers = 0;

/* ---- 7. nobody collects it: the tender ------------------------------------ */
console.log('\n7. the tender');
var heron = park('talon', 'Heron'); heron.passengers = 2;
var passage2 = mission('t-pass2', 'passage', 2, heron.id); G.missions.push(passage2);
var pod2 = Pod.cast(G, G.sys, heron, place(), null, G.t, HOOKS);
var st0 = JSON.stringify(G.standing || {}), w0 = Combat.bountyTotal(G);
check('the tender\'s hour is computed from the port and the distance',
      Math.abs(pod2.tenderAt - pod2.t0 - Pod.tenderSeconds(G.sys, pod2, pod2.t0)) < 1e-6 && pod2.tenderAt > pod2.t0 + Combat.RESCUE_SCRAMBLE,
      ((pod2.tenderAt - pod2.t0) / 60).toFixed(1) + ' min');
var leg = Fleet.legTimes({ hullId: 'samaritan', fit: {}, cargo: {} }, V.dist(Sim.bodyState(G.sys.byId[pod2.port], G.sys, pod2.t0).pos, Pod.state(pod2, G.sys, pod2.t0).pos));
check('out and back in a Samaritan, after the scramble', Math.abs(Pod.tenderSeconds(G.sys, pod2, pod2.t0) - (Combat.RESCUE_SCRAMBLE + 2 * leg.cruise)) < 1e-6);
check('the port is one with a hiring hall', !!G.sys.byId[pod2.port].market && !G.sys.byId[pod2.port].dark && pod2.portName === G.sys.byId[pod2.port].name);
check('the F4 row says when the tender is due', /^4 aboard  \u00b7  tender in /.test(Pod.rowWords(pod2, G.t)), Pod.rowWords(pod2, G.t));
/* The tender is hours out and pay is by the whole day, so "paid to that day" would be 0 cr
 * and prove nothing. For this check only, the hour is put three days on. */
pod2.tenderAt = pod2.t0 + 3 * 86400 + 60;
var land = pod2.tenderAt, due = Crew.payrollDue(pod2.people, pod2.wagesTo, land), cr1 = G.ship.credits, landed = pod2.people.slice();
Pod.tick(G, land - 1, HOOKS); check('not before', G.pods.indexOf(pod2) >= 0 && G.ashore.length === 0);
var j2 = G.journal.length;
T.forget(); Pod.tick(G, land + 5 * 86400, { say: say, sound: noop });            // the tick comes late, as after a cruise
check('a tender lands them at the nearest port', G.pods.indexOf(pod2) < 0 && G.ashore.length === 2 && G.ashore[0].port === pod2.port && G.ashore[0].star === homeStar.id);
check('paid to the day they were landed, not the day the tick ran', due.days === 3 && due.cr > 0 && G.ship.credits === cr1 - due.cr && G.ashore[0].t === land,
      (cr1 - G.ship.credits) + ' cr of ' + due.cr);
var hall = G.sys.byId[pod2.port], otherPort = (G.sys.ports || []).filter(function (p) { return p.id !== pod2.port && p.market && !p.dark; })[0];
var listed = Crew.forHire(hall, G.t);
check('and on the hiring list there, ahead of the hall\'s own', listed.length >= 2 && listed[0].id === landed[0].id && listed[1].id === landed[1].id);
check('at the wage they had', Crew.dailyWage(listed[0]) === Crew.dailyWage(landed[0]));
check('not on any other port\'s', !otherPort || !Crew.forHire(otherPort, G.t).some(function (p) { return p.id === landed[0].id; }), otherPort ? otherPort.name : 'this system has one port');
var elsewhere = G.here; G.here = { id: 'not-here' };
var notHere = Crew.forHire(hall, G.t).some(function (p) { return p.id === landed[0].id; });
G.here = elsewhere;
check('nor on a port of the same id at another star', !notHere);
check('they are still kept out of the hall\'s generated stock', G.handsTaken[landed[0].id] === 1);
check('a passage aboard ended with no penalty', JSON.stringify(G.standing || {}) === st0 && Combat.bountyTotal(G) === w0 && G.doneMissions[passage2.id] === true &&
      !G.missions.some(function (m) { return m.id === passage2.id; }));
check('the journal says where they are, dated the day they landed',
      G.journal.slice(j2).some(function (j) { return j.kind === 'crew' && j.t === land && /A tender landed Heron's people at .*: Heron pilot and Heron gunner\. Paid to the day; they are on the hiring list there\./.test(j.text); }),
      (G.journal[G.journal.length - 1] || {}).text);
check('and it was said, since you are at that star', T.said(/A tender landed Heron's people at /));
var crewS = G.ship.crew.length;
check('hired back, they leave the list', (Crew.sign(G, G.ashore[0].person, pod2.portName), G.ashore.length === 1 && G.ship.crew.length === crewS + 1));
G.ashore = [];
/* A tender that lands people while you are at another star says nothing aloud. */
var egret = park('talon', 'Egret');
var pod4 = Pod.cast(G, G.sys, egret, place(), null, G.t, HOOKS);
G.here = { id: 'not-here' }; T.forget();
Pod.tick(G, pod4.tenderAt + 1, { say: say, sound: noop });
G.here = elsewhere;
check('landed while you are away: on the books, not on the radio', G.pods.indexOf(pod4) < 0 && G.ashore.length === 2 && !T.said(/A tender landed/));
G.ashore = [];

/* No port with a hall: every port marked dark for the length of the call. */
var heard = [], HEAR = { say: function (m) { heard.push(String(m)); }, sound: noop };
var darkWas = (G.sys.ports || []).map(function (p) { return p.dark; });
(G.sys.ports || []).forEach(function (p) { p.dark = true; });
var orphan = park('talon', 'Orphan');
var none = Pod.cast(G, G.sys, orphan, place(), null, G.t, HEAR);
var noneSecs = Pod.tenderSeconds(G.sys, none, G.t);
(G.sys.ports || []).forEach(function (p, k) { p.dark = darkWas[k]; });
check('no port with a hiring hall: no tender, and it says so',
      none.port === null && none.tenderAt === null && noneSecs === null &&
      heard.some(function (m) { return /No port in this system: no tender will come\.$/.test(m); }) && !heard.some(function (m) { return /Beacon lit/.test(m); }) &&
      /^2 aboard  \u00b7  no tender: no port in this system$/.test(Pod.rowWords(none, G.t)), heard.join(' | ') + ' / ' + Pod.rowWords(none, G.t));
Pod.tick(G, G.t + 400 * 86400, HOOKS);
check('and it is never landed: they wait for you', G.pods.indexOf(none) >= 0 && none.people.length === 2 && G.ashore.length === 0);
Pod.remove(G, none);
var near = Pod.portFor(G.sys, at.pos, G.t), mkt = near.market; near.market = null;
var next = Pod.portFor(G.sys, at.pos, G.t); near.market = mkt;
check('the nearest port, its hall taken away, is passed over for one that has one', !!near && next !== near && (next === null || !!next.market));

/* ---- 8. signing on --------------------------------------------------------- */
console.log('\n8. signing on');
var hired = T.person('gunner', 3); Crew.sign(G, hired, 'Orysh Highport');
check('signing on records when and where', hired.signedT === G.t && hired.signedAt === 'Orysh Highport' && Crew.carry(hired).signedAt === 'Orysh Highport' &&
      Crew.carry(hired).signedT === G.t);
check('and reads back as service', Crew.servedWords(hired, G.t + 212 * 86400) === '212 days aboard, signed on at Orysh Highport', Crew.servedWords(hired, G.t + 212 * 86400));
check('one day is one day', Crew.servedWords(hired, G.t + 86400) === '1 day aboard, signed on at Orysh Highport');
check('a hand from before the field says so', Crew.servedWords(T.person('pilot', 2), G.t) === 'aboard since before the ledger was kept');
/* REPLACED 2026-12-28 (the review of the finished stage). A check stood
 * here, "both desks that sign a hand pass the port's name", that read the
 * text of screens.js and dialogue.js for a call spelled `.sign(G, x)`. It
 * could not see the three ways onto a crew that never called sign at all
 * (a hand poached in conversation, a friend who joins on a favour, a hand
 * moved from another ship's books), so it passed while each of them left
 * a hand whose line on the roll read "since before the ledger was kept".
 * Each route is now driven and the hand's line read: the hall's desk and
 * the move between books in section 15 below, the conversation's hire in
 * test/dialogue.test.js, the poach in test/boarding.test.js, the favour
 * (as crew and as a partner) in test/favours.test.js. What is here is the
 * helper they all go through. */
var joiner = T.person('engineer', 2), crewJ = { crew: [] };
Crew.join(G, crewJ, joiner, 'Orysh Highport', { t: G.t - 3 * 86400 });
check('join puts a hand on a ship\'s books with the day and the place', crewJ.crew.length === 1 && crewJ.crew[0] === joiner &&
      Crew.servedWords(joiner, G.t) === '3 days aboard, signed on at Orysh Highport', Crew.servedWords(joiner, G.t));
var noPlace = T.person('pilot', 4); Crew.join(G, crewJ, noPlace, null);
check('with no port to name she has the day and no place', Crew.servedWords(noPlace, G.t + 9 * 86400) === '9 days aboard', Crew.servedWords(noPlace, G.t + 9 * 86400));
var movedJ = T.person('gunner', 4); Crew.stamp(movedJ, G.t - 50 * 86400, 'Threshold Dock');
Crew.join(G, crewJ, movedJ, 'Somewhere Else', { keep: true });
check('a hand moved between your ships\' books keeps the day she joined', Crew.servedWords(movedJ, G.t) === '50 days aboard, signed on at Threshold Dock');
var oldJ = T.person('gunner', 1); Crew.join(G, crewJ, oldJ, 'Somewhere Else', { keep: true });
check('and one from before the ledger is not given a day she did not join on', Crew.servedWords(oldJ, G.t) === 'aboard since before the ledger was kept');

/* ---- 10. the pod under fire (Task 7) ---------------------------------------- */
console.log('\n10. who turns on a pod');
goThere(3); frames(2); fresh();
G.pods = []; G.lost = []; G.ashore = []; G.fleet = []; G.missions = [];
check('a hunter came to kill', Pod.cameToKill({ kind: 'navy', hunter: true, faction: 'x' }));
check('so did the Syndicate\'s own', Pod.cameToKill({ kind: 'police', faction: 'outlaw' }));
check('and a faction that fires on you on sight', Pod.cameToKill({ kind: 'navy', faction: 'x', onSight: true }));
check('its lawful police included', Pod.cameToKill({ kind: 'police', faction: 'mirven', onSight: true }));
check('a pirate wants cargo', !Pod.cameToKill({ kind: 'pirate', faction: 'outlaw', onSight: true }));
check('the law wants an arrest', !Pod.cameToKill({ kind: 'police', faction: 'mirven' }));
check('nobody is nobody', Pod.cameToKill(null) === false && Pod.cameToKill(undefined) === false);
/* The killer every hunt here has: one ship of a Syndicate squad, under the
 * id a squad gives (hunters.js). Made again for each case under the same
 * id, because the draw is on the id. */
function blackWake(km) {
  var sp = ship('squad-9-0', 'police', 'outlaw', 'Black Wake', km || 8);
  sp.hunter = true; sp.squad = true; sp.hostileToPlayer = true; sp.onSight = true; sp.mode = 'attack';
  return sp;
}
var hunterSpec = blackWake();
/* The draw's only inputs are the system's seed, the pod's id and the killer's id, so the
 * sample is two hundred pod ids against one hunter. Two hundred, not forty: the test runs
 * on fixed seeds and either always passes or always fails, and at forty a fair 0.5 lands
 * outside 0.15 about one time in seventeen. At two hundred that is four standard
 * deviations. */
var n10 = 0, same = true, N = 200;
for (var sd = 0; sd < N; sd++) {
  var a10 = Pod.turnsOn(G.sys, 'pod|t-' + sd, hunterSpec), b10 = Pod.turnsOn(G.sys, 'pod|t-' + sd, hunterSpec);
  if (a10) n10++; if (a10 !== b10) same = false;
}
check('whether one turns on a pod is a draw on the seed, the same every time', same);
check('and about the share the constant says', Math.abs(n10 / N - Pod.POD_FIRE_P) <= 0.15, n10 + ' of ' + N);
check('the share is a share', Pod.POD_FIRE_P > 0 && Pod.POD_FIRE_P < 1, Pod.POD_FIRE_P);
check('another system draws differently', (function () { var d = 0; for (var k = 0; k < N; k++) if (Pod.turnsOn({ seed: G.sys.seed + '|x' }, 'pod|t-' + k, hunterSpec) !== Pod.turnsOn(G.sys, 'pod|t-' + k, hunterSpec)) d++; return d > 0; })());
check('another killer draws differently', (function () { var d = 0, o = { id: 'squad-9-1', kind: 'police', faction: 'outlaw', hunter: true }; for (var k = 0; k < N; k++) if (Pod.turnsOn(G.sys, 'pod|t-' + k, o) !== Pod.turnsOn(G.sys, 'pod|t-' + k, hunterSpec)) d++; return d > 0; })());
check('a pirate\'s kill never hunts the pod, on any seed', (function () { for (var k = 0; k < N; k++) if (Pod.turnsOn(G.sys, 'pod|t-' + k, { id: 'p', kind: 'pirate', faction: 'outlaw', onSight: true })) return false; return true; })());
/* A Kestrel lost to `by`, whose pod the draw does (`want`) or does not turn
 * that killer on: the ship's name is the same each time and her id is
 * varied until the draw answers as the case needs. Two hands who signed
 * on 212 days ago, and `pax` passengers on one passage. */
var lostN = 0, lastPassage = null;
function lose(want, by, pax) {
  for (var k = 0; k < 60; k++) {
    var r = park('talon', 'Kestrel');
    r.id += '|' + (lostN++);
    if (Pod.turnsOn(G.sys, 'pod|' + r.id, by) !== want) { Fleet.remove(G, r.id); continue; }
    r.crew.forEach(function (p) { p.signedT = G.t - 212 * 86400 - 60; p.signedAt = 'Orysh Highport'; });
    lastPassage = null;
    if (pax) { r.passengers = pax; lastPassage = mission('t-pass-' + lostN, 'passage', pax, r.id); G.missions.push(lastPassage); }
    return Pod.cast(G, G.sys, r, place(), by, G.t, HOOKS);
  }
  throw new Error('test: no id in sixty drew ' + want);
}
/* The killer held `km` from the pod and at its velocity, and you 3 km
 * from it on the other side, then a frame. */
function holdBy(sp, p, km) {
  var st = Pod.state(p, G.sys, G.t);
  if (sp && sp.live) { sp.live.pos = V.add(st.pos, { x: km, y: 0, z: 0 }); sp.live.vel = V.clone(st.vel); }
  G.ship.pos = V.add(st.pos, { x: 0, y: 0, z: 3 }); G.ship.vel = V.clone(st.vel); G.ship.thrust = V.zero();
}
function hunt(n, sp, p, km) { for (var i = 0; i < n; i++) { holdBy(sp, p, km === undefined ? 8 : km); frames(1); } }
function heardN(re) { return (G.msgLog || []).filter(function (l) { return re.test(String(l.text)); }).reduce(function (a, l) { return a + (l.n || l.count || 1); }, 0); }
var castHunted = lose(true, hunterSpec, 3), passage10 = lastPassage, castSpared = lose(false, hunterSpec, 0);
check('a cast uses that draw and no other', castHunted.hunter === hunterSpec.id && Pod.turnsOn(G.sys, castHunted.id, hunterSpec) && castSpared.hunter === null && !Pod.turnsOn(G.sys, castSpared.id, hunterSpec));
check('the one spared has no hour to be fired on', castSpared.fireAt === null && castHunted.fireAt > castHunted.t0);
check('the line-up time is the measured one', Math.abs(castHunted.fireAt - castHunted.t0 - Pod.LINEUP_S) < 1e-6 && Pod.LINEUP_S % 5 === 0 && Pod.LINEUP_S > 0, Pod.LINEUP_S + ' s');
Pod.remove(G, castSpared);

console.log('\n11. fired on, the last call, and the roll');
var pod10 = castHunted, WF = global.WingFight;
T.forget();
hunt(2, hunterSpec, pod10);
var ps10 = Pod.specOf(G.sys, pod10);
check('(the pod is in the sky, its hunter 8 km off and hostile to you)', !!ps10 && !!hunterSpec.live && Combat.shootsAtYou(hunterSpec) &&
      Math.abs(V.dist(hunterSpec.live.pos, ps10.live.pos) - 8) < 0.5, ps10 && V.dist(hunterSpec.live.pos, ps10.live.pos));
check('before its hour nobody is aiming at it', Pod.huntedBy(G.sys, G, hunterSpec, G.t) === null && WF.aimAt(G.sys, G, hunterSpec, Combat.NPC_DRIVER, G.t) === null);
while (G.t < pod10.fireAt - 1) hunt(1, hunterSpec, pod10);
check('before the line-up time it is not fired on', ps10.hullHp === ps10.hullMax && !pod10.called && pod10.hunter === hunterSpec.id, (G.t - pod10.t0).toFixed(2) + ' s in');
for (var f10 = 0; f10 < 3000 && !pod10.called; f10++) hunt(1, hunterSpec, pod10);
check('past it, it is fired on', pod10.called === true && ps10.hullHp < ps10.hullMax && G.t >= pod10.fireAt, (G.t - pod10.t0).toFixed(2) + ' s in, hull ' + ps10.hullHp);
check('by the killer\'s own gun, and seeded', WF.lastPodShot && WF.lastPodShot.by === hunterSpec.id && WF.lastPodShot.at === ps10.id && WF.lastPodShot.gun === Combat.NPC_DRIVER.name &&
      WF.lastPodShot.hit === (WF.roll(G.sys, WF.lastPodShot.label) < WF.lastPodShot.chance), JSON.stringify(WF.lastPodShot));
check('the hit is on the record, for a save', pod10.hullHp === ps10.hullHp);
check('fired on, it makes its last call once', heardN(/Kestrel's pod: the Black Wake is firing on us\. 5 souls aboard\./) === 1,
      (G.msgLog || []).map(function (l) { return l.text; }).filter(function (x) { return /pod/.test(x); }).join(' | '));
var st10 = JSON.stringify(G.standing || {}), w10 = Combat.bountyTotal(G), rep10 = G.crewRep, j10 = G.journal.length, dead10 = pod10.people.slice();
var boom10 = (G.explosions || []).length, wr10 = (G.sys.wrecks || []).length, cans10 = (G.sys.canisters || []).length;
G.pendingReport = null;
for (f10 = 0; f10 < 3000 && G.pods.indexOf(pod10) >= 0; f10++) hunt(1, hunterSpec, pod10);
check('the pod destroyed: everyone aboard is on the roll', G.lost.length === 2 && G.lost[0].ship === 'Kestrel' && G.pods.length === 0, G.lost.length + ' on the roll');
check('and it never called twice', heardN(/is firing on us/) === 1);
var kia = G.journal.slice(j10).filter(function (j) { return /^Killed in action: /.test(j.text); });
check('each by name, with service and where they signed on',
      kia.filter(function (j) { return j.kind === 'crew' && / of the Kestrel\./.test(j.text) && !/passengers/.test(j.text); }).length === 2 &&
      /^Killed in action: Kestrel pilot, pilot of the Kestrel\. 212 days aboard, signed on at Orysh Highport\. /.test(kia[0].text), kia.map(function (j) { return j.text; }).join(' | '));
check('the passengers in one line, by number', kia.filter(function (j) { return /3 passengers of the Kestrel/.test(j.text); }).length === 1 && kia.length === 3);
check('the killer is named', G.lost[0].by === 'Black Wake' && /destroyed by the Black Wake/i.test(G.journal[G.journal.length - 2].text + G.journal[G.journal.length - 1].text));
check('an entry holds who, what, when, where and by whom',
      G.lost[0].name === dead10[0].name && G.lost[0].role === 'pilot' && G.lost[0].rating === 3 && typeof G.lost[0].t === 'number' && G.lost[0].star === homeStar.id &&
      G.lost[0].where === host.name && G.lost[0].served === '212 days aboard, signed on at Orysh Highport' && G.lost[0].signedAt === 'Orysh Highport' &&
      G.lost[0].byId === 'squad-9-0' && G.lost[0].byKind === 'police', JSON.stringify(G.lost[0]));
check('no crime, no standing lost, nothing against your name with crews',
      Combat.bountyTotal(G) === w10 && JSON.stringify(G.standing || {}) === st10 && G.crewRep === rep10 && !G.pendingReport);
check('the passage aboard ended with no penalty', G.doneMissions[passage10.id] === true && !G.missions.some(function (m) { return m.id === passage10.id; }) &&
      JSON.stringify(G.standing || {}) === st10);
check('it was said, once', heardN(/Kestrel's pod is gone\. 5 lost\./) === 1);
check('its ship is out of the sky, marked dead by its killer', podSpecs(pod10.id).length === 0 && ps10.dead === true && ps10.killedBy === hunterSpec && ps10.live === null);
check('an explosion, and nothing spilled: no wreck, no canisters of a boat full of people',
      (G.explosions || []).length === boom10 + 1 && (G.sys.wrecks || []).length === wr10 && (G.sys.canisters || []).length === cans10);
check('the dead do not walk back into a hall', G.lost.every(function (e) { return !Crew.forHire(port, G.t + 400 * 86400).some(function (p) { return p.name === e.name; }); }) &&
      dead10.every(function (p) { return G.handsTaken[p.id] === 1; }) && G.ashore.length === 0);
check('with its pod gone the killer is shooting at you again', WF.aimAt(G.sys, G, hunterSpec, Combat.NPC_DRIVER, G.t) === null && Combat.shootsAtYou(hunterSpec));
var wire10 = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the roll is in the save, whole', wire10.v === 6 && wire10.lost.length === 2 && wire10.lost[0].by === 'Black Wake');
fresh();
Save.restore(G, wire10, { enterSystem: G.enterSystem }); flying(); frames(3);
check('the roll survives a save and a load', G.lost.length === 2 && G.lost[0].by === 'Black Wake' && G.lost[1].name === dead10[1].name);
/* Remembered. */
check('meeting that ship again, it is known', Pod.killerOf(G, { id: 'squad-9-0', name: 'Black Wake', kind: 'police' }).ship === 'Kestrel');
check('under a new id too: a squad is dispatched again under one', Pod.killerOf(G, { id: 'squad-12-0', name: 'Black Wake', kind: 'police' }).ship === 'Kestrel');
check('another ship is not', Pod.killerOf(G, { id: 'x', name: 'Scrag', kind: 'pirate' }) === null);
check('nor a ship of that name and another kind', Pod.killerOf(G, { id: 'y', name: 'Black Wake', kind: 'trader' }) === null);
var hereWas = G.here; G.here = { id: 'not-here' };
var elsewhere10 = Pod.killerOf(G, { id: 'squad-9-0', name: 'Black Wake', kind: 'police' });
G.here = hereWas;
check('nor that id at another star, where ids are made again', elsewhere10 === null);
var roll0 = G.lost.slice();

console.log('\n12. saving it');
/* Each: a hunted pod, its hunter a live hostile ship 8 km off, some frames
 * so the clock is past the loss, then the thing done, then ShipPod.sync
 * looks (it is what main.js calls each frame, and its lines are what
 * main.js says). */
function hunted() {
  goThere(3); frames(2); fresh(); G.pods = [];
  var h = blackWake(), p = lose(true, h, 0);
  T.forget();
  hunt(5, h, p);
  return { h: h, p: p };
}
var c3 = hunted(); c3.h.dead = true;
var said3 = Pod.sync(G, G.sys, G.t, HOOKS);
hunt(1, c3.h, c3.p);
check('kill the hunter in time: the hunt ends that frame and the pod lives',
      c3.p.hunter === null && c3.p.fireAt === null && Pod.specOf(G.sys, c3.p).hullHp === Pod.specOf(G.sys, c3.p).hullMax);
check('and nothing more is said of a ship already said to be destroyed', said3.length === 0 && !T.said(/breaks off from Kestrel's pod|is gone: /));
var c3b = hunted(); c3b.h.dead = true;
G.ship.docked = portId; var said3b = Pod.sync(G, G.sys, G.t, HOOKS); G.ship.docked = null;
check('it ends while you are docked too', c3b.p.hunter === null && said3b.length === 0);
var c4 = hunted(); c4.h.mode = 'breakoff';
var said4 = Pod.sync(G, G.sys, G.t, HOOKS);
check('drive it off: the pod lives', c4.p.hunter === null && said4.length === 1 && /^The Black Wake breaks off from Kestrel's pod$/.test(said4[0]), said4.join(' | '));
check('said once: the next look says nothing', Pod.sync(G, G.sys, G.t, HOOKS).length === 0);
var c4b = hunted(); c4b.h.disabled = 'drive';
check('its drive knocked out: the same', /breaks off from Kestrel's pod/.test(Pod.sync(G, G.sys, G.t, HOOKS).join()) && c4b.p.hunter === null);
var c4c = hunted(); c4c.h.surrendered = true; c4c.h.disabled = 'surrender';
check('struck: the same', /breaks off from Kestrel's pod/.test(Pod.sync(G, G.sys, G.t, HOOKS).join()) && c4c.p.hunter === null);
var c4d = hunted(); c4d.h.hostileToPlayer = false;
check('no longer hostile to you: the same', /breaks off from Kestrel's pod/.test(Pod.sync(G, G.sys, G.t, HOOKS).join()) && c4d.p.hunter === null);
var c5 = hunted();
Combat.damageNpc(G.sys, G, c5.h, 1, G.t, HOOKS);
check('(your hit is after the loss)', c5.h.firedOnByYou > c5.p.t0);
hunt(1, c5.h, c5.p);
check('hit it yourself and it turns back on you', c5.p.hunter === null && T.said(/The Black Wake breaks off from Kestrel's pod/) && Combat.shootsAtYou(c5.h));
var c5x = hunted(); c5x.h.firedOnByYou = c5x.p.t0 - 5;
check('a hit of yours from before the loss is not drawing its fire now', Pod.sync(G, G.sys, G.t, HOOKS).length === 0 && c5x.p.hunter === c5x.h.id);
var c5b = hunted();
var sKes = { id: 'wing|fake', follower: true, kind: 'trader', name: 'Merlin', live: { pos: V.clone(G.ship.pos), vel: V.clone(G.ship.vel) } };
Combat.damageNpc(G.sys, G, c5b.h, 1, G.t, HOOKS, null, null, sKes);
check('(the hunter remembers a ship of yours hit it)', c5b.h.lastHitBy === sKes && c5b.h.lastHitAt > c5b.p.t0);
check('a hit from a ship on your wing draws its fire as yours does', /breaks off from Kestrel's pod/.test(Pod.sync(G, G.sys, G.t, HOOKS).join()) && c5b.p.hunter === null);
var c5y = hunted(), stranger = ship('s-other', 'pirate', 'outlaw', 'Scrag', 30);
Combat.damageNpc(G.sys, G, c5y.h, 1, G.t, HOOKS, null, null, stranger);
check('a stranger\'s hit on it is not yours: the hunt goes on', Pod.sync(G, G.sys, G.t, HOOKS).length === 0 && c5y.p.hunter === c5y.h.id);
var c5c = hunted();
G.sys.patrols.splice(G.sys.patrols.indexOf(c5c.h), 1); G.sys._ships = null;
T.forget();
for (var g10 = 0; g10 < 60; g10++) hunt(1, null, c5c.p);
check('the hunter gone from this sky: the hunt is dropped, and said once',
      c5c.p.hunter === null && heardN(/The Black Wake is gone: Kestrel's pod is left alone/) === 1,
      (G.msgLog || []).map(function (l) { return l.text; }).filter(function (x) { return /pod/.test(x); }).join(' | '));
var c5e = hunted(); c5e.h.live = null;
check('asleep on its rail is not in this sky either', /is gone: Kestrel's pod is left alone/.test(Pod.sync(G, G.sys, G.t, HOOKS).join()) && c5e.p.hunter === null);
var c5f = hunted(); c5f.h.name = 'Gull Reach';
check('nor is another ship that has been given the hunter\'s id', /is gone: Kestrel's pod is left alone/.test(Pod.sync(G, G.sys, G.t, HOOKS).join()) && c5f.p.hunter === null);
/* Range. */
var c5d = hunted();
while (G.t < c5d.p.fireAt + 0.1) hunt(1, c5d.h, c5d.p, Combat.NPC_DRIVER.range + 5);
c5d.h.coolUntil = G.t + 1e6;                            // its gun held cold: this is about where it aims
hunt(1, c5d.h, c5d.p, Combat.NPC_DRIVER.range + 5);
check('(past its hour, the pod is its to fire on)', Pod.huntedBy(G.sys, G, c5d.h, G.t) === Pod.specOf(G.sys, c5d.p));
check('a hunter out of range of the pod goes on shooting at you',
      WF.aimAt(G.sys, G, c5d.h, Combat.NPC_DRIVER, G.t) === null && Combat.shootsAtYou(c5d.h) && c5d.p.hunter === c5d.h.id);
hunt(1, c5d.h, c5d.p, 8);
check('in range it aims at the pod', WF.aimAt(G.sys, G, c5d.h, Combat.NPC_DRIVER, G.t) === Pod.specOf(G.sys, c5d.p));
check('another ship does not', WF.aimAt(G.sys, G, stranger, Combat.NPC_GUN, G.t) === null);
/* Docked or landed, no NPC fires at anything. */
c5d.h.coolUntil = 0;
var hp5d = Pod.specOf(G.sys, c5d.p).hullHp;
G.ship.docked = portId; Combat.updateNpcFire(G.sys, G, G.t, 0.016, HOOKS); G.ship.docked = null;
check('while you are docked it does not fire on the pod', Pod.specOf(G.sys, c5d.p).hullHp === hp5d && !c5d.p.called);
/* Nobody hunts it. */
goThere(3); frames(2); fresh(); G.pods = [];
var pirK = ship('k-pir', 'pirate', 'outlaw', 'Scrag', 8); pirK.hostileToPlayer = true;
var pod6 = lose(false, pirK, 0);
for (var u10 = 0; u10 < Math.ceil(Pod.LINEUP_S / 0.016) + 600; u10++) hunt(1, pirK, pod6);
check('a pod nobody hunts is never fired on', G.t > pod6.t0 + Pod.LINEUP_S && Pod.specOf(G.sys, pod6).hullHp === Pod.specOf(G.sys, pod6).hullMax && !pod6.called && pod6.hunter === null);
/* A save and a load. The save holds the draw; the loaded sky has no such hunter in it. */
var c7 = hunted(), wire7 = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save holds the draw as it was made', wire7.pods[0].hunter === c7.p.hunter && wire7.pods[0].fireAt === c7.p.fireAt && wire7.pods[0].hunter === 'squad-9-0');
fresh();
Save.restore(G, wire7, { enterSystem: G.enterSystem }); flying(); frames(1);
var pod7 = G.pods[0];
for (var l10 = 0; l10 < Math.ceil(Pod.LINEUP_S / 0.016) + 600; l10++) hunt(1, null, pod7);
check('loaded, the hunter is not in the sky: the hunt is dropped, never drawn again, and the pod is not fired on',
      G.pods.length === 1 && pod7.hunter === null && pod7.fireAt === null && G.t > wire7.pods[0].fireAt &&
      Pod.specOf(G.sys, pod7).hullHp === Pod.specOf(G.sys, pod7).hullMax && !pod7.called);
check('the roll was in that save too', G.lost.length === roll0.length);
Pod.remove(G, pod7); fresh();
/* An orbit rounder than its elements can say (found by the line-up
 * measurement, 2026-12-28): under 1e-9 eccentric kepler.js gives the
 * orbit no periapsis, and the pod came out up to 1.4 km from the ship. */
deepSpace();
(function () {
  var star = (G.sys.stars || [G.sys.root])[0], hs = Sim.bodyState(star, G.sys, G.t);
  var r = V.sub(G.ship.pos, hs.pos), R = V.len(r), h = V.cross(r, V.sub(G.ship.vel, hs.vel));
  var along = V.norm(V.cross(h, r));
  var at9 = { pos: V.clone(G.ship.pos), vel: V.add(hs.vel, V.scale(along, Math.sqrt(star.mu / R) * (1 - 4.5e-10))) };
  var e9 = global.Kepler.elementsFromState(r, V.sub(at9.vel, hs.vel), star.mu).e;
  var rec9 = park('talon', 'Round');
  var p9 = Pod.cast(G, G.sys, rec9, at9, null, G.t, HOOKS), s9 = Pod.state(p9, G.sys, G.t);
  check('(an orbit under 1e-9 eccentric, and not exactly round)', e9 < 1e-9 && e9 > 1e-10, e9);
  check('on an orbit too round for its elements the pod still starts where she was, to 200 m, going her way',
        V.dist(s9.pos, at9.pos) < 0.2 && V.len(V.sub(s9.vel, at9.vel)) < 1e-4, (V.dist(s9.pos, at9.pos) * 1000).toFixed(1) + ' m');
  Pod.remove(G, p9); Fleet.remove(G, rec9.id);
})();

/* ---- 14. what the review of the finished stage found in the pod ------------
 * (2026-12-28). Five things, each flown by the review as a script and
 * each turned into checks here: the pod's velocity on a path that is not
 * a closed orbit, wages across a loss and a pickup, a passage in a pod
 * signed a second time, rescued passengers who left at once, and the
 * hands of a lost ship who were down at an outpost. */
console.log('\n14. her velocity on any path, wages once, passages in a pod, hands at an outpost');
(function () {
  var Out = global.Outside;
  fresh(); G.pods = G.pods || [];
  G.ship.credits = 500000;
  /* Her path under the host's pull alone, stepped by hand (RK4, 0.05 s):
   * nothing of shippod.js or kepler.js is in it. */
  function coast(rel, vel, mu, sec) {
    function acc(r) { var d = V.len(r); return V.scale(r, -mu / (d * d * d)); }
    var h = 0.05, n = Math.round(sec / h), r = V.clone(rel), v = V.clone(vel);
    for (var i = 0; i < n; i++) {
      var k1v = acc(r), k1r = v;
      var k2v = acc(V.addScaled(r, k1r, h / 2)), k2r = V.addScaled(v, k1v, h / 2);
      var k3v = acc(V.addScaled(r, k2r, h / 2)), k3r = V.addScaled(v, k2v, h / 2);
      var k4v = acc(V.addScaled(r, k3r, h)), k4r = V.addScaled(v, k3v, h);
      r = V.addScaled(r, V.add(V.add(k1r, V.scale(k2r, 2)), V.add(V.scale(k3r, 2), k4r)), h / 6);
      v = V.addScaled(v, V.add(V.add(k1v, V.scale(k2v, 2)), V.add(V.scale(k3v, 2), k4v)), h / 6);
    }
    return { pos: r, vel: v };
  }
  /* A. THE POD KEEPS THE VELOCITY SHE HAD (review/s2.js). */
  goThere(); frames(2);
  [1.0, 1.2, 1.45, 2.0, 5.0].forEach(function (k, i) {
    var rec = park('talon', 'Path' + i);
    place();
    var hs = Sim.bodyState(host, G.sys, G.t), vc = Math.sqrt(host.mu / hostR);
    var lostAt = { pos: V.clone(at.pos), vel: V.add(hs.vel, { x: 0.3 * vc * (k > 1 ? 1 : 0), y: k * vc, z: 0 }) };
    var t0 = G.t;
    Fleet.remove(G, rec.id);
    var p = Pod.cast(G, G.sys, rec, lostAt, null, t0, HOOKS);
    var st = Pod.state(p, G.sys, t0), st10 = Pod.state(p, G.sys, t0 + 10), st60 = Pod.state(p, G.sys, t0 + 60);
    var hs10 = Sim.bodyState(host, G.sys, t0 + 10), hs60 = Sim.bodyState(host, G.sys, t0 + 60);
    var rel0 = V.sub(lostAt.pos, hs.pos), vel0 = V.sub(lostAt.vel, hs.vel);
    var w10 = coast(rel0, vel0, host.mu, 10), w60 = coast(rel0, vel0, host.mu, 60);
    var open = 0.5 * V.dot(vel0, vel0) - host.mu / hostR >= 0;
    check('at ' + k + ' times circular speed (' + (open ? 'an open path' : 'a closed one') + ') the pod starts where she was, at her velocity',
          V.dist(st.pos, lostAt.pos) < 0.01 && V.dist(st.vel, lostAt.vel) < 1e-6,
          (V.dist(st.pos, lostAt.pos) * 1000).toFixed(2) + ' m, ' + (V.dist(st.vel, lostAt.vel) * 1000).toFixed(6) + ' m/s');
    check('   and is on her path 10 s and 60 s on, not thrown off it',
          V.dist(V.sub(st10.pos, hs10.pos), w10.pos) < 0.01 && V.dist(V.sub(st60.pos, hs60.pos), w60.pos) < 0.05 &&
          V.dist(V.sub(st60.vel, hs60.vel), w60.vel) < 1e-4,
          (V.dist(V.sub(st10.pos, hs10.pos), w10.pos) * 1000).toFixed(1) + ' m at 10 s, ' + (V.dist(V.sub(st60.pos, hs60.pos), w60.pos) * 1000).toFixed(1) + ' m at 60 s');
    check('   and its record is plain data that survives a save', JSON.stringify(Pod.state(JSON.parse(JSON.stringify(p)), G.sys, t0 + 10)) === JSON.stringify(st10));
    if (open) {
      /* It does not ride an open path for ever: it is settled on an orbit
       * it can keep, by the candle outside.js burns for a hand adrift at
       * the latest, and where it is then is where the path had taken it. */
      var until = p.free && p.free.until;
      check('   an open path has an hour it ends at, no later than twelve hours on', typeof until === 'number' && until > t0 && until <= t0 + Out.O2_SECONDS + 1e-6,
            until !== undefined ? ((until - t0) / 3600).toFixed(2) + ' h' : 'no hour');
      var before = Pod.state(JSON.parse(JSON.stringify(p)), G.sys, until - 1e-3);
      var after = Pod.state(p, G.sys, until + 1e-3);
      check('   after it the pod rides a closed orbit from where the path had taken it', !p.free && p.el.e < 1 && p.el.a > 0 && !!after &&
            V.dist(after.pos, before.pos) < 1, after ? V.dist(after.pos, before.pos).toFixed(3) + ' km apart, e ' + p.el.e.toFixed(4) : 'no place');
      var later = Pod.state(p, G.sys, until + 30 * 86400);
      check('   and a month on it still has a place', !!later && isFinite(later.pos.x) && isFinite(later.vel.x));
    } else {
      check('   a closed orbit she could keep is kept as it is, with no hour to end at', p.free === undefined);
    }
    Pod.remove(G, p);
  });
  /* Flown: you beside her on an escaping pass, the pod in the sky. */
  (function () {
    var rec = park('talon', 'Pass');
    place();
    var hs = Sim.bodyState(host, G.sys, G.t), vc = Math.sqrt(host.mu / hostR);
    var vel = V.add(hs.vel, { x: 0.3 * vc, y: 2 * vc, z: 0 });
    G.ship.pos = V.add(at.pos, { x: 0, y: 0, z: 2 }); G.ship.vel = V.clone(vel); flying(); G.ship.thrust = V.zero();
    frames(2);
    Fleet.remove(G, rec.id);
    var p = Pod.cast(G, G.sys, rec, { pos: V.addScaled(G.ship.pos, { x: 0, y: 0, z: 1 }, -2), vel: V.clone(G.ship.vel) }, null, G.t, HOOKS);
    frames(200, 50);
    var sp = Pod.specOf(G.sys, p);
    check('flown past a world at twice circular speed, the pod is still beside you ten seconds on', !!sp && V.dist(sp.live.pos, G.ship.pos) < 3 &&
          V.dist(sp.live.vel, G.ship.vel) < 0.01, sp ? V.dist(sp.live.pos, G.ship.pos).toFixed(3) + ' km, ' + (V.dist(sp.live.vel, G.ship.vel) * 1000).toFixed(2) + ' m/s' : 'no pod');
    Pod.remove(G, p);
  })();

  /* B. EACH DAY IS PAID FOR ONCE (review/s1.js). Totalled in credits
   * across the loss, the pickup and the next desk. */
  function wages(label, name, herOffset, pickupDays) {
    var s = G.ship, DAYS = 86400;
    var me = hand('Me' + name, 'engineer', 3); me.wage = 100;
    var crewWas = s.crew; s.crew = [me];
    var rec = park('talon', name);
    rec.crew.forEach(function (q) { q.wage = 100; });
    var t0 = G.t;
    s.wagesTo = t0; rec.wagesTo = t0 + herOffset;
    var c0 = s.credits;
    G.t += 10 * DAYS; goThere(); G.ship.thrust = V.zero();
    Fleet.remove(G, rec.id);
    var p = Pod.cast(G, G.sys, rec, place(), null, G.t, HOOKS);
    var atLoss = c0 - s.credits;
    G.t += pickupDays * DAYS;
    T.forget();
    Pod.recover(G, p, G.t, { say: say, sound: noop });
    var atPickup = c0 - atLoss - s.credits, saidPay = (G.msgLog || []).map(function (l) { return String(l.text); }).filter(function (x) { return /\bpa(y|id|ys)\b|wages/i.test(x); });
    var desk = t0 + (11 + pickupDays) * DAYS + 3600;
    /* The desk settles your other ships too; they are put aside so the
     * total is these three people's and nobody else's. */
    var fleetWas = G.fleet; G.fleet = [];
    var lines = Fleet.settle(G, desk);
    G.fleet = fleetWas;
    var total = c0 - s.credits;
    /* Fair: you from your last desk to the day this desk pays to; each of
     * hers from the day she was last paid to that same day. */
    var fair = 100 * (s.wagesTo - t0) / DAYS + 2 * 100 * (s.wagesTo - (t0 + herOffset)) / DAYS;
    check(label + ': the three of you cost what the days were worth, once', Math.abs(total - fair) <= 1,
          total + ' cr charged (' + atLoss + ' at the loss, ' + atPickup + ' at the pickup, ' + (total - atLoss - atPickup) + ' at the desk) against ' + fair.toFixed(0) + ' fair');
    check(label + ': and the desk charged all three for the days since your last desk', lines.some(function (l) { return /^Wages \d+ cr/.test(l) && /3 aboard/.test(l); }), lines.join(' | '));
    check(label + ': money that moved at the pickup was said, with why', atPickup === 0 ? saidPay.length === 0 : saidPay.length === 1 && /your (own )?crew|last desk/.test(saidPay[0]),
          saidPay.join(' | ') || 'nothing moved, nothing said');
    s.crew = crewWas;
    return { total: total, fair: fair };
  }
  wages('same clock, picked up at once', 'Ibis', 0, 0);
  wages('picked up three days on', 'Heron', 0, 3);
  wages('her clock half a day behind yours', 'Crane', -43200, 2);
  wages('her clock half a day ahead of yours', 'Stork', 43200, 0);

  /* C. A PASSAGE RIDING IN A POD IS STILL TAKEN (review/s3.js). */
  seats(8); G.ship.passengers = 0;
  var offer = { id: 't-offer-14', type: 'passage', cid: null, tonnes: 0, souls: 3, from: port.id, fromName: port.name, toPortId: port.id, toName: port.name,
                faction: port.faction || null, pay: 1000, deadline: G.t + 30 * 86400, text: '3 to somewhere', core: '3 aboard' };
  var a1 = Missions.accept(G, offer, HOOKS);
  check('(the offer is signed, 3 aboard you)', a1 && a1.ok !== false && G.ship.passengers === 3 && Missions.alreadyHave(G, offer.id), JSON.stringify(a1).slice(0, 80));
  var lark = park('talon', 'Lark');
  var mine = G.missions.filter(function (m) { return m.id === offer.id; })[0];
  mine.carrier = lark.id; G.ship.passengers -= 3; lark.passengers = 3;
  goThere(); G.ship.thrust = V.zero();
  Fleet.remove(G, lark.id);
  var podL = Pod.cast(G, G.sys, lark, place(), null, G.t, HOOKS);
  check('(she is lost and the passage rides in her pod, off your books)', podL.passages.length === 1 && !G.missions.some(function (m) { return m.id === offer.id; }));
  check('the board still counts it as taken', !!Missions.alreadyHave(G, offer.id));
  var a2 = Missions.accept(G, offer, HOOKS);
  check('it cannot be signed a second time, and the refusal says why', a2 && a2.ok === false && /already taken/.test(a2.why) && G.ship.passengers === 0, JSON.stringify(a2));
  Pod.recover(G, podL, G.t, HOOKS);
  check('taken aboard: 3 people under one contract, as there always were', G.ship.passengers === 3 && G.missions.filter(function (m) { return m.id === offer.id; }).length === 1,
        G.ship.passengers + ' aboard, ' + G.missions.filter(function (m) { return m.id === offer.id; }).length + ' contracts');
  check('and still taken afterwards', !!Missions.alreadyHave(G, offer.id));
  G.pods.push({ id: 'pod|odd', star: 'elsewhere', passages: [null, 'x', { id: 't-odd' }] }, null, 'x');
  check('a pod of the wrong shape does not stop the board asking', Missions.alreadyHave(G, 't-odd') === true && !Missions.alreadyHave(G, 't-nobody'));
  G.pods = G.pods.filter(function (q) { return q && typeof q === 'object' && q.id !== 'pod|odd'; });
  G.missions = G.missions.filter(function (m) { return m.id !== offer.id; }); G.ship.passengers = 0;
  G.ship.crew = G.ship.crew.filter(function (q) { return !/^Lark /.test(q.name); });

  /* D. THEIR DEADLINE DOES NOT RUN WHILE THEY ARE IN THE POD (review/s6.js). */
  var fac = port.faction || null;
  var teal = park('talon', 'Teal'); teal.passengers = 3;
  var due = G.t + 2 * 86400;
  var mT = { id: 't-pass-14', type: 'passage', cid: null, tonnes: 0, souls: 3, from: port.id, fromName: port.name, toPortId: port.id, toName: port.name, faction: fac,
             pay: 1000, deadline: due, text: '3 to ' + port.name, core: '3 aboard', carrier: teal.id };
  G.missions.push(mT);
  deepSpace(); G.ship.thrust = V.zero();
  Fleet.remove(G, teal.id);
  var tLoss = G.t;
  var podT = Pod.cast(G, G.sys, teal, { pos: V.clone(G.ship.pos), vel: V.clone(G.ship.vel) }, null, G.t, HOOKS);
  var stand0 = Missions.standing(G, fac);
  G.t += 8 * 86400;
  T.forget();
  Missions.update(G, G.t, { say: say, sound: noop });
  check('(eight days on, two past the day they were due and their patience: nothing is said while they sit in the pod)', !T.said(/PASSAGE/));
  Pod.recover(G, podT, G.t, { say: say, sound: noop });
  check('(they are taken aboard)', G.ship.passengers === 3 && G.missions.indexOf(mT) >= 0);
  check('their deadline has moved on by the time they spent in the pod', Math.abs(mT.deadline - (due + (G.t - tLoss))) < 1e-6, ((mT.deadline - due) / 86400).toFixed(2) + ' days on');
  Missions.update(G, G.t, { say: say, sound: noop });
  check('so they do not give up and get off the moment they are rescued', G.ship.passengers === 3 && G.missions.indexOf(mT) >= 0 && !T.said(/PASSAGE ABANDONED/) &&
        Missions.standing(G, fac) === stand0, G.ship.passengers + ' aboard, standing ' + stand0 + ' to ' + Missions.standing(G, fac));
  G.t += 2 * 86400 + 4 * 86400 + 60;
  Missions.update(G, G.t, { say: say, sound: noop });
  check('the clock runs again once they are aboard: two days and their patience later they do', G.missions.indexOf(mT) < 0 && T.said(/PASSAGE ABANDONED/));
  G.ship.passengers = 0;
  G.ship.crew = G.ship.crew.filter(function (q) { return !/^Teal /.test(q.name); });

  /* E. HER HANDS DOWN AT AN OUTPOST (review/s7.js), through the loss
   * itself: WingFight.lost with her live ship. */
  var W = global.WingFight;
  var rook = park('talon', 'Rook');
  var eng = hand('Rook', 'engineer', 3); eng.out = 'outpost'; eng.outpost = 'op-world-14'; eng.wage = 100;
  (G.handsTaken = G.handsTaken || {})[eng.id] = 1;
  rook.crew.push(eng);
  rook.wagesTo = G.t - 3 * 86400;
  var spR = { id: 'wing|' + rook.id, follower: true, fleetId: rook.id, name: 'Rook', size: 0.03, hullHp: 0,
              live: { pos: V.addScaled(G.ship.pos, { x: 0, y: 0, z: 1 }, 2), vel: V.clone(G.ship.vel) } };
  check('(her record is found from her ship in the sky)', W.recOf(G, spR) === rook);
  var mineN = G.ship.crew.length, crR = G.ship.credits;
  W.lost(G.sys, G, spR, null, G.t, HOOKS);
  var podR = Pod.byId(G, 'pod|' + rook.id);
  function has(list, id) { return (list || []).some(function (q) { return q && (q.person || q).id === id; }); }
  check('(she is lost: out of the fleet, her pod away with the two who were aboard)', !Fleet.byId(G, rook.id) && !!podR && podR.people.length === 2 && !has(podR.people, eng.id));
  check('the hand at the outpost is on your books, still down there', has(G.ship.crew, eng.id) && G.ship.crew.length === mineN + 1 &&
        G.ship.crew.filter(function (q) { return q.id === eng.id; })[0].out === 'outpost' && G.ship.crew.filter(function (q) { return q.id === eng.id; })[0].outpost === 'op-world-14');
  check('once, and nowhere else', G.ship.crew.filter(function (q) { return q.id === eng.id; }).length === 1 && !has(G.ashore, eng.id) &&
        !(G.lost || []).some(function (e) { return e.name === eng.name; }) && G.handsTaken[eng.id] === 1);
  check('and was paid to the loss with the rest of her crew', crR - G.ship.credits === Crew.payrollDue(rook.crew, G.t - 3 * 86400, G.t).cr && crR - G.ship.credits > 300,
        (crR - G.ship.credits) + ' cr');
  check('she is not counted as standing a watch on your ship', Crew.present(G.ship).every(function (q) { return q.id !== eng.id; }));
  Pod.remove(G, podR);
  G.ship.crew = G.ship.crew.filter(function (q) { return q.id !== eng.id; });
})();

/* ---- 13. a damaged save (2026-12-28, the review of the finished stage) ------
 *
 * A save file is untrusted input. The review loaded saves whose pods,
 * landed people, roll and shot count were the wrong shape and found the
 * frame thrown away on every tick, the same two people landed again each
 * frame until the save had grown fifteenfold, and the crew page of a port
 * thrown on every draw. Each of those saves is loaded here and played.
 * Two defences are checked apart: Save.restore drops or mends the record,
 * and the readers do not trust it either (the records are pushed straight
 * onto G, as a later bug or an older build could leave them). */
console.log('\n13. a damaged save is mended or dropped, and never stops the frame');
(function () {
  var base = JSON.parse(baseSave), star = base.here && base.here.id !== undefined ? base.here.id : homeStar.id;
  function load(change) {
    var d = JSON.parse(baseSave); change(d);
    Save.restore(G, JSON.parse(JSON.stringify(d)), { enterSystem: G.enterSystem });
    G.title = null; G.menu = null; G.paused = false; G.tutorial = null;
  }
  /* What the frame loop caught and printed, and what it threw outright. */
  function quiet(fn) {
    var errs = [], ce = console.error;
    console.error = function (e) { errs.push(String(e && e.message || e)); };
    try { fn(); } catch (e) { errs.push('THREW ' + (e && e.message)); } finally { console.error = ce; }
    return errs;
  }
  function play(n) { return quiet(function () { for (var i = 0; i < n; i++) H.frame(50); }); }
  function undock() { if (G.ship.docked) Sim.undockShip(G.ship, G.sys, G.t, 0.003); G.market = null; }
  var goodEl = { a: 1e6, e: 0, inc: 0, lan: 0, argp: 0, m0: 0 };
  var who = function () { return [Crew.carry(hand('Wren', 'pilot', 3)), Crew.carry(hand('Wren', 'gunner', 2))]; };

  /* A. A pod with no orbit, at the star you are at (review/dmg.js, dmg2.js A). */
  var noOrbit = [{ id: 'pod|a', star: star, ship: 'X', people: [] }, { star: star }, { id: 'pod|b', star: star, ship: 'X', el: null },
                 { id: 'pod|c', star: star, ship: 'X', el: { a: null, e: null, inc: null, lan: null, argp: null, m0: null } },
                 { id: 'pod|d', star: star, ship: 'X', el: { a: -5, e: 3, inc: 0, lan: 0, argp: 0, m0: 0 } },
                 { id: 'pod|e', star: star, ship: 'X', el: 'round' }, 'a pod', null, 7];
  load(function (d) { d.pods = noOrbit; });
  check('a pod with no orbit it can ride is not restored', G.pods.length === 0, G.pods.length + ' kept');
  undock();
  var errsA = play(40);
  check('and the save plays: no frame is thrown away', errsA.length === 0, errsA[0]);
  /* The readers, with the same records put straight onto G. */
  noOrbit.forEach(function (p) { G.pods.push(p && typeof p === 'object' ? JSON.parse(JSON.stringify(p)) : p); });
  var errsA2 = quiet(function () {
    Pod.sync(G, G.sys, G.t, HOOKS); Pod.step(G, G.sys, G.t, HOOKS); Pod.tick(G, G.t, HOOKS);
    G.pods.forEach(function (p) { if (p && typeof p === 'object') { Pod.state(p, G.sys, G.t); Pod.rowWords(p, G.t); Pod.tenderSeconds(G.sys, p, G.t); } });
  });
  check('a reader handed such a record answers nothing and does not throw', errsA2.length === 0, errsA2[0]);
  check('no ship is put in the sky for it', !G.sys.patrols.some(function (o) { return o.pod; }));
  var errsA3 = play(20);
  check('and the frames go on with it in the book', errsA3.length === 0, errsA3[0]);
  G.pods = [];

  /* B. A pod at another star, its tender due, whose lists are the wrong
   * shape (review/dmg2.js B, dmg.js). */
  [['passages holding a null', { people: who(), passengers: 2, passages: [null] }, 2],
   ['passages a string', { people: who(), passengers: 2, passages: 'zz' }, 2],
   ['people a string', { people: 'abc', passengers: 0, passages: [] }, 0],
   ['people a number', { people: 5, passengers: 0, passages: [] }, 0],
   ['people holding a null and a nameless one', { people: [null, { id: 'q' }, 'bob'].concat(who()), passengers: 0, passages: [] }, 2]
  ].forEach(function (c) {
    load(function (d) {
      var p = { id: 'pod|y', star: 'elsewhere', ship: 'Wren', el: goodEl, port: 'p', portName: 'P', tenderAt: 0, wagesTo: 0 };
      Object.keys(c[1]).forEach(function (k) { p[k] = c[1][k]; });
      d.pods = [p]; d.ashore = [];
    });
    var size0 = JSON.stringify(Save.snapshot(G)).length;
    var errs = play(60);
    check(c[0] + ': the tender lands them once and the pod is done', errs.length === 0 && G.pods.length === 0 && G.ashore.length === c[2],
          errs.length + ' thrown, ' + G.ashore.length + ' ashore, ' + G.pods.length + ' pods' + (errs[0] ? ', ' + errs[0] : ''));
    check(c[0] + ': the save does not grow', JSON.stringify(Save.snapshot(G)).length < size0 + 2000, JSON.stringify(Save.snapshot(G)).length + ' against ' + size0);
  });
  /* The reader alone: the same pod put straight onto G, and something
   * inside the landing made to throw. The pod is out of the book before
   * anything that can fail, so nobody is landed twice. */
  load(function (d) { d.pods = []; d.ashore = []; });
  var raw = { id: 'pod|z', star: 'elsewhere', ship: 'Wren', el: goodEl, port: 'p', portName: 'P', tenderAt: 0, wagesTo: 0,
              people: [null, 'bob'].concat(who()), passengers: 2, passages: [null, 'zz', { id: 'pz', type: 'passage', souls: 2 }] };
  G.pods.push(raw);
  var errsB = quiet(function () { Pod.tick(G, G.t, HOOKS); Pod.tick(G, G.t, HOOKS); });
  check('land() itself reads only what is a person and a passage', errsB.length === 0 && G.ashore.length === 2 && G.pods.length === 0,
        errsB[0] || G.ashore.length + ' ashore');
  var endQ = Missions.endQuietly; G.ashore = []; raw.people = who(); raw.passages = [{ id: 'pz2', type: 'passage', souls: 2 }]; G.pods.push(raw);
  Missions.endQuietly = function () { throw new Error('test: a landing that fails part way'); };
  var errsB2 = quiet(function () { for (var i = 0; i < 5; i++) { try { Pod.tick(G, G.t, HOOKS); } catch (e) { /* the frame's guard */ } } });
  Missions.endQuietly = endQ;
  check('a landing that fails part way is not begun again: nobody is landed twice', G.pods.length === 0 && G.ashore.length === 2, G.ashore.length + ' ashore, ' + G.pods.length + ' pods');
  /* The same lists, read when you come alongside and when it is destroyed. */
  var raw2 = { id: 'pod|w', star: G.here.id, ship: 'Wren', el: goodEl, host: host.id, people: [null, 'bob'].concat(who()), passengers: 'many', passages: [null, 5] };
  G.pods = [raw2]; G.ashore = [];
  var crewN = G.ship.crew.length;
  var errsB3 = quiet(function () { Pod.recover(G, raw2, G.t, HOOKS); });
  check('taking such a pod aboard brings the two people it really holds', errsB3.length === 0 && G.ship.crew.length === crewN + 2 && G.pods.length === 0, errsB3[0]);
  G.ship.crew = G.ship.crew.slice(0, crewN);
  var raw3 = JSON.parse(JSON.stringify(raw2)); raw3.people = [null, 'bob'].concat(who()); raw3.passengers = 'many'; G.pods = [raw3];
  var lost0 = (G.lost || []).length;
  var errsB4 = quiet(function () { Pod.destroyed(G, G.sys, raw3, null, G.t, HOOKS); });
  check('and destroying it puts those two on the roll', errsB4.length === 0 && G.lost.length === lost0 + 2 && G.pods.length === 0, errsB4[0]);

  /* C. Somebody landed who is not a person (review/dmg2.js C, ver/ds3.js). */
  var docked = base.ship && base.ship.docked;
  var bad = [{ person: { id: 'z', name: 'Zed' }, port: docked, star: star, t: 0 }, { person: 'bob', port: docked, star: star, t: 0 },
             { person: { id: 'y', name: 'Yan', role: 'emperor', rating: 3 }, port: docked, star: star, t: 0 },
             { person: { id: 'x', name: 'Xi', role: 'pilot', rating: 'high' }, port: docked, star: star, t: 0 }, { port: docked, star: star }];
  var good = { person: Crew.carry(hand('Wren', 'engineer', 3)), port: docked, star: star, t: 0 };
  good.person.junk = { a: 1 };
  load(function (d) { d.ashore = bad.concat([good]); });
  check('(the career loads docked at the home port)', !!G.ship.docked && G.ship.docked === docked);
  check('only a real person is restored to a port\'s list', G.ashore.length === 1 && G.ashore[0].person.name === 'Wren engineer', G.ashore.length + ' kept');
  check('with a person\'s fields and nothing else', G.ashore[0].person.junk === undefined && G.ashore[0].person.role === 'engineer');
  /* The crew hall is a tab of the yard's window (2026-12-31); it was the
   * lower half of the F5 status tab. */
  function crewPage() {
    G.closeYard(); G.panel = 0; G.openYard('crew');
    return play(4);
  }
  var hallN = Crew.forHire(G.sys.byId[docked], G.t).length;
  var errsC = crewPage();
  check('the crew page of that port draws', errsC.length === 0, errsC[0]);
  bad.forEach(function (b) { G.ashore.push(JSON.parse(JSON.stringify(b))); });
  var hall = Crew.forHire(G.sys.byId[docked], G.t);
  check('the hiring list itself offers nobody who is not a person', hall.length === hallN && hall.every(function (p) { return p && typeof p === 'object' && !!Crew.ROLES[p.role] && typeof p.name === 'string'; }),
        hall.length + ' against ' + hallN);
  var errsC2 = crewPage();
  check('and the crew page draws with them on G', errsC2.length === 0, errsC2[0]);
  check('(and it was the yard\'s CREW tab that drew)', !!G.yard && G.yardTab === 'crew');
  G.closeYard(); G.panel = 0;

  /* The roll. */
  load(function (d) { d.lost = [null, 'x', 4, { role: 'pilot' }, { name: { a: 1 }, ship: 'S' }, { name: 'Ada', role: 5, ship: null, by: { x: 1 }, t: 'then', junk: [1, 2, 3] },
                                { name: 'Bo', role: 'gunner', ship: 'Kestrel', by: 'Black Wake', byId: 's1', byKind: 'police', star: star, t: 5, where: 'Orysh', served: '3 days aboard', signedAt: 'Orysh Highport' }]; });
  check('the roll keeps who has a name, as plain words', G.lost.length === 2 && G.lost[0].name === 'Ada' && G.lost[0].junk === undefined &&
        typeof G.lost[0].role === 'string' && typeof G.lost[0].ship === 'string' && G.lost[0].by === null && G.lost[0].t === 0 &&
        G.lost[1].by === 'Black Wake' && G.lost[1].served === '3 days aboard' && G.lost[1].byId === 's1', JSON.stringify(G.lost[0]));
  G.lost.push(null, 'x', { name: 7 });
  var errsL = quiet(function () { Pod.rollLines(G, 40, 30, function (t) { return [t]; }); Pod.killerOf(G, { id: 's1', name: 'Black Wake', kind: 'police' }); });
  check('and the roll\'s readers pass over what is not an entry', errsL.length === 0, errsL[0]);

  /* The frame's own guard (main.js): a fault in the pods' code costs the
   * pods their turn and nothing else. */
  load(function (d) { d.pods = []; });
  undock(); play(2);
  var Ag = global.Aggression, agUpdate = Ag.update, agCalls = 0, saved = { sync: Pod.sync, tick: Pod.tick, step: Pod.step };
  Ag.update = function () { agCalls++; return agUpdate.apply(this, arguments); };
  ['sync', 'tick', 'step'].forEach(function (k) { Pod[k] = function () { throw new Error('test: ShipPod.' + k + ' fails'); }; });
  var errsG = play(5);
  Ag.update = agUpdate; Pod.sync = saved.sync; Pod.tick = saved.tick; Pod.step = saved.step;
  check('a throw inside the pods\' turn does not cost the rest of the frame', agCalls === 5, agCalls + ' of 5 frames reached the ships\' own turn');
  check('and it is reported, not swallowed', errsG.length > 0 && /ShipPod/.test(errsG.join()), errsG.length + ' reported');

  /* D. Her count of shots (review/ver/ds5.js), in a process of its own so
   * this file's clock does not move her seeded draws. This is the reader
   * (wingfight.js fire); what Save.restore makes of the same values is in
   * test/saveroundtrip.test.js. */
  var child = [
    "var S = require(" + JSON.stringify(require('path').join(__dirname, 'wingfight-scenario.js')) + "), B = S.boot(), G = B.G, out = {};",
    "var RNG = global.RNG, fk = RNG.prototype.fork, labels = [];",
    "RNG.prototype.fork = function (l) { if (/^wing-gun\\|/.test(String(l))) labels.push(String(l)); return fk.apply(this, arguments); };",
    "function fight(val) {",
    "  B.fresh(); labels = [];",
    "  B.kes.shots = val;                 /* the reader, handed the damaged value itself */",
    "  var pir = B.ship('s-pir-' + String(val).length + labels.length, 'pirate', 'outlaw', 'Scrag', 6);",
    "  pir.hostileToPlayer = true; pir.mode = 'attack'; pir.hullMax = pir.hullHp = 1e9;",
    "  G.hitBy = { id: pir.id, star: G.here.id, t: G.t };",
    "  B.seconds(10, { hold: [pir, 6] });",
    "  var u = {}; labels.forEach(function (l) { u[l] = 1; });",
    "  return { drawn: labels.length, distinct: Object.keys(u).length, after: B.kes.shots };",
    "}",
    "out.big = fight(9007199254740992); out.str = fight('x'); out.neg = fight(-3); out.frac = fight(1.5); out.obj = fight({ a: 1 }); out.ok = fight(7);",
    "RNG.prototype.fork = fk; console.log('RESULT ' + JSON.stringify(out));"
  ].join('\n');
  var res = null, raw4 = '';
  try {
    raw4 = require('child_process').execFileSync(process.execPath, ['-e', child], { encoding: 'utf8', maxBuffer: 1 << 26, cwd: __dirname });
    res = JSON.parse(raw4.split('RESULT ')[1]);
  } catch (e) { raw4 = String(e && e.message).slice(0, 300); }
  check('(the fight with a damaged shot count was flown)', !!res && res.ok.drawn > 5, res ? res.ok.drawn + ' shots' : raw4);
  if (res) {
    ['big', 'str', 'neg', 'frac', 'obj'].forEach(function (k) {
      var r = res[k];
      check('a shot count of the wrong kind (' + k + ') is read as none: every shot draws its own label and the count is a whole number again',
            r.drawn > 5 && r.distinct === r.drawn && r.after === r.drawn, JSON.stringify(r));
    });
    check('an honest count is kept and carried on from', res.ok.after === 7 + res.ok.drawn && res.ok.distinct === res.ok.drawn, JSON.stringify(res.ok));
  }

  /* DS-4: the pods' turn each frame does not grow with the square of the
   * pods. Timed at two sizes; eight times the pods must cost nearer eight
   * times than sixty-four. */
  load(function (d) { d.pods = []; });
  undock(); play(2);
  function manyPods(n) {
    G.pods = []; G.sys.patrols = G.sys.patrols.filter(function (o) { return !o.pod; }); G.sys._ships = null;
    for (var i = 0; i < n; i++) G.pods.push({ id: 'pod|m' + i, star: G.here.id, ship: 'M' + i, host: host.id, t0: G.t,
      el: { a: host.radius * (3 + i * 0.001), e: 0, inc: 0, lan: 0, argp: 0, m0: i * 0.001 }, people: [], passengers: 1, passages: [], tenderAt: null, hunter: null });
    Pod.sync(G, G.sys, G.t, HOOKS);
    var best = Infinity;
    for (var k = 0; k < 5; k++) { var w = process.hrtime.bigint(); Pod.sync(G, G.sys, G.t, HOOKS); best = Math.min(best, Number(process.hrtime.bigint() - w) / 1e6); }
    return best;
  }
  var small = manyPods(500), large = manyPods(4000);
  check('(every one of them is in the sky)', G.sys.patrols.filter(function (o) { return o.pod; }).length === 4000);
  check('eight times the pods cost the frame about eight times, not sixty-four', large < small * 24, small.toFixed(2) + ' ms for 500, ' + large.toFixed(2) + ' ms for 4000');
  G.pods = []; Pod.sync(G, G.sys, G.t, HOOKS);
  check('and with the book emptied the sky is too', !G.sys.patrols.some(function (o) { return o.pod; }));
})();

/* ---- 15. every way onto a crew is in the ledger (2026-12-28) ----------------
 * The two routes that need the running game: the hall's own desk, by a
 * click on a hand's row of the crew page, and a hand moved onto your
 * books from another of your ships' by outposts.js. */
console.log('\n15. every way onto a crew is in the ledger');
(function () {
  Save.restore(G, JSON.parse(baseSave), { enterSystem: G.enterSystem });
  G.title = null; G.menu = null; G.paused = false; G.tutorial = null;
  var docked = G.ship.docked, here = G.sys.byId[docked];
  check('(docked at the home port, with a hall)', !!here && Crew.forHire(here, G.t).length > 0, here && here.name);
  G.ship.credits = 500000; G.ship.crew = [];
  /* With H.boxes on, the frame keeps where each line of text was drawn
   * (headless-boot.js), which is where the click goes. */
  /* (2026-12-31: the hall's desk is the yard's window, on CREW.) */
  G.closeYard(); G.panel = 0; G.openYard('crew'); H.frame(16);
  var boxes0 = H.boxes; H.boxes = true; H.frame(16); H.boxes = boxes0;
  var first = Crew.forHire(here, G.t)[0];
  var box = (H.textBoxes || []).filter(function (b) { return String(b.s).indexOf(first.name + '  \u2014  ') >= 0; })[0];
  check('(the first hand in the hall has a row on the crew page)', !!box, first.name);
  if (box) {
    var ev = function () { return { button: 0, clientX: (box.x0 + box.x1) / 2, clientY: (box.y0 + box.y1) / 2, preventDefault: noop, stopPropagation: noop }; };
    (H.listeners.mousedown || []).forEach(function (f) { f(ev()); });
    (H.listeners.mouseup || []).forEach(function (f) { f(ev()); });
    (H.listeners.click || []).forEach(function (f) { f(ev()); });
    H.frame(16);
    var hiredAt = G.ship.crew.filter(function (q) { return q.id === first.id; })[0];
    check('a click on her row at the hall\'s desk signs her', !!hiredAt, G.ship.crew.length + ' aboard');
    check('and her line says the days and that port', !!hiredAt && Crew.servedWords(hiredAt, G.t + 7 * 86400) === '7 days aboard, signed on at ' + here.name,
          hiredAt ? Crew.servedWords(hiredAt, G.t + 7 * 86400) : 'not signed');
  }
  G.closeYard(); G.panel = 0;
  /* A hand of another of your ships, living on a rock outpost of yours:
   * outposts.js moves her onto the books of the ship you fly. */
  var Op = global.Outposts;
  var res = hand('Wren', 'engineer', 3), old = hand('Wren', 'pilot', 2);
  Crew.stamp(res, G.t - 30 * 86400, 'Threshold Dock');
  res.out = 'outpost'; res.outpost = 'op-rock-15'; old.out = 'outpost'; old.outpost = 'op-rock-15';
  var wren = park('talon', 'Wren'); wren.crew = wren.crew.concat([res, old]);
  var ops0 = G.outposts;
  G.outposts = (G.outposts || []).concat([{ id: 'op-rock-15', rock: true, star: 'nowhere', body: 'r1', name: 'Test Rock' }]);
  var errs = [], ce = console.error; console.error = function (e) { errs.push(String(e && e.message || e)); };
  try { Op.tick(G, G.t, HOOKS); } catch (e) { errs.push('THREW ' + e.message); } finally { console.error = ce; }
  check('(the outposts\' turn ran)', errs.length === 0, errs[0]);
  check('the hand on the rock is on your books now, and off her old ship\'s', G.ship.crew.indexOf(res) >= 0 && wren.crew.indexOf(res) < 0);
  check('with the day she joined, not today', Crew.servedWords(res, G.t) === '30 days aboard, signed on at Threshold Dock', Crew.servedWords(res, G.t));
  check('and one from before the ledger is not given a day', G.ship.crew.indexOf(old) >= 0 && Crew.servedWords(old, G.t) === 'aboard since before the ledger was kept');
  G.outposts = ops0; G.ship.crew = G.ship.crew.filter(function (q) { return q !== res && q !== old; }); Fleet.remove(G, wren.id);
})();

/* ---- 9. the rules draw nothing unseeded ------------------------------------ */
var psrc = require('fs').readFileSync(require('path').join(__dirname, '../src/shippod.js'), 'utf8');
check('shippod.js makes no unseeded draw', !/Math\.random/.test(psrc));
var wsrc = require('fs').readFileSync(require('path').join(__dirname, '../src/wingfight.js'), 'utf8');
check('nor does wingfight.js, whose shot at a pod is rolled on the seed', !/Math\.random/.test(wsrc));
var csrc = require('fs').readFileSync(require('path').join(__dirname, '../src/combat.js'), 'utf8');
check('the NPC fire loop asks where a shot is aimed before it fires at you',
      /var other = global\.WingFight && global\.WingFight\.aimAt \? global\.WingFight\.aimAt\(sys, G, sp, gun, t\) : null;\s+if \(other\) \{ global\.WingFight\.shotAt\(sys, G, sp, other, gun, t, hooks\); continue; \}/.test(csrc));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
