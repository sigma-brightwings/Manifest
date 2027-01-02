/* linkbuoy.test.js - the FTL link buoy, stage 1: the rules (2026-12-29).
 *
 *     node test/linkbuoy.test.js
 *
 * Every claimed system has one buoy, generated, and nothing else in the
 * system moves for it. The booted game is asked in linkbuoyplay.test.js. */
'use strict';
global.window = global.window || global;
require('../src/vec3.js');
require('../src/rng.js');
require('../src/kepler.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
require('../src/rings.js');
var Sim = require('../src/sim.js');
require('../src/rumours.js');
var Cs = require('../src/comsats.js');
require('../src/tradeanalyser.js');
var Ms = require('../src/missions.js');
var Mil = require('../src/milsats.js');
var Sv = require('../src/survey.js');
var F = require('../tools/universe-fingerprint.js');
var fs = require('fs'), path = require('path');
var RNG = global.RNG, V = global.V, DAY = 86400, DEG = Math.PI / 180;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

/* Built without the sea terminals (2026-12-31). They are ports added after the buoy, last
 * of all, so with them the buoy is no longer the last body and the old contract rule below
 * (oldMain) would name one; this file holds the buoy against the generator it was specified
 * on. That the terminals move neither the buoy nor the main port is held in
 * seaterminal.test.js, over every claimed star. */
function opts(gal, st, extra) { var o = { noSeaTerminals: true }, b = Galaxy.systemOpts(gal, st); for (var k in b) o[k] = b[k]; for (var e in (extra || {})) o[e] = extra[e]; return o; }
function build(gal, st, extra) { var s = Gen.generateSystem(st.seed, opts(gal, st, extra)); s.starId = st.id; return s; }
function planetOf(b) { while (b && b.kind !== 'planet') b = b.parentBody; return b; }
function mark(sys) { return sys.buoy ? JSON.stringify([sys.buoy.id, sys.buoy.orbit]) : 'none'; }
/* The contract's rule as it stood before this stage (src/missions.js:1111-1112), with
 * Combat.fleetPort written out; it had no not-classified test. */
function oldMain(sys) {
  var civ = (sys.ports || []).filter(function (p) { return p.market && !p.dug && !p.playerStation && !p.fleet && p.market.role !== 'carrier'; });
  return civ.filter(function (p) { return p.market.role === 'highport'; })[0] || civ[0] || null;
}
/* The whole object, cycles cut at the first visit, caches left out. */
function canon(root) {
  var seen = new Map();
  function w(x, at) {
    if (x === null || typeof x !== 'object') return typeof x === 'function' ? undefined : (typeof x === 'number' && !isFinite(x) ? String(x) : x);
    if (seen.has(x)) return { $ref: seen.get(x) };
    seen.set(x, at);
    if (Array.isArray(x) || ArrayBuffer.isView(x)) { var a = []; for (var i = 0; i < x.length; i++) a.push(w(x[i], at + '/' + i)); return a; }
    var o = {}; Object.keys(x).sort().forEach(function (k) { if (k === '_cache' || k === '_traffic' || k === '_ships' || k === '_relays' || k === '_relaysStar' || k === '_plats' || k === '_platsStar') return; var v = w(x[k], at + '/' + k); if (v !== undefined) o[k] = v; });
    return o;
  }
  return JSON.stringify(w(root, ''));
}
function strip(sys) { var b = sys.buoy, h = b.parentBody; h.children.splice(h.children.indexOf(b), 1); sys.bodies.splice(sys.bodies.indexOf(b), 1); delete sys.byId[b.id]; delete sys.buoy; return b; }

console.log('--- one buoy in every claimed system ---');
var L = Gen.LINK_BUOY;
check('the numbers are the design\'s', L.A_RADII === 14 && L.HILL_FRAC === 0.4 && L.MIN_RADII === 3 && L.RADIUS_KM === 0.03 && L.INC_MAX_DEG === 5);
/* claimed stars, lowest orbit in host radii, the systems where the contract's port moves,
 * and the stars whose buoy has another host under noBlackSites and under noResorts. */
var MEASURED = { kawartha: [221, 7.96, '', '', ''], ontario: [216, 5.87, 'Belolm', 'Belolm', 'Draost'], manifest: [222, 6.43, '', '', ''] };
var kaw = null, kawSys = {}, gals = {}, nearest = Infinity, nearestAt = '';
Object.keys(MEASURED).forEach(function (seed) {
  var gal = gals[seed] = Galaxy.build(seed), n = 0, bad = [], fallback = 0, lowest = Infinity, unclaimedWith = 0;
  var portMoved = [], revealMoved = [], gameDoorMoved = [], noSites = [], noResorts = [], offRule = [], sites = 0;
  if (seed === 'kawartha') kaw = gal;
  gal.stars.forEach(function (st) {
    var sys = build(gal, st), b = sys.buoy;
    if (seed === 'kawartha') kawSys[st.id] = sys;
    if (!st.factionId) { if (b || sys.bodies.some(function (x) { return x.buoy; })) unclaimedWith++; return; }
    n++;
    var main = Gen.mainPort(sys), host = b && b.parentBody;
    if (!main) fallback++;
    var ok = b && sys.bodies.filter(function (x) { return x.buoy; }).length === 1 &&
      b.id === host.id + 'lb' && sys.byId[b.id] === b && sys.bodies[sys.bodies.length - 1] === b &&
      host.kind === 'planet' && host.children.indexOf(b) >= 0 && (!main || planetOf(main) === host) &&
      sys.ports.indexOf(b) < 0 && (sys.pads || []).indexOf(b) < 0 && !/^b\d+$/.test(b.id) &&
      b.name === 'Link buoy' && b.kind === 'station' && b.type === 'station' && b.typeName === 'FTL link buoy' &&
      b.buoy === true && b.docking === false && b.market === null && b.faction === st.factionId &&
      b.radius === 0.03 && b.mass === 0 && b.mu === 0 && Array.isArray(b.children) && b.children.length === 0 &&
      b.depth === (host.depth || 0) + 1 && b.color === L.COLOR &&
      b.orbit.parent === host.id && b.orbit.e === 0 && b.orbit.argp === 0 &&
      b.orbit.inc >= 0 && b.orbit.inc <= 5 * DEG && b.orbit.period > 0 && isFinite(b.orbit.period);
    if (!ok) { bad.push(st.name); return; }
    var P = host.parentBody || sys.byId[host.orbit.parent] || sys.root;
    var hill = Gen.hillRadius(host.mass, P.mass, host.orbit.a, host.orbit.e);
    var want = 14 * host.radius; if (want > 0.4 * hill) want = Math.max(3 * host.radius, 0.4 * hill);
    if (Math.abs(b.orbit.a - want) > 1e-9 * want) bad.push(st.name + ' orbit');
    lowest = Math.min(lowest, b.orbit.a / host.radius);
    host.children.forEach(function (c) { if (c !== b && c.kind === 'station' && !c.surface && c.orbit) { var gap = Math.abs(c.orbit.a - b.orbit.a) - (c.radius || 0); if (gap < nearest) { nearest = gap; nearestAt = seed + ' ' + st.name + ' ' + c.name; } } });
    if (oldMain(sys) !== main) portMoved.push(st.name);
    /* Review Focus 1: the doors. */
    var here = mark(sys);
    if (st.blackSite) { sites++; var rv = {}; rv[st.blackSite.id] = true; if (mark(build(gal, st, { reveal: rv })) !== here) revealMoved.push(st.name); }
    if (n % 9 === 0 && (mark(build(gal, st, { noFab: true })) !== here || mark(build(gal, st, { noLanes: true, noWorkers: true, noEscorts: true })) !== here)) gameDoorMoved.push(st.name);
    if (st.blackSite || st.restricted || n % 9 === 0 || st.name === MEASURED[seed][4]) {
      [[{ noBlackSites: true }, noSites], [{ noResorts: true }, noResorts]].forEach(function (d) {
        var s = build(gal, st, d[0]), m = Gen.mainPort(s);
        if (!s.buoy || (m && planetOf(m) !== s.buoy.parentBody)) offRule.push(st.name);
        if (mark(s) !== here) d[1].push(st.name);
      });
    }
  });
  check(seed + ': ' + MEASURED[seed][0] + ' claimed stars, each with exactly one buoy as specified', n === MEASURED[seed][0] && bad.length === 0, n + ' claimed; bad: ' + bad.slice(0, 5).join(', '));
  check(seed + ': no unclaimed system has one', unclaimedWith === 0, String(unclaimedWith));
  check(seed + ': the innermost-planet fallback is never taken', fallback === 0, String(fallback));
  check(seed + ': the lowest stands ' + MEASURED[seed][1] + ' radii up, never under 3', Math.abs(lowest - MEASURED[seed][1]) < 0.01 && lowest >= 3, lowest.toFixed(3));
  check(seed + ': the main port is the port the contract named before, but for ' + (MEASURED[seed][2] || 'none'), portMoved.join(',') === MEASURED[seed][2], portMoved.join(','));
  check(seed + ': finding a system\'s black site does not move its buoy (' + sites + ' sites)', sites > 10 && revealMoved.length === 0, revealMoved.join(', '));
  check(seed + ': nor does building without the fab, or without lanes, workers and escorts', gameDoorMoved.length === 0, gameDoorMoved.join(', '));
  check(seed + ': under noBlackSites and noResorts the buoy still stands over that build\'s own main port', offRule.length === 0, offRule.join(', '));
  check(seed + ': and its host differs from the game\'s only where measured (' + (MEASURED[seed][3] || 'none') + '; ' + (MEASURED[seed][4] || 'none') + ')', noSites.join(',') === MEASURED[seed][3] && noResorts.join(',') === MEASURED[seed][4], noSites.join(',') + ' ; ' + noResorts.join(','));
});
check('no buoy shares an orbit with a station of its world: the nearest is tens of kilometres clear', nearest > 50, nearest.toFixed(1) + ' km, ' + nearestAt);
/* Wars.summaries builds with its own options and no restriction, so Belolm's buoy would stand
 * over another world there. It reads nothing of a buoy, so it builds without one. */
check('the wars build every star without a buoy', /noFab: true, noWorks: true, noBuoy: true \}/.test(fs.readFileSync(path.join(__dirname, '..', 'src', 'wars.js'), 'utf8')));

