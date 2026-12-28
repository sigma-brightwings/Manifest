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
 * it. Section 4 flies, to see a real hit name the real ship.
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
var ms = require('fs').readFileSync(require('path').join(__dirname, '../src/main.js'), 'utf8');
check('a jump forgets who hit you and whom you fired on',
      /Wing\.onJump[\s\S]{0,900}G\.hitBy = null;\s*G\.lockFiredOn = null;/.test(ms));
/* Neither mark is saved, and a new career starts with neither. */
G.hitBy = { id: 'x', star: G.here.id, t: G.t }; G.lockFiredOn = { id: 'x', star: G.here.id, t: G.t };
var snap = JSON.stringify(global.Save.snapshot ? global.Save.snapshot(G) : {});
check('neither mark is in a save', !/"hitBy"|"lockFiredOn"/.test(snap));
var ss = require('fs').readFileSync(require('path').join(__dirname, '../src/save.js'), 'utf8');
check('and New career clears both', /function blank\(G\) \{[\s\S]*?G\.hitBy = null;\s*G\.lockFiredOn = null;[\s\S]*?\n  \}/.test(ss));
check('(the save version is still 6)', /VERSION\s*=\s*6\b/.test(ss) || global.Save.VERSION === 6);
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
/* The three callers pass the shooter. */
var cs = require('fs').readFileSync(require('path').join(__dirname, '../src/combat.js'), 'utf8');
check('the NPC gun names itself', /damagePlayer\(G, gun\.dmg, hooks, gun, V\.clone\(sp\.live\.pos\), sp\)/.test(cs));
check('the NPC missile names its launcher', /damagePlayer\(G, ms\.dmg, hooks, null, V\.clone\(ms\.pos\), ms\.from\)/.test(cs));
var mds = require('fs').readFileSync(require('path').join(__dirname, '../src/massdriver.js'), 'utf8');
check('the slug names the ship that fired it', /damagePlayer\(G, sl\.dmg, hooks, sl\.gun, [^;]*, sl\.by\);/.test(mds));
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
function frames(n, dt, opt) {
  for (var i = 0; i < n; i++) {
    H.frame(dt || 16);
    if (!(opt && opt.mortal)) G.ship.hullHp = G.ship.hullMax;
  }
}
function seconds(sec, opt) { frames(Math.round(sec * 20), 50, opt); }
function flyOut(km) {
  var s = G.ship, p = G.sys.byId[s.docked];
  Sim.undockShip(s, G.sys, G.t, 0.003);
  var ps = Sim.bodyState(p, G.sys, G.t), hs = Sim.bodyState(p.parentBody, G.sys, G.t);
  var out = V.norm(V.sub(ps.pos, hs.pos));
  s.pos = V.addScaled(ps.pos, out, p.radius + km); s.vel = V.clone(ps.vel);
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
  if (G.cruise) H.key('z');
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
check('(you lived)', G.ship.hullHp === G.ship.hullMax && !G.ship.crashed);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
