/* faultwalk.test.js — a fault is somewhere you can walk to (faults.js in the game).
 *
 *     node test/faultwalk.test.js
 *
 * faults.test.js holds the arithmetic. This one plays it: damage arrives
 * while the game is running, the line that reports it says which room, the
 * fault is a thing on the deck with a label, E at it mends it over game
 * time, walking off stops the work, and a ship that is not yours shows none
 * of yours. Every frame is drawn (no H.lazy): the label under the crosshair
 * is written by the draw, and it is half of what is being tested.
 */
var H = require('./headless-boot.js');
var G = H.G, SS = global.ShipSystems, Faults = global.Faults, Render = global.Render, Combat = global.Combat;
var DL = require('../src/devlaunch.js') && global.DevLaunch;

var pass = 0, fail = 0;
function check(n, c, d) { if (c) pass++; else { fail++; console.log('  FAIL  ' + n + (d !== undefined ? '   ' + d : '')); } }
function near(a, b, e) { return Math.abs(a - b) <= (e || 1e-6); }
function boot(hull, crew) {
  DL.apply(G, DL.normalize({ seed: 'kawartha', where: { kind: 'orbit', radii: 1.7, pose: 'seat' },
    ship: { hull: hull }, fit: { standard: true, stock: true, items: [], force: true }, crew: { mode: 'none' } }), global.GameDev, { fresh: true });
  G.title = null; G.menu = null; G.tutorial = null; G.panel = 0;
  G.ship.crew = crew || []; G.sys.missiles = []; G.beams = [];
  H.frame();
}
function stand() { G.walk = null; G.station = null; G.panel = 0; G.viewMode = 'cockpit'; H.key(';'); H.frame(); return !!G.walk; }
function whole() { return Render.shipInterior(G.ship).plan; }
function view(deck) { var p = whole(); return p.decks ? p.decks[deck] : p; }
/* Stand the player at a fault, on its deck, and let a frame see it. */
function goTo(f) {
  var v = view(f.deck);
  if (G.walk.plan !== v) G.walk.plan = v;
  G.walk.x = f.x; G.walk.z = f.z; G.walk.pitch = 0;
  H.frame();
}
function faultItems() { return G.walk.plan.items.filter(function (i) { return i.kind === 'fault'; }); }
function press(k) { H.key(k); H.keyup(k); }
function shown(re) { return H.texts.some(function (t) { return re.test(t); }); }

console.log('--- damage in the seat, found on the deck ---');
boot('dart');
check('a whole ship has no faults', Faults.list(G.ship).length === 0);
SS.damage(G.ship, 'lifesupport', 0.3);
H.frame();
var f = Faults.list(G.ship)[0];
check('the next frame makes the loss a fault', Faults.list(G.ship).length === 1 && f && f.sys === 'lifesupport' && near(f.loss, 0.3));
check('with a place aboard, though nobody is on foot', f && f.room !== null && !G.walk, f && f.room);
check('in the life support room', f && whole().rooms.some(function (r) { return r.id === f.room && r.kind === 'lifesupport'; }), f && f.room);

check('up out of the seat', stand());
check('nothing is being mended yet', !G.walk.mend);
goTo(f);
var it = faultItems()[0];
check('the fault is a thing on this deck', faultItems().length === 1 && it && it.fault === f.id && it.x === f.x && it.z === f.z, faultItems().length);
check('and it is what is in front of you', G.walk.near === it, G.walk.near && G.walk.near.kind + ' ' + G.walk.near.label);
check('its label names the system and what is left', it && /life support/i.test(it.label) && /21\s*%/.test(it.label), it && it.label);
check('and says how long', it && /1 m 2\d s|8\d s/.test(it.label), it && it.label);
check('the prompt under the crosshair reads it', shown(/^E\s+—\s+.*life support/i), H.texts.filter(function (t) { return /^E /.test(t); }).join(' | '));