console.log('\n--- its own stream, its own switch ---');
var home = kaw.home, hs = kawSys[home.id], hb = hs.buoy;
var r = new RNG(home.seed).fork('linkbuoy'), m0 = r.angle(), inc = r.range(0, 5) * DEG, lan = r.angle();
check('three draws from linkbuoy, in the order m0, inc, lan', hb.orbit.m0 === m0 && hb.orbit.inc === inc && hb.orbit.lan === lan);
check('the same on a second build', JSON.stringify(build(kaw, home).buoy.orbit) === JSON.stringify(hb.orbit));
check('noBuoy leaves it out, and no key behind', !('buoy' in build(kaw, home, { noBuoy: true })));
check('a bare generateSystem(seed) has none', !Gen.generateSystem(home.seed).bodies.some(function (x) { return x.buoy; }));
var mag = kaw.stars.filter(function (s) { return Gen.starPreview(s.seed).exotic === 'mag'; })[0];
check('a magnetar handed a faction still has none', !!mag && !Gen.generateSystem(mag.seed, { faction: kaw.factions[0], allFactions: kaw.factions }).bodies.some(function (x) { return x.buoy; }));
check('it keeps its orbit: on its radius at three dates', [0, 3.3 * DAY, 4000 * DAY].every(function (t) {
  return Math.abs(V.dist(Sim.bodyPosition(hb, hs, t), Sim.bodyPosition(hb.parentBody, hs, t)) / hb.orbit.a - 1) < 1e-9; }));

