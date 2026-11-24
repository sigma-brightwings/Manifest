/* probe-gl-gates.js - list every place the game branches on the GPU, with the
 * function it sits in, so each can be sorted: picture only, or an ACTION that
 * a machine without a GPU would lose. One-off audit tool (2026-11-23). */
var fs = require('fs'), path = require('path');
var dir = path.join(__dirname, '..', 'src');
fs.readdirSync(dir).filter(function (f) { return /\.js$/.test(f); }).forEach(function (f) {
  var lines = fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/);
  lines.forEach(function (ln, i) {
    if (!/glLive\(\)|GLWorld\.available/.test(ln) || /function glLive/.test(ln)) return;
    var fn = '?';
    for (var j = i; j >= 0 && j > i - 400; j--) {
      var m = lines[j].match(/function\s+(\w+)\s*\(/) || lines[j].match(/(\w+)\s*[:=]\s*function\s*\(/);
      if (m) { fn = m[1]; break; }
    }
    console.log(f + ':' + (i + 1) + '  [' + fn + ']  ' + ln.trim().slice(0, 110));
  });
});