console.log('--- E mends it, over game time ---');
var h0 = SS.health(G.ship, 'lifesupport'), journal0 = (G.journal || []).length;
press('e');
check('E starts the work', G.walk.mend === f.id, G.walk.mend);
H.frame(50);
check('a frame of it has taken something off', f.loss < 0.3 && SS.health(G.ship, 'lifesupport') > h0, f.loss);
check('the label says it is being mended', /mending/i.test(it.label), it.label);
var loss1 = f.loss;
/* Walk off: the work stops, and what was done stays done. */
var away = whole().rooms.filter(function (r) { return r.kind === 'passage'; })[0];
G.walk.x = (away.x0 + away.x1) / 2; G.walk.z = (away.z0 + away.z1) / 2;
H.frame(50); H.frame(50);
var loss2 = f.loss;
H.frame(50); H.frame(50);
check('walking off stops it', !G.walk.mend && f.loss === loss2 && loss2 <= loss1, loss2 + ' then ' + f.loss);
goTo(f);
check('coming back does not start it by itself', !G.walk.mend && f.loss === loss2);
press('e');
var frames = 0, said = 0, lastMsg = G.message;
while (G.walk.mend && frames < 6000) {
  H.frame(50); frames++;
  if (G.message !== lastMsg) { lastMsg = G.message; if (/life support/i.test(lastMsg) && /mended|patched/i.test(lastMsg)) said++; }
}
check('it finishes', !G.walk.mend && frames < 6000, frames + ' frames');
check('at what hands can do: the remainder', near(f.loss, 0.3 * Faults.REMAIN, 1e-6), f.loss);
check('the system has the rest back', near(SS.health(G.ship, 'lifesupport'), 1 - 0.3 * Faults.REMAIN, 1e-6), SS.health(G.ship, 'lifesupport'));
check('it took game time, about what it said', frames * 0.05 > 40 && frames * 0.05 < 120, (frames * 0.05).toFixed(0) + ' s');
check('it says so once, with the new figure', said === 1 && /91\s*%/.test(lastMsg), said + ' · ' + lastMsg);
check('and the journal has it', (G.journal || []).length > journal0 || !G.journal, (G.journal || []).length);
H.frame();
check('the fault is still there, patched', faultItems().length === 1 && G.walk.near === it);
check('and its label is the refusal', /patched as far as hands can take it/.test(it.label), it.label);
var hp = SS.health(G.ship, 'lifesupport');
press('e'); H.frame(50); H.frame(50);
check('E at a patched fault mends nothing more', !G.walk.mend && SS.health(G.ship, 'lifesupport') === hp);
check('and says why', /patched as far as hands can take it/.test(G.message), G.message);

console.log('--- the line that reports damage says where ---');
G.walk = null; G.viewMode = 'cockpit'; H.frame();
var realRandom = Math.random;
/* A strike this frame, for certain: travel() rolls Math.random, and 0 is
 * under any chance at all. Put back straight after. */
G.ship.shield = null; G.ship.shieldHp = 0;
var before = Faults.list(G.ship).length;
Math.random = function () { return 0; };
try { H.frame(50); } finally { Math.random = realRandom; }
var struck = Faults.list(G.ship).filter(function (x) { return x.id !== f.id; });
check('a micrometeoroid strike makes a fault', struck.length >= 1 && Faults.list(G.ship).length > before, struck.length);
var log = (G.msgLog || []).map(function (m) { return m.text; }).join('\n') + '\n' + G.message;
var strikeLine = (log.match(/MICROMETEOROID STRIKE[^\n]*/) || [''])[0];
check('and its line ends with the room', struck[0] && strikeLine.indexOf(Faults.where(struck[0], whole())) > 0, strikeLine);
check('a strike is a strike', struck[0] && struck[0].kind === 'strike', struck[0] && struck[0].kind);

G.ship.sys = {}; H.frame();
check('made whole by other means, the faults are gone by the next frame', Faults.list(G.ship).length === 0, Faults.list(G.ship).length);
Math.random = function () { return 0; };
var hitLine = '';
try {
  var sayWas = G.hooks.say;
  G.hooks.say = function (m, s) { if (/ HIT — /.test(m)) hitLine = m; return sayWas(m, s); };
  G.ship.shieldHp = 0;
  Combat.damagePlayer(G, 30, G.hooks);
  G.hooks.say = sayWas;
} finally { Math.random = realRandom; }
var hitFault = Faults.list(G.ship)[0];
check('a hit that comes through the hull makes one too', !!hitFault && hitFault.kind === 'hit', hitFault && hitFault.kind);
check('and its line says the room as well', !!hitFault && hitLine.indexOf(Faults.where(hitFault, whole())) > 0, hitLine);

