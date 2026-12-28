/* wingfight-scenario.js - one fight, set up the same way every time
 * (2026-12-28, Follow me stage 2).
 *
 * Not a test: it has no checks and is in no group. It is two things.
 *
 * REQUIRED, it hands test/wingfightplay.test.js the boot that file flies
 * in: the real game (wing-helpers.js -> headless-boot.js), Kestrel on
 * your wing 5 AU from the star with one pulse laser, a mining laser
 * beside it and a rating 5 gunner, and the helpers that stage an attacker
 * and step the clock.
 *
 * RUN, it plays one named fight and prints one line of JSON:
 *
 *     node test/wingfight-scenario.js guns
 *     node test/wingfight-scenario.js hurt
 *
 * The play test runs it twice, each in a process of its own, and compares
 * the two lines. That is the only honest way to ask "does the same fight
 * land the same shots?": every draw of hers is labelled with her id, the
 * slot and the count of shots she has ever fired (rec.shots), so a second
 * fight in one process starts from a different count and a different
 * clock and is rightly a different fight.
 */
'use strict';

function boot() {
  var T = require('./wing-helpers.js'), H = T.H, G = T.G;
  H.start(); G.tutorial = null;
  var V = global.V, Sim = global.Sim, Wing = global.Wing, Combat = global.Combat, WF = global.WingFight;
  var made = [], seen = { keys: {}, shots: [], frame: 0 }, watch = null;

  /* frames(n), frames(n, dt), frames(n, opt) or frames(n, dt, opt), as in
   * wingfight.test.js. `opt.hold` is [spec, km] or a list of those: before
   * each frame that ship is put that many km ahead of you at your
   * velocity. Your hull is mended every frame unless `opt.mortal`: a
   * fight left running would otherwise kill the test's player, and
   * Wing.rescuer would then board Kestrel and her record would be gone.
   * Every shot the watched ship fires is noted as it is seen.
   *
   * HER HULL IS MENDED EVERY FRAME TOO, unless `opt.herMortal`
   * (2026-12-28). When this helper was written nothing could hurt her.
   * Since the stage's last task the ship she hits shoots back, and a
   * pirate with a hull that outlasts the count would wear her under the
   * line she breaks off at in the middle of a section that is counting
   * her shots. The sections about her guns are not tests of her being
   * hurt, as none of this is a test of your dying; the ones that are
   * ask for `herMortal`. */
  function frames(n, dt, opt) {
    if (dt && typeof dt === 'object') { opt = dt; dt = undefined; }
    var held = !opt || !opt.hold ? [] : Array.isArray(opt.hold[0]) ? opt.hold : [opt.hold];
    for (var i = 0; i < n; i++) {
      for (var h = 0; h < held.length; h++) {
        var hs = held[h][0];
        if (hs && hs.live) { hs.live.pos = V.addScaled(G.ship.pos, G.ship.fwd, held[h][1]); hs.live.vel = V.clone(G.ship.vel); }
      }
      var before = watch ? (watch.shots || 0) : 0;
      H.frame(dt || 16);
      seen.frame++;
      if (!(opt && opt.mortal)) {
        G.ship.hullHp = G.ship.hullMax;
        /* AND YOUR SYSTEMS AND AIR (2026-12-28). The careers flown at the
         * end of the play test are minutes under fire and a day at warp:
         * a hit or a grain of dust takes your life support to nothing,
         * the hull alone was mended, and a player who cannot be shot
         * dead would have stopped breathing instead. A missing entry is
         * a whole system (systems.js health). */
        G.ship.sys = {}; G.ship.air = 1;
      }
      if (watch && !(opt && opt.herMortal)) {
        var ws = Wing.specOf(G.sys, watch);
        if (ws && ws.live && !ws.dead) { ws.hullHp = ws.hullMax; ws.shieldHp = ws.shieldMax; watch.hullHp = ws.hullHp; watch.shieldHp = ws.shieldHp; }
      }
      if (watch && (watch.shots || 0) > before && WF && WF.lastShot) {
        var ls = WF.lastShot;
        seen.keys[ls.key] = true;
        seen.shots.push([seen.frame, ls.key, ls.hit ? 1 : 0, ls.dmg]);
      }
    }
  }
  /* Long waits run at 20 frames a second, as wingplay.test.js does. */
  function seconds(sec, opt) { frames(Math.round(sec * 20), 50, opt); }
  function flying() {
    var s = G.ship;
    s.arrival = null; s.departed = null; s.padHold = null; s.landed = false; s.landedOn = null; s.landedAt = null;
    s.docked = null; s.crashed = false;
    G.market = null; G.keys = {}; G.aboard = null; G.walk = null; G.viewMode = 'cockpit'; G.warpIndex = 0; G.paused = false;
    G.autodock = null; G.arrival = null; G.corridorHold = 0; G.panel = 0; G.menu = null;
    if (G.cruise) H.key('z');
  }
  /* You and everyone on your wing, moved together to open space 5 AU from
   * the star. */
  function deepSpace() {
    var s = G.ship, star = (G.sys.stars || [G.sys.root])[0];
    var o = Sim.circularOrbit(star, G.sys, G.t, 5 * global.Gen.AU, 0.1, 0);
    var dp = V.sub(o.pos, s.pos), dv = V.sub(o.vel, s.vel);
    (G.sys.patrols || []).forEach(function (q) {
      if (q.follower && q.live) { q.live.pos = V.add(q.live.pos, dp); q.live.vel = V.add(q.live.vel, dv); }
    });
    s.pos = o.pos; s.vel = o.vel;
    flying();
    frames(2);
  }
  /* A ship in the sky, `km` ahead of you at your velocity. */
  function ship(id, kind, faction, name, km) {
    var s = G.ship;
    var sp = { id: id, kind: kind, faction: faction, cls: kind === 'police' ? 'police' : kind, name: name,
               className: name, color: '#f55', size: 0.05, accel: 0.03, mode: 'intercept', modeSince: 0, rail: { type: 'lifted' },
               live: { pos: V.addScaled(s.pos, s.fwd, km || 10), vel: V.clone(s.vel), fwd: V.clone(s.fwd), up: V.clone(s.up), right: V.clone(s.right) } };
    sp.live.spec = sp; sp.live.kind = kind; sp.live.id = id; sp.live.name = name; sp.live.cls = sp.cls;
    sp.live.className = name; sp.live.size = sp.size; sp.live.color = sp.color; sp.live.faction = faction;
    Combat.npcHull(sp);
    G.sys.patrols.push(sp); G.sys._ships = null;
    made.push(sp);
    return sp;
  }
  /* Every staged ship out of the sky, and nobody marked as having hit you. */
  function fresh() {
    G.sys.patrols = (G.sys.patrols || []).filter(function (o) { return made.indexOf(o) < 0; });
    made.length = 0;
    G.sys._ships = null;
    G.hitBy = null; G.lockFiredOn = null; G.navTarget = null;
    G.ship.hullHp = G.ship.hullMax;
  }
  /* TEST SHIPS NEED THEIR OWN IDS: Fleet.record builds one from the clock,
   * the hull and the count of fitted items. */
  function park(hull, name, crew) { var r = T.park(hull, name, crew); r.id += '|' + name; return r; }

  frames(5);
  var port = G.sys.byId[G.ship.docked];
  var portId = port.id;
  /* THE CAREERS OF THE PLAY TEST'S LAST SECTIONS (2026-12-28) are flown
   * from the dock and back to it, more than once, and across a load and a
   * jump, each of which builds the system afresh: so the port is looked
   * up by its id each time and never kept. */
  function thePort() { return G.sys.byId[portId]; }
  /* You and everyone on your wing, moved together to `km` off the port's
   * hull, at its velocity: the crossing home is not what any section is
   * about, as the crossing out (deepSpace) is not. */
  function offPort(km) {
    var s = G.ship, p = thePort();
    var ps = Sim.bodyState(p, G.sys, G.t), hs = Sim.bodyState(p.parentBody, G.sys, G.t);
    var to = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), p.radius + km);
    var dp = V.sub(to, s.pos), dv = V.sub(ps.vel, s.vel);
    (G.sys.patrols || []).forEach(function (q) {
      if (q.follower && q.live) { q.live.pos = V.add(q.live.pos, dp); q.live.vel = V.add(q.live.vel, dv); }
    });
    s.pos = to; s.vel = V.clone(ps.vel);
    flying();
  }
  /* Docked there, as the game docks you (Sim.dockShip: a ship marked
   * docked by hand has no berth under her and throws). From flight you
   * are first brought to 3 km off it with your wing, so a ship following
   * is inside the distance she berths from (wing.js BERTH_KM). */
  function dock() {
    if (!G.ship.docked) { offPort(3); frames(2); }
    Sim.dockShip(G.ship, thePort(), G.sys, G.t);
    frames(3);
  }
  /* Out of the dock and off to open space with whoever is told to follow:
   * undocked, 40 km off the port so a berthed ship lifts (wing.js
   * LIFT_CLEAR_KM), then 5 AU out with her, and `rec` put in her slot,
   * as the boot below does for the first Kestrel. */
  function slotIn(rec) {
    var q = Wing.specOf(G.sys, rec);
    if (!q || !q.live) return;
    var me = G.ship, o = q.slot.off;
    q.live.pos = V.add(me.pos, V.add(V.add(V.scale(me.right, o[0]), V.scale(me.up, o[1])), V.scale(me.fwd, o[2])));
    q.live.vel = V.clone(me.vel);
  }
  function launch(rec) {
    var s = G.ship, p = thePort();
    Sim.undockShip(s, G.sys, G.t, 0.003);
    var ps = Sim.bodyState(p, G.sys, G.t), hs = Sim.bodyState(p.parentBody, G.sys, G.t);
    s.pos = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), p.radius + 40); s.vel = V.clone(ps.vel);
    flying();
    frames(3);
    deepSpace();
    if (rec) slotIn(rec);
    seconds(5);
  }
  /* Whose hull `frames` mends: the ship the section is flying with. */
  function watchShip(rec) { watch = rec; }
  var gunner = T.person('gunner', 5); gunner.knack = 'marksman';
  var kes = park('talon', 'Kestrel', [T.person('pilot', 3), gunner]);
  kes.fit = { hardpoint0: 'phpulse', hardpoint1: 'mininglaser' };
  var fr = Wing.follow(G, kes, G.sys, G.t);
  /* Off the port, as you are a little after undocking, so she lifts. */
  (function () {
    var s = G.ship;
    Sim.undockShip(s, G.sys, G.t, 0.003);
    var ps = Sim.bodyState(port, G.sys, G.t), hs = Sim.bodyState(port.parentBody, G.sys, G.t);
    s.pos = V.addScaled(ps.pos, V.norm(V.sub(ps.pos, hs.pos)), port.radius + 40); s.vel = V.clone(ps.vel);
    flying();
  })();
  frames(3);
  deepSpace();
  var sp = Wing.specOf(G.sys, kes);
  /* In her slot before anything starts: lifted at the port she is some km
   * from it. */
  if (sp && sp.live) {
    var me = G.ship, o = sp.slot.off;
    sp.live.pos = V.add(me.pos, V.add(V.add(V.scale(me.right, o[0]), V.scale(me.up, o[1])), V.scale(me.fwd, o[2])));
    sp.live.vel = V.clone(me.vel);
  }
  seconds(5);
  watch = kes;
  return { T: T, H: H, G: G, V: V, Sim: Sim, Wing: Wing, Combat: Combat, WF: WF, port: port, kes: kes, followed: fr,
           spec: function () { return Wing.specOf(G.sys, kes); },
           frames: frames, seconds: seconds, flying: flying, deepSpace: deepSpace, ship: ship, fresh: fresh, park: park, seen: seen,
           thePort: thePort, offPort: offPort, dock: dock, launch: launch, slotIn: slotIn, watchShip: watchShip };
}

