/* sweepkey.test.js - Q and E roll, and that is all they do (2026-12-20).
 *
 *     node test/sweepkey.test.js
 *
 * Astra: "we have Q and E as roll controls on keyboard. One of them is
 * trying to run the magnetometer also. That should be from a science
 * station only, a room on board the ship or a panel on the MFD."
 *
 * Q had been roll-left since before the magnetometer existed; the field
 * sweep (1.3.1, 2026-11-10) was then bound to Q on the flight controls
 * without anybody noticing the key was taken, so every roll to port also
 * charged the coil - or, on a ship without one, said "No magnetometer
 * fitted" at a pilot who had only banked. blacksites.test.js pins what a
 * sweep hears; this pins where it is run from, in the whole game:
 *
 *  - Q in the seat starts no sweep and says nothing about a coil, fitted
 *    or not, and neither does E. Held, each still rolls her about her own
 *    nose and moves nothing else.
 *  - Q on the scanner starts no sweep either: a key that is roll in the
 *    seat is not something else one screen over.
 *  - The sweep is run from the planetary scanner - Shift+F3, and the
 *    SURVEY tab of F5 that hosts the same screen - by its FIELD SWEEP
 *    button or by Enter there, and the coil then charges and hears, as
 *    it always did.
 *  - The button says why not (doctrine 5): no magnetometer, at a berth,
 *    already charging.
 *
 * Boots the real main.js headless, as gravkey.test.js does.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Sv = global.Survey;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);
var s = G.ship;
function said() { return G.message || ''; }
function quiet() { G.message = ''; G.messageUntil = 0; }
var COIL = /magnetometer|coil|field sweep/i;

/* Clear of the berth and in the seat: 300 km out from the port she woke
 * at, going its way, so nothing is in reach to bump or to lock on to. */
var port = G.sys.byId[s.docked];
var ps = Sim.bodyState(port, G.sys, G.t);
var host = G.sys.byId[port.orbit && port.orbit.parent] || G.sys.root;
var out = V.norm(V.sub(ps.pos, Sim.bodyState(host, G.sys, G.t).pos));
/* Her berth as she woke in it, kept to put her back for the last section. */
var berth = { docked: s.docked, dockedAt: s.dockedAt, dockOffset: s.dockOffset, tether: s.tether };
s.docked = null; s.dockedAt = null; s.dockOffset = null; s.tether = null;
s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false;
s.pos = V.addScaled(ps.pos, out, 300); s.vel = V.clone(ps.vel);
s.thrust = V.zero(); s.throttle = 0;
G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.panel = 0;
H.frame(16);

/* The scanner's bottom-right button, as the frame just drawn left it. */
function sweepButton() {
  return (G.hotspots || []).filter(function (h) { return /^FIELD SWEEP/.test(h.hint || ''); })[0] || null;
}
function sweepLabel() {
  return (H.texts || []).filter(function (t) { return /^FIELD SWEEP/.test(t); })[0] || null;
}
function tap(k, shift) { H.key(k, shift); H.keyup(k); }

console.log('--- in the seat, no magnetometer aboard ---');
check('this hull starts without one', Sv.magLevel(s) === 0);
quiet(); tap('q');
check('Q says nothing about a coil', !COIL.test(said()), said());
check('and starts nothing', !G.fieldSweep);
quiet(); tap('e');
check('nor does E', !COIL.test(said()) && !G.fieldSweep, said());

console.log('--- in the seat, the magnetometer fitted ---');
var slot = Object.keys(s.fit).filter(function (k) { return /^utility/.test(k); })[0] || Object.keys(s.fit)[0];
s.fit[slot] = 'magnetometer'; Sim.refreshShip(s);
check('fitted', Sv.magLevel(s) === 1, slot);
quiet(); tap('q');
check('Q does not charge the coil', !G.fieldSweep && !COIL.test(said()), said());
quiet(); tap('e');
check('nor does E', !G.fieldSweep && !COIL.test(said()), said());

/* Held, each is roll: the top of the ship goes round the nose, and the
 * nose stays where it was pointed. E rolls her right, Q left - the sign
 * physics.test.js pins, asked here through the real keys. */
function rollWith(k) {
  var f0 = V.clone(s.fwd), u0 = V.clone(s.up), r0 = V.clone(s.right);
  H.key(k);
  for (var n = 0; n < 12; n++) H.frame(16);
  H.keyup(k);
  var r = { nose: V.dot(s.fwd, f0), toRight: V.dot(s.up, r0), turned: 1 - V.dot(s.up, u0), sweep: !!G.fieldSweep };
  /* And stop her turning, so the next key starts from rest. */
  s.angRate.pitch = 0; s.angRate.yaw = 0; s.angRate.roll = 0;
  return r;
}
var rq = rollWith('q');
check('Q held rolls her', rq.turned > 1e-6, 'top moved ' + rq.turned.toExponential(2));
check('to port', rq.toRight < 0, rq.toRight.toExponential(2));
check('about her own nose, which has not moved', rq.nose > 1 - 1e-9, (1 - rq.nose).toExponential(2));
check('and the coil is still cold', !rq.sweep);
var re = rollWith('e');
check('E held rolls her', re.turned > 1e-6, 'top moved ' + re.turned.toExponential(2));
check('to starboard', re.toRight > 0, re.toRight.toExponential(2));
check('about her own nose', re.nose > 1 - 1e-9, (1 - re.nose).toExponential(2));
check('and the coil is still cold', !re.sweep);

