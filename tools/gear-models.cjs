#!/usr/bin/env node
/* gear-models.cjs - the six fittings that went on sale with no model of their
 * own, built from plain shapes (2026-12-25).
 *
 *     node tools/gear-models.cjs        writes ref/icons/eq_<id>.glb.gz
 *     node tools/item-models.cjs        then reads them into src/itemmodels.js
 *
 * Every other sale item's model is Astra's own art. These six are Claude's,
 * made here because the fittings were added after that art was delivered and
 * had been wearing a neighbour's picture on the yard card. They are written
 * as ordinary GLBs in the same folder, under the same names and the same
 * material naming (`paint_rrggbb`, `metal_rrggbb`, `glow_rrggbb`), so a
 * finished model replaces one of them by being dropped in as
 * ref/icons/eq_<id>.glb. DO NOT RE-RUN THIS OVER ART THAT HAS REPLACED ONE:
 * name the ids to write (`node tools/gear-models.cjs gravdrive`).
 *
 * Axes are glTF's, as that art is: +Y up, the front face toward -Z. */
'use strict';
var fs = require('fs'), path = require('path'), zlib = require('zlib');
var OUT = path.resolve(__dirname, '..', 'ref', 'icons');
var TAU = Math.PI * 2;

function Model() { this.parts = []; }
Model.prototype.add = function (name, mat, v, f) { this.parts.push({ name: name, mat: mat, v: v, f: f }); };
/* A box by its middle and its size. `tilt` turns it about X, then `yaw`
 * about Y, then `roll` about Z, round its own middle. */
Model.prototype.box = function (name, mat, at, size, tilt, yaw, roll) {
  var v = [], i;
  for (i = 0; i < 8; i++) v.push([(i & 1 ? 0.5 : -0.5) * size[0], (i & 2 ? 0.5 : -0.5) * size[1], (i & 4 ? 0.5 : -0.5) * size[2]]);
  this.add(name, mat, v.map(function (p) { return move(turn(p, tilt, yaw, roll), at); }),
    [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]]);
};
/* A shape turned on a lathe: [radius, height] pairs up its axis, which is Y
 * until it is turned. Radius 0 closes it to a point. */
Model.prototype.lathe = function (name, mat, at, prof, n, tilt, yaw, roll) {
  var v = [], f = [], r, k;
  prof.forEach(function (q) {
    for (k = 0; k < n; k++) v.push([Math.cos(k / n * TAU) * q[0], q[1], Math.sin(k / n * TAU) * q[0]]);
  });
  for (r = 0; r + 1 < prof.length; r++) for (k = 0; k < n; k++) {
    var a = r * n + k, b = r * n + (k + 1) % n, c = a + n, d = b + n;
    if (prof[r][0] > 1e-6) f.push([a, c, b]);
    if (prof[r + 1][0] > 1e-6) f.push([b, c, d]);
  }
  this.add(name, mat, v.map(function (p) { return move(turn(p, tilt, yaw, roll), at); }), f);
};
Model.prototype.rod = function (name, mat, at, r, len, n, tilt, yaw, roll) {
  this.lathe(name, mat, at, [[0, -len / 2], [r, -len / 2], [r, len / 2], [0, len / 2]], n || 8, tilt, yaw, roll);
};
/* A strip of a bent pane: across angle a0..a1 of a cylinder lying along X,
 * from x0 to x1. The curve a canopy pane has. */
