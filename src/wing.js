/* wing.js — a ship of yours that flies with you (2026-12-23).
 *
 * Astra asked for fleet orders that can be given without being aboard, and
 * of "Follow me" she said: "they should fly beside you, and either above,
 * behind or alongside, flying in formation that the ship attempts to keep,
 * regardless of pilot maneuvering". And of the distance: "Under the
 * "Fleet" tab, there should be a frame called "Formations" - there are a
 * few to choose from but basically you can tell it how far off the ship to
 * maintain distance so we don't have any kersploded ships because of a
 * slipspace aperture opening amidships."
 *
 * fleet.js is the harbour master's book: a parked ship is a record, and an
 * ordered one a timetable. Neither is a ship in the sky. This module is
 * where a record becomes one, beside you, and goes back to being a record
 * when she berths. It holds the rules and nothing else: which formations
 * there are, where each ship's place in one is, how close is too close, who
 * may be told to follow and why not.
 *
 * STAGE 1 IS FORMATION FLYING ONLY. She joins you from close by, keeps her
 * place, berths when you dock and waits when you jump. Calling her across
 * a system or the stars, following your jumps, and fighting beside you are
 * the later stages of docs/superpowers/specs/2026-12-23-fleet-follow-me-
 * design.md and are refused here in words rather than half done.
 */
