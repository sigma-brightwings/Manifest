/* combat.test.js — weapons, law, contracts, and the save file.
 *
 *     node test/combat.test.js
 *
 * The systems under test here are the ones where a silent wrong answer is
 * worst: a bounty that appears with no witness breaks the game's one law
 * doctrine, a missile that never arrives breaks the purchase that paid for
 * it, and a save that loses the career breaks the only promise a save
 * makes.
 */
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
var V = require(path.join(SRC, 'vec3.js'));
var K = require(path.join(SRC, 'kepler.js'));
var RNG = require(path.join(SRC, 'rng.js'));
var Eco = require(path.join(SRC, 'economy.js'));
var Gen = require(path.join(SRC, 'generate.js'));
var Galaxy = require(path.join(SRC, 'galaxy.js'));
var Sim = require(path.join(SRC, 'sim.js'));
var Combat = require(path.join(SRC, 'combat.js'));
var Missions = require(path.join(SRC, 'missions.js'));
var ShipTrade = require(path.join(SRC, 'shiptrade.js'));

/* A fake localStorage, so the save round-trip runs headless. */
var fakeStore = {};
global.localStorage = {
  getItem: function (k) { return fakeStore[k] === undefined ? null : fakeStore[k]; },
  setItem: function (k, v) { fakeStore[k] = String(v); },
  removeItem: function (k) { delete fakeStore[k]; }
};
var Save = require(path.join(SRC, 'save.js'));

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail ? '   ' + detail : '')); }
}
function section(t) { console.log('\n' + t); }

/* A minimal player-shaped G, orbiting a real planet in a real system. */
/* BUY = OUTFITTED since 2026-10-20: a hull off the floor arrives with her
 * default outfit. The sections below test the fitting rules themselves
 * (budgets, fire groups), so they start from what the old floor sold:
 * the gear you brought, and nothing the yard added. */
function buyBare(G, id, keep, opts) {
  var r = Combat.buyHull(G, id, keep, opts);
  var left = ((r && r.outfit) || []).slice(), fit = G.ship.fit || {};
  Object.keys(fit).reverse().forEach(function (k) {
    var i = left.indexOf(fit[k]);
    if (i >= 0) { left.splice(i, 1); delete fit[k]; }
  });
  Combat.syncLegacy(G.ship);
  return r;
}

function makeG(deepSpace) {
  var sys = Gen.generateSystem('kawartha');
  var planet = sys.bodies.filter(function (b) { return b.kind === 'planet'; })[0];
  var ship = Sim.circularOrbit(planet, sys, 0, planet.radius * 0.6, 0.1, 0);
  ship.credits = 5000;
  ship.cargo = {};
  Combat.initShip(ship);
  Sim.refreshShip(ship);
  var G = { ship: ship, sys: sys, t: 0, keys: {}, panel: 0,
            wanted: {}, standing: {}, missions: [], doneMissions: {},
            beams: [], explosions: [], navTarget: null };
  if (deepSpace) {
    // Far from every body, station and rail — no witnesses out here.
    ship.pos = { x: 4.2e9, y: 3.9e9, z: 2e8 };
    ship.vel = { x: 0, y: 0, z: 0 };
  }
  return G;
}

/* A victim that exists only for the test: trader-shaped, alive, nearby. */
function fakeVictim(G, opts) {
  opts = opts || {};
  var spec = {
    id: 'victim-' + Math.random().toFixed(6), kind: opts.kind || 'trader',
    cls: opts.cls || 'freighter', className: 'freighter', name: opts.name || 'Test Prey',
    faction: opts.faction || 'testfac', size: 0.12, accel: 0.004,
    rail: { type: 'lifted' }, liftedFrom: null,
    manifest: opts.manifest || [{ cid: 'grain', tonnes: 20 }],
    live: {
      pos: V.addScaled(V.clone(G.ship.pos), { x: 1, y: 0, z: 0 }, opts.range || 10),
      vel: V.clone(G.ship.vel),
      fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: -1, z: 0 }
    },
    mode: 'shadow', modeSince: 0
  };
  spec.live.spec = spec; spec.live.id = spec.id; spec.live.name = spec.name;
  (G.sys.patrols = G.sys.patrols || []).push(spec);
  G.sys._ships = null;
  return spec;
}

var HOOKS = { say: function () {}, sound: function () {} };

section('--- the catalogue is not allowed to strand you ---');
(function () {
  for (var id in Combat.HULLS) {
    var h = Combat.HULLS[id];
    /* An XL hull cannot dock at a surface port at all (dockRefusal), so it
     * can never be standing on one — see test/shipyard.test.js. */
    if (h.size === 'XL') continue;
    var laden = h.dryMass + h.fuelCap + h.thrusterCap + h.cargoCap;
    var g = (h.thrustKN / laden) / 1.15;
    check(h.name + ' can lift off every port that exists',
          g >= Gen.MAX_SURFACE_G - 1e-9,
          g.toFixed(2) + ' vs limit ' + Gen.MAX_SURFACE_G.toFixed(2));
  }
})();

section('--- fitting out ---');
(function () {
  var G = makeG();
  check('you start with a pulse laser and a whole hull',
        G.ship.gun === 'phpulse' && G.ship.hullHp === G.ship.hullMax);
  check('and it is actually in a hardpoint, not just a field',
        G.ship.fit.hardpoint0 === 'phpulse', JSON.stringify(G.ship.fit));

  G.ship.credits = 20000;          // the Class 2 ladder costs more than the old beam
  var before = G.ship.credits;
  var r = Combat.buyOutfit(G, 'gun', 'beam');
  check('buying the legacy beam id fits the Class 2 intermittent it maps to',
        r === Combat.GUNS.beam.price && G.ship.credits === before - r &&
        G.ship.gun === 'piint');

  G.ship.credits = 10;
  check('a purchase you cannot afford does not happen',
        Combat.buyOutfit(G, 'turret', 'turret') < 0 && G.ship.turret === null);

  G.ship.credits = 100000;
  Combat.buyOutfit(G, 'shield', 'shield');
  check('the shield arrives charged', G.ship.shield === 'shield' &&
        G.ship.shieldHp === Combat.MODULES.shield.cap);
  for (var i = 0; i < 20; i++) Combat.buyOutfit(G, 'missile', 'hawk');
  check('the missile rack has a size', G.ship.missiles === Combat.MISSILES.hawk.rack,
        String(G.ship.missiles));
})();

section('--- no hull is locked out of a weapon ---');
(function () {
  /* THE RULE: a hull's reactor must run every core system it has slots
   * for AND still light the cheapest gun in the catalogue. A ship that
   * cannot be armed once it is properly fitted is a ship nobody would
   * fly, and only shuttles are meant to be unarmed. */
  var cheapest = null;
  for (var id in Combat.EQUIPMENT) {
    var it = Combat.EQUIPMENT[id];
    if (it.kind !== 'gun') continue;
    if (!cheapest || it.power < cheapest.power) cheapest = it;
  }
  check('there is a cheapest gun to reason about', !!cheapest,
        cheapest && cheapest.name + ' at ' + cheapest.power + ' MW');

  var core = ['shield', 'heatshield', 'turret'];
  var order = ['dart', 'talon', 'peregrine', 'mule'];
  for (var h = 0; h < order.length; h++) {
    var hull = Combat.HULLS[order[h]];
    var probe = { hullId: hull.id, fit: {} };
    var draw = 0;
    /* Fit everything essential this hull has room for, then check a gun
     * still fits afterwards. */
    for (var c = 0; c < core.length; c++) {
      var v = Combat.canFit(probe, core[c]);
      if (v.ok) {
        probe.fit[v.key] = core[c];
        draw += Combat.EQUIPMENT[core[c]].power;
      }
    }
    var armed = Combat.canFit(probe, cheapest.id);
    check(hull.name + ' can still arm itself fully fitted', armed.ok,
          'core draw ' + draw.toFixed(1) + ' of ' + hull.powerMW +
          ' MW' + (armed.ok ? '' : ' — ' + armed.why));
  }
})();

section('--- a distress call is a signal, not a bounty timer ---');
(function () {
  var G = makeG();
  var victim = fakeVictim(G, { kind: 'trader', cls: 'freighter', range: 5,
                               name: 'Coldwater Drover', faction: 'testfac' });

  /* The squawk. Before this, the timer expired, a bounty appeared, and
   * nothing in the universe had heard a thing. */
  Combat.broadcastDistress(G.sys, G, 0, victim, 'assault', HOOKS);
  var calls = Combat.distressList(G);
  check('a squawk puts a call on the air', calls.length === 1);
  check('and the call names the ship that is actually transmitting',
        calls[0].name === 'Coldwater Drover' && calls[0].mine === false,
        calls[0].name);
  check('and says what is happening to it',
        Combat.offenceWord('assault') === 'under attack' &&
        Combat.offenceWord('demand') === 'being held up' &&
        Combat.offenceWord('kill') === 'destroyed');

  /* One transmitter, one call: a ship shot repeatedly does not flood the
   * band with copies of itself. */
  Combat.broadcastDistress(G.sys, G, 5, victim, 'kill', HOOKS);
  check('a second hit updates the call rather than adding one',
        Combat.distressList(G).length === 1 &&
        Combat.distressList(G)[0].kind === 'kill');

  check('a squawk is news and goes stale',
        (function () { Combat.updateDistress(G.sys, G, 5 + Combat.DISTRESS_LIFE + 1, HOOKS);
                       return Combat.distressList(G).length === 0; })());
})();

section('--- a mayday names what it wants ---');
(function () {
  var G = makeG();
  G.ship.thrusterFuel = 0;

  check('the emergency is read off the ship, not asked for',
        Combat.maydayReason(G) === 'stranded',
        Combat.maydayWord(Combat.maydayReason(G)));

  var r = Combat.mayday(G.sys, G, 0, Combat.HELP_TENDER, HOOKS);
  check('a tender call is transmitted', r.ok && !!r.call.mine);
  /* A tug answers a fuel call too (eligibleResponder): kawartha had no tug
   * near enough to be asked until stars stage 2 put highports over Mirven. */
  check('and a tender is what answers it',
        !r.responder || r.responder.kind === 'tender' || r.responder.kind === 'tug',
        r.responder ? r.responder.kind : 'none in system');

  /* The bug the arithmetic caught: a beacon that lapses before the
   * responder can cross the system is the dead end wearing a rescue's
   * clothes. */
  if (r.responder) {
    check('the beacon outlives the answer it summoned',
          r.call.until > r.call.etaAt,
          'until ' + Math.round(r.call.until) + 's vs eta ' + Math.round(r.call.etaAt) + 's');
    /* WAS: steered to the SCENE, not to the player. That held for a
     * cutter answering a robbery and it is still how security is sent
     * (below). A TENDER answering a STRANDED ship is the rescue now
     * (Combat.startRescue): it flies a timestamped leg that chases the
     * drifting hull, because a ship out of reaction mass is still falling
     * round something and the scene it called from is empty sky by the
     * time anybody arrives. */
    check('and a tender for a stranded ship flies the rescue leg, aimed at the hull',
          !!r.responder.rescue && !!G.rescue && G.rescue.responder === r.responder.id &&
          V.dist(r.responder.rescue.target, G.ship.pos) < 1e-6);
  }

  /* Services do not substitute for one another. */
  var G2 = makeG();
  var r2 = Combat.mayday(G2.sys, G2, 0, Combat.HELP_SECURITY, HOOKS);
  check('a security call is answered by guns, never by a tender',
        !r2.responder || r2.responder.kind === 'police' || r2.responder.kind === 'navy',
        r2.responder ? r2.responder.kind : 'none in system');
  if (r2.responder) {
    check('and security is steered to the SCENE, not to the player',
          r2.responder.mode === 'respond' && !!r2.responder.respondPos);
  }

  check('eligibility is by service',
        Combat.eligibleResponder({ kind: 'tender' }, Combat.HELP_TENDER) &&
        !Combat.eligibleResponder({ kind: 'tender' }, Combat.HELP_SECURITY) &&
        Combat.eligibleResponder({ kind: 'police' }, Combat.HELP_SECURITY) &&
        !Combat.eligibleResponder({ kind: 'police' }, Combat.HELP_TENDER));

  /* Silence has to be reported. A frontier with nobody in it is the case
   * this most needs to get right. */
  var G3 = makeG();
  var bare = { patrols: [], bodies: G3.sys.bodies, byId: G3.sys.byId, seed: G3.sys.seed };
  G3.sys = bare;
  var r3 = Combat.mayday(bare, G3, 0, Combat.HELP_TENDER, HOOKS);
  check('nobody coming is said out loud, not left silent',
        r3.ok && !r3.responder && /nobody is coming/i.test(r3.text), r3.text);

  /* Standing down releases the responder, or a cutter station-keeps over
   * an empty patch of sky for the rest of the game. */
  var G4 = makeG();
  var r4 = Combat.mayday(G4.sys, G4, 0, Combat.HELP_TENDER, HOOKS);
  if (r4.responder) {
    Combat.releaseResponder(G4.sys, r4.call);
    check('standing down hands the responder back its own life',
          !r4.responder.respondPos && r4.responder.mode !== 'respond');
  }
})();

section('--- two rescue services, from two different homes ---');
(function () {
  var Gen = require(path.join(SRC, 'generate.js'));
  var caps = 0, tenders = 0, inherited = 0, tugs = 0, tugSystems = 0, N = 24;
  var orphanTender = 0, capNoTender = 0;

  for (var i = 0; i < N; i++) {
    var sys = Gen.generateSystem('rescue-' + i);
    var p = sys.patrols || [];
    var c = p.filter(function (x) { return x.kind === 'capital'; });
    var d = p.filter(function (x) { return x.kind === 'tender'; });
    var g = p.filter(function (x) { return x.kind === 'tug'; });
    caps += c.length; tenders += d.length; tugs += g.length;
    if (g.length) tugSystems++;
    if (c.length && !d.length) capNoTender++;

    for (var j = 0; j < d.length; j++) {
      var parent = p.filter(function (y) { return y.id === d[j].parentShip; })[0];
      if (!parent) { orphanTender++; continue; }
      if (parent.sizeLetter === d[j].sizeLetter) inherited++;
    }
    /* A tug belongs to a berth. If one exists, its home port must too. */
    for (var k = 0; k < g.length; k++) {
      if (g[k].homePort && !sys.byId[g[k].homePort]) orphanTender++;
    }
  }

  check('every capital launches a tender', capNoTender === 0 && tenders === caps,
        caps + ' capitals, ' + tenders + ' tenders');
  check('and no tender flies without the ship that launched it',
        orphanTender === 0, String(orphanTender));
  check('a tender is sized to its capital, not to its class',
        tenders > 0 && inherited === tenders,
        inherited + ' of ' + tenders);
  /* Was "and not everywhere" (21 of 24): since stars stage 2 every
   * inhabited system has a highport or a yard, so every one has a tug; what
   * is held now is the clutter bound the per-world rule exists for (5.45 a
   * system was the cut that was rejected; 3.17 measured, generate.js). */
  check('tugs exist, and not as clutter (under four a system)', tugs > 0 && tugs / N < 4,
        tugs + ' tugs across ' + tugSystems + ' of ' + N + ' systems');

  /* The capital's size letter is per SHIP. Everywhere else in the game a
   * size is a fact about a class — this is the one exception and it has to
   * actually vary, or the rule it exists for says nothing. */
  var letters = {};
  for (var q = 0; q < 60; q++) {
    var sq = Gen.generateSystem('letters-' + q);
    (sq.patrols || []).forEach(function (x) {
      if (x.kind === 'capital') letters[x.sizeLetter] = (letters[x.sizeLetter] || 0) + 1;
    });
  }
  check('capitals come in more than one size',
        Object.keys(letters).length > 1, JSON.stringify(letters));

  /* Both rescue craft answer a rescue call; neither answers a gunfight. */
  check('a tug is a rescue, not a gun',
        Combat.eligibleResponder({ kind: 'tug' }, Combat.HELP_TENDER) &&
        !Combat.eligibleResponder({ kind: 'tug' }, Combat.HELP_SECURITY));
  check('so is a tender',
        Combat.eligibleResponder({ kind: 'tender' }, Combat.HELP_TENDER) &&
        !Combat.eligibleResponder({ kind: 'tender' }, Combat.HELP_SECURITY));
})();

section('--- who answers sets the rate ---');
(function () {
  var G = makeG();
  G.ship.mass = 120;
  var MID = 43.39e6;            // the measured median distance to a boat

  var tug  = { kind: 'tug',    name: 'Bollard 4', accel: 0.012, faction: 'fed' };
  var navy = { kind: 'tender', name: 'Samaritan', accel: 0.0188, faction: 'fed' };
  var synd = { kind: 'tender', name: 'The Nail',  accel: 0.0188, outlaw: true };
  var boat = { kind: 'tender', name: 'Ashford boat', accel: 0.0188,
               temporary: true, faction: 'fed' };

  var qt = Combat.rescueRate(tug, G, MID);
  var qn = Combat.rescueRate(navy, G, MID);
  var qs = Combat.rescueRate(synd, G, MID);
  var qb = Combat.rescueRate(boat, G, MID);

  check('a navy tender does not bill for a life', qn.free && qn.fee === 0, qn.note);
  check('a harbour tug does', !qt.free && qt.fee > 0, qt.fee + ' cr');
  check('a port boat is a harbour, not a navy',
        qb.operator === 'harbour' && qb.fee > 0, qb.operator + ' ' + qb.fee + ' cr');
  check('and the Syndicate is dearer than the harbour by a wide margin',
        qs.fee > qt.fee * 2, qs.fee + ' vs ' + qt.fee + ' cr');

  /* THE MEASURED SHAPE. Priced on crew hours, so the galactic worst case
   * has to stay inside a few sales rather than becoming a debt that can
   * never clear — the failure a linear distance rate produced. */
  var near = Combat.rescueRate(tug, G, 0).fee;
  var far  = Combat.rescueRate(tug, G, 4778.68e6).fee;
  check('distance costs money', far > near, near + ' cr -> ' + far + ' cr');
  check('but the worst tow in the galaxy is still payable',
        far < 12000, far + ' cr against a 4898 cr median sale');
  /* Sublinear by construction: 100x the distance is 10x the hours. */
  var d1 = Combat.rescueRate(tug, G, 1e6).fee - Combat.RESCUE_CALLOUT;
  var d2 = Combat.rescueRate(tug, G, 100e6).fee - Combat.RESCUE_CALLOUT;
  check('the bill is sublinear in distance, because you pay for hours',
        d2 < d1 * 100, d1 + ' cr at 1 Mkm, ' + d2 + ' cr at 100 Mkm');

  /* "It reads your hold before it quotes." */
  var Gh = makeG();
  Gh.ship.mass = 120;
  Gh.ship.cargo = { ores: 40 };
  var qsLoaded = Combat.rescueRate(synd, Gh, MID);
  check('the Syndicate prices your cargo on the way in',
        qsLoaded.fee > qs.fee && qsLoaded.holdCut > 0,
        'empty ' + qs.fee + ' cr, laden ' + qsLoaded.fee + ' cr');
  check('a harbour does not care what you are carrying',
        Combat.rescueRate(tug, Gh, MID).fee === qt.fee);

  /* Mass matters, because towing a laden freighter is more work. */
  var Gm = makeG(); Gm.ship.mass = 600;
  check('and a heavier ship is a bigger job',
        Combat.rescueRate(tug, Gm, MID).fee > qt.fee);
})();

section('--- a rescue you cannot pay for becomes a lien ---');
(function () {
  var G = makeG();
  check('a fresh career owes nothing', Combat.lienOwed(G) === 0);
  check('and the yard says nothing about it', Combat.lienRefusal(G) === null);

  Combat.addLien(G, 3000, 'Ashford Harbour', 0);
  check('a debt can be put against the hull', Combat.lienOwed(G) === 3000);
  check('debt accumulates rather than replacing itself',
        Combat.addLien(G, 500, 'Ashford Harbour', 0) === 3500);

  /* Doctrine 5: the refusal has to SAY the thing. */
  var why = Combat.lienRefusal(G);
  check('the refusal names the holder and the number',
        !!why && /Ashford Harbour/.test(why) && /3500/.test(why), why);

  /* The yard is shut — to capital fittings, and only those. */
  var shut = Combat.buyEquipment(G, Object.keys(Combat.EQUIPMENT)[0]);
  check('the yard will not fit an encumbered hull',
        !shut.ok && /lien/i.test(shut.why), shut.why);
  var hull = Combat.buyHull(G, 'mule', false);
  check('nor trade her away — that is what makes it a lien',
        !hull.ok && /lien/i.test(hull.why), hull.why);

  /* ...but the way out stays open. A pilot who cannot buy rounds, cannot
   * sell cargo and cannot leave is not in debt, they are in a dead end.
   * The launcher is fitted while the hull is CLEAN, because fitting one is
   * exactly what the lien is supposed to stop. */
  var Gc = makeG();
  Gc.ship.credits = 100000;
  var lch = Combat.buyEquipment(Gc, 'sinklauncher');
  check('(fixture) a clean hull can fit a sink launcher', lch.ok, lch.why || 'ok');
  Combat.addLien(Gc, 3000, 'Ashford Harbour', 0);
  Gc.ship.sinks = 0;
  check('consumables are still sold to you, because surviving pays the debt',
        Combat.buyOutfit(Gc, 'sink', null) > 0);
  check('but the launcher itself would now be refused',
        Combat.buyOutfit(Gc, 'shield', null) === null);

  /* The cut. Measured at 20% of the gross. */
  var G2 = makeG();
  Combat.addLien(G2, 3000, 'Ashford Harbour', 0);
  var take = Combat.lienTake(G2, 4898);
  check('a sale gives up a share of the gross',
        take.taken === Math.round(4898 * Combat.LIEN_CUT),
        take.taken + ' cr of 4898');
  check('and the rest of the debt survives the sale',
        !take.cleared && Combat.lienOwed(G2) === 3000 - take.taken,
        Combat.lienOwed(G2) + ' cr left');

  /* It has to actually end. A cut that can never finish is a wall. */
  var sales = 0;
  while (Combat.lienOwed(G2) > 0 && sales < 100) { Combat.lienTake(G2, 4898); sales++; }
  check('and a median hold clears a 3000 cr debt in a handful of sales',
        Combat.lienOwed(G2) === 0 && sales <= 6, sales + ' sales');
  check('once cleared, the yard opens again', Combat.lienRefusal(G2) === null);

  /* Never takes more than is owed — the overshoot would be the harbour
   * helping itself. */
  var G3 = makeG();
  Combat.addLien(G3, 50, 'Ashford Harbour', 0);
  var small = Combat.lienTake(G3, 100000);
  check('it never collects more than it is owed',
        small.taken === 50 && small.cleared, small.taken + ' cr');

  /* Paying it off directly. */
  var G4 = makeG();
  Combat.addLien(G4, 1000, 'Ashford Harbour', 0);
  G4.ship.credits = 400;
  var part = Combat.payLien(G4, null);
  check('a part payment is accepted, because refusing it helps nobody',
        part.ok && part.paid === 400 && !part.cleared && Combat.lienOwed(G4) === 600);
  G4.ship.credits = 10000;
  var rest = Combat.payLien(G4, null);
  check('and the rest clears it', rest.ok && rest.cleared && Combat.lienOwed(G4) === 0);
  check('paying nothing owed is refused with a reason',
        !Combat.payLien(G4, null).ok && !!Combat.payLien(G4, null).why);
})();

