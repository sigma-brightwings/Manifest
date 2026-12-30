/* wingfight.test.js - a ship on your wing fights beside you: the rules
 * (2026-12-28, Follow me stage 2).
 *
 * The owner asked (2026-12-23) that a ship following you join your fight
 * when her weapons match or exceed the attacker's, measured against that
 * attacker. This file pins the rules src/wingfight.js holds, a section at
 * a time as the stage is built. Section 1 is what her weapons are and the
 * one comparison the target panel and the rule both read. Section 2 is
 * her live ship: the shield she has fitted, and whether she is armed.
 * Section 3 is whom she engages: the ship that last hit you, else the
 * hostile ship you have locked, and the law only once you have fired on
 * it. Section 4 flies, to see a real hit name the real ship. Section 5
 * is what she does about the fight: fighting, standing clear or holding
 * fire, each with its reason. Section 6 flies it: she opens to the
 * stand-clear distance, says so once, and rejoins. Section 7 is every way
 * the flying ends, each of which must end the words too.
 *
 * It boots the real game (wing-helpers.js -> headless-boot.js) because her
 * weapons are read from the real equipment table and the attacker's from
 * the real target panel figure.
 *
 *     node test/wingfight.test.js
 */
'use strict';
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
var Combat = global.Combat, WF = global.WingFight;
check('(the module is loaded)', !!WF);
if (!WF) { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }

/* TEST SHIPS NEED THEIR OWN IDS. Fleet.record builds an id from the game
 * clock, the hull and the number of fitted items, so three Talons parked
 * in one instant share one. Every ship here is parked through this. */
function park(hull, name) { var r = T.park(hull, name); r.id += '|' + name; return r; }

/* ---- 1. her weapons are her fit, and the comparison ---------------------- */
console.log('1. her weapons, and the comparison');
var kes = park('talon', 'Kestrel');     kes.fit = { hardpoint0: 'phpulse' };
var dig = park('talon', 'Digger');      dig.fit = { hardpoint0: 'mininglaser', hardpoint1: 'miningcannon' };
var bare = park('talon', 'Bare');
check('(the test ships have ids of their own)', kes.id !== dig.id && dig.id !== bare.id);
var pirate = { id: 'p1', kind: 'pirate', faction: 'outlaw', cls: 'pirate', name: 'Scrag' };
var navy   = { id: 'n1', kind: 'navy', faction: 'mirven', cls: 'navy', name: 'Navy cutter' };
var tender = { id: 't1', kind: 'tender', cls: 'tender', name: 'Samaritan' };

check('her weapons are the guns in her fit', WF.weapons(kes).length === 1 && WF.weapons(kes)[0].item.id === 'phpulse');
check('a mining laser is not a weapon', WF.weapons(dig).length === 0);
check('and adds nothing to her side of the comparison', Combat.weaponDps(dig) === 0);
check('your own panel still counts what it counted', Combat.playerDps(dig) > 0);
check('an empty fit is no weapons', WF.weapons(bare).length === 0);
var m = WF.matchUp(pirate, kes);
check('the ratio is theirs over hers, the panel\'s figure', Math.abs(m.ratio - Combat.npcArmament(pirate, null, kes).vsYou) < 1e-9, m.ratio);
check('both sides are on the answer', m.theirs === Combat.npcArmament(pirate, null).dps && m.hers === Combat.weaponDps(kes), m.theirs + ' / ' + m.hers);
check('a pirate against a pulse laser: she has the edge', m.band === 'edge' && !WF.outGunned(pirate, kes));
check('unarmed against anything armed is out-gunned', WF.matchUp(pirate, bare).ratio === Infinity && WF.outGunned(pirate, bare));
check('mining lasers only: out-gunned, whatever your panel says', WF.outGunned(pirate, dig));
check('an unarmed attacker out-guns nobody', WF.matchUp(tender, bare).ratio === 0 && !WF.outGunned(tender, bare));
/* Measured 2026-12-28 (tools/measure-wingfight.js arms): the heaviest gun
 * an attacker has against the weakest weapon there is comes to 1.16. */
check('a navy mass driver against one pulse laser is even, and she fights',
      WF.matchUp(navy, kes).band === 'even' && !WF.outGunned(navy, kes), WF.matchUp(navy, kes).ratio.toFixed(2));
check('1.25 exactly is even, and she fights', Combat.armsBand(1.25) === 'even');
check('just over is out-gunned', Combat.armsBand(1.2501) === 'out-guns');
check('under 0.8 is the edge', Combat.armsBand(0.79) === 'edge' && Combat.armsBand(0.8) === 'even');
check('nothing to compare is no band', Combat.armsBand(undefined) === null);
check('the two lines are the panel\'s', Combat.ARMS_OUTGUN === 1.25 && Combat.ARMS_EDGE === 0.8);
check('asking did not settle the attacker\'s rack', pirate.rack === undefined);
/* The rule reaches Combat when it is asked, not when it was loaded: a
 * later section swaps npcArmament to stage an attacker. */
