/* saveroundtrip.test.js - DOES WHAT WENT IN THE SLOT COME BACK OUT?
 *
 *     node test/saveroundtrip.test.js
 *
 * THE FAULT THIS EXISTS FOR. On 2026-11-14 a bug hunt found four pieces
 * of career state that did not survive a reload: `outside`, `adrift` and
 * `crewRep` were written into the payload and read back by nobody, and
 * `seenItems` was never written at all. The suite was green throughout,
 * because save.js had no test of its own and every other test builds its
 * own G and never goes near a slot. A reload therefore handed a dying
 * hand a fresh candle, dropped anybody adrift out of the world, washed a
 * captain's name clean of what hands had heard, and shortened his
 * reference - none of it loudly.
 *
 * So the first test here is deliberately not a list of those four. It
 * walks the REAL payload, key by key, and insists each one lands back on
 * G. A field saved without a line to read it back fails this the day it
 * is added, which is the only way the next one gets caught. Two keys are
 * exempt and each is named with its reason; adding to that list is meant
 * to feel like a decision.
 *
 * The rest round-trip the four by value, because a restore line that
 * exists can still restore the wrong thing.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) {
  require('../src/' + m + '.js');
});
require('../src/combat.js');
require('../src/hulls.js');
require('../src/outside.js');
require('../src/scars.js');
var Galaxy = require('../src/galaxy.js');
var Save = require('../src/save.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var gal = Galaxy.build('kawartha');
var star = gal.stars[0];
var sys = global.Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));

function newShip() {
  var sh = { hullId: 'talon', cargo: {}, credits: 5000, fittings: [] };
  global.Combat.initShip(sh);
  global.Sim.refreshShip(sh);
  sh.pos = { x: 0, y: 0, z: 0 }; sh.vel = { x: 0, y: 0, z: 0 };
  sh.fwd = { x: 0, y: 1, z: 0 }; sh.up = { x: 0, y: 0, z: 1 };
  sh.right = { x: 1, y: 0, z: 0 };
  return sh;
}
function bareCareer(t) {
  return {
    seed: 'kawartha', t: t || 0, here: star, sys: sys, galaxy: gal,
    ship: newShip(), visited: {}, charted: {}, standing: {},
    surveys: {}, missions: []
  };
}

/* Keys the payload carries that are NOT expected to land on G under
 * their own name. Each is a judgement, so each is written down. */
var EXEMPT = {
  v: 'the save epoch itself - read by readSlot to decide whether the ' +
     'payload may be loaded at all, and never career state',
  stationMin: 'how big the smallest station of each type was when it was ' +
     'written, for besideGrownStation to read on load - about the file, not the career',
  ledger: 'the short payload name for G.ledgerLog, restored under that ' +
          'longer name (save.js) rather than this one'
};

/* ---- 1. EVERY PAYLOAD KEY COMES BACK -------------------------------- */
console.log('-- 1. nothing is written to the slot and dropped on load --');
(function () {
  var G = bareCareer(1000);
  var snap = Save.snapshot(G);
  var G2 = bareCareer(0);
  Save.restore(G2, snap, {});

  var keys = Object.keys(snap);
  check('the payload is not suspiciously small', keys.length > 50,
        keys.length + ' keys');

  var orphans = [];
  keys.forEach(function (k) {
    if (G2[k] === undefined && !EXEMPT[k]) orphans.push(k);
  });
  check('every payload key lands back on G, or is a named exemption',
        orphans.length === 0,
        orphans.length ? 'ORPHANED: ' + orphans.join(', ') : keys.length -
          Object.keys(EXEMPT).length + ' restored, ' +
          Object.keys(EXEMPT).length + ' exempt');

  /* And the exemptions must still be real, so the list cannot rot into
   * a licence for anything. */
  Object.keys(EXEMPT).forEach(function (k) {
    check('exempt key ' + k + ' is still in the payload',
          snap[k] !== undefined, EXEMPT[k].slice(0, 52) + '...');
  });
  check('ledger is restored under its longer name',
        Array.isArray(G2.ledgerLog), 'G.ledgerLog');
})();

