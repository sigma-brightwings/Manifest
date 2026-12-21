/* jumpkeeps.test.js - the ship that jumps is the ship that arrives
 * (2026-12-21), in the whole game.
 *
 * Found while testing the shield brake: a Talon with a shield generator
 * fitted came out of a jump with none. Measured on master (db356ec), with
 * the real main.js under node: enterSystem's arrival built a factory ship
 * (Sim.circularOrbit, which is Sim.makeShip) and copied four things onto
 * it from the one that jumped: credits, fuel, reaction mass and cargo. So
 * every jump gave back a stock Talon: a Mule arrived as a Talon, a fitted
 * shield and loaded missiles were gone, hull damage was mended, the
 * radiation dose, the systems' health, the air, the registration and the
 * power pips were all as new. The comment over that code has said since
 * October what was meant: "Keep the ship and everything in it - the hull
 * crossed the gap".
 *
 * What this holds: after a whole jump, key to arrival, she is the same
 * hull with the same fittings and the same wear, placed in the new
 * system's arrival orbit, flying, and with nothing of the old system's
 * ports still on her.
 *
 *     node test/jumpkeeps.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Combat = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function frames(n) { for (var k = 0; k < n; k++) H.frame(16); }
function said() { return G.message || ''; }

H.start(); G.tutorial = null;
frames(5);
var s = G.ship;
var port0 = s.docked;
/* Out of her berth into open space, 5 AU from the star, in a Mule, with a
 * shield and some history on her. */
var star = (G.sys.stars || [G.sys.root])[0];
Sim.undockShip(s, G.sys, G.t, 0.003);
var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
s.pos = o.pos; s.vel = o.vel; s.arrival = null; s.padHold = null; s.landed = false; s.docked = null;
s.hullId = 'mule'; s.fit = null; Combat.initShip(s); Sim.refreshShip(s);
Combat.fitItem(s, 'shield', 'internal0');
frames(5);
s.hullHp = s.hullMax - 7;
s.shieldHp = 31;
s.dose = 0.25;
s.reg = s.reg || 'TEST-REG';
/* Off balance, but with the shields channel left at two: the shield brake
 * (2026-12-21) charges a shield for coming out on more. */
s.pips = { wep: 3, eng: 1, shd: 2, sys: 2 };
s.cleared = {}; s.cleared[port0 || 'b26'] = true;
s.departed = { port: port0 || 'b26', berth: 3 };
/* A system that is not the reactor (a worn reactor trims the pips). */
global.ShipSystems.setHealth(s, 'weapons', 0.8);
if (s.fuelCap) s.fuel = s.fuelCap;
/* What is owed against the hull, and who is aboard her (review, 2026-12-21:
 * both live on the ship, so master's jump wiped a harbour lien and a crew
 * along with everything else). */
s.lien = { cr: 500, who: 'the Test Harbour', at: G.t };
s.crew = (s.crew || []).concat([{ id: 'test-hand', name: 'Test Hand', role: 'engineer', rating: 2, wage: 10 }]);
var was = {
  lien: JSON.stringify(s.lien), crew: JSON.stringify(s.crew),
  hullId: s.hullId, fit: JSON.stringify(s.fit), hullHp: s.hullHp, hullMax: s.hullMax, dose: s.dose, reg: s.reg,
  pips: JSON.stringify(s.pips), credits: s.credits, fuel: s.fuel, cargoCap: s.cargoCap, dryMass: s.dryMass,
  weapons: global.ShipSystems.health(s, 'weapons'), air: s.air, pos: V.clone(s.pos)
};
var from = G.here.name;
console.log('jumping from ' + from + ' in a ' + s.hullId + ': ' + was.fit);

H.key('F6'); frames(1); H.key('F8'); frames(1); H.key('Enter'); frames(2);
check('the jump starts', !!G.hyper, said());
/* MORE TIES TO THE SYSTEM SHE IS LEAVING (2026-12-21, review). The first cut
 * of this fix let go of her clearances and her departure record and kept
 * the rest of her. Three things in "the rest" also name a port or a ship
 * of the old system: a tow cable (its far end is a port id, and "b26" is
 * some other body here, so the cable hauled her to a station she had never
 * heard of), a liner's boarding tube, and a bay lent to her by a port.
 * They are put on her in the corridor, where nothing steps them, and read
 * the moment she is set down. The launch grant gets a value too: the check
 * below passed with or without the fix while it was never set. */
