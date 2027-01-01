/* seaplatform.test.js - ports on the open sea (2026-11-02).
 *
 *     node test/seaplatform.test.js
 *
 * Astra's design: a floating, oil rig style of port for ocean worlds, with
 * pads under protective domes that open and close to keep the waves off ships
 * and their cargo, and a central bar, connected by covered tubes.
 *
 * What this holds:
 *   - WHICH PORTS: every pad placeInland could not put on dry ground, on
 *     water, is a sea platform; none is left flagged coastal; nothing else
 *     anywhere in the galaxy changes, bit for bit; same seed, same answer;
 *   - IDENTITY: id, name, radius, faction and market are what they were;
 *   - THE BAY: pads on a ring round the hub, clear of each other and of the
 *     hub, a stand on the deck above the sea, a dome room round each;
 *   - SAVES: a career docked at one of these ports loads onto its pad;
 *   - and (further sections) the dome sequence, the walk and the waves.
 */
global.window = global.window || global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
require('../src/rings.js');
var Sim = require('../src/sim.js');
var W = require('../src/weather.js');
var V = global.V;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

var gal = Galaxy.build('kawartha');

/* The galaxy's systems, with and without the pass, compared port by port.
 * Everything a port is built from, plus the whole timetable and the
 * patrols: if the pass took a draw or moved a port, this changes. */
function strip(sy, sea) {
  return JSON.stringify(sy.ports.map(function (p) {
    var m = p.market || {}, isSea = !!sea[p.id];
    return [p.id, p.name, p.radius, p.lat, p.lon, p.faction, p.livery,
            isSea ? null : (p.siteKind || null), isSea ? null : p.underground,
            isSea ? null : p.elevation, isSea ? null : p.typeName, m.role, m.pop, m.dev,
            Object.keys(m.rows || {}).sort().map(function (k) {
              return k + ':' + (m.rows[k].prod || 0) + ':' + (m.rows[k].cons || 0) + ':' + (m.rows[k].base || 0);
            }).join(','),
            p.orbit ? [p.orbit.a, p.orbit.e, p.orbit.m0] : null,
            (p.dressing && p.dressing.signs || []).length];
  })) + JSON.stringify((sy.traffic || []).map(function (r) {
    return [r.id, r.from, r.to, r.period, r.cruise, r.layover, r.t0, r.size, r.cls];
  })) + JSON.stringify((sy.patrols || []).map(function (r) { return [r.id, r.kind, r.faction]; })) +
    JSON.stringify(sy.bodies.map(function (b) { return [b.id, b.mass, b.radius]; }));
}

console.log('--- which ports ---');
var platforms = [], coastalLeft = 0, byRole = {}, byWorld = {}, sameRest = true, rolledUg = 0;
var sameIdentity = true, notFlagged = true, waterOnly = true, wasCoastal = 0, cleared = true;
var sampleSys = null, noDesertCoastal = true;
/* SEA_QUICK=1 sweeps the first 60 systems only, for working on the later
 * sections; the counts then fail, which is the point - it is not a run. */
var STARS = process.env.SEA_QUICK ? gal.stars.slice(0, 60) : gal.stars;
STARS.forEach(function (st) {
  /* WITHOUT THE SEA TERMINALS (2026-12-29). This section is about the
   * conversion: which rolled pads became platforms, and that nothing else
   * moved. The terminals off the land cities are new ports built last of
   * all (attachSeaTerminals), and seaterminal.test.js holds them and what
   * they must not move; counted here they would be 121 more platforms that
   * no pad was ever converted into. Every later section builds its systems
   * whole, so the bay, the domes, the walk and the traffic are tested with
   * the terminals in the world. */
  var o = Object.assign({}, Galaxy.systemOpts(gal, st), { noSeaTerminals: true });
  var sy = Gen.generateSystem(st.seed, o);
  var sea = {};
  sy.ports.forEach(function (p) {
    if (p.coastal) coastalLeft++;
    if (p.surface && p.parentBody && p.parentBody.type === 'desert' && (p.coastal || p.seaPlatform)) noDesertCoastal = false;
    if (!p.seaPlatform) return;
    sea[p.id] = true;
    platforms.push({ p: p, sys: sy, star: st });
    if (p.seaRolledUnderground) rolledUg++;
    var role = (p.market && p.market.role) || '?';
    byRole[role] = (byRole[role] || 0) + 1;
    var wk = p.parentBody.type + (p.parentBody.habitableBand ? ' ' + p.parentBody.habitableBand : '');
    byWorld[wk] = (byWorld[wk] || 0) + 1;
    if (p.underground || p.coastal || p.coastalWhy !== undefined || !(p.platformWhy && p.platformWhy.length > 20)) cleared = false;
    if (W.terrainOf(p.parentBody).lava) waterOnly = false;
    if (!sampleSys) sampleSys = { sys: sy, port: p, star: st };
  });
  if (!platforms.length || !Object.keys(sea).length) return;
  var off = Gen.generateSystem(st.seed, Object.assign({}, o, { noSea: true }));
  off.ports.forEach(function (q) {
    if (q.coastal) {
      wasCoastal++;
      if (!sea[q.id] && !W.terrainOf(q.parentBody).lava) notFlagged = false;
    }
    if (sea[q.id]) {
      var p = sy.byId[q.id];
      if (!q.coastal) notFlagged = false;
      if (p.id !== q.id || p.name !== q.name || p.faction !== q.faction ||
          JSON.stringify(p.market && p.market.rows) !== JSON.stringify(q.market && q.market.rows)) sameIdentity = false;
    }
  });
  var sa = strip(off, sea), sb = strip(sy, sea);
  if (sa !== sb) {
    if (sameRest) { for (var ci = 0; ci < sa.length && sa[ci] === sb[ci]; ci++); console.log('     first difference, ' + st.seed + ': ' + sb.slice(Math.max(0, ci - 120), ci + 60) + '\n     without the pass: ' + sa.slice(Math.max(0, ci - 120), ci + 60)); }
    sameRest = false;
  }
});
console.log('     ' + platforms.length + ' sea platforms in ' + gal.stars.length + ' systems (' + rolledUg +
            ' rolled as buried bays); by role ' + JSON.stringify(byRole) + '; by world ' + JSON.stringify(byWorld));
check('every port flagged coastal on water is now a sea platform', notFlagged && wasCoastal === platforms.length,
      wasCoastal + ' flagged without the pass, ' + platforms.length + ' platforms');
check('none is left flagged coastal', coastalLeft === 0, coastalLeft + ' left');
/* A CENSUS PIN, not a target: it exists so that a change which quietly
 * alters how many pads end up at sea cannot pass unnoticed. The number
 * moves only when something is MEANT to have moved, and each move is
 * written down here with its reason.
 *
 *   117  the original inland pass
 *   229  stars stage 2 (2026-11-03): the warm chain made ocean worlds
 *        common - 78 global-habitable worlds in 40 systems where there
 *        were 45 - and with them pads with nowhere dry to go
 *   214  v1.4 "Dodecahedron" (2026-11-13): the cluster went from 7 ly of
 *        half-height to 18. Still 450 stars, but the minimum-separation
 *        rejection and the max-hop nudge both read positions, so a
 *        different set of candidates survives and the surviving stars
 *        carry different seeds — which means different planets around
 *        them. A 6% drift in a count of this size is the expected shape
 *        of re-rolling the whole stellar population; the pass itself is
 *        untouched, and every other check in this file still holds.
 *   223  stars stage 3 (2026-11-20): the living moons under warm giants
 *        are new worlds with new pads (ids b0cp*), and 9 of those pads
 *        have nowhere dry to stand. The 214 older platforms are the same
 *        ports as before; the bit-for-bit checks above still hold.
 *   233  resorts (2026-11-20, worlds worth visiting slice 3): a postcard
 *        world short of two ground ports gets one, built last, and 10 of
 *        them have only the sea to stand on (ids <world>rs). Every older
 *        platform is the same port.
 *   238  the stranger suns (2026-12-17): exotic stars are appended to the
 *        galaxy without moving any original one, and 5 platforms stand on
 *        their worlds: 4 round blue B stars and 1 round a red giant. The
 *        233 in the original systems are the same ports, which is checked
 *        on its own below so the pin still catches a drift among them.
 */
var exoticPlatforms = platforms.filter(function (x) { return !!x.star.exotic; }).length;
check('the kawartha count is the one the inland pass reported (238)', platforms.length === 238, String(platforms.length));
check('233 of them in the original systems, 5 under the stranger suns',
      platforms.length - exoticPlatforms === 233 && exoticPlatforms === 5,
      (platforms.length - exoticPlatforms) + ' original, ' + exoticPlatforms + ' exotic');
var onCompanion = platforms.filter(function (x) { return /^b0cp/.test(x.p.id); }).length;
var resortsAtSea = platforms.filter(function (x) { return x.p.resort; }).length;
check('the platforms added since 214 are the companions\' moons\' and the resorts\'',
      onCompanion + resortsAtSea === 233 - 214,
      onCompanion + ' on companion moons, ' + resortsAtSea + ' resorts');
check('only on water, never on lava', waterOnly);
check('never on a desert: a salt basin is ground, and its ports stay buried', !platforms.some(function (x) { return x.p.parentBody.type === 'desert'; }) &&
      noDesertCoastal, 'desert pads flagged coastal anywhere: ' + (noDesertCoastal ? 0 : 'some'));
