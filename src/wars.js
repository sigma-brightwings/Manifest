/* wars.js - resource wars between the empires (claude/resource-wars.md).
 *
 * Astra, 2026-10-18: "if there's a finite amount of resources in the game,
 * that means factions WILL go to war against each other in mid to late
 * game." Decided with her the same day:
 *
 *   WORLDS ONLY run out, and "finite" is a WORKABLE RESERVE: the survey's
 *   tonnage is the whole crust (~2e10 t a system against ~1,100 t/day of
 *   industry - nothing physically runs out), and each system also has a
 *   cheap-to-dig reserve that its industry draws down on the clock.
 *   SCARCITY is felt inside a game year; first WARS in years two to three.
 *
 *   A WAR STARTS FROM SCARCITY x CHAOS. Chaos is "how many of their systems
 *   are letting criminals go unpunished just for the access to the
 *   resources": the share of an empire's systems where the law has been
 *   bought (corruption at the 'bought' line, 60, Combat.corruptionLabel) or
 *   that the Syndicate holds. Scarcity pushes systems over the line - a
 *   short empire tolerates whoever brings it ore - and so does the player,
 *   through the same corruption shift bribes already leave.
 *
 * SEED + CLOCK. Nothing ticks: the history is stepped month by month from
 * t = 0 whenever it is asked for and cached, and it is the same history
 * every time for the same seed and the same player. The player's inputs are
 * the bribes (G.corruptionShift and its dated log) and, from 2026-12-20,
 * the war deeds (G.warDeeds, "the pinned past" below), so the cache key
 * carries both.
 *
 * The empires are the majors (no parentId); powers and the Syndicate count
 * toward the empire they operate inside (faction-hierarchy). Wars are only
 * declared on a rival (galaxy.rivals).
 */
