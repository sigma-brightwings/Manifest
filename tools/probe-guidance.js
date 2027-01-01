/* probe-guidance.js - the three new seekers on the yard's BUY shelf
 * (2026-11-23). Finds the docked port's development, moves the ship to a
 * port developed enough for the Osprey if this one is not, opens BUY and
 * scrolls until the missile rows are on screen.
 *
 *     node tools/electron-probe.cjs tools/probe-guidance.js "<outdir>"
 */
const G = window.Game, C = window.Combat;
G.title = null; G.tutorial = null; G.menu = null; G.paused = true;
const out = [];
const ports = G.sys.ports || [];
let port = ports.find(p => p.id === G.ship.docked) || ports[0];
out.push('docked at ' + (port && port.name) + ', dev ' + C.effectiveDev(G, port).toFixed(2));
const rich = ports.filter(p => !C.fleetPort(p) && C.effectiveDev(G, p) >= 0.65 && p.market && /shipyard|industrial|capital/.test(p.market.role || ''))[0] ||
             ports.filter(p => C.effectiveDev(G, p) >= 0.65)[0];
/* Only move if this port can't show the Osprey: setting `docked` by hand
 * is an unannounced arrival, which the port logs as a fugitive. */
if (C.effectiveDev(G, port) < 0.65 && rich && rich !== port) { G.ship.docked = rich.id; port = rich; out.push('moved to ' + rich.name + ', dev ' + C.effectiveDev(G, rich).toFixed(2)); }
G.ship.credits = 50000;
['starling', 'goshawk', 'osprey', 'hawk'].forEach(k => out.push(k + ' on the shelf: ' + C.missileSoldAt(G, port, C.MISSILES[k])));
/* (2026-12-31: the yard is a window of its own, opened as B opens it; it was the lower half of the F5 page, set with G.panel = 4.) */
G.openYard('buy');
/* Consumables are drawn first on BUY, so the seekers are at the top. */
for (const sc of [0]) {
  G.yardScroll = sc;
  await wait(700);
  await shot('yard-buy-' + sc);
}
return out.join('\n');