/* `guns`: a pirate with a hull that outlasts the count, held 6 km ahead,
 * named by hand as the ship that last hit you (so nothing here waits on
 * the roll of an NPC's shot at you, which is older than this stage and
 * not seeded), and 20 s of her guns. */
function guns() {
  var B = boot(), G = B.G;
  var pir = B.ship('s-pir', 'pirate', 'outlaw', 'Scrag', 6);
  pir.hostileToPlayer = true; pir.mode = 'attack';
  pir.hullMax = pir.hullHp = 1e9;
  G.hitBy = { id: pir.id, star: G.here.id, t: G.t };
  B.seen.shots.length = 0; B.seen.frame = 0;
  B.seconds(20, { hold: [pir, 6] });
  return { shots: B.seen.shots, fired: B.kes.shots || 0, hull: 1e9 - pir.hullHp };
}

/* `hurt`: Kestrel fighting a naval hunter you have fired on (so she has
 * her leave: it is the law), held 6 km ahead, named by hand as the ship
 * that last hit you, for 30 s with nobody mending her. She hits it, so
 * it answers her (wingfight.js aimAt), and every draw of that is seeded.
 * It prints one entry each time her hull or shield falls, and whether she
 * was lost in those 30 s, what was left in the frame she was lost, and
 * what had become of her pod by the end. Your own hull is
 * topped up each frame, so the unseeded roll of a shot at you changes
 * nothing it prints. */
