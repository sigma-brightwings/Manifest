/* glb.js — read a port .glb, change its parts, and write it back (2026-12-19).
 *
 * Astra: "I also want an app which will make it much easier to make minor
 * changes to the station geometry including moving surfaces with collision
 * on, for designing ports of my own."
 *
 * The workshop edits the ART, not the converted geometry. A port model is a
 * tree of named parts (berthL0ThroatWallL, hubLiftCar, spineHoistD...) and
 * every one of them already carries its own 4x4 matrix in the glTF JSON. So
 * moving a wall is changing sixteen numbers in that part's node, resizing it
 * is the same matrix with a scale folded in, duplicating it is a new node
 * pointing at the same mesh, and the binary chunk, where the triangles live,
 * is never touched. A save is therefore lossless for everything the workshop
 * did not mean to change, and the file stays one Blender and
 * tools/glb2hulls.js read exactly as before. The other way, editing the
 * converter's output, would have been undone by the next conversion.
 *
 * Shared by the page (window.WorkshopGlb) and by node (test/workshop.test.js,
 * tools/workshop/serve.js), so the reader that drew a part and the reader
 * the tests prove are the same code. No dependencies.
 *
 * Matrices are column-major 4x4 like glTF's own, in plain arrays.
 */
(function (global) {
  'use strict';

  /* ---- matrices ------------------------------------------------------- */
  function ident() { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  function mul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  }
  function fromTRS(t, q, s) {
    t = t || [0, 0, 0]; q = q || [0, 0, 0, 1]; s = s || [1, 1, 1];
    var x = q[0], y = q[1], z = q[2], w = q[3];
    return [
      (1 - 2 * (y * y + z * z)) * s[0], (2 * (x * y + z * w)) * s[0], (2 * (x * z - y * w)) * s[0], 0,
      (2 * (x * y - z * w)) * s[1], (1 - 2 * (x * x + z * z)) * s[1], (2 * (y * z + x * w)) * s[1], 0,
      (2 * (x * z + y * w)) * s[2], (2 * (y * z - x * w)) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
      t[0], t[1], t[2], 1
    ];
  }
  function apply(m, p) {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
            m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  }
  /* A direction: the same matrix without its translation. */
  function applyDir(m, d) {
    return [m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
            m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
            m[2] * d[0] + m[6] * d[1] + m[10] * d[2]];
  }
  function invert(m) {
    var a00 = m[0], a01 = m[1], a02 = m[2], a03 = m[3], a10 = m[4], a11 = m[5], a12 = m[6], a13 = m[7],
        a20 = m[8], a21 = m[9], a22 = m[10], a23 = m[11], a30 = m[12], a31 = m[13], a32 = m[14], a33 = m[15];
    var b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10,
        b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
        b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30,
        b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    var det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    return [
      (a11 * b11 - a12 * b10 + a13 * b09) * det, (a02 * b10 - a01 * b11 - a03 * b09) * det,
      (a31 * b05 - a32 * b04 + a33 * b03) * det, (a22 * b04 - a21 * b05 - a23 * b03) * det,
      (a12 * b08 - a10 * b11 - a13 * b07) * det, (a00 * b11 - a02 * b08 + a03 * b07) * det,
      (a32 * b02 - a30 * b05 - a33 * b01) * det, (a20 * b05 - a22 * b02 + a23 * b01) * det,
      (a10 * b10 - a11 * b08 + a13 * b06) * det, (a01 * b08 - a00 * b10 - a03 * b06) * det,
      (a30 * b04 - a31 * b02 + a33 * b00) * det, (a21 * b02 - a20 * b04 - a23 * b00) * det,
      (a11 * b07 - a10 * b09 - a12 * b06) * det, (a00 * b09 - a01 * b07 + a02 * b06) * det,
      (a31 * b01 - a30 * b03 - a32 * b00) * det, (a20 * b03 - a21 * b01 + a22 * b00) * det
    ];
  }
  function translation(d) { var m = ident(); m[12] = d[0]; m[13] = d[1]; m[14] = d[2]; return m; }
  /* Scale by s about point p, along one axis (0, 1, 2) — the matrix a
   * one-sided resize folds in, in the part's own frame. */
  function scaleAbout(axis, s, p) {
    var m = ident();
    m[axis * 5] = s;
    m[12 + axis] = p - s * p;
    return m;
  }

  /* ---- the container ---------------------------------------------------
   * A GLB is a 12-byte header and length-prefixed chunks: JSON, then BIN.
   * The BIN chunk is kept as the exact bytes it arrived as, so a write
   * cannot disturb a single vertex. */
  function bytesOf(buf) {
    if (buf instanceof Uint8Array) return buf;
    if (buf instanceof ArrayBuffer) return new Uint8Array(buf);
    if (buf && buf.buffer) return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    throw new Error('not a byte buffer');
  }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function utf8Decode(b) {
    if (typeof TextDecoder !== 'undefined') return new TextDecoder('utf-8').decode(b);
    return Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('utf8');
  }
  function utf8Encode(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    var nb = Buffer.from(s, 'utf8');
    return new Uint8Array(nb.buffer, nb.byteOffset, nb.byteLength);
  }

  function parse(buf) {
    var b = bytesOf(buf);
    if (b.length < 20 || b[0] !== 0x67 || b[1] !== 0x6c || b[2] !== 0x54 || b[3] !== 0x46) throw new Error('not a GLB (no glTF magic)');
    var jsonLen = u32(b, 12);
    if (u32(b, 16) !== 0x4e4f534a) throw new Error('GLB has no JSON chunk first');
    var json = JSON.parse(utf8Decode(b.subarray(20, 20 + jsonLen)));
    var bin = null, at = 20 + jsonLen;
    if (at + 8 <= b.length) {
      var binLen = u32(b, at);
      if (u32(b, at + 4) === 0x004e4942) bin = b.subarray(at + 8, at + 8 + binLen);
    }
    var doc = { json: json, bin: bin };
    index(doc);
    return doc;
  }

  /* Parents, and world matrices, from the scene tree. Recomputed after any
   * structural change; a matrix change only needs worlds(). */
  function index(doc) {
    var nodes = doc.json.nodes || (doc.json.nodes = []);
    var parent = new Array(nodes.length);
    for (var i = 0; i < nodes.length; i++) parent[i] = -1;
    nodes.forEach(function (n, k) { (n.children || []).forEach(function (c) { parent[c] = k; }); });
    doc.parent = parent;
    var sc = doc.json.scenes && doc.json.scenes[doc.json.scene || 0];
    doc.roots = sc ? sc.nodes.slice() : nodes.map(function (_, k) { return k; }).filter(function (k) { return parent[k] < 0; });
    worlds(doc);
    return doc;
  }
  function localOf(node) {
    return node.matrix ? node.matrix.slice() : fromTRS(node.translation, node.rotation, node.scale);
  }
  function worlds(doc) {
    var nodes = doc.json.nodes, W = new Array(nodes.length);
    function walk(k, pm) {
      W[k] = mul(pm, localOf(nodes[k]));
      (nodes[k].children || []).forEach(function (c) { walk(c, W[k]); });
    }
    doc.roots.forEach(function (r) { walk(r, ident()); });
    doc.world = W;
    return W;
  }
  /* Set a part's WORLD matrix: its local is that, seen from its parent. */
  function setWorld(doc, k, w) {
    var p = doc.parent[k];
    var local = p >= 0 ? mul(invert(doc.world[p]), w) : w.slice();
    setLocal(doc, k, local);
  }
  /* Written back as `matrix` always: the models are authored that way
   * (3,222 of spine-m's 3,233 nodes), and one representation per node means
   * a T, R and S left beside a matrix cannot quietly disagree with it.
   * The translation is rounded to a micrometre in model units, so a part
   * nudged by 0.1 three times sits at 0.3 and not 0.30000000000000004 in
   * the file's diff. The rotation and scale only lose float dust (1e-12):
   * rounding them as coarsely would bend a part 200 m from its pivot by a
   * fifth of a millimetre. */
  function setLocal(doc, k, local) {
    var n = doc.json.nodes[k];
    delete n.translation; delete n.rotation; delete n.scale;
    n.matrix = local.map(function (v, i) {
      var q = i >= 12 && i <= 14 ? 1e6 : 1e12, r = Math.round(v * q) / q;
      return r === 0 ? 0 : r;
    });
    worlds(doc);
  }
  function subtree(doc, k) {
    var out = [];
    (function walk(i) { out.push(i); (doc.json.nodes[i].children || []).forEach(walk); })(k);
    return out;
  }
  function pathOf(doc, k) {
    var out = [];
    for (var i = k; i >= 0; i = doc.parent[i]) out.unshift(i);
    return out;
  }

  /* ---- what a mesh looks like ------------------------------------------ */
  var COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  function accessor(doc, idx) {
    var a = doc.json.accessors[idx], bv = doc.json.bufferViews[a.bufferView];
    var nc = NCOMP[a.type], size = COMP[a.componentType];
    var stride = bv.byteStride || nc * size;
    var base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    var dv = new DataView(doc.bin.buffer, doc.bin.byteOffset, doc.bin.byteLength);
    var out = new (a.componentType === 5126 ? Float32Array : Uint32Array)(a.count * nc);
    for (var i = 0; i < a.count; i++) {
      for (var c = 0; c < nc; c++) {
        var o = base + i * stride + c * size, v;
        switch (a.componentType) {
          case 5126: v = dv.getFloat32(o, true); break;
          case 5125: v = dv.getUint32(o, true); break;
          case 5123: v = dv.getUint16(o, true); break;
          case 5121: v = dv.getUint8(o); break;
          case 5122: v = dv.getInt16(o, true); break;
          default: v = dv.getInt8(o);
        }
        out[i * nc + c] = v;
      }
    }
    return out;
  }
  /* One flat colour per material, chosen the way the converter chooses it
   * (glb2hulls materialColour): emissive wins when it is lit, so a lamp the
   * game draws lit is drawn lit here. Linear 0..1, gamma applied. */
  function materialColour(doc, idx) {
    var m = (doc.json.materials || [])[idx] || {};
    var pbr = m.pbrMetallicRoughness || {};
    var base = pbr.baseColorFactor || [0.72, 0.75, 0.8, 1];
    var em = m.emissiveFactor || [0, 0, 0];
    var lit = (em[0] + em[1] + em[2]) > 0.25;
    var c = lit ? em : base;
    return { rgb: [0, 1, 2].map(function (i) { return Math.min(1, Math.pow(Math.max(0, c[i]), 1 / 2.2)); }), lit: lit };
  }
  /* Triangles of one mesh in its own frame: positions (9 per triangle) and
   * a colour per triangle. Triangles only, like the converter: other
   * primitive modes are skipped rather than guessed at. Cached on the doc;
   * a mesh is shared by many parts. */
  function meshTris(doc, mi) {
    doc._mesh = doc._mesh || {};
    if (doc._mesh[mi]) return doc._mesh[mi];
    var mesh = doc.json.meshes[mi], pos = [], col = [], lit = [];
    (mesh.primitives || []).forEach(function (p) {
      if ((p.mode === undefined ? 4 : p.mode) !== 4 || p.attributes.POSITION === undefined) return;
      var P = accessor(doc, p.attributes.POSITION);
      var I = p.indices !== undefined ? accessor(doc, p.indices) : null;
      var n = I ? I.length : P.length / 3, mc = materialColour(doc, p.material);
      for (var t = 0; t + 2 < n; t += 3) {
        for (var v = 0; v < 3; v++) {
          var q = I ? I[t + v] : t + v;
          pos.push(P[q * 3], P[q * 3 + 1], P[q * 3 + 2]);
        }
        col.push(mc.rgb[0], mc.rgb[1], mc.rgb[2]);
        lit.push(mc.lit ? 1 : 0);
      }
    });
    var out = { pos: new Float32Array(pos), col: new Float32Array(col), lit: new Uint8Array(lit), n: pos.length / 9 };
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (var i = 0; i < out.pos.length; i += 3) for (var a = 0; a < 3; a++) {
      if (out.pos[i + a] < lo[a]) lo[a] = out.pos[i + a];
      if (out.pos[i + a] > hi[a]) hi[a] = out.pos[i + a];
    }
    out.lo = lo; out.hi = hi;
    /* A BOX: every vertex on a corner of its own bounds, and all eight
     * corners used. Most of a station is boxes (2,440 of spine-m's 3,084
     * parts, 5,008 of cradle-m's 5,870), and a box can be collided exactly,
     * and cheaply, as a box. The eight corners matter: a wedge or a ramp
     * has every vertex on a corner too, just six of them, and collided as
     * its whole box it would block a part resting on its slope
     * (test/workshop.test.js caught the first version doing that). */
    /* A flat sheet (a deck plate, a stripe: no depth on one axis) is a box
     * with no thickness, and has four corners to use, not eight. */
    var box = out.n > 0, corners = 0, flat = 0, need = 0;
    for (var b0 = 0; b0 < 3; b0++) if (hi[b0] - lo[b0] <= 1e-4 * Math.max(1, hi[b0] - lo[b0])) flat |= 1 << b0;
    for (var c0 = 0; c0 < 8; c0++) if (!(c0 & flat)) need |= 1 << c0;
    for (var j = 0; box && j < out.pos.length; j += 3) {
      var bit = 0;
      for (var b = 0; b < 3; b++) {
        var e = 1e-4 * Math.max(1, hi[b] - lo[b]), w = out.pos[j + b];
        if (flat & (1 << b)) continue;
        if (Math.abs(w - hi[b]) <= e) bit |= 1 << b;
        else if (Math.abs(w - lo[b]) > e) { box = false; break; }
      }
      corners |= 1 << bit;
    }
    out.isBox = box && corners === need;
    doc._mesh[mi] = out;
    return out;
  }
  /* A part's box in its OWN frame: its mesh and everything under it, so a
   * group (berthL0, with sixty children and no mesh of its own) has a box
   * too. Null for a part with nothing drawable anywhere beneath it. */
  function localBox(doc, k) {
    var inv = invert(doc.world[k]), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], any = false;
    subtree(doc, k).forEach(function (i) {
      var n = doc.json.nodes[i];
      if (n.mesh === undefined) return;
      var mt = meshTris(doc, n.mesh);
      if (!mt.n) return;
      var m = i === k ? ident() : mul(inv, doc.world[i]);
      for (var c = 0; c < 8; c++) {
        var p = apply(m, [c & 1 ? mt.hi[0] : mt.lo[0], c & 2 ? mt.hi[1] : mt.lo[1], c & 4 ? mt.hi[2] : mt.lo[2]]);
        for (var a = 0; a < 3; a++) { if (p[a] < lo[a]) lo[a] = p[a]; if (p[a] > hi[a]) hi[a] = p[a]; }
        any = true;
      }
    });
    return any ? { lo: lo, hi: hi } : null;
  }

  /* ---- structural edits -------------------------------------------------
   * Duplicate: the subtree copied, the copies' meshes SHARED (a mesh is
   * already used by many parts — spine-m draws 3,084 parts from 364
   * meshes), appended to the same parent right after the original.
   *
   * NAMES ARE WHAT THE GAME READS (ref/PORT-MODELS.md): `berthSM0`,
   * `bayFloor`, `leafGroup_2_L`. A copy that kept its name would be a second
   * berth 0, and the converter would quietly take one or the other. So
   * every copied name gets `_copyN`, unique in the file, and the panel
   * offers a rename. */
  function uniqueName(doc, base) {
    var used = {};
    doc.json.nodes.forEach(function (n) { if (n.name) used[n.name] = true; });
    for (var i = 1; ; i++) if (!used[base + '_copy' + i]) return base + '_copy' + i;
  }
  function duplicate(doc, k) {
    var nodes = doc.json.nodes, map = {}, list = subtree(doc, k);
    list.forEach(function (i, q) { map[i] = nodes.length + q; });
    var names = {};
    list.forEach(function (i) {
      var c = JSON.parse(JSON.stringify(nodes[i]));
      if (c.children) c.children = c.children.map(function (ch) { return map[ch]; });
      if (c.name) {
        var nm = names[c.name] || uniqueName(doc, c.name);
        names[c.name] = nm;
        c.name = nm;
      }
      nodes.push(c);
    });
    var p = doc.parent[k];
    var sibs = p >= 0 ? (nodes[p].children || (nodes[p].children = [])) : doc.json.scenes[doc.json.scene || 0].nodes;
    sibs.splice(sibs.indexOf(k) + 1, 0, map[k]);
    index(doc);
    return map[k];
  }
  /* Delete: the subtree removed and every node reference renumbered, rather
   * than left as an unreachable orphan — an orphan is still in `nodes`, and
   * a tool that walks the array instead of the scene would draw it. */
  function remove(doc, k) {
    var nodes = doc.json.nodes, gone = {}, map = new Array(nodes.length), keep = [];
    subtree(doc, k).forEach(function (i) { gone[i] = true; });
    nodes.forEach(function (n, i) { if (gone[i]) map[i] = -1; else { map[i] = keep.length; keep.push(n); } });
    function remap(list) { return (list || []).filter(function (i) { return !gone[i]; }).map(function (i) { return map[i]; }); }
    keep.forEach(function (n) { if (n.children) { n.children = remap(n.children); if (!n.children.length) delete n.children; } });
    (doc.json.scenes || []).forEach(function (s) { s.nodes = remap(s.nodes); });
    (doc.json.skins || []).forEach(function (s) {
      s.joints = remap(s.joints);
      if (s.skeleton !== undefined) { if (gone[s.skeleton]) delete s.skeleton; else s.skeleton = map[s.skeleton]; }
    });
    (doc.json.animations || []).forEach(function (a) {
      a.channels = (a.channels || []).filter(function (c) { return !(c.target && c.target.node !== undefined && gone[c.target.node]); });
      a.channels.forEach(function (c) { if (c.target && c.target.node !== undefined) c.target.node = map[c.target.node]; });
    });
    /* An animation needs at least one channel to be valid glTF; one that
     * only moved the deleted parts goes with them (nothing points at an
     * animation by index, so the rest need no renumbering). */
    if (doc.json.animations) {
      doc.json.animations = doc.json.animations.filter(function (a) { return a.channels.length; });
      if (!doc.json.animations.length) delete doc.json.animations;
    }
    doc.json.nodes = keep;
    index(doc);
    return map;
  }

  /* ---- writing ----------------------------------------------------------
   * JSON padded with spaces and BIN with zeros to four bytes, as the spec
   * requires. The BIN bytes are the ones that were read. */
  function write(doc) {
    var json = utf8Encode(JSON.stringify(doc.json));
    var jpad = (4 - (json.length % 4)) % 4;
    var bin = doc.bin, bpad = bin ? (4 - (bin.length % 4)) % 4 : 0;
    var total = 12 + 8 + json.length + jpad + (bin ? 8 + bin.length + bpad : 0);
    var out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true);
    dv.setUint32(4, 2, true);
    dv.setUint32(8, total, true);
    dv.setUint32(12, json.length + jpad, true);
    dv.setUint32(16, 0x4e4f534a, true);
    out.set(json, 20);
    for (var i = 0; i < jpad; i++) out[20 + json.length + i] = 0x20;
    if (bin) {
      var at = 20 + json.length + jpad;
      dv.setUint32(at, bin.length + bpad, true);
      dv.setUint32(at + 4, 0x004e4942, true);
      out.set(bin, at + 8);
    }
    return out;
  }

  var G = {
    ident: ident, mul: mul, fromTRS: fromTRS, apply: apply, applyDir: applyDir, invert: invert,
    translation: translation, scaleAbout: scaleAbout,
    parse: parse, write: write, index: index, worlds: worlds, localOf: localOf,
    setWorld: setWorld, setLocal: setLocal, subtree: subtree, pathOf: pathOf,
    meshTris: meshTris, localBox: localBox, materialColour: materialColour,
    duplicate: duplicate, remove: remove, uniqueName: uniqueName
  };
  global.WorkshopGlb = G;
  if (typeof module !== 'undefined' && module.exports) module.exports = G;
})(typeof window !== 'undefined' ? window : globalThis);