/* ---- 2. THE FOUR, BY VALUE ------------------------------------------ */
console.log('\n-- 2. a hand on the hull, a hand adrift, a name, a library --');
(function () {
  var G = bareCareer(1000);
  G.outside = { id: 'c1', name: 'Halloway', role: 'engineer', rating: 3,
                t0: 900, o2: 9 * 3600, tether: true, mended: 12, warnedO2: false };
  G.adrift = [{ id: 'c2', name: 'Ruiz', t: 880, pos: { x: 10, y: 20, z: 0 } }];
  G.crewRep = -25;
  G.seenItems = { forgedtransponder: 1, shieldsurvey: 1 };
  G.heardLore = { 'wren.bar.2': 1, 'marrow.argue.1': 1 };
  G.carto = { paid: 18000, given: 3, frontier: {} };

  var G2 = bareCareer(0);
  Save.restore(G2, Save.snapshot(G), {});

  check('the hand outside is still outside',
        !!G2.outside && G2.outside.name === 'Halloway',
        G2.outside ? 'and ' + Math.round(G2.outside.o2 / 3600) + ' h of air with her' : 'GONE');
  check('her air is the air she had, not a fresh bottle',
        !!G2.outside && G2.outside.o2 === 9 * 3600);
  check('and she is still on the line', !!G2.outside && G2.outside.tether === true);
  check('the hand adrift is still in the world',
        Array.isArray(G2.adrift) && G2.adrift.length === 1 &&
        G2.adrift[0].name === 'Ruiz');
  check('the name does not launder on reload', G2.crewRep === -25,
        'crewRep ' + G2.crewRep);
  check('an item owned and sold stays in the reference',
        !!G2.seenItems && G2.seenItems.forgedtransponder === 1 &&
        G2.seenItems.shieldsurvey === 1);
  check('the rumours you overheard stay written in the encyclopedia',
        !!G2.heardLore && G2.heardLore['wren.bar.2'] === 1 && G2.heardLore['marrow.argue.1'] === 1);
  check('and the control still round-trips',
        !!G2.carto && G2.carto.paid === 18000 && G2.carto.given === 3);

  /* The restore must copy, not alias: editing the loaded career cannot
   * reach back into the slot it came from. */
  var snap2 = Save.snapshot(G);
  var G3 = bareCareer(0);
  Save.restore(G3, snap2, {});
  G3.adrift.push({ id: 'c9', name: 'nobody' });
  G3.adrift[0].name = 'overwritten';
  G3.seenItems.somethingelse = 1;
  G3.outside.o2 = 1;
  check('the loaded adrift list is a copy of the slot, not the slot',
        snap2.adrift.length === 1, snap2.adrift.length + ' in the slot still');
  check('and each record in it is its own, not the slot\'s',
        snap2.adrift[0].name === 'Ruiz', 'still ' + snap2.adrift[0].name);
  check('and so is the reference',
        snap2.seenItems.somethingelse === undefined);
  check('and the hand outside is her own object',
        snap2.outside.o2 === 9 * 3600,
        'the slot still reads ' + Math.round(snap2.outside.o2 / 3600) + ' h');
})();

/* ---- 3. A CAREER FROM BEFORE ANY OF IT ------------------------------ */
console.log('\n-- 3. additive: an older career loses nothing by this --');
(function () {
  var G = bareCareer(1000);
  var snap = Save.snapshot(G);
  /* Exactly what a save written before outside.js and the catalogue
   * record existed looks like. */
  delete snap.outside; delete snap.adrift;
  delete snap.crewRep; delete snap.seenItems;

  var G2 = bareCareer(0);
  var threw = null;
  try { Save.restore(G2, snap, {}); } catch (e) { threw = e; }

  check('it loads without complaint', !threw, threw ? String(threw.message) : '');
  check('nobody is outside', G2.outside === null);
  check('nobody is adrift', Array.isArray(G2.adrift) && G2.adrift.length === 0);
  check('the name is clean, which for that career is true', G2.crewRep === 0);
  check('and the reference is empty rather than undefined',
        !!G2.seenItems && Object.keys(G2.seenItems).length === 0);
})();

