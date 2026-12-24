/* probe-launchdeck.js — for tools/electron-probe.cjs: the Carrier's launch
 * deck, her stowage and her hoist, and the lift's panel (2026-12-22).
 *
 * Astra: "On the carrier, there is supposed to be an internal flight deck
 * with 2 berths which carry the ship down an elevator and into the ship
 * interior for storage", and the walking lifts' panel to pick a deck and
 * a berth. test/launchdeck.test.js holds the numbers (flush at both ends,
 * inside her, walkable); this is the looking. Pictures:
 *
 *   ld-1-lift-panel      in her deck lift with its panel up
 *   ld-2-doorway         in her middle hangar bay, the doorway to port
 *   ld-3-gallery         on the gallery, looking forward over Berth 1
 *   ld-4-berth1-up       Berth 1's platform brought up, a Dart on it
 *   ld-5-hoist-panel     at the hoist, its panel up
 *   ld-6-stowage         down in stowage, looking aft under Berth 2
 *   ld-7-berth2-down     Berth 2 down in stowage, a Mule on it
 *   ld-8-decks-tab       F5, the DECKS tab, on stowage
 *
 *     node tools/electron-probe.cjs tools/probe-launchdeck.js "Claude outputs\launchdeck"
 */
const G = window.Game, Sim = window.Sim, Combat = window.Combat, SD = window.ShipDeck;
G.title = null;
let yard = null;
const stars = G.galaxy.stars.slice().sort((a, b) =>
  window.Galaxy.distance3(a, G.here) - window.Galaxy.distance3(b, G.here));
for (const st of stars.slice(0, 80)) {
  if (st.id !== G.here.id) G.enterSystem(st, { fresh: true });
  for (const y of G.sys.bodies.filter(b => b.market && Combat.isShipyard(b) && !b.surface && !b.underground)) {
    Sim.dockShip(G.ship, y, G.sys, G.t);
    yard = y; break;
  }
  if (yard) break;
}
if (!yard) return 'FAIL: no yard within 80 stars';
const notes = [];
G.walk = null;
G.ship.hullId = 'carrier'; G.ship.dryMass = Combat.HULLS.carrier.dryMass; G.ship.turret = null;
G.ship._deck = null; G.ship._cockpit = null;
/* Two of your M hulls berthed at her port, for the berths to carry. */
G.fleet = [{ id: 'ld-dart', hullId: 'dart', name: 'Probe Dart', port: G.ship.docked },
           { id: 'ld-mule', hullId: 'mule', name: 'Probe Mule', port: G.ship.docked }];
G.panel = 0; G.viewMode = 'cockpit'; G.look.yaw = 0; G.look.pitch = 0;
async function shot2(name) {
  await shot(name);
  const w = G.walk;
  notes.push(name + ' deck=' + (w ? w.plan.deck : '-') + ' at=' + (w ? w.x.toFixed(1) + ',' + w.z.toFixed(1) : '-') + ' fps=' + Math.round(G.fps));
}
function put(dk, x, z, yaw, pitch) {
  const whole = G.walk.plan.ship || G.walk.plan;
  G.walk.plan = whole.decks[dk]; G.walk.deck = dk;
  G.walk.x = x; G.walk.z = z; G.walk.yaw = yaw; G.walk.pitch = pitch || 0;
}
await wait(800);
await key('o');
await wait(1500);
if (!G.walk || !G.walk.plan.ship) return 'FAIL: not on a deck';
const whole = G.walk.plan.ship, lb = whole.launch;
if (!lb) return 'FAIL: no launch deck';
/* The lift's panel, from the bridge. */
G.walk.x = -0.2; G.walk.z = (whole.carZ[0] + whole.carZ[1]) / 2;
const b = G.walk.plan.items.find(it => it.kind === 'liftbtn' && it.to === 'main');
G.walk.near = b;
await key('e');
await wait(400);
await shot2('ld-1-lift-panel');
await key('Enter');
for (let i = 0; i < 40 && G.walk.ride; i++) await wait(300);
await wait(600);
/* The doorway from the middle hangar bay. */
const dr = whole.doors.find(d => d.id === 'launch-door');
put('main', dr.wall[1] + 6, dr.zc, -Math.PI / 2, 0);
await wait(1500);
await shot2('ld-2-doorway');
/* On the gallery, looking forward over Berth 1. */
put('main', lb.hoist.x + 5, lb.gallery.z1 - 0.8, -0.35, -0.25);
await wait(1500);
await shot2('ld-3-gallery');
/* Berth 1 up, with the Dart on it. */
SD.berthSend(whole, 0, 0);
for (let i = 0; i < 60 && SD.berthState(whole, 0).t > 0; i++) await wait(300);
await wait(600);
await shot2('ld-4-berth1-up');
/* The hoist, its panel up. */
const post = whole.decks.main.items.find(it => it.kind === 'hoistbtn' && it.side === -1);
put('main', post.x + 0.6, post.z, -Math.PI / 2, 0);
G.walk.near = post;
await key('e');
await wait(400);
await shot2('ld-5-hoist-panel');
/* Pick Stowage, Berth 2, and ride. */
const k = G.liftPanel ? G.liftPanel.rows.findIndex(r => r.to === 'stowage' && r.side === -1) : -1;
if (k >= 0) { G.liftPanel.sel = k; await key('Enter'); }
for (let i = 0; i < 40 && G.walk.ride; i++) await wait(300);
await wait(800);
G.walk.pitch = 0.1;
await shot2('ld-6-stowage');
await wait(800);
G.walk.yaw = Math.PI - 0.3; G.walk.pitch = 0.05;
await wait(800);
await shot2('ld-7-berth2-down');
/* F5, the DECKS tab. */
await key('F5');
G.shipTab = 'decks';
await wait(800);
await shot2('ld-8-decks-tab');
G.fleet = [];
return notes.join('\n');
