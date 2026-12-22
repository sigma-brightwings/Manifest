/* approachgate.test.js - where an autopilot stops for the port, at every
 * station design there is.
 *
 *     node test/approachgate.test.js
 *
 * Astra, 2026-12-20: "in some auto-dock configurations, the ship lines
 * itself up with one side of the station, only to then fly to the other
 * side of it and enter doors which are mirrored there. This is a bug. The
 * ship should not need to stop in front of doors that don't open."
 *
 * The autopilot aimed at the station's middle and stopped wherever that put
 * it; the tug then carried the hull round to the berth it had really been
 * given. Sim.approachGate is the stop that belongs to the berth - a point
 * on its own door's lamp line - and Sim.approachAim is the way to it from
 * anywhere, round the hull rather than through it.
 *
 * This file is the geometry, for every design, size and berth: the gate is
 * on the line, outside the metal, where the port can catch her, and the
 * pull-in from it is one straight run; and from every side of every
 * station, following approachAim arrives there without ever coming inside
 * the sphere the gate keeps clear. test/autodockgate.test.js is the same
 * thing flown, in the whole game, by the autopilot itself.
 *
 * WHAT IT DOES NOT CLAIM. The walk below is a point moved straight at the
 * aim, a step at a time - the path the guidance is ASKED to fly, not the
 * one a hull with mass flies. How wide she swings is the other file's.
 */
