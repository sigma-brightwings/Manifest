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
check('nothing hunts it yet, and it has made no last call', pod.hunter === null && pod.fireAt === null && pod.called === false);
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
check('a ship lost on an escaping path leaves a pod in a round orbit at that height',
      V.dist(e0.pos, at.pos) < 0.01 && Math.abs(V.len(V.sub(e0.vel, hostVel)) - Math.sqrt(host.mu / hostR)) < 1e-6,
      V.len(V.sub(e0.vel, hostVel)) + ' against ' + Math.sqrt(host.mu / hostR));
check('with nobody to blame it names nobody', esc.by === null);
Pod.remove(G, esc); Fleet.remove(G, stray0.id);
check('removed, it is out of the book', G.pods.length === 1 && G.pods[0] === pod);

/* ---- 2. the live object, and everything that must leave it alone ---------- */
console.log('\n2. the live object');
check('on the pod hull, unshielded, unarmed', ps.cls === 'escape_pod' && ps.live.cls === 'escape_pod' && Combat.npcShield(ps) === 0 && !Combat.isArmedNpc(ps));
check('the mesh is the pod, not a courier', !global.Render || global.Render.HULL_ASSIGN.escape_pod === 'escape_pod-s');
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
Combat.damageNpc(G.sys, G, ps, 999, G.t, HOOKS, Combat.NPC_GUN, strayer.live.pos, strayer);
check('until something aims at one, a stray shot cannot end it', ps.hullHp >= 1 && pod.hullHp >= 1 && !ps.dead && G.pods.indexOf(pod) >= 0 &&
      !(G.sys.wrecks || []).some(function (w) { return /pod/i.test(String(w.name)); }), ps.hullHp);
ps.hullHp = pod.hullHp = ps.hullMax; fresh();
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
var fsrc = require('fs').readFileSync(require('path').join(__dirname, '../src/screens.js'), 'utf8') +
           require('fs').readFileSync(require('path').join(__dirname, '../src/dialogue.js'), 'utf8');
check('both desks that sign a hand pass the port\'s name', !/\.sign\((ctx\.)?G, [A-Za-z]+\)/.test(fsrc));

/* ---- 9. the rules draw nothing unseeded ------------------------------------ */
var psrc = require('fs').readFileSync(require('path').join(__dirname, '../src/shippod.js'), 'utf8');
check('shippod.js makes no unseeded draw', !/Math\.random/.test(psrc));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
