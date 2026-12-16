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
var YEARS = { 1: [0, 3], 2: [2, 8], 3: [5, 15], 4: [10, 25], 5: [18, 35] };
check('a title, a home and a reason', all.every(function (c) { return c.title && c.home && c.why; }));
check('years worked fit the skill', all.every(function (c) { var y = YEARS[c.rating]; return c.years >= y[0] && c.years <= y[1]; }));
check('and the age fits the years', all.every(function (c) { return c.age >= 18 + c.years && c.age <= 30 + c.years; }));
check('a mining camp has mining people', Crew.mixFor({ market: { role: 'mining' } }).titles.engineer.indexOf('rock engineer') >= 0);
check('the same person each time you look', JSON.stringify(Crew.forHire(ports[7], 5e6)) === JSON.stringify(Crew.forHire(ports[7], 5e6)));
var odd = Crew.forHire({ id: 'nowhere', market: {} }, 0);
check('a port with no trade or figures still has sane people', odd.length >= 2 && odd.every(function (c) { return c.wage > 0 && c.title && c.age > 0; }));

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
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
