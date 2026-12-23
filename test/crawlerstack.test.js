/* crawlerstack.test.js — the Crawler's three decks (2026-12-23).
 *
 *     node test/crawlerstack.test.js
 *
 * Astra: "The Crawler is a station that has engines on it and ships whole
 * station modules for assembly; it should be large. There's only two or
 * three decks though, and it also has a pilot's seat and can be flown from
 * the cockpit. Three decks, one of which is the reactor room and below
 * that, the crew quarters, FTL-radio room, an OPS section for engineering."
 * Asked how they stack: reactor, crew, holds, the cockpit a pod over them
 * and not a deck; asked her size: "Keep 164 m" (shipdeck.js STACK).
 *
 * What it holds, for her civilian, navy and Syndicate builds:
 *   - her lift stops at the cockpit and three decks under it, in that
 *     order, top to bottom, and nowhere else: no junction, no tram;
 *   - deck 1 is her reactor: the reactor, its control room and the
 *     auxiliary machinery, the lift's landing into the forward of them;
 *   - deck 2 her crew: quarters, medbay, life support, the radio room and
 *     OPS, each off that deck's own passage, and nothing of the holds;
 *   - deck 3 her holds and the airlock, the hatch and ramp in it, and no
 *     room of the crew's;
 *   - the cockpit and the pilot's seat are still where she is flown from;
 *   - the lift's buttons name the decks as she does;
 *   - every room of every deck is inside her model, at 164 m;
 *   - a bunk is on the deck its quarters are, so nobody walks to one on
 *     the deck below;
 *   - her reactor deck has a second way out than the lift (Astra, asked:
 *     "Add escape trunk"): a trunk from the auxiliary machinery down into
 *     OPS, both ends standable, signed, with its hatch.
 */
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/crew.js');
require('../src/hulls.js');
var Walk = require('../src/walk.js');
var SD = require('../src/shipdeck.js');
require('../src/airlock.js');
require('../src/render.js');
var R = global.Render;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function ship(livery) {
  var h = Combat.HULLS.crawler;
  return { hullId: 'crawler', bornId: 'crawler-1', dryMass: h.dryMass, livery: livery };
}
var LIV = ['civ', 'navy', 'syn'];
function kinds(p, dk) {
  return p.rooms.filter(function (r) { return r.deck === dk; }).map(function (r) { return r.kind === 'naval' ? r.sub : r.kind; });
}