check('a platform is not a shaft, carries its reason, and the coastal flag is gone', cleared);
check('a platform keeps its id, name, faction and market', sameIdentity);
check('nothing else in any system changed, bit for bit', sameRest);

/* Same seed, same answer. */
(function () {
  var st = sampleSys.star;
  var a = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
  var b = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st));
  var key = function (sy) {
    return JSON.stringify(sy.ports.filter(function (p) { return p.seaPlatform; })
      .map(function (p) { return [p.id, p.lat, p.lon, p.elevation, p.platformWhy]; }));
  };
  check('same seed, same platforms', key(a) === key(b) && key(a).length > 4);
})();

console.log('--- the bay ---');
(function () {
  var p = sampleSys.port, sy = sampleSys.sys, r = p.radius;
  var g = Gen.bayGeometry(p), L = Gen.seaLayout();
  check('a platform wears its own role', !global.Render || global.Render.portModelFor(p) === 'seaplatform');
  check('the bay table is the sea one: no shaft, the floor is the deck above the sea',
        g.sea && g.depth === 0 && Math.abs(g.floorZ * r - Gen.SEA_DECK_KM) < 1e-12 && g.berths === Gen.SEA_PADS);
  var ok = true, minGap = Infinity, hubGap = Infinity;
  for (var i = 0; i < Gen.SEA_PADS; i++) {
    var a = L.pads[i];
    hubGap = Math.min(hubGap, a.ring - a.dome - L.hub);
    for (var j = i + 1; j < Gen.SEA_PADS; j++) {
      var b = L.pads[j];
      minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.y - b.y) - a.dome - b.dome);
    }
    var off = Gen.berthOffset(p, i);
    if (Math.abs(off.x * r - a.x) > 1e-9 || Math.abs(off.y * r - a.y) > 1e-9) ok = false;
    if (!(off.z > g.floorZ) || off.z - g.floorZ > 0.01 / r) ok = false;
  }
  check('each berth is its own pad, standing on the deck', ok);
  check('no two domes touch', minGap > 0.005, (minGap * 1000).toFixed(1) + ' m between the nearest rims');
  check('every dome stands clear of the hub, with a tube between', hubGap >= L.tube - 1e-12, (hubGap * 1000).toFixed(1) + ' m');
  /* THE PADS ARE STAGGERED (2026-12-29, Astra: the walk from the pad to the
   * hub was too long, "bigger ships should have to dock further out"). Each
   * pad has its own tube; the four diagonal pads are on the short ones, the
   * large pads on the longest. */
  var tubeOk = L.pads.every(function (q) { return Math.abs(q.ring - q.dome - L.hub - q.tube) < 1e-12; });
  check('each pad stands its own tube off the hub', tubeOk, L.pads.map(function (q) { return (q.tube * 1000).toFixed(0); }).join(' ') + ' m');
  var nearK = L.pads.filter(function (q) { return q.near; }).map(function (q) { return q.k; });
  var shortest = Math.min.apply(null, L.pads.map(function (q) { return q.tube; }));
  var longestSmall = Math.max.apply(null, L.pads.filter(function (q) { return !q.large; }).map(function (q) { return q.tube; }));
  check('the four diagonal pads are the close ones, on the shortest tube',
        nearK.join(',') === '1,3,5,7' && nearK.every(function (k) { return L.pads[k].tube === shortest && !L.pads[k].large; }), nearK.join(','));
  check('the large pads stand furthest out', L.pads.every(function (q) { return !q.large || q.tube > longestSmall; }));
  /* The number Astra complained of: the tube was 120 m to every pad. */
  check('a close pad is under 50 m of tube from the hub', shortest <= 0.050, (shortest * 1000).toFixed(0) + ' m');
  /* YOUR PAD IS A CLOSE ONE at every platform in the galaxy, whatever you
   * fly that an ordinary pad takes; a large hull has a large pad; and the
   * timetable's ships leave yours alone (padOrder asks the same function). */
  var notNear = [], notLarge = [];
  platforms.forEach(function (o) {
    var small = Sim.makeShip(V.zero(), V.zero()), bigS = Sim.makeShip(V.zero(), V.zero());
    bigS.dryMass = 400;
    var bs = Sim.assignBerth(small, o.port), bl = Sim.assignBerth(bigS, o.port);
    if (!L.pads[bs].near || bs !== Sim.seaPlayerPad(o.port)) notNear.push(o.port.name + ' pad ' + bs);
    if (!L.pads[bl].large) notLarge.push(o.port.name + ' pad ' + bl);
  });
  check('at every platform your ordinary pad is one of the close ones', notNear.length === 0, platforms.length + ' platforms; ' + notNear.slice(0, 4).join('; '));
  check('and a large hull is given a large pad', notLarge.length === 0, notLarge.slice(0, 4).join('; '));
  var larges = [];
  for (var lk = 0; lk < Gen.SEA_PADS; lk++) if (Gen.berthOffset(p, lk).large) larges.push(lk);
  check('berths 0 and 4 are the large pads, and the only ones', larges.join(',') === '0,4', larges.join(','));
  /* Sized for the traffic: a hull a dome is to protect fits under it. */
  var big = Gen.SHIP_CLASSES.tanker.size, small = Gen.SHIP_CLASSES.hauler.size;
  check('the large dome covers a tanker and an ordinary one a waste hauler',
        L.pads[0].dome * 2 > big && L.pads[1].dome * 2 > small,
        'domes ' + (L.pads[0].dome * 2000).toFixed(0) + ' m / ' + (L.pads[1].dome * 2000).toFixed(0) + ' m across');

  /* The berth in the world: above the sea at the port, on the deck. */
  var t = 5000;
  var bs = Sim.berthState(p, sy, t, 2);
  var hc = Sim.bodyPosition(p.parentBody, sy, t);
  var alt = V.dist(bs.pos, hc) - p.parentBody.radius;
  check('a pad stands above the sea, at the deck', alt > Gen.SEA_DECK_KM * 0.98 && alt < Gen.SEA_DECK_KM + 0.02,
        (alt * 1000).toFixed(1) + ' m above sea level');
  /* And the room the camera keeps to is the dome over that pad. */
  var room = Sim.berthRoom(p, 2), pad = L.pads[2];
  check('the berth room is the dome over the pad',
        room && Math.abs((room.x0 + room.x1) / 2 * r - pad.x) < 1e-9 && room.z0 * r >= Gen.SEA_DECK_KM - 1e-9 &&
        (room.z1 - room.z0) * r < pad.rise + 1e-9);
})();

console.log('--- saves ---');
(function () {
  /* restore() docks by id (save.js: Sim.dockShip(s, sys.byId[d.docked])):
   * a career saved at this port before it was a platform comes back on a
   * pad of it. */
  var p = sampleSys.port, sy = sampleSys.sys, t = 12345;
  var saved = JSON.parse(JSON.stringify({ docked: p.id }));
  var again = Gen.generateSystem(sampleSys.star.seed, Galaxy.systemOpts(gal, sampleSys.star));
  var q = again.byId[saved.docked];
  var ship = Sim.makeShip ? Sim.makeShip(V.zero(), V.zero()) : { pos: V.zero(), vel: V.zero(), fwd: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 }, right: { x: 0, y: 1, z: 0 } };
  Sim.dockShip(ship, q, again, t);
  var b = ship.dockOffset && ship.dockOffset.berth;
  var bs = Sim.berthState(q, again, t, b);
  check('a save docked at the port loads onto one of its pads',
        q && q.seaPlatform && ship.docked === p.id && bs && V.dist(ship.pos, bs.pos) < 1e-6,
        'berth ' + b);
})();

