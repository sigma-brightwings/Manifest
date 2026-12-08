/* systems.js — the ship's systems, the air in her, and where the reactor's
 * power goes (2026-11-09).
 *
 * Astra: "build ship's life support into the game, including adding a life
 * support room with a console which can be used to repair the ship's
 * systems, as well as displaying the health of each", and "a
 * Weapons/Drive/Shields/Subsystems power management system, which allows
 * the player to divert ship's reactor power to those systems, or have it
 * balanced." And the reason it matters: flying in by hand without
 * clearance makes you a fugitive "unless your ship has some kind of
 * atmosphere leak, or other failure of the life support subsystem; either
 * through randomly striking a micrometeoroid if running without shields
 * ... or from combat."
 *
 * Her calls, asked the same day:
 *   - When the air goes, the CREW AND PASSENGERS suffer and die; the pilot's
 *     own suit always keeps her alive. (Everyone in this game wears a
 *     pressure suit; hers is the one plumbed into the seat.)
 *   - Repairs at the console are a FIELD PATCH, up to FIELD_CAP, free and
 *     slow. Only a yard restores a system fully, on the repair bill.
 *   - Power is PIPS: eight across four channels, two each when balanced,
 *     four at most in any one.
 *   - S hulls get a crouch-height crawlspace with the console in it
 *     (shipdeck.js); this file does not care where the console is.
 *
 * FIVE SYSTEMS, each a health from 0 to 1, missing meaning whole — so every
 * ship that existed before this file (NPCs, fleet records, old saves) is a
 * ship in perfect order, and nothing has to be migrated.
 *
 * Every effect is a MULTIPLIER that is exactly 1 for a whole ship on
 * balanced pips. That is the contract that keeps the rest of the game's
 * balance where it was: nothing changes until somebody moves a pip or
 * something breaks.
 *
 * Live dice (micrometeoroids, which system a hit lands on) use Math.random
 * by default, like a misfire or an NPC's shot connecting — the seeded-world
 * doctrine is about what the WORLD is, not whether a grain of dust finds
 * you this minute. Every roll takes an injectable `rnd` so tests are exact.
 */
