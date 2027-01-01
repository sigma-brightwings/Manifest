/* wingtab.test.js - the F5 FLEET tab as a page you act on (2026-12-23).
 *
 * Astra: "The "Fleet" tab on the F5 menu should allow you to send an FTL
 * radio message and have the ship come to you". Until now the tab was
 * read-only, and it had a fault: the keys under it were still the cargo
 * list's, so on a tab that shows no cargo the arrows moved a selection you
 * could not see and Delete threw a tonne of it overboard.
 *
 * Pinned here:
 *   1. the tab's keys are its own: nothing is jettisoned, the hidden cargo
 *      selection does not move, and Up/Down choose a ship of yours.
 *   2. the tab acts: Enter sends Follow me, Backspace or Delete sends Hold,
 *      and a ship that may not follow says why before you press anything.
 *   3. the FORMATIONS frame: Left/Right choose one, PageUp/PageDown move
 *      the keep-off, which never goes under the least safe distance.
 *   4. every action is also a click on its own words.
 *   5. ships already in their slots move when the formation changes.
 *   6. the flight keys still reach the ship from this tab.
 *
 *     node test/wingtab.test.js
 */
'use strict';
var T = require('./wing-helpers.js');
var H = T.H, G = T.G, Fleet = global.Fleet;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}

H.start();
T.bigSeat();
var eco = global.Economy, cid = eco.FUEL_ID === 'hydrogen' ? 'hydrogen' : Object.keys(eco.BY_ID)[0];
G.ship.cargo[cid] = 5;
/* A second line in the hold, so the hidden cargo selection has somewhere to go. */
var cid2 = Object.keys(eco.BY_ID).filter(function (k) { return k !== cid; })[0];
G.ship.cargo[cid2] = 3;
var kes = T.park('talon', 'Kestrel');
var mule = T.park('mule', 'Mule');

console.log('\n1. the tab has its own keys');
T.fleetTab();
G.invSel = 0;
var before = T.totalCargo(G.ship), invBefore = G.invSel;
H.key('Delete'); H.frame(16);
check('Delete on the Fleet tab throws nothing out', T.totalCargo(G.ship) === before, T.totalCargo(G.ship) + ' of ' + before);
H.key('Backspace'); H.frame(16);
check('Backspace on the Fleet tab throws nothing out', T.totalCargo(G.ship) === before);
G.fleetSel = 0;
H.key('ArrowDown'); H.frame(16);
check('Down does not move the hidden cargo selection', G.invSel === invBefore, G.invSel);
check('Down selects the next ship', G.fleetSel === 1, G.fleetSel);
H.key('ArrowDown'); H.frame(16);
check('Down stops at the last ship', G.fleetSel === 1, G.fleetSel);
H.key('ArrowUp'); H.frame(16);
check('Up goes back', G.fleetSel === 0, G.fleetSel);
H.key('ArrowUp'); H.frame(16);
check('Up stops at the first', G.fleetSel === 0, G.fleetSel);
check('the selected ship is marked in the drawn text',
      H.texts.indexOf('›') >= 0 && H.texts[H.texts.indexOf('›') + 1].indexOf('KESTREL') === 0,
      H.texts.filter(function (s) { return /KESTREL/.test(s); })[0]);
check('and only her', H.texts.filter(function (s) { return s === '›'; }).length === 1);
G.fleetSel = 9; H.frame(16);
check('a selection past the end is brought back when drawn', G.fleetSel === 1, G.fleetSel);
/* The cargo list's own tab still jettisons: the fix is the Fleet tab's. */
G.shipTab = 'status'; G.invSel = 0; H.frame(16);
H.key('Delete'); H.frame(16);
check('on STATUS, Delete still jettisons one', T.totalCargo(G.ship) === before - 1, T.totalCargo(G.ship));


var Wing = global.Wing, Sim = global.Sim, V = global.V;
function texts(re) { return (H.texts || []).filter(function (x) { return re.test(x); }); }
function rowOf(rec) {
  var rows = Fleet.overview(G, G.sys, G.t).ships;
  for (var i = 0; i < rows.length; i++) if (rows[i].id === rec.id) return i;
  return -1;
}
function pick(rec) { T.fleetTab(); G.fleetSel = rowOf(rec); H.frame(16); }
function spot(hint) { return (G.hotspots || []).filter(function (h) { return h.hint === hint; })[0]; }

