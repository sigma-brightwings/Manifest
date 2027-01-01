/* port-doorfaces.cjs - which faces of a ground site are which door leaf.
 *
 *     node tools/port-doorfaces.cjs            -> `doorFaces` in src/ports.js
 *     node tools/port-doorfaces.cjs --check    say what would change, write nothing
 *
 * 2026-12-31. The ground sites' bay doors are modelled standing open, and an
 * open heavy leaf lies over the small one beside it, so the box round each
 * leaf cannot say whose a face is. The names in the source .glb can, and
 * glb2hulls.js writes them down as it converts (`doorFaces`).
 *
 * WHY THIS IS NOT JUST A RE-CONVERSION. Some of the sites in src/ports have
 * been worked on since they were converted (a few faces taken out, a few
 * routes redrawn), and converting them again would quietly undo that. So the
 * conversion goes to a scratch folder, each leaf's faces are found again in
 * the copy the game has by their three points, and that one field is added.
 * Nothing else in the file is touched. A leaf's face the game's copy no
 * longer has is counted and left out. */
'use strict';
var fs = require('fs'), os = require('os'), path = require('path');
var ROOT = path.join(__dirname, '..');
var MARK = 'global.PortLib = ';
var CHECK = process.argv.indexOf('--check') >= 0;

function readIndex(file) {
  var lines = fs.readFileSync(file, 'utf8').split('\n');
  for (var i = 0; i < lines.length; i++) {
    var at = lines[i].indexOf(MARK);
    if (at < 0) continue;
    return { lines: lines, i: i, prefix: lines[i].slice(0, at + MARK.length),
             lib: JSON.parse(lines[i].slice(at + MARK.length).replace(/;\s*$/, '')) };
  }
  throw new Error('no PortLib line in ' + file);
}

var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'doorfaces-'));
try {
  var inDir = path.join(tmp, 'in'), outDir = path.join(tmp, 'out');
  fs.mkdirSync(inDir); fs.mkdirSync(outDir);
  fs.readdirSync(path.join(ROOT, 'ref', 'ports')).forEach(function (f) {
    if (/-site-[sml]\.glb$/.test(f)) fs.copyFileSync(path.join(ROOT, 'ref', 'ports', f), path.join(inDir, f));
  });
  if (!fs.readdirSync(inDir).length) throw new Error('no site .glb in ref/ports: run npm run unpack first');
  require('child_process').execFileSync(process.execPath,
    [path.join(__dirname, 'glb2hulls.js'), inDir, path.join(outDir, 'ports.js'), '--ports'], { stdio: 'ignore' });

  var main = readIndex(path.join(ROOT, 'src', 'ports.js')), part = readIndex(path.join(outDir, 'ports.js'));
  Object.keys(part.lib).forEach(function (id) {
    if (!main.lib[id] || !part.lib[id].doorFaces) return;
    var had = require(path.join(ROOT, 'src', 'ports', id + '.js')), now = require(path.join(outDir, 'ports', id + '.js'));
    if (JSON.stringify(had.v) !== JSON.stringify(now.v)) throw new Error(id + ': its points differ from its .glb, so its faces cannot be matched');
    var at = {}, lost = 0, found = 0, field = {};
    had.f.forEach(function (f, i) { var k = f.join(); (at[k] || (at[k] = [])).push(i); });
    Object.keys(part.lib[id].doorFaces).forEach(function (leaf) {
      var mine = [];
      part.lib[id].doorFaces[leaf].forEach(function (r) {
        for (var i = r[0]; i < r[1]; i++) {
          var q = at[now.f[i].join()];
          if (q && q.length) { mine.push(q.shift()); found++; } else lost++;
        }
      });
      mine.sort(function (a, b) { return a - b; });
      var runs = [];
      mine.forEach(function (i) {
        if (runs.length && runs[runs.length - 1][1] === i) runs[runs.length - 1][1] = i + 1;
        else runs.push([i, i + 1]);
      });
      field[leaf] = runs;
    });
    var same = JSON.stringify(main.lib[id].doorFaces) === JSON.stringify(field);
    main.lib[id].doorFaces = field;
    console.log(id + ': ' + Object.keys(field).length + ' leaves, ' + found + ' faces' +
                (lost ? ', ' + lost + ' no longer in the game\'s copy' : '') + (same ? ' (unchanged)' : ''));
  });
  if (!CHECK) {
    main.lines[main.i] = main.prefix + JSON.stringify(main.lib) + ';';
    fs.writeFileSync(path.join(ROOT, 'src', 'ports.js'), main.lines.join('\n'));
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
