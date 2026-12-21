/* gameread.js — what the GAME makes of one converted port model.
 *
 *     node tools/workshop/gameread.js <scratch-dir> <id> <out-prefix>
 *
 * Run by tools/workshop/serve.js after it has converted the model being
 * edited into <scratch-dir> (glb2hulls --ports, one file). This loads the
 * game's own modules exactly as the tests do, with that scratch library in
 * place of src/ports.js, and asks Render for the model the way a docking
 * ship would get it: Render.libPort, which is where the shell gets its lift
 * pits (liftRecesses), its level pads in tilted bays (levelPads) and its
 * thickened sheets, and where each of those says why it was or was not
 * built. Nothing here re-derives any of that. A second copy of the game's
 * geometry rules inside an editor would drift from the first the day
 * either changed, and an editor that shows a pit the game no longer cuts is
 * worse than one that shows nothing.
 *
 * Writes <out-prefix>.json (anchors, routes, lifts, reports, every point
 * turned back into the art's own frame and units) and <out-prefix>.bin
 * (the game's triangles, the same frame: u32 count, f32 xyz * 3 per
 * triangle, u8 rgb + lit per triangle).
 *
 * A child process of its own, not a require in the server: the game's
 * caches are per-process and a fresh one per check cannot remember the
 * previous edit's model.
 */
'use strict';
var fs = require('fs'), path = require('path');
var SRC = path.join(__dirname, '..', '..', 'src');
global.window = global.window || global;

/* `--names`: which model names a port can be HANDED, as the game decides
 * it (render.js portModelFor): the pattern stems each role draws from, a
 * file named for a role, and the pool prefixes. Printed as JSON for the
 * server, which uses it to say whether a saved model changes which
 * building some port wears. Read from the game rather than copied, for the
 * same reason as everything else here. */
if (process.argv[2] === '--names') {
  var R0 = require(path.join(SRC, 'render.js'));
  var stems = {};
  Object.keys(R0.ROLE_PATTERNS || {}).forEach(function (role) {
    stems[role] = true;
    (R0.ROLE_PATTERNS[role] || []).forEach(function (s) { stems[s] = true; });
  });
  Object.keys(R0.PORT_PATTERNS || {}).forEach(function (s) { stems[s] = true; });
  ['runway-site', 'runway-city-site', 'orbital', 'highport', 'shipyard', 'refinery', 'agri', 'mining',
   'reprocessing', 'bay', 'underground', 'surface', 'milfuel'].forEach(function (s) { stems[s] = true; });
  var pre = { station: true };
  Object.keys(R0.PORT_POOL || {}).forEach(function (k) { pre[R0.PORT_POOL[k]] = true; });
  process.stdout.write(JSON.stringify({ stems: Object.keys(stems).sort(), prefixes: Object.keys(pre).map(function (p) { return p + '-'; }) }));
  process.exit(0);
}

var dir = path.resolve(process.argv[2]), id = process.argv[3], outPrefix = process.argv[4];
require(path.join(SRC, 'vec3.js'));
require(path.join(SRC, 'economy.js'));
require(path.join(SRC, 'generate.js'));
require(path.join(SRC, 'sim.js'));
require(path.join(SRC, 'hulls.js'));
require(path.join(dir, 'ports.js'));
var Render = require(path.join(SRC, 'render.js'));

var entry = global.PortLib[id];
if (!entry) { console.error('no model ' + id + ' in ' + dir); process.exit(2); }
var lib = Render.libPort(id);
if (!lib) { console.error('the game could not build ' + id); process.exit(3); }

/* ---- back to the art's frame -------------------------------------------
 * The converter turned the model (game axes are the art's [x, -z, y]),
 * stood it up if every berth agreed on an up that was not +z, then centred
 * and scaled it (glb2hulls convertPort: origin, metresPerUnit, standUp).
 * Undone in the opposite order. */
var mpu = entry.metresPerUnit || 1, origin = entry.origin || [0, 0, 0], up = entry.standUp || null;
function toArt(p) {
  var g = [p[0] * mpu + origin[0], p[1] * mpu + origin[1], p[2] * mpu + origin[2]];
  if (up) g = [0, 1, 2].map(function (i) { return up[i][0] * g[0] + up[i][1] * g[1] + up[i][2] * g[2]; });
  return [g[0], g[2], -g[1]];
}
function dirToArt(d) {
  var g = d.slice();
  if (up) g = [0, 1, 2].map(function (i) { return up[i][0] * g[0] + up[i][1] * g[1] + up[i][2] * g[2]; });
  return [g[0], g[2], -g[1]];
}
function boxToArt(min, max) {
  var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (var c = 0; c < 8; c++) {
    var p = toArt([c & 1 ? max[0] : min[0], c & 2 ? max[1] : min[1], c & 4 ? max[2] : min[2]]);
    for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  }
  return { lo: lo, hi: hi };
}
function r4(v) { return Math.round(v * 1e4) / 1e4; }
function pt(p) { return toArt(p).map(r4); }

