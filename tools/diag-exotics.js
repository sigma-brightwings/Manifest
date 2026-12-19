/* diag-exotics.js - the stranger suns, measured (2026-12-17).
 *
 *     node tools/diag-exotics.js [seed ...]
 *
 * Builds every appended exotic system (galaxy.js appendExotics) in each
 * seed and prints, per kind: how many, planets, the closest planet in star
 * radii (a giant must not have swallowed one), the outermost orbit in AU,
 * habitable worlds, ports, and the spread of metallicity. Doctrine 6: look
 * at this before choosing any number that gates on these systems. */
global.window = global;
var path = require('path');
['vec3', 'rng', 'kepler', 'slipspace', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat',
 'rings', 'survey'].forEach(function (m) { require(path.join(__dirname, '..', 'src', m + '.js')); });
var Gen = global.Gen, Galaxy = global.Galaxy, Survey = global.Survey;
var AU = 1.495978707e8;
var seeds = process.argv.slice(2);
if (!seeds.length) seeds = ['kawartha', 'eridani', 'ostara', 'x1', 'x2'];
var by = {};
seeds.forEach(function (seed) {
  var g = Galaxy.build(seed);
  g.stars.forEach(function (st) {
    if (!st.exotic) return;
    var sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(g, st));
    var star = sys.root;
    var pl = sys.bodies.filter(function (b) { return b.kind === 'planet'; });
    var minR = Infinity, maxA = 0;
    pl.forEach(function (p) { minR = Math.min(minR, p.orbit.a / star.radius); maxA = Math.max(maxA, p.orbit.a / AU); });
    var k = by[st.exotic] = by[st.exotic] || { n: 0, planets: 0, minR: Infinity, maxA: 0, hab: 0, ports: 0, claimed: 0, feh: [], ore: [] };
    k.n++; k.planets += pl.length; k.minR = Math.min(k.minR, minR); k.maxA = Math.max(k.maxA, maxA);
    k.hab += pl.filter(function (p) { return p.habitable; }).length;
    k.ports += (sys.ports || []).length; if (st.factionId) k.claimed++;
    k.feh.push(sys.metallicity);
    pl.forEach(function (p) {
      Survey.deposits(p, sys).forEach(function (r) { if (r.cid === 'rare') k.ore.push(r.grade); });
    });
  });
});
function q(a, f) { a = a.slice().sort(function (x, y) { return x - y; }); return a.length ? a[Math.floor((a.length - 1) * f)] : NaN; }
Object.keys(by).forEach(function (kind) {
  var k = by[kind];
  console.log(kind.padEnd(6), 'n', String(k.n).padStart(3), ' planets/sys', (k.planets / k.n).toFixed(1),
    ' closest', k.minR.toFixed(1) + ' R*', ' outermost', k.maxA.toFixed(0) + ' AU',
    ' habitable', k.hab, ' claimed', k.claimed, ' ports', k.ports,
    ' [Fe/H] p10/50/90', q(k.feh, 0.1), q(k.feh, 0.5), q(k.feh, 0.9),
    ' rare grade p50/90', q(k.ore, 0.5).toFixed(2), q(k.ore, 0.9).toFixed(2));
});