console.log('\n--- nothing else moves ---');
var differ = [], relayDiff = 0, platDiff = 0, shipDiff = 0, oreDiff = 0, compared = 0;
kaw.stars.forEach(function (st) {
  var A = build(kaw, st, { noBuoy: true }), B = build(kaw, st);
  var rA = JSON.stringify(Cs.relaysFor(A, st.id)), rB = JSON.stringify(Cs.relaysFor(B, st.id)); if (rA !== rB) relayDiff++;
  var pA = JSON.stringify(Mil.platformsFor(A, st, kaw)), pB = JSON.stringify(Mil.platformsFor(B, st, kaw)); if (pA !== pB) platDiff++;
  if (st.factionId && compared % 4 === 0) {
    var ids = function (s) { return JSON.stringify(Sim.shipsAll(s, 3 * DAY).map(function (x) { return [x.id, x.pos.x, x.pos.y, x.pos.z]; })); };
    if (ids(A) !== ids(B)) shipDiff++;
    var host = B.buoy.parentBody; if (JSON.stringify(Sv.deposits(A.byId[host.id], A)) !== JSON.stringify(Sv.deposits(host, B))) oreDiff++;
  }
  if (B.buoy) strip(B);
  if (canon(A) !== canon(B)) differ.push(st.name);
  compared++;
});
check('all 512 kawartha systems, whole, are the same with the buoy taken back out', compared === 512 && differ.length === 0, differ.slice(0, 5).join(', '));
check('the relay sats are the same', relayDiff === 0, String(relayDiff));
check('the defence platforms are the same', platDiff === 0, String(platDiff));
check('every hull is where it was', shipDiff === 0, String(shipDiff));
check('the host world\'s survey is the same', oreDiff === 0, String(oreDiff));

