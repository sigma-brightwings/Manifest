/* boardtube.test.js - the boarding tube, worked by the pilot (2026-12-25).
 *
 *     node test/boardtube.test.js
 *
 * Astra decided the pilot needs a way to control the docking tube that
 * carries crew from one ship to another during boarding. What this holds:
 *   - the tube itself (tube.js): out, sealed, full of air, and back the
 *     other way, stopped or turned round anywhere, never air in it unsealed
 *     and never moving while sealed;
 *   - the same tube joins a ship to a station: nothing in it asks whose;
 *   - in the whole game, through the real keys: she runs it out herself;
 *     Shift+U and U stop it, turn it and send it on; bringing it in keeps her
 *     alongside, and letting her go is a press of its own;
 *   - no key press strands anybody: not with you aboard her, not with your
 *     hatch open on it, not on a held key, and no hatch opens on a tube with
 *     no air in it;
 *   - she runs, or loses her drive, or is gone: you are back in your own
 *     ship, on your feet if you were on them;
 *   - a tube torn loose is remembered.
 */
'use strict';
var H = require('./headless-boot.js');
H.lazy = true;   // frames nobody reads are not drawn: measured for this file, see headless-boot.js (2026-12-29)
var G = H.G, V = global.V, Sim = global.Sim, BD = global.Boarding, BT = global.BoardTube, AL = global.Airlock;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}

console.log('--- the tube by itself ---');
function run(r, secs, ctx, seen) {
  var evs = [];
  for (var i = 0; i < Math.round(secs / 0.05); i++) {
    var ev = BT.step(r, 0.05, ctx);
    if (ev) evs.push(ev);
    if (seen) seen(r);
  }
  return evs;
}
var bad = [];
function lawful(r) {
  if (r.air > 0 && r.latch < 1) bad.push('air in it unsealed');
  if (r.latch > 0 && r.run < 1) bad.push('sealed to nothing');
}
var r = BT.make(), full = BT.RUN_S + BT.LATCH_S + BT.AIR_S;
var evs = run(r, full + 0.5, null, lawful);
check('it runs out, seals and fills by itself', BT.open(r) && evs.join() === 'touch,open', evs.join() + ' in ' + full + ' s');
check('and stays open', run(r, 30, null, lawful).length === 0 && BT.open(r));
check('nothing more to send out', !BT.command(r, 'out').ok && BT.words(r).out === null);
check('U starts it in', BT.command(r, 'in').ok && r.dir === -1);
check('at once it is no longer open', (run(r, 0.05), !BT.open(r)));
evs = run(r, full + 0.5, null, lawful);
check('air out first, then the seal, then the tube', evs.join() === 'empty,free,stowed' && BT.stowed(r), evs.join());
check('in, U asks to part company and moves nothing', BT.command(r, 'in').castOff === true && r.run === 0 && r.dir === 0);
BT.command(r, 'out'); run(r, 2);
var at = r.run;
check('the same key stops it part-way', BT.command(r, 'out').ok && r.dir === 0 && (run(r, 5), r.run === at), (at * 100).toFixed(0) + '%');
check('stopped, both ways are offered', BT.words(r).out === 'send it out' && BT.words(r)['in'] === 'bring it in', BT.words(r).state);
BT.command(r, 'out'); run(r, 1); BT.command(r, 'in');
check('the other key turns it round without stopping', r.dir === -1);
BT.command(r, 'in');
check('and pressed again stops it', r.dir === 0 && BT.phase(r) === 'stopped');
/* Every state it can be in, pressed at random: nothing unlawful, and it
 * always comes back to open or stowed when told to. */
var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
for (var n = 0; n < 4000; n++) { BT.command(r, rnd() < 0.5 ? 'out' : 'in'); run(r, rnd() * 3, null, lawful); }
r.dir = 1; run(r, full + 1, null, lawful);
check('four thousand presses at random: never air unsealed, never sealed to nothing', bad.length === 0 && BT.open(r), bad.slice(0, 2).join());
check('nobody is left at the far end: refused, and it does not move', !BT.command(r, 'in', { inside: true }).ok && BT.open(r), BT.command(r, 'in', { inside: true }).why);
check('nor with a hatch open on it', !BT.command(r, 'in', { hatchOpen: true }).ok && BT.open(r), BT.command(r, 'in', { hatchOpen: true }).why);
BT.command(r, 'in'); run(r, 5, { clear: false });
check('the air stays in while a hatch is still open', r.air === 1 && BT.words(r).phase === 'waiting', BT.words(r).state);
run(r, 1, { clear: true });
check('and goes when it has shut', r.air < 1);
check('the other side can refuse to have it out', !BT.command(BT.make({ dir: 0 }), 'out', { refused: 'no' }).ok);
check('a long frame moves it no further than a tenth of a second', (function () { var q = BT.make(); BT.step(q, 30); return q.run <= 0.1 / BT.RUN_S + 1e-9; })());

