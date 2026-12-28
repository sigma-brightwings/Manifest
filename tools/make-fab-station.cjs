#!/usr/bin/env node
/* make-fab-station.cjs - the microchip station's model, built from numbers
 * (2026-12-25).
 *
 *     node tools/make-fab-station.cjs          writes ref/ports/fab-{s,m,l}.glb, and the
 *                                              market's picture, ref/icons/good_chips.glb
 *     node tools/skin-liveries.cjs             then their navy and Syndicate skins
 *     node tools/glb2hulls.js <those files> <scratch>/ports.js --ports
 *     node tools/merge-ports.cjs <scratch>     into src/ports.js
 *     npm run pack
 *
 * WHAT IT IS. Chips want no weight while they are made (no convection in the
 * melt, no sag in the film, no dust that settles) and ships, crates and crew
 * want some. So the station is a hub lying on its side with the fabs in it,
 * where there is no weight, and everything that wants a floor hung off it on
 * two spokes: the ships' lift and the freight lift. The reactor, its shield
 * and the water are on the opposite mast, as far from both as can be.
 *
 * It does not turn. The decks at the pod make its weight, and it thins to
 * nothing at the hub (sim.js stationWeight); fabfloor.js has the sums on why
 * a turning one would throw you at the wall of its own lift.
 *
 * WHY ONE POD AND NOT A RIM. Every hull in the game stands with its deck
 * under it on the port's +z, whatever station it is in. So "out from the
 * hub" is "down" in exactly one direction, and the berths go there. It is also what
 * keeps it from being read as a ring: there is no wheel anywhere on it.
 *
 * WHY THE HEAVY BAY IS IN THE HUB. A ship comes in along the hub's axis and
 * the lift takes a small or medium hull out to its weight from beside the
 * spokes' root. A heavy hull stays at the hub, where she weighs nothing and
 * no spoke has to carry her.
 *
 * THE BAYS ARE ASTRA'S. The heavy bay's portal and inner gate are lifted
 * whole out of cylinder-m, the small bays' curtains out of spine-m and the
 * hoarding out of ring-m, so the doors, lamps and stripes are the same parts
 * every other station has, and the converter and the game read them the same
 * way. Everything round them is plain shapes, made here.
 *
 * Axes are glTF's: +Y up, +Z the way the heavy bay faces. The hub's axis is
 * the line x = 0, y = 0. Units are the art's, as in the models it borrows
 * from: a heavy bay's door is 25 high. */
'use strict';
var fs = require('fs'), path = require('path'), zlib = require('zlib');
var ROOT = path.resolve(__dirname, '..');
var OUT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'ref', 'ports');
var PORTS = path.join(ROOT, 'ref', 'ports');
var TAU = Math.PI * 2;

/* ---- the three sizes ----------------------------------------------------
 * Size is how much traffic a port handles, so it sets the berths; the fab
 * grows with it, a disc or two at a time. `g` is the pod gallery's
 * half-length, `front`/`back` where its side berths are along it. */
var SIZES = {
  s: { discs: 4, g: 13.5, front: [0], back: [] },
  m: { discs: 6, g: 28, front: [-17, 17], back: [] },
  l: { discs: 8, g: 42, front: [-30, 30], back: [-31, 31] }
};
var FLOOR = -12.5;                 // the heavy bay's deck
var POD = -82;                     // the pod's deck: the lift runs from one to the other
var LZ = 16;                       // the ships' lift, along the axis
var FZ = -7;                       // the freight lift, behind it, at the fab's own door
var MOUTH = 58;                    // the heavy bay's portal

/* ---- matrices, column-major, as glTF ------------------------------------ */
var ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  var o = [];
  for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
}
function local(n) {
  if (n.matrix) return n.matrix.slice();
  var t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
  var x = q[0], y = q[1], z = q[2], w = q[3];
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
          2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
          2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
          t[0], t[1], t[2], 1];
}
/* A turn about +Y by `a`, about the point `from`, landing it on `to`. */
function moveTurn(from, to, a) {
  var c = Math.cos(a), s = Math.sin(a);
  var r = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  r[12] = to[0] - (c * from[0] + s * from[2]);
  r[13] = to[1] - from[1];
  r[14] = to[2] - (-s * from[0] + c * from[2]);
  return r;
}

/* ---- the models the bays come from -------------------------------------- */
var KITS = {};
function kitFile(id) {
  if (KITS[id]) return KITS[id];
  var f = path.join(PORTS, id + '.glb');
  var b = fs.existsSync(f) ? fs.readFileSync(f) : zlib.gunzipSync(fs.readFileSync(f + '.gz'));
  var n = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + n));
  var bin = b.slice(28 + n), world = {}, byName = {};
  (function walk(i, m) {
    var w = mul(m, local(j.nodes[i]));
    world[i] = w;
    if (j.nodes[i].name && byName[j.nodes[i].name] === undefined) byName[j.nodes[i].name] = i;
    (j.nodes[i].children || []).forEach(function (c) { walk(c, w); });
  })(j.scenes[j.scene || 0].nodes[0], ID);
  function read(a) {
    var acc = j.accessors[a], bv = j.bufferViews[acc.bufferView], o = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    var k = { SCALAR: 1, VEC3: 3 }[acc.type], sz = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[acc.componentType];
    var step = bv.byteStride || k * sz, out = [];
    for (var i = 0; i < acc.count; i++) for (var q = 0; q < k; q++) {
      var p = o + i * step + q * sz;
      out.push(acc.componentType === 5126 ? bin.readFloatLE(p) : acc.componentType === 5125 ? bin.readUInt32LE(p) :
               acc.componentType === 5123 ? bin.readUInt16LE(p) : bin.readUInt8(p));
    }
    return out;
  }
  return (KITS[id] = { j: j, world: world, byName: byName, read: read });
}