(function (global) {
  'use strict';

  var DAY = 86400, YEAR = 365 * DAY, MONTH = YEAR / 12;
  var TAU_BASE = 2.0 * YEAR;      // scarcity 1 - e^-t/tau: ~0.39 at a year, ~0.63 at two
  var DRIFT = 25;                 // corruption points a fully dry system drifts toward the line
  var LINE = 60;                  // 'bought' (Combat.corruptionLabel)
  var CHAOS_K = 0.2;              // pressure = scarcity x (CHAOS_K + chaos)
  var PRESSURE_WAR = 0.55;        // tuned for first wars in years 2-3 (wars.test measures it)
  var WAR_MIN_M = 2, WAR_SPAN_M = 5;   // a war lasts 2-6 months
  var COOLDOWN_M = 12;            // an aggressor rests a year after a war
  var REACH_LY = 30;              // a target must be this close to the aggressor's territory
  var ATTACK_EDGE = 1.2;
  var MAX_YEARS = 40;
  /* No war has begun before month 14 in any galaxy tried (2026-12-26, forty
   * seeds, first wars in months 14 to 21), and scarcity cannot reach the war
   * line before then, so nobody needs the galaxy summed up for one until
   * this. main.js starts the summing here, a star at a time. */
  var EARLIEST = 11 * MONTH;

  /* ---- the player's hand (wars-with-faces design section 8, 2026-12-20) ----
   * HOW FAR ONE PILOT MAY TILT A WAR. A war is won when hash('win') < odds,
   * so a push of x can change exactly the wars whose roll lies within x of
   * their odds. Measured on 24 seeds, ten years, 390 wars
   * (tools/measure-warstory.cjs odds):
   *
   *     push   wars it could change     the design's 337 wars
   *     0.05        10.8%                    13%
   *     0.10        20.8%                    23%
   *     0.12        26.7%
   *     0.15        33.3%                    36%
   *     0.20        43.1%                    45%
   *
   * The design asks for "about a quarter to a third of wars and never
   * decides them all", a cap in 0.10-0.15. 0.12 is the quarter: at 0.10 it
   * is a fifth on these seeds (the design's own sample ran two or three
   * points higher than this one at every step), and 0.15 is a third, the
   * top of what was asked for, with nothing left over for a later lever. */
  var ODDS_CAP = 0.12;
  /* RELIEF AND DELAY put a war off; they never stop one (the design's open
   * question 3 is answered "delay and tilt"). However much ore is landed
   * and however many envoys are carried, one war starts at most this many
   * months after the month it was due. */
  var HOLD_CAP_M = 6;
  /* Ore that buys one month. NOT measured against real holds - the jobs
   * that deliver it are a later slice, and this is the number they should
   * retune (doctrine 6) once there is a hold to measure it with. */
  var RELIEF_T = 200;
  /* Before an empire's first war relief lowers its pressure instead, "for
   * a while". At the month a first war starts pressure is climbing by 3%
   * of the war line a month at the median (1% to 9%; 60 first wars on 24
   * seeds), so 3% off is about a month, and it fades in a straight line
   * over a year - by then the reserve that ore stood in for is gone. What
   * a month's worth actually buys is measured in the tool (`relief`),
   * 12 seeds, 30 empires, landed three months before the war was due:
   *
   *     months' worth    first war late by      later war (truce) late by
   *          1           0 to 2, median 1            1, always
   *          2           1 to 3, median 2            2
   *          3           1 to 4, median 2            3
   *          6           3 to 6, median 4            6
   *         12           5 to 6, median 6            6  (HOLD_CAP_M)
   *
   * So before a first war relief is worth a little under what it is in a
   * truce and is less certain, which is the design's "for a while".
   *
   * WHAT A DELAY COSTS THE REST OF THE HISTORY, measured both ways. The
   * delayed war itself keeps its id, length and roll (89 of 90 kept
   * their result too; the one that did not began in a month when the two
   * fleets' strengths had moved). The wars AFTER it are the question:
   * every later war of that empire now begins later.
   *
   *   2026-12-20, id by the month it was due: of the wars after a delayed
   *   one, the share that still happened with the same id and result was
   *   50% at the median (13% to 92%; 90 delays on 12 seeds). One envoy
   *   re-dealt the future, which is more than "the war starts later".
   *
   *   2026-12-21, id by the month due LESS the months already spent
   *   putting off that empire's earlier wars (h.lag, in history()): 100%
   *   at the median, p10 83%, worst 25%. The ones that still change are
   *   where the later date changed the war itself - another star was the
   *   richest in reach by then, or another empire's war met it
   *   differently - and that is the world moving, not the dice.
   *
   * With no deed the lag is 0, so the ids, and test/wars-pin.json (ten
   * seeds, thirteen years), are exactly as they were. */
  var RELIEF_DROP = 0.03;
  var RELIEF_LAST_M = 12;
  var DELAY_MAX_M = 3;            // one envoy: a seeded one to three months (warstory.js draws it)

  function hash01(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15;
    return (h >>> 0) / 4294967296;
  }

  /* ---- the galaxy, summarised once --------------------------------------
   * One generation pass over every star (about 2.7 ms each), keeping only
   * what the model reads. Not G.systemCache: two hundred whole systems
   * held for a handful of numbers would be the wrong trade. */
  var ORE = ['ores', 'rare', 'fissile'];
  var sumCache = {}, sumPart = {};
  /* What an empire makes of the raw things its war goods come from, for
   * whoever asks what it is short of (warfront.js). Read in the same pass;
   * nothing in the history looks at it. */
  var MADE = ['alloys', 'hydrogen', 'fissile', 'rare', 'chemicals'];
  function empireOf(gal, facId) {
    var f = gal.factionById && gal.factionById[facId], guard = 0;
    while (f && f.parentId && guard++ < 6) f = gal.factionById[f.parentId];
    return f ? f.id : null;
  }
  function summaries(gal, genOverride) {
    var key = gal.seed;
    if (sumCache[key]) return sumCache[key];
    var Gen = genOverride || global.Gen;
    /* Taken up from wherever warm() has got to. */
    var part = partOf(gal);
    while (part.i < gal.stars.length) sumStar(gal, part, Gen);
    return finish(gal, part);
  }
  function partOf(gal) { return sumPart[gal.seed] || (sumPart[gal.seed] = { i: 0, list: [], byId: {}, ore: [] }); }
  function ready(gal) { return !!sumCache[gal.seed]; }
  /* A few stars of the sum at a time, for a caller with a frame to draw.
   * True when it is all done. */
  function warm(gal, n) {
    if (ready(gal)) return true;
    var part = partOf(gal);
    for (var k = 0; k < (n || 1) && part.i < gal.stars.length; k++) sumStar(gal, part, global.Gen);
    if (part.i < gal.stars.length) return false;
    finish(gal, part);
    return true;
  }
  function sumStar(gal, part, Gen) {
    var st = gal.stars[part.i++];
    /* The magnetars (galaxy.js appendMagnetars, 2026-12-16) are nobody's
     * and hold no port, so nothing in a war could read them; left out, so
     * the history every 1.8.0 galaxy had is the one it still has, and
     * nobody generates a magnetar to learn it has no ore. */
    if (st.exotic === 'mag') return;
    var out = part.list, byId = part.byId, oreAll = part.ore;
    var fac = gal.factionById ? gal.factionById[st.factionId] : null;
    /* nobody's star (2026-10-24): empty, nothing to fight over yet */
    /* Without its microchip fab (2026-12-25) or its works (2026-12-26), for
     * the magnetars' reason: a fab is a port, so counting its rock and metal moved the wars of
     * every career already under way. And without its link buoy
     * (2026-12-29): the wars read ore rows of ports with markets and
     * nothing of a buoy, and built with these options and no restriction
     * one star's buoy (Belolm, seed ontario) would stand over another
     * world than the game's. Nor its sea terminals (2026-12-29), for the
     * fab's reason: each is a port with a market, and with them counted
     * eight of ten galaxies fought different wars (wars.test, "war for
     * war"). */
    var s = Gen.generateSystem(st.seed, fac ? { faction: fac, allFactions: gal.factions, noSeaTerminals: true, noFab: true, noWorks: true, noBuoy: true } : { empty: true, allFactions: gal.factions });
    var ore = 0, makes = {};
    (s.ports || []).forEach(function (p) {
      var rows = p.market && p.market.rows;
      if (!rows) return;
      ORE.forEach(function (cid) { if (rows[cid]) ore += rows[cid].prod || 0; });
      MADE.forEach(function (cid) { if (rows[cid]) makes[cid] = (makes[cid] || 0) + (rows[cid].prod || 0); });
    });
    var rec = { id: st.id, x: st.x, y: st.y, z: st.z, name: st.name, fac: st.factionId,
                empire: empireOf(gal, st.factionId),
                corr: s.corruption !== undefined ? s.corruption : 40,
                held: !!s.pirateHeld, ore: ore, makes: makes };
    out.push(rec); byId[st.id] = rec;
    if (ore > 0) oreAll.push(ore);
  }
  function finish(gal, part) {
    var key = gal.seed, out = part.list, byId = part.byId, oreAll = part.ore;
    delete sumPart[key];
    oreAll.sort(function (a, b) { return a - b; });
    var med = oreAll.length ? oreAll[oreAll.length >> 1] : 1;
    out.forEach(function (r) {
      /* Busier industry draws its reserve down faster; a hashed spread so
       * neighbours do not run dry on the same day. */
      var busy = r.ore > 0 ? Math.pow(med / r.ore, 0.3) : 2;
      r.tau = TAU_BASE * (0.75 + 0.55 * hash01(gal.seed + '|tau|' + r.id)) * busy;
    });
    sumCache[key] = { list: out, byId: byId, empires: (gal.factions || []).filter(function (f) {
      return !f.parentId && !f.outlaw; }).map(function (f) { return f.id; }) };
    return sumCache[key];
  }

  function scarcityOf(r, t) { return t <= 0 ? 0 : 1 - Math.exp(-t / r.tau); }

  /* The player's corruption shift at time t: the latest record at or
   * before t ({v, t}: nothing before it, halving after).
   *
   * FROM THE DATED LIST, NOT THE ONE RECORD (2026-12-19). This used to
   * read G.corruptionShift, which holds only a star's LATEST bribe, so
   * every month before that bribe read as unbribed - and bribing a star
   * twice rewrote the wars fought between the two (Combat.bumpCorruption
   * has the measurement). G.corruptionLog keeps every record. A career
   * from before the log has only the one, and reads as it always did.
   * growth.js keeps the same reader; change them together. */
  var HALF = 21 * DAY;   // Combat CORRUPTION_HALFLIFE
  function recordAt(G, id, t) {
    var log = G && G.corruptionLog && G.corruptionLog[id];
    if (log && log.length) {
      for (var i = log.length - 1; i >= 0; i--) if ((log[i].t || 0) <= t) return log[i];
      return null;
    }
    return (G && G.corruptionShift && G.corruptionShift[id]) || null;
  }
  function shiftAt(G, id, t) {
    var e = recordAt(G, id, t);
    if (!e || !e.v || t < (e.t || 0)) return 0;
    return e.v * Math.pow(0.5, (t - (e.t || 0)) / HALF);
  }
  function tolerance(G, r, t) { return r.corr + DRIFT * scarcityOf(r, t) + shiftAt(G, r.id, t); }
  function tolerating(G, r, t) { return r.held || tolerance(G, r, t) >= LINE; }

  /* ---- the history -------------------------------------------------------- */
  var histCache = {};
  /* Every record the history can read, so two careers share a cached
   * history only when they bribed the same places on the same days. A star
   * with one record keys exactly as it did before the log. */
  function shiftKey(G) {
    var cs = (G && G.corruptionShift) || {}, lg = (G && G.corruptionLog) || {}, ids = {}, s = '';
    Object.keys(cs).forEach(function (k) { ids[k] = 1; });
    Object.keys(lg).forEach(function (k) { ids[k] = 1; });
    Object.keys(ids).sort().forEach(function (k) {
      var recs = lg[k] && lg[k].length ? lg[k] : (cs[k] ? [cs[k]] : []);
      recs.forEach(function (e) { if (e && e.v > 0.5) s += k + ':' + Math.round(e.v) + '@' + Math.round((e.t || 0) / DAY) + ';'; });
    });
    return s;
  }

  /* ---- the pinned past -----------------------------------------------------
   * "Everything the player does to the history goes into one dated,
   * append-only list. The history is replayed from that list, and an entry
   * is never rewritten, so a deed today can change only wars that have not
   * ended." (design section 8). The list is G.warDeeds, and addDeed below
   * is the one way in. Four kinds move the history:
   *
   *   odds    { t, kind, star, side, v }    v toward `side` (an empire) in
   *           the war over `star` that had not ended at t: the one being
   *           fought then, or else the next one fought there. Summed and
   *           capped at ODDS_CAP either way.
   *   relief  { t, kind, empire, v }        v tonnes of ore landed in a
   *           hungry empire. Before its first war: pressure down, fading.
   *           After: v / RELIEF_T months on the truce.
   *   delay   { t, kind, empire, v }        the envoy got through: the
   *           empire's next war begins v months late.
   *
   *   line    { t, kind, war, side, line, act, v }   a side's supply line
   *           in that war cut, opened, filled or guarded (supply.js). What
   *           it is worth is the dry days it made or spared, added to the
   *           war's odds deeds and under the same cap.
   *
   * Any other kind ('deed') is the player's thread only - who was taken
   * out, who was left - and moves nothing here.
   *
   * WHY A DEED CANNOT REACH BACK. The replay reads a relief or a delay
   * only in months at or after its date, and it belongs to the first war
   * that empire starts after it. An odds deed belongs to the first war
   * over its star to END after it. Either way a war that was over on the
   * deed's date never sees it - which is the bug the bribes had, and
   * test/wars.test.js holds this to the same standard. */
  var MOVES = { odds: 1, relief: 1, delay: 1, line: 1 };
  function movers(G) {
    var d = G && G.warDeeds;
    if (!d || !d.length) return NONE;
    return d.filter(function (e) { return e && MOVES[e.kind] && isFinite(e.t) && e.v > 0; });
  }
  var NONE = [];
  function deedKey(mv) {
    if (!mv.length) return '';   // nothing done: the key every career had before
    return '|d:' + mv.map(function (e) {
      if (e.kind === 'line') return 'l' + e.war + '>' + e.side + e.line + e.act + ':' + e.v + '@' + Math.round(e.t);
      return e.kind[0] + (e.kind === 'odds' ? e.star + '>' + e.side : e.empire) + ':' + (+e.v).toFixed(4) + '@' + Math.round(e.t);
    }).join(';');
  }
  function units(e) { return e.v / RELIEF_T; }
  /* The share of its pressure an empire that has never fought is spared
   * at t. Cost: one pass over the deeds. */
  function reliefDrop(mv, emp, t) {
    var x = 0;
    for (var i = 0; i < mv.length; i++) {
      var e = mv[i];
      if (e.kind !== 'relief' || e.empire !== emp || e.t > t) continue;
      x += units(e) * RELIEF_DROP * Math.max(0, 1 - (t - e.t) / (RELIEF_LAST_M * MONTH));
    }
    return Math.min(HOLD_CAP_M * RELIEF_DROP, x);
  }
  /* Months an empire's next war is put off, from the deeds dated after its
   * last war began (earlier ones were spent on that war) and by t. Relief
   * counts in months only once it has fought: before that it is pressure. */
  function holdMonths(mv, emp, lastT0, t) {
    var x = 0, fought = lastT0 !== undefined;
    for (var i = 0; i < mv.length; i++) {
      var e = mv[i];
      if (e.empire !== emp || e.t > t || (fought && e.t <= lastT0)) continue;
      if (e.kind === 'delay') x += Math.min(DELAY_MAX_M, Math.round(e.v));
      else if (e.kind === 'relief' && fought) x += units(e);
    }
    return Math.floor(x + 1e-9);
  }
  function oddsShift(gal, mv, w, prevEnd) {
    var x = global.Supply ? global.Supply.shift(gal, w, mv) : 0;
    for (var i = 0; i < mv.length; i++) {
      var e = mv[i];
      if (e.kind !== 'odds' || e.star !== w.star || e.t >= w.t1 || e.t < prevEnd) continue;
      if (e.side === w.att) x += e.v; else if (e.side === w.def) x -= e.v;
    }
    return Math.max(-ODDS_CAP, Math.min(ODDS_CAP, x));
  }

  /* THE ONE WAY IN. Returns { ok, deed } or { ok: false, why } (doctrine
   * 5). The entry is copied, dated and frozen; nothing here or anywhere
   * else edits one afterwards. Fields beyond the ones the replay reads
   * are the thread's: `war` (an id), `what` (a word for the act), `side`,
   * and `owed` / `grudge` - the house ids that owe the player for it or
   * hold it against them (Warstory.deed fills those from the cast). */
  function addDeed(G, deed) {
    if (!G) return { ok: false, why: 'There is no career to write it into.' };
    if (!deed || !deed.kind) return { ok: false, why: 'A deed needs a kind: odds, relief, delay, or deed for one that only people remember.' };
    var d = {}, k;
    for (k in deed) if (Object.prototype.hasOwnProperty.call(deed, k)) d[k] = deed[k];
    d.t = isFinite(deed.t) ? +deed.t : (G.t || 0);
    var list = G.warDeeds || (G.warDeeds = []);
    var last = list.length ? list[list.length - 1] : null;
    if (last && d.t < last.t) return { ok: false, why: 'The past is pinned: this is dated before the last deed on the record.' };
    if (MOVES[d.kind]) {
      if (!(d.v > 0)) return { ok: false, why: 'A deed that moves a war needs an amount above nothing.' };
      if (d.kind === 'odds' && (d.star === undefined || d.star === null || !d.side)) return { ok: false, why: 'A push on the odds needs the star it is over and the side it is for.' };
      if (d.kind === 'line' && (!d.war || !d.side || !d.line || !d.act)) return { ok: false, why: 'A deed on a supply line needs the war, the side, the line and what was done.' };
      if (d.kind !== 'odds' && d.kind !== 'line' && !d.empire) return { ok: false, why: 'Relief and delay need the empire whose war they put off.' };
      if (d.kind === 'odds') d.v = Math.min(ODDS_CAP, d.v);
      if (d.kind === 'delay') d.v = Math.max(1, Math.min(DELAY_MAX_M, Math.round(d.v)));
    }
    if (Object.freeze) Object.freeze(d);
    list.push(d);
    return { ok: true, deed: d };
  }
  /* YOUR THREAD (design section 7). Both are one pass over the list. */
  function deedsFor(G, warId) {
    return ((G && G.warDeeds) || []).filter(function (e) { return e && e.war === warId; });
  }
  function has(x, id) { return x === id || (x && x.indexOf && typeof x !== 'string' && x.indexOf(id) >= 0); }
  /* Who owes the player, who holds what against them: every deed that
   * names this house either way, and the count. Nothing fades here - a
   * house does not forget whose survey lost it a star - so how much a
   * year-old favour is still worth is the caller's to say. */
  function standingWith(G, houseId) {
    var owes = [], against = [];
    ((G && G.warDeeds) || []).forEach(function (e) {
      if (!e) return;
      if (has(e.owed, houseId)) owes.push(e);
      if (has(e.grudge, houseId)) against.push(e);
    });
    return { owes: owes, against: against, net: owes.length - against.length };
  }
  /* The odds as they stand with the player's hand on them. */
  function oddsOf(w) { return Math.max(0, Math.min(1, w.odds + (w.shift || 0))); }
  /* What relief is doing for an empire at t, for whoever shows pressure. */
  function reliefAt(G, emp, t) { return reliefDrop(movers(G), emp, t); }

  function empireStats(sum, owner, G, t) {
    var st = {};
    sum.empires.forEach(function (e) { st[e] = { n: 0, w: 0, sw: 0, tol: 0 }; });
    sum.list.forEach(function (r) {
      var e = owner[r.id];
      if (!st[e]) return;
      var x = st[e], w = Math.max(1, r.ore);
      x.n++; x.w += w; x.sw += w * scarcityOf(r, t);
      if (tolerating(G, r, t)) x.tol++;
    });
    Object.keys(st).forEach(function (e) {
      var x = st[e];
      x.scarcity = x.w ? x.sw / x.w : 0;
      x.chaos = x.n ? x.tol / x.n : 0;
      x.pressure = x.scarcity * (CHAOS_K + x.chaos);
    });
    return st;
  }

  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }

  function pickTarget(gal, sum, owner, att, def, t) {
    var mine = sum.list.filter(function (r) { return owner[r.id] === att; });
    var best = null, bestScore = -1;
    sum.list.forEach(function (r) {
      if (owner[r.id] !== def || r.held) return;
      var d = Infinity;
      for (var i = 0; i < mine.length; i++) d = Math.min(d, dist(r, mine[i]));
      if (d > REACH_LY) return;
      var score = (1 - scarcityOf(r, t)) * Math.max(1, r.ore) / (1 + d / 20);
      if (score > bestScore) { bestScore = score; best = r; }
    });
    return best;
  }

  /* Stepped from month 0 to the month containing t. Returns
   * { wars: [{att, def, star, starName, t0, t1, won, ...}], owner: {id: empire} }. */
  function history(gal, G, t, genOverride) {
    var sum = summaries(gal, genOverride);
    var months = Math.max(0, Math.min(MAX_YEARS * 12, Math.floor((t || 0) / MONTH)));
    var mv = movers(G);
    var key = gal.seed + '|' + shiftKey(G) + deedKey(mv);
    var h = histCache[key];
    if (h && h.months >= months) return h;
    h = { months: 0, wars: [], owner: {}, rest: {}, stats: [], due: {}, lastT0: {}, lag: {} };
    sum.list.forEach(function (r) { h.owner[r.id] = r.empire; });
    var rivals = gal.rivals || {};
    for (var m = 1; m <= Math.max(months, 1); m++) {
      var tm = m * MONTH;
      /* Wars that end this month. */
      h.wars.forEach(function (w) {
        if (w.done || tm < w.t1) return;
        w.done = true;
        if (w.won) h.owner[w.star] = w.att;
        h.rest[w.att] = w.t1 + COOLDOWN_M * MONTH;
      });
      var st = empireStats(sum, h.owner, G, tm);
      if (m % 3 === 0) h.stats.push({ t: tm, s: st });
      var atWar = {};
      h.wars.forEach(function (w) { if (!w.done) atWar[w.att] = true; });
      sum.empires.forEach(function (att) {
        var a = st[att];
        if (atWar[att] || (h.rest[att] || 0) > tm || a.pressure < PRESSURE_WAR) return;
        /* On the rival whose border holds the richest ore it can reach. */
        var best = null;
        sum.empires.forEach(function (def) {
          if (def === att || !(rivals[att] && rivals[att][def])) return;
          var tg = pickTarget(gal, sum, h.owner, att, def, tm);
          if (tg && (!best || (1 - scarcityOf(tg, tm)) * tg.ore > (1 - scarcityOf(best.tg, tm)) * best.tg.ore)) best = { def: def, tg: tg };
        });
        if (!best) return;
        /* THE PLAYER'S HAND. Everything above is the war that was coming
         * anyway; `due` is the month it would have begun. Relief and the
         * envoy's delay only decide whether it begins THIS month, and
         * with no deed on the record `late` is false and due.m is m, so
         * the history is the one every seed had before (wars-pin.json). */
        var due = h.due[att] || (mv.length ? (h.due[att] = { m: m }) : { m: m });
        var late = false;
        if (mv.length && m < due.m + HOLD_CAP_M) {
          late = (h.lastT0[att] === undefined && a.pressure * (1 - reliefDrop(mv, att, tm)) < PRESSURE_WAR) ||
                 m < due.m + Math.min(HOLD_CAP_M, holdMonths(mv, att, h.lastT0[att], tm));
        }
        if (late) return;
        var d = st[best.def];
        var sa = a.n * (1 - a.chaos) * ATTACK_EDGE, sd = d.n * (1 - d.chaos);
        var p = sa / Math.max(1e-6, sa + sd);
        /* THE ID IS THE MONTH IT WAS DUE, not the month it began: a war
         * put off by two months is the same war, two months late - the
         * same length and the same roll - and every deed, journal line
         * and letter that named it still names it. Rolling again would
         * make carrying an envoy a second coin toss for the star. */
        /* ...LESS EVERY MONTH THIS EMPIRE'S EARLIER WARS WERE PUT OFF
         * (2026-12-21). The first cut used due.m alone, and one envoy
         * re-dealt the future: every later war of the empire was due
         * later, so had another id and another roll (the measurement is
         * in the section comment above). h.lag is the months of delay
         * already spent on this empire's wars; taken off, a later war is
         * named by the month it would have been due had nobody touched
         * anything. With no deed the lag is 0 and the id is the old one. */
        var id = att + '>' + best.tg.id + '@' + (due.m - (h.lag[att] || 0));
        var len = WAR_MIN_M + Math.floor(hash01(gal.seed + '|len|' + id) * WAR_SPAN_M);
        var w = { id: id, att: att, def: best.def, star: best.tg.id, starName: best.tg.name,
                  t0: tm, t1: tm + len * MONTH, odds: p, won: hash01(gal.seed + '|win|' + id) < p,
                  pressure: a.pressure, chaos: a.chaos, scarcity: a.scarcity };
        if (mv.length) {
          /* Fields only where a deed put them, so an untouched war is the
           * same object, key for key, that it always was. */
          if (m > due.m) { w.delayed = m - due.m; h.lag[att] = (h.lag[att] || 0) + (m - due.m); }
          var prev = -Infinity;
          h.wars.forEach(function (o) { if (o.star === w.star && o.t1 <= w.t0) prev = Math.max(prev, o.t1); });
          var sh = oddsShift(gal, mv, w, prev);
          if (sh) { w.shift = sh; w.won = hash01(gal.seed + '|win|' + id) < p + sh; }
          delete h.due[att];
        }
        h.lastT0[att] = tm;
        h.wars.push(w);
        atWar[att] = true;
      });
    }
    h.months = Math.max(months, 1);
    /* Every deed keys a new history, and a career can hold dozens: keep
     * the cache from growing with the list. The untouched one is cheap to
     * rebuild and the present one is the only one anybody asks for twice. */
    if (mv.length && Object.keys(histCache).length > 12) histCache = {};
    histCache[key] = h;
    return h;
  }

  /* ---- what the rest of the game asks ------------------------------------- */
  /* Who holds a star at time t (an empire id), and the war over it if any. */
  function ownerAt(gal, G, starId, t) {
    var h = history(gal, G, t), sum = summaries(gal);
    var r = sum.byId[starId];
    var own = r ? r.empire : null;
    h.wars.forEach(function (w) { if (w.star === starId && w.won && w.t1 <= t) own = w.att; });
    return own;
  }
  function warsAt(gal, G, t) {
    return history(gal, G, t).wars.filter(function (w) { return w.t0 <= t && t < w.t1; });
  }
  function contested(gal, G, starId, t) {
    var ws = warsAt(gal, G, t);
    for (var i = 0; i < ws.length; i++) if (ws[i].star === starId) return ws[i];
    return null;
  }
  function stateAt(gal, G, t) {
    var sum = summaries(gal), h = history(gal, G, t);
    var owner = {};
    sum.list.forEach(function (r) { owner[r.id] = r.empire; });
    h.wars.forEach(function (w) { if (w.won && w.t1 <= t) owner[w.star] = w.att; });
    return empireStats(sum, owner, G, t);
  }
  function systemScarcity(gal, starId, t) {
    var r = summaries(gal).byId[starId];
    return r ? scarcityOf(r, t) : 0;
  }

  /* Which of def's stars att would go for at t with the borders the galaxy
   * was made with - the engine's own choice, so the old war (warstory.js)
   * can be over the star the next one is likeliest to be over. Null when
   * nothing of def's is in reach. `skip` is a set of star ids to leave out
   * (two old wars cannot both have been over the same star). One pass over the stars squared-ish
   * (pickTarget): a few ms, and warstory caches what it asks. */
  function targetOf(gal, att, def, t, skip) {
    var sum = summaries(gal), owner = {};
    sum.list.forEach(function (r) { owner[r.id] = skip && skip[r.id] ? null : r.empire; });
    return pickTarget(gal, sum, owner, att, def, t || 0);
  }

  var Wars = {
    YEAR: YEAR, MONTH: MONTH, LINE: LINE, PRESSURE_WAR: PRESSURE_WAR, COOLDOWN_M: COOLDOWN_M,
    EARLIEST: EARLIEST, ready: ready, warm: warm,
    ODDS_CAP: ODDS_CAP, HOLD_CAP_M: HOLD_CAP_M, RELIEF_T: RELIEF_T, DELAY_MAX_M: DELAY_MAX_M,
    addDeed: addDeed, deedsFor: deedsFor, standingWith: standingWith, oddsOf: oddsOf, reliefAt: reliefAt,
    targetOf: targetOf,
    summaries: summaries, empireOf: empireOf, history: history, ownerAt: ownerAt, warsAt: warsAt,
    contested: contested, stateAt: stateAt, systemScarcity: systemScarcity, scarcityOf: scarcityOf,
    tolerance: tolerance,
    _reset: function () { sumCache = {}; sumPart = {}; histCache = {}; }
  };
  global.Wars = Wars;
  if (typeof module !== 'undefined' && module.exports) module.exports = Wars;
})(typeof window !== 'undefined' ? window : globalThis);