console.log('--- where it lies, and the look of it ---');
var berth = BT.make({ runS: 12 });          // a station's: its own time, its own hatch
var ln = BT.line([0.04, 0.01, 0], [0, 0.002, 0.01], -0.02);
check('side by side it passes under both', ln.length === 4 && ln[1][1] === -0.02 && ln[2][1] === -0.02 && ln[3][0] === 0);
check('straight with nothing to pass under', BT.line([0, -0.01, 0], [0, 0, 0]).length === 2);
run(berth, 6);
var half = BT.mesh(berth, ln), same = BT.mesh(berth, ln);
check('a longer run takes its own time', Math.abs(berth.run - 0.5) < 0.01, berth.run.toFixed(2));
check('drawn as far as it is out, and kept while it is still', half && half === same && half.f.length === half.c.length && half.v.every(function (v) { return v.every(isFinite); }), half.f.length + ' triangles');
run(berth, 20);
var whole = BT.mesh(berth, ln), reach = Math.min.apply(null, whole.v.map(function (v) { return Math.hypot(v[0], v[1] - 2, v[2] - 10); }));
check('open, it is at the hatch and its collar is green', whole.f.length > half.f.length && reach < 1.3 && whole.c[whole.c.length - 1] === BT.LAMP.green, reach.toFixed(2) + ' m');

