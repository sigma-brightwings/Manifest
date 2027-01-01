/* faults.js — damage that has a place aboard (2026-12-30).
 *
 * The owner asked for a crossing to carry a standing sense of something
 * to take care of: hallways worth walking and inspecting for problems.
 * Everything that could go wrong with her ship already existed in
 * systems.js — five systems, a health each, dust and gunfire to knock
 * them down, a console to patch them — but a system at 60% is at 60%
 * everywhere at once, so there was nothing to go and find.
 *
 * A FAULT is a share of a system's missing health, at a spot on a deck.
 *
 * WHY systems.js IS NOT EDITED. `ship.sys[id]` stays the one figure that
 * combat, power, the yard, NPCs, fleet records and every old save read
 * and write. This file never becomes a second truth beside it; it keeps
 * ONE RULE true by reconciling after the fact (sync):
 *
 *     a system's missing health  ==  the sum of its faults' losses
 *
 * Health fell and the faults do not account for it: a new fault carries
 * the difference. Health rose (the console, a yard, anything): the faults
 * shrink in proportion. So whoever changes a system's health, by whatever
 * road, now or in a year, the faults follow, and nobody has to remember
 * to tell this file. The other design considered was faults as the truth
 * and health worked out from them; that meant every reader of `ship.sys`
 * going through a new function, to arrive at the same game.
 *
 * Only the PLAYER'S ship has faults. An NPC or a fleet ship she is not
 * aboard keeps a health per system and nothing else, as before.
 *
 * Pure and headless: no canvas, no GL, no career. main.js calls sync once
 * a frame and makes the faults things you can walk up to.
 */
