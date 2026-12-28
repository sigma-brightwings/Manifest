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
 * Sections A to G, after those six, are whole careers flown from the dock
 * and back to it: a fight she wins, one she stands clear of, her loss and
 * her people's rescue, their deaths, a tender, a save in the middle, and
 * a fight left by docking, cruise and a jump. Nothing mends her there.
 * They have a note of their own where they begin.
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
/* Out of range.
 *
 * 2026-12-28, after the review. This held the pirate 5 km past her gun
 * (27 km from you) for 10 s and read "(she is still fighting it)" and
 * "out of range she holds": a ship that said she was fighting, fired
 * nothing and gave no reason, at a distance where nothing could hit
 * anybody. Both halves of that are changed. A state shown to the player
 * carries its reason, so inside the fight and outside her gun she says
 * why, on the tab, in her report and once on the radio. And a fight has
 * a reach (STAND_CLEAR_KM from you), so 27 km out there is no fight at
 * all. She is 2 km astern, so a pirate 1 km inside her gun's reach of
 * YOU is 1 km outside it from HER. The two waits are 7 s and 3 s, the
 * 10 s this part always took: the careers below are flown on this
 * file's clock, and the label of every seeded shot has the clock in it. */
var far = PULSE.range - 1, shotsFar = kes.shots;
T.forget(); seconds(7, { hold: [pir, far] });
var dFar = V.dist(sp.live.pos, pir.live.pos), whyFar = 'out of reach of her guns, ' + Math.round(dFar) + ' km';
check('(the pirate is inside the fight and outside her gun)', dFar > PULSE.range && far < WF.STAND_CLEAR_KM, dFar.toFixed(1) + ' km from her, gun ' + PULSE.range);
check('she is still fighting it', kes.follow.fight && kes.follow.fight.state === 'fighting');
check('out of range she holds', kes.shots === shotsFar, kes.shots - shotsFar);
check('and the state says why, with the distance', kes.follow.fight.why === whyFar, kes.follow.fight.why);
var rowFar = global.Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === kes.id; })[0];
check('on the tab', rowFar.doing === 'fighting the Scrag: ' + whyFar, rowFar.doing);
check('in her report', global.Fleet.report(G, kes, G.t).indexOf('fighting the Scrag: out of reach of her guns') >= 0);
check('and once on the radio', (G.msgLog || []).filter(function (l) { return /^Kestrel: fighting the Scrag: out of reach of her guns, \d+ km$/.test(String(l.text)); }).length === 1 &&
      (G.msgLog || []).filter(function (l) { return /out of reach/.test(String(l.text)); }).length === 1,
      (G.msgLog || []).map(function (l) { return String(l.text); }).join(' / '));
/* 2026-12-28, later the same day: the line got a band. A fight she already
 * has is kept KEEP_KM past the line where one is taken up, so the 27 km
 * this held the pirate at is now inside a kept fight. It is held 2 km
 * past the band instead. */
var gone = WF.STAND_CLEAR_KM + WF.KEEP_KM + 2;
T.forget(); seconds(3, { hold: [pir, gone] });
check('past the reach of a fight there is no fight, and nothing claims one', !kes.follow.fight && !T.said(/fighting|stands clear|rejoins/),
      gone + ' km from you, a kept fight reaches ' + (WF.STAND_CLEAR_KM + WF.KEEP_KM));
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

/* ---- 7. what the review of the finished stage found (2026-12-28) -----------------
 *
 * Four fights flown by somebody who had not built the stage, each of
 * which went wrong, and each of which failed here before its fix. They
 * are played in processes of their own (wingfight-scenario.js own, mate,
 * turns, runs) and their one line read here, so that this file's clock is
 * not moved under the careers below. */
console.log('\n7. what the review flew');
function played(what) {
  var raw = require('child_process').execFileSync(process.execPath,
    [require('path').join(__dirname, 'wingfight-scenario.js'), what], { encoding: 'utf8', maxBuffer: 1 << 26 });
  try { return JSON.parse(raw); } catch (e7) { return { broken: raw.slice(0, 300) }; }
}
var J = JSON.stringify;
/* SHE HAS HER OWN ATTACKER AS WELL AS YOURS. Two pirates; she has hit
 * both, so both aim at her. The one that last hit you dies. As first
 * built the fight ended there, because the other had never hit YOU: she
 * went back to "following" and was shot in her slot until she was lost. */
var own = played('own');
check('(two pirates: she fights the one that hit you; the other aims at her, hits her, and never hits you)',
      own.first === 'r1-a' && own.aimsAtHer === true && own.scragHitHer === true && own.hitYou === 'r1-a', J(own).slice(0, 200));
check('the ship that hit you is gone: the one still shooting her is her fight', !!own.then && own.then.id === 'r1-b' && own.then.state === 'fighting', J(own.then));
check('and that is said, and on the tab', own.said && own.said.indexOf('Kestrel: fighting the Scrag') >= 0 && own.tab === 'fighting the Scrag', own.tab);
check('she answers it with her guns', own.shots > 0 && own.hurt > 0, own.shots + ' shots, ' + Math.round(own.hurt) + ' points');
check('and under the line she breaks off from it, and says so', !!own.low && own.low.id === 'r1-b' && own.low.state === 'clear' && own.low.broke === true &&
      own.saidLow.indexOf('Kestrel stands clear: hull at 39 %') >= 0, J(own.low));
/* A SHIP THAT TURNS ON HER WITHOUT EVER HITTING YOU. Her first hit on a
 * Syndicate enforcer brings its mate to cover it (shipai.js): its target
 * is her, it is not hostile to you, and it never hits you. As first
 * built she never answered it and never stood clear of it. */
var mate = played('mate');
check('(the mate came to cover and fired on her; it is not hostile to you and did not hit you)',
      mate.covered === true && mate.hostile === false && mate.shootsAtYou === false && mate.hitYou === 'r2-a', J(mate).slice(0, 200));
