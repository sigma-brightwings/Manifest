/* tutorialfleet.test.js - Halloway's hands and second hull, played
 * (2026-12-28), in the whole game.
 *
 * Astra: "make sure that the wingman commands function properly; add crew
 * hiring and fleet management to Capt. Halloway's tutorial mission."
 *
 * tutorial.test.js holds the new cards one rule at a time. This is a new
 * career in the real main.js (headless-boot.js), taken from the end of his
 * lessons to his last card with the game's own keys and clicks, the way a
 * new captain would meet it: the Patience is handed over, you step aboard
 * her at the yard, sign her pilot in the hall, step back into the Talon,
 * and then give the wing its orders from F5's FLEET tab. Every card must
 * HOLD until the thing is done and PASS when it is.
 *
 * And because it is the first time the wing's orders are given in a
 * career nobody built for the purpose (wingplay.test.js parks a crewed
 * ship by hand), it is also where they are checked as a captain meets
 * them: Follow me from the desk, the lift, her place astern, a formation
 * and a keep-off she then flies to, Hold, Follow me again from the orbit
 * she held in, and the berth she takes when you dock.
 *
 * Clicks are clicks: a row is found by the words drawn on it (H.boxes) and
 * the mouse is pressed there, so a row that is drawn but takes no click,
 * or sits under another, fails here.
 *
 *     node test/tutorialfleet.test.js
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, T = global.Tutorial, Fleet = global.Fleet, Wing = global.Wing, Crew = global.Crew,
    Sim = global.Sim, V = global.V;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined && d !== '' ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined && d !== '' ? '   ' + d : '')); }
}
function frames(n, dt) { for (var i = 0; i < n; i++) H.frame(dt || 16); }
/* Long waits at 20 frames a second, as wingplay.test.js flies them. */
function seconds(sec) { frames(Math.round(sec * 20), 50); }
function mouse(kind, x, y) {
  var e = { clientX: x, clientY: y, button: 0, buttons: kind === 'mouseup' ? 0 : 1, movementX: 0, movementY: 0,
            shiftKey: false, preventDefault: function () {}, stopPropagation: function () {} };
  (H.listeners[kind] || []).forEach(function (f) { f(e); });
}
/* Press the mouse on words that are on the screen. `lowest` takes the
 * lowest match: F5 at a dock has two tabs called FLEET, the ship's on the
 * top row and the yard's under it. */
/* (2026-12-31: the yard is a window of its own, opened with B, and F5 has
 * one FLEET tab again. `lowest` is kept: with the window over a page, the
 * window's tab is still the lower of any two.) */
H.boxes = true;
function clickText(re, lowest) {
  H.frame(16);
  var hits = (H.textBoxes || []).filter(function (b) { return re.test(b.s); });
  if (!hits.length) return false;
  hits.sort(function (a, b) { return a.y0 - b.y0; });
  var b = lowest ? hits[hits.length - 1] : hits[0];
  var x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2;
  mouse('mousemove', x, y); mouse('mousedown', x, y); mouse('mouseup', x, y);
  H.frame(16);
  return true;
}
function texts(re) { return (H.texts || []).filter(function (x) { return re.test(x); }); }
function said(re) {
  var log = (G.msgLog || []).map(function (l) { return String(l.text); });
  if (G.message) log.push(String(G.message));
  return log.some(function (x) { return re.test(x); });
}
var errors = [], realError = console.error;
console.error = function () {
  errors.push(Array.prototype.map.call(arguments, function (a) { return String((a && a.stack) || a); }).join(' '));
};
function env() { return { sys: G.sys, t: G.t, now: 0, deskAtHand: function () { return global.Screens.fleetAtHand(); } }; }
function card() { return T.card(G, env()); }
function holds(step, n) { frames(n || 30); return G.tutorial.step === step; }

/* A new career, as H.start leaves it but with him still on the channel. */
G.newGame('kawartha'); H.frame(); G.title = null; G.menu = null; G.panel = 0; G.paused = false;
var tut = G.tutorial;
check('a new career has him on the channel', !!tut && tut.step === 'hello');
var home = G.ship.docked;