Model.prototype.pane = function (name, mat, at, R, thick, a0, a1, x0, x1, n) {
  var v = [], f = [], i;
  for (i = 0; i <= n; i++) {
    var a = a0 + (a1 - a0) * i / n, s = Math.sin(a), c = Math.cos(a);
    [[x0, R], [x1, R], [x0, R - thick], [x1, R - thick]].forEach(function (q) { v.push(move([q[0], s * q[1], -c * q[1]], at)); });
  }
  for (i = 0; i < n; i++) {
    var o = i * 4, p = o + 4;
    [[o, p, o + 1], [o + 1, p, p + 1], [o + 2, o + 3, p + 2], [o + 3, p + 3, p + 2],
     [o, o + 2, p], [o + 2, p + 2, p], [o + 1, p + 1, o + 3], [o + 3, p + 1, p + 3]].forEach(function (t) { f.push(t); });
  }
  f.push([0, 1, 2], [1, 3, 2], [n * 4, n * 4 + 2, n * 4 + 1], [n * 4 + 1, n * 4 + 2, n * 4 + 3]);
  this.add(name, mat, v, f);
};
function move(p, at) { return [p[0] + at[0], p[1] + at[1], p[2] + at[2]]; }
function turn(p, tx, ty, tz) {
  var x = p[0], y = p[1], z = p[2], c, s, t;
  if (tx) { c = Math.cos(tx); s = Math.sin(tx); t = y * c - z * s; z = y * s + z * c; y = t; }
  if (ty) { c = Math.cos(ty); s = Math.sin(ty); t = x * c + z * s; z = -x * s + z * c; x = t; }
  if (tz) { c = Math.cos(tz); s = Math.sin(tz); t = x * c - y * s; y = x * s + y * c; x = t; }
  return [x, y, z];
}

var DARK = 'paint_272a2f_panel', GREY = 'paint_8f969e_panel', PALE = 'paint_c9ced4_panel', STEEL = 'metal_737b84_brushed',
    BLACK = 'paint_14161a_panel', AMBER = 'paint_e0a020_stripe', COPPER = 'metal_b87333_brushed',
    CYAN = 'glow_7fe0ff', GREEN = 'glow_7dffb0', VIOLET = 'glow_b48cff', ORANGE = 'glow_ffb347';

/* The cradle both canopy treatments are sold in. */
function cradle(m, wide) {
  m.box('base_0', DARK, [0, -0.46, 0], [wide + 0.24, 0.08, 0.62]);
  m.box('stripe_0', AMBER, [0, -0.46, -0.315], [wide + 0.1, 0.03, 0.01]);
  [-1, 1].forEach(function (s, i) {
    m.box('post_' + i, STEEL, [s * (wide / 2 + 0.05), -0.12, 0.1], [0.05, 0.62, 0.1]);
    m.box('foot_' + i, GREY, [s * (wide / 2 + 0.05), -0.4, 0], [0.09, 0.06, 0.56]);
    /* The arm that holds the pane out in front of its post. */
    strut(m, 'arm_' + i, STEEL, [s * (wide / 2 + 0.03), 0.1, 0.1], [s * (wide / 2 + 0.01), 0.1, -0.29], 0.022);
  });
}
var A0 = -0.42, A1 = 0.95;