section('--- a transfer, or a tow ---');
(function () {
  /* A system with a port and a boat, and a pilot out of reaction mass. */
  var G = makeG();
  G.ship.thrusterFuel = 0;
  G.ship.mass = 120;
  G.ship.credits = 100000;

  var r = Combat.mayday(G.sys, G, 0, Combat.HELP_TENDER, HOOKS);
  if (!G.rescue) {
    check('(skipped) no boat in this fixture system', true, 'nothing to tow with');
  } else {
    check('a rescue defaults to the hose, not the cable',
          G.rescue.service !== 'tow');

    var opts = Combat.towOptions(G.sys, G, 0);
    check('every port in the system is a destination with a price on it',
          opts.length > 0 && opts.every(function (o) {
            return o.name && o.fee >= 0 && o.seconds > 0;
          }), opts.length + ' ports quoted');
    check('and the list is ordered by what it costs',
          opts.every(function (o, i) { return !i || opts[i - 1].fee <= o.fee; }));

    /* A tow is a bigger job than a hose, so it costs more. If it did not,
     * the transfer would have no reason to exist. */
    var hose = G.rescue.fee;
    var far = opts[opts.length - 1];
    check('a tow costs more than a top-up',
          far.free || far.fee > hose, hose + ' cr hose vs ' + far.fee + ' cr tow');

    var tr = Combat.requestTow(G.sys, G, 0, opts[0].port, HOOKS);
    check('a tow can be agreed while the boat is still inbound', tr.ok, tr.why);
    check('and the quote is fixed at that moment',
          G.rescue.service === 'tow' && G.rescue.dest === opts[0].port &&
          G.rescue.fee === opts[0].fee);
    check('a port that does not exist is refused with a reason',
          !Combat.requestTow(G.sys, G, 0, 'nowhere', HOOKS).ok);

    var cx = Combat.cancelTow(G, HOOKS);
    check('and you can change your mind back to the hose',
          cx.ok && G.rescue.service === 'transfer' && G.rescue.fee === hose);
  }

  /* No rescue, no tow. The tow is a thing you agree with a crew. */
  var G2 = makeG();
  var nope = Combat.requestTow(G2.sys, G2, 0, 'anything', HOOKS);
  check('you cannot be towed by nobody', !nope.ok && /mayday/i.test(nope.why), nope.why);
})();

section('--- the cable itself ---');
(function () {
  var G = makeG();
  var port = (G.sys.ports || [])[0];
  if (!port) {
    check('(skipped) no port in this fixture system', true, '');
    return;
  }

  G.ship.thrusterFuel = 0;
  var before = V.clone(G.ship.pos);
  var ok = Sim.beginTow(G.ship, port, G.sys, 0, 3600);
  check('a tow can be started', ok && Sim.towActive(G.ship));

  /* IT IS A CARRY, NOT A FLIGHT. The hull must not be burning its own
   * (nonexistent) reaction mass to get there. */
  check('and the hull is not flying itself',
        V.len(G.ship.thrust || V.zero()) < 1e-9 && !(G.ship.throttle > 0));

  /* Starts and ends at rest relative to the destination, which is what the
   * smoothstep is for — a linear tow snaps to speed and stops dead. */
  var atStart = V.len(V.sub(G.ship.vel, Sim.bodyState(port, G.sys, 0).vel));
  Sim.stepTow(G.ship, G.sys, 1);
  var early = V.len(V.sub(G.ship.vel, Sim.bodyState(port, G.sys, 1).vel));
  Sim.stepTow(G.ship, G.sys, 1800);
  var mid = V.len(V.sub(G.ship.vel, Sim.bodyState(port, G.sys, 1800).vel));
  check('the cable comes taut rather than snapping',
        early < mid, early.toFixed(4) + ' km/s at 1s vs ' + mid.toFixed(3) + ' at halfway');

  /* It actually gets there. PROGRESS is what has to be monotonic, not
   * range: the destination is in orbit, so while the tug is still winding
   * up the port can be swinging away faster than the cable is closing, and
   * raw distance genuinely goes up for a while. Measured on this fixture,
   * 22 of 61 sampled steps — which looked like a bug and is simply what
   * hauling something toward a moving target looks like. The invariants
   * worth defending are that the progress parameter never goes backwards
   * and that the trip ends enormously closer than it started. */
  var d0 = V.dist(G.ship.pos, Sim.bodyState(port, G.sys, 0).pos);
  var lastU = -1, regress = 0, steps = 0, done = null;
  for (var t = 0; t <= 3600; t += 60) {
    var st = Sim.stepTow(G.ship, G.sys, t);
    if (!st) break;
    if (!st.done && st.progress < lastU - 1e-9) regress++;
    if (!st.done) lastU = st.progress;
    steps++;
    if (st.done) { done = st; break; }
  }
  check('the tow never goes backwards along its own run',
        regress === 0, regress + ' of ' + steps + ' steps regressed');
  var dEnd = V.dist(G.ship.pos, Sim.bodyState(port, G.sys, 3600).pos);
  check('and it ends vastly closer than it began',
        dEnd < d0 * 0.01, Math.round(d0) + ' km -> ' + Math.round(dEnd) + ' km');

  /* THE HANDOFF. The tow does not re-implement docking; it hands the hull
   * to the arrival rail, which is the tested path. */
  var landedSomehow = G.ship.docked === port.id || Sim.arrivalActive(G.ship);
  check('and ends by handing off to the arrival, not by teleporting you in',
        !!done && done.done && landedSomehow,
        G.ship.docked ? 'docked' : Sim.arrivalActive(G.ship) ? 'on the arrival rail' : 'neither');
  check('the tow is over once it has handed off', !Sim.towActive(G.ship));

  /* A tow does NOT refuel you — that is the service you did not buy. */
  check('a tow leaves your tanks where they were',
        !(G.ship.thrusterFuel > 0.001),
        'arriving dry at a port, where fuel is free anyway');

  /* The destination moving is the normal case, not the exception. */
  var G3 = makeG();
  Sim.beginTow(G3.ship, port, G3.sys, 0, 3600);
  var p0 = Sim.bodyState(port, G3.sys, 0).pos;
  var p1 = Sim.bodyState(port, G3.sys, 3600).pos;
  check('(fixture) the destination is in orbit, so it moves while you are hauled',
        V.dist(p0, p1) > 1);
  Sim.stepTow(G3.ship, G3.sys, 3600);
  check('and the tow follows the port rather than the point it used to be at',
        V.dist(G3.ship.pos, p1) < V.dist(G3.ship.pos, p0) || G3.ship.docked === port.id);

  /* A tow whose destination vanished is dropped, not ridden to nowhere. */
  var G4 = makeG();
  Sim.beginTow(G4.ship, port, G4.sys, 0, 3600);
  G4.sys = { byId: {}, bodies: G4.sys.bodies, ports: [], seed: G4.sys.seed };
  check('a tow to a port that stopped existing is abandoned',
        Sim.stepTow(G4.ship, G4.sys, 10) === null && !Sim.towActive(G4.ship));
})();

section('--- a ship on a cable is already being helped ---');
(function () {
  /* The bug this exists to catch: a tow deliberately does not refuel you,
   * so `stranded` stays true for the whole crossing. Without a guard,
   * updateRescue calls a fresh boat every frame, forever. */
  var G = makeG();
  var port = (G.sys.ports || [])[0];
  if (!port) { check('(skipped) no port in fixture', true, ''); return; }
  G.ship.thrusterFuel = 0;
  Sim.beginTow(G.ship, port, G.sys, 0, 3600);
  check('(fixture) a ship under tow still reads as out of reaction mass',
        Combat.stranded ? Combat.stranded(G) : true);
  Combat.updateRescue(G.sys, G, 10, 0.1, HOOKS);
  check('but no second boat is called for the same emergency',
        !G.rescue, G.rescue ? 'a second rescue was started' : 'none');
})();

section('--- answering somebody else (dormant until Phase 9) ---');
(function () {
  /* Nothing in this build can attack an NPC — damageNpc has no caller but
   * the player's own guns — so no third-party victim exists to rescue.
   * Tested directly so the reward path is not invented in a hurry the day
   * pirates start hunting traders. */
  var G = makeG();
  var victim = fakeVictim(G, { kind: 'trader', cls: 'freighter', range: 5,
                               name: 'Halcyon Packet', faction: 'testfac' });
  var call = Combat.broadcastDistress(G.sys, G, 0, victim, 'assault', HOOKS);
  G.standing.testfac = 0;

  var far = Combat.answerDistress(G.sys, G, 0,
    { name: 'x', pos: { x: 9e9, y: 0, z: 0 }, faction: 'testfac' }, HOOKS);
  check('you cannot answer a call you are nowhere near', !far.ok, far.why);

  var res = Combat.answerDistress(G.sys, G, 0, call, HOOKS);
  check('answering credits standing with the victim\'s flag',
        res.ok && G.standing.testfac === Combat.RESCUE_STANDING,
        String(G.standing.testfac));
  check('and the ship you saved will speak for you', !!victim.vouchesFor);
  check('a call cannot be answered twice',
        !Combat.answerDistress(G.sys, G, 0, call, HOOKS).ok);
  check('and your own mayday is not something you answer',
        !Combat.answerDistress(G.sys, G, 0, { mine: true }, HOOKS).ok);
})();

section('--- merchantmen shoot back, shuttles do not ---');
(function () {
  check('a freighter counts as armed', Combat.isArmedNpc({ cls: 'freighter' }));
  check('a tanker counts as armed', Combat.isArmedNpc({ cls: 'tanker' }));
  check('a shuttle does not', !Combat.isArmedNpc({ cls: 'shuttle' }));

  check('a trader gun is feeble next to a warship gun',
        Combat.TRADER_GUN.dmg < Combat.NPC_GUN.dmg / 2 &&
        Combat.TRADER_GUN.range < Combat.NPC_GUN.range,
        Combat.TRADER_GUN.dmg + ' dmg vs ' + Combat.NPC_GUN.dmg);

  check('but a merchantman calls for help in half the time',
        Combat.distressDelayFor({ kind: 'trader' }) <
        Combat.distressDelayFor({ kind: 'police' }),
        Combat.distressDelayFor({ kind: 'trader' }) + 's vs ' +
        Combat.distressDelayFor({ kind: 'police' }) + 's');

  /* Being shot at makes a freighter defend itself without making it a
   * hunter — it fires while it runs, and it still runs. */
  var G = makeG();
  var victim = fakeVictim(G, { kind: 'trader', cls: 'freighter', range: 5 });
  Combat.damageNpc(G.sys, G, victim, 4, 0, HOOKS);
  check('a hit freighter defends itself', victim.defending === true);
  check('but does not turn into a hunter',
        !victim.hostileToPlayer && victim.mode === 'breakoff');

  var G2 = makeG();
  var pod = fakeVictim(G2, { kind: 'trader', cls: 'shuttle', range: 5 });
  Combat.damageNpc(G2.sys, G2, pod, 4, 0, HOOKS);
  check('a shuttle has nothing to defend itself with', !pod.defending);

  /* The rescue tender is the other unarmed hull, and the only one whose
   * protection is entirely legal rather than physical. */
  check('a tender is unarmed too', !Combat.isArmedNpc({ cls: 'tender' }));
  check('and killing one costs more than killing a patrol cutter',
        Combat.BOUNTY.killTender > Combat.BOUNTY.killPolice,
        Combat.BOUNTY.killTender + ' vs ' + Combat.BOUNTY.killPolice);
})();

section('--- slots, power and mass ---');
(function () {
  var G = makeG();
  var s = G.ship;

  /* Eight in four since 2026-10-19: the drive bay, which holds the cruise
   * drive (see test/cruisedrive.test.js) and comes last so no older key
   * moved. */
  /* Nine since 2026-11-09: the slipspace bay after the drive bay, for
   * the same reason (combat.js THE SLIPSPACE BAY). */
  /* Ten since 2026-11-13: a third utility slot (Astra, "increase the number
   * of accessory slots in all the ships after the addition of these new
   * gameplay modes" - the gravimeter made survey + magnetometer + gravimeter
   * a three-slot kit that did not fit on the starter).
   *
   * WRITTEN AGAINST THE INVARIANT, NOT THE INDICES. What matters is that the
   * drive bay and then the slipspace bay come LAST, so no older key moves
   * when a slot is added in front of them - which is exactly what just
   * happened, and the old form of this check failed for it by asserting
   * positions 7 and 8 rather than "the last two". The counts come off the
   * hull's own table, so a hull retune cannot leave this test lying. */
  (function () {
    var keys = Combat.slotKeys(s);
    var hull = Combat.HULLS[s.hullId] || Combat.HULLS.talon;
    var want = hull.slots || {};
    function n(t) { return keys.filter(function (k) { return Combat.slotType(k) === t; }).length; }
    check('the drive bay and then the slipspace bay are the last two slots',
          keys[keys.length - 2] === 'drive0' && keys[keys.length - 1] === 'core0',
          keys.join(','));
    check('a Talon has every slot her hull table says she has',
          n('hardpoint') === (want.hardpoint || 0) &&
          n('utility') === (want.utility || 0) &&
          n('internal') === (want.internal || 0) &&
          keys.length === (want.hardpoint || 0) + (want.utility || 0) + (want.internal || 0) + 2,
          n('hardpoint') + ' hard, ' + n('utility') + ' util, ' + n('internal') +
          ' int, ' + keys.length + ' in all');
  })();

  var sum = Combat.fitSummary(s);
  check('the starting fit draws its listed power',
        Math.abs(sum.powerUsed - Combat.GUNS.phpulse.power) < 1e-9 &&
        sum.powerCap === 9.0, sum.powerUsed + ' / ' + sum.powerCap);

  /* The headline refusal: 13 MW will not run on a 9 MW hull. */
  var no = Combat.canFit(s, 'mubeam');
  check('a Class 3 beam will not fit a Talon at any price', !no.ok, no.why);
  check('and it says why, in words', /MW/.test(no.why || ''), no.why);

  /* A Peregrine can carry one — but only by itself. 13 MW of the hull's 14
   * leaves no room even for the Class 1 pulse it flew in with, which is a
   * sharper statement of the tradeoff than the design went looking for. */
  var K = makeG();
  K.ship.credits = 500000;
  buyBare(K, 'peregrine');
  check('a Peregrine cannot run a Class 3 beam alongside its starter gun',
        !Combat.canFit(K.ship, 'mubeam').ok);
  Combat.sellFitted(K, 'hardpoint0');
  var yes = Combat.canFit(K.ship, 'mubeam');
  check('but can carry one on a bare hull', yes.ok, yes.why || '');
  if (yes.ok) {
    Combat.fitItem(K.ship, 'mubeam', yes.key);
    var ksum = Combat.fitSummary(K.ship);
    var shield = Combat.canFit(K.ship, 'shield');
    check('and then has no power left for a shield — the glass cannon is arithmetic',
          !shield.ok, ksum.powerUsed + ' / ' + ksum.powerCap + '  ' + (shield.why || ''));
  }

  /* Swapping a gun is judged on the swap, not on the pair. */
  var S = makeG();
  var swap = Combat.canFit(S.ship, 'c2beam', 'hardpoint0');
  check('replacing a gun is costed against the slot it empties', swap.ok, swap.why || '');

  /* One of a thing that only works once. */
  var U = makeG();
  U.ship.credits = 100000;
  Combat.fitItem(U.ship, 'shield', 'internal0');
  var dup = Combat.canFit(U.ship, 'shield', 'internal1');
  check('a second shield generator is refused rather than silently useless',
        !dup.ok, dup.why);
  Combat.fitItem(U.ship, 'reactor1', 'internal1');
  var dupR = Combat.canFit(U.ship, 'reactor2', 'internal2');
  check('and only one reactor of any tier', !dupR.ok, dupR.why);

  /* Reactors: megawatts bought with tonnes, which is what finally makes the
   * mass budget the binding constraint instead of a decoration. */
  var Rk = makeG();
  Rk.ship.credits = 500000;
  buyBare(Rk, 'peregrine');
  Combat.sellFitted(Rk, 'hardpoint0');
  /* The cargo scoop comes off too, and that is the point rather than a
   * workaround. A Class 3 beam (9 t), a Mk II reactor (9 t) and a shield
   * (4 t) come to EXACTLY the Peregrine's 22 t budget, so the one tonne of
   * scoop every ship now leaves the yard with is the difference between
   * this build existing and not. A glass cannon does not stop to pick
   * things up, and the budget says so without anyone writing a rule. */
  var scoopSlot = Combat.fittedList(Rk.ship).filter(function (f) {
    return f.item.kind === 'scoop';
  })[0];
  if (scoopSlot) Combat.sellFitted(Rk, scoopSlot.key);
  check('the glass cannon has no room for a scoop', !Combat.hasScoop(Rk.ship));
  Combat.fitItem(Rk.ship, 'mubeam');
  check('a bare Peregrine cannot add a shield to a Class 3 beam',
        !Combat.canFit(Rk.ship, 'shield').ok);
  var rfit = Combat.fitItem(Rk.ship, 'reactor2');
  check('a Mk II reactor fits and raises the ceiling', rfit.ok,
        Combat.fitSummary(Rk.ship).powerCap + ' MW');
  check('which is exactly what the shield needed',
        Combat.canFit(Rk.ship, 'shield').ok);
  Combat.fitItem(Rk.ship, 'shield');
  var rsum = Combat.fitSummary(Rk.ship);
  check('and now MASS is what stops the next thing, not power',
        rsum.powerFree > 0 && !Combat.canFit(Rk.ship, 'reactor3').ok,
        rsum.massUsed + 't / ' + rsum.massCap + 't, ' +
        rsum.powerUsed + ' / ' + rsum.powerCap + ' MW');

  /* Pulling a reactor takes its megawatts back out with it. */
  var cap0 = Combat.fitSummary(Rk.ship).powerCap;
  Combat.unfitItem(Rk.ship, rfit.key);
  check('removing a reactor lowers the ceiling again',
        Combat.fitSummary(Rk.ship).powerCap === cap0 - Combat.MODULES.reactor2.powerBonus);

  // Selling gives back less than you paid, and empties the slot.
  var R = makeG();
  var cash = R.ship.credits;
  var got = Combat.sellFitted(R, 'hardpoint0');
  check('selling a fitting refunds part of list and clears the slot',
        got === Math.round(Combat.GUNS.phpulse.price * Combat.RESALE) &&
        R.ship.credits === cash + got && !R.ship.fit.hardpoint0 && !R.ship.gun,
        String(got));
})();

section('--- the legacy mirror stays in step ---');
(function () {
  var G = makeG();
  G.ship.credits = 100000;
  Combat.buyOutfit(G, 'shield', 'shield');
  check('fitting a shield sets the old field and charges it',
        G.ship.shield === 'shield' && G.ship.shieldHp === Combat.MODULES.shield.cap);
  Combat.unfitItem(G.ship, 'internal0');
  check('removing it clears the old field and the charge',
        !G.ship.shield && G.ship.shieldHp === 0);

  Combat.fitItem(G.ship, 'heatshield');
  check('the heat shield still reports its shed rate the old way',
        G.ship.heatshield === 'heatshield' &&
        G.ship.heatShed === Combat.MODULES.heatshield.shed);
})();

section('--- migrating a career that predates slots ---');
(function () {
  var G = makeG();
  var s = G.ship;
  // A save blob from before any of this existed.
  s.fit = null;
  s.gun = 'beam'; s.turret = 'turret'; s.shield = 'shield';
  s.heatshield = null; s.shieldHp = 12;
  Combat.migrateFit(s);

  check('the old beam becomes the Class 2 intermittent',
        s.fit.hardpoint0 === 'piint' && s.gun === 'piint', JSON.stringify(s.fit));
  check('the turret lands in a utility slot',
        s.fit.utility0 === 'turret' && s.turret === 'turret');
  check('the shield survives the move', s.shield === 'shield');
  /* Four, not three: the gun, turret and shield the legacy fields named,
   * plus the cargo scoop migrateFit issues to any ship that has never had a
   * fit map. Catching cargo used to be a property of having a hold and is
   * now a fitting, so a career that predates slots is handed the thing it
   * has always been able to do rather than quietly losing it. */
  /* And five since the cruise drive: every hull's standard Class 1. */
  /* And six since the slipspace bay (2026-11-09): her size's drive. */
  check('nothing was silently confiscated, and the scoop and drives were issued',
        Combat.fittedList(s).length === 6 && s.fit.drive0 === 'cruise1' && s.fit.core0 === 'slipdriveI' &&
        Combat.hasScoop(s), JSON.stringify(s.fit));

  // Idempotent: migrating an already-migrated ship changes nothing.
  var before = JSON.stringify(s.fit);
  Combat.migrateFit(s);
  check('migrating twice is a no-op', JSON.stringify(s.fit) === before);
})();

section('--- scanners ---');
(function () {
  var G = makeG();
  var s = G.ship;
  s.credits = 100000;
  var prey = fakeVictim(G, { kind: 'pirate', cls: 'pirate', range: 4 });

  /* Nothing fitted reads as NOTHING, not as zeroes — "no scanner" and "an
   * undamaged ship" must never look the same on the instrument. */
  check('with no scanner there is no reading',
        Combat.scanLevel(s) === 0 && Combat.scanShip(s, prey) === null);

  Combat.fitItem(s, 'hullscan');
  var r1 = Combat.scanShip(s, prey);
  check('a hull scanner reads a fraction', !!r1 && r1.level === 1 &&
        r1.hullFrac === 1, r1 && r1.hullFrac);
  check('and deliberately not the numbers',
        r1.hullHp === undefined && r1.hullMax === undefined);

  /* Asking settles the lazy hull, which is safe because npcHull is a pure
   * function of the class — looking cannot change what it is made of. */
  check('scanning assigned the hull it was always going to have',
        prey.hullMax === Combat.npcHull(prey) || prey.hullMax > 0,
        String(prey.hullMax));

  Combat.damageNpc(G.sys, G, prey, prey.hullMax * 0.5, G.t, HOOKS);
  var r2 = Combat.scanShip(s, prey);
  check('a hurt ship reads hurt', r2.hullFrac < 1 && r2.hullFrac > 0,
        r2.hullFrac.toFixed(2));

  /* One scanner at a time: they answer the same question, so two of them
   * is two utility slots spent to learn one thing. */
  var both = Combat.canFit(s, 'combatscan');
  check('the two scanners will not both fit', !both.ok, both.why);

  Combat.sellFitted(G, Combat.fittedList(s).filter(function (e) {
    return e.item.kind === 'scanner';
  })[0].key);
  Combat.fitItem(s, 'combatscan');
  var r3 = Combat.scanShip(s, prey);
  check('the combat scanner reads the numbers', r3.level === 2 &&
        r3.hullMax > 0 && typeof r3.hullHp === 'number',
        r3.hullHp.toFixed(0) + ' / ' + r3.hullMax);
  check('and reports the shield as well',
        typeof r3.shieldMax === 'number' && typeof r3.shieldHp === 'number',
        r3.shieldHp + ' / ' + r3.shieldMax);
})();

section('--- heat sinks ---');
(function () {
  var G = makeG();
  var s = G.ship;
  s.credits = 100000;
  G.t = 0;

  check('no launcher, no sinks', Combat.sinkRackSize(s) === 0 &&
        Combat.armSink(G, 0, HOOKS) === false);

  Combat.fitItem(s, 'sinklauncher');
  check('the launcher fits a utility slot',
        Combat.sinkRackSize(s) === Combat.MODULES.sinklauncher.rack);
  check('an empty rack still will not arm', Combat.armSink(G, 0, HOOKS) === false);

  for (var i = 0; i < 5; i++) Combat.buyOutfit(G, 'sink', null);
  check('the rack fills to its size and stops', s.sinks === 3, String(s.sinks));

  /* The bank: stored heat straight out of the hull on activation. */
  s.heat = 90;
  check('arming works', Combat.armSink(G, 0, HOOKS) === true);
  check('and banks stored heat up to its limit',
        Math.abs(s.heat - (90 - Combat.SINK.bank)) < 1e-9, String(s.heat));
  check('a charge was spent', s.sinks === 2);

  /* The fraction: the clock slows, it does not stop. */
  s.heat = 0;
  var through = Combat.addHeat(G, 100);
  check('a live sink takes its share and lets the rest through',
        Math.abs(through - 35) < 1e-9 && Math.abs(s.heat - 35) < 1e-9,
        through + ' units reached the hull');

  /* It expires, ejects, and leaves something behind. */
  Combat.updateSink(G, 7, HOOKS);
  check('it ejects when its time is up', !G.sink);
  check('and leaves a hot object where you were',
        (G.sinkEjections || []).length === 1 &&
        G.sinkEjections[0].heat > 0, JSON.stringify((G.sinkEjections || [])[0] || {}).slice(0, 60));

  check('heat goes straight to the hull once it is gone',
        Combat.addHeat(G, 10) === 10);

  check('the launcher will not re-arm inside its cooldown',
        Combat.armSink(G, 8, HOOKS) === false);
  check('but will once it has cycled', Combat.armSink(G, 16, HOOKS) === true);

  /* Capacity, not just the timer, ends it. */
  var H = makeG();
  H.ship.credits = 100000;
  Combat.fitItem(H.ship, 'sinklauncher');
  Combat.buyOutfit(H, 'sink', null);
  Combat.armSink(H, 0, HOOKS);
  Combat.addHeat(H, 10000);
  Combat.updateSink(H, 0.1, HOOKS);
  check('a sink that fills up ejects early, before its timer',
        !H.sink && H.sinkEjections.length === 1,
        'held ' + Math.round(H.sinkEjections[0].heat));
  check('and it never holds more than its capacity',
        H.sinkEjections[0].heat <= Combat.SINK.capacity + 1e-9);
})();

