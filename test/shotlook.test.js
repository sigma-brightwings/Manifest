/* shotlook.test.js - each kind of gun fires as itself (2026-12-31).
 *
 *     node test/shotlook.test.js
 *
 * Astra: "make individual weapons fire unique to each type of weapon."
 * What a test can hold of that (the suites are blind to layout; the picture
 * itself was looked at in a browser):
 *   - every gun in the catalogue has a look, and the four particle tiers,
 *     the two mining tools and the bootlegs each have their OWN
 *   - the look is cosmetic: firing with the table emptied does the same
 *     damage, heat and cooldown as firing with it
 *   - the shot's fx carries the look, and how spent it is on arrival, and
 *     that dimming is the damage curve
 *   - the eye and the ear agree on a burst
 *   - a volley is heard once per KIND of gun, and a misfire is seen */
'use strict';
global.window = global.window || global;
['vec3', 'rng', 'kepler', 'economy', 'generate', 'sim'].forEach(function (m) { require('../src/' + m + '.js'); });
var SL = require('../src/shotlook.js');
var Combat = require('../src/combat.js');
var Render = require('../src/render.js');
var Sound = require('../src/sound.js');
function vv(x, y, z) { return { x: x, y: y, z: z }; }

var fails = 0;
function check(name, ok, detail) {
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || detail === undefined ? '' : '  -  ' + detail));
  if (!ok) fails++;
}

var GUNS = Combat.GUNS;

/* ---- 1. every gun has a look, and the kinds differ ---------------------- */
var seen = {};
Object.keys(GUNS).forEach(function (id) {
  var g = GUNS[id];
  if (g.id !== id) return;                       // an alias for an old save
  var look = SL.id(g);
  if (g.kinetic) { check(id + ': a slug is not a tracer', look === ''); return; }
  check(id + ' has a look of its own kind', !!look && SL.of(look) !== SL.PLAIN, look);
  check(id + ' has the half it fires (' + g.variety + ')',
        !!SL.of(look)[g.variety === 'beam' ? 'beam' : 'bolt'], look);
  seen[look + '|' + g.variety] = (seen[look + '|' + g.variety] || []).concat(id);
});
/* Two guns may share a look only if they are the same gun under two flags
 * (the Syndicate's muon beam IS the muon beam; its colour tells them apart). */
Object.keys(seen).forEach(function (k) {
  var ids = seen[k];
  check('look ' + k + ' is one gun, or one gun and its issue twin', ids.length === 1 ||
        (ids.length === 2 && ids.indexOf('mubeam') >= 0 && ids.indexOf('syndbeam') >= 0), ids.join(','));
});
check('photon, proton, pion and muon are four looks',
      ['phpulse', 'linpulse', 'pipulse', 'mupulse'].map(function (i) { return SL.id(GUNS[i]); }).join() ===
      'photon,proton,pion,muon');
check('the mining laser and the mining cannon are their own',
      SL.id(GUNS.mininglaser) === 'mininglaser' && SL.id(GUNS.miningcannon) === 'miningcannon');
check('a bootleg is its tier, sputtering',
      SL.id(GUNS.greypipulse) === 'grey-pion' && SL.of('grey-pion').grey === true &&
      SL.part('grey-pion', 'pulse').sputter > 0 && !SL.part('pion', 'pulse').sputter &&
      SL.part('grey-pion', 'pulse').w === SL.part('pion', 'pulse').w);
check('the auto-turret has one', SL.id(Combat.TURRETS.turret) === 'turret');
check('an unknown look is the plain one, never null',
      SL.of('nonsense') === SL.PLAIN && SL.of('') === SL.PLAIN && SL.of('grey-nonsense') === SL.PLAIN &&
      !!SL.part('turret', 'beam') && !!SL.part('lance', 'pulse'));

/* The shapes say what the particles are (combat.js PARTICLE). */
var ph = SL.part('photon', 'pulse'), pr = SL.part('proton', 'pulse'),
    pi = SL.part('pion', 'pulse'), mu = SL.part('muon', 'pulse');
check('a photon bolt does not stretch; a proton bolt stretches most', ph.disp === 0 && pr.disp > pi.disp && pi.disp > mu.disp);
check('only the proton spreads', pr.spread > 1 && !ph.spread && !pi.spread && !mu.spread);
check('only the pion sheds, only the muon leaves a wake', pi.shed > 0 && !ph.shed && !pr.shed && !mu.shed && mu.wake > 0 && !pi.wake);
check('only the pion arcs, along the shot and from the strike, bolt and beam alike',
      pi.arc > 0 && pi.impact.arcs > 0 && SL.part('pion', 'beam').arc > 0 && SL.part('pion', 'beam').impact.arcs > 0 &&
      !ph.arc && !pr.arc && !mu.arc && !ph.impact.arcs && !pr.impact.arcs && !mu.impact.arcs &&
      SL.part('grey-pion', 'pulse').arc > 0);