check('while your attacker is at it, her fight is still that one', mate.first === 'r2-a');
check('your attacker gone, the mate still shooting her is her fight, and it is said', !!mate.then && mate.then.id === 'r2-b' && mate.then.state === 'fighting' &&
      mate.said.indexOf('Kestrel: fighting the Ledger') >= 0, J(mate.then));
check('she answers it', mate.shots > 0 && mate.hurt > 0, mate.shots + ' shots, ' + Math.round(mate.hurt) + ' points');
check('and breaks off from it under the line', !!mate.low && mate.low.id === 'r2-b' && mate.low.state === 'clear' &&
      mate.saidLow.indexOf('Kestrel stands clear: hull at 39 %') >= 0, J(mate.low));
/* TWO SHIPS HITTING YOU IN TURN. As first built the ship that last hit
 * you was the fight, so each hit was a new fight: "stands clear: 4
 * passengers aboard" about once a second, and her place moved from one
 * attacker to the other each time. */
var turns = played('turns');
check('(the ship that last hit you changed many times)', turns.flips > 10, turns.flips + ' times in 90 s');
check('her fight stayed the one fight', !!turns.ids && turns.ids.length === 1 && turns.ids[0] === 'r3-a', J(turns.ids));
check('and she said so once', !!turns.lines && turns.lines.length === 1 && turns.lines[0] === 'Kestrel stands clear: 4 passengers aboard', J(turns.lines));
check('she holds one place, the stand-clear distance from that ship', Math.abs(turns.fromFirst - WF.STAND_CLEAR_KM) < 1, turns.fromFirst);
check('the first gone, the newer hitter takes the fight', !!turns.after && turns.after.id === 'r3-b' && turns.after.state === 'clear', J(turns.after));
check('and the same words are not said again of another ship', !!turns.linesAfter && turns.linesAfter.length === 0, J(turns.linesAfter));
/* STANDING CLEAR IS BOUNDED. The attacker is NOT held to you here: it
 * breaks off and runs, still hostile. As first built she stood clear of
 * it wherever it went (the reviewer's flight: 79 km from you after two
 * minutes, 1,037 km after six, the tab reading "standing clear"). */
var runs = played('runs');
check('(she was standing clear of a pirate, which then ran and stayed hostile)', !!runs.before && runs.before.state === 'clear' &&
      runs.pirateKm > 500 && runs.pirateHostile === true, runs.pirateKm && runs.pirateKm.toFixed(0) + ' km off after four minutes');
check('she did not trail it: never further from you than twice the stand-clear distance', runs.furthest <= 2 * WF.STAND_CLEAR_KM,
      runs.furthest && runs.furthest.toFixed(1) + ' km at the most');
check('the fight ended when it was out of reach', runs.over !== null && runs.fightAtEnd === null, runs.over + ' s after it ran');
check('she rejoined, and said so once', runs.back !== null && runs.outOfPlace < 0.2 &&
      runs.said.filter(function (x) { return x === 'Kestrel rejoins'; }).length === 1 && runs.said.length === 1, 'in her slot ' + runs.back + ' s after it ran; said: ' + J(runs.said));
check('the tab no longer says she stands clear', !/standing clear|fighting/.test(runs.tab), runs.tab);
check('a ship you have outrun by 3,000 km is no fight: she keeps her slot and says nothing', !!runs.left && runs.left.fought === false &&
      runs.left.worst < 0.2 && runs.left.km > 2999 && runs.saidLeft.length === 0, runs.left && runs.left.worst.toFixed(2) + ' km out of place at the most');

/* ==== A to G: THE WHOLE THING, PLAYED (2026-12-28) ==============================
 *
 * Sections 1 to 6 each watch one rule at work. These seven are careers:
 * a ship is parked at the port, told to follow, and you leave the dock
 * with her; what happens then happens by the game's own frame, and the
 * checks read what a player would see (the Fleet tab, her bridge, the
 * comms log, the journal, the hiring hall) and the book behind it.
 *
 * WHAT IS STAGED, as in every section above. A ship that attacks is put
 * in the sky by hand and held a set distance off each frame; the crossing
 * to open space and back to the port is a move of you and your wing
 * together (wingfight-scenario.js deepSpace, offPort), not a flight; your
 * own hull, systems and air are mended each frame. Hers are NOT: nothing
 * here mends the ship on your wing (watchShip(null)). Three things a
 * player does are done the shortest honest way:
 *   - "a pirate hits you": an NPC's shot at you is rolled with the
 *     language's own generator (combat.js updateNpcFire, older than this
 *     stage), so that roll is pinned until the hit lands and put back;
 *   - "you fire on it": the attacker is dead ahead and your trigger is
 *     pulled (Combat.fireGun) until your shot is marked on it;
 *   - "you coast to the pod": you are put 200 m from it at its velocity
 *     with your hands off the keys, and the game takes them aboard.
 *
 * WHERE THE PLAN'S FIRST WORDING WAS NOT TRUE, the check says what is,
 * and the reason is beside it. In short: a stock ship her guns beat is
 * left with its drive out and is not destroyed; "rejoins" is said only
 * of a ship that had stood clear; a hunter is not killed inside the
 * line-up time by one pulse laser, it is hit, which is what ends its
 * hunt; and a tender to a pod 5 AU out takes a fortnight, not a day.
 *
 * ONE FAULT WAS FOUND BY FLYING THESE, and is told in D. */
var H = T.H, Fleet = global.Fleet, Pod = global.ShipPod, Save = global.Save, Crew = global.Crew;
var portId = B.thePort().id, homeId = G.here.id, deaths = 0;
/* Your own ship destroyed is said in capitals (main.js playerDestroyed).
 * The log is read for it each time it is about to be emptied. */
function tally() { (G.msgLog || []).forEach(function (l) { if (/SHIP DESTROYED|LETHAL DOSE/.test(String(l.text))) deaths++; }); }
function forget() { tally(); T.forget(); }
function log() { return (G.msgLog || []).map(function (l) { return String(l.text); }).join(' / '); }
function quiet() { G.wanted = {}; G.pendingReport = null; }
function stood(rec) { var q = Wing.specOf(G.sys, rec); return q && q.live ? Wing.outOfPlaceKm(G, q) : Infinity; }
function names(rec) { return (rec.crew || []).map(function (p) { return p.name; }); }
/* A Talon parked at the port you started from, a pilot and a marksman
 * gunner aboard, one pulse laser and a shield generator unless told
 * otherwise. Each career's ship has an id of its own (TEST SHIPS NEED
 * THEIR OWN IDS, wingfight-scenario.js). */
