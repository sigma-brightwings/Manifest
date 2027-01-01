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

  /* ---- the review of 2026-12-28: four rules added to the two above ---------
   *
   * As first built, a fight was the two rules above and nothing else, asked
   * of the whole sky with no distance in it and no memory of the fight she
   * was already in. The review of the finished stage flew four ways that
   * went wrong, and each is a rule here. The two rules above stand as
   * they were written.
   *
   * A. A FIGHT HAS A REACH. The ship that last hit you was her fight
   *    wherever it was: an attacker that ran was followed at the
   *    stand-clear distance for over a thousand km (flown: 1,037 km from
   *    you after six minutes, the tab still reading "standing clear"), and
   *    one you had outrun by 3,000 km turned her round to go back to it
   *    with passengers aboard. Now a ship is the fight only while it is
   *    within STAND_CLEAR_KM of YOU, or within a gun's reach of HER. Both
   *    figures are ones this file already had: the first is the distance
   *    she stands clear at, which is outside every gun an NPC fires by
   *    construction, so a ship further than that from you can hit nobody
   *    beside you; the second is the longest of those guns, read from
   *    combat.js's tables when it is asked (20 km today, the mass
   *    driver). The second is what keeps her fight alive when the ship
   *    shooting her has followed her away from you. It is the longest gun
   *    and not the attacker's own because which gun a stranger fires is
   *    decided inside two firing loops (combat.js updateNpcFire,
   *    aggression.js gunOf) and is not a question either answers from
   *    outside. It is smaller than the stand-clear distance, so a ship
   *    that has opened to her place is by that fact out of it, and the
   *    fight then lasts only as long as the attacker stays by you.
   *
   *    A SHIP THAT HAS BROKEN OFF (mode `breakoff`: it is running) is the
   *    fight only while a gun still reaches: the longest gun's reach of
   *    you, not the stand-clear distance. It is not dropped the moment it
   *    turns, because a runner goes on firing at whatever it was firing
   *    at until it is out of reach (updateNpcFire asks nothing about its
   *    mode), and a ship of yours being shot at must be able to reach the
   *    row she breaks off by.
   *
   *    Missiles are not in either figure: stage 2 is guns only, and a
   *    cutter's missile reaches 30 km. A cutter lobbing missiles at you
   *    from 28 km is therefore not her fight until it closes; stage 3
   *    measures this again, as it does the stand-clear distance.
   *
   * B. SHE HAS HER OWN ATTACKER AS WELL AS YOURS. aimAt turns every ship
   *    she has hit onto her, and aggression.js turns a victim's flight
   *    mates and the Syndicate's ships onto whoever hit one of theirs.
   *    Neither of those is "the ship that last hit you", so when your
   *    attacker died or a mate came to cover it she was shot in her slot
   *    with no fight on the tab, no shot fired back and no line to break
   *    off at (flown: lost in 37 s with your own hull untouched). So,
   *    after the two rules above: a live, armed ship at this star that
   *    last hit HER, or that is aiming at her and has fired on her, is
   *    her fight while it is still at it. "Aiming at her" is the two ways
   *    a ship in this game aims at one of yours: its `target` or
   *    `defendTarget` is her (aggression.js), or she was the last to hit
   *    it (aimAt, below). "Has fired on her" is written on her live ship
   *    when the shot is fired, hit or miss (`firedOnBy`, by shotAt here
   *    and by aggression.js fire). Everything after that is the table in
   *    `judge`, unchanged: she breaks off from it under the line, stands
   *    clear of it out-gunned, and never fires on the law you have not
   *    fired on. With several such ships, the one that last hit her comes
   *    first and then whichever fired on her most recently.
   *
   * C. A FIGHT IS KEPT WHILE ITS ATTACKER IS STILL AT IT. With two ships
   *    hitting you in turn "the ship that last hit you" changed on every
   *    hit, each change was a new fight, and a ship standing clear said so
   *    once a second and moved her place from one attacker to the other
   *    (flown: 62 lines in 60 s). So the ship she is already in a fight
   *    with is asked first, and a newer hitter takes over only when that
   *    one drops out. Which ship that is is kept on her LIVE ship
   *    (`fightId`, written by step), not read back from her record: the
   *    record is in a save, a save is not to be trusted, and an id there
   *    could name any hostile stranger in the sky you load into. A ship
   *    lifted afresh is in no fight until one of the rules makes one.
   *
   * `engages(G, sys, t)` with no ship of yours named is the two rules for
   * you alone, within the reach of A. With her live ship it is her fight:
   * C, then the two rules, then B. */
  function gunReach() {
    var C = global.Combat, far = 0;
    var guns = C ? [C.TRADER_GUN, C.NPC_GUN, C.POLICE_GUN, C.SYNDICATE_GUN, C.NPC_DRIVER] : [];
    for (var i = 0; i < guns.length; i++) if (guns[i] && guns[i].range > far) far = guns[i].range;
    /* A build with none of those tables: the 5 km step STAND_CLEAR_KM was
     * rounded up by, taken off again. */
    return far > 0 ? far : STAND_CLEAR_KM - 5;
  }
  /* THE LINE HAS A BAND (2026-12-28, found by the recheck of the review's
   * fixes). With one line, a hostile ship weaving across STAND_CLEAR_KM
   * from you turned the fight on and off each crossing: 30 lines in 120 s,
   * "rejoins" and "stands clear" in turn, and her place moving with each.
   * A fight already hers (`kept`) is held KEEP_KM further out than one is
   * taken up, on both reaches. KEEP_KM is not a new number: it is the 5 km
   * step STAND_CLEAR_KM was rounded up by. */
  var KEEP_KM = 5;
  function inReach(G, a, spec, kept) {
    var V = global.V, ship = G && G.ship;
    if (!V || !ship || !ship.pos || !a.live || !a.live.pos) return false;
    var more = kept ? KEEP_KM : 0, reach = gunReach() + more;
    if (V.dist(a.live.pos, ship.pos) <= (a.mode === 'breakoff' ? reach : STAND_CLEAR_KM + more)) return true;
    return !!(spec && spec.live && spec.live.pos && V.dist(a.live.pos, spec.live.pos) <= reach);
  }
  /* "Still at it", of a ship that passed `fightable`: the first rule's own
   * three ways, and within reach. */
  function atIt(G, a, spec, kept) {
    var C = global.Combat;
    return (C.shootsAtYou(a) || !!a.hostileToPlayer || onYours(a)) && inReach(G, a, spec, kept);
  }
  function firedOn(target, by, t) {
    if (!target || !target.follower || !by || by.id === undefined || by.id === null) return;
    (target.firedOnBy = target.firedOnBy || {})[by.id] = t;
  }
  function herOwn(G, sys, spec) {
    var C = global.Combat, ps = (sys && sys.patrols) || [], best = null, bestAt = -Infinity;
    var shot = spec.firedOnBy || {};
    for (var i = 0; i < ps.length; i++) {
      var sp = ps[i];
      if (!fightable(sp) || !C.isArmedNpc(sp)) continue;
      var hit = spec.lastHitBy === sp, at = shot[sp.id];
      var aims = sp.target === spec || sp.defendTarget === spec || sp.lastHitBy === spec;
      if (!hit && !(aims && typeof at === 'number')) continue;
      if (!atIt(G, sp, spec)) continue;
      var when = hit ? Infinity : at;
      if (when > bestAt) { best = sp; bestAt = when; }
    }
    return best;
  }
  function engages(G, sys, t, spec) {
    var C = global.Combat;
    if (!C || !G || !sys) return null;
    var hers = spec && spec.follower && spec.live ? spec : null;
    if (hers && hers.fightId !== undefined && hers.fightId !== null) {
      var cur = patrolById(sys, hers.fightId);
      if (cur && atIt(G, cur, hers, true)) return cur;
    }
    if (markHere(G, G.hitBy)) {
      var a = patrolById(sys, G.hitBy.id);
      if (a && atIt(G, a, hers)) return a;
    }
    var nt = G.navTarget;
    if (nt && nt.kind === 'ship') {
      var b = patrolById(sys, nt.id);
      if (b && inReach(G, b, hers)) {
        if (C.shootsAtYou(b)) return b;
        if (markHere(G, G.lockFiredOn) && G.lockFiredOn.id === b.id && b.hostileToPlayer) return b;
      }
    }
    return hers ? herOwn(G, sys, hers) : null;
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

  /* ---- fighting, standing clear, holding fire (2026-12-28) ------------------
   *
   * WHAT SHE IS DOING ABOUT THE FIGHT is one of three states, each a word
   * the Fleet tab prints, and two of them carry the reason in words a
   * player can act on. It is kept on her record, not her live ship
   * (`rec.follow.fight = { id, state, why, vs, broke }`), because the tab's
   * words are asked with no system to look in (Fleet.report and the
   * radio's rows call Wing.words with sys null), and it goes into a save
   * as those plain words. `id` is the attacker's: a fight is one attacker,
   * and a different id is a new fight. `vs` is its name as a sentence
   * wants it (Combat.theName).
   *
   * THE ORDER OF THE QUESTIONS is the order a captain would ask them in,
   * and the first that answers is the reason given:
   *
   *   nobody is attacking you            no fight at all
   *   she carries passengers             clear    "N passengers aboard"
   *   her hull is under the line, or
   *     she broke off from this ship     clear    "hull at N %"
   *   she has no weapon                  clear    "she carries no weapon"
   *   the attacker out-guns her          clear    "out-gunned by <vs>"
   *   it is the law and you have not
   *     fired on it (mayFire)            holding  mayFire's own words
   *   otherwise                          fighting
   *
   * Passengers come first because the owner's rule is that a ship carrying
   * them stands clear of every fight, whatever she mounts. The hull comes
   * before her weapons because a ship that has broken off should say that,
   * not that she is out-gunned.
   *
   * THE LINE SHE BREAKS OFF AT is the pirates' own (aggression.js
   * PIRATE_RUN_HULL, 0.4), read from there each time it is asked and not
   * copied, so the two cannot drift apart. aggression.js loads after this
   * file, which is why it is a getter and not a value taken at load. The
   * 0.4 below it is only for a build with no aggression.js, where nothing
   * attacks anybody.
   *
   * BREAKING OFF IS STICKY FOR THE FIGHT. step marks the fight `broke` on
   * the frame the hull row is taken and carries the mark while the
   * attacker is the same ship, so nothing that mends her in the middle of
   * a fight sends her back in against the ship that drove her off; the
   * reason she then gives is the one she broke off with. A new attacker is
   * a new fight, judged on her hull as it then is.
   *
   * assess reads and changes nothing but what it is handed. `broke: true`
   * on its answer says the hull row was the one taken; step is what writes
   * it down. */
  function breakHull() {
    var A = global.Aggression;
    return A && A.PIRATE_RUN_HULL > 0 ? A.PIRATE_RUN_HULL : 0.4;
  }
  function hullPart(rec, spec) {
    var C = global.Combat, hull = C && C.HULLS && rec ? C.HULLS[rec.hullId] : null;
    var max = spec && spec.hullMax > 0 ? spec.hullMax : hull ? hull.hullMax : 0;
    var hp = spec && typeof spec.hullHp === 'number' ? spec.hullHp : rec ? rec.hullHp : undefined;
    if (!(max > 0) || typeof hp !== 'number') return 1;
    return hp / max;
  }
  function judge(G, sys, rec, spec, t) {
    var C = global.Combat, a = rec ? engages(G, sys, t, spec) : null;
    if (!a) return null;
    var out = { id: a.id, state: 'clear', why: null, vs: C.theName(a) };
    var was = rec.follow && rec.follow.fight && rec.follow.fight.id === a.id ? rec.follow.fight : null;
    var part = hullPart(rec, spec), low = part < breakHull();
    if (rec.passengers > 0) {
      out.why = rec.passengers + (rec.passengers === 1 ? ' passenger aboard' : ' passengers aboard');
    } else if (low || (was && was.broke)) {
      /* Rounded down, so a hull a hair under the line never reads as the
       * line itself; the 1e-6 is for 0.39 of a hull coming back as
       * 38.999999. Mended since she broke off, she keeps the reason she
       * broke off with. */
      out.why = !low && was && /^hull at /.test(String(was.why)) ? was.why
              : 'hull at ' + Math.max(0, Math.floor(part * 100 + 1e-6)) + ' %';
      out.broke = true;
    } else if (!weapons(rec).length) {
      out.why = 'she carries no weapon';
    } else if (outGunned(a, rec)) {
      out.why = 'out-gunned by ' + out.vs;
    } else {
      var may = mayFire(G, a);
      if (!may.ok) { out.state = 'holding'; out.why = may.why; }
      else {
        out.state = 'fighting';
        /* FIGHTING, AND EVERY GUN OUT OF REACH (2026-12-28, the review).
         * She fights from her slot and does not close (below, "SHE FIGHTS
         * FROM HER PLACE"), so against a ship beyond her longest gun she
         * is "fighting" and fires nothing. As first built that state had
         * no reason with it, on the tab or the radio: a wingman who said
         * she was fighting and never fired. A state shown to the player
         * carries its reason, so this one does now, with the distance,
         * which is what the player can act on (close the range, or fit
         * her a longer gun). `far` is the mark step reads to say it once. */
        var V = global.V, guns = weapons(rec), reach = 0;
        for (var g = 0; g < guns.length; g++) if (guns[g].item.range > reach) reach = guns[g].item.range;
        var d = V && spec && spec.live && a.live ? V.dist(spec.live.pos, a.live.pos) : 0;
        if (d > reach) { out.far = true; out.why = 'out of reach of her guns, ' + Math.round(d) + ' km'; }
      }
    }
    return { attacker: a, out: out };
  }
  function assess(G, sys, rec, spec, t) {
    var j = judge(G, sys, rec, spec, t);
    return j ? j.out : null;
  }

  /* WHERE SHE STANDS WHEN SHE STANDS CLEAR. Measured, not chosen
   * (tools/measure-wingfight.js clear, 2026-12-28).
   *
   * (a) What decides it: the reach of every gun an NPC fires, from the
   * tables in combat.js.
   *
   *   TRADER_GUN      8 km      POLICE_GUN     16 km
   *   NPC_GUN        12 km      SYNDICATE_GUN  18 km
   *   NPC_DRIVER     20 km      (the longest)
   *   POLICE_MISSILE 30 km      not counted
   *
   * STAND_CLEAR_KM is the smallest multiple of 5 km greater than the
   * longest of them: 25. It is outside every gun that can be fired at her
   * and no smaller multiple is. The police missile is left out on
   * purpose: in this stage a missile aims only at you, so sizing by its
   * 30 km would hold her further off for a weapon that cannot be fired at
   * her. Stage 3, which lets a missile be fired at her, measures this
   * distance again with missile reach in it.
   *
   * (b) What that distance costs, which chooses nothing: the seconds she
   * takes to open from a 2 km slot astern to within 100 m of the
   * stand-clear place, the seconds back to within 100 m of her slot, and
   * the furthest she stood from you. Five hulls following a Talon 5 AU out, 20 frames a second,
   * 40 attackers at seeded bearings 2 to 12 km from you; each cell is
   * median / worst of the 40.
   *
   *   hull       m/s2  clear at       open       rejoin   furthest from you
   *   talon      28.4    20 km    40 / 51 s    40 / 53 s      19.1 km
   *   talon      28.4    25 km    48 / 58 s    48 / 60 s      24.1 km
   *   talon      28.4    30 km    56 / 64 s    56 / 66 s      29.1 km
   *   talon      28.4    40 km    68 / 75 s    68 / 77 s      39.1 km
   *   talon      28.4    60 km    87 / 93 s    87 / 96 s      59.0 km
   *   mule       37.2    20 km    35 / 45 s    35 / 47 s      19.1 km
   *   mule       37.2    25 km    42 / 51 s    42 / 53 s      24.1 km
   *   mule       37.2    30 km    49 / 56 s    49 / 58 s      29.1 km
   *   mule       37.2    40 km    59 / 66 s    59 / 68 s      39.1 km
   *   mule       37.2    60 km    76 / 81 s    76 / 83 s      59.0 km
   *   longhaul   25.2    20 km    42 / 54 s    42 / 57 s      19.1 km
   *   longhaul   25.2    25 km    51 / 62 s    51 / 64 s      24.1 km
   *   longhaul   25.2    30 km    59 / 68 s    59 / 71 s      29.1 km
   *   longhaul   25.2    40 km    72 / 80 s    72 / 82 s      39.1 km
   *   longhaul   25.2    60 km    93 / 99 s    93 / 102 s     59.0 km
   *   leviathan  12.0    20 km    61 / 79 s    61 / 82 s      19.1 km
   *   leviathan  12.0    25 km    74 / 89 s    74 / 93 s      24.1 km
   *   leviathan  12.0    30 km    85 / 99 s    85 / 102 s     29.1 km
   *   leviathan  12.0    40 km   104 / 116 s  104 / 119 s     39.1 km
   *   leviathan  12.0    60 km   135 / 143 s  135 / 147 s     59.0 km
   *   capital    11.4    20 km    63 / 81 s    63 / 84 s      19.1 km
   *   capital    11.4    25 km    76 / 92 s    76 / 95 s      24.1 km
   *   capital    11.4    30 km    88 / 101 s   88 / 105 s     29.1 km
   *   capital    11.4    40 km   107 / 119 s  107 / 122 s     39.1 km
   *   capital    11.4    60 km   138 / 147 s  138 / 151 s     59.0 km
   *
   * Every hull rejoins from every distance. At 25 km the lightest is
   * clear in under a minute and the heaviest in a minute and a half, and
   * she is never further from you than the distance itself.
   *
   * Nothing here steers her. Standing clear is her formation law given a
   * different place to hold: the point STAND_CLEAR_KM from the attacker on
   * the line from the attacker through her, so she opens straight away
   * from it and never across its guns. With her on top of the attacker the
   * line is the one through you instead. The place is handed back as an
   * offset in your ship's frame (right, up, forward), which is what
   * spec.slot.off is. `km` is for the measuring tool; the game never
   * passes it.
   *
   * EVERY POSITION IS BROUGHT TO YOUR SHIP'S INSTANT FIRST. Wing.sync runs
   * after your ship has taken this frame's step and before the sky has
   * (Sim.steerNpc, "HER CLOCK FIRST"), so her position and the attacker's
   * are a frame older than yours. Measured 2026-12-28, the first cut of
   * this: 5 AU out you move 0.66 km a frame at 20 frames a second, the
   * place came out that far behind where it belonged, and she slid round
   * the attacker at 50 m/s for two minutes until the line through her lay
   * along your orbit. Each is moved up by her own velocity over the step
   * the sky is about to take (G.lastDtSim), which is what Sim will do to
   * her before it steers. */
  var STAND_CLEAR_KM = 25;
  function atYourInstant(G, live) {
    var V = global.V, dt = G.lastDtSim > 0 ? G.lastDtSim : 0;
    return live.vel && dt > 0 ? V.addScaled(live.pos, live.vel, dt) : live.pos;
  }
  function clearOff(G, spec, attacker, km) {
    var V = global.V, ship = G.ship;
    var a = atYourInstant(G, attacker.live), d = V.sub(atYourInstant(G, spec.live), a), L = V.len(d);
    if (!(L > 1e-6)) { d = V.sub(ship.pos, a); L = V.len(d); }
    if (!(L > 1e-6)) { d = V.scale(ship.fwd, -1); L = 1; }
    var off = km > 0 ? km : STAND_CLEAR_KM;
    var r = V.sub(V.addScaled(a, d, off / L), ship.pos), far = V.len(r);
    /* NEVER MORE THAN TWICE THAT FROM YOU (2026-12-28, the review). With
     * the attacker inside the reach a fight has (STAND_CLEAR_KM of you)
     * her place cannot be further from you than the two distances end to
     * end, so this changes nothing there. It is for the one case where
     * the attacker is further out and still the fight: a ship that is
     * chasing HER. Away from that ship is then away from you without
     * end, and she was never to leave your wing to be run down across
     * the system. Held at this distance she is where she would be at the
     * most in any other fight; her distance from the attacker is then
     * whatever it is. */
    if (far > 2 * off) r = V.scale(r, 2 * off / far);
    return [V.dot(r, ship.right), V.dot(r, ship.up), V.dot(r, ship.fwd)];
  }

  /* ONCE A FRAME, FOR EACH SHIP FLYING ON YOUR WING (Wing.sync calls it,
   * just after it has put her back in formation with no target). It asks
   * assess, writes the answer on her record or takes the old one off, and
   * hands back where she should stand (`off`: the stand-clear place, or
   * null for her formation slot) and one `line` to say, only when the
   * state or the attacker has changed, so a fight is announced once and
   * not sixty times a second.
   *
   * THE STATE IS TRUE ONLY OF A SHIP FLYING BESIDE YOU THIS FRAME, so it
   * is taken off here on the first frame there is no fight (which is every
   * frame after a load: who hit you is not saved), and while you are
   * docked or landed. NPC fire stops then (combat.js updateNpcFire), and a
   * ship held out at the stand-clear place would never come inside the
   * reach she berths from (Wing.sync). The other ways the flying ends do
   * not pass through here and clear it themselves: Wing.stow (every berth,
   * orbit, jump and loss of your own ship), Wing.carry (each cruise
   * frame, which returns before Wing.sync is reached) and Hold, which
   * drops the whole of rec.follow.
   *
   * "REJOINS" IS SAID ONLY OF A SHIP THAT HAD STOOD CLEAR. One that fought
   * or held fire never left her slot, and saying she rejoins would be
   * untrue. */
  var NOTHING = { off: null, line: null };
  /* WHAT IS SAID, AND WHEN (rewritten 2026-12-28 after the review). As
   * first built a line was said whenever the state OR the attacker's id
   * changed. Kept as history: with two ships hitting you in turn that was
   * one line a second (rule C above ends the turn-taking; this ends the
   * repeating). A line is now said when the state changes, or when the
   * attacker changes AND the words would be different: "stands clear: 4
   * passengers aboard" is the same news whichever ship it is of, and
   * "fighting the Scrag" after "fighting the Cutpurse" is not.
   *
   * "Out of reach of her guns" is said once a fight, the first frame it
   * is true, in the words the tab uses; coming back into reach is not
   * announced, her guns say that. `saidFar` rides on the fight as `broke`
   * does, while the attacker is the same ship. */
  function saying(rec, f) {
    return f.state === 'fighting' ? rec.name + ': fighting ' + f.vs
         : f.state === 'holding' ? rec.name + ' holds fire: ' + f.why
         : rec.name + ' stands clear: ' + f.why;
  }
  function step(G, sys, rec, spec, t) {
    if (!rec || !rec.follow) return NOTHING;
    var f = rec.follow, old = f.fight || null, ship = G && G.ship;
    if (!ship || ship.docked || ship.landed) { delete f.fight; if (spec) delete spec.fightId; return NOTHING; }
    var j = judge(G, sys, rec, spec, t);
    if (!j) {
      delete f.fight;
      if (spec) delete spec.fightId;
      return { off: null, line: old && old.state === 'clear' ? rec.name + ' rejoins' : null };
    }
    var now = j.out, same = !!old && old.id === now.id;
    if (same && old.saidFar) now.saidFar = true;
    var line = !old || old.state !== now.state || (!same && saying(rec, old) !== saying(rec, now)) ? saying(rec, now) : null;
    if (now.far && !now.saidFar) { now.saidFar = true; line = saying(rec, now) + ': ' + now.why; }
    f.fight = now;
    if (spec) spec.fightId = now.id;
    var off = now.state === 'clear' && spec && spec.live && j.attacker.live ? clearOff(G, spec, j.attacker) : null;
    return { off: off, line: line };
  }

  /* ---- her guns (2026-12-28) -------------------------------------------------
   *
   * EVERY DRAW OF CHANCE HERE IS SEEDED AND LABELLED. The label names the
   * question and carries its own counter, and the answer is a fresh
   * substream of the star's seed forked on that label (rng.js fork), so it
   * depends on the seed and the label and on nothing drawn before it:
   * not on the frame rate, not on what else was rolled this frame, not on
   * how many times anybody asked. The language's own unseeded generator
   * is never used in this file, and a test reads the file to see that. */
  function roll(sys, label) {
    return new global.RNG((sys && sys.seed) || 0).fork(String(label)).next();
  }

  /* A ship of yours in this sky, by her live id ('wing|' + the record's).
   * Combat asks it of the id a cooked hull's heat was booked to
   * (`heatBy`), to tell a kill of hers from an accident. */
  function followerById(sys, id) {
    var ps = (sys && sys.patrols) || [];
    if (id === undefined || id === null) return null;
    for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].follower && ps[i].id === id) return ps[i].live ? ps[i] : null;
    return null;
  }

  /* SHE FIRES THE GUNS FITTED TO HER. Once a frame (main.js, directly
   * after Aggression.update and guarded as that is), for each ship of
   * yours in the sky whose state is `fighting`, at the ship WingFight.step
   * judged this frame, which is engages() asked again; a state written
   * about one attacker is never spent on another.
   *
   * SHE FIGHTS FROM HER PLACE IN THE FORMATION. She fires whenever her
   * target is inside a gun's reach and does not leave her slot to close on
   * it: closing on a target is a wing command the design leaves out.
   *
   * EACH GUN IS ITS OWN GUN: its own cooldown (`spec.gunCool[key]`, on
   * the live ship, so it starts cold each time she is lifted), its own
   * reach, its own damage at that range (Combat.damageAtRange, the curve
   * your guns use), and never the one NPC gun every stranger of a class
   * fires. A mining laser is not in the list (weapons()).
   *
   * THE CHANCE OF A HIT is the law every NPC gun already uses (combat.js
   * updateNpcFire, aggression.js fire): certain up close, halved at the
   * end of the gun's reach, and worse the faster the two ships cross, with
   * a floor of 0.12 and a ceiling of 0.85. Her gunner's steadiness is in
   * it where yours is in your own guns: Crew.gunnery's `coneMul` divides
   * what crossing speed costs, and `dmgMul` multiplies what a hit does.
   * A ship with no gunner has both at 1.
   *
   * A KINETIC GUN IS ROLLED LIKE ANY OTHER. A slug in this game is flown
   * and tested only against your own ship (massdriver.js); ship-to-ship
   * slugs are not built, so a mass driver fitted to her hits or misses on
   * the same roll as a laser.
   *
   * HER GUNS COST HER NO HEAT AND NO POWER. Stage 1 charges her no
   * reaction mass for keeping station either: a follower is flown by a
   * law, not by a model of her plant. A ship that could cook herself by
   * firing would need the whole of your thermal model run for her
   * (radiators, the reactor's budget, the gunner's cooling hand), and
   * nothing about a fight beside you asks for that yet.
   *
   * THE HIT IS HANDED TO Combat.damageNpc WITH HER LIVE SHIP AS `by`,
   * which is what books it: the victim remembers her and answers her
   * (aggression.js), and the assault, the kill and the prize are yours
   * (combat.js damageNpcBy, disableNpc, killNpc).
   *
   * `rec.shots` counts every shot she has ever fired, hit or miss. It is
   * the counter in her labels, and it is on her record and so in a save,
   * so a game saved and loaded does not play the same run of rolls again.
   * Additive: absent means none.
   *
   * It returns at once when you are docked or landed, as the NPCs' own
   * fire does (combat.js updateNpcFire): no ship in this sky fires on
   * another over a dock, and a target that cannot answer is not a fight.
   * WingFight.step has taken the state off by then in any case; this
   * says it where the firing is.
   *
   * `lastShot` and `lastHit` are for the tests and the measuring tools
   * and nothing in the game reads them: the last shot fired
   * ({ id, key, n, d, chance, hit, dmg }) and the last that landed
   * ({ dmg, d, key }). */
  var COOL_EPS = 1e-6;                 // s: a gun due "now" is not held a frame by the clock's last bit
  function fire(sys, G, t, hooks) {
    var C = global.Combat, V = global.V, ship = G && G.ship;
    if (!C || !V || !ship || !sys || ship.docked || ship.landed) return;
    var ps = sys.patrols || [], target = null;
    var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
    for (var i = 0; i < ps.length; i++) {
      var spec = ps[i];
      if (!spec || !spec.follower || !spec.live || spec.dead) continue;
      var rec = recOf(G, spec), f = rec && rec.follow ? rec.follow.fight : null;
      if (!f || f.state !== 'fighting') continue;
      /* Asked for each ship of yours (2026-12-28, the review): since she
       * has her own attacker as well as yours, two ships on your wing can
       * be in two fights. As first built it was asked once a frame for
       * all of them. */
      target = engages(G, sys, t, spec);
      if (!target || target.id !== f.id) continue;
      var guns = weapons(rec);
      if (!guns.length) continue;
      var gy = global.Crew && global.Crew.gunnery ? global.Crew.gunnery(rec) : null;
      var coneMul = gy && gy.coneMul > 0 ? gy.coneMul : 1, dmgMul = gy && gy.dmgMul > 0 ? gy.dmgMul : 1;
      spec.gunCool = spec.gunCool || {};
      for (var g = 0; g < guns.length; g++) {
        /* An earlier gun of this pass may have ended it. */
        if (!fightable(target)) break;
        var key = guns[g].key, item = guns[g].item;
        if (t + COOL_EPS < (spec.gunCool[key] || 0)) continue;
        var d = V.dist(spec.live.pos, target.live.pos);
        if (d > item.range) continue;
        spec.gunCool[key] = t + item.cooldown;
        var transverse = V.len(V.sub(target.live.vel, spec.live.vel));
        var chance = Math.max(0.12, Math.min(0.85, 1 - d / item.range * 0.5 - transverse * 1.4 / coneMul));
        /* A whole number that can still be counted up from, or none
         * (2026-12-28, the review): the record is out of a save, a string
         * here grew by a character a shot, and 2^53 plus one is 2^53, so
         * every shot drew the same label and the same roll. */
        var n = Number.isSafeInteger(rec.shots) && rec.shots >= 0 ? rec.shots : 0;
        rec.shots = n + 1;
        var hit = roll(sys, 'wing-gun|' + rec.id + '|' + key + '|' + n) < chance;
        var dmg = hit ? C.damageAtRange(item, d) * dmgMul : 0;
        /* Drawn in her own colour, both ends live, so her fire is told
         * from yours and from the attacker's; a miss is drawn as a miss. */
        if (C.shotFx) {
          (G.beams = G.beams || []).push(C.shotFx(V.clone(spec.live.pos), V.clone(target.live.pos), target.live,
            spec.color || '#ffd27f', item.variety || 'pulse', now, !hit,
            /* her gun's own look, and as spent on arrival as its damage (shotlook.js) */
            { src: spec.live, t: t, look: global.ShotLook ? global.ShotLook.id(item) : '',
              falloff: item.falloff || 0, reach: item.range > 0 ? Math.min(1, d / item.range) : 0 }));
        }
        WingFight.lastShot = { id: rec.id, key: key, n: n, d: d, chance: chance, hit: hit, dmg: dmg };
        if (hit) {
          WingFight.lastHit = { dmg: dmg, d: d, key: key };
          C.damageNpc(sys, G, target, dmg, t, hooks, item, V.clone(spec.live.pos), spec);
        }
      }
    }
  }

  /* ---- a stranger's shot at something that is not you (2026-12-28) ---------
   *
   * Until this stage a ship hostile to you fired only at you (combat.js
   * updateNpcFire). Now its shot can be at something else of yours. As
   * first built (the task before the last) that was only the pod of a
   * lost ship, when this ship is the pod's hunter and the pod's hour has
   * come (shippod.js huntedBy). The last task of the stage put a ship on
   * your wing ahead of the pod, which is the order below.
   *
   * aimAt answers what this ship's next shot is at, if not you:
   *
   *   1. THE SHIP OF YOURS THAT HIT IT LAST (`lastHitBy`, written by
   *      combat.js damageNpcBy), while she is alive, in the sky and inside
   *      this gun's reach of it;
   *   2. the pod it hunts, inside this gun's reach;
   *   3. null: the shot is at you, as it always was.
   *
   * AN ATTACKER ANSWERS WHICHEVER OF YOU HIT IT LAST. That is the whole of
   * the targeting rule, and it needs no number and no draw. A ship of
   * yours draws fire by fighting, and you draw it back by hitting the
   * attacker: your own hit clears `lastHitBy` (combat.js damageNpc). A
   * follower who has not hit it is never aimed at, so one that holds
   * fire, carries no weapon or carries passengers is left alone. This is
   * narrower than "other ships can target her as they target any ship":
   * the game has no rule by which a ship hostile to you picks anybody but
   * you, so none was invented for her.
   *
   * THE REACH TEST IS WHAT KEEPS AN ATTACKER SHOOTING. Once she has
   * broken off to the stand-clear distance its `lastHitBy` is still her.
   * Without the test it would fire at nobody, you included, until you hit
   * it: a hunter must never stop shooting at everybody because the thing
   * it would rather shoot is too far away. Out of reach the answer is
   * null and the shot goes at you.
   *
   * A SHIP THAT HAS BROKEN OFF IS STILL A TARGET WHILE SHE IS IN REACH.
   * Standing clear protects her by distance and not by rule: until she
   * has opened past the gun, the way to save her is to hit the ship that
   * is shooting at her. (The other reading, that a ship standing clear is
   * never aimed at, would leave very little able to destroy her; which of
   * the two is right is the owner's to judge.)
   *
   * WHAT THAT IS WORTH, MEASURED (tools/measure-wingfight.js breakoff,
   * 2026-12-28). It chooses no number; it is the figure the judgement
   * needs. A stock Talon and a stock Mule (no shield fitted) on your wing
   * 2 km astern, breaking off at 39 % of her hull from an attacker 6 km
   * from her that she hit last, 5 AU out, 20 frames a second, 40 seeded
   * bearings a row. "idle": you do nothing, and she is alive when she
   * passes out of the gun's reach. "act": you turn on the attacker as
   * soon as she calls that she stands clear and hit it once with a
   * photon pulse laser, flown through the keys, and she is alive at your
   * hit. Seconds are medians: to that moment, or to her loss. "unshot" is
   * how long she needs to pass out of that reach with nothing firing.
   *
   *   attacker       its gun     dmg reach  hull   pts  idle alive    s  lost s  act alive    s  lost s  unshot s
   *   armed trader   TRADER_GUN    2   8 km talon   39   40 of 40  11.9      -   40 of 40  5.5      -      11.9
   *   armed trader   TRADER_GUN    2   8 km mule    62   40 of 40  10.4      -   40 of 40  5.4      -      10.4
   *   pirate         NPC_GUN       5  12 km talon   39   27 of 40  20.6   14.8   40 of 40  5.6      -      20.6
   *   pirate         NPC_GUN       5  12 km mule    62   40 of 40  18.0      -   40 of 40  5.6      -      18.0
   *   police cutter  POLICE_GUN    9  16 km talon   39    0 of 40     -    5.3   25 of 40  5.0    5.2      26.8
   *   police cutter  POLICE_GUN    9  16 km mule    62    0 of 40     -   10.7   38 of 40  5.5    6.0      23.4
   *   enforcer       NPC_DRIVER   26  20 km talon   39    0 of 40     -    3.1    9 of 40  4.4    3.0      33.9
   *   enforcer       NPC_DRIVER   26  20 km mule    62    1 of 40  29.6    5.0   21 of 40  5.0    4.4      29.6
   *   naval hunter   NPC_DRIVER   26  20 km talon   39    0 of 40     -    3.1   11 of 40  4.7    3.0      33.9
   *   naval hunter   NPC_DRIVER   26  20 km mule    62    1 of 40  29.6    6.3   20 of 40  4.8    4.5      29.6
   *
   * So breaking off saves her from a merchantman's gun and mostly from a
   * pirate's, and from the law's guns only if you act, and against the
   * mass driver not even then for a small hull: it does 26 a hit every
   * 1.8 s, a Talon at the line has 39 points, and you need about five
   * seconds to bring your nose round. WITH A PLAYER WHO ACTS AT ONCE,
   * FEWER THAN HALF SURVIVE THE MASS DRIVER IN A TALON (9 and 11 of 40),
   * and half in a Mule. That is put first among the things for the owner.
   *
   * She comes before the pod, and there is no case where both apply for
   * long: her hit on the hunter after the loss ends the hunt (shippod.js
   * keepHunt), as a hit of yours does.
   *
   * This is the fire of a ship that is HOSTILE TO YOU. A ship that is not
   * (the merchantman she hit, who turned on her) reaches her by the route
   * it reaches any ship, aggression.js fire, and with the guard off
   * those shots land too.
   *
   * A BEATEN SHIP DOES NOT ANSWER HER (2026-12-28, found by the play
   * test the same day). A ship with its drive knocked out keeps its guns
   * and goes on firing (combat.js shootsAtYou asks nothing about its
   * drive), and a drive knocked out is how most of her fights end: a run
   * of 5-point hits reaches the drive's failing before the hull's. Her
   * fight with such a ship is over by rule (`fightable`: never a ship
   * that is disabled or has struck), so nothing is on the tab, and the
   * line she breaks off at is asked only of a ship in a fight. As first
   * built the hulk's `lastHitBy` was still her, so it went on aiming at
   * her: flown, a whole Talon with a shield knocked out a Syndicate
   * enforcer's drive in 8.4 s, went back to "following" in her slot, and
   * was hit three more times and destroyed 5.2 s later without firing,
   * standing clear or saying a word. So rule 1 above is asked only of a
   * ship she could still be fighting. A beaten ship's guns are on you,
   * as they were before this stage, and your fleet's ships are hurt only
   * in a fight they are in. (The other reading, that she goes on
   * fighting or standing clear of a hulk whose guns still fire, is the
   * owner's to choose; it changes whom she engages, not this.)
   *
   * THE SAME RULE ON THE OTHER ROUTE (2026-12-28, the review). A beaten
   * ship that is not hostile to you (a merchantman she hit, a mate that
   * came to cover) is fired by aggression.js, not from here, and went on
   * hitting her with its drive out. That loop now holds its fire on a
   * ship of yours when the shooter is disabled or has struck. */
  function aimAt(sys, G, sp, gun, t) {
    var P = global.ShipPod, V = global.V;
    if (!sp || !sp.live || !gun || !V) return null;
    var w = sp.lastHitBy;
    if (w && w.follower && w.live && !w.dead && !sp.disabled && !sp.surrendered &&
        V.dist(sp.live.pos, w.live.pos) <= gun.range) return w;
    if (!P || !P.huntedBy) return null;
    var pod = P.huntedBy(sys, G, sp, t);
    if (pod && pod.live && V.dist(sp.live.pos, pod.live.pos) <= gun.range) return pod;
    return null;
  }

  /* ONE SUCH SHOT. Everything about it is updateNpcFire's own, with the
   * target's position and velocity where yours were: the one cooldown the
   * ship has (`coolUntil`), the heat of firing on her own hull, and the
   * chance (certain up close, halved at the end of the gun's reach, worse
   * the faster the two cross; the law's trained floor of 0.25 and gentler
   * loss to speed for police and hunters, 0.12 for the rest).
   *
   * TWO THINGS DIFFER, both on purpose. The roll is seeded: the label is
   * the shooter, the target and the tenth of a second, so it does not
   * depend on the frame rate or on anything drawn before it (the old roll
   * for a shot at you is the language's own generator and is not this
   * stage's to change). And a kinetic gun is rolled here like any other:
   * a slug is flown and tested only against your own ship
   * (massdriver.js), and ship-to-ship slugs are not built.
   *
   * The hit is Combat.damageNpc with the shooter as `by`, which for a pod
   * is the pod's own answer (shippod.js onHit) and for a ship of yours is
   * hers (onHit, below). `lastPodShot` is for the tests and nothing in the
   * game reads it; it kept its name when a ship on your wing became a
   * thing this shot can be at, and `at` says which. */
  function shotAt(sys, G, sp, target, gun, t, hooks) {
    var C = global.Combat, V = global.V;
    if (!C || !sp || !sp.live || !target || !target.live || !gun) return false;
    if (t < (sp.coolUntil || 0)) return false;
    sp.coolUntil = t + gun.cooldown;
    /* Fired on, hit or miss: one of the two ways she knows a ship is her
     * own attacker (engages, rule B). */
    firedOn(target, sp, t);
    if (C.addNpcHeat) C.addNpcHeat(sp, (gun.heat || 0) * (gun.cooldown || 0), null);
    var d = V.dist(sp.live.pos, target.live.pos);
    var transverse = V.len(V.sub(target.live.vel, sp.live.vel));
    var cop = (sp.kind === 'police' || !!sp.hunter) && !sp.defending;
    var chance = Math.max(cop ? 0.25 : 0.12, Math.min(0.85, 1.0 - d / gun.range * 0.5 - transverse * (cop ? 0.8 : 1.4)));
    var label = 'shot-at|' + sp.id + '|' + target.id + '|' + Math.floor(t * 10);
    var hit = roll(sys, label) < chance;
    if (C.shotFx) {
      var now = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
      var elite = sp.kind === 'police' && sp.faction === 'outlaw';
      (G.beams = G.beams || []).push(C.shotFx(V.clone(sp.live.pos), V.clone(target.live.pos), target.live,
        elite ? '#c86bff' : sp.hunter ? '#9fe8ff' : cop ? '#8fd0ff' : '#ff8a76',
        C.npcShotVariety ? C.npcShotVariety(sp, gun) : gun.variety || 'pulse', now, !hit,
        { src: sp.live, t: t, look: C.npcShotLook ? C.npcShotLook(sp, gun) : '' }));
    }
    WingFight.lastPodShot = { by: sp.id, at: target.id, gun: gun.name, d: d, chance: chance, label: label, hit: hit };
    if (hit) C.damageNpc(sys, G, target, gun.dmg, t, hooks, gun, V.clone(sp.live.pos), sp);
    return true;
  }

  /* ---- she is hit, and she is lost (2026-12-28) -----------------------------
   *
   * Stage 1 let nothing hurt a ship on your wing. The guard came off last
   * (combat.js damageNpc), when everything a hit can lead to existed:
   * the break-off line, the pod, the roll.
   *
   * HIT BY A SHIP THAT IS NOT YOU. combat.js damageNpcBy has already
   * taken the points off her live ship, shield first, and marked who and
   * when and where on the hull, as for any ship; your own weapons still
   * do nothing to her at all. What is left is hers: the points go home to
   * her record in the same call, so a save made this instant has them,
   * and at no hull she is lost.
   *
   * SHE RUNS NONE OF A SHIP'S ANSWERS (damageNpcBy returns straight after
   * this). She cannot be disabled, strike or overheat: she has a hull, a
   * shield and a line she breaks off at. The breaking off is not done
   * here. It is `assess`'s on the next frame, which reads her hull
   * whatever took it there. */
  function jot(G, kind, text, opts) {
    var J = global.Journal;
    if (J && G) J.add(G, kind, text, opts);
  }
  function onHit(sys, G, spec, by, t, hooks) {
    if (!spec || spec.dead) return;
    var rec = recOf(G, spec);
    if (rec) { rec.hullHp = spec.hullHp; rec.shieldHp = spec.shieldHp; }
    if (!(spec.hullHp > 0)) lost(sys, G, spec, by, t, hooks);
  }

  /* LOST. THE ORDER IS THE POINT. combat.js killNpc is not called: it
   * would leave a wreck and loot of a ship that was a record in your
   * fleet, and null her live state while wing.js still held a record
   * saying she was on your wing, which Wing.sync would lift again beside
   * you on the next frame, and a save made in between would bring back.
   * So:
   *
   *   1. she is marked dead, and by whom;
   *   2. her order is taken off and her record out of the fleet, BEFORE
   *      anything else can run: from here there is no record to lift, in
   *      this frame, the next, or a save;
   *   3. her people go into the pod (shippod.js cast), cast where she was
   *      and moving as she was. Passage contracts ride in it; freight she
   *      carried passes to you as a debt, by the rule for your own lost
   *      hull (the cast does both);
   *   4. an explosion, and wreckage with nothing to salvage on it: her
   *      cargo, her fit and whatever was in her craft bay are gone, and no
   *      canister is spilled;
   *   5. she is out of the sky;
   *   6. it is said, and written once in the log as a `crew` line. It is
   *      nobody's `kill` in your journal: that word is for ships you and
   *      yours destroy;
   *   7. the formation's keep-off, if it was raised for her hull, is left
   *      where it is. It is the player's setting; the least safe distance
   *      is asked afresh each frame of whoever is still flying.
   *
   * `by` is the ship that fired, or null when nothing can be named. With
   * no shippod.js loaded there is no pod and steps 1, 2 and 4 to 6 still
   * happen. A spec whose record has already gone is only taken out of the
   * sky. It returns the line it said. */
  function lost(sys, G, spec, by, t, hooks) {
    var V = global.V, F = global.Fleet, C = global.Combat, P = global.ShipPod;
    if (!spec) return null;
    var rec = recOf(G, spec);
    spec.dead = true; spec.killedBy = by || null;
    var L = spec.live, me = G && G.ship;
    var at = L && L.pos ? { pos: V.clone(L.pos), vel: V.clone(L.vel || (me && me.vel) || V.zero()) }
           : me && me.pos ? { pos: V.clone(me.pos), vel: V.clone(me.vel || V.zero()) } : null;
    if (rec) {
      delete rec.follow;
      if (F && F.remove) F.remove(G, rec.id);
      if (P && P.cast && at) P.cast(G, sys, rec, at, by || null, t, hooks);
    }
    if (at && L) {
      var blast = {
        pos: V.clone(at.pos), at: (typeof performance !== 'undefined' ? performance.now() : 0),
        size: (spec.size || 0.06) * 30, vel: V.clone(at.vel), t: t
      };
      (G.explosions = G.explosions || []).push(blast);
      if (global.Wreck) global.Wreck.from(G, sys, spec, blast, t);     // her hull in pieces, as any kill's
      if (global.Sim && global.Sim.spawnDebris) global.Sim.spawnDebris(sys, spec.id || spec.name || 'wreck', at.pos, at.vel, spec.size, t, []);
    }
    var ps = (sys && sys.patrols) || [], i = ps.indexOf(spec);
    if (i >= 0) ps.splice(i, 1);
    spec.live = null;
    if (sys) sys._ships = null;
    if (!rec) return null;
    var line = rec.name + ' is lost' + (by ? ', destroyed by ' + (C && C.theName ? C.theName(by) : 'the ' + (by.name || 'ship')) : '');
    if (hooks && hooks.say) hooks.say(line, 9);
    if (hooks && hooks.sound) hooks.sound('explosion');
    jot(G, 'crew', line, { t: t });
    return line;
  }

  var WingFight = {
    aimAt: aimAt, shotAt: shotAt, lastPodShot: null, onHit: onHit, lost: lost,
    weapons: weapons, matchUp: matchUp, outGunned: outGunned, recOf: recOf,
    engages: engages, mayFire: mayFire, firedOn: firedOn, gunReach: gunReach,
    assess: assess, step: step, clearOff: clearOff, STAND_CLEAR_KM: STAND_CLEAR_KM, KEEP_KM: KEEP_KM,
    roll: roll, followerById: followerById, fire: fire, lastShot: null, lastHit: null
  };
  Object.defineProperty(WingFight, 'BREAK_HULL', { enumerable: true, get: breakHull });
  global.WingFight = WingFight;
})(typeof window !== 'undefined' ? window : globalThis);
