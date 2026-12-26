/* workshop.test.js — the station workshop (tools/workshop, 2026-12-19).
 *
 * Astra: "an app which will make it much easier to make minor changes to
 * the station geometry including moving surfaces with collision on, for
 * designing ports of my own." What has to hold for that to be safe to use
 * on the real art:
 *
 *   - Opening a model and saving it unchanged gives back the same bytes, and
 *     an edit changes only what was edited (glb.js). A tool that quietly
 *     rewrites 3,000 nodes it was never asked to touch makes every save a
 *     diff nobody can review.
 *   - Duplicating and deleting keep every node reference pointing at the
 *     node it meant, and a copy never keeps the name the converter reads.
 *   - Collision: a part resting on another slides along it; pushed into it,
 *     stops; slid toward a wall, stops touching it; thin plates cannot be
 *     stepped over; a part the art already sank into another can slide or
 *     come out but not go deeper (collide.js).
 *   - The check reads the converter's output back into the art's own frame
 *     (gameread.js), so what the page draws sits on the model — including a
 *     model the converter stood up.
 *   - The server answers only its own page and only names that cannot climb
 *     out of ref/ports (serve.js).
 *
 *     node test/workshop.test.js
 */
'use strict';
var fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
var http = require('http'), cp = require('child_process');
var ROOT = path.join(__dirname, '..');
var G = require(path.join(ROOT, 'tools', 'workshop', 'glb.js'));
var C = require(path.join(ROOT, 'tools', 'workshop', 'collide.js'));
var Serve = require(path.join(ROOT, 'tools', 'workshop', 'serve.js'));

var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
function near(a, b, tol) { return Math.abs(a - b) <= tol; }
function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/* ---- a small model, built here -----------------------------------------
 * glTF axes (+Y up). A floor 20 m square with its top at y = 0; a wall
 * standing on it; a post 4 m to the wall's right; a thin plate to its
 * left; a block the "art" sank 0.3 m into the floor; a wedge (not a box)
 * standing on the floor; and a group with children, like a berth. Boxes
 * share one unit-cube mesh scaled by their matrices, the way the real
 * models share meshes. */
function cubeMesh() {
  var v = [], f = [0,1,2, 0,2,3, 4,6,5, 4,7,6, 0,4,5, 0,5,1, 3,2,6, 3,6,7, 0,3,7, 0,7,4, 1,5,6, 1,6,2];
  for (var c = 0; c < 8; c++) {
    var x = (c === 1 || c === 2 || c === 5 || c === 6) ? 0.5 : -0.5;
    var y = (c === 2 || c === 3 || c === 6 || c === 7) ? 0.5 : -0.5;
    var z = c >= 4 ? 0.5 : -0.5;
    v.push([x, y, z]);
  }
  return { v: v, f: f };
}
/* A wedge: a right-triangle prism, 2 m along x, 2 m tall, 1 m deep, its
 * bottom face at y = 0 of its own frame. Not a box: the top corner of the
 * triangle is not on a corner of its bounds' every axis. */
