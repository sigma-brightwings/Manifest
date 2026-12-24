/* doorstencil.test.js — what a station's doors say.
 *
 *     node test/doorstencil.test.js
 *     node test/doorstencil.test.js 2/4      the second quarter of the library
 *
 * Astra, 2026-12-24: "there should not be windows on the doors that open.
 * There should be a like large sort of stenciled berth number or berth
 * number and its corresponding ship size", with the "yellow and black
 * caution striping" and the shape kept.
 *
 * Over every model in the library: the number is the one the game calls
 * that berth, the size is the art's, it is on both faces of the door and
 * big, it is drawn wherever the leaf has slid to, it shows in every
 * livery, and the door under it is the door the art made.
 */
global.window = global.window || global;
var S = function (f) { return require('../src/' + f); };
S('vec3.js'); S('kepler.js'); S('rng.js'); S('economy.js');
var Gen = S('generate.js');
var PL = S('ports.js');
S('hulls.js'); S('sim.js');
var DS = S('doorstencil.js');
var Render = S('render.js');

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function lum(c) {
  c = String(c).replace(/^!/, '');
  var n = parseInt(c.slice(1, 7), 16);
  return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255;
}

console.log('--- the words ---');
check('a run of three or more is a range', DS.listed([3, 1, 2, 5]) === '1-3 5' && DS.listed([2, 1]) === '1 2');
check('the art\'s SM is written S/M', DS.sizeOf({ cls: 'SM' }) === 'S/M' && DS.sizeOf({ cls: 'L' }) === 'L');
check('and read off the name where the class is missing',
      DS.sizeOf({ node: 'berthSM3Throat' }) === 'S/M' && DS.sizeOf({ node: 'berthL0Throat' }) === 'L');
var noGlyph = [];
'0123456789BERTHSML/- '.split('').forEach(function (ch) { if (!DS.GLYPH[ch]) noGlyph.push(ch); });
check('every character a door can need is cut', !noGlyph.length, noGlyph.join(''));
var bent = [];
Object.keys(DS.GLYPH).forEach(function (ch) {
  DS.GLYPH[ch].p.forEach(function (p) {
    /* Every piece convex, whichever way round it was typed: spray clips
     * them as convex and a dent would come out filled in. */
    var sg = 0;
    for (var i = 0; i < p.length; i++) {
      var a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length];
      var z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (Math.abs(z) < 1e-9) continue;
      if (sg && z * sg < 0) { bent.push(ch); return; }
      sg = z;
    }
  });
});
check('and in convex pieces', !bent.length, bent.join(''));

console.log('--- every door in the library ---');
/* Capture what the frame draws, the way the game draws it. */
var queued = null;
global.GLWorld = {
  available: true,
  queueMesh: function (cam, fr, mesh) { if (queued) queued.push({ mesh: mesh, pos: fr.pos }); return true; },
  setSurface: function (s) { surf = s; }, getSurface: function () { return surf; }, putSurface: function (s) { surf = s; }
};
var surf = null;
var FRAME = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
var CAM = { eye: { x: 0, y: 0, z: 0 } }, SUN = { x: 0, y: 0, z: 1 };

