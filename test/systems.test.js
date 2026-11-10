/* systems.test.js — the ship's systems, her air, and the power board.
 *
 *     node test/systems.test.js
 *
 * Astra, 2026-11-09: "flying in by hand without getting clearance makes
 * you a fugitive unless your ship has some kind of atmosphere leak, or
 * other failure of the life support subsystem; either through randomly
 * striking a micrometeoroid if running without shields ... or from
 * combat", a life support console that repairs and shows "the health of
 * each", and a "Weapons/Drive/Shields/Subsystems power management system".
 * Her calls: crew and passengers suffer when the air goes, the pilot does
 * not; a console patch to 70%, a yard for the rest; eight pips.
 */
global.window = global;
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
var V = require(path.join(SRC, 'vec3.js'));
require(path.join(SRC, 'kepler.js'));
require(path.join(SRC, 'rng.js'));
require(path.join(SRC, 'economy.js'));
var Gen = require(path.join(SRC, 'generate.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
var Sim = require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
var Crew = require(path.join(SRC, 'crew.js'));
var SS = require(path.join(SRC, 'systems.js'));
var fakeStore = {};
global.localStorage = {
  getItem: function (k) { return fakeStore[k] === undefined ? null : fakeStore[k]; },
  setItem: function (k, v) { fakeStore[k] = String(v); },
  removeItem: function (k) { delete fakeStore[k]; }
};
var Fleet = require(path.join(SRC, 'fleet.js'));
var Save = require(path.join(SRC, 'save.js'));

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); } }
function near(a, b, e) { return Math.abs(a - b) <= (e || 1e-9); }
/* A fixed sequence of "random" numbers, for exact rolls. */
function seq(arr) { var i = 0; return function () { return arr[(i++) % arr.length]; }; }

function makeG() {
  var sys = Gen.generateSystem('kawartha');
  var planet = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  var ship = Sim.circularOrbit(planet, sys, 0, planet.radius * 0.6, 0.1, 0);
  ship.credits = 5000;
  ship.cargo = {};
  Combat.initShip(ship);
  Sim.refreshShip(ship);
  return { ship: ship, sys: sys, t: 0, keys: {}, wanted: {}, standing: {}, missions: [],
           doneMissions: {}, beams: [], explosions: [] };
}
var HOOKS = { said: [], say: function (t) { HOOKS.said.push(t); }, sound: function () {} };

console.log('--- a whole ship on balanced pips changes nothing ---');
(function () {
  var s = {};
  check('a ship from before this file reads as whole', SS.health(s, 'lifesupport') === 1 && SS.health(s, 'reactor') === 1);
  check('and not in an emergency', !SS.emergency(s));
  check('every multiplier is 1 with no state at all',
        SS.weaponRate(s) === 1 && SS.shieldRate(s) === 1 && SS.thrustMul(s) === 1 && SS.cruiseMul(s) === 1 && SS.sysMul(s) === 1);
  SS.init(s);
  check('init gives balanced pips, full air', s.pips.wep === 2 && s.pips.eng === 2 && s.pips.shd === 2 && s.pips.sys === 2 && s.air === 1);
  check('and every multiplier is still exactly 1',
        SS.weaponRate(s) === 1 && SS.shieldRate(s) === 1 && SS.thrustMul(s) === 1 && SS.cruiseMul(s) === 1 && SS.sysMul(s) === 1);
  check('and a whole ship costs nothing at the yard', SS.yardCost(s) === 0);

  var G = makeG(), a0 = G.ship.maxAccel;
  SS.init(G.ship); Sim.refreshShip(G.ship);
  check('refreshShip on a whole, balanced ship gives the same thrust', near(G.ship.maxAccel, a0, 1e-15));
})();

