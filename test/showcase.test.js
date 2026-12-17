/* showcase.test.js - the showcase start (2026-12-12).
 *
 *     node test/showcase.test.js
 *
 * Astra wanted one start that opens on what the game does best, for the
 * clip and for anyone following a link: ?start=showcase puts a Naval Cutter
 * on a polar survey orbit over Mirorais VI (kawartha s432/b6), every survey
 * instrument fitted and switched on. Pinned:
 *  - the place still exists in the seed: the star, the world, a terran
 *    world with an atmosphere below the orbit;
 *  - Sim.polarOrbit is polar against the world's OWN spin axis (not world
 *    z), circular, at the asked height, and level;
 *  - outfitShowcase fits the whole kit with nothing refused, leaves the
 *    scoop off without disturbing HULL_STANDARD for anyone else, and the
 *    survey switch accepts it with the reactor carrying it;
 *  - nothing about a showcase is ever saved over the seed's career.
 */
'use strict';
var path = require('path');
var ROOT = path.resolve(__dirname, '..');
global.window = global;

var pass = 0, fail = 0;
function check(n, c, d) {
  if (c) { pass++; console.log('  ok   ' + n + (d ? '   ' + d : '')); }
  else { fail++; console.log('  FAIL  ' + n + (d ? '   ' + d : '')); }
}

['vec3', 'rng', 'slipspace', 'kepler', 'economy', 'generate', 'rings', 'sim', 'combat', 'hulls',
 'construction', 'weather', 'survey', 'gravity', 'start', 'save'].forEach(function (m) {
  require(path.join(ROOT, 'src', m + '.js'));
});
var Galaxy = require(path.join(ROOT, 'src', 'galaxy.js'));
var V = global.V3 || global.Vec3 || global.V, Sim = global.Sim, C = global.Combat, Start = global.Start;
function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
function len(a) { return Math.sqrt(dot(a, a)); }
function cross(a, b) { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x }; }

var S = Start.SHOWCASE;
console.log('--- the place ---');
var gal = Galaxy.build(S.seed);
var star = gal.stars.filter(function (s) { return s.id === S.star; })[0];
check('the star is in the seed', !!star, star && star.name);
var sys = global.Gen.generateSystem(star.seed, Galaxy.systemOpts(gal, star));
var body = sys.byId[S.body];
check('and the world is in its system', !!body, body && body.name);
check('a world, not a moon of a giant', body && body.kind === 'planet', body && body.kind);
var alt = body.radius * (S.orbitR - 1);
check('the orbit clears the air', !body.atmosphere || alt > body.atmosphere.top * 1.1,
      Math.round(alt) + ' km above, air to ' + (body.atmosphere ? Math.round(body.atmosphere.top) : 0));

console.log('--- the orbit ---');
var t = 1e6;
var ship = Sim.polarOrbit(body, sys, t, alt, 0.4);
var bs = Sim.bodyState(body, sys, t);
var rel = sub(ship.pos, bs.pos), vrel = sub(ship.vel, bs.vel), r = len(rel);
var pole = Sim.spinPole(body);
var h = cross(rel, vrel);
check('at the asked radius', Math.abs(r / body.radius - S.orbitR) < 1e-6, (r / body.radius).toFixed(6) + ' R');
check('at circular speed', Math.abs(len(vrel) - Math.sqrt(body.mu / r)) < 1e-9 * len(vrel) + 1e-12);
check('polar against the world\'s own pole', Math.abs(dot(h, pole) / len(h)) < 1e-9,
      'tilt ' + ((body.rotation && body.rotation.tilt) || 0).toFixed(3) + ' rad');
check('starting on the equator', Math.abs(dot(rel, pole) / r) < 1e-9);
check('nose along her motion', dot(ship.fwd, vrel) / len(vrel) > 0.999999);
check('level: up is the local vertical', dot(ship.up, rel) / r > 0.999999);

