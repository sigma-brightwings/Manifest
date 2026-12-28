/* wing.test.js - the rules of a fleet ship flying with you (2026-12-23).
 *
 * Astra: "they should fly beside you, and either above, behind or
 * alongside, flying in formation that the ship attempts to keep,
 * regardless of pilot maneuvering", and "Under the "Fleet" tab, there
 * should be a frame called "Formations" - there are a few to choose from
 * but basically you can tell it how far off the ship to maintain distance
 * so we don't have any kersploded ships because of a slipspace aperture
 * opening amidships."
 *
 * wing.js holds the rules, a ship at a time; this pins them with no frame
 * run. wingplay.test.js flies them in the whole game.
 *   1. the five formations, their slots, and the least safe distance.
 *
 *     node test/wing.test.js
 */
'use strict';
var T = require('./wing-helpers.js');
var H = T.H, G = T.G, Wing = global.Wing, Combat = global.Combat, Save = global.Save;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
H.start();

console.log('\n1. formations, slots and the least safe distance');
check('wing.js is loaded', !!Wing);
if (!Wing) { console.log('\n' + pass + ' passed, ' + (fail) + ' failed'); process.exit(1); }
check('five formations, in the order the frame lists them',
      Wing.FORMATIONS.map(function (f) { return f.id; }).join() === 'astern,abeam-s,abeam-p,above,echelon');
check('each has a name a pilot would use',
      Wing.FORMATIONS.map(function (f) { return f.name; }).join('|') ===
      'Astern|Abeam, starboard|Abeam, port|Above|Echelon');
check('each direction is a unit vector', Wing.FORMATIONS.every(function (f) {
  return Math.abs(Math.hypot(f.dir[0], f.dir[1], f.dir[2]) - 1) < 1e-9;
}));
check('at most three on your wing', Wing.MAX === 3);
check('a Talon behind a Talon: 0.2 km', Wing.leastKm('talon', 'talon') === 0.2, Wing.leastKm('talon', 'talon'));
/* 0.9 km since master's smaller Capital (150 m) and Carrier (180 m),
 * 2026-12-23; it was 1.4 km at their old lengths. The rule did not move. */
check('a Capital with a Carrier in the formation: 0.9 km', Wing.leastKm('capital', 'carrier') === 0.9,
      Wing.leastKm('capital', 'carrier'));
var ids = Object.keys(Combat.HULLS), bad = [];
ids.forEach(function (a) { ids.forEach(function (b) {
  var L = Wing.leastKm(a, b), need = 3.8 * Wing.hullLenKm(a) + 0.5 * Wing.hullLenKm(b);
  if (!(L >= need && L >= 0.2 && Math.abs(L * 10 - Math.round(L * 10)) < 1e-9)) bad.push(a + '/' + b + '=' + L);
}); });
check('every hull pair (' + ids.length * ids.length + '): the least clears her rift and the biggest hull, in tenths',
      !bad.length, bad.slice(0, 4).join(' '));
check('a hull the table does not know is a 25 m hull', Wing.hullLenKm('nosuch') === 0.025);
check('second ship astern at 2 km sits 4 km back', Wing.slotOff('astern', 1, 2).join() === '0,0,-4',
      Wing.slotOff('astern', 1, 2).join());
var ech = Wing.slotOff('echelon', 0, 1);
check('echelon is astern and to starboard', ech[0] > 0 && ech[2] < 0 && ech[1] === 0, ech.join());
check('above is up', Wing.slotOff('above', 0, 3).join() === '0,3,0');
check('port is the other side from starboard',
      Wing.slotOff('abeam-p', 0, 2)[0] === -2 && Wing.slotOff('abeam-s', 0, 2)[0] === 2);
check('an unknown formation has no slot', Wing.slotOff('vee', 0, 2) === null);

var g = { ship: { hullId: 'talon' }, fleet: [] };
check('a career with no setting flies astern at 2 km',
      Wing.formation(g).id === 'astern' && Wing.formation(g).keepKm === 2);
