/* shotlook.js - what each KIND of gun looks and sounds like when it fires
 * (2026-12-31).
 *
 * Astra: "make individual weapons fire unique to each type of weapon."
 *
 * Until today a shot had two properties the eye could tell apart: its
 * DELIVERY (a pulse was one bolt, an intermittent a burst of three, a beam a
 * line - the 2026-11-01 weapons pass) and its colour. The particle, which is
 * the whole of what a tier IS (combat.js PARTICLE), showed only as a hue, and
 * every laser in the catalogue made the one sawtooth report. A pion brawler
 * and a muon lance were the same picture in purple and blue.
 *
 * THE RULE THIS FILE KEEPS: the picture comes from the same physics the
 * numbers already came from. combat.js says why each particle behaves as it
 * does with distance, and each of those reasons is something you can draw:
 *
 *   photon   massless, does not decay, does not spread. A short hard dash of
 *            constant length and constant width - the only bolt that does
 *            NOT stretch as it flies (Render.boltSpan's debunching is a
 *            property of charged bunches, and light is not one). A clean
 *            high note.
 *   proton   stable but charged and heavy: "a bunch of them pushes itself
 *            apart on the way and arrives as a wider, weaker spot". So the
 *            bolt fattens down its run and stretches hard, leaves on an
 *            expanding ring off the drift tubes, and lands as a splash. The
 *            klystron's buzz and a crack.
 *   pion     lives 26 nanoseconds: the beam is falling apart from the moment
 *            it leaves. Fat, ragged, shedding sparks sideways all the way and
 *            visibly dimmer by the far end. A low rough thump.
 *   muon     time dilation carries it across the gap intact. Tight, bright,
 *            long, with the path glowing behind it for a moment, and a ring
 *            where it lands. A deep thrum with a high ping over it.
 *
 * And HOW MUCH DIMMER is not picked either: the renderer fades a shot down
 * its run by the gun's own `falloff` over the fraction of its own reach the
 * shot covered (the curve in Combat.damageAtRange), so a pion bolt that
 * arrives looking spent IS spent, and a photon arrives as bright as it left.
 *
 * The tools and the oddities get their own looks for the same reason: a
 * mining laser is a heat lamp and wavers like one, the mining cannon is one
 * fat slow shot and three seconds of capacitors whining back up, a bootleg
 * emitter sputters (and a misfire is a fizzle at the muzzle with no bolt), and
 * the mounts that are not yours - an auto-turret, a station battery, a
 * freighter's popgun, the navy's lance - are each a shape you can learn.
 *
 * EVERYTHING HERE IS COSMETIC. No damage, range, cooldown, heat or hit test
 * reads this file; a look is chosen from a gun after the shot is decided.
 * Nothing here is saved either: a look id rides on the transient G.beams
 * entry and is gone in under a second.
 *
 * It is a table and three pure functions so that a test can hold it in node
 * (test/shotlook.test.js): every gun in the catalogue has a look, no two
 * tiers share one, and the renderer (main.js drawCombatFx) and the sound
 * (sound.js `shot`) read the SAME burst count and gap, so what you hear is
 * what you see. */