var stops = [], flat = [], crew = [], holds = [], seat = [], names = [], hull = [], bunks = [], trunk = [];
LIV.forEach(function (liv) {
  var shp = ship(liv), d = R.shipInterior(shp), p = d.plan;
  var order = p.deckOrder || [];
  if (order.join(',') !== 'bridge,flat,crew,main') stops.push(liv + ' ' + order.join(','));
  for (var i = 1; i < order.length; i++) if (!(p.deckY[order[i]] < p.deckY[order[i - 1]] - 2.5)) stops.push(liv + ' ' + order[i] + ' not a deck below ' + order[i - 1]);
  if (p.deckY.junction !== undefined || p.tram || p.rooms.some(function (r) { return r.kind === 'tramway'; })) stops.push(liv + ' a junction or a tram');

  var k1 = kinds(p, 'flat');
  ['reactor', 'reactorctl', 'aux'].forEach(function (k) { if (k1.indexOf(k) < 0) flat.push(liv + ' no ' + k); });
  var lf = SD.doorById(p, 'lift-flat'), lfRoom = lf && SD.roomById(p, lf.b);
  if (!lf || !lfRoom || lfRoom.deck !== 'flat' || lfRoom.sub !== 'reactorctl') flat.push(liv + ' landing into ' + (lfRoom ? lfRoom.sub : 'nothing'));

  var k2 = kinds(p, 'crew');
  ['quarters', 'medbay', 'lifesupport', 'radio', 'engine', 'passage'].forEach(function (k) { if (k2.indexOf(k) < 0) crew.push(liv + ' no ' + k); });
  ['cargo', 'airlock'].forEach(function (k) { if (k2.indexOf(k) >= 0) crew.push(liv + ' ' + k + ' on the crew deck'); });
  var ops = SD.roomByKind(p, 'engine');
  if (!ops || !/OPS/.test(ops.label) || !p.items.some(function (it) { return it.kind === 'engine' && it.deck === 'crew'; })) crew.push(liv + ' OPS without its console');
  p.doors.forEach(function (dr) {
    var b = SD.roomById(p, dr.b);
    if (b && b.deck === 'crew' && b.kind !== 'lift' && b.kind !== 'naval' && dr.a !== 'crew-passage') crew.push(liv + ' ' + b.kind + ' off ' + dr.a);
  });
  var radio = p.items.filter(function (it) { return it.kind === 'radio'; });
  if (radio.length !== 1 || radio[0].deck !== 'crew') crew.push(liv + ' radio set on ' + (radio[0] && radio[0].deck));

  var k3 = kinds(p, 'main');
  ['airlock', 'cargo', 'passage'].forEach(function (k) { if (k3.indexOf(k) < 0) holds.push(liv + ' no ' + k); });
  ['quarters', 'medbay', 'lifesupport', 'radio', 'engine'].forEach(function (k) { if (k3.indexOf(k) >= 0) holds.push(liv + ' ' + k + ' with the holds'); });
  var lockIts = p.items.filter(function (it) { return (it.kind === 'hatch' || it.kind === 'ramp') && it.deck === 'main'; });
  if (lockIts.length !== 2) holds.push(liv + ' ' + lockIts.length + ' airlock controls');

  var kb = kinds(p, 'bridge');
  if (kb.indexOf('cockpit') < 0 || !p.items.some(function (it) { return it.kind === 'seat' && it.deck === 'bridge'; })) seat.push(liv);

  var want = SD.STACK_NAME;
  order.forEach(function (dk) {
    p.decks[dk].items.filter(function (it) { return it.kind === 'liftbtn'; }).forEach(function (b) {
      if (b.label.indexOf(want[b.to]) < 0) names.push(liv + ' ' + dk + '→' + b.to + ' "' + b.label + '"');
    });
  });

  var fit = R.hullFitter(shp), out = [];
  if (Math.abs(R.hullLength(shp) * 1000 - 164) > 1e-6) hull.push(liv + ' ' + (R.hullLength(shp) * 1000) + ' m');
  p.rooms.forEach(function (r) {
    if (r.walk === false) return;
    var fy = p.deckY[r.deck], n = 0, inN = 0;
    for (var x = r.x0 + 0.1; x <= r.x1 - 0.1 + 1e-9; x += 0.3)
      for (var z = r.z0 + 0.1; z <= r.z1 - 0.1 + 1e-9; z += 0.3) {
        n++;
        if (fit.inside(x, fy + (r.y0 || 0) + 0.1, z) && fit.inside(x, fy + (r.y1 || 2.2) - 0.1, z)) inN++;
      }
    if (n && inN < n) out.push(r.id + '/' + r.deck + ' ' + Math.round(100 * inN / n) + '%');
  });
  if (out.length) hull.push(liv + ': ' + out.join(', '));

  var tr = p.items.filter(function (it) { return it.kind === 'climb' && it.via === 'trunk'; });
  var tUp = tr.filter(function (it) { return it.up && it.deck === 'crew' && it.to === 'flat'; })[0];
  var tDn = tr.filter(function (it) { return !it.up && it.deck === 'flat' && it.to === 'crew'; })[0];
  if (!tUp || !tDn) trunk.push(liv + ' no trunk between the reactor deck and the crew deck');
  else {
    var rLo = Walk.roomAt(p.decks.crew, tUp.x, tUp.z), rHi = Walk.roomAt(p.decks.flat, tDn.x, tDn.z);
    if (!rLo || rLo.kind !== 'engine') trunk.push(liv + ' foot in ' + (rLo ? rLo.kind : 'nothing'));
    if (!rHi || rHi.sub !== 'aux') trunk.push(liv + ' head in ' + (rHi ? rHi.sub : 'nothing'));
    if (!Walk.standable(p.decks.crew, tUp.x, tUp.z) || !Walk.standable(p.decks.flat, tDn.x, tDn.z)) trunk.push(liv + ' an end not standable');
    var cs = (p.cues || []).filter(function (c) { return c.kind === 'trunk' && c.link === tUp.link; });
    if (cs.length !== 2 || !(p.gates || []).some(function (g) { return g.gate === 'trunk' && g.link === tUp.link; })) trunk.push(liv + ' unsigned or no hatch');
  }
  var main = p.decks.main, cr = p.decks.crew;
  if ((main.bunkAt || []).length) bunks.push(liv + ' ' + main.bunkAt.length + ' bunks on the holds deck');
  if (!(cr.bunkAt || []).length) bunks.push(liv + ' no bunks on the crew deck');
});
check('her lift: the cockpit and three decks under it, top to bottom; no junction, no tram', !stops.length, stops.join('; '));
check('deck 1: the reactor, its control room and the auxiliary machinery, the lift landing into control', !flat.length, flat.join('; '));
check('deck 2: quarters, medbay, life support, the radio room and OPS, off its own passage', !crew.length, crew.join('; '));
check('deck 3: the holds and the airlock, its hatch and ramp, and nothing of the crew\'s', !holds.length, holds.join('; '));
check('she is still flown from her cockpit, its seat on the bridge', !seat.length, seat.join(', '));
check('the lift\'s buttons name her decks', !names.length, names.slice(0, 6).join('; '));
check('164 m, and every room of every deck inside her', !hull.length, hull.join('; '));
check('her bunks are on the crew deck and only there', !bunks.length, bunks.join('; '));
check('an escape trunk from the reactor deck down into OPS, both ends standable, signed and hatched', !trunk.length, trunk.join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
