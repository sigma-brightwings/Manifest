/* supply.js - a war's supply as four lines a side (2027-01-01).
 *
 * Decided with Astra: a war economy is shown without counting every tonne of
 * it. Tonnes are counted in your own hold, where choosing what fits is a real
 * decision. Anything bigger than your ship is a LINE: open, thin or cut, with
 * a number of days left.
 *
 *   FOUR A SIDE   fuel, alloys and parts, motors, missiles. Each runs from one
 *                 named station to the front.
 *   DAYS          what the side has put by at the front, in days of fighting.
 *                 An open line adds to it slowly; a thin one cannot keep up; a
 *                 cut one adds nothing. At none the line is DRY, and every dry
 *                 day tells on that side's chances.
 *   A CUT COSTS   TIME, not the line. The next works back is usually only a
 *                 few light years further out (measured, eight galaxies), so
 *                 a side whose line is cut switches to it, and that takes two
 *                 weeks. Whoever runs dry in the gap pays for it.
 *   THEY ANSWER   once a month each side goes for the other's shortest line.
 *                 Word of it gets about ten days before.
 *   A NEUTRAL     sells to a side that has run dry, at a price, until its own
 *                 line is back. That can be stopped too.
 *   NO MOTORS,    no missiles: an arsenal with no motors stops as well.
 *
 * ONE WAR UNDER THREE SETS OF RULES. G.warRules is what a career shows and
 * asks of you ('headlines', 'lines', 'tonnes'); the war underneath is the same
 * in all three, so a seed is the same galaxy for everybody and the choice can
 * be changed at any time (works.js has what it does to a works of your own).
 *
 * A RAIL, like the war it belongs to. The state on a day is replayed from the
 * day the war began, the seed's own rolls and your dated deeds
 * (G.warDeeds, kind 'line'); nothing ticks and nothing of it is saved. A deed
 * moves nothing before its own date.
 *
 * WHAT IT DOES TO THE WAR is the difference you made: the dry days as they
 * were, less the dry days there would have been without you (shift). So a war
 * you never touch is, to the last digit, the war the seed always had. It sits
 * under the same cap as every other push (Wars.ODDS_CAP).
 */