function hurt() {
  var B = boot(), G = B.G, sp = B.spec();
  var law = G.sys.faction && G.sys.faction !== 'outlaw' ? G.sys.faction : 'mirven';
  var hun = B.ship('s-hun', 'navy', law, 'Black Wake', 6);
  hun.hunter = true; hun.hostileToPlayer = true; hun.onSight = true; hun.mode = 'attack';
  hun.hullMax = hun.hullHp = 1e9;
  hun.firedOnByYou = G.t;
  G.hitBy = { id: hun.id, star: G.here.id, t: G.t };
  var hits = [], id = B.kes.id, was = sp.hullHp + sp.shieldHp, lostAt = null, atLoss = null;
  function pods() { return (G.pods || []).filter(function (q) { return q.id === 'pod|' + id; }).length; }
  function inFleet() { return (G.fleet || []).some(function (r) { return r.id === id; }); }
  function inSky() { return (G.sys.patrols || []).some(function (o) { return o.follower && o.fleetId === id; }); }
  for (var f = 1; f <= 600; f++) {
    B.frames(1, 50, { hold: [hun, 6], herMortal: true });
    if (sp.dead) {
      /* The frame she was lost in: what was left then. Her pod may not
       * see out the 30 s (the hunter may turn on it; that is the pod's
       * own draw, shippod.js), so what became of it is printed apart. */
      if (lostAt === null) { lostAt = f; hits.push([f, 0, 0]); atLoss = { inFleet: inFleet(), inSky: inSky(), pods: pods() }; }
      if (inFleet() || inSky()) atLoss.back = f;
      continue;
    }
    var nowHp = sp.hullHp + sp.shieldHp;
    if (nowHp < was) hits.push([f, sp.hullHp, sp.shieldHp]);
    was = nowHp;
  }
  return { hits: hits, lost: lostAt, fired: B.kes.shots || 0, atLoss: atLoss,
           podAfter: pods(), roll: (G.lost || []).length };
}

if (require.main === module) {
  var what = process.argv[2], out = null;
  if (what === 'guns') out = guns();
  else if (what === 'hurt') out = hurt();
  else { console.error('wingfight-scenario: unknown scenario ' + what); process.exit(2); }
  console.log(JSON.stringify(out));
  process.exit(0);
}
module.exports = { boot: boot };
