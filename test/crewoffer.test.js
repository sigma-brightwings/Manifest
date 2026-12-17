/* crewoffer.test.js - the two hands who come with a working ship (2026-12-16).
 *
 *     node test/crewoffer.test.js
 *
 * Astra: the mining crew "must be hired, either with the mining ship itself
 * or at a mining head where people are looking for work". Pinned: who comes
 * with what, that they are paid for once, that they are not crew until they
 * are, and that a trial ends at the first dock. */
var H = require('./headless-boot.js');
var pass = 0, fail = 0;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d ? '   ' + d : '')); } }
H.start();
var G = H.G, Crew = global.Crew, C = global.Combat, Save = global.Save, Out = global.Outposts;
function roles(o) { return o.people.map(function (p) { return p.role; }).sort().join(','); }

console.log('--- who comes with what ---');
var port = G.sys.byId[G.ship.docked] || G.sys.ports[0];
['sump', 'mule', 'trader', 'heavytug', 'longhaul'].forEach(function (id) {
  var o = Crew.offerWith(id, port, 'k', G.t);
  check(C.HULLS[id].name + ': an engineer and a pilot who know her', !!o && roles(o) === 'engineer,pilot' &&
        o.people.every(function (p) { return (p.rating === 2 || p.rating === 3) && p.wage > 0 && p.title; }));
});
check('nobody comes with a fighter or a shuttle', !Crew.offerWith('fighter', port, 'k', 0) && !Crew.offerWith('wren', port, 'k', 0));
check('the same two for the same sale', JSON.stringify(Crew.offerWith('sump', port, 'k', 5)) === JSON.stringify(Crew.offerWith('sump', port, 'k', 5)));

console.log('--- a mining career opens with one ---');
G.newGame('kawartha', { difficulty: 'easy', focus: 'mining' }); H.frame(); G.title = null; G.menu = null;
var here = G.sys.byId[G.ship.docked], two = Crew.offerAt(G, here, G.t);
check('nobody aboard, and two asking to stay on', (G.ship.crew || []).length === 0 && two.length === 2, two.map(function (p) { return p.name + ' (' + p.title + ')'; }).join(', '));
check('only here, and only for two days', Crew.offerAt(G, G.sys.ports.filter(function (p) { return p.id !== here.id; })[0], G.t).length === 0 &&
      Crew.offerAt(G, here, G.t + 2.1 * 86400).length === 0);
var hull = G.ship.hullId; G.ship.hullId = 'talon';
check('and only with her: they know that ship', Crew.offerAt(G, here, G.t).length === 0); G.ship.hullId = hull;
G.newGame('kawartha', { difficulty: 'normal', focus: 'mining' }); H.frame();
check('a Normal mining career too, in her Talon', Crew.offerAt(G, G.sys.byId[G.ship.docked], G.t).length === 2, G.ship.hullId);
G.newGame('kawartha', { difficulty: 'easy', focus: 'trade' }); H.frame();
check('a trade career with a Tallyman has them too; a fighter has not', Crew.offerAt(G, G.sys.byId[G.ship.docked], G.t).length === 2);
G.newGame('kawartha', { difficulty: 'easy', focus: 'combat' }); H.frame();
check('none left over in the next career', !G.crewOffer);

console.log('--- signing them ---');
G.newGame('kawartha', { difficulty: 'easy', focus: 'mining' }); H.frame(); G.title = null; G.menu = null;
here = G.sys.byId[G.ship.docked]; two = Crew.offerAt(G, here, G.t);
var f0 = Crew.signingFee(two[0]), f1 = Crew.signingFee(two[1]);
G.ship.credits = f0 + f1 - 1;
var r0 = Crew.signOffer(G, two[0].id, G.t);
check('one at a time, the fee once', r0.ok && G.ship.credits === f1 - 1 && G.ship.crew.length === 1);
var r1 = Crew.signOffer(G, two[1].id, G.t);
check('short of the second, told so, and nothing taken', !r1.ok && /short|cover|need/i.test(r1.why) && G.ship.credits === f1 - 1 && G.ship.crew.length === 1, r1.why);
check('the first is not offered twice', Crew.offerAt(G, here, G.t).length === 1 && !Crew.signOffer(G, two[0].id, G.t).ok);
var slot = JSON.parse(JSON.stringify(G.crewOffer)), snap = JSON.parse(JSON.stringify(Save.snapshot(G)));
G.crewOffer = null;
Save.restore(G, snap, { enterSystem: G.enterSystem });
check('and who you took from a hall is remembered', G.handsTaken && G.handsTaken[two[0].id] === 1);
check('the offer is still open after a save and a load', !!G.crewOffer && JSON.stringify(G.crewOffer.people) === JSON.stringify(slot.people));
G.ship.credits = 50000;
check('then the second', Crew.signOffer(G, two[1].id, G.t).ok && G.ship.crew.length === 2 && !G.crewOffer);
check('and the two of them can found an outpost', Out.presentCrew ? Out.presentCrew(G).length >= Out.POD_CREW : Crew.present(G.ship).length >= Out.POD_CREW);

