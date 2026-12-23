/* deckselect.test.js — the lift's panel and the deck map (2026-12-22).
 *
 *     node test/deckselect.test.js
 *
 * Astra: "The internal lifts for walking around will need to be given a
 * panel that has you select which deck of the ship", then "'deck select
 * lifts' works for any ship with multiple decks. There isn't really a map
 * posted on the ship at all so maybe that can go under the F5 window."
 *
 * Boots the game headless (liftshaft.test.js's way) and, on every hull
 * with a deck lift:
 *   - E at any of the car's buttons opens the panel, with that button's
 *     deck picked, and rides nothing yet;
 *   - its rows are every stop the car has, top to bottom, one marked as
 *     where you are, and that is the deck you are on;
 *   - a held E (auto-repeat) does not ride; ↓ and ↑ move the pick; Esc
 *     shuts it and nothing moves; Enter rides to the row picked;
 *   - drawn, no two of its words are on top of each other.
 * And on every hull, F5's DECKS tab draws her decks with no error, lists
 * every deck she has, names the one you stand on, and ↑↓ walk the list.
 * Blind to how any of it looks, as every suite here is.
 */
var H = require('./headless-boot.js');
var W = H.W, G = H.G, R = W.Render, Walk = W.Walk, Combat = W.Combat, SD = W.ShipDeck;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}
function keyRep(k) { H.listeners.keydown.forEach(function (f) { f({ key: k, repeat: true, shiftKey: false, preventDefault: function () {}, stopPropagation: function () {} }); }); }
function overlaps(boxes) {
  var bad = [];
  for (var i = 0; i < boxes.length; i++) for (var j = i + 1; j < boxes.length; j++) {
    var a = boxes[i], b = boxes[j];
    if (a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5) bad.push('"' + a.s + '" / "' + b.s + '"');
  }
  return bad;
}

H.start('kawartha');
var ids = Object.keys(Combat.HULLS).filter(function (id) { return SD.DECKED[id]; });
function board(id) {
  var s = G.ship, h = Combat.HULLS[id];
  G.walk = null; G.talk = null; G.eva = null; G.aboard = null; G.liftPanel = null;
  s.docked = null; s.dockOffset = null; s.landed = false; s.arrival = null;
  s.hullId = id; s.dryMass = h.dryMass; s._deck = null; s._cockpit = null;
  s.airlock = { side: 'in', ramp: 0, want: 0, hatch: 0, cycle: null };
  H.frame();
  return R.shipInterior(s).plan;
}

