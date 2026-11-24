/* probe-lapse.js - a time-lapse of a world's weather (2026-11-22).
 *
 * Rides with the ground (the camera turns with the world, so continents
 * stay put and only weather and daylight move) and shoots LAPSE_N frames
 * LAPSE_STEP seconds apart. Make the loop with tools/make-gif.cjs.
 *
 * Set directly, and said so: the ship's position, attitude and the clock.
 *
 *     node tools/electron-probe.cjs tools/probe-lapse.js "<outdir>"
 */
const G = window.Game, Sim = window.Sim, V = window.V, W = window.Weather, GLW = window.GLWorld;
G.title = null; G.tutorial = null; G.menu = null; G.paused = true; G.panel = 0;
const N = 40, STEP = 600, out = [];
const b = G.sys.bodies.find(x => x.name === 'Mirven III') || G.sys.bodies.find(x => x.type === 'terran');
function rot(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), kd = V.dot(k, v);
  return { x: v.x * c + (k.y * v.z - k.z * v.y) * s + k.x * kd * (1 - c),
           y: v.y * c + (k.z * v.x - k.x * v.z) * s + k.y * kd * (1 - c),
           z: v.z * c + (k.x * v.y - k.y * v.x) * s + k.z * kd * (1 - c) };
}
/* Start where a cyclone is alive on the day side in the north, if one
 * comes within a day; the view is over 40N, centred on it. */
let t0 = G.t, view = null;
const k = GLW.spinOf(b, t0).ax;
for (let j = 0; j < 120 && !view; j++) {
  const t = G.t + j * 900, sp = GLW.spinOf(b, t), bs = Sim.bodyState(b, G.sys, t);
  const sun = V.norm(V.sub(Sim.bodyPosition(G.sys.root, G.sys, t), bs.pos));
  const c = sp.cyclones.find(q => q.kind === 'mid' && q.life < 0.35 && V.dot(q.c, k) > 0.5 &&
                                  V.dot(V.norm(rot(q.c, k, sp.phase)), sun) > 0.55);
  if (c) { t0 = t; view = c.c; out.push('a young northern cyclone at life ' + c.life.toFixed(2)); }
}
if (!view) {
  const sp = GLW.spinOf(b, t0), bs = Sim.bodyState(b, G.sys, t0);
  const sun = V.norm(V.sub(Sim.bodyPosition(G.sys.root, G.sys, t0), bs.pos));
  view = rot(V.norm(V.add(V.scale(sun, 0.8), V.scale(k, 0.6))), k, -sp.phase);
  out.push('no cyclone found; plain view');
}
for (let i = 0; i < N; i++) {
  const t = t0 + i * STEP;
  G.t = t;
  const sp = GLW.spinOf(b, t), bs = Sim.bodyState(b, G.sys, t);
  const n = V.norm(rot(view, k, sp.phase));
  G.ship.docked = null; G.ship.landed = false; G.ship.crashed = false;
  G.ship.pos = V.add(bs.pos, V.scale(n, b.radius * 2.6));
  G.ship.vel = bs.vel;
  const fwd = V.scale(n, -1), right = V.norm(V.cross(fwd, k));
  G.ship.fwd = fwd; G.ship.right = right; G.ship.up = V.norm(V.cross(right, fwd));
  G.viewMode = 'cockpit';
  await wait(i === 0 ? 1500 : 450);
  await shot('lapse-' + i);
}
await wait(600);
G.t = t0;
out.push(b.name + ': ' + N + ' frames, ' + STEP / 60 + ' min apart (' + (N * STEP / 3600).toFixed(1) + ' h)');
return out.join('\n') + '\nfps ' + Math.round(G.fps);
