/* landlesson.test.js - Halloway's landing lesson, in the whole game.
 *
 *     node test/landlesson.test.js [which]
 *
 * He has a new pilot take the ship from the autopilot at the station and put
 * her down by hand, on what the landing guide says (tutorial.js, `landing`).
 * What is flown here is flown with the game's own keys: T, T, T again, and
 * then whatever keys the guide shows (guide-pilot.js).
 */
'use strict';
global.window = global;
require('../src/ports.js');
const H = (function () {
  Object.keys(global.PortLib).forEach(function (id) { if (/^(spine|cradle|cylinder)-[ms]$/.test(id)) global.PortGeo.load(id); });
  return require('./headless-boot.js');
})();
const G = H.G, V = global.V, Sim = global.Sim, R = global.Render, T = global.Tutorial;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
const P = require('./guide-pilot.js')(H);
const env = function () { return { sys: G.sys, t: G.t, now: H.clock / 1000, hooks: null }; };
const words = function () { frames(1); return (H.card || {}).words || ''; };
const card0 = T.card;
T.card = function () { return (H.card = card0.apply(T, arguments)); };       // what he is really saying, off the glass
function frames(n, ms) { for (let i = 0; i < n; i++) H.frame(ms || 33); }

/* A career sat on one of his lessons, clear of the clamp, with a contract. */
function career(step, to) {
  H.start('kawartha');
  global.PortGeo.unload = function () { return false; };
  const s = G.ship, tut = G.tutorial;
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.arrival = null; s.landed = false; s.padHold = null; s.departed = null; s.cleared = {}; s.gear = true;
  s.thrusterFuel = s.thrusterCap || s.thrusterFuel;
  G.viewMode = 'cockpit'; G.panel = 0; G.walk = null; G.flightMode = 'ship'; G.assist = true;
  if (to) {
    G.missions.push({ id: 'm1', type: 'haul', cid: 'grain', tonnes: 0, toName: to.name, toPortId: to.id, toStarId: to.star, pay: 500, deadline: G.t + 9 * 86400 });
    tut.contract = { id: 'm1', toName: to.name, toPortId: to.id, toStarId: to.star };
  }
  tut.step = step; tut.entered = false; tut.bought = tut.sold = 1;
  return tut;
}
const model = function (p) { return !p.surface && !p.seaPlatform && p.docking && R.portModelFor(p); };
H.start('kawartha');
const stationId = G.sys.ports.filter(function (p) { return /^(spine|cradle|cylinder)-[ms]$/.test(model(p) || ''); })[0].id;
const groundId = G.sys.ports.filter(function (p) { return p.surface; })[0].id;
const station = function () { return G.sys.byId[stationId]; };
/* Off the station's hold, on its lock, the autopilot called with T, T. */
function approach(p) {
  const s = G.ship;
  s.cleared[p.id] = true;
  const h = Sim.shipArrivalPose(s, p, G.sys, G.t, Sim.assignBerth(s, p), 0, false), b = Sim.portBasis(p, G.sys, G.t);
  const away = V.norm(V.sub(h.pos, b.entrance.pos));
  s.pos = V.addScaled(h.pos, away, 0.5); s.vel = h.vel; s.fwd = V.scale(away, -1); s.docked = null; s.departed = null;
  G.navTarget = { kind: 'body', id: p.id }; G.dockTarget = p; G.warpIndex = 0;
  frames(2); H.before = { guide: !!P.shown, words: (H.card || {}).words };
  H.key('t'); if (!G.autodock) H.key('t');
  for (let k = 0; k < 900 && !G.ship.arrival; k++) H.frame(100);
  return !!G.ship.arrival;
}
const only = process.argv[2];
function part(name, fn) { if (only && name.indexOf(only) < 0) return; console.log('--- ' + name + ' ---'); fn(); }

part('flown by hand: the landing is the delivery', function () {
  H.start('kawartha');
  const tut = career('landing', station());
  frames(3);
  check('he is on the landing lesson, and names the contract\'s own station', tut.step === 'landing' && words().indexOf('Lock ' + station().name) >= 0, words().slice(0, 90));
  check('nothing in what he says calls a side left or right', !/\b(left|right)\b/i.test(words()));
  check('the station takes her in', approach(station()));
  check('the guide was up before that, cleared and close, and he had not begun on it', H.before.guide && /T, T, same as before/.test(H.before.words), H.before.words.slice(0, 60));
  check('...and he says to press T', /T, now/.test(words()), words());
  H.key('t'); frames(2);
  check('T pressed, he waits with you while she stops', !G.ship.arrival || /slowing/.test(words()), words());
  for (let k = 0; k < 120 && G.ship.arrival; k++) H.frame(100);
  frames(2);
  check('hers to land: the guide is up, and he explains it', !!P.shown && /landing guide/.test(words()) && /green box/.test(words()), words().slice(0, 80));
  check('the card and the guide say the same thing', H.card.progress === (global.LandGuide.SAYS[P.S.state][0]).toLowerCase(), H.card.progress);
  const got = P.land(0.35, 300);
  frames(1);
  check('landed on the keys the guide shows', got.down && tut.handLanded, got.took.toFixed(0) + ' s');
  for (let k = 0; k < 1500 && !G.ship.docked; k++) H.frame(100);
  frames(3);
  check('in her berth the contract is delivered, and the lesson after it goes by too', tut.delivered && tut.step === 'farewell', tut.step);
  check('none of it counts as skipped', !(tut.skippedSteps || []).length);
});