global.window = global.window || global;
var V = require('../src/vec3.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Sim = require('../src/sim.js');
require('../src/hulls.js');
require('../src/ports.js');
var Render = require('../src/render.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function len3(v) { return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }
function f3(v) { return '(' + v.x.toFixed(2) + ',' + v.y.toFixed(2) + ',' + v.z.toFixed(2) + ')'; }

/* Every orbital design a port can be given - berths.test.js's list. */
var HELD = Render.PORT_HELD_BACK || {};
var MODELS = Object.keys(global.PortLib || {}).filter(function (id) {
  var e = global.PortLib[id];
  return e && e.kind === 'orbital' && e.anchors && e.anchors.berths &&
         e.anchors.berths.length && !HELD[id] && !e.entrances && !/-site-[sml]$/.test(id);
});

/* The radii the generator actually produces, asked rather than written
 * down (berths.test.js, and for its reason: the hold is capped in
 * kilometres, so the same design has a different gate at every size). */
var RADII = (function () {
  var seen = [];
  for (var i = 0; i < 40; i++) {
    Gen.generateSystem('berth-sweep-' + i).ports.forEach(function (p) { if (!p.surface) seen.push(p.radius); });
  }
  seen.sort(function (a, b) { return a - b; });
  return [seen[0], seen[Math.floor(seen.length / 2)], seen[seen.length - 1]];
})();
var CAPTURE_MIN = 1.2;      // km: Gen's DOCK_CAPTURE_MIN, which it does not export
function fakePort(id, radius) {
  return { id: id, kind: 'station', type: 'station', surface: false, radius: radius, docking: true,
           dockCaptureRadius: Math.max(CAPTURE_MIN, radius * 4), dockMaxSpeed: 0.006 };
}
/* The mesh's reach, measured here and not taken from the gate's own word. */
function reachOf(id) {
  var ix = Render.portTriangles(id), far = 0;
  for (var k = 0; ix && k < ix.tri.length; k++) {
    var p = ix.tri[k], d2 = p[0] * p[0] + p[1] * p[1] + p[2] * p[2];
    if (d2 > far) far = d2;
  }
  return Math.sqrt(far);
}

console.log('--- the gate: on her own door\'s line, outside the metal, where the port can catch her ---');
console.log('  ' + MODELS.length + ' designs at ' + RADII.map(function (r) { return r.toFixed(2) + ' km'; }).join(', '));
var GATES = [];            // { id, radius, port, g } - one per distinct gate, for the walk below
(function () {
  var rows = 0, none = [], offLine = [], inMetal = [], nearer = [], uncatchable = [], blocked = [], inward = [];
  var reachLo = Infinity, reachHi = 0, pushed = 0, runMax = 0;
  MODELS.forEach(function (id) {
    Render.assignPort('orbital', id);
    var reach = reachOf(id);
    if (reach < reachLo) reachLo = reach;
    if (reach > reachHi) reachHi = reach;
    RADII.forEach(function (radius) {
      var port = fakePort('gate-' + id + '-' + radius, radius);
      if (Render.portModelFor(port) !== id) { none.push(id + ' was not the design assigned'); return; }
      var n = Gen.modelledBerths(port).length, seen = {};
      for (var i = 0; i < n; i++) {
        var path = Sim.arrivalPath(port, i);
        if (!path) continue;                       // no rail to this berth: nothing to line up on
        var g = Sim.approachGate(port, i), tag = id + '@' + radius.toFixed(2) + ' berth ' + i;
        rows++;
        if (!g) { none.push(tag); continue; }
        var H = path[0], T = path[1];
        var o = { x: H.x - T.x, y: H.y - T.y, z: H.z - T.z }, ol = len3(o);
        o = { x: o.x / ol, y: o.y / ol, z: o.z / ol };
        var d = { x: g.gate.x - H.x, y: g.gate.y - H.y, z: g.gate.z - H.z };
        var along = d.x * o.x + d.y * o.y + d.z * o.z;
        var off = len3({ x: d.x - o.x * along, y: d.y - o.y * along, z: d.z - o.z * along });
        if (off > 1e-6 || along < -1e-9) offLine.push(tag + ' ' + off.toExponential(1) + ' off, ' + along.toFixed(3) + ' along');
        var gr = len3(g.gate), hr = len3(H);
        if ((H.x * o.x + H.y * o.y + H.z * o.z) / (hr || 1) <= 0) inward.push(tag);
        /* A hull's length and then some, in radii, beyond the furthest
         * vertex there is: nothing solid is out here to be flown into. */
        if (gr < reach + 0.05 / radius) inMetal.push(tag + ' gate at ' + gr.toFixed(3) + ', mesh to ' + reach.toFixed(3));
        var stopR = port.dockCaptureRadius * Sim.APPROACH_STOP / radius;
        if (gr < stopR - 1e-9) nearer.push(tag + ' ' + gr.toFixed(3) + ' < ' + stopR.toFixed(3));
        if (gr > stopR + 1e-9) pushed++;
        if (gr * radius >= port.dockCaptureRadius) uncatchable.push(tag);
        if (along > 1e-9 && Render.portSegmentHit(id, [g.gate.x, g.gate.y, g.gate.z], [H.x, H.y, H.z])) blocked.push(tag);
        if (along * radius > runMax) runMax = along * radius;
        var key = f3(g.gate);
        if (!seen[key]) { seen[key] = true; GATES.push({ id: id, radius: radius, port: port, g: g, tag: tag }); }
      }
    });
  });
  Render.assignPort('orbital', null);
  check('every berth with a rail has a gate', rows > 0 && none.length === 0,
        rows + ' berths' + (none.length ? ', none at ' + none.slice(0, 4).join('; ') : ''));
  check('the gate is on the berth\'s own lamp line, out from the hold', offLine.length === 0,
        offLine.length + ' off it' + (offLine.length ? ': ' + offLine.slice(0, 3).join('; ') : ''));
  check('every lamp line leads outward, so the run down it only ever closes on the station', inward.length === 0,
        inward.length + ' lead in' + (inward.length ? ': ' + inward.slice(0, 3).join('; ') : ''));
  /* The reach the gate went by is the one measured here: Render.portReach
   * is the triangle index's own figure, taken as it was built. */
  var misread = MODELS.filter(function (id) { return Math.abs(Render.portReach(id) - reachOf(id)) > 1e-9; });
  check('the gate reads the mesh\'s reach off the triangle index, and reads it right', misread.length === 0,
        misread.length + ' differ' + (misread.length ? ': ' + misread.slice(0, 4).join(', ') : ''));
  /* A LOADED MESH NOBODY HAS MEASURED YET is assumed to reach further than
   * any design does (Sim.GATE_REACH_UNBUILT). The day a design reaches
   * past that, this is the line that says the stand-in is too small. */
  check('no design reaches further than an unmeasured mesh is assumed to', reachHi < Sim.GATE_REACH_UNBUILT,
        reachHi.toFixed(3) + ' against ' + Sim.GATE_REACH_UNBUILT);
  check('the gate is clear of the station\'s own metal', inMetal.length === 0,
        'meshes reach ' + reachLo.toFixed(2) + ' to ' + reachHi.toFixed(2) + ' radii; ' + inMetal.length + ' gates inside that' +
        (inMetal.length ? ': ' + inMetal.slice(0, 3).join('; ') : ''));
  check('and no nearer than the autopilot used to stop', nearer.length === 0,
        pushed + ' of ' + rows + ' are further out, for the mesh or for a hold already out there' +
        (nearer.length ? '; nearer: ' + nearer.slice(0, 3).join('; ') : ''));
  check('the port can catch her there: the gate is inside the docking envelope', uncatchable.length === 0,
        uncatchable.length + ' outside it' + (uncatchable.length ? ': ' + uncatchable.slice(0, 3).join('; ') : ''));
  check('the run from the gate down to the hold touches nothing', blocked.length === 0,
        'longest ' + runMax.toFixed(2) + ' km; ' + blocked.length + ' cross the mesh' +
        (blocked.length ? ': ' + blocked.slice(0, 3).join('; ') : ''));
})();

console.log('--- the way there: from every side, round the station and never through it ---');
(function () {
  /* Fourteen directions - the six faces and the eight corners - and the
   * point dead opposite each gate, where "which way round" has no answer
   * and still has to be given one. */
  var DIRS = [];
  [-1, 0, 1].forEach(function (x) { [-1, 0, 1].forEach(function (y) { [-1, 0, 1].forEach(function (z) {
    var n = Math.abs(x) + Math.abs(y) + Math.abs(z);
    if (n === 1 || n === 3) { var l = Math.sqrt(n); DIRS.push({ x: x / l, y: y / l, z: z / l }); }
  }); }); });
  var walks = 0, lost = [], inside = [], flapped = [], far = [], notAt = [];
  var worstIn = Infinity, longest = 0, mostSteps = 0;
  GATES.forEach(function (G) {
    var g = G.g, gdir = { x: g.gate.x / len3(g.gate), y: g.gate.y / len3(g.gate), z: g.gate.z / len3(g.gate) };
    var dirs = DIRS.concat([{ x: -gdir.x, y: -gdir.y, z: -gdir.z }]);
    /* From hard against the keep sphere, from the arc she goes round on,
     * from inside the envelope and from where the last stretch begins. */
    [g.keepR * 1.001, g.roundR, 4, 16].forEach(function (dist) {
      dirs.forEach(function (dir) {
        var p = { x: dir.x * dist, y: dir.y * dist, z: dir.z * dist };
        var straight = len3({ x: g.gate.x - p.x, y: g.gate.y - p.y, z: g.gate.z - p.z });
        var gone = 0, minR = len3(p), wasDirect = false, flaps = 0, steps = 0, arrived = false;
        var STEP = 0.02;
        for (; steps < 6000; steps++) {
          var a = Sim.approachAim(g, p);
          if (wasDirect && !a.direct) flaps++;
          wasDirect = a.direct;
          var dx = a.aim.x - p.x, dy = a.aim.y - p.y, dz = a.aim.z - p.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (a.direct && dl < 1e-6) { arrived = true; break; }
          var k = Math.min(1, STEP / dl);
          p = { x: p.x + dx * k, y: p.y + dy * k, z: p.z + dz * k };
          gone += dl * k;
          var pr = len3(p);
          if (pr < minR) minR = pr;
        }
        walks++;
        var tag = G.tag + ' from ' + f3({ x: dir.x * dist, y: dir.y * dist, z: dir.z * dist });
        if (!arrived) lost.push(tag);
        else if (!Sim.atGate(g, p)) notAt.push(tag);
        if (minR < g.keepR * 0.999) inside.push(tag + ' to ' + minR.toFixed(3) + ' of ' + g.keepR.toFixed(3));
        if (minR / g.keepR < worstIn) worstIn = minR / g.keepR;
        if (flaps) flapped.push(tag + ' x' + flaps);
        /* No further than the straight line plus once round the arc. */
        if (gone > straight + 2 * Math.PI * g.shellR) far.push(tag + ' ' + gone.toFixed(1) + ' for ' + straight.toFixed(1));
        if (gone - straight > longest) longest = gone - straight;
        if (steps > mostSteps) mostSteps = steps;
      });
    });
  });
  check('there are gates to walk to', GATES.length > 0, GATES.length + ' distinct gates, ' + walks + ' walks');
  check('every walk arrives', lost.length === 0, lost.length + ' never did' + (lost.length ? ': ' + lost.slice(0, 3).join('; ') : ''));
  check('and arrives where the port will take her', notAt.length === 0,
        notAt.length + ' stopped off the line' + (notAt.length ? ': ' + notAt.slice(0, 3).join('; ') : ''));
  check('no walk comes inside the sphere the gate keeps clear - which is outside all the metal', inside.length === 0,
        'closest ' + worstIn.toFixed(3) + ' of it; ' + inside.length + ' inside' + (inside.length ? ': ' + inside.slice(0, 3).join('; ') : ''));
  check('once the straight line is clear it stays clear: she does not turn back to go round again', flapped.length === 0,
        flapped.length + ' did' + (flapped.length ? ': ' + flapped.slice(0, 3).join('; ') : ''));
  check('going round costs no more than once round the arc', far.length === 0,
        'longest detour ' + longest.toFixed(2) + ' radii' + (far.length ? '; over: ' + far.slice(0, 3).join('; ') : ''));

  /* INSIDE THE KEEP SPHERE - handed over hard against the hull - she goes
   * straight out first, which is what the old law did from everywhere, and
   * only then round. Not swept against the mesh: where "out" is clear from
   * in there is the art's business and was never promised. */
  var climbs = 0, sideways = [], stuck = [];
  GATES.forEach(function (G) {
    var g = G.g;
    DIRS.forEach(function (dir) {
      var d0 = g.keepR * 0.8, p = { x: dir.x * d0, y: dir.y * d0, z: dir.z * d0 };
      if (Sim.atGate(g, p)) return;
      var a = Sim.approachAim(g, p);
      if (a.direct) return;                        // all but on the gate already
      climbs++;
      var al = len3(a.aim), cosOut = (a.aim.x * dir.x + a.aim.y * dir.y + a.aim.z * dir.z) / al;
      if (!a.climb || cosOut < 0.9999 || al < g.keepR) sideways.push(G.tag + ' from ' + f3(p));
      var arrived = false;
      for (var s = 0; s < 6000 && !arrived; s++) {
        a = Sim.approachAim(g, p);
        var dx = a.aim.x - p.x, dy = a.aim.y - p.y, dz = a.aim.z - p.z, dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (a.direct && dl < 1e-6) { arrived = true; break; }
        var k = Math.min(1, 0.02 / dl);
        p = { x: p.x + dx * k, y: p.y + dy * k, z: p.z + dz * k };
      }
      if (!arrived) stuck.push(G.tag + ' from ' + f3({ x: dir.x * d0, y: dir.y * d0, z: dir.z * d0 }));
    });
  });
  check('from inside the keep sphere the first move is straight out', climbs > 0 && sideways.length === 0,
        climbs + ' starts, ' + sideways.length + ' not' + (sideways.length ? ': ' + sideways.slice(0, 3).join('; ') : ''));
  check('and she still gets to her gate from there', stuck.length === 0,
        stuck.length + ' stuck' + (stuck.length ? ': ' + stuck.slice(0, 3).join('; ') : ''));
})();

console.log('--- taken from the gate, the pull-in is one straight run down the lamps ---');
(function () {
  var sys = Gen.generateSystem('doorway-sweep');
  var port = (sys.ports || []).filter(function (p) { return !p.surface && p.docking; })[0];
  var role = port && Render.portRole(port);
  var tried = 0, bent = [], long = [], wrongBerth = [], lent = 0;
  MODELS.forEach(function (id) {
    if (!port) return;
    Render.assignPort(role, id);
    var basis = Sim.portBasis(port, sys, 0);
    if (!basis) return;
    [false, true].forEach(function (lend) {
      var ship = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
                   fwd: { x: 1, y: 0, z: 0 }, cleared: {}, lentBay: lend ? port.id : null };
      ship.cleared[port.id] = true;
      var berth = Sim.berthOnOffer(ship, port, sys, 0);
      if (berth !== Sim.assignBerth(ship, port)) wrongBerth.push(id + (lend ? ' (lent)' : ''));
      var g = Sim.approachGate(port, berth);
      if (!g) return;
      var r = port.radius;
      ship.pos = V.addScaled(V.addScaled(V.addScaled(basis.entrance.pos, basis.east, g.gate.x * r),
                                         basis.north, g.gate.y * r), basis.up, g.gate.z * r);
      if (!Sim.beginArrival(ship, port, sys, 0)) return;
      tried++; if (lend) lent++;
      var run = len3({ x: g.gate.x - g.hold.x, y: g.gate.y - g.hold.y, z: g.gate.z - g.hold.z }) * r;
      if (ship.arrival.berth !== berth || ship.arrival.via) {
        bent.push(id + (lend ? ' (lent)' : '') + ' berth ' + ship.arrival.berth + '/' + berth +
                  ', ' + (ship.arrival.via ? ship.arrival.via.length - 2 : 0) + ' corners');
      }
      /* The pull is as long as the run and no longer: lead is distance over
       * the pull speed, between its floor and ceiling. */
      var from = ship.arrival.from, pulled = from ? Math.sqrt(from.e * from.e + from.n * from.n + from.u * from.u) : 0;
      if (Math.abs(pulled - run) > 0.05) long.push(id + ' pulled ' + pulled.toFixed(2) + ' km for a ' + run.toFixed(2) + ' km run');
    });
  });
  if (role) Render.assignPort(role, null);
  check('the berth on offer to a cleared ship is the berth the arrival gives her', wrongBerth.length === 0,
        wrongBerth.length + ' differ' + (wrongBerth.length ? ': ' + wrongBerth.slice(0, 3).join('; ') : ''));
  check('from her gate the port draws her straight in: no corners, at any design, to her own berth or the lent bay',
        tried > 0 && bent.length === 0,
        tried + ' arrivals (' + lent + ' to a lent bay), ' + bent.length + ' bent' + (bent.length ? ': ' + bent.slice(0, 3).join('; ') : ''));
  check('and only as far as the lamp line runs', long.length === 0,
        long.length + ' further' + (long.length ? ': ' + long.slice(0, 3).join('; ') : ''));

  /* BEFORE THE HAIL the berth on offer is the one the hail WILL give: the
   * heavy bay when the port would lend it, her own otherwise - and asking
   * does not lend it to her. */
  if (port) {
    Render.assignPort(role, MODELS[0]);
    var asker = { cls: 'courier', dryMass: 80, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 },
                  fwd: { x: 1, y: 0, z: 0 }, cleared: {}, lentBay: null };
    var bs = Sim.berthStatus(port, sys, 0, asker);
    var offered = Sim.berthOnOffer(asker, port, sys, 0);
    var would = Sim.assignBerth({ cls: 'courier', dryMass: 80, lentBay: bs.lend ? port.id : null }, port);
    check('before the hail, the berth on offer is the one the hail will give', offered === would,
          'offered ' + offered + ', the hail gives ' + would + (bs.lend ? ' (the heavy bay, lent)' : ''));
    check('and asking lends her nothing', asker.lentBay === null && !asker.cleared[port.id]);
    Render.assignPort(role, null);
  }

  /* THE ART ARRIVES LATE in a browser - fetched after the system is
   * entered - and a gate asked for before it is the unmodelled hall's.
   * gateSource is how the autopilot knows to ask again: it must read
   * differently before the mesh is measured and after, and a gate asked
   * for in between must come out as the measured one. */
  if (port && global.PortGeo && Render.portGeometryArrived) {
    var late = MODELS.filter(function (id) { return /^cylinder-s$/.test(id); })[0] || MODELS[0];
    Render.assignPort(role, late);
    var b = Sim.assignBerth({ cls: 'courier', dryMass: 80 }, port);
    var measured = Sim.approachGate(port, b), srcMeasured = Sim.gateSource(port);
    Render.portGeometryArrived(late);            // what the loader does: every cache forgets the design
    var srcEarly = Sim.gateSource(port);
    check('a design whose mesh has not been measured reads as a different source', srcEarly !== srcMeasured &&
          Render.portReach(late) === undefined, srcEarly + ' against ' + srcMeasured);
    var again = Sim.approachGate(port, b);
    check('and a gate asked for then is the measured one, and says so', !!again && !!measured &&
          Math.abs(again.gateR - measured.gateR) < 1e-9 && again.source === srcMeasured && again.reach < Sim.GATE_REACH_UNBUILT,
          again ? late + ': gate at ' + again.gateR.toFixed(3) + ', mesh to ' + again.reach.toFixed(3) + ', ' + again.source : 'no gate');
    Render.assignPort(role, null);
  }

  /* NO GATE WHERE THERE IS NO DOOR TO LINE UP ON: a port on a world is the
   * ground plan's, and the old law is still right for it. */
  var ground = (sys.ports || []).filter(function (p) { return p.surface; })[0];
  check('a port on a world has no gate', !ground || Sim.approachGate(ground, 0) === null, ground ? ground.name : 'none in this system');
  check('nor has an underground one', Sim.approachGate({ id: 'u', kind: 'station', underground: true, radius: 1 }, 0) === null);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