section('--- the yard has something to say ---');
(function () {
  var missing = [];
  for (var id in Combat.EQUIPMENT) {
    if (!Combat.EQUIPMENT[id].pitch) missing.push(id);
  }
  check('every catalogue item has a sales pitch', missing.length === 0,
        missing.join(','));
  check('consumables have one too',
        !!Combat.MISSILES.hawk.pitch && !!Combat.SINK.pitch);
})();

section('--- what a port will sell you ---');
(function () {
  var G = makeG();
  /* The first port that is not a fleet carrier (whose armoury waives the
   * development gate by design): since stars stage 2 kawartha's first port
   * is the carrier FNS Sovereign. */
  var port = (G.sys.ports || []).filter(function (p) { return !Combat.fleetPort(p); })[0];
  if (!port) { check('a port exists to shop at', false); return; }
  var fac = port.faction || 'civil';

  function find(list, id) {
    return list.filter(function (e) { return e.item.id === id; })[0] || null;
  }

  /* Development gates what is on the shelf at all. */
  port.market = port.market || {};
  port.market.dev = 0.10;
  var poor = Combat.stockAt(G, port);
  check('a frontier port does not stock the heavy classes',
        !find(poor, 'mubeam') && !find(poor, 'c2beam'),
        poor.length + ' lines');
  check('but it will sell you a Class 1', !!find(poor, 'phpulse'));

  /* Standing gates access to what IS on the shelf. */
  port.market.dev = 0.90;
  G.standing[fac] = 0;
  var rich = Combat.stockAt(G, port);
  var c3 = find(rich, 'mubeam');
  check('a developed port stocks Class 3', !!c3);
  check('but will not sell it to a stranger', c3 && !c3.available, c3 && c3.why);
  check('and says what would change that', c3 && /standing/i.test(c3.why || ''), c3 && c3.why);

  G.standing[fac] = 40;
  var friendly = Combat.stockAt(G, port);
  check('a friend can buy it', find(friendly, 'mubeam').available);

  /* And being wanted closes the weapon counter, but not the whole shop. */
  G.wanted[fac] = Combat.WANTED_HUNT + 100;
  var hot = Combat.stockAt(G, port);
  check('a wanted pilot is not sold guns', !find(hot, 'phpulse').available,
        find(hot, 'phpulse').why);
  check('nor a turret', !find(hot, 'turret').available);
  check('but can still buy a reactor — it is not a weapon',
        find(hot, 'reactor1').available);
})();

section('--- buying hulls ---');
(function () {
  var G = makeG();
  G.ship.credits = 200000;
  var before = G.ship.credits;
  var r = Combat.buyHull(G, 'mule');
  /* Plus her default outfit, at nine tenths: buy = outfitted. */
  var outfitCost = (r.outfit || []).reduce(function (n, id) {
    return n + Math.round(Combat.EQUIPMENT[id].price * 0.9); }, 0);
  var expected = Combat.HULLS.mule.price - Math.round(Combat.HULLS.talon.price * 0.7) + outfitCost;
  check('the trade-in maths is honest', r.ok && before - G.ship.credits === expected,
        (before - G.ship.credits) + ' vs ' + expected);
  check('the new hull is whole and fitted numbers moved over',
        G.ship.hullMax === Combat.HULLS.mule.hullMax &&
        G.ship.hullHp === Combat.HULLS.mule.hullMax &&
        G.ship.cargoCap === 160 && G.ship.hullId === 'mule');

  G.ship.cargo = { grain: 150 };
  Sim.refreshShip(G.ship);
  var r2 = Combat.buyHull(G, 'dart');
  check('a hull too small for your cargo is refused, not stranded',
        !r2.ok && G.ship.hullId === 'mule', r2.why);
})();

section('--- shooting things ---');
(function () {
  var G = makeG();
  var victim = fakeVictim(G, { range: 5 });
  // Point the nose straight at it.
  G.ship.fwd = V.norm(V.sub(victim.live.pos, G.ship.pos));

  Combat.fireGun(G.sys, G, G.t, HOOKS);
  check('a gun fired down the throat connects',
        victim.hullHp !== undefined && victim.hullHp < victim.hullMax,
        victim.hullHp + ' / ' + (victim.hullMax || '?'));
  check('an unarmed trader runs rather than fights', victim.mode === 'breakoff');
  check('and the beam was drawn', G.beams.length > 0);

  /* Cooldowns are per SLOT since fire groups landed — one gun in a group is
   * no longer one gun on the ship, so there is no single ship-wide clock to
   * zero. G.gunCool is keyed by slot key. */
  G.gunCool = {};
  G.ship.fwd = V.norm({ x: 0, y: 0, z: 1 });   // now aim at nothing
  var hp = victim.hullHp;
  Combat.fireGun(G.sys, G, G.t, HOOKS);
  check('a gun fired at empty sky hits empty sky', victim.hullHp === hp);

  /* Closer than the fleeing trader, because both test dummies sit on the
   * same bearing and the gun rightly hits the nearest thing in the cone. */
  var cop = fakeVictim(G, { kind: 'police', cls: 'police', range: 3, faction: 'lawfac' });
  G.gunCool = {};
  G.ship.fwd = V.norm(V.sub(cop.live.pos, G.ship.pos));
  Combat.fireGun(G.sys, G, G.t, HOOKS);
  check('an armed ship shot at turns and fights',
        cop.hostileToPlayer === true && cop.mode === 'attack');
})();

section('--- fire groups ---');
(function () {
  var G = makeG();
  G.ship.credits = 200000;
  buyBare(G, 'peregrine');            // three hardpoints to play with
  Combat.buyEquipment(G, 'phbeam', 'hardpoint1');

  check('a fresh ship puts everything on the primary trigger',
        Combat.gunsInGroup(G.ship, 'a').length === 2 &&
        Combat.gunsInGroup(G.ship, 'b').length === 0);

  var said = null;
  var LOUD = { say: function (m) { said = m; }, sound: function () {} };
  check('an empty group fires nothing',
        Combat.fireGroup(G.sys, G, G.t, 'b', LOUD) === 0);
  /* Refusals carry reasons: a trigger that silently does nothing is
   * indistinguishable from a broken trigger. */
  check('and says why, rather than doing nothing quietly',
        !!said && said.indexOf('group B') >= 0, said);

  Combat.toggleGroup(G.ship, 'hardpoint1');
  check('moving a gun moves it out of the other group',
        Combat.groupOf(G.ship, 'hardpoint1') === 'b' &&
        Combat.gunsInGroup(G.ship, 'a').length === 1 &&
        Combat.gunsInGroup(G.ship, 'b').length === 1);

  /* Two guns in one group are two triggers pulled at once, not one gun
   * firing twice as fast — so the cooldowns have to be per SLOT. Sharing
   * one would have made the second gun do nothing at all. */
  var pair = makeG();
  pair.ship.credits = 200000;
  buyBare(pair, 'peregrine');
  Combat.buyEquipment(pair, 'phpulse', 'hardpoint1');
  var prey = fakeVictim(pair, { range: 2 });
  pair.ship.fwd = V.norm(V.sub(prey.live.pos, pair.ship.pos));
  var fired = Combat.fireGroup(pair.sys, pair, pair.t, 'a', HOOKS);
  check('both guns in a group fire on the same trigger pull', fired === 2,
        fired + ' of 2');
  check('and each drew its own beam', pair.beams.length === 2);
  check('a second pull inside the cooldown fires nothing',
        Combat.fireGroup(pair.sys, pair, pair.t + 0.01, 'a', HOOKS) === 0);
  check('and it fires again once the cooldown has run',
        Combat.fireGroup(pair.sys, pair, pair.t + 1.0, 'a', HOOKS) === 2);

  /* A Peregrine's hardpoint2 is not a Talon's, so a group assignment keyed by
   * slot has to travel with the gear when the hull changes under it. */
  var swap = makeG();
  swap.ship.credits = 200000;
  buyBare(swap, 'peregrine');
  Combat.buyEquipment(swap, 'phbeam', 'hardpoint1');
  Combat.setGroup(swap.ship, 'hardpoint1', 'b');
  buyBare(swap, 'talon');
  check('a gun keeps its trigger across a hull change',
        Combat.gunsInGroup(swap.ship, 'b').length === 1 &&
        Combat.gunsInGroup(swap.ship, 'b')[0].item.id === 'phbeam',
        JSON.stringify(swap.ship.groups));
})();

section('--- beams heat your own hull ---');
(function () {
  /* The heat sink was built, tested and completely inert: nothing in the
   * game generated weapon heat for it to absorb. These are the tests that
   * say it is switched on. */
  var G = makeG();
  G.ship.credits = 200000;
  Combat.buyEquipment(G, 'phbeam', 'hardpoint0');   // 12 heat/s, 0.12 s cycle
  var beam = Combat.GUNS.phbeam;
  G.ship.heat = 0;

  Combat.fireGroup(G.sys, G, G.t, 'a', HOOKS);
  var perShot = beam.heat * beam.cooldown;
  check('a shot puts its own waste heat into the hull',
        Math.abs(G.ship.heat - perShot) < 1e-9,
        G.ship.heat.toFixed(3) + ' vs ' + perShot.toFixed(3));

  /* Held down, a weapon should cost exactly its catalogue figure per second
   * — that is the whole reason one shot is worth heat x cooldown rather
   * than a second number kept in step by hand. */
  var t = G.t, shots = 0;
  G.ship.heat = 0;
  for (var i = 0; i < 200; i++) {
    t += 0.01;
    if (Combat.fireGroup(G.sys, G, t, 'a', HOOKS)) shots++;
  }
  var rate = G.ship.heat / 2.0;          // two seconds of trigger
  check('and held down it costs its catalogue rate per second',
        Math.abs(rate - beam.heat) < beam.heat * 0.06,
        rate.toFixed(1) + ' /s vs catalogue ' + beam.heat + ' /s');

  // A live sink takes its share of it, through addHeat, with no special case.
  var S = makeG();
  S.ship.credits = 200000;
  Combat.buyEquipment(S, 'phbeam', 'hardpoint0');
  Combat.buyEquipment(S, 'sinklauncher');
  Combat.buyOutfit(S, 'sink', null);
  S.ship.heat = 0;
  Combat.armSink(S, 0, HOOKS);
  Combat.fireGroup(S.sys, S, 0, 'a', HOOKS);
  check('a live sink takes its cut of weapon heat too',
        S.ship.heat < perShot - 1e-9 && S.sink.held > 0,
        'hull ' + S.ship.heat.toFixed(3) + ', sink ' + S.sink.held.toFixed(3));
})();

section('--- a hold is a function of the ship that carries it ---');
(function () {
  /* The doctrine this fixes: killNpc used to invent a pirate's cargo with
   * bare Math.random(), so the same wreck on the same seed threw different
   * goods every time — and robbing one alive could disagree with killing
   * it about what it had been carrying. */
  var G = makeG();
  var a = { id: 'n7', kind: 'pirate', name: 'The Test' };
  var b = { id: 'n7', kind: 'pirate', name: 'The Test' };
  var m1 = Combat.manifestFor(G.sys, a);
  var m2 = Combat.manifestFor(G.sys, b);
  check('the same ship in the same system carries the same hold',
        JSON.stringify(m1) === JSON.stringify(m2), JSON.stringify(m1));

  var other = { id: 'n8', kind: 'pirate', name: 'The Other' };
  var m3 = Combat.manifestFor(G.sys, other);
  check('a different ship does not', JSON.stringify(m3) !== JSON.stringify(m1),
        JSON.stringify(m3));

  /* Salted with the system seed, because buildPatrols numbers its specs
   * n0, n1, n2... PER SYSTEM: unsalted, every system's n7 would be
   * carrying the identical crate. */
  var far = { bodies: [], seed: 'somewhere-else', traffic: G.sys.traffic };
  var m4 = Combat.manifestFor(far, { id: 'n7', kind: 'pirate' });
  check('and the same id in another system carries something else',
        JSON.stringify(m4) !== JSON.stringify(m1), JSON.stringify(m4));

  check('the hold is real cargo, in real tonnes',
        m1.length > 0 && typeof m1[0].cid === 'string' && m1[0].tonnes > 0);

  /* Derived once, then owned: the moment anything reads a hold it becomes
   * stored state, because the player is about to take things out of it. */
  check('reading a hold stores it on the ship', a.manifest === m1);
  a.manifest = [{ cid: 'grain', tonnes: 1 }];
  check('and a stored hold wins over the hash',
        Combat.manifestFor(G.sys, a)[0].cid === 'grain');

  // Loot is drawn from what actually flies here, not a global table.
  var flown = {};
  (G.sys.traffic || []).forEach(function (r) {
    (r.out || []).concat(r.back || []).forEach(function (l) { flown[l.cid] = true; });
  });
  var local = Combat.manifestFor(G.sys, { id: 'n99', kind: 'pirate' });
  check('and it is something that actually flies in this system',
        !!flown[local[0].cid], local[0].cid);

  /* Robbery and death read one hold. Before this they read two, because
   * only the death path ever invented one. */
  var R = makeG();
  var pirate = fakeVictim(R, { kind: 'pirate', cls: 'pirate', range: 3,
                               manifest: [] });
  pirate.id = 'n42';
  var robbed = Combat.manifestFor(R.sys, pirate);
  var killed = Combat.manifestFor(R.sys, pirate);
  check('robbing a pirate and killing it agree about the hold',
        JSON.stringify(robbed) === JSON.stringify(killed));
})();

section('--- the witness doctrine ---');
(function () {
  // Deep space, just the two of you: no bounty at the moment of the crime.
  var G = makeG(true);
  var victim = fakeVictim(G, { range: 5, faction: 'quietfac' });
  Combat.crime(G.sys, G, G.t, 'assault', victim, HOOKS);
  check('no witness, no immediate bounty', !(G.wanted.quietfac > 0));
  /* The delay is per-victim now: a merchantman with nothing better to do
   * with the next few seconds calls sooner than a warship does. */
  check('but the victim starts its distress clock',
        victim.distressAt === G.t + Combat.distressDelayFor(victim),
        'delay ' + Combat.distressDelayFor(victim) + 's for a ' + victim.kind);

  // Kill it before the call goes out: silence, forever.
  Combat.killNpc(G.sys, G, victim, G.t + 2, HOOKS);
  check('a victim destroyed before transmitting never reports',
        victim.distressAt === null);
  Combat.update(G.sys, G, G.t + 60, 1, HOOKS);
  check('and no report ever arrives', !(G.wanted.quietfac > 0));

  // Same crime, but let the clock run out.
  var G2 = makeG(true);
  var v2 = fakeVictim(G2, { range: 5, faction: 'talkfac' });
  Combat.crime(G2.sys, G2, G2.t, 'assault', v2, HOOKS);
  Combat.update(G2.sys, G2, G2.t + Combat.DISTRESS_DELAY + 1, 1, HOOKS);
  check('a surviving victim gets its call out', G2.wanted.talkfac > 0,
        String(G2.wanted.talkfac));

  // Near a station: seen at once, filed eight seconds later.
  var G3 = makeG();          // in orbit, stations everywhere
  var v3 = fakeVictim(G3, { range: 5, faction: 'seenfac' });
  Combat.crime(G3.sys, G3, G3.t, 'assault', v3, HOOKS);
  /* NOT immediately any more, and the change is the point rather than a
   * regression: a third-party witness has to actually get on the radio, and
   * the eight seconds that takes ARE the window in which you can buy their
   * silence. A test asserting instant reporting was asserting that the hush
   * mechanic could not exist. */
  check('a witnessed crime is pending, not yet filed',
        !!G3.pendingReport && !(G3.wanted.seenfac > 0),
        JSON.stringify(G3.pendingReport || null));
  Combat.update(G3.sys, G3, G3.t + 9, 1, HOOKS);
  check('and lands once the witness gets on the radio', G3.wanted.seenfac > 0,
        String(G3.wanted.seenfac));

  /* A CAPITAL SHIP IS A WITNESS YOU CANNOT BUY.
   *
   * Astra: "there are ships for the capital class." A hull that flies and
   * affects nothing is set dressing, and a capital cannot be made to
   * affect anything by chasing — a third of a cutter's acceleration means
   * it loses every pursuit it starts. So its effect is positional, and it
   * lands on the law rather than on a new system: it sees four times as
   * far as an ordinary witness, and its log is not for sale at any
   * standing. */
  var GC = makeG(true);                       // deep space: no other witnesses
  var farOff = V.addScaled(V.clone(GC.ship.pos), { x: 1, y: 0, z: 0 },
                           Combat.WITNESS_RANGE * 2);
  GC.sys.patrols = [{ id: 'cap-test', kind: 'capital', faction: 'navyfac',
                      name: 'FNS Test', cls: 'capital', live: { pos: farOff } }];
  var vc = fakeVictim(GC, { range: 5, faction: 'watchedfac' });
  Combat.crime(GC.sys, GC, GC.t, 'assault', vc, HOOKS);
  check('a capital witnesses an act well past ordinary witness range',
        !!GC.pendingReport && GC.pendingReport.by === 'FNS Test',
        JSON.stringify(GC.pendingReport || null));
  check('and the report it files is sealed',
        !!(GC.pendingReport && GC.pendingReport.sealed));
  /* The hush mechanic's own escape hatch is standing, and this is where
   * that hatch stops working: intimidation bypasses the corruption floor
   * on the argument that a threat is not a bargain, and that argument does
   * not reach a duty officer with a flag over him. */
  GC.standing.outlaw = 95;
  var qc = Combat.hushQuote(GC.sys, GC, GC.t);
  check('a warship\'s log cannot be bought', !!qc && qc.possible === false,
        JSON.stringify(qc && { possible: qc.possible, price: qc.price }));
  check('nor leaned on, at any standing', !!qc && qc.intimidate === false);
  check('and the refusal says why, rather than reading as a bug',
        !!qc && /warship/.test(qc.reason || ''), qc && qc.reason);
  /* Same crime, same standing, with the warship out of sight: buying
   * silence has to still work, or this test is passing for the wrong
   * reason. */
  var GD = makeG(true);
  GD.standing.outlaw = 95;
  var vd = fakeVictim(GD, { range: 5, faction: 'watchedfac' });
  Combat.crime(GD.sys, GD, GD.t, 'assault', vd, HOOKS);
  var qd = Combat.hushQuote(GD.sys, GD, GD.t);
  check('with no warship watching, the same act is still buyable',
        !!qd && qd.possible === true, JSON.stringify(qd && { possible: qd.possible }));

  /* AND IT ANSWERS IN ITS OWN REGISTER. Three intents that all return the
   * same challenge would be the fiction refusing what the interface
   * offered; screens.js narrows the rows, and combat refuses them here. */
  var GE = makeG(true);
  GE.ship.credits = 100000;
  var cap = { id: 'cap2', kind: 'capital', cls: 'capital', name: 'FNS Resolve',
              faction: 'navyfac', pos: V.clone(GE.ship.pos),
              route: null, manifest: [] };
  var said = [];
  var HK = { say: function (m) { said.push(m); } };
  var ans = Combat.hailShip(GE, GE.sys, GE.t, cap, 'buy', HK);
  check('a warship does not sell you its stores when asked to trade',
        !!ans && ans.challenge === 'clear', JSON.stringify(ans));
  check('and it tells you where you stand instead',
        said.length > 0 && /station keeping/.test(said[said.length - 1]),
        said[said.length - 1]);
  GE.wanted = {}; GE.wanted.navyfac = Combat.WANTED_HUNT + 500;
  var ans2 = Combat.hailShip(GE, GE.sys, GE.t, cap, 'directions', HK);
  check('a wanted ship hailing a warship gets the answer it earned',
        !!ans2 && ans2.challenge === 'wanted' && cap.hostileToPlayer === true,
        JSON.stringify(ans2));

  // Pirates are fair game, always.
  var G4 = makeG();
  var v4 = fakeVictim(G4, { kind: 'pirate', cls: 'pirate', range: 5, faction: 'outlaw' });
  Combat.crime(G4.sys, G4, G4.t, 'kill', v4, HOOKS);
  check('there is no law for outlaws', Combat.bountyTotal(G4) === 0);
})();

section('--- the law, once it knows ---');
(function () {
  var G = makeG();
  G.wanted.lawfac = Combat.WANTED_HUNT + 100;
  var port = { name: 'Test Port', faction: 'lawfac' };
  check('a wanted ship is refused the dock', Combat.dockRefused(G, port));
  check('other factions still take your money',
        !Combat.dockRefused(G, { name: 'Elsewhere', faction: 'otherfac' }));

  G.ship.credits = 100;
  check('you cannot pay a bounty you cannot afford',
        Combat.payBounty(G, 'lawfac') < 0 && G.wanted.lawfac > 0);
  G.ship.credits = 100000;
  var owed = G.wanted.lawfac;
  var paid = Combat.payBounty(G, 'lawfac');
  check('paying off costs more than the bounty and clears it',
        paid === Math.round(owed * 1.6) && !G.wanted.lawfac);

  // A hostile police spec starts hunting once the bounty crosses the line.
  var G5 = makeG();
  G5.wanted.huntfac = Combat.WANTED_HUNT + 1;
  var cop = fakeVictim(G5, { kind: 'police', cls: 'police', range: 2000, faction: 'huntfac' });
  cop.hostileToPlayer = false; cop.mode = 'inspect';
  Combat.update(G5.sys, G5, G5.t, 1, HOOKS);
  check('police with a warrant engage on sight', cop.hostileToPlayer && cop.mode === 'attack');
})();

section('--- missiles ---');
(function () {
  /* Deep space, everything at rest: the test dummy's stated velocity has to
   * MATCH its actual motion (it has no steering loop to integrate it), or
   * the seeker correctly leads a phantom doing forty kilometres a second
   * and the test punishes correct guidance. */
  var G = makeG(true);
  G.ship.missiles = 2;
  check('a missile without a ship lock refuses to fire',
        (Combat.fireMissile(G.sys, G, G.t, HOOKS), (G.sys.missiles || []).length === 0));

  var victim = fakeVictim(G, { range: 6 });
  G.navTarget = { kind: 'ship', id: victim.id };
  Combat.fireMissile(G.sys, G, G.t, HOOKS);
  check('with a lock it leaves the rail', G.sys.missiles.length === 1 && G.ship.missiles === 1);

  var t = G.t, guard = 0;
  while (G.sys.missiles.length && guard++ < 300) {
    t += 0.5;
    Combat.update(G.sys, G, t, 0.5, HOOKS);
  }
  check('the seeker arrives inside a minute', guard < 130, guard + ' half-second steps');
  check('and forty-two points of it arrive with it',
        victim.dead || victim.hullHp <= victim.hullMax - Combat.MISSILES.hawk.dmg,
        victim.hullHp + ' hull left');
})();

section('--- a kill leaves things behind ---');
(function () {
  var G = makeG(true);
  G.sys.canisters = [];
  var victim = fakeVictim(G, { range: 4, manifest: [{ cid: 'grain', tonnes: 30 }] });
  Combat.killNpc(G.sys, G, victim, G.t, HOOKS);
  check('the manifest spills as canisters',
        (G.sys.canisters || []).filter(function (c) { return c.kind === 'canister'; }).length > 0);
  check('the wreck flashes', G.explosions.length > 0);
  check('and the ship is gone from the sky', Sim.shipsAll(G.sys, G.t).every(function (s) {
    return s.id !== victim.id;
  }));

  /* AND THE HULL COMES APART. The explosion had been standing in for this
   * since combat existed — two expanding rings and then nothing, as though
   * the ship had been deleted rather than destroyed. */
  var shards = Sim.debrisAll(G.sys);
  check('the hull comes apart into wreckage', shards.length >= 6, shards.length + ' shards');
  /* Drawable: a mesh index, a size and a spin. The index is bounded here
   * rather than against Render.SHARD_COUNT because this suite deliberately
   * does not load the renderer; render.test.js holds the two together. */
  check('and it is drawable — a mesh, a size and a spin',
        shards.every(function (c) {
          return c.shard >= 0 && c.shard < 8 &&
                 c.lengthKm > 0 && c.spinRate > 0 && !!c.spinAxis;
        }));

  /* Nothing is created and nothing is counted twice: the cargo that spilled
   * intact and the salvage on the shards are two halves of one hold. */
  var crates = 0, salv = 0;
  (G.sys.canisters || []).forEach(function (c) {
    if (c.kind === 'debris') { if (c.cid) salv += c.tonnes; }
    else crates += c.tonnes;
  });
  check('the wreck accounts for part of the hold, not more than it',
        crates + salv > 0 && crates + salv <= 30, (crates + salv).toFixed(1) + ' t of 30');

  /* A ship whose hold was already emptied by robbery leaves scrap and no
   * salvage — the hold is one number and every path reads it. */
  var E = makeG(true);
  E.sys.canisters = [];
  var stripped = fakeVictim(E, { range: 4, manifest: [] });
  stripped.manifest = [];
  Combat.killNpc(E.sys, E, stripped, E.t, HOOKS);
  var left = Sim.debrisAll(E.sys);
  check('a ship robbed first still breaks up', left.length >= 6);
  check('but there is nothing left on it to salvage',
        left.every(function (c) { return !c.cid; }));
})();

