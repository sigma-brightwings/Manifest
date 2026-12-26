/* surrendertube.test.js - the boarding tube, to a ship that has surrendered
 * (2026-12-25).
 *
 *     node test/surrendertube.test.js
 *
 * Astra decided the tube should also reach a ship once she has surrendered;
 * until now one taken by force was reached by spacewalk only. What this
 * holds, in the whole game and through its own rows and keys:
 *   - only a ship that gave up to you: not one that has not surrendered, not
 *     one that gave up to somebody else, not one whose drive was shot out;
 *   - ordered alongside, a tumbling ship lights her drive, comes and runs the
 *     tube out, a raider with no lane as well as a trader with one;
 *   - aboard her by it her crew shift what you point at, down the tube into
 *     your hold, never more than fits, and nothing while it is not open;
 *   - fired on after she gave up, shot dead in space, destroyed: the tube
 *     parts and whoever was aboard her is back in their own airlock;
 *   - under somebody else's fire she stays, and it is yours to bring in;
 *   - let go, she stands off without turning into you and cuts her drive;
 *   - a save and a load leave nobody joined to anything;
 *   - crossing to her in a suit works as it did.
 */
'use strict';
var H = require('./headless-boot.js');
var G = H.G, V = global.V, Sim = global.Sim, BD = global.Boarding, BT = global.BoardTube, AL = global.Airlock, Cb = global.Combat;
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
function until(fn, secs) { for (var i = 0; i < secs / 0.05; i++) { if (fn()) return true; H.frame(50); } return !!fn(); }
function rig() { return G.ship.tether && G.ship.tether.rig; }
function open() { return until(function () { return BT.open(rig()); }, 15); }
function near(a, b, e) { return Math.abs(a - b) <= e; }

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
/* Her channel on F4: its words, and a row of it pressed. */
function channel(press) {
  G.commsSel = global.Screens.commsContacts().map(function (q) { return q.name; }).indexOf(her.name);
  G.panel = 3; H.frame(16); H.frame(16);
  var t = H.texts.slice(), row = press ? G.hotspots.filter(function (q) { return (q.hint || '').indexOf(press) >= 0; })[0] : null;
  if (row) row.fn();
  G.panel = 0;
  return press ? !!row : t;
}
function has(rows, re) { return rows.some(function (t) { return re.test(t); }); }
function joined(kind, drift) {
  meet(kind || 'trader', 'surrender', null, drift);
  G.t += Cb.STRIKE_GRACE_S + 1; her.disabledAt = G.t - Cb.STRIKE_GRACE_S - 1;
  if (!channel('Order her alongside')) return false;
  return until(function () { return G.ship.tether && G.ship.tether.joined; }, 400);
}
function lockItems() { var p = G.walk.plan.ship && G.walk.plan.ship.decks ? G.walk.plan.ship.decks.main : G.walk.plan; G.walk.plan = p; return p.items; }
function press(kind) { G.walk.near = lockItems().filter(function (it) { return it.kind === kind; })[0]; key('e'); }
function cross() {
  key(';', { code: 'Semicolon' }); H.frame(16); lockItems();
  var room = G.walk.plan.rooms.filter(function (q) { return q.kind === 'airlock'; })[0];
  G.walk.x = (room.x0 + room.x1) / 2; G.walk.z = room.z1 - 0.4;
  press('hatch'); until(function () { return AL.state(G.ship).side === 'out' && AL.state(G.ship).hatch > 0; }, 20);
  press('ramp'); H.frame(16);
  return !!G.aboard;
}
function home() { return !G.aboard && !G.ship.tether && !!G.walk && G.walk.ship && G.walk.underway && AL.state(G.ship).hatch === 0; }
function back() {
  AL.state(G.aboard.ship).side = 'out'; AL.state(G.aboard.ship).hatch = 1; press('ramp'); H.frame(16);
  press('hatch'); until(function () { return AL.state(G.ship).side === 'in'; }, 20);
}

