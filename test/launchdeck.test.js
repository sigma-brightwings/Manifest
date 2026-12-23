/* launchdeck.test.js — the Carrier's launch deck and stowage (2026-12-22).
 *
 *     node test/launchdeck.test.js
 *
 * Astra: "On the carrier, there is supposed to be an internal flight deck
 * with 2 berths which carry the ship down an elevator and into the ship
 * interior for storage. The idea is to be able to launch 2x M hulls at a
 * time." (shipdeck.js launchBay.) What it holds:
 *   - two berths, fore and aft of a gallery, each an elevator whose
 *     platform is FLUSH with the launch deck's floor at the top of its
 *     travel and with the stowage floor at the bottom, exactly, and gets
 *     there (berthStep) without overshooting either end;
 *   - the whole bay inside her plating (her hull fitter), and clear of
 *     every room of her other decks;
 *   - room for the M hulls: platforms at least 37 m long, and every M
 *     hull fitting one, the four widest folded or telescoped (STOW), at
 *     this length and at 270 m, under both deckheads; the fold cut at
 *     its hinge;
 *   - walking: in from the middle hangar bay, the gallery is floor, the
 *     wells never are, and the hoist's square only while the hoist is
 *     there;
 *   - the hoist's panel lists both decks once a berth, and riding it
 *     (booted headless) takes you down and up, the hoist ending flush at
 *     each deck, you on its floor facing the berth you picked; its being
 *     at the other deck fetches it first;
 *   - a berth's console sends its platform up and down in the running
 *     game, and the platform ends flush;
 *   - your fleet's M hulls berthed at her port stand on the berths
 *     (Render.berthCraft), at their own length, the wide ones folded.
 */
var H = require('./headless-boot.js');
var W = H.W, G = H.G, R = W.Render, Walk = W.Walk, Combat = W.Combat, SD = W.ShipDeck;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
var h = Combat.HULLS.carrier;
var shipObj = { hullId: 'carrier', bornId: 'carrier-1', dryMass: h.dryMass };
var d = R.shipInterior(shipObj), p = d.plan, lb = p.launch;

console.log('--- the berths ---');
check('the Carrier has a launch deck, two berths and a hoist', !!lb && lb.berths.length === 2 && !!lb.hoist);
if (!lb) { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(1); }
check('the stowage is a deck of her own, and the hoist stops at it and the launch deck',
      p.decks.stowage && p.deckY.stowage === lb.stowY && lb.hoist.stops.join() === 'main,stowage');
var flushBad = [];
lb.berths.forEach(function (b, i) {
  var s = SD.berthState(p, i);
  s.t = 0; s.want = 0;
  if (SD.berthTop(p, i) !== p.deckY.main) flushBad.push(b.name + ' up at ' + SD.berthTop(p, i) + ' not ' + p.deckY.main);
  s.t = 1; s.want = 1;
  if (SD.berthTop(p, i) !== p.deckY.stowage) flushBad.push(b.name + ' down at ' + SD.berthTop(p, i) + ' not ' + p.deckY.stowage);
});
check('each platform is flush with the launch deck at the top and the stowage floor at the bottom', !flushBad.length, flushBad.join('; '));
var travelBad = [];
lb.berths.forEach(function (b, i) {
  ['up', 'down'].forEach(function (way) {
    var s = SD.berthState(p, i);
    s.t = way === 'up' ? 1 : 0; s.want = s.t;
    var r = SD.berthSend(p, i, way === 'up' ? 0 : 1);
    if (!r.ok) { travelBad.push(b.name + ' ' + way + ' refused: ' + r.why); return; }
    var again = SD.berthSend(p, i, way === 'up' ? 0 : 1);
    if (again.ok) travelBad.push(b.name + ' took a second order while moving');
    var last = SD.berthTop(p, i), secs = 0, mono = true;
    while (SD.berthStep(p, 1 / 30) && secs < 120) {
      secs += 1 / 30;
      var y = SD.berthTop(p, i);
      if (way === 'up' ? y < last - 1e-9 : y > last + 1e-9) mono = false;
      if (y > p.deckY.main + 1e-9 || y < p.deckY.stowage - 1e-9) mono = false;
      last = y;
    }
    var end = SD.berthTop(p, i), want = way === 'up' ? p.deckY.main : p.deckY.stowage;
    if (end !== want) travelBad.push(b.name + ' ' + way + ' stopped at ' + end + ' not ' + want);
    if (!mono) travelBad.push(b.name + ' ' + way + ' went past an end or back');
    if (Math.abs(secs - SD.berthSecs(p, i)) > 0.2) travelBad.push(b.name + ' ' + way + ' took ' + secs.toFixed(1) + ' s');
  });
});
check('sent up or down, a platform rides there and stops exactly flush, never past either end', !travelBad.length, travelBad.join('; '));