console.log('--- the mesh ---');
var Rn = null;
try { require('../src/render.js'); Rn = global.Render; } catch (e) { Rn = null; }
(function () {
  if (!Rn || !Rn.seaPlatformMesh) { check('render.js loads under node for the mesh checks', false); return; }
  var L = Gen.seaLayout(), m = Rn.seaPlatformMesh();
  check('the rig mesh is built, finite, in kilometres', m.f.length > 1000 &&
        m.v.every(function (v) { return v.every(isFinite) && Math.abs(v[0]) < L.reach * 1.3 && Math.abs(v[1]) < L.reach * 1.3; }),
        m.f.length + ' faces, ' + (L.reach * 2000).toFixed(0) + ' m across');
  /* NOTHING OF THE RIG STANDS INSIDE A DOME above the deck except the
   * landing circle's own lamps and paint: a hull parks there, and the
   * camera's dome room (berthRoom) is drawn round it. */
  var intrude = 0;
  m.v.forEach(function (v) {
    L.pads.forEach(function (p) {
      var dx = v[0] - p.x, dy = v[1] - p.y;
      if (dx * dx + dy * dy < Math.pow(p.dome * 0.97, 2) && v[2] > L.deck + 0.0015) intrude++;
    });
  });
  check('nothing of the rig stands inside a dome over its deck', intrude === 0, intrude + ' vertices');
  var deckTop = true;
  L.pads.forEach(function (p) { if (Math.abs(Gen.berthOffset({ seaPlatform: true, surface: true, radius: 0.2 }, p.k).z * 0.2 - L.deck) > 0.004) deckTop = false; });
  check('every stand is on the deck that is drawn', deckTop);

  /* The petals. Closed they meet at the crown; open they stand clear of
   * the landing circle, so a leaf never sweeps the deck a hull stands on. */
  function petalWorld(p, i, open) {
    var mesh = Rn.seaPetalMesh(p.dome, p.rise), th = Rn.SEA_PETAL_OPEN * open;
    var az = (i + 0.5) / Rn.SEA_PETALS * Math.PI * 2, ox = Math.cos(az), oy = Math.sin(az);
    var ct = Math.cos(th), st = Math.sin(th), hz = L.deck + Rn.SEA_DRUM_KM;
    return mesh.v.map(function (v) {
      /* x tangent, y radial (turned), z up (turned) - drawSeaDomes' frame. */
      var ry = v[1] * ct + v[2] * st, rz = -v[1] * st + v[2] * ct;
      return [p.x + ox * p.dome - oy * v[0] + ox * ry, p.y + oy * p.dome + ox * v[0] + oy * ry, hz + rz];
    });
  }
  var crownOk = true, clearOk = true, nearest = Infinity;
  L.pads.forEach(function (p) {
    for (var i = 0; i < Rn.SEA_PETALS; i++) {
      var shut = petalWorld(p, i, 0), top = 0;
      shut.forEach(function (w) { top = Math.max(top, w[2]); });
      if (Math.abs(top - (L.deck + Rn.SEA_DRUM_KM + p.rise)) > 0.002) crownOk = false;
      petalWorld(p, i, 1).forEach(function (w) {
        var rr = Math.hypot(w[0] - p.x, w[1] - p.y);
        if (rr < p.dome * 0.95 && w[2] > L.deck) clearOk = false;
        /* And how near an open leaf comes to a NEIGHBOUR's shut dome: the
         * dome's own surface, a flattened half-ellipsoid on its drum. */
        L.pads.forEach(function (q) {
          if (q === p) return;
          var dh = Math.hypot(w[0] - q.x, w[1] - q.y), dz = w[2] - (L.deck + Rn.SEA_DRUM_KM);
          var inDrum = dz < 0 && dh < q.dome;
          var e = dz >= 0 ? Math.sqrt(dh * dh / (q.dome * q.dome) + dz * dz / (q.rise * q.rise)) : dh / q.dome;
          nearest = Math.min(nearest, inDrum ? -1 : (e - 1) * q.dome);
        });
      });
    }
  });
  var GLW = null;
  try { GLW = require('../src/gl.js'); } catch (e) { GLW = null; }
  if (GLW && GLW.SEA_POSTS) {
    check('every column and trestle in the water gets its foam (the shader\'s post list holds them all)',
          Rn.seaPosts().length <= GLW.SEA_POSTS, Rn.seaPosts().length + ' of ' + GLW.SEA_POSTS);
  }
  check('shut, the petals meet at the crown', crownOk);
  check('open, no petal stands over the landing circle', clearOk);
  check('an open petal never reaches a neighbour\'s shut dome', nearest > 0, (nearest * 1000).toFixed(1) + ' m at the closest');
  /* The staggered ring was sized to keep this at 10 m (generate.js
   * SEA_TUBE_KM); the one ring of 120 m tubes had 14. */
  check('with ten metres to spare', nearest >= 0.010, (nearest * 1000).toFixed(1) + ' m');
  /* AND NEVER THE HUB (2026-12-29). With the close pads 40 m off the hub's
   * corners, an opening leaf swings toward the bar's block, the derrick
   * and the crane - which stood on the north-west corner with its boom
   * out exactly where pad 1's petals now open, and was moved for it. Every
   * leaf, part open and full, sampled over its faces, against every
   * triangle of the rig that is the hub: all of it inside the hub's deck,
   * and anything above the tubes within 95 m of the middle (the boom). */
  var mesh = Rn.seaPlatformMesh(), hubTris = [];
  mesh.f.forEach(function (f) {
    var v = f.map(function (i) { return mesh.v[i]; });
    var inSq = v.every(function (q) { return Math.abs(q[0]) <= L.hub * 1.03 && Math.abs(q[1]) <= L.hub * 1.03; });
    var cz = (v[0][2] + v[1][2] + v[2][2]) / 3, close = v.every(function (q) { return Math.hypot(q[0], q[1]) < 0.095; });
    if (inSq || (cz > L.deck + 0.0105 && close)) hubTris.push(v);
  });
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function mix3(a, d, u, e, w) { return [a[0] + d[0] * u + (e ? e[0] * w : 0), a[1] + d[1] * u + (e ? e[1] * w : 0), a[2] + d[2] * u + (e ? e[2] * w : 0)]; }
  /* Distance from a point to a triangle (Ericson's closest point). */
  function ptTri(pt, tr) {
    var a = tr[0], b = tr[1], c = tr[2], ab = sub3(b, a), ac = sub3(c, a), ap = sub3(pt, a), q;
    var d1 = dot3(ab, ap), d2 = dot3(ac, ap);
    var bp = sub3(pt, b), d3 = dot3(ab, bp), d4 = dot3(ac, bp);
    var cp = sub3(pt, c), d5 = dot3(ab, cp), d6 = dot3(ac, cp);
    var vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d1 <= 0 && d2 <= 0) q = a;
    else if (d3 >= 0 && d4 <= d3) q = b;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) q = mix3(a, ab, d1 / (d1 - d3));
    else if (d6 >= 0 && d5 <= d6) q = c;
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) q = mix3(a, ac, d2 / (d2 - d6));
    else if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) q = mix3(b, sub3(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6)));
    else q = mix3(a, ab, vb / (va + vb + vc), ac, vc / (va + vb + vc));
    var dd = sub3(pt, q);
    return Math.sqrt(dot3(dd, dd));
  }
  function petalSamples(p, i, open) {
    var pm = Rn.seaPetalMesh(p.dome, p.rise), verts = petalWorld(p, i, open), out = verts.slice();
    pm.f.forEach(function (f) {
      var a = verts[f[0]], b = verts[f[1]], c = verts[f[2]];
      out.push([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3],
               [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2],
               [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2]);
    });
    return out;
  }
  var hubNear = Infinity, hubWho = -1;
  L.pads.forEach(function (p) {
    for (var i = 0; i < Rn.SEA_PETALS; i++) [0.25, 0.5, 0.75, 1].forEach(function (o) {
      petalSamples(p, i, o).forEach(function (w) {
        if (Math.hypot(w[0], w[1]) > 0.13) return;
        hubTris.forEach(function (tr) { var d = ptTri(w, tr); if (d < hubNear) { hubNear = d; hubWho = p.k; } });
      });
    });
  });
  check('the hub is there to measure against', hubTris.length > 200, hubTris.length + ' triangles');
  check('an opening petal stays 8 m off the hub: its block, the derrick and the crane', hubNear >= 0.008,
        (hubNear * 1000).toFixed(1) + ' m at the closest, pad ' + (hubWho + 1));
  /* NOR ANYTHING ELSE OF THE RIG: a neighbour's tube, drum or deck. The
   * other sea-walk branch (PR 147) swept each dome's leaves as a solid of
   * revolution against every vertex of the rig; that is the right question
   * and too coarse an answer here - the leaves are eight, at fixed
   * bearings, and the derrick stands on the seam between two of pad 6's,
   * 13.7 m from either, where a solid of revolution has it inside. So the
   * same question with the leaves as they are: every sample of every leaf
   * through its swing against every triangle of the rig that is not the
   * pad's own (its deck, drum and rail, and its tube, which runs in under
   * the leaf that opens over it and always has). */
  var rigNear = Infinity, rigWho = '';
  L.pads.forEach(function (p) {
    var hzP = L.deck + Rn.SEA_DRUM_KM, cp = Math.cos(p.a), spn = Math.sin(p.a);
    function own(v) {
      var rr = Math.hypot(v[0] - p.x, v[1] - p.y);
      if (rr < p.dome * 1.6 && v[2] < hzP + 0.002) return true;
      var al = v[0] * cp + v[1] * spn, ac = -v[0] * spn + v[1] * cp;
      return Math.abs(ac) < 0.007 && al > 0 && al < p.ring && v[2] < L.deck + 0.012;
    }
    var reach = p.dome + 0.09;
    var tris = [];
    mesh.f.forEach(function (f) {
      var v = [mesh.v[f[0]], mesh.v[f[1]], mesh.v[f[2]]];
      if (v.every(own)) return;
      if (!v.some(function (q) { return Math.hypot(q[0] - p.x, q[1] - p.y) < reach + 0.03; })) return;
      if (v.every(function (q) { return q[2] < L.deck - 0.001; })) return;      // columns and pontoons under the decks
      tris.push(v);
    });
    for (var i = 0; i < Rn.SEA_PETALS; i++) [0.25, 0.5, 0.75, 1].forEach(function (o) {
      petalSamples(p, i, o).forEach(function (w) {
        if (Math.hypot(w[0] - p.x, w[1] - p.y) < p.dome * 1.02) return;          // over her own drum
        tris.forEach(function (tr) { var d = ptTri(w, tr); if (d < rigNear) { rigNear = d; rigWho = 'pad ' + (p.k + 1) + ' at ' + w.map(function (c) { return (c * 1000).toFixed(0); }).join(','); } });
      });
    });
  });
  check('nor comes within 3 m of anything else of the rig', rigNear >= 0.003, (rigNear * 1000).toFixed(1) + ' m at the closest (' + rigWho + ')');
})();

