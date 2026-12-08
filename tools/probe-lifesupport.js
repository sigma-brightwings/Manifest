/* probe-lifesupport.js — for tools/electron-probe.cjs: life support
 * (2026-11-09). The service crawlspace on the S hulls - the hatch from the
 * cockpit, crouched in it, at its console, and back along it - then the
 * life support room on an M, from the passage, from its door, at its
 * console and across at its bottles; and on the first ship and the M, the
 * screens' mounts (the overhead from the seat and standing, the rear
 * screens). The M and the Bollard are bought at the first shipyard that
 * sells them within 25 stars; the Wren and the Lance, rarely sold near
 * the start, are swapped in under her (searching 60 stars for them ran
 * the probe out of time, 2026-11-09).
 *
 *     node tools/electron-probe.cjs tools/probe-lifesupport.js "Claude outputs\rooms-probe-ls"
 *
 * Set window.__lsOnly (a hull id, or 'S' / 'M' / 'L') before it runs to
 * photograph one; the default is the ship you start in, then a Dart, a
 * Wren, a Lance and a Bollard.
 */
const G = window.Game, Sim = window.Sim, Combat = window.Combat, SD = window.ShipDeck;
G.title = null;
const notes = [];
const stars = G.galaxy.stars.slice().sort((a, b) =>
  window.Galaxy.distance3(a, G.here) - window.Galaxy.distance3(b, G.here));
async function buy(id) {
  if (G.ship.hullId === id) return true;
  for (const st of stars.slice(0, 25)) {
    if (st.id !== G.here.id) G.enterSystem(st, { fresh: true });
    for (const y of G.sys.bodies.filter(b => b.market && Combat.isShipyard(b) && !b.surface && !b.underground)) {
      Sim.dockShip(G.ship, y, G.sys, G.t);
      G.ship.credits = 9000000;
      const r = Combat.buyHull(G, id, false);
      if (r.ok) return true;
    }
  }
  return false;
}
async function standUp() {
  G.walk = null;
  G.panel = 0; G.viewMode = 'cockpit';
  G.look.yaw = 0; G.look.pitch = 0;
  await wait(1500);
  await key('o');
  await wait(1200);
  return !!G.walk;
}
async function at(x, z, yaw, pitch, name, crouch) {
  /* main.js derives keys.crouch from these on a key event only, so both. */
  G.keys.crouchCtrl = !!crouch; G.keys.crouch = !!crouch;
  G.walk.x = x; G.walk.z = z; G.walk.yaw = yaw; G.walk.pitch = pitch;
  if (crouch) G.walk.crouch = 1;
  await wait(1800);
  await shot(name);
  const w = G.walk;
  notes.push(name + ' near=' + (w.near ? w.near.kind + ' "' + w.near.label + '"' : '-') + ' crouch=' + (w.crouch || 0).toFixed(2) +
             ' eye=' + (typeof w.bodyEye === 'number' ? w.bodyEye.toFixed(2) : '?') + ' dy=' + (w.dy || 0).toFixed(2) + ' low=' + !!w.low +
             ' at ' + w.x.toFixed(2) + ',' + w.z.toFixed(2));
}
function roomOf(p, id) { return p.rooms.find(r => r.id === id); }

