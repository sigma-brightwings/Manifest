/* hands.test.js - who is looking for work, and what they ask (2026-12-16).
 *
 *     node test/hands.test.js
 *
 * Astra: "we need a demographics for persons, job title and what they think
 * a reasonable wage for their skill level is." Pinned: the hall fits the
 * port; nobody is in two halls at once; a mining head always has two hands and an engineer; what was agreed is
 * what is paid, through a spacewalk gone wrong and back. */
var path = require('path');
var SRC = path.join(__dirname, '..', 'src');
['vec3', 'rng', 'economy', 'generate', 'galaxy', 'sim', 'crew', 'outside'].forEach(function (m) { require(path.join(SRC, m + '.js')); });
var Crew = global.Crew, Galaxy = global.Galaxy, Gen = global.Gen, Out = global.Outside, RNG = global.RNG;
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }

var ports = [], home = null;
['kawartha', 'beaverton', 'driftwood'].forEach(function (seed) {
  var g = Galaxy.build(seed);
  g.stars.forEach(function (s, i) {
    if (i % 9) return;
    var y = Gen.generateSystem(s.seed, { faction: g.factionById[s.factionId], allFactions: g.factions });
    (y.ports || []).forEach(function (p) { if (p.market) ports.push(p); });
  });
});

console.log('--- everybody is somebody else ---');
/* Ids are numbered inside a system, so every b21 in the galaxy used to hold
 * the same people: 27,096 for hire in kawartha, 297 different. */
var ids = {}, crowd = 0, names = {}, most = 0;
ports.forEach(function (p) { Crew.forHire(p, 0).forEach(function (c) {
  crowd++; ids[c.id] = 1; names[c.name] = (names[c.name] || 0) + 1; most = Math.max(most, names[c.name]); }); });
check('nobody is in two halls at once', Object.keys(ids).length > crowd * 0.99, Object.keys(ids).length + ' people of ' + crowd);
check('and no name turns up all over the galaxy', most < crowd * 0.005, most + ' at most');

console.log('--- the hall fits the port ---');
var tally = {}, all = [];
ports.forEach(function (p) {
  for (var w = 0; w < 6; w++) Crew.forHire(p, w * Crew.HALL_WINDOW).forEach(function (c) {
    var r = p.market.role, t = tally[r] = tally[r] || { n: 0, engineer: 0, pilot: 0, gunner: 0 };
    t.n++; t[c.role]++; all.push(c);
  });
});
var WANT = { mining: [60, 25, 15], refinery: [60, 25, 15], reprocessing: [60, 25, 15], milfuel: [60, 25, 15],
             shipyard: [55, 35, 10], agri: [35, 50, 15], orbital: [30, 45, 25], highport: [30, 45, 25], carrier: [25, 25, 50] };
Object.keys(WANT).forEach(function (r) {
  var t = tally[r]; if (!t) { check(r + ' ports exist', false); return; }
  var got = ['engineer', 'pilot', 'gunner'].map(function (k) { return 100 * t[k] / t.n; });
  /* A mining head's promised engineer lifts its share a little. */
  var slack = r === 'mining' ? 8 : t.n < 1000 ? 6 : 4;
  check(r + ': engineers, pilots, gunners as designed', got.every(function (g, i) { return Math.abs(g - WANT[r][i]) <= slack; }),
        got.map(function (g) { return Math.round(g); }).join('/') + ' of ' + t.n);
});

console.log('--- a miner can always find two ---');
function allMines() {
  return ports.filter(function (p) { return p.market.role === 'mining'; }).every(function (p) {
    for (var w = 0; w < 20; w++) {
      var h = Crew.forHire(p, w * Crew.HALL_WINDOW);
      if (h.length < 2 || !h.some(function (c) { return c.role === 'engineer'; })) return false;
    }
    return true;
  });
}
check('two people and an engineer at every mining head, every week', allMines());
global.Game = { crewRep: Out.REP_MIN };
check('also for a captain with the worst name there is', Out.hallEffect(global.Game).fewer === 3 && allMines());
delete global.Game;

console.log('--- each is a person ---');
var NEED = [0, 0, 2, 5, 10, 18];
check('a title, a home and a reason', all.every(function (c) { return c.title && c.home && c.why; }));
check('nobody is better than their years allow', all.every(function (c) { return c.years >= NEED[c.rating]; }));
check('nobody is green after eight years', all.every(function (c) { return c.years < 8 || c.rating > 1; }));
check('and the age fits the years', all.every(function (c) { return c.age >= 18 + c.years && c.age <= 25 + c.years && c.age <= 70; }));
check('a mining camp has mining people', Crew.mixFor({ market: { role: 'mining' } }).titles.engineer.indexOf('rock engineer') >= 0);
check('the same person each time you look', JSON.stringify(Crew.forHire(ports[7], 5e6)) === JSON.stringify(Crew.forHire(ports[7], 5e6)));
var odd = Crew.forHire({ id: 'nowhere', market: {} }, 0);
check('a port with no trade or figures still has sane people', odd.length >= 2 && odd.every(function (c) { return c.wage > 0 && c.title && c.age > 0; }));