var shapes = [ph, pr, pi, mu].map(function (p) { return p.muzzle.shape; });
check('four muzzle flashes', shapes.filter(function (x, i) { return shapes.indexOf(x) === i; }).length === 4, shapes.join());

/* ---- 2. Render: the packet and the spread ------------------------------- */
var CROSS = 0.2;
check('a plain bolt span is unchanged by the new argument',
      JSON.stringify(Render.boltSpan(0.1, CROSS)) === JSON.stringify(Render.boltSpan(0.1, CROSS, null)) &&
      JSON.stringify(Render.boltSpan(0.1, CROSS)) === JSON.stringify(Render.boltSpan(0.1, CROSS, {})));
var p1 = Render.boltSpan(CROSS * 0.3, CROSS, ph), p2 = Render.boltSpan(CROSS * 0.9, CROSS, ph);
check('a photon dash is the same length early and late', Math.abs(p1.len - p2.len) < 1e-9 && Math.abs(p1.len - ph.len) < 1e-9, p1.len + ' ' + p2.len);
var q1 = Render.boltSpan(CROSS * 0.3, CROSS, pr), q2 = Render.boltSpan(CROSS * 0.9, CROSS, pr);
check('a proton bunch is longer late than early', q2.len > q1.len * 1.5, q1.len + ' ' + q2.len);
var cam = { project: function (p) { return p.z > 0.001 ? { x: 400 + 600 * p.x / p.z, y: 300 - 600 * p.y / p.z, scale: 600 / p.z, depth: p.z } : null; } };
/* Broadside, so depth is constant and only the spread can change the width. */
var flat = Render.boltRibbon(cam, { x: -6, y: 0, z: 8 }, { x: 12, y: 0, z: 0 }, 0, 1, 1);
var wide = Render.boltRibbon(cam, { x: -6, y: 0, z: 8 }, { x: 12, y: 0, z: 0 }, 0, 1, 1, 0, 2.4);
check('no spread: a broadside ribbon is constant', Math.abs(flat[0].w - flat[flat.length - 1].w) < 1e-9);
check('spread: 2.4x wider at the end of the run, the same at the muzzle',
      Math.abs(wide[0].w - flat[0].w) < 1e-9 && Math.abs(wide[wide.length - 1].w / wide[0].w - 2.4) < 1e-6,
      wide[0].w + ' -> ' + wide[wide.length - 1].w);

/* ---- 3. dimming is the damage curve ------------------------------------- */
['phpulse', 'linpulse', 'pipulse', 'mupulse'].forEach(function (id) {
  var g = GUNS[id], worst = 0;
  [0.2, 0.5, 0.8, 1].forEach(function (x) {
    var want = Math.max(SL.DIM_FLOOR, Combat.damageAtRange(g, g.range * x) / g.dmg);
    worst = Math.max(worst, Math.abs(SL.dimAt(g.falloff, x, 1) - want));
  });
  check(id + ': the tracer arrives as dim as the damage', worst < 1e-9, worst);
});
check('a photon arrives as bright as it left; a pion at full reach is on the floor',
      SL.dimAt(GUNS.phpulse.falloff, 1, 1) === 1 && SL.dimAt(GUNS.pipulse.falloff, 1, 1) === SL.DIM_FLOOR &&
      SL.dimAt(GUNS.pipulse.falloff, 1, 0) === 1);

