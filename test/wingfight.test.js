/* wingfight.test.js - a ship on your wing fights beside you: the rules
 * (2026-12-28, Follow me stage 2).
 *
 * The owner asked (2026-12-23) that a ship following you join your fight
 * when her weapons match or exceed the attacker's, measured against that
 * attacker. This file pins the rules src/wingfight.js holds, a section at
 * a time as the stage is built. Section 1 is what her weapons are and the
 * one comparison the target panel and the rule both read. Section 2 is
 * her live ship: the shield she has fitted, and whether she is armed.
 *
 * It boots the real game (wing-helpers.js -> headless-boot.js) because her
 * weapons are read from the real equipment table and the attacker's from
 * the real target panel figure.
 *
 *     node test/wingfight.test.js
 */
'use strict';
var T = require('./wing-helpers.js'), H = T.H, G = T.G;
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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
