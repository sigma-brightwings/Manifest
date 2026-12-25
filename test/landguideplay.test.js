/* landguideplay.test.js - the landing guide in the whole game: when it is up,
 * where it stands, and a landing flown on it.
 *
 *     node test/landguideplay.test.js
 *
 * landguide.test.js holds what it says. This holds that a pilot sees it: up
 * once she is cleared and close, away when somebody else is flying her or she
 * is down; clear of every instrument in the cockpits and from outside, at
 * three window sizes; and directions as arrows, never as words.
 */
'use strict';
global.window = global;
require('../src/ports.js');
Object.keys(global.PortLib).forEach(function (id) { if (/^(spine-m|yard-s|yard-m|cradle-m|cylinder-m|ring-m)$/.test(id)) global.PortGeo.load(id); });
const H = require('./headless-boot.js');
const G = H.G, V = global.V, Sim = global.Sim, Gen = global.Gen, R = global.Render, LG = global.LandGuide;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}
H.boxes = true;
H.start('kawartha');
G.tutorial = null;
for (let i = 0; i < 3; i++) H.frame(16);
const s = G.ship;
/* The station's own paint is not asked about here (handfly.test.js). */
['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });

let shown = null, marker = 0, rect = null;
const draw0 = LG.draw, mark0 = LG.drawMarker, own = [];
LG.draw = function (ctx, S, x, y, k) {
  const z = LG.at(k);
  shown = S; rect = { x0: x, y0: y, x1: x + z.w, y1: y + z.h };
  H.zone = 'guide';
  try { return draw0.apply(this, arguments); } finally { H.zone = null; }
};
LG.drawMarker = function () { const r = mark0.apply(this, arguments); if (r) marker++; return r; };
function frame(ms) { shown = null; rect = null; marker = 0; H.frame(ms === undefined ? 16 : ms); return shown; }

const port = G.sys.ports.filter(function (p) {
  return !p.surface && !p.seaPlatform && p.docking && global.PortGeo.loaded(R.portModelFor(p)) && !!Gen.berthRoute(p, Sim.assignBerth(s, p));
})[0];
check('kawartha has a station with a lift to her berth', !!port, port && port.name + ', ' + R.portModelFor(port));
if (!port) process.exit(1);
const berth = Sim.assignBerth(s, port), poseAt = function (el) { return Sim.shipArrivalPose(s, port, G.sys, G.t, berth, el); };
function hold(p) { s.pos = p.pos; s.vel = p.vel; s.fwd = p.fwd; s.up = p.up; s.right = p.right; s.angRate = { pitch: 0, yaw: 0, roll: 0 }; }
function again() { s.arrival = null; s.docked = null; s.landed = false; G.autodock = null; G.arrivalPose = null; s.lentBay = null; }
if (s.docked) Sim.undockShip(s, G.sys, G.t, 0.003);
s.docked = null; s.arrival = null; s.departed = null; s.cleared = {}; G.walk = null; G.aboard = null; G.autodock = null; G.warpIndex = 0;
G.viewMode = 'cockpit'; s.gear = true;

console.log('--- when it is up ---');
/* A clearance is offered to a ship this close (offerClearanceNearby), so the
 * one she has is taken off her again every frame. */
hold(poseAt(0)); G.sys.ports.forEach(function (p) { p.refuse = 1; });
s.cleared = {};
const cleared0 = global.Combat.isCleared;
global.Combat.isCleared = function (g, p) { return p === port ? false : cleared0.apply(this, arguments); };
check('not for a ship that has no clearance', !frame());
global.Combat.isCleared = cleared0;
s.cleared[port.id] = true; hold(poseAt(0));
check('up in front of the doors once she has one', !!frame(), shown && (shown.dist * 1000).toFixed(0) + ' m from the mark, ' + shown.state);
const b = Sim.portBasis(port, G.sys, G.t);
hold(poseAt(0)); s.pos = V.addScaled(s.pos, V.norm(V.sub(s.pos, b.entrance.pos)), 5);
check('not from five kilometres further out', !frame());
hold(poseAt(0)); G.dockTarget = port; G.autodock = { mode: 'dock', target: port, phase: 'hold' };
const au = frame(); again();
check('not while the autopilot has her', !au);
G.panel = 3; hold(poseAt(0)); check('not over a screen she is reading', !frame()); G.panel = 0;

console.log('--- and the glass agrees with it ---');
/* The readouts were against the planet: PITCH -90 and 2.67 km/s beside a ship
 * lying level over the deck at five metres a second. */
const glass = function () { return H.textBoxes.filter(function (q) { return q.zone !== 'guide'; }).map(function (q) { return q.s; }); };
const num = function (l) { const i = l.findIndex(function (x) { return /^M\/S DECK$/.test(x); }); return i > 0 ? parseFloat(l[i - 1]) : NaN; };
const levelly = function (va, vu) {
  const mk = deckMark, q = Sim.portBasis(port, G.sys, G.t), F = V.addScaled(V.scale(q.east, Math.cos(mk.a)), q.north, Math.sin(mk.a));
  const g = Gen.bayGeometry(port).standoff * port.radius + Sim.railHull(s, port).rise;
  const at = function (t, a, u) { const w = Sim.portBasis(port, G.sys, t), f = V.addScaled(V.scale(w.east, Math.cos(mk.a)), w.north, Math.sin(mk.a));
    return V.addScaled(V.addScaled(V.addScaled(V.addScaled(w.entrance.pos, w.east, mk.deck.x * port.radius), w.north, mk.deck.y * port.radius), w.up, mk.deck.z * port.radius + g + u), f, a); };
  hold({ pos: at(G.t, -0.03, 0.08), vel: V.sub(at(G.t + 0.5, -0.03 + va / 2, 0.08 + vu / 2), at(G.t - 0.5, -0.03 - va / 2, 0.08 - vu / 2)), fwd: F, up: q.up, right: V.addScaled(V.scale(q.east, Math.sin(mk.a)), q.north, -Math.cos(mk.a)) });
};
again(); s.cleared[port.id] = true;
const deckMark = Sim.landingMark(s, port);
levelly(0.003, -0.004); frame();
let said0 = glass();
const REF = 'REF ' + port.name.toUpperCase(), att = said0.filter(function (x) { return /^PITCH/.test(x); }).join(' ');
check('level over the deck reads level', /^PITCH 0\.\d°   ROLL 0\.\d°/.test(att) && att.indexOf(REF) > 0, att);
check('her speed is the guide\'s, and says it is the deck\'s', !!shown && Math.abs(num(said0) - shown.pace * 1000) < 0.11 && said0.indexOf('M DECK') >= 0, num(said0) + ' beside ' + (shown && (shown.pace * 1000).toFixed(1)) + ' m/s');
check('and her climb', !!shown && said0.indexOf((shown.down * 1000).toFixed(1) + ' m/s') >= 0, shown && (shown.down * 1000).toFixed(1) + ' m/s');
check('one REF on the glass, the station', said0.filter(function (x) { return /REF /.test(x) && x.indexOf(REF) < 0; }).length === 0 && said0.some(function (x) { return x === REF; }), said0.filter(function (x) { return /REF /.test(x); }).join(' | '));
G.flightMode = 'orbital'; levelly(0.003, -0.004); frame();
check('with the keys in the orbit\'s frame its prograde is marked, by the world\'s name', glass().some(function (x) { return /GRADE .*REF /.test(x) && x.indexOf(REF) < 0; }), glass().filter(function (x) { return /GRADE/.test(x); }).join(' | '));
G.flightMode = 'ship'; s.cleared = {}; global.Combat.isCleared = function (g, p) { return p === port ? false : cleared0.apply(this, arguments); };
levelly(0.003, -0.004); frame(); said0 = glass(); global.Combat.isCleared = cleared0;
check('and without the guide it is all the world\'s again', !shown && said0.indexOf(REF) < 0 && !said0.some(function (x) { return /DECK$/.test(x); }));
s.cleared[port.id] = true;

console.log('--- where it stands ---');
const cv = global.document.getElementById('view');
function size(w, h) {
  cv.width = w; cv.height = h; global.innerWidth = w; global.innerHeight = h;
  (H.listeners.resize || []).forEach(function (f) { f({}); });
}
function within(p, c) {
  let sign = 0;
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length], z = (b.x - a.x) * (p[1] - a.y) - (b.y - a.y) * (p[0] - a.x);
    if (sign && z * sign < 0) return false;
    if (z) sign = z;
  }
  return true;
}
const gave = {}, over = [], offView = [], words = [], dash = [];
let layouts = 0;
const inner0 = R.drawCockpitInterior;
let screens = [];
R.drawCockpitInterior = function () { const r = inner0.apply(this, arguments); screens = (r && r.mfds) || []; return r; };
/* A screen's own words are laid out flat and then hung in the console, so their
 * boxes are not places on the view: the screens themselves are held below. */
