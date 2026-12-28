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
check('(you lived)', G.ship.hullHp === G.ship.hullMax && !G.ship.crashed);

/* ---- 5. fighting, standing clear, holding fire ------------------------------
 *
 * Kestrel is told to follow and flown to open space with you, 5 AU from
 * the star, as wingplay.test.js gets a ship flying. The questions are put
 * to WingFight.assess by hand; the few frames that are flown are to see
 * WingFight.step write the answer on her record. Every staged ship is
 * held 30 km or more ahead of you, outside every NPC gun, so nothing
 * here is decided by a shot that landed. */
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

pir = ship('f-pir', 'pirate', 'outlaw', 'Scrag', 30); pir.hostileToPlayer = true; pir.mode = 'attack';
cop2 = ship('f-cop2', 'police', lawFaction, 'Second cutter', 32);
var holds5 = [[pir, 30], [cop2, 32]];
check('nobody attacking you: she is in no fight', WF.assess(G, G.sys, kes, sp, G.t) === null);
G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
var fa = WF.assess(G, G.sys, kes, sp, G.t);
check('armed and even or better: fighting', fa.state === 'fighting');
check('the answer names the attacker, by id and as a sentence wants it', fa.id === pir.id && fa.vs === 'the Scrag' && !fa.why, fa.vs);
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
var big = ship('e-big', 'pirate', 'outlaw', 'Navy cutter Indomitable of Orysh', 34);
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
G.hitBy = { id: cop2.id, star: G.here.id, t: G.t }; cop2.hostileToPlayer = true; frames(1, { hold: holds5 });
check('another attacker is another fight, judged on her hull as it now is', kes.follow.fight.id === cop2.id && !kes.follow.fight.broke);
check('the law you have not fired on: holding fire', kes.follow.fight.state === 'holding' && WF.assess(G, G.sys, kes, sp, G.t).state === 'holding');
check('with the reason the rule gave', kes.follow.fight.why === WF.mayFire(G, cop2).why && T.said(/^Kestrel holds fire: the Second cutter is the law, and you have not fired on it$/), kes.follow.fight.why);
/* She never left her slot, so nothing says she rejoins. */
T.forget(); G.hitBy = null; frames(1, { hold: holds5 });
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
check('the fire loop is called once a frame, guarded and never while paused',
      /global\.WingFight && global\.WingFight\.fire && !G\.paused[\s\S]{0,200}WingFight\.fire\(G\.sys, G, G\.t, HOOKS\)/.test(ms));
fresh();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