console.log('--- in her ---');
var fit = R.hullFitter(shipObj), out = [];
var L = lb.spec, hall = lb.hall;
[L.x0 + 0.3, (L.x0 + L.x1) / 2, L.x1 - 0.3].forEach(function (x) {
  for (var z = hall.z0 + 0.3; z <= hall.z1 - 0.3; z += 3) {
    [lb.stowY - SD.PLATFORM_T + 0.05, lb.stowY + 0.3, lb.floorY, lb.ceilY - 0.3].forEach(function (y) {
      if (!fit.inside(x, y, z)) out.push([x.toFixed(1), y.toFixed(1), z.toFixed(1)].join(','));
    });
  }
});
check('the bay, stowage floor to launch deckhead, is inside her plating', !out.length, out.length + ' points out, e.g. ' + out.slice(0, 3).join(' | '));
var clash = [];
p.rooms.forEach(function (r) {
  if (r.kind === 'launch' || r.kind === 'stowage' || p.deckY[r.deck] === undefined) return;
  var y0 = p.deckY[r.deck], y1 = y0 + (r.y1 || 2.4);
  if (r.x1 > L.x0 && r.x0 < L.x1 + 0.16 && r.z1 > hall.z0 && r.z0 < hall.z1 && y1 > lb.stowY && y0 < lb.ceilY)
    clash.push(r.id + ' on ' + r.deck);
});
check('no room of her other decks stands in it', !clash.length, clash.slice(0, 4).join('; '));
var Mh = Object.keys(Combat.HULLS).filter(function (id) { return Combat.HULLS[id].size === 'M'; });
var b0 = lb.berths[0], pw = b0.x1 - b0.x0, pl = b0.z1 - b0.z0;
var clear = Math.min(L.drop - L.slab - 0.05, L.head - 1);
/* FOLDED (2026-12-23, ShipDeck.STOW). Astra, of the four M hulls too wide
 * for a 270 m Carrier's berths: "make the ones that don't fit like the
 * F35C or FA18 navy variant with folding or telescoping surfaces to fit
 * into the space of the M class berths." Every M hull, folded where she
 * folds, stands on a berth: no wider than STOW_W, and STOW_W no wider
 * than her berths at this length nor at 270 m (23.8 m, measured
 * 2026-12-22), no taller than either deckhead. */
var BERTH_270 = 23.8;
var tooBig = [], sizes = [];
Mh.forEach(function (id) {
  var st = R.berthMesh(id), z = st && st.size;
  if (!z) { tooBig.push(id + ' has no mesh'); return; }
  sizes.push(id + ' ' + z.w.toFixed(1));
  if (z.w > SD.STOW_W + 1e-6) tooBig.push(id + ' ' + z.w.toFixed(1) + ' m wide stowed');
  if (z.l > pl) tooBig.push(id + ' ' + z.l.toFixed(1) + ' m long');
  if (z.h > clear) tooBig.push(id + ' ' + z.h.toFixed(1) + ' m tall');
});
check('platforms 37 m long or more', pl >= 37, pw.toFixed(1) + ' x ' + pl.toFixed(1) + ' m');
check('every M hull, folded where she folds, fits a berth: no wider than STOW_W, no longer, under both deckheads',
      !tooBig.length, tooBig.join('; ') + (tooBig.length ? '' : '   ' + sizes.join(', ')));
check('...and STOW_W is no wider than her berths now (' + pw.toFixed(1) + ' m) or at 270 m (' + BERTH_270 + ' m)',
      SD.STOW_W <= pw && SD.STOW_W <= BERTH_270);
