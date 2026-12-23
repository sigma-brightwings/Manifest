/* exotics.test.js - the stranger suns and metallicity (2026-12-17).
 *
 *     node test/exotics.test.js
 *
 * Astra asked for "a more normal distribution of star types, with some of
 * the more exotic ones more available than they are in our own galaxy",
 * tied to metallicity, "and that metallicity can tell a player exactly how
 * rich the ore and of what type". She chose to ADD the exotics and keep
 * every map. Pinned:
 *  - every star that existed keeps its place, name, class, flag,
 *    restriction and black site, and its trade lanes (galaxy.js
 *    appendExotics, slipspace.js lanesFrom);
 *  - the appended stars: about one in nine, all four kinds across a few
 *    seeds, none crowding or stranded, pulsars never claimed;
 *  - each kind is the thing it says it is (radius, light, temperature),
 *    a giant has swallowed nothing it should not hold, a white dwarf's
 *    survivors are cold, a pulsar's worlds are bare;
 *  - metallicity is seeded, spread like the solar neighbourhood, and leans
 *    the way each kind's age says;
 *  - it moves the ground: grade and presence of ore, rare metals and
 *    fissiles, a pulsar's r-process on top, water untouched, capped;
 *  - a pulsar's wind heats a hull at the distance it is meant to.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

['vec3', 'rng', 'kepler', 'slipspace', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat',
 'rings', 'survey'].forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var Gen = global.Gen, Galaxy = global.Galaxy, Survey = global.Survey, Sim = global.Sim, Slip = global.Slipspace;
var AU = 1.495978707e8, R_SUN = 696340;
var SEEDS = ['kawartha', 'eridani', 'ostara', 'x1', 'x2'];

console.log('--- nothing that was here moved ---');
var g = Galaxy.build('kawartha'), g0 = Galaxy.build('kawartha', { noExotics: true });
var nOrig = g0.stars.length;
var same = true, firstDiff = null;
for (var i = 0; i < nOrig; i++) {
  var a = g.stars[i], b = g0.stars[i];
  var ka = JSON.stringify([a.id, a.seed, a.x, a.y, a.z, a.name, a.cls, a.factionId, a.restricted || null, a.blackSite || null]);
  var kb = JSON.stringify([b.id, b.seed, b.x, b.y, b.z, b.name, b.cls, b.factionId, b.restricted || null, b.blackSite || null]);
  if (ka !== kb) { same = false; firstDiff = firstDiff || a.id; }
}
check('every existing star keeps its place, name, class, flag and allocations', same, firstDiff || (nOrig + ' stars'));
check('the factions and their capitals are the ones they were',
      JSON.stringify(g.factions) === JSON.stringify(g0.factions));
var lanesSame = true;
for (i = 0; i < nOrig; i += 7) {
  var la = Slip.lanesFrom(g, g.stars[i]).map(function (l) { return JSON.stringify(l); }).join('|');
  var lb = Slip.lanesFrom(g0, g0.stars[i]).map(function (l) { return JSON.stringify(l); }).join('|');
  if (la !== lb) { lanesSame = false; break; }
}
check('and every existing lane runs where it ran', lanesSame, lanesSame ? '' : 'differs at ' + g.stars[i].id);
var sysA = Gen.generateSystem(g.stars[5].seed, Galaxy.systemOpts(g, g.stars[5]));
var sysB = Gen.generateSystem(g0.stars[5].seed, Galaxy.systemOpts(g0, g0.stars[5]));
check('a system builds the same in either galaxy',
      JSON.stringify(sysA.bodies.map(function (x) { return [x.id, x.type, x.mass]; })) ===
      JSON.stringify(sysB.bodies.map(function (x) { return [x.id, x.type, x.mass]; })));

console.log('--- the appended stars ---');
var ex = g.stars.slice(nOrig);
/* The magnetars (2026-12-16, magnetars.test.js) come after these from
 * their own pass, a fixed few a map; the one-in-eight is the stranger
 * suns' own. */