check('reading the setting writes nothing', g.formation === undefined);
check('with nobody following, the least is the floor', Wing.leastFor(g) === 0.2);
var set = Wing.setFormation(g, 'above', 0.01);
check('keep-off cannot go under the least', set.ok && set.formation.keepKm === Wing.leastFor(g), set.formation && set.formation.keepKm);
check('the choice is on the career', g.formation.id === 'above' && g.formation.keepKm === 0.2);
check('nor over 20 km', Wing.setFormation(g, 'above', 99).formation.keepKm === 20);
check('it moves in tenths', Wing.setFormation(g, 'above', 2.34).formation.keepKm === 2.3);
var no = Wing.setFormation(g, 'vee', 2);
check('an unknown formation is refused with a reason', !no.ok && no.why === 'no such formation', no.why);
check('and the refused one changes nothing', g.formation.id === 'above' && g.formation.keepKm === 2.3);
/* Followers raise the least: a Capital on the wing of a Talon. */
g.fleet = [{ id: 'a', hullId: 'capital', follow: { t0: 5 } }, { id: 'b', hullId: 'talon', follow: { t0: 2 } },
           { id: 'c', hullId: 'mule' }];
check('followers are the ships told to follow, oldest order first',
      Wing.followers(g).map(function (r) { return r.id; }).join() === 'b,a');
check('the least is the worst of them against the biggest hull in the formation',
      Wing.leastFor(g) === Wing.leastKm('capital', 'capital'), Wing.leastFor(g));

console.log('\n   the setting is saved');
G.formation = null;
Wing.setFormation(G, 'echelon', 3.5);
var wire = JSON.parse(JSON.stringify(Save.snapshot(G)));
check('the save carries it', wire.formation && wire.formation.id === 'echelon' && wire.formation.keepKm === 3.5);
G.formation = null;
Save.restore(G, wire, { enterSystem: G.enterSystem });
check('the setting survives a save and a load', G.formation && G.formation.id === 'echelon' && G.formation.keepKm === 3.5);
var old = JSON.parse(JSON.stringify(wire)); delete old.formation;
var threw = null;
try { Save.restore(G, old, { enterSystem: G.enterSystem }); } catch (e) { threw = e; }
check('an older save loads with none, and flies the default', !threw && G.formation === null &&
      Wing.formation(G).id === 'astern', threw && threw.message);
/* CLAUDE.md doctrine 4: additive fields, never a new save version. 6 is
 * what master writes (save.js VERSION); a build that bumps it locks every
 * existing career out. */
check('the save version is still 6', wire.v === 6, wire.v);


/* ------------------------------------------------------------------------
 * 2. THE ORDER: who may be told to follow, and why not.
 * Astra: "issue orders to our fleet ships without being onboard". Every
 * refusal is in words a captain can act on (CLAUDE.md doctrine 5).
 * ---------------------------------------------------------------------- */
console.log('\n2. the order: who may follow, and the refusals');
var Fleet = global.Fleet, Sim = global.Sim, V = global.V;
var port = G.sys.byId[G.ship.docked];
function fresh() { G.fleet = []; G.formation = null; }
function why(rec) { return Wing.canFollow(G, rec, G.sys, G.t).why; }

fresh();
check('no record: no such ship', why(null) === 'no such ship');
var guest = T.park('talon', 'Guest'); guest.partner = { name: 'Ro' };
check('a partner\'s ship is not yours to command', why(guest) === 'Ro\'s ship: she is not yours to command', why(guest));
var already = T.park('talon', 'Already'); already.follow = { t0: 1 };
check('following already', why(already) === 'she is following you already', why(already));
fresh();
var trader = T.park('talon', 'Trader'); trader.trade = {};
check('trading for a firm: the firm\'s refusal', why(trader) === 'she trades for a firm - stand her down first', why(trader));
var worker = T.park('sump', 'Worker'); worker.work = { siteName: 'Mirven V' };
check('working: recall her first', why(worker) === 'she is working Mirven V - recall her first', why(worker));
var away = T.park('talon', 'Away'); away.order = { toName: 'Far Dock' };
check('under way: she can join when she is alongside (stage 1)',
      why(away) === 'she is under way for Far Dock - she can join you when she is alongside', why(away));
