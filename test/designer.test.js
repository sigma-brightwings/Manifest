/* designer.test.js - the station and ship designer, booted for real
 * (2026-12-19).
 *
 *     node test/designer.test.js
 *
 * The launcher opens index.html?dev=1&design=orbit; the game boots its seed
 * and the designer takes the screen. Pinned: it opens and no save is
 * written; a stamp lays out a berth row; crew ways wait for the entry and
 * the ship paths (Astra: "After the entryway and ship pathing, then crew
 * elevators and catwalks can be added"), then go in; deleting a piece
 * takes its doors; a turned piece goes down turned; it draws without
 * throwing; keys and clicks reach it.
 */
global.__bootSearch = '?dev=1&design=orbit';
var H = require('./headless-boot.js');
var pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  ok   ' + name + (detail !== undefined ? '   ' + detail : '')); }
  else { fail++; console.log('  FAIL ' + name + (detail !== undefined ? '   ' + detail : '')); }
}
var G = H.G, D = global.Designer, SP = global.StationPlans;
H.frame(); H.frame();

console.log('opening');
check('the designer is open in orbit mode', D && D.isOpen(G) && G.designer.mode === 'orbit' && G.designer.plan.kind === 'orbit');
check('no title screen over it', !G.title);
check('no save is written while it is open', global.Save && global.Save.store ? global.Save.store(G) === false : true);
var drew = H.texts.join(' ');
check('it draws its palette and panel', /ORBIT DESIGNER/.test(drew) && /Entry/.test(drew) && /Berths/.test(drew), drew.slice(0, 80));

console.log('building');
check('picking a catwalk first is refused, with the reason', !D.pick(G, 'catwalk') && /after the entry/.test(G.designer.msg), G.designer.msg);
D.pick(G, 'lport'); var port = D.placeAt(G, 0, 0, { w: 60, d: 40 });
D.pick(G, 'approach'); var bay = D.placeAt(G, 4, 40, { w: 120, d: 120 });
D.stamp(G, 'berthRow'); var row = D.placeAt(G, 4 + 0, 160);
check('the berth row stamp lays out a spine and three berths', row && row.length === 4 &&
  ['spine', 'berthL', 'berthM', 'berthS'].every(function (id, i) { return row[i].id === id; }), G.designer.msg);
check('with a door from the spine to each berth', G.designer.plan.doors.length === 3);
D.pick(G, 'spine'); var link = D.placeAt(G, 0, 40, { w: 4, d: 120 });
check('a spine from the port up to the row', !!link, G.designer.msg);
D.door(G, port.uid, link.uid);
check('the checks see the entry and every ship path', G.designer.check.entry.ok && G.designer.check.ships.ok, JSON.stringify(G.designer.check.problems));
check('so the crew ways open', D.pick(G, 'catwalk'), G.designer.msg);
var cat = D.placeAt(G, -2, 60);
check('and a catwalk goes in', !!cat, G.designer.msg);

console.log('editing');
G.designer.sel = row[1].uid;
var doorsBefore = G.designer.plan.doors.length;
D.del(G);
check('deleting the L berth takes its door', G.designer.plan.doors.length === doorsBefore - 1 && !SP.byUid(G.designer.plan, row[1].uid));
D.pick(G, 'bar'); D.rotate(G); var bar = D.placeAt(G, -100, -100);
check('a turned bar goes down turned', bar && (bar.x1 - bar.x0) === SP.PIECES.bar.d, G.designer.msg);
H.key('PageDown'); H.key('n');
check('N adds a deck below', G.designer.plan.decks.length === 2 && G.designer.deck === 'd1');

console.log('keys and the mouse reach it');
H.key('p');
check('P shows the power layer', G.designer.power === true);
H.key('Escape');
check('Escape clears the tool', !G.designer.pieceId && !G.designer.sel);
check('the game did not take the keys (no flight, no menu)', !G.menu && !G.panel);
var dd = G.designer, v0 = dd.cam.scale;
D.mouse(G, { type: 'wheel', x: 600, y: 400, dy: -100 });
check('the wheel zooms the grid', dd.cam.scale > v0);
H.frame();
check('it still draws after all that', /PROBLEMS/.test(H.texts.join(' ')));


console.log('walk it');
H.key('PageUp');
H.key('w');
check('W puts you on foot in the plan', !!G.walk && G.walk.design === true, G.designer.msg);
H.frame(); H.frame();
check('and you stay on foot (not thrown off for want of a berth)', !!G.walk);
var planBefore = SP.stringify(G.designer.plan);
H.key('Escape');
check('Escape brings you back to the designer, plan unchanged', !G.walk && D.isOpen(G) && SP.stringify(G.designer.plan) === planBefore);