/* ---- 3b. THE CARTO LEDGER, INCLUDING WHAT CLOSES THE FARM ----------- */
console.log('\n-- 3b. a reload is not a way round one-nod-per-world --');
(function () {
  var G = bareCareer(1000);
  G.carto = { paid: 18000, given: 3,
              frontier: { mirysh: 7 },
              nodded: { 'linethor:linethor': 1, 'ashfall:ashfall-ii': 1 } };

  var G2 = bareCareer(0);
  Save.restore(G2, Save.snapshot(G), {});

  check('what the Cartographers have paid comes back', G2.carto.paid === 18000);
  check('and what they have given back for it', G2.carto.given === 3);
  check('the per-faction frontier count comes back',
        G2.carto.frontier && G2.carto.frontier.mirysh === 7);
  check('and so does the record of which worlds already nodded',
        G2.carto.nodded && G2.carto.nodded['linethor:linethor'] === 1 &&
        G2.carto.nodded['ashfall:ashfall-ii'] === 1,
        'without this, reloading reopens the slice farm');

  /* The ledger is the career's own, not the slot's. */
  var snap = Save.snapshot(G);
  var G3 = bareCareer(0);
  Save.restore(G3, snap, {});
  G3.carto.nodded['somewhere-else'] = 1;
  G3.carto.frontier.mirysh = 99;
  check('and it is a copy: writing to it cannot reach the slot',
        snap.carto.nodded['somewhere-else'] === undefined &&
        snap.carto.frontier.mirysh === 7);

  /* A career from before the record existed. Through JSON, because
   * snapshot() hands out the live carto object and deleting from it would
   * reach back into G - the very aliasing this file tests for. */
  var snapOld = JSON.parse(JSON.stringify(Save.snapshot(G)));
  delete snapOld.carto.nodded;
  var G4 = bareCareer(0);
  Save.restore(G4, snapOld, {});
  check('an older career restores an empty record rather than undefined',
        !!G4.carto.nodded && Object.keys(G4.carto.nodded).length === 0,
        'so its worlds may each extend somebody once more, inside the same cap');
})();

/* ---- 4. STANDING STAYS INSIDE ITS OWN BOUNDS ------------------------ */
console.log('\n-- 4. a hand-edited or corrupt slot cannot escape the scale --');
(function () {
  var O = global.Outside;
  check('the live table still publishes its bounds',
        O && typeof O.REP_MIN === 'number' && typeof O.REP_MAX === 'number',
        O ? O.REP_MIN + ' .. ' + O.REP_MAX : 'MISSING');
  if (!O) return;

  [[-9999, O.REP_MIN], [9999, O.REP_MAX], [O.REP_MIN, O.REP_MIN],
   [O.REP_MAX, O.REP_MAX]].forEach(function (p) {
    var G = bareCareer(1000);
    G.crewRep = p[0];
    var G2 = bareCareer(0);
    Save.restore(G2, Save.snapshot(G), {});
    check('crewRep ' + p[0] + ' restores as ' + p[1], G2.crewRep === p[1]);
  });

  var G = bareCareer(1000);
  var snap = Save.snapshot(G);
  snap.crewRep = 'not a number';
  var G2 = bareCareer(0);
  Save.restore(G2, snap, {});
  check('a non-number restores as 0 rather than NaN', G2.crewRep === 0);
})();

/* ---- ON A ROCK (2026-12-12) ------------------------------------------------
 * A ship can stand on a belt rock and leave a drone there (sim.js rockBody,
 * the grav-drive). A rock is in sys.byId only once something has asked for
 * its stand-in, and a load is a freshly generated system that nothing has
 * asked yet: the landing was saved as { body: '<field>:<i>' } and restore's
 * byId lookup would find nothing and quietly drop her into space beside it.
 * Pinned: she comes back standing on it, with the drive switch, the drone
 * and the drop pips; and a save from before any of it loads as it did. */
