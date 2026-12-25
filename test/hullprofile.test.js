/* hullprofile.test.js - her profile on the sale card, and a model of its own
 * for every fitting (2026-12-25).
 *
 *     node test/hullprofile.test.js
 *
 * The drawing: from above and from the side, both at one scale, inside the
 * box it is given, nose to the right, and the size printed beside it is the
 * size she is flown at. Then the fittings: none on sale wears another's
 * model, and every model in ref/icons reached src/itemmodels.js. */
'use strict';
global.window = global.window || global;
var fs = require('fs'), path = require('path');
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var Combat = require('../src/combat.js');
require('../src/hulls.js');
require('../src/itemmodels.js');
require('../src/render.js');
var R = global.Render, M = global.ItemModels;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
/* A context that remembers where it was asked to draw. */
function pen() {
  var at = [0, 0], held = [], P = { pts: [], fills: 0 };
  P.save = function () { held.push(at.slice()); };
  P.restore = function () { at = held.pop(); };
  P.translate = function (x, y) { at = [at[0] + x, at[1] + y]; };
  P.moveTo = P.lineTo = function (x, y) { P.pts.push([x + at[0], y + at[1]]); };
  P.beginPath = P.closePath = P.stroke = function () {};
  P.fill = function () { P.fills++; };
  return P;
}

console.log('--- her size, as she is flown ---');
var hulls = Object.keys(Combat.HULLS), wrong = [], out = [], off = [], small = [], blank = [];
hulls.forEach(function (id) {
  var d = R.hullDims(id), L = R.hullLength(id) * 1000, long = Math.max(d.l, d.w, d.h);
  /* The model's longest side is one unit, and she is hullLength of those. */
  if (Math.abs(long - L) > L * 0.02) wrong.push(id + ' ' + long.toFixed(1) + ' for ' + L);
});
check('every hull on the books measures her own fitted length', !wrong.length, wrong.join(', ') || hulls.length + ' hulls');

console.log('--- the two views ---');
/* The narrowest and widest the card gives it, and an odd one. */
var BOXES = [[96, 98], [380, 98], [200, 60]];
hulls.forEach(function (id) {
  var d = R.hullDims(id);
  BOXES.forEach(function (b) {
    var p = pen(), lay = R.drawHullProfile(p, 1000, 500, b[0], b[1], id, null);
    if (!lay) { blank.push(id); return; }
    if (p.pts.some(function (q) { return !(q[0] >= 999.5 && q[0] <= 1000.5 + b[0] && q[1] >= 499.5 && q[1] <= 500.5 + b[1]); })) out.push(id + ' in ' + b.join('x'));
    if (Math.abs(lay.top.w - lay.side.w) > 1e-6 || Math.abs(lay.top.h / d.w - lay.side.h / d.h) > 1e-6) off.push(id);
    var a = lay.top, c = lay.side;
    if (a.x + a.w > c.x + 1e-6 && a.y + a.h > c.y + 1e-6) small.push(id + ' in ' + b.join('x'));
    if (!p.fills) blank.push(id);
  });
});
check('every hull draws', !blank.length, blank.join(', '));
check('and stays inside her box', !out.length, out.join(', '));
check('both views are at one scale', !off.length, off.join(', '));
check('and never lie over one another', !small.length, small.join(', '));
check('a box too small to read draws nothing', R.drawHullProfile(pen(), 0, 0, 30, 20, 'talon', null) === false);
/* Nose to the right: the Talon's engines are at her tail, so they fall in
 * the left half of the drawing. */
var tm = R.hullPreviewMesh('talon'), td = R.hullDims('talon');
check('her nose is to the right', tm.engines.length > 0 && tm.engines.every(function (e) {
  return (e.z - td.lo[2]) / (td.hi[2] - td.lo[2]) < 0.5;
}));

console.log('--- a model of its own for every fitting ---');
var borrowed = [], seen = {};
Object.keys(Combat.EQUIPMENT).forEach(function (k) {
  var it = Combat.EQUIPMENT[k];
  if (!it || seen[it.id]) return;
  seen[it.id] = 1;
  var key = R.itemKey(it.id);
  /* A higher rung of a ladder may show its tier I's art; that is one
   * family, not a stranger's picture. */
  var rung = /^(.*?)(IV|III|II)$/.exec(it.id);
  if (key !== 'eq_' + it.id && key !== 'con_' + it.id && !(rung && key === 'eq_' + rung[1] + 'I')) borrowed.push(it.id + ' wears ' + key);
});
check('none wears another item\'s', !borrowed.length, borrowed.join(', ') || Object.keys(seen).length + ' items');
['uvcoat', 'photochromic', 'hardlaminate', 'fleetradio', 'commandradio', 'gravdrive'].forEach(function (id) {
  var m = R.itemMesh(id, false);
  check(id + ' has a mesh with no broken face', !!m && m.f.length > 100 && m.f.every(function (f) { return f.every(function (i) { return !!m.v[i]; }); }) &&
        m.v.every(function (q) { return q.every(isFinite); }), m && m.f.length + ' faces');
});
var files = fs.readdirSync(path.join(__dirname, '..', 'ref', 'icons')).filter(function (f) { return /^(eq|con|good|mod)_.+\.glb(\.gz)?$/.test(f); })
  .map(function (f) { return f.replace(/\.glb(\.gz)?$/, ''); });
var lost = files.filter(function (k) { return !M[k]; });
check('every model in ref/icons is in src/itemmodels.js', files.length > 100 && !lost.length, lost.join(', ') || files.length + ' files');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