/* ---- a GLB being written ------------------------------------------------ */
function Glb(name, extras) {
  this.nodes = [{ name: name, children: [], extras: extras || {} }];
  this.meshes = []; this.materials = []; this.matIdx = {}; this.accessors = []; this.views = []; this.chunks = []; this.size = 0;
  this.tris = 0;
}
var OWN = {
  /* The fab's own two. A cleanroom's skin is white; its lithography bays are
   * lit yellow, because the resist does not see yellow. */
  fabSkin: { c: [0.56, 0.60, 0.62] },
  fabAmber: { c: [1.0, 0.47, 0.05], lit: true },
  fabRadiator: { c: [0.030, 0.034, 0.040] }
};
Glb.prototype.mat = function (name) {
  if (this.matIdx[name] !== undefined) return this.matIdx[name];
  var m = null, own = OWN[name];
  var paint = /^(paint|glow)_([0-9a-f]{6})$/.exec(name);
  if (paint) {
    /* The icon models' own convention (item-models.cjs): the name is the colour. */
    m = { name: name, pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } };
    if (paint[1] === 'glow') m.emissiveFactor = [1, 1, 1];
  } else if (own) {
    m = { name: name, pbrMetallicRoughness: { baseColorFactor: own.c.concat([1]) } };
    if (own.lit) m.emissiveFactor = own.c.slice();
  } else {
    ['spine-m', 'cylinder-m', 'ring-m'].forEach(function (k) {
      kitFile(k).j.materials.forEach(function (q) { if (!m && q.name === name) m = JSON.parse(JSON.stringify(q)); });
    });
    if (!m) throw new Error('no material called ' + name);
  }
  this.materials.push(m);
  return (this.matIdx[name] = this.materials.length - 1);
};
Glb.prototype.buf = function (b, type, comp, count, lo, hi) {
  while (b.length % 4) b = Buffer.concat([b, Buffer.alloc(1)]);
  this.views.push({ buffer: 0, byteOffset: this.size, byteLength: b.length });
  this.chunks.push(b); this.size += b.length;
  var a = { bufferView: this.views.length - 1, componentType: comp, count: count, type: type };
  if (lo) { a.min = lo; a.max = hi; }
  this.accessors.push(a);
  return this.accessors.length - 1;
};
Glb.prototype.mesh = function (v, f, mat) {
  var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], i, k;
  var pb = Buffer.alloc(v.length * 4), ib = Buffer.alloc(f.length * 4);
  for (i = 0; i < v.length; i++) { pb.writeFloatLE(v[i], i * 4); k = i % 3; lo[k] = Math.min(lo[k], v[i]); hi[k] = Math.max(hi[k], v[i]); }
  for (i = 0; i < f.length; i++) ib.writeUInt32LE(f[i], i * 4);
  this.tris += f.length / 3;
  this.meshes.push({ primitives: [{ attributes: { POSITION: this.buf(pb, 'VEC3', 5126, v.length / 3, lo, hi) },
                                    indices: this.buf(ib, 'SCALAR', 5125, f.length), material: this.mat(mat), mode: 4 }] });
  return this.meshes.length - 1;
};
Glb.prototype.node = function (name, parent, more) {
  var n = { name: name };
  Object.keys(more || {}).forEach(function (k) { n[k] = more[k]; });
  this.nodes.push(n);
  var p = this.nodes[parent || 0];
  (p.children = p.children || []).push(this.nodes.length - 1);
  return this.nodes.length - 1;
};
Glb.prototype.solid = function (name, mat, v, f, parent) {
  var flat = [], idx = [];
  v.forEach(function (p) { flat.push(p[0], p[1], p[2]); });
  f.forEach(function (t) { for (var i = 1; i + 1 < t.length; i++) idx.push(t[0], t[i], t[i + 1]); });
  return this.node(name, parent, { mesh: this.mesh(flat, idx, mat) });
};
/* A group out of another model, under a rigid move, its berth renamed. */
Glb.prototype.kit = function (id, nodeName, move, rename, extras) {
  var K = kitFile(id), self = this, top = K.byName[nodeName];
  if (top === undefined) throw new Error(id + ' has no ' + nodeName);
  (function copy(i, parent, m) {
    var n = K.j.nodes[i], more = { matrix: m || local(n) };
    var nm = rename ? String(n.name || '').replace(rename[0], rename[1]) : (n.name || '');
    if (i === top && extras) more.extras = extras; else if (n.extras) more.extras = n.extras;
    if (n.mesh !== undefined) {
      var prims = K.j.meshes[n.mesh].primitives.map(function (p) {
        var k = K.read(p.attributes.POSITION);
        var f = p.indices !== undefined ? K.read(p.indices) : k.filter(function (_, q) { return q % 3 === 0; }).map(function (_, q) { return q; });
        return self.meshes[self.mesh(k, f, K.j.materials[p.material].name)].primitives[0];
      });
      if (prims.length > 1) self.meshes.push({ primitives: prims });
      more.mesh = self.meshes.length - 1;
    }
    var here = self.node(nm, parent, more);
    (n.children || []).forEach(function (c) { copy(c, here, null); });
  })(top, 0, mul(move, K.world[top]));
};
Glb.prototype.write = function (file) {
  var bin = Buffer.concat(this.chunks);
  var json = { asset: { version: '2.0', generator: 'make-fab-station' }, scene: 0, scenes: [{ nodes: [0] }], nodes: this.nodes,
               meshes: this.meshes, materials: this.materials, accessors: this.accessors, bufferViews: this.views,
               buffers: [{ byteLength: bin.length }] };
  var js = Buffer.from(JSON.stringify(json), 'utf8');
  js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 0x20)]);
  var h = Buffer.alloc(20), b = Buffer.alloc(8);
  h.write('glTF', 0, 'ascii'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + js.length + bin.length, 8);
  h.writeUInt32LE(js.length, 12); h.write('JSON', 16, 'ascii');
  b.writeUInt32LE(bin.length, 0); b.write('BIN\0', 4, 'ascii');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([h, js, b, bin]));
};

/* ---- plain shapes ------------------------------------------------------- */
/* A box by its two corners. */
Glb.prototype.box = function (name, mat, x0, x1, y0, y1, z0, z1, parent) {
  if (!(x1 - x0 > 1e-6 && y1 - y0 > 1e-6 && z1 - z0 > 1e-6)) return -1;
  var v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  return this.solid(name, mat, v, [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [3, 7, 6, 2], [0, 4, 7, 3], [1, 2, 6, 5]], parent);
};
/* A square bar from one point to another. */
Glb.prototype.bar = function (name, mat, a, b, w, parent) {
  var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]);
  d = d.map(function (q) { return q / l; });
  var r = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  function cross(p, q) { return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; }
  function unit(p) { var k = Math.sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]); return p.map(function (q) { return q / k; }); }
  var u = unit(cross(d, r)), w2 = cross(d, u), h = w / 2, v = [];
  [a, b].forEach(function (p) {
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (s) {
      v.push([0, 1, 2].map(function (k) { return p[k] + (u[k] * s[0] + w2[k] * s[1]) * h; }));
    });
  });
  return this.solid(name, mat, v, [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], parent);
};
/* A lathe about an axis ('y' or 'z') through (cx, cy|cz): `prof` is a closed
 * loop of [radius, along], walked so that its left side is the outside. A
 * radius of nought closes a cap. `flat` turns the polygon to put a flat, not
 * a corner, underneath. `open` leaves out the face that runs from that
 * station of `prof` to the next: a shell with something built inside it. */
Glb.prototype.lathe = function (name, mat, axis, c0, c1, n, prof, flat, parent, open) {
  var v = [], f = [], m = prof.length, off = flat ? 0.5 : 0;
  for (var i = 0; i < n; i++) {
    var a = (i + off) / n * TAU - Math.PI / 2, cs = Math.cos(a), sn = Math.sin(a);
    prof.forEach(function (p) {
      v.push(axis === 'z' ? [c0 + p[0] * cs, c1 + p[0] * sn, p[1]] : [c0 + p[0] * cs, p[1], c1 - p[0] * sn]);
    });
  }
  for (i = 0; i < n; i++) for (var k = 0; k < m; k++) {
    var i2 = (i + 1) % n, k2 = (k + 1) % m;
    if (k === open) continue;
    if (prof[k][0] < 1e-9 && prof[k2][0] < 1e-9) continue;
    if (prof[k][0] < 1e-9) f.push([i * m + k, i2 * m + k2, i * m + k2]);
    else if (prof[k2][0] < 1e-9) f.push([i * m + k, i2 * m + k, i * m + k2]);
    else f.push([i * m + k, i2 * m + k, i2 * m + k2, i * m + k2]);
  }
  return this.solid(name, mat, v, f, parent);
};
/* A solid drum: radius r between two stations along the axis. */
Glb.prototype.drum = function (name, mat, axis, c0, c1, n, r, a, b, flat, parent) {
  return this.lathe(name, mat, axis, c0, c1, n, [[0, a], [r, a], [r, b], [0, b]], flat, parent);
};
/* A slab with rectangular holes, as the fewest boxes: `u` is the axis along
 * it, `w` the other in its plane, `t` through it. */