var out = { id: id, kind: entry.kind, metresPerUnit: mpu, berths: [], lifts: [], entrances: [], reports: [] };

((entry.anchors && entry.anchors.berths) || []).forEach(function (b, i) {
  var o = { i: i, node: b.node, cls: b.cls || null, kind: b.kind || null, box: boxToArt(b.min, b.max) };
  if (b.normal) o.normal = dirToArt(b.normal);
  if (b.exitVia) o.exitVia = b.exitVia;
  if (b.entry !== undefined) o.entry = b.entry;
  if (b.reachable !== undefined) o.reachable = b.reachable;
  if (b.via) o.via = b.via.map(pt);
  if (b.ride) o.ride = b.ride;
  if (b.rideNode) o.rideNode = b.rideNode;
  if (b.door !== undefined) o.door = b.door;
  if (b.doorVia) o.doorVia = b.doorVia.map(pt);
  out.berths.push(o);
});
(lib.movers || []).forEach(function (m) {
  if (!m.axis || !m.range) return;
  var ax = m.axis;
  function at(s) {
    return boxToArt([m.min[0] + ax[0] * s, m.min[1] + ax[1] * s, m.min[2] + ax[2] * s],
                    [m.max[0] + ax[0] * s, m.max[1] + ax[1] * s, m.max[2] + ax[2] * s]);
  }
  out.lifts.push({ node: m.node, low: at(m.range[0]), high: at(m.range[1]),
                   recessed: !!m.foot, axis: dirToArt(ax) });
});
(entry.entrances || []).forEach(function (e) {
  out.entrances.push({ node: e.node, box: boxToArt(e.min, e.max), normal: dirToArt(e.normal || [0, 0, 1]) });
});
/* The game's own reports, in its words. Each list is one of the things
 * libPort adds to the art, and each line says what it built or why not. */
/* lib.liftGates and lib.landings arrived with the lift work's blast doors
 * and wall landings (3af580f); a list the game does not make is skipped. */
[['recesses', 'Lift pit'], ['pads', 'Level pad'], ['landings', 'Landing'], ['liftGates', 'Blast doors']].forEach(function (kv) {
  var list = lib[kv[0]];
  if (!Array.isArray(list)) return;
  list.forEach(function (r) {
    if (!r || typeof r !== 'object') return;
    var line = { what: kv[1], node: r.node || r.name || null, built: r.built !== undefined ? !!r.built : (r.ok !== undefined ? !!r.ok : null) };
    if (r.why) line.why = String(r.why);
    if (r.housing) line.note = 'closed housing under the hull';
    if (Array.isArray(r.ends) && r.ends.length) line.note = 'at ' + r.ends.length + ' end' + (r.ends.length > 1 ? 's' : '');
    out.reports.push(line);
  });
});
if (lib.sheetsThickened) out.reports.push({ what: 'Thin sheets', node: null, built: true, why: null, note: lib.sheetsThickened + ' face(s) thickened so they cannot be seen through' });

/* ---- the game's triangles ---------------------------------------------- */
var meshes = [lib.solidShell || lib.shell, lib.interior, lib.spin].filter(Boolean);
var n = 0;
meshes.forEach(function (m) { m.f.forEach(function (f) { n += Math.max(0, f.length - 2); }); });
var buf = Buffer.alloc(4 + n * 36 + n * 4), pos = 4, cpos = 4 + n * 36;
buf.writeUInt32LE(n, 0);
meshes.forEach(function (m) {
  m.f.forEach(function (f, fi) {
    var c = String((m.c && m.c[fi]) || '#888888'), lit = c.charAt(0) === '!';
    var hex = c.replace(/^!/, '').replace('#', '');
    var rgb = [parseInt(hex.slice(0, 2), 16) || 0, parseInt(hex.slice(2, 4), 16) || 0, parseInt(hex.slice(4, 6), 16) || 0];
    for (var j = 1; j + 1 < f.length; j++) {
      [f[0], f[j], f[j + 1]].forEach(function (vi) {
        var p = toArt(m.v[vi]);
        buf.writeFloatLE(p[0], pos); buf.writeFloatLE(p[1], pos + 4); buf.writeFloatLE(p[2], pos + 8);
        pos += 12;
      });
      buf[cpos] = rgb[0]; buf[cpos + 1] = rgb[1]; buf[cpos + 2] = rgb[2]; buf[cpos + 3] = lit ? 1 : 0;
      cpos += 4;
    }
  });
});
out.tris = n;
fs.writeFileSync(outPrefix + '.bin', buf);
fs.writeFileSync(outPrefix + '.json', JSON.stringify(out));
console.log('game read ' + id + ': ' + out.berths.length + ' berths, ' + out.lifts.length + ' lifts, ' + n + ' triangles');
