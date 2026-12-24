/* export-interior.js — a ship's interior, as the game builds it, to a .glb
 * you can walk round in Blender or any glTF viewer (2026-12-16).
 *
 *     node tools/export-interior.js <hullId> [out.glb]
 *     node tools/export-interior.js crawler out/crawler-interior.glb
 *
 * Astra, after the Crawler's tramway moved to starboard of her lift's well
 * (shipdeck.js TRAM_X): "generate a model file for that configuration and
 * ensure that the exits for the tram are in fact in the correct place".
 * The tests check the numbers; this is for looking. Nothing here is a
 * second copy of the layout: it is Render.shipInterior's own meshes.
 *
 * What is in it, each a named node:
 *   - room       every deck's rooms, walls, signs and fittings, in place;
 *   - lift car   the deck lift's car at each of its stops;
 *   - tram       the tram car at each of its platforms (tram @ a, tram @ b);
 *   - gates      the platform gates and trunk hatches shut, with their lamps;
 *   - item: ...  an empty at every control, named with its prompt, so the
 *                outliner lists what each does and where it stands.
 * MIRRORED INTO glTF'S HANDS. The game's axes are left-handed (+x to
 * starboard, +y up, +z toward the bow) and glTF's are right-handed, so
 * written as they stand every sign read backwards in the first render of
 * this file. x is negated on the way out: up and the bow are where they
 * were, starboard is -x, and her lift's well (to port) is at positive x.
 * Faces are flat, coloured per face by the game's palette, and double-
 * sided, since an interior is seen from inside.
 */
'use strict';
var fs = require('fs'), path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require(path.join(ROOT, 'src', m + '.js')); });
var Combat = require(path.join(ROOT, 'src/combat.js'));
require(path.join(ROOT, 'src/crew.js'));
require(path.join(ROOT, 'src/hulls.js'));
require(path.join(ROOT, 'src/walk.js'));
require(path.join(ROOT, 'src/consolekit.js'));
require(path.join(ROOT, 'src/shipdeck.js'));
require(path.join(ROOT, 'src/airlock.js'));
require(path.join(ROOT, 'src/render.js'));
var R = global.Render;

var id = process.argv[2];
if (!id || !Combat.HULLS[id]) {
  console.error('usage: node tools/export-interior.js <hullId> [out.glb]\nhulls: ' + Object.keys(Combat.HULLS).join(', '));
  process.exit(2);
}
var out = process.argv[3] || path.join(ROOT, 'out', id + '-interior.glb');
var h = Combat.HULLS[id];
var d = R.shipInterior({ hullId: id, bornId: id + '-1', dryMass: h.dryMass, cargo: {}, airlock: { ramp: 0 } });
if (!d || !d.meshes || !d.meshes.room) { console.error(id + ' has no interior'); process.exit(1); }
var p = d.plan;

/* ---- colours: the palette's hex, to linear RGB (glTF vertex colours are
 * linear; the game's are sRGB). Anything not hex comes out mid grey. */
