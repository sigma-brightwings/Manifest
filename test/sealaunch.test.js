/* sealaunch.test.js — leaving a sea port: the dome opens once, and the port
 * stays in sight on the way up (2026-12-29).
 *
 *     node test/sealaunch.test.js
 *
 * Launch clearance opens the dome over a berthed ship. The ride out then
 * took the dome's place from its own clock, which starts at shut: an open
 * dome snapped shut in one frame and opened a second time. And a sea port's
 * pads stand outside its nominal radius, so a ship on one, facing out to
 * sea, had the port's middle behind her and the whole port was not drawn.
 *
 * Boots the real main.js and watches what it hands the dome painter, frame
 * by frame, for every way of leaving.
 */
var H = require('./headless-boot.js');
var W = H.W, G = H.G, Sim = W.Sim, Combat = W.Combat, Gen = W.Gen, Render = W.Render;
var V = require('../src/vec3.js');
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start('kawartha');
var gal = W.Galaxy.build('kawartha'), port = null;
for (var i = 0; i < gal.stars.length && !port; i++) {
  var sys = Gen.generateSystem(gal.stars[i].seed, W.Galaxy.systemOpts(gal, gal.stars[i]));
  if (!sys.ports.some(function (p) { return p.seaPlatform && p.docking; })) continue;
  G.enterSystem(gal.stars[i], { fresh: true });
  port = G.sys.ports.filter(function (p) { return p.seaPlatform && p.docking; })[0];
}
check('there is a sea port to leave', !!port, port && port.name);
if (!port) { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }

var drawn = null, paint = Render.drawSeaDomes;
Render.drawSeaDomes = function () { drawn = arguments[5] && arguments[5].slice(); return paint.apply(this, arguments); };
var s = G.ship, FR = 0.05;
function berth() {
  s.docked = null; s.arrival = null; s.padHold = null; s.landed = false; s.landedAt = null; s.departed = null;
  s.launchOk = null; G.wanted = {}; G.fugitive = false;
  Sim.dockShip(s, port, G.sys, G.t);
  G.wasDocked = true; port._domes = null;
  H.frame(16); G.wanted = {}; G.fugitive = false;
}
/* Runs `acts` ([seconds, what]) and reads the dome over her pad each frame. */
function watch(secs, acts) {
  berth();
  var k = s.dockOffset.berth || 0, r = { opens: 0, shuts: 0, jump: 0, missing: 0, end: null }, prev = null, dir = 0, still = 0;
  acts = acts.slice();
  for (var f = 0; f * FR < secs; f++) {
    while (acts.length && acts[0][0] <= f * FR) acts.shift()[1]();
    drawn = null; H.frame(FR * 1000);
    if (!drawn) { r.missing++; continue; }
    var v = drawn[k], d = prev === null ? 0 : v - prev;
    if (d < 0) r.jump = Math.max(r.jump, -d);
    if (d && Math.sign(d) !== dir) { dir = Math.sign(d); if (d > 0) r.opens++; else r.shuts++; }
    prev = v;
    /* Down on the pad, or back in her berth under a shut dome: over. */
    if (!acts.length && ((s.landed && !s.padHold) || (s.docked && f * FR > 8 && v === 0))) { if (++still > 10) break; }
  }
  r.end = prev; return r;
}
function clear() { Combat.requestLaunch(G, port, null); }
function u() { H.key('u'); }
function say(r) { return 'opened ' + r.opens + ', shut ' + r.shuts + ', missing ' + r.missing + ' frames, ends at ' + r.end; }

console.log('--- the dome opens once ---');
[['cleared, the dome left to open, then U', 36, [[0.5, clear], [6, u]]],
 ['cleared, then U with the dome half open', 32, [[0.5, clear], [2.5, u]]],
 ['U on its own', 30, [[0.5, u]]]].forEach(function (c) {
  var r = watch(c[1], c[2]);
  check(c[0] + ': opens once, never shuts', r.opens === 1 && r.shuts === 0 && r.end === 1, say(r));
  check('... and is drawn on every frame', r.missing === 0);
  check('... and she is set down on the pad', !!(s.landed && s.landedAt && s.landedAt.pad === port.id));
});

console.log('--- coming in ---');
function land() {
  var k = s.dockOffset.berth || 0, p0 = Sim.arrivalPose(port, G.sys, G.t, k, 0);
  s.docked = null; s.dockOffset = null; s.departed = null;
  s.pos = V.clone(p0.pos); s.vel = V.clone(p0.vel); s.fwd = p0.fwd; s.up = p0.up; s.right = p0.right;
  s.cleared = s.cleared || {}; s.cleared[port.id] = true;
  Sim.beginArrival(s, port, G.sys, G.t);
}
var a = watch(40, [[0.5, land]]);
check('landed, she is docked and the dome shuts over her once, at its own pace',
      s.docked === port.id && a.opens <= 1 && a.shuts === 1 && a.end === 0 && a.jump < 0.05 && a.missing === 0,
      say(a) + ', biggest step ' + a.jump.toFixed(3));

console.log('--- in sight, whichever way she faces, to ten kilometres ---');
var gb = Sim.groundBasis(port, G.sys, G.t);
function seen(km, dir, sign) {
  s.docked = null; s.arrival = null; s.padHold = null; s.landed = false; s.landedAt = null;
  gb = Sim.groundBasis(port, G.sys, G.t);
  s.pos = V.addScaled(gb.entrance.pos, gb.up, km); s.vel = V.clone(gb.entrance.vel);
  s.fwd = V.norm(V.addScaled(V.scale(gb[dir], sign || 1), gb.up, 0.5)); s.right = V.norm(V.cross(s.fwd, gb.up)); s.up = V.norm(V.cross(s.right, s.fwd));
  G.viewMode = 'cockpit'; drawn = null; H.frame(1); return !!drawn;
}
[0.3, 1, 5, 9.5].forEach(function (km) {
  check(km + ' km up, nose up and away on all four headings',
        seen(km, 'east') && seen(km, 'east', -1) && seen(km, 'north') && seen(km, 'north', -1));
});
check('and past ten, facing away, it is left out', !seen(11, 'east'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