console.log('--- pips ---');
(function () {
  var s = SS.init({});
  check('one pip to weapons comes from the richest other channel', SS.push(s, 'wep') === null && s.pips.wep === 3);
  var tot = s.pips.wep + s.pips.eng + s.pips.shd + s.pips.sys;
  check('and the total stays at eight', tot === 8, String(tot));
  SS.push(s, 'wep');
  var why = SS.push(s, 'wep');
  check('four is the most a channel takes, and the refusal says why', s.pips.wep === 4 && /full power/.test(why || ''), why);
  /* Astra's numbers (2026-11-09): "28% increase to damage" at full weapons. */
  check('four weapons pips hit 28% harder', near(SS.weaponDamage(s), 1.28));
  check('and do not change how fast the guns cycle', SS.weaponRate(s) === 1);
  check('nor does anything else with the field down', SS.shieldProtect(s) === 1);
  SS.balance(s);
  check('balance puts it back', s.pips.wep === 2 && s.pips.sys === 2);
  check('no such channel is refused in words', typeof SS.push(s, 'xyz') === 'string');

  /* A hurt reactor makes fewer pips, and the board fits itself. */
  SS.push(s, 'eng'); SS.push(s, 'eng');
  SS.damage(s, 'reactor', 1);
  var p = SS.pips(s), t2 = p.wep + p.eng + p.shd + p.sys;
  check('a dead reactor makes four pips', SS.pipsAvailable(s) === 4);
  check('and the allocation is cut to fit it', t2 === 4, JSON.stringify(p));
  check('cut from the fullest channel first, so drive keeps the most', p.eng >= p.wep && p.eng >= p.shd && p.eng >= p.sys, JSON.stringify(p));
  SS.setHealth(s, 'reactor', 1);
  check('a mended reactor leaves spare pips to push', SS.push(s, 'shd') === null && SS.pips(s).shd >= 1);
})();

console.log('--- the drive and the liftoff promise ---');
(function () {
  /* The floor: no pip setting and no damage may take a laden hull below
   * what it needs to leave the heaviest world with a port. */
  var worst = Gen.MAX_SURFACE_G;
  var lowest = {}; SS.init(lowest);
  lowest.pips = { wep: 4, eng: 0, shd: 4, sys: 0 };
  lowest.sys = { drive: 0 };
  check('the worst case sits on the floor', near(SS.thrustMul(lowest), SS.THRUST_FLOOR), String(SS.thrustMul(lowest)));
  Object.keys(Combat.HULLS).forEach(function (id) {
    var h = Combat.HULLS[id];
    if (h.size === 'XL') return;               // never lands (ships.test.js)
    var laden = h.dryMass + h.fuelCap + h.thrusterCap + h.cargoCap;
    var g = h.thrustKN / laden * SS.THRUST_FLOOR;
    check('a laden ' + id + ' with no drive pips and a dead drive still lifts off the heaviest pad',
          g > worst, g.toFixed(2) + ' vs ' + worst.toFixed(2) + ' m/s2');
  });
  var full = SS.init({}); full.pips = { wep: 0, eng: 4, shd: 2, sys: 2 };
  check('four drive pips: "up to 35%", thrust and cruise', near(SS.thrustMul(full), 1.35) && near(SS.cruiseMul(full), 1.35));
  var hurt = SS.init({}); hurt.sys = { drive: 0 };
  check('a dead drive still cruises, slowly', near(SS.cruiseMul(hurt), 0.3));
})();

console.log('--- micrometeoroids ---');
(function () {
  var s = SS.init({});
  /* The rate: 3% per 100 million km unshielded. */
  var p = 1 - Math.exp(-1e8 * SS.DUST_PER_KM);
  check('about three in a hundred over 100 million km', p > 0.029 && p < 0.030, p.toFixed(4));
  check('a roll under the chance is a hit', !!SS.travel(s, 1e8, seq([0.01, 0.0, 0.5])));
  check('a roll over it is not', !SS.travel(SS.init({}), 1e8, seq([0.5])));
  var hit = SS.travel(SS.init({}), 1e8, seq([0.01, 0.0, 0.5]));
  check('and with a low draw it lands on the life support (the biggest target)', hit && hit.id === 'lifesupport', hit && hit.id);
  check('by between a fifth and a bit over half', hit && near(hit.to, 1 - (0.2 + 0.5 * 0.35)), hit && String(hit.to));
  var shielded = SS.init({ shield: 'shield', shieldHp: 10 });
  check('a shield that is up takes the grain', SS.travel(shielded, 1e12, seq([0])) === null);
  var down = SS.init({ shield: 'shield', shieldHp: 0 });
  check('a shield that is down does not', !!SS.travel(down, 1e12, seq([0.0, 0.0, 0.5])));
  check('nothing hits a docked ship', SS.travel(SS.init({ docked: 'x' }), 1e12, seq([0])) === null);
  /* Two hits on life support from a full ship is the usual emergency. */
  var two = SS.init({});
  SS.travel(two, 1e8, seq([0.01, 0.0, 0.6]));
  SS.travel(two, 1e8, seq([0.01, 0.0, 0.6]));
  check('two strikes on the scrubbers and she is failing', SS.emergency(two), String(SS.health(two, 'lifesupport')));
})();

