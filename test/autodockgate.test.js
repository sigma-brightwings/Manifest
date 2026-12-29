/* autodockgate.test.js - the autopilot stops in front of the doors that
 * open, flown in the whole game.
 *
 *     node test/autodockgate.test.js
 *
 * Astra, 2026-12-20: "in some auto-dock configurations, the ship lines
 * itself up with one side of the station, only to then fly to the other
 * side of it and enter doors which are mirrored there. This is a bug. The
 * ship should not need to stop in front of doors that don't open."
 *
 * Reproduced at Threshold Dock (kawartha), a spine - two opposed rows of
 * doors, hers in the retrograde row - before the fix:
 *   - out of cruise she came to rest 157 degrees round the station from her
 *     hold, and the tug carried her 4.7 km round the hull through 4 corners;
 *   - from 60 km off the prograde face, 176 degrees and 5.3 km;
 *   - handed over at rest inside the envelope she was taken on the first
 *     frame, from wherever she was.
 * Nothing collided, because the tug is a rail - which is why nothing failed.
 * approachgate.test.js holds the geometry for every design; this file is
 * the one that flies it, with the real guidance law and a hull with mass.
 *
 * THE ART HAS TO BE LOADED, and before the harness: PortGeo reads a model
 * synchronously only where there is no `document`, and headless-boot stubs
 * one - which is why every other whole-game test meets its stations as the
 * unmodelled hall, one mouth on the orbit's own axis and no second row of
 * doors to be wrong about. Only the spines are loaded: that is the station
 * this is about, and all sixty-three is gigabytes.
 */
global.window = global;
require('../src/ports.js');
Object.keys(global.PortLib).forEach(function (id) {
  if (/^spine(-navy|-syn)?-[sml]$/.test(id)) global.PortGeo.load(id);
});
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, Render = global.Render, Combat = global.Combat;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function f3(v) { return '(' + v.x.toFixed(2) + ',' + v.y.toFixed(2) + ',' + v.z.toFixed(2) + ')'; }
function len3(v) { return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }
function angle(a, b) {
  var c = (a.x * b.x + a.y * b.y + a.z * b.z) / ((len3(a) * len3(b)) || 1);
  return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
}

H.start('kawartha');
G.tutorial = null;
for (var i = 0; i < 3; i++) H.frame(16);
var s = G.ship;

var port = G.sys.ports.filter(function (p) {
  var id = Render.portModelFor(p);
  return !p.surface && !p.underground && p.docking && /^spine/.test(id || '') && global.PortGeo.loaded(id);
})[0];
check('kawartha has a spine station, and its art is loaded', !!port,
      port ? port.name + ', ' + Render.portModelFor(port) + ', ' + port.radius.toFixed(2) + ' km'
           : 'none - pick another seed, or load another design above');
if (!port) { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }
var r = port.radius;

function local(p) {
  var b = Sim.portBasis(port, G.sys, G.t), d = V.sub(p, b.entrance.pos);
  return { x: V.dot(d, b.east) / r, y: V.dot(d, b.north) / r, z: V.dot(d, b.up) / r };
}

/* Out of wherever she is, placed, and the autopilot handed the station.
 * `where` is a direction in the port's frame and a distance in km; null
 * leaves her where the caller put her. */
function handOver(where, km) {
  if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
  s.docked = null; s.arrival = null; s.departed = null; s.cleared = {}; s.lentBay = null;
  G.autodock = null; G.cruise = null; G.dockTarget = null; G.aboard = null; G.walk = null;
  /* FROM OUTSIDE, and only for the clock: from the seat the harness walks
   * every triangle of the station through its canvas stub, 46 ms a frame
   * three kilometres off against 3 from the outside view (measured). What
   * is flown is the same either way. */
  G.viewMode = 'orbit'; G.warpIndex = 0; G.market = null; G.fugitive = null; G.wanted = {};
  var st = Sim.bodyState(port, G.sys, G.t);
  if (where) {
    var b = Sim.portBasis(port, G.sys, G.t);
    var dir = V.norm(V.add(V.add(V.scale(b.east, where.x), V.scale(b.north, where.y)), V.scale(b.up, where.z)));
    s.pos = V.addScaled(st.pos, dir, km);
  }
  s.vel = V.clone(st.vel);
  s.hullHp = s.hullMax || s.hullHp;
  s.lastLandingHit = null;
  G.focus = port; G.navTarget = { kind: 'body', id: port.id };
  H.frame(16);
  H.key('t'); H.key('t');
}

