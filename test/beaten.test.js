/* beaten.test.js - a ship that has given up, or been shot dead in space,
 * stays that way (2026-12-26).
 *
 *     node test/beaten.test.js
 *
 * Five things that went wrong with one, each played in the whole game:
 *   - one more shot landing as she gave up set her fighting again;
 *   - a raider that had given up, or lost her drive, came back to rob you if
 *     you went out of range or docked and then met her again;
 *   - a ship with her drive shot out said yes to coming alongside, and
 *     never came;
 *   - the contacts panel called her "fleeing" or "closing", and has to say so
 *     when a ship lying there with no drive is shooting at you;
 *   - "the The Splinter", for a raider whose name already begins with it.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, BD = global.Boarding, Cb = global.Combat;
var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); }
}
var hooks = { say: function (m) { G.message = m; } };
function key(k, o) {
  o = o || {};
  H.listeners.keydown.forEach(function (f) { f({ key: o.shift ? k.toUpperCase() : k, code: o.code || '', repeat: false, shiftKey: !!o.shift, preventDefault: function () {}, stopPropagation: function () {} }); });
  if (!o.held) H.keyup(k);
}
function said(re) { return re.test(String(G.message || '')); }
function frames(secs) { for (var i = 0; i < Math.round(secs / 0.05); i++) H.frame(50); }

/* You, 6 km off her, she adrift in the same orbit at `drift` km/s past you.
 * `kind`: 'trader' (off her lane) or 'pirate' (no lane, no route). */
var her = null;
function meet(kind, how, by, drift) {
  H.start('kawartha'); G.tutorial = null; G.aboard = null; G.walk = null; G.eva = null; G.message = '';
  var s = G.ship, stars = G.galaxy.stars.slice().sort(function (a, b) { return global.Galaxy.distance3(a, G.here) - global.Galaxy.distance3(b, G.here); });
  her = null;
  for (var i = 0; i < 40 && !her; i++) {
    if (stars[i].id !== G.here.id) G.enterSystem(stars[i], { fresh: true });
    if (kind === 'pirate') her = (G.sys.patrols || []).filter(function (p) { return p.kind === 'pirate' && !p.dead; })[0] || null;
    else {
      var t = Sim.shipsAll(G.sys, G.t).filter(function (q) { return q.route && !q.hostile && !q.adrift && q.phase !== 'moored' && !BD.NEVER[q.cls] && /hauler|freighter|liner/.test(q.cls || ''); })[0];
      her = t ? Cb.liftTrader(G.sys, t, G.t) : null;
    }
  }
  /* Nobody else about, unless a test puts them there. */
  G.sys.patrols = [her];
  s.docked = null; s.dockedAt = null; s.dockOffset = null; s.landed = false; s.landedOn = null; s.landedAt = null;
  s.airlock = null; s.tether = null; s.throttle = 0; s.thrust = V.zero(); s.cargo = {}; s.gun = s.gun || 'pulse';
  G.panel = 0; G.viewMode = 'cockpit'; G.warpIndex = 0; G.title = null; G.menu = null; G.piracyMenu = null;
  if (!her.live) { s.pos = V.add(Sim.patrolState(her, G.sys, G.t).pos, { x: 3, y: 2, z: 1 }); s.vel = V.clone(Sim.patrolState(her, G.sys, G.t).vel); H.frame(50); }
  var L = her.live, star = Sim.bodyPosition(G.sys.root, G.sys, G.t);
  /* Out in the open, clear of every body, so that nothing is in the way. */
  L.pos = V.add(star, { x: 9e7, y: 4e7, z: 2e6 }); L.vel = { x: 0, y: 0, z: 0 };
  s.pos = V.add(L.pos, { x: 3, y: 5, z: 1 }); s.vel = V.add(L.vel, { x: drift || 0, y: 0, z: 0 });
  her.manifest = [{ cid: 'ores', qty: 40 }, { cid: 'medicine', qty: 12 }];
  her.hullHp = undefined;
  if (how) Cb.disableNpc(G.sys, G, her, how, G.t, hooks, by);
  G.sys._ships = null; H.frame(50); H.frame(50);
  return her;
}
/* The words of her channel on F4. */
function channel() {
  G.commsSel = global.Screens.commsContacts().map(function (q) { return q.name; }).indexOf(her.name);
  G.panel = 3; H.frame(16); H.frame(16);
  var t = H.texts.slice();
  G.panel = 0;
  return t;
}
function has(rows, re) { return rows.some(function (t) { return re.test(t); }); }
function shoot(dmg) { Cb.damageNpc(G.sys, G, her, dmg, G.t, hooks, null, V.add(her.live.pos, { x: 0, y: 1, z: 0 })); }
/* What the contacts panel says of her, on the cockpit's own screen. */
function panel() {
  H.frame(50); H.frame(16);
  var nm = her.name, t = H.texts.filter(function (q) { return /FIRING|fleeing|closing|breaking off|ATTACKING|HOLDING|surrendered|drive out|DRIVE OUT/i.test(q); });
  return t.join(' | ');
}
/* She sleeps, and you come back to where she is. */
function meetAgain() {
  her.live = null; her.mode = null;
  var rail = Sim.railState(her, G.sys, G.t);
  G.ship.pos = V.add(rail.pos, { x: 20, y: 0, z: 0 }); G.ship.vel = V.clone(rail.vel); G.sys._ships = null;
  frames(8);
  return !!her.live;
}

