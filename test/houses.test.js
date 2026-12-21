/* houses.test.js - the families behind the powers (2026-12-16).
 *
 *     node test/houses.test.js
 *
 * Astra: "add family lines, so that powerful groups are inter-related by
 * surname or naming convention also." */
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
['vec3', 'rng', 'economy', 'generate', 'galaxy', 'sim', 'crew', 'combat', 'tradingfirm', 'houses', 'captains', 'lore'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var H = global.Houses, Galaxy = global.Galaxy, YEAR = 365 * 86400;
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }
var g = Galaxy.build('kawartha'), all = H.list(g);

console.log('--- who there is ---');
var of = function (id) { return all.filter(function (h) { return h.powerId === id; }); };
var emp = g.factions.filter(function (f) { return !f.outlaw && !f.parentId; }), min = g.factions.filter(function (f) { return f.minor; });
check('three houses to an empire, one of them ruling', emp.every(function (f) { return of(f.id).length === 3 && of(f.id).filter(function (h) { return h.ruling; }).length === 1; }));
check('every other power has at least one', g.factions.every(function (f) { return of(f.id).length >= 1; }), all.length + ' houses');
check('a surname is one house’s', new Set(all.map(function (h) { return h.surname; })).size === all.length);
check('the same houses every time, and others in another galaxy', JSON.stringify(H.list(g)) === JSON.stringify(all) &&
      H.list(Galaxy.build('driftwood')).map(function (h) { return h.surname; }).join() !== all.map(function (h) { return h.surname; }).join());

console.log('--- a name says whose it is ---');
var ways = emp.map(function (f) { return of(f.id)[0].way; });
check('each empire names its people its own way', new Set(ways).size === emp.length, emp.map(function (f) { return f.name + ': ' + H.at(g, of(f.id)[0].id, 0).head.name; }).join('; '));
check('and a minor power the way of the empire it sits in', min.every(function (f) { return of(f.id)[0].way === of(f.parentId)[0].way; }));
check('the house is in every name', all.every(function (h) { return H.at(g, h.id, 0).head.name.indexOf(h.surname) >= 0; }));

console.log('--- related ---');
var byId = {}; all.forEach(function (h) { byId[h.id] = h; });
check('every head married out of the house', all.every(function (h) { var s = H.at(g, h.id, 0).spouse; return s && s.surname !== h.surname; }));
check('rulers into rival rulers’ houses', emp.every(function (f) { var r = of(f.id).filter(function (h) { return h.ruling; })[0], s = H.at(g, r.id, 0).spouse;
  return s.houseId && byId[s.houseId].ruling && byId[s.houseId].powerId !== f.id; }));
check('minor powers into their empire', min.every(function (f) { var s = H.at(g, of(f.id)[0].id, 0).spouse; return byId[s.houseId].powerId === f.parentId; }));
var bands = g.factions.filter(function (f) { return f.outlaw && f.id !== 'outlaw'; });
check('bands into the Syndicate', bands.every(function (f) { return byId[H.at(g, of(f.id)[0].id, 0).spouse.houseId].powerId === 'outlaw'; }));
check('and the Syndicate into the trading families', of('outlaw').every(function (h) { return global.TradingFirm.FAMILIES.indexOf(H.at(g, h.id, 0).spouse.surname) >= 0; }));
check('ties are known from both ends', all.every(function (h) { return H.ties(g, h.id, 0).every(function (x) { return !x.houseId || H.ties(g, x.houseId, 0).some(function (y) { return y.houseId === h.id; }); }); }));
check('two houses of one empire can be traced to each other', emp.every(function (f) { return H.ties(g, of(f.id)[0].id, 0).length > 0; }));

console.log('--- born, married, dead, succeeded ---');
var changes = 0, odd = 0, before = {};
for (var y = 0; y <= 60; y++) all.forEach(function (h) {
  var m = H.at(g, h.id, y * YEAR);
  if (m.head.age < 18 || m.head.age > 100) odd++;
  if (m.heir && m.heir.age >= m.head.age) odd++;
  m.children.forEach(function (c) { if (c.age < 0 || m.head.age - c.age < 18) odd++; });
  if (before[h.id] && before[h.id] !== m.head.id) changes++;
  before[h.id] = m.head.id;
});
check('heads die and are succeeded', changes > all.length, changes + ' in sixty years over ' + all.length + ' houses');
check('and everybody is a possible age', odd === 0, odd + ' odd');
var s = all[0], i0 = H.at(g, s.id, 0), yr = 0;
while (H.at(g, s.id, yr * YEAR).head.id === i0.head.id) yr++;
check('the heir is who takes over', H.at(g, s.id, yr * YEAR).head.id === H.at(g, s.id, (yr - 1) * YEAR).heir.id, 'after ' + yr + ' years');

console.log('--- where you meet them ---');
var kin = 0, n = 3000, wrong = 0;
for (var k = 0; k < n; k++) { var q = H.kin(g, emp[0].id, 'officer' + k, 0, 0.3); if (q) { kin++; if (byId[q.houseId].powerId !== emp[0].id || q.name.indexOf(q.surname) < 0 || !q.relation) wrong++; } }
check('kin turn up at the rate asked, of that power’s houses', Math.abs(kin / n - 0.3) < 0.04 && wrong === 0, (100 * kin / n).toFixed(0) + '%');
check('nobody’s people are nobody’s kin', H.kin(g, null, 'x', 0, 1) === null && H.kin(null, 'gf0', 'x', 0, 1) === null);
var G = { seed: 'kawartha', galaxy: g, t: 0 }, names = 0, titled = 0;
for (var c = 0; c < 400; c++) { var p = global.Captains.profile(G, null, { spec: { id: 'p' + c, kind: 'navy', faction: emp[1].id } });
  if (p && p.house) { names++; if (p.name.indexOf(byId[p.house.houseId].surname) >= 0) titled++; } }
