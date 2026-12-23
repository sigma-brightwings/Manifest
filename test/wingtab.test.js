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
      H.texts.some(function (s) { return s.indexOf('› KESTREL') === 0; }),
      H.texts.filter(function (s) { return /KESTREL/.test(s); })[0]);
check('and only her', H.texts.filter(function (s) { return s.indexOf('› ') === 0; }).length === 1);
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
H.key('Delete'); H.frame(16);
check('Delete sends Hold too', !kes.follow);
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
H.key('PageUp'); H.frame(16);
check('PageUp widens keep-off by a tenth', Math.abs(Wing.formation(G).keepKm - 2.1) < 1e-9, Wing.formation(G).keepKm);
check('and the frame shows it', texts(/keep off\s+2\.1 km/).length === 1, texts(/keep off/)[0]);
for (var pd = 0; pd < 40; pd++) H.key('PageDown');
H.frame(16);
check('PageDown stops at the least', Wing.formation(G).keepKm === Wing.leastFor(G), Wing.formation(G).keepKm + ' / ' + Wing.leastFor(G));
check('and the frame shows the least', texts(/least \d+\.\d km/).length === 1, texts(/least/)[0]);
check('the keys are written on it', texts(/formation/).length >= 1 && texts(/PgUp\/PgDn/).length === 1);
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
check('and she is the one marked', G.fleetSel === rowOf(mule) && texts(/^› MULE/).length === 1);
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
H.key('ArrowRight'); H.key('PageUp'); H.frame(16);
/* Let go: a held arrow is also the yaw. */
H.keyup('ArrowRight'); H.keyup('PageUp');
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
var muleCrew = mule.crew.slice(), muleHp = specB.hullHp, mulePos = V.clone(specB.live.pos), muleId = mule.id;
var oldShip = G.ship, credits0 = G.ship.credits;
G.ship.cargo = {}; G.ship.cargo[cid2] = 3;
T.forget();
G.ship.hullHp = 1;
Combat.damagePlayer(G, 99999, G.hooks, 'hull');
var n = G.ship;
check('your ship was destroyed', n !== oldShip && T.said(/SHIP DESTROYED/));
check('you have the Mule, not a new Talon', n.hullId === 'mule' && n.shipName === 'Mule', n.hullId + ' / ' + n.shipName);
check('where she was, at her speed', V.dist(n.pos, mulePos) < 1 && !n.docked && !n.landed, V.dist(n.pos, mulePos).toFixed(3));
check('with her crew, her hold and her hull points', n.crew.length === muleCrew.length && n.crew[0] === muleCrew[0] &&
      n.cargo[cid] === 2 && !n.cargo[cid2] && n.hullHp === muleHp, JSON.stringify(n.cargo) + ' hp ' + n.hullHp);
check('your credits came with you', n.credits === credits0);
check('she is your ship now, not a fleet record', !Fleet.byId(G, muleId) && !Wing.specOf(G.sys, mule));
check('the game says the pod reached her', T.said(/pod reached the Mule/), (G.msgLog || []).slice(-3).map(function (l) { return l.text; }).join(' | '));
check('Kestrel is no longer flying', !Wing.specOf(G.sys, kes));
check('she holds in orbit, and the order stands', !!kes.orbit && !!kes.follow && !kes.follow.live, JSON.stringify([kes.orbit, kes.follow]));
check('the game says so', T.said(/Kestrel holds where you were lost: she waits /));
var w7 = Wing.words(G, kes, G.sys, G.t);
check('the tab says why she waits', /waiting: you lost your ship/.test(w7.doing), w7.doing);
for (fr = 0; fr < 20; fr++) H.frame(50);
check('the game still runs with you aboard her', G.ship === n && n.hullHp === muleHp && isFinite(n.pos.x));

/* NOBODY ON YOUR WING: the old rule, a new Talon above your home world. */
console.log('\n8. with nobody on your wing, losing your ship is what it was');
G.fleet = []; T.forget();
var ship8 = G.ship; G.ship.hullHp = 1;
Combat.damagePlayer(G, 99999, G.hooks, 'hull');
check('a new Talon, and the pod was recovered', G.ship !== ship8 && G.ship.hullId === 'talon' && T.said(/pod recovered above/));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
