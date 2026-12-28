/* guide-pilot.js - a pilot who presses the keys the landing guide shows, and
 * nothing else (2026-12-27). Not a test: landkeys.test.js and
 * landlesson.test.js fly with it.
 *
 * What it knows is what is on the glass: LandGuide.draw is handed the keys
 * (main.js guideKeys), and this reads them there, `react` seconds late, and
 * holds them until they change. It never looks at where the ship is. */
'use strict';
module.exports = function (H) {
  const G = H.G, LG = global.LandGuide, R = global.Render;
  /* The world is not what is under test, and is most of a frame's cost. */
  ['drawStationModel', 'drawStationInterior', 'drawMovers', 'drawStationOutworks', 'drawStationLights', 'drawShipModel', 'drawPortPart', 'paintMesh', 'drawBody', 'drawStarfield', 'drawHullModel'].forEach(function (k) { if (R[k]) R[k] = function () { return false; }; });
  const P = { shown: null, S: null }, was = LG.draw;
  LG.draw = function (ctx, S, x, y, k, keys) { P.shown = keys; P.S = S; return was.apply(LG, arguments); };
  const HELD = ['w', 'a', 's', 'd', 'r', 'f', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
  const NAME = { '↑': 'arrowup', '↓': 'arrowdown', '←': 'arrowleft', '→': 'arrowright' };
  const letGo = function (which) { which.forEach(function (k) { G.keys[k] = false; }); };
  const STEP = 0.08;      // s a frame
  /* Until the clamps or the lift have her, or `limit` seconds. */
  P.land = function (react, limit) {
    const s = G.ship, t0 = G.t;
    let held = null, seen = null, since = 0, tap = 0;
    while (G.t - t0 < limit && !s.arrival && !s.docked) {
      P.shown = null; H.frame(STEP * 1000);
      const a = P.shown, now = a ? a.keys.join('+') + '|' + a.does : '';
      if (now !== seen) { seen = now; since = 0; }
      since += STEP;
      if (since >= react && held !== now) {
        held = now; letGo(HELD);
        if (a) a.keys.forEach(function (k) {
          if (k === 'G') { H.key('G', { shiftKey: true }); return; }
          if (k === '/') { H.key('/'); return; }
          if (k === 'T') { H.key('t'); return; }
          G.keys[NAME[k] || k.toLowerCase()] = true;
        });
        tap = a && /^tap/.test(a.does) ? 0.15 : 0;
      }
      if (tap > 0 && (tap -= STEP) <= 0) { letGo(['q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']); held = null; since = 0; }
    }
    letGo(HELD);
    return { down: !!(s.arrival || s.docked), took: G.t - t0 };
  };
  return P;
};