var ids = Object.keys(PL).filter(function (id) { return PL[id] && PL[id].anchors && (PL[id].anchors.berths || []).length; });
var part = /^(\d+)\/(\d+)$/.exec(process.argv[2] || '');
if (part) ids = ids.filter(function (id, i) { return i % part[2] === part[1] - 1; });
var bad = { game: [], number: [], size: [], through: [], blank: [], small: [], lit: [], half: [], off: [], dim: [], stay: [], move: [] };
var doors = 0, stations = 0, sites = 0, faint = 9, smallest = 9, gates = 0, again = [];
ids.forEach(function (id) {
  if (global.PortGeo) global.PortGeo.load(id);
  var d = Render.portDoors(id);
  if (!d || !d.leaves.length) return;
  var site = /-site-/.test(id);
  if (site) sites++; else stations++;
  var raw = PL[id].anchors.berths, order = raw.slice().sort(function (a, b) {
    return a.mid[0] - b.mid[0] || a.mid[1] - b.mid[1] || a.mid[2] - b.mid[2];
  });
  /* The game's own count of them (Gen.berthOffset), so the order above is
   * hers and not this file's idea of it. One size of each design: it casts
   * for every deck on the way. */
  if (/^(ring|spine|yard|cradle|cylinder|refinery|skimmer)-m$/.test(id)) {
    Render.assignPort('orbital', id);
    var port = { id: 'stencil', kind: 'station', role: 'orbital', radius: 1.32 };
    if (Render.portModelFor(port) !== id) bad.game.push(id + ' not assigned');
    else order.forEach(function (b, i) {
      var o = Gen.berthOffset(port, i);
      if (!o || o.cls !== (b.cls || null) || (o.normal || []).join() !== (b.normal || []).join()) bad.game.push(id + ' berth ' + (i + 1));
    });
    Render.assignPort('orbital', null);
    d = Render.portDoors(id);
  }
  var said = {};
  (d.stencils || []).forEach(function (r) {
    if (r.skipped) { gates++; return; }
    var at = id + ' ' + (r.berth !== null ? 'berth ' + (r.berth + 1) : 'entrance ' + r.entrance);
    if (r.berth !== null) {
      said[r.berth] = 1;
      var b = order[r.berth];
      /* Its own number, with any other heavy berth in by the same door. */
      var heavy = order.map(function (s, k) { return k === r.berth || (s.entry === r.berth && s.cls === b.cls) ? k + 1 : 0; }).filter(Boolean);
      if (r.rows[0].berths !== DS.listed(heavy)) bad.number.push(at + ' says ' + r.rows[0].berths);
      if (r.rows[0].size !== (b.cls === 'SM' ? 'S/M' : b.cls)) bad.size.push(at);
      var behind = order.map(function (s, k) { return s.entry === r.berth && s.cls !== b.cls ? k + 1 : 0; }).filter(Boolean);
      if (behind.length && (!r.rows[1] || r.rows[1].berths !== DS.listed(behind))) bad.through.push(at);
    }
    /* A ground port's small bays and vehicle doors stand open, folded into
     * their jambs, and have no face to a pilot. In space every one has. */
    if (site) return;
    doors++;
    var b2 = order[r.berth], ap = d.apertures.filter(function (a) { return a.mid.join() === b2.mid.join(); })[0];
    var high = ap ? Math.min(ap.hb[0], ap.hb[1]) * 2 : 0.12;
    r.sides.forEach(function (s) {
      if (!s.faces) bad.blank.push(at + (s.side > 0 ? ' outside' : ' inside'));
      smallest = Math.min(smallest, s.tall / high);
      if (s.tall < high / 6) bad.small.push(at + ' ' + (s.tall / high).toFixed(2));
    });
    /* Both halves of it wear some. */
    var mine = d.leaves.filter(function (l) { return !l.inner && !l.car && !l.hatch && l.berthMid && l.berthMid.join() === b2.mid.join(); });
    if (mine.filter(function (l) { return l.ink; }).length < 2) bad.half.push(at);
  });
  if (!site) order.forEach(function (b, i) {
    /* Any berth whose own doors part has them lettered. */
    var has = d.leaves.some(function (l) { return !l.inner && !l.car && !l.hatch && l.berthMid && l.berthMid.join() === b.mid.join(); });
    var rec = (d.stencils || []).filter(function (r) { return r.berth === i; })[0];
    if (has && !rec) bad.blank.push(id + ' berth ' + (i + 1));
  });

  d.leaves.forEach(function (l) {
    if (l.car || l.hatch) return;
    var c = l.mesh.c || [];
    /* No lit panel on a door. A leaf does take a few faces of the lamps at
     * the edge of its opening with it (they stand inside the clear opening,
     * so left behind on the hull they stop a ship: tried, and thirteen
     * berths lost their way in, interiors.test.js), and no more. A ground port's
     * leaves have marker lamps of their own, by the art. */
    var glow = 0;
    for (var i = 0; i < c.length; i++) if (typeof c[i] === 'string' && c[i].charAt(0) === '!') glow += /^!#(f2e3a7|ff4639|46df6a)$/.test(c[i]) ? 1 : 99;
    if (!site && glow > 8) bad.lit.push(id + ' ' + l.node + ' ' + glow);
    if (!l.ink) return;
    /* On the plate, not off in space beside it: the ink's box inside the
     * leaf's own, give or take the paint's thickness. */
    for (var k = 0; k < 3; k++) {
      var lo = 9, hi = -9;
      l.mesh.f.forEach(function (f) { f.forEach(function (v) { var x = l.mesh.v[v][k]; if (x < lo) lo = x; if (x > hi) hi = x; }); });
      if (l.ink.v.some(function (v) { return v[k] < lo - 0.0005 || v[k] > hi + 0.0005; })) { bad.off.push(id + ' ' + l.node); break; }
    }
  });

  /* Drawn where the leaf is, open or shut, and it shows in every livery. */
  var lf = d.leaves.filter(function (l) { return l.ink && l.berthMid && !l.field && l.travel > 0; })[0];
  if (lf) {
    [0, 0.5, 1].forEach(function (open) {
      Render.setAccent(null); queued = [];
      Render.drawStationModel(null, CAM, FRAME, 1, SUN, id, '#888', { open: open, inner: 0, berth: 0, berthMid: lf.berthMid }, null);
      var a = queued.filter(function (q) { return q.mesh === lf.mesh; })[0], b = queued.filter(function (q) { return q.mesh === lf.ink; })[0];
      queued = null;
      if (!a || !b) { bad.stay.push(id + ' at ' + open); return; }
      if (a.pos.x !== b.pos.x || a.pos.y !== b.pos.y || a.pos.z !== b.pos.z) bad.stay.push(id + ' at ' + open);
      var gone = Math.sqrt(a.pos.x * a.pos.x + a.pos.y * a.pos.y + a.pos.z * a.pos.z);
      if (Math.abs(gone - lf.travel * open) > 1e-6) bad.move.push(id + ' at ' + open);
    });
    [null, 'outlaw', 'fleet'].forEach(function (skin) {
      ['#5aa0e0', '#e0c040', '#c03030'].forEach(function (own) {
        Render.setAccent(own, skin); queued = [];
        Render.drawStationModel(null, CAM, FRAME, 1, SUN, id, '#888', null, null);
        var i = 0;
        d.leaves.forEach(function (l) {
          if (!l.ink) return;
          while (i < queued.length && queued[i].mesh.f !== l.mesh.f) i++;
          var plate = queued[i], ink = queued[i + 1];
          if (!plate || !ink || ink.mesh.f !== l.ink.f) { bad.stay.push(id + ' in ' + skin); return; }
          /* The ink names the paint it lies on; what does that paint come
           * out as? */
          var on = {};
          l.mesh.c.forEach(function (c, k) { var p = DS.paintOf(c); if (p) (on[p] = on[p] || {})[plate.mesh.c[k]] = 1; });
          var seen = {};
          l.ink.c.forEach(function (c, k) { seen[c] = ink.mesh.c[k]; });
          Object.keys(DS.INKS).forEach(function (p) {
            var got = seen[DS.INKS[p].col];
            if (!got || !on[p]) return;
            Object.keys(on[p]).forEach(function (c) {
              var dl = Math.abs(lum(got) - lum(c));
              faint = Math.min(faint, dl);
              if (dl < 0.18) bad.dim.push(id + ' ' + (skin || 'civil') + ' ' + own + ' ' + p + ' ' + got + ' on ' + c);
            });
          });
        });
        queued = null;
      });
    });
    Render.setAccent(null);
  }
  /* The same door reads the same for ever. */
  if (again.length < 3) {
    var copy = { hull: d.hull, apertures: d.apertures, leaves: d.leaves.map(function (l) { var o = {}; for (var k in l) if (k !== 'ink') o[k] = l[k]; return o; }) };
    DS.paint(copy, raw, PL[id].entrances);
    again.push(JSON.stringify(copy.leaves.map(function (l) { return l.ink || null; })) === JSON.stringify(d.leaves.map(function (l) { return l.ink || null; })));
  }
  if (global.PortGeo && global.PortGeo.unload) global.PortGeo.unload(id);
});
function none(what, list, d) { check(what, !list.length, list.length ? list.length + ': ' + list.slice(0, 6).join('; ') : d); }
check('the library was there to read', part ? doors > 0 : stations > 40 && sites > 10 && doors > 100, stations + ' stations, ' + sites + ' ground ports, ' + doors + ' doors in space, ' + gates + ' gates inside left bare');
none('berths are counted here as the game counts them', bad.game);
none('the number is the one the game calls that berth', bad.number);
none('the size is the art\'s own class for it', bad.size);
none('a heavy door lists the berths reached through it', bad.through);
none('every door that opens in space is lettered, inside and out', bad.blank);
none('on both halves', bad.half);
none('and large: the number at least a sixth of the opening\'s short side', bad.small, 'smallest ' + smallest.toFixed(2));
none('the paint is on the plate', bad.off);
none('no lit panel on a door', bad.lit);
none('it is drawn where its leaf is, shut, half open and open', bad.stay);
none('and the leaf still slides as far as it did', bad.move);
none('it shows on the paint under it in every livery', bad.dim, 'faintest ' + faint.toFixed(2));
check('no dice in it', again.length === 3 && again.every(Boolean));