(function (global) {
  'use strict';
  var DAY = 86400;
  function W() { return global.Wars; }
  function F() { return global.Warfront; }
  function E() { return global.Economy; }

  /* `start` is the days put by when the war opens, half that for the line
   * behind the thing a side is shortest of (Warfront.needs). `worth` is a
   * day of it in Warfront.WORTH's tonnes of alloy: a day of missiles is 5 t of
   * munitions, a day of motors 10 t, a day of parts 5 t of ship parts or 20 t
   * of alloys, a day of fuel 40 t of hydrogen or about 3 t of fissiles. Set so
   * one hold in a small freighter is worth a few days; a guess, like STEP.
   * `cost` is what a dry day takes off that side's chances. */
  var LINES = [
    { id: 'fuel',     name: 'Fuel',             start: 40, worth: 10, cost: 0.004, goods: ['hydrogen', 'fissile', 'milfuel'], role: null },
    { id: 'parts',    name: 'Alloys and parts', start: 25, worth: 20, cost: 0.004, goods: ['shipparts', 'alloys'], role: 'partsworks' },
    { id: 'motors',   name: 'Motors',           start: 18, worth: 20, cost: 0.002, goods: ['motors'], role: 'powdermill' },
    { id: 'missiles', name: 'Missiles',         start: 20, worth: 25, cost: 0.004, goods: ['munitions', 'chips'], role: 'arsenal' }
  ];
  var BY = {}, LINE_OF = {};
  LINES.forEach(function (l) { BY[l.id] = l; l.goods.forEach(function (c) { LINE_OF[c] = l.id; }); });
  var CAP = 60;             // days; nobody's depots at a front hold more
  var GAIN = 0.3;           // an open line puts this much of a day by, each day
  var THIN = 0.5;           // a thin one falls short by this much
  var SWITCH_D = 14, SPARE_D = 7;   // to the next works back; with one of yours standing by
  var NEUTRAL_D = 5;        // dry this long before a neutral sells
  var MOVE_D = 30, WARN_D = 10, FIRST_D = 14;   // a move a month, word of it ten days before
  var RAID_THIN_D = 15, GUARD_D = 30, BAR_D = 30;
  var CUT_DAYS = 4;         // days' worth kept from a line AT ITS SOURCE that cut it, or brought that open it
  var SOURCES = 3;

  function hash(s) { return (global.RNG.hashString(s) % 10007) / 10007; }
  function dayOf(w, t) { return Math.floor((t - w.t0) / DAY + 1e-9); }
  function lengthOf(w) { return Math.round((w.t1 - w.t0) / DAY); }

  /* ---- the replay ----------------------------------------------------------
   * { days: [...], dry, news, at } for a war and the line deeds in it. Cost:
   * eight lines over at most 180 days. Cached by the deeds. */
  function deedsOf(list, w) {
    return (list || []).filter(function (e) { return e && e.kind === 'line' && e.war === w.id; });
  }
  var runs = {};
  function replay(gal, w, deeds) {
    var key = gal.seed + '|' + w.id + '|' + w.t0 + '|' + deeds.map(function (e) {
      return e.act + e.side + e.line + e.v + '@' + Math.round(e.t / 60); }).join(';');
    if (runs[key]) return runs[key];
    var n = lengthOf(w), sides = [w.att, w.def], st = {}, out = { days: [], dry: {}, moves: [], cost: {} };
    sides.forEach(function (s) {
      var need = F() ? LINE_OF[F().needs(gal, s)] : null;
      st[s] = {}; out.dry[s] = {}; out.cost[s] = 0;
      LINES.forEach(function (l) {
        st[s][l.id] = { res: l.start * (l.id === need ? 0.5 : 1), src: 0, cut: 0, thin: 0, guard: -1, bar: -1, spare: false, dryFor: 0 };
        out.dry[s][l.id] = [];
      });
    });
    function cutIt(x, d) {
      if (x.cut) return false;
      x.cut = d + (x.spare ? SPARE_D : SWITCH_D); x.src++; x.thin = 0;
      return true;
    }
    function thinnest(s) {
      var best = null;
      LINES.forEach(function (l) { var x = st[s][l.id]; if (!x.cut && (!best || x.res < st[s][best].res)) best = l.id; });
      return best;
    }
    for (var d = 0; d < n; d++) {
      /* The switch is made. */
      sides.forEach(function (s) { LINES.forEach(function (l) { var x = st[s][l.id]; if (x.cut && d >= x.cut) x.cut = 0; }); });
      /* THEIR MOVES, before the day's deeds: what a side picks on the morning
       * the word gets out cannot depend on what you do that afternoon. */
      sides.forEach(function (by, bi) {
        var on = sides[1 - bi];
        for (var k = 0; ; k++) {
          var at = FIRST_D + k * MOVE_D + Math.floor(hash(gal.seed + '|move|' + w.id + '|' + by + '|' + k) * 10);
          if (at - WARN_D > d) break;
          if (at - WARN_D === d) { var ln = thinnest(on); if (ln && at < n) out.moves.push({ by: by, on: on, line: ln, word: d, at: at, src: st[on][ln].src }); }
          if (at === d) {
            var mv = out.moves.filter(function (m) { return m.by === by && m.at === d; })[0];
            if (!mv) continue;
            var x = st[on][mv.line];
            if (x.guard >= d) mv.came = 'guarded';
            else if (hash(gal.seed + '|how|' + w.id + '|' + by + '|' + k) < 0.5) mv.came = cutIt(x, d) ? 'cut' : 'late';
            else { x.thin = d + RAID_THIN_D; mv.came = 'thin'; }
          }
        }
      });
      deeds.forEach(function (e) {
        if (Math.max(0, dayOf(w, e.t)) !== d || !st[e.side] || !st[e.side][e.line]) return;
        var x = st[e.side][e.line];
        if (e.act === 'add') x.res = Math.min(CAP, x.res + e.v);
        else if (e.act === 'deny') x.res = Math.max(0, x.res - e.v);
        else if (e.act === 'cut') cutIt(x, d);
        else if (e.act === 'open') { x.cut = 0; x.thin = 0; }
        else if (e.act === 'guard') x.guard = d + GUARD_D;
        else if (e.act === 'bar') x.bar = d + BAR_D;
        else if (e.act === 'spare') x.spare = true;
      });
      var snap = {};
      sides.forEach(function (s) {
        snap[s] = {};
        LINES.forEach(function (l) {
          var x = st[s][l.id], mo = st[s].motors;
          /* An arsenal waits for its motors. */
          var starved = l.id === 'missiles' && !x.cut && mo.res <= 0 && mo.dryFor > 0;
          var how = x.cut ? 'cut' : starved ? 'starved' : x.thin > d ? 'thin' : 'open';
          var neutral = x.dryFor >= NEUTRAL_D && how !== 'open' && x.bar < d;
          snap[s][l.id] = { how: how, res: x.res, src: x.src, cut: x.cut, thin: x.thin, guard: x.guard >= d, neutral: neutral, spare: x.spare };
          x.res = Math.max(0, Math.min(CAP, x.res + (how === 'open' ? GAIN : how === 'thin' ? -THIN : -1)));
          if (x.res <= 0) {
            x.dryFor++;
            out.cost[s] += l.cost * (neutral ? 0.5 : 1);
            var iv = out.dry[s][l.id], last = iv[iv.length - 1];
            if (last && last[1] === d) last[1] = d + 1; else iv.push([d, d + 1]);
          } else x.dryFor = 0;
        });
      });
      out.days.push(snap);
    }
    if (Object.keys(runs).length > 60) runs = {};
    runs[key] = out;
    return out;
  }

  /* What your hand on the lines is worth to the attacker, for Wars.history.
   * Nothing at all in a war with no line deed in it. */
  function shift(gal, w, list) {
    var mine = deedsOf(list, w);
    if (!mine.length) return 0;
    var a = replay(gal, w, mine).cost, b = replay(gal, w, []).cost;
    return (a[w.def] - b[w.def]) - (a[w.att] - b[w.att]);
  }

  /* When each of a side's war goods is dry, for the prices: { cid: [[from, to]] }
   * in the game's seconds (Economy.warLevel). */
  function dryOf(gal, G, w, side) {
    var r = replay(gal, w, deedsOf(G && G.warDeeds, w)), out = null;
    LINES.forEach(function (l) {
      var iv = r.dry[side] && r.dry[side][l.id];
      if (!iv || !iv.length) return;
      out = out || {};
      l.goods.forEach(function (c) { out[c] = iv.map(function (x) { return [w.t0 + x[0] * DAY, w.t0 + x[1] * DAY]; }); });
    });
    return out;
  }

  /* ---- where each line runs from -------------------------------------------
   * The nearest works of each kind to the front, in that side's own space, by
   * name, SOURCES of them; the fuel from whoever skims it. Real stations: the
   * systems are generated to read them (about ten a side, 10 ms each), a few
   * at a time by warm(), and only the names are kept. */
  var found = {};
  function jobFor(gal, G, w, who) {
    var key = gal.seed + '|' + w.id + '|' + who;
    if (found[key]) return found[key];
    var Wr = W(), D = global.Galaxy.distance3, front = gal.stars.filter(function (s) { return s.id === w.star; })[0];
    var own = who === w.att || who === w.def;
    var stars = !front ? [] : gal.stars.filter(function (s) {
      if (!s.factionId) return false;
      return s.factionId === who || (Wr.ownerAt(gal, G, s.id, w.t0) === who && (own || s.id !== w.star));
    }).map(function (s) { return { s: s, ly: D(s, front) }; }).sort(function (a, b) { return a.ly - b.ly || (a.s.id < b.s.id ? -1 : 1); });
    return (found[key] = { stars: stars, i: 0, by: { fuel: [], parts: [], motors: [], missiles: [] }, done: !stars.length });
  }
  function step(gal, j) {
    var Eco = E(), short = LINES.filter(function (l) { return j.by[l.id].length < SOURCES; });
    while (j.i < j.stars.length && short.length) {
      var x = j.stars[j.i++];
      var may = short.filter(function (l) { return !l.role || hashShare(l.role, x.s.seed) < Eco.TUNE.worksShare[l.role]; });
      if (!may.length) continue;
      var sys = global.Gen.generateSystem(x.s.seed, global.Galaxy.systemOpts(gal, x.s));
      may.forEach(function (l) {
        var best = null, most = 0;
        sys.ports.forEach(function (p) {
          if (!p.market || p.classified || p.market.blackMarket) return;
          var q = l.role ? (p.forceRole === l.role ? 1 : 0) : ((p.market.rows.hydrogen && p.market.rows.hydrogen.exporter && p.market.rows.hydrogen.prod) || 0);
          if (q > most) { most = q; best = p; }
        });
        if (best) j.by[l.id].push({ star: x.s.id, starName: x.s.name, port: best.id, name: best.name, ly: x.ly });
      });
      if (j.i >= j.stars.length || !LINES.some(function (l) { return j.by[l.id].length < SOURCES; })) j.done = true;
      return;
    }
    j.done = true;
  }
  /* generate.js attachWorks' own roll, so a system that cannot have one is
   * never built to find that out. */
  function hashShare(role, seed) { return (global.RNG.hashString('works|' + role + '|' + seed) % 1000) / 1000; }
  function sources(gal, G, w, who) {
    var j = jobFor(gal, G, w, who);
    while (!j.done) step(gal, j);
    return j.by;
  }
  /* A system's worth of that, for a caller with a frame to draw. True when
   * every war on now has its names. */
  function warm(gal, G, t) {
    var l = W().warsAt(gal, G, t);
    for (var i = 0; i < l.length; i++) {
      var who = [l[i].att, l[i].def, neutralOf(gal, l[i])];
      for (var k = 0; k < who.length; k++) {
        if (!who[k]) continue;
        var j = jobFor(gal, G, l[i], who[k]);
        if (!j.done) { step(gal, j); return false; }
      }
    }
    return true;
  }
  /* Who sells to a side that runs dry: an empire not in it, or where there are
   * only two, one of the lesser powers. */
  function neutralOf(gal, w) {
    var fs = (gal.factions || []).filter(function (f) { return !f.outlaw && f.parentId !== 'outlaw' && f.id !== w.att && f.id !== w.def; });
    var big = fs.filter(function (f) { return !f.parentId; }), from = big.length ? big : fs;
    return from.length ? from[Math.floor(hash(gal.seed + '|neutral|' + w.id) * from.length)].id : null;
  }
  function pickSrc(list, k) { return list && list.length ? list[k % list.length] : null; }

  /* ---- the board ------------------------------------------------------------ */
  /* A side's four lines at t, in LINES' order. */
  function linesAt(gal, G, w, side, t) {
    var r = replay(gal, w, deedsOf(G && G.warDeeds, w)), n = r.days.length;
    var d = Math.max(0, Math.min(n - 1, dayOf(w, t))), day = r.days[d] && r.days[d][side];
    if (!day) return [];
    var src = sources(gal, G, w, side), nt = neutralOf(gal, w);
    return LINES.map(function (l) {
      var x = day[l.id], o = { id: l.id, name: l.name, how: x.how, days: x.res, guard: x.guard, spare: x.spare, side: side };
      /* While it is cut the source named is the one that was lost. */
      o.from = pickSrc(src[l.id], x.cut ? x.src - 1 : x.src);
      if (x.cut) { o.next = pickSrc(src[l.id], x.src); o.back = Math.max(1, x.cut - d); }
      if (x.thin > d && !x.cut) o.back = x.thin - d;
      if (x.neutral && nt) o.neutral = { who: nt, from: pickSrc(sources(gal, G, w, nt)[l.id], 0) };
      var mv = r.moves.filter(function (m) { return m.on === side && m.line === l.id && m.word <= d && d < m.at; })[0];
      if (mv) o.raid = { by: mv.by, days: mv.at - d };
      return o;
    });
  }
  /* The shortest of them, for one line of text and for the job boards. */
  function shortest(gal, G, w, side, t) {
    return linesAt(gal, G, w, side, t).sort(function (a, b) { return a.days - b.days; })[0] || null;
  }

  /* ---- your hand ------------------------------------------------------------
   * Called by Warfront.supplied with everything that gets to a side's ports or
   * never will. Whole days go on the record as deeds; what is left over waits
   * in G.warWork. Returns what to tell the pilot, or null. */
  function book(G, w) {
    var all = G.warWork = G.warWork || {}, b = all[w.id] = all[w.id] || { at: 0, v: 0, side: w.side, foe: w.foe };
    return (b.lines = b.lines || {});
  }
  function write(G, w, side, line, act, v, t) {
    return W().addDeed(G, { t: t, kind: 'line', act: act, war: w.id, star: w.star, side: side, line: line, v: v });
  }
  function warOf(gal, G, id, t) { return W().warsAt(gal, G, t).filter(function (x) { return x.id === id; })[0]; }
  function traded(gal, G, star, w, cid, tonnes, t) {
    var id = LINE_OF[cid], full = id && warOf(gal, G, w.id, t);
    if (!full || !star) return null;
    var days = tonnes * F().WORTH[cid] / BY[id].worth, k = w.side + '|' + id, l = book(G, w), b = l[k] = l[k] || { v: 0, run: 0, at: t };
    if (t - b.at > 30 * DAY) b.run = 0;
    b.at = t; b.v += days;
    var whole = b.v < 0 ? Math.ceil(b.v) : Math.floor(b.v);
    if (whole) { write(G, w, w.side, id, whole > 0 ? 'add' : 'deny', Math.abs(whole), t); b.v -= whole; }
    var now = linesAt(gal, G, full, w.side, t).filter(function (x) { return x.id === id; })[0];
    /* Only what is stopped where the line starts cuts it; a load brought to
     * any of their ports counts toward opening it. */
    var at = now.from && now.from.star === star.id;
    if (days > 0 || at) b.run += days;
    if (b.run <= -CUT_DAYS && at && now.how !== 'cut') {
      b.run = 0; write(G, w, w.side, id, 'cut', 1, t);
      return { war: full, side: w.side, line: id, act: 'cut' };
    }
    if (b.run >= CUT_DAYS) {
      b.run = 0;
      if (now.how === 'cut' || now.how === 'thin') { write(G, w, w.side, id, 'open', 1, t); return { war: full, side: w.side, line: id, act: 'open' }; }
    }
    return null;
  }
  /* A neutral's station, in a system that is in no war: what you stop there is
   * kept from the side it was sold to. */
  function neutralTrade(gal, G, star, cid, tonnes, t) {
    var id = LINE_OF[cid];
    if (!id || !(tonnes < 0) || !star || !W().ready(gal)) return null;
    var told = null;
    W().warsAt(gal, G, t).forEach(function (w) {
      [w.att, w.def].forEach(function (s) {
        var l = linesAt(gal, G, w, s, t).filter(function (x) { return x.id === id; })[0];
        if (told || !l.neutral || !l.neutral.from || l.neutral.from.star !== star.id) return;
        var bk = book(G, { id: w.id, side: s, foe: s === w.att ? w.def : w.att }), k = 'bar|' + s + '|' + id, b = bk[k] = bk[k] || { run: 0, at: t };
        b.run += -tonnes * F().WORTH[cid] / BY[id].worth; b.at = t;
        if (b.run < CUT_DAYS) return;
        b.run = 0; write(G, w, s, id, 'bar', 1, t);
        told = { war: w, side: s, line: id, act: 'bar' };
      });
    });
    return told;
  }
  /* A raider destroyed where word says they are coming: the move is off. */
  function fought(gal, G, star, spec, t) {
    if (!gal || !star || !spec || !W() || !gal.rivals || !(t >= W().EARLIEST) || !W().ready(gal)) return null;
    var emp = spec.faction && W().empireOf(gal, spec.faction), told = null;
    W().warsAt(gal, G, t).forEach(function (w) {
      [w.att, w.def].forEach(function (s) {
        if (!(spec.kind === 'pirate' || emp === (s === w.att ? w.def : w.att))) return;
        linesAt(gal, G, w, s, t).forEach(function (l) {
          if (told || !l.raid || l.guard || !l.from || l.from.star !== star.id) return;
          write(G, w, s, l.id, 'guard', 1, t);
          told = { war: w, side: s, line: l.id, act: 'guard' };
        });
      });
    });
    return told;
  }
  /* A works of yours, open in a side's space, stands by: the next switch of
   * its line takes half as long. Once a war for each line. */
  function standBy(gal, G, t) {
    var S = global.Stations, Wk = global.Works;
    if (!S || !Wk || !G.stations || !G.stations.length) return;
    W().warsAt(gal, G, t).forEach(function (w) {
      G.stations.forEach(function (st) {
        if (st.seized || st.dark || !S.isOpen(st, t)) return;
        Wk.rolesOf(st).forEach(function (role) {
          var l = LINES.filter(function (x) { return x.role === role; })[0], side = W().ownerAt(gal, G, st.star, t);
          if (!l || (side !== w.att && side !== w.def)) return;
          if (deedsOf(G.warDeeds, w).some(function (e) { return e.act === 'spare' && e.side === side && e.line === l.id; })) return;
          write(G, w, side, l.id, 'spare', 1, t);
        });
      });
    });
  }

  function nameOf(gal, id) { var f = gal.factionById && gal.factionById[id]; return f ? f.name : id; }
  function low(id) { return BY[id].name.toLowerCase(); }
  function word(gal, r) {
    if (!r) return null;
    var who = nameOf(gal, r.side), l = low(r.line);
    return r.act === 'cut' ? 'You have cut ' + who + '\u2019s ' + l + ' line to ' + r.war.starName + '. They will be two weeks finding another'
      : r.act === 'open' ? 'Your load opens ' + who + '\u2019s ' + l + ' line to ' + r.war.starName + ' again'
      : r.act === 'bar' ? 'Nobody here will sell ' + who + ' any more ' + l + ' for a month'
      : 'The raid on ' + who + '\u2019s ' + l + ' line is off. They saw what happened to that one';
  }

  /* ---- news -----------------------------------------------------------------
   * What has changed on the lines since the last look, for a career that wants
   * lines: only in a war you have a hand in, or whose space you are in. What
   * was last seen is not kept in the save, so a load tells you nothing twice
   * and nothing late: the first look after one only looks. */
  var seen = null, seenOf = null;
  function news(gal, G, t, hereIds) {
    var now = {}, out = [], first = seenOf !== G || !seen;
    W().warsAt(gal, G, t).forEach(function (w) {
      var mine = deedsOf(G.warDeeds, w).length || (hereIds || []).indexOf(w.id) >= 0;
      [w.att, w.def].forEach(function (s) {
        linesAt(gal, G, w, s, t).forEach(function (l) {
          var k = w.id + '|' + s + '|' + l.id, is = l.days <= 0 ? 'dry' : l.how, was = seen && seen[k];
          now[k] = is + (l.raid ? '!' : '');
          if (first || !mine || was === undefined || was === now[k]) return;
          var who = nameOf(gal, s), ln = who + '\u2019s ' + low(l.id) + ' line to ' + w.starName;
          if (l.raid && was.indexOf('!') < 0) out.push('Word is that ' + nameOf(gal, l.raid.by) + ' will go for ' + ln + ' in about ' + l.raid.days + ' days' + (l.from ? ', at ' + l.from.starName : ''));
          else if (is === 'dry' && was.indexOf('dry') !== 0) out.push(who + ' has run out of ' + low(l.id) + ' at ' + w.starName);
          else if (is === 'cut' && was.indexOf('open') === 0) out.push(ln + ' is cut');
          else if (is === 'open' && was.indexOf('open') !== 0) out.push(ln + ' is open again' + (l.from ? ', from ' + l.from.name : ''));
        });
      });
    });
    seen = now; seenOf = G;
    return out;
  }

  /* ---- the rules ------------------------------------------------------------ */
  var RULES = [
    { id: 'headlines', name: 'Headlines', say: 'war news and prices, and your works run themselves' },
    { id: 'lines', name: 'Supply lines', say: 'four lines a side, with the days each has left' },
    { id: 'tonnes', name: 'Quartermaster', say: 'the lines, and you fill your works\u2019 bins by the tonne' }
  ];
  var DEFAULT = 'lines';
  function rules(G) {
    var r = G && G.warRules;
    return RULES.some(function (x) { return x.id === r; }) ? r : DEFAULT;
  }

  /* Days between a and b that this star's own line behind a works was dry: a
   * works of yours in a war runs while its line does (works.js). */
  var FEEDS = { arsenal: 'motors', partsworks: 'parts', powdermill: 'parts', foundry: 'fuel' };
  function unfed(gal, G, starId, role, a, b) {
    var Wr = W(), sum = 0;
    if (!Wr || !gal || !gal.rivals || !(b >= Wr.EARLIEST) || !Wr.ready(gal) || !FEEDS[role]) return 0;
    Wr.history(gal, G, b).wars.forEach(function (w) {
      if (w.t0 > b || w.t1 < a) return;
      var s = Wr.ownerAt(gal, G, starId, w.t0);
      if (s !== w.att && s !== w.def) return;
      replay(gal, w, deedsOf(G.warDeeds, w)).dry[s][FEEDS[role]].forEach(function (iv) {
        sum += Math.max(0, Math.min(b, w.t0 + iv[1] * DAY) - Math.max(a, w.t0 + iv[0] * DAY)) / DAY;
      });
    });
    return Math.min(sum, (b - a) / DAY);
  }

  var Supply = {
    LINES: LINES, LINE_OF: LINE_OF, CAP: CAP, SWITCH_D: SWITCH_D, SPARE_D: SPARE_D, CUT_DAYS: CUT_DAYS, FEEDS: FEEDS,
    RULES: RULES, DEFAULT: DEFAULT, rules: rules,
    shift: shift, dryOf: dryOf, unfed: unfed, sources: sources, warm: warm, neutralOf: neutralOf,
    linesAt: linesAt, shortest: shortest, traded: traded, neutralTrade: neutralTrade, fought: fought, standBy: standBy,
    word: word, news: news, nameOf: nameOf,
    _replay: replay, _reset: function () { runs = {}; found = {}; seen = null; seenOf = null; }
  };
  global.Supply = Supply;
  if (typeof module !== 'undefined' && module.exports) module.exports = Supply;
})(typeof window !== 'undefined' ? window : globalThis);
