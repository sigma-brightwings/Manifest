/* measure-wingfight.js - the numbers a ship fighting on your wing is
 * decided by (2026-12-28, Follow me stage 2).
 *
 * The thresholds in src/wingfight.js are measured, not chosen. Each mode
 * here prints the table one of them was read from; the table and its date
 * are also written beside the constant. Run a mode again after touching
 * what it measures.
 *
 *     node tools/measure-wingfight.js arms     the comparison: every gun
 *                                              against every attacker
 *     node tools/measure-wingfight.js clear    the stand-clear distance:
 *                                              what decides it, and what
 *                                              it costs (about 25 minutes;
 *                                              `clear a` prints only the
 *                                              reaches, at once)
 *     node tools/measure-wingfight.js pod      a pod's hull points: each
 *                                              NPC gun's hit, and how
 *                                              many hits each hull takes
 *     node tools/measure-wingfight.js lineup   the line-up time: how long
 *                                              a player who acts at once
 *                                              needs to reach the pod or
 *                                              to hit its hunter (about
 *                                              eight minutes)
 *     node tools/measure-wingfight.js breakoff what breaking off is
 *                                              worth: how often a ship
 *                                              that breaks off gets out
 *                                              of her attacker's reach
 *                                              alive, with you doing
 *                                              nothing and with you
 *                                              drawing its fire (about
 *                                              seventeen minutes;
 *                                              WF_TRACE=1 prints each
 *                                              run as it ends)
 *     node tools/measure-wingfight.js bound    how far from you a ship
 *                                              standing clear goes when
 *                                              her attacker runs, and
 *                                              how long she takes to
 *                                              rejoin (about twenty
 *                                              minutes)
 *
 * It boots the real game (test/headless-boot.js) so the guns are the real
 * equipment table and the attacker's figure is the real target panel's.
 */
'use strict';
var path = require('path');
var T = require(path.join(__dirname, '..', 'test', 'wing-helpers.js'));
var H = T.H, G = T.G;
var which = process.argv[2] || 'arms';

H.start(); G.tutorial = null;
var Combat = global.Combat, WingFight = global.WingFight;

function pad(x, n) { x = String(x); while (x.length < n) x += ' '; return x; }
function lpad(x, n) { x = String(x); while (x.length < n) x = ' ' + x; return x; }

/* ---- arms: can an armed follower be out-gunned, and by whom? -------------
 * Down the side, every gun in the catalogue, one of it fitted. Across the
 * top, each kind of ship that fires on you, twice: once with the figure
 * your target panel prints for it (Combat.npcArmament, which is what the
 * follower's rule reads) and once with the gun Combat.updateNpcFire really
 * fires. The two differ for lawful police: the panel reads NPC_GUN, the
 * fire loop POLICE_GUN. Each cell is theirs over hers and its band.
 *
 * It chooses no number (1.25 and 0.8 are the panel's own lines). It
 * answers whether using the panel's figure, as the design asks, ever
 * gives a different band from the truth. */
function firedGun(sp) {
  /* updateNpcFire's own choice, copied: it is a local of that loop and
   * not exported. If that line in combat.js changes, change this. */
  var elite = sp.kind === 'police' && sp.faction === 'outlaw';
  var cop = (sp.kind === 'police' || sp.hunter) && !sp.defending;
  var showed = sp.raider || sp.firedOnYouAt !== undefined;
  return showed ? Combat.NPC_GUN
       : (sp.kind === 'trader' || sp.defending) ? Combat.TRADER_GUN
       : Combat.carriesDriver(sp) ? Combat.NPC_DRIVER
       : elite ? Combat.SYNDICATE_GUN : cop ? Combat.POLICE_GUN : Combat.NPC_GUN;
}
function arms() {
  var attackers = [
    { label: 'pirate',   spec: { id: 'a1', kind: 'pirate', faction: 'outlaw', cls: 'pirate' } },
    { label: 'police',   spec: { id: 'a2', kind: 'police', faction: 'mirven', cls: 'police' } },
    { label: 'navy',     spec: { id: 'a3', kind: 'navy', faction: 'mirven', cls: 'navy' } },
    { label: 'enforcer', spec: { id: 'a4', kind: 'police', faction: 'outlaw', cls: 'police' } },
    { label: 'trader',   spec: { id: 'a5', kind: 'trader', cls: 'trader' } }
  ];
  attackers.forEach(function (a) {
    var arm = Combat.npcArmament(a.spec, null);
    a.panel = arm.armed ? arm.dps : 0;
    var g = firedGun(a.spec);
    a.real = g.dmg / g.cooldown;
  });
  /* The catalogue lists some guns under older names too (`pulse`,
   * `c1pulse` and `phpulse` are one item), so a gun is counted once, by
   * the id it carries. */
  var guns = [], seenGun = {};
  for (var id in Combat.EQUIPMENT) {
    var it = Combat.EQUIPMENT[id];
    if (it.kind === 'gun' && it.dmg > 0 && it.cooldown > 0 && !seenGun[it.id]) { seenGun[it.id] = true; guns.push(it); }
  }
  guns.sort(function (a, b) { return a.dmg / a.cooldown - b.dmg / b.cooldown; });

  console.log('arms: theirs over hers, one gun fitted. p = the panel\'s figure for the attacker, r = the gun really fired.');
  console.log('bands: OUT > ' + Combat.ARMS_OUTGUN + ', edge < ' + Combat.ARMS_EDGE + ', else even.  * = the two readings give different bands.\n');
  var head = pad('gun', 16) + lpad('dps', 6) + '  ';
  attackers.forEach(function (a) { head += pad(a.label + ' p ' + a.panel.toFixed(1) + ' / r ' + a.real.toFixed(1), 30); });
  console.log(head);
  function cell(theirs, hers) {
    var ratio = hers > 0 ? theirs / hers : theirs > 0 ? Infinity : 0;
    var band = Combat.armsBand(ratio);
    return { ratio: ratio, band: band, text: (ratio === Infinity ? ' inf' : ratio.toFixed(2)) + ' ' + (band === 'out-guns' ? 'OUT ' : band) };
  }
  var cells = 0, differ = 0, differList = [], out = { panel: {}, real: {} }, lowest = null;
  guns.forEach(function (g) {
    var rec = { hullId: 'talon', fit: { hardpoint0: g.id } };
    var hers = Combat.weaponDps(rec);                 // 0 for a mining laser
    var fitted = WingFight.weapons(rec).length;
    if (!g.mining && (lowest === null || g.dmg / g.cooldown < lowest.dmg / lowest.cooldown)) lowest = g;
    var row = pad(g.id, 16) + lpad((g.dmg / g.cooldown).toFixed(1), 6) + (g.mining ? ' m' : '  ');
    attackers.forEach(function (a) {
      var p = cell(a.panel, hers), r = cell(a.real, hers);
      /* The rule's own answer must be the panel column: checked, not assumed. */
      var m = WingFight.matchUp(a.spec, rec);
      if (m.band !== p.band) throw new Error('matchUp disagrees with the panel column: ' + g.id + ' v ' + a.label);
      var star = p.band !== r.band;
      if (!g.mining) {
        cells++;
        if (star) { differ++; differList.push(g.id + ' v ' + a.label + ': ' + p.text.trim() + ' (panel), ' + r.text.trim() + ' (real)'); }
        if (p.band === 'out-guns') out.panel[a.label] = (out.panel[a.label] || 0) + 1;
        if (r.band === 'out-guns') out.real[a.label] = (out.real[a.label] || 0) + 1;
      }
      row += pad(p.text + ' | ' + r.text + (star ? ' *' : ''), 30);
    });
    if (g.mining && fitted !== 0) throw new Error(g.id + ' is a mining laser and was counted as a weapon');
    console.log(row);
  });
  var weapons = guns.filter(function (g) { return !g.mining; });
  console.log('\nguns that are weapons: ' + weapons.length + ' (of ' + guns.length + '; m = mining laser, no weapon, so every armed attacker out-guns it)');
  console.log('weakest weapon: ' + lowest.id + ' ' + (lowest.dmg / lowest.cooldown).toFixed(2) + '/s; strongest: ' +
              weapons[weapons.length - 1].id + ' ' + (weapons[weapons.length - 1].dmg / weapons[weapons.length - 1].cooldown).toFixed(2) + '/s');
  console.log('highest attacker figure: panel ' + Math.max.apply(null, attackers.map(function (a) { return a.panel; })).toFixed(2) +
              '/s, really fired ' + Math.max.apply(null, attackers.map(function (a) { return a.real; })).toFixed(2) + '/s');
  attackers.forEach(function (a) {
    console.log('  ' + pad(a.label, 9) + 'out-guns ' + lpad(out.panel[a.label] || 0, 2) + ' of ' + weapons.length +
                ' weapons by the panel, ' + lpad(out.real[a.label] || 0, 2) + ' by the gun really fired');
  });
  console.log('cells (weapon x attacker): ' + cells + '; bands that differ between the two readings: ' + differ);
  differList.forEach(function (l) { console.log('  ' + l); });
  /* Two of the weakest weapon, the least a ship with two hardpoints fits. */
  var two = 2 * lowest.dmg / lowest.cooldown;
  console.log('two of the weakest weapon (' + two.toFixed(1) + '/s): ' + attackers.map(function (a) {
    return a.label + ' ' + cell(a.panel, two).text.trim() + ' | ' + cell(a.real, two).text.trim();
  }).join(',  '));
}