/* Fly until the port takes her (or the frames run out), and say what was
 * seen on the way: where she was taken, the nearest she came to the
 * station's middle under her own power, the phases, and what she hit. */
function flyIn(maxFrames) {
  var out = { frames: 0, minR: Infinity, phases: {}, took: null, firstTake: null, dropAt: null, hp0: s.hullHp };
  var wasCruise = false;
  for (; out.frames < maxFrames && !s.arrival && !s.docked && !s.crashed && G.autodock; out.frames++) {
    H.frame(16);
    if (s.arrival || s.docked) break;
    var L = local(s.pos), ph = G.autodock ? G.autodock.phase : '-';
    out.phases[ph] = (out.phases[ph] || 0) + 1;
    if (wasCruise && !G.cruise && !out.dropAt) out.dropAt = L;
    wasCruise = !!G.cruise;
    var lr = len3(L);
    if (lr < out.minR) out.minR = lr;
    out.last = L;
  }
  out.at = out.last || local(s.pos);
  out.arrival = s.arrival;
  out.hit = s.lastLandingHit && s.lastLandingHit.wall ? s.lastLandingHit : null;
  out.hpLost = out.hp0 - s.hullHp;
  return out;
}

/* What every one of the three approaches below owes. */
function owed(name, got, gate) {
  var a = got.arrival;
  check(name + ': the port takes her', !!a && !s.crashed,
        a ? 'after ' + (got.frames / 60).toFixed(0) + ' s, at ' + f3(got.at) + ' radii'
          : 'never - ' + (s.crashed ? 'crashed' : G.autodock ? 'still ' + G.autodock.phase : 'the autopilot stood down') + ' after ' + got.frames + ' frames: ' + G.message);
  if (!a) return;
  var g = Sim.approachGate(port, a.berth), hold = g.hold;
  check(name + ': to the berth her gate was for', !gate || gate.berth === a.berth, 'berth ' + a.berth + (gate ? ', gate for ' + gate.berth : ''));
  check(name + ': from in front of her own doors, on the lamp line', Sim.atGate(g, got.at),
        angle(got.at, hold).toFixed(1) + ' deg round the station from her hold ' + f3(hold));
  check(name + ': and is drawn straight in - no corners round the hull', !a.via,
        a.via ? (a.via.length - 2) + ' corners' : 'a ' + (a.from ? len3({ x: a.from.e, y: a.from.n, z: a.from.u }) : 0).toFixed(2) + ' km run, ' + a.lead.toFixed(1) + ' s');
  check(name + ': under her own power she never came inside the station\'s reach', got.minR >= g.solidR,
        'nearest ' + got.minR.toFixed(2) + ' radii; the mesh reaches ' + g.reach.toFixed(2) + ', a hull\'s room beyond that is ' + g.solidR.toFixed(2));
  check(name + ': and touched nothing', !got.hit && got.hpLost === 0,
        got.hit ? 'a wall at ' + (got.hit.speed * 1000).toFixed(0) + ' m/s' : 'hull ' + s.hullHp);
}