var empty = T.park('talon', 'Empty', []);
check('nobody aboard', why(empty) === 'nobody is aboard to answer', why(empty));
var nohelm = T.park('talon', 'Nohelm', [T.person('engineer', 3)]);
check('crew, but no pilot', why(nohelm) === 'nobody aboard can helm her', why(nohelm));
var owing = T.park('talon', 'Owing'); owing.arrears = 120;
check('in arrears: the harbour holds her', why(owing) === 'the harbour will not release her — 120 cr owed', why(owing));
var abroad = T.park('talon', 'Abroad'); abroad.star = 'elsewhere'; abroad.starName = 'Elsewhere';
check('at another star: not yet', why(abroad) === 'she is at Elsewhere: she cannot cross the stars to you yet', why(abroad));
fresh();
['One', 'Two', 'Three'].forEach(function (n, i) { T.park('talon', n).follow = { t0: i + 1 }; });
var fourth = T.park('talon', 'Fourth');
check('three is the formation: a fourth is refused', why(fourth) === 'three ships are on your wing already', why(fourth));
/* The review's finding (2026-12-23): a jump leaves her waiting with the
 * order standing, so three left at one star must not fill the wing at the
 * next, nor a Capital waiting there widen the formation here. */
fresh();
['One', 'Two', 'Three'].forEach(function (n, i) {
  var r = T.park(i ? 'talon' : 'capital', n); r.follow = { t0: i + 1 }; r.star = 'elsewhere'; r.starName = 'Elsewhere';
});
var fourthHere = T.park('talon', 'Fourth');
check('three waiting at another star do not fill the wing here', Wing.canFollow(G, fourthHere, G.sys, G.t).ok === true, why(fourthHere));
fourthHere.follow = { t0: 9 };
check('nor does a Capital waiting there widen the formation here',
      Wing.leastFor(G) === Wing.leastKm('talon', G.ship.hullId), Wing.leastFor(G));
check('the ships on the wing here are the ones at this star',
      Wing.followersHere(G).map(function (r) { return r.name; }).join() === 'Fourth');
fresh();
/* A port of this system far outside waking range of where you are docked. */
var farPort = G.sys.ports.filter(function (p) {
  return p.id !== port.id && V.dist(Sim.bodyState(p, G.sys, G.t).pos, G.ship.pos) > Sim.WAKE_RANGE * 10;
})[0];
var far = T.park('talon', 'Farther', undefined, farPort.id);
check('across the system: only from close by, for now, and it says how far',
      new RegExp('^she is at ' + farPort.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
                 ', [0-9.,]+ (million )?km off: she can only join you from close by, for now$').test(why(far)), why(far));
check('every refusal is a refusal', [null, far].every(function (r) { return Wing.canFollow(G, r, G.sys, G.t).ok === false; }));

console.log('\n   follow and hold');
fresh();
var kes = T.park('talon', 'Kestrel');
check('a crewed ship berthed with you may follow', Wing.canFollow(G, kes, G.sys, G.t).ok === true, why(kes));
var fr = Wing.follow(G, kes, G.sys, G.t);
check('Follow me: she is following, from now', fr.ok && kes.follow && kes.follow.t0 === G.t);
check('nothing needed raising, and no setting was written', fr.raisedTo === null && G.formation === null);
check('she is still on her clamp until you lift', Fleet.berthedWithYou(G, kes) && !Fleet.offBerth(kes));
check('a following ship takes no port order', Fleet.canOrder(G, kes, G.sys, farPort.id).why ===
      'she is following you - tell her to hold first', Fleet.canOrder(G, kes, G.sys, farPort.id).why);
var ws = Wing.words(G, kes, G.sys, G.t);
check('words: following, berthed with you', ws && ws.where === null && ws.doing === 'following: she lifts when you do', ws && ws.doing);
var ov = Fleet.overview(G, G.sys, G.t).ships[0];
check('the overview says so, and still where she is', ov.doing === 'following: she lifts when you do' &&
      ov.where.indexOf(port.name) === 0, ov.where + ' / ' + ov.doing);