console.log('--- births, deaths, and people coming into the trade ---');
/* Astra: "demographics means births and deaths, and new applicants into the
 * job market while the game plays out". Ten years at sixty ports. */
var YEAR = 365 * 86400, some = ports.filter(function (p, i) { return i % 40 === 0; });
var started = 0, died = 0, retired = 0, fresh = 0, firsts = 0, met = {}, older = 0, better = 0, worse = 0, wrongAge = 0;
some.forEach(function (p) {
  for (var y = 0; y < 10; y++) { var l = Crew.lately(p, (y + 1) * YEAR); started += l.started.length; died += l.died.length; retired += l.retired.length; }
  for (var d = 0; d < 3650; d += 20) Crew.forHire(p, d * 86400).forEach(function (c) {
    if (c.years === 0) fresh++;
    if (/first berth/.test(c.why)) { firsts++; if (c.years > 0) wrongAge++; }
    var m = met[c.id]; if (m) { if (c.age > m.age) older++; if (c.age < m.age) wrongAge++; if (c.rating > m.rating) better++; if (c.rating < m.rating) worse++; }
    met[c.id] = { age: c.age, rating: c.rating };
  });
});
check('people start work', started > 100, started + ' in ten years at ' + some.length + ' ports');
check('people retire, and some die before they can', retired > 50 && died > 10, retired + ' retired, ' + died + ' died');
check('as many come as go', Math.abs(started - retired - died) < started * 0.25, started + ' in, ' + (retired + died) + ' out');
check('newcomers turn up in the hall, looking for a first berth', fresh > 0 && firsts > 0, fresh + ' seen, ' + firsts + ' on a first berth');
check('you meet people again, older, some of them better, none worse', older > 0 && better > 0 && worse === 0 && wrongAge === 0, older + ' older, ' + better + ' better');
var P0 = some[3], soon = JSON.stringify(Crew.forHire(P0, 5 * YEAR));
for (var sk = 0; sk < 5 * 365; sk += 30) Crew.forHire(P0, sk * 86400);
check('skipping five years and living them give the same hall', JSON.stringify(Crew.forHire(P0, 5 * YEAR)) === soon);
var poor = { n: 0, d: 0 }, rich = { n: 0, d: 0 };
ports.forEach(function (p) { var b = p.market.dev < 0.3 ? poor : p.market.dev > 0.8 ? rich : null; if (!b) return;
  for (var y = 0; y < 40; y += 1) { var l = Crew.lately(p, y * YEAR); b.n += l.died.length + l.retired.length; b.d += l.died.length; } if (b.n > 4000) b.full = 1; });
check('a poor world buries more of its workers young than a rich one', poor.d / poor.n > rich.d / rich.n * 1.3, (100 * poor.d / poor.n).toFixed(0) + '% against ' + (100 * rich.d / rich.n).toFixed(0) + '%');
var c0 = Crew.census(P0, 0), c9 = Crew.census(P0, 10 * YEAR);
check('the world has births, deaths and a population that moves', c0.births > c0.deaths && c0.deaths > 0 && c9.pop > c0.pop, JSON.stringify(c0));
check('poor worlds grow fastest', Crew.census({ id: 'a', market: { dev: 0.1, pop: 10 } }, 0).growth > Crew.census({ id: 'a', market: { dev: 0.9, pop: 10 } }, 0).growth);

console.log('--- signed is signed ---');
var GG = global.Game = { ship: { crew: [], credits: 1e6 }, t: 0 };
var mine = Crew.forHire(P0, 0)[0]; Crew.sign(GG, mine);
var seen = 0; for (var q = 0; q < 1500; q += 5) if (Crew.forHire(P0, q * 86400).some(function (c) { return c.id === mine.id; })) seen++;
check('somebody of yours is never in the hall as well', seen === 0 && GG.ship.crew.length === 1);
Crew.payOff(GG, mine.id);
check('paid off, they can be found there again', GG.ship.crew.length === 0 && Crew.forHire(P0, 0).some(function (c) { return c.id === mine.id; }));
delete global.Game;

console.log('--- what they ask ---');
var ask = 0, usual = 0, over = 0, under = 0, lo = 9, hi = 0;
all.forEach(function (c) { var u = Crew.usualWage(c), r = c.wage / u; ask += c.wage; usual += u; lo = Math.min(lo, r); hi = Math.max(hi, r); if (r > 1.1) over++; if (r < 0.92) under++; });
check('on average, what the trade pays', Math.abs(ask / usual - 1) < 0.03, (ask / usual).toFixed(3));
check('some think well of themselves, some could ask for more', over > all.length * 0.05 && under > all.length * 0.05,
      over + ' over, ' + under + ' under of ' + all.length + ', ' + lo.toFixed(2) + ' to ' + hi.toFixed(2));
