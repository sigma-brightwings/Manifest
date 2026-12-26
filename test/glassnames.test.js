/* glassnames.test.js - a target is on the glass once, where it can be read.
 *
 *     node test/glassnames.test.js
 *
 * The docking target is put all round the ship, in every kind of cockpit, with
 * the flat band shown and stowed. Its name has to be on the glass once, and
 * neither it nor its box or arrow may stand behind the console's screens or
 * the band. A station 22 to 31 degrees under the nose used to be boxed there,
 * out of sight, and one that was home as well had its name up twice.
 */
'use strict';
const H = require('./headless-boot.js');
const G = H.G, V = global.V, Sim = global.Sim, R = global.Render;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
H.boxes = true;
H.start('kawartha');
G.tutorial = null; H.frame();
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });

const s = G.ship, port = G.sys.ports.filter(function (p) { return !p.surface && !p.seaPlatform && p.docking; })[0];
if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
s.docked = null; s.arrival = null; s.departed = null; G.autodock = null; G.walk = null; G.aboard = null; G.warpIndex = 0;
G.viewMode = 'cockpit'; G.homeStation = port; G.dockTarget = port; G.navTarget = null; G.focus = null;

/* What is drawn: the names off the glass's own queue, the home pointer's arrow
 * and the screens as the console puts them down. */
let screens = [], home = 0, sight = null;
const holo0 = R.drawHoloTargets, arrow0 = R.drawArrow, inner0 = R.drawCockpitInterior, sight0 = R.glassSight;
R.drawHoloTargets = function () { H.zone = 'glass'; try { return holo0.apply(this, arguments); } finally { H.zone = null; } };
R.drawArrow = function (c, x, y, dx, dy, len, color) { if (color === '#7fd6c0') home++; return arrow0.apply(this, arguments); };
R.drawCockpitInterior = function () { const r = inner0.apply(this, arguments); screens = r.mfds.map(function (m) { return m.quad; }); return r; };
if (sight0) R.glassSight = function () { return sight = sight0.apply(this, arguments); };
function within(q, x, y) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c * sign < 0) return false;
    if (c) sign = c;
  }
  return true;
}
const D = Math.PI / 180;
function put(yaw, pit) {
  const c = Sim.bodyPosition(port, G.sys, G.t), b = Sim.portBasis(port, G.sys, G.t);
  s.pos = V.addScaled(c, b.east, 30);
  let f = V.rotateAroundAxis(V.scale(b.east, -1), b.up, yaw * D);
  const r = V.norm(V.cross(f, b.up));
  f = V.norm(V.rotateAroundAxis(f, r, pit * D));
  s.fwd = f; s.right = r; s.up = V.cross(r, f);
  s.vel = Sim.bodyState(port, G.sys, G.t).vel; s.angRate = { pitch: 0, yaw: 0, roll: 0 };
  G.message = null; G.encounter = null;
}
function size(w, h) {
  const cv = document.getElementById('view');
  if (cv) { cv.width = w; cv.height = h; }
  global.innerWidth = w; global.innerHeight = h;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
}

const poses = [];
for (let p = 6; p <= 60; p += 3) [-24, 0, 24].forEach(function (y) { poses.push([y, p]); });
[[0, -20], [0, -40], [30, 0], [-45, 5], [70, 20], [120, 0], [180, 0], [180, 40], [180, -40], [-120, 15]].forEach(function (q) { poses.push(q); });

const LOOKS = [['the band shown', 0], ['the band stowed', 1], ['no cockpit drawn', 2]];
const hull0 = s.hullId, cls0 = s.cls;
[[1600, 900], [1280, 720]].forEach(function (z) {
  size(z[0], z[1]);
  LOOKS.forEach(function (L) {
    G.cockpitChrome = L[1]; G.showCockpitFrame = L[1] !== 2;
    let n = 0, once = 0, twice = 0, behind = 0, under = 0, bad = '';
    (z[0] === 1600 ? ['talon', 'dart', 'mule', 'longhaul', 'leviathan', 'heavytug', 'crawler', 'carrier'] : ['talon', 'capital', 'wren']).forEach(function (id) {
      s.hullId = id; s.cls = global.Combat.HULLS[id].cls;
      poses.forEach(function (q) {
        put(q[0], q[1]); H.frame(16); put(q[0], q[1]); home = 0; screens = []; H.frame(16);
        const at = H.textBoxes.filter(function (b) { return b.zone === 'glass' && String(b.s).indexOf(port.name) === 0; });
        n++;
        if (at.length === 1 && !home) once++; else { if (home) twice++; bad = bad || id + ' ' + q; }
        at.forEach(function (b) {
          const xs = [b.x0, (b.x0 + b.x1) / 2, b.x1];
          if (xs.some(function (x) { return screens.some(function (m) { return within(m, x, b.y0) || within(m, x, b.y1); }); })) { behind++; bad = bad || id + ' ' + q; }
          if (sight && b.y1 > sight.floor) { under++; bad = bad || id + ' ' + q; }
        });
      });
    });
    const at = z.join('x') + ', ' + L[0];
    check(at + ': the target is named on the glass once', once === n, once + ' of ' + n + (twice ? ', ' + twice + ' by the home pointer too' : '') + (once === n ? '' : ', first ' + bad));
    check(at + ': clear of the screens and the band', !!sight && !behind && !under, behind + ' behind a screen, ' + under + ' behind the band' + (behind + under ? ', first ' + bad : ''));
  });
});
s.hullId = hull0; s.cls = cls0; size(1600, 900); G.cockpitChrome = 0; G.showCockpitFrame = true;

console.log('--- the home pointer ---');
G.dockTarget = null; put(180, 0); H.frame(16); put(180, 0); home = 0; H.frame(16);
check('still leads home when the station is not the target', home === 1, home + ' arrows');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