Glb.prototype.wall = function (name, mat, axes, u0, u1, w0, w1, t0, t1, holes) {
  var self = this, cuts = [u0, u1], n = 0;
  (holes || []).forEach(function (h) { cuts.push(Math.max(u0, h[0]), Math.min(u1, h[1])); });
  cuts.sort(function (a, b) { return a - b; });
  function put(a0, a1, b0, b1) {
    if (a1 - a0 < 1e-6 || b1 - b0 < 1e-6) return;
    var lo = {}, hi = {};
    lo[axes[0]] = a0; hi[axes[0]] = a1; lo[axes[1]] = b0; hi[axes[1]] = b1; lo[axes[2]] = t0; hi[axes[2]] = t1;
    self.box(name + (n++), mat, lo.x, hi.x, lo.y, hi.y, lo.z, hi.z);
  }
  for (var i = 0; i + 1 < cuts.length; i++) {
    var a = cuts[i], b = cuts[i + 1], at = w0;
    if (b - a < 1e-6) continue;
    (holes || []).filter(function (h) { return h[0] <= a + 1e-6 && h[1] >= b - 1e-6; })
      .sort(function (p, q) { return p[2] - q[2]; })
      .forEach(function (h) { put(a, b, at, h[2]); at = Math.max(at, h[3]); });
    put(a, b, at, w1);
  }
};
/* An octagonal plate with a rectangular hole, facing along z. */
Glb.prototype.octPlate = function (name, mat, r, z0, z1, hole) {
  var o = [], h = [[hole[0], hole[2]], [hole[1], hole[2]], [hole[1], hole[3]], [hole[0], hole[3]]], i;
  for (i = 0; i < 8; i++) { var a = (i + 0.5) / 8 * TAU - Math.PI / 2; o.push([r * Math.cos(a), r * Math.sin(a)]); }
  var v = [], f = [];
  [z0, z1].forEach(function (z) { o.concat(h).forEach(function (p) { v.push([p[0], p[1], z]); }); });
  /* Outer corners 7,0 lie over the hole's foot, 1,2 its right, 3,4 its top, 5,6 its left. */
  var strip = [[7, 0, 9, 8], [0, 1, 9], [1, 2, 10, 9], [2, 3, 10], [3, 4, 11, 10], [4, 5, 11], [5, 6, 8, 11], [6, 7, 8]];
  strip.forEach(function (t) { f.push(t.map(function (k) { return k + 12; })); f.push(t.slice().reverse()); });
  for (i = 0; i < 8; i++) f.push([i, (i + 1) % 8, (i + 1) % 8 + 12, i + 12]);
  for (i = 0; i < 4; i++) f.push([8 + (i + 1) % 4, 8 + i, 20 + i, 20 + (i + 1) % 4]);
  return this.solid(name, mat, v, f);
};

