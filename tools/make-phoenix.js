/* make-phoenix.js - Wren's Phoenix, put together out of three of her
 * ancestors (2026-12-16).
 *
 *     node tools/make-phoenix.js            -> ref/glb-design/phoenix.glb
 *
 * Astra: "design a wren phoenix like a cross between a syndicate enforcer
 * and a courier and a mining ship minus the grab arms."
 *
 *   THE COURIER    her nose, canopy and cockpit: one pair of hands flies her
 *   THE ENFORCER   the armoured middle, the guns, the landing gear
 *   THE TUG        the three-engine stern and its shroud. No arms.
 *   NEW            the wings, five feathers a side, one to each of her ten
 *                  bays; the tail; and the ring of Wren's drive round her
 *                  waist, with ten lights on it, one to a piece.
 *
 * The whole ship is in the donors' own units and axes (+z nose, +y up, feet
 * at y = 0) and keeps their node names, which are the contract with
 * tools/glb2hulls.js: engineN, gearX, cockpitInterior, cockpitGlass. It is
 * written to ref/glb-design, which the converter does not read, because she
 * is not in the game until docs/superpowers/plans/2026-12-16-wren-drive-
 * and-phoenix.md task 8 puts her there. */
'use strict';
var fs = require('fs'), path = require('path');
var REF = path.join(__dirname, '..', 'ref');

function read(name) {
  var b = fs.readFileSync(path.join(REF, 'glb', name)), n = b.readUInt32LE(12);
  var at = 20 + n, len = b.readUInt32LE(at);
  return { json: JSON.parse(b.slice(20, 20 + n).toString('utf8')), bin: b.slice(at + 8, at + 8 + len) };
}
var courier = read('courier-m.glb'), enforcer = read('enforcer-m.glb'), tug = read('tug-s.glb');

var out = { asset: { version: '2.0', generator: 'tools/make-phoenix.js' }, scene: 0, scenes: [{ name: 'Phoenix', nodes: [0] }],
            nodes: [{ name: 'phoenixShip', children: [] }], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
            extensionsUsed: ['KHR_materials_emissive_strength'] };
var chunks = [], size = 0;
function push(buf, target) {
  while (size % 4) { chunks.push(Buffer.alloc(1)); size++; }
  out.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: buf.length, target: target });
  chunks.push(buf); size += buf.length;
  return out.bufferViews.length - 1;
}

/* ---- her colours ------------------------------------------------------- */
var mats = {};
function mat(name, rgb, glow) {
  if (mats[name] !== undefined) return mats[name];
  var m = { name: name, pbrMetallicRoughness: { baseColorFactor: rgb.concat([1]), metallicFactor: 0.4, roughnessFactor: 0.6 } };
  if (glow) m.emissiveFactor = rgb;
  out.materials.push(m);
  return (mats[name] = out.materials.length - 1);
}
var ASH = mat('phoenixAsh', [0.60, 0.60, 0.64]), SOOT = mat('phoenixSoot', [0.035, 0.032, 0.045]),
    SLATE = mat('phoenixSlate', [0.16, 0.16, 0.20]),
    EMBER = mat('phoenixEmber', [0.62, 0.13, 0.03]), GOLD = mat('phoenixGold', [0.72, 0.36, 0.05]),
    PORT = mat('navRed', [0.9, 0.05, 0.03], true), STARB = mat('navGreen', [0.05, 0.8, 0.15], true),
    VIOLET = mat('phoenixViolet', [0.50, 0.10, 1.0], true);
/* Donor paint, repainted: a hull in three liveries is a wreck. Her stripe is
 * ember, what was pale is ash and what was dark is soot; anything lit, glazed
 * or working (`keep`) has the colour it came with. */
function repaint(part, rgb) {
  if (/accentStripe/.test(part)) return EMBER;
  if (/hullChin|Wedge|aftPlug|vlsPad|noseBrace|Pipe|Strap/.test(part)) return SOOT;
  if (/Greeble|canopyFairing|engineBay/.test(part)) return SLATE;
  return rgb[0] + rgb[1] + rgb[2] < 0.10 ? SOOT : ASH;
}