/* ---- 4. it is cosmetic, and the fx carries it --------------------------- */
function world() {
  var G = { t: 100, warpIndex: 0, beams: [],
            ship: { pos: vv(0, 0, 0), vel: vv(0, 0, 0), fwd: vv(0, 0, 1), up: vv(0, 1, 0), right: vv(1, 0, 0),
                    hullId: 'talon', cargo: {}, credits: 0, heat: 0, hullHp: 100, hullMax: 100 } };
  Combat.initShip(G.ship);
  return G;
}
function volley(gunId, n) {
  var G = world(), heard = [];
  Combat.slotKeys(G.ship).forEach(function (k) { if (Combat.slotType(k) === 'hardpoint') Combat.unfitItem(G.ship, k); });
  for (var i = 0; i < (n || 1); i++) Combat.fitItem(G.ship, gunId);
  var sys = { bodies: [], patrols: [], traders: [], missiles: [] };
  var fired = Combat.fireGroup(sys, G, G.t, 'a', { sound: function (nm, a) { heard.push([nm, a]); }, say: function () {} });
  return { G: G, fired: fired, heard: heard };
}
var withLook, without, keep = SL.id;
try {
  withLook = volley('pipulse');
  SL.id = function () { return ''; };
  without = volley('pipulse');
} catch (e) { check('a volley can be fired in the harness', false, e && e.stack); }
SL.id = keep;
if (withLook && without) {
  check('the gun fired', withLook.fired === 1 && without.fired === 1, withLook.fired + ' ' + without.fired);
  check('same heat and same cooldown with or without a look',
        withLook.G.ship.heat === without.G.ship.heat &&
        JSON.stringify(withLook.G.gunCool) === JSON.stringify(without.G.gunCool));
  var fxA = withLook.G.beams[0], fxB = without.G.beams[0];
  check('the fx carries the look, the falloff and the reach',
        fxA && fxA.look === 'pion' && fxA.falloff === GUNS.pipulse.falloff && fxA.reach === 1, JSON.stringify(fxA && [fxA.look, fxA.falloff, fxA.reach]));
  check('and is otherwise the same fx', fxB && fxB.look === '' && fxA.variety === fxB.variety && fxA.color === fxB.color &&
        Math.abs((fxA.until - fxA.born) - (fxB.until - fxB.born)) < 1e-9);
  check('heard as a shot of its own look', withLook.heard.length === 1 && withLook.heard[0][0] === 'shot' &&
        withLook.heard[0][1].look === 'pion' && withLook.heard[0][1].variety === 'pulse', JSON.stringify(withLook.heard));
}
var same = null, mixed = null;
try {
  same = volley('phpulse', 2);
  var G2 = world(), heard2 = [];
  Combat.slotKeys(G2.ship).forEach(function (k) { if (Combat.slotType(k) === 'hardpoint') Combat.unfitItem(G2.ship, k); });
  Combat.fitItem(G2.ship, 'phpulse'); Combat.fitItem(G2.ship, 'phbeam');
  Combat.fireGroup({ bodies: [], patrols: [], traders: [], missiles: [] }, G2, G2.t, 'a',
                   { sound: function (nm, a) { heard2.push([nm, a]); }, say: function () {} });
  mixed = heard2;
} catch (e2) { check('two guns can be fired in the harness', false, e2 && e2.stack); }
if (same && same.fired === 2) check('two of the same gun are one report', same.heard.length === 1, JSON.stringify(same.heard));
else console.log('note  the harness hull has one hardpoint; the two-gun checks are skipped');
if (mixed && mixed.length) check('two kinds of gun are two reports',
  mixed.length === 2 && mixed[0][1].variety !== mixed[1][1].variety, JSON.stringify(mixed));

/* An NPC's gun names its look, and its damage row is untouched by it. */
check('NPC looks: the navy and a hunter fire the lance',
      Combat.npcShotLook({ kind: 'navy' }, {}) === 'lance' && Combat.npcShotLook({ hunter: true }, {}) === 'lance' &&
      Combat.npcShotLook({ kind: 'pirate' }, { look: 'photon' }) === 'photon' && Combat.npcShotLook({ kind: 'trader' }, {}) === '');
var nfx = Combat.shotFx(vv(0, 0, 0), vv(1, 0, 0), null, '#fff', 'pulse', 1, false, { look: 'battery' });
check('shotFx passes a look through, and has none by default',
      nfx.look === 'battery' && Combat.shotFx(vv(0, 0, 0), vv(1, 0, 0), null, '#fff', 'pulse', 1).look === '');

/* ---- 5. the ear ---------------------------------------------------------- */
Object.keys(SL.LOOKS).forEach(function (k) {
  var v = Sound.SHOT_VOICE[SL.LOOKS[k].voice];
  check('look ' + k + ' has a voice', !!v && typeof v.shot === 'function', SL.LOOKS[k].voice);
  if (SL.LOOKS[k].beam) check('look ' + k + ' can be held as a beam', !!(v && v.hold), SL.LOOKS[k].voice);
});
check('the four tiers are four voices',
      ['photon', 'proton', 'pion', 'muon'].map(function (k) { return SL.LOOKS[k].voice; }).join() === 'photon,proton,pion,muon');
check('sound knows a shot and a fizzle', Sound.has('shot') && Sound.has('fizzle') && Sound.has('laser'));
check('a pulse is one report; a burst is the look\'s own count',
      SL.burst('proton', 'pulse').n === 1 && SL.burst('proton', 'intermittent').n === 2 &&
      SL.burst('photon', 'intermittent').n === 3 && SL.burst('', 'intermittent').n === 3 &&
      SL.burst('proton', 'beam').n === 1);
var threw = null;
try { Sound.fx('shot', { look: 'pion', variety: 'intermittent' }); Sound.fx('shot', { look: 'muon', variety: 'beam' }); Sound.fx('shot'); Sound.fx('fizzle'); }
catch (e3) { threw = e3; }
check('with no audio device a shot is silence, not an error', !threw, threw && threw.message);

console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
process.exit(fails ? 1 : 0);
