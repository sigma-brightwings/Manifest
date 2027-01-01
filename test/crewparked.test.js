/* crewparked.test.js - crewing a ship of yours that is berthed beside you
 * (2027-01-01).
 *
 *     node test/crewparked.test.js
 *
 * Astra: "make it easier to hire crew onto a ship you have docked but are
 * not piloting". Pinned: the hand lands on HER books and not yours, costs
 * what they cost, is gone from the hall, owes and is owed nothing from
 * before they joined; and every refusal says why. Then the same through
 * the yard's own pages and through the conversation. */
var H = require('./headless-boot.js');
H.start();
var G = H.G, C = global.Combat, F = global.Fleet, Crew = global.Crew, D = global.Dialogue;
var pass = 0, fail = 0, DAY = 86400;
function check(n, c, d) { if (c) { pass++; console.log('  ok   ' + n + (d !== undefined ? '   ' + d : '')); } else { fail++; console.log('  FAIL ' + n + (d !== undefined ? '   ' + d : '')); } }

G.newGame('kawartha');
G.tutorial = null; G.title = null; G.menu = null;
var port = G.sys.byId[G.ship.docked];
G.ship.credits = 100000;
function parked(hullId, name, portId) {
  var s = { hullId: hullId, cargo: {}, fit: {}, crew: [] };
  C.initShip(s);
  var rec = F.record(s, portId || port.id, name);
  rec.id = 'ft-' + name; rec.portName = port.name; rec.star = G.here.id; rec.starName = G.here.name;
  rec.berthTo = rec.wagesTo = G.t;
  return F.add(G, rec);
}
G.fleet = [];
function hall() { return Crew.forHire(port, G.t); }
check('(somebody is looking for a berth here)', hall().length >= 2, hall().length);

console.log('--- which ships ---');
check('with no other ship there is only yours', Crew.berthed(G).length === 1 && Crew.berthed(G)[0] === G.ship);
var her = parked('trader', 'Peregrine');
var other = G.sys.ports.filter(function (p) { return p.id !== port.id; })[0];
var away = parked('talon', 'Farlane', other.id);
var hers2 = parked('talon', 'Lent'); hers2.partner = { name: 'Ida Roe', share: 0.5 };
check('a ship on this clamp can be crewed; one elsewhere and a partner\'s cannot',
      Crew.berthed(G).length === 2 && Crew.berthed(G)[1] === her);
check('each says why', /not on this clamp/.test(Crew.crewRefusal(G, away)) && /Ida Roe/.test(Crew.crewRefusal(G, hers2)),
      Crew.crewRefusal(G, away) + ' | ' + Crew.crewRefusal(G, hers2));
check('she says what she is short of', /a pilot/.test(Crew.wantsWords(her, false)) && !/pilot/.test(Crew.wantsWords(her, true)), Crew.wantsWords(her, false));
check('and cannot be ordered yet', /nobody aboard can helm/.test(F.canOrder(G, her, G.sys, other.id).why));

console.log('--- hiring ---');
/* Her clock a month stale with nobody aboard: nobody was there to be owed. */
her.wagesTo = G.t - 30 * DAY;
var p = hall()[0], fee = Crew.signingFee(p), c0 = G.ship.credits, mine0 = Crew.aboard(G.ship).length;
var r = Crew.hire(G, p, port.name, her);
check('the hand is on her books, not yours', r.ok && her.crew.length === 1 && her.crew[0].id === p.id && Crew.aboard(G.ship).length === mine0);
check('for the fee and nothing else', G.ship.credits === c0 - fee, c0 - G.ship.credits);
check('and is out of the hall', hall().every(function (q) { return q.id !== p.id; }));
check('the day and port are kept', her.crew[0].signedT === G.t && her.crew[0].signedAt === port.name);
check('no back pay from before they joined', Crew.payrollDue(her.crew, her.wagesTo, G.t).cr === 0);
check('the same hand is not signed twice', !Crew.hire(G, p, port.name, her).ok && her.crew.length === 1);
/* A second, with the first owed three days. */
her.wagesTo = G.t - 3 * DAY;
var q = hall()[0], c1 = G.ship.credits, owed = 3 * Crew.dailyWage(p);
Crew.hire(G, q, port.name, her);
check('a crew already aboard is paid what it is owed, and the new one is not', her.crew.length === 2 && G.ship.credits === c1 - Crew.signingFee(q) - owed && her.wagesTo === G.t,
      c1 - G.ship.credits);
var c2 = G.ship.credits; G.ship.credits = 1;
var z = Crew.hire(G, hall()[0], port.name, her);
check('too dear says by how much, and takes nothing', !z.ok && /short/.test(z.why) && G.ship.credits === 1 && her.crew.length === 2, z.why);
G.ship.credits = c2;
check('not onto a ship that is not here', !Crew.hire(G, hall()[0], port.name, away).ok && !(away.crew || []).length);

console.log('--- a pilot, and she can be sent ---');
her.crew.push(Crew.make('Tam Oake', 'pilot', 3, 'tam')); G.handsTaken['c|tam'] = 1;
var can = F.canOrder(G, her, G.sys, other.id);
check('with a pilot aboard the helm is no longer the objection', can.ok || !/helm/.test(can.why), can.why || 'ok');