var exSuns = ex.filter(function (s) { return Gen.EXOTIC_ORDER.indexOf(s.exotic) >= 0; });
check('about one for every eight that were here', Math.abs(exSuns.length - Math.round(nOrig / Galaxy.EXOTIC_PER)) <= 2,
      exSuns.length + ' of ' + g.stars.length);
check('all of them exotic, none of the originals', ex.every(function (s) { return !!s.exotic; }) &&
      g.stars.slice(0, nOrig).every(function (s) { return !s.exotic; }));
var kinds = {};
SEEDS.forEach(function (sd) { Galaxy.build(sd).stars.forEach(function (s) { if (s.exotic) kinds[s.exotic] = (kinds[s.exotic] || 0) + 1; }); });
check('across five seeds, all four kinds turn up', Gen.EXOTIC_ORDER.every(function (k) { return kinds[k] > 0; }), JSON.stringify(kinds));
check('white dwarfs commonest, pulsars rarest', kinds.wd > kinds.giant && kinds.giant > kinds.B && kinds.B > kinds.ns);
var crowd = false, stranded = false;
ex.forEach(function (s) {
  var nd = Infinity;
  g.stars.forEach(function (o) { if (o !== s) { var d = Galaxy.distance3(s, o); if (d < 1.1) crowd = true; nd = Math.min(nd, d); } });
  if (nd > Galaxy.EXOTIC_REACH + 1e-9) stranded = true;
});
check('none closer than the minimum separation to anything', !crowd);
check('and none stranded', !stranded);
check('no pulsar is anyone\'s', SEEDS.every(function (sd) {
  return Galaxy.build(sd).stars.every(function (s) { return s.exotic !== 'ns' || !s.factionId; });
}));
check('the same seed appends the same suns', JSON.stringify(Galaxy.build('kawartha').stars.slice(nOrig)) === JSON.stringify(ex));
check('they run no scheduled service', ex.every(function (s) { return Slip.lanesFrom(g, s).length === 0; }));
check('the kind rides in the seed', ex.every(function (s) { return Gen.exoticKind(s.seed) === s.exotic; }) &&
      Gen.exoticKind('kawartha') === null && Gen.exoticKind('kawartha:s3') === null);

console.log('--- each kind is what it says ---');
function oneOf(kind) {
  for (var k = 0; k < SEEDS.length; k++) {
    var gg = Galaxy.build(SEEDS[k]);
    var st = gg.stars.filter(function (s) { return s.exotic === kind; })[0];
    if (st) return { g: gg, star: st, sys: Gen.generateSystem(st.seed, Galaxy.systemOpts(gg, st)) };
  }
  return null;
}
var WD = oneOf('wd'), GI = oneOf('giant'), BS = oneOf('B'), NS = oneOf('ns');
check('a white dwarf is Earth-sized, hot and dim',
      WD.sys.root.radius > 4000 && WD.sys.root.radius < 12000 && WD.sys.root.temp >= 6000 && WD.sys.root.luminosity < 0.1,
      Math.round(WD.sys.root.radius) + ' km, ' + WD.sys.root.temp + ' K, ' + WD.sys.root.luminosity.toPrecision(2) + ' L');
check('a giant is tens of suns across, cool and bright',
      GI.sys.root.radius >= 10 * R_SUN && GI.sys.root.temp < 5000 && GI.sys.root.luminosity > 20,
      (GI.sys.root.radius / R_SUN).toFixed(0) + ' R_sun, ' + GI.sys.root.luminosity.toFixed(0) + ' L');
check('a B star is over ten thousand K', BS.sys.root.temp > 10000 && /^B/.test(BS.sys.root.type));
check('a neutron star is a dozen km across and hot as anything',
      NS.sys.root.radius >= 11 && NS.sys.root.radius <= 13 && NS.sys.root.temp > 2e5,
      NS.sys.root.radius.toFixed(1) + ' km');
var pv = Gen.starPreview(GI.star.seed);
check('the preview and the system agree on the star',
      pv.radius === GI.sys.root.radius && pv.name === GI.sys.root.name && pv.cls === GI.sys.root.type &&
      pv.luminosity === GI.sys.root.luminosity);