section('--- piracy, from the demanding end ---');
(function () {
  // Unarmed: laughed off.
  var G = makeG(true);
  G.ship.gun = null; G.ship.missiles = 0;
  var v = fakeVictim(G, { range: 10, faction: 'vicfac' });
  Combat.demandFrom(G.sys, G, G.t, v.live, 'cargo', HOOKS);
  check('an unarmed demand is ignored', v.mode === 'breakoff' && !(G.sys.canisters || []).length);

  // Armed: the freighter pays, in canisters, and the clock starts.
  var G2 = makeG(true);
  G2.sys.canisters = [];
  var v2 = fakeVictim(G2, { range: 10, faction: 'vicfac2' });
  Combat.demandFrom(G2.sys, G2, G2.t, v2.live, 'cargo', HOOKS);
  check('an armed demand shakes cargo loose', (G2.sys.canisters || []).length > 0);
  check('no witnesses: only the distress clock ticks',
        !(G2.wanted.vicfac2 > 0) && v2.distressAt !== null && v2.distressAt !== undefined);

  // A REAL traffic manifest quotes `qty`, not `tonnes` — the live playtest
  // found every freighter "running empty" because only one spelling was
  // read. Both must shake loose.
  var G2b = makeG(true);
  G2b.sys.canisters = [];
  var v2b = fakeVictim(G2b, { range: 10, manifest: [{ cid: 'computers', qty: 40 }] });
  Combat.demandFrom(G2b.sys, G2b, G2b.t, v2b.live, 'cargo', HOOKS);
  check('a qty-shaped manifest shakes loose too', (G2b.sys.canisters || []).length > 0);

  // Credits variant pays cash.
  var G3 = makeG(true);
  var v3 = fakeVictim(G3, { range: 10 });
  var before = G3.ship.credits;
  Combat.demandFrom(G3.sys, G3, G3.t, v3.live, 'credits', HOOKS);
  check('a credit demand is wired over', G3.ship.credits > before);

  // Demanding from the police is a bad idea, mechanically.
  var G4 = makeG(true);
  var v4 = fakeVictim(G4, { kind: 'police', cls: 'police', range: 10, faction: 'lf' });
  Combat.demandFrom(G4.sys, G4, G4.t, v4.live, 'cargo', HOOKS);
  check('demanding from the law starts a fight', v4.hostileToPlayer && v4.mode === 'attack');

  // Range gate: threats whispered from 100 km away are not threats.
  var G5 = makeG(true);
  var v5 = fakeVictim(G5, { range: 100, faction: 'farfac' });
  Combat.demandFrom(G5.sys, G5, G5.t, v5.live, 'cargo', HOOKS);
  check('too far away to threaten anyone', !(G5.wanted.farfac > 0) && !v5.distressAt);

  /* A SHIP IS ROBBED ONCE, and this is the reason the section exists.
   *
   * Both the purse and the hold were pure functions read fresh on every
   * demand, so a compliant freighter paid its whole purse and a third of its
   * hold every single time you asked — and since the corridor plants exactly
   * such a freighter next to you in deep space with nothing else to do, one
   * successful interdiction was an unlimited supply of money and the rest of
   * the economy was optional. */
  var G6 = makeG(true);
  var v6 = fakeVictim(G6, { range: 10, faction: 'purse1' });
  var c0 = G6.ship.credits;
  Combat.demandFrom(G6.sys, G6, G6.t, v6.live, 'credits', HOOKS);
  var paid = G6.ship.credits - c0;
  check('the first credit demand pays out', paid > 0, String(paid));
  Combat.demandFrom(G6.sys, G6, G6.t, v6.live, 'credits', HOOKS);
  Combat.demandFrom(G6.sys, G6, G6.t, v6.live, 'credits', HOOKS);
  check('and asking again gets nothing — the safe is empty, not refilled',
        G6.ship.credits === c0 + paid, (G6.ship.credits - c0) + ' vs ' + paid);

  /* The same for cargo, and it must actually reach zero: rounding the dumped
   * share up to a minimum of one tonne meant a hold could be approached
   * forever without arriving, which is the same bug wearing a hat. */
  var G7 = makeG(true);
  G7.sys.canisters = [];
  var v7 = fakeVictim(G7, { range: 10, faction: 'purse2',
                            manifest: [{ cid: 'computers', qty: 12 }] });
  var pulls = 0, dry = 0;
  for (var q = 0; q < 30; q++) {
    var had = (G7.sys.canisters || []).length;
    Combat.demandFrom(G7.sys, G7, G7.t, v7.live, 'cargo', HOOKS);
    if ((G7.sys.canisters || []).length > had) pulls++; else { dry++; break; }
  }
  check('a hold empties in a handful of demands rather than never',
        pulls > 1 && pulls < 12 && dry === 1, pulls + ' pulls');
  var left = Combat.holdOf(G7.sys, v7);
  check('and what is left of it is nothing at all',
        left.length === 0, JSON.stringify(left));

  /* An emptied hold is OWNED. Reading it must not look like "never derived"
   * and quietly hash a fresh cargo into the ship you just cleaned out. */
  check('an emptied hold stays empty when read again',
        Combat.holdOf(G7.sys, v7).length === 0 &&
        Combat.manifestFor(G7.sys, v7).length === 0);

  /* A ship torn out of a lane has no route to inherit a manifest from — that
   * is why the whole interdiction feature used to end in an empty room. */
  var G8 = makeG(true);
  var torn = { id: 'drop-abc', kind: 'trader', name: 'Halcyon Drover',
               tonnes: 620, tornOut: true };
  var tornHold = Combat.holdOf(G8.sys, torn);
  check('a torn-out lane hauler is carrying something',
        tornHold.length > 0 && (tornHold[0].tonnes || tornHold[0].qty) > 0,
        JSON.stringify(tornHold));

  /* An ordinary manifest-less trader is NOT given cargo by the same route —
   * the fallback was widened to lane haulers deliberately, not dropped. */
  var plain = { id: 'n5', kind: 'trader', name: 'Somebody' };
  check('but an ordinary empty trader is still empty',
        Combat.holdOf(G8.sys, plain).length === 0);

  /* Size follows the hull, and follows it far enough to be worth choosing
   * between: a bulk hauler is a much bigger prize than a packet, which is
   * what makes picking a contact in the corridor a decision. */
  var packet = Combat.holdOf(G8.sys, { id: 'drop-p', kind: 'trader',
                                       tonnes: 150, tornOut: true });
  var bulker = Combat.holdOf(G8.sys, { id: 'drop-p', kind: 'trader',
                                       tonnes: 2700, tornOut: true });
  function tot(m) {
    var n = 0; for (var i = 0; i < m.length; i++) n += (m[i].qty || m[i].tonnes || 0);
    return n;
  }
  check('a bulk hauler carries several times a packet',
        tot(bulker) > tot(packet) * 4, tot(packet) + ' t vs ' + tot(bulker) + ' t');

  /* And an in-system pirate, which has no tonnage figure, is untouched by
   * any of it — every hold already hashed in the galaxy must still hash the
   * same, or the change was not additive. */
  var noTonnage = Combat.manifestFor(G8.sys, { id: 'n7', kind: 'pirate' });
  check('a pirate with no tonnage keeps the hold it always had',
        noTonnage.length > 0 && (noTonnage[0].tonnes >= 3 && noTonnage[0].tonnes <= 10),
        JSON.stringify(noTonnage));
})();

section('--- the slipspace modules are things you can buy ---');
(function () {
  /* They were priced and read by the corridor from the day it was built, and
   * they lived in a bespoke `ship.modules` field — so there was no shop, no
   * save, no mass, no draw and no refusal. This is that field folded into
   * the outfitting system that already had all five. */
  var Slip = global.Slipspace || require(path.join(SRC, 'slipspace.js'));
  var classes = ['I', 'II', 'III', 'IV'];
  var kinds = ['baffle', 'anchor'];

  var all = true, priced = true, internal = true;
  kinds.forEach(function (kind) {
    classes.forEach(function (c) {
      var it = Combat.EQUIPMENT[kind + c];
      if (!it) { all = false; return; }
      if (it.price !== Slip.MODULES[kind].price[c]) priced = false;
      if (it.slot !== 'internal') internal = false;
      if (!(it.mass > 0) || !(it.power > 0)) priced = false;
    });
  });
  check('all eight are in the catalogue', all);
  check('and every one is an internal fitting with a mass and a draw', internal);
  check('priced from slipspace.js, so there is one price table and not two',
        priced);

  /* Bought through the ordinary counter, and the corridor sees it. */
  var G = makeG();
  G.ship.credits = 400000;
  var bought = Combat.buyEquipment(G, 'anchorI');
  check('an anchor can simply be bought', bought.ok, bought.why);
  check('and the corridor reads it off the fit map',
        Slip.fittedClass(G.ship, 'anchor') === 'I',
        String(Slip.fittedClass(G.ship, 'anchor')));
  check('a Talon is a class I hull, so a class I anchor actually works',
        Slip.moduleEffective(G.ship, 'anchor') === true);

  /* One field inside another is not a build. */
  var again = Combat.buyEquipment(G, 'anchorIII');
  check('a second anchor is refused, with a reason',
        !again.ok && /already fitted/.test(again.why || ''), again.why);
  var baf = Combat.buyEquipment(G, 'baffleI');
  check('but a baffle is a different module and goes in beside it', baf.ok, baf.why);

  /* THE POINT OF MOVING THEM. The budget now tells the story that the
   * bespoke field could not: an oversized anchor is legal and ruinous, and
   * it says so before you spend rather than after. */
  var H = makeG();
  H.ship.credits = 400000;
  var big = Combat.buyEquipment(H, 'anchorIV');
  check('an oversized anchor is allowed onto a small hull', big.ok, big.why);
  var sum = Combat.fitSummary(H.ship);
  check('and it eats nearly the whole reactor doing it', sum.powerFree < 1,
        sum.powerFree + ' MW free');
  var gun = Combat.canFit(H.ship, 'phpulse');
  check('so the cheapest gun will not light — refused, in words',
        !gun.ok && /MW/.test(gun.why || ''), gun.why);

  /* The old field still works for anything that still writes it — the same
   * courtesy the equipment table extends to legacy weapon ids. */
  var L = makeG();
  L.ship.modules = { anchor: 'II', baffle: null };
  check('the old bespoke field is still honoured', Slip.fittedClass(L.ship, 'anchor') === 'II');
  check('and a ship with neither has neither',
        Slip.fittedClass(makeG().ship, 'anchor') === null);

  /* It saves, because the fit map already did. */
  var snap = Save.snapshot(G);
  check('an anchor rides along in the save via the fit map',
        !!snap && !!snap.ship && JSON.stringify(snap.ship.fit).indexOf('anchorI') >= 0,
        snap && snap.ship && JSON.stringify(snap.ship.fit));

  /* A GATE THAT NOBODY CAN REACH IS NOT A GATE. This project has shipped two
   * of those — a navy needing development > 0.62 when the maximum is 0.61,
   * and a liner needing a pair of settled worlds that essentially never
   * co-occur — so anything with a minDev is now held to actually existing
   * somewhere. Sampled rather than reasoned about, for the same reason.
   *
   * (The check earned its place immediately: a first pass at measuring this
   * called generateSystem with a star object instead of a star SEED, got the
   * same system two hundred times, and reported the entire top of the
   * catalogue as unbuyable. The gates were fine. The measurement was not,
   * which is its own argument for keeping the measurement in the suite.) */
  var reach = {}, ports = 0;
  var seeds = ['kawartha', 'aldebar', 'muirneach', 'tesselate', 'ordovix'];
  for (var s = 0; s < seeds.length; s++) {
    var gal = Galaxy.build(seeds[s]);
    for (var i = 0; i < Math.min(4, gal.stars.length); i++) {
      var sys = Gen.generateSystem(gal.stars[i].seed);
      var bodies = sys.bodies || [];
      for (var b = 0; b < bodies.length; b++) {
        var p = bodies[b];
        if (!p.market) continue;
        ports++;
        var dev = typeof p.market.dev === 'number' ? p.market.dev : 0;
        for (var id in Combat.EQUIPMENT) {
          var it = Combat.EQUIPMENT[id];
          if (it.id !== id) continue;
          if (dev >= (it.minDev || 0)) reach[id] = (reach[id] || 0) + 1;
        }
      }
    }
  }
  var dead = [];
  for (var id2 in Combat.EQUIPMENT) {
    if (Combat.EQUIPMENT[id2].id !== id2) continue;
    if (!reach[id2]) dead.push(id2);
  }
  check('every catalogue item is stocked SOMEWHERE across five seeds',
        dead.length === 0, dead.join(', ') + '  (of ' + ports + ' ports)');
  check('and the anchors are rare rather than everywhere',
        reach.anchorI > 0 && reach.anchorI < ports * 0.6,
        reach.anchorI + ' of ' + ports + ' ports');
})();

section('--- NPCs have shields, and the delivery model finally means something ---');
(function () {
  /* THE FIND THIS SECTION EXISTS FOR. `vsShield` and `vsHull` have been on
   * every gun in the catalogue since the particle retier and NOTHING READ
   * THEM: there was one shield in the game, it belonged to the player, and
   * the player's own guns never hit it. The pulse-soaks / beam-drains
   * interaction the whole weapon design rests on was inert. */
  var flat = { vsShield: 1, vsHull: 1 };
  var pulse = Combat.LASER_DELIVERY.pulse;
  var beam = Combat.LASER_DELIVERY.beam;

  var bare = Combat.splitDamage(0, 20, pulse);
  check('with no shield up, a pulse goes straight to the hull at its hull rate',
        bare.shield === 0 && Math.abs(bare.hull - 24) < 1e-9, JSON.stringify(bare));

  var pv = Combat.splitDamage(100, 20, pulse);
  var bv = Combat.splitDamage(100, 20, beam);
  check('a beam strips a full shield far faster than a pulse',
        bv.shield > pv.shield * 2, pv.shield + ' vs ' + bv.shield);
  check('and neither reaches the hull through a full one',
        pv.hull === 0 && bv.hull === 0);

  /* The part that was never written down: what happens to the REST of a
   * shot that breaks through. The fraction of the shot the shield actually
   * absorbed is the fraction that was spent. */
  var brk = Combat.splitDamage(5, 20, pulse);
  check('a shot that breaks through spends only what the shield took',
        brk.shield === 5 && brk.hull > 0 && brk.hull < 24,
        JSON.stringify(brk));
  check('and it is a real breakthrough, flagged as one', brk.through === true);

  var thin = Combat.splitDamage(1, 20, beam);
  check('a beam wastes almost nothing on a nearly-dead shield',
        thin.shield === 1 && thin.hull > 12, JSON.stringify(thin));

  /* MEASURED, and this is the number the design has been waiting for: two
   * groups beat one gun. Strip with the beam, switch, open with the pulse. */
  function shotsToKill(plan) {
    var spec = { id: 'z' + plan, cls: 'navy' };
    Combat.npcHull(spec); Combat.npcShield(spec);
    var n = 0;
    while (spec.hullHp > 0 && n < 10000) {
      var v = plan === 'switch' ? (spec.shieldHp > 0 ? beam : pulse)
            : plan === 'beam' ? beam : pulse;
      var sp = Combat.splitDamage(spec.shieldHp, 20, v);
      spec.shieldHp -= sp.shield; spec.hullHp -= sp.hull;
      n++;
    }
    return n;
  }
  var sw = shotsToKill('switch'), bo = shotsToKill('beam'), po = shotsToKill('pulse');
  check('switching groups mid-fight beats either gun alone',
        sw < bo && sw < po, 'switch ' + sw + '  beam ' + bo + '  pulse ' + po);
  check('and beats them by enough to be worth the second hardpoint',
        sw <= po * 0.85, sw + ' vs ' + po);

  /* WHO CARRIES ONE. A working hull would rather have the four tonnes. */
  function capOf(cls) {
    var s = { cls: cls };
    Combat.npcShield(s);
    return s.shieldMax;
  }
  check('warships and money are shielded',
        capOf('navy') > capOf('merc') && capOf('merc') > capOf('police') &&
        capOf('police') > 0, [capOf('navy'), capOf('merc'), capOf('police')].join(' '));
  check('working hulls are not',
        capOf('freighter') === 0 && capOf('tanker') === 0 && capOf('hauler') === 0);
  check('a rescue tender is — unarmed, and built to survive somebody else\'s fight',
        capOf('tender') > 0, String(capOf('tender')));
  check('a pirate\'s is feeble rather than absent',
        capOf('pirate') > 0 && capOf('pirate') < capOf('police'),
        String(capOf('pirate')));
  check('and an unknown hull flies bare rather than throwing',
        capOf('something-new') === 0);

  /* SIZE. render.js is not loaded in this suite, so hullSize falls back to
   * 'm' — which is the case worth pinning here: a shuttle at medium and an
   * escape pod at any size carry nothing. The -l shuttle is checked in
   * render.test.js, where the model table actually exists. */
  check('hullSize falls back to m with no model library loaded',
        Combat.hullSize('shuttle') === 'm');
  check('a medium shuttle has nowhere to put a generator', capOf('shuttle') === 0);
  check('and an escape pod never does', capOf('escape_pod') === 0);

  /* Through damageNpc: the shield goes first, and the hull only after. */
  var G = makeG(true);
  var v = fakeVictim(G, { kind: 'pirate', cls: 'police', range: 5, faction: 'sf' });
  v.cls = 'police';
  delete v.hullHp; delete v.shieldMax;
  Combat.npcHull(v); Combat.npcShield(v);
  var hull0 = v.hullHp, shield0 = v.shieldHp;
  check('the victim starts shielded', shield0 > 0, String(shield0));
  Combat.damageNpc(G.sys, G, v, 10, G.t, HOOKS, pulse, { x: 1, y: 0, z: 0 });
  check('a hit drains the shield first', v.shieldHp < shield0 && v.hullHp === hull0,
        v.shieldHp + ' / ' + v.hullHp);

  /* Keep hitting it and the hull starts taking it. */
  for (var i = 0; i < 40; i++) {
    Combat.damageNpc(G.sys, G, v, 10, G.t, HOOKS, pulse, { x: 1, y: 0, z: 0 });
  }
  check('once the shield is gone the hull takes it', v.shieldHp <= 0 && v.hullHp < hull0);

  /* IMPACTS, which is what every effect reads. */
  var I = makeG(true);
  var iv = fakeVictim(I, { kind: 'pirate', cls: 'merc', range: 5, faction: 'if' });
  iv.cls = 'merc';
  delete iv.hullHp; delete iv.shieldMax;
  Combat.damageNpc(I.sys, I, iv, 5, I.t, HOOKS, pulse, { x: 100, y: 0, z: 0 });
  check('a hit is recorded for the renderer', !!iv.impacts && iv.impacts.length === 1);
  if (iv.impacts && iv.impacts.length) {
    var im = iv.impacts[0];
    check('as a unit direction toward whatever hit it',
          !!im.dir && Math.abs(Math.sqrt(im.dir.x * im.dir.x + im.dir.y * im.dir.y +
                                         im.dir.z * im.dir.z) - 1) < 1e-9,
          JSON.stringify(im.dir));
    check('and it says the shield took this one',
          im.soaked === true && im.through === false, JSON.stringify(im));
  }
  /* A missile has no variety and goes off ON the hull, so both extras are
   * optional and it must not throw for want of them. */
  var threw = null;
  try { Combat.damageNpc(I.sys, I, iv, 5, I.t, HOOKS); } catch (e) { threw = e; }
  check('a missile can still do damage without a direction or a delivery',
        !threw, threw && threw.message);
  check('and its impact simply has no direction',
        iv.impacts[iv.impacts.length - 1].dir === null);

  for (var k = 0; k < 20; k++) {
    Combat.damageNpc(I.sys, I, iv, 1, I.t, HOOKS, pulse, { x: 1, y: 1, z: 0 });
  }
  check('the impact list is capped rather than growing all fight',
        iv.impacts.length <= Combat.MAX_IMPACTS,
        iv.impacts.length + ' of ' + Combat.MAX_IMPACTS);

  /* REGEN, off the same two numbers the player's shield uses. */
  var R = makeG(true);
  var rv = fakeVictim(R, { kind: 'pirate', cls: 'navy', range: 5, faction: 'rf' });
  rv.cls = 'navy';
  delete rv.hullHp; delete rv.shieldMax;
  Combat.damageNpc(R.sys, R, rv, 30, R.t, HOOKS, pulse, { x: 1, y: 0, z: 0 });
  var dented = rv.shieldHp;
  check('the navy took it on the shield', dented < rv.shieldMax, String(dented));
  Combat.update(R.sys, R, R.t + 1, 1, HOOKS);
  check('and does not recover a point while it is still being shot at',
        rv.shieldHp === dented, String(rv.shieldHp));
  Combat.update(R.sys, R, R.t + Combat.MODULES.shield.regenDelay + 2, 1, HOOKS);
  check('but refills once things go quiet', rv.shieldHp > dented, String(rv.shieldHp));
  Combat.update(R.sys, R, R.t + 10000, 10000, HOOKS);
  check('and never past full', rv.shieldHp === rv.shieldMax,
        rv.shieldHp + ' / ' + rv.shieldMax);

  /* A ZERO-DAMAGE SHOT. damageAtRange takes a pion to nearly nothing at the
   * edge of its envelope, and the split used to divide zero by zero there —
   * a NaN into shieldHp is a ship that can never be hurt again. */
  var z = Combat.splitDamage(40, 0, pulse);
  check('a shot that delivers nothing divides nothing by nothing',
        z.shield === 0 && z.hull === 0 &&
        isFinite(z.shield) && isFinite(z.hull), JSON.stringify(z));
  var Z = makeG(true);
  var zv = fakeVictim(Z, { kind: 'pirate', cls: 'navy', range: 5, faction: 'zf' });
  zv.cls = 'navy';
  delete zv.hullHp; delete zv.shieldMax;
  Combat.npcHull(zv); Combat.npcShield(zv);
  var zs = zv.shieldHp, zh = zv.hullHp;
  Combat.damageNpc(Z.sys, Z, zv, 0, Z.t, HOOKS, pulse, { x: 1, y: 0, z: 0 });
  check('and leaves the ship exactly as it was, not NaN',
        zv.shieldHp === zs && zv.hullHp === zh,
        zv.shieldHp + ' / ' + zv.hullHp);
  check('with no flare recorded for a hit that did not happen',
        !zv.impacts || zv.impacts.length === 0);

  /* An unshielded hull must not have gained one by accident — the whole
   * point of the gate is that most of the sky is still soft. */
  var F = makeG(true);
  var fv = fakeVictim(F, { range: 5, faction: 'ff' });
  fv.cls = 'freighter';
  delete fv.hullHp; delete fv.shieldMax;
  var fh = Combat.npcHull(fv);
  Combat.damageNpc(F.sys, F, fv, 12, F.t, HOOKS, pulse, { x: 1, y: 0, z: 0 });
  check('a freighter still takes it straight on the plating',
        fv.shieldMax === 0 && fv.hullHp < fh, fv.hullHp + ' of ' + fh);
})();