console.log('--- who can be ordered alongside ---');
meet('trader', null);
check('a ship that has not surrendered is asked, not told', !has(channel(), /Order her alongside/) && !BD.struck(her));
meet('trader', 'drive');
var rows = channel();
check('nor one whose drive was shot out: her row says why', !has(rows, /Order her alongside/) && has(rows, /her drive is out/), rows.filter(function (t) { return /drive is out/.test(t); })[0]);
check('and asking her gets the same answer, not a yes she cannot keep', !BD.join(G, G.sys, G.t, her.live).ok && !G.ship.tether);
meet('trader', 'surrender', { name: 'Red Kestrel', id: 'rk', live: null });
check('one that gave up to somebody else is not yours', has(channel(), /gave up to Red Kestrel/) && !BD.join(G, G.sys, G.t, her.live).ok);
meet('trader', 'surrender'); her.adrift = true;
check('nor can one with an empty tank come', !BD.join(G, G.sys, G.t, her.live).ok, BD.willing(G, G.sys, G.t, her.live).why);
meet('trader', 'surrender'); G.ship.pos = V.add(her.live.pos, { x: 60, y: 0, z: 0 }); H.frame(50);
check('she is too far off at 60 km', !BD.join(G, G.sys, G.t, her.live).ok, BD.join(G, G.sys, G.t, her.live).why);

console.log('--- she comes ---');
meet('trader', 'surrender', null, 0.3);
var f0 = V.clone(her.live.fwd); frames(20);
check('given up, she coasts and turns', V.dist(f0, her.live.fwd) > 1e-3 && her.live.throttle === 0, 'by ' + (V.dist(f0, her.live.fwd) * 57.3).toFixed(1) + ' degrees in 20 s');
check('on F4 she is ordered, and answers', channel('Order her alongside') && !!G.ship.tether && G.ship.tether.struck && said(/lighting our drive/), G.message);
var v0 = V.clone(her.live.vel); H.frame(50);
check('she does not jump to your speed: she flies it', V.dist(v0, her.live.vel) < 0.03 && V.dist(her.live.vel, G.ship.vel) > 0.2, (V.dist(her.live.vel, G.ship.vel) * 1000).toFixed(0) + ' m/s between you');
check('and gets there', until(function () { return G.ship.tether && G.ship.tether.joined; }, 400), G.message);
check('her tube runs out and opens by itself', open(), G.message);
check('lying the way her slot lies, no longer turning', near(Math.abs(V.dot(her.live.up, G.ship.up)), 1, 1e-6) && near(V.dot(her.live.fwd, G.ship.fwd), 1, 1e-6));
key('u'); until(function () { return BT.stowed(rig()); }, 15);
G.ship.tether.idle = BD.GIVE_UP_S; frames(1);
check('U brings it in; she has no lane to be late for and waits', !!G.ship.tether && BT.stowed(rig()), G.message);
key('u', { shift: true });
check('and Shift+U sends it out again', open());

console.log('--- let go ---');
key('u'); until(function () { return BT.stowed(rig()); }, 15); key('u');
check('she stands off and says so', !G.ship.tether && !her.ordered && her.mode === 'disabled' && said(/cuts her drive again/), G.message);
var gap = V.dist(her.live.pos, G.ship.pos), f1 = V.clone(her.live.fwd), hit = 0;
for (var i = 0; i < 1100; i++) { H.frame(50); if (/hit|collid|impact/i.test(G.message || '')) hit++; }
var apart = V.dist(her.live.pos, G.ship.pos);
check('without turning into you', V.dist(f1, her.live.fwd) < 1e-9 && hit === 0);
check('and clear of you before she does', apart > gap + 0.045, (gap * 1000).toFixed(0) + ' -> ' + (apart * 1000).toFixed(0) + ' m');
frames(10);
check('then she coasts beside you, and turns again', V.dist(her.live.vel, G.ship.vel) < 1e-4 && V.dist(f1, her.live.fwd) > 1e-4 && !her.ease, (V.dist(her.live.vel, G.ship.vel) * 1e6).toFixed(0) + ' mm/s');
check('she can be ordered back', channel('Order her alongside') && until(function () { return G.ship.tether && G.ship.tether.joined; }, 200));