/* ---- bringing a donor's part across, node tree and all ----------------- */
function bring(src, pick, move) {
  var j = src.json, root = j.nodes[j.scenes[0].nodes[0]], map = {};
  function material(i, part) {
    if (i === undefined) return ASH;
    var m = j.materials[i], c = (m.pbrMetallicRoughness && m.pbrMetallicRoughness.baseColorFactor) || [1, 1, 1, 1];
    var glows = m.emissiveFactor && Math.max.apply(null, m.emissiveFactor) > 0.02;
    if (!(glows || m.alphaMode === 'BLEND' || /^(cockpit|engine\d|gear|chinGun|propellant)/.test(part))) return repaint(part, c);
    if (map[i] !== undefined) return map[i];
    var copy = JSON.parse(JSON.stringify(m));
    delete copy.extensions;
    out.materials.push(copy);
    return (map[i] = out.materials.length - 1);
  }
  function accessor(i) {
    var a = j.accessors[i], v = j.bufferViews[a.bufferView];
    var comp = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType] * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    var stride = v.byteStride || comp, base = (v.byteOffset || 0) + (a.byteOffset || 0), buf = Buffer.alloc(a.count * comp);
    for (var k = 0; k < a.count; k++) src.bin.copy(buf, k * comp, base + k * stride, base + k * stride + comp);
    var o = { bufferView: push(buf, a.type === 'SCALAR' ? 34963 : 34962), componentType: a.componentType, count: a.count, type: a.type };
    if (a.min) { o.min = a.min; o.max = a.max; }
    out.accessors.push(o);
    return out.accessors.length - 1;
  }
  function node(i, part) {
    var n = j.nodes[i], o = { name: n.name || '' };
    ['translation', 'rotation', 'scale', 'matrix', 'extras'].forEach(function (k) { if (n[k]) o[k] = n[k]; });
    if (n.mesh !== undefined) {
      out.meshes.push({ name: n.name || '', primitives: j.meshes[n.mesh].primitives.map(function (p) {
        var q = { attributes: { POSITION: accessor(p.attributes.POSITION) }, material: material(p.material, part) };
        if (p.attributes.NORMAL !== undefined) q.attributes.NORMAL = accessor(p.attributes.NORMAL);
        if (p.indices !== undefined) q.indices = accessor(p.indices);
        return q;
      }) });
      o.mesh = out.meshes.length - 1;
    }
    out.nodes.push(o);
    var me = out.nodes.length - 1, kids = (n.children || []).map(function (k) { return node(k, part); });
    if (kids.length) o.children = kids;
    return me;
  }
  (root.children || []).filter(function (i) { return pick(j.nodes[i].name || ''); }).forEach(function (i) {
    var me = node(i, j.nodes[i].name || ''), n = out.nodes[me], t = n.translation || [0, 0, 0];
    if (n.matrix) { n.matrix[12] += move[0]; n.matrix[13] += move[1]; n.matrix[14] += move[2]; }
    else n.translation = [t[0] + move[0], t[1] + move[1], t[2] + move[2]];
    out.nodes[0].children.push(me);
  });
}

/* ---- and what is new ---------------------------------------------------- */
function solid(name, verts, faces, material) {
  var pos = [], idx = [];
  faces.forEach(function (f) { for (var k = 1; k + 1 < f.length; k++) [f[0], f[k], f[k + 1]].forEach(function (v) { idx.push(pos.length / 3); pos.push(verts[v][0], verts[v][1], verts[v][2]); }); });
  var lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (var i = 0; i < pos.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pos[i]); hi[i % 3] = Math.max(hi[i % 3], pos[i]); }
  var a = out.accessors.push({ bufferView: push(Buffer.from(new Float32Array(pos).buffer), 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min: lo, max: hi }) - 1;
  var b = out.accessors.push({ bufferView: push(Buffer.from(new Uint16Array(idx).buffer), 34963), componentType: 5123, count: idx.length, type: 'SCALAR' }) - 1;
  out.meshes.push({ name: name, primitives: [{ attributes: { POSITION: a }, indices: b, material: material }] });
  out.nodes.push({ name: name, mesh: out.meshes.length - 1 });
  out.nodes[0].children.push(out.nodes.length - 1);
}
/* Two four-cornered ends joined up; corners in the same order round. */
function loft(name, A, B, material) {
  solid(name, A.concat(B), [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], material);
}
/* A slab with a chord along z and a thickness along y, from root to tip;
 * mirrored for the other side with its winding turned round. */