console.log('--- the scanner is where it is run from ---');
H.key('F3', true); H.frame(16);
check('Shift+F3 is the planetary scanner', G.panel !== 0 && (H.texts || []).some(function (t) { return /PLANETARY SCANNER/.test(t); }));
var lab = sweepLabel();
check('it carries a FIELD SWEEP button', !!sweepButton() && !!lab, lab);
check('which says how to run it', /Enter/.test(lab || '') && /click/i.test(lab || ''), lab);
quiet(); tap('q'); H.frame(16);
check('Q on the scanner is not the sweep either', !G.fieldSweep && !COIL.test(said()), said());
quiet(); tap('Enter');
check('Enter there charges the coil', !!G.fieldSweep && /coil charging/i.test(said()), said());
H.frame(16);
lab = sweepLabel();
check('and the button says it is charging', /charging/i.test(lab || ''), lab);
quiet(); tap('Enter');
check('a second Enter is told the coil is busy, and starts no second charge', /already charging/i.test(said()), said());
var fr = 0;
G.sweep = null;
for (; fr < 4000 && G.fieldSweep; fr++) H.frame(16);
check('charged, it hears the system', !G.fieldSweep && !!G.sweep && G.sweep.contacts.length > 0,
      'after ' + fr + ' frames: ' + (G.sweep ? G.sweep.contacts.length + ' sources' : 'nothing'));

console.log('--- by the button, and on F5 ---');
H.key('Escape'); H.frame(16);
check('Escape goes back to the seat', G.panel === 0);
H.key('F5'); G.shipTab = 'survey'; H.frame(16);
var b5 = sweepButton();
check('the SURVEY tab on F5 carries the same button', !!b5, sweepLabel());
quiet(); G.sweep = null;
if (b5) b5.fn();
check('clicked, it charges the coil', !!G.fieldSweep && /coil charging/i.test(said()), said());
G.fieldSweep = null;
quiet(); tap('Enter');
check('and Enter works there too', !!G.fieldSweep, said());
G.fieldSweep = null;

/* WHERE IT SITS. A suite cannot say a screen is readable, but it can say
 * one button is not on top of another: the first cut of this one stood on
 * the gravity page's own note at the window size the game opens in. Asked
 * on a map page and on a cutaway page (the two bottom rows the scanner
 * has), from full width down to the narrowest window the shell allows. */
console.log('--- the button is on nothing else ---');
G.navTarget = { kind: 'body', id: host.id };
/* The map page paints its picture into a canvas of its own before it draws
 * it, and the shared boot's page hands none out. One that takes any call
 * and gives back pixels when asked for them is all the picture needs. */
global.document.createElement = function () {
  function pixels(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; }
  var c2 = new Proxy({}, {
    get: function (t, k) {
      if (k in t) return t[k];
      if (k === 'createImageData') return pixels;
      if (k === 'getImageData') return function (x, y, w, h) { return pixels(w, h); };
      if (k === 'measureText') return function (str) { return { width: String(str).length * 6.2 }; };
      return function () {};
    },
    set: function (t, k, v) { t[k] = v; return true; }
  });
  return { width: 1, height: 1, style: {}, getContext: function () { return c2; }, addEventListener: function () {} };
};
function setWidth(px) { global.innerWidth = px; (H.listeners.resize || []).forEach(function (f) { f(); }); }
function lies(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h; }
[1920, 1600, 1440, 1100, 1000, 900].forEach(function (px) {
  setWidth(px);
  ['r', 'g'].forEach(function (layer) {
    H.key('F3', true); H.key(layer); H.frame(16); H.frame(16);
    var b = sweepButton();
    /* Every other button on the screen: the map itself is one big hotspot
     * and is not a button, so only things of a button's size are asked. */
    var hit = !b ? ['no button'] : (G.hotspots || []).filter(function (h) {
      return h !== b && h.w < 400 && h.h < 60 && lies(b, h);
    }).map(function (h) { return String(h.hint); });
    check(px + ' wide, ' + (layer === 'r' ? 'map page' : 'cutaway page') + ': on the screen and on no other button',
          !!b && !hit.length && b.x >= 0 && b.x + b.w <= px,
          b ? Math.round(b.x) + ',' + Math.round(b.y) + (hit.length ? '  lies on ' + hit.join(' | ') : '') : '');
    H.key('Escape'); H.frame(16);
  });
});
setWidth(1600);
G.navTarget = null;
H.key('F5'); G.shipTab = 'survey'; H.frame(16);

console.log('--- it says why not ---');
s.docked = berth.docked; s.dockedAt = berth.dockedAt; s.dockOffset = berth.dockOffset; s.tether = berth.tether;
H.frame(16);
lab = sweepLabel();
check('at a berth the button says so', /berth/i.test(lab || ''), lab);
quiet(); tap('Enter');
check('and pressed, so does the ship', !G.fieldSweep && /berth/i.test(said()), said());
s.docked = null; s.dockedAt = null; s.dockOffset = null; s.tether = null;
s.fit[slot] = null; Sim.refreshShip(s); H.frame(16);
lab = sweepLabel();
check('with no magnetometer the button says so', /no magnetometer/i.test(lab || ''), lab);
quiet(); tap('Enter');
check('and pressed, so does the ship', !G.fieldSweep && /no magnetometer/i.test(said()), said());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