console.log('--- the kit ---');
C.initShip(ship);
var stdBefore = C.HULL_STANDARD.slice();
var refused = Start.outfitShowcase(ship, { t: t });
check('nothing refused', refused.length === 0, refused.join('; '));
check('a Naval Cutter', ship.hullId === S.hull);
['reactor2', 'shieldsurvey', 'gravIV', 'magnetometer', 'metIII'].forEach(function (id) {
  var on = Object.keys(ship.fit).some(function (k) { return ship.fit[k] === id; });
  check('fitted: ' + id, on);
});
check('HULL_STANDARD put back for everyone else', JSON.stringify(C.HULL_STANDARD) === JSON.stringify(stdBefore));
var sw = C.setSurvey(ship, true);
check('the survey switch takes it', sw.ok && C.surveyOn(ship), sw.why);
var fs = C.fitSummary(ship);
check('and the reactor carries it all switched on', fs.powerUsedOn <= fs.powerCap, fs.powerUsedOn + ' / ' + fs.powerCap + ' MW');

console.log('--- the mining start (?start=mining) ---');
require(path.join(ROOT, 'src', 'mining.js'));
var MS = Start.MINING_START;
var mstar = gal.stars.filter(function (s) { return s.id === MS.star; })[0];
var msys = global.Gen.generateSystem(mstar.seed, Galaxy.systemOpts(gal, mstar));
var at = Start.miningStand(msys, 0);
check('the field and the rock are in the seed', !!at, at && mstar.name + ', ' + at.field.name);
var gap = len(sub(at.pos, at.rock.pos)) - at.rock.size;
check('she stands off its face, inside the beam', Math.abs(gap - MS.stand) < 1e-3 && gap < C.EQUIPMENT.mininglaser.range,
      gap.toFixed(3) + ' km');
check('matched with it', len(sub(at.vel, at.rock.vel)) < 1e-9);
var rocks = global.Mining.rocksNear({ here: mstar }, msys, at.pos, 0, 5);
var hit = global.Mining.rayRock(rocks, at.pos, at.fwd, C.EQUIPMENT.mininglaser.range);
check('and down the nose is that rock', hit && hit.rock.id === at.rock.id, hit && hit.rock.id);
check('which is metal', hit && hit.rock.kind === 'metal', hit && hit.rock.kind);
var firsts = [0, 1, 2].map(function (k) { return global.Mining.chunkOf({ here: mstar }, hit.rock, k, 2).cid; });
check('its first three pieces are ore', firsts.every(function (c) { return c === 'ores'; }), firsts.join(', '));
check('a mining head in the system to sell it at', msys.ports.some(Start.isMiningHead));
var digger = Sim.makeShip(at.pos, at.vel);
C.initShip(digger);
var mref = Start.outfitMining(digger, { t: 0 });
check('the whole kit fits', mref.length === 0, mref.join('; '));
check('and all of it is aboard', MS.fit.every(function (id) {
  return Object.keys(digger.fit).some(function (k) { return digger.fit[k] === id; }); }));
check('two drones, and no torpedo to be fined for', digger.drones === 2 && !digger.missiles);
C.setSurvey(digger, true);
var mf = C.fitSummary(digger);
check('the reactor carries it with the survey on', mf.powerUsedOn <= mf.powerCap, mf.powerUsedOn + ' / ' + mf.powerCap + ' MW');
check('HULL_STANDARD untouched again', JSON.stringify(C.HULL_STANDARD) === JSON.stringify(stdBefore));

/* THE GRAV-DRIVE AT THE MINING START (2026-12-12). The start is where a new
 * pilot meets a rock, so it is where she meets the drive: fitted, the rock
 * inside its reach from where she opens, the belt's claim already filed,
 * and a drone on the rock a few minutes and three keys later. */
