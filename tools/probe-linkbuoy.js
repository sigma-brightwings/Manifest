/* probe-linkbuoy.js - the FTL link buoy in the running game, to LOOK at
 * (2026-12-29, link buoy stage 1): its mast lit, dark and wrecked, its mark
 * and name from far off, the F2 map at its world, its row on COMMS, the NAV
 * and RELAY pages.
 *
 *     node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>"
 *     PROBE_ARGS="--disable-gpu" node tools/electron-probe.cjs tools/probe-linkbuoy.js "<outdir>-nogpu"
 *
 * The second is the look the design asks for: with the GPU off the world is
 * drawn by the 2D painter, and the buoy must still read. The first line it
 * prints is the renderer the page got, so nobody has to guess which path a
 * set of pictures shows. A harness, not a test: the pictures are for a
 * person, and nothing here is saved (the probe runs on a scratch profile). */
if (window.Sound && window.Sound.mute) window.Sound.mute(true);
const G = window.Game, Sim = window.Sim, V = window.V, Cs = window.Comsats, DAY = 86400;
G.title = null;
if (G.tutorial) { G.tutorial.done = true; G.tutorial.ended = true; }
const out = [];
let renderer = 'unknown';
try {
  const gl = document.createElement('canvas').getContext('webgl');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  renderer = gl ? String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) : 'no WebGL';
} catch (e) { renderer = 'not asked: ' + e.message; }
out.push('renderer: ' + renderer + '; world layer (GLWorld.available): ' + !!(window.GLWorld && window.GLWorld.available));
function press(k) { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true })); }
function undock() { const s = G.ship; s.docked = null; s.dockOffset = null; s.landed = false; G.dockTarget = null; }
if (G.here !== G.galaxy.home) { G.enterSystem(G.galaxy.home, { fresh: true }); await wait(300); }
undock(); G.paused = true; G.warpIndex = 0;
const b = G.sys.buoy, host = b.parentBody, t0 = G.t, gone0 = G.relaysGone;
let ml = null; for (let j = 0; j < 60 && !ml; j++) ml = Cs.lapse(G.here.id, Cs.UPLINK, j);
out.push(G.here.name + ': buoy ' + b.id + ' over ' + host.name + ', ' + (b.orbit.a / host.radius).toFixed(2) + ' radii up; first lapse days ' +
         Math.ceil(ml.from / DAY) + ' to ' + Math.ceil(ml.to / DAY));
/* At rest `km` off the buoy, to the side of the line from its world, nose on it. */
function off(km) {
  const s = G.ship, st = Sim.bodyStateAt(b, G.sys, G.t), hp = Sim.bodyPosition(host, G.sys, G.t), outw = V.norm(V.sub(st.pos, hp));
  const side = V.norm(V.cross(outw, Math.abs(outw.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 }));
  s.pos = V.addScaled(st.pos, side, km); s.vel = V.clone(st.vel);
  s.fwd = V.scale(side, -1); s.right = V.clone(outw); s.up = V.cross(s.right, s.fwd);
  G.followShip = true; G.focus = null; G.navTarget = null; G.dockTarget = null; G.autodock = null; G.speedHold = null; G.panel = 0;
  G.viewMode = 'cockpit'; G.trajectory = null;
}
/* The wait after the shot is for the capture itself (2026-12-31): under
 * software rendering it takes longer than the harness's 600 ms, and each
 * picture then showed the state of the step after it. */
async function look(name) { await wait(1500); await shot(name); await wait(3500); out.push(name + ': state ' + Cs.buoyState(G, G.here, G.t)); }
try {
  off(0.3); await look('01-lit-300m');
  G.t = ml.from + DAY; off(0.3); await look('02-dark-300m');
  G.t = t0; G.relaysGone = {}; G.relaysGone[G.here.id] = true; off(0.3); await look('03-wreck-300m');
  G.relaysGone = gone0;
  off(3); await look('04-lit-3km');
  /* Off the nose, so the reticle and the prograde mark do not sit on it:
   * the name must still be beside it at these ranges. */
  for (const km of [3, 10]) { off(km); const s = G.ship; s.fwd = V.norm(V.addScaled(s.fwd, s.up, 0.12)); s.up = V.norm(V.cross(s.right, s.fwd)); await look('04b-off-the-nose-' + km + 'km'); }
  off(2000); await look('05-mark-and-name-2000km');
  off(60000); await look('06-nothing-60000km-unlocked');
  G.navTarget = { kind: 'body', id: b.id }; await look('07-locked-60000km-and-NAV-page');
  /* The map: at its world, where it must not clutter the world's dot, and the whole system. */
  off(2000); press('F2'); await wait(600);
  G.focus = host; G.followShip = false; G.cam.dist = b.orbit.a * 3; await look('08-map-at-its-world');
  G.cam.dist = Math.max(host.orbit.a * 2.5, b.orbit.a * 3000); await look('09-map-whole-system');
  press('F1'); await wait(300);
  /* COMMS, its row selected, lit then dark. */
  for (const c of [['10-comms-lit', t0], ['11-comms-dark', ml.from + DAY]]) {
    G.t = c[1]; off(2000); press('F4'); await wait(600);
    const list = window.Screens.commsContacts(); let at = -1; list.forEach((k, n) => { if (k.kind === 'buoy') at = n; });
    G.commsSel = at; await look(c[0]); out.push(c[0] + ': ' + (at >= 0 ? list[at].name + ' / ' + list[at].who : 'NO BUOY ROW'));
    press('F1'); await wait(300);
  }
  /* The RELAY page, dark, on the left panel of the cockpit. */
  G.t = ml.from + DAY; off(2000); const left0 = G.dashPages && G.dashPages.left;
  if (G.dashPages) G.dashPages.left = 'relay';
  await look('12-relay-page-dark');
  if (G.dashPages) G.dashPages.left = left0;
} finally { G.t = t0; G.relaysGone = gone0; G.paused = false; }
return out.join('\n');