function wedgeMesh() {
  var v = [[0, 0, -0.5], [2, 0, -0.5], [0, 2, -0.5], [0, 0, 0.5], [2, 0, 0.5], [0, 2, 0.5]];
  var f = [0,2,1, 3,4,5, 0,1,4, 0,4,3, 0,3,5, 0,5,2, 1,2,5, 1,5,4];
  return { v: v, f: f };
}
function trs(t, s) { return [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, t[0], t[1], t[2], 1]; }
function buildGlb() {
  var meshes = [cubeMesh(), wedgeMesh()];
  var json = {
    asset: { version: '2.0', generator: 'workshop.test' },
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.6, 0.65, 0.7, 1] } },
                { emissiveFactor: [1, 0.8, 0.2] }]
  };
  var chunks = [], off = 0;
  meshes.forEach(function (m, mi) {
    var pos = Buffer.alloc(m.v.length * 12), idx = Buffer.alloc(m.f.length * 2);
    m.v.forEach(function (p, i) { pos.writeFloatLE(p[0], i * 12); pos.writeFloatLE(p[1], i * 12 + 4); pos.writeFloatLE(p[2], i * 12 + 8); });
    m.f.forEach(function (n, i) { idx.writeUInt16LE(n, i * 2); });
    json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: pos.length }); chunks.push(pos); off += pos.length;
    json.bufferViews.push({ buffer: 0, byteOffset: off, byteLength: idx.length }); chunks.push(idx); off += idx.length;
    var pad = (4 - off % 4) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; }
    json.accessors.push({ bufferView: mi * 2, componentType: 5126, count: m.v.length, type: 'VEC3' });
    json.accessors.push({ bufferView: mi * 2 + 1, componentType: 5123, count: m.f.length, type: 'SCALAR' });
    json.meshes.push({ primitives: [{ attributes: { POSITION: mi * 2 }, indices: mi * 2 + 1, material: mi }] });
  });
  var N = json.nodes;
  N.push({ name: 'station', children: [] });
  function add(parent, node) { N.push(node); N[parent].children.push(N.length - 1); return N.length - 1; }
  add(0, { name: 'floor', mesh: 0, matrix: trs([0, -0.5, 0], [20, 1, 20]) });
  add(0, { name: 'wall',  mesh: 0, matrix: trs([0, 2, 0], [1, 4, 1]) });
  add(0, { name: 'post',  mesh: 0, matrix: trs([5, 2, 0], [1, 4, 1]) });
  add(0, { name: 'plate', mesh: 0, matrix: trs([-5, 2, 0], [0.05, 4, 4]) });
  add(0, { name: 'sunk',  mesh: 0, matrix: trs([-8, 0.7, 0], [1, 2, 1]) });
  add(0, { name: 'wedge', mesh: 1, matrix: trs([0, 0, 6], [1, 1, 1]) });
  var berth = add(0, { name: 'berthSM0', matrix: trs([0, 0, -6], [1, 1, 1]), children: [] });
  add(berth, { name: 'berthPad', mesh: 0, matrix: trs([0, 0.05, 0], [3, 0.1, 3]) });
  var lamp = add(berth, { name: 'lampMast', mesh: 0, matrix: trs([1.2, 1, 1.2], [0.1, 2, 0.1]), children: [] });
  add(lamp, { name: 'lampHead', mesh: 0, matrix: trs([0, 0.55, 0], [3, 0.1, 3]) });
  json.animations = [{ samplers: [{ input: 0, output: 0 }], channels: [{ sampler: 0, target: { node: lamp, path: 'rotation' } }] }];
  var bin = Buffer.concat(chunks);
  json.buffers.push({ byteLength: bin.length });
  var j = Buffer.from(JSON.stringify(json), 'utf8');
  var jp = (4 - j.length % 4) % 4;
  j = Buffer.concat([j, Buffer.alloc(jp, 0x20)]);
  var head = Buffer.alloc(12), jh = Buffer.alloc(8), bh = Buffer.alloc(8);
  var total = 12 + 8 + j.length + 8 + bin.length;
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  jh.writeUInt32LE(j.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, j, bh, bin]);
}
function byName(doc, name) { return doc.json.nodes.findIndex(function (n) { return n.name === name; }); }

/* ====================================================================== */
console.log('--- the file: what is read is what is written ---');
var fixture = buildGlb();
var doc = G.parse(fixture);
check('the built model parses', doc.json.nodes.length === 11 && doc.bin.length > 0, doc.json.nodes.length);
check('unchanged, it writes back byte for byte', bytesEqual(G.write(doc), fixture));