var realArm = Combat.npcArmament;
Combat.npcArmament = function () { return { armed: true, dps: 1000 }; };
var swapped = WF.matchUp(pirate, kes).theirs;
Combat.npcArmament = realArm;
check('the comparison asks Combat at call time', swapped === 1000, swapped);
/* The panel and the rule read one pair of numbers. */
var src = require('fs').readFileSync(require('path').join(__dirname, '../src/main.js'), 'utf8');
check('the target panel no longer carries its own 1.25', !/vs > 1\.25/.test(src) && /armsBand\(/.test(src));

/* ---- 2. the live ship carries her shield, and knows she is armed ----------
 *
 * Her live spec's `cls` is her hull's mesh, and three of combat's class
 * tables are keyed by it: a Samaritan (mesh `tender`) with a gun read as
 * unarmed, and every hull got the shield of whatever class its mesh was
 * named after, or none. These lift her with Wing.specFor directly; nothing
 * is flown. */
console.log('\n2. her live ship: shield and arms from her fit');
var Wing = global.Wing;
var st = { pos: G.ship.pos, vel: G.ship.vel };
var sam = park('samaritan', 'Mercy');   sam.fit = { hardpoint0: 'phpulse', internal0: 'shield' };
var wren = park('wren', 'Sparrow');
var sSam = Wing.specFor(G, sam, G.sys, st), sWren = Wing.specFor(G, wren, G.sys, st), sKes = Wing.specFor(G, kes, G.sys, st);
check('a Samaritan with a gun is armed, whatever her mesh', sSam.cls === 'tender' && Combat.isArmedNpc(sSam));
check('a Wren with none is not', !Combat.isArmedNpc(sWren));
check('a Talon with a pulse laser is', Combat.isArmedNpc(sKes));
check('a Talon with only mining lasers is not', !Combat.isArmedNpc(Wing.specFor(G, dig, G.sys, st)));
check('her shield is the generator she has fitted', sSam.shieldMax === Combat.MODULES.shield.cap && sSam.shieldHp === sSam.shieldMax);
check('no generator, no shield', sKes.shieldMax === 0 && sKes.shieldHp === 0);
check('Wing.shieldCap is that figure', Wing.shieldCap(sam) === Combat.MODULES.shield.cap && Wing.shieldCap(kes) === 0 && Wing.shieldCap(null) === 0);
var fitted = 0;
var bad = Object.keys(Combat.HULLS).filter(function (h) {
  var r = park(h, 'x-' + h), a = Wing.specFor(G, r, G.sys, st);
  r.fit = { internal0: 'shield' };
  var b = Wing.specFor(G, r, G.sys, st);
  global.Fleet.remove(G, r.id);
  if (Combat.fittedList(r).length) fitted++;
  return a.shieldMax !== 0 || (Combat.fittedList(r).length && b.shieldMax !== Combat.MODULES.shield.cap);
});
check('every hull: shield from the fit, never from the mesh', !bad.length, bad.join(' '));
check('(and that was asked of hulls that can fit one)', fitted > 0, fitted + ' of ' + Object.keys(Combat.HULLS).length);
check('asking the class table changes nothing', Combat.npcShield(sKes) === 0 && sKes.shieldMax === 0);
check('nor for a mesh the table has a row for', Combat.npcShield(sSam) === Combat.MODULES.shield.cap);
sam.shieldHp = 12;
check('a shield half down comes back half down', Wing.specFor(G, sam, G.sys, st).shieldHp === 12);
sam.shieldHp = 999;
check('a figure over the generator\'s is held to it', Wing.specFor(G, sam, G.sys, st).shieldHp === Combat.MODULES.shield.cap);
sam.shieldHp = -3;
check('and one under nothing is nothing', Wing.specFor(G, sam, G.sys, st).shieldHp === 0);
delete sam.shieldHp;
check('a record from before this field has it full', Wing.specFor(G, sam, G.sys, st).shieldHp === Combat.MODULES.shield.cap);
check('the record of a live ship is found by her spec', WF.recOf(G, sKes) === kes && WF.recOf(G, pirate) === null && WF.recOf(G, null) === null);
var arms = Combat.npcArmament(sKes, null, G.ship);
check('scanned, she shows her own guns, not a trader\'s', arms.armed && Math.abs(arms.dps - Combat.weaponDps(kes)) < 1e-9, arms.text);
check('by the gun\'s name and reach', arms.gun === Combat.EQUIPMENT.phpulse.name && arms.range === Combat.EQUIPMENT.phpulse.range && arms.rack === null, arms.gun + ' to ' + arms.range);
check('and an unarmed one reads unarmed', Combat.npcArmament(sWren, null, G.ship).armed === false);
/* Two guns: the count, the sum, and the longer reach. */
var two = park('talon', 'Pair');        two.fit = { hardpoint0: 'phpulse', hardpoint1: 'phpulse' };
var arms2 = Combat.npcArmament(Wing.specFor(G, two, G.sys, st), null, G.ship);
check('two guns read as two', WF.weapons(two).length === 2 ? arms2.gun === '2 guns' && Math.abs(arms2.dps - 2 * arms.dps) < 1e-9 : true, arms2.text);
/* Without the module she is what she was before this stage (Review
 * Focus 4): unarmed by her spec, and the panel's older rows answer. */
var keepWF = global.WingFight; global.WingFight = undefined;
var sOld = Wing.specFor(G, kes, G.sys, st), threw = null, oldArms = null;
try { oldArms = Combat.npcArmament(sKes, null, G.ship); } catch (e) { threw = e; }
global.WingFight = keepWF;
check('without the fighting module she lifts unarmed and nothing throws', sOld.armed === false && !threw && !!oldArms, threw ? String(threw) : '');
/* A live ship whose record is gone falls through the same way. */
var ghost = Wing.specFor(G, kes, G.sys, st); ghost.fleetId = 'nobody';
check('a live ship with no record does not throw', !!Combat.npcArmament(ghost, null, G.ship));

/* ---- 3. whom she engages ---------------------------------------------------
 *
 * She never starts a fight. Hers is the ship that last hit you, while it
 * is still at it; failing that, the ship you have locked, if it is
 * attacking you or you have fired on it and it is hostile. Nothing is
 * flown here: the hits are dealt by hand.
 *
 * A FIGHT LEFT RUNNING KILLS THE TEST'S PLAYER. A hostile spec left in
 * sys.patrols goes on firing through every later frame, so each ship this
 * file makes is remembered and fresh() takes them all out again. */
console.log('\n3. whom she engages');
var V = global.V;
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
var HOOKS = { say: function () {}, sound: function () {} };
var lawFaction = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
var pir = ship('e-pir', 'pirate', 'outlaw', 'Scrag'), cop = ship('e-cop', 'police', lawFaction, 'Mirven cutter');
check('(the pirate is armed and the cutter is the law)', Combat.isArmedNpc(pir) && global.Aggression.lawful(cop));
check('nobody has hit you: she engages nobody', WF.engages(G, G.sys, G.t) === null);
pir.hostileToPlayer = true; pir.mode = 'attack';
check('hostile, unlocked and has not hit you: not yet her fight', WF.engages(G, G.sys, G.t) === null);
G.navTarget = { kind: 'ship', id: pir.id };
check('locked and attacking you, no hit either way: that ship', WF.engages(G, G.sys, G.t) === pir);
G.navTarget = null;
Combat.damagePlayer(G, 1, HOOKS, Combat.NPC_GUN, pir.live.pos, pir);
check('the ship that last hit you', WF.engages(G, G.sys, G.t) === pir);
check('recorded with the star it happened at', G.hitBy.id === pir.id && G.hitBy.star === G.here.id && G.hitBy.t === G.t);
Combat.damagePlayer(G, 1, HOOKS, null, pir.live.pos);
check('a hit with no ship behind it (a blast, a platform) changes nothing', G.hitBy.id === pir.id && WF.engages(G, G.sys, G.t) === pir);
/* A missile knows its launcher by id, not by spec. */
G.hitBy = null;
Combat.damagePlayer(G, 1, HOOKS, null, pir.live.pos, pir.id);
check('a hit that names its ship by id is the same mark', G.hitBy && G.hitBy.id === pir.id && WF.engages(G, G.sys, G.t) === pir);
pir.dead = true;
check('dead, it is nobody', WF.engages(G, G.sys, G.t) === null);
pir.dead = false; pir.disabled = 'drive';
check('disabled, it is nobody', WF.engages(G, G.sys, G.t) === null);
pir.disabled = null; pir.surrendered = true;
check('struck, it is nobody', WF.engages(G, G.sys, G.t) === null);
pir.surrendered = false;
var pirLive = pir.live; pir.live = null;
check('asleep on its rail, it is nobody', WF.engages(G, G.sys, G.t) === null);
pir.live = pirLive;
check('(and awake again it is hers)', WF.engages(G, G.sys, G.t) === pir);
pir.hostileToPlayer = false; pir.mode = 'shadow';
check('no longer hostile, it is nobody', WF.engages(G, G.sys, G.t) === null);
/* Review Focus 6: ids are reused from star to star. */
pir.hostileToPlayer = true; pir.mode = 'attack'; G.hitBy = { id: pir.id, star: 'another-star', t: G.t };
check('a hit recorded at another star names nobody here', WF.engages(G, G.sys, G.t) === null);
G.navTarget = { kind: 'ship', id: pir.id }; G.lockFiredOn = { id: pir.id, star: 'another-star', t: G.t };
pir.hostileToPlayer = false; pir.mode = 'shadow'; pir.defending = false;
check('nor does a shot of yours recorded at another star', WF.engages(G, G.sys, G.t) === null);
G.navTarget = null; G.lockFiredOn = null;
/* 2026-12-28, after the review: "a jump forgets who hit you and whom you
 * fired on" was read here off the text of main.js with a regex, which
 * would have gone on passing with an early return above those lines and
 * failed on a harmless move of them. It is flown now, with both marks
 * set and a real jump: test/wingfightplay.test.js, section G, under the
 * same name. */
/* Neither mark is saved, and a new career starts with neither. */
G.hitBy = { id: 'x', star: G.here.id, t: G.t }; G.lockFiredOn = { id: 'x', star: G.here.id, t: G.t };
var snap = JSON.stringify(global.Save.snapshot ? global.Save.snapshot(G) : {});
check('neither mark is in a save', !/"hitBy"|"lockFiredOn"/.test(snap));
/* "And New career clears both" was a regex over save.js; since
 * 2026-12-28 Save.blank is called, at the end of this file (it empties
 * a career, so it is given one of its own, last). The version is read
 * from the snapshot a save is made of. */
check('(the save version is still 6)', JSON.parse(snap).v === 6, JSON.parse(snap).v);
/* Failing that: the hostile ship you have locked. */
G.hitBy = null; G.lockFiredOn = null; G.navTarget = { kind: 'ship', id: cop.id };
check('a lock alone on a ship that is not attacking is not a fight', WF.engages(G, G.sys, G.t) === null);
/* Another ship's shot at her is not yours. */
Combat.damageNpc(G.sys, G, cop, 1, G.t, HOOKS, null, null, pir);
check('another ship\'s hit on her is not your shot', cop.firedOnByYou === undefined && !G.lockFiredOn && cop.lastHitBy === pir);
Combat.damageNpc(G.sys, G, cop, 1, G.t, HOOKS);
check('locked, fired on and now hostile: that ship',
      WF.engages(G, G.sys, G.t) === cop && cop.firedOnByYou === G.t && G.lockFiredOn.id === cop.id && G.lockFiredOn.star === G.here.id);
check('and the last to hit her was you', cop.lastHitBy === null);
G.navTarget = null;
check('lock dropped: not that ship', WF.engages(G, G.sys, G.t) === null);
/* A shot that hits a ship you have not locked marks the ship, not the lock. */
var by2 = ship('e-by', 'pirate', 'outlaw', 'Bystander');
G.lockFiredOn = null;
Combat.damageNpc(G.sys, G, by2, 1, G.t, HOOKS);
check('a hit on a ship you have not locked is no lock fired on', by2.firedOnByYou === G.t && G.lockFiredOn === null);
check('and she is not her fight until she hits you or you lock her', WF.engages(G, G.sys, G.t) === null);
by2.hostileToPlayer = false; by2.mode = 'shadow';
/* A trader that hit you and then turned on her. sKes is her live spec
 * from section 2. */
var trd = ship('e-trd', 'trader', 'mirven', 'Dray'); trd.defending = true;
Combat.damagePlayer(G, 1, HOOKS, Combat.TRADER_GUN, trd.live.pos, trd);
check('a trader firing as she runs from you is her fight', WF.engages(G, G.sys, G.t) === trd);
trd.defending = false; trd.target = sKes; trd.defendTarget = sKes;
check('one that has turned on your follower still is', !Combat.shootsAtYou(trd) && WF.engages(G, G.sys, G.t) === trd);
trd.target = pir; trd.defendTarget = pir;
check('one that has turned on a stranger is not', WF.engages(G, G.sys, G.t) === null);
trd.target = null; trd.defendTarget = null;
check('one that has given it up is not', WF.engages(G, G.sys, G.t) === null);
/* Never one of yours, however the marks read. */
var mine = Wing.specFor(G, kes, G.sys, st); mine.hostileToPlayer = true;
G.sys.patrols.push(mine); made.push(mine);
G.hitBy = { id: mine.id, star: G.here.id, t: G.t }; G.navTarget = { kind: 'ship', id: mine.id };
check('never a ship of yours', WF.engages(G, G.sys, G.t) === null);
mine.follower = false; mine.pod = true;
check('never a pod', WF.engages(G, G.sys, G.t) === null);
G.hitBy = null; G.navTarget = null;
check('a game with no patrols at all is nobody, and does not throw', WF.engages(G, {}, G.t) === null && WF.engages(G, null, G.t) === null);
/* ---- 3, continued: what the review of 2026-12-28 found ----------------------
 *
 * TWO PARTS OF THE RULE WERE NOT PINNED: with either one broken, every
 * check in this file still passed (the reviewer's mutation runs). */
var first3 = ship('e-first', 'pirate', 'outlaw', 'First'), second3 = ship('e-second', 'pirate', 'outlaw', 'Second');
first3.hostileToPlayer = second3.hostileToPlayer = true; first3.mode = second3.mode = 'attack';
G.hitBy = { id: first3.id, star: G.here.id, t: G.t }; G.navTarget = { kind: 'ship', id: second3.id };
check('(both are attacking you: one hit you, the other is locked)', Combat.shootsAtYou(first3) && Combat.shootsAtYou(second3));
check('the ship that last hit you comes before the ship you have locked', WF.engages(G, G.sys, G.t) === first3);
G.hitBy = null;
check('(and with no hit it is the locked one)', WF.engages(G, G.sys, G.t) === second3);
first3.dead = true; second3.dead = true;
var runner3 = ship('e-runner', 'trader', 'mirven', 'Runner');
G.navTarget = { kind: 'ship', id: runner3.id }; G.lockFiredOn = { id: runner3.id, star: G.here.id, t: G.t };
check('(locked, and marked as fired on at this star; she is not hostile and is not shooting)',
      !runner3.hostileToPlayer && !Combat.shootsAtYou(runner3) && G.lockFiredOn.star === G.here.id);
check('a ship you locked and fired on that has not turned hostile is not her fight', WF.engages(G, G.sys, G.t) === null);
runner3.hostileToPlayer = true;
check('(hostile, it is)', WF.engages(G, G.sys, G.t) === runner3);
runner3.dead = true; G.navTarget = null; G.lockFiredOn = null;

/* A FIGHT HAS A REACH. As first built the ship that last hit you was her
 * fight at any distance. `at3` puts a ship that many km off your beam. */
function at3(spx, km) { spx.live.pos = V.addScaled(G.ship.pos, G.ship.right, km); spx.live.vel = V.clone(G.ship.vel); }
var gunFar = Math.max.apply(null, [Combat.NPC_GUN, Combat.POLICE_GUN, Combat.SYNDICATE_GUN, Combat.NPC_DRIVER, Combat.TRADER_GUN].map(function (g) { return g.range; }));
check('(the longest gun an NPC fires is inside the stand-clear distance)', WF.gunReach() === gunFar && gunFar < WF.STAND_CLEAR_KM, gunFar + ' / ' + WF.STAND_CLEAR_KM);
var far3 = ship('e-far', 'pirate', 'outlaw', 'Farther'); far3.hostileToPlayer = true; far3.mode = 'attack';
G.hitBy = { id: far3.id, star: G.here.id, t: G.t };
at3(far3, WF.STAND_CLEAR_KM - 0.5);
check('the ship that hit you, just inside the stand-clear distance from you: still her fight', WF.engages(G, G.sys, G.t) === far3);
at3(far3, WF.STAND_CLEAR_KM + 0.5);
check('past it: no longer the fight, though it is hostile and hit you last', far3.hostileToPlayer && WF.engages(G, G.sys, G.t) === null);
G.navTarget = { kind: 'ship', id: far3.id };
check('nor by your lock on it', Combat.shootsAtYou(far3) && WF.engages(G, G.sys, G.t) === null);
G.navTarget = null;
/* Her live ship, in the sky this time: the rest is asked for her. */
var hers3 = Wing.specFor(G, kes, G.sys, { pos: V.addScaled(G.ship.pos, G.ship.right, WF.STAND_CLEAR_KM + 0.5 + gunFar - 1), vel: G.ship.vel });
G.sys.patrols.push(hers3); made.push(hers3);
check('but within a gun\'s reach of HER it is still her fight, wherever you are',
      V.dist(hers3.live.pos, far3.live.pos) < gunFar && WF.engages(G, G.sys, G.t, hers3) === far3 && WF.engages(G, G.sys, G.t) === null);
hers3.live.pos = V.addScaled(G.ship.pos, G.ship.right, -2);
check('(and out of that reach it is not)', WF.engages(G, G.sys, G.t, hers3) === null);
/* THE LINE HAS A BAND (2026-12-28, the recheck of the review's fixes). With
 * one line at STAND_CLEAR_KM a hostile ship weaving across it turned the
 * fight on and off: 30 lines in 120 s, "rejoins" and "stands clear" in
 * turn. A fight already hers is kept KEEP_KM further out than one is
 * taken up. */
hers3.fightId = far3.id;
check('a fight already hers is kept a little past the line where one is taken up',
      WF.KEEP_KM > 0 && WF.engages(G, G.sys, G.t, hers3) === far3, String(WF.KEEP_KM));
at3(far3, WF.STAND_CLEAR_KM + WF.KEEP_KM + 0.5);
check('past the band it is dropped', WF.engages(G, G.sys, G.t, hers3) === null);
delete hers3.fightId;
at3(far3, WF.STAND_CLEAR_KM + 0.5);
check('and a fight not yet hers is still not taken up inside the band', WF.engages(G, G.sys, G.t, hers3) === null);
/* A ship that has broken off is the fight only while a gun still reaches. */
far3.mode = 'breakoff'; at3(far3, gunFar + 1);
check('a ship that has broken off, past the longest gun\'s reach of you: not the fight', gunFar + 1 <= WF.STAND_CLEAR_KM && WF.engages(G, G.sys, G.t, hers3) === null);
at3(far3, gunFar - 1);
check('one that has broken off and is still inside a gun\'s reach: still the fight', WF.engages(G, G.sys, G.t, hers3) === far3);
far3.mode = 'attack'; far3.dead = true; G.hitBy = null;

/* SHE HAS HER OWN ATTACKER AS WELL AS YOURS. None of these ships has hit
 * you and none is locked. */
var mate3 = ship('e-mate', 'police', 'outlaw', 'Ledger');
mate3.target = hers3; mate3.mode = 'chase';
check('(a ship whose target is her, not hostile to you)', !mate3.hostileToPlayer && !Combat.shootsAtYou(mate3) && WF.engages(G, G.sys, G.t) === null);
check('aiming at her but not yet fired on her: not yet her fight', WF.engages(G, G.sys, G.t, hers3) === null);
WF.firedOn(hers3, mate3, G.t);
check('aiming at her and has fired on her: her fight', WF.engages(G, G.sys, G.t, hers3) === mate3);
check('and still nobody\'s fight asked for you alone', WF.engages(G, G.sys, G.t) === null);
mate3.target = null;
check('given it up, it is not', WF.engages(G, G.sys, G.t, hers3) === null);
mate3.defendTarget = hers3;
check('(defending against her counts as aiming at her)', WF.engages(G, G.sys, G.t, hers3) === mate3);
mate3.disabled = 'drive';
check('beaten, it is nobody', WF.engages(G, G.sys, G.t, hers3) === null);
mate3.disabled = null; at3(mate3, 500);
check('out of reach of you both, it is nobody', WF.engages(G, G.sys, G.t, hers3) === null);
at3(mate3, 10); mate3.dead = true;
var tend3 = ship('e-tend', 'tender', 'mirven', 'Samaritan'); tend3.target = hers3; WF.firedOn(hers3, tend3, G.t);
check('an unarmed ship is never her attacker', !Combat.isArmedNpc(tend3) && WF.engages(G, G.sys, G.t, hers3) === null);
tend3.dead = true;
/* The ship that last hit her. */
var hit3 = ship('e-hit', 'pirate', 'outlaw', 'Scrag'); hit3.hostileToPlayer = true; hit3.mode = 'attack';
check('hostile and has done nothing to either of you: nobody\'s fight', WF.engages(G, G.sys, G.t, hers3) === null);
hers3.lastHitBy = hit3;
check('the hostile ship that last hit HER is her fight, though it never hit you', G.hitBy === null && WF.engages(G, G.sys, G.t, hers3) === hit3);
hit3.hostileToPlayer = false; hit3.mode = 'shadow';
check('one that last hit her and is no longer at it is not', WF.engages(G, G.sys, G.t, hers3) === null);
hit3.hostileToPlayer = true; hit3.mode = 'attack';
/* One she hit last (so it aims at her, aimAt) that has fired on her. */
var shot3 = ship('e-shot', 'pirate', 'outlaw', 'Cutpurse'); shot3.hostileToPlayer = true; shot3.mode = 'attack';
shot3.lastHitBy = hers3; WF.firedOn(hers3, shot3, G.t);
check('the ship that last hit her comes before one that has only fired on her', WF.engages(G, G.sys, G.t, hers3) === hit3);
hit3.dead = true;
check('and then the one that fired on her', WF.engages(G, G.sys, G.t, hers3) === shot3);
var shot3b = ship('e-shot2', 'pirate', 'outlaw', 'Wisp'); shot3b.hostileToPlayer = true; shot3b.mode = 'attack';
shot3b.lastHitBy = hers3; WF.firedOn(hers3, shot3b, G.t + 1);
check('of two that fired on her, the more recent', WF.engages(G, G.sys, G.t, hers3) === shot3b);
/* Your own attacker still comes before hers. */
var yours3 = ship('e-yours', 'pirate', 'outlaw', 'Rover'); yours3.hostileToPlayer = true; yours3.mode = 'attack';
G.hitBy = { id: yours3.id, star: G.here.id, t: G.t };
check('the ship that last hit you comes before her own attacker', WF.engages(G, G.sys, G.t, hers3) === yours3);
/* A FIGHT IS KEPT WHILE ITS ATTACKER IS STILL AT IT. */
hers3.fightId = shot3.id;
check('the ship she is already fighting is kept, whoever hit you since', WF.engages(G, G.sys, G.t, hers3) === shot3);
shot3.dead = true;
check('and when it drops out the newest hitter takes over', WF.engages(G, G.sys, G.t, hers3) === yours3);
hers3.fightId = 'no-such-ship';
check('a fight id that names nobody is nobody', WF.engages(G, G.sys, G.t, hers3) === yours3);
var idle3 = ship('e-idle', 'trader', 'mirven', 'Dray');
hers3.fightId = idle3.id;
check('nor does one that names a ship that is not attacking anybody', WF.engages(G, G.sys, G.t, hers3) === yours3);
/* The fight she is in is kept on her live ship, never read from her
 * record: a record comes out of a save. */
yours3.dead = true; G.hitBy = null; shot3b.dead = true;
var bystander3 = ship('e-bys', 'pirate', 'outlaw', 'Lurker'); bystander3.hostileToPlayer = true; bystander3.mode = 'attack';
delete hers3.fightId; delete hers3.firedOnBy; hers3.lastHitBy = null;
var keepFollow3 = kes.follow;
kes.follow = { live: true, fight: { id: bystander3.id, state: 'fighting', why: null, vs: 'the Lurker' } };
check('a fight written on her record (a save) names nobody: a hostile ship that has done nothing is not her fight',
      WF.engages(G, G.sys, G.t, hers3) === null && WF.assess(G, G.sys, kes, hers3, G.t) === null);
kes.follow = keepFollow3; if (!kes.follow) delete kes.follow;
check('WingFight.firedOn notes nothing for a ship that is not yours, and does not throw',
      (WF.firedOn(bystander3, hit3, G.t), bystander3.firedOnBy === undefined) && (WF.firedOn(null, hit3, G.t), WF.firedOn(hers3, null, G.t), true));
G.hitBy = null; G.navTarget = null;

/* The law. */
var cop2 = ship('e-cop2', 'police', cop.faction, 'Second cutter');
check('she will not fire on the law first, and says why',
      WF.mayFire(G, cop2).ok === false && /is the law, and you have not fired on it/.test(WF.mayFire(G, cop2).why), WF.mayFire(G, cop2).why);
check('the reason is a lower-case clause that names the ship', /^the Second cutter is the law/.test(WF.mayFire(G, cop2).why));
check('she will once you have', WF.mayFire(G, cop).ok === true);
check('one cutter at a time: your shot at the first is no leave for the second', WF.mayFire(G, cop2).ok === false);
check('a pirate needs no asking', WF.mayFire(G, pir).ok === true);
var syn = ship('e-syn', 'police', 'outlaw', 'Enforcer');
check('a Syndicate enforcer is not the law', WF.mayFire(G, syn).ok === true);
var hun = ship('e-hun', 'navy', cop.faction, 'Naval hunter'); hun.hunter = true;
check('a naval hunter is the law too: she holds fire on one until you fire', WF.mayFire(G, hun).ok === false);
check('nobody to fire on is a refusal, not a throw', WF.mayFire(G, null).ok === false);
/* The three callers pass the shooter: an NPC's gun, its missile and its
 * slug. Until 2026-12-28 that was three regexes here over the text of
 * combat.js and massdriver.js. Each is flown in section 4 now, where a
 * real shot of each kind lands and the mark is read. */
fresh();
check('(nothing this section made is left in the sky)', !G.sys.patrols.some(function (o) { return /^e-/.test(String(o.id)); }) && G.hitBy === null);

/* ---- 4. a real hit names the real ship ------------------------------------
 *
 * Flown: you are off the port with a hostile pirate 6 km away at your own
 * velocity. An NPC's shot at you is rolled with Math.random (combat.js
 * updateNpcFire, older than this stage and left alone) and at its floor
 * misses eight times in nine, so the roll is pinned for these seconds and
 * put back. Your hull is mended every frame: this is not a test of dying. */
console.log('\n4. flown: a real hit names the real ship');
var Sim = global.Sim;
/* frames(n), frames(n, dt), frames(n, opt) or frames(n, dt, opt).
 * `opt.hold` is [spec, km], or a list of those: before each frame that
 * ship is put that many km ahead of you, at your velocity, so a staged
 * attacker stays where the section wants it (15 km is outside NPC_GUN's
 * 12, so a pirate held there never fires). `opt.mortal` leaves your hull
 * unmended. */
function frames(n, dt, opt) {
  if (dt && typeof dt === 'object') { opt = dt; dt = undefined; }
  var held = !opt || !opt.hold ? [] : Array.isArray(opt.hold[0]) ? opt.hold : [opt.hold];
  for (var i = 0; i < n; i++) {
    for (var h = 0; h < held.length; h++) {
      var hs = held[h][0];
      if (hs && hs.live) { hs.live.pos = V.addScaled(G.ship.pos, G.ship.fwd, held[h][1]); hs.live.vel = V.clone(G.ship.vel); }
    }
    H.frame(dt || 16);
    if (!(opt && opt.mortal)) G.ship.hullHp = G.ship.hullMax;
  }
}
function seconds(sec, opt) { frames(Math.round(sec * 20), 50, opt); }
/* Flying, with nothing of a port or a pad still holding you. */
function flying() {
  var s = G.ship;
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
  if (G.cruise) H.key('z');
}
var port = G.sys.byId[G.ship.docked];          // the port you started at
function flyOut(km) {
  var s = G.ship, p = G.sys.byId[s.docked];
  Sim.undockShip(s, G.sys, G.t, 0.003);
  var ps = Sim.bodyState(p, G.sys, G.t), hs = Sim.bodyState(p.parentBody, G.sys, G.t);
  var out = V.norm(V.sub(ps.pos, hs.pos));
  s.pos = V.addScaled(ps.pos, out, p.radius + km); s.vel = V.clone(ps.vel);
  flying();
}
flyOut(40);
frames(3);
fresh();
var pir4 = ship('e-pir4', 'pirate', 'outlaw', 'Scrag', 6);
pir4.hostileToPlayer = true; pir4.mode = 'attack';
check('(you are flying, and nobody has hit you)', !G.ship.docked && !G.ship.landed && G.hitBy === null);
var rnd = Math.random; Math.random = function () { return 0; };
try { seconds(5); } finally { Math.random = rnd; }
check('a real hit names the real ship', !!G.hitBy && G.hitBy.id === pir4.id, G.hitBy ? G.hitBy.id : 'nobody');
check('at this star, on this clock', !!G.hitBy && G.hitBy.star === G.here.id && G.hitBy.t <= G.t && G.t - G.hitBy.t < 6);
check('and she is the ship a follower would engage', WF.engages(G, G.sys, G.t) === pir4);
fresh();
/* The other two things an NPC hits you with (2026-12-28; they were read
 * off the source until then). A lawful cutter held outside its gun and
 * inside its missile's reach can hit you with nothing but a missile, and
 * a Syndicate enforcer carries the mass driver, whose shot at you is a
 * slug that is flown (massdriver.js), not a roll. */
var cut4 = ship('e-cut4', 'police', lawFaction, 'Mirven cutter', 22);
cut4.hostileToPlayer = true; cut4.mode = 'attack';
check('(the cutter is outside its gun and inside its missile)', 22 > Combat.POLICE_GUN.range && 22 < Combat.POLICE_MISSILE.range);
Math.random = function () { return 0; };
try { for (var m4 = 0; m4 < 20 * 120 && !(G.hitBy && G.hitBy.id === cut4.id); m4++) frames(1, 50, { hold: [cut4, 22] }); } finally { Math.random = rnd; }
check('an NPC missile that lands names its launcher', !!G.hitBy && G.hitBy.id === cut4.id && G.hitBy.star === G.here.id, G.hitBy ? G.hitBy.id : 'nobody');
cut4.dead = true; fresh(); G.wanted = {}; G.pendingReport = null;
var enf4 = ship('e-enf4', 'police', 'outlaw', 'Enforcer', 6);
enf4.hostileToPlayer = true; enf4.mode = 'attack';
check('(the enforcer carries the mass driver)', Combat.carriesDriver(enf4));
Math.random = function () { return 0.01; };
try { for (var s4 = 0; s4 < 20 * 120 && !(G.hitBy && G.hitBy.id === enf4.id); s4++) frames(1, 50, { hold: [enf4, 6] }); } finally { Math.random = rnd; }
check('an NPC slug that lands names the ship that fired it', !!G.hitBy && G.hitBy.id === enf4.id, G.hitBy ? G.hitBy.id : 'nobody');
enf4.dead = true; fresh(); G.wanted = {}; G.pendingReport = null;
seconds(20);                                       // anything still in flight lands or dies
fresh();
check('(you lived)', G.ship.hullHp === G.ship.hullMax && !G.ship.crashed);

/* ---- 5. fighting, standing clear, holding fire ------------------------------
 *
 * Kestrel is told to follow and flown to open space with you, 5 AU from
 * the star, as wingplay.test.js gets a ship flying. The questions are put
 * to WingFight.assess by hand; the few frames that are flown are to see
 * WingFight.step write the answer on her record. Every staged ship is
 * held more than 20 km ahead of you, outside every NPC gun, so nothing
 * here is decided by a shot that landed.
 *
 * 2026-12-28, after the review: they were held at 30, 32 and 34 km, and
 * these checks passed because a fight then had no reach at all (the
 * ship that last hit you was her fight at any distance, which is how
 * she came to trail a runner across the system). A fight now ends
 * STAND_CLEAR_KM (25) from you, so they are held at 21, 23 and 24:
 * still outside the longest gun, and inside the fight. */
console.log('\n5. fighting, standing clear, holding fire');
function deepSpace() {
  var s = G.ship, star = (G.sys.stars || [G.sys.root])[0];
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  var dp = V.sub(o.pos, s.pos), dv = V.sub(o.vel, s.vel);
  (G.sys.patrols || []).forEach(function (q) {
    if (q.follower && q.live) { q.live.pos = V.add(q.live.pos, dp); q.live.vel = V.add(q.live.vel, dv); }
  });
  s.pos = o.pos; s.vel = o.vel;
  flying();
  frames(2);
}
var fr5 = Wing.follow(G, kes, G.sys, G.t);
check('(Kestrel is told to follow)', fr5.ok === true, fr5.why);
frames(3);
deepSpace();
var sp = Wing.specOf(G.sys, kes);
check('(and is flying on your wing in open space)', !!sp && !!sp.live && kes.follow.live === true && !kes.follow.fight);
if (!sp) { console.log('\n' + pass + ' passed, ' + (fail + 1) + ' failed'); process.exit(1); }
var st5 = { pos: G.ship.pos, vel: G.ship.vel };
var bareLive = { rec: bare, spec: Wing.specFor(G, bare, G.sys, st5) }, digLive = { rec: dig, spec: Wing.specFor(G, dig, G.sys, st5) };

pir = ship('f-pir', 'pirate', 'outlaw', 'Scrag', 21); pir.hostileToPlayer = true; pir.mode = 'attack';
/* The cutter is not put in the sky until its own checks (2026-12-28):
 * a pirate with a patrol near breaks off (sim.js policeNearby), and a
 * ship that has broken off beyond a gun's reach is no longer a fight,
 * so with both here from the start the Scrag's fight ended a frame in. */
var holds5 = [[pir, 21]];
check('nobody attacking you: she is in no fight', WF.assess(G, G.sys, kes, sp, G.t) === null);
G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
var fa = WF.assess(G, G.sys, kes, sp, G.t);
check('armed and even or better: fighting', fa.state === 'fighting');
/* 2026-12-28, after the review: this check also read `!fa.why`, which
 * pinned "fighting" as a state with no reason even when she could not
 * fire a shot. The Scrag here is beyond her pulse laser, so the state now
 * says so; inside its reach it has no reason, as before. */
check('the answer names the attacker, by id and as a sentence wants it', fa.id === pir.id && fa.vs === 'the Scrag', fa.vs);
var reach5 = Combat.EQUIPMENT.phpulse.range, d5 = V.dist(sp.live.pos, pir.live.pos);
check('(the Scrag is beyond the one gun she carries)', d5 > reach5, d5.toFixed(1) + ' km against ' + reach5);
check('fighting with every gun out of reach says why, with the distance',
      fa.far === true && fa.why === 'out of reach of her guns, ' + Math.round(d5) + ' km', fa.why);
var pirAt5 = pir.live.pos; pir.live.pos = V.addScaled(sp.live.pos, G.ship.fwd, 6);     // 6 km from HER
var fn = WF.assess(G, G.sys, kes, sp, G.t);
pir.live.pos = pirAt5;
check('inside a gun\'s reach, fighting has no reason to give', fn.state === 'fighting' && !fn.why && !fn.far, fn.why);
kes.passengers = 4;
var a = WF.assess(G, G.sys, kes, sp, G.t);
check('passengers aboard: she stands clear of every fight', a.state === 'clear' && a.why === '4 passengers aboard');
kes.passengers = 1;
check('one of them is one passenger', WF.assess(G, G.sys, kes, sp, G.t).why === '1 passenger aboard');
kes.passengers = 0;
var b = WF.assess(G, G.sys, bareLive.rec, bareLive.spec, G.t);
check('no weapon: standing clear, and says so', b.state === 'clear' && b.why === 'she carries no weapon');
var d = WF.assess(G, G.sys, digLive.rec, digLive.spec, G.t);
check('mining lasers are no weapon here either', d.state === 'clear' && d.why === 'she carries no weapon');
/* Out-gunned: an attacker figure above 1.25 of hers. Measured 2026-12-28
 * (tools/measure-wingfight.js arms): the stock tables give no such pairing
 * for a ship with even one weapon, so this builds one that does not
 * depend on them. */
var big = ship('e-big', 'pirate', 'outlaw', 'Navy cutter Indomitable of Orysh', 24);
var arm0 = Combat.npcArmament;
Combat.npcArmament = function (s, y, z) { var r = arm0(s, y, z); if (s === big) r.dps = Combat.weaponDps(kes) * 1.3; return r; };
G.hitBy = { id: big.id, star: G.here.id, t: G.t }; big.hostileToPlayer = true;
var o = WF.assess(G, G.sys, kes, sp, G.t);
check('out-gunned: standing clear, naming who', o.state === 'clear' && o.why === 'out-gunned by the Navy cutter Indomitable of Orysh', o.why);
/* Where she would stand: the stand-clear distance from the attacker, on
 * the line from the attacker through her. */
var cs5 = G.ship, dt5 = G.lastDtSim;
function world5(off) { return V.add(cs5.pos, V.add(V.add(V.scale(cs5.right, off[0]), V.scale(cs5.up, off[1])), V.scale(cs5.fwd, off[2]))); }
G.lastDtSim = 0;                                   // every position at one instant
var cp = world5(WF.clearOff(G, sp, big));
var away5 = V.norm(V.sub(sp.live.pos, big.live.pos)), to5 = V.norm(V.sub(cp, big.live.pos));
check('her place is the stand-clear distance from the attacker', Math.abs(V.dist(cp, big.live.pos) - WF.STAND_CLEAR_KM) < 1e-6, V.dist(cp, big.live.pos));
check('straight away from it, on the line through her', V.dot(away5, to5) > 1 - 1e-9);
var keepPos = sp.live.pos; sp.live.pos = V.clone(big.live.pos);
var cp2 = world5(WF.clearOff(G, sp, big));
sp.live.pos = keepPos;
check('on top of the attacker the place is still a place, away from it through you',
      Math.abs(V.dist(cp2, big.live.pos) - WF.STAND_CLEAR_KM) < 1e-6 && V.dot(V.norm(V.sub(cp2, big.live.pos)), V.norm(V.sub(cs5.pos, big.live.pos))) > 1 - 1e-9);
/* In a frame, she and the attacker are a step older than your ship (the
 * sky is stepped after you). Measured 2026-12-28: taken as they stood,
 * her place came out 0.66 km behind where it belonged 5 AU out, and she
 * slid round the attacker for two minutes. Each is moved up by her own
 * velocity first. */
G.lastDtSim = 0.05;
var keepVel = sp.live.vel; sp.live.vel = V.addScaled(sp.live.vel, cs5.up, 1);     // she is crossing at 1 km/s
var cp3 = world5(WF.clearOff(G, sp, big));
var herThen = V.addScaled(sp.live.pos, sp.live.vel, 0.05), bigThen = V.addScaled(big.live.pos, big.live.vel, 0.05);
sp.live.vel = keepVel; G.lastDtSim = dt5;
check('her place is worked out from where each ship will be at your instant',
      Math.abs(V.dist(cp3, bigThen) - WF.STAND_CLEAR_KM) < 1e-6 && V.dot(V.norm(V.sub(cp3, bigThen)), V.norm(V.sub(herThen, bigThen))) > 1 - 1e-9 &&
      V.dot(V.norm(V.sub(cp3, bigThen)), V.norm(V.sub(sp.live.pos, big.live.pos))) < 1 - 1e-9);
Combat.npcArmament = arm0;
big.dead = true;
G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
sp.hullHp = sp.hullMax * 0.39;
var h = WF.assess(G, G.sys, kes, sp, G.t);
check('under 40 % hull she breaks off', h.state === 'clear' && /^hull at 39 %$/.test(h.why), h.why);
check('asking changed nothing on the record', !(kes.follow.fight && kes.follow.fight.broke));
check('the line is the pirates\' own figure', WF.BREAK_HULL === global.Aggression.PIRATE_RUN_HULL && WF.BREAK_HULL === 0.4, WF.BREAK_HULL);
sp.hullHp = sp.hullMax * 0.4;
check('at the line exactly she has not broken off', WF.assess(G, G.sys, kes, sp, G.t).state === 'fighting');
sp.hullHp = sp.hullMax * 0.39;
T.forget();
frames(1, { hold: holds5 });                       // step sees the low hull and marks the fight
check('the frame that sees it marks the fight', kes.follow.fight.state === 'clear' && kes.follow.fight.broke === true && kes.follow.fight.id === pir.id);
check('and it is said, with the reason', T.said(/^Kestrel stands clear: hull at 39 %$/));
sp.hullHp = sp.hullMax; kes.hullHp = sp.hullMax; frames(2, { hold: holds5 });
check('and does not go back in while that fight lasts', kes.follow.fight.state === 'clear' && /^hull at /.test(kes.follow.fight.why), kes.follow.fight.why);
check('the reason she gives is the one she broke off with', kes.follow.fight.why === 'hull at 39 %');
T.forget();
cop2 = ship('f-cop2', 'police', lawFaction, 'Second cutter', 23); holds5.push([cop2, 23]);
G.hitBy = { id: cop2.id, star: G.here.id, t: G.t }; cop2.hostileToPlayer = true; frames(1, { hold: holds5 });
/* 2026-12-28, after the review. This used to read, on that one frame,
 * "another attacker is another fight": whoever hit you last took the
 * fight at once, which with two ships hitting you in turn was a new
 * fight every second. A fight is now kept while its attacker is still at
 * it, and the newer hitter takes over when that one drops out. */
check('a newer hitter does not take the fight while the first attacker is still at it',
      kes.follow.fight.id === pir.id && kes.follow.fight.broke === true && !T.said(/Kestrel/), kes.follow.fight.id);
pir.dead = true; frames(1, { hold: holds5 });
check('the first gone, another attacker is another fight, judged on her hull as it now is', kes.follow.fight.id === cop2.id && !kes.follow.fight.broke);
check('the law you have not fired on: holding fire', kes.follow.fight.state === 'holding' && WF.assess(G, G.sys, kes, sp, G.t).state === 'holding');
check('with the reason the rule gave', kes.follow.fight.why === WF.mayFire(G, cop2).why && T.said(/^Kestrel holds fire: the Second cutter is the law, and you have not fired on it$/), kes.follow.fight.why);
/* She never left her slot, so nothing says she rejoins. */
/* 2026-12-28: the fight was ended here by wiping G.hitBy alone, which
 * nothing in play does short of a jump. Since a fight is kept while its
 * attacker is still at it, that no longer ends one (and is checked); the
 * cutter giving it up does. */
T.forget(); G.hitBy = null; frames(1, { hold: holds5 });
check('the mark wiped and the attacker still at it: the fight is kept', !!kes.follow.fight && kes.follow.fight.id === cop2.id && !T.said(/Kestrel/));
cop2.hostileToPlayer = false; cop2.mode = 'shadow'; frames(1, { hold: holds5 });
check('the fight gone, the state is gone with it', !kes.follow.fight);
check('a ship that held fire never left her place, so she does not "rejoin"', !T.said(/rejoins/));
var guns = [Combat.NPC_GUN, Combat.POLICE_GUN, Combat.SYNDICATE_GUN, Combat.NPC_DRIVER, Combat.TRADER_GUN];
var far = Math.max.apply(null, guns.map(function (g) { return g.range; }));
check('the distance is the first multiple of 5 km outside every NPC gun',
      WF.STAND_CLEAR_KM > far && WF.STAND_CLEAR_KM - 5 <= far && WF.STAND_CLEAR_KM % 5 === 0, WF.STAND_CLEAR_KM);
/* A save from this build opened by one without the module: the words
 * must not stay on the tab for ever (Review Focus 4 and 6). */
kes.follow.fight = { id: 'x', state: 'fighting', why: null, vs: 'the Scrag' };
var keepWF5 = global.WingFight; global.WingFight = undefined;
var threw5 = null;
try { frames(1, { hold: holds5 }); } catch (e5) { threw5 = e5; }
global.WingFight = keepWF5;
check('without the fighting module a fight left on her record is taken off, and nothing throws', !threw5 && !kes.follow.fight, threw5 ? String(threw5) : '');
fresh();

/* ---- 6. flown: she stands clear, says so once, and rejoins ------------------
 *
 * The out-gunned attacker is made again and held 15 km ahead of you at
 * your velocity each frame (outside NPC_GUN's 12 km, so it never fires),
 * and npcArmament is swapped for the length of the section, because the
 * tab is drawn from what step wrote that frame and step asks it. */
console.log('\n6. flown: standing clear, and rejoining');
function rowOf(rec) { return global.Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === rec.id; })[0]; }
function savedOf(rec) { return JSON.parse(JSON.stringify(global.Save.snapshot(G))).fleet.filter(function (r) { return r.id === rec.id; })[0]; }
big = ship('f-big', 'pirate', 'outlaw', 'Navy cutter Indomitable of Orysh', 15); big.hostileToPlayer = true;
Combat.npcArmament = function (s, y, z) { var r = arm0(s, y, z); if (s === big) r.dps = Combat.weaponDps(kes) * 1.3; return r; };
try {
  G.hitBy = { id: big.id, star: G.here.id, t: G.t };
  T.forget(); seconds(120, { hold: [big, 15] });
  check('she opens to the stand-clear distance from the attacker',
        Math.abs(V.dist(sp.live.pos, big.live.pos) - WF.STAND_CLEAR_KM) < 1, V.dist(sp.live.pos, big.live.pos));
  check('and it was said once', (G.msgLog || []).filter(function (l) { return /Kestrel stands clear: out-gunned by/.test(String(l.text)); }).length === 1);
  check('still a ship in formation, with no target of her own', sp.mode === 'formation' && !sp.target && !sp.defendTarget);
  check('standing clear is not falling behind', !Wing.fallingBehind(G, sp));
  check('the tab says which and why', rowOf(kes).doing === 'standing clear: out-gunned by the Navy cutter Indomitable of Orysh', rowOf(kes).doing);
  check('and that she is still on your wing', rowOf(kes).where.indexOf('on your wing') === 0);
  check('her report says it with no system to look in', /standing clear: out-gunned by/.test(global.Fleet.report(G, kes, G.t)));
  check('a save carries the state as plain words', savedOf(kes).follow.fight.state === 'clear' && savedOf(kes).follow.fight.why === 'out-gunned by the Navy cutter Indomitable of Orysh');
  big.dead = true; T.forget(); seconds(180);
  check('the fight over, she rejoins', Wing.outOfPlaceKm(G, sp) < 0.1 && !kes.follow.fight && T.said(/Kestrel rejoins/), Wing.outOfPlaceKm(G, sp));
  check('and that was said once too', (G.msgLog || []).filter(function (l) { return /Kestrel rejoins/.test(String(l.text)); }).length === 1);
} finally { Combat.npcArmament = arm0; }
fresh();

