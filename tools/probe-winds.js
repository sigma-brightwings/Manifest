/* probe-winds.js - the wind belts in the picture (2026-11-22).
 *
 * Rides with the ground: the camera turns with the world, so continents
 * stay put and only the weather moves. Six shots 20 minutes apart from
 * three radii over the morning side of a tilted terran or ocean world, then
 * one over the pole. Writes winds-0..5.png; a contact sheet is made after.
 *
 * Set directly, and said so: the ship's position, attitude and the clock.
 *
 *     node tools/electron-probe.cjs tools/probe-winds.js "<outdir>"
 */
const G = window.Game, Sim = window.Sim, V = window.V, W = window.Weather, GLW = window.GLWorld;
G.title = null; G.tutorial = null; G.menu = null; G.paused = true; G.panel = 0;
const out = [];
const b = G.sys.bodies.find(x => x.name === 'Mirven III') || G.sys.bodies.find(x => x.type === 'terran');
function rot(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), kd = V.dot(k, v);
  return { x: v.x * c + (k.y * v.z - k.z * v.y) * s + k.x * kd * (1 - c),
           y: v.y * c + (k.z * v.x - k.x * v.z) * s + k.y * kd * (1 - c),
           z: v.z * c + (k.x * v.y - k.y * v.x) * s + k.z * kd * (1 - c) };
}
const t0 = G.t;
const sp0 = GLW.spinOf(b, t0), k = sp0.ax;
const bs0 = Sim.bodyState(b, G.sys, t0);
const sun0 = V.norm(V.sub(Sim.bodyPosition(G.sys.root, G.sys, t0), bs0.pos));
const eq = V.norm(V.sub(sun0, V.scale(k, V.dot(sun0, k))));
/* 35 degrees north, a little toward morning, in the body frame. */
const view0 = V.norm(V.add(V.add(V.scale(eq, 0.75), V.scale(k, 0.55)), V.scale(V.cross(k, eq), -0.25)));
const nbf = rot(view0, k, -sp0.phase);
out.push(b.name + ' ' + b.type + ' day ' + (b.rotation.period / 3600).toFixed(1) + ' h, flow cycle ' +
         (W.K.FLOW_SPAN / Math.abs(sp0.windRate) / 60).toFixed(0) + ' min');
async function at(t, tag, dirBody) {
  G.t = t;
  const sp = GLW.spinOf(b, t), bs = Sim.bodyState(b, G.sys, t);
  const n = V.norm(rot(dirBody, k, sp.phase));
  G.ship.docked = null; G.ship.landed = false; G.ship.crashed = false;
  G.ship.pos = V.add(bs.pos, V.scale(n, b.radius * 3.0));
  G.ship.vel = bs.vel;
  const fwd = V.scale(n, -1);
  /* Up on screen is the world's north: the arrow the eye reads. */
  const right = V.norm(V.cross(fwd, k));
  G.ship.fwd = fwd; G.ship.right = right; G.ship.up = V.norm(V.cross(right, fwd));
  G.viewMode = 'cockpit';
  await wait(700);
  await shot(tag);
}
const STEP = 1800;
for (let i = 0; i < 6; i++) await at(t0 + i * STEP, 'winds-' + i, nbf);
await wait(400);
await at(t0, 'winds-pole', rot(V.norm(V.add(V.scale(k, 0.9), V.scale(eq, 0.45))), k, -sp0.phase));
out.push('frames ' + STEP / 60 + ' min apart');
/* And the storms themselves: straight down on the strongest of each kind
 * alive now (searching ahead if none is), from two radii. */
async function storm(kind, tag) {
  for (let j = 0; j < 400; j++) {
    const t = t0 + j * 1200, sp = GLW.spinOf(b, t), bs = Sim.bodyState(b, G.sys, t);
    const sunD = V.norm(V.sub(Sim.bodyPosition(G.sys.root, G.sys, t), bs.pos));
    /* Strong enough, and in daylight, or there is nothing to see. */
    const cs = sp.cyclones.filter(c => c.kind === kind && Math.abs(c.twist) > (kind === 'mid' ? 1.6 : 2.5) &&
                                       V.dot(V.norm(rot(c.c, k, sp.phase)), sunD) > 0.35);
    if (!cs.length) continue;
    const c = cs.sort((p, q) => Math.abs(q.twist) - Math.abs(p.twist))[0];
    G.t = t;
    const n = V.norm(rot(c.c, k, sp.phase));
    G.ship.pos = V.add(bs.pos, V.scale(n, b.radius * (kind === 'mid' ? 2.0 : 1.5)));
    G.ship.vel = bs.vel;
    const fwd = V.scale(n, -1), right = V.norm(V.cross(fwd, k));
    G.ship.fwd = fwd; G.ship.right = right; G.ship.up = V.norm(V.cross(right, fwd));
    await wait(700);
    await shot(tag);
    out.push(tag + ': ' + kind + ' at lat ' + (Math.asin(V.dot(c.c, k)) * 180 / Math.PI).toFixed(0) +
             ', twist ' + c.twist.toFixed(2) + ', life ' + c.life.toFixed(2) + ', lit ' + (V.dot(n, V.norm(V.sub(Sim.bodyPosition(G.sys.root, G.sys, t), bs.pos))) > 0));
    return;
  }
  out.push(tag + ': none strong enough found');
}
await storm('mid', 'storm-mid');
await storm('tropical', 'storm-trop');
G.t = t0;
return out.join('\n') + '\nfps ' + Math.round(G.fps);