/* A real model, the one the page opens first. 1.2 MB, 3,233 nodes. */
var realGz = path.join(ROOT, 'ref', 'ports', 'spine-m.glb.gz');
var realBytes = null;
if (fs.existsSync(realGz)) {
  realBytes = zlib.gunzipSync(fs.readFileSync(realGz));
  var real = G.parse(realBytes);
  check('spine-m: unchanged, it writes back byte for byte', bytesEqual(G.write(real), realBytes), real.json.nodes.length + ' nodes');
  /* One edit changes one node: everything else in the JSON, and every byte
   * of the binary, is as it was. */
  var hk = byName(real, 'hubLiftCar');
  var before = JSON.parse(JSON.stringify(real.json.nodes));
  G.setWorld(real, hk, G.mul(G.translation([0, 0.5, 0]), real.world[hk]));
  var again = G.parse(G.write(real));
  var changed = again.json.nodes.map(function (n, i) { return JSON.stringify(n) !== JSON.stringify(before[i]) ? i : -1; }).filter(function (i) { return i >= 0; });
  check('spine-m: moving one part changes that node only', changed.length === 1 && changed[0] === hk, changed.slice(0, 5).join(','));
  check('spine-m: and not a byte of the binary', bytesEqual(again.bin, real.bin));
  check('spine-m: it moved by what was asked', near(again.world[hk][13] - real.world[hk][13], 0, 1e-6) &&
        near(again.world[hk][13] - G.parse(realBytes).world[hk][13], 0.5, 1e-5));
} else check('spine-m.glb.gz is in ref/ports', false, realGz);

console.log('--- edits ---');
var wall = byName(doc, 'wall');
for (var i = 0; i < 3; i++) G.setLocal(doc, wall, G.mul(G.translation([0.1, 0, 0]), G.localOf(doc.json.nodes[wall])));
check('three 0.1 nudges land on 0.3, not 0.30000000000000004', doc.json.nodes[wall].matrix[12] === 0.3, doc.json.nodes[wall].matrix[12]);
G.setLocal(doc, wall, trs([0, 2, 0], [1, 4, 1]));
/* setWorld under a moved parent: the child lands where the world says. */
var head = byName(doc, 'lampHead');
var want = G.mul(G.translation([0.25, -0.5, 2]), doc.world[head]);
G.setWorld(doc, head, want);
check('setWorld puts a nested part where asked', doc.world[head].every(function (v, q) { return near(v, want[q], 1e-6); }));
check('and keeps it a child of its group', doc.parent[head] === byName(doc, 'lampMast'));

var berth = byName(doc, 'berthSM0');
var nBefore = doc.json.nodes.length;
var copy = G.duplicate(doc, berth);
var copyNames = G.subtree(doc, copy).map(function (k) { return doc.json.nodes[k].name; });
check('duplicate copies the whole group', doc.json.nodes.length === nBefore + 4, doc.json.nodes.length);
check('no copy keeps a name the converter reads', copyNames.join(',') === 'berthSM0_copy1,berthPad_copy1,lampMast_copy1,lampHead_copy1', copyNames.join(','));
check('the copy sits right after the original', doc.json.nodes[0].children.indexOf(copy) === doc.json.nodes[0].children.indexOf(berth) + 1);
check('the copy shares the meshes', doc.json.nodes[byName(doc, 'berthPad_copy1')].mesh === doc.json.nodes[byName(doc, 'berthPad')].mesh);
check('and stands exactly where the original does', doc.world[byName(doc, 'lampHead_copy1')].every(function (v, q) { return near(v, doc.world[head][q], 1e-9); }));
check('a second copy is _copy2', doc.json.nodes[G.duplicate(doc, berth)].name === 'berthSM0_copy2');

/* Delete the original berth: everything after it renumbers, and every
 * reference still names the part it named. */
var parentOf = {};
doc.json.nodes.forEach(function (n, k) { (n.children || []).forEach(function (c) { parentOf[doc.json.nodes[c].name] = n.name; }); });
G.remove(doc, byName(doc, 'berthSM0'));
var okRefs = true, seenChild = {};
doc.json.nodes.forEach(function (n) {
  (n.children || []).forEach(function (c) {
    if (!(c >= 0 && c < doc.json.nodes.length) || seenChild[c]) okRefs = false;
    else if (parentOf[doc.json.nodes[c].name] !== n.name) okRefs = false;
    seenChild[c] = true;
  });
});
check('delete removes the group and what is in it', byName(doc, 'berthSM0') < 0 && byName(doc, 'lampHead') < 0 && byName(doc, 'lampHead_copy1') >= 0);
check('every child reference still names the part it named', okRefs);
check('the scene still points at the root', doc.json.scenes[0].nodes.length === 1 && doc.json.nodes[doc.json.scenes[0].nodes[0]].name === 'station');
check('an animation that only moved deleted parts goes with them', !doc.json.animations);
var rt = G.parse(G.write(doc));
check('the edited model writes and reads back', rt.json.nodes.length === doc.json.nodes.length && byName(rt, 'lampHead_copy2') >= 0);