console.log('--- the air, and the people in it ---');
(function () {
  var s = SS.init({});
  s.crew = [Crew.make('Ada', 'engineer', 3), Crew.make('Bo', 'gunner', 2)];
  s.passengers = 3;
  SS.setHealth(s, 'lifesupport', 0);
  var out = SS.step(s, 600, {});
  check('a dead life support drains the air', s.air < 1 && s.air > 0.4, s.air.toFixed(3));
  check('nobody suffers while there is enough left', !(s.crew[0].hypoxia > 0) && out.deaths.length === 0);
  var deaths = [], paxLost = 0;
  for (var i = 0; i < 400; i++) { var o = SS.step(s, 60, {}); deaths = deaths.concat(o.deaths); paxLost += o.paxLost; }
  check('the air runs out', s.air === 0);
  check('and in the end the crew die of it', deaths.length === 2 && s.crew.length === 0, deaths.length + ' died');
  check('and the passengers', paxLost === 3 && s.passengers === 0, paxLost + ' lost');

  var docked = SS.init({ docked: 'port', air: 0.2 });
  SS.setHealth(docked, 'lifesupport', 0);
  SS.step(docked, 1, {});
  check('a port breathes for a docked ship, whatever her life support', docked.air === 1);

  var mend = SS.init({ air: 0.5 });
  SS.step(mend, 60, {});
  check('a working life support brings the air back', mend.air > 0.5);

  var tough = Crew.make('Tough', 'gunner', 1);
  check('toughness is the same for the same person every time', SS.toughness(tough) === SS.toughness(tough));
})();

console.log('--- the console: a field patch to 70%, the yard for the rest ---');
(function () {
  var s = SS.init({});
  SS.setHealth(s, 'drive', 0.2);
  check('a whole system needs nothing', /needs nothing/.test(SS.repairRefusal(s, 'reactor') || ''));
  var r = SS.startRepair(s, 'drive');
  check('a broken one can be patched, and says how long', r.ok && r.eta > 0, JSON.stringify(r));
  var eta = r.eta, t = 0, out;
  while (s.repairJob && t < 100000) { out = SS.step(s, 10, {}); t += 10; }
  check('it stops at the field cap', near(SS.health(s, 'drive'), SS.FIELD_CAP));
  check('and in about the time it promised', Math.abs(t - eta) <= 10, t + ' vs ' + eta.toFixed(0));
  check('and it says it is done', out && out.repaired === 'drive');
  check('past the cap it refuses, and names the yard', /yard/.test(SS.repairRefusal(s, 'drive') || ''));

  var hands = SS.init({ crew: [Crew.make('E1', 'engineer', 3), Crew.make('E2', 'engineer', 3)] });
  SS.setHealth(hands, 'drive', 0.2);
  check('two engineers make it go twice as fast', near(SS.repairEta(hands, 'drive'), eta / 2, 1e-6));
  var power = SS.init({}); SS.setHealth(power, 'drive', 0.2); power.pips.sys = 4;
  check('and four subsystem pips 28% faster', near(SS.repairEta(power, 'drive'), eta / 1.28, 1e-6));

  check('the yard charges for what is missing', SS.yardCost(s) === Math.round(30) * SS.YARD_CR_PER_PCT, String(SS.yardCost(s)));
  SS.yardRepair(s);
  check('and makes it whole', SS.health(s, 'drive') === 1 && SS.yardCost(s) === 0);
})();

console.log('--- the shield pips in a fight ---');
(function () {
  function shieldLoss(shd) {
    var G = makeG();
    SS.init(G.ship);
    G.ship.shield = G.ship.shield || 'shield';
    G.ship.shieldHp = 1000;
    G.ship.pips = { wep: 2, eng: 2, shd: shd, sys: 2 };
    Combat.damagePlayer(G, 12.8, { say: function () {}, sound: function () {} });
    return 1000 - G.ship.shieldHp;
  }
  var bal = shieldLoss(2), max = shieldLoss(4), none = shieldLoss(0);
  check('a hit on balanced shields lands whole', near(bal, 12.8, 1e-9), String(bal));
  check('four shield pips: "28% increase to protection"', near(bal / max, 1.28, 1e-9), (bal / max).toFixed(4));
  check('none: the field is weaker', none > bal, none.toFixed(3));
  var down = SS.init({ shield: 'shield', shieldHp: 0, pips: { wep: 2, eng: 2, shd: 4, sys: 2 } });
  check('with the field down the pips protect nothing', SS.shieldProtect(down) === 1);
  var aim = SS.init({}); aim.pips.sys = 4;
  check('four subsystem pips: the turret 28% quicker, point defence 28% likelier', near(SS.turretAim(aim), 1.28));
})();

