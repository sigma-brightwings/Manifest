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

if (which === 'arms') arms();
else if (which === 'clear') clear();
else if (which === 'pod') pod();
else { console.log('unknown mode "' + which + '": arms, clear, pod'); process.exit(1); }
process.exit(0);
