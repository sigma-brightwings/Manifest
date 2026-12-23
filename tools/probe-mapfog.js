/* probe-mapfog.js - for tools/electron-probe.cjs: the F2 orbit map with the
 * hull parked inside a cloud deck (2026-12-21). Astra: "launching from a
 * foggy planet causes this" - the murk's full-screen fill was drawn over the
 * whole chart. Shoots the cockpit (fog expected) and then F2 (none expected).
 *
 *     node tools/electron-probe.cjs tools/probe-mapfog.js "Claude outputs/mapfog"
 */
const G = window.Game, Sim = window.Sim, V = window.V, W = window.Weather;
G.title = null;
G.paused = true;
if (G.tutorial) G.tutorial.ended = true, G.tutorial.hidden = true;

const out = [];
let hit = null;
const stars = G.galaxy.stars.slice().sort((a, b) => window.Galaxy.distance3(a, G.here) - window.Galaxy.distance3(b, G.here));
for (const st of stars.slice(0, 40)) {
  if (st.id !== G.here.id) G.enterSystem(st, { fresh: true });
  for (const b of G.sys.bodies) {
    if (b.kind !== 'planet' || !b.atmosphere || !(b.atmosphere.cloud > 0.4)) continue;
    const bs = Sim.bodyState(b, G.sys, G.t);
    for (let k = 0; k < 400 && !hit; k++) {
      const ph = k * 2.399, z = 1 - 2 * ((k + 0.5) / 400), r = Math.sqrt(1 - z * z);
      const n = { x: Math.cos(ph) * r, y: Math.sin(ph) * r, z: z };
      const alt = b.atmosphere.top * (W.DECK_LO + 0.04);
      G.ship.docked = null; G.ship.landed = false; G.ship.crashed = false;
      G.ship.pos = V.add(bs.pos, V.scale(n, b.radius + alt));
      G.ship.vel = V.clone(bs.vel);
      const wx = W.aloft(G.ship, G.sys, G.t);
      if (wx && wx.inCloud > 0.6) hit = { b, wx };
    }
    if (hit) break;
  }
  if (hit) break;
}
if (!hit) return 'no cloud deck found';
out.push(hit.b.name + ' inCloud ' + hit.wx.inCloud.toFixed(2) + ' gloom ' + hit.wx.gloom.toFixed(2));
G.panel = 0; G.viewMode = 'cockpit';
await wait(1500);
await shot('mapfog-cockpit');
G.viewMode = 'orbit'; G.panel = 1;
await wait(1500);
await shot('mapfog-orbits');
return out.join('\n');