console.log('--- aboard somebody else ---');
G.ship.sys = {}; G.ship.hullHp = G.ship.hullMax; H.frame();
SS.damage(G.ship, 'drive', 0.3); H.frame();
stand();
var df = Faults.list(G.ship)[0];
goTo(df);
check('yours shows on your own deck', faultItems().length === 1);
/* Aboard another hull: the same record the boarding code makes, with a
 * route for the people she carries. The deck under the walker is left as
 * it is, which is the hard case: the very plan that held your faults. */
G.aboard = { ship: G.ship, route: { id: 'visit-test', name: 'Test Visitor', faction: G.ship.faction, cls: 'courier', souls: 0, size: 'M' }, port: null, how: 'tube' };
var threw = null;
try { H.frame(); } catch (e) { threw = e.message; }
check('a frame aboard her runs', threw === null, threw);
check('her deck shows none of your faults', faultItems().length === 0, faultItems().length);
check('and nothing in front of you there is one of yours', !G.walk.near || G.walk.near.kind !== 'fault');
var dl = df.loss; press('e'); H.frame(50); H.frame(50);
check('nor does E there mend it', df.loss === dl && !G.walk.mend, df.loss);
G.aboard = null;
H.frame();
check('back on your own, it is there again', faultItems().length === 1, faultItems().length);

console.log('--- a ship with decks ---');
boot('crawler');
SS.damage(G.ship, 'reactor', 0.25); SS.damage(G.ship, 'weapons', 0.2);
H.frame();
var fs = Faults.list(G.ship);
check('both placed, each on a deck she has', fs.length === 2 && fs.every(function (x) { return x.room !== null && whole().decks[x.deck]; }), fs.map(function (x) { return x.room + '@' + x.deck; }).join(' '));
stand();
var onBridge = fs.filter(function (x) { return x.deck === G.walk.plan.deck; }).length;
check('the deck you are on shows only its own', faultItems().length === onBridge, faultItems().length + ' of ' + onBridge);
goTo(fs[0]);
check('on its deck, the fault is there to use', faultItems().some(function (i) { return i.fault === fs[0].id; }) && G.walk.near && G.walk.near.fault === fs[0].id, G.walk.near && G.walk.near.label);
check('and its label says which deck in no more words than it needs', G.walk.near && G.walk.near.label.length < 90, G.walk.near && G.walk.near.label);