function slab(name, side, root, tip, material) {
  function end(e) { return [[side * e.x, e.y - e.t / 2, e.z - e.c / 2], [side * e.x, e.y - e.t / 2, e.z + e.c / 2], [side * e.x, e.y + e.t / 2, e.z + e.c / 2], [side * e.x, e.y + e.t / 2, e.z - e.c / 2]]; }
  var A = end(root), B = end(tip);
  if (side > 0) loft(name, A, B, material); else loft(name, A.slice().reverse(), B.slice().reverse(), material);
}
/* The same standing up: chord along z, thin in x. */
function slabUp(name, side, root, tip, material) {
  function end(e) { return [[side * e.x - e.w / 2, e.y, e.z - e.c / 2], [side * e.x + e.w / 2, e.y, e.z - e.c / 2], [side * e.x + e.w / 2, e.y, e.z + e.c / 2], [side * e.x - e.w / 2, e.y, e.z + e.c / 2]]; }
  loft(name, end(root), end(tip), material);
}
function ring(name, cy, z, rx, ry, tube, n, material) {
  var v = [], f = [], i, k;
  for (i = 0; i < n; i++) for (k = 0; k < 6; k++) {
    var a = i / n * Math.PI * 2, b = k / 6 * Math.PI * 2, r = Math.cos(b) * tube;
    v.push([Math.cos(a) * (rx + r), cy + Math.sin(a) * (ry + r), z + Math.sin(b) * tube * 1.6]);
  }
  for (i = 0; i < n; i++) for (k = 0; k < 6; k++) {
    var p = i * 6 + k, q = ((i + 1) % n) * 6 + k, p2 = i * 6 + (k + 1) % 6, q2 = ((i + 1) % n) * 6 + (k + 1) % 6;
    f.push([p, q, q2, p2]);
  }
  solid(name, v, f, material);
}
function block(name, x, y, z, w, h, d, material) {
  function e(zz) { return [[x - w / 2, y - h / 2, zz], [x + w / 2, y - h / 2, zz], [x + w / 2, y + h / 2, zz], [x - w / 2, y + h / 2, zz]]; }
  loft(name, e(z - d / 2), e(z + d / 2), material);
}

/* ---- the ship ------------------------------------------------------------ */
var FORE = [0, 0.01, 0.33], AFT = [0, -0.21, -0.46];
bring(courier, function (n) {
  return /^(hullForebody|hullChin|canopyFairing|hullNose|noseBrace[LR]|cockpitGlass|cockpitInterior|approachFlood.*|pitotBoom)$/.test(n);
}, FORE);
bring(enforcer, function (n) {
  return /^(hullMain|hullTailWedge|aftPlug|accentStripe|vlsPad|vlsBank|gear.*|antenna.*|iff.*)$/.test(n) ||
         /^enforcerShiphullMain(Window|HullWindow|Greeble|ServicePipe|PropellantTank|TankStrap)/.test(n);
}, [0, 0, 0]);
bring(enforcer, function (n) { return /^chinGun[01]$/.test(n); }, [0, 0.02, -0.06]);
bring(tug, function (n) {
  /* The stern, and only the stern. Anything with an arm in it stays ashore. */
  return /^(engine[0-2]|engineBay.*|propellant.*)$/.test(n) && !/arm/i.test(n);
}, AFT);

/* Shoulders: her armoured middle widening into the tug's engine room. */
loft('phoenixShoulders', [[-0.80, 0.34, -1.58], [0.80, 0.34, -1.58], [0.72, 0.95, -1.58], [-0.72, 0.95, -1.58]],
     [[-0.56, 0.32, -0.50], [0.56, 0.32, -0.50], [0.46, 0.93, -0.50], [-0.46, 0.93, -0.50]], ASH);
loft('phoenixSpine', [[-0.22, 0.90, -1.55], [0.22, 0.90, -1.55], [0.12, 1.12, -1.55], [-0.12, 1.12, -1.55]],
     [[-0.10, 0.90, 0.30], [0.10, 0.90, 0.30], [0.05, 0.97, 0.30], [-0.05, 0.97, 0.30]], SOOT);

/* Ten feathers, ten bays. Each is longer than the one ahead, raked further
 * back and set a little higher, so from the front she is mantling. */