var gotGiantPlanetsOk = true, wdCold = true, nsBare = true;
SEEDS.forEach(function (sd) {
  var gg = Galaxy.build(sd);
  gg.stars.forEach(function (st) {
    if (!st.exotic || st.exotic === 'B') return;
    var sy = Gen.generateSystem(st.seed, Galaxy.systemOpts(gg, st));
    var pl = sy.bodies.filter(function (x) { return x.kind === 'planet'; });
    if (pl.length < 3) gotGiantPlanetsOk = false;
    pl.forEach(function (p) {
      if (st.exotic === 'giant' && p.orbit.a < 3 * sy.root.radius) gotGiantPlanetsOk = false;
      if (st.exotic === 'wd' && p.habitable) wdCold = false;
      if (st.exotic === 'ns' && (p.type === 'terran' || p.type === 'ocean' || p.habitable)) nsBare = false;
    });
  });
});
check('no giant holds a world inside three of its radii, and every remnant keeps three', gotGiantPlanetsOk);
check('a white dwarf\'s survivors are all cold', wdCold);
check('a pulsar\'s worlds are bare rock', nsBare);
check('an exotic stands alone', !WD.sys.stars || WD.sys.stars.length <= 1);

console.log('--- metallicity ---');
/* The old halo stars (starvariants.test.js) are visitors from outside the
 * neighbourhood by design, so the neighbourhood's spread is read without them. */
var fe = g.stars.slice(0, nOrig).filter(function (s) { return s.variant !== 'halo'; }).map(function (s) { return s.metallicity; });
var mean = fe.reduce(function (x, y) { return x + y; }, 0) / fe.length;
var sd = Math.sqrt(fe.reduce(function (x, y) { return x + (y - mean) * (y - mean); }, 0) / fe.length);
check('every star has one', g.stars.every(function (s) { return typeof s.metallicity === 'number'; }));
check('spread like the solar neighbourhood', Math.abs(mean) < 0.05 && sd > 0.15 && sd < 0.25,
      'mean ' + mean.toFixed(3) + ', sd ' + sd.toFixed(3));
check('seeded, not rolled', Gen.metallicityOf('kawartha:s9', null) === Gen.metallicityOf('kawartha:s9', null));
var byKind = {};
SEEDS.forEach(function (sdd) { Galaxy.build(sdd).stars.forEach(function (s) {
  var k = s.exotic || 'main'; (byKind[k] = byKind[k] || []).push(s.metallicity); }); });
function avg(a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }
check('old suns lean poor, young ones rich', avg(byKind.wd) < avg(byKind.main) && avg(byKind.giant) < avg(byKind.main) &&
      avg(byKind.B) > avg(byKind.main), ['wd', 'giant', 'main', 'B', 'ns'].map(function (k) { return k + ' ' + avg(byKind[k]).toFixed(2); }).join(', '));
check('and the system carries its star\'s', sysA.metallicity === g.stars[5].metallicity && sysA.root.metallicity === sysA.metallicity);

console.log('--- the ground follows ---');
check('more iron, more ore', Survey.metalFactor(0.3, 'ores') > 1.5 && Survey.metalFactor(-0.5, 'ores') < 0.5);
check('rare metals follow harder than ore', Survey.metalFactor(0.3, 'rare') > Survey.metalFactor(0.3, 'ores'));
check('water and hydrogen do not care', Survey.metalFactor(0.5, 'water') === 1 && Survey.metalFactor(0.5, 'hydrogen') === 1);
check('a pulsar doubles rare and fissile on top', Math.abs(Survey.metalFactor(0, 'rare', 'ns') - 2) < 1e-9 &&
      Survey.metalFactor(0, 'ores', 'ns') === 1);
// One real world, its star's reading swapped: same hash, moved grades.
var host = sysA.bodies.filter(function (x) { return x.kind === 'planet' && (x.type === 'rocky' || x.type === 'molten'); })[0] ||
           sysA.bodies.filter(function (x) { return x.kind === 'planet'; })[0];