/* ---- clear: how far off she stands when she stands clear ------------------
 * (a) decides it: the reach of every gun an NPC fires, read from combat's
 * tables, and the smallest multiple of 5 km greater than the longest. The
 * police missile is printed and not counted: in stage 2 a missile aims
 * only at you.
 *
 * (b) chooses nothing; it is what a distance costs. Five hulls following
 * your ship 5 AU from the star, astern at 2.0 km, and 40 attackers, each
 * at a seeded bearing and 2 to 12 km from you (inside NPC_GUN's reach,
 * where a ship that is shooting at you is), at rest in your frame. For
 * each of 20, 25, 30, 40 and 60 km: the seconds from her slot until she
 * is within 100 m of the stand-clear place, the seconds from there back
 * to within 100 m of her slot, and how far from you she stood.
 *
 * HOW IT IS FLOWN. The real game, 20 frames a second, and the real
 * formation law (Sim.steerNpc) on her hull's own thrust. The 40 cases of
 * a hull are flown at once: 40 records of that hull lifted together, each
 * given her place by WingFight.clearOff against her own attacker point,
 * written over what Wing.sync gave her that frame. Ships on your wing do
 * not collide with or steer round one another, so each flies as she
 * would alone; flown one at a time the table would take ten hours. No
 * fight is staged: nothing shoots, and the attacker is a point, given
 * with no velocity because it is placed at your ship's own instant
 * (clearOff moves a ship that has one up by a frame; see its comment). */
function clear() {
  var guns = [['TRADER_GUN', Combat.TRADER_GUN], ['NPC_GUN', Combat.NPC_GUN], ['POLICE_GUN', Combat.POLICE_GUN],
              ['SYNDICATE_GUN', Combat.SYNDICATE_GUN], ['NPC_DRIVER', Combat.NPC_DRIVER]];
  console.log('(a) the reach of every gun an NPC fires');
  var far = 0;
  guns.forEach(function (g) { console.log('    ' + pad(g[0], 16) + lpad(g[1].range, 4) + ' km'); far = Math.max(far, g[1].range); });
  console.log('    ' + pad('POLICE_MISSILE', 16) + lpad(Combat.POLICE_MISSILE.range, 4) + ' km   NOT COUNTED: in this stage a missile aims only at you');
  var pick = (Math.floor(far / 5) + 1) * 5;
  console.log('    longest gun reach ' + far + ' km; the smallest multiple of 5 km greater than it: ' + pick + ' km');
  console.log('    WingFight.STAND_CLEAR_KM is ' + WingFight.STAND_CLEAR_KM + (WingFight.STAND_CLEAR_KM === pick ? '' : '   <-- DOES NOT MATCH'));
  if (process.argv[3] === 'a') return;

  var Sim = global.Sim, V = global.V, Wing = global.Wing, s = G.ship;
  var FPS = 20, STEP = 1000 / FPS, SEEDS = 40, LIMIT_S = 600;
  for (var i0 = 0; i0 < 5; i0++) H.frame(16);
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var star = (G.sys.stars || [G.sys.root])[0];
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  s.pos = o.pos; s.vel = o.vel;
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
  G.formation = { id: 'astern', keepKm: 2.0 };
  var HOME = Wing.slotOff('astern', 0, 2.0);
  /* The 40 attackers: an offset from you in your frame, the same 40 for
   * every hull and distance. */
  var atts = [];
  for (var n = 0; n < SEEDS; n++) {
    var r = new global.RNG(20261228).fork('clear|' + n);
    var z = 2 * r.next() - 1, az = 2 * Math.PI * r.next(), d = 2 + 10 * r.next(), q = Math.sqrt(1 - z * z);
    atts.push([d * q * Math.cos(az), d * q * Math.sin(az), d * z]);
  }
  function world(off) { return V.add(s.pos, V.add(V.add(V.scale(s.right, off[0]), V.scale(s.up, off[1])), V.scale(s.fwd, off[2]))); }
  /* What each ship is being told this frame: 'out' to her stand-clear
   * place at `km`, or 'home' to her slot. Written over Wing.sync's own
   * answer, after it. */
  var flown = [], phase = 'home', km = 25;
  var sync0 = Wing.sync;
  Wing.sync = function (g, sys, t) {
    var said = sync0(g, sys, t);
    flown.forEach(function (f) {
      var sp = Wing.specOf(G.sys, f.rec);
      if (!sp || !sp.live) return;
      sp.slot.off = phase === 'out' ? WingFight.clearOff(G, sp, { live: { pos: world(f.att) } }, km) : HOME.slice();
    });
    return said;
  };
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }
  function worst(a) { return Math.max.apply(null, a); }
  function secs(a) { return a.some(function (x) { return x === null; }) ? null : a; }
  function show(a) { return a === null ? lpad('> ' + LIMIT_S, 16) : lpad(median(a).toFixed(0) + ' / ' + worst(a).toFixed(0) + ' s', 16); }
  console.log('\n(b) what a stand-clear distance costs: ' + SEEDS + ' attackers 2 to 12 km from you, your ' + s.hullId + ' coasting 5 AU out, ' + FPS + ' frames a second');
  console.log('    each cell is median / worst of the ' + SEEDS + '. open = slot to within 100 m of the stand-clear place; rejoin = from there to within 100 m of her slot.');
  console.log('    ' + pad('hull', 11) + lpad('m/s2', 6) + lpad('clear at', 10) + lpad('open', 16) + lpad('rejoin', 16) + lpad('furthest from you', 20));
  var cannot = [];
  ['talon', 'mule', 'longhaul', 'leviathan', 'capital'].forEach(function (hullId) {
    [20, 25, 30, 40, 60].forEach(function (dist) {
      /* A clean sky: the last case's ships and records gone. */
      (G.sys.patrols || []).slice().forEach(function (sp) { if (sp.follower) G.sys.patrols.splice(G.sys.patrols.indexOf(sp), 1); });
      G.sys._ships = null; G.fleet = []; flown = []; phase = 'home'; km = dist;
      G.formation = { id: 'astern', keepKm: 2.0 };
      for (var k = 0; k < SEEDS; k++) {
        var rec = T.park(hullId, 'W' + k);
        rec.id += '|' + k;
        rec.follow = { t0: G.t, live: true };
        flown.push({ rec: rec, att: atts[k], open: null, back: null, far: 0 });
      }
      H.frame(STEP); H.frame(STEP);
      var accel = 0;
      /* Every one starts in the 2 km slot at your velocity, whatever
       * place in the formation Wing.sync lifted her to. */
      flown.forEach(function (f) {
        var sp = Wing.specOf(G.sys, f.rec);
        sp.live.pos = world(HOME); sp.live.vel = V.clone(s.vel); sp.slot.off = HOME.slice(); accel = sp.accel;
      });
      H.frame(STEP);
      phase = 'out';
      var t, left = SEEDS;
      for (t = 1; t <= LIMIT_S * FPS && left > 0; t++) {
        H.frame(STEP);
        flown.forEach(function (f) {
          if (f.open !== null) return;
          var sp = Wing.specOf(G.sys, f.rec);
          if (Wing.outOfPlaceKm(G, sp) < 0.1) { f.open = t / FPS; f.far = V.dist(sp.live.pos, s.pos); left--; }
        });
      }
      phase = 'home'; left = SEEDS;
      for (t = 1; t <= LIMIT_S * FPS && left > 0; t++) {
        H.frame(STEP);
        flown.forEach(function (f) {
          if (f.back !== null) return;
          var sp = Wing.specOf(G.sys, f.rec);
          if (Wing.outOfPlaceKm(G, sp) < 0.1) { f.back = t / FPS; left--; }
        });
      }
      var open = secs(flown.map(function (f) { return f.open; })), back = secs(flown.map(function (f) { return f.back; }));
      if (back === null) cannot.push(hullId + ' from ' + dist + ' km');
      console.log('    ' + pad(hullId, 11) + lpad((accel * 1000).toFixed(1), 6) + lpad(dist + ' km', 10) + show(open) + show(back) +
                  lpad(worst(flown.map(function (f) { return f.far; })).toFixed(1) + ' km', 20));
    });
  });
  Wing.sync = sync0;
  console.log(cannot.length ? '\n    CANNOT REJOIN within ' + LIMIT_S + ' s: ' + cannot.join(', ') : '\n    every hull rejoins from every distance');
}

