/* A designed ship: what she costs (customhull.js). */
require('./headless-boot.js');
var SP = globalThis.StationPlans, S = globalThis.ShipPlans, C = globalThis.CustomHull, H = globalThis.Combat.HULLS;
var pass = 0, fail = 0;
function ok(c, m) { if (c) pass++; else { fail++; console.log('FAIL ' + m); } }
function median(a) { a = a.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; }
SP.refresh();

console.log('what a design costs');
var bySize = { S: [], M: [], L: [] };
S.list().forEach(function (h) {
  var r = S.fromHull(h.id), bill = C.cost(r.plan), sum = 0;
  bill.parts.forEach(function (p) { sum += p.cr; });
  ok(Math.abs(sum - bill.total) <= bill.parts.length, h.id + ': the lines add up to the total (' + sum + ' / ' + bill.total + ')');
  if (bySize[h.size]) bySize[h.size].push({ id: h.id, sold: H[h.id].price, made: bill.total });
});
['S', 'M', 'L'].forEach(function (z) {
  var sold = bySize[z].map(function (e) { return e.sold; }), lo = Math.min.apply(0, sold), hi = Math.max.apply(0, sold), mid = median(sold);
  bySize[z].forEach(function (e) {
    ok(e.made >= lo && e.made <= hi, z + ' ' + e.id + ' copy costs ' + e.made + ', inside what ' + z + ' ships sell for (' + lo + ' to ' + hi + ')');
    ok(Math.abs(e.made / mid - 1) < 0.2, z + ' ' + e.id + ' copy costs ' + e.made + ', near the middle ' + z + ' ship (' + mid + ')');
  });
});

console.log('everything added costs more');
var p = SP.blank('ship', 't'), last = C.cost(p).total;
function more(what) { var c = C.cost(p).total; ok(c > last, what + ' adds to the bill (' + last + ' to ' + c + ')'); last = c; }
var a = SP.place(p, 'airlock', 0, 0, 'd0').piece; more('an airlock');
var b = SP.place(p, 'spine', a.x1, 0, 'd0').piece; more('a corridor');
ok(SP.addDoor(p, a.uid, b.uid, 'door').ok, 'a door goes in'); more('a door');
p.decks.push({ id: 'd1', y: -3.2 }); more('a second deck');
var l = SP.place(p, 'lift', b.x1, 0, ['d0', 'd1']); ok(l.ok, 'a lift goes in'); more('a lift');
var u = SP.place(p, 'service', b.x0, 0, 'd1').piece; more('a passage below');
ok(SP.addLadder(p, b.uid, u.uid, (b.x0 + b.x1) / 2, 2).ok, 'a ladder goes in'); more('a ladder');
Object.keys(SP.PIECES).forEach(function (id) {
  var def = SP.PIECES[id];
  if (def.kinds.indexOf('ship') < 0 || !SP.isWalk({ id: id })) return;
  var small = C.pieceCost({ id: id, x0: 0, x1: 2, z0: 0, z1: 2, decks: ['d0', 'd1'] }), big = C.pieceCost({ id: id, x0: 0, x1: 4, z0: 0, z1: 4, decks: ['d0', 'd1'] });
  ok(small.labour > 0 && C.worth(small) > small.labour, id + ' costs labour and materials');
  ok(C.worth(big) > C.worth(small), id + ' costs more when it is bigger');
});

console.log('paying in materials');
var bill = C.cost(S.fromHull('talon').plan), all = {};
C.MATERIALS.forEach(function (id) { ok(C.matPrice(id) > 0, id + ' has a price'); all[id] = 1e6; });
var none = C.settle(bill, {}, all), full = C.settle(bill, all, all), some = C.settle(bill, { alloys: 5 }, all);
ok(none.credits === bill.total && !Object.keys(none.taken).length, 'an empty hold pays all in credits');
ok(full.credits >= bill.labour && full.credits <= bill.labour + 2, 'everything brought in leaves the labour (' + full.credits + ' / ' + bill.labour + ')');
C.MATERIALS.forEach(function (id) { ok((full.taken[id] || 0) === (bill.mats[id] || 0), id + ': no more than the job needs is taken'); });
ok(some.taken.alloys === 5 && some.credits === bill.total - 5 * C.matPrice('alloys'), 'five tonnes of alloys are worth five tonnes of alloys');
var odd = C.settle(bill, { alloys: -4, computers: NaN }, { alloys: 'x', computers: 2, robotics: Infinity });
ok(odd.credits === bill.total && !Object.keys(odd.taken).length, 'nonsense amounts take nothing and save nothing');

console.log('walking between decks');
/* From the way in, by doors and deck ways alone, every room is got to. */
['talon', 'mule', 'longhaul', 'crawler', 'leviathan', 'meridian'].forEach(function (id) {
  var plan = S.fromHull(id).plan, w = SP.walkAll(plan, 'd0'), seen = {}, rooms = 0, got = 0, q = [];
  function at(p, x, z) { return p.rooms.filter(function (r) { return x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1; })[0]; }
  function go(p, r) { var k = p.deckId + '/' + (r && r.id); if (r && !seen[k]) { seen[k] = 1; got++; q.push([p, r]); } }
  go(w, at(w, w.spawn.x, w.spawn.z));
  while (q.length) {
    var n = q.shift(), p = n[0], r = n[1];
    p.doors.forEach(function (d) { if (d.a === r.id || d.b === r.id) go(p, p.rooms.filter(function (o) { return o.id === (d.a === r.id ? d.b : d.a); })[0]); });
    p.items.forEach(function (it) {
      if (it.x < r.x0 || it.x > r.x1 || it.z < r.z0 || it.z > r.z1) return;
      var to = at(it.arrive.plan, it.arrive.x, it.arrive.z);
      ok(!!to, id + ': ' + it.label + ' comes out in a room');
      go(it.arrive.plan, to);
    });
  }
  plan.decks.forEach(function (d) { rooms += w.decks[d.id].rooms.length; });
  ok(got === rooms, id + ': walked to ' + got + ' of ' + rooms + ' rooms on ' + plan.decks.length + ' decks');
});
var entry = SP.walkAll(S.fromHull('crawler').plan, 'd0');
ok(entry.rooms.some(function (r) { return r.id === S.fromHull('crawler').plan.pieces.filter(function (p) { return p.id === 'airlock'; })[0].uid; }), 'you start on the deck with the way in, whichever deck was on screen');

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