const mb0 = R.mfdBegin, me0 = R.mfdEnd;
R.mfdBegin = function () { const r = mb0.apply(this, arguments); H.zone = 'screen'; return r; };
R.mfdEnd = function () { H.zone = null; return me0.apply(this, arguments); };
const role0 = R.drawRolePanel;
R.drawRolePanel = function () { H.zone = 'role'; try { return role0.apply(this, arguments); } finally { H.zone = null; } };
const hull0 = s.hullId, cls0 = s.cls;
[[1920, 1080], [1600, 900], [1280, 720]].forEach(function (wh) {
  size(wh[0], wh[1]);
  Object.keys(global.Combat.HULLS).forEach(function (id, n) {
    if (wh[0] === 1280 && n % 3) return;
    [['cockpit', 0], ['cockpit', 1], ['orbit', 0]].forEach(function (v) {
      if (v[0] === 'orbit' && id !== hull0) return;
      s.hullId = id; s.cls = global.Combat.HULLS[id].cls; G.viewMode = v[0]; G.cockpitChrome = v[1]; G.message = null;
      again(); s.cleared[port.id] = true;
      for (let i = 0; i < (n ? 3 : 4); i++) { hold(poseAt(0)); frame(); }
      const tag = id + ' ' + v[0] + v[1] + ' ' + wh.join('x');
      if (!shown) { over.push(tag + ' not up'); return; }
      layouts++;
      if (rect.x0 < 0 || rect.y0 < 0 || rect.x1 > wh[0] || rect.y1 > wh[1] - 40) offView.push(tag);
      H.textBoxes.forEach(function (q) {
        if (q.zone === 'guide') { if (/\b(left|right|port|starboard)\b/i.test(q.s)) words.push(q.s); return; }
        if (/^[-+]?\d0$/.test(q.s)) return;       // a rung of the pitch ladder: it marks the sky, and goes behind any panel
        if (q.zone === 'screen') return;
        if (!(q.x0 < rect.x1 && q.x1 > rect.x0 && q.y0 < rect.y1 && q.y1 > rect.y0)) return;
        /* On a window too small for everything, the hold and the guns give way. */
        if (q.zone === 'role' && wh[0] < 1600) gave[id] = 1;
        else over.push(tag + ' "' + q.s + '"');
      });
      if (v[0] === 'cockpit') screens.forEach(function (m) {
        const c = m.corners || m.quad || m.pts || [];
        if (c.length && (c.some(function (p) { return p && p.x > rect.x0 && p.x < rect.x1 && p.y > rect.y0 && p.y < rect.y1; }) ||
                         [[rect.x0, rect.y1], [rect.x1, rect.y1], [(rect.x0 + rect.x1) / 2, rect.y1]].some(function (p) { return within(p, c); }))) dash.push(tag + ' ' + (m.id || ''));
      });
    });
  });
});
s.hullId = hull0; s.cls = cls0; size(1600, 900); G.viewMode = 'cockpit'; G.cockpitChrome = 0;
const uniq = function (l) { const o = {}; l.forEach(function (x) { o[x] = 1; }); return Object.keys(o); };
check('layouts enough to mean something', layouts > 80, String(layouts));
check('it is whole, and above the key bar', !offView.length, offView.slice(0, 4).join(', '));
check('no readout is under it', !over.length, over.length + ': ' + uniq(over).slice(0, 12).join(', '));
check('and on a small window only a tug loses her hold and guns panel to it', Object.keys(gave).length <= 2, Object.keys(gave).join(', ') || 'none');
check('nor a corner of a console screen', !dash.length, dash.length + ': ' + uniq(dash).slice(0, 6).join(', '));
check('no side is named in words', !words.length, words.slice(0, 4).join(', '));

