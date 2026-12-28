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
/* Broken off with the key that started it, she is the pilot's to put down: the
 * guide is back on the next frame, and the outline with it. From two kilometres
 * out, because closer in the station takes a ship on auto-dock at once. */
const outside = function () { const p = poseAt(0); hold(p); s.pos = V.addScaled(p.pos, V.norm(V.sub(p.pos, Sim.portBasis(port, G.sys, G.t).entrance.pos)), 2); };
const lock0 = G.navTarget; G.navTarget = { kind: 'body', id: port.id }; G.message = null; outside();
const press = function () { (H.listeners.keydown || []).forEach(function (f) { f({ key: 't', code: 'KeyT', location: 0, target: {}, preventDefault: function () {}, stopPropagation: function () {} }); }); };
press(); const flown = !frame() && !!G.autodock && !s.arrival;
outside(); press();
check('and back as soon as she is taken off it', flown && !G.autodock && !!frame(), G.message);
again(); G.dockTarget = null; G.navTarget = lock0;
G.panel = 3; hold(poseAt(0)); check('not over a screen she is reading', !frame()); G.panel = 0;

/* A screen's own words are laid out flat and then hung in the console, so their
 * boxes are not places on the view: the screens themselves are held below. */
const mb0 = R.mfdBegin, me0 = R.mfdEnd;
R.mfdBegin = function () { const r = mb0.apply(this, arguments); H.zone = 'screen'; return r; };
R.mfdEnd = function () { H.zone = null; return me0.apply(this, arguments); };
console.log('--- and the glass agrees with it ---');
const cv0 = global.document.getElementById('view');
/* The readouts were against the planet: PITCH -90 and 2.67 km/s beside a ship
 * lying level over the deck at five metres a second. */
/* The view, not the console: its screens may name what she has locked. */
const glass = function () { return H.textBoxes.filter(function (q) { return q.zone !== 'guide' && q.zone !== 'screen' && q.y1 < cv0.height * 0.8; }).map(function (q) { return q.s; }); };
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
G.assist = false; levelly(0, -0.0006); frame();       // or the assist stops her
check('the last metres are flown slower than a metre a second, and that is not standing still', glass().indexOf('NOT MOVING') < 0 && num(glass()) > 0.4, num(glass()) + ' m/s');
G.assist = true; levelly(0, 0); frame();
check('standing still is', glass().indexOf('NOT MOVING') >= 0, num(glass()) + ' m/s');
check('one REF on the glass, the station', said0.filter(function (x) { return /REF /.test(x) && x.indexOf(REF) < 0; }).length === 0 && said0.some(function (x) { return x === REF; }), said0.filter(function (x) { return /REF /.test(x); }).join(' | '));
/* THE STATION'S NAME ON THE GLASS. It was there twice in one frame, with an
 * arrow to each side: the home pointer's was right, and the docking target's
 * pointed away from anything behind the ship. Over the deck neither has
 * anything to say, since the station's middle is not where she is going. */