console.log('--- one more shot as she gives up ---');
[['trader', 'a trader'], ['pirate', 'a raider']].forEach(function (k) {
  meet(k[0], 'surrender'); shoot(1); H.frame(50);
  check(k[1] + ' hit once more as she gives up has still given up', her.surrendered && her.mode === 'disabled' && !her.hostileToPlayer && !her.defending, her.mode);
  /* A beam held on her for the four seconds after. */
  for (var i = 0; i < 40; i++) { shoot(0.05); H.frame(100); }
  check('and after a beam has stayed on her for four seconds', her.mode === 'disabled' && !her.hostileToPlayer && !her.defending, her.mode);
  frames(Cb.STRIKE_GRACE_S || 5); shoot(1);
  check('but fire on her later and she answers it, as she did', her.mode !== 'disabled', her.mode);
});

console.log('--- met again ---');
['surrender', 'drive'].forEach(function (why) {
  meet('pirate', why);
  check('a raider ' + (why === 'drive' ? 'whose drive you shot out' : 'that gave up') + ', met again later, does not come to rob you',
        meetAgain() && her.mode === 'disabled' && !her.demanding && her.live.disabled === why, her.mode);
});
meet('pirate', null); meetAgain();
check('one that has done neither still does', her.mode !== 'disabled' && her.mode !== null, her.mode);
meet('pirate', 'surrender');
var cop = { id: 'cop', name: 'Watch', kind: 'police', className: 'interceptor', size: 0.03, accel: 0.01, scanned: true, mode: 'shadow', modeSince: 0,
            live: { pos: V.add(G.ship.pos, { x: 200, y: 0, z: 0 }), vel: V.clone(G.ship.vel), fwd: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } } };
cop.live.spec = cop; cop.live.kind = 'police'; cop.live.name = 'Watch'; G.sys.patrols.push(cop); frames(2);
check('nor does a patrol coming by have her "breaking off"', her.mode === 'disabled', her.mode);

console.log('--- asked to come alongside ---');
(function () {
  meet('trader', 'drive'); her.live.hostile = false;
  /* A master who would have said yes. (One that has only cut her drive can
   * light it again and does come: test/surrendertube.test.js.) */
  var op = global.Captains.opinion; global.Captains.opinion = function () { return { score: 5, band: 'warm' }; };
  var r = BD.join(G, G.sys, G.t, her.live);
  global.Captains.opinion = op;
  check('with her drive shot out she says she cannot, and nobody waits for her', !r.ok && /suit/.test(r.why || '') && !G.ship.tether, r.why || r.line);
})();
meet('trader', 'drive'); her.live.hostile = false;
check('and her row on F4 says so before you ask', has(channel(), /her drive is out/));
meet('trader', null);
var op0 = global.Captains.opinion; global.Captains.opinion = function () { return { score: 5, band: 'warm' }; };
check('a ship that can come still does', BD.join(G, G.sys, G.t, her.live).ok && !!G.ship.tether); global.Captains.opinion = op0;

