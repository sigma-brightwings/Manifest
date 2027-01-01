/* catalogue.js - every thing in the game, one entry each, for the in-game
 * catalogue page (2026-11-12).
 *
 * Astra: "can you launch the game with the market screen open and every
 * single item selectable and with its description in place, and the icon,
 * rotating as it is designed to do? My wife wants a sort of gameopedia; and
 * that's something I think players will want also." Then: "let's do the full
 * catalogue and tie it in to the help screen."
 *
 * READ STRAIGHT FROM THE LIVE TABLES, never a copy. The same rule
 * tools/catalogue.cjs follows, and for the same reason: a catalogue that is
 * maintained by hand is a catalogue that lies by the second patch. Add a gun
 * to Combat.GUNS and it is in here, with its numbers and its copy, without
 * anybody remembering to come back.
 *
 * WHAT IS LEFT OUT, DELIBERATELY. An `unlisted` item is one whose whole
 * point is that it cannot be bought - the forged transponder, the shielded
 * array that is a guild reward. Printing those in a reference page would
 * hand the player the end of a chain he has not walked yet. So they appear
 * only once he actually has one, and then they appear for good.
 */
(function (global) {
  'use strict';

  function num(v) { return typeof v === 'number' && isFinite(v); }
  function fmt(v) { return num(v) ? String(Math.round(v * 100) / 100) : ''; }

  /* ---- THE GROUPS -------------------------------------------------------
   * By what a thing IS to a pilot, not by which table it happens to live
   * in: a gun and a turret hang on the same rail, a magnetometer and a
   * gravimeter are both something you point at a world. */
  var EQ_GROUP = {
    gun: 'weapons', turret: 'weapons',
    shield: 'defences', shroud: 'defences', ecm: 'defences',
    heatshield: 'defences', sinkrack: 'defences', decoyrack: 'defences',
    /* THE SENSORS ARE THREE SHELVES, NOT ONE (2027-01-01, the owner's
     * decision of 2026-12-31). Until today every receiver was 'sensors':
     * "what you point at a world, a ship or a market". On the yard's BUY
     * list that put a hull scanner between a gravimeter and a sounder, and
     * the survey ladders could not be told apart. Survey equipment reads a
     * WORLD and has its own heading, with its families set apart (SURVEY,
     * below); hull and combat scanners read a SHIP; the market array and
     * the trade analyser read a MARKET. The catalogue page follows the
     * same split, because this table is the one rule both are read from. */
    scanner: 'shipscan', analyser: 'tradeinst', portanalyser: 'tradeinst',
    survey: 'survey', magnet: 'survey', gravity: 'survey', sounder: 'survey',
    cruisedrive: 'drives', slipslipdrive: 'drives', slipmildrive: 'drives',
    slipbaffle: 'drives', slipanchor: 'drives',
    reactor: 'fittings', transponder: 'fittings', hab: 'fittings',
    skimmer: 'fittings', scoop: 'fittings'
  };
  var GROUPS = [
    { id: 'weapons',   label: 'WEAPONS',    note: 'what hangs on a hardpoint' },
    { id: 'defences',  label: 'DEFENCES',   note: 'shields, shrouds and what you throw behind you' },
    { id: 'drives',    label: 'DRIVES',     note: 'cruise, slipspace, and the kit that quiets them' },
    /* (2027-01-01: these three were one group, SENSORS, "what you point
     * at a world, a ship or a market". See EQ_GROUP.) */
    { id: 'survey',    label: 'SURVEY EQUIPMENT',  note: 'what you point at a world' },
    { id: 'shipscan',  label: 'SHIP SCANNERS',     note: 'what you point at a ship' },
    { id: 'tradeinst', label: 'TRADE INSTRUMENTS', note: 'what you point at a market' },
    { id: 'fittings',  label: 'FITTINGS',   note: 'power, papers, people and intakes' },
    { id: 'stores',    label: 'STORES',     note: 'spent when you use them' },
    { id: 'hulls',     label: 'HULLS',      note: 'the ships themselves' },
    { id: 'goods',     label: 'TRADE GOODS', note: 'what fills a hold, and what it is worth' },
    { id: 'modules',   label: 'STATION',    note: 'what a Crawler carries out and bolts down' }
  ];

  /* ---- THE SURVEY FAMILIES (2027-01-01) ---------------------------------
   * Survey equipment is four kinds of instrument, and three of them are a
   * ladder of classes: the number is the item's own field (survey 1-4,
   * gravity 1-4, sounder 1-3), the one the instruments themselves are
   * read by, so a class printed here cannot drift from what the thing
   * does. The magnetometer is one instrument and has no ladder, so it
   * carries no class. The order is the owner's, 2026-12-31. */
  var SURVEY = [
    { kind: 'survey',  label: 'Surface and ore survey', field: 'survey' },
    { kind: 'gravity', label: 'Gravity, for interiors', field: 'gravity' },
    { kind: 'sounder', label: 'Atmosphere',             field: 'sounder' },
    { kind: 'magnet',  label: 'Magnetic field',         field: null }
  ];
  var ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
  function groupOf(it) { return (it && EQ_GROUP[it.kind]) || 'fittings'; }
  function familyAt(it) {
    for (var i = 0; it && i < SURVEY.length; i++) if (SURVEY[i].kind === it.kind) return i;
    return -1;
  }
  /* { family, label, n, roman } for a survey instrument; n is 0 and roman
   * '' where the family has no ladder. null for anything else. */
  function classOf(it) {
    var at = familyAt(it);
    if (at < 0) return null;
    var f = SURVEY[at], n = f.field && num(it[f.field]) ? it[f.field] : 0;
    return { family: f.kind, label: f.label, n: n, roman: ROMAN[n] || (n ? String(n) : '') };
  }

  /* ---- THE SHELF, AS A SHOP LAYS IT OUT (2027-01-01) ---------------------
   * A list of things for sale, under the headings above: the yard's BUY
   * tab calls this with the port's stock, so the shop and the catalogue
   * page are sorted into groups by the one table and cannot disagree.
   *
   * `list` is anything; `itemOf(e)` gives the equipment record of an
   * entry. Returns, in order: { head: group } for a heading, { sub: label }
   * for a survey family's own line, and { entry: e, cls: classOf } for a
   * thing. A heading with nothing under it is not returned. Inside a
   * heading the entries keep the order they came in (the port's own stock
   * order), except the survey families, which stand in SURVEY's order with
   * their classes ascending. */
  function shelve(list, itemOf) {
    var by = {}, out = [];
    (list || []).forEach(function (e, i) {
      var it = itemOf ? itemOf(e) : e;
      if (!it) return;
      var g = groupOf(it);
      (by[g] || (by[g] = [])).push({ e: e, it: it, i: i });
    });
    GROUPS.forEach(function (g) {
      var rows = by[g.id];
      if (!rows || !rows.length) return;
      out.push({ head: g });
      if (g.id !== 'survey') {
        rows.forEach(function (r) { out.push({ entry: r.e, cls: null }); });
        return;
      }
      rows.sort(function (a, b) {
        var fa = familyAt(a.it), fb = familyAt(b.it);
        if (fa !== fb) return fa - fb;
        var ca = classOf(a.it).n, cb = classOf(b.it).n;
        return ca !== cb ? ca - cb : a.i - b.i;
      });
      var last = -1;
      rows.forEach(function (r) {
        var f = familyAt(r.it);
        if (f !== last) { out.push({ sub: SURVEY[f].label, family: SURVEY[f].kind }); last = f; }
        out.push({ entry: r.e, cls: classOf(r.it) });
      });
    });
    return out;
  }

  /* Does the player have one, so an unlisted item may be shown? */
  /* Fitted to a hull, as the yard fits it: the slot map (`fit`, slot key
   * -> item id). `fittings` was asked first and is kept for an old shape,
   * but nothing in the game sets it (2026-11-22, found beside the
   * gravimeter that read it), so a fitted unlisted item only ever showed
   * through `seenItems`. */
  function fittedOn(s, id) {
    if (!s) return false;
    if (s.fittings && s.fittings.indexOf(id) >= 0) return true;
    if (s.fit && typeof s.fit === 'object') {
      for (var k in s.fit) if (s.fit[k] === id) return true;
    }
    return false;
  }
  function owns(G, id) {
    if (!G) return true;                      // no career: a tool asking
    var s = G.ship;
    if (fittedOn(s, id)) return true;
    if (G.seenItems && G.seenItems[id]) return true;
    /* Parked ships count: a thing you own is a thing you have seen. */
    var F = G.fleet;
    if (F && F.length) {
      for (var i = 0; i < F.length; i++) {
        var f = F[i];
        if (fittedOn(f, id)) return true;
      }
    }
    return false;
  }

  /* ---- EQUIPMENT -------------------------------------------------------- */
  function equipment(G) {
    var C = global.Combat;
    if (!C || !C.EQUIPMENT) return [];
    var out = [], seen = {};
    Object.keys(C.EQUIPMENT).forEach(function (k) {
      var it = C.EQUIPMENT[k];
      /* EQUIPMENT carries legacy aliases pointing at the same object, so
       * key off the item's own id rather than the table key. */
      if (!it || !it.id || seen[it.id]) return;
      seen[it.id] = true;
      if (it.unlisted && !owns(G, it.id)) return;
      out.push({
        id: it.id, name: it.name || it.id, price: it.price,
        group: groupOf(it),
        /* cls (2027-01-01): a survey instrument's family and class. */
        kind: it.kind || '', eq: it, model: 'eq_' + it.id, cls: classOf(it),
        slot: it.slot || '', grey: !!it.grey, unlisted: !!it.unlisted,
        prose: [it.pitch, it.blurb !== it.pitch ? it.blurb : null].filter(Boolean).join('  ')
      });
    });
    return out;
  }

  /* ---- STORES (spent when used) ---------------------------------------- */
  function stores(G) {
    var C = global.Combat, MD = global.MassDriver, out = [];
    if (!C) return out;
    Object.keys(C.MISSILES || {}).forEach(function (k) {
      var m = C.MISSILES[k];
      if (!m) return;
      var specs = [];
      if (num(m.dmg)) specs.push(['Damage', m.dmg + ' per hit']);
      if (num(m.range)) specs.push(['Range', m.range + ' km']);
      if (num(m.speed)) specs.push(['Speed', fmt(m.speed) + ' km/s']);
      out.push({ id: m.id || k, name: m.name || k, price: m.price, group: 'stores',
                 kind: 'missile', model: 'con_' + (m.id || k), specs: specs,
                 prose: [m.pitch, m.blurb !== m.pitch ? m.blurb : null].filter(Boolean).join('  ') });
    });
    if (C.DECOY) out.push({ id: 'decoy', name: 'Decoy charge', price: C.DECOY.price,
      group: 'stores', kind: 'decoy', model: 'con_decoy',
      specs: num(C.DECOY.life) ? [['Burns for', C.DECOY.life + ' s']] : [],
      prose: C.DECOY.pitch || '' });
    if (C.SINK) out.push({ id: 'sink', name: 'Heat sink charge', price: C.SINK.price,
      group: 'stores', kind: 'sink', model: 'con_sink',
      specs: num(C.SINK.heat) ? [['Dumps', C.SINK.heat + ' heat']] : [],
      prose: C.SINK.pitch || '' });
    if (MD && MD.SLUG_PRICE_T) out.push({ id: 'slugs', name: 'Driver slugs', price: MD.SLUG_PRICE_T,
      group: 'stores', kind: 'ammunition', model: 'con_slugs',
      specs: [['Sold by', 'the tonne'], ['Rounds', '40 per tonne'], ['Each', 'about 25 kg']],
      prose: 'Twenty-five kilos each. You will feel every one leave.' });
    return out;
  }

  /* ---- HULLS ----------------------------------------------------------- */
  function hulls() {
    var C = global.Combat;
    if (!C || !C.HULLS) return [];
    var out = [], seen = {};
    Object.keys(C.HULLS).forEach(function (k) {
      var h = C.HULLS[k], id = h && (h.id || k);
      if (!h || !id || seen[id]) return;
      seen[id] = true;
      var specs = [];
      if (h.size) specs.push(['Class', String(h.size)]);
      if (num(h.cargoCap)) specs.push(['Hold', h.cargoCap + ' t']);
      if (num(h.dryMass)) specs.push(['Dry mass', h.dryMass + ' t']);
      if (num(h.hullMax)) specs.push(['Hull', String(h.hullMax)]);
      if (num(h.thrustKN)) specs.push(['Thrust', h.thrustKN + ' kN']);
      if (num(h.fuelCap)) specs.push(['Jump fuel', h.fuelCap + ' t']);
      if (num(h.thrusterCap)) specs.push(['Reaction mass', h.thrusterCap + ' t']);
      if (num(h.crewMax)) specs.push(['Berths', String(h.crewMax)]);
      out.push({ id: id, name: h.name || id, price: h.price, group: 'hulls',
                 kind: 'hull', model: 'hull_' + id, hull: h, specs: specs,
                 prose: [h.pitch, h.blurb !== h.pitch ? h.blurb : null].filter(Boolean).join('  ') });
    });
    return out;
  }

  /* ---- TRADE GOODS ----------------------------------------------------- */
  /* CONTRABAND IS ITS OWN TABLE. Eco.CONTRABAND sits beside COMMODITIES
   * rather than inside it, so reading only the one list quietly dropped a
   * whole category of cargo off the page. Both, and the severity named:
   * what the ladder costs you is the single most useful thing a pilot
   * looking this up wants to know. */
  var SEVERITY_WORD = { 1: 'severity 1 - a fine and a black mark',
                        2: 'severity 2 - impounded, and they remember',
                        3: 'severity 3 - they will shoot' };

  function goods() {
    var Eco = global.Eco || global.Economy;
    if (!Eco || !Eco.COMMODITIES) return [];
    var list = Eco.COMMODITIES.concat(Eco.CONTRABAND || []);
    return list.map(function (c) {
      var specs = [];
      if (num(c.base)) specs.push(['Base price', c.base + ' cr/t']);
      if (c.tier !== undefined) specs.push(['Tier', String(c.tier)]);
      if (c.cat) specs.push(['Class', String(c.cat)]);
      if (c.fuel) specs.push(['Use', 'jump fuel']);
      if (c.contraband) {
        specs.push(['Carrying it', SEVERITY_WORD[c.severity] ||
                                   ('severity ' + (c.severity || '?'))]);
      }
      if (c.traits && c.traits.perishable) specs.push(['Keeps', 'badly - it is on a clock']);
      return { id: c.id, name: c.name || c.id, price: c.base, group: 'goods',
               kind: 'good', model: 'good_' + c.id, specs: specs,
               contraband: !!c.contraband, severity: c.severity || 0,
               prose: c.blurb || c.desc || c.pitch || '' };
    });
  }

  /* ---- STATION MODULES AND BAY CRAFT ----------------------------------- */
  function modules() {
    var Cn = global.Construction, out = [];
    if (!Cn) return out;
    (Cn.CRATES || []).forEach(function (m) {
      if (!m || !m.id) return;
      var specs = [];
      if (m.size) specs.push(['Size', String(m.size)]);
      if (num(m.days)) specs.push(['Builds in', m.days + (m.days === 1 ? ' day' : ' days')]);
      if (num(m.power)) specs.push(['Power', m.power + ' MW']);
      if (num(m.tonnes || m.mass)) specs.push(['Mass', (m.tonnes || m.mass) + ' t']);
      if (m.serves) specs.push(['Serves', [].concat(m.serves).join(', ')]);
      out.push({ id: m.id, name: m.name || m.id, price: m.price || m.cost, group: 'modules',
                 kind: 'crate', model: 'mod_' + m.id, specs: specs,
                 prose: m.blurb || m.pitch || m.about || '' });
    });
    Object.keys(Cn.CRAFT || {}).forEach(function (k) {
      var c = Cn.CRAFT[k], id = c && (c.id || k);
      if (!c || !id) return;
      var specs = [];
      if (c.size) specs.push(['Pad', 'class ' + c.size]);
      if (num(c.unpack) && c.unpack > 0) specs.push(['Unpacks crates', fmt(c.unpack) + ' per day']);
      if (num(c.ferry) && c.ferry > 0) specs.push(['Ferries crew', fmt(c.ferry) + ' per day']);
      if (!c.unpack && !c.ferry && c.kind) specs.push(['Kind', String(c.kind)]);
      if (num(c.mass)) specs.push(['Mass', c.mass + ' t']);
      out.push({ id: id, name: c.name || id, price: c.price || c.cost, group: 'modules',
                 kind: 'craft', model: 'mod_' + id, specs: specs,
                 prose: c.blurb || c.pitch || '' });
    });
    return out;
  }

  /* ---- THE WHOLE THING -------------------------------------------------
   * Groups in the order above, each with its entries sorted the way a
   * reader wants them: cheapest first inside a kind, so a ladder reads as
   * a ladder. */
  function all(G) {
    return equipment(G).concat(stores(G), hulls(), goods(), modules());
  }

  /* THE WIKI HALF (lore.js, 2026-11-13): factions, port patterns and the
   * descriptions of world, star and government types. Kept in its own file
   * because it is a different shape of thing — a government has no price and
   * a faction is not something you can own — but shown on the same page,
   * because Astra asked for one place to look rather than two.
   *
   * Appended rather than interleaved, so the item tabs a player already
   * knows stay exactly where they were. */
  function loreGroups(G) {
    var L = global.Lore;
    return L && L.groups ? L.groups(G) : [];
  }

  function groups(G) {
    var items = all(G), by = {};
    items.forEach(function (e) { (by[e.group] || (by[e.group] = [])).push(e); });
    return GROUPS.map(function (g) {
      var list = (by[g.id] || []).slice();
      list.sort(function (a, b) {
        /* Survey equipment stands in its families' own order (2027-01-01),
         * as the yard's shelf has it, and not by the spelling of the kind. */
        if (g.id === 'survey' && a.kind !== b.kind) return familyAt(a) - familyAt(b);
        if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
        var pa = num(a.price) ? a.price : 1e12, pb = num(b.price) ? b.price : 1e12;
        if (pa !== pb) return pa - pb;
        return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
      });
      return { id: g.id, label: g.label, note: g.note, items: list };
    }).filter(function (g) { return g.items.length > 0; }).concat(loreGroups(G));
  }

  function find(G, id) {
    var items = all(G);
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    var L = global.Lore;
    return (L && L.find) ? L.find(G, id) : null;
  }

  /* The item count, and the whole page's count. They are different numbers
   * and both get asked for: the first is "how much can I buy", the second
   * is "how much is written down". */
  function count(G) { return all(G).length; }
  function pageCount(G) {
    var n = all(G).length;
    loreGroups(G).forEach(function (g) { n += g.items.length; });
    return n;
  }

  /* Remember that the player has laid eyes on something, so an unlisted
   * item he has owned and sold stays in his reference. */
  function note(G, id) {
    if (!G || !id) return;
    G.seenItems = G.seenItems || {};
    G.seenItems[id] = 1;
  }

  /* EVERYTHING ABOARD, NOTED (2026-11-14). Astra's rule for what counts as
   * having laid eyes on a thing: anything you have ever held.
   *
   * A SWEEP RATHER THAN A note() AT EACH ACQUISITION, deliberately. note()
   * above was written, exported and documented when this file was built,
   * and then called from precisely nowhere - the bug hunt found it with
   * the record it fills still empty, and `owns` reading a map nothing ever
   * wrote. A dozen scattered calls at every place a thing can reach your
   * hold - bought, looted, salvaged, scooped, traded for, handed over,
   * pulled off a wreck - is the shape that rots again the first time a
   * thirteenth way is added and nobody remembers this list. One sweep over
   * what you are holding catches all of them, and catches the ones nobody
   * has written yet.
   *
   * Cheap on purpose: a hold and a fit are tens of entries, not thousands,
   * and writing a 1 over a 1 costs nothing. */
  function noteHeld(G) {
    if (!G) return;
    var s = G.ship, i, j;
    if (s) {
      if (s.hullId) note(G, s.hullId);
      if (s.fittings) for (i = 0; i < s.fittings.length; i++) note(G, s.fittings[i]);
      if (s.fit && typeof s.fit === 'object') for (var sk in s.fit) if (s.fit[sk]) note(G, s.fit[sk]);
      if (s.cargo) {
        for (var cid in s.cargo) {
          if (Object.prototype.hasOwnProperty.call(s.cargo, cid) && s.cargo[cid] > 0) note(G, cid);
        }
      }
      /* A Crawler's bolted-down modules are things you own too. */
      if (s.modules) for (i = 0; i < s.modules.length; i++) {
        var md = s.modules[i];
        note(G, md && md.id ? md.id : md);
      }
    }
    /* A hull parked at a berth is still a hull you have owned. */
    var F = G.fleet;
    if (F && F.length) {
      for (i = 0; i < F.length; i++) {
        var f = F[i];
        if (!f) continue;
        if (f.hullId) note(G, f.hullId);
        if (f.fittings) for (j = 0; j < f.fittings.length; j++) note(G, f.fittings[j]);
        if (f.fit && typeof f.fit === 'object') for (var fk in f.fit) if (f.fit[fk]) note(G, f.fit[fk]);
      }
    }
  }

  var Catalogue = {
    GROUPS: GROUPS, EQ_GROUP: EQ_GROUP,
    SURVEY: SURVEY, groupOf: groupOf, classOf: classOf, shelve: shelve,
    equipment: equipment, stores: stores, hulls: hulls, goods: goods,
    modules: modules, all: all, groups: groups, find: find, count: count,
    loreGroups: loreGroups, pageCount: pageCount,
    note: note, noteHeld: noteHeld, owns: owns
  };
  global.Catalogue = Catalogue;
  if (typeof module !== 'undefined' && module.exports) module.exports = Catalogue;
})(typeof window !== 'undefined' ? window : globalThis);
