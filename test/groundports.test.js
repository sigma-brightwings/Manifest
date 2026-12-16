/* groundports.test.js - surface ports on the survey map (2026-12-14).
 *
 *     node test/groundports.test.js
 *
 * Astra: ports that exist should be visible on the planetary survey. Pinned:
 * a surface port shows once its cell is covered, and not before; orbital
 * stations never show on the ground; and the magnetometer's coverage counts. */
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
['rng', 'economy', 'generate', 'galaxy', 'survey'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var Sv = global.Survey, Galaxy = global.Galaxy, Gen = global.Gen;
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }

var found = null, g = Galaxy.build('kawartha');
for (var i = 0; i < g.stars.length && !found; i++) {
  var st = g.stars[i];
  var sys = Gen.generateSystem(st.seed, { faction: g.factionById[st.factionId], allFactions: g.factions });
  (sys.bodies || []).forEach(function (b) {
    if (found || (b.kind !== 'planet' && b.kind !== 'moon')) return;
    var on = Sv.portsOn(b, sys).filter(function (p) { return p.surface && typeof p.lat === 'number'; });
    if (on.length) found = { sys: sys, body: b, port: on[0] };
  });
}
check('a world with a surface port exists to test on', !!found, found ? found.port.name + ' on ' + found.body.name : '');
if (found) {
  var none = { cells: '' };
  check('uncovered ground shows no port', Sv.groundPorts(found.body, found.sys, none).length === 0);
  var a = new Uint8Array(Sv.NCELL);
  a[Sv.cellOfLatLon(found.port.lat, found.port.lon)] = 1;
  var rec = { cells: Sv.packCells(a) };
  var got = Sv.groundPorts(found.body, found.sys, rec);
  check('a covered cell shows the port standing in it', got.some(function (gp) { return gp.port === found.port; }), got.length + ' shown');
  var recM = { cells: '', cellsM: Sv.packCells(a) };
  check('magnetometer coverage counts too', Sv.groundPorts(found.body, found.sys, recM).length >= 1);
  var all = new Uint8Array(Sv.NCELL); for (var k = 0; k < all.length; k++) all[k] = 1;
  var full = Sv.groundPorts(found.body, found.sys, { cells: Sv.packCells(all) });
  check('orbital stations never show on the ground', full.every(function (gp) { return gp.port.surface; }));
  check('a full survey shows every surface port', full.length === Sv.portsOn(found.body, found.sys).filter(function (p) { return p.surface && typeof p.lat === 'number'; }).length, full.length + '');
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