console.log('--- the console lists them ---');
boot('dart');
stand();
SS.damage(G.ship, 'reactor', 0.25); H.frame();
SS.damage(G.ship, 'reactor', 0.1); H.frame();
function consoleFrame() { G.lsConsole = { sel: 0 }; H.boxes = true; H.frame(); var b = H.textBoxes.slice(), t = H.texts.slice(); H.boxes = false; return { boxes: b, texts: t }; }
function faultRows(c) { return c.texts.filter(function (t) { return /^\s*└/.test(t); }); }
function boxOf(c, re) { return c.boxes.filter(function (b) { return re.test(b.s); })[0]; }
var c2 = consoleFrame(), rws = faultRows(c2), rf = Faults.list(G.ship, 'reactor');
check('two reactor faults, two rows', rws.length === 2, rws.join(' | '));
check('each names its room', rf.every(function (x) { return rws.some(function (t) { return t.indexOf(Faults.where(x, whole())) >= 0; }); }), rws.join(' | ') + '   wanted ' + Faults.where(rf[0], whole()));
check('the bigger one first, with its size', /25\s*%/.test(rws[0]) && /10\s*%/.test(rws[1]), rws.join(' | '));
check('and what hands would take over it', c2.texts.some(function (t) { return /^by hand\s+\d/.test(t); }), c2.texts.filter(function (t) { return /hand/.test(t); }).join(' | '));
var rowY = c2.boxes.filter(function (b) { return /^\s*└/.test(b.s); }).map(function (b) { return b.y0; });
var reactorY = boxOf(c2, /\d Reactor$/), driveY = boxOf(c2, /\d Drive$/);
check('under the reactor\'s row and above the next system\'s', reactorY && driveY && rowY.every(function (y) { return y > reactorY.y0 && y < driveY.y0; }), rowY.join(',') + ' between ' + (reactorY && reactorY.y0) + ' and ' + (driveY && driveY.y0));
check('a whole system has no rows of its own', rws.length === Faults.list(G.ship).length);
function fits(c, name) {
  var foot = boxOf(c, /^↑ ↓ pick/), title = boxOf(c, /SYSTEMS/);
  check(name + ': the footer is still on the screen', foot && foot.y1 <= 900 - 20, foot && foot.y1);
  /* The panel's own lines: from its title down to its footer. The function
   * bar along the bottom of the screen is under the footer and not its. */
  var body = c.boxes.filter(function (b) { return b !== foot && title && foot && b.y0 >= title.y0 && b.y0 < foot.y1 && b.x0 >= title.x0 - 4 && b.x1 <= title.x0 + 680; });
  check(name + ': every fault row is above the footer', foot && c.boxes.filter(function (b) { return /^\s*└/.test(b.s); }).every(function (b) { return b.y1 <= foot.y0 + 1; }));
  check(name + ': nothing is drawn over the footer', foot && body.every(function (b) { return b.y1 <= foot.y0 + 1; }), body.filter(function (b) { return b.y1 > foot.y0 + 1; }).map(function (b) { return b.s; }).join(' | '));
  var clash = [];
  for (var i = 0; i < body.length; i++) for (var j = i + 1; j < body.length; j++) {
    var p = body[i], q = body[j];
    if (p.x0 < q.x1 - 1 && q.x0 < p.x1 - 1 && p.y0 < q.y1 - 1 && q.y0 < p.y1 - 1) clash.push(p.s + ' / ' + q.s);
  }
  check(name + ': no line lands on another', clash.length === 0, clash.slice(0, 3).join(' || '));
}
fits(c2, 'two faults');
for (var more = 0; more < 6; more++) { SS.damage(G.ship, 'reactor', 0.02 + more * 0.003); H.frame(); }
SS.damage(G.ship, 'drive', 0.2); SS.damage(G.ship, 'shields', 0.2); SS.damage(G.ship, 'weapons', 0.2); SS.damage(G.ship, 'lifesupport', 0.2); H.frame();
var c8 = consoleFrame(), r8 = faultRows(c8);
check('eight reactor faults aboard', Faults.list(G.ship, 'reactor').length === 8);
check('the console shows the largest of them', r8.some(function (t) { return /25\s*%/.test(t); }), r8.join(' | '));
check('and counts the rest instead of listing them', r8.some(function (t) { return /and 6 more/.test(t); }) && r8.filter(function (t) { return t.indexOf('Reactor') >= 0 || /more/.test(t); }).length <= 3, r8.join(' | '));
check('every other damaged system still has its row', r8.length >= 3 + 4, r8.length);
fits(c8, 'twelve faults');
G.lsConsole = null; H.frame();

console.log('--- every fault can be reached, however many a system has ---');
/* The review's case: a fighter, hit again and again in the same system. */
boot('fighter');
for (var hn = 0; hn < 6; hn++) { SS.damage(G.ship, 'weapons', 0.06); SS.damage(G.ship, 'lifesupport', 0.05); H.frame(); }
stand();
var many = Faults.list(G.ship), unfaced = [];
many.forEach(function (mf) { goTo(mf); if (!G.walk.near || G.walk.near.fault !== mf.id) unfaced.push(mf.id + ' got ' + (G.walk.near && (G.walk.near.fault || G.walk.near.kind))); });
check('twelve faults aboard a fighter', many.length === 12, many.length);
check('standing at each one, it is the one you face', unfaced.length === 0, unfaced.join(', '));

console.log('--- what it costs a frame ---');
(function () {
  var s = { hullId: 'dart', hullMax: 80, crew: [] }; SS.init(s);
  var plan = Render.shipInterior(Object.assign({}, G.ship, { hullId: 'dart' })).plan;
  for (var i = 0; i < 20; i++) { SS.damage(s, SS.SYSTEMS[i % 5].id, 0.04); Faults.sync(s, plan); }
  check('twenty faults aboard', Faults.list(s).length === 20);
  var N = 20000, t0 = process.hrtime();
  for (var k = 0; k < N; k++) Faults.sync(s, null);
  var d = process.hrtime(t0), ms = (d[0] * 1e3 + d[1] / 1e6) / N;
  console.log('  per-frame reconcile, 20 faults: ' + (ms * 1000).toFixed(2) + ' microseconds');
  check('the reconcile is under 0.05 ms a frame', ms < 0.05, ms);
})();

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
