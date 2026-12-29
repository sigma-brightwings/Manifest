#!/usr/bin/env node
/* run-tests.js — the suite in groups (Astra, 2026-11-02: "if the full test
 * suite isn't running, we have to break the tests into various suites").
 *
 *     node tools/run-tests.js              every group, in order
 *     node tools/run-tests.js ships combat just those groups
 *     node tools/run-tests.js --list       the groups and what is in them
 *     node tools/run-tests.js --stop       stop at the first failing file
 *
 * WHY THIS EXISTS. `npm test` was one 79-command `&&` chain. Three things
 * were wrong with that once the suite got big:
 *
 *   - It stopped at the first failure, so one red file hid the state of
 *     every file after it, and a rerun started from the top — fifteen
 *     minutes to get back to where it fell over.
 *   - There was no way to run "the part I touched". A change to the deck
 *     plan wants the ship-interior tests, not the economy.
 *   - When a file died of memory (berths.test.js, 2026-11-02, OOM-killed
 *     while two headless browsers ran beside it) the chain just stopped.
 *     Nothing said which file or how big it had got.
 *
 * So: named groups, each file in its own process (as before — the `&&`
 * chain already did that, and it is what keeps one file's heap from
 * stacking onto the next), run ONE AT A TIME (the machine this runs on has
 * the memory for one big file, not two), and every file reported with its
 * wall time and peak memory whether it passed or not. A summary at the end
 * names every failure; the exit code is non-zero if any file failed.
 *
 * Every test file must be in exactly one group. A new test nobody added
 * here would otherwise never run, which is the failure this whole repo is
 * built to avoid — so an ungrouped or double-grouped file is itself a
 * failure, reported before anything runs. */
'use strict';
var fs = require('fs');
var path = require('path');
var cp = require('child_process');
var os = require('os');

var ROOT = path.join(__dirname, '..');

/* The groups. Order within a group is the old chain's order; the heavy
 * files (render, berths, transfer — over a gigabyte each) are alone, so they can be run by themselves when
 * memory is short, and so their time does not hide inside another group's.
 * Peak memory and time as measured 2026-11-02 are in --list's output, not
 * here — they change, and a stale number in a comment is worse than none. */