var tiedTo = port0 || 'b26';
s.tow = { port: tiedTo, at: G.t, dur: 600, from: V.clone(s.pos), fromVel: V.clone(s.vel), handedOff: false, tug: null };
s.tether = { name: 'the Test Liner', key: 'none', joined: false, dir: null, tube: 0, asked: G.t };
s.lentBay = tiedTo;
s.launchOk = { port: tiedTo };
var n = 0, setDown = null;
while (G.hyper && n < 3000) {
  H.frame(16); n++;
  if (!setDown && G.here.name !== from) {
    setDown = { tow: G.ship.tow, tether: G.ship.tether, lentBay: G.ship.lentBay, launchOk: G.ship.launchOk,
                cleared: Object.keys(G.ship.cleared || {}).length };
  }
}
frames(10);
var t = G.ship;
check('she arrives somewhere else', G.here.name !== from && !G.hyper, from + ' -> ' + G.here.name);

console.log('--- the same ship ---');
check('the same hull', t.hullId === was.hullId, was.hullId + ' -> ' + t.hullId);
check('the same fittings, shield generator and all', JSON.stringify(t.fit) === was.fit && t.shield === 'shield', JSON.stringify(t.fit));
check('the hull is not mended by the trip', t.hullHp === was.hullHp && t.hullMax === was.hullMax, t.hullHp + ' of ' + t.hullMax);
check('the shield has what it had, or what it recharged to', t.shieldHp >= 31 && t.shieldHp <= Combat.MODULES.shield.cap, String(t.shieldHp));
check('the dose is not forgiven', t.dose >= was.dose, String(t.dose));
check('her registration is hers', t.reg === was.reg, String(t.reg));
check('the power pips are where she left them', JSON.stringify(t.pips) === was.pips, JSON.stringify(t.pips));
check('worn weapons systems are still worn', was.weapons === 0.8 && global.ShipSystems.health(t, 'weapons') <= 0.8 + 1e-9, was.weapons + ' -> ' + global.ShipSystems.health(t, 'weapons'));
check('a lien against the hull is still owed', JSON.stringify(t.lien) === was.lien, JSON.stringify(t.lien));
check('her crew came with her', JSON.stringify(t.crew) === was.crew, JSON.stringify(t.crew));
check('the hull\'s own numbers came with her', t.cargoCap === was.cargoCap && t.dryMass === was.dryMass, t.cargoCap + ' t hold, ' + t.dryMass + ' t dry');
check('the money came, and the jump burned fuel', t.credits === was.credits && t.fuel < was.fuel && t.fuel > 0, t.credits + ' cr, ' + t.fuel.toFixed(1) + ' t');

console.log('--- in the new system, flying ---');
var sun = (G.sys.stars || [G.sys.root])[0];
var r = V.dist(t.pos, Sim.bodyState(sun, G.sys, G.t).pos) / global.Gen.AU;
check('she is placed in this system\'s arrival orbit', r > 0.05 && r < 400 && V.dist(t.pos, was.pos) > 1, r.toFixed(2) + ' AU from ' + sun.name);
check('flying: not docked, landed, wrecked or on a rail', !t.docked && !t.landed && !t.crashed && !t.arrival && !t.padHold && !t.landedOn);
check('throttle closed, no thrust commanded', (t.throttle || 0) === 0 && V.len(t.thrust || V.zero()) === 0);
var fo = Math.abs(V.dot(t.fwd, t.up)), fl = Math.abs(V.len(t.fwd) - 1);
check('her axes are square', fo < 1e-6 && fl < 1e-6 && Math.abs(V.len(t.right) - 1) < 1e-6);

console.log('--- and nothing of the old system\'s ports is still on her ---');
/* Port ids are per system ("b26" is a different body here), so a clearance
 * or a departure record carried across would be read against the wrong
 * port. */
check('no clearances carried over', !t.cleared || Object.keys(t.cleared).length === 0, JSON.stringify(t.cleared));
check('no departure record carried over', !t.departed, JSON.stringify(t.departed));
check('no launch grant carried over', !t.launchOk && setDown && !setDown.launchOk, JSON.stringify(setDown && setDown.launchOk));
check('she was read the moment she was set down', !!setDown && setDown.cleared === 0, JSON.stringify(setDown && setDown.cleared));
check('no tow cable carried over', setDown && !setDown.tow && !t.tow, JSON.stringify(setDown && setDown.tow));
check('no boarding tube carried over', setDown && !setDown.tether, JSON.stringify(setDown && setDown.tether));
check('no lent bay carried over', setDown && !setDown.lentBay && !t.lentBay, JSON.stringify(setDown && setDown.lentBay));

console.log('--- and she flies ---');
/* Twenty seconds on: past the exit, and past the hold the shield brake
 * keeps on the drives while she sheds the corridor. */
frames(Math.round(20000 / 16));
H.key('z'); frames(2);
check('the cruise drive engages', !!G.cruise, said());
H.key('z'); frames(2);
var threw = null;
try { frames(120); } catch (e) { threw = e; }
check('two more seconds of the game run clean', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