console.log('\n--- what a career stands on ---');
var pin = JSON.parse(fs.readFileSync(path.join(__dirname, 'universe-pin.json'), 'utf8'));
var now = F.fingerprint(), res = F.compare(pin.print, now), dealt = F.compare(pin.print, F.fingerprint(true)).moved;
/* The pin test's own rule (test/universe-pin.test.js:38-46): a yard grown where it stands
 * differs from the pin in one print or the other, never in both. A real move is in both. */
var movedBoth = res.moved.filter(function (k) { return dealt.indexOf(k) >= 0; });
var sampled = 0, wrong = [];
F.SEEDS.forEach(function (seed) {
  var gal = gals[seed] || Galaxy.build(seed);
  Object.keys(now[seed].systems).forEach(function (sid) {
    var st = gal.stars.filter(function (s) { return s.id === sid; })[0], keys = Object.keys(now[seed].systems[sid]);
    var b = keys.filter(function (k) { return /^b:.*lb$/.test(k); }).length, other = keys.filter(function (k) { return /lb$/.test(k) && !/^b:/.test(k); }).length;
    var claimed = !!(st && st.factionId) && Gen.starPreview(st.seed).exotic !== 'mag';
    if (claimed) sampled++;
    if (b !== (claimed ? 1 : 0) || other !== 0) wrong.push(seed + '/' + sid);
  });
});
check('in the print every sampled claimed system has exactly one b: line for its buoy, no other system has one, and none is a p: line', sampled === 30 && wrong.length === 0, sampled + ' sampled; wrong: ' + wrong.join(', '));
check('nothing in the pin has moved, and nothing has gone', movedBoth.length === 0 && res.removed.length === 0, movedBoth.slice(0, 4).join(', ') + ' ' + res.removed.slice(0, 4).join(', '));

console.log('\n--- the fuel contract ---');
function uplinkOffer(gal, st, sys, t) {
  var port = sys.ports.filter(function (p) { return p.market && !p.classified; })[0];
  return Ms.boardAt(port, sys, gal, st, t, {}).filter(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; })[0];
}
function firstLapse(st) { for (var j = 0; j < 60; j++) { var x = Cs.lapse(st.id, Cs.UPLINK, j); if (x) return x; } return null; }
var ont = gals.ontario, bel = ont.stars.filter(function (s) { return s.name === 'Belolm'; })[0], bs = build(ont, bel), bl = firstLapse(bel);
var early = uplinkOffer(ont, bel, bs, bl.from - 5 * DAY), late = uplinkOffer(ont, bel, bs, bl.from + DAY);
check('Belolm: the contract no longer names the classified naval berth', !!early && !bs.byId[early.toPortId].classified && early.toName === 'Lowgate Landing', early && early.toName);
check('and its port is on the buoy\'s planet', planetOf(bs.byId[early.toPortId]) === bs.buoy.parentBody);
check('ahead of the lapse it says so', early.core === '4t RTG fuel for the Belolm link buoy, to Lowgate Landing - it fails in 5 days', early.core);
check('in the lapse it says the price chain is broken', late.core === '4t RTG fuel for the Belolm link buoy, to Lowgate Landing - the price chain is BROKEN here', late.core);
/* 2026-12-31, the whole-branch review: the board's row holds about 60 characters at 1280
 * wide and 19 at 760, so the end of either headline is cut there and the clause that says
 * what is wrong was never drawn. The long form behind DETAILS wraps, and says it whole. */
