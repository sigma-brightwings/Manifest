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

  /* Make the rule true again. `plan` may be null (Task 2 places with it). */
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
    return out;
  }

  var Faults = {
    EPS: EPS, REMAIN: REMAIN,
    list: list, missing: missing, sync: sync
  };
  global.Faults = Faults;
  if (typeof module !== 'undefined' && module.exports) module.exports = Faults;
})(typeof window !== 'undefined' ? window : globalThis);