console.log('\n1. the lessons end, the ship is chosen, the Patience comes round');
T.press(G, 'end', { now: 1 }); T.press(G, 'end', { now: 2 });
frames(3);
check('the ship picker is up', !!G.menu && G.menu.page === 'startpick', G.menu && G.menu.page);
G.menu.sel = global.Start.DIFFICULTIES.indexOf('hard');
H.key('Enter'); H.key('Enter'); frames(3);            // and the suggested war rules
check('keeping the Talon closes it', !G.menu && !G.startPending && G.ship.hullId === 'talon', G.menu && G.menu.page);
var pat = Fleet.byId(G, 'fs-halloway');
check('and the Patience is on the next clamp', !!pat && tut.given && tut.step === 'handover' && Fleet.berthedWithYou(G, pat));
check('with nobody aboard her', pat && !(pat.crew || []).length);
check('so she cannot be told to follow yet, and says why', pat && /nobody is aboard/.test(Wing.canFollow(G, pat, G.sys, G.t).why),
      pat && Wing.canFollow(G, pat, G.sys, G.t).why);

console.log('\n2. aboard her, by the yard\'s FLEET tab');
H.key('F5'); frames(2);
check('F5 at a dock has the ship\'s FLEET tab and no yard', texts(/^CREW$/).length === 0 && texts(/^FLEET$/).length === 1, texts(/^FLEET$/).length + ' FLEET');
check('he sends you to the yard by its key', /^B → the yard's FLEET tab/.test(card().goal), card().goal);
H.key('b'); frames(2);
check('B opens the yard\'s window at a dock', !!G.yard && texts(/^CREW$/).length === 1 && texts(/^FLEET$/).length >= 1, texts(/^FLEET$/).length + ' FLEET');
check('the yard\'s FLEET tab takes a click', clickText(/^FLEET$/, true) && G.yardTab === 'fleet', G.yardTab);
check('TAKE COMMAND · keep is on it', clickText(/TAKE COMMAND  ·  keep the /));
check('and you have the Patience', G.ship.hullId === 'trader' && G.ship.shipName === 'Patience' && !Fleet.byId(G, 'fs-halloway'), G.ship.hullId);
frames(2);
check('which passes HANDOVER to HANDS', tut.step === 'hands', tut.step);
var talon = (G.fleet || []).filter(function (r) { return r.hullId === 'talon'; })[0];
check('the Talon stays on the clamp, yours', !!talon && Fleet.berthedWithYou(G, talon));

console.log('\n3. her pilot, from the hall');
check('HANDS holds', holds('hands'));
check('the yard\'s CREW tab takes a click', clickText(/^CREW$/) && G.yardTab === 'crew', G.yardTab);
H.frame(16);
check('her last two are at the top of it', texts(/^THEY CAME WITH THE SHIP/).length === 1, texts(/CAME WITH/)[0]);
/* It said "two days" for every offer; his are for the month he paid. */
check('and the hall says how long they will wait: his month, not two days', texts(/would stay on  ·  30 days/).length === 1, texts(/would stay on/)[0]);
var offer = Crew.offerAt(G, G.sys.byId[G.ship.docked], G.t);
var pil = offer.filter(function (p) { return p.role === 'pilot'; })[0];
check('one of them a pilot, whom he names', !!pil && card().words.indexOf(pil.name) >= 0, pil && pil.name);
var cr0 = G.ship.credits, fee = pil ? Crew.signingFee(pil) : 0;
check('a new captain can pay her', fee > 0 && fee <= cr0, fee + ' of ' + cr0);
check('her row takes a click', !!pil && clickText(new RegExp('^\\s*' + pil.name + '  —  ' + fee + ' cr')));
check('she signs on to the Patience, for her fee', (G.ship.crew || []).some(function (p) { return p.id === pil.id; }) && G.ship.credits === cr0 - fee,
      (cr0 - G.ship.credits) + ' cr');
frames(2);
check('which passes HANDS to SECOND', tut.step === 'second', tut.step);

console.log('\n4. back across, and she stays crewed');
check('SECOND holds', holds('second'));
check('he says which ship', card().goal.indexOf(talon.name) > 0, card().goal);
clickText(/^FLEET$/, true);
check('TAKE COMMAND · keep, of the Talon', clickText(/TAKE COMMAND  ·  keep the /));
check('and you are back in her', G.ship.hullId === 'talon');
pat = (G.fleet || []).filter(function (r) { return r.hullId === 'trader'; })[0];
check('the Patience is on the clamp with her pilot aboard', !!pat && Fleet.berthedWithYou(G, pat) && Fleet.pilotOf(pat) && Fleet.pilotOf(pat).id === pil.id);
frames(2);
check('which passes SECOND to FOLLOW', tut.step === 'follow', tut.step);

console.log('\n5. Follow me, from the ship\'s own FLEET tab');
check('(the yard\'s window is still up, and has the keyboard)', !!G.yard);
H.key('Escape'); H.frame(16);
check('Esc closes it, back to the F5 page behind it', !G.yard && G.panel > 0, 'panel ' + G.panel);
check('FOLLOW holds', holds('follow'));
check('the card says she can', card().progress === 'the Patience can follow you', card().progress);
for (var tb = 0; tb < 10 && G.shipTab !== 'fleet'; tb++) { H.key('Tab'); H.frame(16); }
check('Tab steps along to FLEET', G.shipTab === 'fleet', G.shipTab);
check('a Talon\'s tab is the fleet desk, and the card gives the desk\'s keys', global.Screens.fleetAtHand() && /Enter again on FOLLOW ME/.test(card().goal), card().goal);
/* ↑↓ to her: the desk's cursor, wherever it starts. */
var FD = global.FleetDesk;
for (var up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowDown'); H.frame(16); }
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowUp'); H.frame(16); }
check('↑↓ picks her', FD.ui(G).ship === pat.id, FD.ui(G).ship);
H.key('Enter'); H.keyup('Enter'); H.frame(16);
check('Enter opens her orders, and not yet the order', !pat.follow);
H.key('Enter'); H.keyup('Enter'); H.frame(16);
check('Enter again is Follow me', !!pat.follow, G.message);
check('and her row says she lifts when you do', texts(/following: she lifts when you do/).length >= 1);
frames(2);
check('which passes FOLLOW to WING', tut.step === 'wing', tut.step);

console.log('\n6. she lifts when you do');
check('WING holds on the clamp', holds('wing') && /ready to lift/.test(card().progress), card().progress);
H.key('F5'); frames(2);
H.key('u'); H.keyup('u');
var n = 0;
while ((G.ship.docked || G.ship.arrival) && n++ < 3000) H.frame(50);
check('U lets go of the clamp', !G.ship.docked && !G.ship.arrival, n + ' frames');
/* Straight out through the doors on the drive, as he taught. */
H.key('w'); n = 0;
while (Sim.insideStation && Sim.insideStation(G.ship.pos, G.sys, G.t) && n++ < 2400) H.frame(50);
H.keyup('w'); H.key('x'); H.keyup('x');
check('and you are out of her hull', !(Sim.insideStation && Sim.insideStation(G.ship.pos, G.sys, G.t)), n + ' frames');
n = 0;
while (!(pat.follow && pat.follow.live) && n++ < 1200) H.frame(50);
var sp = Wing.specOf(G.sys, pat);
check('the Patience lifts and is a ship in the sky', !!sp && !!sp.live && pat.follow.live === true, n + ' frames');
frames(2);
check('which passes WING to FORMATION', tut.step === 'formation', tut.step);
function off() { var q = Wing.specOf(G.sys, pat); return q ? Wing.outOfPlaceKm(G, q) : NaN; }
n = 0;
while (!(off() < 0.3) && n++ < 20 * 240) H.frame(50);
check('and she finds her place astern', off() < 0.3, off().toFixed(2) + ' km out after ' + (n / 20).toFixed(0) + ' s');
var slot0 = Wing.formation(G);
check('astern, 2 km off, as he said', slot0.id === 'astern' && Math.abs(slot0.keepKm - 2) < 1e-9, slot0.id + ' ' + slot0.keepKm);

console.log('\n7. the formation, and the keep-off');
check('FORMATION holds', holds('formation'));
H.key('F5'); frames(2);
for (tb = 0; tb < 10 && G.shipTab !== 'fleet'; tb++) { H.key('Tab'); H.frame(16); }
H.key('ArrowUp', true); H.keyup('ArrowUp'); H.frame(16);
check('Shift+↑ widens the keep-off', Math.abs(Wing.formation(G).keepKm - 2.1) < 1e-9, Wing.formation(G).keepKm);
frames(2);
check('which passes FORMATION to HOLD', tut.step === 'hold', tut.step);
/* And the other half of it, through the desk's own rows. */
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowDown'); H.frame(16); }
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowUp'); H.frame(16); }
check('a FORMATION row takes a click', clickText(/^\( \) Above$/) || clickText(/Above/), texts(/Above/)[0]);
check('and the wing takes it', Wing.formation(G).id === 'above', Wing.formation(G).id);
H.key('F5'); frames(2);
n = 0;
while (!(off() < 0.3) && n++ < 20 * 240) H.frame(50);
check('she flies to the new place and holds it', off() < 0.3, off().toFixed(2) + ' km out after ' + (n / 20).toFixed(0) + ' s');
var q = Wing.specOf(G.sys, pat);
var rel = q ? V.sub(q.live.pos, G.ship.pos) : null;
check('which is above you, 2.1 km', !!rel && Math.abs(V.len(rel) - 2.1) < 0.35 && V.dot(V.norm(rel), G.ship.up) > 0.9,
      rel ? V.len(rel).toFixed(2) + ' km, ' + V.dot(V.norm(rel), G.ship.up).toFixed(2) + ' along up' : '');

console.log('\n8. Hold');
check('HOLD holds while she follows', holds('hold'));
H.key('F5'); frames(2);
for (tb = 0; tb < 10 && G.shipTab !== 'fleet'; tb++) { H.key('Tab'); H.frame(16); }
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowDown'); H.frame(16); }
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowUp'); H.frame(16); }
H.key('Backspace'); H.keyup('Backspace'); H.frame(16);
check('Backspace is Hold', !pat.follow, G.message);
check('she takes station off the nearest body, and is no longer in the sky', !!pat.orbit && !Wing.specOf(G.sys, pat), JSON.stringify(pat.orbit));
check('and the book says where', /orbit|lying off/.test(Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === pat.id; })[0].where),
      Fleet.overview(G, G.sys, G.t).ships.filter(function (r) { return r.id === pat.id; })[0].where);