console.log('saving and the rules');
D.rename(G, 'Ring Yard');
check('a plan can be named', G.designer.plan.name === 'Ring Yard');
H.key('s');
check('with no plans folder, saving offers the file to download', G.designer.download && G.designer.download.name === 'Ring Yard.json' && /download/i.test(G.designer.msg), G.designer.msg);
check('and says it is a draft, and why', /draft/.test(G.designer.msg), G.designer.msg);
H.key('u');
check('U opens the rules page', G.designer.page === 'rules');
var s0 = SP.rules('orbit').berths.S[1];
D.ruleStep(G, 'S', 1, +1);
check('the S berth range can be raised', G.designer.rules.orbit.berths.S[1] === s0 + 1);
D.toggleRole(G, 'shipyard');
check('a plan can be marked for shipyards', G.designer.plan.suits.roles.indexOf('shipyard') >= 0);
H.frame();
check('the rules page draws', /RULES/.test(H.texts.join(' ')));


console.log('what the review found');
/* Naming happens on the canvas, not through prompt() - Electron's prompt
 * does not work, and a plan saved untitled would overwrite the last one. */
var prompted = false; global.prompt = function () { prompted = true; return null; };
G.designer.page = null;   // the rules page above is still open
G.designer.plan = SP.blank('orbit', 'untitled'); D.recheck(G);
H.key('s');
check('saving an untitled plan asks for a name on the canvas', G.designer.naming && !prompted, G.designer.msg);
['N', 'e', 'w', ' ', 'R', 'i', 'n', 'g'].forEach(function (k) { H.key(k); });
H.key('Enter');
check('typed and Enter: named, and saved', G.designer.plan.name === 'New Ring' && !G.designer.naming && G.designer.download && G.designer.download.name === 'New Ring.json', G.designer.msg);
H.key('t');
check('T renames', G.designer.naming);
H.key('Escape');
check('Escape leaves the name as it was', !G.designer.naming && G.designer.plan.name === 'New Ring');
/* A drag is in world axes already: turned or not, the box is what was dragged. */
D.pick(G, 'spine'); G.designer.rot = 90;
var before = G.designer.plan.pieces.length;
D.placeDragged(G, 500, 500, 530, 504);
var dragged = G.designer.plan.pieces[G.designer.plan.pieces.length - 1];
check('a 30 x 4 drag with R on is a 30 x 4 piece', G.designer.plan.pieces.length === before + 1 && dragged.x1 - dragged.x0 === 30 && dragged.z1 - dragged.z0 === 4,
  dragged && (dragged.x1 - dragged.x0) + ' x ' + (dragged.z1 - dragged.z0));
G.designer.rot = 0;
/* Rules the game does not read yet are labelled so. */
G.designer.page = 'rules'; H.frame();
var rtext = H.texts.join(' ');
check('the rules page shows berths and the share for an orbital plan', /L berths/.test(rtext) && /stand in for/.test(rtext), rtext.slice(0, 120));
check('and no switches for the rooms other systems need', !/Market desk: |Crew hall: |Bar: /.test(rtext));
check('every setting on it is one the game reads, or says when it will be', !/not yet read/.test(rtext) && /applies once the game builds from plans/.test(rtext));
var sh0 = SP.rules('orbit').share; D.shareStep(G, +0.05);
check('the share is the kind\'s rule, not the plan\'s', Math.abs(G.designer.rules.orbit.share - (sh0 + 0.05)) < 1e-9 && !('share' in G.designer.plan));
G.designer.rules = { orbit: { share: 0.3 } }; H.frame();
check('a partial rules file does not stop the page drawing', /RULES/.test(H.texts.join(' ')) && /PROBLEMS|THIS PLAN SUITS/.test(H.texts.join(' ')));
G.designer.page = null;


console.log('door kinds in the designer');
G.designer.page = null; G.designer.naming = null;
H.key('d');
check('D is door mode, a plain door to start', G.designer.doorMode && G.designer.doorKind === 'door');
H.key('b');
check('B in door mode turns it to a blast door', G.designer.doorKind === 'blast', G.designer.msg);
H.key('b'); H.key('b'); H.key('b');
check('and round the kinds back to a door', G.designer.doorKind === 'door');
H.key('Escape');
check('the angled cargo elevator is in the Elevators group', SP.PIECES.inclinelift && SP.PIECES.inclinelift.group === 'elevators');

console.log('the new screen, by its buttons (2026-12-28)');
/* A ship designer on the same boot: the mouse at the size a small laptop is. */
D.open(G, 'ship'); var W = 1366, Hh = 768, d2 = G.designer, UI = global.DesignerUI;
var pen = null;
function show() { var seen = [], real = {}; pen = new Proxy({}, { get: function (o, k) { if (k in o) return o[k]; return k === 'measureText' ? function (t) { return { width: String(t).length * 7 }; } : function (t, x, y) { if (k === 'fillText') seen.push({ s: String(t), x: x, y: y, al: o.textAlign }); }; }, set: function (o, k, v) { o[k] = v; return true; } }); D.draw(pen, G, W, Hh); return seen; }
function press(label) {
  var t = show().filter(function (q) { return q.s === label; }).pop();
  if (!t) return false;
  var x = t.x + (t.al === 'right' ? -4 : t.al === 'center' ? 0 : 4);
  D.mouse(G, { type: 'move', x: x, y: t.y - 4, button: 0 }, W, Hh); D.mouse(G, { type: 'down', x: x, y: t.y - 4, button: 0 }, W, Hh); D.mouse(G, { type: 'up', x: x, y: t.y - 4, button: 0 }, W, Hh);
  return true;
}
function go(type, x, z, more) { if (type === 'down') show();   /* a frame is drawn between two clicks */
  var v = UI.view(G, W, Hh), e = { type: type, x: v.sx(x), y: v.sy(z), button: 0 }; for (var k in more || {}) e[k] = more[k]; D.mouse(G, e, W, Hh); }