/* ---- 7. every way the flying ends, ends the words too -----------------------
 *
 * Review Focus 6: the state is saved on her record and written only
 * while she is flying. Cruise, a stow and a berth each end the flying
 * without a frame of step, and the tab must never say "fighting" of a
 * ship that is not. */
console.log('\n7. a fight state never outlives the fight');
var home = Wing.specOf(G.sys, kes).slot.off.join();             // her formation slot, no fight on
function fightOn(kind) {                                        // a ship of that kind made the one that last hit you
  pir = ship('g-' + made.length, kind, kind === 'police' ? lawFaction : 'outlaw', 'Scrag', 15);
  pir.hostileToPlayer = true; G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
  frames(2, { hold: [pir, 15] }); return kes.follow.fight || {};
}
function silent() { return !(kes.follow && kes.follow.fight) && !/fighting|standing clear|holding fire/.test(global.Fleet.report(G, kes, G.t)); }
/* Put away wherever she is and lifted again beside you, as a loaded save
 * lifts a ship that was on your wing. */
function relift() {
  var live = Wing.specOf(G.sys, kes);
  if (live) Wing.stow(G, G.sys, kes, { body: Wing.nearestBody(G.sys, G.ship.pos, G.t).id });
  kes.follow = kes.follow || { t0: G.t };
  kes.follow.live = true; delete kes.orbit;
  for (var k = 0; k < 10 && !((live = Wing.specOf(G.sys, kes)) && live.live); k++) frames(1);
  return live;
}
check('(she is fighting)', fightOn('pirate').state === 'fighting');
check('(and the tab says so)', rowOf(kes).doing === 'fighting the Scrag' && /fighting the Scrag/.test(global.Fleet.report(G, kes, G.t)), rowOf(kes).doing);
Wing.carry(G, G.sys);
check('carried in cruise she reports no fight', silent());
check('(and takes it up again out of cruise)', (frames(2, { hold: [pir, 15] }), (kes.follow.fight || {}).state === 'fighting'));
Wing.stow(G, G.sys, kes, { body: Wing.nearestBody(G.sys, G.ship.pos, G.t).id });
check('stowed, her record reports no fight', silent());
[['fighting', 'pirate', 0], ['clear', 'pirate', 2], ['holding', 'police', 0]].forEach(function (c) {
  fresh(); deepSpace(); relift(); kes.passengers = c[2];
  check('(' + c[0] + ')', fightOn(c[1]).state === c[0]);
  /* The plan set ship.docked by hand; a ship docked with no berth under
   * her throws in Sim.updateDockedShip, so you are docked as the game
   * docks you. She is 5 AU off and does not berth: this frame is the one
   * that must take the words off and give her back her formation slot. */
  Sim.dockShip(G.ship, port, G.sys, G.t); frames(1);
  var live = Wing.specOf(G.sys, kes);
  check('you dock while she is ' + c[0] + ': the words end, and she is not held out at the stand-clear slot',
        !!G.ship.docked && silent() && (!live || live.slot.off.join() === home), live ? live.slot.off.join() + ' / ' + home : 'berthed');
  Sim.undockShip(G.ship, G.sys, G.t, 0.003); flying();
});
kes.passengers = 0; fresh();
/* Hold drops the whole order, the state with it. */
deepSpace(); relift();
check('(fighting once more)', fightOn('pirate').state === 'fighting');
Wing.hold(G, kes, G.sys, G.t);
check('told to hold, nothing of the fight is left on her record', !kes.follow && silent());
fresh();