function newKestrel(tag, fit) {
  var g5 = T.person('gunner', 5); g5.knack = 'marksman';
  var r = T.park('talon', 'Kestrel', [T.person('pilot', 3), g5], portId);
  r.id += '|Kestrel|' + tag;
  r.fit = fit || { hardpoint0: 'phpulse', internal0: 'shield' };
  return r;
}
function hostile(id, kind, faction, name, km) {
  var a = ship(id, kind, faction, name, km);
  a.hostileToPlayer = true; a.mode = 'attack';
  return a;
}
function hitsYou(a, km) {
  var rnd = Math.random; Math.random = function () { return 0; };
  try { for (var n = 0; n < 400 && !(G.hitBy && G.hitBy.id === a.id); n++) frames(1, 50, { hold: [a, km] }); }
  finally { Math.random = rnd; }
  return !!G.hitBy && G.hitBy.id === a.id;
}
function youHit(a, km) {
  var was = a.firedOnByYou;
  for (var n = 0; n < 200 && a.firedOnByYou === was && !a.dead; n++) {
    frames(1, 50, { hold: [a, km] });
    if (a.live) { a.live.pos = V.addScaled(G.ship.pos, G.ship.fwd, km); a.live.vel = V.clone(G.ship.vel); }
    Combat.fireGun(G.sys, G, G.t, QUIET);
  }
  return a.firedOnByYou !== was;
}
/* The F5 Fleet tab as drawn, and the panel put away again. */
function fleetWords() { T.fleetTab(); var t = (H.texts || []).slice(); G.panel = 0; return t; }
function noFightOn(tab) { return !/fighting|standing clear|holding fire/.test(tab.join(' | ')); }
/* WHETHER A KILLER TURNS ON A POD IS A SEEDED DRAW on the pod and the
 * killer's id (shippod.js turnsOn; the draw itself is pinned in
 * shippod.test.js). A career about a hunted pod needs a killer the draw
 * says yes to, so its id is the first of a run that does. */
function turner(prefix, rec, like) {
  for (var i = 0; i < 200; i++) {
    if (Pod.turnsOn(G.sys, 'pod|' + rec.id, { id: prefix + i, kind: like.kind, faction: like.faction, hunter: like.hunter, onSight: like.onSight })) return prefix + i;
  }
  return null;
}
function hunterFor(prefix, rec, name) {
  var a = hostile(turner(prefix, rec, { kind: 'navy', faction: lawFaction, hunter: true, onSight: true }), 'navy', lawFaction, name, 6);
  a.hunter = true; a.onSight = true;
  return a;
}
function untilLost(rec, a, km, sec) {
  var id = rec.id;
  for (var n = 0; n < sec * 20 && Fleet.byId(G, id); n++) frames(1, 50, { hold: [a, km] });
  return !Fleet.byId(G, id);
}
function podOf(id) { return (G.pods || []).filter(function (q) { return q.id === 'pod|' + id; })[0] || null; }
function alongside(pod, km) {
  var st = Pod.state(pod, G.sys, G.t), s = G.ship;
  s.pos = V.addScaled(st.pos, s.right, km); s.vel = V.clone(st.vel); G.keys = {};
}
/* An attacker kept 6 km from HER, for when you are somewhere else. */
function nearHer(a, q) { if (q && q.live && a.live) { a.live.pos = V.addScaled(q.live.pos, G.ship.fwd, 6); a.live.vel = V.clone(q.live.vel); } }
/* A JUMP, THROUGH THE KEYS: the chart, the star chosen on it, the drive,
 * and every frame of the corridor. `toId` null takes the nearest star
 * the tank reaches. The tank is filled first: fuel is not what this is
 * about.
 *
 * A TRACE IN THIS FILE'S OUTPUT IS NOT OURS (2026-12-28). After the load
 * in F, the chart opened on a star you have been to prints "Cannot read
 * properties of undefined (reading 'bodies')" from screens.js
 * drawStarMap: the chart reads a surveyed star's system out of
 * G.systemCache, and a load empties that cache while keeping the list of
 * stars visited. The frame loop catches it and the jump goes on. It is
 * older than Follow me and is reported, not mended, by this work. */
function jump(toId) {
  var s = G.ship; if (s.fuelCap) s.fuel = s.fuelCap;
  H.key('F6'); frames(1);
  var list = (G.starMap && G.starMap.list) || [], at = -1;
  for (var i = 0; i < list.length; i++) if (toId ? list[i].to.id === toId : list[i].possible) { at = i; break; }
  if (at < 0) return null;
  G.starMap.sel = at;
  var to = list[at].to;
  H.key('F8'); frames(1); H.key('Enter'); frames(2);
  var started = !!G.hyper;
  for (var n = 0; n < 6000 && G.hyper; n++) frames(1, 16);
  frames(10);
  B.flying();
  return { to: to, started: started, arrived: !G.hyper && G.here.id === to.id };
}
/* A LOAD, AS THE GAME LOADS (main.js loadSlot and boot): the world is
 * built again from the save's seed, which is also what empties
 * everything a career carries that is not saved (Save.blank), and the
 * snapshot goes into the rebuilt world. Save.restore on its own, over
 * the running game, is not a load: it would keep the sky and the marks
 * of the session it was called in. */
function load(wire) {
  tally();
  G.newGame(wire.seed);
  Save.restore(G, wire, { enterSystem: G.enterSystem });
  G.title = null; G.menu = null; G.panel = 0; G.paused = false; G.tutorial = null;
  B.flying(); frames(3);
}
/* The first Kestrel was left 5 AU out when you docked in section 5. She
 * is told to hold and goes out of the fleet: each career below flies a
 * ship of its own, and nothing mends her. */