const named = function (l) { return l.filter(function (x) { return x.indexOf(port.name) >= 0 && !/^REF |REF |: "/.test(x); }); };
const home0 = G.homeStation, dock0 = G.dockTarget, nav0 = G.navTarget;
G.homeStation = port; G.dockTarget = port; G.navTarget = null; G.message = null;
[['cockpit', null], ['orbit', null], ['cockpit', { kind: 'body', id: port.id }]].forEach(function (v) {
  G.viewMode = v[0]; G.navTarget = v[1]; levelly(0.003, -0.004); frame();
  check('no arrow to the station\'s middle over its own deck, ' + v[0] + (v[1] ? ', locked' : ''), !!shown && !named(glass()).length, named(glass()).join(' | '));
});
G.viewMode = 'cockpit'; G.navTarget = null;
/* Further out, and turned so that it is behind her to one side. */
const away = function (side) {
  const p = poseAt(0), c = Sim.bodyPosition(port, G.sys, G.t), to = V.norm(V.sub(c, p.pos)), up = Sim.portBasis(port, G.sys, G.t).up;
  const flatTo = V.norm(V.addScaled(to, up, -V.dot(to, up))), f = V.rotateAroundAxis(flatTo, up, side * 130 * Math.PI / 180);
  hold({ pos: V.addScaled(p.pos, V.norm(V.sub(p.pos, c)), 1.5), vel: p.vel, fwd: f, up: up, right: V.norm(V.cross(f, up)) });
};
[1, -1].forEach(function (side) {
  away(side); G.look.yaw = G.look.pitch = 0; frame();
  const l = named(glass()), box = H.textBoxes.filter(function (q) { return q.zone !== 'guide' && l.indexOf(q.s) >= 0; })[0];
  const vec = V.sub(Sim.bodyPosition(port, G.sys, G.t), G.cam.eye), lat = V.dot(vec, G.cam.r), mid = box ? (box.x0 + box.x1) / 2 - cv0.width / 2 : 0;
  check('behind her it is named once, with its range, on the side to turn to', l.length === 1 && / k?m$/.test(l[0]) && lat * mid > 0 && V.dot(vec, G.cam.f) < 0, l.join(' | ') + '   ' + mid.toFixed(0) + ' px, it lies ' + (lat > 0 ? '+' : '-'));
});
/* And every way round: turning her nose toward the arrow has to bring it nearer. */
let leads = 0, off = 0;
const F = { x: 1, y: 0, z: 0 }, Rt = { x: 0, y: -1, z: 0 }, Up = { x: 0, y: 0, z: 1 }, arrow0 = global.document.getElementById('view').getContext('2d');
const eye = { eye: V.zero(), f: F, r: Rt, u: Up, project: function (p) { const z = V.dot(p, F); return z > 0 ? { x: 800 + 700 * V.dot(p, Rt) / z, y: 450 - 700 * V.dot(p, Up) / z } : null; } };
for (let i = 0; i < 400; i++) {
  const z = 1 - 2 * (i + 0.5) / 400, q = Math.sqrt(1 - z * z), d = { x: z, y: q * Math.cos(i * 2.399), z: q * Math.sin(i * 2.399) }, p = eye.project(d);
  if (p && p.x > 0 && p.x < 1600 && p.y > 0 && p.y < 900) continue;
  H.textBoxes.length = 0; R.drawHoloTarget(arrow0, eye, d, 'X', null, '#fff', 1600, 900);
  const t = H.textBoxes[0], ax = t.x0 + 18 - 800, ay = (t.y0 + t.y1) / 2 - 12 - 450, l = Math.hypot(ax, ay);      // the name stands out along the arrow
  off++;
  if (V.dot(V.norm(V.addScaled(V.addScaled(F, Rt, 0.05 * ax / l), Up, -0.05 * ay / l)), d) > V.dot(F, d)) leads++;
}
check('an arrow to anything off the glass leads to it, ahead or astern', off > 300 && leads === off, leads + ' of ' + off);
G.homeStation = home0; G.dockTarget = dock0; G.navTarget = nav0;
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
const role0 = R.drawRolePanel;
R.drawRolePanel = function () { H.zone = 'role'; try { return role0.apply(this, arguments); } finally { H.zone = null; } };
const hull0 = s.hullId, cls0 = s.cls;
/* A port takes its clearance back from a hull it has no room for, and the guide
 * goes with it. After that this one keeps its word to all of them: what is
 * measured below is their cockpits. */
s.hullId = 'capital'; s.cls = global.Combat.HULLS.capital.cls;
again(); s.cleared[port.id] = true;
for (let i = 0; i < 90; i++) { hold(poseAt(0)); frame(); }
check('gone once the port takes back the clearance of a hull too big for it', !shown && !s.cleared[port.id]);
s.hullId = hull0; s.cls = cls0;
global.Combat.withdrawClearances = function () { return []; };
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
check('in along the way the doors open for, it is up until she is down and the clamps have her', !!last && last.low < 0.003 && last.dist < 0.05 && !!(s.arrival || s.docked), last && 'last seen ' + (last.dist * 1000).toFixed(0) + ' m from the mark, saying ' + said.join(' > '));
frame(50);
check('and gone once they do', !shown && !!s.arrival && s.arrival.berth === berth, 'on the lift to her berth');
/* Auto-dock interrupted while the station is flying her in: the guide is there
 * as soon as she is handed over, and stays until she is down on the outline. */
const mark1 = (function () { again(); s.cleared[port.id] = true; return Sim.landingMark(s, port); })();
const gaps = [];
let falls = 0;
[[-1, 0], [1, 0], [0, 0.55]].forEach(function (c) {
  again(); s.departed = null; s.deckRest = null; s.cleared = {}; s.cleared[port.id] = true; G.dockTarget = port; hold(poseAt(0));
  s.pos = V.addScaled(s.pos, V.norm(V.sub(s.pos, basis0(G.t).entrance.pos)), 3);
  Sim.beginArrival(s, port, G.sys, G.t);
  const lead = s.arrival.lead, until = lead + c[0] + c[1] * Sim.rideStopBy(port, s.arrival.berth), tag = 'stopped ' + until.toFixed(0) + ' s in: ';
  while (s.arrival && G.t - s.arrival.at < until) if (frame(100)) gaps.push(tag + 'up during the ride');
  press();
  for (let k = 0; k < 90 && s.arrival; k++) frame(100);
  if (s.arrival) { gaps.push(tag + 'never handed over'); return; }
  if (!frame()) { gaps.push(tag + 'no guide'); return; }
  /* Then put over the outline and let down on to it at 2 m/s. */
  const g = Gen.bayGeometry(port).standoff * port.radius + Sim.railHull(s, port).rise, m = mark1;
  let u = 0.012, seen = null;
  for (let k = 0; k < 200 && !s.arrival && !s.docked; k++) {
    const q = basis0(G.t), at = function (t, h) { return inWorld([m.deck.x * port.radius, m.deck.y * port.radius, m.deck.z * port.radius + g + h], t); };
    const f = V.addScaled(V.scale(q.east, Math.cos(m.a)), q.north, Math.sin(m.a));
    hold({ pos: at(G.t, u), vel: V.sub(at(G.t + 0.5, u - 0.001), at(G.t - 0.5, u + 0.001)), fwd: f, up: q.up, right: V.norm(V.cross(f, q.up)) });
    u -= 0.0001;
    const S = frame(50);
    if (S) { seen = S; if (S.state !== 'good') gaps.push(tag + S.state + ' at ' + (S.low * 1e3).toFixed(1) + ' m'); }
    else if (!s.arrival && !s.docked) gaps.push(tag + 'gone at ' + (u * 1e3).toFixed(1) + ' m');
  }
  if (!(s.arrival || s.docked) || !seen || seen.low > 0.001) gaps.push(tag + 'last seen ' + (seen ? (seen.low * 1e3).toFixed(1) + ' m up' : 'never'));
  else falls++;
});
check('auto-dock interrupted on the way in: the guide is there at once, and says ON THE MARK down to the deck', falls === 3 && !gaps.length, gaps.length + ' ' + gaps.slice(0, 4).join(' | '));
again(); s.cleared[port.id] = true;
const t1 = process.hrtime.bigint(), mk = (function () { s.arrival = null; hold(poseAt(0)); return Sim.landingMark(s, port); })();
for (let i = 0; i < 2000; i++) LG.read(s, port, mk, G.sys, G.t + i * 0.01);
cost = Number(process.hrtime.bigint() - t1) / 2000 / 1e6;
check('reading it costs next to nothing', cost < 0.2, cost.toFixed(4) + ' ms');

console.log(fail ? '\n' + fail + ' FAILED, ' + pass + ' passed' : '\nall ' + pass + ' passed');
process.exit(fail ? 1 : 0);
