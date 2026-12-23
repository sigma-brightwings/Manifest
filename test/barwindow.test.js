/* barwindow.test.js - the bar's window onto the planet (2026-12-22).
 *
 *     node test/barwindow.test.js
 *
 * Astra asked for a window in the bar "into open space, maybe set up so
 * the bar has a good view of the nearby planet below it", and picked an
 * angled bay over a glass floor. walk.js barView places it, viewQuads
 * builds it, panesFor hands its pane to main.js as the window, and
 * dressing.js keeps its sill solid, and viewSky turns the sky behind the
 * glass to the planet (2026-12-23). What can be checked without a screen:
 * it is there only when asked for (a station in orbit), it leans out and
 * DOWN (the planet is under the deck), its pane is a window and not a
 * plate, nobody stands in its sill, and it takes no draw - the same bar,
 * name, tables and all, with or without it. Whether the planet sits well
 * in the glass is a playtest.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
require(path.join(ROOT, 'src', 'dressing.js'));
require(path.join(ROOT, 'src', 'walk.js'));
const W = globalThis.Walk;

let pass = 0, fail = 0;
function ok(c, msg, extra) {
  if (c) { pass++; console.log('  ok   ' + msg + (extra ? '   ' + extra : '')); }
  else { fail++; console.log('  FAIL ' + msg + (extra ? '   ' + extra : '')); }
}
const SHIPS = [{ id: 'a', size: 'S', name: 'Talon', mine: true, current: true }];
function bar(p) { return p.rooms.filter(r => r.kind === 'bar')[0]; }

console.log('--- only where it is asked for ---');
const withV = [], without = [];
for (let i = 0; i < 16; i++) {
  withV.push(W.layout('port-' + i, { seed: 's' + (i % 4), ships: SHIPS, others: [], view: true }));
  without.push(W.layout('port-' + i, { seed: 's' + (i % 4), ships: SHIPS, others: [] }));
}
ok(withV.every(p => bar(p) && bar(p).view), 'a station in orbit has a window in its bar', withV.filter(p => bar(p).view).length + '/16');
ok(without.every(p => !bar(p).view), 'and no other deck does');
ok(without.every(p => !W.panesFor(p)), 'so a deck without one has no panes to draw');
const sea = W.layout('sea-1', { seed: 's', ships: SHIPS, others: [], view: true,
                                sea: { tube: 60, dome: 20, pads: [{ k: 0, large: false, mine: true }] } });
ok(!bar(sea) || !bar(sea).view, 'a sea platform keeps its own windows, and none in the bar');

console.log('--- the bay ---');
{
  const p = withV[0], b = bar(p), v = b.view;
  ok(v.x0 >= b.x0 && v.x1 <= b.x1 && v.x1 - v.x0 >= 2, "it is at least two metres wide, on the bar's own wall", (v.x1 - v.x0).toFixed(1) + ' m');
  ok(v.z === b.z1, 'on the far wall');
  const counter = p.items.filter(it => it.kind === 'bar')[0].counter;
  ok(v.x0 > counter[2] + 1, 'clear of the counter and its stools', (v.x0 - counter[2]).toFixed(1) + ' m');
  const doors = p.doors.filter(d => d.a === b.id || d.b === b.id);
  ok(doors.every(d => !(d.axis === 'z' && Math.abs(d.at - b.z1) < 0.01)), 'and not across a door');
  const panes = W.panesFor(p);
  ok(panes && panes.f.length >= 2, 'its pane is handed over as a window', panes ? panes.f.length + ' triangles' : 'none');
  /* Leaning out and down: the top on the wall, the foot out in the room. */
  const ys = panes.v.map(q => q[1]), zs = panes.v.map(q => q[2]);
  const top = panes.v.filter(q => q[1] === Math.max.apply(null, ys)), foot = panes.v.filter(q => q[1] === Math.min.apply(null, ys));
  ok(top.every(q => q[2] > foot[0][2]), 'its top leans back to the wall, its foot is out over the floor',
     'top z ' + top[0][2].toFixed(2) + ', foot z ' + foot[0][2].toFixed(2));
  const n = (function () {
    const a = panes.v[panes.f[0][0]], c1 = panes.v[panes.f[0][1]], c2 = panes.v[panes.f[0][2]];
    const u = [c1[0] - a[0], c1[1] - a[1], c1[2] - a[2]], w = [c2[0] - a[0], c2[1] - a[1], c2[2] - a[2]];
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const L = Math.hypot(x[0], x[1], x[2]); return [x[0] / L, x[1] / L, x[2] / L];
  })();
  /* The way out through the glass, away from the room: +z and down. */
  const outN = n[2] > 0 ? n : [-n[0], -n[1], -n[2]];
  ok(outN[1] < -0.2 && outN[2] > 0.5, 'it faces out and down', 'out ' + outN.map(x => x.toFixed(2)).join(', '));
  ok(Math.min.apply(null, ys) < 0.2 && Math.max.apply(null, ys) < b.y1, 'from the floor up to under the ceiling',
     Math.min.apply(null, ys).toFixed(2) + ' to ' + Math.max.apply(null, ys).toFixed(2) + ' m');
  /* THE POINT OF IT: how far down you can see through it. From the nearest
   * standable spot in front of it, at standing eye height, to the lowest
   * edge of the glass. The planet's top edge is 77 degrees below level from
   * a typical station (26 degrees across), 71 from a big one (38). */
  let zNear = null;
  for (let z = v.z - v.out; z > v.z - v.out - 1; z -= 0.01) if (W.standable(p, (v.x0 + v.x1) / 2, z)) { zNear = z; break; }
  const footZ = foot[0][2], footY = foot[0][1];
  const down = Math.atan2(W.EYE - footY, footZ - zNear) * 180 / Math.PI;
  ok(zNear !== null && down >= 77, 'from up against it you can see 77 degrees down, past a typical planet\'s limb',
     down.toFixed(1) + ' degrees');
  ok(zs.every(z => z <= b.z1 && z >= b.z1 - 1), 'inside the room, within a metre of the wall');
  /* Not a plate in the deck's mesh: meshFor leaves the pane out, and
   * keeps the frame and the cheeks that close the bay against the wall. */
  const mesh = W.meshFor(p);
  const near = (q, r) => Math.abs(q[0] - r[0]) < 1e-6 && Math.abs(q[1] - r[1]) < 1e-6 && Math.abs(q[2] - r[2]) < 1e-6;
  const glassIn = mesh.f.some(f => f.every(i => panes.v.some(r => near(mesh.v[i], r))));
  ok(!glassIn, 'the glass is a window, not a plate in the deck');
  const cheek = [v.x0, v.top, v.z - 0.02];
  ok(mesh.v.some(q => near(q, cheek)), 'and the cheeks closing its ends are in the deck');
}