(function (global) {
  'use strict';

  var SYSTEMS = [
    { id: 'lifesupport', name: 'Life support', short: 'LIFE' },
    { id: 'reactor',     name: 'Reactor',      short: 'RCTR' },
    { id: 'drive',       name: 'Drive',        short: 'DRV' },
    { id: 'shields',     name: 'Shield generator', short: 'SHLD' },
    { id: 'weapons',     name: 'Weapons',      short: 'WPN' }
  ];
  var BY_ID = {};
  SYSTEMS.forEach(function (s) { BY_ID[s.id] = s; });

  /* ---- power -------------------------------------------------------------
   * Four channels, eight pips. Elite: Dangerous made this shape familiar and
   * it is the right one for a keyboard: one key per channel pushes a pip
   * in, one key balances, and the picture is four little bars. */
  var CHANNELS = [
    { id: 'wep', name: 'Weapons',    key: '1' },
    { id: 'eng', name: 'Drive',      key: '2' },
    { id: 'shd', name: 'Shields',    key: '3' },
    { id: 'sys', name: 'Subsystems', key: '4' }
  ];
  var PIPS = 8, PIP_MAX = 4, PIP_BAL = 2;

  /* What a pip is worth, by count, exactly one at the balanced two.
   * Astra's numbers, 2026-11-09, given while this was being built: "with
   * power completely diverted to the weapons, it should confer a 28%
   * increase to damage to other ships hulls and shields, the shield when
   * maxed out confers a 28% increase to protection from enemy fire, as
   * well as an increase of up to 35% for the drive, and subsystems get
   * more efficient, turrets get more accurate by up to 28% if maxed out."
   * So four pips are worth 1.28 in weapons (damage), shields (protection)
   * and subsystems (air, repairs, the turret's tracking), and the steps
   * between are even, down to 0.72 at none. (The first cut, before her
   * numbers, ran 0.5 to 1.5 and put the weapons pips on fire rate.) */
  var PIP_F = [0.72, 0.86, 1, 1.14, 1.28];

  /* The drive: "up to 35%". Thrust is the one number with a hard floor
   * under it: generate.js only lets a world have a pad if a laden ship can
   * lift off it with 15% to spare (MAX_SURFACE_G), so no setting and no
   * damage may take thrust below 1/1.15 of nominal, or a pilot who moved a
   * pip on the ground is stranded on it. THRUST_FLOOR is that margin with a
   * hair left over. Cruise has no such rule and takes the bigger swing
   * downward. */
  var ENG_THRUST = [0.9, 0.95, 1, 1.175, 1.35];
  var ENG_CRUISE = [0.7, 0.85, 1, 1.175, 1.35];
  var THRUST_FLOOR = 0.88;

  /* ---- the air -----------------------------------------------------------
   * Times are GAME seconds. Under time warp they pass as fast as you let
   * them — which is the point of an emergency: the port is the answer, not
   * the clock. */
  var LS_OK = 0.6;            // life support under this is FAILING
  var AIR_DRAIN = 1 / 1200;   // per second at a dead life support: 20 min to empty
  var AIR_RECOVER = 1 / 300;  // per second once it works again: 5 min to full
  var BAD_AIR = 0.35;         // below this, people start to suffer
  var HYPOXIA_T = 1800;       // s of NO air before a person dies (tolerance varies)

  /* ---- repairs -----------------------------------------------------------
   * A field patch is one system at a time, an hour of game time from dead
   * to whole at balanced power — but it stops at FIELD_CAP, because what a
   * patch cannot do is the reason yards exist. An engineer aboard is worth
   * half again each, to a point. */
  var FIELD_CAP = 0.7;
  var REPAIR_RATE = 1 / 3600;
  var YARD_CR_PER_PCT = 12;   // cr per percent of a system missing, at the yard

  /* ---- micrometeoroids ---------------------------------------------------
   * "A fair, rare percentage chance ... after a certain amount of distance
   * travelled." 3% per hundred million km flown with no shield up: a long
   * in-system cruise (the tutorial's first runs, measured over 40 galaxies,
   * were mostly 10-150 million km) carries one to five percent; a career
   * that never fits a
   * shield meets one every thirty-odd hops. Orbiting and docking add almost
   * nothing — 5 km/s for an hour is 18,000 km. A shield that is up, fitted
   * and working takes the grain on the field and you never hear about it. */
  var DUST_PER_KM = 0.03 / 1e8;
  /* Where a grain lands, weighted. The tanks and scrubbers are most of the
   * pressure hull's skin, which is why a puncture usually means air. */
  var DUST_WEIGHT = { lifesupport: 4, drive: 2, shields: 1.5, weapons: 1.5, reactor: 1 };
  var FIGHT_WEIGHT = { lifesupport: 2, drive: 2, shields: 2, weapons: 2, reactor: 1 };

  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }

  function init(ship) {
    if (!ship) return ship;
    if (!ship.sys || typeof ship.sys !== 'object') ship.sys = {};
    if (!(ship.air >= 0)) ship.air = 1;
    if (!ship.pips || typeof ship.pips !== 'object') ship.pips = balanced();
    return ship;
  }

  function balanced() { return { wep: PIP_BAL, eng: PIP_BAL, shd: PIP_BAL, sys: PIP_BAL }; }

  /* Missing is whole: see the note at the top. */
  function health(ship, id) {
    var v = ship && ship.sys ? ship.sys[id] : undefined;
    return v === undefined || v === null || !isFinite(v) ? 1 : clamp01(v);
  }

  function setHealth(ship, id, v) {
    init(ship);
    ship.sys[id] = clamp01(v);
  }

  /* FAILING is kept for the life support, because that word is the
   * emergency (emergency(), the port's "life support failing"); any other
   * system that low is CRITICAL, so a reader of the console never takes a
   * hurt reactor for a reason to land unannounced. */
  function status(h, id) {
    return h >= 0.95 ? 'OK' : h >= LS_OK ? 'DAMAGED'
         : h > 0.05 ? (id && id !== 'lifesupport' ? 'CRITICAL' : 'FAILING') : 'DEAD';
  }

  /* ---- pips ------------------------------------------------------------- */
  /* A damaged reactor makes fewer pips. Whole, eight; dead, four — a ship
   * with a wrecked reactor still flies, on half of everything, which is
   * what you need to limp into a port. */
  function pipsAvailable(ship) {
    var r = health(ship, 'reactor');
    return Math.max(4, Math.round(PIPS * (0.5 + 0.5 * r)));
  }

  function pips(ship) {
    var p = (ship && ship.pips) || balanced();
    return { wep: p.wep | 0, eng: p.eng | 0, shd: p.shd | 0, sys: p.sys | 0 };
  }

  function pipTotal(p) { return (p.wep | 0) + (p.eng | 0) + (p.shd | 0) + (p.sys | 0); }

  /* Fit the allocation to what the reactor can give: take pips from the
   * fullest channel until it fits, which is the channel that can best spare
   * one. Order breaks ties so the result is the same every time. */
  function fit(ship) {
    init(ship);
    var p = ship.pips, avail = pipsAvailable(ship);
    var order = ['sys', 'wep', 'shd', 'eng'];
    while (pipTotal(p) > avail) {
      var most = null;
      for (var i = 0; i < order.length; i++) if (!most || (p[order[i]] | 0) > (p[most] | 0)) most = order[i];
      p[most] = (p[most] | 0) - 1;
    }
    return p;
  }

  /* One pip INTO a channel. If the reactor has one spare, it comes from
   * there; otherwise from whichever other channel holds the most (ties go
   * round in a fixed order). Returns why not, in words, or null. */
  function push(ship, ch) {
    if (!BY_CH[ch]) return 'no such channel';
    fit(ship);
    var p = ship.pips;
    if ((p[ch] | 0) >= PIP_MAX) return BY_CH[ch].name + ' is already at full power';
    if (pipTotal(p) < pipsAvailable(ship)) { p[ch] = (p[ch] | 0) + 1; return null; }
    var from = null;
    for (var i = 0; i < CHANNELS.length; i++) {
      var c = CHANNELS[i].id;
      if (c === ch || !(p[c] > 0)) continue;
      if (!from || p[c] > p[from]) from = c;
    }
    if (!from) return 'nothing left to take power from';
    p[from] -= 1;
    p[ch] = (p[ch] | 0) + 1;
    return null;
  }

  function balance(ship) {
    init(ship);
    ship.pips = balanced();
    /* A reactor short of eight cannot balance evenly; fit() takes the
     * shortfall a pip at a time in a fixed order, so it is spread rather
     * than starving one channel. */
    fit(ship);
    return ship.pips;
  }

  var BY_CH = {};
  CHANNELS.forEach(function (c) { BY_CH[c.id] = c; });

  function pipF(ship, ch) { return PIP_F[Math.max(0, Math.min(PIP_MAX, pips(ship)[ch]))]; }

  /* ---- what it all does -------------------------------------------------
   * Each is 1 for a whole ship on balanced pips. */
  /* How fast the guns cycle. The weapons pips set this in the first cut;
   * since Astra's numbers they set damage (weaponDamage), and only a hurt
   * weapons system slows the guns — its capacitors charge slowly. */
  function weaponRate(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    return 0.4 + 0.6 * health(ship, 'weapons');
  }
  /* What a shot of yours does to a hull or a shield: the weapons pips. */
  function weaponDamage(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    return pipF(ship, 'wep');
  }
  function shieldRate(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    /* A generator under a fifth regenerates nothing: there is not enough
     * of it left to make a field with. */
    var h = health(ship, 'shields');
    return h < 0.2 ? 0 : h;
  }
  /* "Protection from enemy fire": incoming fire is divided by this while
   * the field is up and the generator can hold one — so at four pips a hit
   * does 1/1.28 of itself, and at none 1/0.72. With the shield down the
   * pips have nothing to push through, and it is 1. */
  function shieldProtect(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    if (!(ship.shield && ship.shieldHp > 0) || health(ship, 'shields') < 0.2) return 1;
    return pipF(ship, 'shd');
  }
  /* The turret's fire control is a subsystem: "turrets get more accurate
   * by up to 28%". The turret never misses a ship (combat.js updateTurret
   * — it is buyable disinterest), so its accuracy is how fast it comes
   * onto a target and how often point defence stops a seeker. */
  function turretAim(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    return pipF(ship, 'sys');
  }
  function thrustMul(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    var e = Math.max(0, Math.min(PIP_MAX, pips(ship).eng));
    return Math.max(THRUST_FLOOR, ENG_THRUST[e] * (0.9 + 0.1 * health(ship, 'drive')));
  }
  function cruiseMul(ship) {
    if (!ship || (!ship.sys && !ship.pips)) return 1;
    var e = Math.max(0, Math.min(PIP_MAX, pips(ship).eng));
    return ENG_CRUISE[e] * (0.3 + 0.7 * health(ship, 'drive'));
  }
  function sysMul(ship) { return pipF(ship, 'sys'); }

  /* Is the shield actually between you and the dust? Fitted, holding a
   * charge, and with a generator alive enough to hold one. */
  function shielded(ship) {
    return !!(ship && ship.shield && ship.shieldHp > 0 && health(ship, 'shields') >= 0.2);
  }

  /* THE EMERGENCY THAT EXCUSES AN UNANNOUNCED ARRIVAL: life support
   * failing. A leak is a failing life support — a punctured scrubber stack
   * or tank is what this system's damage IS — so one test covers both of
   * the things Astra named. */
  function emergency(ship) {
    return !!ship && health(ship, 'lifesupport') < LS_OK;
  }

  /* ---- damage ----------------------------------------------------------- */
  function pick(weights, rnd) {
    var total = 0, k;
    for (k in weights) total += weights[k];
    var x = rnd() * total;
    for (k in weights) { x -= weights[k]; if (x < 0) return k; }
    return 'lifesupport';
  }

  /* Knock a system down; returns { id, name, from, to } for the caller to
   * say. */
  function damage(ship, id, amount) {
    init(ship);
    var from = health(ship, id);
    var to = clamp01(from - Math.max(0, amount));
    ship.sys[id] = to;
    /* A broken reactor can no longer feed what was allocated. */
    if (id === 'reactor') fit(ship);
    return { id: id, name: BY_ID[id] ? BY_ID[id].name : id, from: from, to: to };
  }

  /* Distance flown this frame, unshielded or not. Returns a hit or null. */
  function travel(ship, km, rnd) {
    if (!ship || !(km > 0) || ship.docked || ship.landed) return null;
    if (shielded(ship)) return null;
    rnd = rnd || Math.random;
    var p = 1 - Math.exp(-km * DUST_PER_KM);
    if (!(rnd() < p)) return null;
    var id = pick(DUST_WEIGHT, rnd);
    var hit = damage(ship, id, 0.2 + rnd() * 0.35);
    hit.cause = 'micrometeoroid';
    return hit;
  }

  /* Combat: a hit that came through the hull may take something with it.
   * The harder the hit, the likelier and the worse. `hullMax` scales it,
   * so a big hull shrugs off what guts a courier. */
  function hullDamage(ship, dmg, rnd) {
    if (!ship || !(dmg > 0)) return null;
    rnd = rnd || Math.random;
    var chance = Math.min(0.5, dmg / 25);
    if (!(rnd() < chance)) return null;
    var id = pick(FIGHT_WEIGHT, rnd);
    var frac = dmg / Math.max(40, ship.hullMax || 100);
    var hit = damage(ship, id, Math.min(0.4, 0.05 + frac * 1.5 * (0.6 + 0.8 * rnd())));
    hit.cause = 'combat';
    return hit;
  }

  /* ---- people ----------------------------------------------------------- */
  /* How long each person lasts in bad air, from who they are: the same
   * crewman is always the tough one. 0.7 to 1.3. */
  function toughness(p) {
    var s = String((p && (p.id || p.name)) || '?'), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return 0.7 + 0.6 * ((h >>> 0) / 4294967296);
  }

  /* ---- the per-frame step -----------------------------------------------
   * Air, people, and the repair in hand. Returns { say: [...], deaths: [...],
   * repaired: id|null } for main.js to voice; touches nothing outside the
   * ship. */
  function step(ship, dt, env) {
    var out = { say: [], deaths: [], repaired: null, paxLost: 0 };
    if (!ship || !(dt > 0)) return out;
    init(ship);
    env = env || {};
    var mul = sysMul(ship);

    /* THE AIR. Docked or landed at a port, the port's air is yours: the
     * lock is open and the station breathes for you. */
    var ls = health(ship, 'lifesupport');
    if (ship.docked || env.portAir) {
      ship.air = 1;
    } else if (ls >= LS_OK) {
      ship.air = Math.min(1, ship.air + dt * AIR_RECOVER * mul);
    } else {
      /* More power to subsystems slows the leak: the scrubbers that still
       * work run harder. */
      ship.air = Math.max(0, ship.air - dt * AIR_DRAIN * ((LS_OK - ls) / LS_OK) / mul);
    }

    /* THE PEOPLE. Below BAD_AIR they start to suffer, faster the thinner it
     * gets; above it they recover twice as fast as they went under. The
     * pilot is never on this list: her suit is on the seat's supply. */
    var bad = ship.air < BAD_AIR ? (BAD_AIR - ship.air) / BAD_AIR : 0;
    var crew = ship.crew || [];
    for (var i = crew.length - 1; i >= 0; i--) {
      var p = crew[i];
      if (bad > 0) p.hypoxia = (p.hypoxia || 0) + dt * bad / (HYPOXIA_T * toughness(p));
      else if (p.hypoxia > 0) p.hypoxia = Math.max(0, p.hypoxia - dt * 2 / HYPOXIA_T);
      if (p.hypoxia >= 1) {
        crew.splice(i, 1);
        out.deaths.push(p);
      }
    }
    if ((ship.passengers || 0) > 0) {
      if (bad > 0) ship.paxHypoxia = (ship.paxHypoxia || 0) + dt * bad / HYPOXIA_T;
      else if (ship.paxHypoxia > 0) ship.paxHypoxia = Math.max(0, ship.paxHypoxia - dt * 2 / HYPOXIA_T);
      /* The weakest go first, and then the rest go faster. */
      while (ship.paxHypoxia >= 1 && ship.passengers > 0) {
        ship.passengers -= 1;
        out.paxLost += 1;
        ship.paxHypoxia -= 0.4;
      }
    } else {
      ship.paxHypoxia = 0;
    }

    /* THE REPAIR IN HAND. One system, to the field cap. */
    var job = ship.repairJob;
    if (job && BY_ID[job]) {
      var h = health(ship, job);
      if (h >= FIELD_CAP) {
        ship.repairJob = null;
      } else {
        var hands = Math.min(2, engineers(ship) * 0.5);
        ship.sys[job] = Math.min(FIELD_CAP, h + dt * REPAIR_RATE * mul * (1 + hands));
        if (ship.sys[job] >= FIELD_CAP - 1e-9) {
          ship.sys[job] = FIELD_CAP;
          ship.repairJob = null;
          out.repaired = job;
          if (job === 'reactor') fit(ship);
        }
      }
    }
    return out;
  }

  function engineers(ship) {
    var n = 0, crew = (ship && ship.crew) || [];
    for (var i = 0; i < crew.length; i++) if (crew[i] && crew[i].role === 'engineer') n++;
    return n;
  }

  /* ---- the console ------------------------------------------------------ */
  /* Why this system cannot be field-repaired now, or null. */
  function repairRefusal(ship, id) {
    if (!BY_ID[id]) return 'no such system';
    var h = health(ship, id);
    if (h >= FIELD_CAP - 1e-9) {
      return h >= 0.999 ? BY_ID[id].name + ' needs nothing'
        : BY_ID[id].name + ' is patched as far as a field repair goes — a yard does the rest';
    }
    return null;
  }

  function startRepair(ship, id) {
    var why = repairRefusal(ship, id);
    if (why) return { ok: false, why: why };
    init(ship);
    ship.repairJob = id;
    return { ok: true, eta: repairEta(ship, id) };
  }

  /* Game seconds to the field cap at the current power and crew. */
  function repairEta(ship, id) {
    var h = health(ship, id);
    if (h >= FIELD_CAP) return 0;
    var hands = Math.min(2, engineers(ship) * 0.5);
    return (FIELD_CAP - h) / (REPAIR_RATE * sysMul(ship) * (1 + hands));
  }

  /* ---- the yard --------------------------------------------------------- */
  function yardCost(ship) {
    var c = 0;
    for (var i = 0; i < SYSTEMS.length; i++) {
      c += Math.round((1 - health(ship, SYSTEMS[i].id)) * 100) * YARD_CR_PER_PCT;
    }
    return c;
  }

  function yardRepair(ship) {
    init(ship);
    for (var i = 0; i < SYSTEMS.length; i++) ship.sys[SYSTEMS[i].id] = 1;
    ship.repairJob = null;
    fit(ship);
  }

  /* The worst system, for a HUD line. */
  function worst(ship) {
    var w = null;
    for (var i = 0; i < SYSTEMS.length; i++) {
      var h = health(ship, SYSTEMS[i].id);
      if (!w || h < w.h) w = { id: SYSTEMS[i].id, name: SYSTEMS[i].name, h: h };
    }
    return w;
  }

  var ShipSystems = {
    SYSTEMS: SYSTEMS, BY_ID: BY_ID, CHANNELS: CHANNELS, BY_CH: BY_CH,
    PIPS: PIPS, PIP_MAX: PIP_MAX, PIP_BAL: PIP_BAL, PIP_F: PIP_F,
    LS_OK: LS_OK, BAD_AIR: BAD_AIR, FIELD_CAP: FIELD_CAP, THRUST_FLOOR: THRUST_FLOOR,
    AIR_DRAIN: AIR_DRAIN, HYPOXIA_T: HYPOXIA_T, REPAIR_RATE: REPAIR_RATE,
    DUST_PER_KM: DUST_PER_KM, YARD_CR_PER_PCT: YARD_CR_PER_PCT,
    init: init, health: health, setHealth: setHealth, status: status,
    pips: pips, pipsAvailable: pipsAvailable, push: push, balance: balance, fit: fit,
    weaponRate: weaponRate, weaponDamage: weaponDamage, shieldRate: shieldRate,
    shieldProtect: shieldProtect, turretAim: turretAim, thrustMul: thrustMul,
    cruiseMul: cruiseMul, sysMul: sysMul, shielded: shielded, emergency: emergency,
    damage: damage, travel: travel, hullDamage: hullDamage, toughness: toughness,
    step: step, engineers: engineers,
    repairRefusal: repairRefusal, startRepair: startRepair, repairEta: repairEta,
    yardCost: yardCost, yardRepair: yardRepair, worst: worst
  };
  global.ShipSystems = ShipSystems;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShipSystems;
})(typeof window !== 'undefined' ? window : globalThis);