var GROUPS = {
  core: [
    'tools/lint-globals.js', 'test/packed.test.js', 'test/packed-browser.test.js',
    'test/self.test.js', 'test/release.test.js', 'test/physics.test.js',
    'test/nodes.test.js', 'test/galaxy.test.js', 'test/universe-pin.test.js', 'test/weather.test.js', 'test/winds.test.js', 'test/climate.test.js', 'test/precip.test.js',
    'test/blacksites.test.js', 'test/intel.test.js', 'test/perfskips.test.js', 'test/glquiet.test.js',
    'test/orbitline.test.js', 'test/heading.test.js', 'test/airdata.test.js',
    'test/twilight.test.js', 'test/polar.test.js', 'test/rings.test.js', 'test/terrainbake.test.js',
    'test/magnetosphere.test.js', 'test/magnetometer.test.js', 'test/fieldlines.test.js', 'test/fieldswitch.test.js',
    'test/turningground.test.js', 'test/stars.test.js', 'test/starsurface.test.js', 'test/habitable.test.js', 'test/multiples.test.js',
    'test/saveroundtrip.test.js', 'test/stellar.test.js', 'test/magnetars.test.js', 'test/starvariants.test.js', 'test/starviewer.test.js', 'test/stormwind.test.js', 'test/radreading.test.js',
    'test/crawlerplay.test.js', 'test/gpucheck.test.js', 'test/makeshortcut.test.js', 'test/workshop.test.js'
  ],
  render: ['test/render.test.js'],
  view: [
    'test/meshpack.test.js', 'test/cockpit.test.js', 'test/panels.test.js', 'test/greebles.test.js', 'test/dressing.test.js', 'test/backrooms.test.js', 'test/barwindow.test.js',
    'test/hangar.test.js', 'test/berthlift.test.js', 'test/liftpanel.test.js', 'test/cruisesky.test.js', 'test/navsystem.test.js',
    'test/tear.test.js', 'test/arrival.test.js', 'test/shieldbrake.test.js', 'test/exotics.test.js', 'test/groundport-look.test.js', 'test/outworks.test.js',
    'test/galaxyzoom.test.js', 'test/surfaces.test.js', 'test/doorstencil.test.js', 'test/stationlift.test.js', 'test/liftrecess.test.js',
    'test/liftgates.test.js', 'test/textoverlap.test.js', 'test/stationberths.test.js', 'test/barsky.test.js', 'test/backroomsplay.test.js',
    'test/liftmouth.test.js', 'test/lifthead.test.js', 'test/railnose.test.js'
  ],
  berths: ['test/berths.test.js', 'test/berthrefusal.test.js', 'test/interiors.test.js', 'test/arrivalrest.test.js', 'test/flythrough.test.js', 'test/navyyard.test.js', 'test/stationsize.test.js', 'test/setdown.test.js', 'test/setdownplay.test.js', 'test/ridestop.test.js', 'test/ridepauses.test.js'],
  ships: [
    'test/meshcull.test.js', 'test/outside.test.js', 'test/wingfold.test.js', 'test/wholemesh.test.js',
    'test/ships.test.js', 'test/shipyard.test.js', 'test/start.test.js', 'test/showcase.test.js', 'test/devlaunch.test.js',
    'test/fleetdesk.test.js',
    'test/crew.test.js', 'test/hands.test.js', 'test/crewoffer.test.js', 'test/systems.test.js', 'test/fleet.test.js', 'test/fleettab.test.js', 'test/shipdeck.test.js', 'test/navaldeck.test.js', 'test/crawlerdecks.test.js', 'test/entrances.test.js', 'test/lockroom.test.js', 'test/liftshaft.test.js', 'test/reactorglow.test.js', 'test/hullwindows.test.js', 'test/deckselect.test.js', 'test/launchdeck.test.js', 'test/crawlerstack.test.js',
    'test/nosecockpit.test.js', 'test/walk.test.js', 'test/npc.test.js', 'test/crowds.test.js', 'test/fabfloor.test.js', 'test/suitjets.test.js',
    'test/wing.test.js', 'test/wingplay.test.js', 'test/wingtab.test.js', 'test/wingfight.test.js', 'test/wingfightplay.test.js', 'test/shippod.test.js',     // Follow me; on their own line so the long lines above stop conflicting
    'test/towers.test.js', 'test/patrolsize.test.js', 'test/airlock.test.js', 'test/rampride.test.js', 'test/bellymouth.test.js', 'test/hull-seal.test.js',
    'test/dialogue.test.js', 'test/boarding.test.js', 'test/boarding3.test.js', 'test/boardtube.test.js', 'test/beaten.test.js', 'test/surrendertube.test.js', 'test/docktube.test.js',
    'test/radioroom.test.js', 'test/crewstation.test.js', 'test/sciencestation.test.js'
  ],
  /* The exit transfer runs every port's carrier route: 2.2 GB, a heavy
   * file in the same class as berths, so it stands alone too. */
  transfer: ['test/transfer.test.js', 'test/lanes.test.js', 'test/streams.test.js', 'test/padrelease.test.js', 'test/railrelease.test.js', 'test/baylane.test.js', 'test/lockfloor.test.js', 'test/handfly.test.js', 'test/stationburn.test.js', 'test/landguide.test.js', 'test/reentry.test.js', 'test/airstep.test.js', 'test/reentryplay.test.js', 'test/descent.test.js', 'test/descentplay.test.js', 'test/landguideplay.test.js', 'test/landkeys.test.js', 'test/walltouch.test.js', 'test/liftcarry.test.js',
             'test/approachgate.test.js', 'test/autodockgate.test.js', 'test/porteviction.test.js',
              /* On its own line: the long one above is edited by every branch at once. */
              'test/standways.test.js'],
  combat: [
    'test/throttle.test.js',
    'test/mounts.test.js',
    'test/wokenlock.test.js',
    'test/seatkeys.test.js',
    'test/glassview.test.js', 'test/glassarrows.test.js', 'test/glassnames.test.js',
    'test/combat.test.js', 'test/renames.test.js', 'test/gunnery.test.js', 'test/frozenpoints.test.js', 'test/massdriver.test.js',
    'test/syndicate-fleet.test.js', 'test/aggression.test.js', 'test/band.test.js', 'test/npctraffic.test.js',
    'test/rendezvous.test.js', 'test/hunters.test.js', 'test/flights.test.js', 'test/civilians.test.js', 'test/turncoats.test.js', 'test/crookedlaw.test.js', 'test/doctrine.test.js',
    'test/stealth.test.js', 'test/mark.test.js', 'test/arms.test.js', 'test/guns.test.js', 'test/hullprofile.test.js', 'test/drives.test.js',
    'test/licence.test.js', 'test/clearanceagree.test.js', 'test/split.test.js', 'test/tithe.test.js',
    'test/wars.test.js', 'test/workoff.test.js', 'test/scars.test.js', 'test/conversions.test.js', 'test/milsats.test.js'
  ],
  economy: [
    'test/economy.test.js', 'test/npccache.test.js', 'test/cargocost.test.js', 'test/holdings.test.js', 'test/milfuel.test.js',
    'test/shiptrade.test.js', 'test/analysers.test.js', 'test/farms.test.js', 'test/microchips.test.js',
    'test/growth.test.js', 'test/construction.test.js', 'test/stations.test.js',
    'test/city-sites.test.js', 'test/upkeep.test.js', 'test/parcel.test.js',
    'test/tradeanalyser.test.js', 'test/tradingfirm.test.js', 'test/comsats.test.js', 'test/icons.test.js', 'test/islands.test.js',
    'test/appeal.test.js', 'test/tourism.test.js', 'test/resorts.test.js', 'test/seams.test.js', 'test/catalogue.test.js', 'test/lore.test.js'
  ],
  ground: [
    'test/survey.test.js', 'test/rockbody.test.js', 'test/rockshelf.test.js', 'test/rockwalk.test.js', 'test/rockstep.test.js', 'test/rockoutpost.test.js', 'test/rockoutpostscreen.test.js', 'test/rockport.test.js', 'test/habitat.test.js', 'test/rocklost.test.js', 'test/rocklanded.test.js', 'test/gravdrive.test.js', 'test/gravkey.test.js', 'test/rockdrone.test.js', 'test/pips.test.js', 'test/pipscreen.test.js', 'test/crewpod.test.js', 'test/surveyswitch.test.js', 'test/scanwhy.test.js', 'test/sweepkey.test.js', 'test/fieldview.test.js', 'test/sounder.test.js', 'test/weather-layer.test.js', 'test/guidance.test.js', 'test/charts.test.js', 'test/gravity.test.js', 'test/interior.test.js', 'test/magnetics.test.js', 'test/interior-cut.test.js', 'test/claims.test.js', 'test/outposts.test.js', 'test/digs.test.js', 'test/dronedrop.test.js', 'test/ground.test.js',
    'test/mining.test.js', 'test/prospectors.test.js', 'test/biomes.test.js',
    'test/seaplatform.test.js', 'test/sealaunch.test.js', 'test/portleave.test.js', 'test/jumpkeeps.test.js', 'test/chartafterload.test.js', 'test/shieldbrakeplay.test.js', 'test/padspot.test.js', 'test/liftoff.test.js', 'test/padwait.test.js'],
  /* The station and ship designers (2026-12-19). */
  design: ['test/stationplans.test.js', 'test/planedit.test.js', 'test/shipplans.test.js', 'test/customhull.test.js', 'test/customdeck.test.js', 'test/yarddesign.test.js', 'test/planfixes.test.js', 'test/planrules.test.js', 'test/ruleswork.test.js', 'test/planparts.test.js', 'test/plansfs.test.js', 'test/bakeplans.test.js', 'test/launcher.test.js', 'test/offline.test.js', 'test/designer.test.js'],
  story: [
    'test/arcs.test.js', 'test/patronage.test.js', 'test/fieldwork.test.js',
    'test/guild.test.js', 'test/dawdle.test.js', 'test/poaching.test.js',
    'test/captains.test.js', 'test/captain-stories.test.js', 'test/shipai.test.js',
    'test/messages.test.js', 'test/favours.test.js', 'test/rumours.test.js',
    'test/clipboard.test.js', 'test/journal.test.js', 'test/recap.test.js', 'test/reach.test.js', 'test/concourse.test.js', 'test/legends.test.js', 'test/houses.test.js', 'test/warstory.test.js', 'test/historypage.test.js', 'test/bartalk.test.js', 'test/groundports.test.js', 'test/launchabort.test.js', 'test/fixer.test.js', 'test/tutorial.test.js', 'test/tutorialgate.test.js', 'test/tutorialfleet.test.js', 'test/landlesson.test.js', 'test/newcareer.test.js', 'test/rescue.test.js', 'test/slipspace.test.js',
    'test/cruisedrive.test.js', 'test/intercept.test.js', 'test/autores.test.js',
    'test/radio.test.js', 'test/radiomail.test.js', 'test/radiocalls.test.js', 'test/radioread.test.js', 'test/radiomarket.test.js', 'test/fleetmail.test.js',
    'test/readerrules.test.js', 'test/orbitassist.test.js'
  ]
};