/* ---- pod: how many hull points a lost ship's pod has ---------------------
 * The design asks for "a few hull points". What decides the figure: the
 * smallest multiple of 5 the heaviest single NPC shot does not destroy
 * outright, so the first hit is a warning and there is one more cooldown
 * to act in. Down the side each gun table an NPC fires; across the top
 * hull points of 10 to 60; each cell the hits that gun needs. The row
 * that decides is the heaviest gun's, and the column is the first in
 * which it reads 2. A pod has no shield, so a hit is the gun's damage
 * whole. */
function pod() {
  var guns = [['TRADER_GUN', Combat.TRADER_GUN], ['NPC_GUN', Combat.NPC_GUN], ['POLICE_GUN', Combat.POLICE_GUN],
              ['SYNDICATE_GUN', Combat.SYNDICATE_GUN], ['NPC_DRIVER', Combat.NPC_DRIVER]];
  var cols = []; for (var h = 10; h <= 60; h += 5) cols.push(h);
  console.log('(pod) hits each NPC gun needs to destroy a pod of N hull points (no shield)\n');
  console.log('    ' + pad('gun', 15) + lpad('dmg', 5) + lpad('cool s', 8) + '  ' + cols.map(function (c) { return lpad(c, 4); }).join(''));
  var heavy = 0, heavyName = '', heavyCool = 0;
  guns.forEach(function (g) {
    if (g[1].dmg > heavy) { heavy = g[1].dmg; heavyName = g[0]; heavyCool = g[1].cooldown; }
    console.log('    ' + pad(g[0], 15) + lpad(g[1].dmg, 5) + lpad(g[1].cooldown, 8) + '  ' +
                cols.map(function (c) { return lpad(Math.ceil(c / g[1].dmg), 4); }).join(''));
  });
  var pick = (Math.floor(heavy / 5) + 1) * 5;
  console.log('\n    heaviest single shot: ' + heavyName + ', ' + heavy + ' points, every ' + heavyCool + ' s');
  console.log('    smallest multiple of 5 it does not destroy outright: ' + pick);
  console.log('    Combat.NPC_HULL.escape_pod is ' + Combat.NPC_HULL.escape_pod + (Combat.NPC_HULL.escape_pod === pick ? '  (agrees)' : '  (DOES NOT AGREE)'));
}

/* ---- lineup: how long before a killer may fire on the pod ----------------
 * The design gives three ways to save a hunted pod: reach it, kill its
 * hunter, or draw the hunter's fire. The time the hunter takes to line up
 * is the time you have, so it is measured from what a player who acts at
 * once can do, not chosen.
 *
 * THE SCENE. Your stock Talon with her one photon pulse laser, coasting
 * 5 AU from the star, 20 frames a second. The follower died in her slot,
 * 2 km astern (the default formation), at your velocity; her pod is cast
 * there by ShipPod.cast itself, on the orbit she died on. Her killer is
 * where the fight left it: within its own gun's reach of her (it has just
 * killed her with that gun), at a seeded bearing and a seeded distance
 * from 2 km to that reach, at rest beside the pod. Three killers, 40
 * seeds each. All three carry the mass driver (Combat.carriesDriver), so
 * the reach is the same 20 km for each and they differ only in the seeds
 * drawn; the three are kept because the design names three.
 *
 * THE PLAYER IS FLOWN THROUGH THE KEYS, by the game's own attitude and
 * thrust laws: the arrows turn her (Sim.integrateAttitude: 0.6 rad/s2
 * against 1.8 /s of damping, so a third of a radian a second at most),
 * W and S burn along the nose, and nothing is moved by hand.
 *
 *   A  REACH THE POD. Turn the nose on to it, burn for it, brake, and
 *      once inside Outside.PICKUP_KM and nearly at rest beside it let go
 *      of everything; ShipPod.step takes her people aboard. Timed to the
 *      frame the pod leaves the book.
 *   B  DRAW THE FIRE. Turn the nose on to the killer and hold the trigger
 *      (Combat.fireGun, whose shot lands when the killer is in the nose
 *      cone and in reach; out of reach she burns to close). Timed to the
 *      frame the killer carries `firedOnByYou`.
 *
 * It first prints the pod's speed relative to you at the call. If that
 * is not small beside what a Talon can cancel, the pod is not where
 * shippod.js says and the measurement stops.
 *
 * WHAT DECIDES IT: LINEUP_S is the 75th percentile of the quicker script
 * over the 120 cases, rounded up to the next 5 s. */