/* ---- 8. what she does is booked to you, once --------------------------------
 *
 * Review Focus 2. Her shot reaches Combat.damageNpc with her live spec as
 * `by`, which until this stage meant "somebody else's fight: nothing of
 * it is yours". A ship on your wing is not somebody else: the assault,
 * the kill and its charge or credit, and the prize are yours, and each
 * is booked once, whichever of you fired. The hits here are dealt by
 * hand; test/wingfightplay.test.js flies her guns.
 *
 * You are 50 km off the port you started at, because `crime` files
 * nothing for a dead victim nobody saw, and a station inside
 * WITNESS_RANGE (150,000 km) is a witness (combat.js witnessNear). */
console.log('\n8. her shots, crimes and kills are yours, booked once');
(function offPort(km) {
  var s = G.ship, ps = Sim.bodyState(port, G.sys, G.t), hs = Sim.bodyState(port.parentBody, G.sys, G.t);
  s.pos = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), port.radius + km); s.vel = V.clone(ps.vel);
  flying();
})(50);
kes.passengers = 0;
sp = relift();
check('(Kestrel is on your wing again, off the port)', !!sp && !!sp.live && sp.follower === true);
check('(there is a witness: the station is in range)', V.dist(Sim.bodyState(port, G.sys, G.t).pos, G.ship.pos) < 1000);
function kills() { return (G.journal || []).filter(function (j) { return j.kind === 'kill'; }); }
check('the same seed and label give the same roll, and another label another',
      WF.roll(G.sys, 'a|1') === WF.roll(G.sys, 'a|1') && WF.roll(G.sys, 'a|1') !== WF.roll(G.sys, 'a|2') &&
      WF.roll(G.sys, 'a|1') >= 0 && WF.roll(G.sys, 'a|1') < 1);
