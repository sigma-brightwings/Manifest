/* wingfightplay.test.js - a ship on your wing fires her guns, in the whole
 * game (2026-12-28, Follow me stage 2).
 *
 * The owner asked (2026-12-23) that a ship following you join your fight
 * with the weapons fitted to her. wingfight.test.js pins the rules and
 * deals its hits by hand. This file flies: Kestrel, with one pulse laser,
 * a mining laser beside it and a rating 5 gunner, is on your wing 5 AU
 * from the star, a ship that is attacking you is held a set distance
 * ahead, and her guns are watched a frame at a time. The boot and the
 * helpers are test/wingfight-scenario.js, which the last section also
 * runs twice in processes of their own.
 *
 * Every staged ship is held where the section wants it each frame, and
 * your hull is mended each frame: this is not a test of dying. Hers is
 * mended too (wingfight-scenario.js frames), except in section 4, which
 * is about her being hit.
 *
 *     node test/wingfightplay.test.js
 */
'use strict';
var B = require('./wingfight-scenario.js').boot();
var T = B.T, G = B.G, V = B.V, Sim = B.Sim, Wing = B.Wing, Combat = B.Combat, WF = B.WF, kes = B.kes;
var frames = B.frames, seconds = B.seconds, ship = B.ship, fresh = B.fresh;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
function done() { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
var sp = B.spec();
check('(Kestrel is flying on your wing in open space)', B.followed.ok === true && !!sp && !!sp.live && kes.follow.live === true, B.followed.why);
check('(the fire loop is there to call)', !!WF && typeof WF.fire === 'function');
if (!sp || !WF || typeof WF.fire !== 'function') { fail++; done(); }
var PULSE = Combat.EQUIPMENT.phpulse, gy = global.Crew.gunnery(kes);
check('(her gunner is a marksman, so his hand is in the figures)', gy.dmgMul > 1 && gy.coneMul > 1, gy.dmgMul + ' / ' + gy.coneMul);
check('(she is in her slot)', Wing.outOfPlaceKm(G, sp) < 0.2, Wing.outOfPlaceKm(G, sp));
function attacker(id, kind, faction, name, km) {
  var a = ship(id, kind, faction, name, km);
  a.hostileToPlayer = true; a.mode = 'attack';
  G.hitBy = { id: a.id, star: G.here.id, t: G.t };
  return a;
}
function kills() { return (G.journal || []).filter(function (j) { return j.kind === 'kill'; }); }

/* ---- 1. her guns fire, at her gun's rate, with her gunner's hand ----------- */
console.log('1. she fires the guns fitted to her');
var pir = attacker('p-pir', 'pirate', 'outlaw', 'Scrag', 6);
frames(2, { hold: [pir, 6] });
check('she is fighting', !!kes.follow.fight && kes.follow.fight.state === 'fighting', kes.follow.fight && kes.follow.fight.state);
/* Her rate, counted on a target that outlasts the count: a stock pirate
 * (80 hull) is beaten in seconds, and she would stop. `seconds` steps
 * 50 ms, and a gun that cools in 0.40 s is ready on the first frame at or
 * after that, so the shots in a window are a matter of whole frames. */
pir.hullMax = pir.hullHp = 1e9;
var DT = 0.05, WIN = 20, cd = PULSE.cooldown;
var want = Math.floor(WIN / (Math.ceil(cd / DT - 1e-9) * DT));
var hp0 = pir.hullHp + (pir.shieldHp || 0), shots0 = kes.shots || 0, beams0 = 0, hits = 0, seenHit = null;
B.seen.shots.length = 0;
for (var w = 0; w < WIN * 20; w++) {
  var n0 = kes.shots || 0;
  frames(1, 50, { hold: [pir, 6] });
  if ((kes.shots || 0) > n0) {
    if ((G.beams || []).some(function (b) { return b.src === sp.live && b.target === pir.live; })) beams0++;
    if (WF.lastShot && WF.lastShot.hit) { hits++; seenHit = seenHit || WF.lastHit; }
  }
}
var fired = (kes.shots || 0) - shots0;
check('her guns fire', fired > 0, fired);
check('at her gun\'s own rate: one shot a cooldown, not the NPC gun\'s', Math.abs(fired - want) <= 1, fired + ' against ' + want);
check('and they hurt the ship that hit you', pir.hullHp + (pir.shieldHp || 0) < hp0, hp0 - pir.hullHp - (pir.shieldHp || 0));
check('some land and some miss', hits > 0 && hits < fired, hits + ' of ' + fired);
check('the damage is her fit\'s and her gunner\'s', !!seenHit && seenHit.key === 'hardpoint0' &&
      Math.abs(seenHit.dmg - Combat.damageAtRange(PULSE, seenHit.d) * gy.dmgMul) < 1e-9 && seenHit.dmg > PULSE.dmg * 0.5,
      seenHit && seenHit.dmg);
check('every shot is drawn, from her to her target', beams0 === fired, beams0 + ' of ' + fired);
check('the count of her shots is on her record, and in a save', kes.shots === shots0 + fired &&
      JSON.parse(JSON.stringify(global.Save.snapshot(G))).fleet.filter(function (r) { return r.id === kes.id; })[0].shots === kes.shots);
check('she stays in her slot while she fights', Wing.outOfPlaceKm(G, sp) < 0.2, Wing.outOfPlaceKm(G, sp));
check('still a ship in formation, with no target of her own', sp.mode === 'formation' && !sp.target);
check('the pirate knows who hit it last', pir.lastHitBy === sp);
check('a pirate is no crime: nothing is on your account', Combat.bountyTotal(G) === 0 && !G.pendingReport);
/* Out of range. */
var far = PULSE.range + 5, shotsFar = kes.shots;
seconds(10, { hold: [pir, far] });
check('(she is still fighting it)', kes.follow.fight && kes.follow.fight.state === 'fighting');
check('out of range she holds', kes.shots === shotsFar, kes.shots - shotsFar);
/* Paused. */
seconds(1, { hold: [pir, 6] });
G.paused = true; var shotsPause = kes.shots; frames(40, 50, { hold: [pir, 6] }); G.paused = false;
check('paused: no shot is fired', kes.shots === shotsPause, kes.shots - shotsPause);
var shotsRun = kes.shots; seconds(2, { hold: [pir, 6] });
check('(and running again she fires again)', kes.shots > shotsRun);

/* ---- 2. when she does not fire ----------------------------------------------- */
console.log('\n2. when she does not fire');
kes.passengers = 2; frames(2, { hold: [pir, 6] });
var shotsClear = kes.shots; seconds(10, { hold: [pir, 6] });
check('(passengers aboard: she is standing clear)', kes.follow.fight && kes.follow.fight.state === 'clear');
check('standing clear, she does not fire', kes.shots === shotsClear, kes.shots - shotsClear);
kes.passengers = 0; pir.dead = true; fresh();
seconds(90);
check('(she is back in her slot)', Wing.outOfPlaceKm(G, sp) < 0.2 && !kes.follow.fight, Wing.outOfPlaceKm(G, sp));
var lawFaction = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
var cop = attacker('p-cop', 'police', lawFaction, 'Mirven cutter', 6);
cop.hullMax = cop.hullHp = 1e9;
frames(2, { hold: [cop, 6] });
var shotsLaw = kes.shots; seconds(10, { hold: [cop, 6] });
check('(the law you have not fired on: she is holding fire)', kes.follow.fight && kes.follow.fight.state === 'holding');
check('on the law you have not fired on, she does not fire', kes.shots === shotsLaw, kes.shots - shotsLaw);
/* Your own shot at that cutter is her leave for it. 5 AU out nobody sees
 * it, and the cutter is taken out of the sky before it can call. */
Combat.damageNpc(G.sys, G, cop, 1, G.t, { say: function () {}, sound: function () {} });
seconds(5, { hold: [cop, 6] });
check('once you have fired on it, she does', kes.follow.fight && kes.follow.fight.state === 'fighting' && kes.shots > shotsLaw, kes.shots - shotsLaw);
cop.dead = true; cop.distressAt = null; fresh(); G.wanted = {}; G.pendingReport = null;
seconds(2);
check('(nobody attacking: no fight)', !kes.follow.fight);
check('a mining laser beside the pulse never fires', B.seen.keys.hardpoint0 === true && !B.seen.keys.hardpoint1, Object.keys(B.seen.keys).join(' '));

/* ---- 3. how her fight ends ---------------------------------------------------- */
console.log('\n3. how her fight ends');
/* A stock pirate. A drive fails at two thirds of a hull in damage
 * (combat.js DRIVE_FAIL), which a run of 5-point hits reaches before the
 * hull is gone, so what her guns mostly do to a ship is what yours do:
 * leave it dead in space, and yours to board. */
var stock = attacker('p-stock', 'pirate', 'outlaw', 'Cutpurse', 6);
var kills0 = kills().length;
T.forget(); seconds(40, { hold: [stock, 6] });
check('a stock pirate is beaten: dead, or dead in space', stock.dead || !!stock.disabled, stock.dead ? 'dead' : stock.disabled);
check('and it is said in her name', T.said(stock.dead ? /Kestrel destroyed the Cutpurse/ : /^Kestrel has knocked out the Cutpurse's drive/));
check('beaten by her, it is nobody else\'s prize', stock.dead || !stock.disabledBy);
check('her target beaten, she stops', !kes.follow.fight);
var shotsBeat = kes.shots; seconds(3, { hold: [stock, 6] });
check('and fires no more at it', kes.shots === shotsBeat);
check('(a kill in the journal only if it died)', kills().length === kills0 + (stock.dead ? 1 : 0));
stock.dead = true; fresh();
/* One that a single hit ends: the kill, flown. */
var thin = attacker('p-thin', 'pirate', 'outlaw', 'Wisp', 6);
thin.hullMax = thin.hullHp = 1; thin.shieldHp = 0; thin.shieldMax = 0;
var kills1 = kills().length;
T.forget(); seconds(20, { hold: [thin, 6] });
check('her target dead, she stops', thin.dead === true && thin.killedBy === sp && !kes.follow.fight);
check('the kill is in your journal once, in her name', kills().length === kills1 + 1 && /^Kestrel destroyed the pirate Wisp$/.test(kills()[kills().length - 1].text));
check('and said once', (G.msgLog || []).filter(function (l) { return /destroyed/.test(String(l.text)); }).length === 1 && T.said(/Kestrel destroyed the Wisp/));
check('a ship that fought never left her slot, so nothing says she rejoins', !T.said(/rejoins/) && Wing.outOfPlaceKm(G, sp) < 0.2);
fresh();

/* ---- 4. the ship she hits shoots back ------------------------------------------
 *
 * Until the stage's last task nothing could hurt her. Now an attacker
 * answers whichever of you hit it last (wingfight.js aimAt), so by
 * fighting she draws its fire, and under 40 % of her hull she breaks off.
 * The attacker is a naval hunter with the mass driver, which you fire on
 * first: it is the law, and she holds fire on the law until you have.
 * Nobody mends her here (`herMortal`). */
console.log('\n4. the ship she hits shoots back');
var QUIET = { say: function () {}, sound: function () {} };
var DRV = Combat.NPC_DRIVER, MINE = { herMortal: true };
function held(km) { return { hold: [hunter, km], herMortal: true }; }
var hunter = attacker('p-hun', 'navy', lawFaction, 'Black Wake', 6);
hunter.hunter = true; hunter.onSight = true; hunter.hullMax = hunter.hullHp = 1e9;
Combat.damageNpc(G.sys, G, hunter, 1, G.t, QUIET);
hunter.distressAt = null; G.wanted = {}; G.pendingReport = null;
check('(it fires the mass driver, and your shot was the last to hit it)', Combat.carriesDriver(hunter) && hunter.lastHitBy === null);
check('an attacker she has not hit yet aims at you', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null);
var full = sp.hullHp + sp.shieldHp, drawn = false;
check('(she is whole)', sp.hullHp === sp.hullMax, sp.hullHp);
/* until the hunter has been hit by her, and has hit her back */
for (var hb = 0; hb < 600 && sp.hullHp + sp.shieldHp >= full; hb++) {
  frames(1, 50, held(6));
  if (sp.hullHp + sp.shieldHp < full) drawn = (G.beams || []).some(function (b) { return b.src === hunter.live && b.target === sp.live; });
}
check('(she fought it, and hit it)', hunter.lastHitBy === sp);
check('the ship she hits shoots back at her', sp.hullHp + sp.shieldHp < full && !sp.dead, sp.hullHp);
check('with its own gun', full - sp.hullHp - sp.shieldHp === DRV.dmg, full - sp.hullHp - sp.shieldHp);
check('and the shot is drawn, from it to her', drawn);
check('her record has the hit', kes.hullHp === sp.hullHp && kes.shieldHp === sp.shieldHp);
check('hit, she is still a ship in formation and still fighting', sp.mode === 'formation' && !sp.target && !sp.disabled &&
      kes.follow.fight && kes.follow.fight.state === 'fighting');
/* her hull set to 39 %, one frame */
sp.hullHp = sp.hullMax * 0.39; kes.hullHp = sp.hullHp;
T.forget(); frames(1, 50, held(6));
check('under 40 % she breaks off and stands clear, and says so', !sp.dead && kes.follow.fight && kes.follow.fight.state === 'clear' &&
      T.said(/Kestrel stands clear: hull at 39 %/), kes.follow && kes.follow.fight && kes.follow.fight.why);
check('broken off and still in its reach, she is still its target', sp.dead || WF.aimAt(G.sys, G, hunter, DRV, G.t) === sp);
/* you hit the hunter: its fire comes back to you */
Combat.damageNpc(G.sys, G, hunter, 1, G.t, QUIET);
hunter.distressAt = null; G.wanted = {}; G.pendingReport = null;
var shotsThen = kes.shots, hpThen = sp.hullHp;
check('and stops firing', (seconds(5, held(6)), kes.shots === shotsThen), kes.shots - shotsThen);
seconds(60, held(6));
check('standing clear she is not shot at once you have hit the hunter', !sp.dead && sp.hullHp === hpThen, sp.hullHp + ' was ' + hpThen);
check('and its guns are on you', WF.aimAt(G.sys, G, hunter, DRV, G.t) === null && Combat.shootsAtYou(hunter));
check('she has opened to the stand-clear distance, outside its gun', !sp.dead && !!sp.live &&
      Math.abs(V.dist(sp.live.pos, hunter.live.pos) - WF.STAND_CLEAR_KM) < 1 && WF.STAND_CLEAR_KM > DRV.range, sp.live && V.dist(sp.live.pos, hunter.live.pos));
/* Mended in the middle of it, she does not go back in against that ship. */
sp.hullHp = sp.hullMax; kes.hullHp = sp.hullMax;
seconds(2, held(6));
check('mended, she stays clear of the ship that drove her off', kes.follow.fight && kes.follow.fight.state === 'clear' && kes.shots === shotsThen);
hunter.dead = true; fresh(); T.forget();
seconds(90);
check('the hunter gone, she rejoins', Wing.outOfPlaceKm(G, sp) < 0.2 && !kes.follow.fight && T.said(/Kestrel rejoins/), Wing.outOfPlaceKm(G, sp));
/* Seeded: in two fresh processes, as the guns are below, and for the
 * same reason. Left alone for 30 s she is hit until she is lost, and
 * what is left then is a pod and no ship. */
var hurt = function () {
  return require('child_process').execFileSync(process.execPath,
    [require('path').join(__dirname, 'wingfight-scenario.js'), 'hurt'], { encoding: 'utf8', maxBuffer: 1 << 26 });
};
var hurtA = hurt(), hurtB = hurt(), hurtP = null;
try { hurtP = JSON.parse(hurtA); } catch (e2) { hurtP = null; }
check('seeded: the same fight twice hurts her the same', hurtA === hurtB && !!hurtP && hurtP.hits.length > 0, hurtA.slice(0, 300));
check('flown with nobody helping her: lost, she is no ship in the fleet or the sky, and one pod',
      !!hurtP && hurtP.lost !== null && !!hurtP.atLoss && !hurtP.atLoss.inFleet && !hurtP.atLoss.inSky && hurtP.atLoss.pods === 1 &&
      hurtP.atLoss.back === undefined, hurtP && ('lost at frame ' + hurtP.lost + ' of 600'));
check('and her people are either still in that pod or on the roll, never neither', !!hurtP && (hurtP.podAfter === 1) !== (hurtP.roll > 0),
      hurtP && (hurtP.podAfter + ' pod, ' + hurtP.roll + ' on the roll'));

/* ---- 5. you dock in the middle of it (Review Focus 6) -------------------------
 *
 * You are docked as the game docks you (Sim.dockShip): a ship marked
 * docked by hand has no berth under her and throws in
 * Sim.updateDockedShip. She is 5 AU off and does not berth. */
console.log('\n5. you dock in the middle of it');
var last = attacker('p-last', 'pirate', 'outlaw', 'Scrag', 6);
last.hullMax = last.hullHp = 1e9;
seconds(3, { hold: [last, 6] });
check('(she is fighting and firing)', kes.follow.fight && kes.follow.fight.state === 'fighting' && kes.shots > shotsBeat);
var spNow = B.spec();
/* The attacker is kept 6 km from HER from here, not from you: you are
 * about to be at the port. */
function beside() { if (spNow && spNow.live && last.live) { last.live.pos = V.addScaled(spNow.live.pos, spNow.live.fwd, 6); last.live.vel = V.clone(spNow.live.vel); } }
Sim.dockShip(G.ship, B.port, G.sys, G.t);
beside(); frames(1, 50);
var shotsDock = kes.shots;
for (var dk = 0; dk < 100; dk++) { beside(); frames(1, 50); }
check('you are docked: she does not go on shooting a ship that cannot answer',
      !!G.ship.docked && kes.shots === shotsDock && !(kes.follow && kes.follow.fight), kes.shots - shotsDock);
last.dead = true; fresh();

/* ---- 6. the same fight twice ---------------------------------------------------
 *
 * In two fresh processes, not in this one: her labels carry rec.shots and
 * the clock, which a second run here would start from somewhere else. */
console.log('\n6. the same fight lands the same shots');
var run = function () {
  return require('child_process').execFileSync(process.execPath,
    [require('path').join(__dirname, 'wingfight-scenario.js'), 'guns'], { encoding: 'utf8', maxBuffer: 1 << 26 });
};
var runA = run(), runB = run(), parsed = null;
try { parsed = JSON.parse(runA); } catch (e) { parsed = null; }
check('two runs of the same fight land the same shots', runA === runB && !!parsed && parsed.shots.length > 10, parsed ? parsed.shots.length + ' shots' : runA.slice(0, 200));
check('and some of them hit and some missed', !!parsed && parsed.shots.some(function (x) { return x[2] === 1; }) && parsed.shots.some(function (x) { return x[2] === 0; }));

done();
