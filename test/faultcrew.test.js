/* faultcrew.test.js - engineers notice faults and mend them (faults.js crewWork, 2026-12-31). */
var H = require('./headless-boot.js');
var W = global.window || global, G = H.G, F = W.Faults, SS = W.ShipSystems, Cw = W.Crew;
var fails = 0;
function check(n, c, d) { console.log((c ? 'ok    ' : 'FAIL  ') + n + (d !== undefined ? '  (' + d + ')' : '')); if (!c) fails++; }
function said(re) { return (G.msgLog || []).some(function (l) { return re.test(String(l.text)); }); }
function whole() { SS.SYSTEMS.forEach(function (s) { SS.setHealth(G.ship, s.id, 1); }); G.ship.faults = []; G.ship.crewJobs = null; }
H.start(); H.frame(16); H.frame(16);
var plan = W.Render.shipInterior(G.ship).plan, eng = Cw.make('Kes Lund', 'engineer', 3, 'e1'), gun = Cw.make('Bo Quist', 'gunner', 5, 'g1'), eng2 = Cw.make('Ida Roe', 'engineer', 5, 'e2');
function hurt(id, by) { SS.damage(G.ship, id, by); F.sync(G.ship, plan); }

whole(); hurt('engines' in SS.BY_ID ? 'engines' : SS.SYSTEMS[0].id, 0.3);
var f = F.list(G.ship)[0], l0 = f.loss;
F.crewWork(G.ship, [gun], 1000);
check('a gunner mends nothing', f.loss === l0);
var r = F.crewWork(G.ship, [eng], 10);
check('an engineer takes a while to notice', f.loss === l0 && r.started.length === 0);
r = F.crewWork(G.ship, [eng], 60);
check('then is on it, and it shrinks', r.started.length === 1 && f.loss < l0 && F.mender(G.ship, f.id) === eng.id, f.loss.toFixed(3));
r = F.crewWork(G.ship, [eng], 400);
check('down to what hands leave, and no further', r.done.length === 1 && Math.abs(f.loss - F.REMAIN * f.loss0) < 1e-4 && !G.ship.crewJobs, f.loss.toFixed(4));
check('the system has back what the fault lost', Math.abs((1 - SS.health(G.ship, f.sys)) - F.missing(G.ship, f.sys)) < 1e-9);
r = F.crewWork(G.ship, [eng], 1000);
check('a patched one is left for the yard', !r.started.length && !r.done.length);

whole(); hurt('reactor', 0.4); hurt('lifesupport', 0.2);
F.crewWork(G.ship, [eng, eng2], 70);
var j = G.ship.crewJobs;
check('two engineers take two faults, life support first', j && F.byId(G.ship, j[eng.id].fault).sys === 'lifesupport' && F.byId(G.ship, j[eng2.id].fault).sys === 'reactor');
check('a better engineer is quicker', F.engineerRate(G.ship, eng2) > F.engineerRate(G.ship, eng));
whole(); hurt('reactor', 0.4);
F.crewWork(G.ship, [eng], 500, F.list(G.ship)[0].id);
check('the one in your own hands is yours', !G.ship.crewJobs);
whole(); hurt('reactor', 0.3); hurt('lifesupport', 0.3);
r = F.crewWork(G.ship, [eng], 86400);
check('a day in one step does both jobs', r.done.length === 2);

/* ---- played ---- */
whole(); G.ship.crew = [eng]; G.ship.docked = null; G.ship.dockOffset = null; G.msgLog = [];
SS.damage(G.ship, 'lifesupport', 0.3); H.frame(16);
for (var i = 0; i < 1700; i++) { G.skip = 0; H.frame(100); if (said(/Kes Lund has patched/)) break; }
check('in the game: the engineer says so on getting to it, by room', said(/Kes Lund has found the life support fault in .+ and is on it/));
check('and says when it is patched', said(/Kes Lund has patched the life support fault/), Math.round(SS.health(G.ship, 'lifesupport') * 100) + '%');
/* Asked of the list the game passes in: outside.js clears `out` on anybody it
 * is not carrying, so a frame would undo what this sets by hand. */
whole(); hurt('lifesupport', 0.3); eng.out = 'hull';
F.crewWork(G.ship, Cw.present(G.ship), 500);
check('somebody who is off the ship is not on the job', !G.ship.crewJobs && Math.abs(F.list(G.ship)[0].loss - 0.3) < 1e-9);
delete eng.out;
console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok'); process.exit(fails ? 1 : 0);