(function (global) {
  'use strict';

  /* ---- bolts ---------------------------------------------------------------
   * w        width, as a multiple of the old pulse bolt's
   * maxW     px cap up close (Render.boltRibbon), where the old cap is 3.6
   * halo     the dim halo's width as a multiple of the body (a fat bolt wants
   *          a tighter one, or up close it is a bar of fog)
   * len      the packet's length leaving the muzzle, as a fraction of the run
   * disp     how much it stretches by the time it arrives (0 = not at all)
   * spread   how many times wider it is at the far end than at the muzzle
   * cross    its flight time, as a multiple of main.js TRACER_CROSS
   * core     the white core's width fraction, coreA its alpha
   * wake     alpha of the afterglow left along the path behind the head
   * shed     sparks thrown sideways off the bolt in flight
   * arc      bolts of electricity crawling along the shot (and, as
   *          impact.arcs, erupting from the face it strikes). Astra,
   *          2026-12-31: "take one of the more violet/white ones and add
   *          arcing bolts of electricity along the length of the blast and
   *          which erupt from the surface so struck". The pion and kaon
   *          tier is the violet one, and it is the right one: charged
   *          pions decaying in flight are a beam shedding charge the whole
   *          way, and dumping what is left into whatever it hits.
   * burst    bolts in one INTERMITTENT shot, gap the seconds between them
   * muzzle   k: flash size multiple; shape: glow | star | ring | burst | halo
   * impact   k: flash size multiple; sparks: how many; ring: a shock ring
   * ---- beams ---------------------------------------------------------------
   * w, maxW, halo, core, coreA as above
   * flick    how deep the beam flickers (0 steady .. 1), hz how fast
   * spread   as above
   * beads    bright knots travelling down the beam
   * shed     sparks thrown off along its length
   * waver    a second, slow shimmer on top of the flicker (a heat lamp)
   * ---- sound ---------------------------------------------------------------
   * voice    the entry in sound.js SHOT_VOICE this look is heard as */
  var LOOKS = {
    photon: {
      voice: 'photon',
      bolt: { w: 0.8, len: 0.10, disp: 0, cross: 0.7, core: 0.5, coreA: 1,
              burst: 3, gap: 0.055,
              muzzle: { k: 0.9, shape: 'star' }, impact: { k: 0.8, sparks: 4 } },
      beam: { w: 1.6, maxW: 4.0, halo: 2.0, core: 0.42, coreA: 1, flick: 0.03, hz: 83,
              muzzle: { k: 0.9, shape: 'star' }, impact: { k: 0.8, sparks: 4 } }
    },
    proton: {
      voice: 'proton',
      /* "Two tubes, one shot" - the intermittent linac's own pitch. */
      bolt: { w: 1.25, maxW: 4.4, halo: 2.2, len: 0.05, disp: 0.55, spread: 2.0, cross: 1.0,
              core: 0.3, coreA: 0.85, burst: 2, gap: 0.08,
              muzzle: { k: 1.2, shape: 'ring' }, impact: { k: 1.3, sparks: 9 } },
      beam: { w: 2.4, maxW: 6.0, halo: 2.2, core: 0.3, coreA: 0.85, flick: 0.12, hz: 9,
              spread: 1.8,
              muzzle: { k: 1.2, shape: 'ring' }, impact: { k: 1.3, sparks: 9 } }
    },
    pion: {
      voice: 'pion',
      bolt: { w: 1.7, maxW: 5.2, halo: 2.4, len: 0.08, disp: 0.30, cross: 1.25,
              core: 0.25, coreA: 0.8, shed: 3, arc: 2, burst: 3, gap: 0.075,
              muzzle: { k: 1.6, shape: 'burst' }, impact: { k: 1.5, sparks: 12, arcs: 5 } },
      beam: { w: 2.6, maxW: 8.0, halo: 3.2, core: 0.22, coreA: 0.8, flick: 0.35, hz: 83,
              shed: 2, arc: 4,
              muzzle: { k: 1.6, shape: 'burst' }, impact: { k: 1.5, sparks: 12, arcs: 6 } }
    },
    muon: {
      voice: 'muon',
      bolt: { w: 0.9, len: 0.16, disp: 0.10, cross: 0.85, core: 0.55, coreA: 1,
              wake: 0.30, burst: 3, gap: 0.045,
              muzzle: { k: 1.4, shape: 'halo' }, impact: { k: 1.2, sparks: 6, ring: true } },
      beam: { w: 1.9, maxW: 5.5, halo: 3.4, core: 0.5, coreA: 1, flick: 0.06, hz: 41,
              beads: 3,
              muzzle: { k: 1.4, shape: 'halo' }, impact: { k: 1.2, sparks: 6, ring: true } }
    },

    /* THE TOOLS. A mining laser heats rock; it is a lamp, and wavers. */
    mininglaser: {
      voice: 'mininglaser',
      bolt: { w: 1.4, len: 0.08, disp: 0.2, cross: 1, core: 0.3, coreA: 0.8, burst: 1, gap: 0.055,
              muzzle: { k: 1.0, shape: 'glow' }, impact: { k: 1.2, sparks: 8 } },
      beam: { w: 2.0, maxW: 6.0, halo: 3.0, core: 0.3, coreA: 0.8, flick: 0.18, hz: 31,
              waver: 0.2,
              muzzle: { k: 1.0, shape: 'glow' }, impact: { k: 1.2, sparks: 8 } }
    },
    /* One fat shot and three seconds of waiting (Astra, 2026-10-18). */
    miningcannon: {
      voice: 'miningcannon',
      bolt: { w: 2.4, maxW: 6.5, halo: 2.4, len: 0.14, disp: 0.10, cross: 1.1, core: 0.45, coreA: 1,
              burst: 1, gap: 0.055,
              muzzle: { k: 2.4, shape: 'burst' }, impact: { k: 2.2, sparks: 14, ring: true } },
      beam: null
    },

    /* THE MOUNTS THAT ARE NOT A CATALOGUE LASER. */
    /* The auto-turret: a quick little dart, and many of them. */
    turret: {
      voice: 'turret',
      bolt: { w: 0.7, len: 0.05, disp: 0.08, cross: 0.6, core: 0.4, coreA: 0.9, burst: 1, gap: 0.055,
              muzzle: { k: 0.7, shape: 'glow' }, impact: { k: 0.7, sparks: 3 } },
      beam: null
    },
    /* A station's defence battery: a heavy round from a fixed mount. */
    battery: {
      voice: 'battery',
      bolt: { w: 2.0, maxW: 6.0, halo: 2.4, len: 0.12, disp: 0.20, cross: 1.15, core: 0.4, coreA: 0.95,
              burst: 1, gap: 0.055,
              muzzle: { k: 2.0, shape: 'ring' }, impact: { k: 1.8, sparks: 10, ring: true } },
      beam: null
    },
    /* A merchantman's gun (combat.js TRADER_GUN): "deliberately feeble". */
    popgun: {
      voice: 'popgun',
      bolt: { w: 0.6, len: 0.04, disp: 0.20, cross: 1.2, core: 0, coreA: 0, burst: 1, gap: 0.055,
              muzzle: { k: 0.6, shape: 'glow' }, impact: { k: 0.6, sparks: 3 } },
      beam: null
    },
    /* The navy's, and a hunter's: "you should know at a glance it is not a
     * cutter" (combat.js npcShotVariety). A hard, steady, bright line. */
    lance: {
      voice: 'photon',
      bolt: null,
      beam: { w: 2.0, maxW: 5.5, halo: 2.2, core: 0.5, coreA: 1, flick: 0.02, hz: 83,
              muzzle: { k: 1.3, shape: 'star' }, impact: { k: 1.2, sparks: 6, ring: true } }
    }
  };

  /* What every look falls back to: the bolt and the beam exactly as the
   * 2026-11-01 weapons pass drew them, so an fx with no look (an old caller,
   * a mod, a test) is drawn as it always was. */
  var PLAIN = {
    voice: 'laser',
    bolt: { w: 1.1, len: 0.06, disp: 0.42, cross: 1, core: 0.4, coreA: 0.9, burst: 3, gap: 0.055,
            muzzle: { k: 1, shape: 'glow' }, impact: { k: 1, sparks: 7 } },
    beam: { w: 2.2, maxW: 6.5, halo: 2.6, core: 0.34, coreA: 0.9, flick: 0.14, hz: 83,
            muzzle: { k: 1.2, shape: 'glow' }, impact: { k: 1, sparks: 7 } }
  };

  /* A BOOTLEG EMITTER (combat.js greyGun): the same particle through a
   * housing nobody certified. It is its tier's look, sputtering - each shot a
   * different brightness, the flash a spray of sparks off the housing. Named
   * 'grey-<look>' rather than given a row each, so a new grey gun gets its
   * look for nothing. */
  var GREY = 'grey-';
  function copy(o) { var n = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) n[k] = o[k]; return n; }
  function sputtering(part) {
    if (!part) return null;
    var p = copy(part);
    p.sputter = 0.55;                      // how far a shot's brightness may drop
    p.flick = Math.min(0.6, (p.flick || 0) + 0.3);
    p.muzzle = { k: (part.muzzle.k || 1) * 1.15, shape: 'burst' };
    return p;
  }
  var greyCache = {};

  /* The look for an id. Never null: an unknown id is PLAIN. */
  function of(id) {
    if (!id) return PLAIN;
    if (LOOKS[id]) return LOOKS[id];
    if (String(id).indexOf(GREY) === 0) {
      if (greyCache[id]) return greyCache[id];
      var base = LOOKS[String(id).slice(GREY.length)];
      if (!base) return PLAIN;
      return (greyCache[id] = { voice: base.voice, grey: true,
                                bolt: sputtering(base.bolt), beam: sputtering(base.beam) });
    }
    return PLAIN;
  }

  /* The bolt or the beam half of a look, for a delivery. A look with no such
   * half (nobody fits a turret as a beam) borrows PLAIN's. */
  function part(id, variety) {
    var L = of(id), k = variety === 'beam' ? 'beam' : 'bolt';
    return L[k] || PLAIN[k];
  }

  /* WHICH LOOK A GUN HAS. Read off what the catalogue already says about it,
   * so a gun added tomorrow with a particle gets that particle's look without
   * anybody remembering this file. `look` on the item wins: that is how a gun
   * that is none of these (an NPC's table row) names its own. */
  function id(gun) {
    if (!gun) return '';
    if (gun.look) return gun.look;
    if (gun.kinetic) return '';            // a slug is drawn by massdriver.js, not as a tracer
    if (gun.kind === 'turret') return 'turret';
    if (gun.mining) return gun.cooldownGlow ? 'miningcannon' : 'mininglaser';
    var p = gun.particle;
    if (!p || !LOOKS[p]) return '';
    return gun.grey ? GREY + p : p;
  }

  /* How many bolts an intermittent shot is, and how far apart: one place, read
   * by the picture and by the sound. A pulse is always one. */
  function burst(lookId, variety) {
    if (variety !== 'intermittent') return { n: 1, gap: 0 };
    var b = part(lookId, variety);
    return { n: b.burst || 1, gap: b.gap || 0.055 };
  }

  /* How bright a shot still is at fraction `f` of its drawn run, when that
   * run covers `reach` of the gun's own range and the gun loses `falloff` of
   * its damage at full range. THE SAME CURVE AS Combat.damageAtRange, on
   * purpose: the picture dims exactly as the damage does. Floored, because a
   * shot you cannot see reads as a broken gun (main.js TRACER_CROSS). */
  var DIM_FLOOR = 0.22;
  function dimAt(falloff, reach, f) {
    if (!(falloff > 0) || !(reach > 0)) return 1;
    var x = Math.max(0, Math.min(1, f * reach));
    var d = 1 - falloff * Math.pow(x, 1.5);
    return d < DIM_FLOOR ? DIM_FLOOR : d;
  }

  var ShotLook = { LOOKS: LOOKS, PLAIN: PLAIN, of: of, part: part, id: id, burst: burst,
                   dimAt: dimAt, DIM_FLOOR: DIM_FLOOR };
  global.ShotLook = ShotLook;
  if (typeof module !== 'undefined' && module.exports) module.exports = ShotLook;
})(typeof window !== 'undefined' ? window : globalThis);