/* ---- the station -------------------------------------------------------- */
function build(size) {
  var S = SIZES[size], T = new Glb('fabStation', { size: size.toUpperCase(), docks: { L: 1, SM: 2 + S.front.length + S.back.length } });
  var i, k, s;
  var APO = 33, R8 = APO / Math.cos(Math.PI / 8), back = 4;        // the dock drum: flat to flat, corner to corner
  var gx = 7.4, sx = 8.6, so = 9.6;                                // lift platform, shaft inside, shaft outside

  /* THE DOCK: the heavy bay, on the axis. */
  T.kit('cylinder-m', 'berthLFwd', moveTurn([-3.185, 145.25, 134.02], [0, FLOOR, MOUTH + 1.4], 0), null,
    { berthKind: 'field', hangar: 40, hangarDrop: 1,
      airlock: { outerGate: 'forceField', innerGate: 'InnerGate', controlsLockedUntil: 'outerGateOpen', outerCyclesOnlyWhenOccupied: true } });
  T.kit('cylinder-m', 'noseInnerCurtain', moveTurn([-3.185, 145.25, 134.02], [0, FLOOR, MOUTH + 1.4], 0));
  T.octPlate('hubFace', 'fabSkin', R8, MOUTH - 1.4, MOUTH - 0.1, [-15.1, 15.1, FLOOR - 0.35, FLOOR + 25.3]);
  /* Its eight sides, the bottom one open where the ships' lift goes through. */
  var half = APO * Math.tan(Math.PI / 8);
  for (i = 1; i < 8; i++) {
    var a = i / 8 * TAU - Math.PI / 2, c = Math.cos(a), n = Math.sin(a), v = [];
    [[APO - 1.2, 0], [APO, 0]].forEach(function (p) {
      [-1, 1].forEach(function (e) {
        [back, MOUTH - 1.4].forEach(function (z) {
          var h = p[0] * Math.tan(Math.PI / 8) * e;
          v.push([p[0] * c - h * n, p[0] * n + h * c, z]);
        });
      });
    });
    T.solid('hubSide' + i, i % 2 ? 'stationHull' : 'fabSkin', v,
      [[4, 5, 7, 6], [0, 2, 3, 1], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].map(function (t) { return t.slice().reverse(); }));
  }
  T.wall('hubKeel', 'fabSkin', ['x', 'z', 'y'], -half, half, back, MOUTH - 1.4, -APO, -APO + 1.2, [[-so, so, LZ - so, LZ + so]]);
  T.octPlate('hubBack', 'stationHull', R8, back, back + 1.2, [-3.2, 3.2, FLOOR, FLOOR + 6.4]);
  /* The hall behind the gate: a deck, a roof and three walls. */
  var hx = 19, hz0 = back + 1.2, hz1 = MOUTH - 13;
  T.wall('dockDeck', 'stationPanel', ['x', 'z', 'y'], -hx, hx, hz0, hz1, FLOOR - 0.6, FLOOR, [[-gx - 0.1, gx + 0.1, LZ - gx - 0.1, LZ + gx + 0.1]]);
  T.box('dockRoof', 'stationDeep', -hx, hx, FLOOR + 26.2, FLOOR + 27, hz0, hz1);
  T.box('dockWallL', 'stationHull', -hx - 0.8, -hx, FLOOR - 0.6, FLOOR + 27, hz0, hz1);
  T.box('dockWallR', 'stationHull', hx, hx + 0.8, FLOOR - 0.6, FLOOR + 27, hz0, hz1);
  T.wall('dockFore', 'stationHull', ['x', 'y', 'z'], -hx, hx, FLOOR - 0.6, FLOOR + 27, hz1, hz1 + 0.8, [[-15.1, 15.1, FLOOR - 0.35, FLOOR + 25.4]]);
  for (i = 0; i < 4; i++) {
    T.box('dockLight' + i, 'litPort', -12, 12, FLOOR + 26.05, FLOOR + 26.2, 11 + i * 8.5, 11.5 + i * 8.5);
    [-1, 1].forEach(function (e) { T.box('dockRib' + i + (e < 0 ? 'a' : 'b'), 'stationPanel', e < 0 ? -hx : hx - 0.7, e < 0 ? -hx + 0.7 : hx, FLOOR, FLOOR + 26.2, 9.4 + i * 9, 10.4 + i * 9); });
  }
  /* THE FAB'S OWN DOOR, in the wall behind the lift: the way straight from
   * the dock to the cleanroom, at the spokes' root. It stands open, its two
   * leaves run back along the wall, and the hall behind it is a real one
   * (2026-12-26): the door used to be a plate on a solid block, and a pilot
   * on the lift was looking at a painting of a way in. Nothing here comes
   * further forward than the ships' own way, which starts at LZ - gx. */
  [-1, 1].forEach(function (e) {
    var nm = 'fabDoor' + (e < 0 ? 'A' : 'B'), d0 = e < 0 ? -6.2 : 3.2, d1 = d0 + 3;
    T.box(nm, 'stationWearPlate', d0, d1, FLOOR, FLOOR + 6.4, hz0 + 0.05, hz0 + 0.45);
    for (k = 0; k < 4; k++) T.box(nm + 'Bar' + k, k % 2 ? 'hazardYellow' : 'hazardBlack', d0, d1, FLOOR + 0.4 + k * 1.6, FLOOR + 0.8 + k * 1.6, hz0 + 0.45, hz0 + 0.55);
  });
  T.box('fabDoorTrack', 'stationFitting', -6.4, 6.4, FLOOR + 6.45, FLOOR + 6.8, hz0 + 0.02, hz0 + 0.7);
  T.box('fabDoorHead', 'fabAmber', -3.6, 3.6, FLOOR + 7, FLOOR + 7.6, hz0, hz0 + 0.25);
  /* The hall: where the goods lift is loaded. Its far wall is glass onto the
   * core, lit the yellow the fabs are lit. */
  var ya0 = -14, ya1 = back + 0.01, yh = FLOOR + 11;
  T.box('fabHallDeck', 'stationPanel', -9, 9, FLOOR - 0.6, FLOOR, ya0, ya1);
  T.box('fabHallRoof', 'stationDeep', -9, 9, yh, yh + 0.5, ya0, ya1);
  T.box('fabHallEnd', 'fabSkin', -9, 9, FLOOR, yh, ya0 - 0.5, ya0);
  T.box('fabHallGlass', 'fabAmber', -6, 6, FLOOR + 3, FLOOR + 8, ya0, ya0 + 0.1);
  for (i = 0; i < 5; i++) T.box('fabHallMullion' + i, 'stationFitting', -5 + i * 2.4, -4.8 + i * 2.4, FLOOR + 3, FLOOR + 8, ya0 + 0.1, ya0 + 0.2);
  [-1, 1].forEach(function (e) {
    var nm = e < 0 ? 'A' : 'B';
    T.box('fabHallWall' + nm, 'fabSkin', e < 0 ? -9.5 : 9, e < 0 ? -9 : 9.5, FLOOR, yh, ya0, ya1);
    for (k = 0; k < 4; k++) T.box('fabHallRib' + nm + k, 'stationHull', e < 0 ? -9 : 8.6, e < 0 ? -8.6 : 9, FLOOR, yh, ya0 + 2 + k * 4, ya0 + 2.6 + k * 4);
  });
  for (k = 0; k < 4; k++) T.box('fabHallLight' + k, 'fabAmber', -7, 7, yh - 0.1, yh, ya0 + 2 + k * 4, ya0 + 2.4 + k * 4);
  T.box('fabHallHatch', 'stationFitting', -5.4, 5.4, FLOOR, FLOOR + 0.3, FZ - 5.4, FZ + 5.4);     // over the goods lift's head
  T.box('fabHallCrate', 'stationAccent', -3.1, 3.1, FLOOR + 0.3, FLOOR + 4.2, FZ - 3.1, FZ + 3.1);
  /* The lift head's windows: where a crew come up out of their weight and
   * can watch the dock (the lift itself is in the shaft's wall, below). */
  for (k = 0; k < 5; k++) T.box('liftHeadWin' + k, 'litPort', 7.4 + k * 0.9, 8 + k * 0.9, FLOOR + 1, FLOOR + 1.7, hz0, hz0 + 0.08);
  /* Catwalks along both walls, a crane over the deck, and pipes in the
   * corners of the roof: all of it outside the 15.1 the bay's gate allows
   * a hull, so nothing that got in can reach it. */
  [-1, 1].forEach(function (e) {
    var nm = e < 0 ? 'A' : 'B', w0 = 17.4;
    function across(name, mat, p, q, y0, y1, z0, z1) { T.box(name, mat, Math.min(e * p, e * q), Math.max(e * p, e * q), y0, y1, z0, z1); }
    across('dockWalk' + nm, 'stationFitting', w0, hx, FLOOR + 12, FLOOR + 12.25, 9, hz1 - 1);
    across('dockWalkRail' + nm, 'stationAccent', w0, w0 + 0.15, FLOOR + 13.1, FLOOR + 13.3, 9, hz1 - 1);
    for (k = 0; k < 8; k++) across('dockWalkPost' + nm + k, 'stationAccent', w0, w0 + 0.15, FLOOR + 12.25, FLOOR + 13.1, 9 + k * 4.9, 9.2 + k * 4.9);
    ['stationFitting', 'stationBeaconRed', 'stationTankSkin'].forEach(function (mt, q) {
      across('dockPipe' + nm + q, q === 1 ? 'stationWearPlate' : mt, 18.3 - q * 0.8, 18.9 - q * 0.8, FLOOR + 24.8, FLOOR + 25.6, hz0 + 0.1, hz1 - 0.1);
    });
    across('dockCraneRail' + nm, 'stationAccent', 15.8, 16.6, FLOOR + 25.6, FLOOR + 26.2, 6, hz1 - 1);
  });
  T.box('dockCrane', 'stationAccent', -16.6, 16.6, FLOOR + 25.4, FLOOR + 25.98, 6.4, 7.6);
  T.box('dockGallery', 'stationGlass', -hx + 0.02, -hx + 0.2, FLOOR + 14, FLOOR + 18, 12, 38);
  T.box('dockGalleryLight', 'fabAmber', -hx + 0.02, -hx + 0.25, FLOOR + 18.2, FLOOR + 18.7, 12, 38);
  /* Outside: a collar at each end, a lit belt, and the hoarding. */
  T.lathe('hubCollarF', 'stationAccent', 'z', 0, 0, 8, [[R8 - 0.4, MOUTH - 6], [R8 + 0.9, MOUTH - 6], [R8 + 0.9, MOUTH - 4.4], [R8 - 0.4, MOUTH - 4.4]], true);
  T.lathe('hubCollarB', 'stationPanel', 'z', 0, 0, 8, [[R8 - 0.4, back], [R8 + 1.2, back], [R8 + 1.2, back + 3], [R8 - 0.4, back + 3]], true);
  for (i = 1; i < 8; i++) {
    a = i / 8 * TAU - Math.PI / 2;
    for (k = 0; k < 4; k++) {
      var p0 = [(APO + 0.05) * Math.cos(a), (APO + 0.05) * Math.sin(a)], tx = -Math.sin(a), ty = Math.cos(a), at = -9 + k * 6;
      T.bar('hubPort' + i + '_' + k, 'litPort', [p0[0] + tx * at, p0[1] + ty * at, 28], [p0[0] + tx * (at + 2.6), p0[1] + ty * (at + 2.6), 28], 0.6);
    }
  }

  T.kit('ring-m', 'billboard', moveTurn([73.14, 26.5, 60.4], [0, APO - 0.1, MOUTH - 9], -Math.PI / 4));

  /* THE YOKE: where both spokes, the mast and the fab's core meet. */
  T.lathe('yoke', 'stationHull', 'z', 0, 0, 8, [[0, -16], [21 / Math.cos(Math.PI / 8), -16], [24 / Math.cos(Math.PI / 8), -12], [24 / Math.cos(Math.PI / 8), back], [0, back]], true, 0, 3);   // open where the fab's hall is let into it
  T.box('freightHead', 'stationAccent', -5.4, 5.4, -27.5, -23.5, FZ - 5.4, FZ + 5.4);

  /* THE FABS: a stack of thin discs on a core, every other one smaller, so
   * from the side it is a stack of wafers and from ahead a dial. Each is a
   * process floor: white skins either side of a yellow-lit band. */
  var zf = -20, pitch = 11.5, end = zf - S.discs * pitch;
  T.drum('fabCore', 'stationPanel', 'z', 0, 0, 12, 13, end - 4, -15, true);
  for (i = 0; i < S.discs; i++) {
    var r = i % 2 ? 31 : 40, z1 = zf - i * pitch, z0 = z1 - 7.6;
    T.lathe('fabDisc' + i, 'fabSkin', 'z', 0, 0, 24, [[12.8, z0 + 0.8], [r - 3, z0], [r, z0 + 0.6], [r, z0 + 2.4], [r - 1.6, z0 + 2.4],
      [r - 1.6, z1 - 2.4], [r, z1 - 2.4], [r, z1 - 0.6], [r - 3, z1], [12.8, z1 - 0.8]], true);
    T.lathe('fabBand' + i, 'fabAmber', 'z', 0, 0, 24, [[r - 2.2, z0 + 2.3], [r - 1.3, z0 + 2.6], [r - 1.3, z1 - 2.6], [r - 2.2, z1 - 2.3]], true);
    for (k = 0; k < 12; k++) {
      a = (k + 0.5) / 12 * TAU;
      var w = [Math.cos(a), Math.sin(a)];
      T.bar('fabMullion' + i + '_' + k, 'stationPanel', [w[0] * (r - 1.0), w[1] * (r - 1.0), z0 + 2.2], [w[0] * (r - 1.0), w[1] * (r - 1.0), z1 - 2.2], 0.9);
      if (k % 2 === 0) T.bar('fabRib' + i + '_' + k, 'stationHull', [w[0] * 13, w[1] * 13, z1 - 0.6], [w[0] * (r - 4), w[1] * (r - 4), z1 + 0.05], 1.0);
    }
  }
  /* Behind them the gases and the silicon the fabs are fed with. */
  for (i = 0; i < 6; i++) {
    a = (i + 0.5) / 6 * TAU;
    var q = [Math.cos(a) * 12.5, Math.sin(a) * 12.5];
    T.lathe('fabTank' + i, i % 3 ? 'stationTankSkin' : 'stationAccent', 'z', q[0], q[1], 10,
      [[0, end - 24], [3.6, end - 22.4], [5.2, end - 19.5], [5.2, end - 8.5], [3.6, end - 5.6], [0, end - 4]]);
  }
  T.drum('fabTail', 'stationPanel', 'z', 0, 0, 8, 6.5, end - 26, end - 3, true);
  T.box('fabTailMast', 'stationFitting', -0.4, 0.4, 6, 20, end - 25, end - 24.2);
  T.box('fabTailBeacon', 'stationBeaconRed', -0.7, 0.7, 20, 21.4, end - 25.3, end - 23.9);

  /* THE RADIATORS. A fab is a furnace that has to stay at room temperature,
   * so its heat leaves by two wings as wide as the rest of the station. */
  var rz0 = end - 2, rz1 = -24, x0 = 47, x1 = 106, cells = 4;
  [-1, 1].forEach(function (e) {
    var nm = e < 0 ? 'A' : 'B';
    [0.22, 0.78].forEach(function (u, q2) {
      var z = rz0 + (rz1 - rz0) * u;
      T.bar('radArm' + nm + q2, 'stationFitting', [e * 10, 0, z], [e * (x1 + 0.5), 0, z], 1.6);
    });
    T.box('radHeader' + nm, 'stationAccent', e < 0 ? -x0 - 1.4 : x0, e < 0 ? -x0 : x0 + 1.4, -1.2, 1.2, rz0 - 1, rz1 + 1);
    for (var q3 = 0; q3 < cells; q3++) {
      var u0 = x0 + 2.4 + q3 * (x1 - x0 - 2.4) / cells, u1 = x0 + 2.4 + (q3 + 1) * (x1 - x0 - 2.4) / cells - 1;
      T.box('radPanel' + nm + q3, 'fabRadiator', e < 0 ? -u1 : u0, e < 0 ? -u0 : u1, -0.45, 0.45, rz0, rz1);
      for (var q4 = 0; q4 < 5; q4++) {
        var z4 = rz0 + (rz1 - rz0) * (q4 + 0.5) / 5;
        T.box('radTube' + nm + q3 + '_' + q4, 'stationWearPlate', e < 0 ? -u1 + 0.4 : u0 + 0.4, e < 0 ? -u0 - 0.4 : u1 - 0.4, -0.62, 0.62, z4 - 0.3, z4 + 0.3);
      }
    }
  });

  /* THE SHIPS' SPOKE: a closed shaft from the heavy bay's deck to the pod. */
  var crown = POD + 12.6, sTop = FLOOR - 0.6;
  [['A', -so, -sx, LZ - so, LZ + so], ['B', sx, so, LZ - so, LZ + so], ['C', -sx, sx, LZ - so, LZ - sx], ['D', -sx, sx, LZ + sx, LZ + so]].forEach(function (w4) {
    T.box('shipSpoke' + w4[0], 'fabSkin', w4[1], w4[2], crown + 1, sTop, w4[3], w4[4]);   // stood on the pod's roof
  });
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (e, q5) {
    T.box('shipSpokeRail' + q5, 'stationFitting', Math.min(e[0] * 7.6, e[0] * 8.2), Math.max(e[0] * 7.6, e[0] * 8.2), POD, FLOOR - 0.7,
      LZ + Math.min(e[1] * 7.6, e[1] * 8.2), LZ + Math.max(e[1] * 7.6, e[1] * 8.2));
    T.box('shipSpokeChord' + q5, 'stationPanel', e[0] * so - 0.8, e[0] * so + 0.8, crown, -APO + 0.2, LZ + e[1] * so - 0.8, LZ + e[1] * so + 0.8);
  });
  for (i = 0; i < 3; i++) {
    var y = crown + 10.5 + i * 7.2;
    T.wall('shipSpokeBand' + i + '_', 'stationHull', ['x', 'z', 'y'], -so - 0.7, so + 0.7, LZ - so - 0.7, LZ + so + 0.7, y, y + 1.6, [[-so + 0.2, so - 0.2, LZ - so + 0.2, LZ + so - 0.2]]);
    [-1, 1].forEach(function (e) {
      T.box('shipSpokeWin' + i + (e < 0 ? 'a' : 'b'), 'litPort', e < 0 ? -so - 0.12 : so - 0.1, e < 0 ? -so + 0.1 : so + 0.12, y + 3.2, y + 4.4, LZ - 5, LZ + 5);
      T.box('shipSpokeLamp' + i + (e < 0 ? 'a' : 'b'), 'litPort', e < 0 ? -sx : sx - 0.12, e < 0 ? -sx + 0.12 : sx, y + 0.6, y + 1.2, LZ - 5, LZ + 5);
    });
  }
  /* How far down you are, for a pilot riding it: a bar at each level and a
   * pointer the way the weight goes. Flush to the walls,
   * and at the bands' own pitch, so none lies over a lamp. */
  for (i = 0; i < 6; i++) [-1, 1].forEach(function (e) {
    var ym = crown + 5 + i * 7.2, xm = e < 0 ? -sx : sx - 0.08, nm = i + (e < 0 ? 'a' : 'b');
    T.box('shaftLevel' + nm, 'fabAmber', xm, xm + 0.08, ym + 3.4, ym + 3.9, LZ - 3, LZ + 3);
    var tri = [[ym + 2.8, -1.1], [ym + 2.8, 1.1], [ym + 0.8, 0]], v5 = [];
    [0, 0.08].forEach(function (d) { tri.forEach(function (p) { v5.push([xm + d, p[0], LZ + p[1]]); }); });
    T.solid('shaftDown' + nm, 'fabAmber', v5, [[0, 1, 2], [5, 4, 3], [0, 3, 4, 1], [1, 4, 5, 2], [2, 5, 3, 0]]);
  });
  /* THE CREW'S LIFT runs inside the shaft's aft wall, which is one unit
   * thick: 12 m at the smallest fab there is. All that shows is its slot. */
  T.box('crewLiftSlot', 'litPort', -0.6, 0.6, crown + 1, FLOOR - 0.7, LZ - sx, LZ - sx + 0.1);
  /* The lift itself, parked in the deck. */
  var lift = T.node('fabLiftPlatform', 0, { extras: { motion: { axis: 'y', kind: 'lift', from: FLOOR - 0.45, to: POD - 0.45 } }, translation: [0, FLOOR - 0.45, 0] });
  T.box('fabLiftDeck', 'stationWearPlate', -gx, gx, -0.45, 0.4, LZ - gx, LZ + gx, lift);
  T.drum('fabLiftTurntable', 'stationPanel', 'y', 0, LZ, 20, 6.4, 0.35, 0.45, false, lift);
  T.box('fabLiftMark', 'stationAccent', -0.4, 0.4, 0.44, 0.48, LZ + 1, LZ + 5.6, lift);

  /* THE FREIGHT SPOKE: an open lattice behind it, so the chips can be seen
   * going down. Its car runs on its own (Render.freightPose); no ship rides
   * it, and the converter does not route one through it (kind 'freight'). */
  var fTop = -27.5, fBot = crown + 1, fw = 3.9;
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (e, q6) {
    T.box('freightChord' + q6, 'stationPanel', e[0] * fw - 0.45, e[0] * fw + 0.45, fBot, fTop, FZ + e[1] * fw - 0.45, FZ + e[1] * fw + 0.45);
  });
  var bays = 4, step = (fTop - fBot) / bays;
  for (i = 0; i < bays; i++) for (k = 0; k < 4; k++) {
    var cs = [[-fw, -fw], [fw, -fw], [fw, fw], [-fw, fw]], A = cs[k], B = cs[(k + 1) % 4], up = (i + k) % 2;
    T.bar('freightBrace' + i + '_' + k, 'stationHull', [A[0], fBot + step * (i + (up ? 1 : 0)), FZ + A[1]], [B[0], fBot + step * (i + (up ? 0 : 1)), FZ + B[1]], 0.5);
    if (i) T.bar('freightTie' + i + '_' + k, 'stationPanel', [A[0], fBot + step * i, FZ + A[1]], [B[0], fBot + step * i, FZ + B[1]], 0.6);
  }
  var car = T.node('fabFreightCar', 0, { extras: { motion: { axis: 'y', kind: 'freight', from: fTop - 3.2, to: fBot + 3.2 } }, translation: [0, fTop - 3.2, 0] });
  T.box('fabFreightBox', 'stationAccent', -3.1, 3.1, -3, 3, FZ - 3.1, FZ + 3.1, car);
  T.box('fabFreightLid', 'stationFitting', -3.3, 3.3, 2.2, 3.1, FZ - 3.3, FZ + 3.3, car);
  T.box('fabFreightFoot', 'stationFitting', -3.3, 3.3, -3.1, -2.2, FZ - 3.3, FZ + 3.3, car);
  T.box('fabFreightLight', 'fabAmber', -3.2, 3.2, -0.5, 0.5, FZ - 3.2, FZ + 3.2, car);

  /* THE POD: one gallery across the foot of the spoke, a berth on each end
   * and along its sides, the cargo hall behind. */
  var g = S.g, z0g = LZ - 9, z1g = LZ + 9, depth = 35, bw = 9.2, open = 4.45, oh = 7.2;
  function hole(x) { return [x - open, x + open, POD - 0.3, POD + oh]; }
  /* The deck runs out under the walls: the game reads the floor beside a
   * lift to know where it stops, and beside this one is where they stand.
   * It has no underside: the keel hides it, and it would lie across the foot
   * of the ships' shaft. */
  var dk = [[-g - 1, POD, z0g - 1], [g + 1, POD, z0g - 1], [g + 1, POD, z1g + 1], [-g - 1, POD, z1g + 1]];
  dk = dk.concat(dk.map(function (v) { return [v[0], POD - 1.2, v[2]]; }));
  T.solid('podDeck', 'stationPanel', dk, [[0, 1, 2, 3], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]].map(function (t) { return t.slice().reverse(); }));
  T.wall('podCrown', 'stationDeep', ['x', 'z', 'y'], -g, g, z0g, z1g, crown, crown + 1, [[-sx, sx, LZ - sx, LZ + sx]]);
  T.wall('podFore', 'fabSkin', ['x', 'y', 'z'], -g - 1, g + 1, POD, crown + 1, z1g, z1g + 1, S.front.map(hole));
  T.wall('podAft', 'fabSkin', ['x', 'y', 'z'], -g - 1, g + 1, POD, crown + 1, z0g - 1, z0g, S.back.map(hole).concat([[-5, 5, POD - 0.3, POD + 7]]));       // and the cargo hall's door
  [-1, 1].forEach(function (e) {
    T.wall('podEnd' + (e < 0 ? 'A' : 'B'), 'fabSkin', ['z', 'y', 'x'], z0g, z1g, POD, crown + 1, e < 0 ? -g - 1 : g, e < 0 ? -g : g + 1, [hole(LZ)]);
  });
  var berths = [{ x: -g - 0.5, z: LZ, a: 0 }, { x: g + 0.5, z: LZ, a: Math.PI }];
  S.front.forEach(function (x) { berths.push({ x: x, z: z1g + 0.5, a: Math.PI / 2 }); });
  S.back.forEach(function (x) { berths.push({ x: x, z: z0g - 0.5, a: -Math.PI / 2 }); });
  berths.forEach(function (b, bi) {
    /* The curtain faces the gallery, so a hull stands nose to it, as in the
     * ring. The kit's own faces +x in spine-m. */
    T.kit('spine-m', 'berthSM0', moveTurn([-35.72, 31.05, 33.55], [b.x, POD - 0.05, b.z], b.a), [/^berthSM0/, 'berthSM' + bi],
      { berthKind: 'curtain', hangar: depth - 0.5, airlock: { outerGate: 'forceField', innerGate: null, controlsLockedUntil: 'fieldDown' } });
    /* The room behind it: out from the gallery along `o`, across along `t`. */
    var o = [-Math.cos(b.a), Math.sin(b.a)], ox = Math.abs(o[0]) > 0.5, sg = ox ? Math.sign(o[0]) : Math.sign(o[1]);
    var from = (ox ? b.x : b.z) + sg * 0.5;
    function put(nm2, mat, d0, d1, w0, w1, y0, y1) {
      var lo = Math.min(from + sg * d0, from + sg * d1), hi = Math.max(from + sg * d0, from + sg * d1), c2 = ox ? b.z : b.x;
      if (ox) T.box(nm2 + bi, mat, lo, hi, y0, y1, c2 + w0, c2 + w1); else T.box(nm2 + bi, mat, c2 + w0, c2 + w1, y0, y1, lo, hi);
    }
    put('bayDeckOf', 'stationPanel', 0, depth, -bw, bw, POD - 1.2, POD);
    put('bayRoofOf', 'stationDeep', 0, depth, -bw, bw, crown, crown + 1);
    put('baySideAOf', 'stationHull', 0, depth + 1, -bw - 1, -bw, POD - 1.2, crown + 1);
    put('baySideBOf', 'stationHull', 0, depth + 1, bw, bw + 1, POD - 1.2, crown + 1);
    put('bayBackOf', 'fabSkin', depth, depth + 1, -bw, bw, POD - 1.2, crown + 1);
    put('bayLampAOf', 'litPort', 4, depth - 4, -6.2, -5.7, crown - 0.15, crown);
    put('bayLampBOf', 'litPort', 4, depth - 4, 5.7, 6.2, crown - 0.15, crown);
    put('bayStripAOf', 'stationAccent', 2, depth - 6, -7.4, -7.1, POD, POD + 0.05);
    put('bayStripBOf', 'stationAccent', 2, depth - 6, 7.1, 7.4, POD, POD + 0.05);
    put('bayCratesOf', 'stationCrateSlate', depth - 2.6, depth - 0.4, -8.4, -4.6, POD, POD + 2.1);
    put('bayCratesTopOf', 'stationCrateOlive', depth - 2.4, depth - 0.6, -7.9, -6, POD + 2.1, POD + 4);
    /* The outside of it: a lit gallery round the end, a fender under. */
    put('bayWinOf', 'litPort', depth + 0.95, depth + 1.15, -7, 7, POD + 7.6, POD + 8.8);
    put('bayWin2Of', 'stationGlass', depth + 0.95, depth + 1.2, -7, 7, POD + 3, POD + 5.6);
    put('bayKerbOf', 'stationAccent', depth - 1, depth + 1.7, -bw - 1.3, bw + 1.3, POD - 1.7, POD - 0.6);
    put('bayCapOf', 'stationPanel', 3, depth - 3, -6, 6, crown + 1, crown + 2.6);
  });
  /* The cargo hall, under the freight spoke, open to the gallery: what the
   * goods lift brings down stands here until a trolley takes it along the
   * aft wall to a berth. */
  var cz0 = z0g - 27, cz1 = z0g - 1, ct = crown + 1;
  T.box('cargoRoomFoot', 'stationHull', -13, 13, POD - 1.2, POD - 0.02, cz0, cz1);
  T.box('cargoRoomRoof', 'stationHull', -13, 13, crown, ct, cz0, cz1);
  T.box('cargoRoomBack', 'stationHull', -13, 13, POD - 0.02, crown, cz0, cz0 + 1);
  T.box('cargoRoomSideA', 'stationHull', -13, -12, POD - 0.02, crown, cz0 + 1, cz1);
  T.box('cargoRoomSideB', 'stationHull', 12, 13, POD - 0.02, crown, cz0 + 1, cz1);
  T.box('cargoRoomCap', 'stationAccent', -5.4, 5.4, ct, ct + 2.4, FZ - 5.4, FZ + 5.4);
  T.box('cargoRoomWin', 'litPort', -10, 10, POD + 7.6, POD + 8.8, cz0 - 0.15, cz0 + 0.1);
  for (i = 0; i < 3; i++) T.box('cargoRoomLight' + i, 'litPort', -10, 10, crown - 0.15, crown, cz0 + 4 + i * 8, cz0 + 4.6 + i * 8);
  for (i = 0; i < 10; i++) T.box('cargoRoomStripe' + i, i % 2 ? 'hazardBlack' : 'hazardYellow', -5 + i, -4 + i, POD + 7, POD + 7.6, z0g, z0g + 0.3);
  /* Stacks, never where the lift's car comes down (FZ, ten square) or in
   * front of the door. */
  [[-9.8, -16, 0], [9.6, -16, 1], [-9.8, -9, 1], [9.8, -8.5, 0], [-9.6, -1.5, 0], [-3, -17, 1], [3.4, -17, 0]].forEach(function (c5, q9) {
    T.box('cargoStack' + q9, ['stationAccent', 'stationTankSkin', 'stationPanel'][q9 % 3], c5[0] - 1.9, c5[0] + 1.9, POD, POD + (c5[2] ? 5 : 2.8), c5[1] - 1.7, c5[1] + 1.7);
  });
  /* The trolleys' track, hard against the aft wall, clear of the shaft's foot
   * and of the lane down the middle that hulls take. It stops short of a berth
   * on that wall, whose ships cross here. */
  var tr = S.back.length ? S.back[1] - open - 1.5 : g - 1;
  [7.35, 8.25].forEach(function (z6, q9) { T.box('goodsTrack' + q9, 'stationAccent', -tr, tr, POD, POD + 0.12, z6 - 0.12, z6 + 0.12); });
  ({ s: [-11], m: [-20, -12.5, 15], l: [-21, -13, 14, 21] })[size].forEach(function (x6, q9) {
    T.box('goodsTrolley' + q9, 'stationFitting', x6 - 1.3, x6 + 1.3, POD + 0.12, POD + 0.6, 7.1, 8.5);
    T.box('goodsLoad' + q9, q9 % 2 ? 'stationTankSkin' : 'stationAccent', x6 - 1, x6 + 1, POD + 0.6, POD + 1.7, 7.2, 8.4);
  });
  /* A deck for people over the gallery, either side of the spoke, and a keel. */
  [-1, 1].forEach(function (e) {
    var a0 = e < 0 ? -g - 1 : so, a1 = e < 0 ? -so : g + 1, nm3 = e < 0 ? 'A' : 'B';
    if (a1 - a0 < 2) return;
    T.box('podUpper' + nm3, 'fabSkin', a0, a1, crown + 1, crown + 7, LZ - 7.5, LZ + 7.5);
    T.box('podUpperWin' + nm3, 'litPort', a0 + 1, a1 - 1, crown + 3.2, crown + 4.6, LZ - 7.65, LZ + 7.65);
    T.box('podUpperRoof' + nm3, 'stationPanel', a0 + 1.5, a1 - 1.5, crown + 7, crown + 8, LZ - 5.5, LZ + 5.5);
  });
  /* No lid to the keel: it is closed by the deck over it, and a lid there
   * would lie across the foot of the ships' shaft. */
  var kb = POD - 1.2, kv = [[-g - 22, kb, LZ - 6], [g + 22, kb, LZ - 6], [g + 22, kb, LZ + 6], [-g - 22, kb, LZ + 6],
                            [-g - 4, kb - 7, LZ - 3], [g + 4, kb - 7, LZ - 3], [g + 4, kb - 7, LZ + 3], [-g - 4, kb - 7, LZ + 3]];
  T.solid('podKeel', 'stationPanel', kv, [[4, 7, 6, 5], [0, 4, 5, 1], [2, 6, 7, 3], [0, 3, 7, 4], [1, 5, 6, 2]].map(function (t) { return t.slice().reverse(); }));
  T.box('podKeelBeacon', 'stationBeaconRed', -0.8, 0.8, kb - 8.6, kb - 7, LZ - 0.8, LZ + 0.8);
  /* Lit along the gallery's roof, either side of the shaft's mouth. */
  [-1, 1].forEach(function (e) {
    [-6.4, 6].forEach(function (z5, q8) {
      T.box('podGalleryLight' + (e < 0 ? 'A' : 'B') + q8, 'litPort', e < 0 ? -g + 1 : 9.4, e < 0 ? -9.4 : g - 1, crown - 0.15, crown, LZ + z5, LZ + z5 + 0.4);
    });
  });

  /* THE COUNTERWEIGHT: the reactor behind its shield, in its water. */
  var mz = 12, m0 = APO - 0.5, m1 = 58;
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (e, q7) {
    T.bar('mastChord' + q7, 'stationPanel', [e[0] * 5, m0, mz + e[1] * 5], [e[0] * 3.4, m1, mz + e[1] * 3.4], 1.1);
    var e2 = [[-1, -1], [1, -1], [1, 1], [-1, 1]][(q7 + 1) % 4];
    for (var b2 = 0; b2 < 3; b2++) {
      var u5 = b2 / 3, u6 = (b2 + 1) / 3, w5 = 5 - 1.6 * u5, w6 = 5 - 1.6 * u6;
      T.bar('mastBrace' + q7 + '_' + b2, 'stationHull', [e[0] * w5, m0 + (m1 - m0) * u5, mz + e[1] * w5], [e2[0] * w6, m0 + (m1 - m0) * u6, mz + e2[1] * w6], 0.6);
    }
  });
  T.box('mastPipe', 'stationFitting', -0.9, 0.9, m0, m1, mz - 0.9, mz + 0.9);
  T.lathe('shadowShield', 'stationWearPlate', 'y', 0, mz, 16, [[0, m1 - 1], [17, m1 + 2], [17, m1 + 3.4], [0, m1 + 3.4]]);
  T.lathe('pile', 'stationHull', 'y', 0, mz, 12, [[0, m1 + 3.4], [7, m1 + 3.4], [7.6, m1 + 8], [7.6, m1 + 19], [5, m1 + 23.5], [0, m1 + 25]]);
  T.lathe('pileBelt', 'stationAccent', 'y', 0, mz, 12, [[7.4, m1 + 12], [8.1, m1 + 12], [8.1, m1 + 14], [7.4, m1 + 14]]);
  for (i = 0; i < 6; i++) {
    a = i / 6 * TAU;
    T.lathe('water' + i, 'stationTankSkin', 'y', Math.cos(a) * 12.6, mz + Math.sin(a) * 12.6, 10,
      [[0, m1 + 3.4], [3, m1 + 4.2], [4.3, m1 + 6.4], [4.3, m1 + 16], [3, m1 + 18.2], [0, m1 + 19]]);
  }
  T.box('pileBeacon', 'stationBeaconRed', -0.8, 0.8, m1 + 25, m1 + 26.6, mz - 0.8, mz + 0.8);

  /* THE STAYS: the pod swings on two spokes, and these stop it swaying. */
  [-1, 1].forEach(function (e) {
    var nm4 = e < 0 ? 'A' : 'B', tip = [e * (g + 27), crown + 2.4, LZ], top = [e * 13, m1 + 2.6, mz];
    T.bar('stayFore' + nm4, 'stationFitting', [e * 25, -23.5, MOUTH - 5], tip, 0.8);
    T.bar('stayAft' + nm4, 'stationFitting', [e * 9, -8, end - 2], tip, 0.8);
    T.bar('stayUpF' + nm4, 'stationFitting', [e * 25, 23.5, MOUTH - 5], top, 0.7);
    T.bar('stayUpA' + nm4, 'stationFitting', [e * 9, 8, end - 2], top, 0.7);
    T.box('stayShoe' + nm4, 'stationAccent', tip[0] - 1.6, tip[0] + 1.6, crown + 0.9, crown + 3.6, LZ - 1.6, LZ + 1.6);
  });
  return T;
}

