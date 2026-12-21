// Where does a jump come out today, how far from the aimed world, and how hard is the wind there?
var root = require('path').join(__dirname, '..', 'src') + '/';
global.window = global;
['vec3','rng','kepler','economy','generate','sim'].forEach(function (m) { require(root + m + '.js'); });
require(root + 'combat.js'); require(root + 'hulls.js');
var Gen = global.Gen, Sim = global.Sim, V = global.Vec3 || global.V, Combat = global.Combat;
var Galaxy = require(root + 'galaxy.js');
var AU = 1.495978707e8, C = 299792.458;
var sh = { hullId: 'talon', cargo: {}, credits: 5000, fittings: [] }; Combat.initShip(sh); Sim.refreshShip(sh);
var topC = Combat.cruiseTopC(sh);
var rows = [];
['kawartha','beaverton','driftwood'].forEach(function (seed) {
  var gal = Galaxy.build(seed);
  for (var i = 0; i < gal.stars.length && i < 60; i++) {
    var st = gal.stars[i], sys;
    try { sys = Gen.generateSystem(st.seed, Galaxy.systemOpts(gal, st)); } catch (e) { continue; }
    var best = null, dev = -1;
    (sys.ports || []).forEach(function (p) { if (p.market && p.market.dev > dev) { dev = p.market.dev; best = p; } });
    if (!best) continue;
    var host = best.parentBody, sun = sys.root;
    if (!host || !host.orbit || !(sun.mu > 0)) continue;
    var sP = Sim.bodyPosition(sun, sys, 0), hP = Sim.bodyPosition(host, sys, 0);
    var d = Math.hypot(hP.x - sP.x, hP.y - sP.y, hP.z - sP.z);
    var R = Math.max(sys.frostLine || 0, (sys.hzOuter || 0) * 1.6, d * 1.25);
    var which = R === d * 1.25 ? 'host' : R === (sys.frostLine || 0) ? 'frost' : 'hz';
    var L = sun.luminosity || 1;
    rows.push({ seed: seed, i: i, ex: sun.exotic || '', L: L, hAU: d / AU, RAU: R / AU, stand: (R - d) / AU, which: which,
                kArr: Math.min(1, 0.6 * Math.sqrt(L) / Math.pow(R / AU, 2)), kHost: Math.min(1, 0.6 * Math.sqrt(L) / Math.pow(d / AU, 2)),
                hostR: host.radius });
  }
});
function q(a, f) { a = a.map(f).sort(function (x, y) { return x - y; }); var n = a.length; return 'min ' + a[0].toFixed(3) + '  q1 ' + a[n >> 2].toFixed(3) + '  med ' + a[n >> 1].toFixed(3) + '  q3 ' + a[(3 * n) >> 2].toFixed(3) + '  max ' + a[n - 1].toFixed(3); }
console.log('systems', rows.length, '| talon cruise top', topC.toFixed(0) + 'c =', (topC * C / AU).toFixed(2), 'AU/s');
var by = {}; rows.forEach(function (r) { by[r.which] = (by[r.which] || 0) + 1; }); console.log('what sets the exit radius:', JSON.stringify(by));
console.log('host world from star, AU :', q(rows, function (r) { return r.hAU; }));
console.log('exit radius, AU          :', q(rows, function (r) { return r.RAU; }));
console.log('standoff exit-host, AU   :', q(rows, function (r) { return r.stand; }));
console.log('standoff / host distance :', q(rows, function (r) { return r.stand / r.hAU; }));
console.log('standoff at top cruise, s:', q(rows, function (r) { return r.stand * AU / (topC * C); }));
console.log('standoff in host radii   :', q(rows, function (r) { return r.stand * AU / r.hostR; }));
console.log('wind k at the exit       :', q(rows, function (r) { return r.kArr; }));
console.log('wind k at the host world :', q(rows, function (r) { return r.kHost; }));
console.log('exotic rows:', rows.filter(function (r) { return r.ex; }).map(function (r) { return r.ex + ' L' + r.L.toFixed(2) + ' h' + r.hAU.toFixed(2) + ' R' + r.RAU.toFixed(2) + ' kA' + r.kArr.toFixed(3) + ' kH' + r.kHost.toFixed(3); }).join(' | '));