console.log('--- windows ---');
(function () {
  function towns(id) {
    if (global.PortGeo) global.PortGeo.load(id);
    var d = Render.portDoors(id), hull = null, leaf = [];
    global.GLWorld.queueMesh = function (cam, fr, mesh) {
      if (mesh.f === d.hull.f) hull = !!(surf && surf.town);
      d.leaves.forEach(function (l) { if (mesh.f === l.mesh.f) leaf.push(!!(surf && surf.town)); });
      return true;
    };
    surf = { seed: 1, style: 0 };
    Render.drawStationModel(null, CAM, FRAME, 1, SUN, id, '#888', null, null);
    var after = !!(surf && surf.town);
    surf = null;
    return { hull: hull, leaf: leaf.some(Boolean), leaves: leaf.length, after: after };
  }
  var o = ['ring-m', 'spine-m', 'yard-m', 'cradle-m', 'cylinder-m', 'refinery-m', 'mountain-site-m'].map(towns);
  check('no station wears the painted rows', o.every(function (t) { return t.hull === false && !t.leaf && t.leaves; }));
  var g = ['pad-site-m', 'runway-city-site-m'].map(towns);
  check('a town port\'s halls do, and her doors do not', g.every(function (t) { return t.hull === true && !t.leaf && t.leaves; }));
  check('and the setting is given back', o.concat(g).every(function (t) { return !t.after; }));
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