/* Every file under test/ that is a suite, and the lint, must be grouped
 * exactly once. */
function audit() {
  var seen = {}, problems = [];
  Object.keys(GROUPS).forEach(function (g) {
    GROUPS[g].forEach(function (f) {
      if (seen[f]) problems.push(f + ' is in both ' + seen[f] + ' and ' + g);
      else seen[f] = g;
      if (!fs.existsSync(path.join(ROOT, f))) problems.push(f + ' (group ' + g + ') does not exist');
    });
  });
  fs.readdirSync(path.join(ROOT, 'test')).forEach(function (n) {
    if (/\.test\.js$/.test(n) && !seen['test/' + n]) problems.push('test/' + n + ' is in no group — add it to tools/run-tests.js');
  });
  return problems;
}

/* Peak memory: the child reports its own maxRSS on exit through a preload,
 * into a file named in the environment. resourceUsage is the kernel's
 * number, so it is the real peak, not a sample that missed it. A file
 * killed outright (OOM) never runs its exit hook — then there is no
 * number, and that absence is reported as what it is. */
var PRELOAD = path.join(os.tmpdir(), 'manifest-maxrss-preload.js');
fs.writeFileSync(PRELOAD,
  "process.on('exit', function () { try { require('fs').writeFileSync(process.env.MANIFEST_RSS_OUT, String(process.resourceUsage().maxRSS)); } catch (e) {} });\n");