check('ahead of the lapse the long form says when it fails and what breaks', early.desc.indexOf(' The Belolm link buoy runs out of fuel in 5 days, and the price chain breaks here when it does. ') > 0, early.desc);
check('in the lapse the long form says it is dark and which chain is broken', late.desc.indexOf(' The Belolm link buoy is DARK: the price chain is broken here until it is fuelled. ') > 0, late.desc);
check('the lapse it fixes is the same one, named for the buoy', early.id === 'rt|' + bl.key && early.relayLapse.bodyName === 'the Belolm link buoy' && early.tonnes === Cs.RTG_LOAD_T);
/* Review Focus 5. */
var odd = { moon: 0, hold: 0, wrong: [] };
kaw.stars.forEach(function (st) {
  if (!st.factionId) return;
  var sys = kawSys[st.id], main = Gen.mainPort(sys), lp = firstLapse(st);
  var onMoon = main.parentBody.kind === 'moon', hold = !sys.ports.some(function (p) { return p.livery === 'civ'; });
  if (!onMoon && !hold) return;
  if (onMoon) odd.moon++; if (hold) odd.hold++;
  var o = lp && uplinkOffer(kaw, st, sys, lp.from + DAY);
  if (!o || o.toPortId !== main.id || planetOf(sys.byId[o.toPortId]) !== sys.buoy.parentBody) odd.wrong.push(st.name);
});
check('a main port on a moon, and a hold with no civilian livery: contract and buoy share a planet', odd.moon > 0 && odd.hold > 0 && odd.wrong.length === 0, JSON.stringify(odd).slice(0, 160));
var bare = build(kaw, kaw.home, { noBuoy: true });
bare.ports.forEach(function (p) { if (p.market) p.classified = { kind: 'works', unlisted: true }; });
check('a system whose every market is classified has no main port', Gen.mainPort(bare) === null);
var fb = Gen.attachLinkBuoy(bare, new RNG(kaw.home.seed), opts(kaw, kaw.home));
var inner = bare.bodies.filter(function (b) { return b.kind === 'planet' && b.orbit; }).sort(function (a, b) { return a.orbit.a - b.orbit.a; })[0];
check('there the buoy stands over the innermost planet', !!fb && fb.parentBody === inner);
check('and no fuel contract is posted', !Ms.boardAt(bare.ports[0], bare, kaw, kaw.home, firstLapse(kaw.home).from + DAY, {}).some(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; }));
/* 2026-12-31, the whole-branch review. "None measured" was true of the three seeds above
 * and not of the generator: a restricted star whose every market wears navy or Syndicate
 * livery has all of them classified (generate.js buildBlackSites), and two were found in
 * nine other seeds. Beta Noynx on seed tut-3 is one, held here as generated, not built by
 * hand. Before this stage the contract there named a classified berth; now none is posted
 * and the lapse runs its length, which is the design's rule (spec, Host) met for real. */
var t3 = Galaxy.build('tut-3'), bn = t3.stars.filter(function (s) { return s.name === 'Beta Noynx'; })[0], bnS = bn && build(t3, bn);
var bnMk = bnS ? bnS.ports.filter(function (p) { return p.market; }) : [];
check('Beta Noynx (seed tut-3) is a generated system whose every market is classified', !!bn && !!bn.factionId && bnMk.length > 0 && bnMk.every(function (p) { return !!p.classified; }), bnMk.length + ' markets');
var bnIn = bnS.bodies.filter(function (b) { return b.kind === 'planet' && b.orbit; }).sort(function (a, b) { return a.orbit.a - b.orbit.a; })[0];
check('it has no main port, and its buoy stands over the innermost planet', Gen.mainPort(bnS) === null && !!bnS.buoy && bnS.buoy.parentBody === bnIn && bnS.buoy.orbit.a >= L.MIN_RADII * bnIn.radius);
var bnL = firstLapse(bn), bnOld = oldMain(bnS);
check('the rule as it stood would have sent the load to a classified berth there', !!bnOld && !!bnOld.classified, bnOld && bnOld.name);
check('no desk in it posts the fuel contract, ahead of the lapse or in it', bnMk.every(function (p) { return [bnL.from - 5 * DAY, bnL.from + DAY].every(function (t) { return !Ms.boardAt(p, bnS, t3, bn, t, {}).some(function (o) { return o.relayLapse && o.relayLapse.body === Cs.UPLINK; }); }); }));


