/* glassarrows.test.js - the arrows on the cockpit glass lead to what they name.
 *
 *     node test/glassarrows.test.js
 *
 * A target off the glass gets an arrow with its name, and so does her own nose
 * when the pilot looks away from it. Turning toward the arrow has to bring the
 * thing nearer, wherever it is. For anything behind the ship both used to point
 * the opposite way. This draws them with the real camera, in directions spread
 * evenly all round, and turns a little toward each.
 */
'use strict';
global.window = global;
['vec3', 'rng', 'slipspace', 'kepler', 'mining', 'economy', 'generate', 'galaxy', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
const R = require('../src/render.js') || global.Render, V = global.V;
let pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) pass++; else fail++;
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && info !== '' ? '   ' + info : ''));
}

/* A canvas that keeps the points of its paths and the words. An arrow is a
 * shaft (move, line) and then a head of three points. */
let path = [], strokes = [], heads = [], words = [];
const ctx = new Proxy({}, {
  get: function (t, k) {
    if (k in t) return t[k];
    if (k === 'measureText') return function (s) { return { width: String(s).length * 6 }; };
    return function (a, b, c) {
      if (k === 'beginPath') path = [];
      else if (k === 'moveTo' || k === 'lineTo') path.push([a, b]);
      else if (k === 'stroke') strokes.push(path.slice());
      else if (k === 'fill') heads.push({ pts: path.slice(), shaft: strokes[strokes.length - 1] });
      else if (k === 'fillText') words.push([a, b, c]);
      if (/Gradient/.test(k)) return { addColorStop: function () {} };
    };
  },
  set: function (t, k, v) { t[k] = v; return true; }
});
function clear() { path = []; strokes = []; heads = []; words = []; }
/* The one arrow drawn, as a direction on the screen (y down), or null. */
function arrow() {
  const a = heads.filter(function (h) { return h.pts.length === 3 && h.shaft && h.shaft.length === 2; });
  if (a.length !== 1) return null;
  const x = a[0].pts[0][0] - a[0].shaft[0][0], y = a[0].pts[0][1] - a[0].shaft[0][1], l = Math.hypot(x, y);
  return { x: x / l, y: y / l };
}

const W = 1600, HT = 900, N = 600;
function frame(f, up) { f = V.norm(f); const r = V.norm(V.cross(f, up)); return { pos: V.zero(), fwd: f, right: r, up: V.cross(r, f) }; }
const X = { x: 1, y: 0, z: 0 }, Z = { x: 0, y: 0, z: 1 };
function all(i) { const z = 1 - 2 * (i + 0.5) / N, q = Math.sqrt(1 - z * z); return { x: z, y: q * Math.cos(i * 2.399963), z: q * Math.sin(i * 2.399963) }; }
/* The camera turned a twentieth toward the arrow: is `d` nearer its middle? */
function nearer(cam, a, d) {
  return V.dot(V.norm(V.addScaled(V.addScaled(cam.f, cam.r, 0.05 * a.x), cam.u, -0.05 * a.y)), d) > V.dot(cam.f, d);
}

console.log('--- a target ---');
const ship = frame(X, Z), cam = new R.Camera();
cam.buildCockpit(ship, W, HT);
const got = { ahead: [0, 0], behind: [0, 0] };
let boxed = 0, name = 0;
for (let i = 0; i < N; i++) {
  const d = all(i); clear();
  R.drawHoloTarget(ctx, cam, V.addScaled(cam.eye, d, 50), 'Threshold Dock', null, '#7dffb0', W, HT);
  if (words.some(function (q) { return q[0] === 'Threshold Dock'; })) name++;
  const a = arrow();
  if (!a) { boxed++; continue; }
  const k = V.dot(d, cam.f) > 0 ? got.ahead : got.behind;
  k[1]++; if (nearer(cam, a, d)) k[0]++;
}
check('it is named wherever it is, by a box on the glass or an arrow off it', name === N && boxed > 0 && boxed + got.ahead[1] + got.behind[1] === N, boxed + ' boxed, ' + (N - boxed) + ' arrows');
check('off the glass ahead of her, the arrow leads to it', got.ahead[1] > 50 && got.ahead[0] === got.ahead[1], got.ahead.join(' of '));
check('behind her, the arrow leads to it', got.behind[1] > 250 && got.behind[0] === got.behind[1], got.behind.join(' of '));
[['right', { x: -1, y: -0.4, z: 0 }, 1, 0], ['left', { x: -1, y: 0.4, z: 0 }, -1, 0], ['above', { x: -1, y: 0, z: 0.4 }, 0, -1], ['below', { x: -1, y: 0, z: -0.4 }, 0, 1]].forEach(function (c) {
  clear(); R.drawHoloTarget(ctx, cam, V.addScaled(cam.eye, V.norm(c[1]), 50), 'X', null, '#fff', W, HT);
  const a = arrow();
  check('behind her and ' + (c[2] ? 'to the ' + c[0] : c[0]) + ', it points that way', !!a && a.x * c[2] + a.y * c[3] > 0.999, a && a.x.toFixed(2) + ', ' + a.y.toFixed(2));
});

console.log('--- the queue that places them ---');
clear();
R.queueHoloTarget(V.addScaled(cam.eye, V.norm({ x: -1, y: -0.4, z: 0 }), 50), 'Threshold Dock', '50 km', '#7dffb0');
R.drawHoloTargets(ctx, cam, W, HT, [], []);
check('a target behind her comes through it the same', !!arrow() && arrow().x > 0.999);

console.log('--- her own nose, looked away from ---');
const nose = { ahead: [0, 0], behind: [0, 0] };
for (let i = 0; i < N; i++) {
  const f = all(i);
  if (Math.abs(f.z) > 0.98) continue;                       // straight up or down has no ladder
  const c2 = new R.Camera(), s2 = frame(f, Z);
  c2.buildCockpit(ship, W, HT); clear();
  R.drawAttitudeLadder(ctx, c2, s2, Z, W, HT);
  const a = arrow();
  if (!a) continue;
  const k = V.dot(f, c2.f) > 0 ? nose.ahead : nose.behind;
  k[1]++; if (nearer(c2, a, V.norm(f))) k[0]++;
}
check('the pointer leads back to it, off to the side', nose.ahead[1] > 50 && nose.ahead[0] === nose.ahead[1], nose.ahead.join(' of '));
check('and from behind her shoulder', nose.behind[1] > 250 && nose.behind[0] === nose.behind[1], nose.behind.join(' of '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