console.log('--- collision ---');
doc = G.parse(fixture);
var S = C.build(doc);
check('the tolerance is a hair, not a gap', S.eps > 0 && S.eps < 1e-3, S.eps);
function partOf(name) { return byName(doc, name); }
/* Move a part (its subtree) by d, swept, as the page does. */
function move(name, d) {
  var k = partOf(name), moving = G.subtree(doc, k);
  var len = Math.hypot(d[0], d[1], d[2]), u = d.map(function (v) { return v / len; });
  var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  moving.forEach(function (q) { var e = S.entries[q]; if (e) for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], e.lo[a]); hi[a] = Math.max(hi[a], e.hi[a]); } });
  var depth = Math.abs(u[0]) * (hi[0] - lo[0]) + Math.abs(u[1]) * (hi[1] - lo[1]) + Math.abs(u[2]) * (hi[2] - lo[2]);
  var r = C.sweep(S, moving, function (t) { return G.translation([d[0] * t, d[1] * t, d[2] * t]); }, { travel: len, depth: depth });
  return { got: r.t * len, blocker: r.blocker >= 0 ? doc.json.nodes[r.blocker].name : null, ctx: r.ctx };
}
var r1 = move('wall', [3, 0, 0]);
check('a wall standing on the floor slides along it', near(r1.got, 3, 1e-9) && !r1.blocker, JSON.stringify(r1.got) + ' ' + r1.blocker);
var r2 = move('wall', [0, -1, 0]);
check('pushed down into the floor, it does not move', r2.got < S.eps * 2 && r2.blocker === 'floor', r2.got + ' ' + r2.blocker);
var r3 = move('wall', [10, 0, 0]);
check('slid toward the post, it stops touching it (4 m)', near(r3.got, 4, S.eps * 2) && r3.blocker === 'post', r3.got + ' ' + r3.blocker);
var r4 = move('wall', [-10, 0, 0]);
check('slid toward a 5 cm plate, it stops at the plate (4.475 m)', near(r4.got, 4.475, S.eps * 2) && r4.blocker === 'plate', r4.got + ' ' + r4.blocker);
/* The plate is the moving part now: 5 cm thick, 20 m to go, a 1 m wall in
 * the way. Steps no longer than its own thickness, so it cannot hop it. */
var r5 = move('plate', [20, 0, 0]);
check('a 5 cm plate swept 20 m cannot step over the wall', near(r5.got, 4.475, S.eps * 2) && r5.blocker === 'wall', r5.got + ' ' + r5.blocker);
/* The block the art sank 0.3 m into the floor. */
var r6 = move('sunk', [0, -0.5, 0]);
check('a part already sunk into another cannot go deeper', r6.got < S.eps * 2 && r6.blocker === 'floor', r6.got + ' ' + r6.blocker);
var r7 = move('sunk', [0, 0, 2]);
check('but it can slide at the depth it started at', near(r7.got, 2, 1e-9) && !r7.blocker, r7.got + ' ' + r7.blocker);
var r8 = move('sunk', [0, 1, 0]);
check('and it can come out', near(r8.got, 1, 1e-9) && !r8.blocker, r8.got + ' ' + r8.blocker);
/* The wedge is not a box: the edge-through-face test. */
check('the wedge is read as not a box', S.entries[partOf('wedge')] && !S.entries[partOf('wedge')].obb);
var r9 = move('wedge', [0, -0.5, 0]);
check('a wedge on the floor cannot be pushed into it', r9.got < 0.05 && r9.blocker === 'floor', r9.got + ' ' + r9.blocker);
var r10 = move('wedge', [3, 0, 0]);
check('but slides along it', near(r10.got, 3, 1e-9) && !r10.blocker, r10.got + ' ' + r10.blocker);
var r11 = move('wedge', [0, 0, -10]);
check('and stops at the wall it is slid into', r11.blocker === 'wall' && r11.got > 4 && r11.got < 5.5, r11.got + ' ' + r11.blocker);
/* A group moves as one: the berth's pad rests on the floor. */
var r12 = move('berthSM0', [0, -1, 0]);
check('a group moves as one, and its pad stops it on the floor', r12.got < S.eps * 2 && r12.blocker === 'floor', r12.got + ' ' + r12.blocker);
/* After a real move, refresh: the wall now stands next to the post, and
 * moving the post toward it stops at once. */