var Ic = require('../src/icons.js');
console.log('\n--- lit, dark, and what it says ---');
check('lit', Cs.buoyWho('up') === 'FTL link buoy  \u00b7  LIT');
check('dark, with the tender\'s day', Cs.buoyWho('down', 565) === 'FTL link buoy  \u00b7  DARK - on reserve, no desk; tender due day 565');
check('destroyed, with the day in thousands', Cs.buoyWho('gone', 1203) === 'FTL link buoy  \u00b7  DESTROYED - a replacement is due day 1,203');
check('destroyed, with no day known', Cs.buoyWho('gone') === 'FTL link buoy  \u00b7  DESTROYED');
var mir = kaw.home, ml = firstLapse(mir);
check('the start is s0, Mirven, dark from day 499 to day 565', mir.id === 's0' && mir.name === 'Mirven' && Math.ceil(ml.from / DAY) === 499 && Math.ceil(ml.to / DAY) === 565);
check('named from the galaxy\'s star', Cs.buoyName(mir) === 'Mirven link buoy');
check('flagged by the star', Cs.buoyFlag(mir) === mir.factionId);
/* Review Focus 4. */
check('a second before the lapse it is lit', Cs.buoyState({}, mir, ml.from - 1) === 'up' && Cs.buoyRow({}, mir, ml.from - 1).who === 'FTL link buoy  \u00b7  LIT');
check('on the lapse it is dark, tender due day 565', Cs.buoyRow({}, mir, ml.from).who === 'FTL link buoy  \u00b7  DARK - on reserve, no desk; tender due day 565');
check('a second before the tender it is still dark', Cs.buoyState({}, mir, ml.to - 1) === 'down');
check('at the tender it is lit', Cs.buoyState({}, mir, ml.to) === 'up');
var fixed = {}; Cs.fixLapse(fixed, ml, ml.from + DAY);
check('fuel ends the lapse the day it lands', Cs.buoyState(fixed, mir, ml.from + 2 * DAY) === 'up');
var sat = { comsats: [{ star: mir.id, body: 'b1', at: ml.from, fuelTo: ml.to + 300 * DAY }], t: ml.from + DAY };
check('her own live com-sat keeps the star a node and leaves the buoy dark', Cs.nodeStar(sat, mir) === true && Cs.buoyState(sat, mir, sat.t) === 'down');
check('the legacy gone mark reads as destroyed, as the RELAY strip has it', Cs.buoyState({ relaysGone: { s0: true } }, mir, 0) === 'gone' && Cs.nodeState({ relaysGone: { s0: true } }, mir) === 'gone' && Cs.buoyRow({ relaysGone: { s0: true } }, mir, 0).who === 'FTL link buoy  \u00b7  DESTROYED');
var empty = kaw.stars.filter(function (s) { return !s.factionId; })[0];
check('an unclaimed star has no buoy to speak of, com-sat or no', Cs.buoyState({ comsats: [{ star: empty.id, body: 'b1', at: 0 }], t: DAY }, empty, DAY) === null && Cs.buoyRow({}, empty, DAY) === null && Cs.buoyRow({}, null, DAY) === null);
check('nodeStar and the 8 ly link are as they were', Cs.RELAY_LY === 8 && Cs.nodeStar({ t: ml.from + DAY }, mir) === false && Cs.nodeStar({ t: 0 }, mir) === true);

