/* ---- SHE IS IN HER BAY, NOT IN ITS DOORWAY (2027-01-01) ------------------
 * A curtained berth's anchor is its force field's sheet, which hangs in the
 * doorway, and she was stood at the middle of that: half in the bay and half
 * out of it. Astra: she belongs in the bay she is berthed in. So at every
 * such berth of every station, at the smallest size there is, she is further
 * in from the door than her stand is long, on a floor, with the bay's wall
 * clear of the stand, and reads as indoors. */
global.window = global;
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim', 'combat', 'hulls', 'ports', 'render'].forEach(function (m) { require('../src/' + m + '.js'); });
var Gen = global.Gen, Sim = global.Sim, Render = global.Render, V = global.V, fails = 0;
function ok(c, n) { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) fails++; }

(function () {
  var sys = Gen.generateSystem('doorway-sweep'), any = sys.ports.filter(function (p) { return !p.surface && p.docking; })[0];
  var was = Render.portModelFor, seen = 0, bad = [];
  Object.keys(global.PortLib).forEach(function (id) {
    if (/-site-/.test(id) || (Render.PORT_HELD_BACK || {})[id]) return;
    var bs = ((global.PortLib[id].anchors || {}).berths || []).slice().sort(function (a, b) { return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2]; });
    if (!bs.some(function (b) { return b.kind === 'curtain'; })) return;
    Render.portModelFor = function () { return id; };
    try {
      var port = Object.assign({}, any, { id: 'curtain-' + id, radius: 1.29 });
      bs.forEach(function (b, i) {
        /* A yard's curtain is its carriage, and a pod on its side has a
         * level pad built in it. */
        if (b.kind !== 'curtain' || /^yard/.test(id) || Render.berthPad(id, i)) return;
        seen++;
        var off = Gen.berthOffset(port, i, true), r = port.radius * 1000, n = b.normal;
        var inBy = -((off.x - b.mid[0]) * n[0] + (off.y - b.mid[1]) * n[1]) * r;
        if (!(inBy > 100)) bad.push(id + ' ' + i + ' is ' + inBy.toFixed(0) + ' m in from its door');
        var P = [off.x, off.y, off.z + Gen.bayGeometry(port).lift], dn = Render.portSegmentHit(id, P, [P[0], P[1], P[2] - 0.03]);
        /* ...and the port measures the room from there: from under a high
         * door it found the wall and refused the bay to everyone. */
        for (var q = 0; q < 24; q++) if (Render.boomLimit(id, i, [Math.cos(q * Math.PI / 12), Math.sin(q * Math.PI / 12), 0]) * r < 25) { bad.push(id + ' ' + i + ' is measured as tight'); break; }
        if (!dn) bad.push(id + ' ' + i + ' has no floor under it');
        for (var k = 0; k < 16; k++) {
          var c = Math.cos(k * Math.PI / 8) * 36 / r, s = Math.sin(k * Math.PI / 8) * 36 / r;
          if (Render.portSegmentHit(id, P, [P[0] + c, P[1] + s, P[2]])) { bad.push(id + ' ' + i + ' has a wall within 36 m'); break; }
        }
        var B = Sim.portBasis(port, sys, 0), at = V.addScaled(V.addScaled(V.addScaled(B.entrance.pos, B.east, P[0] * port.radius), B.north, P[1] * port.radius), B.up, P[2] * port.radius);
        if (Sim.stationSolidAt(port, at, sys, 0) === Render.SOLID_WALL) bad.push(id + ' ' + i + ' reads as wall');
      });
    } finally { Render.portModelFor = was; }
  });
  ok(seen > 100 && !bad.length, 'a curtained berth is in its bay and not in its doorway (' + seen + ' berths)' + (bad.length ? '  -  ' + bad.length + ': ' + bad.slice(0, 8).join(', ') : ''));
}());

console.log('');
console.log(fails ? fails + ' FAILED' : 'all passed');
process.exit(fails ? 1 : 0);