G.setLocal(doc, partOf('wall'), trs([4, 2, 0], [1, 4, 1]));
C.refresh(S, [partOf('wall')]);
var r13 = move('post', [-1, 0, 0]);
check('after a move and refresh, collision sees where the part is now', r13.got < S.eps * 2 && r13.blocker === 'wall', r13.got + ' ' + r13.blocker);

console.log('--- the server ---');
['spine-m', 'my-dock-m', 'comet-navy-s', 'a.b_c-1'].forEach(function (id) { check('a model name: ' + id, Serve.validId(id)); });
['../x', 'a/b', 'Spine-m', '', 'x..y', '-lead', 'a\\b', 'x'.repeat(81)].forEach(function (id) {
  check('not a model name: ' + JSON.stringify(id.length > 20 ? id.slice(0, 8) + '…' : id), !Serve.validId(id));
});
var NM = { stems: ['spine', 'cylinder', 'ring'], prefixes: ['station-', 'deep-', 'city-'] };
check('spine-m is handed to ports', !!Serve.handedOut('spine-m', NM));
check('spine-navy-m too (livery and size come off)', !!Serve.handedOut('spine-navy-m', NM));
check('a station- name is in a pool', /pool/.test(Serve.handedOut('station-quay-m', NM) || ''));
check('my-spine-m is handed to no port until assigned', Serve.handedOut('my-spine-m', NM) === null);
var real = JSON.parse(cp.execFileSync(process.execPath, [path.join(ROOT, 'tools', 'workshop', 'gameread.js'), '--names'], { cwd: ROOT, encoding: 'utf8' }));
check('the game\'s pattern table reads (spine, cylinder, ring are in it)', ['spine', 'cylinder', 'ring'].every(function (s) { return real.stems.indexOf(s) >= 0; }), real.stems.join(','));
check('converter lines keep the model\'s own, not the summary',
      Serve.converterLines('  spine-m: 6 berths\n    note: x\nwrote /tmp/a/ports.js\n1 port(s) converted\n').join('|') === '  spine-m: 6 berths|    note: x');
function req(h) { return { headers: h.headers || {}, method: h.method || 'GET' }; }
check('its own page is trusted', Serve.trusted(req({ headers: { host: '127.0.0.1:8733' } })));
check('localhost is its own page too', Serve.trusted(req({ headers: { host: 'localhost:8733' } })));
check('a rebound hostname is not', !Serve.trusted(req({ headers: { host: 'evil.example:8733' } })));
check('a POST without the .glb type is not (a cross-site form could send that)',
      !Serve.trusted(req({ method: 'POST', headers: { host: '127.0.0.1:8733', 'content-type': 'text/plain' } })));
check('a POST with it is', Serve.trusted(req({ method: 'POST', headers: { host: '127.0.0.1:8733', 'content-type': 'model/gltf-binary' } })));