console.log('\n--- its mark ---');
check('a buoy has its own mark, in the nav list and on COMMS', Ic.kindOf({ kind: 'body', obj: hb }, hs) === 'buoy' && Ic.kindOf({ kind: 'buoy', obj: hb }, hs) === 'buoy');
check('and on COMMS the mark is its state', Ic.kindOf({ kind: 'buoy', obj: hb, state: 'up' }, hs) === 'buoy' && Ic.kindOf({ kind: 'buoy', obj: hb, state: 'down' }, hs) === 'buoy-down' && Ic.kindOf({ kind: 'buoy', obj: hb, state: 'gone' }, hs) === 'buoy-gone');
var drawn = ['buoy', 'buoy-down', 'buoy-gone'].map(function (k) {
  var n = 0, c = { globalAlpha: 1, lineWidth: 1, save: function () {}, restore: function () {}, beginPath: function () { n++; }, closePath: function () {}, moveTo: function () {}, lineTo: function () {}, arc: function () {}, quadraticCurveTo: function () {}, fill: function () {}, stroke: function () {}, fillRect: function () { n++; }, strokeRect: function () { n++; }, translate: function () {}, rotate: function () {}, setLineDash: function () {}, fillText: function () { n = NaN; } };
  Ic.draw(c, k, 10, 10, 5, '#9fd8ff'); return n; });
check('all three draw, in strokes and not in text', drawn.every(function (n) { return n > 0; }), drawn.join(' '));

var Cb = require('../src/combat.js');
require('../src/wing.js'); var Wg = global.Wing;   /* wing.js exports nothing: it puts Wing on the global */
console.log('\n--- a buoy is not a port (Review Focus 2) ---');
var lonely = kaw.stars.filter(function (st) { var s = kawSys[st.id]; return s.buoy && !s.buoy.parentBody.children.some(function (c) { return c.kind === 'station' && !c.surface && c.orbit && !c.buoy; }); });
check('worlds where the buoy is the only thing in orbit exist to test on (7 measured)', lonely.length >= 5, String(lonely.length));
var seenBy = [], stowed = [], homes = [];
lonely.forEach(function (st) {
  var B = kawSys[st.id], A = build(kaw, st, { noBuoy: true }), t = 2 * DAY, b = B.buoy;
  var at = Sim.bodyPosition(b, B, t), out = V.norm(V.sub(at, Sim.bodyPosition(b.parentBody, B, t)));
  var scene = V.addScaled(at, out, 20000);
  var wB = Cb.witnessNear(B, t, scene, {}, {}), wA = Cb.witnessNear(A, t, scene, {}, {});
  if ((wB && wB.id) !== (wA && wA.id)) seenBy.push(st.name);
  var near = Wg.nearestBody(B, V.addScaled(at, out, 0.5), t); if (!near || near.buoy) stowed.push(st.name);
  var home = b.parentBody.children.filter(function (c) { return c.kind === 'station' && !c.surface && c.orbit && !c.buoy; })[0]; if (home) homes.push(st.name);
});
check('a crime 20,000 km off the buoy is seen by whoever saw it before, never by the buoy', seenBy.length === 0, seenBy.join(', '));
check('a wing ship half a kilometre off it stows off a world, not off the buoy', stowed.length === 0, stowed.join(', '));
check('and such a world has no home station to offer', homes.length === 0);
var mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
/* Three lines no key press reaches with a buoy in hand. The start host and the home station:
 * this plan found no start that gets to them with a buoy to choose (it did not measure every
 * seed). The line in startAutodock: its only callers are the two T branches, which the T
 * key's own guard stops first; without it a caller added later would fly an approach on a
 * body with no dock and put the ship at NaN. No career can be made to test them, so the
 * source is read. */
check('the start host walk passes over a buoy', /body\.kind === 'station' && !body\.surface && !body\.buoy && !stationHost/.test(mainSrc));
check('the home station is never the buoy', /c\.kind === 'station' && !c\.surface && c\.orbit && !c\.buoy/.test(mainSrc));
check('startAutodock refuses a buoy in the same words as the T key', (mainSrc.match(/say\('No berth on a link buoy\.', 5\)/g) || []).length === 2 && /if \(st\.buoy\) \{ say\('No berth on a link buoy\.', 5\); return; \}/.test(mainSrc));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