function lin(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
function rgb(col) {
  var s = String(col || '');
  var m = /^#?([0-9a-f]{6})$/i.exec(s) || /^#?([0-9a-f]{3})$/i.exec(s);
  if (!m) return [0.2, 0.2, 0.2];
  var hx = m[1].length === 3 ? m[1].replace(/(.)/g, '$1$1') : m[1];
  return [lin(parseInt(hx.slice(0, 2), 16)), lin(parseInt(hx.slice(2, 4), 16)), lin(parseInt(hx.slice(4, 6), 16))];
}

/* ---- the parts ---------------------------------------------------------- */
var parts = [];   // { name, mesh, off }
function add(name, mesh, off) { if (mesh && mesh.f && mesh.f.length) parts.push({ name: name, mesh: mesh, off: off || [0, 0, 0] }); }
add('room', d.meshes.room);
add('portals', d.meshes.portals);
add('fittings', d.meshes.fittings);
add('consoles', d.meshes.kit);
if (d.meshes.car && p.deckY) Object.keys(p.deckY).forEach(function (dk) {
  if (!p.carZ) return;
  add('lift car @ ' + dk, d.meshes.car.body, [0, p.deckY[dk], 0]);
  add('lift doors @ ' + dk, d.meshes.car.doors, [0, p.deckY[dk], 0]);
});
if (p.tram && d.meshes.tram) {
  var ty = p.deckY[p.tram.deck || 'junction'], tx = p.tram.x || 0;
  add('tram @ a (forward platform)', d.meshes.tram, [tx, ty, p.tram.a]);
  add('tram @ b (aft platform)', d.meshes.tram, [tx, ty, p.tram.b]);
}
(d.meshes.cues || []).forEach(function (e, i) {
  var nm = (e.id || e.cue && e.cue.id || 'cue ' + i);
  (e.leaves || []).forEach(function (lm, k) { add(nm + ' gate leaf ' + k, lm); });
  ['on', 'a', 'b', 'red'].forEach(function (k) { if (e.lamps && e.lamps[k]) add(nm + ' lamp ' + k, e.lamps[k]); });
});

/* The controls, as empties: where each stands, at hand height on its deck. */
var markers = [];
p.items.forEach(function (it) {
  if (it.silent || !it.label) return;
  var dk = it.deck || 'main', y = (p.deckY && p.deckY[dk] !== undefined ? p.deckY[dk] : (p.floorY || 0)) + 1.2;
  markers.push({ name: 'item: ' + it.label + (it.to ? '  [to ' + it.to + ']' : '') + '  (' + dk + ')', t: [-it.x, y, it.z] });
});

/* ---- glTF --------------------------------------------------------------- */
var bins = [], byteLen = 0, accessors = [], views = [], meshes = [], nodes = [];
function push(buf, target) {
  var pad = (4 - (buf.length % 4)) % 4;
  views.push({ buffer: 0, byteOffset: byteLen, byteLength: buf.length, target: target });
  bins.push(buf, Buffer.alloc(pad));
  byteLen += buf.length + pad;
  return views.length - 1;
}
parts.forEach(function (pt) {
  var m = pt.mesh, o = pt.off, pos = [], colr = [];
  m.f.forEach(function (f, i) {
    var c = rgb(m.c ? m.c[i] : null);
    for (var k = 1; k + 1 < f.length; k++) {
      [f[0], f[k], f[k + 1]].forEach(function (ix) {
        var v = m.v[ix];
        pos.push(-(v[0] + o[0]), v[1] + o[1], v[2] + o[2]);
        colr.push(c[0], c[1], c[2]);
      });
    }
  });
  if (!pos.length) return;
  var n = pos.length / 3, mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (var i = 0; i < n; i++) for (var a = 0; a < 3; a++) { mn[a] = Math.min(mn[a], pos[i * 3 + a]); mx[a] = Math.max(mx[a], pos[i * 3 + a]); }
  var pb = Buffer.from(new Float32Array(pos).buffer), cb = Buffer.from(new Float32Array(colr).buffer);
  accessors.push({ bufferView: push(pb, 34962), componentType: 5126, count: n, type: 'VEC3', min: mn, max: mx });
  var pa = accessors.length - 1;
  accessors.push({ bufferView: push(cb, 34962), componentType: 5126, count: n, type: 'VEC3' });
  var ca = accessors.length - 1;
  meshes.push({ name: pt.name, primitives: [{ attributes: { POSITION: pa, COLOR_0: ca }, material: 0 }] });
  nodes.push({ name: pt.name, mesh: meshes.length - 1 });
});
markers.forEach(function (mk) { nodes.push({ name: mk.name, translation: mk.t }); });

var gltf = {
  asset: { version: '2.0', generator: 'Manifest tools/export-interior.js' },
  scene: 0,
  scenes: [{ name: id + ' interior', nodes: nodes.map(function (_, i) { return i; }) }],
  nodes: nodes, meshes: meshes, accessors: accessors, bufferViews: views,
  buffers: [{ byteLength: byteLen }],
  materials: [{ name: 'palette', doubleSided: true,
                pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.9 } }]
};
var json = Buffer.from(JSON.stringify(gltf));
json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
var bin = Buffer.concat(bins);
var head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
head.writeUInt32LE(0x46546C67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4E4F534A, 4);
bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004E4942, 4);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([head, jh, json, bh, bin]));
console.log('wrote ' + out + ': ' + meshes.length + ' meshes, ' + markers.length + ' controls, ' +
            (byteLen / 1048576).toFixed(1) + ' MB');