/* The live handler on a throwaway port: nothing that climbs out. */
var srv = http.createServer(Serve.handle);
var pending = [];
function get(p, headers) {
  return new Promise(function (resolve) {
    http.get({ host: '127.0.0.1', port: srv.address().port, path: p, headers: headers || {} }, function (res) {
      var parts = []; res.on('data', function (d) { parts.push(d); });
      res.on('end', function () { resolve({ code: res.statusCode, body: Buffer.concat(parts) }); });
    }).on('error', function (e) { resolve({ code: -1, body: Buffer.from(String(e)) }); });
  });
}
srv.listen(0, '127.0.0.1', function () {
  pending.push(get('/api/model?id=..%2fpackage').then(function (r) { check('the API refuses a name that climbs', r.code === 400, r.code); }));
  pending.push(get('/..%2f..%2f..%2fetc%2fpasswd').then(function (r) { check('the file server refuses a path that climbs', r.code === 403 || r.code === 404, r.code); }));
  pending.push(get('/tools/workshop/index.html', { host: 'evil.example' }).then(function (r) { check('a foreign Host gets nothing', r.code === 403, r.code); }));
  pending.push(get('/tools/workshop/index.html').then(function (r) { check('the page itself is served', r.code === 200 && /Station workshop/.test(r.body.toString()), r.code); }));
  pending.push(get('/api/model?id=spine-m').then(function (r) {
    check('a model is served (from the plain copy or the .gz)', r.code === 200 && (!realBytes || bytesEqual(r.body, realBytes)), r.code + ' ' + r.body.length);
  }));
  Promise.all(pending).then(function () { srv.close(); return shell(); }).then(gameRead);
});

/* ---- the Electron shell's way in (electron/workshop.js, 2026-12-20) -------
 * The shell cannot be started from a plain node test, so these hold the
 * three things it leans on, each of which failed or would have failed
 * silently: the server starting itself on a port the system picks, the
 * tools being run as node when the binary running the server is Electron
 * (without ELECTRON_RUN_AS_NODE a Check opens a second copy of the app
 * instead of converting anything), and the flag in the npm script being
 * one main.js reads. */
function shell() {
  var plain = Serve.childEnv({ ROUTE_N: '128' }, false), inShell = Serve.childEnv({ ROUTE_N: '128' }, true);
  check('tools run from the shell are told to be node', inShell.ELECTRON_RUN_AS_NODE === '1' && inShell.ROUTE_N === '128');
  /* On Windows the variable is spelt Path. process.env finds it under any
   * spelling, but a plain copy of it keeps the one spelling, so look it up
   * the same way Windows does: without regard to case. */
  var pathKey = Object.keys(plain).filter(function (k) { return k.toUpperCase() === 'PATH'; })[0];
  check('tools run from plain node are left alone', plain.ELECTRON_RUN_AS_NODE === process.env.ELECTRON_RUN_AS_NODE && plain.ROUTE_N === '128' && !!pathKey && plain[pathKey] === process.env.PATH);
  var pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  var flag = (/(--[a-z-]+)\s*$/.exec(pkg.scripts.workshop) || [])[1];
  var main = fs.readFileSync(path.join(ROOT, 'electron', 'main.js'), 'utf8');
  check('npm run workshop starts the shell with a flag main.js reads', !!flag && main.indexOf('process.argv.includes(\'' + flag + '\')') >= 0, pkg.scripts.workshop);
  check('npm run workshop:serve is the plain server', /tools\/workshop\/serve\.js$/.test(pkg.scripts['workshop:serve']) && fs.existsSync(path.join(ROOT, 'electron', 'workshop.js')));
  return Serve.start(0).then(function (port) {
    check('the server starts itself on a port the system picks', port > 0 && port !== 8733, String(port));
    return Promise.all([Serve.start(0), new Promise(function (resolve) {
      http.get({ host: '127.0.0.1', port: port, path: '/tools/workshop/index.html' }, function (res) {
        var parts = []; res.on('data', function (d) { parts.push(d); });
        res.on('end', function () { resolve({ code: res.statusCode, body: Buffer.concat(parts).toString() }); });
      }).on('error', function (e) { resolve({ code: -1, body: String(e) }); });
    })]).then(function (r) {
      check('asked twice, it is still the one server', r[0] === port, r[0] + ' vs ' + port);
      check('and the page is on it, with its own question box (Electron has no prompt())', r[1].code === 200 && /<dialog id="ask">/.test(r[1].body), r[1].code);
      /* Enter in the name field presses the form's first submit button.
       * With Cancel a submit button that was Cancel, and Save as saved
       * nothing (found in the shell, 2026-12-21). */
      var form = (/<dialog id="ask">([\s\S]*?)<\/dialog>/.exec(r[1].body) || [, ''])[1].replace(/<!--[\s\S]*?-->/g, '');
      var firstSubmit = (/<button[^>]*type="submit"[^>]*>/.exec(form) || [''])[0];
      check('Enter in the question box presses OK, not Cancel', /id="askYes"/.test(firstSubmit) && !/id="askNo"[^>]*type="submit"|type="submit"[^>]*id="askNo"/.test(form), firstSubmit);
      return Serve.stop();
    });
  }, function (e) { check('the server starts itself on a port the system picks', false, String(e)); });
}