console.log('--- the domes ---');
(function () {
  var p = sampleSys.port, sy = sampleSys.sys, r = p.radius;
  /* YOUR ARRIVAL. Captured, then carried: the dome over your pad is open
   * every moment the hull is off the deck, starts to shut only once it is
   * standing on it, and is shut when the rail ends. */
  var ship = Sim.makeShip(V.zero(), V.zero());
  var t0 = 40000;
  var berth = Sim.assignBerth(ship, p);
  var holdPose = Sim.arrivalPose(p, sy, t0, berth, 0);
  ship.pos = V.clone(holdPose.pos); ship.vel = V.clone(holdPose.vel);
  ship.fwd = holdPose.fwd; ship.up = holdPose.up; ship.right = holdPose.right;
  var began = Sim.beginArrival(ship, p, sy, t0);
  var dur = Sim.arrivalTotal(p, berth), seq = [], airOk = true, standZ = Sim.arrivalPath(p, berth)[3].z;
  var bs = Sim.berthState(p, sy, t0, berth);
  for (var el = 0; el <= dur; el += 0.25) {
    var pose = Sim.arrivalPose(p, sy, t0 + el, berth, el);
    var gb = Sim.groundBasis(p, sy, t0 + el);
    var z = V.dot(V.sub(pose.pos, gb.entrance.pos), gb.up) / r;
    if (z > standZ + 0.5 / 1000 / r && pose.gates.dome < 0.999) airOk = false;
    var tag = pose.legId + (pose.gates.dome > 0.999 ? ':open' : pose.gates.dome < 0.001 ? ':shut' : ':moving');
    if (seq[seq.length - 1] !== tag) seq.push(tag);
  }
  console.log('     arrival: ' + seq.join(' > '));
  check('an arrival rail starts at a platform', began && !!holdPose);
  check('the dome is open whenever the hull is off the deck', airOk);
  check('it shuts only once she is standing on the pad, and is shut at the end',
        seq.join(',') === 'approach:open,descend:open,settle:open,seal:open,seal:moving,berth:shut', seq.join(','));

  /* YOUR DEPARTURE: the rail backwards. The dome is open before the hull
   * leaves the stand. */
  Sim.dockShip(ship, p, sy, t0);
  var t1 = t0 + 600;
  Sim.updateDockedShip(ship, sy, t1);
  var left = Sim.undockShip(ship, sy, t1, 0.003);
  var dep = [], liftOk = true;
  check('undocking from a platform runs the rail backwards', left === p && ship.arrival && ship.arrival.reverse);
  for (var e2 = 0; e2 <= ship.arrival.dur; e2 += 0.25) {
    var pr = Sim.arrivalPose(p, sy, t1 + e2, berth, Math.max(0, ship.arrival.dur - e2));
    var gb2 = Sim.groundBasis(p, sy, t1 + e2);
    var z2 = V.dot(V.sub(pr.pos, gb2.entrance.pos), gb2.up) / r;
    if (z2 > standZ + 0.5 / 1000 / r && pr.gates.dome < 0.999) liftOk = false;
    var tg2 = pr.legId + (pr.gates.dome > 0.999 ? ':open' : pr.gates.dome < 0.001 ? ':shut' : ':moving');
    if (dep[dep.length - 1] !== tg2) dep.push(tg2);
  }
  console.log('     departure: ' + dep.join(' > '));
  check('leaving, the dome is open before the hull lifts off the stand', liftOk);
  /* Through stepArrival to the end: handed over above the crown, held. */
  var tt = t1;
  while (ship.arrival && tt < t1 + 60) { tt += 0.25; Sim.stepArrival(ship, sy, tt); }
  var gb3 = Sim.groundBasis(p, sy, tt), sp = Gen.seaPad(berth);
  var up3 = V.dot(V.sub(ship.pos, gb3.entrance.pos), gb3.up);
  check('and she is handed over held above her dome', !ship.arrival && up3 > sp.deck + sp.rise, (up3 * 1000).toFixed(0) + ' m up');

  /* THE TARGETS: cleared and inside the envelope, your pad opens; inside a
   * dome's volume, that dome is open whatever the clearance says. */
  var s2 = Sim.makeShip(V.zero(), V.zero());
  var gb4 = Sim.groundBasis(p, sy, t0), mine = Sim.assignBerth(s2, p), spm = Gen.seaPad(mine);
  s2.pos = V.addScaled(V.addScaled(V.addScaled(gb4.entrance.pos, gb4.east, spm.x), gb4.north, spm.y), gb4.up, 1.0);
  var tA = Sim.seaDomeTargets(p, sy, t0, s2, { cleared: true });
  var tB = Sim.seaDomeTargets(p, sy, t0, s2, { cleared: false });
  check('cleared and a kilometre up, your pad\'s dome is open', tA[mine].open === 1 && /cleared/.test(tA[mine].why), tA[mine].why);
  check('not cleared, it is not opened for you', !(tB[mine].open === 1 && /you/.test(tB[mine].why)));
  s2.pos = V.addScaled(V.addScaled(V.addScaled(gb4.entrance.pos, gb4.east, spm.x), gb4.north, spm.y), gb4.up, spm.deck + 0.010);
  var tC = Sim.seaDomeTargets(p, sy, t0, s2, { cleared: false });
  check('a hull inside a dome\'s volume holds it open, cleared or not', tC[mine].open === 1, tC[mine].why);

  /* TRAFFIC. Over three days at every platform with traffic: a ship on her
   * pad, berthed, under a shut dome; her dome open while she is coming in
   * and going out; never shut while she is in the air within reach of it. */
  var berthedShut = 0, berthedOpen = 0, airShut = 0, airOpen = 0, poseOff = 0, shared = 0, stays = 0, offDeck = 0, nextDue = 0;
  var look = platforms.slice(0, 24);
  look.forEach(function (x) {
    var P = x.p, S = x.sys;
    var routes = (S.traffic || []).filter(function (rt) { return (rt.to === P.id || rt.from === P.id) && !rt.outboard; });
    for (var tt2 = 1000; tt2 < 3 * 86400; tt2 += 1800) {
      var tg = Sim.seaDomeTargets(P, S, tt2, null, {});
      var onPad = {};
      routes.forEach(function (rt) {
        var st = Sim.trafficState(rt, S, tt2);
        var stay = Sim.seaStay(rt, P, tt2);
        var pad = Sim.seaTrafficPad(P, S, tt2, rt);
        if (!st || pad === null || !stay) return;
        if (pad === Sim.SEA_OFF) { if (st.phase === 'moored' && st.to && st.to.id === P.id) offDeck++; return; }
        if (st.phase === 'moored' && st.to && st.to.id === P.id) {
          stays++;
          var bsx = Sim.berthState(P, S, tt2, pad);
          if (V.dist(st.pos, bsx.pos) > 1e-6) poseOff++;
          if (onPad[pad]) shared++;
          onPad[pad] = true;
          if (tt2 > stay.a + Sim.SEA_SETTLE_S && tt2 < stay.d - Sim.SEA_DEPART_LEAD_S) {
            /* Open over a berthed ship only for ANOTHER ship's sake: the
             * next one due down on her pad as she leaves. */
            if (!tg[pad].open) berthedShut++;
            else if (tg[pad].why.indexOf(' ' + (rt.name || rt.id)) >= 0) berthedOpen++;
            else nextDue++;
          }
        }
      });
    }
    /* Fine-grained round each arrival and departure: in the air near the
     * pad, the dome must be open. */
    routes.slice(0, 6).forEach(function (rt) {
      var stay = Sim.seaStay(rt, P, 20000);
      if (!stay || !isFinite(stay.d)) return;
      var pad = Sim.seaTrafficPad(P, S, stay.a, rt);
      if (pad === Sim.SEA_OFF || pad === null) return;
      [[stay.a - 120, stay.a + 30], [stay.d - 40, stay.d + 300]].forEach(function (win) {
        for (var tq = win[0]; tq <= win[1]; tq += 2) {
          var st2 = Sim.trafficState(rt, S, tq);
          if (!st2 || !st2.pos) continue;
          /* Her pad as of this instant: pads are read off the sweep of
           * the time asked (Sim.seaTrafficPad). */
          var padQ = Sim.seaTrafficPad(P, S, tq, rt);
          if (padQ === null || padQ === Sim.SEA_OFF) continue;
          pad = padQ;
          var gbq = Sim.groundBasis(P, S, tq), spq = Gen.seaPad(pad);
          var padW = V.addScaled(V.addScaled(V.addScaled(gbq.entrance.pos, gbq.east, spq.x), gbq.north, spq.y), gbq.up, spq.deck);
          var rel = V.sub(st2.pos, padW), h = V.dot(rel, gbq.up);
          if (h > 0.004 && V.len(rel) < 0.5) {
            if (Sim.seaDomeTargets(P, S, tq, null, {})[pad].open) airOpen++; else airShut++;
          }
        }
      });
    });
  });
  console.log('     traffic over 3 days at ' + look.length + ' platforms: ' + stays + ' moored samples, ' +
              shared + ' sharing a pad, ' + offDeck + ' holding off the rig (deck full); berthed ' + berthedShut + ' shut / ' + berthedOpen + ' open; in the air near the pad ' +
              airOpen + ' open / ' + airShut + ' shut');
  check('a moored ship stands on the pad the timetable gives her', poseOff === 0 && stays > 0, poseOff + ' off');
  check('a berthed ship is under a shut dome, never opened for her own sake', berthedShut > 0 && berthedOpen === 0,
        berthedOpen + ' opened for her; ' + nextDue + ' open for the ship due next onto her pad');
  check('never shut on a ship in the air over her pad', airShut === 0 && airOpen > 0);
  check('no two ships ever share a pad', shared === 0, shared + ' of ' + stays);
  /* Measured, not chosen: the sweep's overflow at eight pads. Over this
   * many ships the deck is full now and then and the extras hold off. */
  check('a full deck is uncommon: few ships have to hold off the rig', offDeck <= (stays + offDeck) * 0.10, offDeck + ' of ' + (stays + offDeck) + ' (' + (100 * offDeck / Math.max(1, stays + offDeck)).toFixed(1) + '%)');
})();