console.log('--- the contacts panel ---');
meet('trader', 'surrender'); var w = panel();
check('a trader that gave up "has surrendered"', /has surrendered/.test(w) && !/fleeing/.test(w), w);
meet('trader', 'drive'); w = panel();
check('one shot dead in space has her "drive out"', /drive out/.test(w) && !/fleeing/.test(w), w);
meet('pirate', 'surrender'); w = panel();
check('and a raider that gave up is not "closing"', /has surrendered/.test(w) && !/closing/.test(w), w);

/* She cannot move, but her guns can still be on you, and it has to say so. */
function gunsOn() {
  var s = G.ship, hull = s.hullHp, sh = s.shieldHp, n = 0;
  for (var i = 0; i < 20; i++) { G.beams = []; her.coolUntil = 0; Cb.updateNpcFire(G.sys, G, G.t, 0.05, hooks); n += G.beams.length; s.hullHp = hull; s.shieldHp = sh; }
  return n;
}
[['trader', 'surrender', 'drive cut'], ['pirate', 'surrender', 'drive cut'], ['trader', 'drive', 'drive out'], ['pirate', 'drive', 'drive out']].forEach(function (k) {
  meet(k[0], k[1]); her.disabledAt = G.t - 60;
  check('a ' + k[0] + ', ' + k[2] + ': no guns on you, and the panel says none', gunsOn() === 0 && !/FIRING/.test(panel()), panel());
  shoot(1); var at = V.clone(V.sub(her.live.pos, G.ship.pos)), n = gunsOn(), p = panel(); frames(3);
  check('fired on, she shoots back, and it says so', n > 0 && p.indexOf(k[2] + ', FIRING ON YOU') >= 0 && !/has surrendered|ATTACKING|fleeing/.test(p), n + ' shots   ' + p);
  check('from where she lies: she does not run or close', V.dist(at, V.sub(her.live.pos, G.ship.pos)) < 1e-3 && her.disabled === k[1], (V.dist(at, V.sub(her.live.pos, G.ship.pos)) * 1000).toFixed(2) + ' m in 3 s');
});

console.log('--- her name ---');
meet('pirate', 'surrender'); her.name = 'The Splinter';
function log() { return JSON.stringify(G.journal || G.ship.journal || {}); }
Cb.standoff(G.sys, G, G.t, her, 'pay', hooks);
G.ship.credits = 1e6; her.surrendered = false; her.yielded = false;
Cb.standoff(G.sys, G, G.t, her, 'pay', hooks);
for (var mn = 0; mn < 60; mn++) { her.yielded = false; her.repelledUntil = 0; Cb.standoff(G.sys, G, G.t + mn * 60, her, mn % 2 ? 'talk' : 'threaten', hooks); }
var said2 = log();
check('your log has "Paid The Splinter\'s crew"', /Paid The Splinter/.test(said2) && /(Faced down|Talked round) The Splinter/.test(said2) && /"The Splinter's crew threw/.test(said2));
check('and never "the The Splinter"', !/the The/i.test(said2), (said2.match(/[^"]*the The[^"]*/i) || [''])[0]);
meet('pirate', 'surrender'); her.name = her.live.name = 'The Splinter'; G.message = '';
G.ship.pos = V.add(her.live.pos, { x: 0.05, y: 0.05, z: 0 }); G.ship.vel = V.clone(her.live.vel);
G.eva = global.Eva.start({ pos: V.add(her.live.pos, { x: 0, y: -0.03, z: 0 }), vel: V.clone(her.live.vel), fwd: G.ship.fwd, up: G.ship.up });
H.frame(16);
if (G.eva && G.eva.tg) { G.eva.pos = V.clone(G.eva.tg.foot.world); G.eva.vel = V.clone(her.live.vel); key('e'); }
check('crossing to her in your suit, you are "Aboard The Splinter"', !!G.aboard && said(/^Aboard The Splinter/), G.message);
G.aboard = null; G.walk = null; G.eva = null;
var lines = []; var Arms = global.Arms;
G.ship.docked = G.sys.ports && G.sys.ports[0] ? G.sys.ports[0].id : 'x'; G.ship.arms = { held: { kind: 'ship', name: her.name, spec: her, mass: 10 } };
Arms.handIn(G, { say: function (m) { lines.push(m); } });
check('nor does the harbour that takes her off your arms', lines.length === 1 && / takes The Splinter /.test(lines[0]), lines[0]);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