check('the ask is the wage', all.every(function (c) { return Crew.dailyWage(c) === c.wage; }));
check('a signing fee goes with the ask', Crew.signingFee({ role: 'pilot', rating: 3, wage: 90 }) > Crew.signingFee({ role: 'pilot', rating: 3, wage: 60 }));
check('crew signed before this are paid what they were', [39, 54, 68, 82, 97].every(function (w, i) { return Crew.dailyWage(Crew.make('a b', 'engineer', i + 1, 'x')) === w; }));
check('and cost the same to replace', Crew.signingFee(Crew.make('a b', 'engineer', 3, 'x')) === 1467);

console.log('--- what was agreed is kept ---');
var hand = Crew.forHire(ports[3], 0)[0]; hand.wageMul = 0.85;
var was = Crew.dailyWage(hand), c1 = Crew.carry(Object.assign({ out: 'hull' }, hand));
check('a copy of a person is the whole person, not where they are', Crew.dailyWage(c1) === was && c1.title === hand.title && c1.age === hand.age && !('out' in c1));
var V = global.V, G = { ship: { crew: [], pos: V.zero(), vel: V.zero(), name: 'x' }, here: { id: 's1' }, t: 0 };
G.ship.crew = [];
var rec = Out.castAdrift(G, [hand], V.zero(), V.zero(), 0, null)[0];
check('cast adrift, still on the books at the same pay', G.ship.crew.length === 1 && Crew.dailyWage(G.ship.crew[0]) === was && G.ship.crew[0].title === hand.title);
check('and the one out there is still them', rec.title === hand.title && rec.wage === hand.wage);
/* And off the hull, not only out of a pod: the books may have forgotten her
 * by the time she is found (she was cast off, then the ship was lost). */
var eng = null; ports.some(function (p) { eng = Crew.forHire(p, 0).filter(function (c) { return c.role === 'engineer' && Math.abs(c.wage / Crew.usualWage(c) - 1) > 0.08; })[0]; return !!eng; });
var G4 = { ship: { crew: [eng], pos: V.zero(), vel: V.zero(), name: 'x', hullHp: 50, hullMax: 100 }, here: { id: 's1' }, t: 0 };
var out4 = Out.send(G4, 0, null, true), off = Out.strand(G4, 1, null);
check('an engineer lost off the hull is still all there', !!out4 && !!off && off.title === eng.title && off.wage === eng.wage && off.born === eng.born, JSON.stringify(off && { t: off.title, w: off.wage }));
global.Game = { crewRep: Out.REP_MIN };
var worst = 0; ports.slice(0, 600).forEach(function (p) { Crew.forHire(p, 0).forEach(function (c) { worst = Math.max(worst, c.wage / Crew.usualWage(c)); }); });
delete global.Game;
check('a bad name does not buy a steady hand at an expert’s wage', worst < 1.4, worst.toFixed(2) + ' times the usual at most');
var G5 = global.Game = { ship: { crew: [] }, t: 0 }, p5 = Crew.sign(G5, Crew.forHire(ports[3], 0)[0]);
Crew.released(G5, G5.ship.crew); G5.ship.crew = [];
check('somebody who walks off unpaid looks for work like anybody else', Crew.forHire(ports[3], 0).some(function (c) { return c.id === p5.id; }));
delete global.Game;
console.log('--- read them before you sign them ---');
var one = { id: 'q', name: 'Teo Rask', role: 'engineer', rating: 3, title: 'rock engineer', years: 14, age: 41, home: 'Veolm II', why: 'the seam ran out', wage: 79 };
check('a card says who they are', Crew.card(one) === 'rock engineer, 41  ·  good, 14 years', Crew.card(one));
check('and what they ask, beside the usual', Crew.asking(one) === 'asks 79 cr/day (usual 68)', Crew.asking(one));
check('near the usual, it does not labour it', Crew.asking(Object.assign({}, one, { wage: 70 })) === 'asks 70 cr/day', Crew.asking(Object.assign({}, one, { wage: 70 })));
check('one year is a year, and none is none', /1 year$/.test(Crew.card(Object.assign({}, one, { years: 1 }))) && /new to it$/.test(Crew.card(Object.assign({}, one, { years: 0, rating: 1 }))));
var old = Crew.make('Ama Brill', 'gunner', 2, 'old');
check('crew from before read as they did', Crew.card(old) === 'Gunner, steady' && Crew.asking(old) === '54 cr/day', Crew.card(old) + ' / ' + Crew.asking(old));
check('and can say it themselves', /14 years/.test(Crew.about(one)) && /Veolm II/.test(Crew.about(one)) && /seam ran out/i.test(Crew.about(one)), Crew.about(one));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