console.log('--- the walk ---');
(function () {
  var Walk = require('../src/walk.js');
  var L = Gen.seaLayout(), mine = 3;
  var tubeM = Gen.seaPad(mine).tube * 1000;
  var spec = { tube: tubeM, dome: Gen.seaPad(mine).dome * 1000, mine: mine,
               pads: L.pads.map(function (p) { return { k: p.k, large: p.large, mine: p.k === mine }; }) };
  /* A hull of 25 m with her ramp at the stern, as main.js hangarSpec
   * measures one. */
  var hg = { box: [-6, -14, 6, 12], hull: [-6, -12, 6, 12], height: 7, foot: { x: 0, z: -13 }, gy: 0 };
  var plan = Walk.layout('sea-test', { seed: 'kawartha', sea: spec, livery: 'civ',
    ships: [{ id: 'me', size: 'M', name: 'Test', current: true, hangar: hg }],
    others: [{ name: 'Overwater Barge', size: 'L', pad: 0 }, { name: 'Peregrine Barge', size: 'M', pad: 5 }] });
  var tube = plan.rooms.filter(function (r) { return r.id === 'tube'; })[0];
  var dome = plan.rooms.filter(function (r) { return r.id === 'berth0'; })[0];
  var barIt = plan.items.filter(function (it) { return it.kind === 'bar'; })[0];
  check('a platform\'s walk has your dome, your tube and the bar', !!(tube && dome && barIt && plan.hangar));
  check('your tube is the real one: as long as the rig\'s to your pad', tube && Math.abs((tube.x1 - tube.x0) - tubeM) < 1e-6,
        tube ? (tube.x1 - tube.x0).toFixed(0) + ' m' : '');
  var dR = Gen.seaPad(mine).dome * 1000;
  check('the hangar is inside the dome', dome && Math.hypot((dome.x1 - dome.x0) / 2, (dome.z1 - dome.z0) / 2) <= dR + 1e-6,
        dome ? ((dome.x1 - dome.x0).toFixed(0) + ' x ' + (dome.z1 - dome.z0).toFixed(0) + ' m under a ' + (2 * dR).toFixed(0) + ' m dome') : '');
  /* BFS over the standable floor, half a metre a step: from her ramp's
   * foot to the bar counter, and back. */
  function reach(from, to) {
    var S = 0.5, key = function (x, z) { return Math.round(x / S) + ',' + Math.round(z / S); };
    var seen = {}, q = [[from.x, from.z, null]], prev = {}, goal = null;
    seen[key(from.x, from.z)] = true;
    for (var qi = 0; qi < q.length && qi < 400000; qi++) {
      var c = q[qi];
      if (Math.hypot(c[0] - to.x, c[1] - to.z) < 2.0) { goal = c; break; }
      [[S, 0], [-S, 0], [0, S], [0, -S]].forEach(function (d) {
        var nx = c[0] + d[0], nz = c[1] + d[1], k = key(nx, nz);
        if (seen[k] || !Walk.standable(plan, nx, nz)) return;
        seen[k] = true; prev[k] = key(c[0], c[1]); q.push([nx, nz]);
      });
    }
    if (!goal) return null;
    var rooms = {}, k2 = key(goal[0], goal[1]), steps = 0;
    while (k2 && steps < 100000) {
      var xz = k2.split(',').map(function (v) { return +v * S; });
      var r = Walk.roomAt(plan, xz[0], xz[1]);
      if (r) rooms[r.id] = true;
      k2 = prev[k2]; steps++;
    }
    return { rooms: rooms, len: steps * S };
  }
  var foot = plan.hangar.foot, barAt = { x: barIt.x, z: barIt.z };
  var there = reach({ x: foot.x + 1.6, z: foot.z }, barAt);
  var back = reach(barAt, { x: foot.x + 1.6, z: foot.z });
  check('from her ramp, through the dome door and the tube, to the bar',
        !!(there && there.rooms.berth0 && there.rooms.tube && there.rooms.concourse && there.rooms.bar),
        there ? Object.keys(there.rooms).join(' > ') + ', ' + there.len.toFixed(0) + ' m walked' : 'no way through');
  check('and back again', !!(back && back.rooms.tube), back ? back.len.toFixed(0) + ' m' : 'no way back');
  /* The only way between the dome and the hub is the tube. */
  var cut = { rooms: plan.rooms.filter(function (r) { return r.id !== 'tube'; }), doors: plan.doors.filter(function (d) { return d.a !== 'tube' && d.b !== 'tube'; }), items: plan.items };
  var savePlan = plan; plan = cut;
  var noTube = reach({ x: foot.x + 1.6, z: foot.z }, barAt);
  plan = savePlan;
  check('the tube is the only way from the pad to the bar', !noTube);
  var ow = plan.items.filter(function (it) { return it.kind === 'other'; });
  check('a ship moored on another pad is boarded at the end of that pad\'s tube',
        ow.length === 2 && ow.every(function (it) { return /^tube\d/.test(it.berth); }), ow.map(function (it) { return it.label; }).join('; '));
  /* Same plan every time. */
  var again = Walk.layout('sea-test', { seed: 'kawartha', sea: spec, livery: 'civ',
    ships: [{ id: 'me', size: 'M', name: 'Test', current: true, hangar: hg }],
    others: [{ name: 'Overwater Barge', size: 'L', pad: 0 }, { name: 'Peregrine Barge', size: 'M', pad: 5 }] });
  check('the same platform walks the same', JSON.stringify(again.rooms) === JSON.stringify(plan.rooms));

  /* THE TUBE'S WINDOWS SEE THE WORLD (2026-11-02, second round). Astra:
   * "the walking view can show it through windows though". The panes are
   * not painted sea and sky any more: they are left out of the deck's mesh
   * and given as their own (Walk.panesFor), which main.js draws
   * depth-only after the world (GLWorld.queueWindows). */
  console.log('--- the tube\'s windows ---');
  var PAINTED = ['#4a7fa6', '#1f4a6b', '#9cc6dc'];
  var deck = Walk.meshFor(plan), panes = Walk.panesFor(plan);
  check('your tube is glazed and the stubs are not', tube.glazed &&
        plan.rooms.filter(function (r) { return r.kind === 'tube' && r.id !== 'tube'; }).every(function (r) { return !r.glazed; }));
  /* A pane every four metres or so down each wall, two faces a pane. */
  check('the panes are their own mesh, not plates of the deck', !!(panes && panes.f.length >= 2 * 2 * Math.floor(tubeM / 4)),
        panes ? (panes.f.length / 2) + ' panes' : 'none');
  var painted = deck.c.filter(function (c) { return PAINTED.indexOf(String(c).replace('!', '').toLowerCase()) >= 0; }).length;
  check('no pane is a fixed colour in the deck: no painted sea or sky', painted === 0, painted + ' painted faces');
  /* Every pane lies inside the tube, on its long walls, 4 cm in, at
   * window height - so it stands in front of the wall it is cut in. */
  var inWall = panes && panes.v.every(function (p) {
    var onWall = Math.abs(p[2] - (tube.z0 + 0.04)) < 1e-6 || Math.abs(p[2] - (tube.z1 - 0.04)) < 1e-6;
    return onWall && p[0] >= tube.x0 && p[0] <= tube.x1 && p[1] >= 0.99 && p[1] <= 2.26;
  });
  check('every pane is in your tube\'s walls, just in front of them', !!inWall);
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  check('the walk draws them as windows (queueWindows with panesFor)',
        /Walk\.panesFor\(p\)/.test(src) && /GLWorld\.queueWindows\(cam, F, panes/.test(src));

  /* THE PLAN STANDS ON THE RIG: she is at the pad's centre, 0.98 of the
   * dome's radius from the tube's end (where the rig's tube meets the
   * drum), on the tube's line, nose toward the hub. */
  var hgO = { box: [-6, -14, 6, 12], hull: [-6, -12, 6, 12], height: 7, foot: { x: 0, z: -13 }, gy: 0, origin: { x: 0.4, z: -1.5 } };
  var plan2 = Walk.layout('sea-test', { seed: 'kawartha', sea: spec, livery: 'civ',
    ships: [{ id: 'me', size: 'M', name: 'Test', current: true, hangar: hgO }], others: [] });
  var t2 = plan2.rooms.filter(function (r) { return r.id === 'tube'; })[0];
  var at2 = Walk.hangarToStation(plan2.hangar, hgO.origin.x, hgO.origin.z);
  var nose = Walk.hangarToStation(plan2.hangar, hgO.origin.x, hgO.origin.z + 10);
  check('she stands at the pad\'s centre, the tube\'s end 0.98 R off', Math.abs((t2.x0 - at2.x) - dR * 0.98) < 1e-6 &&
        Math.abs(at2.z - (t2.z0 + t2.z1) / 2) < 1e-6, (t2.x0 - at2.x).toFixed(2) + ' m, ' + (dR * 0.98).toFixed(2) + ' wanted');
  check('nose toward the hub, down her tube', nose.x - at2.x > 9.99, (nose.x - at2.x).toFixed(2));
})();

console.log('--- no hull stands on her tail at a rig (2026-11-03) ---');
(function () {
  /* "Ironwake Packet" was seen nose-up beside a sea rig. A heavy
   * (`outboard`) never gets a pad from seaStay, and the boats that live at
   * a port have no route at all; both fell through dockPose's sea branch
   * into the open-pad pose, nose up at 0.4 port radii. Measured before the
   * fix over 71 kawartha systems: 70,473 of 2.27 million samples within
   * 3 km of a rig pointed within 32 degrees of straight up. Here, Taolmai's
   * Terminus Hold (the system the case was found in) and every route at
   * it, through a whole cycle: none may. */
  var star = gal.stars[5], sys = Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
  var port = (sys.ports || []).filter(function (p) { return p.seaPlatform; })[0];
  check('Taolmai has its sea platform', !!port, star.name);
  if (!port) return;
  var n = 0, up = 0, eg = '', heavies = 0, heavyLevel = 0;
  (sys.traffic || []).forEach(function (r) {
    if (r.from !== port.id && r.to !== port.id) return;
    for (var k = 0; k < 120; k++) {
      var t = r.t0 + k * r.period / 61;
      var st = Sim.trafficState(r, sys, t);
      if (!st || !st.pos) continue;
      var ps = Sim.bodyState(port, sys, t).pos;
      if (V.dist(st.pos, ps) > 3) continue;
      n++;
      var lup = V.norm(V.sub(ps, Sim.bodyState(port.parentBody, sys, t).pos));
      var c = V.dot(V.norm(st.fwd), lup);
      if (c > 0.85) { up++; if (!eg) eg = r.name + ' ' + st.phase + ' t=' + t.toFixed(0); }
      if (r.outboard && st.phase === 'moored') { heavies++; if (Math.abs(c) < 0.2) heavyLevel++; }
    }
  });
  check('no ship within 3 km of the rig points within 32 degrees of straight up', n > 100 && up === 0,
        up + ' of ' + n + ' ' + eg);
  check('and a heavy moored there lies level off the rig', heavies > 0 && heavyLevel === heavies, heavyLevel + ' of ' + heavies);
  /* A boat that lives at the port and has no route (railState 'port'). */
  var pose = Sim.railState ? Sim.railState({ id: 'tender-x', name: 'Test Tender', rail: { type: 'port', port: port.id } }, sys, 1000) : null;
  if (pose) {
    var lu = V.norm(V.sub(Sim.bodyState(port, sys, 1000).pos, Sim.bodyState(port.parentBody, sys, 1000).pos));
    check('nor does a boat that lives at the rig with no route', Math.abs(V.dot(pose.fwd, lu)) < 0.2);
  }
})();

/* ---- HER FEET, HER DOME AND YOURS (2026-12-23, Astra's playtest) ----------
 * Astra, in the Sump at Farside Basin: riding her lift down, the deck was a
 * long way under the platform, and the covered tube had the rig's own floor
 * showing through its. A sea pad had kept the flat half metre over the
 * fleet's one standoff when every other port went to each hull's own gear
 * (Sim.standLiftKm, 2026-11-03: "nobody has measured her feet against its
 * deck"). Measured: every hull but the smallest stood IN the deck, the Sump
 * by 4.4 m, the Capital by 30. These measure it, and what follows from
 * standing up: which hulls the domes shut over, and where you step out. */
console.log('--- each hull on the deck, under her dome ---');
(function () {
  /* crew.js too: her rooms are planned round her bunks, and without it a
   * hull's ramp is somewhere else. */
  var C = require('../src/combat.js');
  require('../src/crew.js');
  require('../src/hulls.js');
  require('../src/shipdeck.js');
  var Walk = global.Walk, H = C.HULLS, ids = Object.keys(H), L = Gen.seaLayout();
  var P = sampleSys.port, S = sampleSys.sys, t = 5000;
  var byCls = {};
  ids.forEach(function (id) { if (!byCls[H[id].mesh]) byCls[H[id].mesh] = id; });

  /* FEET ON THE DECK. In the world, docked, against the deck the rig is
   * drawn with - not against the number the lift is computed from. */
  var bad = [], n = 0;
  ids.forEach(function (id) {
    var f = Rn.hullFit(id);
    if (!f || !(f.ground < 0)) { bad.push(id + ' has no fit'); return; }
    [0, 1, 7].forEach(function (k) {
      n++;
      var s = Sim.makeShip(V.zero(), V.zero());
      s.hullId = id; s.dryMass = H[id].dryMass;
      Sim.dockShip(s, P, S, t);
      s.dockOffset.berth = k;
      Sim.updateDockedShip(s, S, t);
      var gb = Sim.groundBasis(P, S, t);
      var z = V.dot(V.sub(s.pos, gb.entrance.pos), gb.up) - L.deck;
      if (Math.abs(z * 1000 + f.ground) > 0.01) bad.push(id + ' on pad ' + (k + 1) + ' ' + (z * 1000 + f.ground).toFixed(2) + ' m');
    });
  });
  check('every hull\'s feet are on the deck of a sea pad', bad.length === 0, n + ' cases; ' + bad.slice(0, 5).join('; '));

  /* THE TUBE'S CUT HAS NO FLOOR OF THE RIG'S LEFT IN IT. The shader takes
   * the rig out of the box main.js seaWalkTubeCut gives it, so you see the
   * walking deck's own floor. Now that the plan's floor IS the rig's deck,
   * a box that began under the deck cut the pad's deck away too, and a face
   * lying in the box's bottom plane is cut or not by rounding: a floor that
   * flickers. So the box starts over the deck, and no level face of the rig
   * is within a hair of where it starts, on any of the eight pads. */
  var src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'main.js'), 'utf8');
  var mz = /aMin: L\.hub - ([\d.]+), aMax: sp\.ring - sp\.dome \* ([\d.]+) \+ ([\d.]+),\s*bHalf: ([\d.]+), zMin: L\.deck ([+-]) ([\d.]+)/.exec(src);
  check('the tube\'s cut box can be read off main.js', !!mz);
  if (mz) {
    var zMin = (mz[5] === '-' ? -1 : 1) * +mz[6], rig = Rn.seaPlatformMesh(), lie = [], proud = 0;
    check('it starts over the deck, not under it', zMin > 0 && zMin <= 0.0002, (zMin * 1000).toFixed(2) + ' m');
    L.pads.forEach(function (p) {
      var c = Math.cos(p.a), s = Math.sin(p.a), a0 = L.hub - mz[1], a1 = p.ring - p.dome * mz[2] + +mz[3], bh = +mz[4];
      rig.f.forEach(function (f, ri) {              // its lamps aside: they stand on the deck
        var lo = Infinity, hi = -Infinity, al = Infinity, ah = -Infinity, bl = Infinity, bhi = -Infinity;
        f.forEach(function (i) {
          var v = rig.v[i], a = v[0] * c + v[1] * s, b = -v[0] * s + v[1] * c;
          lo = Math.min(lo, v[2]); hi = Math.max(hi, v[2]);
          al = Math.min(al, a); ah = Math.max(ah, a); bl = Math.min(bl, b); bhi = Math.max(bhi, b);
        });
        if (/^!/.test(rig.c[ri]) || hi - lo > 1e-7 || ah < a0 || al > a1 || bhi < -bh || bl > bh) return;
        var dz = lo - L.deck;
        if (Math.abs(dz - zMin) < 0.00005) lie.push('pad ' + (p.k + 1) + ' at ' + (dz * 1000).toFixed(2) + ' m');
        /* The girder the tube rides on, hub wall to drum (over half the tube
         * long, and nothing else in the span is): under the walker's floor
         * by enough for the depth buffer, and not proud of it, where the
         * cut would open it into a trough. */
        if (al > L.hub - 0.001 && ah < p.ring - p.dome * 0.95 && ah - al > L.tube / 2 && dz > -0.0005 && dz < 0.002) proud++;
      });
    });
    check('no level face of the rig lies in the plane it starts at', lie.length === 0, lie.slice(0, 4).join('; '));
    check('and the tube\'s own girder deck is under the walking floor, not in it', proud === 0, proud + ' faces');
  }
  /* The landing cross is paint: on the deck, not a slab you wade in. */
  var thick = 0, sunk = 0, seen = 0;
  L.pads.forEach(function (p) {
    Rn.seaPlatformMesh().v.forEach(function (v) {
      if (Math.hypot(v[0] - p.x, v[1] - p.y) > p.dome * 0.45 || v[2] < L.deck - 0.0002) return;
      seen++;
      var dz = v[2] - L.deck;
      if (dz > 0.0001) thick++;
      if (Math.abs(dz) < 0.000005) { var fl = Math.hypot(v[0] - p.x, v[1] - p.y); if (fl < p.dome * 0.45) sunk++; }
    });
  });
  check('the painted cross is no more than a few centimetres of paint, and none of it lies in the deck\'s plane',
        seen > 0 && thick === 0 && sunk === 0, thick + ' over 10 cm, ' + sunk + ' in the plane, of ' + seen);

  /* THE HULL AGAINST THE DOME: the drawn hull, standing on the deck,
   * against the drawn petals, shut - every corner of her against every
   * facet of the inside skin, not against the rule the game uses. The rule
   * must shut the dome over nothing that would come through it, and hold it
   * open over nothing that fits with a metre to spare. */
  function skinOf(p) {
    var mesh = Rn.seaPetalMesh(p.dome, p.rise), R1 = [], N = Rn.SEA_PETALS;
    /* The dome's clear radius at each height, by azimuth: the least over
     * a facet is on its edges' chords, so the faces are sampled. */
    mesh.f.forEach(function (f) {
      var A = mesh.v[f[0]], B = mesh.v[f[1]], D = mesh.v[f[2]];
      for (var i = 0; i <= 6; i++) for (var j = 0; i + j <= 6; j++) {
        var u = i / 6, w = j / 6, q = 1 - u - w;
        var y = A[1] * q + B[1] * u + D[1] * w + p.dome, x = A[0] * q + B[0] * u + D[0] * w, z = A[2] * q + B[2] * u + D[2] * w;
        R1.push([Math.hypot(x, y), z + Rn.SEA_DRUM_KM]);
      }
    });
    return R1;
  }
  /* A hull as [radius, height over the deck] corners; the ones nothing else
   * of hers is both wider and higher than. */
  function profile(id, lenKm) {
    var x = lenKm ? { hullId: id, lengthKm: lenKm } : { hullId: id }, f = Rn.hullFit(x), m = Rn.hullPreviewMesh(id, null);
    var Lk = Rn.hullLength(x), pts = m.v.map(function (v) { return [Math.hypot(v[0], v[2]) * Lk, v[1] * Lk - f.ground / 1000]; });
    pts.sort(function (a, b) { return b[0] - a[0]; });
    var out = [], top = -Infinity;
    pts.forEach(function (q) { if (q[1] > top) { out.push(q); top = q[1]; } });
    return out;
  }
  /* Least room, km: for each skin point, how far outside her it is, taken
   * as "is any corner of hers both wider and higher than this point". */
  function through(prof, skin) {
    return skin.some(function (s) { return prof.some(function (q) { return q[0] >= s[0] && q[1] >= s[1]; }); });
  }
  var skins = { 0: skinOf(L.pads[0]), 1: skinOf(L.pads[1]) };
  var wrongShut = [], wrongOpen = [], opens = [], none = [];
  check('the rule is there to ask', typeof Sim.seaDomeFits === 'function');
  if (typeof Sim.seaDomeFits !== 'function') return;
  ids.forEach(function (id) {
    var s = Sim.makeShip(V.zero(), V.zero());
    s.hullId = id; s.dryMass = H[id].dryMass;
    var b = Sim.assignBerth(s, P);
    if (!(b >= 0 && b < Gen.SEA_PADS)) none.push(id);
    var prof = profile(id), sk = skins[L.pads[b].large ? 0 : 1], thr = through(prof, sk);
    var fits = Sim.seaDomeFits(s, b);
    if (fits && thr) wrongShut.push(id);
    if (!fits && !through(prof.map(function (q) { return [q[0] + 0.001, q[1] + 0.001]; }), sk)) wrongOpen.push(id);
    if (!fits) opens.push(id);
    Sim.dockShip(s, P, S, t);
    s.dockOffset.berth = b;
    var tg = Sim.seaDomeTargets(P, S, t, s, {})[b];
    if (!fits && !(tg.open === 1 && /too (big|tall|long)/.test(tg.why))) wrongShut.push(id + ' berthed: ' + tg.why);
    if (fits && tg.open === 1 && /^you/.test(tg.why)) wrongOpen.push(id + ' berthed: ' + tg.why);
    /* Down the rail and to rest on it, and off again: her dome never
     * starts across her. */
    s.docked = null; s.arrival = { port: P.id, berth: b, at: t, dur: Sim.arrivalTotal(P, b) };
    for (var el = 0; el <= s.arrival.dur; el += 0.5) {
      var tr = Sim.seaDomeTargets(P, S, t + el, s, {})[b];
      if (!fits && !(tr.rail === 1 && tr.open === 1)) { wrongShut.push(id + ' on the rail at ' + el + ' s'); break; }
    }
    s.arrival.reverse = true;
    if (!fits && Sim.seaDomeTargets(P, S, t, s, {})[b].rail !== 1) wrongShut.push(id + ' leaving');
  });
  console.log('     the dome stays open over: ' + opens.join(', '));
  check('no hull is refused a berth she had', none.length === 0, none.join(', '));
  check('no dome is shut through a hull', wrongShut.length === 0, wrongShut.slice(0, 5).join('; '));
  check('and none is held open over a hull it would cover', wrongOpen.length === 0 && opens.length < ids.length, wrongOpen.slice(0, 5).join('; '));
  check('the small hulls and the Leviathan keep their dome; the Capital, the Crawler and the Carrier stand under an open one',
        opens.slice().sort().join(',') === 'capital,carrier,crawler', opens.join(','));

  /* THE TRAFFIC, by the same two rules: at its own length, feet on the
   * deck and legs out, and no dome shut through it. */
  var feet = [], gear = [], domes = [], moored = 0, held = 0, step = [];
  platforms.slice(0, 40).forEach(function (x) {
    (x.sys.traffic || []).forEach(function (rt) {
      if ((rt.from !== x.p.id && rt.to !== x.p.id) || rt.outboard) return;
      var stay = Sim.seaStay(rt, x.p, 90000, x.sys);
      if (!stay || !isFinite(stay.d) || !isFinite(stay.a)) return;
      var tm = (stay.a + stay.d) / 2, st = Sim.trafficState(rt, x.sys, tm), pad = Sim.seaTrafficPad(x.p, x.sys, tm, rt);
      if (!st || !st.landed || pad === null || pad === Sim.SEA_OFF) return;
      var hid = byCls[rt.cls];
      if (!hid) return;
      moored++;
      var f = Rn.hullFit({ hullId: hid, lengthKm: rt.size }), gb = Sim.groundBasis(x.p, x.sys, tm);
      var z = (V.dot(V.sub(st.pos, gb.entrance.pos), gb.up) - L.deck) * 1000 + f.ground;
      if (Math.abs(z) > 0.01) feet.push(rt.name + ' ' + rt.cls + ' ' + z.toFixed(2) + ' m');
      if (!st.gear) gear.push(rt.name);
      if (tm < stay.a + Sim.SEA_SETTLE_S + 1 || tm > stay.d - Sim.SEA_DEPART_LEAD_S - 1) return;
      var tgx = Sim.seaDomeTargets(x.p, x.sys, tm, null, {})[pad];
      if (Sim.seaDomeFits(Sim.trafficHull(rt), pad) && tgx.open && tgx.why.indexOf(rt.name || rt.id) >= 0) domes.push(rt.name + ' fits and it is open');
      if (through(profile(hid, rt.size), skins[L.pads[pad].large ? 0 : 1])) {
        held++;
        if (!tgx.open) domes.push(rt.name + ' ' + rt.cls + ' ' + (rt.size * 1000).toFixed(0) + ' m on pad ' + (pad + 1));
      }
      /* She does not jump at either end of her stay. */
      [stay.a, stay.d].forEach(function (te) {
        var p0 = Sim.trafficState(rt, x.sys, te - 0.05), p1 = Sim.trafficState(rt, x.sys, te + 0.05);
        if (!p0 || !p1) return;
        /* A broken-down ship is towed in between two instants (upkeep.js),
         * as she always was: not a landing. */
        if (p0.phase === 'adrift') return;
        var b0 = Sim.groundBasis(x.p, x.sys, te - 0.05), b1 = Sim.groundBasis(x.p, x.sys, te + 0.05);
        var j = Math.abs(V.dot(V.sub(p1.pos, b1.entrance.pos), b1.up) - V.dot(V.sub(p0.pos, b0.entrance.pos), b0.up)) * 1000;
        if (j > 1) step.push(rt.name + ' ' + j.toFixed(1) + ' m');
      });
    });
  });
  check('ships in the traffic stand on the deck too, whatever their length', moored > 20 && feet.length === 0,
        moored + ' berthed; ' + feet.length + ' off it: ' + feet.slice(0, 4).join('; '));
  check('on their gear, not on their bellies over it', gear.length === 0, gear.length + ' with it up');
  check('and no dome is shut through one', domes.length === 0, held + ' too big for theirs; shut on ' + domes.length + ': ' + domes.slice(0, 3).join('; '));
  check('none jumps as she lands or lifts', step.length === 0, step.slice(0, 4).join('; '));

  /* WHERE YOU STEP OUT. seaLayout put you 1.6 m to the hub side of her
   * ramp's foot, and on a pad she stands nose to the hub: that is under
   * her, inside the solid hull armHangar gives her. For all 23 hulls you
   * began in a spot you could not stand on and could not walk off. Every
   * hull, on the pad she is given, armed as the game arms it: you can
   * stand there, head up, you are beside her and out of her, you can walk
   * off in some direction, and there is a way from there to the tube and
   * to her ramp. */
  var stuck = [], under = [], lost = [], far = [], did = 0, walkSmall = [], walkLarge = [], shuttle = [], shuttleN = 0, shuttleLarge = 0;
  ids.forEach(function (id) {
    var s = Sim.makeShip(V.zero(), V.zero());
    s.hullId = id; s.dryMass = H[id].dryMass; s.bornId = id + '-1'; s.crew = []; s.cargo = {};
    s.airlock = { side: 'out', ramp: 1, want: 1, hatch: 1 };
    var hs = Rn.hangarSpec(s), op = Rn.outsidePlan(s);
    if (!hs || !op) return;
    did++;
    var b = Sim.assignBerth(s, P);
    var plan = Walk.layout('sea-spawn', { seed: 'kawartha', livery: 'civ',
      sea: { tube: L.pads[b].tube * 1000, dome: L.pads[b].dome * 1000, mine: b, pads: L.pads.map(function (p) { return { k: p.k, large: p.large, mine: p.k === b }; }) },
      ships: [{ id: 'me', size: H[id].size, name: id, current: true, hangar: hs }], others: [] });
    Walk.armHangar(plan, function () { return op; });
    var sp = plan.spawn, q = Walk.hangarToShip(plan.hangar, sp.x, sp.z), foot = plan.hangar.foot;
    /* HOW FAR IT IS TO THE HUB from where you step out: to the dome's door
     * as the crow flies (round her hull it is a little more), then the
     * drum's passage and the tube to the concourse door. */
    var brR = plan.rooms.filter(function (r) { return r.id === 'berth0'; })[0], cR = plan.rooms.filter(function (r) { return r.id === 'concourse'; })[0];
    var walkM = Math.hypot(brR.x1 - sp.x, (brR.z0 + brR.z1) / 2 - sp.z) + (cR.x0 - brR.x1);
    (L.pads[b].large ? walkLarge : walkSmall).push([walkM, id]);
    if (!Walk.standable(plan, sp.x, sp.z)) stuck.push(id);
    /* WITH HER RAMP UP, which is when it caught you: the old place was on
     * the ramp, or the lift, and that is floor only while it is down. The
     * first draft of this asked with it down and passed on the old spawn. */
    if (op.ramp && q.x > op.ramp.x0 && q.x < op.ramp.x1 && q.z > op.footZ && q.z < op.ramp.hinge) stuck.push(id + ' on her own ' + op.ramp.mode);
    s.airlock.ramp = 0;
    var wu = Walk.start(plan), ux = wu.x, uz = wu.z;
    if (!Walk.standable(plan, ux, uz)) stuck.push(id + ' with her ramp up');
    for (var ku = 0; ku < 30; ku++) Walk.step(wu, { w: true }, 1 / 30);
    if (Math.hypot(wu.x - ux, wu.z - uz) < 1) stuck.push(id + ' cannot walk forward with her ramp up');
    s.airlock.ramp = 1;
    if (op.headroom(q.x, q.z) < op.STAND_CLEAR) under.push(id);
    if (Math.hypot(sp.x - foot.x, sp.z - foot.z) > 12) far.push(id + ' ' + Math.hypot(sp.x - foot.x, sp.z - foot.z).toFixed(1) + ' m');
    /* Forward, as you are facing: the first thing anybody presses. */
    var w = Walk.start(plan), x0 = w.x, z0 = w.z;
    for (var k = 0; k < 30; k++) Walk.step(w, { w: true }, 1 / 30);
    if (Math.hypot(w.x - x0, w.z - z0) < 1) stuck.push(id + ' cannot walk forward');
    /* Flood from there. */
    var G = 0.5, seenF = {}, qu = [[0, 0]], tubeR = plan.rooms.filter(function (r) { return r.id === 'tube'; })[0], gotTube = false, gotRamp = false;
    seenF['0,0'] = 1;
    for (var qi = 0; qi < qu.length && !(gotTube && gotRamp); qi++) {
      var X = sp.x + qu[qi][0] * G, Z = sp.z + qu[qi][1] * G;
      if (X > tubeR.x0 + 1) gotTube = true;
      if (Math.hypot(X - foot.x, Z - foot.z) < 1.5) gotRamp = true;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var i = qu[qi][0] + d[0], j = qu[qi][1] + d[1], key = i + ',' + j;
        if (seenF[key] || !Walk.standable(plan, sp.x + i * G, sp.z + j * G)) return;
        seenF[key] = 1; qu.push([i, j]);
      });
    }
    if (!gotTube || !gotRamp) lost.push(id + (gotTube ? '' : ' no way to the tube') + (gotRamp ? '' : ' no way to her ramp'));
    /* THE PAD SHUTTLE (2026-12-29, Astra: "a transit system that can drop
     * the player back off at their ship"). A stop in the hub and one in
     * her dome, for every hull on whichever pad she is given: each within
     * E's reach of somewhere you can walk to, the hub's letting you out
     * where you stepped off her, the dome's in the concourse. */
    var stops = plan.items.filter(function (it) { return it.kind === 'padshuttle'; });
    var toPad = stops.filter(function (it) { return it.lift === 'pad'; })[0], toHub = stops.filter(function (it) { return it.lift === 'hub'; })[0];
    if (stops.length !== 2 || !toPad || !toHub) { shuttle.push(id + ' has ' + stops.length + ' stops'); return; }
    shuttleN++;
    var rp = Walk.roomAt(plan, toPad.x, toPad.z), rh = Walk.roomAt(plan, toHub.x, toHub.z);
    if (!rp || rp.id !== 'concourse') shuttle.push(id + ' hub stop is in ' + (rp && rp.id));
    if (!rh || rh.id !== 'berth0') shuttle.push(id + ' dome stop is in ' + (rh && rh.id));
    if (Math.hypot(toPad.arrive.x - sp.x, toPad.arrive.z - sp.z) > 1e-9) shuttle.push(id + ' is not let out where she stepped off');
    var ra = Walk.roomAt(plan, toHub.arrive.x, toHub.arrive.z);
    if (!ra || ra.id !== 'concourse' || !Walk.standable(plan, toHub.arrive.x, toHub.arrive.z)) shuttle.push(id + ' is let out of the hub ride somewhere she cannot stand');
    if (Math.abs(toPad.run - toHub.run) > 1e-9 || Math.abs(toPad.run - (L.pads[b].tube * 1000 + L.pads[b].dome * 980)) > 1e-6) shuttle.push(id + ' rides ' + toPad.run.toFixed(0) + ' m');
    /* The dome's stop, from where the flood from her ramp got to: some
     * cell of it within reach. (The hub's is on the concourse's open
     * wall, checked the same way from where the hub ride ends.) */
    var nearDome = false, seenD = { '0,0': 1 }, qd = [[0, 0]];
    for (var di = 0; di < qd.length && di < 200000 && !nearDome; di++) {
      var DX = sp.x + qd[di][0] * G, DZ = sp.z + qd[di][1] * G;
      if (Math.hypot(DX - toHub.x, DZ - toHub.z) <= Walk.REACH) nearDome = true;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var i = qd[di][0] + d[0], j = qd[di][1] + d[1], key = i + ',' + j, nx = sp.x + i * G, nz = sp.z + j * G;
        if (seenD[key] || nx > tubeR.x0 || !Walk.standable(plan, nx, nz)) return;
        seenD[key] = 1; qd.push([i, j]);
      });
    }
    if (!nearDome) shuttle.push(id + ' cannot walk to the stop in her dome');
    var nearHub = false;
    for (var hx = -3; hx <= 3 && !nearHub; hx += 0.5) for (var hz = -3; hz <= 3; hz += 0.5) {
      if (Walk.standable(plan, toPad.x + hx, toPad.z + hz) && Math.hypot(hx, hz) <= Walk.REACH) { nearHub = true; break; }
    }
    if (!nearHub) shuttle.push(id + ' cannot reach the stop in the hub');
    if (L.pads[b].large) shuttleLarge++;
  });
  check('every hull has a pad shuttle: a stop in the hub and one in her dome', shuttleN === ids.length, shuttleN + ' of ' + ids.length);
  check('each within reach, the hub\'s setting you down by her ramp and the dome\'s in the concourse', shuttle.length === 0, shuttle.slice(0, 5).join('; '));
  check('on the far large pads as well as the close ones', shuttleLarge > 0 && shuttleLarge < shuttleN, shuttleLarge + ' on a large pad');
  check('at a sea pad you step out somewhere you can stand and walk, for every hull', did === ids.length && stuck.length === 0, did + ' hulls; ' + stuck.slice(0, 6).join('; '));
  check('with room over your head to stand up', under.length === 0, under.join(', '));
  check('by her ramp', far.length === 0, far.join(', '));
  check('and there is a way from there to the tube and back up her ramp', lost.length === 0, lost.join('; '));
  /* THE WALK TO THE HUB, hull by hull (2026-12-29). On master, with every
   * tube 120 m, this was 158 to 183 m from an ordinary pad (19 hulls) and
   * 169 to 204 m from a large one (4), measured the same way. */
  function span(list) {
    if (!list.length) return 'none';
    list.sort(function (a, b) { return a[0] - b[0]; });
    return list.length + ' hulls, ' + list[0][0].toFixed(0) + ' to ' + list[list.length - 1][0].toFixed(0) + ' m (longest: ' + list[list.length - 1][1] + ')';
  }
  console.log('     the walk to the hub: ordinary pad ' + span(walkSmall) + '; large pad ' + span(walkLarge));
  check('from an ordinary pad the hub is within 105 m of where you step out', walkSmall.length > 0 && walkSmall.every(function (w) { return w[0] <= 105; }), span(walkSmall));
  check('and from a large pad it is no further than it was', walkLarge.every(function (w) { return w[0] <= 204; }), span(walkLarge));
})();

module.exports = { platforms: platforms, sample: sampleSys };
if (require.main === module) {
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}