check('her report says so', /ready to lift with you/.test(Fleet.report(G, kes, G.t)), Fleet.report(G, kes, G.t));
Wing.setFormation(G, 'astern', 0.5);
var cap = T.park('capital', 'Bastion');
var fr2 = Wing.follow(G, cap, G.sys, G.t);
check('a Capital joining raises a 0.5 km keep-off to her least', fr2.ok && fr2.raisedTo === 0.9 && G.formation.keepKm === 0.9,
      fr2.raisedTo + ' / ' + (G.formation && G.formation.keepKm));
check('and the formation chosen is kept', G.formation.id === 'astern');
var hd = Wing.hold(G, kes, G.sys, G.t);
check('Hold: the order ends', hd.ok && !kes.follow && hd.at === port.name, hd.at);
check('...and she can be told again', Wing.canFollow(G, kes, G.sys, G.t).ok);
var hd2 = Wing.hold(G, kes, G.sys, G.t);
check('Hold on a ship that is not following is refused in words', !hd2.ok && hd2.why === 'she is not following you', hd2.why);

/* ------------------------------------------------------------------------
 * 3. OFF A BERTH: a ship in orbit. She is not at a port, so nothing that
 * treats rec.port as "where she is" may find her there; rec.port stays
 * her last real port so a build without this module reads her as berthed.
 * ---------------------------------------------------------------------- */
console.log('\n3. in orbit, off a berth');
fresh();
var world = port.parentBody;
var orb = T.park('talon', 'Orbiter');
orb.orbit = Wing.orbitOf(G.sys, world.id);
check('orbitOf names the body', orb.orbit.body === world.id && orb.orbit.name === world.name && !orb.orbit.off);
check('her last port is kept', orb.port === port.id);
check('she is off her berth', Fleet.offBerth(orb) && !Fleet.berthedWithYou(G, orb));
check('Fleet.at leaves her out of the port', Fleet.at(G, port.id).indexOf(orb) < 0);
check('homeBody is the world', Wing.homeBody(orb) === world.id && Wing.homeBody(kes) === port.id);
var ws0 = Sim.bodyState(world, G.sys, G.t);
var ps = Wing.parkedState(orb, G.sys, G.t, G.ship.pos);
var alt = V.dist(ps.pos, ws0.pos) - world.radius;
check('she holds within 1,000 km of the ground, on your side of the world',
      alt > 0 && alt <= 1000 + 1e-6 && V.dot(V.sub(ps.pos, ws0.pos), V.sub(G.ship.pos, ws0.pos)) > 0, Math.round(alt) + ' km up');
check('...moving with the world', V.dist(ps.vel, ws0.vel) < 1e-9);
var psx = Wing.parkedState(orb, G.sys, G.t);
check('with nobody to be near, she is on the +x side', psx.pos.x - ws0.pos.x > world.radius);
var lying = { orbit: Wing.orbitOf(G.sys, port.id), port: port.id };
var lp = Wing.parkedState(lying, G.sys, G.t, G.ship.pos);
check('lying off a port is about 50 km from it', lying.orbit.off === true &&
      Math.abs(V.dist(lp.pos, Sim.bodyState(port, G.sys, G.t).pos) - (50 + 1.5 * port.radius)) < 1e-6);
check('words: held in orbit', Wing.words(G, orb, G.sys, G.t).where === 'in orbit about ' + world.name &&
      Wing.words(G, orb, G.sys, G.t).doing === 'holding');
orb.follow = { t0: G.t, why: 'she cannot follow a jump yet' };
var ww = Wing.words(G, orb, G.sys, G.t);
check('words: following, waiting in orbit, with the reason', ww.where === 'in orbit about ' + world.name &&
      ww.doing === 'following: waiting: she cannot follow a jump yet', ww.doing);