/* The crate of chips on the market screen: an open carrier with wafers stood
 * in it. The other goods' pictures are Astra's models; this one is a
 * stand-in, and a good_chips.glb of theirs dropped in its place wins. */
function crate() {
  var T = new Glb('good_chips'), i;
  T.box('tray', 'paint_24282d', -0.5, 0.5, -0.37, -0.25, -0.4, 0.4);
  [-1, 1].forEach(function (e) {
    T.box('end' + e, 'paint_646b74', e < 0 ? -0.5 : 0.44, e < 0 ? -0.44 : 0.5, -0.25, 0.02, -0.4, 0.4);
    T.box('rail' + e, 'paint_2a2d34', -0.44, 0.44, -0.25, -0.12, e < 0 ? -0.4 : 0.35, e < 0 ? -0.35 : 0.4);
  });
  T.box('label', 'glow_ff9a2a', -0.3, 0.3, -0.34, -0.29, 0.4, 0.405);
  for (i = 0; i < 6; i++) {
    /* Stood on edge along x: a lathe about z, turned by swapping axes. */
    var x = -0.36 + i * 0.144, n = 14, v = [], f = [], a, b = [], c = [], q;
    for (q = 0; q < n; q++) {
      a = q / n * TAU;
      v.push([x - 0.012, 0.04 + Math.cos(a) * 0.33, Math.sin(a) * 0.33], [x + 0.012, 0.04 + Math.cos(a) * 0.33, Math.sin(a) * 0.33]);
      b.push((n - 1 - q) * 2); c.push(q * 2 + 1);
      f.push([q * 2, (q + 1) % n * 2, (q + 1) % n * 2 + 1, q * 2 + 1]);
    }
    f.push(b, c);
    T.solid('wafer' + i, i % 2 ? 'paint_8f7fd0' : 'paint_5fa8c8', v, f);
    /* The dies, only where they show: on the end one's open face. */
    for (q = 0; i === 5 && q < 12; q++) {
      var gy = -0.14 + Math.floor(q / 4) * 0.13, gz = -0.21 + q % 4 * 0.14;
      T.box('die' + i + '_' + q, q % 5 ? 'paint_d8b25a' : 'paint_e8ecee', x + 0.012, x + 0.016, gy, gy + 0.09, gz - 0.045, gz + 0.045);
    }
  }
  return T;
}

if (require.main === module) {
  if (!process.argv[2]) crate().write(path.join(ROOT, 'ref', 'icons', 'good_chips.glb'));
  Object.keys(SIZES).forEach(function (z) {
    var T = build(z), f = path.join(OUT, 'fab-' + z + '.glb');
    T.write(f);
    console.log('wrote ' + path.relative(ROOT, f) + ': ' + T.nodes.length + ' nodes, ' + T.tris + ' triangles');
  });
}
module.exports = { build: build, crate: crate, SIZES: SIZES };