function runFile(f) {
  var out = path.join(os.tmpdir(), 'manifest-rss-' + process.pid + '-' + path.basename(f));
  try { fs.unlinkSync(out); } catch (e) {}
  var t0 = Date.now();
  var r = cp.spawnSync(process.execPath, ['--require', PRELOAD, f], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    env: Object.assign({}, process.env, { MANIFEST_RSS_OUT: out })
  });
  var ms = Date.now() - t0;
  var rss = null;
  try { rss = +fs.readFileSync(out, 'utf8') / 1024; fs.unlinkSync(out); } catch (e) {}
  var text = (r.stdout || '') + (r.stderr || '');
  var fails = text.split('\n').filter(function (l) { return /^\s*FAIL\b/.test(l); });
  var tally = (text.match(/(\d+) passed, (\d+) failed/g) || []).pop() || '';
  return {
    file: f, ok: r.status === 0, status: r.status, signal: r.signal, ms: ms, rssMB: rss,
    fails: fails, tally: tally, tail: text.trim().split('\n').slice(-6).join('\n')
  };
}

function fmtTime(ms) { return ms < 60000 ? (ms / 1000).toFixed(1) + ' s' : Math.floor(ms / 60000) + ' m ' + Math.round(ms % 60000 / 1000) + ' s'; }
function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }

var args = process.argv.slice(2);
var stop = args.indexOf('--stop') >= 0;
var wanted = args.filter(function (a) { return a[0] !== '-'; });

var problems = audit();
if (args.indexOf('--list') >= 0) {
  Object.keys(GROUPS).forEach(function (g) { console.log(pad(g, 9) + GROUPS[g].length + ' files: ' + GROUPS[g].map(function (f) { return path.basename(f).replace('.test.js', ''); }).join(', ')); });
  problems.forEach(function (p) { console.log('PROBLEM ' + p); });
  process.exit(problems.length ? 1 : 0);
}
if (problems.length) {
  problems.forEach(function (p) { console.log('FAIL  ' + p); });
  process.exit(1);
}
var unknown = wanted.filter(function (g) { return !GROUPS[g]; });
if (unknown.length) {
  console.log('No such group: ' + unknown.join(', ') + '. Groups: ' + Object.keys(GROUPS).join(', '));
  process.exit(1);
}
var groups = wanted.length ? wanted : Object.keys(GROUPS);

var results = [], t0 = Date.now(), stopped = false;
groups.forEach(function (g) {
  if (stopped) return;
  console.log('=== ' + g + ' (' + GROUPS[g].length + ') ===');
  GROUPS[g].forEach(function (f) {
    if (stopped) return;
    var r = runFile(f);
    r.group = g;
    results.push(r);
    var how = r.ok ? 'ok  ' : r.signal ? 'DIED' : 'FAIL';
    console.log('  ' + how + ' ' + pad(path.basename(f), 30) + pad(fmtTime(r.ms), 10) +
                pad(r.rssMB === null ? 'no peak (killed?)' : Math.round(r.rssMB) + ' MB', 12) + r.tally);
    if (!r.ok) {
      if (r.signal) console.log('       killed by ' + r.signal + (r.signal === 'SIGKILL' ? ' — most likely out of memory' : ''));
      (r.fails.length ? r.fails.slice(0, 12) : [r.tail]).forEach(function (l) { console.log('       ' + l.trim()); });
      if (stop) stopped = true;
    }
  });
});

var bad = results.filter(function (r) { return !r.ok; });
console.log('');
console.log(results.length + ' files, ' + (results.length - bad.length) + ' green, ' + bad.length + ' red, ' + fmtTime(Date.now() - t0) +
            (stopped ? ' (stopped at the first failure)' : ''));
var heavy = results.filter(function (r) { return r.rssMB !== null; }).sort(function (a, b) { return b.rssMB - a.rssMB; }).slice(0, 3);
if (heavy.length) console.log('heaviest: ' + heavy.map(function (r) { return path.basename(r.file) + ' ' + Math.round(r.rssMB) + ' MB'; }).join(', '));
bad.forEach(function (r) { console.log('  RED  ' + r.group + '/' + path.basename(r.file)); });
process.exit(bad.length ? 1 : 0);