check('and another star another', WF.roll({ seed: 'elsewhere' }, 'a|1') !== WF.roll(G.sys, 'a|1'));
check('her live ship is found by its id, and a stranger is not', WF.followerById(G.sys, sp.id) === sp &&
      WF.followerById(G.sys, 'player') === null && WF.followerById(G.sys, null) === null && WF.followerById(null, sp.id) === null);
/* A pirate she kills. */
var victim = ship('v-pir', 'pirate', 'outlaw', 'Cutpurse'); Combat.npcHull(victim);
var kills0 = kills().length, w0 = Combat.bountyTotal(G);
var heard8 = [], HEAR = { say: function (m) { heard8.push(String(m)); }, sound: function () {} };
Combat.damageNpc(G.sys, G, victim, 9999, G.t, HEAR, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
check('a pirate she kills is dead by her hand', victim.dead && victim.killedBy === sp);
check('one kill in your journal, naming her', kills().length === kills0 + 1 && /^Kestrel destroyed the pirate Cutpurse$/.test(kills()[kills().length - 1].text),
      kills().length ? kills()[kills().length - 1].text : 'none');
check('and it is said in her name, once', heard8.filter(function (m) { return /Kestrel destroyed the Cutpurse/.test(m); }).length === 1 &&
      heard8.filter(function (m) { return /destroyed/.test(m); }).length === 1, heard8.join(' / '));
check('and no charge for a pirate', Combat.bountyTotal(G) === w0);
/* Her kill counts against a pirate mark as yours does. */
var marks0 = G.marks, credited0 = G.markCredited;
G.marks = { mirven: { kills: 0 } }; G.markCredited = {};
var marked = ship('v-mark', 'pirate', 'outlaw', 'Marked'); Combat.npcHull(marked);
Combat.damageNpc(G.sys, G, marked, 9999, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
check('a pirate she kills counts against your mark, once', (!G.marks.mirven || G.marks.mirven.kills === 1) && !!G.markCredited[marked.id]);
G.marks = marks0; G.markCredited = credited0;
/* A stranger's kill is still nobody's of yours. */
var bystander = ship('v-by', 'trader', 'mirven', 'Bystander'); Combat.npcHull(bystander);
var kills1 = kills().length, w1 = Combat.bountyTotal(G), pend1 = G.pendingReport;
pir = ship('v-killer', 'pirate', 'outlaw', 'Scrag');
Combat.damageNpc(G.sys, G, bystander, 9999, G.t, HOOKS, Combat.NPC_GUN, pir.live.pos, pir);
check('a stranger\'s kill is still no kill of yours', bystander.dead && bystander.killedBy === pir && kills().length === kills1 &&
      Combat.bountyTotal(G) === w1 && G.pendingReport === pend1 && !bystander.reported);
/* A ship she beats has struck to you. */
var soft = ship('v-soft', 'trader', 'mirven', 'Dray'); Combat.npcHull(soft);
var crimes0 = (G.journal || []).filter(function (j) { return j.kind === 'crime'; }).length;
heard8.length = 0;
Combat.disableNpc(G.sys, G, soft, 'surrender', G.t, HEAR, sp);
check('a ship she forces to strike is yours to give orders to', !soft.disabledBy && global.Boarding.struck(soft));
check('and her own surrender call is what you hear', heard8.some(function (m) { return /^Dray on an open channel: "Enough!/.test(m); }), heard8.join(' / '));
var crimes8 = (G.journal || []).filter(function (j) { return j.kind === 'crime'; });
check('your journal has it under her name', crimes8.length === crimes0 + 1 && /^Kestrel /.test(crimes8[crimes8.length - 1].text), crimes8.length ? crimes8[crimes8.length - 1].text : 'none');
var lame = ship('v-lame', 'trader', 'mirven', 'Hobble'); Combat.npcHull(lame);
heard8.length = 0;
Combat.disableNpc(G.sys, G, lame, 'drive', G.t, HEAR, sp);
check('a drive she knocks out is said in her name and is not another ship\'s prize',
      !lame.disabledBy && heard8.some(function (m) { return /^Kestrel has knocked out the Hobble's drive  -  she is dead in space\. Close to under 150 m to board her\.$/.test(m); }), heard8.join(' / '));
/* She had struck already, and now her drive goes too. */
heard8.length = 0;
Combat.disableNpc(G.sys, G, soft, 'drive', G.t, HEAR, sp);
check('a struck ship whose drive she then knocks out: said in her name', soft.disabled === 'drive' && !soft.disabledBy &&
      heard8.some(function (m) { return /^Kestrel has knocked out the Dray's drive/.test(m); }), heard8.join(' / '));
var other = ship('v-other', 'trader', 'mirven', 'Stray');
Combat.disableNpc(G.sys, G, other, 'surrender', G.t, HOOKS, pir);
check('a ship a stranger forces to strike is still the stranger\'s', other.disabledBy === pir && !global.Boarding.struck(other));
/* Her shot on a ship that is no outlaw is an assault of yours; a ship you
 * both hit is one assault. `reported` is crime's own once-per-act mark,
 * set when a witness saw it. */
var mer = ship('v-mer', 'trader', 'mirven', 'Lamb'); Combat.npcHull(mer); mer.hullMax = mer.hullHp = 1e6;
G.pendingReport = null;
Combat.damageNpc(G.sys, G, mer, 1, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
check('her shot on a merchantman is an assault booked to you', mer.reported === 'assault' && !!G.pendingReport && G.pendingReport.kind === 'assault');
check('her shot is not your shot: the ship remembers who hit her', mer.lastHitBy === sp && mer.firedOnByYou === undefined);
var rep8 = G.pendingReport;
Combat.damageNpc(G.sys, G, mer, 1, G.t, HOOKS);
Combat.damageNpc(G.sys, G, mer, 1, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
check('a ship you both hit is one assault', G.pendingReport === rep8 && G.pendingReport.kind === 'assault' && mer._counted && mer._counted.assault === true);
G.pendingReport = null; mer.dead = true;
/* A stranger's shot books nothing, as before. */
var mer2 = ship('v-mer2', 'trader', 'mirven', 'Ewe'); Combat.npcHull(mer2); mer2.hullMax = mer2.hullHp = 1e6;
Combat.damageNpc(G.sys, G, mer2, 1, G.t, HOOKS, Combat.NPC_GUN, pir.live.pos, pir);
check('a stranger\'s shot is still no assault of yours', !mer2.reported && !G.pendingReport);
mer2.dead = true;
/* The heat path. */
var cook = ship('v-cook', 'pirate', 'outlaw', 'Ember'); Combat.npcHull(cook);
var k1 = kills().length;
/* Heat is held to the scale's top and shed each frame (sim.js
 * updateHeating), so one dose does not end a hull: it is kept hot, and
 * it cooks at 5 points a second, so the hull here is a thin one. */
cook.hullMax = cook.hullHp = 1;
for (var hf = 0; hf < 300 && !cook.dead; hf++) { Combat.addNpcHeat(cook, 1e9, sp.id); frames(1); }
check('a hull she cooks is her kill too, booked once', cook.dead && cook.killedBy === sp && kills().length === k1 + 1 &&
      /^Kestrel destroyed the pirate Ember$/.test(kills()[kills().length - 1].text), cook.dead + ' ' + (kills().length - k1));
/* And one that cooked itself is still nobody's. */
var self = ship('v-self', 'pirate', 'outlaw', 'Tinder'); Combat.npcHull(self);
var k2 = kills().length; self.hullMax = self.hullHp = 1;
for (var hs8 = 0; hs8 < 300 && !self.dead; hs8++) { Combat.addNpcHeat(self, 1e9, null); frames(1); }
check('a hull that cooked itself is still nobody\'s kill', self.dead && !self.killedBy && kills().length === k2);
/* The same lawful ship killed by you, and by her: the same bill. */
function bill(killer) {
  var c = ship('v-cop-' + killer, 'police', lawFaction, 'Cutter ' + killer); Combat.npcHull(c);
  G.wanted = {}; G.pendingReport = null;
  Combat.damageNpc(G.sys, G, c, 1, G.t, HOOKS);                               // you fire first
  if (killer === 'her') Combat.damageNpc(G.sys, G, c, 9999, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
  else Combat.damageNpc(G.sys, G, c, 9999, G.t, HOOKS);
  check('(' + killer + ': the cutter is dead)', c.dead === true);
  frames(700);                                                                  // the report is filed
  return Combat.bountyTotal(G);
}
var wanted0 = G.wanted, yours = bill('you'), hers = bill('her');
check('a police cutter she kills costs you what killing it yourself costs', hers === yours && hers > 0, hers + ' / ' + yours);
G.wanted = wanted0 || {}; G.pendingReport = null;
/* No draw of chance in the new code. */
['wingfight.js', 'shippod.js'].forEach(function (f) {
  var p = require('path').join(__dirname, '../src/' + f), fs = require('fs');
  check(f + ' never calls Math.random', !fs.existsSync(p) || !/Math\.random/.test(fs.readFileSync(p, 'utf8')));
});
/* 2026-12-28: this was a regex over main.js. The loop is counted now. */
var fire8 = WF.fire, fired8 = 0;
WF.fire = function () { fired8++; return fire8.apply(this, arguments); };
try {
  frames(5);
  var ran8 = fired8;
  G.paused = true; frames(5); G.paused = false;
  var paused8 = fired8 - ran8;
  /* A loop that throws must not stop the frame. The game reports what it
   * caught on the console; that report is kept out of this file's output. */
  WF.fire = function () { fired8++; throw new Error('staged'); };
  var threw8 = null, err8 = console.error, warn8 = console.warn, log8 = console.log;
  console.error = console.warn = console.log = function () {};
  try { frames(2); } catch (e8) { threw8 = e8; } finally { console.error = err8; console.warn = warn8; console.log = log8; }
} finally { WF.fire = fire8; G.paused = false; }
check('the fire loop is called once a frame, guarded and never while paused', ran8 === 5 && paused8 === 0 && !threw8 && fired8 === ran8 + 2,
      ran8 + ' in 5 frames, ' + paused8 + ' in 5 paused, threw: ' + (threw8 ? String(threw8) : 'no'));
fresh();

/* ---- 9. she can be hit, breaks off, and can be lost ---------------------------
 *
 * Until this section's task nothing hurt a ship on your wing. Now another
 * ship's fire reaches her (your own still does not), an attacker aims at
 * whichever of you hit it last while she is inside its gun's reach, and at
 * no hull she is gone in the one call: no record, a pod, no wreck. The
 * hits are dealt by hand; test/wingfightplay.test.js flies it.
 *
 * Review Focus 1 is here: a dead follower must never be lifted again, not
 * the next frame, not from a save made that instant, and your own pod
 * must never be handed to a ship that is gone. */
console.log('\n9. she can be hit, and can be lost');
var Pod = global.ShipPod;
/* On your wing, as a loaded save lifts a ship that was there (relift,
 * above, for any record). */
function flyingSpec(r) {
  r.follow = r.follow || { t0: G.t }; r.follow.live = true; delete r.orbit;
  var live = null;
  for (var k = 0; k < 10 && !((live = Wing.specOf(G.sys, r)) && live.live); k++) frames(1);
  return live;
}
function quiet() { G.wanted = {}; G.pendingReport = null; }
sp = relift();
check('(Kestrel is on your wing, whole)', !!sp && !!sp.live && sp.hullHp === sp.hullMax && !kes.follow.fight, sp && sp.hullHp);
/* THE SEAMS, EXERCISED (2026-12-28). These two were regexes over the
 * text of combat.js at the end of this file: the guard that lets another
 * ship's shot through and never your own, and the hand-off of her hit to
 * WingFight.onHit with nothing of a ship's answers after it. */
var onHit9 = WF.onHit, agg9 = global.Aggression.onNpcHit, handed9 = 0, answered9 = 0;
WF.onHit = function () { handed9++; return onHit9.apply(this, arguments); };
global.Aggression.onNpcHit = function (s9, g9, v9) { if (v9 === sp) answered9++; return agg9.apply(this, arguments); };
var hull9 = sp.hullHp + sp.shieldHp, heat9 = sp.heat, own9, stray9 = ship('h-0', 'pirate', 'outlaw', 'Stray');
try {
  own9 = Combat.damageNpc(G.sys, G, sp, 5, G.t, HOOKS);
  check('your own shot does nothing to her and is handed to nobody', own9 === 0 && sp.hullHp + sp.shieldHp === hull9 && handed9 === 0 && !sp.firedOnByYou);
  Combat.damageNpc(G.sys, G, sp, 5, G.t, HOOKS, Combat.NPC_GUN, stray9.live.pos, stray9);
} finally { WF.onHit = onHit9; global.Aggression.onNpcHit = agg9; }
check('another ship\'s shot reaches her, and is handed to WingFight.onHit once', sp.hullHp + sp.shieldHp === hull9 - 5 && handed9 === 1 && sp.lastHitBy === stray9, hull9 - sp.hullHp - sp.shieldHp);
check('and none of a ship\'s answers runs on her', answered9 === 0 && !sp.disabled && !sp.surrendered && !sp.dead && sp.mode === 'formation' && !sp.target && sp.heat === heat9);
sp.hullHp = sp.hullMax; kes.hullHp = sp.hullMax; sp.lastHitBy = null; stray9.dead = true;
/* A BEATEN SHIP DOES NOT ANSWER HER, BY EITHER ROUTE (2026-12-28, the
 * review). The play test found the first route the day the stage was
 * built: a ship hostile to you with its drive out went on aiming at her
 * (aimAt, below: "a ship whose drive is out ..."). The review found the
 * second still open. A ship that is NOT hostile to you and has turned on
 * her (a merchantman she hit, a mate come to cover) is fired by
 * aggression.js, which asked nothing about its drive; her fight with a
 * disabled ship is over by rule, so she was hit in her slot with no
 * fight on the tab and no line to break off at (flown: 7 hits in 30 s).
 * The ship is kept 5 km from HER, well inside a trader's gun. */
var hulk9 = ship('h-hulk', 'trader', 'mirven', 'Dray');
hulk9.target = sp; hulk9.defendTarget = sp; hulk9.mode = 'attack';
function beside9() { hulk9.live.pos = V.addScaled(sp.live.pos, G.ship.fwd, 5); hulk9.live.vel = V.clone(sp.live.vel); }
function mend9() { sp.hullHp = sp.hullMax; sp.shieldHp = sp.shieldMax; kes.hullHp = sp.hullHp; kes.shieldHp = sp.shieldHp; }
var bit9 = false;
for (var b9 = 0; b9 < 400 && !bit9; b9++) { beside9(); frames(1, 50); mend9(); bit9 = !!sp.firedOnBy && typeof sp.firedOnBy[hulk9.id] === 'number'; }
check('(the staging bites: armed, not hostile to you, its target her, it fires on her)',
      bit9 && Combat.isArmedNpc(hulk9) && !hulk9.hostileToPlayer && V.dist(hulk9.live.pos, sp.live.pos) < Combat.TRADER_GUN.range);
hulk9.disabled = 'drive'; hulk9.target = sp; hulk9.defendTarget = sp; hulk9.mode = 'attack';
delete sp.firedOnBy; sp.lastHitBy = null; mend9();
var hits9 = 0;
for (var h9 = 0; h9 < 600; h9++) {
  beside9(); frames(1, 50);
  if (sp.hullHp + sp.shieldHp < sp.hullMax + sp.shieldMax) hits9++;
  mend9();
}
check('(its drive is out, its target is still her, and she is in no fight with it)', hulk9.disabled === 'drive' && hulk9.target === sp && !kes.follow.fight);
check('a ship that is not hostile to you does not fire on her once its drive is out', hits9 === 0 && !(sp.firedOnBy && sp.firedOnBy[hulk9.id] !== undefined), hits9 + ' hits in 30 s');
hulk9.dead = true; hulk9.distressAt = null; mend9(); sp.lastHitBy = null; delete sp.firedOnBy; delete sp.fightId; quiet();
frames(2);
check('(and with it gone she is in no fight)', !kes.follow.fight && sp.hullHp === sp.hullMax);
var hunter = ship('h-1', 'navy', lawFaction, 'Black Wake'); hunter.hunter = true; hunter.hostileToPlayer = true; hunter.onSight = true;
hunter.hullMax = hunter.hullHp = 1e6;
var DRV = Combat.NPC_DRIVER;                                  // the gun a hunter fires
check('(the hunter fires the mass driver, and is inside its reach of her)', Combat.carriesDriver(hunter) && V.dist(hunter.live.pos, sp.live.pos) < DRV.range);
check('an attacker she has not hit aims at you', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
Combat.damageNpc(G.sys, G, hunter, 1, G.t, HOOKS, Combat.EQUIPMENT.phpulse, sp.live.pos, sp);
hunter.distressAt = null; quiet();
check('one she hit last aims at her', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
var posH = hunter.live.pos; hunter.live.pos = V.addScaled(sp.live.pos, G.ship.fwd, DRV.range + 5);
check('out of its gun\'s range of her, its fire is yours again: it never falls silent',
      WF.aimAt(G.sys, G, hunter, DRV, G.t) === null && Combat.shootsAtYou(hunter));
hunter.live.pos = posH;
kes.follow.fight = { id: hunter.id, state: 'clear', why: 'hull at 39 %', vs: 'the Black Wake', broke: true };
check('broken off but still in range, she is still its target (Decision 14)', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
delete kes.follow.fight;
/* A pod it hunts is in range as well: the ship that hit it comes first.
 * The pod is cast from a spare hull, dated a minute ago, and its live object
 * made before the hunt is written on it by hand, because the pod's own sync
 * would end a hunt whose hunter a ship of yours has already hit. */
function huntedPodBy(h) {
  var r = park('talon', 'Lostling');
  var pod = Pod.cast(G, G.sys, r, { pos: V.addScaled(G.ship.pos, G.ship.up, 3), vel: V.clone(G.ship.vel) }, null, G.t, HOOKS);
  global.Fleet.remove(G, r.id);
  Pod.sync(G, G.sys, G.t, HOOKS);
  pod.t0 = G.t - 60; pod.by = { id: h.id, name: h.name, kind: h.kind }; pod.hunter = h.id; pod.fireAt = G.t - 50;
  return pod;
}
var pods0 = (G.pods || []).length;
var hp = huntedPodBy(hunter), hpSpec = Pod.specOf(G.sys, hp);
var hitBy9 = hunter.lastHitBy; hunter.lastHitBy = null;
check('(with nobody of yours having hit it, it aims at the pod it hunts)', !!hpSpec && WF.aimAt(G.sys, G, hunter, DRV, G.t) === hpSpec);
var podHull9 = hpSpec ? hpSpec.hullHp : null;
check('your own shot does nothing to a pod either', !!hpSpec && Combat.damageNpc(G.sys, G, hpSpec, 5, G.t, HOOKS) === 0 && hpSpec.hullHp === podHull9, podHull9);
hunter.lastHitBy = hitBy9;
check('a follower who hit it comes before a pod it hunts', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
frames(1);
check('and her hit, after the loss, has ended that hunt', hp.hunter === null);
Pod.remove(G, hp);
check('(that pod is out of the book again)', (G.pods || []).length === pods0);
Combat.damageNpc(G.sys, G, hunter, 1, G.t, HOOKS);
hunter.distressAt = null; quiet();
check('hit it yourself and its fire comes back to you', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
/* A ship of yours that is dead, or asleep, is nobody's target. */
hunter.lastHitBy = { follower: true, dead: true, live: sp.live };
check('a dead ship of yours is not aimed at', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
hunter.lastHitBy = pir;
check('nor is a stranger that hit it: that fight is aggression\'s', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
/* A BEATEN SHIP DOES NOT ANSWER HER (2026-12-28, found by the play test's
 * career D). A ship with its drive knocked out keeps its guns and still
 * fires (shootsAtYou), and most of her fights end that way. Her fight
 * with such a ship is over by rule (engages: never a disabled ship), so
 * she has no state on the tab and the line she breaks off at is not
 * asked. As first built the hulk's `lastHitBy` was still her and it went
 * on aiming at her: flown, a whole Talon that had just knocked out an
 * enforcer's drive sat in her slot, said nothing and was destroyed five
 * seconds later. Its guns are on you, as a beaten ship's always were. */
hunter.lastHitBy = sp;
check('(whole and in reach, it would aim at her)', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
hunter.disabled = 'drive';
check('a ship whose drive is out is no fight of hers, and does not aim at her either: its guns are on you',
      WF.aimAt(G.sys, G, hunter, DRV, G.t) === null && Combat.shootsAtYou(hunter));
hunter.disabled = 'surrender';
check('nor does one that has cut its drive to strike', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
hunter.disabled = null; hunter.surrendered = true;
check('nor one marked as having struck', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
delete hunter.disabled; delete hunter.surrendered;
check('(whole again, it does)', WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
hunter.lastHitBy = null;
/* The hit itself. */
sp.hullHp = sp.hullMax; kes.hullHp = sp.hullMax;
var hull9 = sp.hullHp;
Combat.damageNpc(G.sys, G, sp, 26, G.t, HOOKS, DRV, hunter.live.pos, hunter);
check('another ship\'s shot takes her hull, and her record knows in the same call',
      sp.hullHp + sp.shieldHp < hull9 && kes.hullHp === sp.hullHp && kes.shieldHp === sp.shieldHp && !sp.dead, sp.hullHp);
check('she remembers who and when, as any ship does', sp.lastHitBy === hunter && sp.lastHitAt === G.t);
check('none of a ship\'s answers ran on her', !(sp.heat > 0) && sp.heatBy === undefined && !sp.disabled && !sp.surrendered &&
      !(sp.driveDmg > 0) && !sp.target && !sp.defendTarget && !sp.hostileToPlayer);
var hull9b = sp.hullHp;
Combat.damageNpc(G.sys, G, sp, 26, G.t, HOOKS, DRV, hunter.live.pos);
check('your own shot still passes her by', sp.hullHp === hull9b);
/* Under the line she breaks off next frame, whatever took her there. */
sp.hullHp = sp.hullMax * 0.39; G.hitBy = { id: hunter.id, star: G.here.id, t: G.t };
hunter.firedOnByYou = G.t;
frames(1);
check('under the line she breaks off on the next frame', !!kes.follow.fight && kes.follow.fight.state === 'clear' && kes.follow.fight.broke === true &&
      /^hull at 3\d %$/.test(kes.follow.fight.why), kes.follow.fight && kes.follow.fight.why);
G.hitBy = null; frames(1);
sp.hullHp = sp.hullMax; kes.hullHp = sp.hullMax;
/* A Wren hit by a pirate takes none of a shuttle's answers. */
var pir9 = ship('h-pir', 'pirate', 'outlaw', 'Scrag', 40);
var sw = flyingSpec(wren);
check('(the Wren is on your wing too)', !!sw && !!sw.live && sw.cls === 'shuttle', sw && sw.cls);
var wrenHull = sw.hullHp + sw.shieldHp;
Combat.damageNpc(G.sys, G, sw, 5, G.t, HOOKS, null, null, pir9);
check('a Wren on your wing is hurt by it', sw.hullHp + sw.shieldHp < wrenHull && wren.hullHp === sw.hullHp, sw.hullHp);
check('and does not call for help, run or strike', !sw.callSent && sw.mode === 'formation' && !sw.disabled && !sw.threat && !sw.surrendered);
/* Review Focus 1. */
var id9 = kes.id, names9 = kes.crew.map(function (p) { return p.name; });
function loot() { return (G.sys.canisters || []).filter(function (c) { return c.kind !== 'debris' || c.cid; }).length; }
var loot0 = loot(), boom0 = (G.explosions || []).length, j9 = G.journal.length;
var heard9 = [], HEAR9 = { say: function (m) { heard9.push(String(m)); }, sound: function () {} };
var at9 = V.clone(sp.live.pos);
Combat.damageNpc(G.sys, G, sp, 99999, G.t, HEAR9, null, null, hunter);
check('at no hull she is gone from the fleet', !global.Fleet.byId(G, id9) && sp.dead === true && sp.killedBy === hunter);
check('and from the sky', G.sys.patrols.indexOf(sp) < 0 && !sp.live);
check('in the same call, before any frame, her people are in a pod', G.pods.length === pods0 + 1 && names9.length > 0 &&
      G.pods[G.pods.length - 1].people.map(function (p) { return p.name; }).join() === names9.join(), G.pods.length);
var pod9 = G.pods[G.pods.length - 1];
check('the pod is hers, cast where she was, and knows who did it', pod9.id === 'pod|' + id9 && pod9.ship === 'Kestrel' && pod9.by && pod9.by.id === hunter.id &&
      V.dist(Pod.state(pod9, G.sys, G.t).pos, at9) < 0.5, V.dist(Pod.state(pod9, G.sys, G.t).pos, at9));
var wire9 = JSON.parse(JSON.stringify(global.Save.snapshot(G)));
check('a save made that instant has no such ship', !wire9.fleet.some(function (r) { return r.id === id9; }) && wire9.pods.length === pods0 + 1 && wire9.v === 6);
check('there was an explosion where she was', (G.explosions || []).length === boom0 + 1 && V.dist(G.explosions[G.explosions.length - 1].pos, at9) < 1e-6);
check('no wreck to loot: wreckage, and nothing spilled or to salvage', loot() === loot0 &&
      (G.sys.canisters || []).some(function (c) { return c.kind === 'debris'; }));
check('it was said, once', heard9.filter(function (m) { return /^Kestrel is lost, destroyed by the Black Wake$/.test(m); }).length === 1, heard9.join(' / '));
check('after her pod\'s own call', heard9.length === 2 && /^Kestrel's pod is away/.test(heard9[0]), heard9.join(' / '));
var wrote9 = G.journal.slice(j9).filter(function (j) { return /Kestrel is lost/.test(j.text); });
check('and written, once, as a crew line', wrote9.length === 1 && wrote9[0].kind === 'crew' && wrote9[0].text === 'Kestrel is lost, destroyed by the Black Wake' &&
      G.journal[G.journal.length - 1] === wrote9[0], wrote9.length);
check('it is no kill of anybody\'s in your journal', !G.journal.slice(j9).some(function (j) { return j.kind === 'kill'; }));
var res9 = Wing.rescuer(G, G.sys, G.t);
check('your own pod would board a ship that is still there, never her', !!res9 && res9.rec === wren);
/* The hunter out of the sky, so the frames below are about her and not a
 * fight: whether her pod is hunted is the draw's answer (shippod tests). */
hunter.dead = true; pir9.dead = true; fresh();
var lifted = false;
for (var f9 = 0; f9 < 120; f9++) { frames(1); if (G.sys.patrols.some(function (o) { return o.follower && o.fleetId === id9; })) lifted = true; }
check('she is never lifted again', !lifted && !global.Fleet.byId(G, id9));
seconds(60);
sw = Wing.specOf(G.sys, wren);
check('the others on your wing fly on in their places', !!sw && !!sw.live && Wing.outOfPlaceKm(G, sw) < 0.1, sw && Wing.outOfPlaceKm(G, sw));
check('(the pod is still in the book)', G.pods.indexOf(pod9) >= 0);
/* The second lock: a ship marked dead by some path that is not the loss. */
Wing.hold(G, wren, G.sys, G.t); frames(2);
check('with nobody on your wing, nobody is left for your own pod to board', Wing.rescuer(G, G.sys, G.t) === null);
var ghostRec = park('talon', 'Ghost'), ghost = flyingSpec(ghostRec);
check('(Ghost is on your wing and could take your pod)', !!ghost && !!ghost.live && (Wing.rescuer(G, G.sys, G.t) || {}).rec === ghostRec);
ghost.dead = true;
check('a spec marked dead is no rescuer either', Wing.rescuer(G, G.sys, G.t) === null);
var podsG = G.pods.length;
frames(3);
check('and the next frame finishes her loss: out of the sky, no record to lift, her people in a pod',
      G.sys.patrols.indexOf(ghost) < 0 && !Wing.specOf(G.sys, ghostRec) && !global.Fleet.byId(G, ghostRec.id) && G.pods.length === podsG + 1);
Pod.remove(G, G.pods[G.pods.length - 1]);
/* Without the module she is as stage 1 left her: nothing reaches her. */
var gone9 = global.WingFight; global.WingFight = undefined;
var ghost2Rec = park('talon', 'Shade'), ghost2 = null;
try {
  ghost2 = flyingSpec(ghost2Rec);
  var gh = ghost2.hullHp;
  Combat.damageNpc(G.sys, G, ghost2, 50, G.t, HOOKS, null, null, hunter);
  check('without wingfight.js another ship\'s shot still does nothing to her', ghost2.hullHp === gh && !ghost2.dead);
} finally { global.WingFight = gone9; }
Wing.hold(G, ghost2Rec, G.sys, G.t); global.Fleet.remove(G, ghost2Rec.id); frames(2);
/* Loading the save made at the instant of the loss. */
global.Save.restore(G, wire9, { enterSystem: G.enterSystem });
flying();
for (var l9 = 0; l9 < 60; l9++) { H.frame(16); G.ship.hullHp = G.ship.hullMax; }
check('loading that save does not bring her back', !G.sys.patrols.some(function (o) { return o.follower && o.fleetId === id9; }) &&
      G.fleet.every(function (r) { return r.id !== id9; }));
check('and her pod is there, with her people', G.pods.some(function (q) { return q.id === 'pod|' + id9 && q.people.length === names9.length; }));
/* "The seams, read" stood here until 2026-12-28: two regexes over
 * combat.js. They are exercised at the head of this section instead. */
G.wanted = wanted0 || {}; G.pendingReport = null;
/* NEW CAREER CLEARS BOTH MARKS. Save.blank is called on a career of its
 * own, last, because it empties whatever it is handed (and resets the
 * claims module's pass). Until 2026-12-28 this was a regex over save.js. */
var career = { hitBy: { id: 'x', star: 'y', t: 1 }, lockFiredOn: { id: 'x', star: 'y', t: 1 } }, threwB = null;
try { global.Save.blank(career); } catch (eB) { threwB = eB; }
check('and New career clears both', !threwB && career.hitBy === null && career.lockFiredOn === null, threwB ? String(threwB) : '');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