/* ---- the check, end to end ----------------------------------------------
 * The converter moves a model into the game's frame: axes swapped, centred,
 * scaled, and turned upright when its berths all agree on an up that is
 * not +z (glb2hulls standUp). gameread.js has to undo all of that, or every
 * box the page draws floats off the model. Each case is converted alone
 * into a scratch folder, as the server does, read back with gameread.js,
 * and a berth's box compared with the same node's box straight from the
 * file. */
function convertAndRead(tmp, id, bytes) {
  var dir = path.join(tmp, id);
  fs.mkdirSync(path.join(dir, 'in'), { recursive: true }); fs.mkdirSync(path.join(dir, 'out'));
  fs.writeFileSync(path.join(dir, 'in', id + '.glb'), bytes);
  var conv = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'glb2hulls.js'), path.join(dir, 'in'), path.join(dir, 'out', 'ports.js'), '--ports'],
                          { cwd: ROOT, encoding: 'utf8', env: Object.assign({}, process.env, { ROUTE_N: '128' }) });
  check(id + ': the converter takes the model alone', conv.status === 0, (conv.stderr || '').slice(0, 300));
  if (conv.status !== 0) return null;
  var gr = cp.spawnSync(process.execPath, [path.join(ROOT, 'tools', 'workshop', 'gameread.js'), path.join(dir, 'out'), id, path.join(dir, 'read')],
                        { cwd: ROOT, encoding: 'utf8' });
  check(id + ': the game reads it', gr.status === 0, (gr.stderr || '').slice(0, 300));
  if (gr.status !== 0) return null;
  return { index: fs.readFileSync(path.join(dir, 'out', 'ports.js'), 'utf8'),
           read: JSON.parse(fs.readFileSync(path.join(dir, 'read.json'), 'utf8')),
           bin: fs.readFileSync(path.join(dir, 'read.bin')) };
}
/* A node's world bounds, from the file. */
function fileBox(d, k) {
  var lb = G.localBox(d, k), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (var c = 0; c < 8; c++) {
    var p = G.apply(d.world[k], [c & 1 ? lb.hi[0] : lb.lo[0], c & 2 ? lb.hi[1] : lb.lo[1], c & 4 ? lb.hi[2] : lb.lo[2]]);
    for (var a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); }
  }
  return { lo: lo, hi: hi };
}
function gameRead() {
  console.log('--- the check reads back into the art\'s frame ---');
  var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'workshop-test-'));
  try {
    /* A model the converter has to stand up. No model in ref/ports needs
     * it today (every one is authored with its berths' up along glTF +y),
     * so the synthetic bay (tools/make-port-fixture.js) is laid on its side
     * under one extra root node, the way an export with the wrong up axis
     * would arrive. */
    cp.execFileSync(process.execPath, [path.join(ROOT, 'tools', 'make-port-fixture.js'), path.join(tmp, 'fx')], { cwd: ROOT });
    var bay = G.parse(fs.readFileSync(path.join(tmp, 'fx', 'bay.glb')));
    var roots = bay.json.scenes[0].nodes.slice();
    bay.json.nodes.push({ name: 'onItsSide', matrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1], children: roots });
    bay.json.scenes[0].nodes = [bay.json.nodes.length - 1];
    G.index(bay);
    var su = convertAndRead(tmp, 'tilted-bay', Buffer.from(G.write(bay)));
    if (su) {
      check('tilted-bay: the converter records the turn it gave the model (standUp)', /standUp/.test(su.index));
      var worstSU = 0;
      su.read.berths.forEach(function (b) {
        var fb = fileBox(bay, byNameIn(bay, b.node));
        for (var a = 0; a < 3; a++) worstSU = Math.max(worstSU, Math.abs(fb.lo[a] - b.box.lo[a]), Math.abs(fb.hi[a] - b.box.hi[a]));
      });
      check('tilted-bay: every berth box lands on its node, turned back upright', su.read.berths.length === 3 && worstSU < 0.01,
            su.read.berths.length + ' berths, worst ' + worstSU.toFixed(4));
    }

    /* A real model. A berth's box there is its anchor's bounds, rounded,
     * and a berth on a floor (berthLFwdThroatFloor) is grown upward into
     * the room a ship needs, so the test is that the node sits inside what
     * the game read, within a hair; a box read back in the wrong frame is
     * tens of metres off and contains nothing. */
    var gz = path.join(ROOT, 'ref', 'ports', 'cylinder-m.glb.gz');
    if (!fs.existsSync(gz)) { check('cylinder-m.glb.gz is in ref/ports', false); return; }
    var bytes = zlib.gunzipSync(fs.readFileSync(gz));
    var cy = convertAndRead(tmp, 'cylinder-m', bytes);
    if (!cy) return;
    var d = G.parse(bytes), S2 = C.build(d);
    var span = Math.max(S2.hi[0] - S2.lo[0], S2.hi[1] - S2.lo[1], S2.hi[2] - S2.lo[2]), tol = span * 0.002;
    var outside = [], compared = 0;
    cy.read.berths.forEach(function (b) {
      var k = byNameIn(d, b.node);
      if (k < 0) return;
      compared++;
      var fb = fileBox(d, k), worst = 0;
      for (var a = 0; a < 3; a++) worst = Math.max(worst, b.box.lo[a] - fb.lo[a], fb.hi[a] - b.box.hi[a]);
      if (worst > tol) outside.push(b.node + ' by ' + worst.toFixed(2));
    });
    check('cylinder-m: every berth the game reads is a node in the file', compared === cy.read.berths.length && compared > 0, compared + ' of ' + cy.read.berths.length);
    check('cylinder-m: each berth\'s node sits inside the box the game read', !outside.length, outside.join(', ') + ' (tolerance ' + tol.toFixed(2) + ')');
    var n = cy.bin.readUInt32LE(0);
    check('cylinder-m: the game\'s triangles come back, sized as declared', n > 1000 && cy.bin.length === 4 + n * 36 + n * 4, n + ' tris, ' + cy.bin.length + ' bytes');
    /* And the game's build sits on the model: its bounds against the file's. */
    var f = new Float32Array(cy.bin.buffer.slice(cy.bin.byteOffset + 4, cy.bin.byteOffset + 4 + n * 36));
    var glo = [Infinity, Infinity, Infinity], ghi = [-Infinity, -Infinity, -Infinity];
    for (var q = 0; q < f.length; q += 3) for (var a3 = 0; a3 < 3; a3++) { glo[a3] = Math.min(glo[a3], f[q + a3]); ghi[a3] = Math.max(ghi[a3], f[q + a3]); }
    var off = 0;
    for (var a4 = 0; a4 < 3; a4++) off = Math.max(off, Math.abs((glo[a4] + ghi[a4]) / 2 - (S2.lo[a4] + S2.hi[a4]) / 2));
    check('cylinder-m: the game\'s build sits on the file\'s model (centres within 2%)', off < span * 0.02, off.toFixed(2) + ' of ' + span.toFixed(0));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    finish();
  }
}
function byNameIn(d, name) { return d.json.nodes.findIndex(function (n) { return n.name === name; }); }
function finish() {
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
}