console.log('\n2. the tab acts');
/* A ship at another star: she cannot come, and the tab says so. */
var far = T.park('talon', 'Farthing');
far.star = 'another-star'; far.starName = 'Corvane';
var cargo0 = T.totalCargo(G.ship);
pick(kes);
check('her report is on the tab', texts(new RegExp('^\\s*' + kes.name + ' \\(')).length === 1, texts(/Kestrel \(/)[0]);
check('a ship that may follow shows the key', texts(/ENTER\s+Follow me/).length === 1, texts(/Follow me/)[0]);
check('the header no longer calls the tab read-only', texts(/read-only/).length === 0, texts(/read-only/)[0]);
T.forget();
H.key('Enter'); H.frame(16);
check('Enter on a ship berthed with you sends Follow me', !!kes.follow && T.said(/Kestrel.*follow/i), G.message);
check('and her action is now Hold', texts(/BACKSPACE\s+Hold/).length === 1 && texts(/ENTER\s+Follow me/).length === 0);
pick(far);
check('the reason is on the tab before you press anything', texts(/cannot follow: .*cannot cross the stars/).length === 1,
      texts(/cannot follow/)[0]);
T.forget();
H.key('Enter'); H.frame(16);
check('Enter on a ship that cannot follow says why and changes nothing', !far.follow && T.said(/cannot cross the stars/), G.message);
pick(kes);
T.forget();
H.key('Backspace'); H.frame(16);
check('Backspace sends Hold', !kes.follow && T.said(/Kestrel holds/), G.message);
H.key('Enter'); H.frame(16);
/* Delete is a missile mount's key in flight (mounts.js, master, 2026-12-24),
 * so here it is nothing at all: not Hold, and never the hold's contents. */
H.key('Delete'); H.frame(16);
check('Delete is not Hold: it is a mount key in flight', !!kes.follow);
H.key('Backspace'); H.frame(16);
T.forget();
H.key('Backspace'); H.frame(16);
check('Hold on a ship that is not following says so', T.said(/not following you/), G.message);
check('and none of it reached the hold', T.totalCargo(G.ship) === cargo0, T.totalCargo(G.ship) + ' of ' + cargo0);

console.log('\n3. the Formations frame');
G.formation = null;
pick(kes);
check('the frame is drawn', texts(/^FORMATIONS/).length === 1);
check('with all five, the chosen one marked', texts(/^\(o\) Astern/).length === 1 && texts(/^\( \) /).length === 4,
      texts(/^\(.\) /).join(' | '));
H.key('ArrowRight'); H.frame(16);
check('Right steps the formation', Wing.formation(G).id === 'abeam-s', Wing.formation(G).id);
H.key('ArrowLeft'); H.frame(16);
H.key('ArrowLeft'); H.frame(16);
check('Left steps it back, and wraps', Wing.formation(G).id === 'echelon', Wing.formation(G).id);
check('the mark moves with it', texts(/^\(o\) Echelon/).length === 1 && texts(/^\(o\) /).length === 1);
H.key('ArrowUp', true); H.frame(16);
check('Shift+Up widens keep-off by a tenth', Math.abs(Wing.formation(G).keepKm - 2.1) < 1e-9, Wing.formation(G).keepKm);
check('and the frame shows it', texts(/keep off\s+2\.1 km/).length === 1, texts(/keep off/)[0]);
for (var pd = 0; pd < 40; pd++) H.key('ArrowDown', true);
H.frame(16);
check('Shift+Down stops at the least', Wing.formation(G).keepKm === Wing.leastFor(G), Wing.formation(G).keepKm + ' / ' + Wing.leastFor(G));
check('and the frame shows the least', texts(/least \d+\.\d km/).length === 1, texts(/least/)[0]);
check('the keys are written on it', texts(/formation/).length >= 1 && texts(/Shift\+↑\/↓/).length === 1 && texts(/PgUp/).length === 0);
/* A ship that needs more room widens the formation, and says so. */
var lev = T.park('leviathan', 'Leviathan');
pick(lev);
var keepWas = Wing.formation(G).keepKm;
T.forget();
H.key('Enter'); H.frame(16);
check('a big ship told to follow raises the keep-off', !!lev.follow && Wing.formation(G).keepKm > keepWas,
      keepWas + ' -> ' + Wing.formation(G).keepKm);
check('and you are told why', T.said(/Leviathan's least is \d+\.\d km: keep-off raised for the formation/), G.message);
H.key('Backspace'); H.frame(16);

console.log('\n4. every action is also a click');
G.formation = null;
pick(kes);
check('Follow me can be clicked', !!spot('fleet: follow'));
spot('fleet: follow').fn(); H.frame(16);
check('and the click sends it', !!kes.follow);
check('Hold can be clicked', !!spot('fleet: hold') && !spot('fleet: follow'));
spot('fleet: hold').fn(); H.frame(16);
check('and the click sends it', !kes.follow);
check('each formation can be clicked', Wing.FORMATIONS.every(function (f) { return !!spot('fleet: formation ' + f.id); }));
spot('fleet: formation above').fn(); H.frame(16);
check('and the click chooses it', Wing.formation(G).id === 'above');
check('keep-off can be clicked wider and closer', !!spot('fleet: keep +') && !!spot('fleet: keep -'));
spot('fleet: keep +').fn(); H.frame(16);
check('and the click moves it', Math.abs(Wing.formation(G).keepKm - 2.1) < 1e-9, Wing.formation(G).keepKm);
check('a click on a ship\'s name chooses her', !!spot('fleet: ship ' + mule.id));
spot('fleet: ship ' + mule.id).fn(); H.frame(16);
check('and she is the one marked', G.fleetSel === rowOf(mule) && H.texts.indexOf('›') >= 0 && /^MULE/.test(H.texts[H.texts.indexOf('›') + 1]));
check('Screens.fleetAct is the one door for keys and clicks', typeof global.Screens.fleetAct === 'function');

console.log('\n6. the flight keys still reach the ship');
pick(kes);
G.keys = {};
H.key('f'); H.frame(16);
check('F on this tab is still the down thrusters', G.keys.f === true && !kes.follow);
H.keyup('f');
H.key('h'); H.key('r'); H.frame(16);
check('H and R reach the ship too, and send nothing', G.keys.r === true && !kes.follow && !mule.follow);
H.keyup('h'); H.keyup('r');

/* Review Focus 3: CHANGING THE FORMATION WITH SHIPS IN THEIR SLOTS. They
 * move to the new places; nobody is left flying the old one. */
console.log('\n5. ships already on your wing move when the formation changes');
var s = G.ship;
G.fleet = G.fleet.filter(function (r) { return r === kes || r === mule; });
G.formation = null;
if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
var star = (G.sys.stars || [G.sys.root])[0];
var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
s.pos = o.pos; s.vel = o.vel;
s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.docked = null; s.crashed = false;
G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.autodock = null; G.arrival = null; G.corridorHold = 0;
G.warpIndex = 0; G.paused = false;
kes.follow = { t0: G.t, live: true }; mule.follow = { t0: G.t + 1, live: true };
G.panel = 0; H.frame(16); H.frame(16);
var specA = Wing.specOf(G.sys, kes), specB = Wing.specOf(G.sys, mule);
check('two ships are on your wing, astern at 2 and 4 km', !!specA && !!specB &&
      Wing.outOfPlaceKm(G, specA) < 0.01 && Math.abs(V.dist(specB.live.pos, s.pos) - 4) < 0.01,
      specB && V.dist(specB.live.pos, s.pos).toFixed(3));
pick(kes);
check('the tab works in flight, and she reads as on your wing', texts(/on your wing/).length >= 2 && texts(/BACKSPACE\s+Hold/).length === 1);
H.key('ArrowRight'); H.keyup('ArrowRight'); H.key('ArrowUp', true); H.frame(16);
/* Let go: a held arrow is also the yaw. */
H.keyup('ArrowRight');
check('the formation and keep-off changed', Wing.formation(G).id === 'abeam-s' && Math.abs(Wing.formation(G).keepKm - 2.1) < 1e-9);
check('their slots moved out from under them', Wing.outOfPlaceKm(G, specA) > 2 && Wing.outOfPlaceKm(G, specB) > 4,
      Wing.outOfPlaceKm(G, specA).toFixed(2) + ', ' + Wing.outOfPlaceKm(G, specB).toFixed(2));
for (var fr = 0; fr < 2400; fr++) H.frame(50);
check('changing formation moves ships already on your wing', Wing.outOfPlaceKm(G, specA) < 0.1 && Wing.outOfPlaceKm(G, specB) < 0.1,
      Wing.outOfPlaceKm(G, specA).toFixed(3) + ', ' + Wing.outOfPlaceKm(G, specB).toFixed(3) + ' km after 120 s');
check('abeam to starboard at 2.1 and 4.2 km', Math.abs(V.dot(V.sub(specA.live.pos, s.pos), s.right) - 2.1) < 0.1 &&
      Math.abs(V.dot(V.sub(specB.live.pos, s.pos), s.right) - 4.2) < 0.1);
T.forget();
H.key('Backspace'); H.frame(16);
check('Backspace in flight: she holds, off the nearest body', !kes.follow && !!kes.orbit && !Wing.specOf(G.sys, kes) && T.said(/Kestrel holds, /), G.message);
check('and the one behind her moves up a place', (H.frame(16), Math.abs(specB.slot.off[0] - 2.1) < 1e-9), specB.slot.off.join(','));

/* YOUR OWN SHIP IS NOT A WITNESS AGAINST YOU (found 2026-12-23, after the
 * stage 1 review). A ship on your wing is an ordinary entry in
 * Sim.shipsAll, and 5 AU out she was the only thing in witness range: one
 * tonne of waste dumped there read "ILLEGAL DUMPING reported by Kestrel",
 * and a crime offered to pay off your own ship. Nor does she join the
 * roster NPC captains draw their friends and rivals from. */
console.log('\n6. a ship on your wing does not inform on you');
var Combat = global.Combat, Captains = global.Captains;
check('the Mule is still on your wing, a few km off', !!Wing.specOf(G.sys, mule) && V.dist(specB.live.pos, s.pos) < 10);
var wit = Combat.witnessNear(G.sys, G.t, s.pos, null, G);
check('nobody witnesses what you do out here', wit === null, wit && (wit.name + ' kind=' + wit.kind));
var roster = Captains.rosterOf(G, G.sys).filter(function (r) { return /wing|fleet/.test(r.key) || r.ref.kind === 'fleet'; });
check('she is not on the captains\' roster', roster.length === 0, roster.map(function (r) { return r.key; }).join(', '));

/* YOU LOSE YOUR SHIP (Astra, 2026-12-23: "Hold where I died", then "and
 * then defend me or let me board", then "Pod boards her"). Nothing used
 * to tell the wing: they burned after your new hull from wherever they
 * were (766 million km in the probe), the tab read "falling behind", and
 * time-warp put them straight into their slots across the system. Now
 * the pod goes to the first ship on your wing and you have her, where it
 * happened, with no free Talon; the others hold in orbit with the order
 * standing. */
console.log('\n7. your ship is destroyed: the pod boards the first ship on your wing');
kes.follow = { t0: G.t, live: true }; delete kes.orbit;
H.frame(16); H.frame(16);
var specK = Wing.specOf(G.sys, kes);
check('Mule first, Kestrel second, both flying', Wing.followers(G)[0] === mule && !!specK && !!specK.live && !!specB.live);
mule.cargo = {}; mule.cargo[cid] = 2;
/* Damaged, so "her hull points" cannot pass on the hull's maximum. */
specB.hullHp -= 30;
mule.wagesTo = G.t - 5;
var muleCrew = mule.crew.slice(), muleHp = specB.hullHp, muleId = mule.id, muleWages = mule.wagesTo;
var mulePos = V.clone(specB.live.pos), muleVel = V.clone(specB.live.vel);
var oldShip = G.ship, credits0 = G.ship.credits;
G.ship.cargo = {}; G.ship.cargo[cid2] = 3;
/* A hand set down at an outpost was not in the hull. */
var ashore = global.Crew.make('ashore1', 'engineer', 2); ashore.out = 'outpost';
G.ship.crew = (G.ship.crew || []).concat([ashore]);
/* Two passages: three souls in the hull you lose, two aboard the Mule. */
var fac = (G.sys.byId[mule.port] || {}).faction || 'free';
G.missions = [
  { id: 'mLost', type: 'passage', souls: 3, faction: fac, deadline: G.t + 1e7, toPortId: 'nowhere', pay: 100 },
  { id: 'mMule', type: 'passage', souls: 2, faction: fac, deadline: G.t + 1e7, toPortId: 'nowhere', pay: 100, carrier: mule.id }
];
G.ship.passengers = 3; mule.passengers = 2;
T.forget();
G.ship.hullHp = 1;
Combat.damagePlayer(G, 99999, G.hooks, 'hull');
var n = G.ship;
check('your ship was destroyed', n !== oldShip && T.said(/SHIP DESTROYED/));
check('you have the Mule, not a new Talon', n.hullId === 'mule' && n.shipName === 'Mule', n.hullId + ' / ' + n.shipName);
check('where she was', V.dist(n.pos, mulePos) < 1 && !n.docked && !n.landed, V.dist(n.pos, mulePos).toFixed(3));
check('at her speed', V.dist(n.vel, muleVel) < 1e-3, V.dist(n.vel, muleVel).toFixed(4));
check('with her crew, her hold and her damage', n.crew.indexOf(muleCrew[0]) >= 0 &&
      n.cargo[cid] === 2 && !n.cargo[cid2] && n.hullHp === muleHp && muleHp < n.hullMax, JSON.stringify(n.cargo) + ' hp ' + n.hullHp + '/' + n.hullMax);
check('her crew\'s wages run on from her own clock', n.wagesTo === muleWages, n.wagesTo + ' / ' + muleWages);
check('the hand at the outpost is still on your books', n.crew.indexOf(ashore) >= 0 && n.crew.length === muleCrew.length + 1);
check('your credits came with you', n.credits === credits0);
check('she is your ship now, not a fleet record', !Fleet.byId(G, muleId) && !Wing.specOf(G.sys, mule));
check('the game says the pod reached her', T.said(/pod reached the Mule/), (G.msgLog || []).slice(-3).map(function (l) { return l.text; }).join(' | '));
var ids7 = G.missions.map(function (m) { return m.id + ':' + (m.carrier || ''); }).join(',');
check('the three who were in the lost hull did not arrive: that passage has failed', ids7 === 'mMule:' && !!G.doneMissions.mLost && T.said(/PASSAGE FAILED/), ids7);
/* (Her passenger count is not asserted: this Mule has no seats fitted.) */
/* You have not gone anywhere, so the rest of the wing has nothing to hold
 * for: they stay flying and form on her. (Before 2026-12-23's review they
 * were put in orbit about the nearest body, which 5 AU out is 627 million
 * km from where you sit.) */
for (fr = 0; fr < 40; fr++) H.frame(50);
var specK2 = Wing.specOf(G.sys, kes);
check('Kestrel is still on your wing, forming on the Mule', !!specK2 && !!specK2.live && !kes.orbit && V.dist(specK2.live.pos, n.pos) < 10,
      specK2 && specK2.live ? V.dist(specK2.live.pos, n.pos).toFixed(2) : JSON.stringify(kes.orbit));
check('and nothing said she holds', !T.said(/Kestrel holds/));
check('she moved up to first place', specK2 && Math.abs(Math.abs(specK2.slot.off[0]) + Math.abs(specK2.slot.off[1]) + Math.abs(specK2.slot.off[2]) - Wing.formation(G).keepKm) < 1e-6, specK2 && specK2.slot.off.join(','));
check('the game still runs with you aboard her', G.ship === n && n.hullHp === muleHp && isFinite(n.pos.x));

/* NOBODY WHO CAN REACH YOU: the old rule, a new Talon above your home
 * world. A ship of yours at another star, or one still told to follow but
 * waiting out of reach, is no rescuer and is not touched. */
console.log('\n8. with nobody on your wing, losing your ship is what it was');
Wing.hold(G, kes, G.sys, G.t);
var away = { id: 'away1', name: 'Faraway', hullId: 'talon', star: 'some-other-star', port: 'p1', follow: { t0: 0 }, crew: [] };
G.fleet = [kes, away];
kes.follow = { t0: G.t };          // told to follow, waiting in an orbit far from here
var kesOrbit = JSON.stringify(kes.orbit);
var ashore8 = global.Crew.make('ashore8', 'engineer', 2); ashore8.out = 'outpost';
G.ship.crew = (G.ship.crew || []).concat([ashore8]);
T.forget();
var ship8 = G.ship; G.ship.hullHp = 1;
Combat.damagePlayer(G, 99999, G.hooks, 'hull');
check('a new Talon, and the pod was recovered', G.ship !== ship8 && G.ship.hullId === 'talon' && T.said(/pod recovered above/));
check('neither far ship was touched', G.fleet.length === 2 && JSON.stringify(kes.orbit) === kesOrbit && !!kes.follow && !!away.follow);
/* Found 2026-12-23: stripForRespawn kept "the ones who were not in it",
 * but filtered the NEW ship's empty roster, so the hand was lost. */
check('the hand at the outpost is still on your books', G.ship.crew.indexOf(ashore8) >= 0, String(G.ship.crew.length));

/* A CRASH YOU RESPAWN FROM. Landing puts the wing in orbit about that
 * world (sync), so the one that takes you off the wreck is a record on a
 * rail, at rest over the ground. You must come aboard her in a real
 * orbit: the review found you left hanging 1,000 km up at no speed, and
 * falling back onto the world in seven minutes. */
console.log('\n9. a crash: the ship in orbit takes you off the wreck, into a real orbit');
/* The camera is still on the last ship's wreck (main.js deathView, 2026-12-31)
 * and takes no orders while it is; this one is a later flight. */
G.deathView = null;
G.fleet = []; G.missions = [];
var s9 = G.ship, home9 = G.homeStation.id;
var lark = T.park('talon', 'Lark', undefined, home9);
var pl = G.sys.bodies.filter(function (b) { return b.kind === 'planet' && b.radius > 2000; })[0];
var o9 = Sim.circularOrbit(pl, G.sys, G.t, 400, 0.1, 0);
s9.pos = o9.pos; s9.vel = o9.vel; s9.landed = false; s9.landedOn = null; s9.docked = null; s9.crashed = false;
G.viewMode = 'cockpit'; G.panel = 0; G.menu = null; G.market = null; G.keys = {};
lark.follow = { t0: G.t, live: true };
H.frame(16); H.frame(16);
check('Lark is on your wing over ' + pl.name, !!Wing.specOf(G.sys, lark));
var bs9 = Sim.bodyState(pl, G.sys, G.t);
s9.pos = V.addScaled(bs9.pos, V.norm(V.sub(s9.pos, bs9.pos)), pl.radius); s9.vel = V.clone(bs9.vel);
s9.landed = true; s9.crashed = true; s9.landedOn = pl.id;
H.frame(16); H.frame(16);
check('you are down, and she took orbit', G.ship.landed && G.ship.crashed && !!lark.orbit && !Wing.specOf(G.sys, lark), JSON.stringify(lark.orbit));
T.forget();
H.key('b'); H.keyup('b');
var n9 = G.ship, b9 = Sim.bodyState(pl, G.sys, G.t);
var r9 = V.dist(n9.pos, b9.pos), v9 = V.len(V.sub(n9.vel, b9.vel)), circ9 = Math.sqrt(pl.mu / r9);
check('you have the Lark, off the wreck', n9 !== s9 && n9.shipName === 'Lark' && !n9.landed && !n9.crashed && T.said(/Lark took you off the wreck/));
check('above the ground', r9 > pl.radius + 50, (r9 - pl.radius).toFixed(0) + ' km');
check('in a circular orbit, not hanging', Math.abs(v9 - circ9) < 0.02 * circ9, v9.toFixed(3) + ' km/s, circular is ' + circ9.toFixed(3));
check('the message does not say "where it happened"', !T.said(/where it happened/));

/* 10. FOLLOW ME AND "COME TO ME" (2026-12-25). The come order (fleet.js,
 * 2026-12-24) was built on master the week Follow me was built here, and
 * each keeps its own record of a ship at no clamp: rec.orbit after Hold,
 * rec.order.on on station. They must not both hold one ship, and one order
 * must not overwrite the other unseen. */
console.log('\n10. Follow me beside "come to me"');
G.fleet = []; G.missions = [];
var Fleet = global.Fleet;
var wren = T.park('talon', 'Wren', undefined, home9);
wren.follow = { t0: G.t, live: true };
var m10 = Fleet.meetHere(G);
check('there is somewhere to come to', m10.ok && !m10.port, JSON.stringify(m10.why || m10.name));
var p10 = Fleet.planCome(G, wren, G.sys, m10);
check('a ship on your wing is not sent for: Hold ends Follow me', !p10.ok && /following you - tell her to hold first/.test(p10.why), p10.why);
delete wren.follow;
wren.orbit = { body: pl.id, name: pl.name };
var c10 = Fleet.come(G, wren, G.sys, m10, G.t);
check('from the orbit Hold left her in, she comes', c10.ok && wren.order && wren.order.kind === 'come', c10.why);
check('and she is no longer recorded in that orbit', !wren.orbit);
check('her leg starts from the world she was over', wren.order && wren.order.from === pl.id, wren.order && wren.order.from);
wren.order.on = true;
var f10 = Wing.canFollow(G, wren, G.sys, G.t);
check('on station she says so, and is not "under way"', !f10.ok && /holding station/.test(f10.why) && !/under way/.test(f10.why), f10.why);

/* 11. WHAT THE REVIEW OF THAT JOIN FOUND (2026-12-25). Each of these was
 * shown with the real game before it was fixed. */
console.log('\n11. the joins the review found open');
/* The radio is not in the headless boot's list: loaded here, as its own tests do. */
require('../src/radio.js');
var Radio = global.Radio;
function sayTo(rec, text) {
  if (!G.radio) Radio.open(G);
  var o = Radio.openCall(G, { kind: 'ship', id: rec.id });
  if (o && o.ok === false) return 'open refused: ' + o.why;
  var r = Radio.say(G, text); Radio.hangUp(G);
  return (r.lines || []).join(' | ');
}
G.fleet = []; G.missions = [];
var s11 = G.ship;
var o11 = Sim.circularOrbit(pl, G.sys, G.t, 400, 0.1, 0);
s11.pos = o11.pos; s11.vel = o11.vel; s11.landed = false; s11.landedOn = null; s11.docked = null; s11.crashed = false;
var teal = T.park('talon', 'Teal', undefined, home9);
teal.orbit = { body: pl.id, name: pl.name };
var t11 = G.t, c11 = Fleet.come(G, teal, G.sys, Fleet.meetHere(G), t11);
Fleet.syncRoutes(G, G.sys);
var r11 = G.sys.traffic.filter(function (x) { return x.fleetId === teal.id; })[0], min11 = Infinity, first11 = 0;
for (var k11 = 0; r11 && k11 <= 200; k11++) {
  var tk = t11 + c11.order.cruise * k11 / 200;
  var d11 = V.dist(Sim.trafficState(r11, G.sys, tk).pos, Sim.bodyState(pl, G.sys, tk).pos);
  if (k11 === 0) first11 = d11;
  if (d11 < min11) min11 = d11;
}
check('coming from orbit, she starts in that orbit', Math.abs(first11 - Wing.orbitRadiusKm(pl)) < 0.02 * Wing.orbitRadiusKm(pl),
      first11.toFixed(0) + ' km from the centre, her orbit is ' + Wing.orbitRadiusKm(pl).toFixed(0));
check('and never passes through the world', min11 > pl.radius, 'nearest ' + min11.toFixed(0) + ' km, radius ' + pl.radius.toFixed(0));
var f11 = Wing.canFollow(G, teal, G.sys, G.t);
check('under way to your position, nobody promises "alongside"', !f11.ok && !/alongside/.test(f11.why) && /take station/.test(f11.why), f11.why);

G.fleet = [];
var smew = T.park('talon', 'Smew', undefined, home9);
smew.orbit = { body: pl.id, name: pl.name };
var m11 = { ok: true, port: home9, name: G.sys.byId[home9].name, star: G.here ? G.here.id : null };
var p11 = Fleet.planCome(G, smew, G.sys, m11);
check('in orbit, she is not "on the clamp with you" at her last port', p11.ok || !/on the clamp/.test(p11.why), p11.why);
check('her yard line says where she is', /in orbit about/.test(Fleet.describe(smew, G.sys)), Fleet.describe(smew, G.sys));
var b11 = sayTo(smew, 'what is the price of hydrogen');
check('in orbit she has no port board to read', !/Board at/.test(b11) && /No board/.test(b11), b11);
var h11 = sayTo(smew, 'hold');
check('told to hold in orbit, she says where', /in orbit about/.test(h11) && !/Holding at/.test(h11), h11);
smew.follow = { t0: G.t, why: 'she cannot follow a jump yet' };
var h12 = sayTo(smew, 'hold');
check('"hold" by radio ends Follow me, as the refusals promise', !smew.follow && /in orbit about/.test(h12), h12 + ' | follow ' + JSON.stringify(smew.follow));
var c12 = sayTo(smew, 'come to me');
check('and then she can be sent for', !/tell her to hold first/.test(c12), c12);

G.fleet = [];
var crake = T.park('talon', 'Crake', undefined, home9);
crake.orbit = { body: pl.id, name: pl.name };
var cr0 = G.ship.credits; G.ship.credits = 0;
var l11 = Fleet.settle(G, G.t + 30 * 86400);
G.ship.credits = cr0;
check('unpaid in orbit, her crew stay aboard: nobody walks off into vacuum', crake.crew.length === 1 && l11.some(function (l) { return /will leave her at the first port/.test(l); }), l11.join(' | '));

/* 12. AT THE FLEET DESK (2026-12-25). A day after this tab was built,
 * master gave every ship a fleet desk (fleetdesk.js), and in a small ship
 * F5's FLEET tab became that desk, with the arrows and Enter its own.
 * Follow me, Hold and the formations are orders on its list there. */
console.log('\n12. the same orders at the fleet desk');
var FD = global.FleetDesk;
T.smallSeat();
G.fleet = []; G.missions = []; G.fleetUI = null; G.formation = null;
/* You are in orbit, as section 11 left you, and she is in orbit about the
 * same world: near enough to join you. */
var s12 = G.ship, o12 = Sim.circularOrbit(pl, G.sys, G.t, 400, 0.1, 0);
s12.pos = o12.pos; s12.vel = o12.vel; s12.landed = false; s12.landedOn = null; s12.docked = null; s12.crashed = false;
G.viewMode = 'cockpit'; G.menu = null; G.market = null; G.keys = {};
var gull = T.park('talon', 'Gull', undefined, home9);
gull.orbit = { body: pl.id, name: pl.name };
T.fleetTab(); H.frame(16);
check('in a small ship the tab is the desk', global.Screens.fleetAtHand() && H.texts.some(function (x) { return /^ORDERS  ·  GULL$/.test(x); }));
function ord(id) { return FD.orders(G, gull, G.t).filter(function (o) { return o.id === id; })[0]; }
var ord0 = ord('send:' + home9);
var of12 = ord('wing:follow');
check('Follow me is on her list of orders', !!of12 && of12.ok && of12.label === 'FOLLOW ME', of12 && of12.detail);
check('and is drawn there', H.texts.indexOf('FOLLOW ME') >= 0 && H.texts.indexOf('ON YOUR WING') >= 0);
/* HOWEVER MANY PORTS THE SYSTEM HAS (2027-01-01). Two new sea terminals
 * pushed Follow me off the foot, so the row stands there until the list
 * has scrolled to it (screens.js drawFleetBody). Held here at every
 * cursor, in a low window too, with the picked row always drawn: the row
 * at the foot must not cover the one you are on, nor be there twice. */
var cv12 = global.document.getElementById('canvas'), dim12 = [cv12.width, cv12.height, global.innerWidth, global.innerHeight];
function size12(w, h, iw, ih) {
  cv12.width = w; cv12.height = h; global.innerWidth = iw; global.innerHeight = ih;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
}
function count12(t) { return H.texts.filter(function (x) { return x === t; }).length; }
[dim12, [1024, 600, 1024, 600]].forEach(function (d) {
  size12(d[0], d[1], d[2], d[3]);
  var l = FD.current(G, G.t), at = l.map(function (o) { return o.id; }).indexOf('wing:follow'), gone = [], twice = [], lost = [];
  G.fleetUI.col = 'orders';
  for (var k = 0; k < l.length; k++) {
    G.fleetUI.sel = k; H.frame(16);
    var n = count12('FOLLOW ME');
    if (k <= at && n < 1) gone.push(k);
    if (n > 1 || count12('ON YOUR WING') > 1) twice.push(k);
    if (!count12(l[k].label)) lost.push(l[k].label);
  }
  check('at ' + d[0] + ' by ' + d[1] + ', Follow me is drawn from every order above it', at > 10 && !gone.length, at + ' above; gone at ' + gone.join());
  check('never twice, and the order you are on is always drawn', !twice.length && !lost.length, 'twice at ' + twice.join() + '; lost ' + lost.join());
});
size12(dim12[0], dim12[1], dim12[2], dim12[3]);
G.fleetUI.col = 'ships'; G.fleetUI.sel = 0; H.frame(16);
/* The row at the foot is the order itself: the lowest one on the desk, and
 * a click on it is Follow me. */
var low12 = (G.hotspots || []).filter(function (h) { return h.hint === 'order'; }).sort(function (a, b) { return b.y - a.y; })[0];
if (low12) low12.fn();
check('and a click on it there sends her', !!low12 && !!gull.follow, G.fleetUI.note && G.fleetUI.note.text);
Wing.hold(G, gull, G.sys, G.t); G.fleetUI.note = null; G.fleetUI.clickLock = 0; G.fleetUI.cache = null; T.forget(); H.frame(16);
check('the orders that were there first still lead the list', /^send:/.test(FD.orders(G, gull, G.t)[0].id), FD.orders(G, gull, G.t)[0].id);
check('with a wing to form, the formations are offered', !!ord('form:' + Wing.FORMATIONS[0].id) && !!ord('form:wider') && !!ord('form:closer'));
var list12 = FD.current(G, G.t), at12 = list12.map(function (o) { return o.id; }).indexOf('wing:follow');
G.fleetUI.col = 'orders'; G.fleetUI.sel = at12;
H.key('Enter'); H.frame(16);
check('Enter on it sends Follow me', !!gull.follow && G.fleetUI.note && G.fleetUI.note.ok && /Following you/.test(G.fleetUI.note.text), G.fleetUI.note && G.fleetUI.note.text);
check('her order is then Hold', !!ord('wing:hold') && !ord('wing:follow'));
check('and a port order says to hold first', FD.orders(G, gull, G.t).some(function (o) { return !o.ok && /tell her to hold first/.test(o.detail); }));
T.forget();
H.key('Backspace'); H.frame(16);
check('Backspace is Hold for the ship the desk has picked', !gull.follow && G.fleetUI.note && /Holding/.test(G.fleetUI.note.text) && !!gull.orbit, JSON.stringify(gull.follow));
var k12 = Wing.formation(G).keepKm, other12 = Wing.FORMATIONS.filter(function (o) { return o.id !== Wing.formation(G).id; })[0];
var rf = ord('form:' + other12.id).go(G.t);
check('a formation is set from the list', rf.ok && Wing.formation(G).id === other12.id, rf.text);
var rk = ord('form:wider').go(G.t);
check('and the keep-off is stepped from it', rk.ok && Math.abs(Wing.formation(G).keepKm - k12 - Wing.KEEP_STEP) < 1e-9, rk.text);
gull.crew = [];
var no12 = FD.orders(G, gull, G.t);
check('nobody aboard: Follow me is refused in words, and no formation is offered',
      !no12.some(function (o) { return o.ok; }) && no12.some(function (o) { return o.id === 'wing:follow' && /nobody/.test(o.detail); }),
      no12.map(function (o) { return o.id; }).join(','));
gull.crew = [T.person('pilot', 3)];
var r12 = Fleet.order(G, gull, G.sys, home9, G.t);
check('from orbit she can be sent in to the port she last left', r12.ok && !!ord0, r12.why);
var way12 = FD.orders(G, gull, G.t);
check('under way she has one line, which says why', way12.length === 1 && !way12[0].ok && /under way/.test(way12[0].detail), way12.map(function (o) { return o.id; }).join(','));

/* 13. WHAT THE REVIEW OF THE DESK JOIN FOUND (2026-12-25). */
console.log('\n13. the desk join, as reviewed');
G.fleet = []; G.missions = []; G.fleetUI = null; G.formation = null;
var tern = T.park('talon', 'Tern', undefined, home9);
tern.orbit = { body: pl.id, name: pl.name };
T.fleetTab(); H.frame(16);
function ids13() { return FD.current(G, G.t).map(function (o) { return o.id; }); }
H.key('Enter'); H.frame(16);
check('Enter on a ship that can follow lands on Follow me', G.fleetUI.col === 'orders' && ids13()[G.fleetUI.sel] === 'wing:follow', ids13()[G.fleetUI.sel]);
H.key('Enter'); H.frame(16);
check('so Enter, Enter is Follow me, and sends her to no port', !!tern.follow && !tern.order, G.fleetUI.note && G.fleetUI.note.text);
H.key('Enter'); H.frame(16);
check('and on a ship that follows, Enter lands on Hold', ids13()[G.fleetUI.sel] === 'wing:hold', ids13()[G.fleetUI.sel]);
H.key('ArrowUp'); H.frame(16);
var was13 = ids13()[G.fleetUI.sel];
H.key('Backspace'); H.frame(16);
check('Backspace holds through the desk: her answer is the desk\'s', !tern.follow && G.fleetUI.note && G.fleetUI.note.ok && /Holding/.test(G.fleetUI.note.text), G.fleetUI.note && G.fleetUI.note.text);
check('and the cursor is back with the ships, on no port order', G.fleetUI.col === 'ships', G.fleetUI.col + ' ' + was13);
H.key('Enter'); H.frame(16);
check('Enter after it does not send her anywhere', !tern.order && G.fleetUI.col === 'orders');
H.key('Backspace'); H.frame(16);
check('Hold to a ship that is not following is refused in words on the desk', G.fleetUI.note && !G.fleetUI.note.ok && /not following/.test(G.fleetUI.note.text), G.fleetUI.note && G.fleetUI.note.text);
var k13 = Wing.formation(G).keepKm;
var form13 = Wing.formation(G).id, col13 = G.fleetUI.col;
var ship13 = G.fleetUI.ship, sel13 = G.fleetUI.sel;
H.key('ArrowUp', true); H.frame(16);
check('Shift+Up steps the keep-off and the desk says so', Math.abs(Wing.formation(G).keepKm - k13 - Wing.KEEP_STEP) < 1e-9 && G.fleetUI.note && /Keep off/.test(G.fleetUI.note.text), G.fleetUI.note && G.fleetUI.note.text);
check('and it moves neither the formation nor the desk cursor', Wing.formation(G).id === form13 && G.fleetUI.col === col13 && G.fleetUI.ship === ship13 && G.fleetUI.sel === sel13, Wing.formation(G).id + ' ' + G.fleetUI.col);
/* PgUp, PgDn and Delete fire missile mounts in flight (master, 2026-12-24):
 * the Fleet tab must leave them alone, or the same key is keep-off docked
 * and a missile in flight. */
var k13b = Wing.formation(G).keepKm;
Screens.fleetKey('pageup', {}); Screens.fleetKey('pagedown', {}); Screens.fleetKey('pagedown', {});
check('PgUp and PgDn are not the tab\'s keys any more', Wing.formation(G).keepKm === k13b, Wing.formation(G).keepKm + ' / ' + k13b);
check('nor the desk\'s', FleetDesk.key(G, 'pageup', G.t) === false && FleetDesk.key(G, 'delete', G.t) === false && Wing.formation(G).keepKm === k13b);
/* A second ship that cannot follow, while one does: the formation is the wing's. */
tern.follow = { t0: G.t, why: 'waiting' };
var far13 = T.park('talon', 'Ruff', undefined, home9);
var fl13 = FD.orders(G, far13, G.t);
check('a ship that cannot follow still shows the formation while another follows',
      fl13.some(function (o) { return o.id === 'wing:follow' && !o.ok; }) && fl13.some(function (o) { return /^form:/.test(o.id); }),
      fl13.map(function (o) { return o.id; }).slice(-4).join(','));
far13.follow = { t0: G.t }; far13.star = 'another-star'; far13.starName = 'Corvane';
var away13 = FD.orders(G, far13, G.t);
check('at another star no Hold is offered: that is the radio\'s', away13.length === 1 && !away13[0].ok && /FTL radio/.test(away13[0].detail), away13.map(function (o) { return o.id; }).join(','));
delete tern.follow;
var hd13 = FD.orders(G, tern, G.t);
tern.follow = { t0: G.t, why: 'waiting' };
var hold13 = FD.orders(G, tern, G.t).filter(function (o) { return o.id === 'wing:hold'; })[0];
check('Hold does not promise she "stays where she is"', hold13 && !/stays where she is/.test(hold13.detail), hold13 && hold13.detail);
/* A big ship raises the keep-off when she joins, and the desk says so. */
delete tern.follow; G.fleet = []; G.fleetUI = null;
Wing.setFormation(G, Wing.formation(G).id, Wing.KEEP_MIN || 0.2);
var lev13 = T.park('leviathan', 'Levi', undefined, home9);
lev13.orbit = { body: pl.id, name: pl.name };
var kb13 = Wing.formation(G).keepKm;
var fo13 = FD.orders(G, lev13, G.t).filter(function (o) { return o.id === 'wing:follow'; })[0];
var rr13 = fo13 && fo13.ok ? fo13.go(G.t) : { text: fo13 && fo13.detail };
check('a big ship that raises the keep-off says so at the desk', Wing.formation(G).keepKm <= kb13 || /keep-off raised|least is/.test(rr13.text || ''), kb13 + ' -> ' + Wing.formation(G).keepKm + ' | ' + rr13.text);
/* The big seat's line about the fleet room is not cut short. */
T.bigSeat(); T.fleetTab(); H.texts.length = 0; H.frame(16);
check('from a big seat, nothing on the fleet-room line is cut off', !H.texts.some(function (x) { return /To give orders|Follow me and Hold/.test(x) && /…$/.test(x); }) && H.texts.some(function (x) { return /press E/.test(x); }),
      H.texts.filter(function (x) { return /To give orders|Follow me and Hold|press E/.test(x); }).join(' / '));
G.fleet = []; var auk = T.park('talon', 'Auk', undefined, home9); auk.orbit = { body: pl.id, name: pl.name };
G.fleetSel = 0; H.frame(16); T.forget();
H.key('Enter'); H.frame(16);
var ev13 = { key: 'Enter', repeat: true, preventDefault: function () {} };
check('a held Enter does not turn "will follow you" into a refusal', !!auk.follow && (global.Screens.fleetKey('enter', ev13), !T.said(/following you already/)));
T.smallSeat();

/* 14. THE REASON IS READ IN FULL (2026-12-28, Follow me stage 2). A ship
 * on your wing that stands clear of a fight says why, and "standing clear:
 * out-gunned by" with a long ship's name is past 40 characters, which is
 * all the narrowest desk's column holds; both forms of the tab clipped
 * that line. The state cannot be set by hand: WingFight.step takes off a
 * fight that is not there before the tab is drawn. So the page is a real
 * one: Kestrel flying on your wing in open space, a hostile ship with a
 * long name held 15 km ahead (outside its gun's reach, so it never fires)
 * and made the ship that last hit you, and its guns made to out-gun hers
 * for the length of the section. */
console.log('\n14. standing clear: the whole reason is on the tab');
G.fleet = []; G.missions = []; G.fleetUI = null; G.formation = null;
(G.sys.patrols || []).slice().forEach(function (q) { if (q.follower) G.sys.patrols.splice(G.sys.patrols.indexOf(q), 1); });
G.sys._ships = null;
var s14 = G.ship, o14 = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
s14.pos = o14.pos; s14.vel = o14.vel;
s14.arrival = null; s14.departed = null; s14.padHold = null; s14.landed = false; s14.landedOn = null; s14.docked = null; s14.crashed = false;
G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false; G.menu = null;
var kes14 = T.park('talon', 'Kestrel', undefined, home9);
kes14.fit = { hardpoint0: 'phpulse' };
kes14.follow = { t0: G.t, live: true };
var big14 = { id: 'tab-big', kind: 'pirate', faction: 'outlaw', cls: 'pirate', name: 'Navy cutter Indomitable of Orysh',
              className: 'Navy cutter', color: '#f55', size: 0.05, accel: 0.03, mode: 'attack', modeSince: 0, rail: { type: 'lifted' },
              hostileToPlayer: true,
              live: { pos: V.addScaled(s14.pos, s14.fwd, 15), vel: V.clone(s14.vel), fwd: V.clone(s14.fwd), up: V.clone(s14.up), right: V.clone(s14.right) } };
big14.live.spec = big14; big14.live.kind = 'pirate'; big14.live.id = big14.id; big14.live.name = big14.name; big14.live.cls = 'pirate';
big14.live.className = big14.className; big14.live.size = big14.size; big14.live.color = big14.color; big14.live.faction = 'outlaw';
Combat.npcHull(big14);
G.sys.patrols.push(big14); G.sys._ships = null;
/* One frame, with the attacker put back 15 km ahead first and your hull
 * mended after: this is not a test of dying. */
var held14 = [[big14, 15]];
function frame14() {
  held14.forEach(function (h) {
    if (h[0].live) { h[0].live.pos = V.addScaled(G.ship.pos, G.ship.fwd, h[1]); h[0].live.vel = V.clone(G.ship.vel); }
  });
  H.frame(16);
  G.ship.hullHp = G.ship.hullMax;
}
var cv14 = global.document.getElementById('canvas'), dim14 = [cv14.width, cv14.height, global.innerWidth, global.innerHeight];
function size14(w, h, iw, ih) {
  cv14.width = w; cv14.height = h; global.innerWidth = iw === undefined ? w : iw; global.innerHeight = ih === undefined ? h : ih;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
}
var arm14 = Combat.npcArmament;
Combat.npcArmament = function (sp, y, z) { var r = arm14(sp, y, z); if (sp === big14) r.dps = Combat.weaponDps(kes14) * 1.3; return r; };
try {
  G.hitBy = { id: big14.id, star: G.here.id, t: G.t };
  frame14(); frame14();
  var full = 'standing clear: out-gunned by the Navy cutter Indomitable of Orysh';
  var drawn = function () { return H.texts.join(' ').replace(/\s+/g, ' '); };
  var cut = function () { return H.texts.some(function (x) { return /standing clear.*…$/.test(x); }); };
  size14(760, 640);
  T.bigSeat(); T.fleetTab(); G.fleetSel = 0; frame14();
  check('(the state is on the record this frame)', !!kes14.follow.fight && kes14.follow.fight.state === 'clear', JSON.stringify(kes14.follow.fight));
  check('(and this is the big seat\'s tab)', !global.Screens.fleetAtHand() && H.texts.some(function (x) { return /^FORMATIONS/.test(x); }));
  check('big seat: the whole reason is on the tab, not clipped', drawn().indexOf(full) >= 0, drawn().slice(0, 200));
  check('big seat: nothing was cut with an ellipsis', !cut());
  T.smallSeat(); T.fleetTab(); FD.pick(G, kes14.id); frame14();
  check('(and this is the console)', global.Screens.fleetAtHand() && H.texts.some(function (x) { return /^YOUR SHIPS/.test(x); }));
  check('at the console: the whole reason is on the tab, not clipped', drawn().indexOf(full) >= 0, drawn().slice(0, 200));
  check('at the console: nothing was cut with an ellipsis', !cut(), H.texts.filter(function (x) { return /standing clear/.test(x); }).join(' / '));
  check('at the console: it ran on to a second line of her row',
        H.texts.some(function (x) { return x.length > 4 && x.length < full.length && full.slice(-x.length) === x && !/clear/.test(x); }),
        H.texts.filter(function (x) { return /standing clear|Orysh/.test(x); }).join(' / '));
  /* The HOLD row on the desk quotes what she is doing: that is wrapped too. */
  var hold14 = FD.orders(G, kes14, G.t).filter(function (o) { return o.id === 'wing:hold'; })[0];
  check('the desk\'s HOLD row quotes the reason', !!hold14 && hold14.detail.indexOf(full) === 0, hold14 && hold14.detail);
  /* HOLDING FIRE IS THE LONGEST REASON THERE IS: the sentence about the
   * law, with the ship's whole name in it. It is longer than the big
   * seat's list is wide when the FORMATIONS frame stands beside it (86
   * characters at 1280 px), so that form wraps as well. A cutter of the
   * same name, lawful, held 22 km ahead (outside her own gun's 16), is
   * made the ship that last hit you, and you have not fired on her. */
  var law14 = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
  var cop14 = { id: 'tab-cop', kind: 'police', faction: law14, cls: 'police', name: 'Navy cutter Indomitable of Orysh',
                className: 'Navy cutter', color: '#9cf', size: 0.05, accel: 0.03, mode: 'attack', modeSince: 0, rail: { type: 'lifted' },
                hostileToPlayer: true,
                live: { pos: V.addScaled(G.ship.pos, G.ship.fwd, 22), vel: V.clone(G.ship.vel), fwd: V.clone(G.ship.fwd), up: V.clone(G.ship.up), right: V.clone(G.ship.right) } };
  cop14.live.spec = cop14; cop14.live.kind = 'police'; cop14.live.id = cop14.id; cop14.live.name = cop14.name; cop14.live.cls = 'police';
  cop14.live.className = cop14.className; cop14.live.size = cop14.size; cop14.live.color = cop14.color; cop14.live.faction = law14;
  Combat.npcHull(cop14);
  G.sys.patrols.push(cop14); G.sys._ships = null; held14.push([cop14, 22]);
  var full2 = 'holding fire: the Navy cutter Indomitable of Orysh is the law, and you have not fired on it';
  var cut2 = function () { return H.texts.some(function (x) { return /holding fire.*…$/.test(x); }); };
  /* 2026-12-28, after the review: naming the cutter as the ship that last
   * hit you used to be enough to change her fight. A fight is kept now
   * while its attacker is still at it (wingfight.js, "A FIGHT IS KEPT"),
   * so the first cutter stands down before the second is hers. */
  big14.hostileToPlayer = false; big14.mode = 'patrol';
  G.hitBy = { id: cop14.id, star: G.here.id, t: G.t };
  size14(1280, 720);
  T.bigSeat(); T.fleetTab(); G.fleetSel = 0; frame14();
  check('(she holds fire on the law you have not fired on)', !!kes14.follow.fight && kes14.follow.fight.state === 'holding', JSON.stringify(kes14.follow.fight));
  check('big seat, frame beside the list: the whole of the longest reason is on the tab', drawn().indexOf(full2) >= 0,
        H.texts.filter(function (x) { return /holding fire|fired on it/.test(x); }).join(' / '));
  check('big seat: none of it cut with an ellipsis', !cut2());
  check('big seat: it ran on to a second line of her row',
        H.texts.some(function (x) { x = x.replace(/^\s+/, ''); return x.length > 4 && x.length < full2.length && full2.slice(-x.length) === x && !/holding/.test(x); }),
        H.texts.filter(function (x) { return /holding fire|fired on it/.test(x); }).join(' / '));
  size14(760, 640);
  T.smallSeat(); T.fleetTab(); FD.pick(G, kes14.id); frame14();
  check('at the console: the whole of the longest reason is on the tab', drawn().indexOf(full2) >= 0,
        H.texts.filter(function (x) { return /holding fire|fired on it/.test(x); }).join(' / '));
  check('at the console: none of it cut with an ellipsis', !cut2(), H.texts.filter(function (x) { return /holding fire/.test(x); }).join(' / '));
  /* And the words go with the fight. */
  /* (Until 2026-12-28 wiping the mark ended it. The attacker stands down
   * now: the fight is kept while it is still hostile and in reach.) */
  cop14.hostileToPlayer = false; cop14.mode = 'patrol';
  G.hitBy = null; frame14();
  check('(the fight over, the words go)', !kes14.follow.fight && drawn().indexOf('standing clear') < 0 && drawn().indexOf('holding fire') < 0);
} finally {
  Combat.npcArmament = arm14;
  G.sys.patrols = G.sys.patrols.filter(function (q) { return held14.every(function (h) { return h[0] !== q; }); }); G.sys._ships = null;
  G.hitBy = null;
  size14(dim14[0], dim14[1], dim14[2], dim14[3]);
  T.smallSeat();
}

/* ---- 15. the roll of the lost (2026-12-28, Follow me stage 2) -------------
 * When a pod of yours is destroyed its people are names on a roll
 * (shippod.js, G.lost), and the Fleet tab shows it in both forms: a
 * heading and a line a person, wrapped and never clipped, then how many
 * more. The ship that did it says so on its comms row, and a pod says who
 * is aboard and when the tender is due. The roll is career data and no
 * frame removes it, so it is written by hand here. Checked at 760x640,
 * the narrowest desk, from both seats. You are flying 5 AU out with
 * Kestrel on your wing, from the section above. */
console.log('\n15. the roll of the lost, and the ship that did it');
(function () {
  var Pod = global.ShipPod, Sc = global.Screens;
  var long40 = 'Bartholomew Aurelius Vandersloot-Okonkwo';
  function entry(name, role, k) {
    return { name: name, role: role, rating: 3, ship: 'Kestrel', t: G.t - k, star: G.here.id, where: 'Mirven', served: '212 days aboard, signed on at Orysh Highport',
             signedAt: 'Orysh Highport', by: 'Black Wake', byId: 'squad-9-0', byKind: 'police' };
  }
  var three = [entry('Ada Lind', 'pilot', 3), entry(long40, 'engineer', 2), entry('Bo Marsh', 'gunner', 1)];
  var joined = function () { return H.texts.join(' ').replace(/\s+/g, ' '); };
  var lost0 = G.lost, pods0 = G.pods, wake = null, pod = null, rec = null;
  check('(the long name is forty characters)', long40.length === 40);
  try {
    size14(760, 640);
    [['big seat', function () { T.bigSeat(); T.fleetTab(); G.fleetSel = 0; }],
     ['at the console', function () { T.smallSeat(); T.fleetTab(); FD.pick(G, kes14.id); }]].forEach(function (seat) {
      var tag = seat[0] + ': ';
      G.lost = three.slice(); seat[1](); frame14();
      check(tag + '(it is that form of the tab)', Sc.fleetAtHand() === (seat[0] === 'at the console'));
      check(tag + 'the roll of the lost is on the Fleet tab', H.texts.indexOf('THE LOST') >= 0);
      check(tag + 'each name in full', G.lost.every(function (e) { return joined().indexOf(e.name) >= 0; }),
            H.texts.filter(function (x) { return /Kestrel|Okonkwo|Lind|Marsh/.test(x) && !/KESTREL/.test(x); }).join(' / '));
      check(tag + 'with her ship and who did it', joined().indexOf('Bo Marsh, gunner \u00b7 Kestrel \u00b7 Black Wake') >= 0 &&
            joined().indexOf('Vandersloot-Okonkwo, engineer \u00b7 Kestrel \u00b7 Black Wake') >= 0);
      check(tag + 'newest first', joined().indexOf('Bo Marsh') < joined().indexOf('Ada Lind') && joined().indexOf('THE LOST') < joined().indexOf('Bo Marsh'));
      check(tag + 'none of it cut with an ellipsis', !H.texts.some(function (x) { return /(Kestrel|Wake|Okonkwo|Lind|Marsh|engineer).*\u2026$/.test(x) && !/KESTREL/.test(x); }));
      check(tag + 'all three fit, so it does not say there are more', !H.texts.some(function (x) { return /^and \d+ more$/.test(x); }));
      check(tag + 'her own row is still there, whole', H.texts.some(function (x) { return /^KESTREL/.test(x); }));
      var many = [];
      for (var k = 0; k < 30; k++) many.push(entry('Hand Number ' + (k + 1), 'deckhand', 30 - k));
      G.lost = many; frame14();
      var more = H.texts.filter(function (x) { return /^and \d+ more$/.test(x); });
      var shown = many.filter(function (e) { return joined().indexOf(e.name + ',') >= 0; }).length;
      check(tag + 'with a roll too long for the frame it says how many more', more.length === 1 && shown >= 1 && shown < 30 &&
            +more[0].replace(/\D/g, '') === 30 - shown, shown + ' shown, "' + more[0] + '"');
      check(tag + 'and those it shows are the newest', joined().indexOf('Hand Number 30,') >= 0 && joined().indexOf('Hand Number 1,') < 0);
      check(tag + 'her own row is still there under a long roll', H.texts.some(function (x) { return /^KESTREL/.test(x); }));
      G.lost = []; frame14();
      check(tag + 'with nobody lost the heading is not drawn', H.texts.indexOf('THE LOST') < 0 && !H.texts.some(function (x) { return /^and \d+ more$/.test(x); }));
    });
    /* The comms rows. The ship that did it is in the sky again, 12 km
     * ahead and not hostile, so nobody is fighting while the page is read. */
    T.smallSeat();
    G.lost = three.slice();
    wake = { id: 'squad-9-0', kind: 'police', faction: 'outlaw', cls: 'police', name: 'Black Wake', className: 'Syndicate enforcer',
             color: '#c86bff', size: 0.05, accel: 0.03, mode: 'patrol', modeSince: 0, rail: { type: 'lifted' },
             live: { pos: V.addScaled(G.ship.pos, G.ship.fwd, 12), vel: V.clone(G.ship.vel), fwd: V.clone(G.ship.fwd), up: V.clone(G.ship.up), right: V.clone(G.ship.right) } };
    wake.live.spec = wake; wake.live.kind = 'police'; wake.live.id = wake.id; wake.live.name = wake.name; wake.live.cls = 'police';
    wake.live.className = wake.className; wake.live.size = wake.size; wake.live.color = wake.color; wake.live.faction = 'outlaw';
    Combat.npcHull(wake);
    G.sys.patrols.push(wake); G.sys._ships = null; held14.push([wake, 12]);
    rec = T.park('talon', 'Gannet', [global.Crew.make('Pod Pilot', 'pilot', 3), global.Crew.make('Pod Gunner', 'gunner', 3)], home9);
    rec.id += '|tab-pod'; rec.passengers = 3;
    G.pods = [];
    pod = Pod.cast(G, G.sys, rec, { pos: V.addScaled(G.ship.pos, G.ship.right, 1.5), vel: V.clone(G.ship.vel) }, null, G.t, { say: function () {} });
    G.panel = 0; frame14(); H.key('F4'); frame14();
    function open(test) {
      var list = Sc.commsContacts(), at = -1;
      list.forEach(function (c, k) { if (c.obj && c.obj.spec && test(c.obj.spec)) at = k; });
      G.commsSel = at; frame14();
      return at;
    }
    var atWake = open(function (sp) { return sp === wake; });
    check('(the ship that did it is on the comms list)', atWake >= 0);
    check('the F4 row of the ship that did it says so', joined().indexOf('killed Bo Marsh of the Kestrel') >= 0,
          H.texts.filter(function (x) { return /killed|enforcer/.test(x); }).join(' / '));
    check('and names the newest of them only', joined().indexOf('killed Ada Lind') < 0);
    var atKes = open(function (sp) { return !!sp.follower; });
    check('a ship on your wing is not said to have killed anybody', atKes >= 0 && !/killed /.test(joined()) && /on your wing/.test(joined()));
    var atPod = open(function (sp) { return !!sp.pod; });
    check('the F4 row of a pod says how many and when the tender is due', atPod >= 0 && /^5 aboard/.test(Pod.rowWords(G.pods[0], G.t)) &&
          joined().indexOf(Pod.rowWords(G.pods[0], G.t).replace(/\s+/g, ' ')) >= 0, Pod.rowWords(G.pods[0], G.t));
    G.lost = [];
    open(function (sp) { return sp === wake; });
    check('with nobody on the roll that ship\'s row says nothing of it', !/killed /.test(joined()));
  } finally {
    if (pod) Pod.remove(G, pod);
    if (rec) Fleet.remove(G, rec.id);
    G.sys.patrols = G.sys.patrols.filter(function (q) { return q !== wake; }); G.sys._ships = null;
    G.lost = lost0; G.pods = pods0; G.panel = 0;
    size14(dim14[0], dim14[1], dim14[2], dim14[3]);
    T.smallSeat();
  }
})();

/* ---- THE ROLL COSTS THE TAB WHAT IT SHOWS, NOT WHAT IT HOLDS ------------
 * (2026-12-28, the review of the finished stage). Both forms of the tab
 * asked for the whole roll, every line of it wrapped, on every frame they
 * were drawn, only to learn whether there was one and keep it five lines
 * of room; the roll is never capped. Measured by the review with 50,000
 * on it: 44 ms a frame against 2. The tab now asks for the five lines it
 * keeps room for and then for the lines it has room to draw. Counted
 * here as wraps made, which is the work: one for each entry looked at. */
console.log('\nthe roll of the lost costs the tab the lines it draws');
(function () {
  var Pod = global.ShipPod, lost0 = G.lost, rl = Pod.rollLines, wraps = 0, asked = [];
  Pod.rollLines = function (g, cols, maxLines, wrap) {
    asked.push(maxLines);
    return rl.call(this, g, cols, maxLines, function (t, c) { wraps++; return wrap(t, c); });
  };
  try {
    G.lost = [];
    for (var i = 0; i < 20000; i++) G.lost.push({ name: 'Hand ' + i, role: 'pilot', ship: 'Kestrel', star: G.here.id, by: 'Black Wake', byId: 'q' + i, t: i });
    T.bigSeat(); T.fleetTab(); wraps = 0; asked.length = 0; H.texts.length = 0; H.frame(16);
    check('big seat: the roll is on the tab, newest first, with how many more', H.texts.indexOf('THE LOST') >= 0 &&
          H.texts.some(function (x) { return /^Hand 19999, pilot/.test(x); }) && H.texts.some(function (x) { return /^and \d+ more$/.test(x); }));
    check('big seat: a frame wraps no more entries than it has lines for', wraps > 0 && wraps < 200 && asked.every(function (n) { return n < 200; }),
          wraps + ' wrapped of 20000, asked for ' + asked.join(' and ') + ' lines');
    T.smallSeat(); T.fleetTab(); wraps = 0; asked.length = 0; H.texts.length = 0; H.frame(16);
    check('(and this is the console)', global.Screens.fleetAtHand());
    check('at the console: the roll is on the tab', H.texts.indexOf('THE LOST') >= 0 && H.texts.some(function (x) { return /^Hand 19999, pilot/.test(x); }));
    check('at the console: a frame wraps no more entries than it has lines for', wraps > 0 && wraps < 200 && asked.every(function (n) { return n < 200; }),
          wraps + ' wrapped of 20000, asked for ' + asked.join(' and ') + ' lines');
  } finally {
    Pod.rollLines = rl; G.lost = lost0; G.panel = 0; T.smallSeat();
  }
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
