/* arrivaldeck.test.js - the station's deck is there before the lock, not
 * spawned by it, flown in the whole game.
 *
 *     node test/arrivaldeck.test.js
 *
 * Astra, 2026-12-21: "interior of station spawns at the moment your ship
 * is locked on the pad", when she should be "seeing that interior on your
 * way through the station".
 *
 * Measured at Halden Dock before the fix: the whole arrival rail drew the
 * station MODEL's bay round her, and on the frame dockShip set `docked`
 * the view swapped it for the walking deck's berth - signs, stand, the
 * ships in the other bays, its people - because berthHangar(), which every
 * view asks, wanted `docked`. Now (main.js arrivalBerthShip) the deck is
 * built while the rail is still running, in the frame the rail's last pose
 * puts her in, and is the view from the moment her hull is through the
 * berth's door. Held here:
 *   1. part-way down the rail, outside her berth, the deck plan already
 *      exists and is not yet the view (the model's bay is);
 *   2. through the door, before the lock, the deck is the view;
 *   3. at the lock nothing changes: the same plan object (same cache key,
 *      not rebuilt) in the same frame, to the centimetre.
 * What is drawn is not checked (no GL under node); what decides it is.
 *
 * Only the spines' art is loaded, as autodockgate.test does: PortGeo reads
 * a model synchronously only where there is no `document`, and all
 * sixty-three designs is gigabytes.
 */
global.window = global;
require('../src/ports.js');
Object.keys(global.PortLib).forEach(function (id) {
  if (/^spine(-navy|-syn)?-[sml]$/.test(id)) global.PortGeo.load(id);
});
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Render = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function done() { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }

H.start('kawartha');
G.tutorial = null;
for (var i = 0; i < 3; i++) H.frame(16);
var s = G.ship;

var port = G.sys.ports.filter(function (p) {
  var id = Render.portModelFor(p);
  return !p.surface && !p.underground && p.docking && /^spine/.test(id || '') && global.PortGeo.loaded(id);
})[0];
check('kawartha has a spine station, and its art is loaded', !!port, port ? port.name + ', ' + Render.portModelFor(port) : 'none');
if (!port) done();

/* Out of wherever she is and onto the rail into `port`. */
if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
s.docked = null; s.arrival = null; s.departed = null; s.cleared = {}; s.lentBay = null;
G.autodock = null; G.cruise = null; G.dockTarget = null; G.aboard = null; G.walk = null;
G.viewMode = 'orbit'; G.warpIndex = 0; G.paused = false;
var b0 = Sim.portBasis(port, G.sys, G.t);
s.pos = V.add(b0.entrance.pos, V.scale(b0.up, port.radius * 3));
s.vel = Sim.bodyVelocity ? Sim.bodyVelocity(port, G.sys, G.t) : s.vel;
var began = Sim.beginArrival(s, port, G.sys, G.t);
check('she is on the rail into it', !!(began && s.arrival), s.arrival ? 'berth ' + s.arrival.berth + ', ' + s.arrival.dur.toFixed(0) + ' s' : '');
if (!s.arrival) done();
var A = s.arrival;

/* ---- 1. PART-WAY IN, OUTSIDE HER BERTH ------------------------------------ */
A.at = G.t - (A.lead || 0) - 0.05 * (A.dur - (A.lead || 0));
H.frame(16);
var early = G.hangarPlan();
check('part-way down the rail the deck is already built', !!(early && early.hangar),
      early ? early.portId + ', ' + (early.bays ? early.bays.length + ' berths' : 'no berths') : 'none');
check('but outside her berth it is not the view yet (the model\'s bay is)', !G.hangarShownNow());

/* ---- 2. THROUGH THE DOOR, BEFORE THE LOCK --------------------------------- */
A.at = G.t - (A.dur - 0.4);
H.frame(16);
check('still on the rail, not locked', !!s.arrival && !s.docked);
var inPlan = G.hangarPlan(), inFrame = G.hangarFrameNow();
check('through the door, before the lock, the deck is the view', G.hangarShownNow());
check('and it is the plan built on the way in, not a new one', inPlan === early);

/* ---- 3. THE LOCK CHANGES NOTHING ------------------------------------------- */
for (var k = 0; k < 120 && !s.docked; k++) H.frame(50);
check('she is berthed', !!s.docked, s.docked ? 'after ' + k + ' frames' : 'still on the rail');
var dPlan = G.hangarPlan(), dFrame = G.hangarFrameNow();
check('berthed, the deck is the same plan object (not rebuilt at the lock)', dPlan === early);
/* The deck's frame either side of the lock, at the same instant: berthed,
 * and - with her put back on the rail's last frame for one question - as
 * it was being drawn while she arrived. */
var dockedId = s.docked, arrEnd = { port: port.id, berth: A.berth, at: G.t - A.dur, lead: A.lead, dur: A.dur, entry: A.entry };
s.docked = null; s.arrival = arrEnd;
var aFrame = G.hangarFrameNow(), aPlan = G.hangarPlan();
s.arrival = null; s.docked = dockedId;
if (aFrame && dFrame) {
  var gap = V.dist(aFrame.pos, dFrame.pos) * 1e5;          // km -> cm
  check('the deck stands where it stood on the way in, to the centimetre', gap < 1, gap.toFixed(4) + ' cm');
  var turn = Math.acos(Math.max(-1, Math.min(1, V.dot(aFrame.fwd, dFrame.fwd)))) * 180 / Math.PI;
  var tilt = Math.acos(Math.max(-1, Math.min(1, V.dot(aFrame.up, dFrame.up)))) * 180 / Math.PI;
  check('and faces the same way', turn < 0.01 && tilt < 0.01, turn.toFixed(4) + ' / ' + tilt.toFixed(4) + ' deg');
} else check('both frames exist', false, 'arriving ' + !!aFrame + ', berthed ' + !!dFrame);
check('and it is the same plan', aPlan === dPlan);
check('berthed, the deck is the view', G.hangarShownNow());

done();