Wing.hold(G, kes, G.sys, G.t); Fleet.remove(G, kes.id); frames(2);
B.watchShip(null);
check('(you are at the dock, with no ship on your wing)', G.ship.docked === portId && Wing.followers(G).length === 0);

/* ---- A. a pirate attacks you; she fights ---------------------------------------
 *
 * THE PLAN'S "IT DIES" IS TWO PIRATES HERE. A stock pirate has 80 points
 * of hull and her hits are 6.25: its drive fails at two thirds of a hull
 * in damage (combat.js DRIVE_FAIL) before the hull is gone, so a stock
 * ship she beats is left dead in space, not destroyed (section 3 above).
 * So the Scrag is a pirate on its last five points, which one hit of
 * hers ends, and that is the kill; and the Cutpurse after it is stock,
 * and is beaten the way most of her fights end. The Cutpurse is also
 * what hurts her, so there is something for the berth to keep.
 *
 * While the tab and her bridge are read the Scrag is held 23 km off,
 * past her gun's 22: she is fighting it and cannot yet finish it. */
console.log('\nA. a pirate attacks you; she fights; it dies');
var A = newKestrel('A'), fA = Wing.follow(G, A, G.sys, G.t);
check('(she is told to follow at the dock)', fA.ok === true, fA.why);
forget(); B.launch(A);
var spA = Wing.specOf(G.sys, A);
check('she lifts with you, in her slot, saying nothing of a fight', !!spA && !!spA.live && A.follow.live === true && stood(A) < 0.1 && !A.follow.fight &&
      !T.said(/fighting|stands clear|holds fire/), stood(A));
var whole = spA ? spA.hullHp + spA.shieldHp : 0;
check('(she is whole, with her shield up)', !!spA && spA.hullHp === spA.hullMax && spA.shieldHp === Wing.shieldCap(A) && spA.shieldHp > 0, whole);
var scrag = hostile('a-pir', 'pirate', 'outlaw', 'Scrag', 6);
scrag.hullMax = scrag.hullHp = 5; scrag.shieldHp = 0; scrag.shieldMax = 0;
var hitA = hitsYou(scrag, 6);
frames(2, 50, { hold: [scrag, 23] });
check('the pirate hits you and she is fighting it', hitA && !!A.follow.fight && A.follow.fight.state === 'fighting' && /Scrag/.test(A.follow.fight.vs),
      JSON.stringify(A.follow.fight));
var tabA = fleetWords();
check('the Fleet tab says so', tabA.some(function (x) { return /^fighting the Scrag/.test(x.trim()); }));
frames(1, 50, { hold: [scrag, 23] });
H.key('F4'); frames(2, 16, { hold: [scrag, 23] });
var ccA = global.Screens.commsContacts();
G.commsSel = ccA.indexOf(ccA.filter(function (c) { return c.obj && c.obj.spec === spA; })[0]);
frames(2, 16, { hold: [scrag, 23] });
var raise = (G.hotspots || []).filter(function (h) { return h.hint === 'Raise the bridge'; })[0];
forget(); if (raise) raise.fn();
check('F4, raising her bridge, says so', !!raise && T.said(/fighting the Scrag/), log());
B.flying(); frames(1, 50, { hold: [scrag, 23] });
check('(out of her gun\'s reach, the Scrag is not yet touched)', !scrag.dead && scrag.hullHp === 5);
var killsA = kills().length, na;
forget();
for (na = 0; na < 400 && !scrag.dead; na++) frames(1, 50, { hold: [scrag, 6] });
check('a pirate on its last five points is destroyed, and it is her kill, in your journal', scrag.dead === true && !!scrag.killedBy && scrag.killedBy.follower === true &&
      kills().length === killsA + 1 && /^Kestrel destroyed the pirate Scrag$/.test(kills()[kills().length - 1].text) && T.said(/Kestrel destroyed the Scrag/),
      (na / 20).toFixed(2) + ' s');
fresh(); frames(3);
/* The plan's "she rejoins". A ship that fought never left her slot, and
 * "rejoins" is said only of one that had stood clear (B, below). */
check('the fight over, she is in her slot with no fight; she never left it, so nothing says she rejoins',
      !A.follow.fight && stood(A) < 0.1 && !T.said(/rejoins/), stood(A));