/* ---- 1. handed over at rest, inside the envelope, on the wrong side ------ */
console.log('--- handed over at rest inside the envelope, behind the station from her doors ---');
(function () {
  /* Which side is "wrong" is whatever is opposite the berth she will be
   * given, so ask - the way the autopilot does - rather than write down a
   * face that the timetable can move. */
  handOver({ x: 1, y: 0, z: 0 }, 60);
  G.autodock = null;
  var berth = Sim.berthOnOffer(s, port, G.sys, G.t), g = Sim.approachGate(port, berth);
  check('the port has a gate for the berth on offer', !!g, g ? 'berth ' + berth + ', gate ' + f3(g.gate) + ', hold ' + f3(g.hold) : '');
  if (!g) return;
  var inside = port.dockCaptureRadius * 0.6;
  check('the start is inside the docking envelope and outside the station', inside > g.roundR * r && inside < port.dockCaptureRadius,
        inside.toFixed(1) + ' km of ' + port.dockCaptureRadius.toFixed(1));
  handOver({ x: -g.gate.x, y: -g.gate.y, z: -g.gate.z }, inside);
  check('auto-dock engages', !!G.autodock && G.autodock.mode === 'dock', G.message);
  var start = local(s.pos);
  for (var k = 0; k < 30 && !s.arrival; k++) H.frame(16);
  check('she is not taken where she sits, ' + angle(start, g.hold).toFixed(0) + ' deg round from her doors', !s.arrival,
        s.arrival ? 'taken at once, ' + (s.arrival.via ? s.arrival.via.length - 2 : 0) + ' corners to go round' : 'still flying: ' + (G.autodock && G.autodock.phase));
  var got = flyIn(60 * 240);
  check('she goes round the station herself', (got.phases.around || 0) > 0 || !!s.arrival && !got.arrival.via,
        (got.phases.around || 0) + ' frames going round');
  owed('from behind the station', got, g);
})();

/* ---- 2. from off the face she used to arrive on ------------------------- */
console.log('--- from 60 km off the far face ---');
(function () {
  handOver({ x: 1, y: 0, z: 0 }, 60);
  G.autodock = null;
  var g = Sim.approachGate(port, Sim.berthOnOffer(s, port, G.sys, G.t));
  if (!g) { check('the port has a gate', false); return; }
  handOver({ x: -g.gate.x, y: -g.gate.y, z: -g.gate.z }, 60);
  check('auto-dock engages', !!G.autodock && G.autodock.mode === 'dock', G.message);
  owed('from the far face', flyIn(60 * 240), g);
})();

/* ---- 3. out of cruise ---------------------------------------------------- */
console.log('--- out of cruise, from 30,000 km ---');
(function () {
  var st = Sim.bodyState(port, G.sys, G.t), host = port.parentBody;
  handOver(null, 0);
  G.autodock = null;
  var out = host ? V.norm(V.sub(st.pos, Sim.bodyState(host, G.sys, G.t).pos)) : { x: 1, y: 0, z: 0 };
  s.pos = V.addScaled(st.pos, out, 30000); s.vel = V.clone(st.vel);
  H.frame(16);
  H.key('t');
  check('auto-dock engages, and cruises the long leg', !!G.autodock && /cruising in first/.test(G.message || ''), G.message);
  var got = flyIn(60 * 300);
  var a = got.arrival, g = a ? Sim.approachGate(port, a.berth) : null;
  check('she cruised in', (got.phases.cruise || 0) > 0 && !!got.dropAt, got.dropAt ? 'dropped out at ' + f3(got.dropAt) + ' radii' : 'no drop-out seen');
  if (g && got.dropAt) {
    /* THE PARK POINT IS ON HER GATE'S END OF THE TRACK. It was always the
     * prograde end; her doors here are in the retrograde row. */
    var along = (got.dropAt.x * g.gate.x + got.dropAt.y * g.gate.y + got.dropAt.z * g.gate.z);
    check('she comes out of cruise on her gate\'s side of the station', along > 0,
          angle(got.dropAt, g.gate).toFixed(0) + ' deg from her gate\'s direction');
    check('so the last stretch is a straight line: nothing to go round', !(got.phases.around > 0),
          (got.phases.around || 0) + ' frames going round');
  }
  owed('out of cruise', got, null);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