[1, -1].forEach(function (s) {
  var S = s > 0 ? 'R' : 'L';
  for (var i = 0; i < 5; i++) {
    var z = 0.74 - i * 0.40, len = 0.80 + i * 0.24, rake = 0.30 + i * 0.17, rise = 0.05 + i * 0.075, y = 0.52 + i * 0.035;
    var rx = 0.50 + i * 0.02, tx = rx + len;
    slab('phoenixFeather' + i + S, s, { x: rx, y: y, z: z, c: 0.36, t: 0.13 }, { x: tx, y: y + rise, z: z - rake, c: 0.15, t: 0.04 }, i % 2 ? SOOT : ASH);
    slab('phoenixPinion' + i + S, s, { x: tx - 0.02, y: y + rise, z: z - rake, c: 0.15, t: 0.045 }, { x: tx + 0.22 + i * 0.03, y: y + rise + 0.05, z: z - rake - 0.20, c: 0.03, t: 0.012 }, EMBER);
    if (i === 4) block('navLight' + (s > 0 ? 'Port' : 'Starboard'), s * (tx + 0.30), y + rise + 0.05, z - rake - 0.17, 0.05, 0.04, 0.07, s > 0 ? PORT : STARB);
    /* The bay itself: a hatch standing proud of the feather, with a lit seam. */
    var m = 0.36, bx = rx + len * m, by = y + rise * m, bz = z - rake * m;
    slab('phoenixBay' + i + S, s, { x: bx - 0.15, y: by + 0.045, z: bz + 0.055, c: 0.235, t: 0.12 }, { x: bx + 0.17, y: by + 0.055, z: bz - 0.065, c: 0.20, t: 0.10 }, GOLD);
    slab('phoenixSeam' + i + S, s, { x: bx - 0.165, y: by + 0.048, z: bz + 0.06, c: 0.25, t: 0.022 }, { x: bx + 0.185, y: by + 0.058, z: bz - 0.07, c: 0.215, t: 0.018 }, VIOLET);
  }
  /* Tail: a long plume a side, off the shoulders and over the engines. */
  slabUp('phoenixPlume' + S, s, { x: 0.60, y: 0.90, z: -1.46, c: 0.56, w: 0.07 }, { x: 1.06, y: 1.60, z: -2.62, c: 0.20, w: 0.018 }, EMBER);
  slabUp('phoenixQuill' + S, s, { x: 0.36, y: 0.93, z: -1.44, c: 0.44, w: 0.06 }, { x: 0.56, y: 1.42, z: -2.30, c: 0.14, w: 0.016 }, SOOT);
  /* Fairings over the outer engines, open underneath: the tug's bells with
   * her box taken off. */
  slab('phoenixFairing' + S, s, { x: 0.30, y: 0.90, z: -1.66, c: 0.56, t: 0.07 }, { x: 0.84, y: 0.74, z: -1.72, c: 0.46, t: 0.07 }, ASH);
});
loft('phoenixCrest', [[-0.035, 1.02, -2.05], [0.035, 1.02, -2.05], [0.035, 1.02, -1.35], [-0.035, 1.02, -1.35]],
     [[-0.012, 1.66, -2.74], [0.012, 1.66, -2.74], [0.012, 1.66, -2.46], [-0.012, 1.66, -2.46]], EMBER);

/* WREN'S DRIVE. A ring round her waist where the armour meets the engines,
 * stood off on its own struts, and ten lights for the ten pieces. */
var RZ = -1.18, RY = 0.64, RX = 1.00, RH = 0.60;
ring('phoenixThroatRing', RY, RZ, RX, RH, 0.048, 40, SOOT);
ring('phoenixThroatGlow', RY, RZ, RX - 0.030, RH - 0.030, 0.034, 40, VIOLET);
for (var p = 0; p < 10; p++) {
  var a = (p + 0.5) / 10 * Math.PI * 2;
  block('phoenixPiece' + p, Math.cos(a) * (RX + 0.02), RY + Math.sin(a) * (RH + 0.02), RZ, 0.10, 0.10, 0.20, p === 9 ? GOLD : VIOLET);
}

/* ---- out ----------------------------------------------------------------- */
while (size % 4) { chunks.push(Buffer.alloc(1)); size++; }
out.buffers.push({ byteLength: size });
delete out.extensionsUsed;
var json = Buffer.from(JSON.stringify(out)), pad = (4 - json.length % 4) % 4;
json = Buffer.concat([json, Buffer.alloc(pad, 32)]);
var bin = Buffer.concat(chunks), head = Buffer.alloc(20), bh = Buffer.alloc(8);
head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + bin.length, 8); head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4);
var dir = path.join(REF, 'glb-design'); if (!fs.existsSync(dir)) fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'phoenix.glb'), Buffer.concat([head, json, bh, bin]));
console.log('phoenix.glb', out.nodes.length, 'nodes', out.meshes.length, 'meshes', Math.round((28 + json.length + bin.length) / 1024) + ' KB');
var arms = out.nodes.filter(function (n) { return /arm|grab|jaw|claw/i.test(n.name) && !/armour/i.test(n.name); });
if (arms.length) { console.error('ARMS ABOARD: ' + arms.map(function (n) { return n.name; }).join(', ')); process.exit(1); }