var cut = hostile('a-cut', 'pirate', 'outlaw', 'Cutpurse', 6);
var hitA2 = hitsYou(cut, 6);
forget();
for (na = 0; na < 800 && !cut.dead && !cut.disabled; na++) frames(1, 50, { hold: [cut, 6] });
check('a stock pirate is beaten and not destroyed: she knocks out its drive, in her name', hitA2 && !cut.dead && cut.disabled === 'drive' &&
      T.said(/^Kestrel has knocked out the Cutpurse's drive/) && kills().length === killsA + 1, (na / 20).toFixed(2) + ' s');
check('and it shot back while she fought it: she comes out of that fight hurt', spA.hullHp + spA.shieldHp < whole && !spA.dead,
      spA.hullHp + ' hull, ' + spA.shieldHp + ' shield');
frames(2, 50, { hold: [cut, 6] });
check('its drive out, it is no fight of hers', !A.follow.fight);
fresh();
B.dock();
check('you dock: she berths with her hull and shield as the fight left them', !!G.ship.docked && !Wing.specOf(G.sys, A) && A.port === portId && !!A.follow && !A.follow.live &&
      A.hullHp === spA.hullHp && A.shieldHp === spA.shieldHp && A.hullHp + A.shieldHp < whole, A.hullHp + ' hull, ' + A.shieldHp + ' shield');

/* ---- B. passengers aboard her ---------------------------------------------------- */
console.log('\nB. passengers aboard her');
A.passengers = 2;
forget(); B.launch(A);
var scragB = hostile('b-pir', 'pirate', 'outlaw', 'Scrag', 6), shotsB = A.shots || 0, hpB = A.hullHp + A.shieldHp;
var hitB = hitsYou(scragB, 6);
seconds(10, { hold: [scragB, 6] });
check('she stands clear of the same fight and never fires', hitB && !!A.follow.fight && A.follow.fight.state === 'clear' &&
      A.follow.fight.why === '2 passengers aboard' && (A.shots || 0) === shotsB && shotsB > 0, JSON.stringify(A.follow.fight));
check('and the Fleet tab says why', fleetWords().some(function (x) { return /^standing clear: 2 passengers aboard/.test(x.trim()); }));
check('a ship that has not fired is not fired on', A.hullHp + A.shieldHp >= hpB && !scragB.lastHitBy);
fresh(); forget(); seconds(90);
check('the pirate gone, she rejoins, and says so: she had stood clear', !A.follow.fight && stood(A) < 0.2 && T.said(/Kestrel rejoins/), stood(A));
B.dock(); A.passengers = 0;
check('(her passengers landed, she is on her clamp again)', !Wing.specOf(G.sys, A) && A.port === portId);

/* ---- C. she is lost to a hunter, and you reach the pod ---------------------------
 *
 * The hunter is the navy's: the law, so she holds fire until you have
 * fired on it (your one shot, below), and one who came to kill, so it
 * may turn on her pod. You then do nothing while it hits her.
 *
 * THE PLAN HAD YOU KILL THE HUNTER INSIDE THE LINE-UP TIME. One pulse
 * laser does not kill a warship in ten seconds, and would knock its
 * drive out before its hull went, as hers does. What a player can do in
 * that time, and what the time was measured for (shippod.js LINEUP_S,
 * script B), is hit it: that draws its fire and ends its hunt. */
console.log('\nC. she is lost to a hunter, and you reach the pod');
A.hullHp = Combat.HULLS.talon.hullMax; A.shieldHp = Wing.shieldCap(A);        // mended at the yard
forget(); B.launch(A);
var idC = A.id, crewC = names(A), crew0 = (G.ship.crew || []).length, lost0 = (G.lost || []).length, pods0 = (G.pods || []).length;
var wake = hunterFor('c-hun', A, 'Black Wake');
var hitC = hitsYou(wake, 6);
frames(2, 50, { hold: [wake, 6] });
check('the hunter hits you: it is the law, and she holds fire', hitC && !!A.follow.fight && A.follow.fight.state === 'holding', JSON.stringify(A.follow.fight));
var firedC = youHit(wake, 6);
wake.distressAt = null; quiet();
var tC = G.t, lostC = untilLost(A, wake, 6, 120);
check('you fire on it, she fights it, and with nobody helping her she is lost', firedC && lostC && T.said(/Kestrel: fighting the Black Wake/) &&
      T.said(/Kestrel stands clear: hull at \d+ %/) && T.said(/Kestrel is lost, destroyed by the Black Wake/), (G.t - tC).toFixed(1) + ' s after your shot');
frames(1, 50, { hold: [wake, 6] });
var podC = podOf(idC);
check('the ship is gone and the pod is in the sky', !Fleet.byId(G, idC) && !G.sys.patrols.some(function (o) { return o.follower; }) &&
      G.pods.length === pods0 + 1 && !!podC && !!Pod.specOf(G.sys, podC));
check('its call named her people', crewC.length === 2 && crewC.every(function (n) { return T.said(new RegExp("Kestrel's pod is away: .*" + n)); }), crewC.join(', '));
check('(the hunter has turned on the pod, and may fire in ' + Pod.LINEUP_S + ' s)', !!podC && podC.hunter === wake.id && podC.fireAt === podC.t0 + Pod.LINEUP_S);
forget();
var savedC = youHit(wake, 6), atC = podC ? G.t - podC.t0 : NaN;
frames(2, 50, { hold: [wake, 6] });
check('you hit the hunter inside the line-up time: it breaks off from the pod, and that is said', savedC && atC < Pod.LINEUP_S && !!podC && podC.hunter === null &&
      podC.hullHp === Combat.NPC_HULL.escape_pod && T.said(/The Black Wake breaks off from Kestrel's pod/), atC.toFixed(2) + ' s after the loss');
wake.distressAt = null; quiet();
if (podC) alongside(podC, 0.2);
for (var nc = 0; nc < 100 && podOf(idC); nc++) frames(1, 50);
check('you coast to the pod, engine cold, and they are taken aboard', G.pods.length === pods0 && T.said(/Taken aboard from Kestrel's pod/), log());
check('her crew are on your ship and nobody is on the roll', G.ship.crew.length === crew0 + 2 &&
      crewC.every(function (n) { return G.ship.crew.some(function (p) { return p.name === n; }); }) && (G.lost || []).length === lost0);
fresh(); quiet();

/* ---- D. she is lost and you do nothing -------------------------------------------
 *
 * FOUND HERE (2026-12-28). This career was first flown against a
 * Syndicate enforcer, which is no law and needs no shot of yours. She
 * knocked out its drive in 8.4 s, as she does most ships'. Her fight
 * with a ship whose drive is out is over, so she went back to
 * "following" in her slot; but the hulk kept its guns, she was still
 * the ship that hit it last, and it shot her to pieces in the next five
 * seconds while she neither fired, stood clear, nor said a word. The
 * rule is pinned in wingfight.test.js ("a ship whose drive is out ...
 * does not aim at her either") and mended in wingfight.js aimAt. It is
 * flown first here, against that enforcer. Then the career the plan
 * wrote: a naval hunter, your one shot for her leave, and nothing more
 * from you. */
console.log('\nD. she is lost and you do nothing');
B.dock();
var D = newKestrel('D'), idD = D.id, fD = Wing.follow(G, D, G.sys, G.t);
forget(); B.launch(D);
var spD = Wing.specOf(G.sys, D), nd;
var hand = hostile('d-enf', 'police', 'outlaw', 'Red Hand', 6);
var hitD0 = hitsYou(hand, 6);
for (nd = 0; nd < 800 && !hand.dead && !hand.disabled && Fleet.byId(G, idD); nd++) frames(1, 50, { hold: [hand, 6] });
check('(a Syndicate enforcer: she needs no leave, and knocks out its drive)', fD.ok && hitD0 && hand.disabled === 'drive' && !!Fleet.byId(G, idD), (nd / 20).toFixed(2) + ' s');
var hullD = spD.hullHp, shieldD = spD.shieldHp;
seconds(20, { hold: [hand, 6] });
check('the beaten ship keeps its guns, and they are on you, not on her: she is not hit again', Combat.shootsAtYou(hand) && !!Fleet.byId(G, idD) && !spD.dead &&
      spD.hullHp === hullD && spD.shieldHp >= shieldD && !D.follow.fight && stood(D) < 0.2, spD.hullHp + ' hull was ' + hullD);
fresh(); quiet(); seconds(40);                      // her shield comes back up, as any ship's does in the sky
var crewD = names(D), lostD0 = (G.lost || []).length;
var tide = hunterFor('d-hun', D, 'Grey Tide');
var hitD = hitsYou(tide, 6), firedD = youHit(tide, 6);
tide.distressAt = null; quiet();
var goneD = untilLost(D, tide, 6, 120);
frames(1, 50, { hold: [tide, 6] });
var podD = podOf(idD);
check('(she is lost to a naval hunter that turns on her pod)', hitD && firedD && goneD && !!podD && podD.hunter === tide.id);
/* From here you do nothing. Whatever her own fight put on your account
 * (her hits on the law are yours) is set aside first, so that what is
 * counted is what the deaths of her people cost you. */
tide.distressAt = null; quiet();
var wD = Combat.bountyTotal(G), stD = JSON.stringify(G.standing || {}), repD = G.crewRep, calledAt = null;
forget();
for (nd = 0; nd < 1200 && podOf(idD); nd++) { frames(1, 50, { hold: [tide, 6] }); if (calledAt === null && podD.called) calledAt = G.t - podD.t0; }
check('the last call comes as it is fired on', T.said(/Kestrel's pod: the Grey Tide is firing on us\. 2 souls aboard\./) && calledAt >= Pod.LINEUP_S,
      calledAt === null ? 'never' : calledAt.toFixed(1) + ' s after the loss');
check('everyone aboard is on the roll, by name', !podOf(idD) && G.lost.length === lostD0 + 2 && T.said(/Kestrel's pod is gone\. 2 lost\./) &&
      crewD.every(function (n) { return G.lost.slice(lostD0).some(function (e) { return e.name === n && e.ship === 'Kestrel' && e.by === 'Grey Tide'; }); }));
check('and you are charged with nothing', Combat.bountyTotal(G) === wD && JSON.stringify(G.standing || {}) === stD && G.crewRep === repD && !G.pendingReport);
var tabD = fleetWords();
check('the Fleet tab shows the roll', tabD.indexOf('THE LOST') >= 0 && crewD.every(function (n) { return tabD.some(function (x) { return x.indexOf(n) >= 0 && /Grey Tide/.test(x); }); }),
      tabD.filter(function (x) { return /Grey Tide/.test(x); }).join(' / '));
fresh(); quiet();

/* ---- E. she is lost to a pirate and you fly on -----------------------------------
 *
 * A pirate does not beat a whole Talon: she knocks out its drive first.
 * This Kestrel lifts as an earlier fight left her, 41 points of hull and
 * no shield generator, so the pirate's first hit puts her under the line
 * and she breaks off. The pirate is held 6 km from HER from the start:
 * a ship that runs her down, where one left behind would lose her at
 * the edge of its gun (wingfight.js, the break-off table).
 *
 * THE PLAN'S "A DAY ON" IS A FORTNIGHT. The tender's time is computed
 * (shippod.js tenderSeconds): the scramble and a Samaritan's crossing
 * out and back from the nearest port with a hiring hall. Five AU from
 * the star that is fourteen and a half days. They are landed at THAT
 * port, which is not the one you sailed from. */
console.log('\nE. she is lost to a pirate and you fly on');
B.dock();
var E = newKestrel('E', { hardpoint0: 'phpulse' }), idE = E.id;
E.hullHp = 41;
var fE = Wing.follow(G, E, G.sys, G.t);
forget(); B.launch(E);
var spE = Wing.specOf(G.sys, E), crewE = names(E), ashore0 = (G.ashore || []).length, podsE0 = (G.pods || []).length;
var rover = hostile('e-pir', 'pirate', 'outlaw', 'Rover', 6);
var hitE = hitsYou(rover, 6), tE = G.t;
for (var ne = 0; ne < 2400 && Fleet.byId(G, idE); ne++) { nearHer(rover, spE); frames(1, 50); }
check('(hurt already, she fights the pirate, breaks off under the line, is run down and lost)', fE.ok && hitE && !Fleet.byId(G, idE) &&
      T.said(/Kestrel: fighting the Rover/) && T.said(/Kestrel stands clear: hull at \d+ %/) && T.said(/Kestrel is lost, destroyed by the Rover/),
      (G.t - tE).toFixed(1) + ' s');
frames(1, 50);
var podE = podOf(idE);
seconds(30, { hold: [rover, 6] });
check('the pirate leaves the pod alone', !!podE && podOf(idE) === podE && podE.hunter === null && podE.fireAt === null &&
      podE.hullHp === Combat.NPC_HULL.escape_pod && !podE.called);
fresh();
var days = podE ? (podE.tenderAt - podE.t0) / 86400 : NaN;
var farStar = jump(null);
B.deepSpace();
G.warpIndex = 9;
for (var nw = 0; nw < 4000 && podE && G.t < podE.tenderAt + 3600; nw++) frames(1, 50);
G.warpIndex = 0; frames(3);
check('you jump away; a fortnight on, a tender has landed them', !!farStar && farStar.started && farStar.arrived && days > 1 && !podOf(idE) && G.pods.length === podsE0 &&
      G.ashore.length === ashore0 + 2 && G.ashore.slice(ashore0).every(function (a) { return a.port === podE.port && a.star === homeId && crewE.indexOf(a.person.name) >= 0; }),
      'at ' + (farStar && farStar.to.name) + ', ' + days.toFixed(1) + ' days after the loss; landed at ' + (podE && podE.portName));
/* A SECOND SHIP IS LEFT HERE FOR G: a Wren parked at this star's port and
 * told to follow. You undock and are gone before she lifts, so she waits
 * on her clamp for you to come back. */
var farPort = (G.sys.ports || []).filter(function (p) { return p && !p.dark && p.market; })[0];
Sim.dockShip(G.ship, farPort, G.sys, G.t); frames(3);
var wren = T.park('talon', 'Wren', [T.person('pilot', 3)], farPort.id), idW;
wren.id += '|Wren'; idW = wren.id; wren.fit = { hardpoint0: 'phpulse' };
var fW = Wing.follow(G, wren, G.sys, G.t);
Sim.undockShip(G.ship, G.sys, G.t, 0.003); B.flying(); B.deepSpace();
check('(a Wren is left at ' + farPort.name + ', told to follow, for G)', fW.ok === true && !!wren.follow && !wren.follow.live && wren.star === farStar.to.id, fW.why);
var home = jump(homeId);
var hallPort = G.sys.byId[podE.port];
Sim.dockShip(G.ship, hallPort, G.sys, G.t); frames(3);
var hall = Crew.forHire(hallPort, G.t);
check('back at that port they are on the hiring list', !!home && home.arrived && G.ship.docked === hallPort.id &&
      G.ashore.slice(ashore0).every(function (a) { return hall.some(function (p) { return p.id === a.person.id; }); }), hallPort.name + ': ' + hall.length + ' for hire');
Sim.undockShip(G.ship, G.sys, G.t, 0.003); B.flying(); frames(2);

/* ---- F. a save in the middle of each --------------------------------------------- */
console.log('\nF. a save in the middle of each');
B.dock();
var F1 = newKestrel('F'), idF = F1.id, fF = Wing.follow(G, F1, G.sys, G.t);
forget(); B.launch(F1);
var bold = hostile('f-pir', 'pirate', 'outlaw', 'Bold', 6);
var hitF = hitsYou(bold, 6);
frames(2, 50, { hold: [bold, 23] });
var fightF = F1.follow.fight && F1.follow.fight.state;
var wire = JSON.parse(JSON.stringify(Save.snapshot(G)));
var wrec = wire.fleet.filter(function (r) { return r.id === idF; })[0];
load(wire);
F1 = Fleet.byId(G, idF);
var spF = F1 && Wing.specOf(G.sys, F1);
var loadedF = fF.ok && hitF && fightF === 'fighting' && !!wrec && wrec.follow.live === true && !!spF && !!spF.live && stood(F1) < 0.1 &&
              !F1.follow.fight && !G.hitBy && !G.sys.patrols.some(function (o) { return o.id === 'f-pir'; });
seconds(5);
loadedF = loadedF && !F1.follow.fight && noFightOn(fleetWords());
var bold2 = hostile('f-pir2', 'pirate', 'outlaw', 'Bold', 6);
var hitF2 = hitsYou(bold2, 6);
frames(2, 50, { hold: [bold2, 23] });
var okF = loadedF && hitF2 && !!F1.follow.fight && F1.follow.fight.state === 'fighting' && F1.follow.fight.id === bold2.id;
check('saved while she fights and loaded: she is on your wing with no fight, and takes it up when you are hit again', okF,
      'loaded with no fight: ' + loadedF + '; then ' + JSON.stringify(F1.follow.fight));
fresh(); frames(3);
var gale = hunterFor('f-hun', F1, 'Gale'), galeId = gale.id;
var gotF = hitsYou(gale, 6) && youHit(gale, 6);
gale.distressAt = null; quiet();
var lostF = untilLost(F1, gale, 6, 120);
frames(1, 50, { hold: [gale, 6] });
var podF = podOf(idF);
var huntedF = !!podF && podF.hunter === galeId && G.t < podF.fireAt;
var wire2 = JSON.parse(JSON.stringify(Save.snapshot(G)));
/* Read before the load: restore takes the save's own objects into the
 * game, so what the save held is not there to read afterwards. */
var savedHunt = (wire2.pods || []).filter(function (q) { return q.id === 'pod|' + idF; }).map(function (q) { return q.hunter; });
load(wire2);
podF = podOf(idF);
var okG = gotF && lostF && huntedF && savedHunt.length === 1 && savedHunt[0] === galeId && !Fleet.byId(G, idF) &&
          !G.sys.patrols.some(function (o) { return o.id === galeId; }) &&
          !!podF && podF.hunter === null && podF.fireAt === null && T.said(/The Gale is gone: Kestrel's pod is left alone/);
seconds(30);
okG = okG && podOf(idF) === podF && podF.hullHp === Combat.NPC_HULL.escape_pod && !podF.called && !!Pod.specOf(G.sys, podF);
check('saved with a pod hunted and loaded: its hunter is not in the loaded sky, the hunt is dropped and said, and the pod is not fired on', okG,
      'hunted when saved: ' + huntedF + '; after the load: ' + (podF ? 'hunter ' + podF.hunter + ', hull ' + podF.hullHp : 'no pod'));
check('all of it on save version 6', wire.v === 6 && wire2.v === 6);
quiet();

/* ---- G. the fight ends without a shot --------------------------------------------
 *
 * The pirate in each has a hull that outlasts the section, so the fight
 * is still going when you leave it. For the dock you are brought to
 * 12 km off the port with her, further than she berths from (wing.js
 * BERTH_KM), so she has to fly in; the pirate is kept 6 km from her all
 * the way. For the jump the pirate is also locked and fired on, so both
 * marks a fight leaves (who hit you, whom you fired on) are set when
 * the drive is engaged; and at the far star a stranger is given the
 * pirate's id, which is how a mark carried across would find a ship to
 * name (ids are numbered afresh at every star). */
console.log('\nG. the fight ends without a shot');
B.dock();
var K = newKestrel('G'), idK = K.id, fK = Wing.follow(G, K, G.sys, G.t), nk;
forget(); B.launch(K);
var spK = Wing.specOf(G.sys, K);
var lash = hostile('g-pir', 'pirate', 'outlaw', 'Lash', 6); lash.hullMax = lash.hullHp = 1e9;
var hitK = hitsYou(lash, 6);
seconds(3, { hold: [lash, 6] });
var firingK = !!K.follow.fight && K.follow.fight.state === 'fighting' && (K.shots || 0) > 0;
B.offPort(12); nearHer(lash, spK); frames(1, 50);
Sim.dockShip(G.ship, B.thePort(), G.sys, G.t);
nearHer(lash, spK); frames(1, 50);
var shotsK = K.shots, flyingIn = !!Wing.specOf(G.sys, K), tabK = fleetWords();
for (nk = 0; nk < 100; nk++) { nearHer(lash, spK); frames(1, 50); }
var quietK = K.shots === shotsK && !K.follow.fight && noFightOn(tabK);
for (nk = 0; nk < 4000 && Wing.specOf(G.sys, K); nk++) { nearHer(lash, spK); frames(1, 50); }
var okDock = fK.ok && hitK && firingK && !!G.ship.docked && flyingIn && quietK && !Wing.specOf(G.sys, K) && K.port === portId && K.shots === shotsK && !K.follow.fight;
check('you dock mid-fight: she stops firing, the tab says nothing of a fight, and she flies in and berths', okDock,
      'firing before: ' + firingK + '; shots after you docked: ' + (K.shots - shotsK) + '; berthed ' + (nk / 20 + 5).toFixed(1) + ' s on');
fresh();
forget(); B.launch(K); spK = Wing.specOf(G.sys, K);
var lash2 = hostile('g-pir2', 'pirate', 'outlaw', 'Lash', 6); lash2.hullMax = lash2.hullHp = 1e9;
var hitK2 = hitsYou(lash2, 6);
seconds(2, { hold: [lash2, 6] });
var firingK2 = !!K.follow.fight && K.follow.fight.state === 'fighting';
H.key('z'); frames(2);
var inCruise = !!G.cruise, cruiseFight = false;
for (nk = 0; nk < 100; nk++) { frames(1, 50); if (K.follow.fight) cruiseFight = true; }
var okCruise = hitK2 && firingK2 && inCruise && !!G.cruise && !cruiseFight && noFightOn(fleetWords());
check('you go to cruise mid-fight: the tab says nothing of a fight for the crossing', okCruise, 'fighting before: ' + firingK2 + '; in cruise: ' + inCruise);
if (G.cruise) H.key('z');
frames(3); fresh(); B.flying(); B.slotIn(K); seconds(5);
var lash3 = hostile('g-pir3', 'pirate', 'outlaw', 'Lash', 6); lash3.hullMax = lash3.hullHp = 1e9;
var hitK3 = hitsYou(lash3, 6);
G.navTarget = { kind: 'ship', id: lash3.id };
var youK = youHit(lash3, 6);
var marks = !!G.hitBy && G.hitBy.id === lash3.id && !!G.lockFiredOn && G.lockFiredOn.id === lash3.id;
var firingK3 = !!K.follow.fight && K.follow.fight.state === 'fighting';
forget();
var gone = jump(farStar.to.id);
/* Read the instant the jump is over (2026-12-28: this was a regex over
 * main.js in wingfight.test.js; here both marks are really set, by a
 * real hit on you and a real shot of yours, and a real jump is made). */
var marksGone = G.hitBy === null && G.lockFiredOn === null;
K = Fleet.byId(G, idK);
var okJump = hitK3 && youK && marks && firingK3 && !!gone && gone.started && gone.arrived && !!K && !!K.follow && !K.follow.live && !K.follow.fight &&
             G.hitBy === null && G.lockFiredOn === null;
/* Off the port the Wren waits at, so she lifts; and the stranger. */
wren = Fleet.byId(G, idW);
(function () {
  var s = G.ship, fp = G.sys.byId[wren.port], ps = Sim.bodyState(fp, G.sys, G.t), hs = Sim.bodyState(fp.parentBody, G.sys, G.t);
  s.pos = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), fp.radius + 40); s.vel = V.clone(ps.vel); B.flying();
})();
/* Held 18 km off since 2026-12-28 (it was 30): outside a pirate's gun
 * (12 km) as before, and inside the reach a fight now has, so that
 * "named by hand it would be her fight" below is still true of it. The
 * reach is the longest gun's 20 km and not the 25 km of a ship that is
 * attacking, because you are 40 km off a port here and a pirate with a
 * patrol near breaks off (sim.js policeNearby). */
var twin = hostile('g-pir3', 'pirate', 'outlaw', 'Stranger', 18);
seconds(10, { hold: [twin, 18] });
var spW = Wing.specOf(G.sys, wren);
var noFight = !!spW && !!spW.live && wren.follow.live === true && !wren.follow.fight && noFightOn(fleetWords());
/* That the staging bites: named by hand as the ship that hit you HERE,
 * the stranger would be her fight. */
G.hitBy = { id: twin.id, star: G.here.id, t: G.t }; frames(2, 50, { hold: [twin, 18] });
var bites = !!wren.follow.fight && wren.follow.fight.id === twin.id;
/* The mark wiped is no longer what ends a fight (2026-12-28: a fight is
 * kept while its attacker is still at it), so the stranger stands down. */
G.hitBy = null; twin.hostileToPlayer = false; twin.mode = 'shadow'; frames(2, 50, { hold: [twin, 18] });
check('a jump forgets who hit you and whom you fired on', marks && marksGone, 'both set before: ' + marks + '; both gone after: ' + marksGone);
check('(a stranger at the far star has the id of the pirate that hit you, and named by hand would be her fight)', bites && !wren.follow.fight);
check('you jump mid-fight: a second ship waiting at the far star takes up no fight there', okJump && noFight && G.hitBy === null && G.lockFiredOn === null,
      'both marks set at the jump: ' + marks + '; Kestrel left ' + (K && K.follow ? JSON.stringify(K.follow.why) : '?') + '; Wren on your wing: ' + (!!spW && !!spW.live));
fresh(); frames(2);
tally();
check('through all of A to G your own ship was never destroyed by a fight a section left running', deaths === 0, deaths);

done();