console.log('--- the mining start: onto the rock ---');
require(path.join(ROOT, 'src', 'survey.js')); require(path.join(ROOT, 'src', 'claims.js'));
check('the grav-drive is in the kit', MS.fit.indexOf('gravdrive') >= 0);
check('the rock is big enough to stand on', at.rock.size >= Sim.ROCK_LAND_MIN && at.rock.size >= 0.1, at.rock.size.toFixed(3) + ' km');
check('and she opens inside the drive\'s reach of it', gap < Sim.GRAV_REACH, (gap * 1000).toFixed(0) + ' m of ' + (Sim.GRAV_REACH * 1000) + ' m');
var MG = { here: mstar, sys: msys, t: 0, ship: digger, drones: [], claims: {}, surveys: {}, extracted: {}, shattered: {} };
var papers = Start.miningPapers(MG, msys, 0);
check('the start files the belt\'s claim', papers && !!global.Claims.claimFor(MG, papers.key, 0), papers && papers.belt.name);
check('for nothing: it came with the ship', digger.credits === MS.credits, digger.credits + ' cr');
check('and the claim is the one a rock drone asks for', papers && papers.key === global.Claims.keyOf(MG, global.Claims.beltOf(msys, Sim.rockBody(msys, at.rock.id)).id));
digger.pos = { x: at.pos.x, y: at.pos.y, z: at.pos.z }; digger.vel = { x: at.vel.x, y: at.vel.y, z: at.vel.z };
digger.thrust = { x: 0, y: 0, z: 0 }; digger.throttle = 0;
var tg = Sim.toggleGravDrive(digger, MG, msys, 0);
check('Shift+K: the drive comes on', tg.ok && tg.on, tg.text || tg.why);
digger.gear = true;
var hullB = digger.hullHp, hh = 0.05;
for (var kk = 0; kk < 600 / hh && !digger.landed; kk++) {
  if (!digger.landed && !digger.crashed) Sim.advanceShip(digger, msys, MG.t, hh, 50);
  MG.t += hh;
  Sim.stepGravDrive(digger, MG, msys, MG.t, hh);
}
check('gear down, hands off: she is standing on the rock inside ten minutes', digger.landed && !digger.crashed && digger.landedOn && digger.landedOn.id === at.rock.id, 'in ' + MG.t.toFixed(0) + ' s');
check('with the hull untouched', digger.hullHp === hullB);
var plant = global.Claims.act(MG, msys, MG.t);
check('N: a drone goes down on it', plant.ok && MG.drones.length === 1 && MG.drones[0].body === at.rock.id && digger.drones === 1, plant.text || plant.why);

/* TWO CREW AT THE MINING START (Astra, 2026-12-16: "Two crew"). The link
 * exists to show the whole ladder, and its top rung - a frame on the rock,
 * or a crewed pod - takes two of your people (outposts.js POD_CREW). A
 * start that opens with nobody aboard can show the drone and stops there. */
console.log('--- the mining start: two crew aboard ---');
require(path.join(ROOT, 'src', 'crew.js')); require(path.join(ROOT, 'src', 'outposts.js'));
var mc = Start.miningCrew(S.seed);
check('two people', mc.length === 2, mc.map(function (p) { return p.name + ' (' + p.role + ' ' + p.rating + ')'; }).join(', '));
check('as many as a frame or a crewed pod takes', mc.length >= global.Outposts.POD_CREW, 'POD_CREW ' + global.Outposts.POD_CREW);
check('an engineer among them: the founders go engineers first', mc.some(function (p) { return p.role === 'engineer'; }));
check('the same two every time: drawn from the seed, not Math.random',
      JSON.stringify(Start.miningCrew(S.seed)) === JSON.stringify(mc));
check('named, with distinct ids', mc.every(function (p) { return p.name && p.id; }) && mc[0].id !== mc[1].id);
var crewed = { crew: [] };
Start.crewMining(crewed, S.seed);
check('crewMining puts both aboard, present and not out', global.Crew.present(crewed).length === 2);
Start.crewMining(crewed, S.seed);
check('and again does not double them', crewed.crew.length === 2);

console.log('--- never saved ---');
var mem = {};
global.localStorage = { setItem: function (k, v) { mem[k] = v; }, getItem: function (k) { return mem[k] || null; },
                        removeItem: function (k) { delete mem[k]; } };
var wrote = global.Save.store({ showcase: true, seed: S.seed, ship: ship });
check('Save.store refuses a showcase', wrote === false && Object.keys(mem).length === 0);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