delete orb.follow.why;
check('...and without one', Wing.words(G, orb, G.sys, G.t).doing === 'following: waiting');
orb.follow.live = true;
Wing.setFormation(G, 'abeam-s', 2);
var wl = Wing.words(G, orb, G.sys, G.t);
check('words: on your wing', wl.where === 'on your wing' && wl.doing === 'following: abeam, starboard', wl.doing);
check('a live ship is off her berth too', Fleet.offBerth(orb));
delete orb.follow;
var ovo = Fleet.overview(G, G.sys, G.t).ships[0];
check('the overview: in orbit, holding, and no hatch to walk to', ovo.where.indexOf('in orbit about ' + world.name) === 0 &&
      ovo.doing === 'holding' && !ovo.berthedHere && /order her to a port/.test(ovo.command), ovo.where + ' / ' + ovo.command);
check('her report says where she is', new RegExp('in orbit about ' + world.name).test(Fleet.report(G, orb, G.t)));
lying.name = 'Lier'; lying.crew = []; G.fleet.push(lying);
check('words: lying off a port', Wing.words(G, lying, G.sys, G.t).where === 'lying off ' + port.name);
G.fleet.pop();

console.log('\n   rent');
var t0 = G.t, WEEK = Fleet.BERTH_WEEK;
orb.berthTo = t0;
var due = Fleet.berthDue(orb, t0 + 6 * WEEK);
check('six weeks in orbit: no berthing owed', due.weeks === 0 && due.cr === 0 && due.berthTo === t0 + 6 * WEEK);
var kes2 = T.park('talon', 'Clamped'); kes2.berthTo = t0; kes2.follow = { t0: t0 };
check('a following ship still on a clamp pays for the clamp', Fleet.berthDue(kes2, t0 + 2 * WEEK).weeks === 2);
G.fleet.pop();
var cr0 = G.ship.credits; G.ship.credits = 100000;
var sl = Fleet.settle(G, t0 + 6 * WEEK);
check('settling charges her no berth', !sl.some(function (l) { return /^Berth .*Orbiter/.test(l); }), sl.join(' | '));
G.ship.credits = cr0;

console.log('\n   an order from orbit');
var can = Fleet.canOrder(G, orb, G.sys, port.id);
check('she may be ordered to the port she last left: she is not "already there"', can.ok === true, can.why);
var leg = Fleet.planLeg(orb, G.sys, port.id);
check('the leg starts at the world she orbits', leg.from === world.id && leg.to === port.id);
check('and is priced as a hop about that world, not as the world\'s own orbit of the star',
      leg.local === true && leg.distance > 0 && leg.distance < world.orbit.a / 100, Math.round(leg.distance) + ' km');
var od = Fleet.order(G, orb, G.sys, port.id, t0);
check('ordered', od.ok === true, od.why);
var mine = G.sys.traffic.filter(function (x) { return x.kind === 'fleet'; })[0];
var ts = mine ? Sim.trafficState(mine, G.sys, t0 + leg.cruise / 2) : null;
check('she is on the timetable and has a finite place on it',
      !!ts && isFinite(ts.pos.x) && isFinite(ts.pos.y) && isFinite(ts.pos.z));
check('under way she is still off a berth and says so in the order\'s words',
      Fleet.offBerth(orb) && Wing.words(G, orb, G.sys, t0) === null &&
      /^under way/.test(Fleet.overview(G, G.sys, t0).ships[0].where));
var gt = G.t; G.t = t0 + leg.cruise + 1;
Fleet.tick(G, G.sys, G.t);
check('on arrival she is berthed: no orbit, at the port, her berth clock started then',
      !orb.orbit && !orb.order && orb.port === port.id && orb.berthTo === t0 + leg.cruise && !Fleet.offBerth(orb));
G.t = gt;
/* Lying off a port she cannot enter, then told to go in. */
fresh();
var lo = T.park('talon', 'Offing'); lo.orbit = Wing.orbitOf(G.sys, port.id);
var lleg = Fleet.planLeg(lo, G.sys, port.id);
check('from lying off a port to that port is a short hop', lleg.local === true && lleg.distance > 0 && lleg.distance < 200, lleg.distance);
var wk = Fleet.planWork(G, lo, G.sys, 'nosuch', 'skim');
check('a ship in orbit takes no work order until she is at a port', !wk.ok && /order her to a port first/.test(wk.why), wk.why);
lo.orbit = null; lo.follow = { t0: 1 };
check('nor does a following ship', /tell her to hold first/.test(Fleet.planWork(G, lo, G.sys, 'nosuch', 'skim').why));