console.log('--- you stand at it, not in it ---');
{
  let bad = 0, checked = 0;
  withV.forEach(p => {
    const v = bar(p).view, zF = v.z - v.out;
    for (let x = v.x0 + 0.05; x < v.x1 - 0.05; x += 0.4) for (let z = zF - 0.25; z < v.z - 0.3; z += 0.1) {
      checked++;
      if (W.standable(p, x, z)) bad++;
    }
  });
  ok(checked > 0 && bad === 0, 'nowhere behind the glass is somewhere to stand', bad + ' of ' + checked);
}

console.log('--- it takes no draw ---');
{
  /* The same bar either way: its name, its seats where they were, and
   * every piece of its dressing with the window is one it has without
   * (all that goes are the wall ribs behind the glass). */
  let same = 0;
  const key = q => q.pts.map(pt => pt.map(x => x.toFixed(3)).join(',')).join(';');
  for (let i = 0; i < withV.length; i++) {
    const a = withV[i], b = without[i];
    const ka = a.dress[bar(a).id].map(key), kb = new Set(b.dress[bar(b).id].map(key));
    const seatsA = (a.seats || []).map(s => s.x.toFixed(2) + ',' + s.z.toFixed(2)).join('|');
    const seatsB = (b.seats || []).map(s => s.x.toFixed(2) + ',' + s.z.toFixed(2)).join('|');
    if (bar(a).name === bar(b).name && seatsA === seatsB && ka.every(k => kb.has(k)) && ka.length < kb.size + 1) same++;
  }
  ok(same === withV.length, 'the same bar either way, but for the ribs behind the glass', same + '/' + withV.length);
}