console.log('--- combat: a hit can take a system ---');
(function () {
  var s = SS.init({ hullMax: 100 });
  check('a graze takes nothing', SS.hullDamage(s, 1, seq([0.5])) === null);
  var hit = SS.hullDamage(s, 20, seq([0.1, 0.0, 0.5]));
  check('a hard hit can', hit && hit.cause === 'combat' && hit.to < 1, JSON.stringify(hit));
})();

console.log('--- the emergency excuses an unannounced arrival ---');
(function () {
  var G = makeG();
  var port = G.sys.ports[0];
  if (!port.faction) port.faction = 'testfac';
  G.sys.crimeScore = 0;
  SS.setHealth(G.ship, 'lifesupport', 0.3);
  HOOKS.said = [];
  var off = Combat.arriveAtPort(G, port, HOOKS);
  check('arriving uncleared in an emergency is logged, not fined', off && off.emergency && !off.fine, JSON.stringify(off));
  check('and does not make you a fugitive', !Combat.isFugitive(G));
  check('and nothing is owed', !Object.keys(G.wanted).some(function (k) { return G.wanted[k] > 0; }));
  check('and the port says why', HOOKS.said.some(function (t) { return /Emergency landing/.test(t); }), HOOKS.said.join(' | '));

  var full = { full: true, waitFor: 600, occupied: 4, capacity: 4 };
  check('a full port refuses a healthy ship', !!Combat.clearanceRefusal(makeG(), port, full));
  var r = Combat.requestClearance(G, port, HOOKS, full);
  check('but always has an emergency berth', r.granted && r.emergency && /life support/i.test(r.text), r.text);

  var G2 = makeG();
  var p2 = G2.sys.ports[0];
  if (!p2.faction) p2.faction = 'testfac';
  G2.sys.crimeScore = 0;
  var off2 = Combat.arriveAtPort(G2, p2, HOOKS);
  check('without the emergency it is still a fugitive offence', off2 && off2.fine > 0 && Combat.isFugitive(G2, off2.faction));

  var G3 = makeG();
  var p3 = G3.sys.ports[0];
  if (!p3.faction) p3.faction = 'testfac';
  G3.wanted[p3.faction] = 50000;
  SS.setHealth(G3.ship, 'lifesupport', 0.1);
  var r3 = Combat.requestClearance(G3, p3, HOOKS, full);
  check('an emergency does not launder a warrant', !r3.granted && r3.reason === 'wanted', JSON.stringify(r3));
})();

console.log('--- the yard bill, a new hull, and the save ---');
(function () {
  var G = makeG();
  SS.setHealth(G.ship, 'weapons', 0.5);
  var base = Math.round((G.ship.hullMax - G.ship.hullHp) * 9);
  check('the yard bill includes the systems', Combat.repairCost(G.ship, G) === base + 50 * SS.YARD_CR_PER_PCT, String(Combat.repairCost(G.ship, G)));
  G.ship.credits = 1e6;
  Combat.repair(G);
  check('and a repair makes them whole', SS.health(G.ship, 'weapons') === 1);

  var G2 = makeG();
  SS.setHealth(G2.ship, 'drive', 0.4);
  G2.ship.pips = { wep: 1, eng: 4, shd: 2, sys: 1 };
  G2.ship.air = 0.6;
  G2.ship.repairJob = 'drive';
  G2.seed = 'kawartha';
  G2.galaxy = Galaxy.build('kawartha');
  G2.here = G2.galaxy.home;
  G2.visited = {}; G2.visited[G2.here.id] = true;
  G2.ledgerLog = [];
  check('the save writes', Save.store(G2));
  var data = Save.load('kawartha');
  var G3 = makeG();
  G3.seed = 'kawartha'; G3.galaxy = G2.galaxy; G3.here = G2.here; G3.visited = {};
  Save.restore(G3, data, {});
  Save.clear('kawartha');
  check('with the drive still hurt', near(SS.health(G3.ship, 'drive'), 0.4), String(G3.ship.sys && G3.ship.sys.drive));
  check('the pips where they were', G3.ship.pips && G3.ship.pips.eng === 4 && G3.ship.pips.wep === 1, JSON.stringify(G3.ship.pips));
  check('the air as it was, and the patch still in hand', near(G3.ship.air, 0.6) && G3.ship.repairJob === 'drive');

  var rec = Fleet.record ? Fleet.record(G2.ship, null) : null;
  check('a parked ship keeps her damage', !rec || (rec.sys && near(rec.sys.drive, 0.4)), rec && JSON.stringify(rec.sys));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
