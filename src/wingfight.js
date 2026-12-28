/* wingfight.js - a ship of yours that fights beside you (2026-12-28).
 *
 * wing.js lifts a fleet record into the sky and keeps her in formation.
 * Stage 1 of "Follow me" stopped there: she flew with you and did nothing
 * else. On 2026-12-23 the owner asked that a ship following you join your
 * fight when her weapons match or exceed the attacker's, and that the
 * measure be taken against that attacker, not against a fixed bar. This
 * module holds the rules of that: what her weapons are, how they compare
 * with the ship attacking you, and (as the stage is built, a task at a
 * time) whom she engages, when she stands clear and why, what she fires,
 * what a hit does to her and how she is lost. It holds rules and nothing
 * that draws.
 *
 * STAGE 2 IS GUNS ONLY. Her racks, her missiles and anyone's missiles at
 * her are stage 3 of docs/superpowers/specs/2026-12-23-fleet-follow-me-
 * design.md (section 9), so a rack counts for nothing on either side of
 * the comparison here.
 *
 * It reaches Combat through global.Combat each time it is asked, never
 * through a reference taken when this file loaded: the tests stage an
 * attacker by swapping Combat.npcArmament, and a reference bound at load
 * would go on asking the old one.
 */
(function (global) {
  'use strict';

  /* HER WEAPONS ARE HER FIT. Not her hull's class and not her mesh: a
   * tender or a converted shuttle with a gun fitted is armed, and a
   * warship stripped at the yard is not. A fleet record is ship-shaped
   * enough for Combat.fittedList (it has hullId, fit and conv), so this is
   * the list your own guns are read from, with two things left out: a
   * mining laser, which is a tool she does not turn on a ship, and
   * anything that could never fire (no damage, or no cooldown to divide
   * by). Each entry is { key, item }: the slot and the equipment. */
  function weapons(rec) {
    var C = global.Combat, out = [];
    if (!C || !rec) return out;
    var list = C.fittedList(rec);
    for (var i = 0; i < list.length; i++) {
      var it = list[i].item;
      if (it && it.kind === 'gun' && !it.mining && it.dmg > 0 && it.cooldown > 0) out.push(list[i]);
    }
    return out;
  }

  /* THE COMPARISON, against the ship that is attacking. `theirs` is the
   * figure your target panel prints for that ship (Combat.npcArmament),
   * `hers` the damage a second of her weapons (Combat.weaponDps, the sum
   * the panel does for you, less mining lasers), and the ratio is theirs
   * over hers, which is what the panel calls vsYou and bands with the
   * same two lines (Combat.armsBand). So what you would read of the
   * attacker from her seat is what she acts on.
   *
   * npcArmament is asked with no system. Given one it settles whether the
   * attacker carries a bootleg rack, which is a draw that belongs to the
   * attacker's first shot, and a question asked about a follower must not
   * change the sky. Gunnery is not in the ratio because it is not in the
   * panel's. An attacker the panel calls unarmed is 0 and out-guns nobody;
   * a follower with no weapons against anything armed is Infinity, the
   * panel's own answer for you with an empty fit. */
  function matchUp(attacker, rec) {
    var C = global.Combat;
    var arms = attacker ? C.npcArmament(attacker, null) : null;
    var theirs = arms && arms.armed ? (arms.dps || 0) : 0;
    var hers = C.weaponDps(rec);
    var ratio = hers > 0 ? theirs / hers : theirs > 0 ? Infinity : 0;
    return { theirs: theirs, hers: hers, ratio: ratio, band: C.armsBand(ratio) };
  }

  /* Out-gunned is the panel's red line and no other: at 1.25 exactly she
   * is even with the attacker and fights. */
  function outGunned(attacker, rec) {
    return matchUp(attacker, rec).ratio > global.Combat.ARMS_OUTGUN;
  }

  /* THE RECORD BEHIND A LIVE SHIP. wing.js lifts a record as a spec with
   * `fleetId`; everything here that is handed the ship in the sky and
   * needs her fit comes back through this. Null for any ship that is not
   * one of yours, and for one whose record has gone. */
  function recOf(G, spec) {
    var F = global.Fleet;
    if (!F || !G || !spec || !spec.follower || spec.fleetId === undefined) return null;
    return F.byId(G, spec.fleetId) || null;
  }

  /* WHOM SHE ENGAGES (2026-12-28). She never starts a fight: with nobody
   * attacking you the answer is null. There are two ways a ship becomes
   * hers, in this order.
   *
   * 1. THE SHIP THAT LAST HIT YOU, while it is still at it. Combat writes
   *    G.hitBy when an NPC's gun, slug or missile lands on you (combat.js
   *    damagePlayer). "Still at it" is the contacts panel's own question,
   *    Combat.shootsAtYou, or a ship still marked hostile to you, or one
   *    that has turned its guns on a ship of yours. The last is for a
   *    merchantman that fired on you as she ran and then, hit by your
   *    follower, turned on the follower: aggression.js gives her a
   *    `target` and a `defendTarget`, after which shootsAtYou is false,
   *    and without this clause your ship would call the fight over while
   *    it went on firing at her.
   * 2. FAILING THAT, THE SHIP YOU HAVE LOCKED, if it is attacking you (no
   *    shot from you and no hit from it is needed), or if you have fired
   *    on it and it is hostile. Combat writes G.lockFiredOn when a shot of
   *    yours hits the ship you have locked (damageNpc).
   *
   * A lock on a ship that is not attacking you and that you have not
   * fired on is not a fight. Nor is a ship that is hostile, unlocked and
   * has not hit you: she waits for the first blow or for your lock.
   *
   * BOTH MARKS CARRY THEIR STAR. A patrol's id is its own only within one
   * system, so a mark made at another star could name a stranger here;
   * such a mark is ignored. The jump clears both as well (main.js).
   *
   * Never a ship of yours, never a pod, never a ship asleep on its rail
   * (no `live`), never one that is dead, disabled or has struck. */
  function fightable(sp) {
    return !!sp && !!sp.live && !sp.dead && !sp.disabled && !sp.surrendered && !sp.follower && !sp.pod;
  }
  function patrolById(sys, id) {
    var ps = (sys && sys.patrols) || [];
    for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].id === id) return fightable(ps[i]) ? ps[i] : null;
    return null;
  }
  function markHere(G, mark) {
    return !!mark && mark.id !== undefined && mark.id !== null && mark.star === (G.here && G.here.id);
  }
  function onYours(sp) {
    return !!((sp.target && sp.target.follower) || (sp.defendTarget && sp.defendTarget.follower));
  }
  function engages(G, sys, t) {
    var C = global.Combat;
    if (!C || !G || !sys) return null;
    if (markHere(G, G.hitBy)) {
      var a = patrolById(sys, G.hitBy.id);
      if (a && (C.shootsAtYou(a) || a.hostileToPlayer || onYours(a))) return a;
    }
    var nt = G.navTarget;
    if (nt && nt.kind === 'ship') {
      var b = patrolById(sys, nt.id);
      if (b) {
        if (C.shootsAtYou(b)) return b;
        if (markHere(G, G.lockFiredOn) && G.lockFiredOn.id === b.id && b.hostileToPlayer) return b;
      }
    }
    return null;
  }

  /* MAY SHE FIRE ON IT? Not on the law until you have. A cutter or a
   * warship under a lawful flag (Aggression.lawful) that you have not hit
   * is one she holds fire on, and she says why in words you can act on.
   * Every hit of hers is booked to you, so firing first on the law would
   * make you an outlaw by her hand, not yours.
   *
   * It is asked A SHIP AT A TIME: your shot at one cutter is her leave
   * for that cutter and no other, because each cutter she hits is a fresh
   * assault in your name. (The wider reading, that a shot at any ship of
   * a force is leave for all of them, is the owner's to choose.)
   *
   * `lawful` is true of a naval hunter sent after you, so she holds fire
   * on one of those too until you fire. The Syndicate's enforcers are
   * police by kind and not the law: she needs no leave for them.
   *
   * `firedOnByYou` is written by Combat.damageNpc on your own hit. */
  function isLaw(sp) {
    var A = global.Aggression;
    if (A && A.lawful) return A.lawful(sp);
    return !!sp && (sp.kind === 'police' || sp.kind === 'navy') && !!sp.faction && sp.faction !== 'outlaw';
  }
  function mayFire(G, attacker) {
    var C = global.Combat;
    if (!attacker) return { ok: false, why: 'there is nobody to fire on' };
    if (isLaw(attacker) && (attacker.firedOnByYou === undefined || attacker.firedOnByYou === null)) {
      var name = C && C.theName ? C.theName(attacker) : 'the ' + (attacker.name || 'ship');
      return { ok: false, why: name + ' is the law, and you have not fired on it' };
    }
    return { ok: true };
  }

  global.WingFight = {
    weapons: weapons, matchUp: matchUp, outGunned: outGunned, recOf: recOf,
    engages: engages, mayFire: mayFire
  };
})(typeof window !== 'undefined' ? window : globalThis);