var foldBad = [];
Mh.forEach(function (id) {
  var plain = R.hullPreviewMesh(id, null), len = W.HullFit[id].len, minY = Infinity;
  plain.v.forEach(function (v) { if (v[1] < minY) minY = v[1]; });
  var m = { v: plain.v.map(function (v) { return [v[0] * len, (v[1] - minY) * len, v[2] * len]; }), f: plain.f, c: plain.c };
  var sum0 = m.v.reduce(function (a, v) { return a + v[0] * 3 + v[1] * 5 + v[2] * 7; }, 0), nf0 = m.f.length;
  var st = SD.stowMesh(m, id);
  var sum1 = m.v.reduce(function (a, v) { return a + v[0] * 3 + v[1] * 5 + v[2] * 7; }, 0);
  if (sum1 !== sum0 || m.f.length !== nf0) foldBad.push(id + ' touched the mesh it was given');
  if (!SD.STOW[id]) { if (st !== m) foldBad.push(id + ' changed, and needs no folding'); return; }
  if (st.f.length !== st.c.length) foldBad.push(id + ' ' + st.f.length + ' triangles, ' + st.c.length + ' colours');
  if (st.v.length > m.v.length * 1.2 || st.f.length > m.f.length * 1.2) foldBad.push(id + ' grew to ' + st.f.length + ' triangles from ' + m.f.length);
  var a = SD.meshSize(m), z = SD.meshSize(st);
  if (Math.abs(z.l - a.l) > 0.05) foldBad.push(id + ' length ' + a.l.toFixed(1) + ' -> ' + z.l.toFixed(1));
  if (z.w >= a.w - 1) foldBad.push(id + ' only ' + a.w.toFixed(1) + ' -> ' + z.w.toFixed(1) + ' m');
});
check('only the four that need it fold; each narrower, as long as she was, one colour a triangle, not much heavier, her model untouched',
      !foldBad.length && Object.keys(SD.STOW).length === 4, foldBad.join('; '));
var cutBad = [];
(function () {
  /* A square 10 m across, split by a hinge at 3: folded 90 degrees, what
   * was outboard of the hinge stands straight up over it, and nothing
   * inboard moves. */
  var sq = { v: [[-5, 0, -5], [5, 0, -5], [5, 0, 5], [-5, 0, 5]], f: [[0, 1, 2], [0, 2, 3]], c: ['#a', '#b'] };
  SD.STOW.__test = [{ at: 3, fold: 90 }];
  var st = SD.stowMesh(sq, '__test');
  delete SD.STOW.__test;
  var xs = st.v.map(function (v) { return Math.abs(v[0]); }), ys = st.v.map(function (v) { return v[1]; });
  if (Math.max.apply(null, xs) > 3 + 1e-9) cutBad.push('reaches x ' + Math.max.apply(null, xs).toFixed(2) + ', past the hinge');
  if (Math.abs(Math.max.apply(null, ys) - 2) > 1e-9) cutBad.push('stands ' + Math.max.apply(null, ys).toFixed(2) + ' m, not 2');
  st.f.forEach(function (t) {
    var cx = (st.v[t[0]][0] + st.v[t[1]][0] + st.v[t[2]][0]) / 3, cy = (st.v[t[0]][1] + st.v[t[1]][1] + st.v[t[2]][1]) / 3;
    if (Math.abs(cx) < 3 - 1e-9 && cy !== 0) cutBad.push('an inboard triangle moved');
  });
  if (st.f.length !== st.c.length) cutBad.push(st.f.length + ' triangles, ' + st.c.length + ' colours');
})();
check('a fold is cut at its hinge: inboard stays flat, outboard stands up over the hinge', !cutBad.length, cutBad.join('; '));