async function crawl(tag) {
  const p = G.walk.plan, L = p.life;
  if (!L || !L.crawl) { notes.push(tag + ': no crawlspace'); return; }
  const s = L.side, h = SD.doorById(p, 'lifesupport'), bay = roomOf(p, L.room), con = L.console;
  const ck = p.rooms.find(r => r.kind === 'cockpit');
  /* Standing in the cockpit aft of the seat, looking at the hatch. */
  await at(-s * 0.25, h.zc + 0.25, s * Math.PI / 2 - s * 0.2, -0.3, 'ls-' + tag + '-1-hatch');
  /* Closer, crouched at its mouth, the doors open. */
  await at(s * (ck.x1 - 0.45), h.zc, s * Math.PI / 2, -0.2, 'ls-' + tag + '-2-hatch-crouched', true);
  /* In the hatch, crouched, looking aft along the crawlspace. */
  await at(s * (L.hatch.xIn + 0.25), h.zc, Math.PI, -0.1, 'ls-' + tag + '-3-crawl-aft', true);
  /* At the console. */
  await at(con.x, con.counter[3] + 0.45, Math.PI, -0.35, 'ls-' + tag + '-4-console', true);
  /* From the console end, looking forward along it. */
  await at((bay.x0 + bay.x1) / 2 - s * 0.1, bay.z0 + 0.75, 0.15 * s, 0.0, 'ls-' + tag + '-5-crawl-fwd', true);
  /* Out again, and the hatch from the cockpit behind you. */
  await at(-s * 0.3, h.zc - 0.1, s * Math.PI / 2, -0.1, 'ls-' + tag + '-6-hatch-shut');
  G.keys.crouchCtrl = false; G.keys.crouch = false;
}
async function room(tag) {
  const p0 = G.walk.plan, whole = p0.ship || p0, L = whole.life;
  if (!L || L.crawl) { notes.push(tag + ': no room'); return; }
  /* On a decked hull it is on the main deck; this probe only walks a hull
   * without decks. */
  const r = roomOf(whole, L.room), d = SD.doorById(whole, 'lifesupport'), con = L.console;
  await at(-0.3, d.zc + 0.6, Math.PI / 2 + 0.5, -0.05, 'ls-' + tag + '-1-passage');
  await at(r.x0 + 0.45, r.z1 - 0.35, Math.PI - 0.35, -0.1, 'ls-' + tag + '-2-room');
  await at(con.x, con.counter[3] + 0.5, Math.PI, -0.3, 'ls-' + tag + '-3-console');
  await at(r.x0 + 0.4, (r.z0 + r.z1) / 2 + 0.2, Math.PI / 2 - 0.25, 0.15, 'ls-' + tag + '-4-scrubbers-tanks');
  await at(r.x1 - 0.85, r.z0 + 1.0, -Math.PI / 2 + 0.4, 0.35, 'ls-' + tag + '-5-duct');
}

/* THE SCREENS' MOUNTS (2026-11-09): the overhead screen from the seat,
 * then standing beside the seat looking up at it and back at the rear
 * screens. */
async function mounts(tag) {
  G.walk = null; G.panel = 0; G.viewMode = 'cockpit';
  G.look.yaw = Math.PI / 2 - 0.15; G.look.pitch = 0.35;
  await wait(2500);
  await shot('ls-' + tag + '-m1-overhead-seated');
  G.look.yaw = 0; G.look.pitch = 0;
  if (!(await standUp())) { notes.push(tag + ': O did not stand you up'); return; }
  await at(0.35, -0.75, Math.PI / 2 - 0.5, 0.45, 'ls-' + tag + '-m2-overhead-standing');
  await at(0.15, -0.2, Math.PI * 0.82, -0.05, 'ls-' + tag + '-m3-rear-right');
  await at(-0.15, -0.2, -Math.PI * 0.82, -0.05, 'ls-' + tag + '-m4-rear-left');
}

const only = window.__lsOnly || '';
const want = only ? [only] : [G.ship.hullId, 'dart', 'wren', 'fighter', 'bollard'];
const done = [];
for (const id0 of want) {
  const id = (id0 === 'S' || id0 === 'M' || id0 === 'L') ?
    Object.keys(Combat.HULLS).find(k => Combat.HULLS[k].size === id0 && !Combat.HULLS[k].orderOnly) : id0;
  /* Not sold near here (the Wren and the Lance, often): the hull swapped
   * under her instead - this probe only walks her, it does not fly her. */
  if (!((id === 'wren' || id === 'fighter') ? false : await buy(id))) {
    if (!Combat.HULLS[id]) { notes.push(id + ': no such hull'); continue; }
    G.ship.hullId = id; G.ship.bornId = 'probe-ls|' + id;
    notes.push(id + ': hull swapped, not bought');
  }
  const size = Combat.HULLS[id].size;
  if (id === want[0] || size !== 'S') await mounts(id);
  if (!(await standUp())) { notes.push(id + ': O did not stand you up'); continue; }
  if (size === 'S') await crawl(id); else await room(id);
  done.push(id);
}
return 'did ' + done.join(', ') + ' / adapter ' + (window.GLWorld.adapter || '?') + '\n' + notes.join('\n');
