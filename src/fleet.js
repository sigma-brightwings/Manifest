/* fleet.js — the ships you own and are not sitting in.
 *
 * Until now "your ship" and "the ship" were the same object, and buying a
 * hull meant losing the one you had: buyHull traded it in and overwrote
 * every field in place. That is a perfectly good career and it is also the
 * reason there has never been anything to COMMAND. You cannot give orders
 * to a ship that stops existing the moment you stand up.
 *
 * So: a fleet is a list of ships that are somewhere. Each entry is a
 * RECORD rather than a live ship — hull, fit, hold, and the port it is
 * sitting at — because a parked ship is not being flown and does not want
 * a position, a velocity or an integrator. It is a row in a harbour
 * master's book. It becomes a live ship again when somebody climbs into
 * it, and that conversion is the only place the two shapes meet.
 *
 * THE SHIP YOU ARE FLYING IS NOT IN THE LIST. It is G.ship, as it has
 * always been, and every screen that reads G.ship carries on working. The
 * list is what is NOT under your hands, which is exactly the set the word
 * "fleet" is for and exactly the set that can be given an order.
 *
 * Nothing in here flies anything. Orders come next; this is the harbour.
 */
(function (global) {
  'use strict';

  /* What a parked ship remembers. Deliberately small: everything here is
   * either something the player chose (the hull, the fit, the name) or
   * something they paid for (the hold, the tanks). A parked ship has no
   * heat, no shield charge and no damage timer, because none of those mean
   * anything to a hull sitting on a clamp. */
  /* PARKED, HER WINGS STOWED OR AS SHE WAS LEFT (2026-12-25). A hull that
   * can fold her wings (ShipDeck.wingHow: the Heron Heavy Shuttle, Enforcer,
   * Syndicate Heavy and Corsair Runner) folds them once she is laid up, at a
   * station's berths or on a Carrier's, unless her pilot has switched that
   * off for her (Sim.toggleWingStow, F5). A Carrier's berth used to draw her
   * folded whatever her record said, so taking her back could give her open
   * wings with no fold between. Now the record decides and every berth draws
   * what it says: stowed, she is folded and comes back folded until Shift+Y
   * opens her; left open, she is open wherever she stands, except on a
   * Carrier's berth too narrow for her that way: there she folds to fit,
   * and her record is folded with her (render.js berthCraft).
   * `wingStow` on the record is hers, as on the ship: false is off, absent
   * (any older save) is on. A hull whose wings are fixed is untouched. */
  function foldsWings(hullId) {
    var SD = global.ShipDeck;
    return !!(SD && SD.wingHow && SD.wingHow(hullId));
  }
  function wingsStowed(rec) {
    return !!(rec && (rec.wingsFolded || (foldsWings(rec.hullId) && rec.wingStow !== false)));
  }

  function record(ship, portId, name) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[ship.hullId || 'talon'] : null;
    var cargo = {};
    for (var k in (ship.cargo || {})) if (ship.cargo[k] > 0) cargo[k] = ship.cargo[k];
    var fit = {};
    for (var f in (ship.fit || {})) if (ship.fit[f]) fit[f] = ship.fit[f];
    return {
      id: 'fs' + Math.round((global.Game ? global.Game.t : 0) * 1000) + '-' +
          (ship.hullId || 'talon') + '-' + Object.keys(fit).length,
      hullId: ship.hullId || 'talon',
      name: name || ship.shipName || (hull ? hull.name : 'ship'),
      reg: ship.reg || null,
      /* The birth mark travels with the hull, so a ship you come back to
       * has the bridge you learned. */
      bornId: ship.bornId || null,
      /* And her paint (shipyards, 2026-10-19). */
      paint: ship.paint || null,
      /* And whose colours a Crawler wears (combat.js liveryRefusal). */
      livery: ship.livery || null,
      liveryFaction: ship.liveryFaction || null,
      /* And the cockpit fit she was bought or refitted with (2026-11-21). */
      cockpitLook: ship.cockpitLook | 0,
      /* And her wings: stowed if she folds them and her pilot leaves that
       * on, otherwise as she was left (wingsStowed above). */
      wingsFolded: !!ship.wingsFolded || (foldsWings(ship.hullId || 'talon') && ship.wingStow !== false),
      wingStow: ship.wingStow !== false,
      /* And what her cargo cost (Economy.costBuy): the hold goes with her. */
      cargoCost: ship.cargoCost ? JSON.parse(JSON.stringify(ship.cargoCost)) : null,
      /* A Crawler's craft bay loadout goes with her (construction.js). */
      craftBay: ship.craftBay || null,
      /* And the hardpoints cut out of her hold (combat.js HOLD INTO A
       * HARDPOINT): they are part of her frame, and her fit is keyed to them. */
      conv: ship.conv ? JSON.parse(JSON.stringify(ship.conv)) : null,
      fit: fit,
      cargo: cargo,
      fuel: ship.fuel, thrusterFuel: ship.thrusterFuel,
      /* Her milfuel tank goes with her (2026-11-09, Slip.milFuelCap). */
      milFuel: ship.milFuel || 0,
      hullHp: ship.hullHp,
      /* And her scars (scars.js, 2026-12-21): they last until a yard
       * repairs her, wherever she is parked. */
      scars: global.Scars ? global.Scars.pack(ship) : null,
      /* And the state of her systems (systems.js), so a ship you park
       * damaged is damaged when you come back to her. */
      sys: ship.sys ? JSON.parse(JSON.stringify(ship.sys)) : null,
      /* And where aboard that damage is (faults.js, 2026-12-30), so the
       * hole is in the same corridor when you come back to her. Additive:
       * a record without it reads as none, and she is given one fault for
       * each damaged system the first frame you fly her. */
      faults: global.Faults ? global.Faults.pack(ship) : null,
      port: portId || null,
      /* THE PEOPLE STAY WITH THE SHIP. They signed on to a hull, not to a
       * pilot, and a captain who buys a second ship and walks away should
       * not find the deck he left behind stripped of its crew — that was
       * this function's first bug: `crew: []`, which quietly dismissed
       * everybody aboard the moment you kept her. A pilot left aboard is
       * also the whole precondition for giving her an order. */
      crew: (ship.crew || []).slice(),
      /* People riding in her berths under a contract — see
       * Missions.loadOnto. A ship you park keeps whoever was aboard. */
      passengers: ship.passengers || 0,
      /* Paid up to. Null means "has not started yet" and is filled in by
       * park(), so an old save with no such field is not handed a century
       * of back rent the first time its owner docks. */
      berthTo: null,
      wagesTo: null,
      arrears: 0
    };
  }

  function list(G) { return (G && G.fleet) || []; }

  function add(G, rec) {
    if (!G.fleet) G.fleet = [];
    G.fleet.push(rec);
    return rec;
  }

  /* Park the ship the player is currently flying, as a record, at a port.
   * Used when they buy a new hull and keep the old one. */
  /* Whose clamp this is. Read at the moment she is parked or arrives,
   * because settle() is handed no system and a hull can be laid up four
   * systems from where you are standing (Missions.patronage, 2026-11-10). */
  function flagOf(sys, portId) {
    var p = sys && sys.byId ? sys.byId[portId] : null;
    return (p && p.faction) || null;
  }

  function berthPatron(G, rec, cr) {
    var M = global.Missions;
    if (!M || !M.patronage || !(cr > 0) || !rec.portFaction) return;
    M.patronage(G, rec.portFaction, cr, 'berth');
  }

  function park(G, ship, portId, name) {
    var rec = record(ship, portId, name);
    rec.portFaction = flagOf(G.sys, portId);
    rec.berthTo = rec.wagesTo = G.t || 0;
    /* WHICH STAR (2026-12-20, the FTL radio). Port ids are per system, so
     * a record that names only its port cannot be called, or ordered, from
     * anywhere else. The yard's two park sites already stamped this after
     * the fact (combat.js); doing it here means no caller can forget. An
     * older save's ships are filled in on load (Radio.fillStars). */
    if (G.here) { rec.star = G.here.id; rec.starName = G.here.name || null; }
    return add(G, rec);
  }

  /* OFF A BERTH (2026-12-23, wing.js). A ship flying on your wing, or left
   * in orbit when the flying stopped, is at no port; but `rec.port` still
   * names her last one, so that a build without wing.js reads her as
   * berthed there. Everything in THIS build that takes `rec.port` to mean
   * "she is on that clamp" asks here first: the yard, the hangar, the
   * berth board, the contract desk, taking command. Plain data, so it
   * needs no Wing to answer. */
  function offBerth(rec) {
    return !!(rec && (rec.orbit || (rec.follow && rec.follow.live)));
  }
  /* The body a leg of hers starts from: the world she orbits, or her port. */
  function homeBody(rec) { return rec.orbit ? rec.orbit.body : rec.port; }

  function at(G, portId) {
    return list(G).filter(function (r) { return r.port === portId && !offBerth(r); });
  }

  function byId(G, id) {
    var l = list(G);
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }

  /* A SHIP TRADING ON YOUR ACCOUNT HANDS BACK WHAT SHE HOLDS FIRST
   * (2026-12-28, fleettrade.js). She is carrying your stake, and a ship
   * that left the fleet with it aboard would take it with her. The hook
   * is here and not at the callers because there are six of them (sold
   * at the yard, taken as your own, boarded, lost in a wing fight, handed
   * to a partner, foreclosed) and every test that removes a ship calls
   * this directly: one line here cannot be forgotten by a seventh. */
  function remove(G, id) {
    if (!G.fleet) return null;
    for (var i = 0; i < G.fleet.length; i++) {
      if (G.fleet[i].id === id) {
        var rec = G.fleet[i];
        if (global.FleetTrade && rec.merchant) global.FleetTrade.endFor(G, rec, (G && G.t) || 0, 'she left your fleet');
        return G.fleet.splice(i, 1)[0];
      }
    }
    return null;
  }

  /* What a parked ship is worth if you sell it where it stands. The same
   * seven tenths the yard gives on a trade-in, so the two ways of getting
   * rid of a hull agree — a player who works out that one is better than
   * the other has found a bug, not a strategy. */
  var RESALE = 0.7;
  function resale(rec) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    if (!hull) return 0;
    var v = Math.round(hull.price * RESALE);
    /* Fitted gear comes back at the same fraction, because it is part of
     * what is being sold and leaving it out would make a fitted ship worth
     * the same as a bare one. */
    for (var k in (rec.fit || {})) {
      var it = C.EQUIPMENT[rec.fit[k]];
      if (it && it.price) v += Math.round(it.price * RESALE);
    }
    return v;
  }

  /* ---- what leaving her there costs -------------------------------------
   *
   * Astra, asked whether a parked hull should cost anything to keep: it
   * does, but only a modest charge every week, not every day. The charge is
   * no more than a full fuel tank of that ship, or 1500 cr, whichever is
   * less.
   *
   * So: WEEKLY, and priced off the one number in the game that already
   * scales with the size of a hull and means something to a player who has
   * ever bought fuel — what it costs to fill her. A Peregrine's forty-five
   * tonnes is a bigger berth than a Dart's twenty-seven, and the fee says
   * so without anybody writing a table of berth sizes.
   *
   * THE REFERENCE PRICE, NOT THE LOCAL ONE. Hydrogen costs what the port
   * charges, and refuelling uses exactly that — but a berth bill has to be
   * quotable for a ship six jumps away, and asking what hydrogen costs
   * there means generating a whole star system to price a clamp. The
   * commodity's base price is the same everywhere and is already the one
   * copy of that number.
   *
   * The cap bites for every hull but the Dart, which is not a mistake in
   * the arithmetic: 1500 is where Astra put the ceiling and most tanks are
   * bigger than it. */
  var BERTH_WEEK = 7 * 86400;
  var BERTH_CAP = 1500;
  function berthFee(rec) {
    var C = global.Combat, Eco = global.Economy;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var fuel = Eco && Eco.BY_ID ? Eco.BY_ID[Eco.FUEL_ID] : null;
    if (!hull || !fuel) return 0;
    return Math.min(BERTH_CAP, Math.round(hull.fuelCap * fuel.base));
  }

  /* Whole weeks only, remainder carried — the same reasoning as the
   * payroll: docking twice on a Tuesday is one week's rent, not two. */
  function berthDue(rec, t) {
    /* Off a berth there is no clamp to pay for, and the clock runs on so
     * the weeks away are never billed when she next takes one (wing.js).
     * A following ship still ON her clamp pays for it like any other. */
    if (offBerth(rec)) return { weeks: 0, cr: 0, berthTo: t };
    var from = (rec.berthTo == null) ? t : rec.berthTo;
    var weeks = Math.floor((t - from) / BERTH_WEEK);
    if (!(weeks > 0)) return { weeks: 0, cr: 0, berthTo: from };
    return { weeks: weeks, cr: berthFee(rec) * weeks,
             berthTo: from + weeks * BERTH_WEEK };
  }

  /* ---- settling up -------------------------------------------------------
   *
   * Wages and berthing, taken off their clocks. Called at a desk — docking,
   * in main.js — and returning the lines to be read out rather than saying
   * anything itself, so the whole bill can be tested without a screen.
   *
   * THE DECK UNDER YOUR HANDS IS IN THE BILL, even though it is not in the
   * list, because a payroll you could dodge by staying in the pilot's seat
   * would be a payroll nobody ever paid. Her berth is not: you are standing
   * on that clamp with the engines warm, and a port charges for storage,
   * not for visiting.
   *
   * SETTLED, NOT SIMULATED. Nothing ticks. Every clock is a "paid up to"
   * timestamp and the bill is the arithmetic between it and now — the same
   * rails doctrine the markets and the traffic run on, so the answer does
   * not depend on how many frames went past, whether the game was running
   * at 1x or 100,000x, or whether the player was in this system at all.
   * Whole days for wages, whole weeks for berthing, remainders carried.
   *
   * ORDER MATTERS AND IT IS PEOPLE FIRST. A captain who cannot cover
   * everything pays the deck under his own feet, then the decks he left
   * behind, then the harbour master. A crew that is not paid keeps working
   * for up to a week on credit (Astra, 2026-09-21: "crew will work for up
   * to the end of one week, after that without payment, they're done") and
   * walks off once the oldest unpaid day is more than a week old; a clamp
   * that goes unpaid runs up arrears, and when the
   * arrears pass what the hull is worth the harbour master sells her
   * against the debt. That is the only rule here that can take a ship away,
   * and on a Talon it takes fifteen unpaid weeks to do it — which is a
   * dozen ledger lines of warning first.
   */
  /* ---- a week's grace on the payroll --------------------------------------
   *
   * Pays as many whole days as the purse covers, OLDEST FIRST, and leaves
   * the clock on the first day nobody was paid for. So the grace is
   * measured from the right place: a captain who can cover four days of
   * ten has bought four days, and the crew's week of patience starts from
   * the end of what was actually paid, not from the last time he docked.
   *
   * Back pay is still owed while they wait — the clock does not move past
   * an unpaid day — so a captain who comes good on day six pays all six.
   * Past the week they go, and what they were owed goes with them: the
   * clock restarts at `t`, so the next hand signed on does not inherit it.
   *
   * Settled at a desk like everything else here, so a crew whose week ran
   * out in deep space is found gone at the next dock rather than stepping
   * out of an airlock in transit. */
  var WAGE_GRACE = 7 * 86400;

  function payCrew(Crew, crew, from, t, credits) {
    var DAY = Crew.WAGE_DAY;
    var days = Math.floor(((t - from) || 0) / DAY);
    if (!(days > 0)) return { cr: 0, days: 0, paidTo: from, unpaid: 0, gone: false };
    var perDay = 0, list = crew || [];
    for (var i = 0; i < list.length; i++) perDay += Crew.dailyWage(list[i]);
    if (!(perDay > 0)) return { cr: 0, days: 0, paidTo: from + days * DAY, unpaid: 0, gone: false };
    var can = Math.min(days, Math.floor(Math.max(0, credits) / perDay));
    var paidTo = from + can * DAY;
    /* Whole unpaid days, so "the end of one week" is the end of day seven:
     * seven days on credit are worked, the eighth is not. */
    var gone = (days - can) * DAY > WAGE_GRACE;
    return {
      cr: Math.round(perDay * can), days: can,
      paidTo: gone ? t : paidTo,
      unpaid: days - can,
      gone: gone
    };
  }

  /* WAGES TO AN INSTANT, FOR PEOPLE WHO ARE NOT AT A DESK (2026-12-28,
   * shippod.js). The crew of a ship of yours that was lost are paid to the
   * moment she was lost, again to the moment you take them out of her pod,
   * or to the day a tender lands them, so nobody joins your books or a
   * port's hiring list owed or overpaid. It is payCrew, charged to your
   * credits: whole days, as all pay is, and as many of them as you can
   * cover. The week of grace is a desk's business and is not judged here:
   * people in a pod cannot walk out. Answers what was paid and the day
   * they are now paid to. */
  function settleWages(G, crew, from, t) {
    var Crew = global.Crew, s = G && G.ship;
    if (!Crew || !s) return { cr: 0, days: 0, paidTo: from, unpaid: 0 };
    if (from === undefined || from === null) from = t;
    var pay = payCrew(Crew, crew || [], from, t, s.credits || 0);
    if (pay.cr > 0) s.credits -= pay.cr;
    return { cr: pay.cr, days: pay.days, paidTo: from + pay.days * Crew.WAGE_DAY, unpaid: pay.unpaid };
  }

  function graceLeft(unpaidDays) {
    var left = 7 - unpaidDays;
    return left <= 0 ? 'their week is up — they walk at the next desk'
         : left + (left === 1 ? ' day' : ' days') + ' before they walk';
  }

  function settle(G, t) {
    var Crew = global.Crew;
    var s = G.ship, lines = [];
    if (!Crew || !s) return lines;

    /* A career from before any of this — or one that has just started —
     * begins paid up rather than a decade in arrears. */
    if (s.wagesTo == null) s.wagesTo = t;

    /* What your working ships have earned comes in BEFORE the wages go
     * out, wherever they are working: the same order a desk would use. */
    lines = lines.concat(bookAllWork(G, t));
    /* And the trading firms' runs, everywhere, up to now (tradingfirm.js). */
    if (global.TradingFirm) lines = lines.concat(global.TradingFirm.book(G, t));

    /* WHO IS AT THEIR POST, not who is on the books (2026-11-22). A
     * hand adrift on a beacon stays on the roster deliberately - the
     * ship screen has to show her - but she is not working, and
     * crew.js says what a wage is for in its own words: "a wage that
     * runs while they are aboard". Measured before the change: Ada
     * Vance, adrift, was drawing 68 cr/day. */
    var aboard = Crew.present ? Crew.present(s) : Crew.aboard(s);
    var mine = payCrew(Crew, aboard, s.wagesTo, t, s.credits);
    s.wagesTo = mine.paidTo;
    if (mine.cr > 0) {
      s.credits -= mine.cr;
      lines.push('Wages ' + mine.cr + ' cr  ·  ' + mine.days + ' d, ' +
                 aboard.length + ' aboard');
    }
    if (mine.gone) {
      lines.push('A WEEK WITHOUT PAY — your crew take their kit and go');
      /* Whoever is down at an outpost was not at the desk to walk out, and
       * has nowhere to walk to (2026-12-13). */
      if (Crew && Crew.released) Crew.released(G, s.crew);
      s.crew = (s.crew || []).filter(function (p) { return p && p.out === 'outpost'; });
    } else if (mine.unpaid > 0) {
      lines.push('PAYROLL SHORT — ' + mine.unpaid + ' d unpaid, ' + graceLeft(mine.unpaid));
    }

    var fleet = list(G).slice();
    for (var i = 0; i < fleet.length; i++) {
      var rec = fleet[i];
      if (rec.wagesTo == null) rec.wagesTo = t;
      if (rec.berthTo == null) rec.berthTo = t;

      /* ON A TRADING HOUSE'S BOOK (tradingfirm.js): from the hour she was
       * handed over her wages and her berths are the house's running costs,
       * paid out of its account. You owe what fell due before that hour,
       * and nothing after, until she stands down (release() sets her clocks
       * to that instant). */
      if (rec.trade) {
        var upto = Math.min(t, rec.trade.since != null ? rec.trade.since : t);
        var pre = payCrew(Crew, rec.crew || [], rec.wagesTo, upto, s.credits);
        if (pre.cr > 0) { s.credits -= pre.cr; lines.push('Wages ' + pre.cr + ' cr  ·  ' + rec.name); }
        rec.wagesTo = Math.max(rec.wagesTo, upto);
        var preB = berthDue(rec, upto);
        rec.berthTo = Math.max(rec.berthTo, upto);
        if (preB.cr > 0) {
          if (s.credits >= preB.cr) { s.credits -= preB.cr; berthPatron(G, rec, preB.cr); lines.push('Berth ' + preB.cr + ' cr  ·  ' + rec.name); }
          else rec.arrears = (rec.arrears || 0) + preB.cr;
        }
        continue;
      }

      var pay = payCrew(Crew, rec.crew || [], rec.wagesTo, t, s.credits);
      var oldest = rec.wagesTo + pay.days * Crew.WAGE_DAY;
      rec.wagesTo = pay.paidTo;
      if (pay.cr > 0) {
        s.credits -= pay.cr;
        lines.push('Wages ' + pay.cr + ' cr  ·  ' + rec.name);
      }
      /* Nobody walks off into vacuum: on station (or on the way to it) her
       * crew leave when she can be put in somewhere. Over a system with no
       * port they stay, and what they are owed stands. */
      /* The same off a berth by Follow me or Hold (wing.js, 2026-12-25): in
       * orbit or on your wing there is no quay to step onto either, and a
       * ship left crewless in orbit could never be ordered in again. */
      var stuck = pay.gone && (offBerth(rec) || (rec.order && rec.order.kind === 'come' &&
                  !(onStation(rec) && putIn(G, rec, sysOfRec(G, rec, G.sys), t))));
      if (stuck) {
        rec.wagesTo = oldest;
        lines.push(rec.name + "'s crew are a week unpaid and will leave her at the first port");
      } else if (pay.gone) {
        lines.push(rec.name + "'s crew went a week unpaid and left her");
        radioNote(G, rec, 'crewLeft', null, t);
        if (Crew && Crew.released) Crew.released(G, rec.crew);
        rec.crew = (rec.crew || []).filter(function (p) { return p && p.out === 'outpost'; });
      } else if (pay.unpaid > 0) {
        lines.push(rec.name + ' payroll short — ' + pay.unpaid + ' d unpaid, ' +
                   graceLeft(pay.unpaid));
      }

      /* A ship under way is not on anybody's clamp. Her berth clock is
       * restarted by tick() when she arrives — see the arrival rule. */
      if (rec.order) continue;
      /* A working ship is in and out of her port on the timetable; the
       * turnaround is part of the job, not storage. Her berth clock
       * restarts from the arrival that ends the work. */
      if (rec.work) continue;
      /* A ship trading on your account (2026-12-28, fleettrade.js) pays
       * her berth by the stop and by the waiting day, out of the stake
       * she holds, as the trading house's run costs charge it. Billing
       * her the weekly berth as well would charge the same clamp twice;
       * and passing her here also keeps her out of arrears and out of a
       * foreclosure while your money is aboard. Her wages, above, are
       * yours to pay as before. Her berth clock resumes when the order
       * ends, holding what it held when the order was given, so what
       * fell due before it is still billed here afterwards
       * (FleetTrade.endFor, berthResume; 2026-12-29). */
      if (rec.merchant) continue;

      var berth = berthDue(rec, t);
      rec.berthTo = berth.berthTo;
      var owe = (rec.arrears || 0) + berth.cr;
      if (owe <= 0) continue;
      if (s.credits >= owe) {
        s.credits -= owe;
        berthPatron(G, rec, owe);
        rec.arrears = 0;
        lines.push('Berth ' + owe + ' cr  ·  ' + rec.name + ' at ' +
                   (rec.portName || 'her clamp'));
      } else {
        rec.arrears = owe;
        var worth = resale(rec);
        if (owe > worth) {
          /* Sold against the debt, and the debt was larger than the hull,
           * so there is nothing to hand back. A sale that paid out would
           * make abandoning a ship you cannot afford a way of cashing her
           * in — which is the opposite of what a foreclosure is. */
          if (Crew && Crew.released) Crew.released(G, rec.crew);
          remove(G, rec.id);
          lines.push((rec.portName || 'The harbour') + ' sold the ' + rec.name +
                     ' against ' + owe + ' cr of unpaid berthing');
          radioNote(G, rec, 'sold', { owed: owe }, t);
        } else {
          lines.push(rec.name + ' owes ' + owe + ' cr in berthing  ·  ' +
                     (worth - owe) + ' cr of hull left to cover it');
        }
      }
    }
    return lines;
  }

  /* ---- standing orders ---------------------------------------------------
   *
   * "A pilot aboard a parked ship, told where to go."
   *
   * AN ORDERED SHIP IS A TIMETABLE ENTRY, NOT AN AGENT. The whole of the
   * rest of the traffic in this game is a pure function of the clock —
   * depart here, cross, sit there — and a ship of yours under way is the
   * same thing with your name on it. So an order is a route: built with
   * the arithmetic buildTraffic uses, pushed into the same `sys.traffic`
   * list, drawn by the same renderer, heard on the same channel, and
   * counted against the same berths. She flies whether or not you are in
   * the system, at any warp, across a save and back, and arrives at the
   * instant the arithmetic says — because there is nothing to integrate
   * and therefore nothing to drift. The alternative, a little steered
   * agent per ship, would need saving, catching up after a jump, and its
   * own answer to "where is she" every time the clock skipped; a timetable
   * needs none of that.
   *
   * The one thing a trade route does that an order does not is COME BACK.
   * A route is a loop; an order is a leg. `oneWay` on the route tells
   * Sim.trafficState to hold her at the far end rather than turn her
   * round, and `tick` closes the order when the leg is done: the record's
   * port becomes the destination, the route comes out of the list, and
   * she is a parked ship again — pilot aboard, ready for the next one.
   *
   * IN-SYSTEM ONLY, for now. A leg between two ports of one star is the
   * shape every other route already has. A jump is a different object — a
   * corridor, a tank of hydrogen, two star systems — and belongs to its
   * own piece of work.
   */

  /* A hull trading for a firm (tradingfirm.js) is on the firm's book, not
   * yours to send: the refusal names the firm, so the row says who to ask. */
  /* A ship trading on YOUR account (fleettrade.js, 2026-12-28) is refused
   * the same way and through the same door, so every caller that tests
   * `rec.trade || rec.merchant` gets the right sentence from one place:
   * hers names no firm, since there is none to ask. The literal is the
   * fallback for a harness that has not loaded the module. */
  function tradeWhy(G, rec) {
    if (rec && rec.merchant) return (global.FleetTrade && global.FleetTrade.BUSY) || 'she is trading on your account - stand her down first';
    var TF = global.TradingFirm, c = TF && TF.contractFor ? TF.contractFor(G, rec) : null;
    return 'she trades for ' + (c ? c.firmShort : 'a firm') + ' - stand her down first';
  }

  /* How long the route says she sits alongside at the far end. Not a
   * layover in the trade sense — the order closes the moment the cruise
   * ends — but trafficState needs a moored phase to hold her in, and a
   * route with a zero layover has none. */
  var ORDER_PARK = 3600;

  /* What a hired pilot flies her at, as a fraction of what the torch could
   * give. The civilian classes in SHIP_CLASSES run at a few m/s² and that
   * is the rhythm the traffic has; a Talon's torch at full stop is twenty
   * times that, and a courier of yours crossing a system in a tenth the
   * time of everything else on the scope would read as a bug. So the pilot
   * flies a timetable — and a better pilot flies a faster one, which is
   * the first thing the rating on that card has ever bought you. */
  var ORDER_THROTTLE_BASE = 0.15, ORDER_THROTTLE_PER_RATING = 0.05;

  function pilotOf(rec) {
    var Crew = global.Crew;
    return Crew ? Crew.best(rec, 'pilot') : null;
  }

  /* What she weighs as she sits: hull, gear, hold and tanks. */
  function massOf(rec) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var m = hull ? hull.dryMass : 40;
    for (var k in (rec.fit || {})) {
      var it = C && C.EQUIPMENT ? C.EQUIPMENT[rec.fit[k]] : null;
      if (it && it.mass) m += it.mass;
    }
    for (var c in (rec.cargo || {})) m += rec.cargo[c];
    m += (rec.fuel || 0) + (rec.thrusterFuel || 0);
    return Math.max(1, m);
  }

  /* What she can carry: the hold and the berths, read off the hull and the
   * fit the same way Combat.refit derives them for a live ship — a hab
   * unit trades hold for seats. A record has no live ship to read these
   * off, so this is the one other place the rule is written. */
  function capacityOf(rec) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var seats = 0, holdCost = 0;
    for (var k in (rec.fit || {})) {
      var it = C && C.EQUIPMENT ? C.EQUIPMENT[rec.fit[k]] : null;
      if (!it || it.kind !== 'hab') continue;
      seats += it.seats || 0;
      holdCost += it.hold || 0;
    }
    var used = 0;
    for (var c in (rec.cargo || {})) used += rec.cargo[c];
    return { cargoCap: Math.max(0, (hull ? hull.cargoCap : 0) - holdCost),
             holdUsed: used, seats: seats, passengers: rec.passengers || 0 };
  }

  /* km/s², to match SHIP_CLASSES — the timetable is built in those units. */
  function orderAccel(rec) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var kN = hull ? hull.thrustKN : 2000;
    var p = pilotOf(rec);
    var throttle = ORDER_THROTTLE_BASE + ORDER_THROTTLE_PER_RATING * (p ? p.rating : 1);
    return (kN / massOf(rec)) / 1000 * throttle;
  }

  /* Can she be sent from where she is to `destId`, and if not, why not —
   * in words, because a greyed row that will not say what is wrong is
   * indistinguishable from a bug. */
  /* `remote` (2026-12-20): the order came by FTL radio (radio.js). The spec:
   * "the orders the fleet already takes, sent from anywhere." It lifts the
   * one refusal that is about where YOU are and no other; `sys` must then
   * be her system, not yours. */
  function canOrder(G, rec, sys, destId, remote) {
    if (!rec) return { ok: false, why: 'no such ship' };
    if (rec.order && !onStation(rec)) return { ok: false, why: 'she is already under way' };
    /* One order at a time: Follow me is ended by Hold, not overwritten by
     * a port (wing.js, 2026-12-23). */
    if (rec.follow) return { ok: false, why: 'she is following you - tell her to hold first' };
    if (rec.work) return { ok: false, why: 'she is working ' + rec.work.siteName + ' - recall her first' };
    /* ...or on your own account (2026-12-28): the same refusal. */
    if (rec.trade || rec.merchant) return { ok: false, why: tradeWhy(G, rec) };
    if (!pilotOf(rec)) return { ok: false, why: 'nobody aboard can helm her' };
    if (!remote && rec.star && G && G.here && rec.star !== G.here.id) {
      return { ok: false, why: 'she is at ' + (rec.starName || 'another star') };
    }
    if (!sys || !sys.byId || !sys.byId[originId(rec)]) {
      return { ok: false, why: 'her clamp is not in this system' };
    }
    if (!sys.byId[destId]) return { ok: false, why: 'no such port here' };
    /* In orbit she is at no port, her last one included: sending her back
     * in is an order like any other. */
    if (destId === rec.port && !rec.orbit) return { ok: false, why: 'she is already there' };
    if (!(rec.thrusterFuel > 0)) return { ok: false, why: 'no reaction mass in her tanks' };
    /* THE HARBOUR HOLDS A HULL IN ARREARS. The clamp is the only leverage
     * the harbour master has, and a ship that could fly off owing rent is
     * a ship nobody ever pays rent on. */
    if (rec.arrears > 0) {
      return { ok: false, why: 'the harbour will not release her — ' + rec.arrears + ' cr owed' };
    }
    return { ok: true };
  }

  /* The leg, priced the way buildTraffic prices one: a nominal distance
   * about the two ports' common parent and a constant-acceleration
   * crossing, t = 2·sqrt(d/a). The same arithmetic on purpose — a ship of
   * yours and a freighter on the same run should quote the same kind of
   * number, and trafficState's eased interpolation reproduces exactly this
   * accel/flip/decel shape. */
  /* ---- and what it burns ---------------------------------------------
   * The player's own drive spends reaction mass at thrustKN / (Isp · g0)
   * tonnes a second at full stop (Sim.fuelBurn), and hers is the same
   * drive. The question is for how long.
   *
   * NOT FOR THE WHOLE CROSSING. The timetable's flip-and-burn is the
   * SCHEDULE every ship in the sky shares — the shape the traffic arc has
   * and the time it quotes — but it is not a burn profile: priced as one,
   * a Talon's sixteen tonnes could not cover a hundred-hour leg at any
   * throttle, and the first draft of this either refused half the outer
   * ports in a big system or crawled to them over months. Nobody flies a
   * system that way, the player least of all: thrusterEndurance gives a
   * Talon seven hours of full burn, and a pilot crosses a system by
   * burning out, coasting for days, and burning in. So the leg is charged
   * as that — a burn out and a burn in, each up to ORDER_BURN_LEG at the
   * pilot's throttle, and the coast between them for nothing. A local hop
   * shorter than the two burns is charged for exactly its own length.
   *
   * What that buys: reaction mass is SPENT rather than merely checked, a
   * tank is good for a couple of dozen legs rather than one, and the
   * refusal is "needs N t, she has M" — which is the one a captain can do
   * something about, by refuelling her before she goes. */
  var ORDER_BURN_LEG = 1800;                        // s, out and again in
  var G0 = 9.80665;

  function burnRate(rec) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var kN = hull ? hull.thrustKN : 2000;
    var isp = (hull && hull.thrusterIsp) || 450000;
    return kN / (isp * G0);                          // t/s at full stop
  }

  function planLeg(rec, sys, destId) {
    var Gen = global.Gen;
    var A = sys.byId[originId(rec)], B = sys.byId[destId];
    var parent = Gen.commonParent(A, B, sys);
    /* From station she may be in orbit round the very world the port
     * belongs to: then that world is the common parent, and her distance
     * from it is her orbit's, not the world's own distance from its star. */
    var local = A.parentBody === B.parentBody || A === parent;
    var ra = aboutR(A, stationR(rec), parent, sys), rb = Gen.radiusAbout(B, parent, sys);
    var dist = local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45)
                     : Math.sqrt(ra * ra + rb * rb);
    /* FROM AN ORBIT (2026-12-23, wing.js). Two shapes the port-to-port
     * arithmetic above has no answer for, because in both the origin is
     * not a body going round the common parent:
     *  - she orbits the very world the port belongs to. The world IS the
     *    parent, and radiusAbout would hand back the world's own orbit of
     *    its star: a hop of a few thousand km priced at an astronomical
     *    unit. Her radius is her orbit's;
     *  - she lies off the port she is being sent into. A and B are one
     *    body, and the hop is her offing.
     * Both are local. The route this makes is drawn from the centre of the
     * body she orbits, since a route's ends are bodies; nobody is near
     * enough to see that until stage 4 flies a leg from where she is. */
    var W = global.Wing;
    if (rec.orbit && W && W.orbitRadiusKm) {
      if (A === B) {
        local = true; parent = A.parentBody || sys.root;
        dist = W.orbitRadiusKm(A);
      } else if (A === parent) {
        local = true;
        ra = W.orbitRadiusKm(A);
        dist = Math.max(Math.abs(ra - rb), (ra + rb) * 0.45);
      }
    }
    var lt = legTimes(rec, dist);
    return { from: A.id, to: B.id, toName: B.name, parentId: parent.id,
             local: local, distance: dist, accel: lt.accel, cruise: lt.cruise,
             fuel: lt.fuel, burning: lt.burning };
  }

  /* The crossing and its burn for a distance, at this pilot's throttle.
   * Shared by an ordinary leg and a work order's leg to a giant, so the
   * two can never quote different arithmetic for the same distance. */
  function legTimes(rec, dist) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var full = ((hull ? hull.thrustKN : 2000) / massOf(rec)) / 1000;   // km/s² at the stop
    var accel = orderAccel(rec), throttle = accel / full;
    var cruise = 2 * Math.sqrt(dist / accel);
    cruise = Math.max(600, Math.min(cruise, 90 * 86400));
    var burning = Math.min(cruise, 2 * ORDER_BURN_LEG);
    var fuel = burnRate(rec) * throttle * burning;
    return { accel: accel, cruise: cruise, fuel: fuel, burning: burning };
  }

  /* Quote without committing — the fleet page prints the crossing time
   * beside each destination so the choice is made with a number. */
  function quote(G, rec, sys, destId) {
    var can = canOrder(G, rec, sys, destId);
    if (!can.ok) return can;
    var leg = planLeg(rec, sys, destId);
    leg.ok = leg.fuel <= (rec.thrusterFuel || 0) + 1e-9;
    if (!leg.ok) leg.why = 'needs ' + leg.fuel.toFixed(1) + ' t of reaction mass, she has ' +
                           (rec.thrusterFuel || 0).toFixed(1) + ' t';
    return leg;
  }

  function order(G, rec, sys, destId, t, remote) {
    var can = canOrder(G, rec, sys, destId, remote);
    if (!can.ok) return can;
    var leg = planLeg(rec, sys, destId);
    if (leg.fuel > (rec.thrusterFuel || 0) + 1e-9) {
      return { ok: false, why: 'needs ' + leg.fuel.toFixed(1) + ' t of reaction mass, she has ' +
                                (rec.thrusterFuel || 0).toFixed(1) + ' t' };
    }
    leg.t0 = t;
    /* Leaving station, the leg is drawn from where she lies, not from the
     * middle of the world she lies over. */
    if (onStation(rec)) leg.meetFrom = rec.order.meet;
    /* Spent at the clamp, not along the way: the leg is a fixed arc and
     * its cost is known before she leaves. */
    rec.thrusterFuel = Math.max(0, (rec.thrusterFuel || 0) - leg.fuel);
    rec.order = leg;
    delete ROUTES[rec.id];
    syncRoutes(G, sys);
    return { ok: true, order: leg, arriveAt: t + leg.cruise };
  }

  /* ---- COME TO ME (2026-12-24) ----------------------------------------------
   *
   * Astra's design (2026-12-24) for the FTL radio: you use it to call in
   * ships from out of system to assist you, when you are under attack for
   * example. Every order until now ended at a port of
   * her own star. This one ends where YOU were when you sent it, in flight
   * or on a clamp, at any star her jump fuel reaches.
   *
   * WHERE YOU WERE, NOT WHERE YOU ARE. The order carries your orbit as it
   * stood at sending (`meetHere`): a set of Kepler elements about the body
   * whose well you were in. She takes station STATION_KM behind you on that
   * same orbit. If you coast, she is beside you when she gets there; if you
   * burn away, she is where you called from, and you can call again.
   *
   * SHE KEEPS HER ORDER WHILE SHE HOLDS STATION. `rec.order` stays, with
   * `on: true`, so everything that already reads an order as "not on a
   * clamp" goes on being right without being told: no berth fee, not for
   * sale, no boarding, no loading. Only what must tell "still coming" from
   * "here" asks onStation. The next order replaces it.
   *
   * ACROSS THE STARS she jumps once, on the hydrogen in her own tank, by
   * the arithmetic your own jump uses (Galaxy.jumpPlan for a ship-shaped
   * view of her record: her drive, her load, her fuel). In the corridor she
   * is on nobody's scope. She is refused, with the tonnes, a jump her tank
   * will not cover: a ship that ran dry on the way would help nobody
   * (Astra, 2026-12-23: "but not if it will get stranded along the way").
   * Stopping to refuel on the way is the Follow me design's route finder
   * (docs/superpowers/specs/2026-12-23-fleet-follow-me-design.md, stages 4
   * and 5, on its own branch), and so are fighting beside you, a formation
   * and the rift she comes out of. This is the order that design hangs on.
   */
  var STATION_KM = 5;           // behind you, on your own orbit
  var JUMP_CLEAR_S = 3600;      // clear of the port before a jump, as the trading firms allow
  var CLOSE_UP_S = 300;         // out of slipspace she closes up over this long...
  var CLOSE_UP_KM = 250;        // ... from this far behind

  function onStation(rec) { return !!(rec && rec.order && rec.order.kind === 'come' && rec.order.on); }
  /* The body a leg of hers starts from: the world she holds over, or her port. */
  /* ...or the world Hold left her in orbit about (wing.js, rec.orbit): the
   * two were built the same week on two branches and are two records of
   * one thing, a ship of yours at no clamp (merged 2026-12-25). */
  function originId(rec) { return onStation(rec) ? rec.order.meet.host : homeBody(rec); }
  function stationR(rec) { return onStation(rec) ? rec.order.meet.el.a : 0; }
  /* The same for the orbit Hold left her in (wing.js): its radius, and the
   * orbit itself in the shape a route's meetFrom takes, so a leg out of it
   * is drawn from where she is. Without it the leg began at the centre of
   * the world (review, 2026-12-25: she appeared 32,000 km out and the
   * arc crossed the planet). She holds on the side nearest you, as
   * Wing.parkedState puts her. Null lying off a port, which is no orbit. */
  function heldR(rec, body) {
    var W = global.Wing;
    return rec.orbit && !rec.orbit.off && W && W.orbitRadiusKm && body ? W.orbitRadiusKm(body) : 0;
  }
  function heldMeet(G, rec, sys, t) {
    var S = global.Sim, K = global.Kepler, V = global.V || global.Vec3;
    var body = rec.orbit && !rec.orbit.off && sys && sys.byId ? sys.byId[rec.orbit.body] : null;
    var rl = heldR(rec, body);
    if (!body || !(body.mu > 0) || !(rl > 0) || !S || !K || !V) return null;
    var bs = S.bodyState(body, sys, t);
    var up = G && G.ship ? V.sub(G.ship.pos, bs.pos) : null;
    up = up && V.len(up) > 1e-6 ? V.norm(up) : { x: 1, y: 0, z: 0 };
    var h = V.cross(up, { x: 0.3, y: 0.1, z: 1 });
    if (!(V.len(h) > 1e-6)) h = V.cross(up, { x: 1, y: 0, z: 0 });
    var along = V.norm(V.cross(h, up));
    var el = K.elementsFromState(V.scale(up, rl), V.scale(along, Math.sqrt(body.mu / rl)), body.mu);
    return { host: body.id, name: rec.orbit.name,
             el: { a: el.a, e: el.e, inc: el.inc, lan: el.lan, argp: el.argp, m0: el.m - K.meanMotion(el.a, body.mu) * t } };
  }
  /* How far X is from `parent`; `own` when X IS the parent and the ship is
   * in orbit about it. */
  function aboutR(X, own, parent, sys) { return X === parent ? own : global.Gen.radiusAbout(X, parent, sys); }

  /* The port nearest a body, so a ship left without a crew has somewhere to
   * be, and "come home" from station means something. The body's own ports
   * first, then its neighbours', by distance from the star. */
  function nearestPortTo(sys, body) {
    var best = null, bestD = Infinity, Gen = global.Gen;
    (sys.ports || []).forEach(function (p) {
      if (p.dark) return;
      var par = Gen.commonParent(p, body, sys);
      var d = p.parentBody === body ? 0
            : Math.abs(aboutR(p, 0, par, sys) - aboutR(body, 0, par, sys));
      /* Another world's port is never nearer than one of her own. */
      if (par === sys.root && p.parentBody !== body) d += 1e6;
      if (d < bestD) { bestD = d; best = p; }
    });
    return best;
  }

  /* WHAT ORBIT IS THIS (2026-12-28, lifted out of meetHere for shippod.js).
   * One rule for "the orbit through this place and speed", asked by a
   * fleet order that says "come to where I am" and by the pod of a ship of
   * yours that was lost there: the body whose pull governs (Sim.frameBody,
   * the star if none) and the conic through that position and velocity,
   * when it is one a thing can stay on: closed, clear of the ground and
   * the air, under 0.95 eccentric and inside that body's reach. Otherwise
   * (falling, escaping, or `opt.round`, which meetHere sets when you are
   * landed) a round orbit at that height, or the lowest safe one, in the
   * same plane. `opt.host` names the body when the caller knows it (the
   * world you are landed on). Answers { host: id, el }, and `el` carries
   * `m0`, so it goes straight back into Kepler.state. */
  function holdOrbit(sys, pos, vel, t, opt) {
    var S = global.Sim, K = global.Kepler, V = global.V || global.Vec3;
    var host = (opt && opt.host) || S.frameBody(pos, sys, t);
    if (!host || !sys.byId[host.id]) host = sys.root;
    var hs = S.bodyState(host, sys, t);
    var r = V.sub(pos, hs.pos), v = V.sub(vel, hs.vel);
    var el = K.elementsFromState(r, v, host.mu);
    var floor = Math.max(host.radius * 1.05, host.radius + ((host.atmosphere && host.atmosphere.top) || 0) * 1.02);
    var reach = S.soiRadius ? S.soiRadius(host) : 0;
    /* An orbit she can hold: closed, clear of the ground, and inside the
     * world's own reach. Landed, falling or escaping, she takes a round
     * orbit at your height (or the lowest safe one) in your own plane. */
    /* `held` says which it was (2026-12-28): true when the orbit handed
     * back is the conic she was on, false when a round one was put in its
     * place. shippod.js asks, because a pod must leave a lost ship at the
     * velocity she had, and a round orbit in place of an escaping path
     * does not have it. */
    var held = true;
    if ((opt && opt.round) || !el.closed || !(el.periapsis > floor) || !(el.e < 0.95) || (reach > 0 && el.apoapsis > reach)) {
      held = false;
      var rl = Math.max(V.len(r), floor * 1.05), up = V.norm(r);
      var h = V.cross(r, v);
      if (!(V.len(h) > 1e-6 * V.len(r))) h = V.cross(r, { x: 0.3, y: 0.1, z: 1 });
      var along = V.norm(V.cross(h, up));
      el = K.elementsFromState(V.scale(up, rl), V.scale(along, Math.sqrt(host.mu / rl)), host.mu);
    }
    return { host: host.id, body: host, held: held, floor: floor, reach: reach,
             el: { a: el.a, e: el.e, inc: el.inc, lan: el.lan, argp: el.argp, m0: el.m - K.meanMotion(el.a, host.mu) * t } };
  }

  /* Where you are, as an order can carry it: { ok, star, starName, name,
   * port } on a clamp, { ok, ..., host, el } in flight. */
  function meetHere(G) {
    var s = G && G.ship, sys = G && G.sys;
    if (!s || !sys) return { ok: false, why: 'no ship to come to' };
    if (G.hyper) return { ok: false, why: 'you are in slipspace - there is nowhere to send her' };
    var t = G.t || 0, out = { ok: true, star: G.here ? G.here.id : (sys.starId || null), starName: G.here ? G.here.name : null };
    if (s.docked && sys.byId[s.docked]) {
      out.port = s.docked; out.name = sys.byId[s.docked].name;
      return out;
    }
    var on = s.landed && s.landedOn ? (s.landedOn.id ? s.landedOn : sys.byId[s.landedOn]) : null;
    var ho = holdOrbit(sys, s.pos, s.vel, t, { host: on, round: !!s.landed }), host = ho.body;
    out.host = ho.host;
    out.name = (s.landed ? 'over ' : 'off ') + (host === sys.root ? (out.starName || 'the star') : host.name);
    out.el = ho.el;
    var np = nearestPortTo(sys, host);
    if (np) { out.near = np.id; out.nearName = np.name; }
    return out;
  }

  /* Her record as the corridor sees her: the same mass your own ship would
   * be built with if you stepped aboard (combat.js takeCommand). */
  function corridorShip(rec) {
    var C = global.Combat, hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var sh = { hullId: rec.hullId, fit: {}, cargo: rec.cargo || {}, conv: rec.conv || null,
               fuel: rec.fuel != null ? rec.fuel : (hull ? hull.fuelCap : 0),
               thrusterFuel: rec.thrusterFuel || 0, milFuel: rec.milFuel || 0 };
    for (var k in (rec.fit || {})) sh.fit[k] = rec.fit[k];
    if (C && C.ensureSlipCore && hull) C.ensureSlipCore(sh);
    var m = hull ? hull.dryMass : 40;
    for (var f in sh.fit) {
      var it = C && C.EQUIPMENT ? C.EQUIPMENT[sh.fit[f]] : null;
      if (it) m += C.budgetMass ? C.budgetMass(sh, it) : (it.mass || 0);
    }
    sh.dryMass = m;
    return sh;
  }
  function starById(G, id) {
    var l = (G.galaxy && G.galaxy.stars) || [];
    for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
    return null;
  }

  /* The run to `meet`, or why not. `sys` is her system. Nothing changes. */
  function planCome(G, rec, sys, meet) {
    if (!rec) return { ok: false, why: 'no such ship' };
    if (!meet || !meet.ok) return { ok: false, why: (meet && meet.why) || 'nowhere to come to' };
    if (rec.order && !onStation(rec)) return { ok: false, why: 'she is already under way' };
    /* As canOrder: Follow me is ended by Hold, not overwritten (wing.js). */
    if (rec.follow) return { ok: false, why: 'she is following you - tell her to hold first' };
    if (rec.work) return { ok: false, why: 'she is working ' + rec.work.siteName + ' - recall her first' };
    /* A house's hull, or a ship trading on your own account (2026-12-28). */
    if (rec.trade || rec.merchant) return { ok: false, why: tradeWhy(G, rec) };
    if (!pilotOf(rec)) return { ok: false, why: 'nobody aboard can helm her' };
    if (rec.arrears > 0) {
      return { ok: false, why: 'the harbour will not release her - ' + rec.arrears + ' cr owed' };
    }
    var plan = { ok: true, kind: 'come', name: meet.name, star: meet.star, starName: meet.starName };
    if (rec.star && meet.star && rec.star !== meet.star) {
      var Gal = global.Galaxy, from = starById(G, rec.star), to = starById(G, meet.star);
      if (!Gal || !from || !to) return { ok: false, why: 'no course from her star to yours' };
      var sh = corridorShip(rec), p = Gal.jumpPlan(G.galaxy, from, to, sh);
      if (p.noDrive) return { ok: false, why: 'she has no slipspace drive' };
      if (p.barred) return { ok: false, why: to.name + ' is restricted space and she carries no transponder' };
      if (p.arrivesDirty) return { ok: false, why: 'she has radioactive waste aboard and ' + to.name + ' would fine her for it' };
      var have = sh.fuel || 0;
      if (p.fuel > have + 1e-9) {
        return { ok: false, why: 'the jump to ' + to.name + ' is ' + p.distance.toFixed(1) + ' ly and needs ' + p.fuel.toFixed(1) +
                                 ' t of hydrogen, she has ' + have.toFixed(1) + ' t' };
      }
      /* Where nobody sells hydrogen she must be able to leave again. */
      if (!meet.port && !meet.near && p.fuel * 2 > have + 1e-9) {
        return { ok: false, why: 'there is no port at ' + to.name + ' and ' + have.toFixed(1) + ' t of hydrogen would not bring her out again (' +
                                 (p.fuel * 2).toFixed(1) + ' t there and back)' };
      }
      plan.jump = { from: from.id, fromName: from.name, to: to.id, toName: to.name, ly: p.distance, secs: p.seconds, fuel: p.fuel };
      plan.fuelLeft = have - p.fuel;
      plan.cruise = JUMP_CLEAR_S + p.seconds;
      plan.fuel = 0;
      return plan;
    }
    if (!sys || !sys.byId || !sys.byId[originId(rec)]) return { ok: false, why: 'her clamp is not in this system' };
    if (!(rec.thrusterFuel > 0)) return { ok: false, why: 'no reaction mass in her tanks' };
    var leg;
    if (meet.port) {
      /* In orbit she keeps her last port as rec.port (wing.js) and is not on
       * its clamp: canOrder allows that leg, and so must this (review,
       * 2026-12-25: "on the clamp with you" was said of a ship in orbit). */
      if (!onStation(rec) && !rec.orbit && rec.port === meet.port) return { ok: false, why: 'she is on the clamp at ' + meet.name + ' with you' };
      leg = planLeg(rec, sys, meet.port);
    } else {
      var Gen = global.Gen, A = sys.byId[originId(rec)], B = sys.byId[meet.host];
      var parent = A === B ? A : Gen.commonParent(A, B, sys);
      var local = A === parent || B === parent || A.parentBody === B.parentBody;
      var ra = aboutR(A, stationR(rec) || heldR(rec, A), parent, sys), rb = aboutR(B, meet.el.a, parent, sys);
      var dist = local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.45) : Math.sqrt(ra * ra + rb * rb);
      var lt = legTimes(rec, dist);
      leg = { from: A.id, to: B.id, parentId: parent.id, local: local, distance: dist,
              accel: lt.accel, cruise: lt.cruise, fuel: lt.fuel };
    }
    if (leg.fuel > (rec.thrusterFuel || 0) + 1e-9) {
      return { ok: false, why: 'needs ' + leg.fuel.toFixed(1) + ' t of reaction mass, she has ' +
                                (rec.thrusterFuel || 0).toFixed(1) + ' t' };
    }
    plan.leg = leg; plan.cruise = leg.cruise; plan.fuel = leg.fuel;
    return plan;
  }

  /* Send her. Returns { ok, order, arriveAt, plan } or { ok: false, why }. */
  function come(G, rec, sys, meet, t) {
    var plan = planCome(G, rec, sys, meet);
    if (!plan.ok) return plan;
    if (meet.port && !plan.jump) {
      var r = order(G, rec, sys, meet.port, t, true);
      if (r.ok) r.plan = plan;
      return r;
    }
    var was = onStation(rec) ? rec.order.meet : null;
    var o = { kind: 'come', t0: t, cruise: plan.cruise, fuel: plan.fuel, on: false,
              toName: meet.port ? meet.name : 'your position ' + meet.name };
    if (plan.jump) {
      o.jump = plan.jump;
      o.from = originId(rec); o.to = meet.port || meet.host; o.parentId = o.to; o.local = true; o.distance = 0;
      rec.fuel = plan.fuelLeft;
    } else {
      o.from = plan.leg.from; o.to = plan.leg.to; o.parentId = plan.leg.parentId;
      o.local = plan.leg.local; o.distance = plan.leg.distance; o.accel = plan.leg.accel;
      rec.thrusterFuel = Math.max(0, (rec.thrusterFuel || 0) - plan.fuel);
      if (was) o.meetFrom = was;
      else { var held = heldMeet(G, rec, sys, t); if (held) o.meetFrom = held; }
    }
    if (!meet.port) o.meet = { host: meet.host, name: meet.name, el: meet.el, near: meet.near || null, nearName: meet.nearName || null,
                               lagKm: STATION_KM, closeAt: plan.jump ? t + plan.cruise : null };
    rec.order = o;
    /* She has left the orbit Hold left her in (wing.js): on station she is
     * rec.order.on, and one ship is not in two places. */
    delete rec.orbit;
    delete ROUTES[rec.id];
    syncRoutes(G, sys);
    return { ok: true, order: o, arriveAt: t + o.cruise, plan: plan };
  }

  /* Off station and onto the nearest clamp, now: for a ship nobody is left
   * to fly. False where there is no port to put her in at. */
  function putIn(G, rec, sys, t) {
    var m = rec.order && rec.order.meet;
    if (!m || !m.near) return false;
    rec.port = m.near; rec.portName = m.nearName;
    rec.portFaction = flagOf(sys, m.near);
    rec.berthTo = t;
    rec.order = null;
    delete ROUTES[rec.id];
    return true;
  }

  /* Seconds until she is alongside, or 0 if she is not under way. */
  function eta(rec, t) {
    if (!rec) return 0;
    if (rec.work) return Math.max(0, workNextArrival(rec.work, t) - t);
    /* Trading on your own account (fleettrade.js, 2026-12-28): on a leg,
     * the time to its far end; at a clamp she is not under way. */
    if (rec.merchant) {
      var ml = rec.merchant.leg;
      return ml && typeof ml.arrive === 'number' && isFinite(ml.arrive) ? Math.max(0, ml.arrive - t) : 0;
    }
    if (!rec.order) return 0;
    return Math.max(0, rec.order.t0 + rec.order.cruise - t);
  }

  /* ---- work orders (mining rung 4, 2026-10-17) ----------------------------
   *
   * Astra: "that way we can actually have our own hydrogen mining ships."
   * Decided: SKIMMING first; a work order LOOPS until recalled; she works
   * out of the port she is clamped at and either SELLS there or KEEPS the
   * load aboard (one trip, for stockpiling toward a station of your own).
   * Drone collection by your ships was considered and left for rung 5: the
   * landing trip is the one cost that keeps a drone below active work.
   *
   * A WORK ORDER IS AN ORDINARY TRAFFIC LOOP. trafficState already flies
   * A -> B -> A with a layover at each end; here A is her port and B is the
   * giant, the layover at the giant is the skim and the layover at the port
   * is the turnaround. So she is drawn, heard and timed by the same code as
   * every freighter, and where she is at any instant is closed-form.
   *
   * AND SO IS WHAT SHE HAS EARNED. Cycle k arrives home at
   *   t0 + k*period + 2*cruise + lay,
   * so "how many loads has she sold" is a floor, and each load is sold at
   * the price of ITS OWN arrival instant, through Economy.applyTrade like
   * any sale of yours - your own skimmers push the hydrogen price down at
   * the port they feed, and the market forgets it on the usual half-life.
   * Booking is lazy (when you are in her system, or at a desk), and lazy is
   * exact, because nothing about cycle k depends on when it is booked.
   *
   * THE BRAKE IS TIME, NOT MONEY. Wages are 40-96 cr a day; a hold of
   * hydrogen is ~3.5k. Without a brake a Talon skimmer paid for itself in
   * four game days and a fleet at warp was the passive-income trap the
   * balance rule exists to stop. A pilot skims the safe way: one shallow
   * pass an orbit, a few minutes in the air in every few hours, so her
   * rate is a few percent of what you take diving in yourself (~0.16 t/s
   * shielded on an ice giant). Filling a hold then takes HOURS, and those
   * hours are where the pilot's rating, the heat shield and the kind of
   * giant show - a first draft at 0.10 t/s filled every hold inside the
   * turnaround, so none of the three made any difference. Plus a turnaround
   * in port. One ship earns a few thousand a game day: far above a drone,
   * far below flying it yourself. */
  var WORK_TURNAROUND = 8 * 3600;           // s, the least either layover can be
  var SKIM_RATE = { iceGiant: 0.005, gasGiant: 0.002 };  // t/s, a good pilot, shielded
  var SKIM_NO_SHIELD = 0.35;                // shallower, thinner air, slower
  var SKIM_MIN_FREE = 5;                    // t of hold worth going out for
  var SKIM_DEPTH_FRAC = 0.75;               // of the grade, at a pilot's safe depth
  var WORK_BOOK_MAX = 4000;                 // cycles booked in one call, a guard

  function fitted(rec, kind) {
    var C = global.Combat;
    for (var k in (rec.fit || {})) {
      var it = C && C.EQUIPMENT ? C.EQUIPMENT[rec.fit[k]] : null;
      if (it && it.kind === kind) return true;
    }
    return false;
  }
  function isGiant(b) { return !!b && (b.type === 'gasGiant' || b.type === 'iceGiant'); }
  function skimSites(sys) {
    return ((sys && sys.bodies) || []).filter(isGiant);
  }
  /* Rings a laser ship can work (2026-10-18): any body with one. A ringed
   * giant is both a skim site and a cut site; the kind of work says which. */
  function ringSites(sys) {
    return ((sys && sys.bodies) || []).filter(function (b) { return !!b.ring; });
  }
  /* Every site with the work it takes, giants first. */
  function workSites(sys) {
    var out = skimSites(sys).map(function (b) { return { body: b, kind: 'skim' }; });
    ringSites(sys).forEach(function (b) { out.push({ body: b, kind: 'cut' }); });
    return out;
  }
  function hydrogenGrade(giant, sys) {
    var Sv = global.Survey;
    if (!Sv || !Sv.deposits) return 0.6;
    var r = Sv.deposits(giant, sys).filter(function (x) { return x.cid === 'hydrogen'; })[0];
    return r ? r.grade : 0;
  }
  function minGrade() {
    var M = global.Mining;
    return M && M.SKIM_MIN_GRADE !== undefined ? M.SKIM_MIN_GRADE : 0.3;
  }

  /* The leg from her port to the giant's upper air. A port in orbit round
   * the giant (or one of its moons) has the giant as the common parent, and
   * the far end is the top of the air, not the centre. */
  function planSkimLeg(rec, sys, giant) { return planSiteLeg(rec, sys, giant, giant.radius * 1.015); }

  /* The leg from her port to a work site on a body: the top of a giant's
   * air, or the middle of a ring. `siteR` is how far from the body's centre
   * the site is, which only matters when the body IS the common parent. */
  function planSiteLeg(rec, sys, body, siteR) {
    var Gen = global.Gen;
    var A = sys.byId[rec.port];
    var giant = body;
    var parent = Gen.commonParent(A, giant, sys);
    var local = parent === giant;
    var ra = Gen.radiusAbout(A, parent, sys);
    var rb = local ? siteR : Gen.radiusAbout(giant, parent, sys);
    var dist = local ? Math.max(Math.abs(ra - rb), (ra + rb) * 0.2)
                     : Math.sqrt(ra * ra + rb * rb);
    var lt = legTimes(rec, dist);
    return { parentId: parent.id, local: local, distance: dist,
             accel: lt.accel, cruise: lt.cruise, fuel: lt.fuel };
  }

  /* Can she work this giant, and what would one cycle look like. Refusals
   * in words, like every other row on the fleet page. */
  function planWork(G, rec, sys, giantId, mode, kind) {
    if (!rec) return { ok: false, why: 'no such ship' };
    if (rec.work) return { ok: false, why: 'she is already working ' + rec.work.siteName };
    if (rec.order) return { ok: false, why: 'she is already under way' };
    /* A house's hull, or a ship trading on your own account (2026-12-28). */
    if (rec.trade || rec.merchant) return { ok: false, why: tradeWhy(G, rec) };
    /* A work loop runs out of a port and back to it (wing.js, 2026-12-23). */
    if (rec.follow) return { ok: false, why: 'she is following you - tell her to hold first' };
    if (rec.orbit) return { ok: false, why: 'she is ' + (rec.orbit.off ? 'lying off ' : 'in orbit about ') +
                                             rec.orbit.name + ' - order her to a port first' };
    var p = pilotOf(rec);
    if (!p) return { ok: false, why: 'nobody aboard can helm her' };
    if (rec.star && G && G.here && rec.star !== G.here.id) {
      return { ok: false, why: 'she is at ' + (rec.starName || 'another star') };
    }
    if (!sys || !sys.byId || !sys.byId[rec.port]) return { ok: false, why: 'her clamp is not in this system' };
    var giant = sys.byId[giantId];
    if (kind === 'cut' || (!isGiant(giant) && giant && giant.ring)) return planCut(G, rec, sys, giant, mode, p);
    if (!isGiant(giant)) return { ok: false, why: 'nothing to skim or cut there' };
    if (!fitted(rec, 'skimmer')) return { ok: false, why: 'she has no gas skimmer fitted' };
    if (rec.arrears > 0) {
      return { ok: false, why: 'the harbour will not release her - ' + rec.arrears + ' cr owed' };
    }
    var grade = hydrogenGrade(giant, sys);
    if (grade < minGrade()) {
      return { ok: false, why: giant.name + ' is too poor in hydrogen (grade ' + grade.toFixed(2) + ')' };
    }
    var cap = capacityOf(rec);
    var free = Math.floor(cap.cargoCap - cap.holdUsed);
    if (free < SKIM_MIN_FREE) return { ok: false, why: 'her hold is full - ' + free + ' t free' };
    var leg = planSkimLeg(rec, sys, giant);
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var tankCap = (hull && hull.thrusterCap) || rec.thrusterCap || 16;
    if (2 * leg.fuel > tankCap + 1e-9) {
      return { ok: false, why: 'the round trip needs ' + (2 * leg.fuel).toFixed(1) +
                               ' t of reaction mass, her tanks hold ' + tankCap + ' t' };
    }
    var shield = fitted(rec, 'heatshield');
    var rate = (SKIM_RATE[giant.type] || 0.05) * (0.6 + 0.1 * p.rating) * (shield ? 1 : SKIM_NO_SHIELD) *
               grade * SKIM_DEPTH_FRAC;
    var dwell = free / rate;
    var lay = Math.max(WORK_TURNAROUND, dwell);
    var period = 2 * (leg.cruise + lay);
    return { ok: true, kind: 'skim', site: giant.id, siteName: giant.name, exKey: giant.id,
             port: rec.port, portName: sys.byId[rec.port].name,
             mode: mode === 'keep' ? 'keep' : 'sell', tonnes: free, grade: grade,
             shield: shield, rate: rate,
             parentId: leg.parentId, local: leg.local, distance: leg.distance,
             cruise: leg.cruise, lay: lay, period: period, fuelLeg: leg.fuel };
  }

  /* ---- laser ships in a ring (2026-10-18) ----------------------------------
   * The same loop as a skimmer, out to a ring and back, with a mining laser
   * or cannon. What the work costs her is not the cutting - a ring would
   * fill a hold in twenty minutes of beam - but the CHASING: every 2 t piece
   * comes off drifting and has to be run down and scooped, minutes each.
   * That is where the pilot's rating shows (CUT_SCOOP_S), and she keeps
   * less of what she cuts than you would (CUT_PILOT_YIELD): the balance
   * rule, ships under orders below working it yourself.
   *
   * SHE CUTS FOR WHAT HER PORT BUYS. The mix is the ring's deposits leaned
   * by how icy it is (Mining.LEAN, the same table your own pieces come
   * from), less anything her port has no market for - a pilot does not
   * fill the hold with ore nobody at home will take. */
  var CUT_SCOOP_S = 240;           // s to run one piece down and scoop it, a steady pilot
  var CUT_TURNAROUND = 2 * 3600;   // s at home, unloading and making ready
  var CUT_PILOT_YIELD = 0.7;       // of the ore you would have kept yourself

  function cutRateOf(gun) {
    var M = global.Mining, tpu = M && M.BEAM_T_PER_UNIT ? M.BEAM_T_PER_UNIT : 0.03;
    return gun.pulseTonnes ? gun.pulseTonnes / (gun.cooldown || 3)
                           : (gun.dmg || 1) * tpu / (gun.cooldown || 0.12);
  }
  /* Her best mining gun, by how fast it cuts. */
  function miningGun(rec) {
    var C = global.Combat, best = null;
    for (var k in (rec.fit || {})) {
      var it = C && C.EQUIPMENT ? C.EQUIPMENT[rec.fit[k]] : null;
      if (it && it.mining && (!best || cutRateOf(it) > cutRateOf(best))) best = it;
    }
    return best;
  }

  function planCut(G, rec, sys, planet, mode, p) {
    if (!planet || !planet.ring) return { ok: false, why: 'there is no ring there' };
    var gun = miningGun(rec);
    if (!gun) return { ok: false, why: 'she has no mining laser fitted' };
    if (rec.arrears > 0) {
      return { ok: false, why: 'the harbour will not release her - ' + rec.arrears + ' cr owed' };
    }
    var Sv = global.Survey, M = global.Mining;
    var port = sys.byId[rec.port];
    var here = rec.star || (G && G.here && G.here.id) || 'sys';
    var src = { kind: 'ring', planet: planet, name: planet.name + ' ring' };
    var rows = Sv && Sv.deposits ? Sv.remaining(G, here + ':' + planet.id + ':ring', Sv.deposits(src, sys)) : [];
    var ice = planet.ring.ice || 0;
    var LI = (M && M.LEAN && M.LEAN.ice) || {}, LS = (M && M.LEAN && M.LEAN.stone) || {};
    var mix = [], tot = 0, rich = 0;
    rows.forEach(function (r) {
      if (r.cid === 'hydrogen' || !(r.tonnes > 0)) return;
      if (!port.market || !port.market.rows || !port.market.rows[r.cid]) return;
      var lean = ice * (LI[r.cid] || 0.2) + (1 - ice) * (LS[r.cid] || 0.2);
      var x = r.grade * lean;
      if (!(x > 0)) return;
      mix.push({ cid: r.cid, x: x }); tot += x;
      rich = Math.max(rich, r.grade * Math.min(1, lean));
    });
    if (!mix.length) return { ok: false, why: 'nothing in ' + planet.name + '\'s ring that ' + port.name + ' buys' };
    mix = mix.map(function (m) { return { cid: m.cid, f: Math.round(m.x / tot * 1000) / 1000 }; });
    var cap = capacityOf(rec);
    var free = Math.floor(cap.cargoCap - cap.holdUsed);
    if (free < SKIM_MIN_FREE) return { ok: false, why: 'her hold is full - ' + free + ' t free' };
    var H = (M && M.HARDNESS) || { ice: 1.5, stone: 1 };
    var hard = ice * H.ice + (1 - ice) * H.stone;
    var piece = gun.piece || (M && M.PIECE_T) || 2;
    var cut = cutRateOf(gun) * hard * (0.3 + 0.06 * p.rating);
    var tPiece = piece / cut + CUT_SCOOP_S / (0.5 + 0.1 * p.rating);
    var r1 = Math.min(1, rich);
    var orePer = piece * (0.25 + 0.75 * r1) * (0.5 + 0.5 * r1) * CUT_PILOT_YIELD;
    var pieces = Math.ceil(free / orePer);
    var lay = pieces * tPiece + CUT_TURNAROUND;
    var leg = planSiteLeg(rec, sys, planet, (planet.ring.inner + planet.ring.outer) / 2);
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var tankCap = (hull && hull.thrusterCap) || rec.thrusterCap || 16;
    if (2 * leg.fuel > tankCap + 1e-9) {
      return { ok: false, why: 'the round trip needs ' + (2 * leg.fuel).toFixed(1) +
                               ' t of reaction mass, her tanks hold ' + tankCap + ' t' };
    }
    return { ok: true, kind: 'cut', site: planet.id, siteName: planet.name + ' ring',
             exKey: planet.id + ':ring',
             port: rec.port, portName: port.name,
             mode: mode === 'keep' ? 'keep' : 'sell', tonnes: free, mix: mix, rich: r1,
             gun: gun.id, pieces: pieces, perPiece: tPiece,
             parentId: leg.parentId, local: leg.local, distance: leg.distance,
             cruise: leg.cruise, lay: lay, period: 2 * (leg.cruise + lay), fuelLeg: leg.fuel };
  }

  /* What one run brings home, as manifest lines. */
  function loadOf(w) {
    var Eco = global.Economy, H = Eco ? Eco.FUEL_ID : 'hydrogen';
    if (w.kind !== 'cut' || !w.mix) return [{ cid: H, qty: w.tonnes }];
    return w.mix.map(function (m) { return { cid: m.cid, qty: Math.round(w.tonnes * m.f * 10) / 10 }; })
                .filter(function (l) { return l.qty > 0; });
  }
  function loadWords(load) {
    var Eco = global.Economy;
    return load.map(function (l) {
      return ((Eco && Eco.BY_ID && Eco.BY_ID[l.cid] && Eco.BY_ID[l.cid].name) || l.cid).toLowerCase();
    }).join(', ');
  }

  function startWork(G, rec, sys, giantId, mode, t, kind) {
    var w = planWork(G, rec, sys, giantId, mode, kind);
    if (!w.ok) return w;
    delete w.ok;
    w.t0 = t;
    w.booked = 0;
    rec.work = w;
    /* Reaction mass is free alongside, the same rule as your own ship on
     * docking - and she refills every time she is home. */
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    rec.thrusterFuel = (hull && hull.thrusterCap) || rec.thrusterFuel;
    delete ROUTES[rec.id];
    syncRoutes(G, sys);
    return { ok: true, work: w };
  }

  function workArrival(w, k) { return w.t0 + k * w.period + 2 * w.cruise + w.lay; }
  function workDone(w, t) {
    var a0 = workArrival(w, 0);
    return t < a0 ? 0 : Math.floor((t - a0) / w.period) + 1;
  }
  /* The next instant she is home: the end of the cycle she is in. */
  function workNextArrival(w, t) {
    var k = Math.max(0, Math.floor((t - w.t0) / w.period));
    var a = workArrival(w, k);
    return a >= t ? a : workArrival(w, k + 1);
  }
  /* Which cycle's last arrival ends the work if she is recalled now: the
   * cycle she is in, and if she is already home in it, that one. */
  function workCycleAt(w, t) { return Math.max(0, Math.floor((t - w.t0) / w.period)); }

  /* Recall: she finishes the cycle she is on and stays home. A ship home
   * between loads stops at once. */
  /* A ship trading on your account answers the same word (2026-12-28):
   * "stand down" is one order to the fleet whatever she is doing, so the
   * desk, the yard and the radio need no second verb. Her rule is her
   * own module's (fleettrade.js standDown): at a clamp the order ends at
   * once, on a leg she finishes it. */
  function recall(G, rec, t) {
    if (rec && rec.merchant && global.FleetTrade) return global.FleetTrade.standDown(G, rec, t);
    if (!rec || !rec.work) return { ok: false, why: 'she is not working' };
    rec.work.stopAfter = workCycleAt(rec.work, t);
    return { ok: true, at: workArrival(rec.work, rec.work.stopAfter) };
  }

  /* Book every load she has brought home by t, against this system's
   * market. Returns lines. Ends the work when a recall or a lost pilot says
   * so, leaving her on the clamp at her port from the last arrival. */
  function bookWork(G, rec, sys, t) {
    var w = rec.work, lines = [];
    if (!w || !sys || !sys.byId) return lines;
    var port = sys.byId[w.port];
    if (!port) return lines;
    if (!pilotOf(rec) && w.stopAfter === undefined) {
      w.stopAfter = workCycleAt(w, t);
      lines.push(rec.name + ' has nobody at the helm - she comes home after this run');
      radioNote(G, rec, 'noHelm', { portName: w.portName }, t);
    }
    var done = workDone(w, t);
    var last = w.stopAfter === undefined ? done - 1 : Math.min(done - 1, w.stopAfter);
    if (w.mode === 'keep') last = Math.min(last, 0);
    var Eco = global.Economy;
    var load = loadOf(w);
    var sold = 0, cr = 0, n = 0;
    for (var k = w.booked; k <= last && n < WORK_BOOK_MAX; k++, n++) {
      var tA = workArrival(w, k);
      G.extracted = G.extracted || {};
      var exKey = (rec.star || (G.here && G.here.id) || 'sys') + ':' + (w.exKey || w.site);
      var ex = G.extracted[exKey] = G.extracted[exKey] || {};
      for (var li = 0; li < load.length; li++) {
        var cid = load[li].cid, tn = load[li].qty;
        if (w.mode === 'keep') {
          rec.cargo = rec.cargo || {};
          rec.cargo[cid] = (rec.cargo[cid] || 0) + tn;
        } else if (Eco && port.market) {
          var p = Eco.price(port, cid, tA);
          var each = p && p.sell !== null ? p.sell : 0;
          cr += Math.round(tn * each);
          Eco.applyTrade(port, cid, -tn, tA);
          sold += tn;
        }
        ex[cid] = (ex[cid] || 0) + tn;
      }
      w.booked = k + 1;
    }
    var what = loadWords(load);
    if (cr > 0 && G.ship) {
      G.ship.credits += cr;
      lines.push(rec.name + ' sold ' + Math.round(sold) + ' t of ' + what + ' at ' + w.portName +
                 ' - ' + cr + ' cr' + (n > 1 ? ' (' + n + ' loads)' : ''));
    } else if (w.mode === 'keep' && n > 0) {
      lines.push(rec.name + ' is home at ' + w.portName + ' with ' + w.tonnes + ' t of ' + what + ' aboard');
    }
    var end = w.mode === 'keep' ? 0 : w.stopAfter;
    if (end !== undefined && w.booked > end) {
      rec.port = w.port;
      rec.portName = w.portName;
      rec.berthTo = workArrival(w, end);
      rec.work = null;
      delete ROUTES[rec.id];
      if (w.mode !== 'keep') lines.push(rec.name + ' has stood down at ' + w.portName);
      radioNote(G, rec, 'stoodDown', { portName: w.portName, loads: w.booked }, t);
    }
    return lines;
  }

  /* Book every working ship in every system, at a desk. A ship in a system
   * you are not in needs that system's market; `Fleet.systemFor` (set by
   * main.js to its cached systemFor) supplies it, and the cache is the same
   * one the game keeps, so the dent her sales leave in that market is there
   * when you arrive. */
  function bookAllWork(G, t) {
    var lines = [], mine = list(G);
    for (var i = 0; i < mine.length; i++) {
      var rec = mine[i];
      if (!rec.work) continue;
      var sys = null;
      if (!rec.star || (G.here && rec.star === G.here.id)) sys = G.sys;
      else if (Fleet.systemFor && G.galaxy && G.galaxy.stars) {
        var star = G.galaxy.stars.filter(function (s) { return s.id === rec.star; })[0];
        if (star) sys = Fleet.systemFor(star);
      }
      if (sys) lines = lines.concat(bookWork(G, rec, sys, t));
    }
    return lines;
  }

  /* The route object trafficState flies. Built once per order and held
   * OFF the record — legGeometry caches vectors on the route as it goes,
   * and a record is saved whole, so caching the route on it would write
   * a frame's worth of arc geometry into every save slot. Keyed by the
   * record and re-cut when the order changes. */
  var ROUTES = {};
  var ORDER_SIZE = { S: 0.045, M: 0.08, L: 0.12 };

  /* What identifies the route she is flying, so syncRoutes can tell "the
   * same one" from "a new one" for an order and a work loop alike. */
  function sigOf(rec) {
    if (rec.work) return 'w|' + rec.work.t0 + '|' + rec.work.site + '|' + (rec.work.kind || 'skim');
    if (rec.order) return 'o|' + rec.order.t0 + '|' + rec.order.to + (rec.order.on ? '|on' : '');
    if (rec.trade && rec.trade.leg) return 't|' + rec.trade.leg.t0 + '|' + rec.trade.leg.to;
    /* Her own letter, so a leg on your account is never taken for the
     * house's leg of the same instant (fleettrade.js, 2026-12-28). */
    if (rec.merchant && rec.merchant.leg) return 'x|' + rec.merchant.leg.t0 + '|' + rec.merchant.leg.to;
    return null;
  }

  /* A WORK LOOP'S ROUTE: an ordinary two-ended loop, port -> giant -> port,
   * with the skim as the layover at the giant. NOT oneWay - she comes back,
   * and back again, which is exactly what trafficState already does for
   * every freighter. `skimSite` tells the sim the far end is the top of the
   * air rather than an apron (see Sim.parkOffset). */
  function workRouteFor(rec) {
    var w = rec.work, sig = sigOf(rec);
    var cached = ROUTES[rec.id];
    if (cached && cached.sig === sig) return cached;
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var route = {
      id: 'fleet|' + rec.id, sig: sig,
      name: rec.name, reg: rec.reg || null,
      kind: 'fleet', owned: true, fleetId: rec.id, working: w.kind,
      cls: (hull && hull.mesh) || 'courier',
      className: hull ? hull.name : rec.hullId,
      sizeLetter: hull && hull.size ? hull.size.toLowerCase() : 's',
      size: ORDER_SIZE[hull ? hull.size : 'S'] || ORDER_SIZE.S,
      color: '#ffd27f',
      from: w.port, to: w.site, parentId: w.parentId, local: !!w.local,
      cruise: w.cruise, layover: w.lay, period: w.period,
      t0: w.t0,
      out: [], back: loadOf(w),
      souls: 0, distance: w.distance,
      /* Where the far end is: the top of a giant's air, or in its ring
       * (Sim.parkOffset / legGeometry). */
      siteId: w.site, siteKind: w.kind === 'cut' ? 'ring' : 'skim'
    };
    ROUTES[rec.id] = route;
    return route;
  }

  function routeFor(rec) {
    if (rec.work) return workRouteFor(rec);
    /* A TRADED HULL'S IN-SYSTEM LEG has an order's shape exactly (from, to,
     * parent, cruise, t0), so she is drawn and heard as one: the firm's
     * timetable, one leg at a time. Between stars she is in the corridor
     * and on nobody's scope, which is where every jumping ship is.
     * A ship trading on your own account (fleettrade.js, 2026-12-28) puts
     * a leg of the same shape on her record, and is drawn the same way. */
    var o = rec.order || (rec.trade && rec.trade.leg) || (rec.merchant && rec.merchant.leg);
    if (!o) return null;
    var cached = ROUTES[rec.id];
    if (cached && cached.sig === sigOf(rec)) return cached;
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    var out = [];
    for (var k in (rec.cargo || {})) if (rec.cargo[k] > 0) out.push({ cid: k, qty: rec.cargo[k] });
    var route = {
      id: 'fleet|' + rec.id, sig: sigOf(rec),
      name: rec.name,
      reg: rec.reg || null,
      /* `fleet` is what marks her as yours to everything downstream, and
       * `owned` is the same fact for anything that wants a boolean. */
      kind: 'fleet', owned: true, fleetId: rec.id,
      /* The mesh key the renderer resolves through HULL_ASSIGN — the same
       * silhouette the yard drew when you bought her. */
      cls: (hull && hull.mesh) || 'courier',
      className: hull ? hull.name : rec.hullId,
      sizeLetter: hull && hull.size ? hull.size.toLowerCase() : 's',
      size: ORDER_SIZE[hull ? hull.size : 'S'] || ORDER_SIZE.S,
      color: '#ffd27f',
      from: o.on ? o.meet.host : o.from, to: o.on ? o.meet.host : o.to,
      parentId: o.on ? o.meet.host : o.parentId, local: !!o.local,
      cruise: o.cruise, layover: ORDER_PARK, period: 2 * (o.cruise + ORDER_PARK),
      t0: o.t0,
      out: out, back: [],
      /* The channel says who is aboard rather than what, when there are
       * people — see chatterFor. */
      souls: rec.passengers || 0,
      distance: o.distance,
      oneWay: true
    };
    /* COME TO ME: the far end is your orbit, not an apron, and off station
     * the near end is hers (sim.js meetPark). */
    if (o.meet) route.meet = o.meet;
    if (o.meetFrom) route.meetFrom = o.meetFrom;
    ROUTES[rec.id] = route;
    return route;
  }

  /* The leg she is on NOW, for the sky: null until she has cast off. A
   * house's hull answers through the house, a ship trading on your own
   * account through the order's module (2026-12-28). */
  function tradeLeg(G, rec) {
    var TF = global.TradingFirm, FT = global.FleetTrade;
    if (rec.merchant) return FT && FT.routeLeg ? FT.routeLeg(rec, (G && G.t) || 0) : null;
    return rec.trade && TF && TF.routeLeg ? TF.routeLeg(rec, (G && G.t) || 0) : null;
  }
  function forgetRoute(id) { delete ROUTES[id]; }

  /* Keep `sys.traffic` in step with the book: every ship of yours under
   * way in this system is on the list exactly once, and nothing of yours
   * that is not under way is on it at all. Cheap enough to run every
   * frame — it returns before allocating anything unless there is an
   * order somewhere or a fleet route to remove. */
  function syncRoutes(G, sys) {
    if (!sys || !sys.traffic) return;
    var mine = list(G), i, any = false;
    for (i = 0; i < mine.length; i++) if (mine[i].order || mine[i].work || tradeLeg(G, mine[i])) { any = true; break; }
    if (!any && !sys._fleetLive) return;

    var want = {};
    for (i = 0; i < mine.length; i++) {
      var rec = mine[i];
      var tl = tradeLeg(G, rec);
      if (!rec.order && !rec.work && !tl) continue;
      /* Port ids are per system — 'b7' names a different dock at every
       * star — so a record has to be from THIS star before its ids mean
       * anything here. */
      if (rec.star && G.here && rec.star !== G.here.id) continue;
      /* In the corridor she is on nobody's scope, and the ids at her far
       * end mean nothing under this star. */
      if (rec.order && rec.order.jump && !rec.order.on) continue;
      var ends = onStation(rec) ? [rec.order.meet.host, rec.order.meet.host]
               : rec.work ? [rec.work.port, rec.work.site] : tl ? [tl.from, tl.to] : [rec.order.from, rec.order.to];
      if (!sys.byId[ends[0]] || !sys.byId[ends[1]]) continue;
      want['fleet|' + rec.id] = rec;
    }
    for (i = sys.traffic.length - 1; i >= 0; i--) {
      var r = sys.traffic[i];
      if (r.kind !== 'fleet') continue;
      var w = want[r.id];
      if (w && r.sig === sigOf(w)) delete want[r.id];
      else sys.traffic.splice(i, 1);
    }
    var live = false;
    for (var id in want) { sys.traffic.push(routeFor(want[id])); live = true; }
    for (i = 0; i < sys.traffic.length && !live; i++) if (sys.traffic[i].kind === 'fleet') live = true;
    sys._fleetLive = live;
    /* The per-frame memo was cut from the old list. */
    sys._traffic = null; sys._ships = null;
  }

  /* Once a frame, and at any desk: close the orders whose clocks have run
   * out, and keep the traffic list honest. Returns lines to be said, the
   * same contract as settle. An arrival is a timestamp comparison, so it
   * lands at the right instant whether the player was watching her come
   * in or was three systems away at ten-thousand-x. */
  /* The system a record's port ids mean something in. */
  function sysOfRec(G, rec, sys) {
    if (!rec.star || !G.here || rec.star === G.here.id) return sys;
    if (!Fleet.systemFor || !G.galaxy || !G.galaxy.stars) return null;
    var star = G.galaxy.stars.filter(function (s) { return s.id === rec.star; })[0];
    return star ? Fleet.systemFor(star) : null;
  }
  /* A ship's arrival or trouble used to be said once, on the spot, and
   * then forgotten (the FTL radio's survey, 2026-12-19). The sites that
   * say it now also tell the radio, which writes a letter where one is
   * warranted (radio.js noteFleet decides; this only reports). */
  function radioNote(G, rec, what, info, t) {
    var R = global.Radio;
    if (R && R.noteFleet) R.noteFleet(G, rec, what, info, t);
  }

  /* ORDERS THAT CAME BY MAIL LAND IN THEIR TURN (2026-12-24, radio.js). A
   * frame can be half an hour of game time, or a jump's worth, so two
   * orders and the arrival between them can all fall due in one call. Each
   * is taken at its own instant, with everything of yours brought up to
   * that instant first, so the answer does not depend on the frame rate. */
  var MAIL_MAX = 200;           // orders in one call, a guard and nothing more
  function tick(G, sys, t) {
    var R = global.Radio, lines = [], n = 0, at;
    while (R && R.nextOrderAt && n++ < MAIL_MAX && (at = R.nextOrderAt(G)) !== null && at <= t) {
      lines = lines.concat(tickTo(G, sys, at));
      R.landOrder(G, at);
    }
    return lines.concat(tickTo(G, sys, t));
  }
  function tickTo(G, sys, t) {
    var lines = [], mine = list(G);
    for (var i = 0; i < mine.length; i++) {
      var rec = mine[i], o = rec.order;
      if (!o || o.on) continue;
      if (t < o.t0 + o.cruise) continue;
      /* OUT OF SLIPSPACE: she is at the other star from here on. */
      if (o.jump) { rec.star = o.jump.to; rec.starName = o.jump.toName; rec.port = null; rec.portName = null; }
      if (o.meet) {
        o.on = true;
        delete ROUTES[rec.id];
        var pm = pilotOf(rec);
        /* Her crew went while she was coming: nobody is left to hold her. */
        if (!pm && putIn(G, rec, sysOfRec(G, rec, sys), o.t0 + o.cruise)) {
          lines.push(rec.name + ' has nobody at the helm and has been brought in to ' + rec.portName);
          continue;
        }
        rec.port = null; rec.portName = null;
        lines.push(rec.name + ' is on station ' + o.meet.name + (pm ? '  ·  ' + pm.name + ' reports her in place' : ''));
        radioNote(G, rec, 'onStation', { where: o.meet.name }, t);
        continue;
      }
      /* HER system, not yours (2026-12-20). An order can now be sent by
       * radio to a ship at another star, so the system handed to tick is
       * no longer certain to be the one she flew the leg in; and port ids
       * repeat from star to star, so reading `sys.byId[o.to]` from the
       * wrong one would flag her berth, and deliver her contracts, at a
       * stranger's dock. */
      var osys = sysOfRec(G, rec, sys);
      rec.port = o.to;
      rec.portName = o.toName;
      rec.portFaction = flagOf(osys, o.to);
      /* A PORT CHARGES FOR STORAGE. The days under way were not on a
       * clamp, so the berth clock restarts at the new one; the part-week
       * she left behind at the old port was never a whole week and is
       * not owed. */
      rec.berthTo = o.t0 + o.cruise;
      rec.order = null;
      /* She is on a clamp again, whatever orbit she left for it (wing.js). */
      rec.orbit = null;
      delete ROUTES[rec.id];
      var p = pilotOf(rec);
      lines.push(rec.name + ' is alongside at ' + o.toName +
                 (p ? '  ·  ' + p.name + ' reports her secure' : ''));
      /* AND THE HARBOUR TAKES DELIVERY of whatever she was carrying for
       * this port — the contracts moved aboard her at the last clamp. The
       * port object is needed for its id and name, and she is in this
       * system or the route could not have been flown. */
      var M = global.Missions, port = osys && osys.byId ? osys.byId[o.to] : null;
      var got = [];
      if (M && M.deliverByCarrier && port) {
        got = M.deliverByCarrier(G, rec, port, t);
        for (var g = 0; g < got.length; g++) lines.push(got[g]);
      }
      /* Said once here and forgotten, until now: the radio keeps it. */
      radioNote(G, rec, 'arrived', { portName: o.toName, lines: got }, t);
    }
    /* WORK LOOPS in this system book their loads as they come home. A
     * floor and a compare when nothing is due, so it is cheap per frame. */
    for (var wi = 0; wi < mine.length; wi++) {
      var wr = mine[wi];
      if (!wr.work) continue;
      if (wr.star && G.here && wr.star !== G.here.id) continue;
      var bl = bookWork(G, wr, sys, t);
      for (var b = 0; b < bl.length; b++) lines.push(bl[b]);
    }
    /* THE TRADING FIRMS (tradingfirm.js): every run of every traded hull,
     * everywhere, booked up to now. One queue in time order, so per frame
     * it is a scan for anything due and nothing more. */
    if (global.TradingFirm) {
      var tl2 = global.TradingFirm.book(G, t);
      for (var q = 0; q < tl2.length; q++) lines.push(tl2[q]);
    }
    syncRoutes(G, sys);
    return lines;
  }

  /* WHAT SHE SAYS WHEN YOU CALL HER. An owner's hail is not a stranger's:
   * the pilot reports the leg, the hold and the people, in one line, off
   * the record — nothing here is guessed from the traffic state, because
   * the record is the truth and the traffic state is drawn from it. */
  function report(G, rec, t) {
    var p = pilotOf(rec);
    var M = global.Missions, Eco = global.Economy;
    var who = p ? p.name : 'nobody at the helm';
    var parts = [];
    var TFr = global.TradingFirm, FTr = global.FleetTrade;
    /* TRADING ON YOUR ACCOUNT comes first (fleettrade.js, 2026-12-28): what
     * she is doing and what she has made, then her last three runs. Her
     * phase already begins "trading", so nothing is put in front of it. */
    if (rec.merchant && FTr && FTr.phaseOf) {
      parts.push(FTr.phaseOf(rec, t) + '  ·  ' + FTr.madeWords(rec, t));
      var lastR = FTr.lastRuns(rec);
      if (lastR.length) parts.push('last runs: ' + lastR.slice(0, 3).join('; '));
    } else if (rec.trade && TFr) {
      var cc = TFr.contractFor(G, rec);
      parts.push('trading for ' + (cc ? cc.firmShort : 'the firm') + '  ·  ' + TFr.phaseOf(rec, t));
    } else if (rec.work) {
      parts.push(workPhase(rec.work, t) + '  ·  ' + rec.work.booked + ' load' +
                 (rec.work.booked === 1 ? '' : 's') + ' home so far' +
                 (rec.work.stopAfter !== undefined ? '  ·  standing down after this run' : ''));
    } else if (onStation(rec)) {
      parts.push('on station ' + rec.order.meet.name);
    } else if (rec.order) {
      parts.push('for ' + rec.order.toName + ', ' + (rec.order.meet ? 'there' : 'alongside') + ' in ' + fmtEta(eta(rec, t)));
    } else {
      /* On your wing, in orbit, or ready to lift with you (wing.js). */
      var Wr = global.Wing, wr = Wr && Wr.words ? Wr.words(G, rec, null, t) : null;
      parts.push(wr ? wr.say : 'on the clamp at ' + (rec.portName || 'her berth'));
    }
    var tons = 0;
    for (var k in (rec.cargo || {})) tons += rec.cargo[k];
    if (tons > 0) {
      var names = Object.keys(rec.cargo).map(function (c) {
        return (Eco && Eco.BY_ID[c] ? Eco.BY_ID[c].name : c).toLowerCase();
      });
      parts.push(Math.round(tons) + ' t aboard (' + names.join(', ') + ')');
    } else parts.push('hold empty');
    if (rec.passengers > 0) parts.push(rec.passengers + ' passengers');
    var carried = M && M.carriedBy ? M.carriedBy(G, rec.id) : [];
    if (carried.length) parts.push(carried.length + ' contract' + (carried.length > 1 ? 's' : '') + ' under bond');
    parts.push('reaction mass ' + Math.round(rec.thrusterFuel || 0) + ' t');
    return rec.name + ' (' + who + '): "' + parts.join('  ·  ') + '."';
  }

  /* Where in the loop she is, in words: out, skimming, back, or home. */
  function workPhase(w, t) {
    var ph = (t - w.t0) - workCycleAt(w, t) * w.period;
    if (ph < w.cruise) return 'outbound to ' + w.siteName + ', there in ' + fmtEta(w.cruise - ph);
    if (ph < w.cruise + w.lay) return (w.kind === 'cut' ? 'cutting in ' : 'skimming ') + w.siteName + ', ' +
                                      fmtEta(w.cruise + w.lay - ph) + ' more';
    if (ph < 2 * w.cruise + w.lay) return 'inbound to ' + w.portName + ' with ' + w.tonnes +
                                           ' t, alongside in ' + fmtEta(2 * w.cruise + w.lay - ph);
    return 'turning round at ' + w.portName + ', out again in ' + fmtEta(w.period - ph);
  }

  function fmtEta(s) {
    if (s < 90) return Math.max(1, Math.round(s)) + ' s';
    if (s < 5400) return Math.round(s / 60) + ' min';
    var h = s / 3600;
    return (h < 10 ? h.toFixed(1) : Math.round(h)) + ' h';
  }

  /* One line for a list: what she is, where she is, what is in her. */
  function describe(rec, sys) {
    var C = global.Combat;
    var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
    /* The name is stored on the record, not looked up, because a ship you
     * own is usually in a system you are not in — and generating a system
     * to find out what its harbour is called, for a list, would be the
     * most expensive line in the game. `sys` is consulted only as a way of
     * being right if the ship happens to be here. */
    var where = rec.portName || 'somewhere';
    if (sys && sys.byId && sys.byId[rec.port]) where = sys.byId[rec.port].name;
    /* Off a berth by Follow me or Hold, her last port is not where she is
     * (review, 2026-12-25: the yard listed a ship in orbit as at her port). */
    if (rec.follow && rec.follow.live) where = 'on your wing';
    else if (rec.orbit) where = (rec.orbit.off ? 'lying off ' : 'in orbit about ') + rec.orbit.name;
    if (rec.order) where = onStation(rec) ? 'on station ' + rec.order.meet.name : 'under way → ' + rec.order.toName;
    if (rec.trade) where = 'trading' + (rec.trade.leg ? ' → ' + rec.trade.leg.toName : ' at ' + (rec.portName || 'her port'));
    /* On your own account she reads the same (fleettrade.js, 2026-12-28). */
    if (rec.merchant) where = 'trading' + (rec.merchant.leg ? ' → ' + rec.merchant.leg.toName : ' at ' + (rec.portName || 'her port'));
    if (rec.work) where = (rec.work.kind === 'cut' ? 'cutting in ' : 'skimming ') + rec.work.siteName +
                          ' for ' + rec.work.portName;
    if (rec.starName) where += ', ' + rec.starName;
    var tons = 0;
    for (var k in (rec.cargo || {})) tons += rec.cargo[k];
    return (hull ? hull.name : rec.hullId) + '  ·  ' + where +
           (tons > 0 ? '  ·  ' + Math.round(tons) + ' t aboard' : '  ·  empty') +
           (rec.passengers > 0 ? '  ·  ' + rec.passengers + ' aboard' : '') +
           (rec.crew && rec.crew.length ? '  ·  ' + rec.crew.length + ' crew'
                                        : '  ·  no crew') +
           (rec.partner ? '  ·  ' + rec.partner.name + '\'s ship, profit split ' +
                          Math.round((1 - rec.partner.share) * 100) + '/' +
                          Math.round(rec.partner.share * 100) : '');
  }

  /* ON THE SAME CLAMP AS YOU, NOW. The one rule both lists use — the yard's
   * FLEET tab, which sells her and takes command from this row, and the F5
   * FLEET tab, which only says "walk to her hatch" — so the two can never
   * disagree about whether she is here. Port ids are per system ('b7' is a
   * different dock at every star), so it has to be this star as well, and
   * a ship under orders has left whatever clamp her record still names.
   * A ship trading on your own account (fleettrade.js, 2026-12-28) is not
   * "berthed here" even while she waits on your clamp: the row would offer
   * her hatch, and taking command is refused until she is stood down. */
  function berthedWithYou(G, rec) {
    return !!(G && G.ship && G.ship.docked && rec && rec.port === G.ship.docked && !rec.order &&
              !offBerth(rec) && !rec.merchant &&
              !rec.work && !rec.trade && !(rec.star && G.here && rec.star !== G.here.id));
  }

  function hullPct(hp, hullId) {
    var C = global.Combat, h = C && C.HULLS ? C.HULLS[hullId] : null;
    if (!h || !(h.hullMax > 0) || hp === undefined || hp === null) return null;
    return Math.max(0, Math.min(100, Math.round(hp / h.hullMax * 100)));
  }

  function holdWords(cargo, passengers) {
    var Eco = global.Economy, tons = 0, names = [];
    for (var k in (cargo || {})) {
      if (!(cargo[k] > 0)) continue;
      tons += cargo[k];
      names.push((Eco && Eco.BY_ID && Eco.BY_ID[k] ? Eco.BY_ID[k].name : k).toLowerCase());
    }
    var s = tons > 0 ? Math.round(tons) + ' t aboard (' + names.slice(0, 3).join(', ') +
                       (names.length > 3 ? ', +' + (names.length - 3) : '') + ')'
                     : 'hold empty';
    return s + (passengers > 0 ? '  ·  ' + passengers + ' passenger' + (passengers === 1 ? '' : 's') : '');
  }

  /* THE FLEET AT A GLANCE (2026-12-12). Astra, playing: "we're supposed to
   * be able to have a fleet, right?" She had one — at a shipyard's FLEET
   * tab, which is the only place it was ever listed, so from the seat a
   * fleet was invisible. This is the same book read anywhere: the F5 SHIP
   * screen's FLEET tab draws these rows and nothing else. READ-ONLY on
   * purpose: selling and taking command stay where the ship is, because
   * every transaction in this game happens where the thing is, and the
   * hatch is the door (main.js, E at her hatch -> Combat.takeCommand).
   *
   * Words are composed from the same pieces the yard row and her hail use
   * (describe, workPhase, eta, report's phrasing), not a second account of
   * where a ship is. `flying` is the ship under your hands, first, because
   * a list of your ships without the one you are in reads as a bug. */
  function overview(G, sys, t) {
    var C = global.Combat, TFr = global.TradingFirm, s = G && G.ship;
    t = t || (G && G.t) || 0;
    var out = { flying: null, ships: [], slips: [] };
    if (s) {
      var h = C && C.HULLS ? C.HULLS[s.hullId || 'talon'] : null;
      var at = s.docked && sys && sys.byId && sys.byId[s.docked];
      var starName = G.here ? G.here.name : '';
      out.flying = {
        name: s.shipName || (h ? h.name : 'your ship'), hullName: h ? h.name : (s.hullId || ''),
        where: (at ? 'docked at ' + at.name : 'in flight') + (starName ? ', ' + starName : ''),
        condition: hullPct(s.hullHp, s.hullId || 'talon'),
        crew: (s.crew || []).length,
        hold: holdWords(s.cargo, s.passengers),
        doing: 'flying her now'
      };
    }
    list(G).forEach(function (rec) {
      var hull = C && C.HULLS ? C.HULLS[rec.hullId] : null;
      var where, doing;
      /* TRADING ON YOUR ACCOUNT (fleettrade.js, 2026-12-28): where as a
       * house's hull, and what she is doing with what she has made. */
      var FTo = global.FleetTrade;
      if (rec.merchant && FTo && FTo.phaseOf) {
        where = rec.merchant.leg ? 'under way → ' + rec.merchant.leg.toName : (rec.portName || 'her port');
        doing = 'trading on your account: ' + FTo.phaseOf(rec, t).replace(/^trading /, '') + '  ·  ' + FTo.madeWords(rec, t);
      } else if (rec.trade && TFr) {
        var cc = TFr.contractFor(G, rec);
        where = rec.trade.leg ? 'under way → ' + rec.trade.leg.toName : (rec.portName || 'her port');
        doing = 'trading for ' + (cc ? cc.firmShort : 'a trading house') + ': ' + TFr.phaseOf(rec, t);
      } else if (rec.work) {
        where = 'working ' + rec.work.siteName + ' for ' + rec.work.portName;
        doing = 'on work orders: ' + workPhase(rec.work, t) +
                (rec.work.stopAfter !== undefined ? ', standing down after this run' : '');
      } else if (onStation(rec)) {
        where = 'on station ' + rec.order.meet.name;
        doing = 'holding where you called her to: order her on from your fleet desk or by FTL radio';
      } else if (rec.order) {
        where = 'under way → ' + rec.order.toName;
        doing = 'on orders: ' + (rec.order.meet ? 'with you' : 'alongside ' + rec.order.toName) + ' in ' + fmtEta(eta(rec, t));
        if (rec.order.jump) doing += ', by slipspace from ' + rec.order.jump.fromName;
      } else {
        where = (sys && sys.byId && sys.byId[rec.port] && !(rec.star && G.here && rec.star !== G.here.id))
          ? sys.byId[rec.port].name : (rec.portName || 'a port');
        doing = 'stored' + (rec.arrears > 0 ? ', ' + rec.arrears + ' cr berthing owed' : ', berth ' + berthFee(rec) + ' cr/week');
      }
      /* Following you, or off a berth: wing.js has the words (2026-12-23).
       * Null for every ship it has nothing to say about, and absent on a
       * build without it, where she reads as berthed at her last port. */
      var Wg = global.Wing, ww = Wg && Wg.words ? Wg.words(G, rec, sys, t) : null;
      if (ww) { if (ww.where) where = ww.where; doing = ww.doing; }
      if (rec.starName) where += ', ' + rec.starName;
      var here = berthedWithYou(G, rec);
      var off = offBerth(rec);
      out.ships.push({
        id: rec.id, name: rec.name, hullName: hull ? hull.name : rec.hullId,
        where: where, condition: hullPct(rec.hullHp, rec.hullId),
        crew: (rec.crew || []).length, hold: holdWords(rec.cargo, rec.passengers),
        doing: doing, partner: rec.partner ? rec.partner.name : null,
        berthedHere: here,
        /* Said in words, both ways: where the door is, and that this
         * screen is not it. */
        command: rec.partner ? rec.partner.name + '\'s ship: she flies with you, but she is not yours to command'
               /* Trading on your account, the hatch is not the door
                * (2026-12-28): Combat.commandRefusal refuses her. */
               : rec.merchant ? 'to take command, stand her down first'
               : here ? 'berthed here — walk to her hatch to take command'
               : onStation(rec) ? 'to take command, order her to a port and walk to her hatch'
               : off && rec.follow ? 'to take command, dock: she berths with you'
               : off ? 'to take command, order her to a port and walk to her hatch'
               : 'to take command, walk to her hatch where she\'s berthed'
      });
    });
    var slips = C && C.orders ? C.orders(G) : [];
    slips.forEach(function (o) {
      var oh = C.HULLS[o.hullId] || {};
      out.slips.push({ name: o.name || oh.name || o.hullId, hullName: oh.name || o.hullId,
                       where: (o.portName || 'a yard') + (o.starName ? ', ' + o.starName : ''),
                       eta: C.orderEta ? Math.max(0, C.orderEta(o, t)) : null });
    });
    return out;
  }

  var Fleet = {
    berthedWithYou: berthedWithYou, overview: overview, fmtEta: fmtEta,
    record: record, list: list, add: add, park: park, at: at, foldsWings: foldsWings, wingsStowed: wingsStowed,
    offBerth: offBerth, homeBody: homeBody, tradeWhy: tradeWhy,
    byId: byId, remove: remove, resale: resale, describe: describe,
    berthFee: berthFee, berthDue: berthDue, settle: settle, flagOf: flagOf,
    BERTH_WEEK: BERTH_WEEK, BERTH_CAP: BERTH_CAP,
    RESALE: RESALE,
    /* standing orders */
    canOrder: canOrder, quote: quote, order: order, meetHere: meetHere, holdOrbit: holdOrbit, settleWages: settleWages, planCome: planCome, come: come, onStation: onStation,
    corridorShip: corridorShip, STATION_KM: STATION_KM, JUMP_CLEAR_S: JUMP_CLEAR_S, CLOSE_UP_S: CLOSE_UP_S, CLOSE_UP_KM: CLOSE_UP_KM,
    eta: eta, planLeg: planLeg, forgetRoute: forgetRoute,
    routeFor: routeFor, syncRoutes: syncRoutes, tick: tick,
    orderAccel: orderAccel, massOf: massOf, pilotOf: pilotOf,
    capacityOf: capacityOf, report: report, fitted: fitted,
    /* work orders (mining rung 4) */
    planWork: planWork, startWork: startWork, recall: recall, bookWork: bookWork,
    bookAllWork: bookAllWork, workArrival: workArrival, workDone: workDone,
    workPhase: workPhase, skimSites: skimSites, legTimes: legTimes,
    ringSites: ringSites, workSites: workSites, planCut: planCut, loadOf: loadOf,
    miningGun: miningGun, CUT_SCOOP_S: CUT_SCOOP_S, CUT_TURNAROUND: CUT_TURNAROUND,
    WORK_TURNAROUND: WORK_TURNAROUND, SKIM_RATE: SKIM_RATE,
    systemFor: null,
    ORDER_PARK: ORDER_PARK, ORDER_BURN_LEG: ORDER_BURN_LEG, burnRate: burnRate,
    ORDER_THROTTLE_BASE: ORDER_THROTTLE_BASE,
    ORDER_THROTTLE_PER_RATING: ORDER_THROTTLE_PER_RATING
  };

  global.Fleet = Fleet;
  if (typeof module !== 'undefined' && module.exports) module.exports = Fleet;
})(typeof window !== 'undefined' ? window : globalThis);