(function (global) {
  'use strict';
  var SS = global.ShipSystems;
  if (!SS && typeof require === 'function') {
    try { SS = require('./systems.js'); } catch (e) { /* without it there is nothing to reconcile */ }
  }

  /* Under this, two healths are the same health. systems.js clamps and
   * adds in doubles; a millionth of a system is far below anything the
   * player could see or a multiplier could show. */
  var EPS = 1e-6;
  /* What mending by hand leaves of a fault, for a yard: the same fraction
   * the field cap leaves of a system, so there is one number and not two. */
  var REMAIN = SS ? 1 - SS.FIELD_CAP : 0.3;
  var KINDS = { strike: 1, hit: 1, wear: 1, breach: 1 };

  /* ---- the dice ----------------------------------------------------------
   * Where a fault lands is a pure function of whose ship it is and which
   * fault it is (doctrine 1): never Math.random, so the same save loaded
   * twice finds the same damage in the same corridor, and a save from
   * before there were faults is not hurt somewhere new on every load.
   * Its own stream, named for nothing else (doctrine 2): no draw here is
   * one that generation or the dust was counting on.
   *
   * RNG is looked up when asked for, not when this file loads: under node
   * a test may load rng.js after this. */
  function rngClass() {
    if (global.RNG) return global.RNG;
    if (typeof require === 'function') { try { return require('./rng.js'); } catch (e) { /* the fallback below */ } }
    return null;
  }
  function seeded(ship, salt) {
    var label = 'faults:' + String((ship && (ship.shipName || ship.hullId)) || '') + (salt ? ':' + salt : '');
    var R = rngClass();
    if (R) { var r = new R(label); return function () { return r.next(); }; }
    /* No rng.js at all (it is always there in the game): still not the
     * clock. A small hash and mulberry32, the same shape rng.js uses. */
    var h = 2166136261;
    for (var i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 16777619);
    var a2 = h >>> 0;
    return function () { a2 = (a2 + 0x6D2B79F5) >>> 0; var t = a2; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  function all(ship) { return (ship && ship.faults) || []; }

  function list(ship, sysId) {
    var f = all(ship);
    if (!sysId) return f.slice();
    return f.filter(function (x) { return x.sys === sysId; });
  }

  function missing(ship, sysId) {
    var f = all(ship), sum = 0;
    for (var i = 0; i < f.length; i++) if (f[i].sys === sysId) sum += f[i].loss;
    return sum;
  }

  /* A name that is hers alone and never comes round again, so a console
   * row, a test and a save can all point at the same fault. */
  function nextId(ship, sysId) {
    ship.faultSeq = (ship.faultSeq | 0) + 1;
    return sysId + '-' + ship.faultSeq;
  }

  /* ---- where a fault goes -------------------------------------------------
   * `plan` is a ship's whole deck plan as shipdeck.js makes it: every room,
   * door and thing to use on every deck, each carrying its `deck`.
   *
   * A system's faults turn up where that system is, so a player learns her
   * ship: the air is always the scrubber room, the drive is always aft.
   * Each list is tried in order and the first that has any room wins; a
   * hull with none of them falls back to a passage, and a hull with no
   * passage to anywhere at all, so every hull places every fault. */
  function isKind(k) { return function (r) { return r.kind === k; }; }
  function isSub() { var subs = arguments; return function (r) { return r.kind === 'naval' && Array.prototype.indexOf.call(subs, r.sub) >= 0; }; }
  function hasStation(role) {
    return function (r, plan) {
      for (var i = 0; i < plan.items.length; i++) {
        var it = plan.items[i];
        if (it.kind === 'station' && it.role === role && same(it.deck, r.deck) &&
            it.x >= r.x0 && it.x <= r.x1 && it.z >= r.z0 && it.z <= r.z1) return true;
      }
      return false;
    };
  }
  var HOME = {
    lifesupport: [isKind('lifesupport')],
    reactor: [isSub('reactor', 'reactorctl'), isKind('engine')],
    drive: [isSub('engine'), isKind('engine'), isSub('reactor', 'reactorctl')],
    shields: [hasStation('engineer'), isSub('dccentral', 'repair', 'aux'), isKind('engine')],
    weapons: [hasStation('gunner'), isSub('magazine', 'cic'), isKind('bridgedeck')]
  };
  var ANYWHERE = [function (r) { return r.kind === 'passage' || (r.kind === 'naval' && (r.sub === 'passage' || r.sub === 'cross')); },
                  function (r) { return r.kind !== 'lift' && r.kind !== 'airlock'; },
                  function () { return true; }];

  /* How far off the wall the fault's spot is: where you stand to work on
   * it, not the wall itself, so walk.js will let you get there. */
  var INSET = 0.4;
  /* Clear of a doorway and of anything you use by this much, so a fault
   * never sits in the way through and E at a console is never E at a fault.
   *
   * Measured before it was kept (doctrine 6): with the one figure, eleven
   * of the twenty-three hulls could not place a life support fault in life
   * support at all. A scout's scrubber space is a crawlway 0.8 m wide with
   * a door, a console and the tanks in it; nothing in there is 0.6 m from
   * everything. Where the fault is matters more than the margin, so a room
   * is tried at each clearance in turn before it is given up for the next
   * kind of room, and the fault remembers which it got. */
  var CLEAR = 0.6, CLEARS = [0.6, 0.45, 0.3], CLEAR_MIN = 0.3;
  /* Not inside the solid part of a console, a tank or a bed. */
  var SOLID = 0.15;
  var TRIES = 16, SCAN = 0.25;

  function same(a, b) { return String(a) === String(b); }
  function gap(box, x, z) {
    var dx = Math.max(box.x0 - x, 0, x - box.x1), dz = Math.max(box.z0 - z, 0, z - box.z1);
    return Math.sqrt(dx * dx + dz * dz);
  }
  /* The way through a door is the gap in the wall. A door's own box is
   * much wider than that: it is the ground that opens the door as you walk
   * up, 0.9 m either side, and keeping clear of all of it left a 2 m room
   * with nowhere to put anything. */
  function doorway(d) {
    if (d.axis === 'z') return { x0: d.x0, x1: d.x1, z0: d.at, z1: d.at };
    if (d.axis === 'x') return { x0: d.at, x1: d.at, z0: d.z0, z1: d.z1 };
    return d;
  }
  /* APART FROM EACH OTHER (2026-12-30, from the branch's review). Nothing
   * kept two faults apart: each is placed from its own stream, and a room
   * with one clear spot gave it to every fault that came. Five weapons
   * hits in a fighter's cockpit sat on one point, and the walker faces
   * the nearest thing, so the first was the only one hands could reach;
   * once it was patched the four behind it could not be mended at all.
   * `taken` is the faults already placed. A new one keeps a mark's width
   * from each where the room allows, and never less than APART_MIN, which
   * is enough to face one and not the other. A room that is full sends the
   * next fault to another room of the system, then to a passage. */
  var APART = 0.7, APART_MIN = 0.35;
  function clearAt(plan, room, x, z, clear, taken) {
    var i;
    if (taken) {
      var apart = Math.max(APART_MIN, APART * clear / CLEAR);
      for (i = 0; i < taken.length; i++) {
        var tk = taken[i];
        if (!same(tk.deck, room.deck)) continue;
        var tx = tk.x - x, tz = tk.z - z;
        if (tx * tx + tz * tz < apart * apart) return false;
      }
    }
    for (i = 0; i < plan.doors.length; i++) {
      var d = plan.doors[i];
      if (same(d.deck, room.deck) && d.x0 !== undefined && gap(doorway(d), x, z) < clear) return false;
    }
    for (i = 0; i < plan.items.length; i++) {
      var it = plan.items[i];
      /* A fault's own walk item (main.js walkFaults) is in this list only
       * on a deck that has been walked; `taken` is the whole answer. */
      if (!same(it.deck, room.deck) || it.kind === 'fault') continue;
      var dx = it.x - x, dz = it.z - z;
      if (dx * dx + dz * dz < clear * clear) return false;
      var c = it.counter;
      if (c && x > c[0] - SOLID && x < c[2] + SOLID && z > c[1] - SOLID && z < c[3] + SOLID) return false;
    }
    /* Another room's box over this spot (a lift car in a lobby, a well):
     * the fault would be in two rooms at once. */
    for (i = 0; i < plan.rooms.length; i++) {
      var o = plan.rooms[i];
      if (o !== room && same(o.deck, room.deck) && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) return false;
    }
    return true;
  }
  /* A spot `t` of the way along wall `w` of a room, INSET off it. */
  function spot(room, w, t) {
    var lx = room.x1 - room.x0, lz = room.z1 - room.z0;
    var ix = Math.min(INSET, lx / 2), iz = Math.min(INSET, lz / 2);
    if (w === 'x0') return { x: room.x0 + ix, z: room.z0 + iz + t * (lz - 2 * iz) };
    if (w === 'x1') return { x: room.x1 - ix, z: room.z0 + iz + t * (lz - 2 * iz) };
    if (w === 'z0') return { x: room.x0 + ix + t * (lx - 2 * ix), z: room.z0 + iz };
    return { x: room.x0 + ix + t * (lx - 2 * ix), z: room.z1 - iz };
  }
  var WALLS = ['x0', 'x1', 'z0', 'z1'];
  function placeIn(plan, room, rnd, taken) {
    var i, w, p;
    function hit(clear) { return { room: room.id, deck: room.deck, x: p.x, z: p.z, wall: w, clear: clear }; }
    for (var c = 0; c < CLEARS.length; c++) {
      var clear = CLEARS[c];
      for (i = 0; i < TRIES; i++) {
        w = WALLS[Math.min(3, Math.floor(rnd() * 4))];
        p = spot(room, w, rnd());
        if (clearAt(plan, room, p.x, p.z, clear, taken)) return hit(clear);
      }
      /* The dice found nothing (a room that is mostly door and console):
       * look along every wall in order before settling for less room. */
      for (var k = 0; k < 4; k++) {
        w = WALLS[k];
        var len = (w === 'x0' || w === 'x1') ? room.z1 - room.z0 : room.x1 - room.x0, n = Math.max(1, Math.ceil(len / SCAN));
        for (i = 0; i <= n; i++) {
          p = spot(room, w, i / n);
          if (clearAt(plan, room, p.x, p.z, clear, taken)) return hit(clear);
        }
      }
    }
    return null;
  }
  function place(plan, sysId, rnd, taken) {
    if (!plan || !plan.rooms || !plan.rooms.length) return null;
    if (taken && taken.length) {
      /* Clear of the others first; a ship so shot up that nowhere is, is
       * still better with a stacked fault than with one that has no place. */
      return placeAmong(plan, sysId, rnd, taken) || placeAmong(plan, sysId, rnd, null);
    }
    return placeAmong(plan, sysId, rnd, null);
  }
  function placeAmong(plan, sysId, rnd, taken) {
    rnd = rnd || seeded(null, sysId);
    var lists = (HOME[sysId] || []).concat(ANYWHERE);
    for (var l = 0; l < lists.length; l++) {
      var rooms = plan.rooms.filter(function (r) { return lists[l](r, plan); });
      if (!rooms.length) continue;
      /* Start at a room the dice pick and go round, so a system with three
       * rooms does not always break in the first. */
      var start = Math.min(rooms.length - 1, Math.floor(rnd() * rooms.length));
      for (var i = 0; i < rooms.length; i++) {
        var at = placeIn(plan, rooms[(start + i) % rooms.length], rnd, taken);
        if (at) return at;
      }
    }
    return null;
  }
  function roomOfFault(f, plan) {
    if (!f || f.room === null || !plan || !plan.rooms) return null;
    for (var i = 0; i < plan.rooms.length; i++) {
      var r = plan.rooms[i];
      if (r.id === f.room && same(r.deck, f.deck)) return r;
    }
    return null;
  }
  /* In words, for a line, a console row and a label. */
  function where(f, plan) {
    var r = roomOfFault(f, plan);
    if (!r) return 'not yet found aboard';
    var deckName = plan.deckName && plan.deckName[r.deck];
    return (r.label || r.id) + (plan.decks ? ', ' + (deckName || r.deck) + ' deck' : '');
  }

  /* Make the rule true again. `plan` may be null: a fault then waits,
   * unplaced, for the first sync that has one. */
  function sync(ship, plan, opts) {
    var out = { added: [], cleared: [] };
    if (!ship || !SS) return out;
    opts = opts || {};
    var kind = KINDS[opts.kind] ? opts.kind : 'strike';
    for (var i = 0; i < SS.SYSTEMS.length; i++) {
      var id = SS.SYSTEMS[i].id;
      var want = 1 - SS.health(ship, id), have = missing(ship, id), gap = want - have;
      if (gap > EPS) {
        if (!ship.faults) ship.faults = [];
        var f = { id: nextId(ship, id), sys: id, loss: gap, loss0: gap, kind: kind, found: true,
                  room: null, deck: null, x: 0, z: 0 };
        ship.faults.push(f);
        out.added.push(f);
      } else if (gap < -EPS) {
        var k = want > EPS ? want / have : 0;
        for (var j = ship.faults.length - 1; j >= 0; j--) {
          var g = ship.faults[j];
          if (g.sys !== id) continue;
          g.loss *= k;
          if (g.loss < EPS) { out.cleared.push(g.id); ship.faults.splice(j, 1); }
        }
      }
    }
    /* A PLACE for every fault that has none, or whose room is not in this
     * plan: damage taken in the seat before the deck was ever built, an old
     * save, a new hull bought over the old one's troubles. */
    if (plan && ship.faults) {
      /* In a room of this plan AND inside it: a save can name a real
       * room and a spot a light-year off it. Those that stand are what the
       * rest keep clear of (clearAt), in the order they were made. */
      var taken = [], homeless = [], p, q;
      for (p = 0; p < ship.faults.length; p++) {
        q = ship.faults[p];
        var in0 = roomOfFault(q, plan);
        if (in0 && q.x >= in0.x0 && q.x <= in0.x1 && q.z >= in0.z0 && q.z <= in0.z1) taken.push(q);
        else homeless.push(q);
      }
      for (p = 0; p < homeless.length; p++) {
        q = homeless[p];
        var at = place(plan, q.sys, opts.rnd || seeded(ship, q.id), taken);
        if (at) { q.room = at.room; q.deck = at.deck; q.x = at.x; q.z = at.z; q.wall = at.wall; taken.push(q); }
        else { q.room = null; q.deck = null; }
      }
    }
    return out;
  }

  /* ---- mending by hand ---------------------------------------------------
   * At the spot, with your own hands, faster than the console and good for
   * faults the console will not touch (it refuses any system already over
   * its field cap, however many small holes are in it).
   *
   * HOW FAST, measured before it was chosen (tools/measure-faults.js,
   * 2026-12-30; 2,000 dust strikes and 2,000 hits from 29 guns on 23 hulls):
   *
   *     loss per fault      median   90th    worst
   *     dust strike         0.372    0.514   0.550
   *     hit in a fight      0.194    0.400   0.400
   *     both                0.311    0.479   0.550
   *
   * The console takes 784 s to put back what hands put back of the median
   * fault (523 s with an engineer). At 1/400 of a system a second, hands
   * take 87 s for that median: 104 s for a dust strike, 54 s for a hit, 154
   * s for the worst there is. Nine times the console, which is the point of
   * walking there; long enough that three faults after a fight are a job
   * and not a button. The same two things speed it as speed the console:
   * power to the subsystems, and engineers aboard to pass the tools. */
  var HAND_RATE = 1 / 400;
  var WORDS = {
    none: 'no such fault',
    done: 'patched as far as hands can take it — a yard does the rest'
  };

  function byId(ship, id) {
    var f = all(ship);
    for (var i = 0; i < f.length; i++) if (f[i].id === id) return f[i];
    return null;
  }
  /* What hands leave of a fault. Each fault has its own, from what it WAS:
   * a system's field cap is one line for the whole system, and a rule like
   * that here would make the fifth small hole unmendable because of the
   * first four. */
  function floorOf(f) { return REMAIN * f.loss0; }
  function handRate(ship) {
    var hands = Math.min(2, SS.engineers(ship) * 0.5);
    return HAND_RATE * SS.sysMul(ship) * (1 + hands);
  }
  function mendRefusal(ship, id) {
    var f = byId(ship, id);
    if (!f) return WORDS.none;
    if (f.loss <= floorOf(f) + EPS) return WORDS.done;
    return null;
  }
  function mendEta(ship, id) {
    var f = byId(ship, id);
    if (!f || !SS) return 0;
    var rate = handRate(ship);
    return rate > 0 ? Math.max(0, f.loss - floorOf(f)) / rate : Infinity;
  }
  /* `dt` game seconds of work on one fault. What comes off the fault goes
   * onto the system in the same breath, so the rule never opens. A dt of
   * any size ends at the remainder and no further: a tab left asleep for a
   * week must not hand back a whole ship. */
  function mend(ship, id, dt, rate) {   // `rate`: somebody else's hands (crewWork); yours without it
    var f = byId(ship, id), why = mendRefusal(ship, id);
    if (why) return { ok: false, why: why, done: !!f, loss: f ? f.loss : 0 };
    if (!(dt > 0) || !isFinite(dt)) return { ok: true, done: false, loss: f.loss };
    var h = SS.health(ship, f.sys);
    var take = Math.min((rate === undefined ? handRate(ship) : rate) * dt, f.loss - floorOf(f), 1 - h);
    if (take > 0) {
      f.loss -= take;
      SS.setHealth(ship, f.sys, h + take);
      /* systems.js does the same when its own repair lands on the reactor. */
      if (f.sys === 'reactor') SS.fit(ship);
    }
    return { ok: true, done: f.loss <= floorOf(f) + EPS, loss: f.loss };
  }

  /* ---- the engineers -------------------------------------------------------
   * An engineer aboard sees to her without being told (2026-12-31). Until now
   * one only made YOUR hands quicker, and a crossing with two of them aboard
   * and a hole in the engine room was two people standing at consoles.
   *
   * Each takes one fault nobody else is on: life support before anything,
   * then the largest. First they have to notice it and get there, which is
   * NOTICE less with every grade; then they mend it at their own rate, which
   * is about yours for a steady hand (rating 3) and half as fast again for
   * the best. They leave what hands leave, so the yard still has its share,
   * and the one you are working on is yours.
   *
   * Two or more engineers are therefore two jobs at once. The bonus they give
   * your own hands and the console stays as it was: it is measured, and it is
   * what the console's figures say.
   *
   * `ship.crewJobs` is who is at what: { crew id: { fault, wait } }. Not
   * saved. A load has them notice it over again, which costs half a minute
   * and one line of talk. No dice, so nothing here moves a seed. */
  var NOTICE = 75, NOTICE_GRADE = 10;             // s, and s off it for each grade
  function engineerRate(ship, c) { return HAND_RATE * SS.sysMul(ship) * (0.5 + 0.2 * Math.max(1, Math.min(5, c.rating || 1))); }
  function crewWork(ship, crew, dt, yours) {
    var out = { started: [], done: [] };
    if (!ship || !SS || !(dt > 0) || !isFinite(dt)) return out;
    var jobs = ship.crewJobs || {}, next = {}, taken = {}, some = false;
    var eng = (crew || []).filter(function (c) { return c && c.role === 'engineer'; });
    function open(f) { return f && f.found && f.room !== null && f.id !== yours && f.loss > floorOf(f) + EPS; }
    function idOf(c) { return String(c.id || c.name); }
    eng.forEach(function (c) {
      var j = jobs[idOf(c)];
      if (j && open(byId(ship, j.fault)) && !taken[j.fault]) { next[idOf(c)] = j; taken[j.fault] = true; }
    });
    eng.forEach(function (c) {
      var left = dt, guard = 0;
      /* Time over from one job goes into the next: at warp a frame is longer
       * than a fault. */
      while (left > 0 && guard++ < MAX) {
        var j = next[idOf(c)];
        if (!j) {
          var best = null;
          all(ship).forEach(function (f) {
            if (!open(f) || taken[f.id]) return;
            var a = f.sys === 'lifesupport' ? 1 : 0, b = best && best.sys === 'lifesupport' ? 1 : 0;
            if (!best || a > b || (a === b && f.loss - floorOf(f) > best.loss - floorOf(best))) best = f;
          });
          if (!best) break;
          j = next[idOf(c)] = { fault: best.id, wait: NOTICE - NOTICE_GRADE * Math.max(1, Math.min(5, c.rating || 1)) };
          taken[best.id] = true;
        }
        if (j.wait > 0) {
          var w = Math.min(j.wait, left);
          j.wait -= w; left -= w;
          if (j.wait > 0) break;
          out.started.push({ crew: c, fault: j.fault });
        }
        var f = byId(ship, j.fault), rate = engineerRate(ship, c), need = (f.loss - floorOf(f)) / rate;
        if (!(rate > 0)) break;
        var m = mend(ship, j.fault, Math.min(left, need + 1e-6), rate);
        left -= need;
        if (!m.ok || m.done) { out.done.push({ crew: c, fault: j.fault }); next[idOf(c)] = null; }
        else break;
      }
    });
    for (var k in next) if (next[k]) some = true; else delete next[k];
    ship.crewJobs = some ? next : null;
    return out;
  }
  /* Who is on this fault, by name of record, or null. */
  function mender(ship, id) {
    var jobs = ship && ship.crewJobs;
    for (var k in jobs) if (jobs[k].fault === id && !(jobs[k].wait > 0)) return k;
    return null;
  }

  /* ---- saves --------------------------------------------------------------
   * Additive (doctrine 4): a field beside `sys`, and the version stays 6.
   * A save without it is every save made before 2026-12-30; it loads with
   * no faults, and the first sync gives each damaged system one, found,
   * where the seeded stream puts it.
   *
   * A save file is a letter from a stranger (doctrine 7). unpack copies the
   * fields it knows, one at a time, into objects it made itself; nothing a
   * save says is kept that is not a number in range, one of a few known
   * words, or a short string that is only ever compared and drawn as text.
   * Whatever is thrown away, sync puts the rule right afterwards. */
  var MAX = 64, NAME = /^[a-z]+-[0-9]{1,9}$/;
  function pack(ship) {
    var f = all(ship);
    if (!f.length) return null;
    return f.map(function (x) {
      return { id: x.id, sys: x.sys, loss: x.loss, loss0: x.loss0, kind: x.kind, found: x.found,
               room: x.room, deck: x.deck, x: x.x, z: x.z, wall: x.wall || null };
    });
  }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function word(v) { return typeof v === 'string' && v.length > 0 && v.length < 64; }
  function unpack(ship, data) {
    if (!ship) return;
    var out = [], seen = Object.create(null), top = 0, i;
    if (Array.isArray(data) && SS) {
      for (i = 0; i < data.length && out.length < MAX; i++) {
        var d = data[i];
        if (!d || typeof d !== 'object') continue;
        /* hasOwnProperty: "__proto__" is in every object, and is no system. */
        if (typeof d.sys !== 'string' || !Object.prototype.hasOwnProperty.call(SS.BY_ID, d.sys)) continue;
        if (!num(d.loss) || !(d.loss > 0) || d.loss > 1) continue;
        var f = { id: null, sys: d.sys, loss: d.loss,
                  loss0: num(d.loss0) && d.loss0 >= d.loss && d.loss0 <= 1 ? d.loss0 : d.loss,
                  kind: typeof d.kind === 'string' && Object.prototype.hasOwnProperty.call(KINDS, d.kind) ? d.kind : 'strike',
                  found: d.found !== false, room: null, deck: null, x: 0, z: 0 };
        if (word(d.room) && word(d.deck) && num(d.x) && num(d.z) && WALLS.indexOf(d.wall) >= 0) {
          f.room = d.room; f.deck = d.deck; f.x = d.x; f.z = d.z; f.wall = d.wall;
        }
        if (typeof d.id === 'string' && d.id.length < 40 && NAME.test(d.id) && d.id.indexOf(d.sys + '-') === 0 && !seen[d.id]) {
          f.id = d.id; seen[d.id] = true;
          top = Math.max(top, parseInt(d.id.slice(d.sys.length + 1), 10) || 0);
        }
        out.push(f);
      }
    }
    ship.faults = out;
    ship.faultSeq = top;
    /* Names the save did not give, or gave twice, after the highest it did. */
    for (i = 0; i < out.length; i++) if (!out[i].id) out[i].id = nextId(ship, out[i].sys);
  }

  var Faults = {
    EPS: EPS, REMAIN: REMAIN,
    list: list, missing: missing, sync: sync, place: place, where: where, roomOf: roomOfFault,
    INSET: INSET, CLEAR: CLEAR, CLEAR_MIN: CLEAR_MIN,
    HAND_RATE: HAND_RATE, mendRefusal: mendRefusal, mend: mend, mendEta: mendEta, byId: byId,
    crewWork: crewWork, engineerRate: engineerRate, mender: mender, NOTICE: NOTICE, NOTICE_GRADE: NOTICE_GRADE,
    pack: pack, unpack: unpack, seeded: seeded, MAX: MAX
  };
  global.Faults = Faults;
  if (typeof module !== 'undefined' && module.exports) module.exports = Faults;
})(typeof window !== 'undefined' ? window : globalThis);