(function () {
  require('../src/rings.js'); require('../src/survey.js'); require('../src/mining.js');
  var Rings = global.Rings, Sim = global.Sim, V = global.V;
  var st = gal.stars.filter(function (x) { return x.id === 's353'; })[0];
  function fresh() { var y = global.Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); return y; }
  var sysA = fresh(), field = null;
  (sysA.belts || []).forEach(function (b) { (b.fields || []).forEach(function (f) { if (f.id === 'trojan-b6-f2') field = f; }); });
  var idx = -1;
  for (var i = 0; i < field.count && idx < 0; i++) if (Rings.fieldMember(field, i, sysA, 0).size >= 0.15) idx = i;
  var RID = field.id + ':' + idx, t = 5000;
  var G = bareCareer(t); G.sys = sysA; G.here = st;
  var body = Sim.rockBody(sysA, RID), m = Rings.fieldMember(field, idx, sysA, t), bs = Rings.rockBasis(m, t);
  G.ship.pos = V.add(m.pos, V.scale(bs.right, body.radius + 0.004)); G.ship.vel = V.clone(m.vel);
  G.ship.docked = null; G.ship.landed = true; G.ship.crashed = false; G.ship.landedOn = body;
  G.ship.landedAt = Sim.landSpot(body, sysA, t, G.ship.pos);
  G.ship.gravOn = true; G.ship.crewPods = 1;
  G.drones = [{ id: 'drone-x', key: 's353:trojan-b6', star: 's353', body: RID, name: body.name,
                rock: { beltId: 'trojan-b6', fieldId: field.id, i: idx }, at: { lat: 0.2, lon: 0.3, elevation: 0 },
                cid: 'ores', grade: 0.4, t0: t, baseT: t, base: 0, stripRate: 0.005 }];
  G.pips = [{ id: 'pip-1', key: 's353:b1', star: 's353', body: 'b1', cell: 77, lat: 0.1, lon: 0.2 }];
  var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
  check('the save version is still 6', require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'save.js'), 'utf8').indexOf('var VERSION = 6;') > 0);
  var sysB = fresh();
  check('the fresh system has no stand-in for the rock yet', !sysB.byId[RID]);
  var G2 = bareCareer(t); G2.sys = sysB; G2.here = st;
  var threw = null;
  try { Save.restore(G2, snap, {}); } catch (e) { threw = e; }
  check('a save made standing on a rock loads', !threw, threw ? String(threw.stack || threw).slice(0, 300) : '');
  check('she is standing on it', G2.ship.landed === true && G2.ship.landedOn && G2.ship.landedOn.kind === 'rock' && G2.ship.landedOn.id === RID);
  var c = Rings.fieldMember(field, idx, sysB, G2.t);
  check('at its surface, not where it was', Math.abs(V.dist(G2.ship.pos, c.pos) - Sim.rockGround(G2.ship.landedOn, sysB, G2.t, G2.ship.pos)) < 0.02,
        ((V.dist(G2.ship.pos, c.pos) - G2.ship.landedOn.radius) * 1000).toFixed(1) + ' m');
  check('the grav-drive switch comes back', G2.ship.gravOn === true);
  check('the crewed pod on the racks comes back', G2.ship.crewPods === 1);
  check('the rock drone comes back whole', G2.drones.length === 1 && G2.drones[0].rock && G2.drones[0].rock.i === idx && G2.drones[0].body === RID);
  check('the drop pips come back', Array.isArray(G2.pips) && G2.pips.length === 1 && G2.pips[0].cell === 77);

  /* Her rock destroyed while the game was shut: she loads in flight beside
   * where it was, not landed on nothing. */
  var G3 = bareCareer(t); G3.sys = fresh(); G3.here = st;
  var snapGone = JSON.parse(JSON.stringify(snap));
  snapGone.ship.landedAt.body = field.id + ':99999';
  threw = null;
  try { Save.restore(G3, snapGone, {}); } catch (e2) { threw = e2; }
  check('a landing on a rock that no longer resolves loads in flight', !threw && !G3.ship.landed && !G3.ship.landedOn);

  /* A save from before any of this. */
  var old = JSON.parse(JSON.stringify(snap));
  delete old.pips; delete old.ship.gravOn; delete old.ship.crewPods; old.ship.landedAt = null; old.drones = [];
  var G4 = bareCareer(t); G4.sys = fresh(); G4.here = st; G4.pips = [{ stale: 1 }]; G4.ship.gravOn = true;
  Save.restore(G4, old, {});
  check('an older save loads with the drive off', !G4.ship.gravOn);
  check('and no crewed pod', G4.ship.crewPods === 0);
  check('and no pips, as an empty list', Array.isArray(G4.pips) && G4.pips.length === 0);
  var Gn = bareCareer(t); Gn.pips = [{ stale: 1 }];
  Save.blank(Gn);
  check('a new career has no pips', Array.isArray(Gn.pips) && Gn.pips.length === 0);

  /* The dated list of bribes (2026-12-19): wars.js and growth.js replay
   * their histories from it, so losing it on a reload would rewrite every
   * war and every port the pilot ever leaned on. */
  var Gb = bareCareer(t); Gb.t = 5 * 86400; Gb.here = star;
  global.Combat.bumpCorruption(Gb, 40);
  Gb.t = 90 * 86400;
  global.Combat.bumpCorruption(Gb, 40);
  var log = Gb.corruptionLog && Gb.corruptionLog[star.id];
  check('two bribes at a star are two dated entries', Array.isArray(log) && log.length === 2 && log[0].t === 5 * 86400 && log[1].t === 90 * 86400);
  var Gb2 = bareCareer(t);
  Save.restore(Gb2, Save.snapshot(Gb), {});
  check('the dated bribes come back', JSON.stringify(Gb2.corruptionLog) === JSON.stringify(Gb.corruptionLog) && !!log);
  var Gb3 = bareCareer(t);
  var old = Save.snapshot(Gb); delete old.corruptionLog;
  Save.restore(Gb3, old, {});
  check('an older save loads with none, as an empty list', Gb3.corruptionLog && Object.keys(Gb3.corruptionLog).length === 0);
  Save.blank(Gb);
  check('a new career has no bribes behind it', Object.keys(Gb.corruptionLog).length === 0 && Object.keys(Gb.corruptionShift).length === 0);

  /* The pinned past and the wars heard of (2026-12-20, wars with faces):
   * wars.js replays from G.warDeeds, so a reload that dropped it would
   * put back every war the pilot had moved; and G.warsHeard is the one
   * thing about a war that cannot be worked out again. Plain data, no
   * module needed to carry it. */
  var Gw = bareCareer(t);
  Gw.warDeeds = [{ t: 400 * 86400, kind: 'relief', empire: 'gf0', v: 200, what: 'relief', owed: 'house-gf0-1' },
                 { t: 500 * 86400, kind: 'deed', war: 'gf0>s1@20', what: 'evacuated', who: 'dock' }];
  Gw.warsHeard = { 'gf0>s1@20': { t: 450 * 86400, beat: 'eve', d: 2 } };
  var Gw2 = bareCareer(t);
  Save.restore(Gw2, JSON.parse(JSON.stringify(Save.snapshot(Gw))), {});
  check('war deeds come back, in order and whole', JSON.stringify(Gw2.warDeeds) === JSON.stringify(Gw.warDeeds));
  check('and the wars heard of', JSON.stringify(Gw2.warsHeard) === JSON.stringify(Gw.warsHeard));
  var oldW = Save.snapshot(Gw); delete oldW.warDeeds; delete oldW.warsHeard;
  var Gw3 = bareCareer(t);
  Save.restore(Gw3, oldW, {});
  check('an older save loads with neither: no deeds, nothing heard', Array.isArray(Gw3.warDeeds) && Gw3.warDeeds.length === 0 && Object.keys(Gw3.warsHeard).length === 0);
  Save.blank(Gw);
  check('a new career has done nothing in any war', Gw.warDeeds.length === 0 && Object.keys(Gw.warsHeard).length === 0);
})();