function gradesAt(feh, exo) {
  var fake = Object.assign({}, sysA, { metallicity: feh, exotic: exo || undefined });
  var out = {};
  Survey.deposits(host, fake).forEach(function (r) { out[r.cid] = r.grade; });
  return out;
}
var poor = gradesAt(-0.5), sol = gradesAt(0), rich = gradesAt(0.4);
check('the same world reads richer round a richer star', (rich.ores || 0) > (sol.ores || 0) && (sol.ores || 0) > (poor.ores || 0),
      host.type + ' ores ' + [poor.ores, sol.ores, rich.ores].map(function (x) { return (x || 0).toFixed(2); }).join(' / '));
check('never past 0.95', Object.keys(gradesAt(0.6, 'ns')).every(function (k) { return gradesAt(0.6, 'ns')[k] <= 0.95; }));
var presRich = 0, presPoor = 0;
g.stars.slice(0, 120).forEach(function (st) {
  var sy = Gen.generateSystem(st.seed, Galaxy.systemOpts(g, st));
  sy.bodies.forEach(function (x) {
    if (x.kind !== 'planet') return;
    var f1 = Object.assign({}, sy, { metallicity: 0.4 }), f2 = Object.assign({}, sy, { metallicity: -0.4 });
    if (Survey.deposits(x, f1).some(function (r) { return r.cid === 'rare'; })) presRich++;
    if (Survey.deposits(x, f2).some(function (r) { return r.cid === 'rare'; })) presPoor++;
  });
});
check('and a rich sky has rare metals on more of its worlds', presRich > presPoor * 1.4, presRich + ' against ' + presPoor);
var belt = { id: 'tb', ice: 0.2, metal: 0.3, fields: [1, 2] };
var b0 = Survey.deposits(Object.assign({ kind: 'belt' }, belt), null);
var b1 = Survey.deposits(Object.assign({ kind: 'belt', metallicity: 0.4 }, belt), null);
function gOf(rows, cid) { var r = rows.filter(function (x) { return x.cid === cid; })[0]; return r ? r.grade : 0; }
check('a belt reads its own stamp, with no system in hand', gOf(b1, 'ores') > gOf(b0, 'ores') && gOf(b1, 'water') === gOf(b0, 'water'));
var stamped = Gen.generateSystem(g.stars[5].seed, Galaxy.systemOpts(g, g.stars[5]));
check('and the generator stamps every belt and ring', (stamped.belts || []).every(function (bb) { return bb.metallicity === stamped.metallicity; }) &&
      stamped.bodies.every(function (x) { return !x.ring || x.ring.metallicity === stamped.metallicity; }));
var rd = Survey.metallicityReading(0.31);
check('the chart says it in words and multiples', /\[Fe\/H\] \+0\.31/.test(rd.line) && /metal-rich/.test(rd.line) && /ore \u00d71\.8/.test(rd.line), rd.line);
check('a pulsar\'s reading names the r-process', /r-process/.test(Survey.metallicityReading(0.2, 'ns').line));

console.log('--- a pulsar\'s wind ---');
var nsPos = Sim.bodyState(NS.sys.root, NS.sys, 0).pos;
function at(au) { return { x: nsPos.x + au * AU, y: nsPos.y, z: nsPos.z }; }
var f08 = Sim.pulsarFlux(at(Sim.PULSAR_SAFE_AU), NS.sys, 0);
check('a bare hull just holds at the safe distance', Math.abs(f08 - 18) < 0.5, f08.toFixed(2));
check('and it goes as the inverse square', Math.abs(Sim.pulsarFlux(at(Sim.PULSAR_SAFE_AU / 2), NS.sys, 0) / f08 - 4) < 0.05);
check('an ordinary star has no wind', Sim.pulsarFlux(at(0.01), sysA, 0) === 0);
var ship = { pos: at(0.04), vel: { x: 0, y: 0, z: 0 } };
check('and the ship feels it', Sim.heatFlux ? Sim.heatFlux(ship, NS.sys, 0) >= Sim.pulsarFlux(ship.pos, NS.sys, 0) - 1e-9 : true);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