console.log('--- a raider, with no lane of her own ---');
check('a pirate that gave up comes too, with patrols about', (function () {
  meet('pirate', 'surrender'); her.disabledAt = G.t - 60;
  var cop = { id: 'cop', name: 'Watch', kind: 'police', className: 'interceptor', size: 0.03, accel: 0.01, scanned: true, mode: 'shadow', modeSince: 0,
              live: { pos: V.add(G.ship.pos, { x: 200, y: 0, z: 0 }), vel: V.clone(G.ship.vel), fwd: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } } };
  cop.live.spec = cop; cop.live.kind = 'police'; cop.live.name = 'Watch'; G.sys.patrols.push(cop);
  return channel('Order her alongside') && until(function () { return G.ship.tether && G.ship.tether.joined; }, 400);
})(), her && her.name + ': ' + G.message);
check('her tube opens', open()); check('and you can cross', cross() && G.aboard.how === 'tube' && G.aboard.struck === her, G.message);

console.log('--- aboard her: her crew carry ---');
check('joined to a trader that gave up', joined('trader') && open() && cross(), G.message);
var a = AL.state(G.aboard.ship); a.side = 'out';
press('hatch'); check('her inner door is not held against you', !!a.cycle || a.side === 'in', G.message);
function crate(cid, t) { G.walk.near = { kind: 'crate', cid: cid, tonnes: t, levels: [{ cid: cid, t: t }] }; key('e'); }
crate('ores', 20);
check('point at it and they shift it, down the tube', said(/down the tube into your hold/), G.message);
frames(1);
check('into your hold, not out of a hatch with a tube on it', G.ship.cargo.ores === 20 && !(G.sys.canisters || []).length && her.manifest[0].qty === 20, G.message);
G.ship.cargo.waste = 0; G.ship.cargo.waste = G.ship.cargoCap - Sim.cargoMass(G.ship) - 5; crate('ores', 20); frames(Cb.PUSH_S + 1);
check('no more than fits', G.ship.cargo.ores === 25 && her.manifest[0].qty === 15, G.ship.cargo.ores + ' t');
frames(Cb.PUSH_S + 1);
check('and they say when it is full', said(/hold is full/) && !her.pushQ.length, G.message);
key('u'); check('U does nothing while you are aboard her', BT.open(rig()) && !!G.aboard, G.message);
back(); G.ship.cargo.waste = 0;
Cb.pushCargo(G.sys, her, 'ores', 5); Cb.pushCargo(G.sys, her, 'medicine', 5); her.pushNext = G.t + 5; key('u');
check('U with loads still to come: they stay aboard her', !her.pushQ.length && rig().dir === -1 && said(/leave the rest/), G.message);
var had = JSON.stringify(G.ship.cargo); Cb.pushCargo(G.sys, her, 'medicine', 5); her.pushNext = 0; frames(3);
check('nothing is carried down a tube that is not open', JSON.stringify(G.ship.cargo) === had && her.pushQ.length === 1);