section('--- taking hits ---');
(function () {
  var G = makeG();
  Combat.buyOutfit(G, 'shield', 'shield');
  var hull0 = G.ship.hullHp;
  Combat.damagePlayer(G, 10, HOOKS);
  check('the shield eats damage first',
        G.ship.hullHp === hull0 && G.ship.shieldHp === Combat.MODULES.shield.cap - 10);

  Combat.damagePlayer(G, Combat.MODULES.shield.cap, HOOKS);
  check('overflow reaches the hull', G.ship.hullHp < hull0);

  var died = false;
  Combat.damagePlayer(G, 10000, { say: function () {}, sound: function () {},
                                  destroyed: function () { died = true; } });
  check('zero hull is the end of the hull', died);

  Combat.stripForRespawn(G.ship);
  check('the respawn hull is a stock Talon with the starter gun',
        G.ship.hullId === 'talon' && G.ship.gun === 'phpulse' &&
        G.ship.hullHp === Combat.HULLS.talon.hullMax &&
        Object.keys(G.ship.cargo).length === 0);
  /* A RESPAWNED SHIP IS A NEW SHIP, and the cargo scoop is the part of that
   * which had gone missing. It is issued in migrateFit, which only runs its
   * issuing branch when `fit` is EMPTY — and stripForRespawn wrote a
   * non-empty map, so the early return fired and no scoop was ever handed
   * out again.
   *
   * The symptom is not "no scoop", it is that PIRACY STOPS WORKING. Rob a
   * freighter and the canisters it dumps cannot be picked up; the refusal
   * speaks once every twelve seconds and is easy to miss entirely. You would
   * conclude the robbery mechanic was broken, not that you were missing a
   * 1,400 cr fitting you had never been told you lost. */
  check('a respawned ship still has its cargo scoop', Combat.hasScoop(G.ship));
  check('and the starter gun', G.ship.fit.hardpoint0 === 'phpulse');
  check('and nothing it had paid for', !G.ship.shield && !G.ship.turret,
        JSON.stringify(G.ship.fit));
})();

section('--- and the two ways to get a ship agree ---');
(function () {
  /* The starting fit is one list now. These two used to be assembled by
   * separate code with no reason to agree, which is how the scoop came to be
   * issued to new pilots and withheld from every pilot who had ever died. */
  var fresh = makeG().ship;
  var reborn = makeG().ship;
  reborn.credits = 60000;
  Combat.fitItem(reborn, 'shield');
  Combat.stripForRespawn(reborn);
  var a = Object.keys(fresh.fit).sort().map(function (k) { return k + '=' + fresh.fit[k]; });
  var b = Object.keys(reborn.fit).sort().map(function (k) { return k + '=' + reborn.fit[k]; });
  check('a new ship and a respawned one carry the same thing',
        a.join(',') === b.join(','), a.join(',') + '   vs   ' + b.join(','));
  check('and both of them can pick cargo up',
        Combat.hasScoop(fresh) && Combat.hasScoop(reborn));

  /* ---- and so does every hull that leaves a yard ----------------------
   * Astra's rule: the scoop is a saleable item, but it is STANDARD WITH
   * EVERY HULL. Those two facts are not in tension and the code has to
   * hold both — selling it has to stick, and the next hull has to arrive
   * with one anyway.
   *
   * buyHull only ever replanned the gear you already had onto the new
   * hull, so this was the same bug the respawn had, in a second place: a
   * pilot who had sold their scoop and then bought a ship got a ship with
   * no scoop, and found out the next time they shot a freighter. */
  var buyer = makeG();
  buyer.ship.credits = 400000;

  var sold = Combat.sellFitted ? Combat.sellFitted(buyer, scoopKeyOf(buyer.ship)) : null;
  check('the scoop can be sold', !!sold && !Combat.hasScoop(buyer.ship),
        sold ? 'still aboard' : 'sell refused');

  /* Selling STICKS across a load — migrateFit's early return is what makes
   * that true, and it is the reason the fix could not simply re-issue the
   * kit on every load. */
  Combat.migrateFit(buyer.ship);
  check('and selling it sticks rather than being undone on load',
        !Combat.hasScoop(buyer.ship));

  var bought = Combat.buyHull(buyer, 'peregrine');
  check('a hull can be bought', bought.ok, bought.why);
  check('and it arrives with a scoop fitted as standard',
        Combat.hasScoop(buyer.ship));
  check('and the yard is told to say so rather than leaving it to be found',
        !!bought.standard && bought.standard.indexOf('cargoscoop') >= 0,
        JSON.stringify(bought.standard));

  /* Not a second one for a pilot who kept theirs, and nothing displaced. */
  var keeper = makeG();
  keeper.ship.credits = 400000;
  var beforeN = Object.keys(keeper.ship.fit).length;
  var k2 = Combat.buyHull(keeper, 'peregrine');
  var scoops = Object.keys(keeper.ship.fit).filter(function (key) {
    return keeper.ship.fit[key] === 'cargoscoop';
  }).length;
  /* The one standard thing she IS issued is her frame's own slipspace
   * drive: the Talon's Class I stayed with the Talon (THE SLIPSPACE BAY). */
  check('a pilot who kept theirs is not issued a second',
        k2.ok && scoops === 1 && JSON.stringify(k2.standard || []) === '["slipdriveIII"]' &&
        keeper.ship.fit.core0 === 'slipdriveIII',
        scoops + ' scoops, standard=' + JSON.stringify(k2.standard));
  check('and nothing they owned was displaced to make room',
        Object.keys(keeper.ship.fit).length >= beforeN,
        beforeN + ' -> ' + Object.keys(keeper.ship.fit).length);

  function scoopKeyOf(ship) {
    var fit = ship.fit || {};
    for (var k in fit) if (fit[k] === 'cargoscoop') return k;
    return null;
  }
})();

section('--- contracts ---');
(function () {
  var G = makeG();
  var galaxy = Galaxy.build('kawartha');
  var port = G.sys.ports[0];
  var here = galaxy.home;

  var board1 = Missions.boardAt(port, G.sys, galaxy, here, 1000);
  var board2 = Missions.boardAt(port, G.sys, galaxy, here, 2000);
  check('the board is a pure function of its window',
        JSON.stringify(board1.map(function (o) { return o.id; })) ===
        JSON.stringify(board2.map(function (o) { return o.id; })));
  check('it offers real work', board1.length >= 3, board1.length + ' offers');

  var haul = board1.filter(function (o) { return o.toPortId; })[0];
  check('there is freight to haul', !!haul);
  if (haul) {
    var res = Missions.accept(G, haul, HOOKS);
    check('signing loads the freight aboard',
          res.ok && (G.ship.cargo[haul.cid] || 0) >= haul.tonnes);
    check('and the contract is on the list', G.missions.length === 1);

    check('the same offer cannot be signed twice',
          !Missions.accept(G, haul, HOOKS).ok);

    // Deliver it.
    G.here = here;
    var dst = G.sys.byId[haul.toPortId];
    var creditsBefore = G.ship.credits;
    Missions.completeAtDock(G, dst, G.sys, G.t, HOOKS);
    check('delivery pays on the spot',
          G.ship.credits === creditsBefore + haul.pay && G.missions.length === 0);
    check('the freight left with the contract', !(G.ship.cargo[haul.cid] > 0));
    check('and the faction warms to you',
          !haul.faction || Missions.standing(G, haul.faction) > 0);
  }

  // Expiry: sign one and stand it up.
  var G2 = makeG();
  var b2 = Missions.boardAt(port, G2.sys, galaxy, here, 1000)
    .filter(function (o) { return o.toPortId; })[0];
  Missions.accept(G2, b2, HOOKS);
  var c0 = G2.ship.credits;
  Missions.update(G2, b2.deadline + 1, HOOKS);
  check('a blown deadline fails on its own', G2.missions.length === 0);
  check('the fine came out', G2.ship.credits < c0, c0 + ' -> ' + G2.ship.credits);
  check('and the faction remembers',
        !b2.faction || Missions.standing(G2, b2.faction) < 0);

  // A courier who sold the parcel completes nothing.
  var G3 = makeG();
  var b3 = Missions.boardAt(port, G3.sys, galaxy, here, 1000)
    .filter(function (o) { return o.toPortId; })[1] ||
           Missions.boardAt(port, G3.sys, galaxy, here, 1000)[0];
  if (b3 && b3.toPortId) {
    Missions.accept(G3, b3, HOOKS);
    delete G3.ship.cargo[b3.cid];        // "lost" the freight
    Missions.completeAtDock(G3, G3.sys.byId[b3.toPortId], G3.sys, G3.t, HOOKS);
    check('arriving without the freight completes nothing', G3.missions.length === 1);
  }
})();

section('--- the board says what it is, and what it is for ---');
(function () {
  var G = makeG();
  var port = (G.sys.ports || [])[0];
  var board = Missions.boardAt(port, G.sys, null, null, 0);
  check('the board offers work', board.length > 0, board.length + ' offers');

  var longest = 0, missing = 0, sameTwice = true;
  for (var i = 0; i < board.length; i++) {
    var o = board[i];
    longest = Math.max(longest, o.text.length);
    if (!o.desc) missing++;
  }
  check('every headline fits the cap',
        longest <= Missions.TEXT_MAX, longest + ' / ' + Missions.TEXT_MAX);
  check('and in practice stays far under it', longest < 80, String(longest));
  check('every offer carries a long form', missing === 0, missing + ' without');

  /* The grammar may only use state the mission has, so the destination
   * must appear verbatim in the prose — this is the property that makes a
   * clumsy sentence the worst possible failure. */
  var wrong = board.filter(function (o) {
    return o.desc.indexOf(o.toName) < 0 || o.desc.indexOf(String(o.pay)) < 0;
  });
  check('the long form names the real destination and the real fee',
        wrong.length === 0, wrong.length + ' disagreed with their own offer');

  // Stable: a board read twice reads the same, prose included.
  var again = Missions.boardAt(port, G.sys, null, null, 0);
  for (var j = 0; j < board.length; j++) {
    if (!again[j] || again[j].desc !== board[j].desc) sameTwice = false;
  }
  check('a board reads the same when you come back to it', sameTwice);

  // And the text survives being signed.
  G.ship.credits = 50000;
  var haul = board.filter(function (o) { return o.type === 'haul'; })[0];
  if (haul) {
    Missions.accept(G, haul, HOOKS);
    var mine = (G.missions || []).filter(function (m) { return m.id === haul.id; })[0];
    check('a signed contract still explains itself',
          !!mine && mine.desc === haul.desc);
  }
})();

section('--- the law has bite (2026-10-18) ---');
(function () {
  var NG = Combat.NPC_GUN, PG = Combat.POLICE_GUN;
  check('a police gun outguns the generic one', PG.dmg / PG.cooldown > 2 * NG.dmg / NG.cooldown && PG.range > NG.range,
        (PG.dmg / PG.cooldown).toFixed(1) + ' dps vs ' + (NG.dmg / NG.cooldown).toFixed(1));
  /* A fugitive running from a cop 20 km back, shield up. */
  var G = makeG(true);
  G.ship.shield = 'shield'; G.ship.shieldHp = 40; G.ship.hullHp = 100;
  var cop = fakeVictim(G, { kind: 'police', cls: 'police', faction: 'lawfac', range: 20, name: 'Patrol Cutter' });
  cop.hostileToPlayer = true;
  var said = [];
  var hooks = { say: function (m) { said.push(m); }, sound: function () {} };
  Combat.updateNpcFire(G.sys, G, 0, 0.1, hooks);
  var ms = (G.sys.missiles || []).filter(function (m) { return m.atPlayer; });
  check('a cop fires a missile at a fugitive out of gun range', ms.length === 1 && cop.missilesLeft === 2 &&
        /MISSILE LAUNCH/.test(said.join(' ')), said[0]);
  Combat.updateNpcFire(G.sys, G, 5, 0.1, hooks);
  check('and not another until it has reloaded', (G.sys.missiles || []).length === 1);
  /* Sitting still 20 km off: it arrives. */
  var t = 0, before = G.ship.shieldHp + G.ship.hullHp;
  for (var k = 0; k < 400 && (G.sys.missiles || []).length; k++) { t += 0.25; Combat.updateMissiles(G.sys, G, t, 0.25, hooks); }
  check('it hits a ship that does not run', (G.sys.missiles || []).length === 0 && G.ship.shieldHp + G.ship.hullHp < before,
        'arrived in ' + t.toFixed(1) + ' s, shield ' + Math.round(G.ship.shieldHp) + ', hull ' + Math.round(G.ship.hullHp));
  /* Running early at the starting ship's ~19 m/s^2 from 30 km out. */
  var G2 = makeG(true);
  var cop2 = fakeVictim(G2, { kind: 'police', cls: 'police', faction: 'lawfac', range: 30 });
  cop2.hostileToPlayer = true;
  Combat.updateNpcFire(G2.sys, G2, 0, 0.1, HOOKS);
  var away = { x: -1, y: 0, z: 0 }, t2 = 0, hp2 = G2.ship.hullHp;
  for (var j = 0; j < 400 && (G2.sys.missiles || []).length; j++) {
    t2 += 0.25; G2.ship.vel = V.addScaled(G2.ship.vel, away, 0.019 * 0.25); G2.ship.pos = V.addScaled(G2.ship.pos, G2.ship.vel, 0.25);
    Combat.updateMissiles(G2.sys, G2, t2, 0.25, HOOKS);
  }
  check('running early from far out burns it out', G2.ship.hullHp === hp2, 'gone after ' + t2.toFixed(1) + ' s');
  var G3 = makeG(true);
  var cop3 = fakeVictim(G3, { kind: 'police', cls: 'police', faction: 'lawfac', range: 20 });
  Combat.updateNpcFire(G3.sys, G3, 0, 0.1, HOOKS);
  check('no missiles at somebody who is not wanted', !(G3.sys.missiles || []).length);
})();