/* NOBODY FINDS HER ON HER OLD CLAMP. rec.port still names it, so every
 * desk that reads rec.port as "she is here" has to ask Fleet.offBerth. */
console.log('\n   her old clamp is empty');
fresh();
var gone = T.park('talon', 'Gone');
var Combat2 = global.Combat, Missions = global.Missions, TFirm = global.TradingFirm;
check('berthed, you may take command of her', Combat2.commandRefusal(G, gone, 'keep') === null ||
      Combat2.commandRefusal(G, gone, 'keep') === undefined || !/orbit|wing/.test(Combat2.commandRefusal(G, gone, 'keep')),
      Combat2.commandRefusal(G, gone, 'keep'));
var fakeM = { id: 'm1', type: 'haul', cid: 'grain', qty: 1 };
var loadBerthed = Missions.loadRefusal(G, gone, fakeM, port);
gone.orbit = Wing.orbitOf(G.sys, world.id);
check('in orbit, there is no hatch to walk to: the refusal says to order her in',
      /is in orbit about .* — order her to a port first$/.test(Combat2.commandRefusal(G, gone, 'keep')), Combat2.commandRefusal(G, gone, 'keep'));
check('a contract cannot be passed to a ship that is not on your clamp',
      Missions.loadRefusal(G, gone, fakeM, port) === 'you have to be on the same clamp as her' &&
      loadBerthed !== 'you have to be on the same clamp as her', loadBerthed);
check('nor taken back from her', Missions.unloadRefusal(G, gone, { id: 'm1', carrier: gone.id }, port) ===
      'you have to be on the same clamp as her');
check('a firm will not take a ship in orbit', /is in orbit about .* — order her to a port first$/.test(
      TFirm.hullRefusal(G, gone, null, G.here.id)), TFirm.hullRefusal(G, gone, null, G.here.id));
gone.orbit = null; gone.follow = { t0: 1, live: true };
check('on your wing: dock, and she berths with you',
      /is on your wing — dock, and she berths with you$/.test(Combat2.commandRefusal(G, gone, 'keep')), Combat2.commandRefusal(G, gone, 'keep'));
check('a firm will not take a following ship', /is following you — tell her to hold first$/.test(
      TFirm.hullRefusal(G, gone, null, G.here.id)), TFirm.hullRefusal(G, gone, null, G.here.id));
/* radio.js is not in the headless boot's list; it reads the other
 * modules when called, so it can be loaded now. */
if (!global.Radio) require('../src/radio.js');
var rrows = global.Radio.rows(G, 'calls').filter(function (r) { return r.kind === 'ship' && /"Gone"/.test(r.name); });
check('the radio\'s list says where she is', rrows.length === 1 && /^on your wing/.test(rrows[0].where), rrows[0] && rrows[0].where);

/* Review Focus 1: THE BUILD BEFORE THIS ONE has no Wing. Her record must
 * still read as a ship at rec.port there, with no error. */
console.log('\n   without wing.js');
fresh();
var old1 = T.park('talon', 'Elder'); old1.follow = { t0: 1 }; old1.orbit = Wing.orbitOf(G.sys, world.id);
var W = global.Wing; global.Wing = undefined;
try {
  var threwO = null, ovw = null;
  try { ovw = Fleet.overview(G, G.sys, G.t); Fleet.report(G, old1, G.t); Fleet.settle(G, G.t); Fleet.tick(G, G.sys, G.t); }
  catch (e) { threwO = e; }
  check('without Wing, the fleet still lists, reports, settles and ticks', !threwO, threwO && threwO.message);
  check('and a following ship lists at her last port', !!ovw && ovw.ships[0].where.indexOf(port.name) === 0, ovw && ovw.ships[0].where);
} finally { global.Wing = W; }
fresh();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