console.log('--- it goes wrong ---');
function shoot(dmg) { Cb.damageNpc(G.sys, G, her, dmg, G.t, hooks, null, V.add(her.live.pos, { x: 0, y: 1, z: 0 })); }
meet('trader', null); her.live.fwd = { x: 0, y: 0, z: 1 };
Cb.disableNpc(G.sys, G, her, 'surrender', G.t, hooks); shoot(1);
check('a shot that lands as she gives up does not undo it', BD.struck(her) && her.mode === 'disabled');
check('joined, you aboard her', joined() && open() && cross()); shoot(1); H.frame(50); H.frame(50);
/* (What it says may already be under her guns' own message: she has some.) */
check('you fire on her: she will have no more of it, and you are back in your own airlock', home() && !her.ordered && her.mode === 'disabled', G.message);
check('she does not come again', !BD.join(G, G.sys, G.t, her.live).ok, BD.willing(G, G.sys, G.t, her.live).why);
meet('trader', 'surrender'); her.disabledAt = G.t - 60; channel('Order her alongside'); frames(2); shoot(1); H.frame(50);
check('fired on while she is still coming: the same', !G.ship.tether && !her.ordered && /come no nearer/.test(BD.willing(G, G.sys, G.t, her.live).why), G.message);
var firing = (H.frame(50), H.frame(16), H.texts.filter(function (q) { return /FIRING ON YOU|has surrendered/.test(q); }).join(' | '));
check('and the panel says her guns are on you, if she has any', Cb.isArmedNpc(her) ? /FIRING ON YOU/.test(firing) : /has surrendered/.test(firing), firing);

var raider = { id: 'raid', name: 'Red Kestrel', kind: 'pirate', className: 'pirate', mode: 'chase', live: { pos: V.zero(), vel: V.zero(), fwd: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } } };
function raid(dmg, aft) { Cb.damageNpc(G.sys, G, her, dmg, G.t, hooks, null, V.addScaled(her.live.pos, her.live.fwd, aft ? -5 : 5), raider); }
joined(); open(); var fw = V.clone(her.live.fwd);
for (i = 0; i < 40; i++) { raid(0.2); H.frame(50); }
check('a third ship fires on her: she stays, the tube stays, and you are told', !!G.ship.tether && BT.open(rig()) && her.mode === 'alongside' && said(/under fire/), G.message);
check('and she has not turned on her or run', V.dist(fw, her.live.fwd) < 1e-6 && !her.target && !her.threat);
key('u'); check('it is still yours to bring in', rig().dir === -1);
key('u', { shift: true }); open(); cross(); her.shieldHp = 0; her.hullHp = 60; her.hullMax = 100; her.driveDmg = 60; raid(6, true); H.frame(50); H.frame(50);
check('her drive is shot out: it parts, you are home, and she tumbles', home() && her.disabled === 'drive' && !her.ordered && said(/drive has been shot out/), G.message);
check('dead in space, she can still be reached in a suit', her.surrendered && her.live.disabled === 'drive' && !BD.join(G, G.sys, G.t, her.live).ok);
joined(); open(); cross(); her.shieldHp = 0; her.hullHp = 1; raid(50); H.frame(50); H.frame(50);
check('she is destroyed with you aboard: the same', her.dead && home(), G.message);
joined(); open(); key('u', { held: true }); frames(2.3); H.keyup('u');
check('holding U tears you loose of her too', !G.ship.tether && !her.ordered && said(/tear loose/), G.message);

console.log('--- she gives up with her tube already out ---');
meet('trader', null); var op = global.Captains.opinion; global.Captains.opinion = function () { return { score: 5, band: 'warm' }; };
var ask = BD.join(G, G.sys, G.t, her.live); global.Captains.opinion = op;
check('she came by invitation', ask.ok && until(function () { return G.ship.tether && G.ship.tether.joined; }, 300) && !G.ship.tether.struck && open(), ask.why);
Cb.disableNpc(G.sys, G, her, 'surrender', G.t, hooks); frames(1);
check('and is kept, on your orders now', !!G.ship.tether && G.ship.tether.struck && BT.open(rig()) && her.mode === 'alongside');
key('u'); until(function () { return BT.stowed(rig()); }, 15); key('u');
check('let go, she stays where she is and does not run', her.mode === 'disabled' && her.disabled === 'surrender');