console.log('--- nobody twice ---');
/* From the review of 2026-12-16: an offer made again in the same two days is
 * the same two people, and one of them may already be yours, or dead. */
G.crewOffer = Crew.offerWith('sump', here, 'again', G.t); G.ship.hullId = 'sump'; G.ship.crew = [];
var eng = G.crewOffer.people[0];
check('signed', Crew.signOffer(G, eng.id, G.t).ok);
G.ship.crew = [];                                   // parked with the other ship, or lost with her
G.crewOffer = Crew.offerWith('sump', here, 'again', G.t);
check('one who is already yours, or died yours, is not for hire again', Crew.offerAt(G, here, G.t).every(function (p) { return p.id !== eng.id; }) && !Crew.signOffer(G, eng.id, G.t).ok);
Crew.payOff(G, eng.id);
check('one you paid off is', Crew.offerAt(G, here, G.t).some(function (p) { return p.id === eng.id; }));
var twin = { id: here.id, name: 'elsewhere', market: here.market, parentBody: { radius: (here.parentBody ? here.parentBody.radius : 1000) + 50 } };
check('a port with the same number in another system does not have them', Crew.offerAt(G, twin, G.t).length === 0);
G.ship.crew = []; G.crewOffer = Crew.offerWith('sump', here, 'both', G.t, { trial: true });
var both = Crew.offerAt(G, null, G.t), f2 = both.map(Crew.signingFee);
G.ship.credits = f2[0] + f2[1] - 1; G.menu = null; G.crewOffer.asked = false; G.wasDocked = true; H.frame(); H.frame();
var page = G.menu && G.menu.page;
H.key('Enter');
check('"sign them both" signs both or neither', page === 'crewoffer' && G.ship.crew.length === 0 && G.ship.credits === f2[0] + f2[1] - 1, page + ' ' + G.ship.crew.length + ' ' + ((G.menu && G.menu.note) || ''));
G.menu = null; G.ship.credits = 50000;

console.log('--- the trial aboard the demo ---');
G.crewOffer = Crew.offerWith('sump', here, 'demo', G.t, { trial: true });
G.ship.crew = []; G.ship.hullId = 'sump'; var dock = G.ship.docked;
check('aboard, but not crew until they are signed', Crew.offerAt(G, null, G.t).length === 2 && Crew.present(G.ship).length === 0);
G.wasDocked = false; H.frame(); H.frame();
check('they leave at the first dock', !G.crewOffer);
check('and you are told where to find hands', /crew hall|mining head/i.test((G.msgLog || []).map(function (m) { return m.text || m; }).join(' | ')));
/* THE LINK ITSELF (1.8.0). Two branches once each gave ?start=mining an
 * engineer and a pilot, one pair free and one on trial, and git merged them
 * cleanly into four people. So this boots the real start and counts. */
console.log('--- the mining link opens with two, on trial ---');
G.crewOffer = null;
check('it opens', G.miningStart() === true && G.ship.hullId === 'sump');
var onTrial = Crew.offerAt(G, null, G.t);
check('two people on trial, an engineer and a pilot', onTrial.length === 2 && roles({ people: onTrial }) === 'engineer,pilot');
check('and nobody else aboard', !(G.ship.crew || []).length, (G.ship.crew || []).length + '');
check('as many as an outpost takes', onTrial.length >= Out.POD_CREW);
check('her purse signs them both', G.ship.credits >= onTrial.reduce(function (a, p) { return a + Crew.signingFee(p); }, 0), G.ship.credits + ' cr');
onTrial.forEach(function (p) { Crew.signOffer(G, p.id, G.t); });
check('signed, they are your two founders', Crew.present(G.ship).length === 2);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