function lineup() {
  var Sim = global.Sim, V = global.V, Pod = global.ShipPod, Wing = global.Wing, Out = global.Outside, s = G.ship;
  var FPS = 20, STEP = 1000 / FPS, SEEDS = 40, LIMIT_S = 240;
  var HOOKS = { say: function () {}, sound: function () {} };
  var law = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
  var KILLERS = [
    { label: 'naval hunter', spec: { kind: 'navy', cls: 'navy', faction: law, hunter: true, onSight: true, name: 'FNS Measure', className: 'naval interceptor' } },
    { label: 'enforcer',     spec: { kind: 'police', cls: 'police', faction: 'outlaw', name: 'Syndicate cutter', className: 'Syndicate patrol' } },
    { label: 'squad',        spec: { kind: 'police', cls: 'police', faction: 'outlaw', hunter: true, squad: true, onSight: true, name: 'The Measure', className: 'Syndicate enforcer' } }
  ];
  for (var i0 = 0; i0 < 5; i0++) H.frame(16);
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var crew0 = (s.crew || []).slice(), HOME = Wing.slotOff('astern', 0, 2.0), star = (G.sys.stars || [G.sys.root])[0];
  var KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', 'a', 'd', 'r', 'f'];
  function world(off) { return V.add(s.pos, V.add(V.add(V.scale(s.right, off[0]), V.scale(s.up, off[1])), V.scale(s.fwd, off[2]))); }
  function hands(off) { KEYS.forEach(function (k) { G.keys[k] = false; }); (off || []).forEach(function (k) { G.keys[k] = true; }); }
  /* The arrows that bring the nose on to `dir`, and how far off it is.
   * A key is let go when the rate it has built will carry her the rest of
   * the way (released, a rate r dies away over r / 1.8 radians). */
  function turnKeys(dir) {
    var dx = V.dot(dir, s.right), dy = V.dot(dir, s.up), dz = V.dot(dir, s.fwd);
    var yaw = Math.atan2(dx, dz), pitch = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)), keys = [], r = s.angRate;
    /* ArrowRight is yaw -1 and turns her to her right; ArrowUp is pitch +1. */
    var yawGo = yaw + r.yaw / 1.8, pitchGo = pitch - r.pitch / 1.8;
    if (yawGo > 0.004) keys.push('arrowright'); else if (yawGo < -0.004) keys.push('arrowleft');
    if (pitchGo > 0.004) keys.push('arrowup'); else if (pitchGo < -0.004) keys.push('arrowdown');
    return { keys: keys, off: Math.acos(Math.max(-1, Math.min(1, dz))) };
  }
  var killer = null, pod = null, kOff = null, podN = 0;
  function holdKiller() {
    var st = Pod.state(pod, G.sys, G.t);
    if (!st || !killer) return;
    killer.live.pos = V.add(st.pos, kOff); killer.live.vel = V.clone(st.vel);
  }
  /* The scene, the same for both scripts of a case: you, the pod 2 km
   * astern, the killer at its seeded place. Returns the pod's speed
   * relative to you at the call, km/s. */
  function stage(k, n) {
    (G.sys.patrols || []).slice().forEach(function (sp) { if (sp.lineup || sp.pod) G.sys.patrols.splice(G.sys.patrols.indexOf(sp), 1); });
    G.sys._ships = null; G.pods = []; G.fleet = []; s.crew = crew0.slice(); s.credits = 1e7;
    var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
    s.pos = o.pos; s.vel = o.vel; s.thrust = V.zero(); s.angRate = { pitch: 0, yaw: 0, roll: 0 };
    s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
    s.docked = null; s.crashed = false; s.hullHp = s.hullMax;
    G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
    G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null; G.navTarget = null; G.gunCool = {};
    G.speedHold = null; G.heldThrottle = null; G.flightMode = 'ship';
    H.frame(STEP); H.frame(STEP);
    var r = new global.RNG(20261228).fork('lineup|' + k.label + '|' + n);
    var z = 2 * r.next() - 1, az = 2 * Math.PI * r.next(), d = 2 + (Combat.NPC_DRIVER.range - 2) * r.next(), q = Math.sqrt(1 - z * z);
    var at = { pos: world(HOME), vel: V.clone(s.vel) };
    /* A bearing in your ship's frame, so the turn each script needs is
     * the same turn however the orbit has carried you round. */
    kOff = V.sub(world([HOME[0] + d * q * Math.cos(az), HOME[1] + d * q * Math.sin(az), HOME[2] + d * z]), at.pos);
    killer = JSON.parse(JSON.stringify(k.spec));
    killer.id = 'lineup-' + (podN++); killer.lineup = true; killer.color = '#f55'; killer.size = 0.05; killer.accel = 0.03;
    killer.mode = 'patrol'; killer.modeSince = 0; killer.rail = { type: 'lifted' };
    killer.live = { pos: V.add(at.pos, kOff), vel: V.clone(at.vel), fwd: V.clone(s.fwd), up: V.clone(s.up), right: V.clone(s.right) };
    killer.live.spec = killer; killer.live.kind = killer.kind; killer.live.id = killer.id; killer.live.name = killer.name;
    killer.live.cls = killer.cls; killer.live.className = killer.className; killer.live.size = killer.size; killer.live.color = killer.color;
    killer.live.faction = killer.faction;
    Combat.npcHull(killer);
    G.sys.patrols.push(killer); G.sys._ships = null;
    var rec = T.park('talon', 'Lost' + podN, [T.person('pilot', 3), T.person('gunner', 3)], G.sys.ports[0].id);
    rec.id += '|' + podN;
    pod = Pod.cast(G, G.sys, rec, at, killer, G.t, HOOKS);
    /* The measurement is of what you can do, so the draw is not asked:
     * whatever it said, nothing fires on this pod while it is timed. */
    pod.hunter = null; pod.fireAt = null;
    var st = Pod.state(pod, G.sys, G.t);
    return { rel: V.len(V.sub(st.vel, s.vel)), off: V.dist(st.pos, at.pos), d: d, turn: Math.acos(Math.max(-1, Math.min(1, V.dot(V.norm(V.sub(killer.live.pos, s.pos)), s.fwd)))) };
  }
  function fly(script) {
    for (var f = 1; f <= LIMIT_S * FPS; f++) {
      holdKiller();
      var keys;
      if (script === 'A') {
        var st = Pod.state(pod, G.sys, G.t), rel = V.sub(st.pos, s.pos), dist = V.len(rel), dir = V.scale(rel, 1 / dist);
        var tk = turnKeys(dir); keys = tk.keys;
        var closing = V.dot(V.sub(s.vel, st.vel), dir), side = V.len(V.sub(V.sub(s.vel, st.vel), V.scale(dir, closing)));
        var reach = Out.PICKUP_KM;
        /* The closing speed she can still stop from before the middle of
         * the pickup reach, on 0.8 of her thrust. */
        var want = Math.sqrt(2 * 0.8 * s.maxAccel * Math.max(0, dist - 0.5 * reach));
        if (dist <= reach && Math.abs(closing) < 0.02 && side < 0.02) keys = [];            // alongside: hands off
        else if (tk.off < 0.17) {
          if (closing < want - 0.004) keys.push('w'); else if (closing > want + 0.004) keys.push('s');
          /* Sideways drift taken off with the side thrusters. */
          var vr = V.dot(V.sub(s.vel, st.vel), s.right), vu = V.dot(V.sub(s.vel, st.vel), s.up);
          if (vr > 0.004) keys.push('a'); else if (vr < -0.004) keys.push('d');
          if (vu > 0.004) keys.push('f'); else if (vu < -0.004) keys.push('r');
        }
      } else {
        var to = V.sub(killer.live.pos, s.pos), kd = V.len(to), tb = turnKeys(V.scale(to, 1 / kd));
        keys = tb.keys;
        if (tb.off < 0.17) {
          if (kd > Combat.EQUIPMENT.phpulse.range) keys.push('w');
          Combat.fireGun(G.sys, G, G.t, HOOKS);
        }
      }
      hands(keys);
      H.frame(STEP);
      s.hullHp = s.hullMax;
      if (script === 'A' && G.pods.indexOf(pod) < 0) return f / FPS;
      if (script === 'B' && killer.firedOnByYou !== undefined && killer.firedOnByYou !== null) return f / FPS;
    }
    return null;
  }
  console.log('(lineup) your ' + s.hullId + ', ' + JSON.stringify(s.fit.hardpoint0) + ', ' + (s.maxAccel * 1000).toFixed(1) + ' m/s2, coasting 5 AU out, ' + FPS + ' frames a second');
  console.log('    the pod 2.0 km astern where she died; the killer 2 to ' + Combat.NPC_DRIVER.range + ' km from it at a seeded bearing; ' + SEEDS + ' seeds a killer');
  console.log('    A = reach the pod, engine cold, inside ' + Out.PICKUP_KM + ' km.  B = turn on the killer and land one hit.  seconds from the pod\'s call.\n');
  console.log('    ' + pad('killer', 14) + lpad('seed', 5) + lpad('pod m/s', 9) + lpad('pod off m', 11) + lpad('killer km', 11) + lpad('turn deg', 10) + lpad('A s', 8) + lpad('B s', 8) + lpad('quicker', 9));
  var quick = [], allA = [], allB = [], worstRel = 0, aWins = 0, never = [];
  /* What a Talon cancels in a second is maxAccel; the pod must be nearly
   * at rest beside you for "match it" to mean anything. One second's
   * worth is the line. */
  var SMALL = s.maxAccel * 1;
  for (var ki = 0; ki < KILLERS.length; ki++) {
    for (var n = 0; n < SEEDS; n++) {
      var k = KILLERS[ki], sc = stage(k, n);
      worstRel = Math.max(worstRel, sc.rel);
      if (sc.rel > SMALL) {
        console.log('    STOP: the pod leaves you at ' + (sc.rel * 1000).toFixed(1) + ' m/s (' + k.label + ', seed ' + n + '), more than a Talon cancels in a second. It is not where shippod.js says.');
        process.exit(1);
      }
      var a = fly('A');
      stage(k, n);
      var b = fly('B');
      hands([]);
      var q = a === null ? b : b === null ? a : Math.min(a, b);
      if (q === null) { never.push(k.label + ' ' + n); continue; }
      if (a !== null && (b === null || a < b)) aWins++;
      quick.push(q); if (a !== null) allA.push(a); if (b !== null) allB.push(b);
      console.log('    ' + pad(k.label, 14) + lpad(n, 5) + lpad((sc.rel * 1000).toFixed(2), 9) + lpad((sc.off * 1000).toFixed(0), 11) + lpad(sc.d.toFixed(1), 11) +
                  lpad((sc.turn * 180 / Math.PI).toFixed(0), 10) + lpad(a === null ? '> ' + LIMIT_S : a.toFixed(1), 8) + lpad(b === null ? '> ' + LIMIT_S : b.toFixed(1), 8) + lpad(q.toFixed(1), 9));
    }
  }
  function pct(a, p) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.max(0, Math.min(a.length - 1, Math.ceil(p * a.length) - 1))]; }
  function dist(name, a) {
    console.log('    ' + pad(name, 10) + 'n ' + lpad(a.length, 3) + '   least ' + lpad(pct(a, 0).toFixed(1), 6) + '   25th ' + lpad(pct(a, 0.25).toFixed(1), 6) + '   median ' + lpad(pct(a, 0.5).toFixed(1), 6) +
                '   75th ' + lpad(pct(a, 0.75).toFixed(1), 6) + '   90th ' + lpad(pct(a, 0.9).toFixed(1), 6) + '   worst ' + lpad(pct(a, 1).toFixed(1), 6) + '  s');
  }
  console.log('\n    the pod\'s speed beside you at the call: worst ' + (worstRel * 1000).toFixed(2) + ' m/s (a Talon cancels ' + (s.maxAccel * 1000).toFixed(1) + ' m/s every second)');
  dist('A', allA); dist('B', allB); dist('quicker', quick);
  if (never.length) console.log('    NEITHER SCRIPT FINISHED within ' + LIMIT_S + ' s: ' + never.join(', '));
  console.log('    A was the quicker in ' + aWins + ' of ' + quick.length);
  var p75 = pct(quick, 0.75), pick = Math.ceil(p75 / 5 - 1e-9) * 5;
  console.log('    75th percentile of the quicker: ' + p75.toFixed(1) + ' s; rounded up to the next 5 s: ' + pick + ' s');
  console.log('    ShipPod.LINEUP_S is ' + Pod.LINEUP_S + (Pod.LINEUP_S === pick ? '  (agrees)' : '  (DOES NOT AGREE)'));
}