var MODELS = {
  /* A pane with the coat half rolled on: bare glass above, coated below,
   * and the applicator bar where the one becomes the other. */
  uvcoat: function (m) {
    cradle(m, 1.0);
    var at = [0, -0.14, 0.42], mid = 0.36;
    m.pane('glass_0', 'paint_9fc4d6_glass', at, 0.72, 0.02, mid, A1, -0.5, 0.5, 6);
    m.pane('coat_0', 'paint_7a5fc0_coat', at, 0.735, 0.035, A0, mid, -0.5, 0.5, 8);
    [-0.5, 0.5].forEach(function (x, i) { m.pane('rail_' + i, STEEL, at, 0.76, 0.07, A0, A1, x - 0.025, x + 0.025, 12); });
    var y = at[1] + Math.sin(mid) * 0.78, z = at[2] - Math.cos(mid) * 0.78;
    m.rod('roller_0', PALE, [0, y, z], 0.045, 0.96, 10, 0, 0, Math.PI / 2);
    m.rod('wet_0', VIOLET, [0, y - 0.05, z + 0.012], 0.014, 0.94, 6, 0, 0, Math.PI / 2);
    [-0.52, 0.52].forEach(function (x, i) { m.box('carriage_' + i, DARK, [x, y, z], [0.07, 0.14, 0.12]); });
    m.lathe('tank_0', GREY, [0.3, -0.42, 0.16], [[0, 0], [0.09, 0], [0.09, 0.24], [0.04, 0.3], [0, 0.3]], 10);
    m.lathe('band_0', VIOLET, [0.3, -0.34, 0.16], [[0.092, 0], [0.092, 0.04]], 10);
  },
  /* The same pane in five bands, clear at one side and nearly black at the
   * other: what it does, in one still. The eye on top is what tells it. */
  photochromic: function (m) {
    cradle(m, 1.2);
    var at = [0, -0.14, 0.42], tint = ['a9cfe0', '7fa6bb', '567a92', '324d63', '152634'];
    tint.forEach(function (c, i) {
      m.pane('glass_' + i, 'paint_' + c + '_glass', at, 0.72, 0.03, A0, A1, -0.6 + i * 0.24 + 0.004, -0.6 + (i + 1) * 0.24 - 0.004, 9);
    });
    [-0.61, 0.61].forEach(function (x, i) { m.pane('rail_' + i, STEEL, at, 0.76, 0.08, A0, A1, x - 0.025, x + 0.025, 12); });
    [A0, A1].forEach(function (a, i) {
      m.box('sill_' + i, STEEL, [0, at[1] + Math.sin(a) * 0.725, at[2] - Math.cos(a) * 0.725], [1.24, 0.06, 0.06], a);
    });
    var ty = at[1] + Math.sin(A1) * 0.725 + 0.07, tz = at[2] - Math.cos(A1) * 0.725;
    m.box('sensor_0', DARK, [0, ty, tz], [0.24, 0.1, 0.14]);
    m.lathe('eye_0', ORANGE, [0, ty + 0.05, tz], [[0.05, 0], [0.04, 0.03], [0, 0.045]], 10);
    m.box('driver_0', DARK, [0, -0.36, 0.2], [0.5, 0.14, 0.16]);
    for (var k = 0; k < 5; k++) m.box('step_' + k, k < 3 ? CYAN : BLACK, [-0.16 + k * 0.08, -0.36, 0.115], [0.05, 0.05, 0.012]);
  },
  /* Six tonnes of sheet: a stepped stack so the layers can be counted, on
   * a pallet, strapped, with the trefoil on its top sheet. */
  hardlaminate: function (m) {
    [-0.42, 0, 0.42].forEach(function (x, i) { m.box('skid_' + i, BLACK, [x, -0.36, 0], [0.12, 0.1, 0.96]); });
    m.box('pallet_0', DARK, [0, -0.29, 0], [1.16, 0.05, 1.0]);
    var y = -0.265, lay = [['metal_5c636b_lead', 0.11], ['paint_c9a227_poly', 0.035], ['metal_5c636b_lead', 0.09], ['paint_d8dce0_poly', 0.035],
      ['metal_4a5058_tungsten', 0.08], ['paint_c9a227_poly', 0.035], ['metal_737b84_brushed', 0.06]];
    lay.forEach(function (l, i) {
      m.box('sheet_' + i, l[0], [0, y + l[1] / 2, i * 0.028], [1.06 - i * 0.02, l[1] - 0.004, 0.92 - i * 0.056]);
      y += l[1];
    });
    [-0.36, 0.36].forEach(function (x, i) {
      m.box('strap_' + i, AMBER, [x, y + 0.008, 0.08], [0.06, 0.016, 0.62]);
      strut(m, 'strapfront_' + i, AMBER, [x, -0.262, -0.485], [x, y + 0.008, -0.135], 0.016);
      m.box('buckle_' + i, STEEL, [x, y + 0.025, 0.0], [0.1, 0.03, 0.09]);
    });
    var v = [], f = [], c = [0, y + 0.006, 0.1], N = 6;
    for (var b = 0; b < 3; b++) for (var k = 0; k < N; k++) {
      var a = b / 3 * TAU + Math.PI / 2 - Math.PI / 6, p = a + k / N * Math.PI / 3, q = a + (k + 1) / N * Math.PI / 3, o = v.length;
      [[0.06, p], [0.21, p], [0.06, q], [0.21, q]].forEach(function (e) { v.push([c[0] + Math.cos(e[1]) * e[0], c[1], c[2] + Math.sin(e[1]) * e[0]]); });
      f.push([o, o + 2, o + 1], [o + 1, o + 2, o + 3]);
    }
    m.add('trefoil_0', AMBER, v, f);
    m.lathe('hub_0', AMBER, c, [[0.038, 0], [0, 0.001]], 12);
  },
  /* A rack-mounted set with its own small dish and two whips. */
  fleetradio: function (m) {
    m.box('base_0', BLACK, [0, -0.46, 0], [0.96, 0.06, 0.66]);
    m.box('case_0', GREY, [0, -0.22, 0], [0.88, 0.42, 0.56]);
    m.box('face_0', DARK, [0, -0.22, -0.285], [0.8, 0.34, 0.02]);
    m.box('screen_0', CYAN, [-0.2, -0.16, -0.298], [0.28, 0.14, 0.012]);
    for (var i = 0; i < 4; i++) m.box('lamp_' + i, i === 3 ? ORANGE : GREEN, [0.04 + i * 0.09, -0.12, -0.298], [0.045, 0.045, 0.012]);
    for (i = 0; i < 3; i++) m.rod('knob_' + i, PALE, [0.08 + i * 0.13, -0.27, -0.31], 0.04, 0.04, 8, Math.PI / 2);
    m.box('slot_0', BLACK, [-0.2, -0.32, -0.298], [0.28, 0.05, 0.012]);
    [-1, 1].forEach(function (s, k) {
      m.box('handle_' + k, STEEL, [s * 0.42, -0.22, -0.32], [0.025, 0.3, 0.05]);
      for (var q = 0; q < 4; q++) m.box('fin_' + k + '_' + q, DARK, [s * 0.45, -0.33 + q * 0.07, 0.04], [0.03, 0.03, 0.4]);
      m.rod('whip_' + k, STEEL, [s * 0.36, 0.28, 0.2], 0.012, 0.6, 6);
      m.rod('coil_' + k, COPPER, [s * 0.36, 0.06, 0.2], 0.03, 0.12, 8);
      m.box('tip_' + k, CYAN, [s * 0.36, 0.59, 0.2], [0.035, 0.035, 0.035]);
    });
    m.rod('mast_0', STEEL, [0, 0.08, 0.05], 0.035, 0.2, 8);
    m.lathe('dish_0', PALE, [0, 0.27, 0.0], [[0, 0], [0.1, 0.015], [0.19, 0.055], [0.25, 0.12], [0.235, 0.12], [0.18, 0.07], [0, 0.03]], 14, -1.0);
    m.rod('feed_0', DARK, [0, 0.335, -0.1], 0.012, 0.2, 6, -1.0);
    m.lathe('horn_0', CYAN, [0, 0.38, -0.17], [[0, 0], [0.03, 0], [0.03, 0.04], [0, 0.04]], 8, -1.0);
  },
  /* The flagship's: a big dish on a yoke, its feed on three struts, over a
   * powered pedestal. Three times the set's bulk and it looks it. */
  commandradio: function (m) {
    m.lathe('base_0', BLACK, [0, -0.62, 0], [[0, 0], [0.5, 0], [0.5, 0.06], [0, 0.06]], 8);
    m.lathe('pedestal_0', GREY, [0, -0.56, 0], [[0.44, 0], [0.36, 0.22], [0.36, 0.3], [0, 0.3]], 8);
    m.lathe('ring_0', CYAN, [0, -0.34, 0], [[0.375, 0], [0.375, 0.035]], 24);
    m.lathe('turntable_0', DARK, [0, -0.26, 0], [[0.26, 0], [0.26, 0.07], [0, 0.07]], 16);
    [-1, 1].forEach(function (s, k) {
      m.box('yoke_' + k, STEEL, [s * 0.24, 0.0, 0.1], [0.06, 0.44, 0.16]);
      m.rod('pivot_' + k, COPPER, [s * 0.24, 0.17, 0.08], 0.07, 0.09, 10, 0, 0, Math.PI / 2);
    });
    for (var i = 0; i < 4; i++) {
      var a = i / 4 * TAU + Math.PI / 4, x = Math.cos(a) * 0.4, z = Math.sin(a) * 0.4;
      m.box('capacitor_' + i, DARK, [x, -0.42, z], [0.12, 0.22, 0.12], 0, -a);
      m.box('charge_' + i, i % 2 ? GREEN : ORANGE, [x, -0.3, z], [0.07, 0.025, 0.07], 0, -a);
    }
    var T = -1.05, at = [0, 0.2, 0.04];
    m.lathe('dish_0', PALE, at, [[0, 0], [0.2, 0.02], [0.4, 0.085], [0.56, 0.18], [0.64, 0.27]], 20, T);
    m.lathe('bowl_0', 'metal_a9b2bb_brushed', at, [[0, 0.03], [0.2, 0.045], [0.39, 0.105], [0.55, 0.2], [0.625, 0.275]], 20, T);
    m.lathe('rim_0', COPPER, at, [[0.64, 0.262], [0.66, 0.272], [0.64, 0.29], [0.62, 0.275], [0.64, 0.262]], 20, T);
    m.lathe('hub_0', DARK, at, [[0, -0.12], [0.13, -0.12], [0.15, 0.02], [0, 0.02]], 10, T);
    var up = turn([0, 1, 0], T), tip = [at[0] + up[0] * 0.52, at[1] + up[1] * 0.52, at[2] + up[2] * 0.52];
    for (i = 0; i < 3; i++) {
      a = i / 3 * TAU + Math.PI / 2;
      strut(m, 'strut_' + i, STEEL, move(turn([Math.cos(a) * 0.5, 0.17, Math.sin(a) * 0.5], T), at), tip, 0.013);
    }
    m.lathe('horn_0', DARK, tip, [[0, -0.05], [0.07, -0.05], [0.05, 0.07], [0, 0.07]], 10, T);
    m.lathe('focus_0', CYAN, tip, [[0, -0.062], [0.055, -0.062], [0.055, -0.048], [0, -0.048]], 10, T);
  },
  /* A heavy ring with a dark core hung in the middle of it, coils round the
   * ring, and the pads that point at the rock underneath. */
  gravdrive: function (m) {
    m.lathe('plate_0', BLACK, [0, -0.5, 0], [[0, 0], [0.62, 0], [0.62, 0.05], [0.5, 0.09], [0, 0.09]], 8);
    m.lathe('field_0', VIOLET, [0, -0.405, 0], [[0.44, 0], [0.4, 0.004], [0.32, 0.004], [0.3, 0]], 24);
    m.lathe('ring_0', STEEL, [0, 0, 0], [[0.42, -0.11], [0.56, -0.11], [0.6, 0], [0.56, 0.11], [0.42, 0.11], [0.42, -0.11]], 24);
    m.lathe('track_0', VIOLET, [0, 0, 0], [[0.413, -0.03], [0.413, 0.03]], 24);
    for (var i = 0; i < 8; i++) {
      var a = i / 8 * TAU + TAU / 16;
      m.box('coil_' + i, COPPER, [Math.cos(a) * 0.51, 0, Math.sin(a) * 0.51], [0.25, 0.28, 0.12], 0, -a);
    }
    for (i = 0; i < 4; i++) {
      a = i / 4 * TAU + TAU / 4;
      m.box('leg_' + i, DARK, [Math.cos(a) * 0.54, -0.27, Math.sin(a) * 0.54], [0.09, 0.36, 0.12], 0, -a);
      strut(m, 'arm_' + i, STEEL, [Math.cos(a) * 0.44, 0.1, Math.sin(a) * 0.44], [Math.cos(a) * 0.15, 0.02, Math.sin(a) * 0.15], 0.022);
    }
    m.lathe('core_0', 'paint_1b1530_core', [0, 0, 0], [[0, -0.2], [0.11, -0.17], [0.18, -0.08], [0.2, 0], [0.18, 0.08], [0.11, 0.17], [0, 0.2]], 14);
    m.lathe('belt_0', VIOLET, [0, 0, 0], [[0.206, -0.018], [0.206, 0.018]], 18);
    m.box('control_0', DARK, [0, -0.3, -0.56], [0.26, 0.18, 0.1]);
    m.box('readout_0', CYAN, [0, -0.28, -0.616], [0.18, 0.07, 0.012]);
  }
};
/* A thin square bar between two points. */
function strut(m, name, mat, a, b, r) {
  var d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]);
  var n = d.map(function (q) { return q / L; }), h = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  var u = [n[1] * h[2] - n[2] * h[1], n[2] * h[0] - n[0] * h[2], n[0] * h[1] - n[1] * h[0]], ul = Math.hypot(u[0], u[1], u[2]);
  u = u.map(function (q) { return q / ul; });
  var w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], v = [], f = [];
  [a, b].forEach(function (p) {
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(function (s) {
      v.push([0, 1, 2].map(function (k) { return p[k] + (u[k] * s[0] + w[k] * s[1]) * r; }));
    });
  });
  for (var i = 0; i < 4; i++) { var j = (i + 1) % 4; f.push([i, j, i + 4], [j, j + 4, i + 4]); }
  f.push([0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7]);
  m.add(name, mat, v, f);
}