section('--- an NPC\'s tracer stays on both ships (2026-11-02) ---');
(function () {
  /* Astra, climbing off Unysh IV b with a cutter on her: a long white-blue
   * bar detached behind the hull. The cutter's bolts froze both ends in
   * absolute space at the instant of firing, and lived 0.62 s while the
   * moon carried both ships three kilometres a frame. The tracer must
   * name the shooter's live body and the ship it was fired at. */
  var G = makeG(true);
  var cop = fakeVictim(G, { kind: 'police', cls: 'police', faction: 'lawfac', range: 4, name: 'Patrol Cutter' });
  cop.hostileToPlayer = true;
  cop.missilesLeft = 0;
  G.beams = [];
  Combat.updateNpcFire(G.sys, G, 0, 0.1, HOOKS);
  var b = (G.beams || []).filter(function (x) { return !x.fromShip; })[0];
  check('a cutter firing at you records a tracer', !!b);
  check('its near end is the cutter itself, live', b && b.src === cop.live);
  check('and its far end your ship, live', b && b.target === G.ship);
  var ctx = { src: b && b.src, target: b && b.target };
  /* Both ships carried a long way in absolute space: the tracer's ends go
   * with them, because they ARE them. */
  if (b) {
    G.ship.pos = V.add(G.ship.pos, { x: 3000, y: 0, z: 0 });
    cop.live.pos = V.add(cop.live.pos, { x: 3000, y: 0, z: 0 });
    check('so a frame later, 3,000 km on, it is still between them',
          V.dist(ctx.src.pos, cop.live.pos) === 0 && V.dist(ctx.target.pos, G.ship.pos) === 0);
  }
  var bat = Combat.shotFx({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, null, '#fff', 'pulse', 0, false,
                          { t: 10, fromVel: { x: 5, y: 0, z: 0 } });
  check('a muzzle with no body rides with the frame it was fired in', bat.t0 === 10 && bat.fromVel.x === 5);
})();

section('--- countermeasures (2026-10-18) ---');
(function () {
  var realRandom = Math.random;
  function inbound(G, km) {
    var cop = fakeVictim(G, { kind: 'police', cls: 'police', faction: 'lawfac', range: km });
    cop.hostileToPlayer = true;
    Math.random = function () { return 0.99; };
    Combat.firePoliceMissile(G.sys, G, 0, cop, HOOKS);
    Math.random = realRandom;
    return G.sys.missiles[G.sys.missiles.length - 1];
  }
  function fly(G, secs) { var t = 0; while (t < secs && (G.sys.missiles || []).length) { t += 0.25; Combat.updateMissiles(G.sys, G, t, 0.25, HOOKS); Combat.updateCountermeasures(G.sys, G, t, 0.25, HOOKS); } return t; }
  function armour(G) { return (G.ship.shieldHp || 0) + G.ship.hullHp; }

  var G = makeG(true);
  check('no launcher, no charges for sale', Combat.buyOutfit(G, 'decoy', null) === null);
  G.ship.fit.utility0 = 'decoylauncher';
  check('with one, they rack', Combat.buyOutfit(G, 'decoy', null) > 0 && G.ship.decoys === 1);
  G.ship.decoys = 3;
  var ms = inbound(G, 1.2);
  Math.random = function () { return 0.4; };
  Combat.launchDecoy(G.sys, G, 0, HOOKS);
  Math.random = realRandom;
  check('a decoy fired late lures the seeker', !!ms.decoy && G.ship.decoys === 2);
  var hp = armour(G); fly(G, 60);
  check('and it goes for the decoy, not you', armour(G) === hp);

  var G2 = makeG(true); G2.ship.fit.utility0 = 'decoylauncher'; G2.ship.decoys = 3;
  var far = inbound(G2, 10);
  Math.random = function () { return 0.4; };
  Combat.launchDecoy(G2.sys, G2, 0, HOOKS);
  Math.random = realRandom;
  check('the same roll fired early does not', !far.decoy);

  var G3 = makeG(true);
  var hm = inbound(G3, 3);
  /* At 3 km a charge lures at 0.5 x 0.8 = 0.4, the flare at 0.85 x 0.8 = 0.68: a 0.6 roll splits them. */
  Math.random = function () { return 0.6; };
  var fl = Combat.dropFlare(G3.sys, G3, 0, G3.ship.pos, G3.ship.vel, HOOKS);
  Math.random = realRandom;
  check('a tonne of radioactives overboard is a better flare than a charge', !!hm.decoy && fl.hot &&
        Combat.FLARE.pull > Combat.DECOY.pull && Combat.FLARE.life > Combat.DECOY.life);

  var G4 = makeG(true); G4.ship.fit.internal0 = 'ecm';
  var em = inbound(G4, 8);
  check('ECM needs the jammer fitted', Combat.toggleEcm(makeG(true), HOOKS) === false);
  Combat.toggleEcm(G4, HOOKS);
  Math.random = function () { return 0; };
  Combat.updateCountermeasures(G4.sys, G4, 0.1, 0.1, HOOKS);
  Math.random = realRandom;
  var hp4 = armour(G4); fly(G4, 60);
  check('a jammed seeker loses lock and misses', em.lost && armour(G4) === hp4 && G4.ship.heat > 0);

  var G5 = makeG(true); G5.ship.turret = 'turret';
  var pm = inbound(G5, 2);
  Math.random = function () { return 0; };
  Combat.updateTurret(G5.sys, G5, 0, HOOKS);
  Math.random = realRandom;
  check('the turret shoots down a seeker inside 3 km', pm.dead === true);

  /* The law's decoys against yours. */
  var G6 = makeG(true);
  var cop6 = fakeVictim(G6, { kind: 'police', cls: 'police', faction: 'lawfac', range: 3 });
  (G6.sys.missiles = []).push({ pos: V.clone(G6.ship.pos), vel: V.clone(G6.ship.vel), target: cop6,
    dmg: 42, accel: 0.09, born: 0, dies: 60, fuse: 0.09 });
  Math.random = function () { return 0; };
  var t6 = 0; while (t6 < 60 && G6.sys.missiles.length) { t6 += 0.1; Combat.updateMissiles(G6.sys, G6, t6, 0.1, HOOKS); }
  Math.random = realRandom;
  check('police drop a decoy at your missile', cop6.decoysLeft === 5 && !(cop6.hullHp < (cop6.hullMax || Infinity)),
        'decoys left ' + cop6.decoysLeft);
  var G7 = makeG(true);
  var tr7 = fakeVictim(G7, { range: 3 });
  (G7.sys.missiles = []).push({ pos: V.clone(G7.ship.pos), vel: V.clone(G7.ship.vel), target: tr7,
    dmg: 42, accel: 0.09, born: 0, dies: 60, fuse: 0.09 });
  Math.random = function () { return 0; };
  var t7 = 0; while (t7 < 60 && G7.sys.missiles.length) { t7 += 0.1; Combat.updateMissiles(G7.sys, G7, t7, 0.1, HOOKS); }
  Math.random = realRandom;
  check('a trader has none', tr7.decoysLeft === undefined);
})();

section('--- jamming is loud, with no ID (2026-10-19) ---');
(function () {
  var G = makeG();
  var cop = (G.sys.patrols || []).filter(function (p) { return p.kind === 'police' && p.faction !== 'outlaw'; })[0];
  check('(fixture) a lawful police patrol to be seen by', !!cop);
  if (!cop) return;
  function placeAt(km) {
    cop.live = null; cop.scanned = false; cop.jamSeen = 0; cop.jamCited = false;
    var st = Sim.patrolState(cop, G.sys, G.t);
    G.ship.pos = V.addScaled(st.pos, { x: 1, y: 0, z: 0 }, km);
    G.ship.vel = V.clone(st.vel);
  }
  placeAt(Sim.WAKE_RANGE * 2);
  G.ship.ecmLoud = false;
  Sim.updateEncounters(G.sys, G.t, 0.01, G.ship);
  check('quiet, a cop twice the wake range off does not stir', !cop.live);
  placeAt(Sim.WAKE_RANGE * 2);
  G.ship.ecmLoud = true;
  Sim.updateEncounters(G.sys, G.t, 0.01, G.ship);
  check('jamming, it does - you are lit up', !!cop.live);
  /* Watched for long enough, close in, it writes you up. */
  placeAt(200);
  G.ship.ecmLoud = true;
  var rep = null;
  /* The test ship is not flown, so hold it 200 km off the cop each step
   * (otherwise the woken cop drifts off at orbital speed). */
  for (var k = 0; k < 60 && !rep; k++) {
    if (cop.live) { G.ship.pos = V.addScaled(cop.live.pos, { x: 1, y: 0, z: 0 }, 200); G.ship.vel = V.clone(cop.live.vel); }
    var r = Sim.updateEncounters(G.sys, G.t, 0.5, G.ship); rep = r.jamReport || null;
  }
  check('a cop that watches a jammer cites it', !!rep && rep.kind === 'police' && rep.faction !== 'outlaw' && rep.jamSeen >= Sim.ECM_CITE_S,
        rep ? (rep === cop ? 'the one placed' : 'a nearer cop, ' + (rep.name || rep.id)) + ' after ' + rep.jamSeen.toFixed(1) + ' s' : 'none');
  var before = G.wanted[cop.faction] || 0;
  if (rep) cop = rep;
  before = G.wanted[cop.faction] || 0;
  Combat.citeJamming(G, cop, HOOKS);
  check('for a citation', (G.wanted[cop.faction] || 0) - before === Combat.JAM_CITATION);
  var again = null;
  for (var j = 0; j < 60; j++) { var r2 = Sim.updateEncounters(G.sys, G.t, 0.5, G.ship); if (r2.jamReport === cop) again = r2.jamReport; }
  check('once a cop, not every frame', again === null);
  /* And the hold is searched, always. */
  var G2 = makeG(); G2.sys.crimeScore = 100;
  var p2 = fakeVictim(G2, { kind: 'police', cls: 'police', faction: 'lawfac' });
  var realRandom = Math.random;
  Math.random = function () { return 0.99; };
  G2.ship.ecmLoud = true;
  var sr = Combat.resolveScan(G2, p2, HOOKS);
  Math.random = realRandom;
  check('a jamming hull is always searched', sr.searched === true);
  var G3 = makeG(); G3.ship.fit.internal0 = 'ecm'; G3.ecmOn = true;
  Combat.updateCountermeasures(G3.sys, G3, 0, 0.1, HOOKS);
  var loudOut = G3.ship.ecmLoud;
  G3.ecmOn = false;
  Combat.updateCountermeasures(G3.sys, G3, 0.1, 0.1, HOOKS);
  check('the switch is what makes you loud', loudOut === true && G3.ship.ecmLoud === false);
})();

section('--- stolen ore and the scan (prospectors, 2026-10-18) ---');
(function () {
  require('../src/claims.js');
  var realRandom = Math.random;
  var G = makeG();
  G.sys.crimeScore = 40;
  var cop = fakeVictim(G, { kind: 'police', cls: 'police', faction: 'lawfac' });
  G.ship.cargo = { ores: 12 }; G.ship.hot = { ores: 5 }; G.ship.drones = 2; G.ship.hotDrones = 1;
  /* Searched (first roll), and an inspector who will not be bought (second). */
  var rolls = 0;
  Math.random = function () { return rolls++ === 0 ? 0.01 : 0.99; };
  var r = Combat.resolveScan(G, cop, HOOKS);
  Math.random = realRandom;
  check('a scan finds the hot tonnes and only those', r.contraband && G.ship.cargo.ores === 7 && !(G.ship.hot.ores > 0),
        (r.seized || []).join(', '));
  check('and the stolen drone, not yours', G.ship.drones === 1 && G.ship.hotDrones === 0);
  check('and fines you for it', G.wanted.lawfac > 0, Math.round(G.wanted.lawfac) + ' cr');
  var G2 = makeG();
  G2.sys.crimeScore = 40;
  var pir = fakeVictim(G2, { kind: 'police', cls: 'police', faction: 'outlaw' });
  G2.ship.cargo = { ores: 12 }; G2.ship.hot = { ores: 12 };
  Math.random = function () { return 0.01; };
  var r2 = Combat.resolveScan(G2, pir, HOOKS);
  Math.random = realRandom;
  check('an outlaw inspector does not care whose ore it was', !r2.contraband && G2.ship.cargo.ores === 12);
})();

section('--- contraband and the scan ---');
(function () {
  check('the catalogue lists narcotics and arms as contraband',
        Eco.BY_ID.narcotics && Eco.BY_ID.narcotics.contraband === true &&
        Eco.BY_ID.arms && Eco.BY_ID.arms.contraband === true);

  var realRandom = Math.random;

  // A hail that rolls above the search chance: routine, nothing happens.
  var G = makeG();
  G.sys.crimeScore = 40;           // searchChance = 1 - 0.4*0.85 = 0.66
  var cop = fakeVictim(G, { kind: 'police', cls: 'police', faction: 'lawfac' });
  Math.random = function () { return 0.99; };
  var r1 = Combat.resolveScan(G, cop, HOOKS);
  Math.random = realRandom;
  check('a lucky roll waves you through', r1.searched === false);

  // A search that finds a clean hold.
  G.ship.cargo = { grain: 10 };
  Math.random = function () { return 0.01; };
  var r2 = Combat.resolveScan(G, cop, HOOKS);
  Math.random = realRandom;
  check('a clean hold is searched and cleared',
        r2.searched === true && r2.contraband === false && G.ship.cargo.grain === 10);
  check('clearance costs nothing', !(G.wanted.lawfac > 0));

  // A search that finds narcotics: seized, fined, and standing takes a hit.
  var G2 = makeG();
  G2.sys.crimeScore = 40;
  G2.standing.lawfac = 20;
  var cop2 = fakeVictim(G2, { kind: 'police', cls: 'police', faction: 'lawfac' });
  G2.ship.cargo = { grain: 5, narcotics: 10 };
  Sim.refreshShip(G2.ship);
  /* TWO ROLLS NOW, NOT ONE, and pinning Math.random to a constant stopped
   * being enough the moment the bribe branch landed. The old test forced
   * 0.01 to guarantee the search — and that same 0.01 then sailed under the
   * bribe chance, so the inspector took a payoff, nothing was seized, and
   * the result carried no `fine` at all. Four checks failed and the code was
   * innocent.
   *
   * So: feed a SEQUENCE. Low first (the search happens), high second (this
   * inspector is not for sale). A test that pins a shared source of
   * randomness has to know how many times the code under it draws. */
  function rolls(seq) {
    var n = 0;
    return function () { return seq[Math.min(n++, seq.length - 1)]; };
  }
  Math.random = rolls([0.01, 0.99]);
  var r3 = Combat.resolveScan(G2, cop2, HOOKS);
  Math.random = realRandom;
  check('a dirty hold is caught', r3.searched === true && r3.contraband === true);
  check('and this one would not take a bribe', !r3.bribed, JSON.stringify(r3));
  check('the contraband is seized, the legal freight is not',
        !(G2.ship.cargo.narcotics > 0) && G2.ship.cargo.grain === 5);
  check('the fine matches the tonnage and the severity',
        r3.fine === Math.round(Combat.fineFor(10, 1)) &&
        G2.wanted.lawfac === r3.fine, String(r3.fine));
  check('and the faction likes you less for it', Missions.standing(G2, 'lawfac') < 20);

  /* The ladder itself: vice, then war, then naval materiel. Asserted as an
   * ORDER rather than three magic numbers, so retuning the multipliers is a
   * one-line change and this still guards the thing that matters. */
  check('arms are a worse crime than narcotics, and naval fuel worse again',
        Combat.fineFor(10, 1) < Combat.fineFor(10, 2) &&
        Combat.fineFor(10, 2) < Combat.fineFor(10, 3),
        [1, 2, 3].map(function (s) { return Combat.fineFor(10, s); }).join(' < '));
  check('and ten tonnes of naval fuel still costs less than dumping waste in a hold',
        Combat.fineFor(10, 3) < Combat.WASTE_FINE,
        Combat.fineFor(10, 3) + ' vs ' + Combat.WASTE_FINE);

  /* Military drive fuel is the case that forces "contraband depends on who
   * is asking": a legal commodity that is an offence only in the hold of
   * somebody the navy has not licensed. */
  var Gm = makeG();
  Gm.standing = { lawfac: 0 };
  check('naval fuel is contraband to a pilot with no standing',
        Combat.contrabandSeverity(Gm, 'milfuel', 'lawfac') === 3);
  Gm.standing.lawfac = Combat.MILFUEL_LICENCE_STANDING;
  check('and perfectly legal to one the navy has cleared',
        Combat.contrabandSeverity(Gm, 'milfuel', 'lawfac') === 0);
  check('narcotics are illegal to everybody, standing or not',
        Combat.contrabandSeverity(Gm, 'narcotics', 'lawfac') === 1 &&
        Combat.contrabandSeverity(Gm, 'arms', 'lawfac') === 2);
  check('and grain never is', Combat.contrabandSeverity(Gm, 'grain', 'lawfac') === 0);

  // The search floor: even a lawless system searches you sometimes.
  var G3 = makeG();
  G3.sys.crimeScore = 100;         // searchChance floors at SEARCH_FLOOR
  var cop3 = fakeVictim(G3, { kind: 'police', cls: 'police', faction: 'lawfac' });
  Math.random = function () { return Combat.SEARCH_FLOOR - 1e-6; };
  var r4 = Combat.resolveScan(G3, cop3, HOOKS);
  Math.random = realRandom;
  check('the most permissive world still has a search floor', r4.searched === true);

  // The mission board never hands out contraband as legal freight.
  var galaxy = Galaxy.build('kawartha');
  var Ggen = makeG();
  var boards = [];
  (Ggen.sys.ports || []).forEach(function (p) {
    boards.push.apply(boards, Missions.boardAt(p, Ggen.sys, galaxy, galaxy.home, 1000));
  });
  check('no haul contract ever moves contraband',
        boards.every(function (o) { return !Eco.BY_ID[o.cid] || !Eco.BY_ID[o.cid].contraband; }));
})();

section('--- the save file ---');
(function () {
  var G = makeG();
  G.seed = 'kawartha';
  G.galaxy = Galaxy.build('kawartha');
  G.here = G.galaxy.home;
  G.visited = {}; G.visited[G.here.id] = true;
  G.t = 123456;
  G.ship.credits = 7777;
  G.ship.cargo = { grain: 5 };
  G.ship.missiles = 3;
  G.standing = { fac1: 12 };
  G.wanted = { fac2: 450 };
  G.missions = [{ id: 'm1', type: 'haul', cid: 'grain', tonnes: 5, pay: 100,
                  deadline: 999999, faction: 'fac1', text: 'test', toPortId: 'p1' }];
  G.ledgerLog = [];

  check('the save writes', Save.store(G));
  var data = Save.load('kawartha');
  check('and reads back', !!data && data.ship.credits === 7777);
  check('a save for another seed is not this one', Save.load('elsewhere') === null);

  // Restore into a fresh career.
  var G2 = makeG();
  G2.seed = 'kawartha';
  G2.galaxy = Galaxy.build('kawartha');
  G2.here = G2.galaxy.home;
  G2.visited = {};
  Save.restore(G2, data, {});
  check('time, money, hold and warrants all survive the round trip',
        G2.t === 123456 && G2.ship.credits === 7777 &&
        G2.ship.cargo.grain === 5 && G2.wanted.fac2 === 450 &&
        G2.ship.missiles === 3 && G2.missions.length === 1);
  check('position survives to the metre',
        V.dist(G2.ship.pos, G.ship.pos) < 1e-6);

  Save.clear('kawartha');
  check('N really deletes it', Save.load('kawartha') === null);
})();

section('--- a lent heavy bay survives a save (2026-11-03) ---');
(function () {
  /* ship.lentBay was not written, so a small hull saved in the heavy bay
   * it had been lent came back through assignBerth as an ordinary arrival
   * and was parked in a small berth. Find a port that lends its heavy
   * bay, berth her in it, save, restore into a fresh career: same berth. */
  var s2 = Gen.generateSystem('queue-sweep-1'), port = null;
  s2.ports.forEach(function (p) {
    if (port || !p.docking || p.surface || p.seaPlatform) return;
    for (var k2 = 0; k2 < 40 && !port; k2++) if (Sim.berthStatus(p, s2, k2 * 4000, { cls: 'courier', dryMass: 80 }).lend) port = p;
  });
  check('there is a port with a heavy bay to lend', !!port);
  if (!port) return;
  var G = makeG();
  G.sys = s2; G.seed = 'kawartha'; G.galaxy = Galaxy.build('kawartha'); G.here = G.galaxy.home;
  G.visited = {}; G.ledgerLog = [];
  G.ship.dryMass = 80;
  G.ship.lentBay = port.id;
  Sim.dockShip(G.ship, port, s2, G.t);
  var lent = G.ship.dockOffset && G.ship.dockOffset.berth;
  var plain = Sim.assignBerth({ cls: 'courier', dryMass: 80 }, port);
  check('docked in the heavy bay it was lent, not the berth a stranger gets', lent === 0 && plain !== 0,
        lent + ' lent, ' + plain + ' otherwise');
  var data = JSON.parse(JSON.stringify(Save.snapshot(G)));
  check('the save writes which port lent it', data.ship.lentBay === port.id);
  var G2 = makeG();
  G2.sys = s2; G2.seed = 'kawartha'; G2.galaxy = G.galaxy; G2.here = G.galaxy.home; G2.visited = {};
  G2.ship.dryMass = 80;
  Save.restore(G2, data, {});
  check('and she comes back in that bay', G2.ship.docked === port.id && G2.ship.dockOffset &&
        G2.ship.dockOffset.berth === lent && G2.ship.lentBay === port.id,
        'docked ' + G2.ship.docked + ' berth ' + (G2.ship.dockOffset && G2.ship.dockOffset.berth));
  /* A save from before the field: loads as not lent, as it was. */
  delete data.ship.lentBay;
  var G3 = makeG();
  G3.sys = s2; G3.seed = 'kawartha'; G3.galaxy = G.galaxy; G3.here = G.galaxy.home; G3.visited = {};
  G3.ship.dryMass = 80;
  Save.restore(G3, data, {});
  check('an older save with no lentBay loads, as an ordinary berth', G3.ship.lentBay === null && G3.ship.docked === port.id);
})();

/* The exploit this closes: waste pays you at PICKUP, so jettisoning it
 * used to keep the whole payout at zero cost — faster and richer than the
 * disposal run the payout exists to fund. The fix is not a price change,
 * because no price is wrong; it is that dumping is now a crime. */
section('--- dumping reactor waste ---');
(function () {
  // Force the report roll on: strict system, everyone talks.
  function strict(G) { G.sys.crimeScore = 0; }
  function lawless(G) { G.sys.crimeScore = 100; }

  /* Deep space plus one planted witness, so the only thing that can see
   * the dump is the thing the test put there. In orbit you are inside
   * WITNESS_RANGE of stations and rail traffic, which is realistic and
   * useless for asserting WHO reported it. */
  var G = makeG(true);
  strict(G);
  fakeVictim(G, { name: 'Witness', faction: 'testfac', range: 10 });
  var r = Combat.dumping(G.sys, G, 0, 'waste', 4, HOOKS);
  check('a witnessed dump in a strict system is reported',
        r && r.witnessed && r.reported, JSON.stringify(r));
  check('the fine scales with tonnage',
        r.fine === Math.round(4 * Combat.DUMPING_FINE_PER_TONNE),
        r.fine + ' cr for 4t');
  check('a witness that is itself an authority takes the bounty',
        G.wanted.testfac === r.fine, JSON.stringify(G.wanted));

  /* A factionless bystander reports it to whoever holds the system, rather
   * than the fine being pinned on the ship that happened to be looking. */
  var Gj = makeG(true);
  strict(Gj);
  // fakeVictim defaults the faction, so strip it back off: the point of
  // this case is a witness with no jurisdiction of its own.
  delete fakeVictim(Gj, { name: 'Bystander', range: 10 }).faction;
  var rj = Combat.dumping(Gj.sys, Gj, 0, 'waste', 2, HOOKS);
  var holder = Gj.sys.factions && Gj.sys.factions[0] && Gj.sys.factions[0].id;
  check('a bystander reports it to the system authority',
        rj.reported && rj.faction === holder && Gj.wanted[holder] === rj.fine,
        rj.faction + ' vs holder ' + holder);

  /* The economic claim, and the whole point of the exercise: loading waste
   * and dumping it must not beat loading it and delivering it. Payout is
   * 310-620 cr/t at the producer, disposal 130-190 cr/t at the sink, so an
   * honest run nets at worst 310-190 = 120 cr/t. Dumping nets the payout
   * minus the fine, and that has to be worse. */
  var worstHonest = 310 - 190;
  var bestDump = 620 - Combat.DUMPING_FINE_PER_TONNE;
  check('dumping is worse per tonne than disposing, even at best odds',
        bestDump < worstHonest,
        bestDump + ' cr/t dumped vs ' + worstHonest + ' cr/t hauled');

  // Nobody around: geometry alone clears you, whatever the law says.
  var G2 = makeG(true);
  strict(G2);
  var r2 = Combat.dumping(G2.sys, G2, 0, 'waste', 4, HOOKS);
  check('an unwitnessed dump costs nothing',
        r2 && !r2.witnessed && !r2.reported &&
        !Object.keys(G2.wanted).length);

  // Lawless system, witness present: the floor still bites sometimes, so
  // this asserts the distribution rather than a single roll.
  var G3 = makeG(true);
  lawless(G3);
  fakeVictim(G3, { name: 'Witness', faction: 'testfac', range: 10 });
  var reported = 0;
  for (var i = 0; i < 400; i++) {
    G3.wanted = {};
    if (Combat.dumping(G3.sys, G3, 0, 'waste', 1, HOOKS).reported) reported++;
  }
  check('a lawless system reports it only rarely',
        reported > 0 && reported < 400 * 0.4,
        reported + '/400 reported');

  // Ordinary cargo is your property. Dumping it is not anyone's business.
  var G4 = makeG(true);
  strict(G4);
  fakeVictim(G4, { name: 'Witness', faction: 'testfac', range: 10 });
  check('jettisoning legal cargo is not a crime',
        Combat.dumping(G4.sys, G4, 0, 'grain', 20, HOOKS) === null &&
        !Object.keys(G4.wanted).length);
})();

/* Docking clearance. The rule is soft by design — the clamps still take an
 * uncleared ship — so what these guard is that the PRICE actually lands, and
 * that a granted clearance is spent rather than permanent. */
section('--- docking clearance ---');
(function () {
  function portIn(G) {
    var p = G.sys.ports && G.sys.ports[0];
    if (p && !p.faction) p.faction = 'testfac';
    return p;
  }

  var G = makeG();
  var port = portIn(G);
  check('a port exists to hail', !!port);
  if (!port) return;

  check('you start uncleared', !Combat.isCleared(G, port));

  var r = Combat.requestClearance(G, port, HOOKS);
  check('a clean pilot is granted clearance', r.granted && Combat.isCleared(G, port));
  check('and the port says so in words', /granted/i.test(r.text), r.text);

  // Arriving cleared costs nothing, and spends the clearance.
  check('arriving cleared is free', Combat.arriveAtPort(G, port, HOOKS) === null);
  check('and the clearance is spent, not permanent', !Combat.isCleared(G, port));

  /* Arriving unannounced is an offence rather than a refusal — the whole
   * point of the soft gate. */
  var G2 = makeG();
  var p2 = portIn(G2);
  G2.sys.crimeScore = 0;                       // strict: full price
  var off = Combat.arriveAtPort(G2, p2, HOOKS);
  check('arriving uncleared costs a flat 500', off && off.fine === 500,
        JSON.stringify(off));
  check('and the bounty lands on the port owner',
        G2.wanted[off.faction] === off.fine);
  check('the faction thinks less of you',
        (G2.standing[off.faction] || 0) < 0);

  /* The citation is the smaller half. FUGITIVE is the part that bites. */
  check('and it makes you a fugitive', Combat.isFugitive(G2, off.faction));
  check('which the faction acts on immediately, bounty threshold or not',
        Combat.wantedHere(G2, off.faction) &&
        G2.wanted[off.faction] < Combat.WANTED_HUNT,
        'owed ' + G2.wanted[off.faction] + ' vs hunt threshold ' + Combat.WANTED_HUNT);
  check('so their ports shut too', Combat.dockRefused(G2, p2));

  /* The flat fine does not move with local tolerance any more — a lawless
   * frontier charges the same 500. What tolerance still decides is how
   * hard they come after you for it. */
  var G3 = makeG();
  var p3 = portIn(G3);
  G3.sys.crimeScore = 100;
  var lax = Combat.arriveAtPort(G3, p3, HOOKS);
  check('a lawless port charges the same flat citation', lax.fine === off.fine,
        lax.fine + ' cr vs ' + off.fine + ' cr');

  /* Two ways out, and only two. */
  var G7 = makeG();
  var p7 = portIn(G7);
  Combat.arriveAtPort(G7, p7, HOOKS);
  G7.ship.credits = 100000;
  var paid = Combat.payFugitive(G7);
  check('paying it off clears the status', paid > 0 && !Combat.isFugitive(G7),
        paid + ' cr');
  check('and reopens the door', !Combat.dockRefused(G7, p7));

  var G8 = makeG();
  var p8 = portIn(G8);
  Combat.arriveAtPort(G8, p8, HOOKS);
  G8.ship.credits = 0;
  check('and you cannot pay what you have not got', Combat.payFugitive(G8) < 0);
  var fled = Combat.fleeSystem(G8);
  check('running for it ends the pursuit', !!fled && !Combat.isFugitive(G8));
  check('but the citation is still on the books',
        (G8.wanted[fled.faction] || 0) > 0,
        G8.wanted[fled.faction] + ' cr outstanding');

  /* ---- THE PORT CALLS YOU -----------------------------------------------
   * Clearance was three keystrokes with the answer "yes" almost every time,
   * and forgetting it once cost a fine, a standing hit and a FUGITIVE flag
   * — which shut every door in the system, including the one an open
   * mission needed. So a port with room now hails an approaching ship.
   *
   * The half that matters is the SILENCE. A refusal must not be announced,
   * or a wanted pilot is nagged by every marker they drift past, and the
   * port going quiet becomes the signal that something is wrong. So these
   * check what was SAID as well as what was granted. */
  (function () {
    var heard;
    var LOUD = { say: function (m) { heard.push(m); }, sound: function () {} };

    var Ga = makeG();
    var pa = portIn(Ga);
    heard = [];
    var auto = Combat.autoClearance(Ga, pa, LOUD, { full: false });
    check('a port with room clears an approaching ship without being asked',
          !!auto && auto.granted && Combat.isCleared(Ga, pa));
    check('and it hails you rather than clearing you in silence',
          heard.length === 1 && /cleared in/i.test(heard[0]), heard.join(' | '));
    check('the grant is marked as the port\'s own, not an answer to a hail',
          auto.auto === true);

    /* Once cleared it stops talking. A port repeating itself twice a second
     * for the whole approach would bury every other message. */
    heard = [];
    check('a ship already cleared is not hailed again',
          Combat.autoClearance(Ga, pa, LOUD, { full: false }) === null);
    check('and nothing is said', heard.length === 0, heard.join(' | '));

    /* And it settles the arrival, which is the entire point: this is the
     * trap it exists to close. Checked last because arriving SPENDS the
     * clearance, and a spent clearance is an uncleared ship again. */
    check('so arriving costs nothing', Combat.arriveAtPort(Ga, pa, LOUD) === null);
    check('and the clearance is spent like any other',
          !Combat.isCleared(Ga, pa));

    var Gb = makeG();
    var pb = portIn(Gb);
    Gb.wanted = {}; Gb.wanted[pb.faction] = 5000;     // over WANTED_HUNT
    heard = [];
    check('a wanted pilot is not cleared on approach',
          Combat.autoClearance(Gb, pb, LOUD, { full: false }) === null &&
          !Combat.isCleared(Gb, pb));
    check('and the port does not say why unless hailed', heard.length === 0,
          heard.join(' | '));

    var Gc2 = makeG();
    var pc2 = portIn(Gc2);
    heard = [];
    check('a full port is not cleared on approach',
          Combat.autoClearance(Gc2, pc2, LOUD,
                               { full: true, capacity: 4, occupied: 4, waitFor: 120 }) === null &&
          !Combat.isCleared(Gc2, pc2));
    check('and says nothing about it either', heard.length === 0, heard.join(' | '));

    /* HAILING STILL WORKS, and it is now the way you find out WHY. The
     * refusal wording is the same one it always was, because it is the same
     * function underneath. */
    var asked = Combat.requestClearance(Gc2, pc2, LOUD,
                                        { full: true, capacity: 4, occupied: 4, waitFor: 120 });
    check('hailing a full port still explains itself',
          !asked.granted && asked.reason === 'full' && /berths occupied/i.test(asked.text),
          asked.text);

    /* A BERTH THE PORT PROMISED IS NOT A BERTH YOU STOLE.
     *
     * The two offences used to stack, and the stacking was the bug: the
     * port clears a ship on approach (it has room), the timetable fills
     * the last small berth during the flight in, and the arrival books a
     * queue jump against a pilot who did exactly as they were told —
     * plus, because arriving into a full port with clearance ALSO left
     * the clearance unspent in the old ordering, the uncleared citation
     * on top of it.
     *
     * A brand-new career found it. newGame grants clearance for the berth
     * it puts you in; on a seed whose home port happened to be busy at
     * t=0 the first line a player ever read was being logged for taking
     * someone's berth, printed over the line telling them which key
     * launches.
     *
     * Both halves are pinned, because only the pair says what the rule
     * is: cleared costs nothing, uncleared at the same full port still
     * books the jump. */
    var Ge = makeG();
    var pe = portIn(Ge);
    var FULL = { full: true, capacity: 6, occupied: 6, waitFor: 300 };
    Combat.requestClearance(Ge, pe, LOUD);              // granted: asked before the rush
    check('cleared before the rush', Combat.isCleared(Ge, pe));
    var arrE = Combat.arriveAtPort(Ge, pe, LOUD, FULL);
    check('arriving cleared into a port that filled up costs nothing',
          arrE === null, JSON.stringify(arrE));
    check('and no queue jump is on the record',
          !(Ge.queueJumps && Ge.queueJumps[pe.faction]),
          JSON.stringify(Ge.queueJumps));
    check('and the clearance was still spent on arriving',
          !Combat.isCleared(Ge, pe));

    var Gf = makeG();
    var pf = portIn(Gf);
    var arrF = Combat.arriveAtPort(Gf, pf, LOUD, FULL);
    check('but barging into a full port uncleared is still cutting the line',
          !!(arrF && arrF.queueJump), JSON.stringify(arrF));
    check('and is still an unannounced arrival on top of it',
          !!(arrF && arrF.fugitive));

    /* AND LAUNCH IS UNTOUCHED. Asking to leave is the half with a decision
     * in it; nothing here automates it. */
    var Gd = makeG();
    var pd = portIn(Gd);
    Combat.autoClearance(Gd, pd, LOUD, { full: false });
    check('being cleared IN does not clear you to launch',
          typeof Combat.requestLaunch === 'function' &&
          !(Gd.ship.launchCleared && Gd.ship.launchCleared[pd.id]));
  })();

  // Refusals: a bounty, and a faction that hates you.
  var G4 = makeG();
  var p4 = portIn(G4);
  G4.wanted = {}; G4.wanted[p4.faction] = 5000;      // over WANTED_HUNT
  var denied = Combat.requestClearance(G4, p4, HOOKS);
  check('a wanted pilot is refused', !denied.granted && denied.reason === 'wanted');
  check('and stays uncleared', !Combat.isCleared(G4, p4));

  var G5 = makeG();
  var p5 = portIn(G5);
  G5.standing = {}; G5.standing[p5.faction] = -80;
  var hated = Combat.requestClearance(G5, p5, HOOKS);
  check('so is one the faction is hostile to',
        !hated.granted && hated.reason === 'hostile');

  /* Getting out is its own permission, refused for its own reasons. */
  var G9 = makeG();
  var p9 = portIn(G9);
  check('you are not cleared to launch by default', !Combat.launchCleared(G9, p9));
  var lr = Combat.requestLaunch(G9, p9, HOOKS);
  check('a clean pilot is cleared to launch',
        lr.granted && Combat.launchCleared(G9, p9));
  Combat.spendLaunch(G9);
  check('and it is spent on the way out, not permanent',
        !Combat.launchCleared(G9, p9));

  /* Docking clearance is NOT launch clearance — the doors do not open
   * just because they once let you in. */
  var G10 = makeG();
  var p10 = portIn(G10);
  Combat.requestClearance(G10, p10, HOOKS);
  check('being cleared to dock does not clear you to leave',
        Combat.isCleared(G10, p10) && !Combat.launchCleared(G10, p10));

  /* And a warrant collected while you were parked keeps you parked. */
  var G11 = makeG();
  var p11 = portIn(G11);
  G11.wanted = {}; G11.wanted[p11.faction] = 5000;
  var lrDenied = Combat.requestLaunch(G11, p11, HOOKS);
  check('a wanted pilot is not let out', !lrDenied.granted &&
        lrDenied.reason === 'wanted' && !Combat.launchCleared(G11, p11));

  /* THE DOORS. They are a readout of a permission, not a state of their
   * own — which is what makes them impossible to get out of step. Both
   * permissions are spent when they are used, so the doors open when you
   * are told to come ahead, shut behind you once you are down, open again
   * when you are cleared to leave, and shut once you are out. */
  var G12 = makeG();
  /* Explicitly a GROUND port: only a shaft has doors, and ports[0] is as
   * likely as not to be a wheel in orbit. */
  var p12 = (G12.sys.ports || []).filter(function (p) { return p.surface; })[0];
  if (p12 && !p12.faction) p12.faction = 'testfac';
  check('a ground port exists to hail', !!p12);
  check('the doors start shut', !Combat.doorsOpen(G12, p12));
  Combat.requestClearance(G12, p12, HOOKS);
  check('clearance to dock opens them', Combat.doorsOpen(G12, p12));
  Combat.arriveAtPort(G12, p12, HOOKS);
  check('and they shut behind you once you are down',
        !Combat.doorsOpen(G12, p12));
  Combat.requestLaunch(G12, p12, HOOKS);
  check('clearance to launch opens them again', Combat.doorsOpen(G12, p12));
  Combat.spendLaunch(G12);
  check('and they shut behind you on the way out',
        !Combat.doorsOpen(G12, p12));

  var G13 = makeG();
  var orb13 = { id: 'orb-1', name: 'Wheel', faction: 'civil', surface: false };
  Combat.requestClearance(G13, orb13, HOOKS);
  check('an orbital dock has no shaft doors to open',
        Combat.isCleared(G13, orb13) && !Combat.doorsOpen(G13, orb13));

  // Leaving the system drops everything you were granted.
  var G6 = makeG();
  var p6 = portIn(G6);
  Combat.requestClearance(G6, p6, HOOKS);
  check('cleared before the jump', Combat.isCleared(G6, p6));
  Combat.clearAllClearances(G6);
  check('and not after it', !Combat.isCleared(G6, p6));
})();

/* ---- the control cabinet, and breaking into it ------------------------- */
console.log('\n--- freight you are carrying for somebody else ---');
(function () {
  /* accept() hands you the contract's cargo for nothing, which is the right
   * feel for a haul and left a hole you could drive a freighter through:
   * sell it at the next port and keep the whole value for a fee of a few
   * hundred credits. Twelve tonnes of AI cores is 50,400 cr of freight
   * against an 829 cr fee, and repricing the fuel chain would have made
   * that the best trade in the game. */
  var G = makeG();
  G.ship.cargo = {};
  G.missions = [];
  var offer = { id: 'h1', type: 'haul', cid: 'aicores', tonnes: 10,
                fromName: 'Somewhere', toPortId: 'b99', toName: 'Elsewhere',
                faction: 'testfac', pay: 800, deadline: 1e9, text: 'ten of cores' };
  var res = Missions.accept(G, offer, HOOKS);
  check('the contract hands over the freight', res.ok && G.ship.cargo.aicores === 10,
        JSON.stringify(G.ship.cargo));
  check('and none of it is yours to sell',
        Missions.sellableTonnes(G, 'aicores', 10) === 0,
        String(Missions.sellableTonnes(G, 'aicores', 10)));
  check('the refusal can name the contract holding it',
        !!Missions.bondHolder(G, 'aicores') &&
        Missions.bondHolder(G, 'aicores').toName === 'Elsewhere');

  /* YOUR OWN CARGO OF THE SAME THING IS STILL YOURS. The hold is a bag of
   * tonnages rather than a list of crates, so the only honest question is
   * how much of this commodity is spoken for — and the answer has to leave
   * the rest alone. */
  G.ship.cargo.aicores = 14;
  check('cargo of your own on top of it still sells',
        Missions.sellableTonnes(G, 'aicores', 14) === 4,
        String(Missions.sellableTonnes(G, 'aicores', 14)));

  /* AND DELIVERING RELEASES IT, which is the other half: a rule that
   * outlived the contract would leave the hold permanently poisoned. */
  G.missions = [];
  check('a finished contract frees the hold again',
        Missions.sellableTonnes(G, 'aicores', 14) === 14);

  /* Anything with no contract against it is untouched. */
  check('and ordinary cargo was never bonded',
        Missions.sellableTonnes(G, 'grain', 6) === 6);
})();

console.log('\n--- two racks, and which one is on the trigger ---');
(function () {
  /* Astra: N racks off the MISSILES table, both firable, selectable in the
   * yard. What was here before was one counter and one type id, so the
   * choice between a certified Hawk and a crate of bootlegs was made at the
   * shop and could not be revisited in flight - to carry both you had to
   * sell one, and the interesting decision had nowhere to happen. */
  var G = makeG();
  var s = G.ship;
  s.credits = 100000;
  check('the hull says how many racks it has', Combat.rackSlots(s) >= 1,
        String(Combat.rackSlots(s)));

  Combat.buyOutfit(G, 'missile', 'hawk');
  Combat.buyOutfit(G, 'missile', 'hawk');
  check('buying starts a rack', Combat.rackList(s).length === 1 && s.missiles === 2,
        JSON.stringify(Combat.rackList(s)));
  check('and arms it', s.missileId === 'hawk');

  /* A SECOND TYPE IS A SECOND RACK, which is the whole change: the old rule
   * refused this outright. */
  Combat.buyOutfit(G, 'missile', 'bootleg');
  var racks = Combat.rackList(s);
  check('a second type starts a second rack', racks.length === 2,
        racks.map(function (r) { return r.id + ':' + r.n; }).join(' '));
  check('and the first rack is untouched', racks.filter(function (r) {
    return r.id === 'hawk'; })[0].n === 2);
  check('the armed one is still the first', s.missileId === 'hawk' && s.missiles === 2);

  /* A GREY CRATE HAS ITS OWN QUALITY, per rack rather than per ship, or
   * "is this crate the bad one" has no answer once you carry two. */
  var boot = racks.filter(function (r) { return r.id === 'bootleg'; })[0];
  check('a bootleg rack carries a batch of its own',
        typeof boot.batch === 'number', String(boot.batch));
  check('and the certified one does not',
        racks.filter(function (r) { return r.id === 'hawk'; })[0].batch === null);

  /* ARMING, which is what makes both firable. */
  Combat.armRack(s, 'bootleg');
  check('arming the other rack moves the trigger',
        s.missileId === 'bootleg' && s.missiles === boot.n,
        s.missileId + ' ' + s.missiles);
  check('and the batch follows it', s.missileBatch === boot.batch);
  var cycled = Combat.nextRack(s);
  check('and the cycle key comes back round', !!cycled && s.missileId === 'hawk',
        s.missileId);

  /* FIRING COMES OFF THE ARMED RACK, and nowhere else. */
  var victim = fakeVictim(G, { range: 6 });
  G.navTarget = { kind: 'ship', id: victim.id };
  var hawkBefore = Combat.rackList(s).filter(function (r) { return r.id === 'hawk'; })[0].n;
  var bootBefore = Combat.rackList(s).filter(function (r) { return r.id === 'bootleg'; })[0].n;
  Combat.fireMissile(G.sys, G, G.t, HOOKS);
  var hawkAfter = (Combat.rackList(s).filter(function (r) { return r.id === 'hawk'; })[0] || { n: 0 }).n;
  var bootAfter = Combat.rackList(s).filter(function (r) { return r.id === 'bootleg'; })[0].n;
  check('a shot comes off the armed rack', hawkAfter === hawkBefore - 1,
        hawkBefore + ' -> ' + hawkAfter);
  check('and not off the other one', bootAfter === bootBefore,
        bootBefore + ' -> ' + bootAfter);

  /* AN EMPTY RACK HANDS THE TRIGGER OVER rather than leaving it pointed at
   * an empty rail - a player with bootlegs left should not have to open a
   * menu to fire them. */
  while (s.missileId === 'hawk' && s.missiles > 0) {
    Combat.fireMissile(G.sys, G, G.t, HOOKS);
  }
  check('an empty rack hands the trigger to the next one',
        s.missileId === 'bootleg' && s.missiles > 0,
        s.missileId + ' ' + s.missiles);

  /* JETTISON TAKES THE ARMED RACK, not the magazine. With one rack those
   * were the same sentence; with two, dumping a clean crate of Hawks
   * because a bootleg hung on the rail beside it would punish the wrong
   * decision. */
  var G2 = makeG();
  G2.ship.credits = 100000;
  Combat.buyOutfit(G2, 'missile', 'hawk');
  Combat.buyOutfit(G2, 'missile', 'bootleg');
  Combat.armRack(G2.ship, 'bootleg');
  G2.hungSeeker = { until: 99, rack: G2.ship.missiles, kind: 'bootleg' };
  Combat.jettisonRack(G2, HOOKS);
  var left = Combat.rackList(G2.ship);
  check('jettison dumps the armed rack only',
        left.length === 1 && left[0].id === 'hawk', JSON.stringify(left));

  /* AND THE RACK LIMIT IS THE HULL'S. */
  var G3 = makeG();
  G3.ship.credits = 100000;
  G3.ship.hull = 'dart';
  Combat.setHull ? Combat.setHull(G3.ship, 'dart') : (G3.ship.hullId = 'dart');
  if (Combat.rackSlots(G3.ship) === 1) {
    Combat.buyOutfit(G3, 'missile', 'hawk');
    var refused = Combat.buyOutfit(G3, 'missile', 'bootleg');
    check('a hull with one rack cannot start a second', refused === null,
          String(refused));
  }

  /* A SAVE FROM BEFORE RACKS is one rack, built from the counter it kept.
   * Nothing runs at load time to do this; the first read does it. */
  var old = { missiles: 5, missileId: 'hawk', missileBatch: null, fit: {} };
  Combat.syncRacks(old);
  check('an old save becomes one rack', Combat.rackList(old).length === 1 &&
        Combat.rackList(old)[0].n === 5, JSON.stringify(Combat.rackList(old)));
})();

console.log('\n--- hailing a ship that is not shooting at you ---');
(function () {
  /* Astra: "the ability to hail other ships to ask for directions,
   * assistance or to trade." The interesting one is directions, because
   * once the chart is something you assemble by flying, the other ships in
   * the system are the only people who have BEEN anywhere. */
  var G = makeG();
  G.galaxy = Galaxy.build('kawartha');
  G.here = G.galaxy.home;
  G.charted = {}; G.charted[G.here.id] = true;
  var heard = [];
  var LOUD = { say: function (m) { heard.push(m); }, sound: function () {} };

  /* A traffic contact, shaped as Sim.trafficState hands one over. */
  var dst = G.sys.ports.filter(function (p) { return !!p.market; })[0];
  function contact(opts) {
    opts = opts || {};
    return {
      name: opts.name || 'Redsail Wain', hostile: !!opts.hostile,
      pos: V.addScaled(G.ship.pos, { x: 1, y: 0, z: 0 }, opts.range === undefined ? 20 : opts.range),
      route: opts.route || { id: 'r-test' },
      to: opts.to === undefined ? dst : opts.to,
      manifest: opts.manifest || [{ cid: 'ores', qty: 40 }]
    };
  }

  /* ---- directions, which are also a free sheet ---- */
  var c = contact();
  var before = Object.keys(G.charted).length;
  Combat.hailShip(G, G.sys, 0, c, 'directions', LOUD);
  check('a passing ship answers', heard.length > 0, heard[0]);
  check('and charts a system you had not been to',
        Object.keys(G.charted).length === before + 1,
        before + ' -> ' + Object.keys(G.charted).length);
  /* ONCE. A ship knows what it knows; asking twice does not make it know
   * more, and without this the nearest freighter is an infinite chart. */
  heard = [];
  Combat.hailShip(G, G.sys, 0, c, 'directions', LOUD);
  check('but only once — a ship knows what it knows',
        Object.keys(G.charted).length === before + 1);
  check('and says so rather than repeating itself',
        /everything I know/.test(heard.join(' ')), heard.join(' | '));

  /* ---- range, which is the transmitter rather than the radar ---- */
  heard = [];
  var far = contact({ range: Combat.HAIL_RANGE_KM + 50 });
  Combat.hailShip(G, G.sys, 0, far, 'directions', LOUD);
  check('a ship out of transmitter range cannot be asked anything',
        /range/i.test(heard.join(' ')), heard.join(' | '));

  /* ---- and a hostile answers nothing ---- */
  heard = [];
  Combat.hailShip(G, G.sys, 0, contact({ hostile: true }), 'directions', LOUD);
  check('somebody shooting at you does not give directions',
        /does not answer/.test(heard.join(' ')), heard.join(' | '));

  /* ---- buying off a hull that is not a shop ---- */
  var G2 = makeG();
  G2.galaxy = G.galaxy; G2.here = G.here; G2.charted = { s0: true };
  G2.ship.credits = 20000;
  var c2 = contact();
  var quote = Combat.hailTrade(G2, c2);
  check('a loaded ship has something to sell', !!(quote && quote.buy), JSON.stringify(quote));
  var cash0 = G2.ship.credits;
  var res = Combat.hailShip(G2, G2.sys, 0, c2, 'buy', LOUD);
  check('and it arrives in your hold', !!res && G2.ship.cargo[res.bought] === res.qty,
        JSON.stringify(res));
  check('paid for at the quoted price',
        !!res && cash0 - G2.ship.credits === res.cost,
        cash0 + ' -> ' + G2.ship.credits);
  /* AND IT LEAVES THEIRS. Otherwise the same freighter is an infinite
   * warehouse, which is the trade version of the infinite chart above.
   *
   * Left their hold FOR THIS VOYAGE — the manifest itself is not touched.
   * It used to be: the purchase came off `route.out`, the template every
   * later sailing of the line reads, so buying six tonnes made the whole
   * line sail six tonnes light for the rest of the session. The ledger in
   * ShipTrade remembers per voyage instead. */
  var left = ShipTrade.board(G2, G2.sys, 0, c2).rows.filter(function (r) { return r.cid === 'ores'; })[0];
  check('and it leaves their hold', !!left && left.theirs === 40 - res.qty,
        JSON.stringify(left));
  check('without touching the manifest every later voyage reads',
        c2.manifest[0].qty === 40, String(c2.manifest[0].qty));

  /* ---- assistance, which is gated on actually being in trouble ---- */
  var G3 = makeG();
  G3.ship.credits = 20000;
  G3.ship.fuel = G3.ship.fuelCap;
  check('a ship with a full tank is told to fly on',
        Combat.hailAssist(G3, contact()) === null);
  G3.ship.fuel = G3.ship.fuelCap * 0.1;
  var aid = Combat.hailAssist(G3, contact());
  check('a nearly dry one gets an offer', !!aid && aid.tonnes > 0 && aid.cost > 0,
        JSON.stringify(aid));
  heard = [];
  var fuel0 = G3.ship.fuel, cred0 = G3.ship.credits;
  Combat.hailShip(G3, G3.sys, 0, contact(), 'assist', LOUD);
  check('and the fuel actually arrives', G3.ship.fuel > fuel0,
        fuel0.toFixed(2) + ' -> ' + G3.ship.fuel.toFixed(2));
  check('and it is not free', G3.ship.credits < cred0,
        cred0 + ' -> ' + G3.ship.credits);
  /* A RESCUE COSTS MORE THAN A PUMP. Out in the black is exactly where a
   * price should hurt, or the stranding the fuel model creates is not a
   * failure state at all. */
  check('and it costs more than a port would charge',
        aid.each > Eco.BY_ID.hydrogen.base * 1.5,
        aid.each + ' cr/t against a base of ' + Eco.BY_ID.hydrogen.base);
  check('but never more fuel than the tank can hold',
        G3.ship.fuel <= G3.ship.fuelCap + 1e-9,
        G3.ship.fuel.toFixed(2) + ' / ' + G3.ship.fuelCap);
})();

console.log('\n--- the control cabinet ---');
(function () {
  var G = makeG();
  var port = (G.sys.ports || []).filter(function (p) { return p.surface; })[0];
  check('a ground port exists to break into', !!port);
  if (!port) return;
  if (!port.faction) port.faction = 'testfac';

  var c = Gen.controlFor(port, G.sys);
  check('it has a control cabinet', !!c && !!c.security);

  /* DERIVED, NOT ROLLED. The difficulty is part of the world: it must be the
   * same lock when you come back to it, or the player cannot learn that a
   * core world is hard and a backwater is not. Read twice through a fresh
   * generation of the same system, not twice off the same object, since a
   * memo would make the second read trivially equal. */
  var sysAgain = Gen.generateSystem('kawartha');   // the seed makeG() uses
  var again = (sysAgain.ports || []).filter(function (p) {
    return p.id === port.id;
  })[0];
  check('the same port regenerates', !!again, again && again.name);
  if (again) {
    var c2 = Gen.controlFor(again, sysAgain);
    check('and its lock is the same lock — difficulty is derived',
          Math.abs(c2.security.hackDifficulty - c.security.hackDifficulty) < 1e-12,
          c.security.hackDifficulty.toFixed(6) + ' vs ' +
          c2.security.hackDifficulty.toFixed(6));
    check('and it stands in the same place',
          c2.at.x === c.at.x && c2.at.y === c.at.y);
  }
  check('the difficulty is never certain at either end',
        c.security.hackDifficulty >= 0.15 && c.security.hackDifficulty <= 0.95,
        String(c.security.hackDifficulty));

  /* An orbital clamp has no rock to stand a cabinet on. Null, so the caller
   * can say why rather than silently offering an option that does nothing. */
  var orb = (G.sys.ports || []).filter(function (p) { return !p.surface; })[0];
  if (orb) {
    check('an orbital dock has no cabinet', Gen.controlFor(orb, G.sys) === null);
    var rOrb = Combat.hackControl(makeG(), orb, HOOKS, 0);
    check('and refuses with a reason rather than throwing',
          rOrb.ok === false && rOrb.reason === 'nothing', rOrb.reason);
  }

  /* THE REFUSALS, each with its own reason. */
  var Gc = makeG();
  Combat.requestClearance(Gc, port, HOOKS);
  var rCleared = Combat.hackControl(Gc, port, HOOKS, 0);
  check('breaking into a door already open for you is refused',
        rCleared.ok === false && rCleared.reason === 'cleared', rCleared.reason);

  var Gf = makeG();
  Gf.ship.pos = { x: 9e9, y: 0, z: 0 };          // nowhere near it
  var rFar = Combat.hackControl(Gf, port, HOOKS, 0);
  check('out of range is refused, and says so',
        rFar.ok === false && rFar.reason === 'range', rFar.reason);

  /* THE BREACH ITSELF opens the doors — the same doors a clearance opens,
   * which is the whole integration. Forced rather than rolled: the roll is
   * deliberately unrepeatable, so a test that rolled would be flaky. */
  var Gb = makeG();
  check('the doors start shut', !Combat.doorsOpen(Gb, port));
  Gb.ship.breached = {};
  Gb.ship.breached[port.id] = true;
  check('a breach opens them', Combat.doorsOpen(Gb, port));
  check('and reads as breached here', Combat.breachedHere(Gb, port));

  /* ...but it is NOT a launch clearance. The model says the two are
   * separate and both are spent where they are used; a breach that let you
   * out as well would make the way out a non-event. */
  check('a breach is not a launch clearance',
        !Combat.launchCleared(Gb, port));
  /* Nor is it docking clearance: arriving on a forced door is still
   * arriving unannounced, and should still be booked as such. */
  check('nor is it docking clearance', !Combat.isCleared(Gb, port));

  /* Local to the system, like every other permission. */
  Combat.clearAllClearances(Gb);
  check('and it does not survive the jump', !Combat.breachedHere(Gb, port) &&
        !Combat.doorsOpen(Gb, port));

  /* A FAILED ATTEMPT IS LOUD. Forced by making it impossible to succeed:
   * difficulty 1e9 against any rating drives the odds to the 0.02 floor,
   * so this is not certain — run it until it fails, which it will at once.
   * The assertion is about what a failure DOES, not that one happened. */
  /* STAND BESIDE THE CABINET. makeG() parks the ship in a circular orbit,
   * which is nowhere near a cabinet bolted to a planet — the first version
   * of these two tests got 'range' two hundred times and reported that a
   * hopeless lock never fails. Placed through Sim.controlState so the test
   * asks the game where the thing is rather than guessing. */
  /* `at` is not optional. The cabinet is bolted to a rotating planet, so
   * "beside it" is only true at one instant — placing the ship at t=0 and
   * then hacking at t=100 put it back out of range, which is the same trap
   * the arrival-rail test fell into comparing two poses eighteen seconds
   * apart. Position and attempt must share a clock. */
  function standAtCabinet(g, p, at) {
    var cs = Sim.controlState(p, g.sys, at);
    if (cs) g.ship.pos = { x: cs.pos.x, y: cs.pos.y, z: cs.pos.z };
    return !!cs;
  }

  var Ga = makeG();
  var pa = (Ga.sys.ports || []).filter(function (p) { return p.surface; })[0];
  pa.faction = 'testfac';
  check('the ship can be put beside the cabinet', standAtCabinet(Ga, pa, 0));
  check('and is then in range', Sim.controlInRange(Ga.ship, pa, Ga.sys, 0));
  Gen.controlFor(pa, Ga.sys).security.hackDifficulty = 1e9;
  var owed0 = (Ga.wanted || {}).testfac || 0;
  var tries = 0, failed = null;
  while (tries++ < 200) {
    Ga.ship.hackAfter = 0;                       // ignore the panel cooldown
    /* AND FORGET ANY BREACH, which is what made this check flaky about one
     * run in fifty. `odds` is floored — Math.max(0.02, tool/(tool+diff)) —
     * so even a difficulty of 1e9 opens the door 2% of the time, and that
     * floor is deliberate: a lock nobody can ever pick is not a mechanic.
     * But once a try SUCCEEDS the port is breached, and every subsequent
     * call short-circuits to reason 'already' rather than rolling again —
     * so a lucky first attempt meant the loop ran all 200 times and never
     * saw the 'failed' it was waiting for.
     *
     * Clearing the breach each time makes every iteration an independent
     * roll, which is what "does a hopeless lock ever fail" was always
     * asking. 200 independent tries at 98% is as close to certain as this
     * suite gets. */
    if (Ga.ship.breached) Ga.ship.breached = {};
    var r = Combat.hackControl(Ga, pa, HOOKS, 0);
    if (!r.ok && r.reason === 'failed') { failed = r; break; }
  }
  check('a hopeless lock does fail', !!failed, tries + ' tries');
  if (failed) {
    check('and it trips the alarm', failed.alarm === true);
    check('booking a bounty with the cabinet OWNER',
          ((Ga.wanted || {}).testfac || 0) > owed0,
          owed0 + ' -> ' + ((Ga.wanted || {}).testfac || 0));
    check('which the same port then refuses to open for',
          Combat.dockRefused(Ga, pa) || !Combat.doorsOpen(Ga, pa));
  }

  /* The panel locks you out for a while, so this is not a button you hold. */
  var Gk = makeG();
  var pk = (Gk.sys.ports || []).filter(function (p) { return p.surface; })[0];
  standAtCabinet(Gk, pk, 100);          // same clock as the attempt below
  Gk.ship.hackAfter = 500;
  var rCool = Combat.hackControl(Gk, pk, HOOKS, 100);
  check('a locked panel refuses until it reopens',
        rCool.ok === false && rCool.reason === 'cooldown', rCool.reason);
  /* And out of range beats the cooldown, because it is the more actionable
   * of the two things wrong: "go there" is advice, "wait" is not, when you
   * would have had to go there anyway. */
  Gk.ship.pos = { x: 9e9, y: 0, z: 0 };
  check('but out of range is the answer when both are true',
        Combat.hackControl(Gk, pk, HOOKS, 100).reason === 'range');

  /* The bare rating, and the honest fact that no module beats it yet. */
  check('a bare attempt is worth the documented figure',
        Combat.breakerRating(makeG().ship) === Combat.HACK_SKILL,
        String(Combat.breakerRating(makeG().ship)));
})();

section('--- people in the back ---');
(function () {
  /* Astra: "Habitation Units that trade cargo space for ability to move
   * people?" — and, asked whether a bare hull could take a passenger or
   * two: no. The hab unit is the gate, which is what makes it a decision
   * about the ship rather than a bonus on top of one. */
  var G = makeG();
  var s = G.ship;
  var hullCap = Combat.HULLS[s.hullId].cargoCap;
  check('a bare hull has no berths at all', Combat.seatsOf(s) === 0);
  check('and its hold is the hull\'s', s.cargoCap === hullCap);

  var fit = Combat.canFit(s, 'habunit');
  check('a habitation unit fits an internal slot', fit.ok, fit.why);
  s.fit[fit.key] = 'habunit';
  Combat.syncLegacy(s);
  var hab = Combat.MODULES.habunit;
  check('it buys berths', Combat.seatsOf(s) === hab.seats,
        String(Combat.seatsOf(s)));
  check('and it pays for them out of the hold',
        s.cargoCap === hullCap - hab.hold,
        s.cargoCap + ' of ' + hullCap);

  /* DERIVED, NOT DECREMENTED. The hold is written from the hull every time
   * the fitting changes, so pulling the unit gives the tonnage back — the
   * decrementing version leaks eight tonnes per fit-and-sell and every
   * save that ever carried one drifts. */
  delete s.fit[fit.key];
  Combat.syncLegacy(s);
  check('pulling it gives the hold back exactly', s.cargoCap === hullCap,
        s.cargoCap + ' of ' + hullCap);
  check('and takes the berths with it', Combat.seatsOf(s) === 0);

  /* It is built INTO the hold, so it cannot be fitted around cargo that is
   * already in there — and the refusal says how much has to come off. */
  s.fit[fit.key] = 'habunit'; Combat.syncLegacy(s);
  delete s.fit[fit.key]; Combat.syncLegacy(s);
  s.cargo = { grain: hullCap - 2 };
  Sim.refreshShip(s);
  var tight = Combat.canFit(s, 'habunit');
  check('it will not fit around a full hold', !tight.ok, JSON.stringify(tight));
  check('and the refusal says how much has to come off',
        !!tight.why && /t off first/.test(tight.why), tight.why);
  s.cargo = {}; Sim.refreshShip(s);
})();

section('--- passage ---');
(function () {
  var G = makeG();
  var s = G.ship;
  s.credits = 20000;
  var fit = Combat.canFit(s, 'habunit');
  s.fit[fit.key] = 'habunit';
  Combat.syncLegacy(s);

  var offer = { id: 'pass-test', type: 'passage', souls: 3, tonnes: 0, cid: null,
                fromName: 'A', toPortId: 'nowhere', toName: 'B',
                faction: 'liftfac', pay: 2400, deadline: G.t + 4 * 86400,
                text: '3 aboard' };

  /* NO HAB, NO PASSAGE, and the refusal names the fitting rather than
   * saying no — a row that will not explain itself is a bug. */
  var bare = makeG();
  var why = Missions.passageRefusal(bare, offer);
  check('a ship with no berths is refused, in words', !!why && /habitation/.test(why), why);

  /* WHO YOU ARE TRAVELLING WITH. Both refusals read the same tables the
   * law reads, so a passenger cannot disagree with the customs officer who
   * would do the searching. */
  G.wanted.liftfac = Combat.WANTED_HUNT + 100;
  check('nobody boards a ship the local flag is hunting',
        /hunting/.test(Missions.passageRefusal(G, offer) || ''));
  G.wanted = {};
  check('with that cleared they will board', !Missions.passageRefusal(G, offer),
        Missions.passageRefusal(G, offer));

  var res = Missions.accept(G, offer, HOOKS);
  check('signing a passage puts people aboard rather than tonnes',
        res.ok && s.passengers === 3 && Sim.cargoMass(s) === 0,
        JSON.stringify({ ok: res.ok, p: s.passengers, hold: Sim.cargoMass(s) }));
  check('and the berths it used are no longer free',
        Combat.seatsFree(s) === Combat.seatsOf(s) - 3, String(Combat.seatsFree(s)));

  /* BEING SHOT AT. Recorded while it happens, because by the time anybody
   * is paying the hull is repaired and there is nothing left to read. */
  var clean = Missions.passageCut(G, G.missions[0]);
  Combat.damagePlayer(G, 12, HOOKS, 'kinetic', null);
  check('taking a hit with people aboard marks the contract',
        G.missions[0].rough === true);
  var rough = Missions.passageCut(G, G.missions[0]);
  check('and a rough trip pays less than a quiet one',
        rough.pay < clean.pay, rough.pay + ' vs ' + clean.pay);
  check('and costs standing on top of it', rough.standing < clean.standing);

  /* ARRIVING LATE. A late passage is not a late parcel: the people are
   * still aboard being late WITH you, so the contract does not expire out
   * from under them — it pays less. */
  var was = G.t;
  G.t = G.missions[0].deadline + 10;
  var late = Missions.passageCut(G, G.missions[0]);
  check('late pays less again', late.pay < rough.pay, late.pay + ' vs ' + rough.pay);
  Missions.update(G, G.t, HOOKS);
  check('and the contract is still live rather than torn up',
        (G.missions || []).length === 1);
  /* Until patience runs out, at which point they get off wherever you are. */
  Missions.update(G, G.missions[0].deadline + 5 * 86400, HOOKS);
  check('past that they give up and get off', (G.missions || []).length === 0 &&
        s.passengers === 0, JSON.stringify({ n: (G.missions || []).length, p: s.passengers }));
  G.t = was;
})();

section('--- they find out what is in the hold ---');
(function () {
  /* The door check covers the honest case and none of the interesting one:
   * load the stuff AFTER they are aboard and the check has already
   * happened. So it is asked again at every dock, because a dock is the
   * first place somebody who has changed their mind can act on it. */
  var G = makeG();
  var s = G.ship;
  s.credits = 20000;
  var fit = Combat.canFit(s, 'habunit');
  s.fit[fit.key] = 'habunit';
  Combat.syncLegacy(s);
  var offer = { id: 'pass-dirty', type: 'passage', souls: 2, tonnes: 0, cid: null,
                fromName: 'A', toPortId: 'elsewhere', toName: 'B',
                faction: 'cleanfac', pay: 1800, deadline: G.t + 4 * 86400,
                text: '2 aboard' };
  Missions.accept(G, offer, HOOKS);
  check('they are aboard to begin with', s.passengers === 2);

  var dirty = null;
  for (var cid in Eco.BY_ID) {
    if (Eco.BY_ID[cid].contraband) { dirty = cid; break; }
  }
  check('the law has something it calls contraband', !!dirty, String(dirty));
  s.cargo[dirty] = 3;
  Sim.refreshShip(s);
  Missions.completeAtDock(G, { id: 'somewhere-else', name: 'Waypoint' },
                          G.sys, G.t, HOOKS);
  check('they walk off at the next dock, wherever it is',
        s.passengers === 0 && (G.missions || []).length === 0,
        JSON.stringify({ p: s.passengers, n: (G.missions || []).length }));
  check('and it costs standing with the flag whose people they were',
        Missions.standing(G, 'cleanfac') < 0,
        String(Missions.standing(G, 'cleanfac')));
})();

section('--- the liners carry people ---');
(function () {
  /* A liner has been in the traffic model since the classifier learned the
   * word and has never carried a person: the hull was picked because the
   * run was light and touched a settled world, and then it flew freight.
   * People are a COUNT on the route rather than a commodity, because a
   * commodity has a price and a shelf and the player could buy them. */
  var liners = 0, withPeople = 0, priced = 0;
  for (var i = 0; i < 20; i++) {
    var sys = Gen.generateSystem('seed-' + i);
    (sys.traffic || []).forEach(function (r) {
      if (r.cls !== 'liner') return;
      liners++;
      if (r.souls > 0) withPeople++;
    });
  }
  check('there are liners in the sky', liners > 20, String(liners));
  check('and every one of them has somebody aboard', withPeople === liners,
        withPeople + ' of ' + liners);
  check('people never became a commodity',
        !Eco.BY_ID.passengers && !Eco.BY_ID.souls);
})();

section('--- the navy runs the carrier ---');
(function () {
  /* Astra: "The navy runs the carrier, and then there are those carrier
   * shipstations, they're basically floating cities." They have been
   * dockable since the day they were sited and there has been nothing to
   * do at one. */
  var found = null, sysWith = null;
  for (var i = 0; i < 30 && !found; i++) {
    var sys = Gen.generateSystem('seed-' + i);
    for (var p = 0; p < sys.ports.length; p++) {
      if (Combat.fleetPort(sys.ports[p])) { found = sys.ports[p]; sysWith = sys; break; }
    }
  }
  check('the fleet has carriers to dock at', !!found, found && found.name);
  if (!found) return;

  var G = makeG();
  G.sys = sysWith;
  var board = Missions.boardAt(found, sysWith, null, null, 0);
  var licensed = board.filter(function (o) { return o.licensed; });
  check('a carrier posts work nowhere else does', licensed.length > 0,
        licensed.length + ' licensed of ' + board.length);

  /* THE CLEARANCE IS CHECKED WHEN YOU SIGN, not when the board is built —
   * which is the move that unblocks this contract at all. The board is
   * generated per port and window and cannot ask what standing you have;
   * the signature can. */
  var lic = licensed[0];
  var why = Missions.licenceRefusal(G, lic);
  check('an unlicensed captain is refused, with the number',
        !!why && /standing/.test(why), why);
  var res = Missions.accept(G, lic, HOOKS);
  check('and the signature refuses too, in the same words',
        !res.ok && res.why === why, JSON.stringify(res));

  Missions.bumpStanding(G, lic.faction, Combat.MILFUEL_LICENCE_STANDING + 5);
  check('with the navy behind you it signs',
        !Missions.licenceRefusal(G, lic),
        String(Missions.licenceRefusal(G, lic)));

  /* It is the one haul that hands over naval materiel, so it is the one
   * that pays like it rather than off the ordinary per-tonne table. */
  check('and it pays like what is in the hold',
        lic.pay > lic.tonnes * 400, lic.pay + ' cr for ' + lic.tonnes + ' t');

  /* A carrier's stores are not the local economy's. */
  var shelf = Combat.stockAt(G, found);
  check('a carrier stocks a real catalogue', shelf.length > 8, String(shelf.length));
})();

section('--- and the other side has a flagship ---');
(function () {
  /* Astra: "anything you do for the military power in the region, also do
   * for Syndicate, since they're basically the alternative."
   *
   * The same object with the law reversed, which says more about what the
   * two powers are than any amount of prose. Inside a naval capital's
   * watch a crime cannot be bought off at any price; inside a Syndicate
   * flagship's shadow anything can — the corruption floor that decides
   * whether a bargain is even enforceable lifts, because the thing that
   * would enforce it is sitting right there. */
  var G = makeG(true);                       // deep space, nobody else about
  var near = V.addScaled(V.clone(G.ship.pos), { x: 1, y: 0, z: 0 },
                         Combat.WITNESS_RANGE * 2);
  G.sys.patrols = [{ id: 'flag', kind: 'capital', outlaw: true, faction: 'outlaw',
                     name: 'The Grudge', cls: 'capital', live: { pos: near } }];
  var v = fakeVictim(G, { range: 5, faction: 'somefac' });
  Combat.crime(G.sys, G, G.t, 'assault', v, HOOKS);

  /* A flagship keeps no log anybody will read, so it is not a witness — it
   * is the reason the witness will deal. */
  check('a flagship does not witness anything itself',
        !G.pendingReport || G.pendingReport.by !== 'The Grudge',
        JSON.stringify(G.pendingReport || null));

  var q = Combat.hushQuote(G.sys, G, G.t);
  check('but in its shadow the bargain is on', !!q && q.possible === true,
        JSON.stringify(q && { possible: q.possible, shadowed: q.shadowed }));
  check('and it says so', !!q && q.shadowed === true);

  /* The measurement that matters: the same crime in the same clean system
   * with the flagship somewhere else cannot be bought at all. Without this
   * the check above passes for the wrong reason. */
  var GB = makeG(true);
  var vb = fakeVictim(GB, { range: 5, faction: 'somefac' });
  Combat.crime(GB.sys, GB, GB.t, 'assault', vb, HOOKS);
  var qb = Combat.hushQuote(GB.sys, GB, GB.t);
  var cleanSystem = !!qb && qb.possible === false;
  if (cleanSystem) {
    check('with no flagship in reach the same act is unbuyable', true);
  } else {
    check('the shadow beats the quote it would otherwise get',
          !!qb && q.price < qb.price, q.price + ' vs ' + (qb && qb.price));
  }

  /* AND THE WARSHIP STILL WINS. A flagship can buy a witness; it cannot
   * buy a naval log, and standing nearby does not change what is in one. */
  var GC = makeG(true);
  GC.sys.patrols = [
    { id: 'flag2', kind: 'capital', outlaw: true, faction: 'outlaw',
      name: 'The Harrow', cls: 'capital', live: { pos: near } },
    { id: 'cap2', kind: 'capital', faction: 'navyfac', name: 'FNS Adamant',
      cls: 'capital', live: { pos: near } }
  ];
  var vc = fakeVictim(GC, { range: 5, faction: 'somefac' });
  Combat.crime(GC.sys, GC, GC.t, 'assault', vc, HOOKS);
  GC.standing.outlaw = 95;
  var qc = Combat.hushQuote(GC.sys, GC, GC.t);
  check('a warship watching beats a flagship standing over it',
        !!qc && qc.possible === false && qc.sealed === true && !qc.shadowed,
        JSON.stringify(qc && { possible: qc.possible, sealed: qc.sealed,
                               shadowed: qc.shadowed }));

  /* IT ANSWERS IN ITS OWN REGISTER, which is the same conversation from
   * the other side of the law: where do I stand with this hull. */
  var GD = makeG(true);
  var said = [];
  var HK = { say: function (m) { said.push(m); } };
  var flag = { id: 'f3', kind: 'capital', cls: 'capital', outlaw: true,
               name: 'The Bonepick', faction: 'outlaw',
               pos: V.clone(GD.ship.pos), route: null, manifest: [] };
  var ans = Combat.hailShip(GD, GD.sys, GD.t, flag, 'buy', HK);
  check('a flagship does not challenge you, it assesses you',
        !!ans && ans.shadow === 'notice', JSON.stringify(ans));
  check('and it tells you the thing worth knowing from inside its shadow',
        /for sale/.test(said[said.length - 1] || ''), said[said.length - 1]);
  GD.standing.outlaw = 95;
  var ans2 = Combat.hailShip(GD, GD.sys, GD.t, flag, 'directions', HK);
  check('somebody it knows gets a different answer', !!ans2 && ans2.shadow === 'made',
        JSON.stringify(ans2));
  /* And it is NOT the naval challenge — that turns hostile when you are
   * wanted, and this hull does not care. */
  check('it never turns on you for being wanted',
        flag.hostileToPlayer !== true);
})();

section('--- the two flagships, counted ---');
(function () {
  /* Gated on the mirror of the navy's numbers rather than on a new rule: a
   * flagship goes where its power is strongest. For the Syndicate that is
   * somewhere lawless and worth standing over. */
  var navy = 0, synd = 0;
  /* Three hundred, not sixty: sixty systems hold a dozen capitals, and a
   * ratio of a dozen is a coin. Since stars stage 2 the first sixty give 9
   * against 3 while all three hundred give 59 against 34 (master: 57/35). */
  for (var i = 0; i < 300; i++) {
    var sys = Gen.generateSystem('seed-' + i);
    (sys.patrols || []).forEach(function (p) {
      if (p.kind !== 'capital') return;
      if (p.outlaw) synd++; else navy++;
    });
  }
  console.log('  across three hundred systems: ' + navy + ' naval capitals, ' +
              synd + ' Syndicate flagships');
  check('both powers have a flagship in the sky', navy > 0 && synd > 0,
        navy + ' / ' + synd);
  /* Close enough to parity that meeting one is not a curiosity, and still
   * the rarer of the two, because the places it can stand ARE rarer. */
  check('and neither is a curiosity beside the other',
        synd >= navy * 0.5 && synd <= navy, synd + ' against ' + navy);
})();

console.log('--- what is on the floor at a shipyard ---');
(function () {
  /* THE SHAPE OF THE RULE, said once here so a later tuning pass has to
   * argue with a test rather than with a memory: every port sells ships,
   * a large hull never lands, and development buys you the middle
   * classes. */
  var galaxy = Galaxy.build('kawartha');
  var tot = 0, surf = 0, orb = 0, noS = 0, surfL = 0, empty = 0;
  var bandM = [0, 0, 0], bandL = [0, 0, 0], bandN = [0, 0, 0];
  for (var i = 0; i < 200 && i < galaxy.stars.length; i++) {
    var star = galaxy.stars[i];
    var sys = Gen.generateSystem(star.seed, {
      faction: galaxy.factionById[star.factionId], allFactions: galaxy.factions
    });
    for (var j = 0; j < sys.ports.length; j++) {
      var port = sys.ports[j];
      if (!port.market) continue;
      tot++;
      var pad = !!(port.surface || port.underground);
      if (pad) surf++; else orb++;
      var dev = (typeof port.market.dev === 'number') ? port.market.dev : 0.25;
      var bi = dev < 0.33 ? 0 : dev < 0.66 ? 1 : 2;
      bandN[bi]++;
      var list = Combat.hullsAt(port, 0);
      var sizes = list.map(function (id) { return Combat.HULLS[id].size || 'M'; });
      if (sizes.indexOf('S') < 0) noS++;
      if (sizes.indexOf('L') >= 0) { if (pad) surfL++; bandL[bi]++; }
      /* PER HULL, not "any medium at all": since every ship type went on
       * sale (2026-10-19) there are four medium hulls, and a developed dock
       * carrying at least one of four was always going to read 100%. The
       * question is still whether each one gets likelier. */
      var nM = 0, mOnFloor = 0;
      for (var hk in Combat.HULLS) {
        var hh = Combat.HULLS[hk];
        if ((hh.size || 'M') !== 'M' || hh.orderOnly || hh.military) continue;
        nM++;
        if (list.indexOf(hk) >= 0) mOnFloor++;
      }
      bandM[bi] += nM ? mOnFloor / nM : 0;
      if (!list.length) empty++;
    }
  }
  check('every port with a market has a floor', empty === 0, empty + ' bare');
  check('a small hull is for sale everywhere, pads included', noS === 0, noS + ' without');
  check('and no large hull is ever parked on a pad', surfL === 0, surfL + ' landed');
  check('large hulls exist, in orbit', bandL[0] + bandL[1] + bandL[2] > 0);

  /* MONOTONIC IN DEVELOPMENT, which is the thing Astra asked for: not
   * "sometimes bigger", but reliably likelier the better the system. */
  var mLow = bandM[0] / bandN[0], mHigh = bandM[2] / bandN[2];
  var lLow = bandL[0] / bandN[0], lHigh = bandL[2] / bandN[2];
  check('medium hulls get likelier with development',
        mHigh > mLow * 1.3, (mLow * 100).toFixed(0) + '% -> ' + (mHigh * 100).toFixed(0) + '%');
  check('and large hulls much more so',
        lHigh > lLow * 2, (lLow * 100).toFixed(0) + '% -> ' + (lHigh * 100).toFixed(0) + '%');
  /* Not a shop that always has everything: a floor you can walk away from
   * empty-handed is what makes the one that doesn't feel like a find. */
  check('a developed dock is still not a catalogue', lHigh < 0.75,
        (lHigh * 100).toFixed(0) + '% carry one');
  console.log('  ' + tot + ' ports (' + surf + ' pads, ' + orb + ' orbital) — M ' +
              (mLow * 100).toFixed(0) + '/' + (mHigh * 100).toFixed(0) + '%, L ' +
              (lLow * 100).toFixed(0) + '/' + (lHigh * 100).toFixed(0) + '% low/high dev');

  /* The floor turns over on its own clock and not on the player's. */
  var pick = null;
  for (var k = 0; k < galaxy.stars.length && !pick; k++) {
    var st = galaxy.stars[k];
    var sy = Gen.generateSystem(st.seed, {
      faction: galaxy.factionById[st.factionId], allFactions: galaxy.factions
    });
    pick = sy.ports.filter(function (p) { return p.market && !p.surface && !p.underground; })[0];
  }
  if (pick) {
    var a = Combat.hullsAt(pick, 1000).join(',');
    var b = Combat.hullsAt(pick, 1000 + Combat.HULL_WINDOW / 4).join(',');
    var c = Combat.hullsAt(pick, 1000 + Combat.HULL_WINDOW * 3).join(',');
    check('the same dock an hour later has the same ships', a === b, a + ' vs ' + b);
    /* Not a guarantee that it CHANGED — two windows can roll the same way
     * — only that the window is being read at all. */
    check('and the window is what decides it',
          Combat.HULL_WINDOW > 0 && typeof c === 'string');
  }
})();

/* ---- patrols as generated carry their class's numbers (2026-12-16) -------
 * Every check above that builds an NPC writes `cls` into it by hand. A
 * patrol as generate.js writes it has `kind` and no `cls`, and combat read
 * `cls` alone - so every patrol in the game flew 50 hull and no shield, and
 * no test noticed, because no test used a real one. These do. */
console.log('--- patrols as generated: hull, shield, arms, disabling ---');
(function () {
  var gal = Galaxy.build('kawartha'), byKind = {};
  for (var i = 0; i < gal.stars.length; i++) {
    var sys = Gen.generateSystem(gal.stars[i].seed, Galaxy.systemOpts(gal, gal.stars[i]));
    (sys.patrols || []).forEach(function (p) { if (!byKind[p.kind]) byKind[p.kind] = p; });
    if (byKind.police && byKind.navy && byKind.capital && byKind.tender && byKind.pirate && byKind.merc) break;
  }
  function fresh(kind) {
    var c = JSON.parse(JSON.stringify(byKind[kind]));
    delete c.hullHp; delete c.hullMax; delete c.shieldMax; delete c.shieldHp; delete c.heatShed;
    return c;
  }
  ['police', 'pirate', 'merc', 'navy', 'tender'].forEach(function (k) {
    if (!byKind[k]) { check('kawartha has a ' + k + ' patrol to test', false); return; }
    var c = fresh(k);
    check('a generated ' + k + ' patrol has no cls of its own (the shape that hid this)', c.cls === undefined);
    Combat.npcHull(c);
    check('  and still gets NPC_HULL.' + k, c.hullMax === Combat.NPC_HULL[k], c.hullMax + ' of ' + Combat.NPC_HULL[k]);
    Combat.npcShield(c);
    var want = Combat.NPC_SHIELD[k];
    check('  and NPC_SHIELD.' + k, c.shieldMax === want, c.shieldMax + ' of ' + want);
  });
  if (byKind.capital) {
    var cap = fresh('capital');
    Combat.npcHull(cap);
    check('a capital gets the catalogue\'s hull, not a shuttle\'s', cap.hullMax === Combat.HULLS.capital.hullMax, cap.hullMax + '');
    check('and its drive is never shot out', !Combat.driveHit(fresh('capital'), 100000, null));
  } else check('kawartha has a capital to test', false);
  if (byKind.tender) check('a generated rescue tender is unarmed', !Combat.isArmedNpc(fresh('tender')));
  if (byKind.navy) check('a generated navy patrol is armed', Combat.isArmedNpc(fresh('navy')));
  check('a trade ship\'s own cls still wins over its kind', Combat.npcClass({ cls: 'tanker', kind: 'trader' }) === 'tanker');
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