/* ---- breakoff: what breaking off is worth ----------------------------------
 * It chooses no number. Under 40 % of her hull a ship on your wing breaks
 * off and opens to the stand-clear distance, and the design protects her
 * by that distance and not by a rule: the attacker she hit last keeps
 * firing at her while she is inside its gun's reach (wingfight.js aimAt).
 * The owner has to judge whether that is right, and this is the figure to
 * judge it by: of 40 ships that break off, how many get out of reach
 * alive, if you do nothing, and if you draw the attacker's fire.
 *
 * THE SCENE. Your stock Talon coasting 5 AU from the star, 20 frames a
 * second. A Talon and a Mule in turn on your wing, in the default slot
 * 2 km astern, stock (no shield generator fitted), at 39 % of her hull.
 * Her attacker is 6 km from her at a seeded bearing, at rest in your
 * frame, and she hit it last, so its fire is hers; its gun is at a seeded
 * point of its cooldown. Five attackers, one for each gun an NPC's fire
 * loop chooses (the gun is updateNpcFire's choice for that ship, printed
 * beside it). 40 seeds each, the same 40 bearings for every attacker and
 * hull.
 *
 * IDLE: you do nothing. The 40 cases of a row are flown at once, 40 ships
 * each with her own attacker, as `clear` flies its 40: each is given her
 * stand-clear place against her own attacker by WingFight.clearOff,
 * written over what Wing.sync gave her that frame. The fire is the real
 * loop's (Combat.updateNpcFire -> WingFight.aimAt -> shotAt), every roll
 * seeded. A case ends when she is lost or is outside the gun's reach; an
 * attacker whose case has ended is stood down so it does not turn 40 guns
 * on you. The seconds are to the frame she passes out of reach.
 *
 * ACT: you hit the attacker as soon as she calls that she stands clear.
 * One case at a time, the whole game: the attacker is the ship that last
 * hit you, so WingFight.step breaks her off itself and says so, and you
 * are flown through the keys as `lineup` flies you (the arrows to bring
 * the nose on, the trigger held once it is within 0.17 rad). Your hit
 * takes the attacker's fire off her for good (she is standing clear and
 * does not fire again), so the case ends at your hit, alive, or at her
 * loss before it. The seconds are to your hit.
 *
 * UNSHOT is the row of how long she needs to pass out of each gun's reach
 * from 6 km when nothing fires, for scale. */