check('some commanders are of a house, and wear the name', names > 20 && names < 200 && titled === names, names + ' of 400');

var moved = 0, stale = 0;
['kawartha', 'beaverton', 'driftwood', 'manifest', 'alpha'].forEach(function (seed) { var gg = Galaxy.build(seed);
  gg.factions.forEach(function (f) { for (var k = 0; k < 60; k++) { var a = H.kin(gg, f.id, 'm' + k, 0, 1), b = H.kin(gg, f.id, 'm' + k, 30 * YEAR, 1);
    if (a.name !== b.name) moved++; if (H.words(a, gg, 30 * YEAR).indexOf(H.at(gg, a.houseId, 30 * YEAR).head.name) < 0) stale++; } }); });
check('nobody’s own name changes as the years pass', moved === 0, moved + ' changed');
check('and they name whoever heads the house now', stale === 0, stale + ' out of date');

/* TEMPERS (2026-12-20, wars with faces). "Drawn from the house's own new
 * stream", and the design's constraint: "no existing name, border,
 * captain or war may move". test/houses-pin.json is the book the
 * houses.js BEFORE tempers gave - every house, its head, spouse, heir,
 * children and ties on five dates, sixty kin a power, six seeds
 * (tools/pin-houses.cjs says how it was taken). The check is run after
 * tempers, kinOf and weddings have all been asked for, so drawing them
 * cannot have moved anything either. */
console.log('--- what a house wants ---');
var Pin = require('../tools/pin-houses.cjs'), pinned = require('./houses-pin.json');
var tps = all.map(function (h) { return H.temper(g, h.id); });
check('every house has a want, a fear and a grudge', tps.every(function (t) { return t && t.want.say && t.fear.say && t.grudge.say && typeof t.want.war === 'number'; }));
check('the grudge is against another house you could meet', tps.every(function (t, i) { return t.grudge.against && t.grudge.against !== all[i].id && byId[t.grudge.against]; }));
check('the same every time, and not all alike', JSON.stringify(all.map(function (h) { return H.temper(g, h.id); })) === JSON.stringify(tps) &&
      new Set(tps.map(function (t) { return t.want.id; })).size >= 4, tps.slice(0, 3).map(function (t) { return t.want.id + '/' + t.fear.id + '/' + t.grudge.id; }).join(' '));
check('a temper is the family’s, whoever heads it', JSON.stringify(H.temper(g, all[0].id)) === JSON.stringify(tps[0]) && H.at(g, all[0].id, 0).head.id !== H.at(g, all[0].id, 90 * YEAR).head.id);
var ko = H.kinOf(g, all[1].id, 'commander|0', 0), ko2 = H.kinOf(g, all[1].id, 'commander|0', 40 * YEAR), ko3 = H.kinOf(g, all[1].id, 'commander|1', 0);
check('somebody of a named house, by key: always that house, the same name every year', ko.houseId === all[1].id && ko.name.indexOf(all[1].surname) >= 0 && ko.name === ko2.name && ko.name !== ko3.name, ko.name + ' / ' + ko3.name);
var weds = H.weddings(g, emp[0] && of(emp[0].id)[0].id), nowHead = H.at(g, of(emp[0].id)[0].id, 30 * YEAR);
check('the weddings of a line have dates, and agree with who is married to whom', weds.length > 3 && weds.every(function (w, i) { return !i || weds[i - 1].t < w.t; }) &&
      weds.some(function (w) { return w.name === nowHead.head.name && w.mate.name === nowHead.spouse.name; }));
var movedBook = [];
Pin.SEEDS.forEach(function (seed) {
  var gg = Galaxy.build(seed);
  H.list(gg).forEach(function (h) { H.temper(gg, h.id); H.kinOf(gg, h.id, 'x', 0); H.weddings(gg, h.id); });
  var now = Pin.pinOf(H, seed);
  if (!pinned.seeds[seed] || now.sha !== pinned.seeds[seed].sha) movedBook.push(seed + ': ' + now.names.filter(function (n, i) { return n !== (pinned.seeds[seed] || { names: [] }).names[i]; }).slice(0, 2).join('; '));
});
check('and giving houses tempers moved no name, marriage or succession', movedBook.length === 0, movedBook.length ? movedBook.join(' // ') : Pin.SEEDS.length + ' seeds, the whole book');

console.log('--- the encyclopedia ---');
var fam = global.Lore.groups(null, g).filter(function (x) { return x.id === 'families'; })[0];
check('a page for every house', !!fam && fam.items.length === all.length);
var none = global.Lore.groups({ charted: {}, visited: {}, galaxy: g }, g).filter(function (x) { return x.id === 'families'; })[0];
check('but not of powers you have never met', !none);
var one = { charted: {}, visited: {}, galaxy: g, t: 0, standing: {} }; one.standing[emp[0].id] = 5;
var met = global.Lore.groups(one, g).filter(function (x) { return x.id === 'families'; })[0];
check('and one you have does not name the others', met.items.length === 3 && met.items.every(function (e) {
  return all.every(function (h) { return h.powerId === emp[0].id || JSON.stringify(e.specs.concat(e.links, [e.prose])).indexOf(h.surname) < 0; }); }));
check('every link goes somewhere', fam.items.every(function (e) { return e.links.every(function (l) { return !!global.Lore.find(null, l.id, g); }); }));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