function glb(m) {
  var mats = [], bufs = [], off = 0, J = { asset: { version: '2.0', generator: 'manifest tools/gear-models.cjs' }, scene: 0,
    scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [] };
  function lin(h) { var c = parseInt(h, 16) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function view(b, target) {
    J.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length, target: target });
    var pad = (4 - b.length % 4) % 4; bufs.push(b, Buffer.alloc(pad)); off += b.length + pad;
    return J.bufferViews.length - 1;
  }
  m.parts.forEach(function (p, i) {
    var mi = mats.indexOf(p.mat);
    if (mi < 0) {
      mi = mats.push(p.mat) - 1;
      var h = p.mat.split('_')[1], rgb = [0, 2, 4].map(function (k) { return lin(h.slice(k, k + 2)); });
      var mt = { name: p.mat, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: rgb.concat(1), metallicFactor: /^metal/.test(p.mat) ? 0.8 : 0, roughnessFactor: 0.6 } };
      if (/^glow/.test(p.mat)) mt.emissiveFactor = rgb;
      J.materials.push(mt);
    }
    var pos = Buffer.alloc(p.v.length * 12), idx = Buffer.alloc(p.f.length * 6), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    p.v.forEach(function (q, k) { for (var a = 0; a < 3; a++) { var x = Math.fround(q[a]); pos.writeFloatLE(x, k * 12 + a * 4); lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x); } });
    p.f.forEach(function (t, k) { for (var a = 0; a < 3; a++) idx.writeUInt16LE(t[a], k * 6 + a * 2); });
    J.accessors.push({ bufferView: view(pos, 34962), componentType: 5126, count: p.v.length, type: 'VEC3', min: lo, max: hi });
    J.accessors.push({ bufferView: view(idx, 34963), componentType: 5123, count: p.f.length * 3, type: 'SCALAR' });
    J.meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: i * 2 }, indices: i * 2 + 1, material: mi }] });
    J.nodes.push({ name: p.name, mesh: i }); J.scenes[0].nodes.push(i);
  });
  J.buffers = [{ byteLength: off }];
  var js = Buffer.from(JSON.stringify(J)); js = Buffer.concat([js, Buffer.alloc((4 - js.length % 4) % 4, 32)]);
  var bin = Buffer.concat(bufs), head = Buffer.alloc(20), bh = Buffer.alloc(8);
  head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + js.length + bin.length, 8); head.writeUInt32LE(js.length, 12); head.write('JSON', 16);
  bh.writeUInt32LE(bin.length, 0); bh.write('BIN\0', 4);
  return Buffer.concat([head, js, bh, bin]);
}

var want = process.argv.slice(2);
want.forEach(function (id) { if (!Object.prototype.hasOwnProperty.call(MODELS, id)) { console.error('no such model here: ' + id + ' (have ' + Object.keys(MODELS).join(', ') + ')'); process.exit(1); } });
(want.length ? want : Object.keys(MODELS)).forEach(function (id) {
  var m = new Model(); MODELS[id](m);
  fs.writeFileSync(path.join(OUT, 'eq_' + id + '.glb.gz'), zlib.gzipSync(glb(m), { level: 9 }));
  console.log('eq_' + id, m.parts.length, 'parts', m.parts.reduce(function (n, p) { return n + p.f.length; }, 0), 'triangles');
});
