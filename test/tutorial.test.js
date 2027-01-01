/* tutorial.test.js — Captain Halloway's lessons (tutorial.js, 2026-11-02).
 *
 * Astra: "Write a tutorial which plays like a mission, but teaches the
 * player exactly how to maneuver their ship, how to make money ... when you
 * complete his tutorial, you get his old ship."
 *
 * What is pinned here: the run he picks is a real profit on a real market
 * in every sampled galaxy (doctrine 6 — measured, not assumed); each lesson
 * is passed by the ship's actual state and nothing else; running ahead
 * passes lessons early; a blown contract goes back to the board; and the
 * ship he hands over is an ordinary fleet record that the ordinary FLEET
 * row can take command of.
 *
 * Run: node test/tutorial.test.js
 */
'use strict';

var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
global.window = global;
var V = require(path.join(SRC, 'vec3.js'));
require(path.join(SRC, 'kepler.js'));
require(path.join(SRC, 'rng.js'));
var Eco = require(path.join(SRC, 'economy.js'));
var Gen = require(path.join(SRC, 'generate.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
var Sim = require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
require(path.join(SRC, 'crew.js'));
var Fleet = require(path.join(SRC, 'fleet.js'));
require(path.join(SRC, 'missions.js'));
/* For the cards after the handover (2026-12-28): Follow me and Hold are
 * wing.js's, and without it those cards stand aside. */
require(path.join(SRC, 'wing.js'));          // sets global.Wing; it exports nothing
var Wing = global.Wing;
var Crew = global.Crew;
var Journal = require(path.join(SRC, 'journal.js'));
var T = require(path.join(SRC, 'tutorial.js'));

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
function section(n) { console.log('\n' + n); }

/* Where a new career starts, by main.js's own rule: the world under the
 * first orbital station, its ground port if it has one, else the station. */
function opening(seed) {
  var galaxy = Galaxy.build(seed);
  var star = galaxy.home;
  var sys = Gen.generateSystem(star.seed, Galaxy.systemOpts(galaxy, star));
  sys.starId = star.id;
  var host = null;
  for (var i = 0; i < sys.bodies.length; i++) {
    var b = sys.bodies[i];
    if (b.kind === 'station' && !b.surface && !b.buoy && !host) host = b.parentBody;
  }
  if (!host) return null;
  var station = host.children.filter(function (c) { return c.kind === 'station' && !c.surface && c.orbit && !c.buoy; })[0];
  var port = (sys.ports || []).filter(function (p) { return p.surface && p.parentBody === host && p.market; })[0] || station;
  return { galaxy: galaxy, star: star, sys: sys, host: host, station: station, port: port };
}

function career(seed) {
  var o = opening(seed);
  if (!o || !o.port) return null;
  var ship = Sim.circularOrbit(o.host, o.sys, 0, o.host.radius * 2, 0, 0);
  ship.credits = Gen.SHIP_SPEC.credits;       // the hard purse, read from its one home
  ship.cargo = {};
  ship.cleared = {}; ship.cleared[o.port.id] = true;
  Sim.dockShip(ship, o.port, o.sys, 0);
  var G = { seed: seed, t: 0, galaxy: o.galaxy, here: o.star, sys: o.sys, ship: ship,
            missions: [], fleet: [], journal: [], doneMissions: {} };
  G.tutorial = T.begin(G, o.sys, 0);
  return { G: G, o: o };
}
function env(G, extra) {
  var e = { sys: G.sys, t: G.t, hooks: null, marketOpen: false, autodock: false, now: 100 };
  for (var k in (extra || {})) e[k] = extra[k];
  return e;
}

/* ---------------------------------------------------------------------- */
section('the run he picks, measured across 40 galaxies');
var seeds = ['kawartha'];
for (var s = 0; s < 39; s++) seeds.push('tut-' + s);
var picked = 0, withGood = 0, nearHome = 0, margins = [], profits = [], noStart = 0;
/* 2026-12-31: every claimed system has an FTL link buoy, a station-kind body that is not a
 * port. The seeds whose home system lacks one, or whose opening is at it, are kept here. */
var atBuoy = [];
seeds.forEach(function (sd) {
  var c = career(sd);
  if (!c) { noStart++; return; }
  if (!c.o.sys.buoy || (c.o.station && c.o.station.buoy) || c.o.port === c.o.sys.buoy) atBuoy.push(sd);
  var tut = c.G.tutorial;
  if (!tut) return;
  picked++;
  if (tut.cid) {
    withGood++;
    margins.push(tut.sellAt - tut.buyAt);
    profits.push((tut.sellAt - tut.buyAt) * Math.min(64, Math.floor(Gen.SHIP_SPEC.credits / tut.buyAt)));
  }
  var dest = c.o.sys.byId[tut.dest];
  if (dest && dest.parentBody === c.o.host) nearHome++;
  check(sd + ': destination is an orbital port with a market, not the home port',
        dest && !dest.surface && dest.market && dest.id !== tut.home);
});
margins.sort(function (a, b) { return a - b; });
profits.sort(function (a, b) { return a - b; });
console.log('    careers with a start: ' + (seeds.length - noStart) + '/' + seeds.length +
            ', tutorial picked: ' + picked + ', with a good to carry: ' + withGood +
            ', destination over the home world: ' + nearHome);
if (margins.length) {
  console.log('    margin cr/t  min ' + margins[0] + '  median ' + margins[margins.length >> 1] +
              '  max ' + margins[margins.length - 1]);
  console.log('    first-hold profit  min ' + profits[0] + '  median ' + profits[profits.length >> 1] +
              '  max ' + profits[profits.length - 1]);
}
check('every home system has its link buoy, and no opening is at it', atBuoy.length === 0, atBuoy.join(', '));
check('every opening gets a tutorial', picked === seeds.length - noStart, picked + ' of ' + (seeds.length - noStart));
check('nearly every opening has something worth carrying (>= 90%)', withGood >= 0.9 * picked, withGood + ' of ' + picked);
check('no good he names is contraband, waste, milfuel or fuel', seeds.every(function (sd) {
  var c = career(sd); var cid = c && c.G.tutorial && c.G.tutorial.cid;
  return !cid || (!Eco.BY_ID[cid].contraband && ['waste', 'milfuel', 'hydrogen', 'parcel'].indexOf(cid) < 0);
}));

/* ---------------------------------------------------------------------- */
section('the lessons, walked on kawartha');
var c = career('kawartha');
var G = c.G, tut = G.tutorial;
check('a fresh career begins on HELLO', tut && tut.step === 'hello');
T.update(G, env(G));
check('HELLO waits for NEXT — talking is not passed by time', tut.step === 'hello');
var card = T.card(G, env(G));
check('the card names him and carries NEXT', card && /HALLOWAY/.test(card.name) &&
      card.buttons.some(function (b) { return b.id === 'next'; }));
T.press(G, 'next', env(G));
T.update(G, env(G));
check('NEXT moves to BUY (kawartha has a good to carry)', tut.step === 'buy', tut.step);

/* Buy, through the note the market sends. */
T.note(G, 'buy', { cid: tut.cid, tonnes: 10, cr: 10 * tut.buyAt });
G.ship.cargo[tut.cid] = 10;
T.update(G, env(G, { marketOpen: true }));
check('a buy with the console still open does not move the lesson on', tut.step === 'buy');
T.update(G, env(G));
check('closing the console after buying passes BUY', tut.step === 'launch', tut.step);

/* Launch: a docked ship has not launched; a free one has. */
T.update(G, env(G));
check('still on the pad: LAUNCH waits', tut.step === 'launch');
var port = G.sys.byId[G.ship.docked];
G.ship.cleared = {}; Combat.requestLaunch && Combat.requestLaunch(G, port, null);
Sim.undockShip(G.ship, G.sys, G.t, 0.003);
G.ship.arrival = null;
T.update(G, env(G));
var expectClimb = !!tut.surfaceStart;
check('off the pad: LAUNCH passes' + (expectClimb ? ' to CLIMB' : ' and CLIMB is skipped for an orbital start'),
      tut.step === (expectClimb ? 'climb' : 'lock'), tut.step);
if (expectClimb) {
  /* Lift the ship straight up above the port. */
  var hp = Sim.bodyPosition(c.o.host, G.sys, G.t);
  var up = V.norm(V.sub(G.ship.pos, hp));
  G.ship.pos = V.add(hp, V.scale(up, c.o.host.radius + 5));
  T.update(G, env(G));
  check('5 km up: CLIMB waits', tut.step === 'climb', tut.step);
  var pr = T.card(G, env(G)).progress;
  check('CLIMB says how high', /altitude/.test(pr || ''), pr);
  G.ship.pos = V.add(hp, V.scale(up, c.o.host.radius + T.CLIMB_KM + 1));
  T.update(G, env(G));
  check('past ' + T.CLIMB_KM + ' km: CLIMB passes to LOCK', tut.step === 'lock', tut.step);
}
G.navTarget = { kind: 'body', id: tut.home };
T.update(G, env(G));
check('locking the wrong thing does not pass LOCK', tut.step === 'lock');
/* He no longer grants clearance himself: the autopilot asks for it
 * (main.js autodockClearance, pinned in render.test.js). Nothing here may
 * quietly clear the ship. */
check('the lessons never grant clearance themselves',
      !(G.ship.cleared && G.ship.cleared[tut.dest]));
G.navTarget = { kind: 'body', id: tut.dest };
T.update(G, env(G));
check('locking the station passes LOCK', tut.step === 'autodock', tut.step);

/* Dock at the station the way a finished autopilot leaves it. */
var dest = G.sys.byId[tut.dest];
var ds = Sim.bodyState(dest, G.sys, G.t);
G.ship.pos = V.clone(ds.pos); G.ship.vel = V.clone(ds.vel);
G.ship.cleared = {}; G.ship.cleared[dest.id] = true;
Sim.dockShip(G.ship, dest, G.sys, G.t);
T.update(G, env(G));
check('docked at ' + tut.destName + ': AUTODOCK passes to SELL', tut.step === 'sell', tut.step);
T.note(G, 'sell', { cid: tut.cid, tonnes: 10, cr: 10 * tut.sellAt });
delete G.ship.cargo[tut.cid];
T.update(G, env(G));
check('selling the hold passes SELL to CONTRACT', tut.step === 'contract', tut.step);
check('CONTRACT tells you what the run cleared', /clear on one hold/.test(T.card(G, env(G)).words));

/* A contract appears in G.missions the way Missions.accept puts it there. */
G.missions.push({ id: 'old-one', type: 'haul', cid: 'grain', tonnes: 5, toName: 'X', deadline: 1e9, campaign: true });
T.update(G, env(G));
check('a campaign chapter does not count as signing the lesson\'s contract', tut.step === 'contract');
G.missions.push({ id: 'm1', type: 'haul', cid: 'grain', tonnes: 5, toName: 'Somewhere', toPortId: tut.home, deadline: 3 * 86400 });
T.update(G, env(G));
check('signing a contract passes CONTRACT to UNDOCK', tut.step === 'undock', tut.step);
check('the contract is remembered', tut.contract && tut.contract.id === 'm1');

Sim.undockShip(G.ship, G.sys, G.t, 0.003);
T.update(G, env(G));
check('off the clamp: UNDOCK passes to ATTITUDE', tut.step === 'attitude', tut.step);
check('ATTITUDE noted where the nose was', !!tut.fwd0);
G.ship.fwd = V.norm(V.add(G.ship.fwd, V.scale(G.ship.right, 0.3)));
T.update(G, env(G));
check('a small turn is not enough', tut.step === 'attitude');
G.ship.fwd = V.clone(G.ship.right);
T.update(G, env(G));
check('a 90 degree turn passes ATTITUDE to BURN', tut.step === 'burn', tut.step);
check('BURN noted the orbit it started from', !!tut.orbit0, JSON.stringify(tut.orbit0));
var target = T.burnTarget(tut);
check('the target is half as high again, and at least ' + T.APO_MIN_KM + ' km more',
      tut.orbit0 && target >= tut.orbit0.apo * 1.5 - 1e-6 && target >= tut.orbit0.apo + T.APO_MIN_KM - 1e-6);
/* Burn prograde, impulsively, until the far side clears the mark. */
var dom = Sim.oscElements(G.ship, G.sys, G.t).body;
var vb = Sim.bodyVelocity(dom, G.sys, G.t);
var pro = V.norm(V.sub(G.ship.vel, vb));
for (var k = 0; k < 200 && tut.step === 'burn'; k++) {
  G.ship.vel = V.add(G.ship.vel, V.scale(pro, 0.02));
  T.update(G, env(G));
}
check('burning prograde lifts the far side and passes BURN to LANDING', tut.step === 'landing', tut.step);
/* The landing itself is flown in landlesson.test.js. Here: what tells a
 * landing by hand from the autopilot's, which is the guide being up. */
check('the guide up off a station he has not sent her into yet: he says how to begin, not what it means',
      /T, T/.test(T.card(G, env(G, { guide: { port: tut.dest, says: 'GO DOWN TO LAND' } })).words));
G.ship.arrival = { port: tut.dest, at: G.t }; T.update(G, env(G, { ride: 'open' }));
G.ship.arrival = null; T.update(G, env(G, { guide: { port: tut.dest, says: 'GO DOWN TO LAND' } }));
check('taken over from the ride, with the guide up he explains it, and the card carries its line', /landing guide/.test(T.card(G, env(G, { guide: { port: tut.dest, says: 'GO DOWN TO LAND' } })).words) &&
      T.card(G, env(G, { guide: { port: tut.dest, says: 'GO DOWN TO LAND' } })).progress === 'go down to land');
var flying = G.ship.docked;
G.ship.docked = tut.home; T.update(G, env(G));
check('docked at some other port than the guide was up for is not landed by hand', tut.step === 'landing' && !tut.handLanded);
G.ship.docked = flying; T.update(G, env(G)); T.update(G, env(G, { guide: { port: tut.dest, says: 'GOOD: KEEP COMING DOWN' } }));
G.ship.docked = tut.dest; T.update(G, env(G));
check('docked where it was, he has seen it done: LANDING passes to DELIVER', tut.step === 'deliver' && tut.handLanded, tut.step);
G.ship.docked = flying;
T.update(G, env(G));
check('DELIVER says the autopilot may hold for a berth', /HOLD/.test(T.card(G, env(G)).words));
check('AUTODOCK\'s words say the autopilot asks for clearance itself',
      /clearance herself/.test(T.LESSONS.autodock.words(G, tut)));
check('AUTODOCK shows when the autopilot is holding',
      /holding for a berth/.test(T.LESSONS.autodock.progress(G, tut, env(G, { autodock: true, autodockPhase: 'hold' }))));
/* CLIMB names the key it teaches when it sends her out of the ORBITAL
 * frame (2026-12-21). The lesson has been on R since the car set her down
 * on the pad (2026-12-18), and these words still gave W as the reason. R
 * is the one that costs a hull there: it lifts her and is then across her
 * orbit (36 m up, 90 m sideways, lost at 67 m/s off Groundside Bunker). */
(function () {
  var was = G.flightMode;
  G.flightMode = 'orbital';
  var cw = T.LESSONS.climb.words(G, tut), cg = T.LESSONS.climb.goal(G, tut);
  /* 2026-12-23: lift-off switches to the SHIP frame itself, so the words
   * say it will and the goal asks for no key first. */
  check('CLIMB in the ORBITAL frame says R is not up there, and that lift-off switches her to the SHIP frame',
        /ORBITAL frame, where R /.test(cw) && /Lift-off switches you to the SHIP frame/.test(cw) && !/where W /.test(cw) && !/first/.test(cw.slice(0, 200)) && /^hold R/.test(cg), cw.slice(0, 170));
  G.flightMode = 'ship';
  check('and in the SHIP frame it says nothing about frames', !/ORBITAL/.test(T.LESSONS.climb.words(G, tut)));
  G.flightMode = was;
})();

/* A blown contract goes back to the board. */
G.missions = G.missions.filter(function (m) { return m.id !== 'm1'; });
T.update(G, env(G));
check('a contract that vanished undelivered sends the lesson back to CONTRACT', tut.step === 'contract', tut.step);
check('...and he says so', /got away from you/.test(T.card(G, env(G)).words));
G.missions.push({ id: 'm2', type: 'haul', cid: 'grain', tonnes: 5, toName: 'Elsewhere', toPortId: tut.dest, deadline: 3 * 86400 });
T.update(G, env(G));
T.update(G, env(G));
check('a second contract skips back over flying already done: UNDOCK, ATTITUDE, BURN, LANDING pass at once',
      tut.step === 'deliver' || tut.step === 'attitude' || tut.step === 'burn', tut.step);
/* The flying lessons each read the ship afresh; walk them forward if the
 * ship has not been turned since. */
for (var w = 0; w < 4 && tut.step !== 'deliver'; w++) T.press(G, 'skip', env(G));
T.update(G, env(G));
check('on DELIVER with the new contract', tut.step === 'deliver' && tut.contract.id === 'm2', tut.step);
T.note(G, 'contract', { id: 'someone-else', pay: 100 });
T.update(G, env(G));
check('another contract settling is not this one', tut.step === 'deliver');
var ds2 = Sim.bodyState(dest, G.sys, G.t);
G.ship.pos = V.clone(ds2.pos); G.ship.vel = V.clone(ds2.vel);
G.ship.cleared = {}; G.ship.cleared[dest.id] = true;
Sim.dockShip(G.ship, dest, G.sys, G.t);
T.note(G, 'contract', { id: 'm2', pay: 900 });
G.missions = [];
T.update(G, env(G));
check('delivering it passes DELIVER to FAREWELL — his goodbye now comes before the ship',
      tut.step === 'farewell' && !tut.given, tut.step + ' given=' + tut.given);
check('FAREWELL offers CLOSE and no END LESSONS', T.card(G, env(G)).buttons.some(function (b) { return b.id === 'close'; }) &&
      !T.card(G, env(G)).buttons.some(function (b) { return b.id === 'end'; }));
check('FAREWELL no longer promises the Talon stays', !/Keep the Talon if you like/.test(T.card(G, env(G)).words));
T.press(G, 'close', env(G));
check('CLOSE ends the lessons and goes to HANDOVER', tut.ended && tut.step === 'handover' && !tut.done, tut.step);
check('a career that chose its start is not asked again', !G.startPending);
T.update(G, env(G));
check('...and the Patience is handed over at this dock in the next frame', tut.step === 'handover' && tut.given);

/* ---------------------------------------------------------------------- */
section('the Patience');
var rec = Fleet.byId(G, tut.recId);
check('she is a fleet record on the clamp you are standing at', rec && rec.port === G.ship.docked);
check('she is a Tallyman Trader called the Patience', rec && rec.hullId === 'trader' && rec.name === 'Patience');
check('her berth is paid for a month', rec && rec.berthTo >= G.t + 29 * 86400);
check('she carries the yard outfit (a gun on a hardpoint)', rec && Object.keys(rec.fit).some(function (k) {
  var it = Combat.EQUIPMENT && Combat.EQUIPMENT[rec.fit[k]];
  return /^hardpoint/.test(k) || (it && it.slot === 'hardpoint');
}), rec && JSON.stringify(rec.fit));
check('she is written in the captain\'s log', (G.journal || []).some(function (e) { return /Patience/.test(e.text); }));
check('the FLEET row will let you take command of her', !Combat.commandRefusal(G, rec, 'keep'),
      Combat.commandRefusal(G, rec, 'keep'));
T.update(G, env(G));
check('HANDOVER waits until you take her', tut.step === 'handover');
var took = Combat.takeCommand(G, rec.id, 'keep');
check('taking command works', took && took.ok, took && took.why);
check('...and you are flying a Tallyman', G.ship.hullId === 'trader');
T.update(G, env(G));
/* It was the last card until 2026-12-28. Now he goes on: hands, and a
 * second hull. */
check('taking command passes HANDOVER, and he goes on to HANDS', tut.step === 'hands' && !tut.done, tut.step);
check('the second gift is not given twice', G.fleet.filter(function (r) { return r.id === 'fs-halloway'; }).length <= 1);

/* ---------------------------------------------------------------------- */
section('hands, and a second hull');
function buttons(Gx) { return T.card(Gx, env(Gx)).buttons.map(function (b) { return b.id; }).join(','); }
var herPort = G.sys.byId[G.ship.docked];
check('HANDS has SKIP STEP and LATER, and no END LESSONS', buttons(G) === 'skip,later,hide', buttons(G));
check('the Patience came with her last two hands, a pilot among them',
      G.crewOffer && G.crewOffer.hullId === 'trader' && G.crewOffer.people.length === 2 &&
      G.crewOffer.people.some(function (p) { return p.role === 'pilot'; }),
      G.crewOffer && G.crewOffer.people.map(function (p) { return p.role; }).join(','));
check('for the month he paid on her clamp, not two days', G.crewOffer && G.crewOffer.until >= G.t + 29 * 86400);
var again = Crew.offerWith('trader', herPort, G.seed + '|halloway', G.t);
check('the same two in the same galaxy', again && again.people.map(function (p) { return p.id + p.name; }).join() ===
      G.crewOffer.people.map(function (p) { return p.id + p.name; }).join());
var herPilot = Crew.offerAt(G, herPort, G.t).filter(function (p) { return p.role === 'pilot'; })[0];
check('from her deck, at that port, they can be signed', !!herPilot);
check('he names her pilot', herPilot && T.card(G, env(G)).words.indexOf(herPilot.name) >= 0, T.card(G, env(G)).words);
check('and the card says what they want', herPilot && T.card(G, env(G)).progress.indexOf(herPilot.name + ', pilot: ') === 0 &&
      T.card(G, env(G)).progress.indexOf(Crew.signingFee(herPilot).toLocaleString('en-US') + ' cr to sign') > 0, T.card(G, env(G)).progress);
for (var hi = 0; hi < 60; hi++) T.update(G, env(G));
check('HANDS holds until somebody who can helm her is aboard', tut.step === 'hands');
var purse = G.ship.credits;
G.ship.credits = 10;
check('a purse that will not cover the fee is said on the card', /you have 10 cr/.test(T.card(G, env(G)).progress), T.card(G, env(G)).progress);
G.ship.credits = purse;
var signed = Crew.signOffer(G, herPilot.id, G.t);
check('signing her pilot is the hall\'s own signing, fee and all', signed.ok && G.ship.credits === purse - signed.fee, signed.why);
T.update(G, env(G));
check('a pilot aboard passes HANDS to SECOND', tut.step === 'second', tut.step);
var talon = G.fleet.filter(function (r) { return r.id !== 'fs-halloway' && !r.partner; })[0];
check('SECOND names the ship to step back to', talon && T.card(G, env(G)).words.indexOf('to the ' + talon.name) > 0 &&
      T.card(G, env(G)).goal.indexOf(talon.name) > 0, T.card(G, env(G)).goal);
for (hi = 0; hi < 60; hi++) T.update(G, env(G));
check('SECOND holds while you are still aboard her', tut.step === 'second');
var back = Combat.takeCommand(G, talon.id, 'keep');
check('stepping back across works', back && back.ok, back && back.why);
var hers = Fleet.byId(G, back.parked.id);
check('and her pilot stayed with her', hers && hers.hullId === 'trader' && Fleet.pilotOf(hers) && Fleet.pilotOf(hers).id === herPilot.id &&
      !(G.ship.crew || []).length);
T.update(G, env(G));
check('a crewed ship left on the clamp passes SECOND to FOLLOW', tut.step === 'follow', tut.step);
check('FOLLOW says she can', /^the Patience can follow you$/.test(T.card(G, env(G)).progress), T.card(G, env(G)).progress);
check('in a small ship the order is Enter twice', /Enter again on FOLLOW ME/.test(T.card(G, env(G)).goal));
check('from a seat with a fleet room it is Enter once',
      /Enter: Follow me$/.test(T.card(G, env(G, { deskAtHand: function () { return false; } })).goal));
hers.arrears = 300;
check('and when she cannot, the card says why, in the tab\'s own words',
      T.card(G, env(G)).progress === 'the Patience cannot follow: ' + Wing.canFollow(G, hers, G.sys, G.t).why && /owed/.test(T.card(G, env(G)).progress),
      T.card(G, env(G)).progress);
hers.arrears = 0;
for (hi = 0; hi < 60; hi++) T.update(G, env(G));
check('FOLLOW holds until she is told', tut.step === 'follow');
var fo = Wing.follow(G, hers, G.sys, G.t);
check('Follow me is the tab\'s own order', fo.ok && !!hers.follow, fo.why);
T.update(G, env(G));
check('told to follow passes FOLLOW to WING', tut.step === 'wing', tut.step);
check('on the clamp she is ready to lift', /ready to lift with you/.test(T.card(G, env(G)).progress), T.card(G, env(G)).progress);
for (hi = 0; hi < 60; hi++) T.update(G, env(G));
check('WING holds while you are both on the clamp', tut.step === 'wing');
/* The sky is the game's (wing.js sync, played in tutorialfleet.test.js):
 * here she is marked as lifted, which is what the card reads. */
Sim.undockShip(G.ship, G.sys, G.t);
G.ship.arrival = null;
hers.follow.live = true;
T.update(G, env(G));
check('she on your wing and you clear of the port passes WING to FORMATION', tut.step === 'formation', tut.step);
check('FORMATION reads the formation she keeps', T.card(G, env(G)).progress === 'Astern, 2.0 km off', T.card(G, env(G)).progress);
for (hi = 0; hi < 60; hi++) T.update(G, env(G));
check('FORMATION holds until it is changed', tut.step === 'formation');
Wing.setFormation(G, 'echelon');
T.update(G, env(G));
check('a new formation passes it to HOLD', tut.step === 'hold', tut.step);
for (hi = 0; hi < 60; hi++) T.update(G, env(G));
check('HOLD holds while she follows', tut.step === 'hold');
hers.follow.live = false;
var ho = Wing.hold(G, hers, G.sys, G.t);
check('Hold is the tab\'s own order', ho.ok && !hers.follow, ho.why);
T.update(G, env(G));
check('she holds, and that passes HOLD to his last card', tut.step === 'muster' && !tut.done, tut.step);
check('which has CLOSE, and no way on but that', buttons(G) === 'close,hide', buttons(G));
check('and is about what she costs', /berth by the week/.test(T.card(G, env(G)).words) && /wages every day/.test(T.card(G, env(G)).words));
T.press(G, 'next', env(G));
check('NEXT is not a way past it', tut.step === 'muster');
T.press(G, 'close', env(G));
check('CLOSE, and the card goes', tut.done && T.card(G, env(G)) === null, tut.step);

/* One ship is not a fleet: traded in for her, there is nothing to step
 * back to, and the second-hull cards stand aside. */
var c9 = career('kawartha'), G9 = c9.G, t9 = G9.tutorial;
t9.pickAtEnd = false;
T.press(G9, 'end', env(G9, { now: 1 })); T.press(G9, 'end', env(G9, { now: 2 }));
T.update(G9, env(G9));
var took9 = Combat.takeCommand(G9, t9.recId, 'tradein');
T.update(G9, env(G9));
check('traded in for her: HANDS still comes', took9 && took9.ok && t9.step === 'hands', t9.step + ' ' + (took9 && took9.why));
var pil9 = Crew.offerAt(G9, G9.sys.byId[G9.ship.docked], G9.t).filter(function (p) { return p.role === 'pilot'; })[0];
G9.ship.credits = Math.max(G9.ship.credits, 5000);
Crew.signOffer(G9, pil9.id, G9.t);
T.update(G9, env(G9));
check('and with one ship the rest stand aside for his last card', t9.step === 'muster' && t9.oneShip === true, t9.step);
check('which says so', /^One ship, so there's no fleet/.test(T.card(G9, env(G9)).words), T.card(G9, env(G9)).words);

/* LATER on any of them puts the card away, as it did on HANDOVER. */
var c10 = career('kawartha'), G10 = c10.G, t10 = G10.tutorial;
t10.pickAtEnd = false;
T.press(G10, 'end', env(G10, { now: 1 })); T.press(G10, 'end', env(G10, { now: 2 }));
T.update(G10, env(G10));
Combat.takeCommand(G10, t10.recId, 'keep');
T.update(G10, env(G10));
T.press(G10, 'skip', env(G10));
check('SKIP STEP on HANDS moves on and is said', t10.step === 'second' && /^Skipped the hiring, then/.test(T.card(G10, env(G10)).words),
      t10.step);
T.press(G10, 'later', env(G10));
check('LATER puts the card away for good', t10.done && T.card(G10, env(G10)) === null);
/* ...and before the lessons have ended it is not a way out of them. */
var c11 = career('kawartha'), G11 = c11.G, t11 = G11.tutorial;
T.press(G11, 'later', env(G11));
check('LATER means nothing before the lessons have ended', !t11.done && t11.step === 'hello', t11.step);

/* ---------------------------------------------------------------------- */
section('skipping, ending, hiding');
var c2 = career('kawartha'), G2 = c2.G, t2 = G2.tutorial;
T.press(G2, 'hide', env(G2));
check('HIDE folds the card to a line', T.card(G2, env(G2)).collapsed === true);
T.press(G2, 'show', env(G2));
check('...and clicking it opens it again', T.card(G2, env(G2)).collapsed === false);
T.press(G2, 'end', env(G2, { now: 10 }));
check('one click on END LESSONS only arms it', !t2.done && /SURE/.test(T.card(G2, env(G2, { now: 11 })).buttons.slice(-1)[0].label));
T.press(G2, 'end', env(G2, { now: 30 }));
check('a second click long after does not end it — it re-arms', !t2.done);
T.press(G2, 'end', env(G2, { now: 31 }));
check('two clicks inside the window end the lessons', t2.ended && t2.step === 'handover');
T.update(G2, env(G2));
/* Astra, 2026-11-03: the Patience is always given. */
check('ending early still hands over the Patience', t2.given && Fleet.byId(G2, t2.recId) &&
      Fleet.byId(G2, t2.recId).hullId === 'trader', JSON.stringify(G2.fleet.map(function (r) { return r.id; })));
check('...and the journal says you knew the trade', (G2.journal || []).some(function (e) { return /knew the trade/.test(e.text); }));
check('no END LESSONS on the handover card once they have ended',
      !T.card(G2, env(G2)).buttons.some(function (b) { return b.id === 'end'; }));
T.press(G2, 'later', env(G2));
check('LATER closes the card and leaves her on the clamp', t2.done && !!Fleet.byId(G2, t2.recId));

/* ---------------------------------------------------------------------- */
section('a career still to choose its ship (pickAtEnd)');
function endNow(Gx) {
  T.press(Gx, 'end', env(Gx, { now: 1 }));
  T.press(Gx, 'end', env(Gx, { now: 2 }));
}
var c5 = career('kawartha'), G5 = c5.G, t5 = G5.tutorial;
t5.pickAtEnd = true;
endNow(G5);
check('END LESSONS raises G.startPending', G5.startPending === true);
T.update(G5, env(G5));
check('the Patience waits for the choice, even docked', !t5.given && t5.step === 'handover');
check('the card says what is waiting', /choose your ship/i.test(T.card(G5, env(G5)).goal), T.card(G5, env(G5)).goal);
G5.startPending = false; t5.picked = true;          // what main.js takeStart does
T.update(G5, env(G5));
check('chosen: she comes round at the same dock', t5.given && !!Fleet.byId(G5, t5.recId));
var j5 = JSON.parse(JSON.stringify(t5));
check('the end of the lessons round-trips', j5.ended === true && j5.picked === true && j5.pickAtEnd === true);

/* Undocked when they end: it waits, and says so plainly. */
var c6 = career('kawartha'), G6 = c6.G, t6 = G6.tutorial;
t6.pickAtEnd = true;
Sim.undockShip(G6.ship, G6.sys, 0, 0.003); G6.ship.arrival = null;
endNow(G6);
T.update(G6, env(G6));
var card6 = T.card(G6, env(G6));
check('undocked: the choice is pending', G6.startPending === true && !t6.given);
check('...and the card reads "Dock anywhere to choose your ship"',
      card6.goal === 'Dock anywhere to choose your ship' && /Dock anywhere and choose your ship/.test(card6.words), card6.goal);

/* By his CLOSE, the same. */
var c7 = career('kawartha'), G7 = c7.G, t7 = G7.tutorial;
t7.pickAtEnd = true;
t7.step = 'farewell'; t7.entered = false;
T.update(G7, env(G7));
check('FAREWELL to a career still to choose says so', /choose your ship/.test(T.card(G7, env(G7)).goal) &&
      /trade the Talon in|take the Talon in/.test(T.card(G7, env(G7)).words));
T.press(G7, 'close', env(G7));
check('CLOSE raises the same flag END LESSONS does', G7.startPending === true && t7.step === 'handover');

/* Saved under the old order: sitting on HANDOVER, lessons never ended. */
var c8 = career('kawartha'), G8 = c8.G, t8 = G8.tutorial;
t8.pickAtEnd = true; t8.step = 'handover'; t8.entered = false;
T.update(G8, env(G8));
check('an old-order save on HANDOVER is asked its ship before the Patience', t8.ended && G8.startPending && !t8.given);

var c3 = career('kawartha'), G3 = c3.G, t3 = G3.tutorial;
T.press(G3, 'next', env(G3));
T.update(G3, env(G3));
T.press(G3, 'skip', env(G3));
T.update(G3, env(G3));
check('SKIP STEP passes a lesson without doing it', t3.step === 'launch', t3.step);
check('a skipped BUY means SELL is passed over later (nothing to sell)',
      T.LESSONS.sell.skipIf(G3, t3, env(G3)) === true);

/* Running ahead: dock at the destination straight from the pad's lesson. */
var c4 = career('kawartha'), G4 = c4.G, t4 = G4.tutorial;
T.press(G4, 'next', env(G4));
T.press(G4, 'skip', env(G4));        // buy
var d4 = G4.sys.byId[t4.dest], s4 = Sim.bodyState(d4, G4.sys, 0);
Sim.undockShip(G4.ship, G4.sys, 0, 0.003); G4.ship.arrival = null;
G4.ship.pos = V.clone(s4.pos); G4.ship.vel = V.clone(s4.vel);
G4.ship.cleared = {}; G4.ship.cleared[d4.id] = true;
Sim.dockShip(G4.ship, d4, G4.sys, 0);
T.update(G4, env(G4));
check('a pilot already docked at the station passes LAUNCH, CLIMB, LOCK and AUTODOCK at once',
      t4.step === 'contract', t4.step);

/* ---------------------------------------------------------------------- */
section('it survives a save');
var j = JSON.parse(JSON.stringify(G.tutorial));
check('the state is plain data', j.done === true && j.recId === 'fs-halloway');
var j3 = JSON.parse(JSON.stringify(t3));
check('a mid-lesson state round-trips', j3.step === t3.step && j3.home === t3.home && j3.cid === t3.cid);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