/* YOUR SCARS LAST UNTIL A YARD (2026-12-21). Astra: "ship scars remain
 * until repairs are done at a space port" - so a reload is not a repair. */
(function () {
  var Sc = global.Scars, F = { right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  var Gs = bareCareer(1000);
  Sc.add(Gs.ship, F, { x: 0, y: 1, z: 0 }, 0.2, 900, 'me');
  Sc.add(Gs.ship, F, { x: 1, y: 0, z: 0 }, 0.05, 950, 'me');
  var Gs2 = bareCareer(1000);
  Save.restore(Gs2, JSON.parse(JSON.stringify(Save.snapshot(Gs))), {});
  var a = Gs.ship.scars, b = Gs2.ship.scars;
  check('your scars come back with the hull', b && b.length === 2 && b[0].kind === a[0].kind && b[1].dose === a[1].dose &&
        Sc.sootAt(b[1]) === Sc.sootAt(a[1]), JSON.stringify(b && b.map(function (x) { return x.kind || x.dose; })));
  var old = Save.snapshot(Gs); delete old.ship.scars;
  var Gs3 = bareCareer(1000);
  Gs3.ship.scars = [{ n: { x: 0, y: 1, z: 0 }, dose: 0.1 }];
  Save.restore(Gs3, old, {});
  check('an older save loads with a clean hull', Array.isArray(Gs3.ship.scars) && Gs3.ship.scars.length === 0);
})();

/* THE SHIELD'S RING (2026-12-21, the shield brake). One added number on the
 * ship, seconds of ring left; a save from before it loads as not ringing,
 * and the version does not move (doctrine 4). */
(function () {
  console.log('\n--- the shield ring ---');
  var G = bareCareer(100);
  G.ship.shieldRing = 17.5;
  var snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
  var G2 = bareCareer(100);
  Save.restore(G2, snap, {});
  check('a ring of 17.5 s saves and loads', G2.ship.shieldRing === 17.5, String(G2.ship.shieldRing));
  var old = JSON.parse(JSON.stringify(snap));
  (function strip(o) {
    if (!o || typeof o !== 'object') return;
    if ('shieldRing' in o) delete o.shieldRing;
    Object.keys(o).forEach(function (k) { strip(o[k]); });
  })(old);
  var G3 = bareCareer(100);
  G3.ship.shieldRing = 9;
  Save.restore(G3, old, {});
  check('a save from before the ring loads as not ringing', G3.ship.shieldRing === 0, String(G3.ship.shieldRing));
  check('the save version is still 6 (ring)', require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'save.js'), 'utf8').indexOf('var VERSION = 6;') > 0);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
