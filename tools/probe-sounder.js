/* probe-sounder.js - the weather sounder on the scanner (met data slice 2,
 * 2026-11-22). Fits an Atmospheric sounder (grade 2) into a utility slot
 * the yard's way (the ship's slot map), finds the nearest tilted world with
 * a climate, and records it: polar orbits through Survey.step in the middle
 * of two seasons - the northern summer and the southern - so the map shows
 * a record that spans half a year. Then opens the planetary scanner on its
 * CLIMATE layer, flat and as a globe, with the surface under it, and pins a
 * cell in the rain belt for the readout.
 *
 * Set directly, and said so: the fit (slot map), the ship's position along
 * the computed orbit (as probe-digs does), the clock, the scanner's view.
 *
 *     node tools/electron-probe.cjs tools/probe-sounder.js "<outdir>"
 */
const G = window.Game, Sim = window.Sim, V = window.V, Sv = window.Survey, W = window.Weather, C = window.Combat;
G.title = null; G.tutorial = null; G.menu = null; G.paused = true;
const out = [];
/* Fit it: the first utility slot, emptied first. */
const keys = C.slotKeys(G.ship), uk = keys.find(k => /util/.test(k));
G.ship.fit = G.ship.fit || {};
G.ship.fit[uk] = 'metII';
out.push('fitted ' + uk + ' -> sounderLevel ' + C.sounderLevel(G.ship) + ', gravLevel ' + C.gravLevel(G.ship));
/* A tilted world with a climate, near the start. */
const stars = G.galaxy.stars.slice().sort((a, b) => window.Galaxy.distance3(a, G.here) - window.Galaxy.distance3(b, G.here));
let world = null;
for (const st of stars.slice(0, 40)) {
  if (st.id !== G.here.id) G.enterSystem(st, { fresh: true });
  world = G.sys.bodies.find(b => b.kind === 'planet' && W.climateOn(b) && W.obliquity(b, G.sys) > 0.3 && b.orbit);
  if (world) break;
}
if (!world) return 'no tilted world with a climate found';
out.push('world ' + world.name + ' (' + world.type + '), tilt ' + (W.obliquity(world, G.sys) * 57.3).toFixed(1) + ' deg');
const P = world.orbit.period, fr = Sv.spinFrame(world, 0), n = fr.n, e1 = fr.e1;
const e2 = { x: n.y * e1.z - n.z * e1.y, y: n.z * e1.x - n.x * e1.z, z: n.x * e1.y - n.y * e1.x };
const inc = 86 * Math.PI / 180;
const q = { x: e2.x * Math.cos(inc) + n.x * Math.sin(inc), y: e2.y * Math.cos(inc) + n.y * Math.sin(inc), z: e2.z * Math.cos(inc) + n.z * Math.sin(inc) };
const r = world.radius * 1.4, mu = 6.6743e-20 * world.mass, om = Math.sqrt(mu / (r * r * r));
G.ship.docked = null; G.ship.landed = false; G.ship.crashed = false;
const said = [];
for (const season of [0, 2]) {
  let mid = null;
  for (let k = 0; k < 96 && mid === null; k++) { const tt = k * P / 96; if (W.seasonOf(world, G.sys, tt) === season) mid = tt + P / 40; }
  const dt = 2 * Math.PI / om / 150, span = 30 * 3600;
  for (let tt = mid; tt < mid + span; tt += dt) {
    const bs = Sim.bodyState(world, G.sys, tt), a = om * (tt - mid), c = Math.cos(a), sn = Math.sin(a);
    G.ship.pos = V.add(bs.pos, { x: (e1.x * c + q.x * sn) * r, y: (e1.y * c + q.y * sn) * r, z: (e1.z * c + q.z * sn) * r });
    G.ship.vel = V.add(bs.vel, { x: (-e1.x * sn + q.x * c) * r * om, y: (-e1.y * sn + q.y * c) * r * om, z: (-e1.z * sn + q.z * c) * r * om });
    Sv.step(G, G.sys, tt, tt === mid ? 0 : dt).forEach(m => { if (/WEATHER/.test(m)) said.push(m); });
    G.t = tt;
  }
}
const recKey = (G.here.id || 'sys') + ':' + world.id, rec = G.surveys[recKey];
out.push('record: ' + [0, 1, 2, 3].map(s => Math.round(100 * (rec['covW' + s] || 0)) + '%').join(' / ') +
         ', union ' + Math.round(100 * rec.covW) + '%, span ' + Sv.metSpan(rec).toFixed(2) + ', grade ' + rec.gradeW);
out.push('messages: ' + said.length + (said.length ? ' - first "' + said[0] + '", last "' + said[said.length - 1] + '"' : ''));
G._surveyNow = recKey;
G.navTarget = { kind: 'body', id: world.id };
G.panel = G.modeIndex ? G.modeIndex('scanner') : 11;
G.cursor.active = false;
G.scanUI = { layer: 'clim', filter: 0, lines: false, style: 0, sweep: 1, zoom: 0, base: 1 };
await wait(2500);
await shot('sounder-climate-flat');
G.scanUI.globe = true; G.scanUI.base = 1;
await wait(2500);
await shot('sounder-climate-globe');
/* A pin in the rain belt's summer position, for the readout. */
G.scanUI.globe = false;
const la = Math.round(90 + 15), lo = 120;
G.scanUI.pin = { key: recKey, cell: la * Sv.LON_BINS + lo };
await wait(1500);
await shot('sounder-climate-pin');
return out.join('\n') + '\nfps ' + Math.round(G.fps);
