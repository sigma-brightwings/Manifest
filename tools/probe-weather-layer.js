/* probe-weather-layer.js - the scanner's live WEATHER layer and its forecast
 * (2026-11-22, Astra: "weather data should be shown in the planetary scan
 * view"). Fits an Atmospheric sounder (grade 2: forecasts 6 h), finds the
 * nearest terran or ocean world with a climate and a cyclone up, opens the
 * scanner, and presses W the way a player does (a keydown on the window),
 * so the probe also says whether the key reaches the scanner rather than
 * the flight controls. Then: live, flat; the forecast at +6 h; a globe; a
 * pin on a storm for the readout.
 *
 * Set directly, and said so: the fit (slot map), the clock, the target.
 *
 *     node tools/electron-probe.cjs tools/probe-weather-layer.js "<outdir>"
 */
const G = window.Game, Sv = window.Survey, W = window.Weather, C = window.Combat, GLW = window.GLWorld;
G.title = null; G.tutorial = null; G.menu = null; G.paused = true;
const out = [];
const keys = C.slotKeys(G.ship), uk = keys.find(k => /util/.test(k));
G.ship.fit = G.ship.fit || {};
G.ship.fit[uk] = 'metII';
out.push('fitted ' + uk + ' -> sounderLevel ' + C.sounderLevel(G.ship) + ', forecasts ' + Sv.skyAhead(G.ship) + ' h');
const stars = G.galaxy.stars.slice().sort((a, b) => window.Galaxy.distance3(a, G.here) - window.Galaxy.distance3(b, G.here));
let world = null;
for (const st of stars.slice(0, 40)) {
  if (st.id !== G.here.id) G.enterSystem(st, { fresh: true });
  world = G.sys.bodies.find(b => b.kind === 'planet' && (b.type === 'ocean' || b.type === 'terran') && W.climateOn(b));
  if (world) break;
}
if (!world) return 'no terran or ocean world with a climate found';
/* An hour with a tropical cyclone up if this world breeds them, else any. */
let t = G.t, best = -1;
for (let k = 0; k < 400; k++) {
  const tt = G.t + k * 5 * 3600, cy = GLW.spinOf(world, tt).cyclones || [];
  const score = cy.filter(c => c.kind === 'tropical').length * 10 + cy.length;
  if (score > best) { best = score; t = tt; }
}
G.t = t;
const cys = GLW.spinOf(world, t).cyclones || [];
out.push('world ' + world.name + ' (' + world.type + '), ' + cys.length + ' cyclones up: ' +
         cys.map(c => c.kind + ' ' + c.id).join(', '));
G.navTarget = { kind: 'body', id: world.id };
G.panel = G.modeIndex ? G.modeIndex('scanner') : 11;
G.cursor.active = false;
G.scanUI = { layer: 'res', filter: 0, lines: false, style: 0, sweep: 0, zoom: 0, base: 1 };
await wait(600);
window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', bubbles: true }));
await wait(100);
window.dispatchEvent(new KeyboardEvent('keyup', { key: 'w', code: 'KeyW', bubbles: true }));
out.push('W pressed -> layer ' + G.scanUI.layer + (G.scanUI.layer === 'wx' ? '' : '  (KEY DID NOT REACH THE SCANNER)'));
G.scanUI.layer = 'wx';
const t0 = performance.now(); const m = Sv.skyNow(world, G.sys, G.t); const t1 = performance.now();
out.push('a map in the game: ' + (t1 - t0).toFixed(0) + ' ms (first, climate built)');
await wait(2500);
await shot('weather-live');
window.dispatchEvent(new KeyboardEvent('keydown', { key: ']', code: 'BracketRight', bubbles: true }));
await wait(100);
out.push('] pressed -> ahead ' + G.scanUI.ahead);
G.scanUI.ahead = 6;
await wait(2500);
await shot('weather-plus6');
G.scanUI.ahead = 0; G.scanUI.globe = true;
await wait(2500);
await shot('weather-globe');
G.scanUI.globe = false;
/* A pin on the strongest storm cell. */
let bi = 0, bs = -1;
for (let i = 0; i < m.storm.length; i++) if (m.storm[i] > bs) { bs = m.storm[i]; bi = i; }
const la = Math.floor(bi / Sv.SKY_LON) * Sv.SKY_STEP, lo = (bi % Sv.SKY_LON) * Sv.SKY_STEP;
G.scanUI.pin = { key: (G.here.id || 'sys') + ':' + world.id, cell: la * Sv.LON_BINS + lo };
await wait(1500);
await shot('weather-pin');
return out.join('\n') + '\nfps ' + Math.round(G.fps);