function breakoff() {
  var Sim = global.Sim, V = global.V, Wing = global.Wing, Fleet = global.Fleet, s = G.ship;
  var FPS = 20, STEP = 1000 / FPS, SEEDS = 40, LIMIT_S = 240, PART = 0.39, FROM_KM = 6;
  var HOOKS = { say: function () {}, sound: function () {} };
  var law = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
  var ATTACKERS = [
    { label: 'armed trader',  spec: { kind: 'trader', cls: 'trader', faction: law, defending: true, name: 'Dray', className: 'freighter' } },
    { label: 'pirate',        spec: { kind: 'pirate', cls: 'pirate', faction: 'outlaw', name: 'Scrag', className: 'pirate' } },
    { label: 'police cutter', spec: { kind: 'police', cls: 'police', faction: law, name: 'Cutter', className: 'police cutter' } },
    { label: 'enforcer',      spec: { kind: 'police', cls: 'police', faction: 'outlaw', name: 'Syndicate cutter', className: 'Syndicate patrol' } },
    { label: 'naval hunter',  spec: { kind: 'navy', cls: 'navy', faction: law, hunter: true, onSight: true, name: 'FNS Measure', className: 'naval interceptor' } }
  ];
  var GUNS = [['TRADER_GUN', Combat.TRADER_GUN], ['NPC_GUN', Combat.NPC_GUN], ['POLICE_GUN', Combat.POLICE_GUN],
              ['SYNDICATE_GUN', Combat.SYNDICATE_GUN], ['NPC_DRIVER', Combat.NPC_DRIVER]];
  function gunName(g) { for (var i = 0; i < GUNS.length; i++) if (GUNS[i][1] === g) return GUNS[i][0]; return '?'; }
  for (var i0 = 0; i0 < 5; i0++) H.frame(16);
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var star = (G.sys.stars || [G.sys.root])[0], HOME = Wing.slotOff('astern', 0, 2.0), seq = 0;
  var KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 's', 'a', 'd', 'r', 'f'];
  function world(off) { return V.add(s.pos, V.add(V.add(V.scale(s.right, off[0]), V.scale(s.up, off[1])), V.scale(s.fwd, off[2]))); }
  function hands(on) { KEYS.forEach(function (k) { G.keys[k] = false; }); (on || []).forEach(function (k) { G.keys[k] = true; }); }
  /* lineup's own: the arrows that bring the nose on to `dir`. */
  function turnKeys(dir) {
    var dx = V.dot(dir, s.right), dy = V.dot(dir, s.up), dz = V.dot(dir, s.fwd);
    var yaw = Math.atan2(dx, dz), pitch = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz)), keys = [], r = s.angRate;
    var yawGo = yaw + r.yaw / 1.8, pitchGo = pitch - r.pitch / 1.8;
    if (yawGo > 0.004) keys.push('arrowright'); else if (yawGo < -0.004) keys.push('arrowleft');
    if (pitchGo > 0.004) keys.push('arrowup'); else if (pitchGo < -0.004) keys.push('arrowdown');
    return { keys: keys, off: Math.acos(Math.max(-1, Math.min(1, dz))) };
  }
  /* The 40 bearings, and the 40 points of the cooldown, the same for
   * every attacker and hull. An offset from her slot, in your frame. */
  var cases = [];
  for (var n = 0; n < SEEDS; n++) {
    var r = new global.RNG(20261228).fork('breakoff|' + n);
    var z = 2 * r.next() - 1, az = 2 * Math.PI * r.next(), q = Math.sqrt(1 - z * z);
    cases.push({ off: [HOME[0] + FROM_KM * q * Math.cos(az), HOME[1] + FROM_KM * q * Math.sin(az), HOME[2] + FROM_KM * z], phase: r.next() });
  }
  function scene() {
    (G.sys.patrols || []).slice().forEach(function (sp) { if (sp.follower || sp.pod || sp.breakoff) G.sys.patrols.splice(G.sys.patrols.indexOf(sp), 1); });
    G.sys._ships = null; G.fleet = []; G.pods = []; G.lost = []; G.wanted = {}; G.pendingReport = null;
    G.hitBy = null; G.lockFiredOn = null; G.navTarget = null; s.credits = 1e7;
    var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
    s.pos = o.pos; s.vel = o.vel; s.thrust = V.zero(); s.angRate = { pitch: 0, yaw: 0, roll: 0 };
    s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
    s.docked = null; s.crashed = false; s.hullHp = s.hullMax;
    G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
    G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null; G.gunCool = {};
    G.speedHold = null; G.heldThrottle = null; G.flightMode = 'ship';
    G.formation = { id: 'astern', keepKm: 2.0 };
  }
  /* An attacker is at rest beside you at the place its bearing gave it
   * when the case was staged, and stays THERE as you turn: the offset is
   * taken once, as a vector in space, not asked of your ship's frame each
   * frame (the first cut did that, and the attacker went round with your
   * nose, so the scripted player turned for ever). */
  function hold(sp) { sp.live.pos = V.add(s.pos, sp.heldAt); sp.live.vel = V.clone(s.vel); }
  function attackerAt(a, c) {
    var sp = JSON.parse(JSON.stringify(a.spec));
    sp.heldAt = V.sub(world(c.off), s.pos);
    sp.id = 'breakoff-' + (seq++); sp.breakoff = true; sp.color = '#f55'; sp.size = 0.05; sp.accel = 0.03;
    sp.mode = 'attack'; sp.modeSince = 0; sp.rail = { type: 'lifted' }; sp.hostileToPlayer = !sp.defending;
    sp.live = { pos: world(c.off), vel: V.clone(s.vel), fwd: V.clone(s.fwd), up: V.clone(s.up), right: V.clone(s.right) };
    sp.live.spec = sp; sp.live.kind = sp.kind; sp.live.id = sp.id; sp.live.name = sp.name; sp.live.cls = sp.cls;
    sp.live.className = sp.className; sp.live.size = sp.size; sp.live.color = sp.color; sp.live.faction = sp.faction;
    Combat.npcHull(sp); sp.hullMax = sp.hullHp = 1e9;
    G.sys.patrols.push(sp); G.sys._ships = null;
    return sp;
  }
  function follower(hullId, tag) {
    var rec = T.park(hullId, 'W' + tag);
    rec.id += '|' + tag + '|' + (seq++);
    rec.follow = { t0: G.t, live: true };
    return rec;
  }
  function inSlot(rec) {
    var sp = Wing.specOf(G.sys, rec);
    sp.live.pos = world(HOME); sp.live.vel = V.clone(s.vel); sp.slot.off = HOME.slice();
    sp.hullHp = sp.hullMax * PART; rec.hullHp = sp.hullHp;
    return sp;
  }
  function standDown(a) { a.hostileToPlayer = false; a.defending = false; a.mode = 'patrol'; a.lastHitBy = null; }
  /* IDLE, and UNSHOT when `fire` is false: 40 at once. */
  function batch(a, hullId, fire) {
    scene();
    var flown = cases.map(function (c, k) { return { c: c, rec: follower(hullId, k), out: null, lost: null }; });
    var sync0 = Wing.sync;
    Wing.sync = function (g, sys, t) {
      var said = sync0(g, sys, t);
      flown.forEach(function (f) {
        var sp = f.att ? Wing.specOf(G.sys, f.rec) : null;
        if (sp && sp.live && !sp.dead && f.att.live) sp.slot.off = WingFight.clearOff(G, sp, f.att);
      });
      return said;
    };
    var gun = null, left = SEEDS;
    try {
      H.frame(STEP); H.frame(STEP);
      flown.forEach(function (f) {
        f.sp = inSlot(f.rec);
        f.att = attackerAt(a, f.c);
        gun = firedGun(f.att);
        if (fire) { f.att.lastHitBy = f.sp; f.att.lastHitAt = G.t; f.att.coolUntil = G.t + f.c.phase * gun.cooldown; }
        else standDown(f.att);
      });
      for (var t = 1; t <= LIMIT_S * FPS && left > 0; t++) {
        flown.forEach(function (f) { if (f.att.live) hold(f.att); });
        H.frame(STEP);
        s.hullHp = s.hullMax;
        if (t % 200 === 0) trace('  t ' + t / FPS + ' s, ' + left + ' left; first: ' + (flown[0].sp.live ? V.dist(flown[0].sp.live.pos, flown[0].att.live.pos).toFixed(2) + ' km, hull ' + flown[0].sp.hullHp : 'gone'));
        flown.forEach(function (f) {
          if (f.out !== null || f.lost !== null) return;
          if (f.sp.dead || !Fleet.byId(G, f.rec.id)) { f.lost = t / FPS; left--; standDown(f.att); return; }
          if (V.dist(f.sp.live.pos, f.att.live.pos) > gun.range) { f.out = t / FPS; left--; standDown(f.att); }
        });
      }
    } finally { Wing.sync = sync0; }
    return { gun: gun, out: flown.filter(function (f) { return f.out !== null; }).map(function (f) { return f.out; }),
             lost: flown.filter(function (f) { return f.lost !== null; }).map(function (f) { return f.lost; }) };
  }
  /* ACT: one case, the whole game, you at the keys. */
  function act(a, hullId, c) {
    scene();
    var rec = follower(hullId, 'act');
    H.frame(STEP); H.frame(STEP);
    var sp = inSlot(rec), att = attackerAt(a, c), gun = firedGun(att);
    att.lastHitBy = sp; att.lastHitAt = G.t; att.coolUntil = G.t + c.phase * gun.cooldown;
    G.hitBy = { id: att.id, star: G.here.id, t: G.t };
    var called = null;
    for (var f = 1; f <= LIMIT_S * FPS; f++) {
      hold(att);
      var keys = [];
      if (called !== null) {
        var to = V.sub(att.live.pos, s.pos), kd = V.len(to), tb = turnKeys(V.scale(to, 1 / kd));
        keys = tb.keys;
        if (tb.off < 0.17) Combat.fireGun(G.sys, G, G.t, HOOKS);
      }
      hands(keys);
      H.frame(STEP);
      s.hullHp = s.hullMax;
      var lostNow = sp.dead || !Fleet.byId(G, rec.id);
      if (called === null && !lostNow && rec.follow && rec.follow.fight && rec.follow.fight.state === 'clear') called = f;
      if (lostNow) { hands([]); return { saved: false, s: f / FPS, called: called }; }
      if (att.firedOnByYou !== undefined && att.firedOnByYou !== null) { hands([]); return { saved: true, s: f / FPS, called: called }; }
    }
    hands([]);
    return { saved: null, s: null, called: called };
  }
  /* WF_TRACE=1 prints each run as it ends, to stderr: the mode is slow
   * and silent otherwise. */
  function trace(m) { if (process.env.WF_TRACE) console.error('      ' + m); }
  function median(x) { if (!x.length) return null; x = x.slice().sort(function (p, q2) { return p - q2; }); return x[Math.floor(x.length / 2)]; }
  function sec(x) { return x === null ? '   -' : x.toFixed(1); }
  console.log('(breakoff) a ship on your wing breaks off at ' + Math.round(PART * 100) + ' % hull from an attacker ' + FROM_KM + ' km from her that she hit last');
  console.log('    your ' + s.hullId + ' with ' + JSON.stringify(s.fit.hardpoint0) + ', coasting 5 AU out, ' + FPS + ' frames a second; ' + SEEDS + ' seeded bearings; she carries no shield');
  console.log('    idle = you do nothing.  act = you turn on the attacker and hit it once she has called that she stands clear.');
  console.log('    alive = out of the gun\'s reach alive (idle), or alive at your hit (act).  s = median seconds to that; lost s = median seconds to her loss.\n');
  console.log('    ' + pad('attacker', 15) + pad('its gun', 15) + lpad('dmg', 4) + lpad('reach', 7) + '  ' + pad('hull', 7) + lpad('hull pts', 9) +
              lpad('idle alive', 12) + lpad('s', 7) + lpad('lost s', 8) + lpad('act alive', 11) + lpad('s', 7) + lpad('lost s', 8) + lpad('unshot s', 10));
  var worstAct = [];
  ATTACKERS.forEach(function (a) {
    ['talon', 'mule'].forEach(function (hullId) {
      var idle = batch(a, hullId, true);
      trace(a.label + ' ' + hullId + ' idle: ' + idle.out.length + ' out, ' + idle.lost.length + ' lost');
      var calm = batch(a, hullId, false);
      trace(a.label + ' ' + hullId + ' unshot: ' + calm.out.length + ' out');
      var saved = [], gone = [], odd = 0;
      for (var k = 0; k < SEEDS; k++) {
        var r2 = act(a, hullId, cases[k]);
        trace(a.label + ' ' + hullId + ' act ' + k + ': ' + JSON.stringify(r2));
        if (r2.saved === true) saved.push(r2.s); else if (r2.saved === false) gone.push(r2.s); else odd++;
      }
      if (saved.length < SEEDS / 2) worstAct.push(a.label + ' (' + gunName(idle.gun) + ') against a ' + hullId + ': ' + saved.length + ' of ' + SEEDS);
      var pts = Math.round(Combat.HULLS[hullId].hullMax * PART);
      console.log('    ' + pad(a.label, 15) + pad(gunName(idle.gun), 15) + lpad(idle.gun.dmg, 4) + lpad(idle.gun.range + ' km', 7) + '  ' + pad(hullId, 7) + lpad(pts, 9) +
                  lpad(idle.out.length + ' of ' + SEEDS, 12) + lpad(sec(median(idle.out)), 7) + lpad(sec(median(idle.lost)), 8) +
                  lpad(saved.length + ' of ' + SEEDS, 11) + lpad(sec(median(saved)), 7) + lpad(sec(median(gone)), 8) + lpad(sec(median(calm.out)), 10) +
                  (odd ? '   (' + odd + ' unfinished in ' + LIMIT_S + ' s)' : ''));
    });
  });
  console.log(worstAct.length ? '\n    WITH A PLAYER WHO ACTS, FEWER THAN HALF SURVIVE: ' + worstAct.join('; ')
                              : '\n    with a player who acts, at least half survive every gun');
}