console.log('--- the sky behind the glass, turned to the planet (viewSky) ---');
{
  /* A station's up is its orbit normal (sim.js stationBasis), so the planet
   * is on the deck's horizon, round whichever way the berth faces. viewSky
   * turns the frame the world behind the glass is drawn in so the planet's
   * centre is out of the window and below it, its top edge VIEW_LIMB under
   * level. Checked on frames and planets thrown at random. */
  let s = 12345;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  const unit = () => { for (;;) { const a = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1], l = Math.hypot(a[0], a[1], a[2]); if (l > 0.1 && l < 1) return a.map(x => x / l); } };
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const o = q => ({ x: q[0], y: q[1], z: q[2] }), a3 = q => [q.x, q.y, q.z];
  const room = bar(withV[0]);
  let placed = 0, square = 0, least = 0, still = 0, N = 400;
  for (let i = 0; i < N; i++) {
    const up = unit(); let fw = cr(up, unit()); const l = Math.hypot(fw[0], fw[1], fw[2]); fw = fw.map(x => x / l);
    const right = cr(fw, up);                                   // right = fwd x up, as render.js has it
    const F = { pos: { x: 1, y: 2, z: 3 }, right: o(right), up: o(up), fwd: o(fw) };
    const to = unit(), angR = (2 + rnd() * 55) * Math.PI / 180;
    const S = W.viewSky(F, room, o(to.map(x => x * 5e4)), angR);
    const R = a3(S.right), U = a3(S.up), Fw = a3(S.fwd);
    /* Where the planet is in the turned frame's deck axes. */
    const dip = Math.asin(-dt(to, U)), side = Math.atan2(dt(to, R), dt(to, Fw));
    if (Math.abs(dip - (angR + W.VIEW_LIMB)) < 1e-6 && Math.abs(side) < 1e-6) placed++;
    if ([dt(R, R), dt(U, U), dt(Fw, Fw)].every(x => Math.abs(x - 1) < 1e-9) && Math.abs(dt(R, U)) < 1e-9 &&
        Math.abs(dt(U, Fw)) < 1e-9 && dt(cr(Fw, U), R) > 0.999999 && S.pos === F.pos) square++;
    /* The smallest turn: the axis it turns about is square to both the
     * planet and where it is put, so nothing turns about the planet. */
    const tgt = (function () { const d = angR + W.VIEW_LIMB; return [0, 1, 2].map(k => -up[k] * Math.sin(d) + fw[k] * Math.cos(d)); })();
    const turnedTgt = [0, 1, 2].map(k => -U[k] * Math.sin(angR + W.VIEW_LIMB) + Fw[k] * Math.cos(angR + W.VIEW_LIMB));
    const ang = Math.acos(Math.max(-1, Math.min(1, dt(tgt, to))));
    const turnOfRight = Math.acos(Math.max(-1, Math.min(1, dt(right, R))));
    if (dt(turnedTgt, to) > 0.999999 && turnOfRight <= ang + 1e-6) least++;
    /* Already there: nothing turns. */
    const S2 = W.viewSky(F, room, o(tgt), angR);
    if (dt(a3(S2.fwd), fw) > 0.999999 && dt(a3(S2.up), up) > 0.999999) still++;
  }
  ok(placed === N, "the planet's centre goes straight out of the window, its top edge " + Math.round(W.VIEW_LIMB * 180 / Math.PI) + ' degrees under level', placed + '/' + N);
  ok(square === N, 'the turned frame is still a frame, and stands where the deck does', square + '/' + N);
  ok(least === N, 'by the smallest turn that does it', least + '/' + N);
  ok(still === N, 'and no turn at all where the planet is there already', still + '/' + N);
  /* A planet filling more than the view goes no lower than straight down. */
  const F0 = { pos: { x: 0, y: 0, z: 0 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, fwd: { x: 0, y: 0, z: 1 } };
  const Sb = W.viewSky(F0, room, { x: 1, y: 0, z: 0 }, 1.5);
  ok(Math.abs(a3(Sb.up)[0] + 1) < 1e-9, 'a planet over 160 degrees across sits straight under the floor', 'up ' + a3(Sb.up).map(x => x.toFixed(2)).join(','));
  ok(W.viewSky(F0, { kind: 'bar' }, { x: 1, y: 0, z: 0 }, 0.2) === null, 'and a room without the window has no sky to turn');
}

console.log('\n' + pass + ' ok, ' + fail + ' FAIL');
if (fail) process.exit(1);