/* ---- in the whole game ---------------------------------------------------- */
function key(k, o) {
  o = o || {};
  H.listeners.keydown.forEach(function (f) { f({ key: o.shift ? k.toUpperCase() : k, code: o.code || '', repeat: !!o.repeat, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); });
  if (!o.held) H.keyup(k);
}
function said(re) { return re.test(String(G.message || '')); }
function frames(secs) { for (var i = 0; i < Math.round(secs / 0.05); i++) H.frame(50); }
function until(fn, secs) { for (var i = 0; i < secs / 0.05; i++) { if (fn()) return true; H.frame(50); } return !!fn(); }
var her = null;
/* A trader in flight, and you 6 km off her at her speed. */
function meet() {
  H.start('kawartha'); G.tutorial = null; G.aboard = null; G.walk = null; G.message = '';
  her = null;
  var stars = G.galaxy.stars.slice().sort(function (a, b) { return global.Galaxy.distance3(a, G.here) - global.Galaxy.distance3(b, G.here); });
  for (var i = 0; i < 30 && !her; i++) {
    if (stars[i].id !== G.here.id) G.enterSystem(stars[i], { fresh: true });
    her = Sim.shipsAll(G.sys, G.t).filter(function (s) {
      return s.route && !s.hostile && !s.adrift && s.phase !== 'moored' && !BD.NEVER[s.cls] && /hauler|freighter|trade|tanker|liner|shuttle/.test(s.cls || '') &&
             BD.willing(G, G.sys, G.t, s).ok;
    })[0] || null;
  }
  var s = G.ship;
  s.docked = null; s.dockedAt = null; s.dockOffset = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.airlock = null; s.tether = null; s.pos = V.add(her.pos, { x: 3, y: 2, z: 1 }); s.vel = V.clone(her.vel);
  s.throttle = 0; s.thrust = V.zero(); G.panel = 0; G.viewMode = 'cockpit'; G.warpIndex = 0; G.title = null; G.menu = null;
  var a = BD.join(G, G.sys, G.t, BD.herState(G.sys, G.t, her.route.id));
  if (!a.ok) throw new Error('she would not come: ' + a.why);
  return a;
}
function rig() { return G.ship.tether && G.ship.tether.rig; }
function alongside() { meet(); return until(function () { return G.ship.tether && G.ship.tether.joined; }, 240); }
function lockItems() { var p = G.walk.plan.ship && G.walk.plan.ship.decks ? G.walk.plan.ship.decks.main : G.walk.plan; G.walk.plan = p; return p.items; }
function item(kind) { return lockItems().filter(function (it) { return it.kind === kind; })[0]; }
function toLock() {
  key(';', { code: 'Semicolon' }); H.frame(16);
  lockItems();
  var room = G.walk.plan.rooms.filter(function (q) { return q.kind === 'airlock'; })[0];
  G.walk.x = (room.x0 + room.x1) / 2; G.walk.z = room.z1 - 0.4;
}
function press(kind) { G.walk.near = item(kind); key('e'); }
/* The seat to her airlock, by your own feet as the keys have it. */
function cross() {
  toLock(); press('hatch');
  until(function () { return AL.state(G.ship).side === 'out' && AL.state(G.ship).hatch > 0; }, 20);
  press('ramp'); H.frame(16);
}

console.log('--- she comes alongside and runs it out ---');
G.message = ''; H.start('kawartha'); key('u', { shift: true });
check('with no ship alongside Shift+U undocks nothing and says how to get one', !!G.ship.docked && said(/F4/), G.message);
check('she comes alongside', alongside(), her.name + ', ' + her.cls);
H.frame(50);
check('and her tube is running out by itself', rig() && rig().dir === 1 && rig().run > 0 && said(/running out/), G.message);
check('its panel is up, with both keys on it', H.texts.some(function (t) { return t === 'BOARDING TUBE'; }) &&
      H.texts.some(function (t) { return /▶ Shift\+U +STOP/.test(t); }) && H.texts.some(function (t) { return /◀ U +BRING IT IN/.test(t); }));
frames(2);
key('u', { shift: true }); at = rig().run; frames(2);
check('Shift+U stops it', rig().run === at && at < 1 && at > 0, G.message);
key('u', { shift: true, repeat: true, held: true });
check('a held key is one press', rig().dir === 0);
key('u', { shift: true });
check('and sends it on until it is open', until(function () { return BT.open(rig()); }, 15) && said(/open/), G.message);

console.log('--- bringing it in, and letting her go, are two things ---');
key('u');
check('U starts it in, and she stays', rig().dir === -1 && !!G.ship.tether, G.message);
key('u', { shift: true });
check('taken by mistake, Shift+U puts it back', until(function () { return BT.open(rig()); }, 15));
key('u');
check('in on its drum, she is still alongside', until(function () { return BT.stowed(rig()); }, 15) && !!G.ship.tether, G.message);
frames(1);
var gap0 = V.dist(G.ship.pos, BD.herState(G.sys, G.t, her.route.id).pos);
G.keys.w = true; H.frame(50); check('leaning on the drive says what holds you', said(/U lets her go/), G.message); G.keys.w = false;
frames(3);
check('and she has not drifted off', Math.abs(V.dist(G.ship.pos, BD.herState(G.sys, G.t, her.route.id).pos) - gap0) < 1e-6, (gap0 * 1000).toFixed(1) + ' m');
key('u', { shift: true }); frames(1);
check('sent out a second time', rig().dir === 1 && rig().run > 0);
key('u'); until(function () { return BT.stowed(rig()); }, 15); key('u');
check('U with it in lets her go', !G.ship.tether && said(/back to her lane/), G.message);

alongside(); until(function () { return BT.open(rig()); }, 15);
var rows = channel();
check('F4 has them too: bring it in, or let her go', rows.indexOf('Bring the tube in') >= 0 && rows.indexOf('Let her go') >= 0, rows.filter(function (t) { return /tube|Let her go/.test(t); }).join(' | '));
G.panel = 3; H.frame(16); H.frame(16);
var lg = G.hotspots.filter(function (q) { return /Let her go/.test(q.hint || ''); })[0];
if (lg) lg.fn();
G.panel = 0;
check('let go there with the tube out, it comes in first and then she goes', !!lg && !!G.ship.tether && rig().dir === -1 && until(function () { return !G.ship.tether; }, 15), G.message);

console.log('--- on foot ---');
alongside(); toLock();
check('your hatch stays shut on a tube that is not open', (press('hatch'), AL.state(G.ship).side === 'in' && !AL.state(G.ship).cycle && said(/not open yet/)), G.message);
key('u', { shift: true });
check('the same keys work it from your airlock', rig().dir === 0 && !!G.walk, G.message);
H.frame(16);
var lock = { x: G.walk.x, z: G.walk.z }, seat = G.walk.plan.ship && G.walk.plan.ship.decks ? null : G.walk.plan.spawn;
if (seat) {
  G.walk.x = seat.x; G.walk.z = seat.z; key('u');
  check('but not from the rest of the ship', rig().dir === 0 && said(/from your airlock/), G.message);
  G.walk.x = lock.x; G.walk.z = lock.z;
}
key('u', { shift: true }); until(function () { return BT.open(rig()); }, 15);
press('hatch'); until(function () { return AL.state(G.ship).hatch > 0; }, 20);
key('u'); check('with your hatch open on it, U is refused', BT.open(rig()) && said(/cycle the airlock in/), G.message);
press('ramp'); H.frame(16);
check('down it and aboard her', !!G.aboard && G.aboard.how === 'tube', G.message);
key('u'); key('u', { held: true }); frames(3); H.keyup('u');
check('aboard her, no press and no holding moves it', BT.open(rig()) && !!G.aboard && !!G.ship.tether, G.message);
/* Her channel on F4: the same controls, dead while you are over there. */
function channel() {
  G.commsSel = global.Screens.commsContacts().map(function (q) { return q.name; }).indexOf(G.ship.tether.name);
  G.panel = 3; H.frame(16); H.frame(16);
  var t = H.texts.slice(); G.panel = 0;
  return t;
}
var over = channel();
check('her channel on F4 says why its rows are dead', over.filter(function (t) { return t === 'you are aboard her'; }).length === 3, over.filter(function (t) { return /tube|Let her go/.test(t); }).join(' | '));
AL.state(G.aboard.ship).side = 'out'; AL.state(G.aboard.ship).hatch = 1;
press('ramp'); H.frame(16);
check('and back down it into your own airlock', !G.aboard && !!G.walk && !!G.ship.tether, G.message);
press('hatch'); until(function () { return AL.state(G.ship).side === 'in'; }, 20);
key('u'); check('cycled in, U brings it in', rig().dir === -1, G.message);
until(function () { return BT.stowed(rig()); }, 15); key('u'); H.frame(50); H.frame(50);
check('let go from the airlock, you are still on your feet in your ship', !G.ship.tether && !!G.walk && !!G.walk.underway, G.message);

console.log('--- she goes ---');
alongside(); until(function () { return BT.open(rig()); }, 15); cross();
check('aboard her again', !!G.aboard);
BD.specOf(G.sys, G.ship.tether.key).mode = 'breakoff'; H.frame(50); H.frame(50);
check('she runs with you aboard: back in your own airlock, on your feet', !G.aboard && !G.ship.tether && !!G.walk && G.walk.ship && G.walk.underway && AL.state(G.ship).hatch === 0, G.message);
alongside(); until(function () { return BT.open(rig()); }, 15);
var sp = BD.specOf(G.sys, G.ship.tether.key); sp.mode = 'disabled'; sp.disabled = 'drive'; H.frame(50);
check('she loses her drive: it parts, and says why', !G.ship.tether && !G.walk && said(/lost her drive/), G.message);
alongside(); until(function () { return BT.open(rig()); }, 15); cross();
BD.specOf(G.sys, G.ship.tether.key).dead = true; G.sys._ships = null; H.frame(50); H.frame(50);
check('she is gone altogether: the same', !G.aboard && !G.ship.tether && !!G.walk && G.walk.underway, G.message);
alongside(); key('u'); until(function () { return BT.stowed(rig()); }, 15);
G.ship.tether.idle = BD.GIVE_UP_S; H.frame(50);
check('left with it in, she does not wait for ever', !G.ship.tether && said(/waited long enough/), G.message);

console.log('--- she has thought better of it ---');
alongside(); key('u'); until(function () { return BT.stowed(rig()); }, 15);
var op = global.Captains.opinion; global.Captains.opinion = function () { return { score: -5, band: 'angry' }; };
key('u', { shift: true }); global.Captains.opinion = op;
check('she will not run it out again, and says so', !G.ship.tether && said(/Not a chance/), G.message);

console.log('--- breaking away ---');
alongside(); until(function () { return BT.open(rig()); }, 15);
var liveHer = BD.herState(G.sys, G.t, her.route.id), before = (global.Captains.opinion(G, G.sys, liveHer) || {}).score;
key('u', { held: true }); frames(1);
check('a second of U is only the tube coming in', !!G.ship.tether && rig().dir === -1);
check('and the glass shows it counting', G.ship.tether.held > 0.8, G.ship.tether.held.toFixed(2) + ' s');
frames(1.2); H.keyup('u');
check('two seconds tears you loose', !G.ship.tether && said(/tear loose/), G.message);
var after = (global.Captains.opinion(G, G.sys, liveHer) || {}).score;
check('and her master thinks the less of you', after < before, before + ' -> ' + after);

console.log('--- she is still coming ---');
meet(); key('u', { shift: true });
check('Shift+U waits for her', !!G.ship.tether && said(/still coming/), G.message);
key('u'); check('U calls her off', !G.ship.tether && said(/Called off/), G.message);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