console.log('--- walking ---');
var mp = p.decks.main, st = p.decks.stowage, hz = lb.hoist;
var bay = p.rooms.filter(function (r) { return r.id === p.doors.filter(function (x) { return x.id === 'launch-door'; })[0].b; })[0];
var walkBad = [];
var dr = p.doors.filter(function (x) { return x.id === 'launch-door'; })[0];
for (var x = bay.x0 + 1; x > L.x0 + 1; x -= 0.1) if (!Walk.standable(mp, x, dr.zc)) walkBad.push('main ' + x.toFixed(1) + ',' + dr.zc);
check('in from the middle hangar bay through its port wall, across the gallery', !walkBad.length, walkBad.slice(0, 3).join(' '));
var wellBad = [];
lb.berths.forEach(function (b) {
  [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75], [0.1, 0.9]].forEach(function (f) {
    var x = b.x0 + (b.x1 - b.x0) * f[0], z = b.z0 + (b.z1 - b.z0) * f[1];
    if (Walk.standable(mp, x, z)) wellBad.push(b.name + ' ' + x.toFixed(1) + ',' + z.toFixed(1));
  });
});
check('the wells are never floor on the launch deck', !wellBad.length, wellBad.join('; '));
var lvp = p.live = p.live || {};
lvp.hoistY = p.deckY.main;
var hoistOk = Walk.standable(mp, hz.x, hz.z) && !Walk.standable(st, hz.x, hz.z);
lvp.hoistY = p.deckY.stowage;
hoistOk = hoistOk && !Walk.standable(mp, hz.x, hz.z) && Walk.standable(st, hz.x, hz.z);
lvp.hoistY = (p.deckY.main + p.deckY.stowage) / 2;
hoistOk = hoistOk && !Walk.standable(mp, hz.x, hz.z) && !Walk.standable(st, hz.x, hz.z);
lvp.hoistY = p.deckY.main;
check('the hoist\'s square is floor only on the deck the hoist is at', hoistOk);
check('stowage is floor under the wells, platform up or down', Walk.standable(st, (b0.x0 + b0.x1) / 2, (b0.z0 + b0.z1) / 2));
var rows = SD.hoistStops(p, 'main', 1);
check('the hoist\'s panel: both decks once a berth, the berth you stand by marked here',
      rows.length === 4 && rows.filter(function (r) { return r.here; }).length === 1 && rows[0].here && rows[0].side === 1 &&
      rows.some(function (r) { return r.to === 'stowage' && r.side === -1; }), rows.map(function (r) { return r.name + (r.here ? '*' : ''); }).join(' | '));

console.log('--- in the running game ---');
H.start('kawartha');
var s = G.ship;
G.walk = null; G.talk = null; G.eva = null; G.aboard = null; G.liftPanel = null;
s.hullId = 'carrier'; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null;
s.airlock = { side: 'in', ramp: 0, want: 0, hatch: 0, cycle: null };
H.frame();
var gp = R.shipInterior(s).plan;
gp.live = gp.live || {}; gp.live.hoistY = gp.deckY.main; gp.live.berths = null;
function onDeck(dk, x, z, yaw) {
  G.walk = Walk.start(gp.decks[dk]);
  G.walk.ship = true; G.walk.outside = false; G.walk.underway = true;
  G.walk.x = x; G.walk.z = z; G.walk.yaw = yaw || 0;
  H.frame();
}
function rideTo(row) {
  var m = G.liftPanel;
  if (!m) return 'no panel';
  var k = -1;
  m.rows.forEach(function (r, i) { if (r.to === row[0] && r.side === row[1]) k = i; });
  if (k < 0) return 'no row ' + row;
  m.sel = k;
  H.key('Enter');
  if (!G.walk.ride || G.walk.ride.kind !== 'hoist') return 'no hoist ride';
  var off = [];
  for (var f = 0; f < 3000 && G.walk.ride; f++) {
    H.frame(33);
    var y = gp.live.hoistY;
    if (y > gp.deckY.main + 1e-9 || y < gp.deckY.stowage - 1e-9) off.push(y);
  }
  if (G.walk.ride) return 'never arrived';
  if (off.length) return 'the hoist went past a deck: ' + off[0];
  return null;
}
var post = gp.decks.main.items.filter(function (it) { return it.kind === 'hoistbtn' && it.side === 1; })[0];
onDeck('main', post.x + 0.5, post.z, -Math.PI / 2);
G.walk.near = post;
H.key('e');
var e1 = G.liftPanel && G.liftPanel.hoist ? rideTo(['stowage', -1]) : 'E did not open the hoist panel';
check('from the launch deck\'s Berth 1 gate, the hoist takes you down to stowage', !e1, e1 || '');
check('...ending flush with the stowage floor, you on it, facing Berth 2',
      gp.live.hoistY === gp.deckY.stowage && G.walk.plan === gp.decks.stowage && Math.abs(G.walk.yaw - Math.PI) < 1e-9 &&
      G.walk.z < hz.z && Walk.standable(G.walk.plan, G.walk.x, G.walk.z),
      'y ' + gp.live.hoistY + ' deck ' + G.walk.plan.deck + ' at ' + G.walk.x.toFixed(2) + ',' + G.walk.z.toFixed(2));