/* ---- bound: standing clear of an attacker that does not stay ---------------
 * (2026-12-28, after the review.) `clear` above holds each attacker at a
 * point beside you, and so did every flown test; none of them could see
 * that a ship standing clear followed her attacker wherever it went. The
 * rule since is that a ship is the fight only while it is within
 * STAND_CLEAR_KM of you or the longest NPC gun's reach of her, and only
 * within that gun's reach once it has broken off (wingfight.js, "A FIGHT
 * HAS A REACH"). Both figures were already in the code. This chooses
 * neither; it shows what they come to when the attacker runs.
 *
 * Each hull follows you 5 AU out with passengers aboard, so she stands
 * clear of everything. A pirate at one of 8 seeded bearings, 6 km from
 * you, is named as the ship that last hit you and held there for `held`
 * seconds; then it breaks off and nothing holds it. Printed: the furthest
 * she was from you from start to finish, the seconds from the pirate's
 * turning to the fight being over, and from there to her being back
 * within 100 m of her slot. Each cell is median / worst of the 8. `held`
 * is 3 s (she has barely started to open) and 90 s (she is at, or nearly
 * at, the stand-clear place). */
function bound() {
  var Sim = global.Sim, V = global.V, Wing = global.Wing, s = G.ship;
  var FPS = 20, STEP = 1000 / FPS, SEEDS = 8, LIMIT_S = 600;
  for (var i0 = 0; i0 < 5; i0++) H.frame(16);
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  var star = (G.sys.stars || [G.sys.root])[0];
  var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
  s.pos = o.pos; s.vel = o.vel;
  s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.docked = null; s.crashed = false;
  G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
  G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
  G.formation = { id: 'astern', keepKm: 2.0 };
  var HOME = Wing.slotOff('astern', 0, 2.0);
  function world(off) { return V.add(s.pos, V.add(V.add(V.scale(s.right, off[0]), V.scale(s.up, off[1])), V.scale(s.fwd, off[2]))); }
  function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[Math.floor(a.length / 2)]; }
  function worst(a) { return Math.max.apply(null, a); }
  function cell(a, unit) { return a.some(function (x) { return x === null; }) ? lpad('> ' + LIMIT_S, 16) : lpad(median(a).toFixed(0) + ' / ' + worst(a).toFixed(0) + unit, 16); }
  var atts = [];
  for (var n = 0; n < SEEDS; n++) {
    var r = new global.RNG(20261228).fork('bound|' + n);
    var z = 2 * r.next() - 1, az = 2 * Math.PI * r.next(), q = Math.sqrt(1 - z * z);
    atts.push([6 * q * Math.cos(az), 6 * q * Math.sin(az), 6 * z]);
  }
  function mend() { s.hullHp = s.hullMax; s.sys = {}; s.air = 1; }
  console.log('a fight reaches ' + WingFight.STAND_CLEAR_KM + ' km from you, and ' + WingFight.gunReach() + ' km (the longest NPC gun) from her or from a ship that has broken off');
  console.log('each cell is median / worst of ' + SEEDS + ' bearings; the pirate starts 6 km from you; your ' + s.hullId + ' coasts 5 AU out, ' + FPS + ' frames a second');
  console.log('    ' + pad('hull', 11) + lpad('held', 6) + lpad('furthest from you', 20) + lpad('fight over', 16) + lpad('then rejoined', 16));
  var trailed = [];
  ['talon', 'mule', 'longhaul', 'leviathan', 'capital'].forEach(function (hullId) {
    [3, 90].forEach(function (held) {
      var far = [], over = [], back = [];
      for (var k = 0; k < SEEDS; k++) {
        (G.sys.patrols || []).slice().forEach(function (sp) { if (sp.follower || /^bound-/.test(String(sp.id))) G.sys.patrols.splice(G.sys.patrols.indexOf(sp), 1); });
        G.sys._ships = null; G.fleet = []; G.hitBy = null; G.lockFiredOn = null; G.navTarget = null;
        var rec = T.park(hullId, 'W' + k);
        rec.id += '|' + hullId + held + k; rec.passengers = 4; rec.follow = { t0: G.t, live: true };
        H.frame(STEP); H.frame(STEP); mend();
        var sp = Wing.specOf(G.sys, rec);
        sp.live.pos = world(HOME); sp.live.vel = V.clone(s.vel); sp.slot.off = HOME.slice();
        H.frame(STEP); mend();
        var p = { id: 'bound-' + hullId + held + k, kind: 'pirate', faction: 'outlaw', cls: 'pirate', name: 'Scrag', className: 'Scrag',
                  color: '#f55', size: 0.05, accel: 0.03, mode: 'attack', modeSince: 0, rail: { type: 'lifted' }, hostileToPlayer: true,
                  live: { pos: world(atts[k]), vel: V.clone(s.vel), fwd: V.clone(s.fwd), up: V.clone(s.up), right: V.clone(s.right) } };
        p.live.spec = p; p.live.kind = 'pirate'; p.live.id = p.id; p.live.name = 'Scrag'; p.live.cls = 'pirate';
        p.live.className = 'Scrag'; p.live.size = p.size; p.live.color = p.color; p.live.faction = 'outlaw';
        Combat.npcHull(p); p.hullMax = p.hullHp = 1e9;
        G.sys.patrols.push(p); G.sys._ships = null;
        G.hitBy = { id: p.id, star: G.here.id, t: G.t };
        var t, f = 0, done = null, home = null;
        for (t = 0; t < held * FPS; t++) {
          p.live.pos = world(atts[k]); p.live.vel = V.clone(s.vel); p.mode = 'attack';
          H.frame(STEP); mend();
          f = Math.max(f, V.dist(sp.live.pos, s.pos));
        }
        p.mode = 'breakoff'; p.threat = null; p.target = null;
        for (t = 1; t <= LIMIT_S * FPS && home === null; t++) {
          H.frame(STEP); mend();
          f = Math.max(f, V.dist(sp.live.pos, s.pos));
          if (done === null && !(rec.follow && rec.follow.fight)) done = t / FPS;
          if (done !== null && Wing.outOfPlaceKm(G, sp) < 0.1) home = t / FPS - done;
        }
        far.push(f); over.push(done); back.push(home);
        if (f > 2 * WingFight.STAND_CLEAR_KM || home === null) trailed.push(hullId + ' held ' + held + ' s, bearing ' + k);
        p.dead = true;
      }
      console.log('    ' + pad(hullId, 11) + lpad(held + ' s', 6) + lpad(median(far).toFixed(1) + ' / ' + worst(far).toFixed(1) + ' km', 20) + cell(over, ' s') + cell(back, ' s'));
    });
  });
  console.log(trailed.length ? '\n    WENT FURTHER THAN ' + 2 * WingFight.STAND_CLEAR_KM + ' km FROM YOU, OR DID NOT REJOIN: ' + trailed.join('; ')
                             : '\n    no hull was ever further from you than ' + 2 * WingFight.STAND_CLEAR_KM + ' km, and every one rejoined');
}

if (which === 'arms') arms();
else if (which === 'clear') clear();
else if (which === 'pod') pod();
else if (which === 'lineup') lineup();
else if (which === 'breakoff') breakoff();
else if (which === 'bound') bound();
else { console.log('unknown mode "' + which + '": arms, clear, pod, lineup, breakoff, bound'); process.exit(1); }
process.exit(0);