(function (global) {
  'use strict';

  /* THE FORMATIONS. A direction in YOUR ship's frame, [right, up, forward],
   * so the formation turns as you turn: "regardless of pilot maneuvering"
   * is her problem to solve, not a reason for the slot to stay where it
   * was. Astra named three ("above, behind or alongside"); alongside is
   * two because a pilot cares which side, and echelon is the one a second
   * and third ship read best in. The order is the order the frame lists
   * them and Left/Right step through. */
  var FORMATIONS = [
    { id: 'astern',  name: 'Astern',           dir: [0, 0, -1] },
    { id: 'abeam-s', name: 'Abeam, starboard', dir: [1, 0, 0] },
    { id: 'abeam-p', name: 'Abeam, port',      dir: [-1, 0, 0] },
    { id: 'above',   name: 'Above',            dir: [0, 1, 0] },
    { id: 'echelon', name: 'Echelon',          dir: [0.6, 0, -0.8] }
  ];
  var BY_ID = {};
  FORMATIONS.forEach(function (f) { BY_ID[f.id] = f; });

  /* Three, because each one is a real ship stepped every frame and the
   * formation has to stay readable from the seat. */
  var MAX = 3;
  var DEFAULT = { id: 'astern', keepKm: 2.0 };
  var KEEP_STEP = 0.1, KEEP_MAX = 20, KEEP_FLOOR = 0.2;

  /* A hull's length in km, by the renderer's own table when it is loaded
   * (it is not under some node tests), else the common 25 m. */
  function hullLenKm(hullId) {
    var C = global.Combat, R = global.Render;
    if (!C || !C.HULLS || !C.HULLS[hullId]) return 0.025;
    return R && R.hullLength ? R.hullLength(hullId) : 0.025;
  }

  /* THE LEAST SAFE DISTANCE, centre to centre, for `her` hull in a
   * formation whose biggest hull is `big`.
   *
   * What it must clear is her own arrival rift, for the day she jumps in
   * to her slot (stage 5): the rift trails from 0.4 to 3.0 of her hull
   * lengths astern of where she emerges and stands 1.6 lengths tall
   * (ARRIVAL_RIFT_RUN and ARRIVAL_RIFT_H in main.js), so 3.0 + 0.8 = 3.8
   * of her lengths in any direction holds all of it. Add half the biggest
   * hull, since the distance is between centres, and a quarter again as
   * margin. Rounded UP to the keep-off's own step, and never under 200 m:
   * a Talon's figure works out at 134 m, which is closer than a slot can
   * be held through a turn.
   *
   * Astra: "so we don't have any kersploded ships because of a slipspace
   * aperture opening amidships". (And, hers, kept for the late game: that
   * same aperture as a weapon, "like telefragging".) */
  function leastKm(herHullId, bigHullId) {
    var need = 1.25 * (3.8 * hullLenKm(herHullId) + 0.5 * hullLenKm(bigHullId));
    /* In whole tenths, so the figure is one the keep-off can be set to;
     * the 1e-9 keeps a need that IS a tenth from rounding up past it. */
    return Math.max(KEEP_FLOOR, Math.ceil(need * 10 - 1e-9) / 10);
  }

  /* The ships told to follow, in the order they were told: the first is
   * nearest you in the formation and keeps that place. */
  function followers(G) {
    return ((G && G.fleet) || []).filter(function (r) { return r && r.follow; }).sort(function (a, b) {
      var d = (a.follow.t0 || 0) - (b.follow.t0 || 0);
      return d || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);
    });
  }

  /* THE ONES AT THIS STAR (2026-12-23, from the review). A jump leaves a
   * follower waiting with the order standing, so `followers` can hold
   * ships a star away. The formation is the ships that can be in it: the
   * cap of three and the least distance count these, or three left at one
   * star refused a fourth at the next with "three ships are on your wing
   * already" and nobody on your wing. */
  function followersHere(G) {
    var here = G && G.here && G.here.id;
    return followers(G).filter(function (r) { return !(r.star && here && r.star !== here); });
  }

  /* The least for the formation as it stands: the worst of the followers,
   * each against the longest hull present, yours included. One ship that
   * needs room widens it for all of them, because the slots are multiples
   * of one distance. */
  function leastFor(G) {
    var fs = followersHere(G);
    if (!fs.length) return KEEP_FLOOR;
    var big = G.ship && G.ship.hullId, bigLen = hullLenKm(big);
    fs.forEach(function (r) { if (hullLenKm(r.hullId) > bigLen) { big = r.hullId; bigLen = hullLenKm(big); } });
    var least = KEEP_FLOOR;
    fs.forEach(function (r) { least = Math.max(least, leastKm(r.hullId, big)); });
    return least;
  }

  /* The career's setting, or the default. Reads only: an untouched career
   * saves no `formation` at all. */
  function formation(G) {
    var f = G && G.formation;
    if (f && BY_ID[f.id] && f.keepKm > 0) return { id: f.id, keepKm: f.keepKm };
    return { id: DEFAULT.id, keepKm: DEFAULT.keepKm };
  }

  function setFormation(G, id, keepKm) {
    if (!BY_ID[id]) return { ok: false, why: 'no such formation' };
    var k = Math.round((+keepKm || 0) / KEEP_STEP) * KEEP_STEP;
    k = Math.max(leastFor(G), Math.min(KEEP_MAX, k));
    k = Math.round(k * 10) / 10;
    G.formation = { id: id, keepKm: k };
    return { ok: true, formation: { id: id, keepKm: k } };
  }

  /* Where the index'th follower (0 nearest) flies, in your frame, km. */
  function slotOff(id, index, keepKm) {
    var f = BY_ID[id];
    if (!f) return null;
    var k = keepKm * ((index | 0) + 1);
    return [f.dir[0] * k + 0, f.dir[1] * k + 0, f.dir[2] * k + 0];
  }

  /* ---- where she is when she is not at a berth -----------------------------
   *
   * A parked ship is at a port (rec.port). A ship that left a berth to fly
   * with you and then stopped (you landed, you jumped, you told her to
   * hold) is at no port: she is IN ORBIT, and `rec.orbit` says about what.
   * It is its own field and not part of `rec.follow`, because Hold ends
   * the following and she is still in orbit afterwards (the first draft of
   * the design had it as `follow.at` and that could not survive a Hold).
   *
   * `rec.port` is left alone, as her last real port. A build that has
   * never heard of this module reads her as berthed there, which is a
   * kinder thing to find in an old save than a ship at no port at all.
   *
   * Two kinds, one field: about a WORLD she holds overhead, and off a PORT
   * (`off: true`, one that could not take her hull) she lies fifty
   * kilometres out, the way a heavy that never takes a berth does. */
  function orbitOf(sys, bodyId) {
    var b = sys && sys.byId ? sys.byId[bodyId] : null;
    if (!b) return null;
    var o = { body: b.id, name: b.name || 'a body' };
    if (b.kind === 'station') o.off = true;
    return o;
  }
  function homeBody(rec) { return rec ? (rec.orbit ? rec.orbit.body : rec.port) : null; }

  /* How far from the body's centre she holds, km. Off a port: clear of
   * its traffic. About a world: half a radius up, but never more than
   * 1,000 km. PLAN CHANGE (2026-12-23): the plan said 1.5 radii + 50 flat.
   * About a giant that is tens of thousands of km above anything you can
   * be doing there, far outside the range she can rejoin you from
   * (Sim.WAKE_RANGE, 3,000 km), so a ship left in orbit while you landed
   * on a big world would never have come down to you again. */
  var ORBIT_ALT_MAX = 1000, PORT_OFFING = 50;
  function orbitRadiusKm(body) {
    var R = body.radius || 0;
    if (body.kind === 'station') return PORT_OFFING + 1.5 * R;
    return R + Math.min(0.5 * R + 50, ORBIT_ALT_MAX);
  }

  /* Where a ship that is not live is, in this system: at her port, or in
   * her orbit on the side of the body nearest `nearPos`. "Nearest you" is
   * on purpose: she keeps station above wherever you are on that world,
   * so the ship you left overhead is overhead when you lift, and not on
   * the far side because the clock ran. Null if her body is not here. */
  function parkedState(rec, sys, t, nearPos) {
    var S = global.Sim, V = global.V;
    var body = sys && sys.byId ? sys.byId[homeBody(rec)] : null;
    if (!body || !S || !V) return null;
    var bs = S.bodyState(body, sys, t);
    if (!rec.orbit) return { pos: bs.pos, vel: bs.vel, body: body };
    var dir = nearPos ? V.sub(nearPos, bs.pos) : null;
    var len = dir ? V.len(dir) : 0;
    dir = len > 1e-6 ? V.scale(dir, 1 / len) : { x: 1, y: 0, z: 0 };
    return { pos: V.addScaled(bs.pos, dir, orbitRadiusKm(body)), vel: bs.vel, body: body };
  }

  function placeWords(rec) {
    if (rec.orbit) return (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name;
    return rec.portName || 'her berth';
  }
  /* The same, after "she waits": at a berth it wants its preposition. */
  function waitWords(rec) { return rec.orbit ? placeWords(rec) : 'at ' + placeWords(rec); }
  function fmtKm(d) {
    if (d >= 1e6) return (d / 1e6).toFixed(1) + ' million km';
    return String(Math.round(d)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' km';
  }

  /* ---- the order ---------------------------------------------------------
   *
   * WHO MAY BE TOLD TO FOLLOW. The order of the refusals is the order a
   * captain would ask the questions in: is she mine, is she free, is there
   * anyone to fly her, is she held, can she reach me. Each is a sentence
   * (CLAUDE.md doctrine 5), and the two that are limits of THIS STAGE say
   * "yet" or "for now", so nobody takes them for the rule. */
  function canFollow(G, rec, sys, t) {
    var F = global.Fleet, S = global.Sim, V = global.V;
    if (!rec) return { ok: false, why: 'no such ship' };
    if (rec.partner) return { ok: false, why: rec.partner.name + '\'s ship: she is not yours to command' };
    if (rec.follow) return { ok: false, why: 'she is following you already' };
    /* A ship trading on your own account (fleettrade.js, 2026-12-28) is
     * refused the same way as a house's hull; tradeWhy has her sentence. */
    if (rec.trade || rec.merchant) return { ok: false, why: F.tradeWhy(G, rec) };
    if (rec.work) return { ok: false, why: 'she is working ' + rec.work.siteName + ' - recall her first' };
    /* Stage 4 lets Follow me replace a port order; until she can fly a leg
     * that ends at you, the honest answer is to wait for the one she is on. */
    /* On station after "come to me" (fleet.js, 2026-12-24) she is under an
     * order still, and "under way for your position" would be untrue. */
    if (F.onStation && F.onStation(rec)) {
      return { ok: false, why: 'she is holding station ' + rec.order.meet.name + ' - send her to a port first, then she can follow' };
    }
    /* ...and on her way to it she will not end alongside anything: she ends
     * on station (review, 2026-12-25: the old words promised "alongside"
     * and then refused her when she arrived). */
    if (rec.order && rec.order.kind === 'come' && rec.order.meet) {
      return { ok: false, why: 'she is under way for ' + rec.order.toName + ' and will take station there - send her to a port first, then she can follow' };
    }
    if (rec.order) return { ok: false, why: 'she is under way for ' + rec.order.toName + ' - she can join you when she is alongside' };
    if (!(rec.crew || []).length) return { ok: false, why: 'nobody is aboard to answer' };
    if (!F.pilotOf(rec)) return { ok: false, why: 'nobody aboard can helm her' };
    if (rec.arrears > 0) return { ok: false, why: 'the harbour will not release her — ' + rec.arrears + ' cr owed' };
    if (rec.star && G.here && rec.star !== G.here.id) {
      return { ok: false, why: 'she is at ' + (rec.starName || 'another star') + ': she cannot cross the stars to you yet' };
    }
    if (followersHere(G).length >= MAX) return { ok: false, why: 'three ships are on your wing already' };
    if (!F.berthedWithYou(G, rec)) {
      var ps = G.ship ? parkedState(rec, sys, t, G.ship.pos) : null;
      var d = ps ? V.dist(ps.pos, G.ship.pos) : Infinity;
      if (!(d <= S.WAKE_RANGE)) {
        return { ok: false, why: 'she is at ' + placeWords(rec).replace(/^(in orbit about|lying off) /, '') +
                                 (isFinite(d) ? ', ' + fmtKm(d) + ' off' : '') +
                                 ': she can only join you from close by, for now' };
      }
    }
    return { ok: true };
  }

  /* FOLLOW ME. One ship that needs more room widens the formation for all
   * of them (leastFor), and the caller is told so it can say so. */
  function follow(G, rec, sys, t) {
    var can = canFollow(G, rec, sys, t);
    if (!can.ok) return can;
    rec.follow = { t0: t };
    var f = formation(G), least = leastFor(G), raised = null;
    if (least > f.keepKm + 1e-9) { G.formation = { id: f.id, keepKm: least }; raised = least; }
    return { ok: true, raisedTo: raised };
  }

  /* HOLD. The following ends and she stays where she is: on her clamp, or
   * in the orbit she was already waiting in. */
  function hold(G, rec, sys, t) {
    if (!rec) return { ok: false, why: 'no such ship' };
    if (!rec.follow) return { ok: false, why: 'she is not following you' };
    /* On your wing she stops where she is: off the nearest body, which
     * beside a port is the port. (Astra's design, section 3a: "she takes
     * up orbit about the nearest body".) */
    var spec = sys ? specOf(sys, rec) : null;
    if (spec && spec.live) {
      var b = nearestBody(sys, spec.live.pos, t);
      stow(G, sys, rec, b ? { body: b.id } : { port: rec.port });
    }
    delete rec.follow;
    return { ok: true, at: placeWords(rec) };
  }

  var FIGHT_WORDS = { fighting: 'fighting', clear: 'standing clear', holding: 'holding fire' };
  /* What the Fleet tab and her own report say of her, or null when this
   * module has nothing to say (an ordinary parked ship, or one on a port
   * order, a work order or a firm's book: those words are fleet.js's).
   * `where: null` means "where the book already says she is". A ship
   * trading on your own account is fleet.js's to describe as well
   * (2026-12-28). */
  function words(G, rec, sys, t) {
    if (!rec || rec.order || rec.work || rec.trade || rec.merchant) return null;
    if (!rec.follow && !rec.orbit) return null;
    var F = global.Fleet;
    if (rec.follow && rec.follow.live) {
      var f = BY_ID[formation(G).id];
      /* A FIGHT COMES FIRST (2026-12-28, wingfight.js). What she is doing
       * about the ship attacking you is on her record, so these words can
       * be had with no system to look in (her report, the radio's rows),
       * and the reason is always said with the state. It is asked before
       * "falling behind" because a ship standing clear is out of her slot
       * on purpose. She is still on your wing: `where` does not change. */
      var fight = rec.follow.fight;
      if (fight && FIGHT_WORDS[fight.state]) {
        /* "fighting" was the one state printed with no reason, which was
         * right while it had none. Since the review of 2026-12-28 it has
         * one when every gun she carries is out of reach (wingfight.js
         * judge), and then it is printed after the name like the others. */
        var fw = FIGHT_WORDS[fight.state] + (fight.state === 'fighting' ? ' ' + fight.vs + (fight.why ? ': ' + fight.why : '') : ': ' + fight.why);
        return { where: 'on your wing', doing: fw, say: fw };
      }
      var spec = sys ? specOf(sys, rec) : null;
      if (spec && fallingBehind(G, spec)) {
        return { where: 'on your wing', doing: 'following: falling behind, ' + fmtKm(spec.slotErr || 0) + ' out of place',
                 say: 'falling behind, ' + fmtKm(spec.slotErr || 0) + ' out of her place' };
      }
      return { where: 'on your wing', doing: 'following: ' + f.name.toLowerCase(),
               say: 'on your wing, ' + f.name.toLowerCase() };
    }
    if (rec.orbit) {
      var w = placeWords(rec);
      if (!rec.follow) return { where: w, doing: 'holding', say: w + ', holding' };
      return { where: w, doing: 'following: waiting' + (rec.follow.why ? ': ' + rec.follow.why : ''),
               say: w + ', waiting for you' };
    }
    var here = F && F.berthedWithYou(G, rec);
    return { where: null,
             doing: here ? 'following: she lifts when you do' : 'following: waiting at ' + placeWords(rec),
             say: 'on the clamp at ' + placeWords(rec) + ', ready to lift with you' };
  }

  /* ---- on your wing: the record as a ship in the sky ------------------------
   *
   * THE LIVE SHIP. While she flies with you she is a spec in sys.patrols
   * with no rail (`rail.type: 'lifted'`, the shape hunters.js gives a
   * squad that drops out of slipspace), so everything that draws, lists
   * or ranges ships sees her with no change of its own. `follower: true`
   * is what the few places that must treat her differently read: Sim
   * steers her to her slot and nothing else; your weapons pass her by.
   * (In stage 1 every weapon passed her by. Since 2026-12-28 another
   * ship's fire reaches her, she breaks off under 40 % of her hull, and
   * at no hull she is lost: wingfight.js onHit and lost. Your own fire
   * still does nothing to her.)
   *
   * She exists only while she is flying. Berthed or in orbit she is her
   * record and nothing is stepped for her; `rec.follow.live` says she was
   * in the sky when the game was saved, so a load puts her back in her
   * slot rather than at a port she left an hour ago.
   *
   * HER THRUST IS HER OWN: her hull's kN over what she weighs loaded
   * (Fleet.massOf), the same figure her port orders are flown on, so a
   * Meridian is left behind by a Talon's full burn and catches up after.
   * Stage 1 gave her hull points and thrust and said her shield and guns
   * would come with the fighting. Since 2026-12-28 (stage 2) they have:
   *
   * HER SHIELD IS THE GENERATOR SHE HAS FITTED, and `armed` is whether
   * her fit has a weapon in it (WingFight.weapons: guns, less mining
   * lasers). Neither is asked of her class. Her `cls` is her hull's mesh,
   * because that is what draws her, and combat's class tables are keyed
   * by cls: left to them a Samaritan (mesh `tender`) with a gun fitted
   * read as unarmed, a converted Wren likewise, and every hull flew the
   * shield of whatever its mesh happened to be named after, or none if
   * the table had no such row. So both shield fields are set here, as
   * numbers, every time she is lifted, and Combat.npcShield's lazy fill
   * from the class table (it runs only on an undefined shieldMax) never
   * runs for her. Combat.isArmedNpc reads `armed` for a follower before
   * it looks at any table.
   *
   * Her shield's charge goes home to the record with her hull points
   * (`rec.shieldHp`, additive: a record without one has it full). It
   * refills in the sky by the loop every NPC's does (Combat.update, on
   * shieldIdleAt). NOTHING REFILLS IT WHILE SHE IS PARKED: stowed with
   * her shield down she lifts with it down, however long she sat. That is
   * left as it is and is the owner's to call.
   *
   * WingFight is reached through `global` and tested for at each use: a
   * build without that module lifts her unarmed and she flies as she did
   * in stage 1. */
  function shieldCap(rec) {
    var C = global.Combat;
    if (!C || !C.fittedList || !rec) return 0;
    var list = C.fittedList(rec);
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it && it.kind === 'shield') return it.cap > 0 ? it.cap : 0;
    }
    return 0;
  }
  /* The charge she lifts with: the record's when it has one, held between
   * nothing and what her generator holds (a generator sold while she was
   * parked takes its charge with it), else full. */
  function shieldOf(rec, cap) {
    var hp = rec.shieldHp;
    if (typeof hp !== 'number' || hp !== hp) return cap;
    return Math.max(0, Math.min(cap, hp));
  }

  function specOf(sys, rec) {
    var ps = (sys && sys.patrols) || [], id = 'wing|' + rec.id;
    for (var i = 0; i < ps.length; i++) if (ps[i].follower && ps[i].id === id) return ps[i];
    return null;
  }

  function specFor(G, rec, sys, st) {
    var C = global.Combat, F = global.Fleet, V = global.V;
    var hull = (C && C.HULLS && C.HULLS[rec.hullId]) || {};
    var you = G.ship || {};
    var fwd = st.fwd || you.fwd || { x: 1, y: 0, z: 0 }, up = st.up || you.up || { x: 0, y: 0, z: 1 };
    var cap = shieldCap(rec);
    var spec = {
      id: 'wing|' + rec.id, kind: 'fleet', follower: true, owned: true, fleetId: rec.id,
      name: rec.name, reg: rec.reg || undefined,
      /* The mesh the yard drew when you bought her, as Fleet.routeFor
       * gives a ship on a port order. */
      cls: hull.mesh || 'courier', className: hull.name || rec.hullId,
      sizeLetter: hull.size ? hull.size.toLowerCase() : 's',
      /* Drawn at her true length (render.js reads `size` as km of hull). */
      size: hullLenKm(rec.hullId),
      color: '#ffd27f', faction: null,
      accel: (hull.thrustKN || 2000) / F.massOf(rec) / 1000,          // km/s²
      hullHp: rec.hullHp === undefined || rec.hullHp === null ? hull.hullMax : rec.hullHp,
      hullMax: hull.hullMax,
      /* From her fit, never her mesh: see THE LIVE SHIP above. */
      shieldMax: cap, shieldHp: shieldOf(rec, cap),
      armed: !!global.WingFight && global.WingFight.weapons(rec).length > 0,
      rail: { type: 'lifted' }, mode: 'formation', modeSince: 0,
      slot: { off: [0, 0, 0], flip: false },
      live: { pos: V.clone(st.pos), vel: V.clone(st.vel), fwd: V.clone(fwd), up: V.clone(up),
              right: V.cross(fwd, up), phase: 'live' }
    };
    var L = spec.live;
    L.spec = spec; L.kind = 'fleet'; L.id = spec.id; L.name = spec.name; L.cls = spec.cls;
    L.className = spec.className; L.size = spec.size; L.sizeLetter = spec.sizeLetter;
    L.color = spec.color; L.faction = null; L.mode = 'formation'; L.owned = true; L.fleetId = rec.id;
    if (spec.reg) L.reg = spec.reg;
    return spec;
  }

  function slotWorld(ship, off) {
    var V = global.V;
    return V.add(ship.pos, V.add(V.add(V.scale(ship.right, off[0]), V.scale(ship.up, off[1])), V.scale(ship.fwd, off[2])));
  }
  /* How far she is from her place, km. */
  function outOfPlaceKm(G, spec) {
    return global.V.dist(spec.live.pos, slotWorld(G.ship, spec.slot.off));
  }

  /* ---- falling behind --------------------------------------------------
   *
   * WHEN THE TAB SAYS "FALLING BEHIND" (2026-12-23). Measured, not chosen
   * (CLAUDE.md doctrine 6): tools/measure-wing.js table (a), one ship
   * following a Talon (18.9 m/s2) at 2.0 km through 20 s steady, 30 s of
   * your full burn, 60 s coasting, a quarter turn and 40 s more.
   *
   *   hull       m/s2  burn 10s  burn 20s  burn 30s   worst  back<100m  turn worst  back<100m  past 4 km at    for
   *   talon      28.4    0.00      0.00      0.00     0.00     0.1 s     2.83 km     18.3 s      never
   *   mule       37.2    0.00      0.00      0.00     0.00     0.1 s     2.83 km     15.9 s      never
   *   longhaul   25.2    0.00      0.00      0.00     0.00     0.1 s     2.83 km     19.4 s      never
   *   leviathan  12.0    0.35      1.39      3.13     4.95    56.0 s     2.83 km     27.8 s     34.9 s    25.2 s
   *   capital    11.4    0.38      1.52      3.42     5.71    > 60 s     3.01 km     26.4 s     32.8 s    34.6 s
   *   (km; the Talon in each of the five formations read the same but
   *   Above, whose slot does not move in a yaw.)
   *
   * What it shows: a hull with your thrust or better is never out of her
   * place under your burn, but your TURN alone swings her slot away from
   * her, 2.83 km for a quarter turn and twice her slot's distance for a
   * half turn, and she takes about 20 s to fly round to it. So distance
   * alone cannot mean "she cannot keep up". The limit is therefore twice
   * the distance of her own slot, which is the most any turn of yours can
   * put her out by, and never under BEHIND_KM (a 0.2 km slot would make
   * the limit 400 m, inside ordinary settling); and she must stay past it
   * for BEHIND_S, so one frame of a slot changing is not it.
   *
   * THE PLAN'S RULE, AND WHERE THE TABLE OVERRULED IT. The plan asked for
   * "the smallest round pair for which a Talon following a Talon is never
   * falling behind, and a Capital is within 30 s of the full burn", with
   * the limit at twice the keep-off. Twice the keep-off is 4 km, and the
   * Capital does not pass 4 km until 32.8 s. The limit is the principled
   * part (anything nearer flags a ship for your own half turn), so it
   * stands and the 30 s gave way: she is "falling behind" about 38 s into
   * a full burn she cannot match. */
  var BEHIND_KM = 1, BEHIND_S = 5;
  function behindLimitKm(spec) {
    var o = (spec.slot && spec.slot.off) || [0, 0, 0];
    return Math.max(BEHIND_KM, 2 * Math.sqrt(o[0] * o[0] + o[1] * o[1] + o[2] * o[2]));
  }
  /* `spec.slotErr` is Sim's, taken as it steers her (both of you at the
   * same instant); `spec.behindSince` is when she last went past her
   * limit, kept by sync. */
  function fallingBehind(G, spec) {
    return !!(spec && spec.live && spec.behindSince !== undefined && G.t - spec.behindSince > BEHIND_S);
  }

  /* The body whose surface is nearest a point: worlds, moons, stars and
   * ports alike. Not an FTL link buoy (2026-12-29): it is a 30 m mast with
   * no berth, and a wing ship beside one would have been stowed "at" it
   * instead of off the world it orbits. */
  function nearestBody(sys, pos, t) {
    var S = global.Sim, V = global.V, best = null, bd = Infinity;
    ((sys && sys.bodies) || []).forEach(function (b) {
      if (!b || b.fieldRef || b.rockRef || b.buoy) return;
      var d = V.dist(S.bodyState(b, sys, t).pos, pos) - (b.radius || 0);
      if (d < bd) { bd = d; best = b; }
    });
    return best;
  }

  function drop(sys, spec) {
    var ps = sys.patrols || [], i = ps.indexOf(spec);
    if (i >= 0) ps.splice(i, 1);
    spec.live = null;
    sys._ships = null;
  }

  /* LEAVING A CLAMP, SHE PAYS FOR IT (2026-12-23, from the review). Off a
   * berth no rent runs (Fleet.berthDue), so whole weeks owed and not yet
   * settled were forgiven the moment she lifted: three weeks on the clamp,
   * Follow me, and the port was never paid. The port is settled as she
   * leaves, the way Fleet.settle does it at a desk: paid if you can, and
   * carried as arrears on her record if you cannot. */
  function leaveBerth(G, rec, lines) {
    var F = global.Fleet, s = G.ship;
    if (!F || !F.berthDue || F.offBerth(rec)) return;
    var due = F.berthDue(rec, G.t);
    rec.berthTo = due.berthTo;
    var owe = (rec.arrears || 0) + due.cr;
    if (!(owe > 0)) return;
    if (s && s.credits >= owe) {
      s.credits -= owe;
      rec.arrears = 0;
      lines.push('Berth ' + owe + ' cr  ·  ' + rec.name + ' leaving ' + (rec.portName || 'her clamp'));
    } else {
      rec.arrears = owe;
      lines.push(rec.name + ' leaves ' + (rec.portName || 'her clamp') + ' owing ' + owe + ' cr berthing');
    }
  }

  function lift(G, sys, rec, st) {
    var spec = specFor(G, rec, sys, st);
    /* PLACED AT THIS INSTANT. Sim steers a flown ship on the footing that
     * her position is a frame older than yours (steerNpc, "HER CLOCK
     * FIRST") and coasts her a step before it aims. One put down beside
     * you now is not a frame old: stepped, she stood a frame of travel
     * ahead of her slot, 180 m at 5 AU (measured, 2026-12-23). Sim skips
     * her first step on this mark. */
    spec.fresh = true;
    (sys.patrols = sys.patrols || []).push(spec);
    sys._ships = null;
    rec.follow.live = true;
    delete rec.follow.why;
    delete rec.orbit;
    return spec;
  }

  /* BACK TO A RECORD. `where` is { port: id } for a berth or { body: id,
   * why } for an orbit. Her hull points go home with her, and since
   * 2026-12-28 her shield's charge with them; a berth starts her rent
   * clock there and then, so the time she flew is never billed. */
  function stow(G, sys, rec, where) {
    var F = global.Fleet, spec = specOf(sys, rec);
    if (spec) { if (spec.live) { rec.hullHp = spec.hullHp; rec.shieldHp = spec.shieldHp; } drop(sys, spec); }
    /* A ship that is a record again is in no fight (2026-12-28): the
     * state on her record is true only of a ship flying beside you, and
     * every berth, orbit, jump and loss of your own ship comes through
     * here. */
    if (rec.follow) { delete rec.follow.live; delete rec.follow.fight; }
    var p = where.port ? sys.byId[where.port] : null;
    if (p) {
      rec.port = p.id; rec.portName = p.name;
      rec.portFaction = F && F.flagOf ? F.flagOf(sys, p.id) : rec.portFaction;
      rec.berthTo = G.t;
      delete rec.orbit;
      if (rec.follow) delete rec.follow.why;
      return;
    }
    rec.orbit = orbitOf(sys, where.body) || rec.orbit;
    if (rec.follow) { if (where.why) rec.follow.why = where.why; else delete rec.follow.why; }
  }

  /* Can this port take her hull? The yard's own rule (Combat.takesXL): an
   * XL hull berths only where there is a slip for one. */
  function fits(rec, port) {
    var C = global.Combat, hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    if (!hull || hull.size !== 'XL') return true;
    return !!(C.takesXL && C.takesXL(port));
  }

  /* You have stopped (docked or landed): where does she go? */
  function stopFor(G, sys, rec) {
    var ship = G.ship;
    if (ship.docked && sys.byId[ship.docked]) {
      var p = sys.byId[ship.docked];
      /* A port that cannot take her: she lies off it, as the heavies that
       * never take a berth do. */
      return fits(rec, p) ? { port: p.id } : { body: p.id };
    }
    var on = ship.landedOn && typeof ship.landedOn === 'object' ? ship.landedOn.id : ship.landedOn;
    if (on && sys.byId[on]) return { body: on };
    var b = nearestBody(sys, ship.pos, G.t);
    return b ? { body: b.id } : { port: rec.port };
  }

  /* How far from a port you must be before a ship berthed there lifts to
   * join you: clear of its hull and its mouth, so she is not conjured
   * beside you in the passage. And how far off its hull she appears. */
  var LIFT_CLEAR_KM = 1.0, LIFT_OUT_KM = 0.2;
  /* When you dock, a follower berths once she is this close to the port,
   * past its hull and her own place in the formation; one further off
   * keeps flying in and berths when she gets there. */
  var BERTH_KM = 5;

  /* EVERY FRAME YOU ARE NOT IN CRUISE, before Sim steps the ships. Keeps
   * each follower at this star in the right shape: lifts a waiting one
   * when you are flying and she is in reach, gives a flying one her slot,
   * and puts her away when you dock or land. Returns lines to say. */
  function sync(G, sys, t) {
    var lines = [], ship = G && G.ship, V = global.V, S = global.Sim;
    if (!ship || !sys || !ship.pos) return lines;
    var fs = followers(G);
    /* A ship in the sky whose record is no longer following (sold, taken
     * for a lien, a career swapped under her) goes with it. */
    var ps0 = sys.patrols || [];
    for (var o = ps0.length - 1; o >= 0; o--) {
      if (!ps0[o].follower) continue;
      var owner = null;
      for (var q = 0; q < fs.length; q++) if (fs[q].id === ps0[o].fleetId) owner = fs[q];
      if (!owner) drop(sys, ps0[o]);
    }
    if (!fs.length) return lines;
    var f = formation(G), keep = Math.max(f.keepKm, leastFor(G));
    var stopped = !!(ship.docked || ship.landed);
    var idx = 0;
    for (var i = 0; i < fs.length; i++) {
      var rec = fs[i];
      if (rec.star && G.here && rec.star !== G.here.id) continue;
      /* ...nor a ship trading on your own account (2026-12-28): she cannot
       * take Follow me, and a record that carried both is not flown. */
      if (rec.order || rec.work || rec.trade || rec.merchant) continue;
      var place = idx++;
      var spec = specOf(sys, rec);
      /* A SHIP MARKED DEAD IS NEVER FLOWN, AND NEVER LIFTED AGAIN
       * (2026-12-28). The loss itself is wingfight.js lost, which takes
       * her record out of the fleet before anything else can run, so a
       * ship lost that way never reaches this line: `followers` reads the
       * fleet, and there is no record left to lift. This is the second
       * lock, for a spec marked dead by some path that is not `lost`
       * (nothing does it today). Dropping her alone would not hold: her
       * record still says she is on your wing (`follow.live`), and the
       * branch below that lifts a loaded save would put her back beside
       * you next frame. So the loss is finished properly, with whatever
       * `lost` says added to the lines this returns; without that module
       * she is taken out of the sky and off the order, and her record
       * stays where it last was. Either way her place in the formation
       * is given up this frame. */
      if (spec && spec.dead) {
        var WFd = global.WingFight;
        if (WFd && WFd.lost) {
          WFd.lost(sys, G, spec, spec.killedBy || null, t, { say: function (m) { lines.push(m); } });
        } else { drop(sys, spec); delete rec.follow; }
        idx--;
        continue;
      }
      /* Put to sleep under us (Sim.sleepAll): she is not in the sky. */
      if (spec && !spec.live) { drop(sys, spec); spec = null; }
      if (spec) {
        rec.hullHp = spec.hullHp;
        rec.shieldHp = spec.shieldHp;
        spec.slot.off = slotOff(f.id, place, keep);
        /* She flies formation and nothing else, whatever some other
         * module has decided for a ship in sys.patrols. */
        spec.mode = 'formation'; spec.target = null; spec.threat = null; spec.defendTarget = null;
        /* THE FIGHT (2026-12-28, wingfight.js). Asked once a frame, here,
         * after she has been put back in formation with no target: she
         * stays a ship in formation whatever the answer, and standing
         * clear is the same law given another place to hold. The state
         * goes on her record and any line it has to say is said. Without
         * the module there is no fight, and one a save brought in is
         * taken off so the tab cannot go on saying it. */
        var WF = global.WingFight, clear = false;
        if (WF && WF.step) {
          var fs2 = WF.step(G, sys, rec, spec, t);
          if (fs2.off) { spec.slot.off = fs2.off; clear = true; }
          if (fs2.line) lines.push(fs2.line);
        } else if (rec.follow.fight) delete rec.follow.fight;
        /* Out of the cruise bubble she has your velocity, not its last. */
        if (spec.carryOff) { spec.live.vel = V.clone(ship.vel); delete spec.carryOff; delete spec.behindSince; spec.slotErr = 0; }
        /* Past her limit: note when, for fallingBehind. Never while she
         * stands clear: a ship out of her formation slot on purpose is
         * not "falling behind", and Sim's slotErr that frame is measured
         * to wherever she was last told to stand. */
        if (!clear && (spec.slotErr || 0) > behindLimitKm(spec)) { if (spec.behindSince === undefined) spec.behindSince = t; }
        else delete spec.behindSince;
        if (ship.docked) {
          var p = sys.byId[ship.docked];
          var reach = (p ? (p.radius || 0) : 0) + keep * (place + 1) + BERTH_KM;
          if (!p || V.dist(spec.live.pos, S.bodyState(p, sys, t).pos) <= reach) stow(G, sys, rec, stopFor(G, sys, rec));
        } else if (ship.landed) {
          if (V.dist(spec.live.pos, ship.pos) <= S.WAKE_RANGE) stow(G, sys, rec, stopFor(G, sys, rec));
        }
        continue;
      }
      if (stopped) {
        /* A save made while she was still flying in to you. */
        if (rec.follow.live) stow(G, sys, rec, stopFor(G, sys, rec));
        continue;
      }
      if (rec.follow.live) {
        /* A LOADED SAVE: she was on your wing, so she is on your wing. */
        lift(G, sys, rec, { pos: slotWorld(ship, slotOff(f.id, place, keep)), vel: ship.vel, fwd: ship.fwd, up: ship.up })
          .slot.off = slotOff(f.id, place, keep);
        continue;
      }
      var ps = parkedState(rec, sys, t, ship.pos);
      if (!ps) continue;
      var d = V.dist(ps.pos, ship.pos);
      if (d > S.WAKE_RANGE) continue;
      var from = ps.pos;
      if (!rec.orbit) {
        /* From a berth: once you are clear of the port, she comes out of
         * it on your side. */
        var R = ps.body.radius || 0;
        if (d < R + LIFT_CLEAR_KM) continue;
        from = V.addScaled(ps.pos, V.scale(V.sub(ship.pos, ps.pos), 1 / d), R + LIFT_OUT_KM);
      }
      var toYou = V.sub(ship.pos, from), tl = V.len(toYou);
      leaveBerth(G, rec, lines);
      lift(G, sys, rec, { pos: from, vel: ps.vel, fwd: tl > 1e-6 ? V.scale(toYou, 1 / tl) : ship.fwd, up: ship.up })
        .slot.off = slotOff(f.id, place, keep);
    }
    return lines;
  }

  /* IN CRUISE the bubble carries the formation: each ship keeps the place
   * she had, in your frame, when it formed, and turns as you turn. Nothing
   * in cruise is flown by thrust, hers included. */
  /* Called twice a cruise frame (main.js): with `markOnly` before the
   * drive moves you, to take each ship's place while it is still true,
   * and again after, to put her in it. */
  function carry(G, sys, markOnly) {
    var ship = G && G.ship, V = global.V, ps = (sys && sys.patrols) || [];
    for (var i = 0; i < ps.length; i++) {
      var spec = ps[i];
      if (!spec.follower || !spec.live) continue;
      var L = spec.live;
      /* IN CRUISE THERE IS NO FIGHT (2026-12-28). The cruise frame returns
       * before Wing.sync is reached (main.js), so nothing else would take
       * the state off her record, and the tab would read "fighting" for
       * the length of a crossing. Out of cruise, WingFight.step takes the
       * fight up again if there still is one. */
      var cr = global.Fleet && global.Fleet.byId ? global.Fleet.byId(G, spec.fleetId) : null;
      if (cr && cr.follow && cr.follow.fight) delete cr.follow.fight;
      if (!spec.carryOff) {
        var d = V.sub(L.pos, ship.pos);
        spec.carryOff = [V.dot(d, ship.right), V.dot(d, ship.up), V.dot(d, ship.fwd)];
      }
      if (markOnly) continue;
      L.pos = slotWorld(ship, spec.carryOff);
      L.vel = V.clone(ship.vel);
      L.fwd = V.clone(ship.fwd); L.up = V.clone(ship.up); L.right = V.cross(L.fwd, L.up);
      L.throttle = 0;
    }
  }

  /* YOU JUMP. She cannot yet (stage 5): she waits off the nearest body and
   * the order stands, so she rejoins you when you come back for her. */
  var NO_JUMP = 'she cannot follow a jump yet';
  /* YOU LOSE YOUR SHIP (2026-12-23). Nothing used to tell her: her slot
   * simply moved to the new hull above your home world, so she burned
   * after it from wherever she was (766 million km in the probe, 5 AU
   * out), the tab read "falling behind", and at high warp the snap put
   * her into her slot across the whole system. Astra: "Hold where I
   * died". Called BEFORE the new ship is made, while G.ship.pos is still
   * the place. */
  var LOST = 'you lost your ship';
  /* Every follower at this star goes back to a record in orbit about the
   * body nearest her, with the order standing and `why` as the reason the
   * tab gives. `line(rec)` words what is said for each one that was
   * flying. */
  function waitAll(G, sys, t, why, line) {
    var lines = [];
    followers(G).forEach(function (rec) {
      if (rec.star && G.here && rec.star !== G.here.id) return;
      var spec = specOf(sys, rec);
      if (spec && spec.live) {
        var b = nearestBody(sys, spec.live.pos, t);
        stow(G, sys, rec, b ? { body: b.id, why: why } : { port: rec.port });
        lines.push(line(rec));
      } else if (spec) {
        drop(sys, spec);
      }
      delete rec.follow.live;
      rec.follow.why = why;
    });
    return lines;
  }
  function onJump(G, sys, t) {
    return waitAll(G, sys, t, NO_JUMP, function (rec) {
      return rec.name + ' cannot follow a jump yet: she waits ' + waitWords(rec);
    });
  }
  /* `rescuer` is the record the pod is about to board (below). Then ONLY
   * she is put away, so that her hull points go home to her record before
   * it becomes your ship, and nothing is said: you have not gone
   * anywhere, so the rest of the wing has nothing to hold for and forms
   * on her from the next frame. (The first cut, the same day, put them
   * all in orbit about the nearest body; the review found a Kestrel 4 km
   * off sent 627 million km away, 5 AU out, with you alive beside her.)
   * Without a rescuer every follower holds. Today any follower that is
   * flying can take the pod, so that branch waits for a wing ship that
   * cannot: it is the rule Astra gave first, kept for that day. */
  function onLost(G, sys, t, rescuer) {
    if (rescuer) { stow(G, sys, rescuer, { body: homeBody(rescuer) }); return []; }
    return waitAll(G, sys, t, LOST, function (rec) {
      return rec.name + ' holds where you were lost: she waits ' + waitWords(rec);
    });
  }
  /* WHO TAKES THE POD (Astra, 2026-12-23: "Pod boards her"). The first
   * ship on your wing, in the order they were told to follow, that is
   * here: flying with you, or holding in orbit within waking range (a
   * crash puts her in orbit about that world before you respawn). Asked
   * BEFORE onLost, while she is still flying; the place and speed are
   * hers, and become yours. Null when there is nobody. */
  function rescuer(G, sys, t) {
    var S = global.Sim, V = global.V, list = followersHere(G);
    for (var i = 0; i < list.length; i++) {
      var rec = list[i], spec = specOf(sys, rec);
      /* Never a ship that is gone (2026-12-28). wingfight.js lost has
       * taken her record out of the fleet before this could be asked, so
       * `dead` here is the second lock, for a spec marked dead by some
       * other path: your pod is not handed to a hull that no longer
       * exists. Such a ship is passed over, not treated as one waiting
       * in orbit. */
      if (spec && spec.dead) continue;
      if (spec && spec.live) return { rec: rec, flying: true, pos: V.clone(spec.live.pos), vel: V.clone(spec.live.vel) };
      if (!rec.orbit || !G.ship) continue;
      var ps = parkedState(rec, sys, t, G.ship.pos);
      if (!ps || !(V.dist(ps.pos, G.ship.pos) <= S.WAKE_RANGE)) continue;
      /* A record in orbit is a point on a rail, at rest over the ground
       * (parkedState gives the BODY's velocity). That is no state to hand
       * a ship that is flown: the review found you boarded 1,000 km up at
       * no speed, and back on the surface at 4.9 km/s seven minutes
       * later. About a world she is given the circular orbit at her own
       * radius, as a new ship is (main.js spawnShip). Lying off a port
       * she keeps the port's own motion, which IS an orbit. */
      var b = ps.body, alt = b ? orbitRadiusKm(b) - b.radius : 0;
      if (b && !rec.orbit.off && b.mu > 0 && alt > 0) {
        var co = S.circularOrbit(b, sys, t, alt, 0.05, 0.6);
        return { rec: rec, flying: false, about: b.name, pos: co.pos, vel: co.vel };
      }
      return { rec: rec, flying: false, about: b ? b.name : null, pos: V.clone(ps.pos), vel: V.clone(ps.vel) };
    }
    return null;
  }

  global.Wing = {
    FORMATIONS: FORMATIONS, MAX: MAX, DEFAULT: DEFAULT, KEEP_STEP: KEEP_STEP, KEEP_MAX: KEEP_MAX,
    hullLenKm: hullLenKm, leastKm: leastKm, followers: followers, leastFor: leastFor,
    formation: formation, setFormation: setFormation, slotOff: slotOff,
    orbitOf: orbitOf, homeBody: homeBody, orbitRadiusKm: orbitRadiusKm, parkedState: parkedState,
    canFollow: canFollow, follow: follow, hold: hold, words: words,
    specOf: specOf, specFor: specFor, shieldCap: shieldCap, outOfPlaceKm: outOfPlaceKm, nearestBody: nearestBody,
    stow: stow, sync: sync, carry: carry, onJump: onJump, onLost: onLost, rescuer: rescuer,
    BEHIND_KM: BEHIND_KM, BEHIND_S: BEHIND_S, fallingBehind: fallingBehind,
    followersHere: followersHere
  };
})(typeof window !== 'undefined' ? window : globalThis);
