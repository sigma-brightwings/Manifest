/* universe-fingerprint.js - what a saved career stands on, reduced to short hashes.
 *
 * A save stores only what the player changed; everything else regenerates
 * from the seed on load (save.js says so in its first lines). So a career is
 * only as safe as the generator is still: if a change to generate.js or
 * galaxy.js moves a star, a planet's orbit or a port, every career docked in
 * that place wakes up somewhere that no longer exists - and nothing said so.
 *
 * Save epochs (save.js VERSION) are the deliberate way to break that. This is
 * the tripwire for the accidental way. It hashes every star in the cluster and
 * every body and port in a sample of systems, ONE HASH PER THING, keyed by id,
 * so test/universe-pin.test.js can tell three cases apart:
 *
 *   added   - a new id (a resort pad, a dig's port). Old careers never knew
 *             it; additive, allowed, reported for information.
 *   moved   - an id that exists in the pin but hashes differently now.
 *   removed - an id in the pin that is gone.
 *
 * Moved and removed are what break a career, and they fail the suite unless
 * the epoch was bumped (then re-pin: node tools/pin-universe.js).
 *
 * Numbers are rounded to 9 significant figures so the pin survives a change of
 * machine or Node's Math library, but not a change of meaning. */
'use strict';
global.window = global;
require('../src/vec3.js');
require('../src/economy.js');
var Gen = require('../src/generate.js');
var Galaxy = require('../src/galaxy.js');
var crypto = require('crypto');

var SEEDS = ['kawartha', 'manifest'];
var SYSTEM_STRIDE = 15;          // every 15th star, plus home: 31 systems a seed

function r(x) { return (typeof x === 'number' && isFinite(x)) ? Number(x.toPrecision(9)) : x; }
function h(obj) { return crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex').slice(0, 10); }
/* Bodies and ports link to each other by object (parentBody, children), so
 * anything printed is reduced to its id first or JSON would go round forever. */
function ref(x) { return (x && typeof x === 'object') ? x.id : x; }
function orbit(o) {
  if (!o) return null;
  return [ref(o.parent), r(o.a), r(o.e), r(o.inc), r(o.lan), r(o.argp), r(o.m0)];
}

function starPrint(s) {
  return h([s.seed, r(s.x), r(s.y), r(s.z), s.name, s.cls, r(s.temp), s.factionId,
            !!s.restricted, !!s.blackSite]);
}
/* A station raised to generate.js STATION_MIN keeps the radius it was dealt as
 * dealtRadius. asDealt prints it at that, so the pin test can tell a station
 * that was made bigger where it stands from one that moved. */
function bodyPrint(b, asDealt) {
  return h([b.name, b.kind, b.type, r(b.mass), r(asDealt && b.dealtRadius || b.radius), orbit(b.orbit), ref(b.parentBody),
            !!b.habitable, b.atmosphere ? r(b.atmosphere.pressure) : null]);
}
function portPrint(p) {
  return h([p.name, p.kind, p.type, ref(p.parentBody), orbit(p.orbit), r(p.lat), r(p.lon),
            r(p.elevation), !!p.surface, !!p.underground, ref(p.faction),
            p.market && p.market.role]);
}

function fingerprint(asDealt) {
  var out = {};
  SEEDS.forEach(function (seed) {
    var g = Galaxy.build(seed);
    var rec = { stars: {}, systems: {} };
    g.stars.forEach(function (s) { rec.stars[s.id] = starPrint(s); });
    g.stars.forEach(function (s, i) {
      if (i !== 0 && i % SYSTEM_STRIDE) return;
      var sys = Gen.generateSystem(s.seed, Galaxy.systemOpts(g, s));
      var things = {};
      (sys.bodies || []).forEach(function (b) { things['b:' + b.id] = bodyPrint(b, asDealt); });
      (sys.ports || []).forEach(function (p) { things['p:' + p.id] = portPrint(p); });
      rec.systems[s.id] = things;
    });
    out[seed] = rec;
  });
  return out;
}

/* Compare a fresh print against a pin. Returns {added, moved, removed}, each a
 * list of 'seed/where/id' strings. */
function compare(pin, now) {
  var res = { added: [], moved: [], removed: [] };
  function cmp(a, b, where) {
    Object.keys(a).forEach(function (k) {
      if (!(k in b)) res.removed.push(where + k);
      else if (a[k] !== b[k]) res.moved.push(where + k);
    });
    Object.keys(b).forEach(function (k) { if (!(k in a)) res.added.push(where + k); });
  }
  Object.keys(pin).forEach(function (seed) {
    var P = pin[seed], N = now[seed];
    if (!N) { res.removed.push(seed + ' (whole seed)'); return; }
    cmp(P.stars, N.stars, seed + '/star/');
    Object.keys(P.systems).forEach(function (sid) {
      if (!N.systems[sid]) { res.removed.push(seed + '/system/' + sid); return; }
      cmp(P.systems[sid], N.systems[sid], seed + '/' + sid + '/');
    });
  });
  return res;
}

module.exports = { fingerprint: fingerprint, compare: compare, SEEDS: SEEDS };