function drag(a, b, more) { go('down', a[0], a[1], more); go('move', (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, more); go('move', b[0], b[1], more); show(); go('up', b[0], b[1], more); }
function named(n) { return d2.plan.pieces.filter(function (p) { return SP.label(p) === n; })[0]; }
function mid(p) { return [(p.x0 + p.x1) / 2, (p.z0 + p.z1) / 2]; }
check('Open lists the game\'s ships', press('Open') && d2.page === 'open' && show().some(function (q) { return q.s === 'Talon Courier'; }));
var behind = d2.hot.filter(function (h) { return h.fn && h.y < UI.TOP; }).length;
check('and nothing behind the window can be clicked', behind === 0, behind);
check('a click opens one as a copy', press('Talon Courier') && d2.plan.name === 'Talon Courier copy' && d2.plan.pieces.length > 4 && !d2.page, d2.msg);
var talon = SP.stringify(d2.plan), radio = named('Radio room'), m0 = mid(radio);
drag(m0, [m0[0] + 0.5, m0[1] - 4]);
check('a room dragged along the passage, let go half a metre off it, snaps to it with its door', d2.check.problems.length === 0 && Math.abs(mid(radio)[1] - m0[1]) > 3 && radio.x0 === named('Passage').x1, d2.msg);
drag(mid(radio), [mid(radio)[0] + 0.5, mid(radio)[1]], { shift: true });
check('with Shift it stays where it is put', radio.x0 > named('Passage').x1 + 0.3);
D.key(G, 'z', { ctrlKey: true }); D.key(G, 'z', { ctrlKey: true });
check('Ctrl+Z twice, and she is as she was opened', SP.stringify(d2.plan) === talon, d2.msg);
press('Subsystems'); press('Medbay'); go('move', 9, -6); go('down', 9, -6); go('up', 9, -6); press('Hallway');
var med = named('Medbay');
drag(mid(med), mid(named('Passage')));
check('a hallway dragged from a loose room to the passage joins them', d2.check.reach.ok && !!named('Hallway'), d2.msg);
press('Move');
drag(mid(med), mid(named('Cockpit')));
check('no drag can lay one room over another', d2.plan.pieces.every(function (a, i) { return d2.plan.pieces.slice(i + 1).every(function (b) { return !SP.sharesDeck(a, b) || !SP.overlaps(a, b); }); }));
press('+ below'); press('Elevators'); press('Passenger lift'); d2.cam.z = -10; go('move', 0.3, -15.8); go('down', 0.3, -15.8); go('up', 0.3, -15.8);
var lf = named('Passenger lift');
check('a lift put down from the empty deck below joins both, with a door upstairs', lf && lf.decks.length === 2 && d2.plan.doors.some(function (q) { return q.a === lf.uid || q.b === lf.uid; }), d2.msg);
press('+ below');
check('and carries on to a third deck when there is one', lf.decks.length === 3, d2.msg);
H.key('Escape'); press('Undo');
check('Undo is a button too', d2.plan.decks.length === 2);
D.edit(G, function () { d2.plan.pieces.push({ uid: 'p900', id: 'cargo', decks: ['d0'], x0: 100, x1: 105, z0: 100, z1: 105, rot: 0 }); }); D.recheck(G);
check('a click on a problem goes to the room it is about', press('Cargo hold: no way to walk to it') && d2.sel === 'p900' && d2.cam.x > 90 && d2.deck === 'd0');
D.fresh(G); D.key(G, 'z', { ctrlKey: true });
check('New can be undone, so nothing on the table is lost', d2.plan.pieces.length > 4);

var on = d2.deck; D.toDeck(G, 'gone');
check('a deck that is not there cannot be gone to', d2.deck === on);

console.log('saving over another design');
var files = { Ring: 'x' }, wrote = [];
global.PlansBridge = { list: function () { return now({ ok: true, names: Object.keys(files) }); }, save: function (k, n, t) { wrote.push(n); files[n] = t; return now({ ok: true }); }, load: function (k, n) { return now({ ok: true, text: files[n] }); } };
/* A promise that has already come true, so the test can go on in a line. */
function now(v) { return { then: function (f) { var r = f(v); return r && r.then ? r : now(r); } }; }
D.rename(G, 'ring'); D.save(G);
check('a different design by that name is asked about first', wrote.length === 0 && d2.ask && /already a design/.test(d2.ask.text));
check('Keep both asks for another name', press('Keep both') && !d2.ask && d2.naming && wrote.length === 0);
H.key('Escape'); D.save(G); press('Replace it');
check('Replace it saves', wrote.join() === 'ring' && !d2.dirty);
D.save(G);
check('and after that it is its own file, and just saves', wrote.length === 2 && !d2.ask);
delete global.PlansBridge;


console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