/* Walk away, send it up empty, and call it back from stowage. */
gp.live.hoistY = gp.deckY.main;
var post2 = gp.decks.stowage.items.filter(function (it) { return it.kind === 'hoistbtn' && it.side === -1; })[0];
onDeck('stowage', post2.x + 0.5, post2.z, -Math.PI / 2);
G.walk.near = post2;
H.key('e');
var fetched = G.liftPanel && G.liftPanel.rows[G.liftPanel.sel].to === 'main';
var e2 = rideTo(['main', 1]);
check('called from stowage while it is up, it comes down for you first, then takes you up to Berth 1',
      fetched && !e2 && gp.live.hoistY === gp.deckY.main && G.walk.plan === gp.decks.main && G.walk.z > hz.z && G.walk.yaw === 0, e2 || '');
/* A berth's console, in the running game. */
var ctl = gp.decks.main.items.filter(function (it) { return it.kind === 'berthctl' && it.berth === 0; })[0];
onDeck('main', ctl.x, ctl.z - 0.7, 0);
G.walk.near = ctl;
H.key('e');
var st0 = SD.berthState(gp, 0);
var sent = st0.want === 0;
for (var f2 = 0; f2 < 30; f2++) H.frame(33);
G.walk.near = ctl;
H.key('e');
var held = st0.want === 0 && st0.t > 0;
for (f2 = 0; f2 < 1200 && st0.t !== st0.want; f2++) H.frame(33);
check('E at Berth 1\'s console brings its platform up, and it stops flush with the launch deck',
      sent && SD.berthTop(gp, 0) === gp.deckY.main, 'top ' + SD.berthTop(gp, 0) + ' deck ' + gp.deckY.main);
check('...and a second press while it moves does not turn it round', held);
G.walk.near = ctl;
H.key('e');
for (f2 = 0; f2 < 1200 && st0.t !== st0.want; f2++) H.frame(33);
check('E again sends it back down, flush with the stowage floor', SD.berthTop(gp, 0) === gp.deckY.stowage);

console.log('--- your craft on the berths ---');
s.docked = s.docked || 'test-port';
var Mids = Mh.slice(0, 3);
G.fleet = Mids.map(function (id, i) { return { id: 'f' + i, hullId: id, port: s.docked }; });
var bc = R.berthCraft(s, gp);
var lens = bc.map(function (c) {
  if (!c) return null;
  var z0 = Infinity, z1 = -Infinity; c.mesh.v.forEach(function (v) { z0 = Math.min(z0, v[2]); z1 = Math.max(z1, v[2]); });
  return z1 - z0;
});
check('the first two M hulls of yours at her port stand on the berths, at their own length',
      bc.length === 2 && bc.every(function (c, i) { return c && c.hullId === Mids[i] && Math.abs(lens[i] - W.HullFit[Mids[i]].len) < 0.5; }),
      bc.map(function (c, i) { return c ? c.hullId + ' ' + lens[i].toFixed(1) + ' m' : 'none'; }).join(', '));
var wide = ['runner', 'enforcerheavy'];
G.fleet = wide.map(function (id, i) { return { id: 'w' + i, hullId: id, port: s.docked }; });
bc = R.berthCraft(s, gp);
var bw = bc.map(function (c) { return c ? SD.meshSize(c.mesh).w : 0; });
check('the Corsair Runner and the Syndicate Heavy stand on the berths folded, inside them',
      bc.length === 2 && bc.every(function (c, i) { return c && c.hullId === wide[i] && bw[i] <= SD.STOW_W && bw[i] <= gp.launch.berths[i].x1 - gp.launch.berths[i].x0; }),
      bc.map(function (c, i) { return c ? c.hullId + ' ' + bw[i].toFixed(1) + ' m' : 'none'; }).join(', '));
G.fleet = [];

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