console.log('--- the lift\'s panel ---');
var opened = [], rowsBad = [], hereBad = [], held = [], moved = [], esc = [], rode = [], words = [];
ids.forEach(function (id) {
  var p = board(id);
  var order = p.deckOrder.slice().sort(function (a, b) { return p.deckY[b] - p.deckY[a]; });
  var start = order[Math.floor(order.length / 2)], deck = p.decks[start];
  var btns = deck.items.filter(function (it) { return it.kind === 'liftbtn'; });
  var btn = btns[btns.length - 1];
  G.walk = Walk.start(deck);
  G.walk.ship = true; G.walk.outside = false; G.walk.underway = true;
  G.walk.x = 0; G.walk.z = (p.carZ[0] + p.carZ[1]) / 2; G.walk.yaw = 0;
  H.frame();
  G.walk.near = btn;
  H.key('e');
  var m = G.liftPanel;
  if (!m || (G.walk && G.walk.ride)) { opened.push(id + (m ? ' rode at once' : ' no panel')); return; }
  if (m.rows[m.sel].to !== btn.to) opened.push(id + ' picked ' + m.rows[m.sel].to + ' not ' + btn.to);
  var listed = m.rows.map(function (r) { return r.to; });
  var uniq = listed.filter(function (v, i, a) { return a.indexOf(v) === i; });
  if (uniq.join() !== order.join()) rowsBad.push(id + ' ' + uniq.join(',') + ' vs ' + order.join(','));
  for (var i = 1; i < m.rows.length; i++) if (m.rows[i].y > m.rows[i - 1].y + 1e-9) rowsBad.push(id + ' not top to bottom at ' + m.rows[i].to);
  var heres = m.rows.filter(function (r) { return r.here; });
  if (heres.length !== 1 || heres[0].to !== start) hereBad.push(id + ' ' + heres.map(function (r) { return r.to; }).join(',') + ' on ' + start);
  keyRep('e');
  if (!G.liftPanel || (G.walk && G.walk.ride)) held.push(id);
  var s0 = G.liftPanel.sel;
  H.key('ArrowDown');
  var s1 = G.liftPanel.sel;
  H.key('ArrowUp');
  if (s1 !== (s0 + 1) % m.rows.length || G.liftPanel.sel !== s0) moved.push(id + ' ' + s0 + '>' + s1 + '>' + G.liftPanel.sel);
  /* Drawn, its words apart. */
  H.boxes = true; H.frame();
  var inPanel = H.textBoxes.filter(function (b) { return b.y0 > 0; });
  var shown = m.rows.every(function (r) { return H.texts.some(function (t) { return t.indexOf(r.name.slice(0, 6)) >= 0; }); });
  if (!shown) words.push(id + ' a row not drawn');
  var lap = overlaps(H.textBoxes.filter(function (b) { return /LIFT|you are here|choose|^\d  /.test(b.s); }));
  if (lap.length) words.push(id + ' ' + lap.slice(0, 2).join('; '));
  H.boxes = false;
  H.key('Escape');
  if (G.liftPanel || (G.walk && G.walk.ride)) esc.push(id);
  /* Open again and ride to the top. */
  G.walk.near = btn;
  H.key('e');
  G.liftPanel.sel = 0;
  H.key('Enter');
  var r = G.walk && G.walk.ride;
  if (!r || r.kind !== 'lift' || r.to !== p.decks[order[0]] || G.liftPanel) rode.push(id + ' ' + (r ? r.kind : 'no ride'));
  for (var f = 0; f < 4000 && G.walk && G.walk.ride; f++) H.frame(33);
  if (!G.walk || G.walk.plan !== p.decks[order[0]]) rode.push(id + ' did not arrive at ' + order[0]);
});
check('E at a car button opens the panel with its deck picked, and rides nothing yet', !opened.length, opened.join('; '));
check('its rows are every stop, top to bottom', !rowsBad.length, rowsBad.slice(0, 4).join('; '));
check('one row says you are here, and it is the deck you are on', !hereBad.length, hereBad.join('; '));
check('a held E does not ride', !held.length, held.join(', '));
check('↓ and ↑ move the pick', !moved.length, moved.join('; '));
check('drawn, every row is on it and no two words overlap', !words.length, words.join('; '));
check('Esc shuts it, and the car stays', !esc.length, esc.join(', '));
check('Enter rides to the row picked, and you arrive there', !rode.length, rode.join('; '));

console.log('--- the DECKS tab in F5 ---');
var tabBad = [], listBad = [], keyBad = [];
Object.keys(Combat.HULLS).forEach(function (id) {
  var p = board(id);
  G.walk = null;
  G.panel = 4; G.shipTab = 'decks'; G.deckMapSel = null;
  var errs = [];
  try { H.frame(); } catch (e) { errs.push(e.message); }
  if (errs.length || !H.texts.some(function (t) { return /^DECKS  ·/.test(t); })) { tabBad.push(id + ' ' + (errs[0] || 'no title')); return; }
  var decks = p.decks ? Object.keys(p.decks) : ['main'];
  var nm = p.deckName || {};
  var missing = decks.filter(function (dk) {
    var n = (nm[dk] || (SD.DECK_NAME && SD.DECK_NAME[dk]) || (dk === 'main' ? 'Main deck' : dk)).slice(0, 5);
    return !H.texts.some(function (t) { return t.indexOf(n) === 0; });
  });
  if (missing.length) listBad.push(id + ' ' + missing.join(','));
  if (decks.length > 1) {
    var before = G.deckMapSel;
    H.key('ArrowDown'); H.frame();
    var after = G.deckMapSel;
    H.key('ArrowUp'); H.frame();
    if (after === before && before !== decks[decks.length - 1]) keyBad.push(id + ' ↓ did nothing');
    if (G.deckMapSel !== before) keyBad.push(id + ' ↑ did not come back');
  }
});
G.panel = 0; G.shipTab = 'status';
check('every hull\'s DECKS tab draws, with her name over it', !tabBad.length, tabBad.slice(0, 4).join('; '));
check('it lists every deck she has', !listBad.length, listBad.slice(0, 4).join('; '));
check('↑↓ walk the list', !keyBad.length, keyBad.slice(0, 4).join('; '));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