console.log('--- walking across ---');
var c3 = G.ship.credits;
var m = Crew.moveHand(G, 'c|tam', her, G.ship);
check('a hand comes over to you, for nothing', m.ok && G.ship.crew.some(function (x) { return x.id === 'c|tam'; }) && !her.crew.some(function (x) { return x.id === 'c|tam'; }) && G.ship.credits === c3);
check('still yours, so still not in the hall', G.handsTaken['c|tam'] === 1);
G.ship.crew[G.ship.crew.length - 1].out = 'hull';
check('not while they are out on the hull', !Crew.moveHand(G, 'c|tam', G.ship, her).ok);
delete G.ship.crew[G.ship.crew.length - 1].out;
check('and back', Crew.moveHand(G, 'c|tam', G.ship, her).ok && her.crew.length === 3);
check('nobody is sent to a ship that is not here', !Crew.moveHand(G, 'c|tam', her, away).ok && her.crew.length === 3);
Crew.payOff(G, 'c|tam', her);
check('paid off her books, they look for work again', her.crew.length === 2 && !G.handsTaken['c|tam']);

console.log('--- the yard ---');
/* The yard is a window of its own (B, 2027-01-01), and its rows are asked
 * for by name; `press` is what Enter and a click both come to. */
G.panel = 0;
function spot(re) {
  var r = global.Screens.yardRows().filter(function (q) { return !q.disabled && re.test(q.label + '  ' + (q.sub || '')); })[0];
  return r ? { hint: r.label + '  ' + (r.sub || ''), fn: r.fn } : null;
}
function press(re) { var h = spot(re); if (!h) return false; h.fn(); H.frame(16); return true; }
function page(tab) { G.closeYard(); G.openYard(tab); H.frame(16); H.texts = []; H.frame(16); return H.texts.join('\n'); }
function find(re) { return !!spot(re); }
her.crew = []; G.crewFor = null;
page('fleet');
check('FLEET has a row to crew her', find(/HIRE CREW FOR HER/));
check('with what she wants in it', /a pilot/.test((spot(/HIRE CREW FOR HER/) || {}).hint || ''), (spot(/HIRE CREW FOR HER/) || {}).hint);
check('and it opens the crew page on her', press(/HIRE CREW FOR HER/) && G.yardTab === 'crew' && G.crewFor === her.id);
var tx = page('crew');
check('which says whose page it is', /HIRING FOR/.test(tx) && /\(o\) PEREGRINE/.test(tx) && /ABOARD THE PEREGRINE/.test(tx));
var first = hall()[0], n0 = Crew.aboard(G.ship).length, c4 = G.ship.credits;
function esc(n) { return n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
check('a click on a hand in the hall', find(new RegExp('^\\s*' + esc(first.name) + '  —  \\d+ cr')) && press(new RegExp('^\\s*' + esc(first.name) + '  —  \\d+ cr')));
check('signs them onto her and charges you', her.crew.length === 1 && her.crew[0].id === first.id && Crew.aboard(G.ship).length === n0 && G.ship.credits === c4 - Crew.signingFee(first));
page('crew');
check('the page goes back to your own ship', press(/\( \) .*you fly her/) && G.crewFor === null);
page('crew');
check('where her hand can be called across', find(new RegExp('⇄ ' + esc(first.name))) && press(new RegExp('⇄ ' + esc(first.name))) && her.crew.length === 0);
G.crewFor = her.id; her.orbit = { name: 'x' }; page('crew');
check('a ship that has left the clamp is not hired for', G.crewFor === null && !/HIRING FOR/.test(page('crew')));
delete her.orbit;
Crew.payOff(G, first.id);

console.log('--- in conversation ---');
var W = global.Galaxy;
var person = { id: 'hire|x', name: hall()[0].name, role: 'hand', forHire: hall()[0] };
var st = D.open(G, G.sys, port, person, G.t);
function ids() { return D.options(G, G.sys, port, st).map(function (o) { return o.id; }); }
check('(they are somebody looking for a berth)', D.kindOf(person) === 'hire', D.kindOf(person));
D.choose(G, G.sys, port, st, 0);
var si = ids().indexOf('sign');
check('signing is offered', si >= 0, ids().join(' '));
D.choose(G, G.sys, port, st, si);
var os = D.options(G, G.sys, port, st);
check('and asks which ship, with what each is short of', os.length === 4 && /Peregrine/.test(os[1].label) && /wants/.test(os[1].label), os.map(function (o) { return o.label; }).join(' | '));
D.choose(G, G.sys, port, st, 2);
check('think about it, and it can be asked again', !st.end && ids().indexOf('sign') >= 0 && her.crew.length === 0);
D.choose(G, G.sys, port, st, ids().indexOf('sign'));
D.choose(G, G.sys, port, st, 1);
check('named, they go to her', st.end && her.crew.length === 1 && her.crew[0].id === person.forHire.id, st.line);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