frames(2);
check('which passes HOLD to his last card', tut.step === 'muster' && !tut.done, tut.step);
H.key('F5'); frames(2);
check('his last card has CLOSE', card().buttons[0].id === 'close');
check('and CLOSE takes a click', clickText(/^CLOSE$/) && tut.done === true, String(tut.done));
frames(2);
check('the card is gone', card() === null && texts(/CAPTAIN OREN HALLOWAY/).length === 0);

console.log('\n9. and the orders go on working after him');
H.key('F5'); frames(2);
for (tb = 0; tb < 10 && G.shipTab !== 'fleet'; tb++) { H.key('Tab'); H.frame(16); }
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowDown'); H.frame(16); }
for (up = 0; up < 6 && FD.ui(G).ship !== pat.id; up++) { H.key('ArrowUp'); H.frame(16); }
H.key('Enter'); H.keyup('Enter'); H.frame(16);
H.key('Enter'); H.keyup('Enter'); H.frame(16);
check('Follow me again, from the orbit she held in', !!pat.follow, G.message);
H.key('F5'); frames(2);
n = 0;
while (!(pat.follow && pat.follow.live && off() < 0.3) && n++ < 20 * 300) H.frame(50);
check('she comes back to her place', !!pat.follow && pat.follow.live && off() < 0.3, off().toFixed(2) + ' km out after ' + (n / 20).toFixed(0) + ' s');
/* Dock, and she berths with you. */
Sim.dockShip(G.ship, G.sys.byId[home], G.sys, G.t);
n = 0;
while (pat.follow && pat.follow.live && n++ < 20 * 300) H.frame(50);
check('dock, and she flies in and berths with you', !!pat.follow && !pat.follow.live && Fleet.berthedWithYou(G, pat),
      'after ' + (n / 20).toFixed(0) + ' s, at ' + pat.port);
check('nothing was thrown on the way', errors.length === 0, errors.length ? errors[0].slice(0, 400) : '');

console.error = realError;
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