part('left to the autopilot', function () {
  H.start('kawartha');
  const tut = career('landing', station());
  frames(2); approach(station());
  let late = '';
  for (let k = 0; k < 1500 && !G.ship.docked; k++) { H.frame(100); if (/Too late/.test((H.card || {}).words || '')) late = H.card.goal; }
  check('past the outline he says it is too late for this one, not "T, now"', late === 'wait for the clamps', late);
  frames(3);
  check('docked by the machine is not landed by hand: the lesson stays', !!G.ship.docked && tut.step === 'landing' && !tut.handLanded, tut.step);
  check('...he says so, and how to have another go', /autopilot, not you/.test(words()) && /U to undock/.test(H.card.goal), H.card.goal);
  check('...and the contract is paid all the same', !!tut.delivered);
  T.press(G, 'skip', env()); frames(2);
  check('SKIP STEP from there goes on past the delivery, and says the landing was skipped', tut.step === 'farewell' && tut.skippedSteps.join() === 'landing', tut.step);
});

part('where he has you do it', function () {
  H.start('kawartha');
  let tut = career('landing', G.sys.byId[groundId]);
  frames(2);
  check('a contract to a ground port, where there is no guide: his first station', words().indexOf('We\'ll use ' + tut.destName) >= 0 && tut.step === 'landing', words().slice(55, 130));
  tut = career('landing', { id: 'far-port', name: 'Far Port', star: 'elsewhere' }); frames(2);
  check('a contract to another star: his first station', words().indexOf('We\'ll use ' + tut.destName) >= 0, words().slice(55, 130));
  tut = career('landing', null); frames(2);
  check('no contract, it was skipped: his first station', words().indexOf('Lock ' + tut.destName) >= 0);
  tut = career('landing', station()); tut.dest = groundId; tut.contract = null; frames(2);
  check('a first port on the ground: the nearest station', tut.step === 'landing' && !/undefined|null/.test(words()));
  tut = career('landing', null);
  const real = G.sys.ports; G.sys.ports = real.filter(function (p) { return p.surface; }); tut.dest = groundId;
  T.update(G, env());
  check('no station in the system at all: the lesson goes by', tut.step !== 'landing', tut.step);
  G.sys.ports = real;
});

part('old saves, and lessons skipped', function () {
  H.start('kawartha');
  let tut = career('deliver', station());
  frames(2);
  check('a career saved on DELIVER stays there', tut.step === 'deliver', tut.step);
  tut = career('landing', station()); frames(1);
  const back = JSON.parse(JSON.stringify(tut));
  G.tutorial = back; frames(2);
  check('one saved on the landing comes back to it', G.tutorial.step === 'landing' && /putting her down/.test(words()));
  tut = career('burn', station()); frames(1); T.press(G, 'skip', env()); frames(1);
  check('BURN skipped leads here', tut.step === 'landing' && /Skipped the burn/.test(words()), words().slice(0, 40));
  T.press(G, 'skip', env()); frames(1);
  check('the landing skipped leads to DELIVER, and says so', tut.step === 'deliver' && /Skipped the landing/.test(words()), words().slice(0, 44));
  /* Skipped along to here still sat on a clamp. */
  tut = career('landing', station());
  const p = G.sys.byId[tut.dest]; G.ship.cleared[p.id] = true; Sim.dockShip(G.ship, p, G.sys, G.t); frames(2);
  check('come to on a clamp, he does not call it the autopilot\'s doing', tut.step === 'landing' && !/autopilot, not you/.test(words()) && /U, get clear/.test(words()), words().slice(0, 60));
});

part('done before he asks', function () {
  H.start('kawartha');
  const tut = career('autodock', null), p = station();
  tut.dest = p.id; tut.home = 'elsewhere'; frames(2); approach(p);
  H.key('t'); for (let k = 0; k < 120 && G.ship.arrival; k++) H.frame(100);
  const got = P.land(0.35, 300); frames(1);
  for (let k = 0; k < 1500 && !G.ship.docked; k++) H.frame(100);
  frames(2);
  check('landed by hand at his first station', got.down && tut.handLanded && tut.step !== 'autodock', tut.step);
  Sim.undockShip(G.ship, G.sys, G.t, 0.003); G.ship.arrival = null;
  G.ship.pos = V.addScaled(G.ship.pos, V.norm(V.sub(G.ship.pos, Sim.bodyPosition(p, G.sys, G.t))), 40);
  tut.step = 'landing'; tut.entered = false; frames(2);
  check('...so the landing lesson goes by when it comes round', tut.step !== 'landing', tut.step);
  /* Taken off the autopilot and flown away again is not a landing. */
  const t2 = career('landing', p); frames(1); approach(station());
  H.key('t'); for (let k = 0; k < 120 && G.ship.arrival; k++) H.frame(100);
  frames(3);
  G.ship.pos = V.addScaled(G.ship.pos, V.norm(V.sub(G.ship.pos, Sim.bodyPosition(station(), G.sys, G.t))), 60); frames(3);
  check('flown off again without landing, the lesson stays, and starts over', t2.step === 'landing' && !t2.handLanded && /putting her down/.test(words()), words().slice(0, 60));
});

console.log('\n' + (fail ? fail + ' FAILED, ' : 'all ') + pass + ' passed');
process.exit(fail ? 1 : 0);