console.log('--- outside, or elsewhere ---');
meet('trader', 'surrender'); her.disabledAt = G.t - 60;
G.eva = global.Eva.start({ pos: V.clone(G.ship.pos), vel: V.clone(G.ship.vel), fwd: G.ship.fwd, up: G.ship.up });
check('not while you are out in your suit', !BD.join(G, G.sys, G.t, her.live).ok, BD.join(G, G.sys, G.t, her.live).why);
G.eva = null; channel('Order her alongside');
var fast = until(function () { return V.dist(her.live.pos, G.ship.pos) < 0.2; }, 300);
G.eva = global.Eva.start({ pos: V.add(G.ship.pos, { x: 0, y: 0.05, z: 0 }), vel: V.clone(G.ship.vel), fwd: G.ship.fwd, up: G.ship.up }); frames(20);
check('go out while she is coming and she lies off your hatch and waits', fast && !!G.ship.tether && !G.ship.tether.joined);
G.eva = null;
check('and joins you once you are in', until(function () { return G.ship.tether.joined; }, 60));
meet('trader', 'surrender', null, 3); her.disabledAt = G.t - 60; channel('Order her alongside'); var t0 = G.t;
check('passing her at 3 km/s she still catches you up', until(function () { return G.ship.tether && G.ship.tether.joined; }, BD.GIVE_UP_S), (G.t - t0).toFixed(0) + ' s');
meet('trader', 'surrender'); her.disabledAt = G.t - 60; channel('Order her alongside'); frames(1); G.ship.pos = V.add(G.ship.pos, { x: 5e5, y: 0, z: 0 }); H.frame(50); H.frame(50);
check('leave her behind and nobody is coming, now or when you next meet', !G.ship.tether && !her.ordered, G.message);

meet('pirate', 'surrender'); her.disabledAt = G.t - 60;
her.live = null; her.mode = null;
var rail = Sim.railState(her, G.sys, G.t); G.ship.pos = V.add(rail.pos, { x: 20, y: 0, z: 0 }); G.ship.vel = V.clone(rail.vel); frames(8);
check('a raider that gave up, met again later, still has: she does not hold you up', !!her.live && her.mode === 'disabled' && !her.demanding && BD.struck(her), her.mode);

console.log('--- a save, and a load ---');
joined(); open();
var text = JSON.stringify(global.Save.snapshot(G));
check('nothing of the tube or the order is written', !/"tether"|"ordered"|"tubeJoined"/.test(text), text.length + ' characters');
cross();
/* The order the game's own load has it: a new world, then the save into it. */
H.start('kawartha'); global.Save.restore(G, JSON.parse(text), { enterSystem: G.enterSystem }); H.frame(50); H.frame(50);
check('loaded, you are in your own ship with nobody alongside', !G.ship.tether && !G.aboard && !G.sys.patrols.some(function (p) { return p.ordered || p.tubeJoined; }), G.message);

console.log('--- in a suit, as before ---');
meet('trader', 'surrender'); G.ship.pos = V.add(her.live.pos, { x: 0.05, y: 0.05, z: 0 }); G.ship.vel = V.clone(her.live.vel);
G.eva = global.Eva.start({ pos: V.add(her.live.pos, { x: 0, y: -0.03, z: 0 }), vel: V.clone(her.live.vel), fwd: G.ship.fwd, up: G.ship.up });
H.frame(16);
check('she is still the ship your suit marks', !!(G.eva && G.eva.tg && G.eva.tg.spec === her && G.eva.tg.foot));
if (G.eva && G.eva.tg) { G.eva.pos = V.clone(G.eva.tg.foot.world); G.eva.vel = V.clone(her.live.vel); key('e'); }
check('and E at her ramp takes you in, her door open to you', !!G.aboard && G.aboard.how === 'eva' && G.aboard.spec === her && said(/struck to you/), G.message);
crate('ores', 10); check('where your scoop takes what they shift', said(/scoop takes them/), G.message);
frames(1); check('out of her airlock, into the open', her.manifest[0].qty === 30 && ((G.sys.canisters || []).length === 1 || said(/Scooped/)), G.message);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