console.log('--- a landing flown on it ---');
again(); s.cleared[port.id] = true; G.dockTarget = port; s.departed = null;
let t0 = 0; { const L = Sim.legsFor(port, berth); for (let i = 0; i < 3; i++) t0 += L[i].dur; }
for (let k = 0; k < 120; k++) { hold(poseAt(0)); frame(50); }          // the doors
/* In along the way the doors open for, at a careful pilot's speed: quicker far
 * out, five metres a second at the end, and her velocity her own. */
const said = [], basis0 = function (t) { return Sim.portBasis(port, G.sys, t); };
const spot = function (el) { const q = basis0(G.t), d = V.sub(poseAt(el).pos, q.entrance.pos); return [V.dot(d, q.east), V.dot(d, q.north), V.dot(d, q.up)]; };
const inWorld = function (l, t) { const q = basis0(t); return V.addScaled(V.addScaled(V.addScaled(q.entrance.pos, q.east, l[0]), q.north, l[1]), q.up, l[2]); };
s.cleared[port.id] = true;
const DT = 0.1;
let el = 0, last = null, cost = 0, frames = 0, here = spot(0);
while (el < t0 && !s.arrival && !s.docked && frames < 3000) {
  const step = (last && last.dist < 0.12 ? 0.005 : 0.016) * DT;
  let next = here;
  while (el < t0 && Math.hypot(next[0] - here[0], next[1] - here[1], next[2] - here[2]) < step) { el = Math.min(t0, el + 0.002); next = spot(el); }
  hold(poseAt(el));
  s.pos = inWorld(here, G.t);
  s.vel = V.scale(V.sub(inWorld(next, G.t + DT), s.pos), 1 / DT);
  here = next;
  const S = frame(DT * 1000); frames++;
  if (S) { last = S; if (said[said.length - 1] !== S.state) said.push(S.state); }
}
check('in along the way the doors open for, it is up until the clamps have her', !!last && last.dist < Sim.BERTH_CAPTURE_KM + 0.02 && !!(s.arrival || s.docked), last && 'last seen ' + (last.dist * 1000).toFixed(0) + ' m from the mark, saying ' + said.join(' > '));
frame(50);
check('and gone once they do', !shown && !!s.arrival && s.arrival.berth === berth, 'on the lift to her berth');
const t1 = process.hrtime.bigint(), mk = (function () { s.arrival = null; hold(poseAt(0)); return Sim.landingMark(s, port); })();
for (let i = 0; i < 2000; i++) LG.read(s, port, mk, G.sys, G.t + i * 0.01);
cost = Number(process.hrtime.bigint() - t1) / 2000 / 1e6;
check('reading it costs next to nothing', cost < 0.2, cost.toFixed(4) + ' ms');

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
