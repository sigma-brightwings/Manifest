/* wokenlock.test.js - a lock stays on the ship it was put on (2026-12-26).
 *
 *     node test/wokenlock.test.js
 *
 * Seen while filming 1.9.1: a missile fired at The Splinter put a second
 * Splinter in the contacts, "(undefined)", fleeing. A ship that wakes
 * (Sim wakeNpc) left her id behind on the rail, and a lock is kept by id.
 * So the lock fell off the frame she woke; one put on her after that
 * matched the first woken ship in the list, whichever that was; and the
 * missile, finding no patrol by that id, took her for a trader and lifted
 * a copy of her off the pirate - and chased the copy.
 *
 * Boots the real main.js and presses the real lock and missile keys.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, Combat = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
H.start(); G.tutorial = null;
for (var i = 0; i < 5; i++) H.frame(16);
var s = G.ship;
var pirate = (G.sys.patrols || []).filter(function (p) { return p.kind === 'pirate'; })[0];
var cop = (G.sys.patrols || []).filter(function (p) { return p.kind === 'police'; })[0];
check('the home system has a pirate and a cop to try it on', !!pirate && !!cop);

function key(k, code) {
  H.listeners.keydown.forEach(function (f) { f({ key: k, code: code || '', repeat: false, shiftKey: false, preventDefault: function () {}, stopPropagation: function () {} }); });
  H.keyup(k);
}
function stateOf(spec) { return Sim.shipsAll(G.sys, G.t).filter(function (x) { return x.spec === spec; })[0]; }
/* You, 8 km dead astern of her with her on the nose. */
function astern(at) {
  s.docked = null; s.dockedAt = null; s.dockOffset = null; s.tether = null;
  s.landed = false; s.landedOn = null; s.landedAt = null; s.crashed = false;
  s.fwd = V.clone(at.fwd); s.up = V.clone(at.up); s.right = V.clone(at.right);
  s.pos = V.addScaled(at.pos, at.fwd, -8); s.vel = V.clone(at.vel);
  G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.panel = 0; G.menu = null; G.aheadLast = null;
}
function named(name) { return G.sys.patrols.filter(function (p) { return p.name === name && !p.dead; }); }
function locked() { return G.navTarget ? G.navTarget.kind + ' ' + G.navTarget.id : 'nothing'; }

console.log('--- the lock is on before she wakes ---');
var rail = stateOf(pirate);
check('asleep, she answers to her id', !pirate.live && rail.id === pirate.id, rail.id);
G.navTarget = { kind: 'ship', id: rail.id };
astern(rail); H.frame(16);
check('she wakes', !!pirate.live);
check('awake, she answers to the same id', !!pirate.live && pirate.live.id === pirate.id, String(pirate.live && pirate.live.id));
H.frame(16);
check('and the lock is still on her', !!G.navTarget && G.navTarget.id === pirate.id, locked());

console.log('--- the lock is put on after ---');
G.navTarget = null; astern(pirate.live);
key('\\', 'Backslash');
check('the ship on the nose is the one locked', !!G.navTarget && G.navTarget.id === pirate.id, G.message + '  ' + locked());

console.log('--- and the missile goes after her, not a copy ---');
s.hullId = 'mule'; s.racks = { hawk: { id: 'hawk', n: 3, batch: null } }; s.missileId = null; Combat.syncRacks(s);
G.sys.missiles = []; G.hungSeeker = null;
key('PageUp', 'PageUp');
var m = (G.sys.missiles || []).filter(function (q) { return !q.atPlayer; })[0];
check('it leaves the rail', !!m, G.message);
check('her own hull is what it is chasing', !!m && m.target === pirate, m && m.target && m.target.id);
H.frame(16);
var rows = (G.encounter.active || []).filter(function (x) { return x.name === pirate.name; });
check('she is in the contacts once', rows.length === 1, rows.map(function (x) { return x.name + ' (' + x.className + ')'; }).join(', '));
check('and there is one of her in the system', named(pirate.name).length === 1);
check('nobody awake is an undefined', (G.encounter.active || []).every(function (x) { return !!x.className; }));

console.log('--- with two of them awake ---');
G.sys.missiles = [];
G.sys.patrols = G.sys.patrols.filter(function (p) { return p === pirate || !p.liftedFrom; });
G.sys._ships = null;
/* Each in turn: whichever came first in the list used to take the lock
 * meant for the other. */
cop.live = null; G.navTarget = null;
var there = stateOf(cop);
pirate.live.pos = V.addScaled(there.pos, there.right, 40); pirate.live.vel = V.clone(there.vel);
astern(there); G.sys._ships = null; H.frame(16);
check('both are awake', !!cop.live && !!pirate.live);
[cop, pirate].forEach(function (who) {
  G.navTarget = null; astern(who.live); G.sys._ships = null;
  key('\\', 'Backslash');
  var got = G.navTarget && Sim.shipsAll(G.sys, G.t).filter(function (x) { return x.id === G.navTarget.id; });
  check('a lock on ' + who.name + ' is on her and nobody else', !!got && got.length === 1 && got[0].spec === who,
        (got || []).map(function (x) { return x.name; }).join(', '));
});

console.log('--- a patrol is never lifted as a trader ---');
var before = G.sys.patrols.length;
check('asked to, it hands back the ship herself', Combat.liftTrader(G.sys, pirate.live, G.t) === pirate && G.sys.patrols.length === before);

console.log('--- and every ship on a rail answers to her own id ---');
var g = G.galaxy, seen = 0, off = [];
(g.stars || g.systems || []).slice(0, 40).forEach(function (star) {
  var sy = global.Gen.generateSystem(star.seed, global.Galaxy.systemOpts(g, star));
  Sim.shipsAll(sy, 0).forEach(function (x) {
    if (!x.spec) return;
    seen++;
    if (x.id !== x.spec.id) off.push(x.name + ' ' + x.id + '/' + x.spec.id);
  });
});
check('in forty systems', seen > 40 && !off.length, seen + ' ships' + (off.length ? ', ' + off.slice(0, 4).join(', ') : ''));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
