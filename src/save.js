/* save.js — the career, kept.
 *
 * The universe needs no saving: it is a pure function of the seed, which is
 * the whole architecture paying off at last. What gets written is only what
 * the player has done to it — where they are, what they own, what they owe,
 * and who remembers them. Everything else regenerates identically from the
 * seed on load.
 *
 * One save per seed, in localStorage, written automatically at every dock
 * (the natural "safe" moment, and the same one FE2 used) and on the page
 * being closed. Loading happens at boot if a save exists for the seed in
 * the URL; N (new game) deletes it deliberately. Storage can be absent or
 * refuse (private windows, headless tests), so every touch is guarded —
 * a save system must degrade to "no save system", never to a crash.
 */
(function (global) {
  'use strict';

  /* ---- version EPOCHS, not version numbers -------------------------------
   * readSlot and load discard a payload whose version does not match exactly,
   * so bumping this does not migrate old saves — it DELETES them. That makes
   * the version a blunt instrument, and the policy follows from that: it is
   * bumped for CLUSTERS of breaking changes, never for one.
   *
   * Bumping per change would mean every removal, however small, throws away
   * every career saved before it. Batching them means one boundary throws
   * away one generation of saves, and everything on either side of the
   * boundary is internally consistent.
   *
   * So a removal happens in TWO STEPS, and the gap between them is the whole
   * point:
   *
   *   1. STOP READING the field, and add it to DEPRECATED below. It is still
   *      written, so a save from before the change still loads and a save
   *      from after it still loads on an older build. Nothing breaks. This
   *      step is free and can happen any time.
   *
   *   2. At the NEXT epoch bump, delete everything on the shelf at once and
   *      empty it. That is the only moment a field actually stops being
   *      written, and it is the moment old saves are discarded anyway.
   *
   * The shelf is the part that makes this work rather than being a good
   * intention: without it, "we'll clean that up at the next bump" is a thing
   * nobody remembers, and the fields accumulate forever because removing one
   * on its own was never worth a bump.
   */
  /* EPOCH 2 — the Syndicate.
   *
   * Bumped because this is a cluster, not a change: galactic territory was
   * redrawn (balanced major cells, three pirate holds, minor powers),
   * permissivity was rebuilt on two axes (violence and corruption) instead
   * of one, and two commodities' worth of new economy hangs off both. A
   * career from epoch 1 is in a galaxy whose map no longer exists — the
   * same seed now draws different owners for a third of its stars — so
   * there is nothing to migrate it to.
   *
   * The rule this follows, and the reason it is not VERSION 5 by now: the
   * number moves for CLUSTERS of major changes, never per change. It is a
   * marker for "everything below this line can be removed without breaking
   * anything downstream of it in time", which is only useful if the lines
   * are far enough apart to be worth drawing. */
  /* EPOCH 3 — no-man's land (2026-10-24).
   *
   * The galaxy was redrawn: 450 stars on a 73 ly disc where there were 200
   * on 48, the empires holding compact cores with open space between them,
   * and the stars nobody holds generating EMPTY - no port, no market. A
   * career from epoch 2 is docked at ports, in systems and on courses that
   * no longer exist in the same seed, so there is nothing to migrate it to.
   * Astra chose it knowing that ("a new galaxy, so current saves won't
   * carry over"). The shelf was empty; nothing else goes with it. */
  /* EPOCH 4 — the pirates split from the Syndicate (2026-10-31).
   *
   * Territory was redrawn again: three pirate bands (pb0..pb2) now hold a
   * few systems each in the far reaches, as the Syndicate's muscle, and
   * the governments, police and traffic of those systems change with them.
   * Astra chose it knowing a career resets ("Bump, careers reset"). The
   * shelf was empty; nothing else goes with it. */
  /* EPOCH 5 — the star programme (2026-11-03, stars stage 2).
   *
   * The one deliberate break of doctrine 4 for the whole programme. Stage
   * 2 rebuilt where planets sit (a warm anchor world and a compact chain
   * through the habitable zone) and what the zone's worlds are, so every
   * seed's planets, ports, markets and traffic moved: a career from epoch
   * 4 is docked at a port that is no longer there. Astra chose it knowing
   * that: "we don't need to have saves be cross-compatible if we're
   * altering the star generation". LATER STAR STAGES (binaries, remnants,
   * the cluster's centre) RIDE THIS SAME EPOCH — bump once for the
   * programme, not once per stage. The shelf was empty; nothing else goes
   * with it. */
  /* EPOCH 6 — the disc got thicker (2026-11-13, v1.4 "Dodecahedron").
   *
   * CLUSTER_THICKNESS went from 7 ly of half-height to 18, so the cluster
   * reads 4.1:1 instead of about 10:1. That is not a display change: the
   * minimum-separation rejection and the max-hop nudge both read positions,
   * so every seed grows a DIFFERENT ARRANGEMENT of stars. A career from
   * epoch 5 is in a system whose neighbours, jump distances and fuel costs
   * have all moved, and whose own coordinates mean something else — the
   * same case as epoch 3, and there is nothing to migrate it to.
   *
   * Astra chose it knowing that: she had already said "we can break
   * existing saves" when the rotatable chart made the flatness visible, and
   * then picked the number ("very well with 18"). The shelf was empty;
   * nothing else goes with it. */
  var VERSION = 6;

  /* Written but no longer read. Delete the lot at the next epoch bump, then
   * empty this list. Each entry says what replaced it, because "why is this
   * still here" is the question a reader will actually have.
   *
   * Empty right now — the equipment change kept `gun`/`turret`/`shield`/
   * `heatshield` deliberately live rather than deprecated, since
   * Combat.migrateFit still reads them to rebuild a `fit` for a pre-slot
   * career. They are not on the shelf because they are not yet unread. */
  var DEPRECATED = [
    // { field: 'ship.oldThing', unreadSince: 'the X change', replacedBy: 'ship.newThing' }
  ];

  function key(seed) { return 'psg1|' + seed; }

  /* ---- manual slots ------------------------------------------------------
   * Two different things share one snapshot format, and keeping them
   * separate is the whole design:
   *
   *   the AUTOSAVE is per-seed, written for you at every dock and on the way
   *   out, and it is what "Continue" resumes. It is a bookmark.
   *
   *   the SLOTS are global rather than per-seed, written only when the
   *   player asks. A slot carries its own seed, so the main menu can list
   *   careers in different galaxies side by side and loading one is allowed
   *   to change which universe you are in. That is exactly what a per-seed
   *   slot could not do, and it is why they are not just numbered autosaves.
   *
   * Nothing migrates: the autosave key is untouched, so a career saved by
   * the previous version resumes exactly as it did. Slots simply did not
   * exist before, and an empty slot list is a correct one. */
  var SLOT_COUNT = 6;
  function slotKey(n) { return 'psg1|slot|' + n; }

  /* What a slot says about itself in the menu. Captured at save time as
   * plain strings rather than ids: the point of a slot list is to be
   * readable without generating six galaxies to look up six names. */
  function describe(G) {
    var where = null;
    try {
      if (G.ship && G.ship.docked && G.sys && G.sys.byId[G.ship.docked]) {
        where = G.sys.byId[G.ship.docked].name;
      } else if (G.ship && G.ship.landed && G.sys && G.sys.byId[G.ship.landed]) {
        where = G.sys.byId[G.ship.landed].name;
      } else if (global.Sim && G.sys) {
        var dom = global.Sim.dominantBody(G.ship.pos, G.sys, G.t);
        if (dom) where = 'near ' + dom.name;
      }
    } catch (e) { where = null; }
    return {
      seed: G.seed,
      system: (G.here && G.here.name) || G.seed,
      where: where || 'in flight',
      credits: (G.ship && G.ship.credits) || 0,
      hull: (G.ship && G.ship.hullId) || null,
      t: G.t,
      written: Date.now()
    };
  }

  /* An auto-label good enough that naming a slot is optional rather than a
   * chore: where you were is what you actually recognise a save by. */
  function autoLabel(G) {
    var d = describe(G);
    return d.where === 'in flight' ? (d.system + ' — in flight') : d.where;
  }

  function writeSlot(n, G, label) {
    var st = storage();
    if (!st || !slotValid(n)) return false;
    try {
      var rec = { v: VERSION, label: String(label || autoLabel(G)).slice(0, 40),
                  meta: describe(G), data: snapshot(G) };
      st.setItem(slotKey(n), JSON.stringify(rec));
      return true;
    } catch (e) { return false; }
  }

  /* ---- A SAVE AS A FILE (2026-11-19) ------------------------------------
   * Astra asked for a test career built for her. Slots live in the
   * browser's storage, which nothing outside the game can write to, so a
   * career goes in and out as a file: the slot's own record, as JSON. The
   * same record a slot holds, so it is checked the same way - a file from
   * another build's save VERSION is refused rather than half-loaded. */
  function recordText(G, label) {
    return JSON.stringify({ v: VERSION, label: String(label || autoLabel(G)).slice(0, 40),
                            meta: describe(G), data: snapshot(G) });
  }
  /* Parse a file's text into a slot record, or say why not. */
  function parseRecord(text) {
    var rec;
    try { rec = JSON.parse(text); } catch (e) { return { ok: false, why: 'that file is not a Manifest save' }; }
    if (!rec || typeof rec !== 'object' || !rec.data || !rec.meta) return { ok: false, why: 'that file is not a Manifest save' };
    if (rec.v !== VERSION || rec.data.v !== VERSION) {
      return { ok: false, why: 'that save is from another version of the game (save v' + rec.v + ', this build reads v' + VERSION + ')' };
    }
    return { ok: true, rec: rec };
  }
  /* Put a parsed record into slot n. */
  function writeRecord(n, rec) {
    var st = storage();
    if (!st || !slotValid(n)) return false;
    try { st.setItem(slotKey(n), JSON.stringify(rec)); return true; } catch (e) { return false; }
  }

  function readSlot(n) {
    var st = storage();
    if (!st || !slotValid(n)) return null;
    try {
      var raw = st.getItem(slotKey(n));
      if (!raw) return null;
      var rec = JSON.parse(raw);
      /* A slot whose payload is the wrong version is shown as empty rather
       * than offered and then failing halfway through a restore. */
      if (!rec || rec.v !== VERSION || !rec.data || rec.data.v !== VERSION) return null;
      return rec;
    } catch (e) { return null; }
  }

  function clearSlot(n) {
    var st = storage();
    if (!st || !slotValid(n)) return;
    try { st.removeItem(slotKey(n)); } catch (e) { /* fine */ }
  }

  function slotValid(n) { return n >= 1 && n <= SLOT_COUNT && n === Math.floor(n); }

  /* Always SLOT_COUNT entries, empty ones included — the menu draws a fixed
   * list of pads and a missing entry would silently renumber the rest. */
  function slots() {
    var out = [];
    for (var n = 1; n <= SLOT_COUNT; n++) {
      var rec = readSlot(n);
      out.push(rec ? { n: n, used: true, label: rec.label, meta: rec.meta }
                   : { n: n, used: false, label: null, meta: null });
    }
    return out;
  }


  function storage() {
    try {
      if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
    } catch (e) { /* accessor itself can throw */ }
    return null;
  }

  /* Everything mutable that is the player's, and nothing that is the
   * world's. Orientation vectors are saved whole — recomputing them would
   * be easy, but waking up pointed somewhere you weren't is disorienting in
   * the most literal sense. */
  /* SAVED MID-CRUISE, LOADED AT 6.7c (fixed 2026-10-19). Inside the cruise
   * bubble the hull's velocity is the cruise speed — up to CRUISE_MAX,
   * two million km/s — and nothing here knew about cruise, so an autosave
   * taken in it wrote that number down and a load dropped you into plain
   * flight at it: "speed 2000000.000 km/s", no bubble, no way to slow.
   * Found playing a save from the 18th. A save in cruise is now written as
   * the drop-out it would have been: the circular orbit you are standing
   * in, which is exactly what main.js's dropCruise hands back. */
  function circularHere(G) {
    var Sim = global.Sim, V = global.V;
    var dom = Sim && Sim.dominantBody(G.ship.pos, G.sys, G.t);
    if (!dom || !(dom.mu > 0)) return null;
    var bs = Sim.bodyState(dom, G.sys, G.t);
    var rel = V.sub(G.ship.pos, bs.pos), r = V.len(rel);
    if (r < 1e-6) return null;
    var up = V.scale(rel, 1 / r);
    var ref = Math.abs(up.z) < 0.9 ? { x: 0, y: 0, z: 1 } : { x: 0, y: 1, z: 0 };
    return V.addScaled(bs.vel, V.norm(V.cross(ref, up)), Math.sqrt(dom.mu / r));
  }
  /* And the saves already written that way. Nothing outside the bubble
   * flies at a twentieth of c — a torch at full burn for a month does not
   * get there — so a loaded velocity past that, relative to the body you
   * are near, can only be a cruise that was frozen into the file. */
  var FROZEN_CRUISE_KMS = 15000;
  function savedVel(G) {
    if (!G.cruise) return G.ship.vel;
    return circularHere(G) || G.ship.vel;
  }

  function snapshot(G) {
    var s = G.ship;
    return {
      v: VERSION,
      /* The least size each type of station was built when this was written
       * (besideGrownStation). Additive: none means before 2026-12-26, when a
       * navy yard's was navyYardMin, and none of that either means before the
       * 25th, when they were as they were dealt. */
      stationMin: (global.Gen && global.Gen.STATION_MIN) || null,
      seed: G.seed,
      t: G.t,
      here: G.here ? G.here.id : null,
      visited: Object.keys(G.visited || {}),
      /* Charted is a superset of visited in practice and a different fact
       * in principle: whose flag flies over a star, which can be bought at
       * a port without going there. Saved separately so a bought chart
       * survives a reload — it was paid for. */
      charted: Object.keys(G.charted || {}),
      /* THE INSTALLATIONS YOU HAVE FOUND (2026-11-10). A black site is on
       * no chart you can buy; the only record that it exists is the one
       * your own coil made, so it is saved as its own key. Values are the
       * epoch each was found at, kept as an object rather than a list so
       * the when survives too - a find is worth less the older it is when
       * you come to sell it. Additive: an older career has none, which
       * reads as "found nothing yet", and that is exactly true. */
      patron: G.patron || {},
      /* WHAT THE CARTOGRAPHERS HAVE PAID YOU (charts.js, 2026-11-13), and
       * which powers charting has already pleased. The per-sheet record of
       * WHAT is published rides on the survey record itself (pubCov), which
       * is saved field by field above, so a reload cannot sell the same
       * sheet twice. Additive: an older career has published nothing, which
       * is exactly true. */
      carto: G.carto || null,
      /* SOMEBODY ON THE HULL, anybody adrift on a beacon, and what hands
       * have heard about you (outside.js, 2026-11-13). The air runs down
       * on the clock, so a reload must not hand a dying hand a fresh
       * candle - nor a captain who left one a clean name. Additive: an
       * older career has none of these, which reads as nobody outside,
       * nobody adrift, and a name nothing is known against. */
      outside: G.outside || null,
      adrift: G.adrift || [],
      crewRep: G.crewRep || 0,
      /* WHAT BECAME OF A SHIP OF YOURS THAT WAS LOST (shippod.js, 2026-12-28,
       * Follow me stage 2). `pods`: the one pod each lost ship left, as a
       * plain record on a clock: who is in it, the orbit it rides (elements,
       * never a position, which would be stale on the next load) and the
       * hour a tender is due. Its ship in the sky is rebuilt from this and
       * is never stored. `ashore`: people a tender landed, at which port,
       * so they are on that port's hiring list. `lost`: the roll of those
       * who were not saved; never capped, because the journal is capped
       * and cannot be the roll. All three additive: an older career loads
       * with none of each, and the version stays where it was. */
      pods: G.pods || [],
      ashore: G.ashore || [],
      lost: G.lost || [],
      /* WHAT HE HAS LAID EYES ON (catalogue.js, fixed 2026-11-14).
       * Catalogue.note makes a promise in its own comment - that an
       * item a captain has owned and sold stays in his reference - and
       * this was the one record that never reached the slot, so every
       * reload quietly shortened his library back to what was aboard.
       * Additive: an older save carries none, which restores as a
       * reference holding only what is in the racks today, which is
       * exactly what that career had before this line existed. */
      seenItems: G.seenItems || {},
      /* WHAT YOU HAVE OVERHEARD of the founding story (legends.js), which
       * builds the encyclopedia's WHAT THEY SAY pages. Additive: an older
       * save has none, and restores as a career that has heard nothing. */
      heardLore: G.heardLore || {},
      /* WHAT YOU HAVE SOLD, AND TO WHOM (intel.js). The risk model is
       * entirely a function of this, so a reload must not launder it. */
      intel: G.intel || {},
      /* THE OPEN BAND (band.js). Saved so that a reload in the middle of
       * flying at somebody's distress call does not lose the call. It
       * prunes itself on the next read: an entry whose incident is over
       * drops off on its own clock. */
      band: Array.isArray(G.band) ? G.band : [],
      /* A quiet transfer you bought into, took, or told somebody about
       * (rendezvous.js), and the systems where they are lying low
       * because of it. */
      rvDone: G.rvDone || {},
      rvBlown: G.rvBlown || {},
      found: G.found || {},
      /* And which latent installations a career has been pointed at, so a
       * reload does not quietly take one back out of the world again. */
      revealed: G.revealed || {},
      ship: {
        pos: s.pos, vel: savedVel(G), fwd: s.fwd, up: s.up, right: s.right,
        /* Standing on open ground (rung 2): the spot on the world, which
         * turns with it, not the position, which was only true at save. */
        landedAt: (s.landed && !s.crashed && s.landedAt) ? s.landedAt : null,
        /* The grav-drive's switch (2026-12-12). Additive: absent is off. */
        gravOn: !!s.gravOn,
        fuel: s.fuel, thrusterFuel: s.thrusterFuel, milFuel: s.milFuel || 0,
        /* Whether the military drive is armed. Additive and undefined-safe:
         * Slipspace.milRunning treats anything but an explicit false as
         * armed, so a career that predates the drive loads with no drive to
         * arm and reads correctly either way. */
        milArmed: s.milArmed,
        /* THE SURVEY SWITCH (2026-12-12, Astra's playtest). Additive: an
         * older career has no flag, which loads as off - the default. Its
         * spin-up is not saved; a reload spins up again. */
        surveyOn: s.surveyOn === true,
        /* THE SURVEY POWER BOOST (2027-01-01; combat.js, survey.js):
         * 0 OFF, 1 HALF, 2 ALL of the spare reactor power to the survey
         * instruments. Additive, and the version stays where it is: an
         * older career has no field, which loads as OFF. */
        surveyBoost: s.surveyBoost === 1 || s.surveyBoost === 2 ? s.surveyBoost : 0,
        /* Which ordnance is racked and how bad the crate is. Additive: an
         * older career comes back with an undefined type, which fireMissile
         * reads as a Hawk — exactly what it was carrying. */
        missileId: s.missileId, missileBatch: s.missileBatch,
        /* THE PEOPLE ABOARD. Additive: a career from before crew loads
         * with nobody on the deck, which is what it had — and on a hull
         * that needs a gunner, that is a turret that will not fire until
         * one is hired, which is the rule working rather than the save
         * being wrong. */
        crew: (s.crew || []).slice(),
        /* And what they are paid up to. Absent in an older career, which
         * settleAccounts reads as "starts now" rather than as a decade of
         * back pay. */
        wagesTo: s.wagesTo,
        /* WHAT IS OWED AGAINST THE HULL. Additive and absent in any career
         * from before the lien existed, which loads as "nothing owed" — the
         * right answer, and the reason this needs no version bump. */
        lien: s.lien ? { cr: s.lien.cr, who: s.lien.who, at: s.lien.at } : null,
        /* ON THE CABLE. Saved so a tow survives a reload rather than
         * dropping the hull back into the dark with dry tanks and a paid
         * bill — which would be the worst of every world. `from` is a
         * position and the destination is an id, so nothing live is in it. */
        tow: s.tow ? { port: s.tow.port, at: s.tow.at, dur: s.tow.dur,
                       from: { x: s.tow.from.x, y: s.tow.from.y, z: s.tow.from.z },
                       fromVel: s.tow.fromVel ? { x: s.tow.fromVel.x, y: s.tow.fromVel.y, z: s.tow.fromVel.z } : null,
                       handedOff: !!s.tow.handedOff,
                 tug: s.tow.tug || null, planted: s.tow.planted || null,
                 framed: s.tow.framed || null } : null,
        /* The racks themselves, copied rather than referenced so a later
         * shot cannot edit a snapshot that has already been taken. The two
         * fields above are the ARMED rack's view of this and are written
         * anyway, so a save made now still loads in a build that predates
         * racks — the old fields say what is on the trigger, which is what
         * that build would have read. */
        racks: (function () {
          var out = {}, src = s.racks || {};
          for (var rk in src) {
            if (!src[rk] || !(src[rk].n > 0)) continue;
            out[rk] = { id: src[rk].id || rk, n: src[rk].n, batch: src[rk].batch };
            /* Which mount it sits in (Combat.mountsOf), so its key survives a load. */
            if (src[rk].mount >= 1) out[rk].mount = src[rk].mount;
          }
          return out;
        })(),
        missileSeq: s.missileSeq,
        cargo: s.cargo, credits: s.credits, drones: s.drones || 0, crewPods: s.crewPods || 0, comsats: s.comsats || 0,
        hot: s.hot || {}, hotDrones: s.hotDrones || 0,
        /* WHO IS IN THE BACK. Seats are derived from the fitting and come
         * back on their own; people are not, so they are written. A save
         * that dropped them would land the ship with live passage
         * contracts and nobody aboard to deliver. */
        passengers: s.passengers || 0,
        /* A career saved MID-ARRIVAL comes back parked. During the lift
         * ride `docked` is still null and the ship's recorded position is
         * half way down a shaft — restoring that literally would put the
         * hull in free flight inside solid rock. Recording the destination
         * instead means load re-docks it at the berth, which is also the
         * honest reading: you were on your way in, so you arrived.
         * Additive, and old saves have no `arrival` to consult. */
        /* And the same for the hold over the exit pad (Sim.stepPadHold,
         * 2026-11-02): `padHold` is not written, so restoring the position
         * alone would hand back a hull hanging over the pad with nothing
         * holding it — on a heavy world, the fall-back-and-crash the hold
         * exists to prevent. Saved there, it comes back in the berth. */
        docked: s.docked || (s.arrival ? s.arrival.port : null) || (s.padHold ? s.padHold.port : null),
        /* THE HEAVY BAY SHE WAS LENT (combat.js grantClearance, 2026-11-03).
         * Not written, a ship saved in a lent heavy bay came back through
         * Sim.assignBerth without it and was parked in a small berth her
         * hull does not fit. A port id or null; additive, and an older
         * save without it loads as "not lent", which it was. */
        lentBay: s.lentBay || null,
        hullId: s.hullId, hullHp: s.hullHp,
        /* Additive (scars.js, 2026-12-21): her scars last until a yard
         * repairs her, so a reload keeps them. Absent reads as unmarked. */
        scars: global.Scars ? global.Scars.pack(s) : null,
        /* Additive (systems.js, 2026-11-09): what is broken, the air left,
         * where the power is, and the patch in hand. All absent from older
         * saves, and absent reads as a whole ship on balanced pips. */
        sys: s.sys || {}, air: s.air != null ? s.air : 1,
        pips: s.pips || null, repairJob: s.repairJob || null,
        /* Additive (faults.js, 2026-12-30): where aboard that damage is.
         * Absent from every older save, and absent reads as none: the
         * first frame then gives each damaged system one fault, from a
         * seeded stream, so it is the same corridor on every load. */
        faults: global.Faults ? global.Faults.pack(s) : null,
        paxHypoxia: s.paxHypoxia || 0,
        /* Additive (sim.js toggleWings, 2026-12-24): her wings folded by
         * her pilot. Absent reads as open, which an older save's were. */
        wingsFolded: !!s.wingsFolded,
        /* Additive (sim.js toggleWingStow, 2026-12-25): false when her pilot
         * has her parked with her wings as left. Absent reads as on. */
        wingStow: s.wingStow !== false,
        /* Additive (stellar.js, 2026-12-16): the pilot's radiation dose and
         * the passengers' shared one, Sv. Each crew member's rides on their own
         * record in `crew`. Absent reads as none, which an older save was. */
        dose: s.dose || 0, paxDose: s.paxDose || 0,
        /* Additive: the outside a hull is wearing, when it is not its own. */
        meshKind: s.meshKind || null,
        /* The four legacy fields are still written, and deliberately so:
         * they are what an older build would read if a save travelled
         * backwards, and they cost four strings. `fit` is the truth. */
        gun: s.gun, turret: s.turret, shield: s.shield,
        heatshield: s.heatshield,
        shieldHp: s.shieldHp, shieldRing: s.shieldRing || 0, missiles: s.missiles, sinks: s.sinks, decoys: s.decoys || 0,
        fit: s.fit || {},
        /* Which trigger each hardpoint answers to. Additive, and absent
         * from every save written before fire groups existed — groupOf()
         * reads a missing entry as group A, so an old career comes back
         * firing everything on the primary trigger, which is exactly what
         * it was doing before the update. No version bump: a bump does not
         * migrate old saves, it deletes them. */
        groups: s.groups || {},
        /* Hardpoints cut out of her hold (combat.js HOLD INTO A HARDPOINT,
         * 2026-11-20). Additive: an older career has none, which it had. */
        conv: s.conv || null,
        /* Named things belong to the pilot, not the hull. */
        reg: s.reg || null, shipName: s.shipName || null,
        /* WHAT SHE IS PRETENDING TO BE (captains.js, step 2). Additive: an
         * older career has no disguise and flies its own colours, which it
         * was. The count is kept separately so a fresh refit after a
         * restore draws a new false name rather than the old one again. */
        disguise: s.disguise || null, disguiseCount: s.disguiseCount || 0,
        /* Additive, and absent from every save written before the cockpit
         * kit existed — those load with bornId null and cockpitSpec falls
         * back to the hull id, which is a stable seed too. So an old career
         * gets a consistent bridge, just not a uniquely flaired one. */
        bornId: s.bornId || null,
        /* The colours a shipyard painted her (combat.js PAINTS). Additive:
         * an older career's hull is yard grey, which it was. */
        paint: s.paint || null,
        /* Whose colours a Crawler wears, 2026-10-24 (combat.js
         * liveryRefusal). Additive: an older career's Crawler is civilian,
         * which it was. */
        livery: s.livery || null,
        liveryFaction: s.liveryFaction || null,
        /* The cockpit fit, 2026-11-21 (Combat.refitCockpit). Additive: an
         * older career flies its hull's first fit, A, which is what it had. */
        cockpitLook: s.cockpitLook | 0,
        /* What the cargo in her hold cost, 2026-11-21 (Economy.costBuy).
         * Additive: an older career's hold reads as having cost nothing. */
        cargoCost: s.cargoCost || null,
        /* What rides in a Crawler's truss (construction.js). */
        modules: s.modules || [],
        /* A Crawler's craft bay loadout (construction.js). */
        craftBay: s.craftBay || null
      },
      pilotName: G.pilotName || null,
      standing: G.standing || {},
      /* Blown console screens are damage, not a display preference: they
       * cost money to put right, so they have to survive closing the tab
       * the same way a dented hull does. */
      deadPanels: G.deadPanels || {},
      wanted: G.wanted || {},
      /* Fines being worked off (combat.js workOff, 2026-11-18): additive,
       * an older save has none. */
      workoff: G.workoff || {},
      /* The navy's ledger (hunters.js): additive, an older save has none. */
      notoriety: G.notoriety || {},
      /* Traders who turned on somebody (aggression.js markCrime): their
       * record follows their route for a month. */
      turncoats: G.turncoats || {},
      /* The crooked law (combat.js, slice 4): where you are marked for
       * going over a cop's head, who was recalled on your word, and which
       * cops have taken your money. Additive. */
      troublemaker: G.troublemaker || {},
      suspended: G.suspended || {},
      onTheTake: G.onTheTake || {},
      /* The Syndicate's grudge (hunters.js, slice 5): what they hold
       * against you and when the squad is due. Additive. */
      grudge: G.grudge || null,
      /* What the overboss's collectors were seen taking, per hold (slice 5). */
      protectionSeen: G.protectionSeen || {},
      /* WHICH START THIS CAREER CHOSE (start.js): { difficulty, focus }.
       * Additive and no version bump: an older career has none, which reads
       * as the only start there was before the choice existed. Kept so a
       * report can say "easy mining, seed kawartha" and be a test case. */
      start: G.start || null,
      /* How many times you have taken an occupied berth, per faction. Additive
         and NO version bump: an old career loads with none recorded, which is
         the right answer for a pilot who has never done it. */
      queueJumps: G.queueJumps || {},
      /* Fines for burning hard inside a station, per faction: how many and
       * when the last was (stationburn.js). Additive: an older save has none. */
      hotBurns: G.hotBurns || {},
      /* A witness who is mid-transmission when you save is still
       * mid-transmission when you load. Additive: an older save has no
       * field and comes back with nobody talking, which is the correct
       * reading of "this career predates witnesses being buyable". */
      pendingReport: G.pendingReport || null,
      /* Live distress calls. A mayday can easily outlive a session — the
       * responder may be eighteen hours out — so a call that vanished on
       * save would strand the pilot it was the answer to.
       *
       * `victim` is dropped on the way out: it is a live spec reference,
       * and specs are rebuilt from their rails whenever t moves, so
       * writing one would persist a ship that no longer exists. Only the
       * dormant answer path reads it, and a reloaded call simply cannot be
       * answered for standing — which is correct, because the thing you
       * would have been rescuing is not there any more either. */
      distress: (G.distress || []).map(function (c) {
        return {
          from: c.from, name: c.name, reg: c.reg, cls: c.cls,
          faction: c.faction, kind: c.kind, mine: !!c.mine, want: c.want,
          pos: c.pos, at: c.at, until: c.until,
          answeredBy: c.answeredBy || null, etaAt: c.etaAt || null
        };
      }),
      /* An order to leave outlives a save — it is cleared by getting rid of
       * the cargo, not by quitting to the menu. */
      expelled: G.expelled || null,
      /* Corruption you bribed onto a place, not a fact about its
       * government (that stays in `sys`, regenerated from the seed every
       * time and never saved — see combat.js's corruption-lever section).
       * Keyed by star id: { v: points, t: G.t at last touch }, read back
       * decayed rather than ticked. Additive: an older career loads with
       * none and every system reads exactly its generated baseline, which
       * is the correct answer for a pilot who never bribed anyone. */
      corruptionShift: G.corruptionShift || {},
      /* Every bribe, dated, by star (Combat.bumpCorruption, 2026-12-19):
       * what wars.js and growth.js replay their histories from. Additive:
       * an older career loads with none and reads its one record a star,
       * exactly as it did. */
      corruptionLog: G.corruptionLog || {},
      /* THE PINNED PAST (wars-with-faces design section 8, 2026-12-20).
       * Every act of the player's in a war, dated, in the order done:
       * Wars.addDeed is the one way in and nothing rewrites an entry, so
       * a deed today can change only wars that have not ended. wars.js
       * replays its history from this list and the bribes above; with it
       * empty the history is the one every seed had before. Additive: an
       * older career loads with none.
       * `warsHeard` is which wars the player has been told of and how
       * much ({ warId: { t, beat, d } }, Warstory.hear) - the one thing
       * about a war that cannot be worked out again, because it depends
       * on where they happened to dock. */
      warDeeds: G.warDeeds || [],
      warsHeard: G.warsHeard || {},
      /* War goods delivered or stopped, not yet enough to be a deed
       * (warfront.js, 2026-12-26). Additive. */
      warWork: G.warWork || {},
      /* Which rules this career's wars are shown by (supply.js, 2027-01-01).
       * Additive: an older career has none and reads as the default. */
      warRules: G.warRules || null,
      missions: G.missions || [],
      /* THE TWO AUTHORED CHAINS AND THE CHOICE BETWEEN THEM. `allegiance`
       * is set exactly once, when a third chapter is taken, and nothing
       * clears it — so it is the one field in this file that a save must
       * never lose, or a career that shut a door would find it open again.
       * `owed` is a reward that could not be fitted when it was earned. */
      powers: G.powers || {},
      allegiance: G.allegiance || null,
      owed: G.owed || [],
      /* THE SHIPS YOU OWN AND ARE NOT SITTING IN. Additive: a career that
       * predates the fleet loads with an empty one, which is exactly what
       * it had. Stored whole because a parked ship IS its record — there
       * is no live object to reconstruct it from. */
      fleet: G.fleet || [],
      /* The formation your followers keep and how far off (wing.js,
       * 2026-12-23). Null until you choose one: a save from before it
       * reads back as none and flies the default. */
      formation: G.formation || null,
      /* Hulls on the slips (Combat.commission, 2026-10-19). Paid for, so a
       * save that dropped them would be a save that ate the money. */
      orders: G.orders || [],
      /* The drawings of the ships you designed (yarddesign.js, 2026-12-28),
       * for every one you own or have ordered, and the drawing you left on
       * a yard's table. Additive: an older career has neither. */
      designs: global.YardDesign && global.StationPlans ? global.YardDesign.pack(G) : {},
      yardDraft: G.yardDraft || null,
      /* Station modules, on the slip, at a yard or in a Crawler's truss
       * (construction.js, 2026-10-20). Paid for, so saved. */
      stationModules: G.stationModules || [],
      /* THE PLANTS YOU OWN, and what they have done to the systems they
       * are in (holdings.js). Both additive: an older career loads owning
       * nothing, and every system reads exactly its generated government. */
      holdings: G.holdings || [],
      uplift: G.uplift || {},
      /* THE TENDER ON ITS WAY, and whether one ever will be again. Both
       * additive. The responder is named by id and re-attached on load
       * (Combat.restoreRescue), so the ETA quoted before a reload is the
       * ETA flown after it. */
      rescue: G.rescue || null,
      tenderKills: G.tenderKills || 0,
    /* The pirate mark (combat.js, Phase 18) and the pirates already
     * credited against it, by id. */
    marks: G.marks || {},
    /* Station licences by star id, and forged blanks (licence.js). */
    licences: G.licences || {},
    forgedBlanks: G.forgedBlanks || 0,
    /* Stations you founded (stations.js): the founding records, from which
     * her schedule and her port are rebuilt. Additive. */
    stations: G.stations || [],
    markCredited: G.markCredited || {},
      /* WHAT YOU DID FOR OTHER SHIPS (upkeep.js): mass passed, money that
       * changed hands, the legs you pulled ships out of. Everything else
       * about their tanks and purses is a function of time. Additive. */
      npcLedger: G.npcLedger || {},
      /* THE F5 NOTES TAB (journal.js): what you wrote, and what the game
       * wrote down for you. Additive; an older save has neither. */
      notes: typeof G.notes === 'string' ? G.notes : '',
      journal: Array.isArray(G.journal) ? G.journal : [],
      doneMissions: G.doneMissions || {},
      campaigns: G.campaigns || {},
      /* CAPTAIN HALLOWAY'S LESSONS (tutorial.js): which one you are on and
       * what you have done towards it. Additive; an older save has none,
       * and loads with no tutorial at all. */
      tutorial: G.tutorial || null,
      /* A SHIP STILL TO CHOOSE (main.js startPick, 2026-11-03): up from the
       * end of the lessons until a picker row is taken. Additive; an older
       * save has none, and reads as nothing waiting. */
      startPending: !!G.startPending,
      /* Ship-to-ship trade: what each voyage has already sold or bought
       * (so a reload cannot refill a hold you emptied) and the day's
       * standing tally (so a reload cannot reset the daily cap). Added
       * field, absent in older saves — restore defaults it. */
      shipTrade: G.shipTrade || null,
      /* SURVEYS (mining rung 1): what you have mapped, where and when, as
       * packed cell strings - the unpacked cache (_cells) stays behind.
       * Additive: an older career loads having mapped nothing. */
      surveys: (function () {
        var out = {}, s = G.surveys || {};
        Object.keys(s).forEach(function (k) {
          var r = s[k], c = {};
          Object.keys(r).forEach(function (f) { if (f.charAt(0) !== '_') c[f] = r[f]; });
          out[k] = c;
        });
        return out;
      })(),
      extracted: G.extracted || {},
      /* CLAIMS AND DRONES (mining rung 2). A drone is its timetable - where
       * it sits, what it digs, when it was last emptied - so it saves as
       * plain data and needs nothing re-run on load. */
      claims: G.claims || {},
      drones: G.drones || [],
      /* Drop pips on the survey map (claims.js, 2026-12-12): where a drone
       * pod goes on the next pass over it. Plain records; additive. */
      pips: G.pips || [],
      /* The re-entry target (reentry.js, 2026-12-29). Additive. */
      reentry: G.reentry || null,
      /* Outposts the drones built (outposts.js): plain records on the rails. */
      outposts: G.outposts || [],
      /* The two who came with a ship and are not signed yet (crew.js
       * offerWith, 2026-12-16). Additive: none in an older save. */
      crewOffer: G.crewOffer || null,
      /* People out of some port's hall who are yours, or were and died
       * (crew.js sign): they must not also be looking for work. */
      handsTaken: G.handsTaken || {},
      /* What you changed about the world's digs (digs.js): supplies delivered. */
      digs: G.digs || {},
      /* Your com-sats in orbit (comsats.js): orbits on the rails. */
      comsats: G.comsats || [],
      /* Relay lapses you fuelled (comsats.js): the only RTG state. */
      rtgFixed: G.rtgFixed || {},
      /* Defence platforms you have damaged or destroyed (milsats.js):
       * their hull, their death, how recently you angered them. */
      milsats: G.milsats || {},
      /* Other prospectors' drones are derived from the seed; only what
       * YOU did to them is written, and the thefts not yet reported. */
      npcDrones: G.npcDrones || {},
      thefts: G.thefts || [],
      /* RUNG 3: rocks a torpedo shattered stay gone, the Guild's refund log
       * stays owed, and a holed station stays shut until its date. */
      shattered: G.shattered || {},
      /* What the beam has taken out of each rock (2026-10-18): tonnes gone
       * and the craters, in the rock's own frame. Additive. */
      rockWear: G.rockWear || {},
      torpRefund: G.torpRefund || 0,
      sabotage: G.sabotage || {},
      /* WHO REMEMBERS YOU, and what you have done in public (captains.js).
       * Both additive: an older career loads with no captain who has ever
       * met you and a clean record, which is the honest reading — nobody
       * out there was keeping count before. Only captains you have actually
       * dealt with are in here; everyone else regenerates from the seed. */
      captains: G.captains || {},
      record: G.record || null,
      /* WHO YOU HAVE TALKED TO ON FOOT, and what passed between you
       * (dialogue.js, 2026-10-25). Additive, like captains: an older career
       * loads with nobody on any deck who has met you. */
      people: G.people || {},
      /* THE OVERBOSS'S TITHE (tithe.js, 2026-10-26): who you have paid and
       * who you have refused, by system. Additive: an older career owes
       * nobody anything. */
      tithe: G.tithe || {},
      /* THE TRADING HOUSES (tradingfirm.js, 2026-11-03): every account
       * you have opened, its cash, its quarters, and the firms' own
       * footprint in the markets they traded (what lets a reload trade
       * exactly as no reload would have). Additive: an older career has
       * never opened an account. The hulls' own run state rides on their
       * fleet records (`trade`), which are saved whole already. */
      firms: G.firms || null,
      /* YOUR OWN DISTRESS CALLS still in the air, with who answered and
       * when they arrive (messages.js). Additive. Saved because the
       * arrival is where a lie is found out, and a reload must not be a
       * way to make the responder never get there. */
      broadcasts: G.broadcasts || [],
      /* FAVOURS AND PARTNERS (favours.js). Additive. `joined` is which
       * captains left their lanes to fly with you — the timetable is
       * regenerated from the seed and would put them back otherwise; the
       * ask is saved so a reload is not a way to dodge answering it. */
      joined: G.joined || {},
      favourAsk: G.favourAsk || null,
      tipAt: G.tipAt == null ? null : G.tipAt,
      /* WHAT PEOPLE ARE SAYING (rumours.js). Additive — and an older
       * career loads with `rumours` absent; what its record held by then
       * becomes `recordLegacy`, known everywhere as it always was, and
       * everything after travels by ship. Who has heard each rumour is not
       * saved: it is worked out again from the timetable. */
      rumours: G.rumours || null,
      recordLegacy: G.recordLegacy || null,
      hearsay: G.hearsay || [],
      rumourSeq: G.rumourSeq || 0,
      /* THE FTL RADIO (radio.js, 2026-12-20). Three additive fields and no
       * version bump. `mail` is the dated, append-only list of letters
       * (read / deleted / answered are flags laid on a letter, never a
       * rewrite); `callsigns` is the book of captains and registrations you
       * have learned; `ftl` is the little the radio has to remember between
       * sessions - replies still on their way, a call that was ringing, who
       * your rival is. An older career loads with an empty inbox and an
       * empty book, which is the truth: nobody had written to it. The open
       * window (G.radio) is never saved. */
      mail: Array.isArray(G.mail) ? G.mail : [],
      callsigns: G.callsigns || {},
      ftl: G.ftl || null,
      ledger: G.ledgerLog || []
    };
  }

  function store(G) {
    /* The showcase start (start.js SHOWCASE) shares kawartha's seed and
     * must never overwrite the career a player has there. */
    if (G && G.showcase) return false;
    /* Nor the station designer (2026-12-19): it boots a seed to draw on.
     * Opened at a shipyard it is over a real career, which is kept. */
    if (G && G.designer && !G.designer.yard) return false;
    var st = storage();
    if (!st) return false;
    try {
      st.setItem(key(G.seed), JSON.stringify(snapshot(G)));
      return true;
    } catch (e) { return false; }
  }

  function load(seed) {
    var st = storage();
    if (!st) return null;
    try {
      var raw = st.getItem(key(seed));
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || data.v !== VERSION || data.seed !== seed) return null;
      return data;
    } catch (e) { return null; }
  }

  function clear(seed) {
    var st = storage();
    if (!st) return;
    try { st.removeItem(key(seed)); } catch (e) { /* fine */ }
  }

  /* A CAREER WITH NOTHING IN IT (2026-12-12 clock hunt). `restore` below
   * sets forty-seven fields that newGame never touched, so "New career" on
   * a seed that had one kept the old career's survey sheets, claims,
   * mined-out deposits, debts, expulsions, dead cockpit screens and a
   * pending witness report - and the next dock autosaved them into the new
   * one. Measured: a value planted in each survived Save.clear + newGame,
   * 47 of 47. This is every one of them at the value restore gives a save
   * that has none, and newGame calls it, so a new career starts where a
   * load of an empty save would. A FIELD ADDED TO restore GOES HERE TOO
   * (test/newcareer.test.js plants a value in every field restore assigns
   * and fails on any that survives). */
  function blank(G) {
    ['surveys', 'claims', 'extracted', 'licences', 'marks', 'markCredited', 'suspended', 'patron',
     'powers', 'milsats', 'digs', 'people', 'tithe', 'turncoats', 'workoff', 'onTheTake', 'sabotage',
     'shattered', 'rockWear', 'rtgFixed', 'seenItems', 'heardLore', 'handsTaken', 'deadPanels', 'npcDrones', 'protectionSeen',
     'queueJumps', 'hotBurns', 'troublemaker', 'corruptionShift', 'corruptionLog', 'warsHeard', 'warWork'].forEach(function (k) { G[k] = {}; });
    G.warDeeds = []; G.warRules = null;
    ['drones', 'pips', 'owed', 'adrift', 'comsats', 'outposts', 'thefts', 'distress'].forEach(function (k) { G[k] = []; });
    /* The pods of ships lost, the people a tender landed and the roll of
     * the lost (shippod.js, 2026-12-28): a new career has lost nobody. */
    ['pods', 'ashore', 'lost'].forEach(function (k) { G[k] = []; });
    /* And the pass a pip was in the middle of (claims.js resetPips). */
    if (global.Claims && global.Claims.resetPips) global.Claims.resetPips();
    ['crewOffer', 'grudge', 'expelled', 'outside', 'firms', 'pendingReport', 'allegiance', 'pilotName',
     '_favourSlot', '_rumourSlot'].forEach(function (k) { G[k] = null; });
    G.crewRep = 0; G.forgedBlanks = 0; G.torpRefund = 0;
    /* Who last hit you and whom you last fired on (combat.js, 2026-12-28).
     * Neither is saved, on purpose: a loaded game starts with no fight.
     * They are cleared here so a new career does not inherit the old
     * one's attacker. */
    G.hitBy = null; G.lockFiredOn = null;
    /* The FTL radio's mail, book and memory (radio.js): a new career has none. */
    G.mail = []; G.callsigns = {}; G.ftl = null; G.radio = null; G._radioSwept = null; G._radioUnread = null;
    G.carto = { paid: 0, given: 0, frontier: {}, nodded: {} };
  }

  /* Put a snapshot back into a freshly-generated game. main.js has already
   * run newGame(seed) — the galaxy and the starting system exist — so this
   * only has to walk to the right star, restore the hull, and re-dock if
   * the save was made on a station's clamps (they all are, given when
   * saves happen, but a beforeunload save can be anywhere). */
  /* RENAMED IDS (2026-12-12). The Kestrel hull became the Peregrine (Elite
   * Dangerous added a Kestrel Mk II) and the Kestrel radar seeker became the
   * Goshawk. Both were stored as the bare id 'kestrel', so which one a value
   * meant is read from where it sits: under a hull-ish key it was the ship,
   * under a missile-ish key or inside the racks it was the round. A "seen"
   * flag could have been either, so it marks both. Runs once on the raw save
   * before restore reads it; a save without a Kestrel passes through untouched. */
  function migrateRenames(data) {
    function walk(o, parentKey, inRacks) {
      if (!o || typeof o !== 'object') return;
      var keys = Object.keys(o);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i], v = o[k];
        var hullish = /hull/i.test(k) || /hull/i.test(parentKey || '');
        var missileish = inRacks || /missile/i.test(k) || /missile/i.test(parentKey || '');
        if (v === 'kestrel') {
          if (missileish) o[k] = 'goshawk';
          else if (hullish) o[k] = 'peregrine';
        } else if (v && typeof v === 'object') {
          walk(v, k, inRacks || k === 'racks');
        }
        if (k === 'kestrel') {
          if (inRacks || /missile/i.test(parentKey || '')) { o.goshawk = o[k]; delete o[k]; }
          else if (/seen/i.test(parentKey || '')) { o.peregrine = o[k]; o.goshawk = o[k]; delete o[k]; }
          else if (/hull/i.test(parentKey || '')) { o.peregrine = o[k]; delete o[k]; }
        }
      }
    }
    walk(data, '', false);
    return data;
  }

  /* BESIDE A STATION THAT HAS GROWN SINCE (2026-12-25, and all the types that
   * take the largest ships on the 26th). The smallest were raised to
   * Gen.STATION_MIN, up to a kilometre more on every side, and a save holds
   * where she was in space: one made close beside such a station, or flying
   * about inside it, came back in the metal of its wall.
   *
   * It is the same shape, larger. So she is put back at the same place
   * by it, taken out from its middle by as much as it grew: off the same
   * doorway, in the same room, and never nearer to a wall than she was. Her
   * speed is the station's and her own, and the station has not moved. Out of
   * reach of it she is where she was. Returns the new place, or null. */
  var GROWN_REACH = 2;                   // radii: past any part of a station, and a long hull's length
  function besideGrownStation(G, pos, data) {
    var Sim = global.Sim, V = global.V, Gen = global.Gen, ports = (G.sys && G.sys.ports) || [];
    if (!pos || !Sim || !V || !Gen || !Gen.leastRadius) return null;
    var then = data.stationMin || { shipyard: { navy: data.navyYardMin || 0 } };
    for (var i = 0; i < ports.length; i++) {
      var p = ports[i], was = p.dealtRadius && Math.max(p.dealtRadius, +Gen.leastRadius(p, then) || 0);
      if (!was || !(p.radius > was + 1e-9)) continue;
      var at = Sim.bodyState(p, G.sys, G.t).pos, off = V.sub(pos, at);
      if (V.len(off) < p.radius * GROWN_REACH) return V.addScaled(at, off, p.radius / was);
    }
    return null;
  }

  /* ---- the pods of lost ships, the people landed, the roll (2026-12-28) ---
   *
   * What Save.restore makes of `pods`, `ashore` and `lost` (shippod.js).
   * Nothing here adds a field or changes a good record: version 6 reads
   * and writes what it did. A value of the wrong kind is dropped or set
   * to the value that means "none", and an entry that cannot be mended
   * is left out. */
  function finN(x) { return typeof x === 'number' && isFinite(x); }
  function strOr(x, or) { return typeof x === 'string' ? x : or; }
  /* An id, a star or a port is a word or a number, as the game makes them. */
  function keyOr(x, or) { return (typeof x === 'string' || finN(x)) ? x : or; }
  /* A PERSON: a name, one of the roles there are, a rating. Rebuilt from
   * the fields a person has (Crew.carry's own list), each kept only if it
   * is plain: a word, a finite number or a yes/no. */
  function mendPerson(p) {
    var Crew = global.Crew;
    if (!p || typeof p !== 'object' || typeof p.name !== 'string' || !p.name) return null;
    if (typeof p.role !== 'string' || (Crew && Crew.ROLES && !Object.prototype.hasOwnProperty.call(Crew.ROLES, p.role))) return null;
    if (!finN(p.rating)) return null;
    var src = Crew && Crew.carry ? Crew.carry(p) : { id: p.id, name: p.name, role: p.role, rating: p.rating }, out = {};
    Object.keys(src).forEach(function (k) {
      var v = src[k];
      if (typeof v === 'string' || typeof v === 'boolean' || finN(v)) out[k] = v;
    });
    if (typeof out.id !== 'string') out.id = 'c|' + out.name;
    out.rating = Math.max(1, Math.min(5, Math.floor(out.rating)));
    ['wage', 'wageMul', 'signedT'].forEach(function (k) { if (out[k] !== undefined && !finN(out[k])) delete out[k]; });
    if (out.wage !== undefined && out.wage < 0) delete out.wage;
    if (out.signedAt !== undefined && typeof out.signedAt !== 'string') delete out.signedAt;
    return out;
  }
  function mendPeople(a) {
    var out = [];
    if (Array.isArray(a)) a.forEach(function (p) { var q = mendPerson(p); if (q) out.push(q); });
    return out;
  }
  function okElements(el) {
    return !!el && typeof el === 'object' && finN(el.a) && el.a > 0 && finN(el.e) && el.e >= 0 && el.e < 1 &&
           finN(el.inc) && finN(el.lan) && finN(el.argp) && finN(el.m0);
  }
  function okVec(v) { return !!v && typeof v === 'object' && finN(v.x) && finN(v.y) && finN(v.z); }
  /* A POD has an id, a star and an orbit it can ride, or it is not one:
   * with no orbit it has no place and nothing can reach it, and with no
   * star it is nowhere. One pod an id. */
  function mendPods(a) {
    var out = [], seen = {};
    if (!Array.isArray(a)) return out;
    a.forEach(function (p) {
      if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id || seen['$' + p.id]) return;
      if (keyOr(p.star, null) === null || !okElements(p.el)) return;
      seen['$' + p.id] = true;
      var q = {
        id: p.id, ship: strOr(p.ship, '') || 'A lost ship', reg: strOr(p.reg, null), hullId: strOr(p.hullId, null),
        star: p.star, host: keyOr(p.host, null),
        el: { a: p.el.a, e: p.el.e, inc: p.el.inc, lan: p.el.lan, argp: p.el.argp, m0: p.el.m0 },
        t0: finN(p.t0) ? p.t0 : 0,
        people: mendPeople(p.people),
        passengers: finN(p.passengers) && p.passengers > 0 ? Math.floor(p.passengers) : 0,
        passages: Array.isArray(p.passages) ? p.passages.filter(function (m) {
          return m && typeof m === 'object' && typeof m.id === 'string' && m.type === 'passage';
        }) : [],
        wagesTo: finN(p.wagesTo) ? p.wagesTo : null,
        by: p.by && typeof p.by === 'object' && typeof p.by.name === 'string'
          ? { id: keyOr(p.by.id, null), name: p.by.name, kind: strOr(p.by.kind, null) } : null,
        hunter: null, fireAt: null,
        port: keyOr(p.port, null), portName: strOr(p.portName, null),
        tenderAt: finN(p.tenderAt) ? p.tenderAt : null, called: p.called === true
      };
      if (finN(p.hullHp) && p.hullHp >= 0) q.hullHp = p.hullHp;
      /* The path of a pod that is not yet on an orbit (shippod.js, A PATH
       * THAT IS NOT AN ORBIT): whole, or not there, and then the pod is
       * where its orbit says. */
      var f = p.free;
      if (f && typeof f === 'object' && okVec(f.r) && okVec(f.v) && finN(f.t0) && finN(f.until)) {
        q.free = { r: { x: f.r.x, y: f.r.y, z: f.r.z }, v: { x: f.v.x, y: f.v.y, z: f.v.z }, t0: f.t0, until: f.until };
      }
      q.passages.forEach(function (m) { if (!(finN(m.souls) && m.souls >= 0)) m.souls = 0; });
      /* A hunt is both halves or neither. */
      if (keyOr(p.hunter, null) !== null && finN(p.fireAt)) { q.hunter = p.hunter; q.fireAt = p.fireAt; }
      /* A tender is a port and an hour, or there is none. */
      if (q.port === null) q.tenderAt = null;
      out.push(q);
    });
    return out;
  }
  function mendAshore(a) {
    var out = [];
    if (!Array.isArray(a)) return out;
    a.forEach(function (e) {
      var q = e && typeof e === 'object' ? mendPerson(e.person) : null;
      if (!q || keyOr(e.port, null) === null || keyOr(e.star, null) === null) return;
      out.push({ person: q, port: e.port, star: e.star, t: finN(e.t) ? e.t : 0 });
    });
    return out;
  }
  /* THE ROLL is words and a date. Somebody with no name is not on it. */
  function mendLost(a) {
    var out = [];
    if (!Array.isArray(a)) return out;
    a.forEach(function (e) {
      if (!e || typeof e !== 'object' || typeof e.name !== 'string' || !e.name) return;
      out.push({
        name: e.name, role: strOr(e.role, 'crew'), rating: finN(e.rating) ? e.rating : null, ship: strOr(e.ship, '?'),
        t: finN(e.t) ? e.t : 0, star: keyOr(e.star, null), where: strOr(e.where, ''), served: strOr(e.served, ''),
        signedAt: strOr(e.signedAt, null), by: strOr(e.by, null), byId: keyOr(e.byId, null), byKind: strOr(e.byKind, null)
      });
    });
    return out;
  }

  function restore(G, data, deps) {
    var Sim = global.Sim, V = global.V;
    migrateRenames(data);
    G.t = data.t;
    /* Before the system is entered, so main.js systemFor puts any station
     * you founded back into it - the save may be docked at one. */
    G.stations = Array.isArray(data.stations) ? data.stations : [];
    /* The arms are not saved, so nor is a crate in them: it is back in her ring. */
    G.stations.forEach(function (st) { if (st) st.held = null; });
    if (global.Stations && G.sys && G.here) global.Stations.inject(G, G.sys, G.here.id);
    /* And the world's digs, for the same reason (bug hunt 2026-11-21): a
     * save docked at a dig's port came back undocked, at the foot of its
     * shaft. The start system was built at t = 0, before any dig opened,
     * and G.digs (supplies that bring a dig forward) was only put back
     * after the system had been entered. Both before the dock, now. */
    G.digs = (data.digs && typeof data.digs === 'object' && !Array.isArray(data.digs)) ? data.digs : {};
    if (global.Digs && G.sys && G.here) global.Digs.inject(G, G.sys, G.here.id);

    for (var i = 0; i < (data.visited || []).length; i++) G.visited[data.visited[i]] = true;
    /* An old save has no charted list, and everywhere it had BEEN is
     * charted by definition — so the fallback is the visited list rather
     * than an empty chart, which would take territory away from a career
     * that predates the distinction. */
    G.charted = G.charted || {};
    var chartedList = data.charted || data.visited || [];
    for (var ci = 0; ci < chartedList.length; ci++) G.charted[chartedList[ci]] = true;

    /* No fallback and no guessing: a career that predates the coil has
     * found nothing, and saying otherwise would hand it installations it
     * never looked for. */
    G.revealed = {};
    if (data.revealed) for (var rk in data.revealed) {
      if (Object.prototype.hasOwnProperty.call(data.revealed, rk)) G.revealed[rk] = data.revealed[rk];
    }
    /* Business brought to a faction (Missions.patronage). A career from
     * before the ledger starts at nothing, which is honest: it was never
     * counted. */
    G.band = Array.isArray(data.band) ? data.band : [];
    G.rvDone = (data.rvDone && typeof data.rvDone === 'object') ? data.rvDone : {};
    G.rvBlown = (data.rvBlown && typeof data.rvBlown === 'object') ? data.rvBlown : {};
    G.intel = {};
    if (data.intel) for (var ik in data.intel) {
      if (Object.prototype.hasOwnProperty.call(data.intel, ik)) G.intel[ik] = data.intel[ik];
    }
    /* `nodded` is which worlds have already extended somebody
     * (charts.js). It has to come back, or a reload is a way round the
     * one-nod-per-world rule and the farm is open again. Both maps are
     * copied rather than aliased, for the reason given below. */
    G.carto = { paid: 0, given: 0, frontier: {}, nodded: {} };
    if (data.carto && typeof data.carto === 'object') {
      G.carto.paid = data.carto.paid || 0;
      G.carto.given = data.carto.given || 0;
      var cFr = data.carto.frontier;
      if (cFr && typeof cFr === 'object') {
        for (var cfk in cFr) {
          if (Object.prototype.hasOwnProperty.call(cFr, cfk)) G.carto.frontier[cfk] = cFr[cfk];
        }
      }
      var cNd = data.carto.nodded;
      if (cNd && typeof cNd === 'object') {
        for (var cnk in cNd) {
          if (Object.prototype.hasOwnProperty.call(cNd, cnk)) G.carto.nodded[cnk] = 1;
        }
      }
    }
    /* THE THREE THAT WERE WRITTEN AND NEVER READ (fixed 2026-11-14).
     * These went into the payload from the day outside.js landed and
     * came back out of it nowhere, so a reload did precisely what the
     * comment beside them forbids: it handed a dying hand a fresh
     * candle, dropped anybody adrift on a beacon out of the world, and
     * washed a captain's name clean of what hands had heard. The
     * standing bounds come off the live table rather than a second
     * copy of the numbers. */
    /* Copied field by field rather than aliased: snapshot() hands out the
     * live object, so a restore that kept the reference would leave two
     * careers sharing one hand on the hull. Through a real slot the JSON
     * round-trip hides that; in memory it does not. */
    function flatCopy(o) {
      var c = {};
      for (var fk in o) {
        if (Object.prototype.hasOwnProperty.call(o, fk)) c[fk] = o[fk];
      }
      return c;
    }
    G.outside = (data.outside && typeof data.outside === 'object')
      ? flatCopy(data.outside) : null;
    G.adrift = [];
    if (Array.isArray(data.adrift)) {
      for (var adI = 0; adI < data.adrift.length; adI++) {
        var adR = data.adrift[adI];
        if (adR && typeof adR === 'object') G.adrift.push(flatCopy(adR));
      }
    }
    /* The pods of lost ships, who a tender landed and the roll of the lost
     * (shippod.js, 2026-12-28). Each entry must be an object; a save from
     * before them has none. The pod's ship in the sky is put back by
     * ShipPod.sync on the first frame, from the record. */
    /* EACH IS READ FIELD BY FIELD, NOT TAKEN WHOLE (2026-12-28, the review
     * of the finished stage). These three were kept if each entry was an
     * object and trusted from there, and a save is a file anybody can
     * have edited or half written. Loaded by the review: a pod with no
     * orbit threw in every frame at its star; one whose passages held a
     * null was landed again every frame, two more people ashore each
     * time, the save fifteen times its size in ten seconds; a landed
     * "person" with no role threw on every draw of that port's crew
     * page. So an entry that cannot be what it says is dropped, and one
     * that can is rebuilt from the fields it is known to have, each of
     * the kind it should be. The readers do not trust it either
     * (shippod.js, crew.js); this is so the bad record is not carried
     * from save to save.
     *
     * A FLEET RECORD'S TRADE ORDER IS READ THE SAME WAY, BY ITS OWN MODULE
     * (2026-12-28, fleettrade.js). The fleet record is still taken whole,
     * and a ship trading on a stake carries her order on it as
     * `rec.merchant`: a stake, the cash she holds, a clock, a leg. That
     * is money and time, so it is not trusted either, but what an order
     * may be is the order's own rule and is kept in one place, beside the
     * code that books it: FleetTrade.onLoad, called below once the fleet
     * and the trading footprint (G.firms) are both back. It ends an order
     * that cannot be what it says, pays back only cash that could really
     * have been held, and drops footprint entries that are not a pair of
     * numbers. A build without that module leaves the order as it found
     * it (test/saveroundtrip.test.js holds that). */
    G.pods = mendPods(data.pods);
    G.ashore = mendAshore(data.ashore);
    G.lost = mendLost(data.lost);
    var oTab = global.Outside;
    var repLo = (oTab && typeof oTab.REP_MIN === 'number') ? oTab.REP_MIN : -60;
    var repHi = (oTab && typeof oTab.REP_MAX === 'number') ? oTab.REP_MAX : 20;
    G.crewRep = (typeof data.crewRep === 'number')
      ? Math.max(repLo, Math.min(repHi, data.crewRep)) : 0;
    G.seenItems = {};
    if (data.seenItems) for (var sik in data.seenItems) {
      if (Object.prototype.hasOwnProperty.call(data.seenItems, sik)) G.seenItems[sik] = 1;
    }
    G.heardLore = {};
    if (data.heardLore) for (var hlk in data.heardLore) {
      if (Object.prototype.hasOwnProperty.call(data.heardLore, hlk)) G.heardLore[hlk] = 1;
    }
    G.patron = {};
    if (data.patron) for (var pk in data.patron) {
      if (Object.prototype.hasOwnProperty.call(data.patron, pk)) G.patron[pk] = data.patron[pk];
    }
    G.found = {};
    if (data.found) for (var fk in data.found) {
      if (Object.prototype.hasOwnProperty.call(data.found, fk)) G.found[fk] = data.found[fk];
    }

    if (data.here && data.here !== G.here.id) {
      var star = null;
      for (var j = 0; j < G.galaxy.stars.length; j++) {
        if (G.galaxy.stars[j].id === data.here) { star = G.galaxy.stars[j]; break; }
      }
      if (star && deps && deps.enterSystem) deps.enterSystem(star, { keepShip: true });
    }

    var s = G.ship, d = data.ship;
    s.pos = d.pos; s.vel = d.vel; s.fwd = d.fwd; s.up = d.up; s.right = d.right;
    /* A cruise frozen into an older save: put the hull back in the orbit
     * the drop-out would have given it. See savedVel. */
    try {
      var domL = global.Sim && global.Sim.dominantBody(s.pos, G.sys, G.t);
      if (domL) {
        var vRelL = global.V.sub(s.vel, global.Sim.bodyState(domL, G.sys, G.t).vel);
        if (global.V.len(vRelL) > FROZEN_CRUISE_KMS) s.vel = circularHere(G) || s.vel;
      }
    } catch (e) { /* leave it as saved */ }
    s.fuel = d.fuel; s.thrusterFuel = d.thrusterFuel;
    s.milArmed = d.milArmed;
    s.surveyOn = d.surveyOn === true; s.surveySpin = 0;
    /* The survey boost: only the two values that mean something are taken
     * from the file (doctrine 7 - a save is a stranger's input); a missing
     * field, or anything else, is OFF. */
    s.surveyBoost = d.surveyBoost === 1 || d.surveyBoost === 2 ? d.surveyBoost : 0;
    s.crew = (d.crew || []).slice();
    s.wagesTo = (d.wagesTo == null) ? G.t : d.wagesTo;
    s.lien = (d.lien && d.lien.cr > 0) ? { cr: d.lien.cr, who: d.lien.who || 'the harbour',
                                           at: d.lien.at || 0 } : null;
    s.tow = (d.tow && d.tow.port) ? { port: d.tow.port, at: d.tow.at || 0,
                                      dur: d.tow.dur || 1,
                                      from: d.tow.from || { x: 0, y: 0, z: 0 },
                                      fromVel: d.tow.fromVel || null,   // none before 2026-12-12: a frozen start, as it was
                                      handedOff: !!d.tow.handedOff,
                                     tug: d.tow.tug || null, planted: d.tow.planted || null,
                                     framed: d.tow.framed || null } : null;
    s.missileId = d.missileId; s.missileBatch = d.missileBatch;
    /* A save from before racks has none, and Combat.racksOf builds the one
     * rack its counter describes the first time anything asks — so the
     * absence is handled by leaving the field alone rather than by writing
     * an empty object over it, which would throw away the rounds. */
    if (d.racks) s.racks = d.racks;
    s.missileSeq = d.missileSeq;
    s.cargo = d.cargo || {}; s.credits = d.credits;
    s.drones = d.drones || 0;
    /* The crewed pod on the racks (claims.js buyCrewPod, 2026-12-12). Additive. */
    s.crewPods = d.crewPods || 0;
    s.comsats = d.comsats || 0;
    s.hot = (d.hot && typeof d.hot === 'object') ? d.hot : {};
    s.hotDrones = d.hotDrones || 0;
    s.passengers = d.passengers || 0;
    /* Ships of your own design first (yarddesign.js): their hulls are drawn
     * again from the save before anything asks what this one is. */
    G.designsLost = global.YardDesign && global.StationPlans ? global.YardDesign.unpack(data.designs, d, data.fleet, data.orders) : 0;
    s.hullId = d.hullId; s.hullHp = d.hullHp;
    /* Her wings where they were left, not on their way there. */
    s.wingsFolded = d.wingsFolded === true; s.wingTravel = s.wingsFolded ? 1 : 0;
    s.wingStow = d.wingStow !== false;
    if (global.Scars) global.Scars.unpack(s, d.scars); else { s.scars = []; s.scarSeq = 0; }
    /* Systems (systems.js). Missing = whole, balanced, full air. */
    s.sys = (d.sys && typeof d.sys === 'object') ? d.sys : {};
    s.air = (d.air >= 0 && d.air <= 1) ? d.air : 1;
    s.pips = (d.pips && typeof d.pips === 'object') ? d.pips : null;
    s.repairJob = (typeof d.repairJob === 'string') ? d.repairJob : null;
    /* Where that damage is (faults.js), read as a stranger's list: it keeps
     * what is well formed and the next frame squares it with `sys`. */
    if (global.Faults) global.Faults.unpack(s, d.faults); else { s.faults = []; s.faultSeq = 0; }
    s.paxHypoxia = d.paxHypoxia > 0 ? d.paxHypoxia : 0;
    s.dose = d.dose > 0 ? d.dose : 0;
    s.paxDose = d.paxDose > 0 ? d.paxDose : 0;
    if (d.meshKind) s.meshKind = d.meshKind;
    s.conv = (d.conv && Array.isArray(d.conv.list)) ? d.conv : null;
    s.gun = d.gun; s.turret = d.turret; s.shield = d.shield;
    s.heatshield = d.heatshield || null;
    s.shieldHp = d.shieldHp || 0; s.missiles = d.missiles || 0;
    /* Seconds the shield still rings from a hard brake out of slipspace
     * (2026-12-21, shieldbrake.js). Added, not versioned: a save from
     * before it has none and loads as not ringing. */
    s.shieldRing = d.shieldRing > 0 ? d.shieldRing : 0;
    s.sinks = d.sinks || 0;
    s.decoys = d.decoys || 0;
    if (d.reg) s.reg = d.reg;
    s.shipName = d.shipName || null;
    s.disguise = (d.disguise && d.disguise.transponder) ? d.disguise : null;
    s.disguiseCount = d.disguiseCount || 0;
    s.bornId = d.bornId || null;
    s.paint = (d.paint && typeof d.paint === 'object') ? d.paint : null;
    s.livery = (d.livery === 'navy' || d.livery === 'syn') ? d.livery : null;
    s.liveryFaction = s.livery ? (d.liveryFaction || null) : null;
    s.cockpitLook = (d.cockpitLook | 0) >= 0 && (d.cockpitLook | 0) < 3 ? (d.cockpitLook | 0) : 0;
    s.cargoCost = (d.cargoCost && typeof d.cargoCost === 'object') ? d.cargoCost : null;
    s.modules = Array.isArray(d.modules) ? d.modules : [];
    s.craftBay = d.craftBay || null;
    G.pilotName = data.pilotName || null;

    /* The hull's fixed numbers come from the catalogue, not the save —
     * a rebalanced hull reaches old careers on load. */
    if (global.Combat && global.Combat.HULLS[s.hullId]) {
      var h = global.Combat.HULLS[s.hullId];
      s.dryMass = h.dryMass; s.thrustKN = h.thrustKN;
      s.thrusterCap = h.thrusterCap; s.fuelCap = h.fuelCap;
      s.cargoCap = h.cargoCap; s.hullMax = h.hullMax;
      s.hullHp = Math.min(s.hullHp, s.hullMax);
    }
    /* Slots. A save written before they existed has no `fit`, so migrateFit
     * builds one from the four legacy fields; one written after simply has
     * its fit adopted and the legacy fields rewritten from it. Either way
     * the ship that comes back is carrying what it was carrying. */
    if (global.Combat) {
      s.fit = (d.fit && typeof d.fit === 'object') ? d.fit : null;
      global.Combat.migrateFit(s);
      /* Missing on any save older than fire groups, and that is fine: an
       * absent entry reads as group A. */
      s.groups = (d.groups && typeof d.groups === 'object') ? d.groups : {};
    }
    /* THE MILFUEL TANK (2026-11-09, Slip.milFuelCap). A save from before it
     * kept its milfuel in the hold, where the drive used to burn it from;
     * that career is not left stranded with a dry drive - its hold tops the
     * new tank up once, as far as the tank holds, and the rest stays cargo. */
    s.milFuel = d.milFuel || 0;
    if (d.milFuel == null && global.Slipspace && global.Slipspace.milFuelFromHold) global.Slipspace.milFuelFromHold(s, 0);
    Sim.refreshShip(s);

    G.standing = data.standing || {};
    G.deadPanels = data.deadPanels || {};
    G.wanted = data.wanted || {};
    G.workoff = data.workoff || {};
    G.notoriety = data.notoriety || {};
    G.turncoats = data.turncoats || {};
    G.troublemaker = data.troublemaker || {};
    G.suspended = data.suspended || {};
    G.onTheTake = data.onTheTake || {};
    G.grudge = (data.grudge && typeof data.grudge === 'object' && data.grudge.v > 0) ? data.grudge : null;
    G.protectionSeen = data.protectionSeen || {};
    G.start = (data.start && typeof data.start === 'object') ? data.start : null;
    G.queueJumps = data.queueJumps || {};
    G.hotBurns = data.hotBurns && typeof data.hotBurns === 'object' ? data.hotBurns : {};
    G.pendingReport = data.pendingReport || null;
    G.distress = data.distress || [];
    G.expelled = data.expelled || null;
    G.corruptionShift = (data.corruptionShift && typeof data.corruptionShift === 'object')
      ? data.corruptionShift : {};
    G.corruptionLog = (data.corruptionLog && typeof data.corruptionLog === 'object')
      ? data.corruptionLog : {};
    /* An array or nothing: a save with anything else here is treated as
     * a career that never touched a war, which is the history it had. */
    G.warDeeds = Array.isArray(data.warDeeds) ? data.warDeeds : [];
    G.warsHeard = (data.warsHeard && typeof data.warsHeard === 'object' && !Array.isArray(data.warsHeard))
      ? data.warsHeard : {};
    G.warRules = typeof data.warRules === 'string' ? data.warRules : null;
    G.warWork = (data.warWork && typeof data.warWork === 'object' && !Array.isArray(data.warWork))
      ? data.warWork : {};
    G.missions = data.missions || [];
    G.powers = data.powers || {};
    G.allegiance = data.allegiance || null;
    G.owed = data.owed || [];
    /* An array or no fleet (2026-12-28): everything that walks the fleet
     * walks it as a list, and a save with a word or a number here threw in
     * the first of them. */
    G.fleet = Array.isArray(data.fleet) ? data.fleet : [];
    /* A following ship's count of shots is the counter in the label of
     * every seeded draw her guns make (wingfight.js fire). Anything that
     * is not a whole number that can still be counted up from is none
     * (2026-12-28, the review: a string grew by a character a shot, and
     * 2^53 never moved, so every shot drew the same roll). */
    if (Array.isArray(G.fleet)) {
      G.fleet.forEach(function (r) {
        if (r && typeof r === 'object' && r.shots !== undefined && !(Number.isSafeInteger(r.shots) && r.shots >= 0)) r.shots = 0;
      });
    }
    G.formation = data.formation || null;
    G.orders = data.orders || [];
    G.yardDraft = typeof data.yardDraft === 'string' && data.yardDraft.length < 400000 ? data.yardDraft : null;
    G.stationModules = Array.isArray(data.stationModules) ? data.stationModules : [];
    G.holdings = data.holdings || [];
    G.uplift = (data.uplift && typeof data.uplift === 'object') ? data.uplift : {};
    G.rescue = data.rescue || null;
    G.tenderKills = data.tenderKills || 0;
    G.marks = (data.marks && typeof data.marks === 'object') ? data.marks : {};
    G.licences = (data.licences && typeof data.licences === 'object') ? data.licences : {};
    G.forgedBlanks = data.forgedBlanks || 0;
    G.markCredited = (data.markCredited && typeof data.markCredited === 'object') ? data.markCredited : {};
    G.npcLedger = (data.npcLedger && typeof data.npcLedger === 'object') ? data.npcLedger : {};
    G.notes = typeof data.notes === 'string' ? data.notes : '';
    G.journal = Array.isArray(data.journal) ? data.journal : [];
    G.doneMissions = data.doneMissions || {};
    G.campaigns = data.campaigns || {};
    G.tutorial = (data.tutorial && typeof data.tutorial === 'object') ? data.tutorial : null;
    G.startPending = !!data.startPending;
    /* A CAREER SAVED MID-LESSON BEFORE 2026-11-03 has no pickAtEnd. It is
     * asked its ship when the lessons end unless it already chose a focus
     * start on the old title card: no start at all, or HARD, was the Talon
     * — the very career a new one now opens as — and the picker cannot
     * take anything from it, since its HARD row keeps what you fly. A
     * finished tutorial is left alone: its lessons will not end again. */
    if (G.tutorial && !G.tutorial.done && G.tutorial.pickAtEnd === undefined) {
      G.tutorial.pickAtEnd = !(G.start && G.start.focus);
    }
    G.shipTrade = data.shipTrade || null;
    G.surveys = (data.surveys && typeof data.surveys === 'object') ? data.surveys : {};
    G.extracted = (data.extracted && typeof data.extracted === 'object') ? data.extracted : {};
    G.claims = (data.claims && typeof data.claims === 'object') ? data.claims : {};
    G.drones = Array.isArray(data.drones) ? data.drones : [];
    G.pips = Array.isArray(data.pips) ? data.pips : [];
    G.reentry = global.Reentry ? global.Reentry.clean(data.reentry) : null;
    /* The pass in hand is this sitting's, not the save's (claims.js). */
    if (global.Claims && global.Claims.resetPips) global.Claims.resetPips();
    G.outposts = Array.isArray(data.outposts) ? data.outposts : [];
    G.handsTaken = {};
    if (data.handsTaken) for (var htk in data.handsTaken) {
      if (Object.prototype.hasOwnProperty.call(data.handsTaken, htk)) G.handsTaken[htk] = 1;
    }
    G.crewOffer = data.crewOffer && Array.isArray(data.crewOffer.people) ? data.crewOffer : null;
    G.digs = (data.digs && typeof data.digs === 'object' && !Array.isArray(data.digs)) ? data.digs : {};
    G.comsats = Array.isArray(data.comsats) ? data.comsats : [];
    G.rtgFixed = (data.rtgFixed && typeof data.rtgFixed === 'object' && !Array.isArray(data.rtgFixed)) ? data.rtgFixed : {};
    G.milsats = (data.milsats && typeof data.milsats === 'object' && !Array.isArray(data.milsats)) ? data.milsats : {};
    G.npcDrones = (data.npcDrones && typeof data.npcDrones === 'object') ? data.npcDrones : {};
    G.thefts = Array.isArray(data.thefts) ? data.thefts : [];
    G.shattered = (data.shattered && typeof data.shattered === 'object') ? data.shattered : {};
    G.rockWear = (data.rockWear && typeof data.rockWear === 'object') ? data.rockWear : {};
    G.torpRefund = data.torpRefund || 0;
    G.sabotage = (data.sabotage && typeof data.sabotage === 'object') ? data.sabotage : {};
    /* The system was entered above, before the trade book was back; put
     * the deliveries you bought off ships onto its shelves now.
     *
     * WITHOUT PRUNING THE SAVED LIST (`keep`, 2026-12-28). This call used
     * to forget the long-faded entries as entering a system does, so a
     * career that saved and loaded had a shorter list than the same
     * career that had not, and a load is meant to change nothing, not
     * even a price by a hair. The list is still pruned when you next
     * enter a system (shiptrade.js attach says what that leaves). */
    if (global.ShipTrade && global.ShipTrade.attach && G.sys) global.ShipTrade.attach(G, G.sys, G.t || 0, { keep: true });
    G.captains = (data.captains && typeof data.captains === 'object') ? data.captains : {};
    G.people = (data.people && typeof data.people === 'object') ? data.people : {};
    G.tithe = (data.tithe && typeof data.tithe === 'object') ? data.tithe : {};
    G.firms = (data.firms && typeof data.firms === 'object' && Array.isArray(data.firms.contracts)) ? data.firms : null;
    /* The fleet's Trade orders and the footprint they share with the
     * houses, read field by field now that both are back (the block above
     * G.pods says why; fleettrade.js onLoad says what). The lines it
     * returns are in the journal already. */
    if (global.FleetTrade && global.FleetTrade.onLoad) global.FleetTrade.onLoad(G);
    G.record = (data.record && typeof data.record === 'object') ? data.record : null;
    G.broadcasts = Array.isArray(data.broadcasts) ? data.broadcasts : [];
    G.msgDraft = null;
    G.joined = (data.joined && typeof data.joined === 'object') ? data.joined : {};
    G.favourAsk = data.favourAsk || null;
    G.tipAt = data.tipAt == null ? null : data.tipAt;
    G._favourSlot = null;
    G.rumours = Array.isArray(data.rumours) ? data.rumours : [];
    /* A career from before rumours: what it had done by then was known
     * everywhere at once (the old public record), and stays known — the
     * rumours that run on the timetable start from here. */
    G.recordLegacy = data.recordLegacy ||
      (!Array.isArray(data.rumours) && G.record ? JSON.parse(JSON.stringify(G.record)) : null);
    G.hearsay = Array.isArray(data.hearsay) ? data.hearsay : [];
    G.rumourSeq = data.rumourSeq || 0;
    G._rumourSlot = null;
    /* The FTL radio (radio.js). Defaulted, so a save from before it loads
     * clean; and a parked ship from before 2026-12-20 learns which star it
     * is at, where that can be known (Radio.fillStars says how). */
    G.mail = Array.isArray(data.mail) ? data.mail : [];
    G.callsigns = (data.callsigns && typeof data.callsigns === 'object') ? data.callsigns : {};
    G.ftl = (data.ftl && typeof data.ftl === 'object') ? data.ftl : null;
    if (G.ftl && !Array.isArray(G.ftl.outbox)) G.ftl.outbox = [];
    G.radio = null; G._radioSwept = null; G._radioUnread = null;
    if (global.Radio && global.Radio.fillStars) global.Radio.fillStars(G, G.sys);
    G.ledgerLog = data.ledger || [];

    /* Before she is stood anywhere: the ground under her may be a site a
     * drone has levelled, or a pad, and this is a fresh system with neither
     * cut into it yet (outposts.js refreshShelves). */
    if (global.Outposts && global.Outposts.refreshShelves && G.sys && G.outposts.length) global.Outposts.refreshShelves(G, G.sys, G.t || 0);

    /* Before the dock: dockShip asks assignBerth for her berth, and the
     * lent bay is what sends her to the heavy one. */
    s.lentBay = (typeof d.lentBay === 'string' || typeof d.lentBay === 'number') ? d.lentBay : null;
    if (d.docked && G.sys.byId[d.docked]) {
      Sim.dockShip(s, G.sys.byId[d.docked], G.sys, G.t);
    } else {
      s.docked = null;
      if (!d.landedAt) s.pos = besideGrownStation(G, s.pos, data) || s.pos;
    }
    /* And anybody left adrift by one. */
    G.adrift.forEach(function (a) {
      if (a.pos && !a.rail && a.sysKey === ((G.here && G.here.id) || 'sys')) a.pos = besideGrownStation(G, a.pos, data) || a.pos;
    });
    /* STANDING ON A ROCK (2026-12-12). A world is in byId from generation;
     * a belt rock is there only once its stand-in has been asked for
     * (sim.js rockBody), and this is a fresh system nobody has asked. Ask,
     * or the lookup below finds nothing and she loads adrift beside the
     * rock she was saved standing on. A rock that no longer resolves - the
     * seed's field changed, or it was not a rock at all - leaves the lookup
     * empty and she loads in flight, as a missing world always has. */
    if (!s.docked && d.landedAt && typeof d.landedAt.body === 'string' && !G.sys.byId[d.landedAt.body] && Sim.rockBody) {
      Sim.rockBody(G.sys, d.landedAt.body);
    }
    s.gravOn = !!d.gravOn; s.gravHold = null;
    if (!s.docked && d.landedAt && G.sys.byId[d.landedAt.body] && Sim.updateLandedShip) {
      s.landed = true; s.crashed = false; s.landedOn = G.sys.byId[d.landedAt.body];
      s.landedAt = d.landedAt;
      /* Not yet stood on her gear in THIS session: main.js settles her on
       * the first frame, which gives a spot saved before 2026-11-03 (4 m up,
       * no fwdB) her stance and a heading in the world's turning frame. Until
       * then updateLandedShip takes the heading from the nose saved above. */
      s.settled = false;
      Sim.updateLandedShip(s, G.sys, G.t);
    }

    /* PICKING A CAREER UP IS NOT AN ARRIVAL, and the line below is the
     * whole of the fix for a bug that made loading your own save a crime.
     *
     * main.js detects a dock as the EDGE from not-docked to docked — which
     * is the right way to catch it, because there are two places a ship can
     * dock and only one of them is a call site. But newGame clears
     * wasDocked and restore then parks the ship on the clamps, so the very
     * next frame saw that edge and ran the arrival: contracts settled a
     * second time, the clamps banged, and — the part that actually broke a
     * career — Combat.arriveAtPort booked the player for arriving
     * UNANNOUNCED at a port they had been sitting in since before they
     * saved. That is a fine and a FUGITIVE flag, and a fugitive's ports do
     * not open, so loading a save could leave a mission impossible to
     * finish and every door in the system shut. Reported from a real
     * career, where it read — correctly — as the autopilot being broken.
     *
     * Sitting here rather than at the two call sites on purpose: restore is
     * the one function that puts a career back where it was, so it is the
     * one place that knows the ship did not fly here. The same guard is
     * why wasteCustoms only charges on arrival. */
    G.wasDocked = !!s.docked;
    return true;
  }

  /* ---- preferences -------------------------------------------------------
   * Settings are not career state: which way you like the grid or how loud
   * you want the drive follows YOU, not the ship you happen to be flying, so
   * they live under one global key and are deliberately absent from
   * snapshot(). Loading someone's old save must not reach into the options
   * and change them. */
  var PREFS_KEY = 'psg1|prefs';

  function loadPrefs() {
    var st = storage();
    if (!st) return null;
    try {
      var raw = st.getItem(PREFS_KEY);
      if (!raw) return null;
      var p = JSON.parse(raw);
      return (p && typeof p === 'object') ? p : null;
    } catch (e) { return null; }
  }

  function savePrefs(p) {
    var st = storage();
    if (!st) return false;
    try { st.setItem(PREFS_KEY, JSON.stringify(p || {})); return true; }
    catch (e) { return false; }
  }

  var Save = {
    snapshot: snapshot, store: store, load: load, clear: clear, restore: restore, blank: blank, migrateRenames: migrateRenames,
    loadPrefs: loadPrefs, savePrefs: savePrefs,
    SLOT_COUNT: SLOT_COUNT, VERSION: VERSION,
    DEPRECATED: DEPRECATED, slots: slots, readSlot: readSlot,
    writeSlot: writeSlot, clearSlot: clearSlot, autoLabel: autoLabel, describe: describe,
    recordText: recordText, parseRecord: parseRecord, writeRecord: writeRecord
  };
  global.Save = Save;
  if (typeof module !== 'undefined' && module.exports) module.exports = Save;
})(typeof window !== 'undefined' ? window : globalThis);
