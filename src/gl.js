/* gl.js — the WebGL2 world layer.
 *
 * WHAT THIS IS FOR, and what it deliberately is not.
 *
 * The game's original renderer is a software rasterizer on a 2D canvas:
 * painter's algorithm, one ctx.fill() and ctx.stroke() per triangle, planets
 * drawn as a flat arc with a radial gradient. Measured on the target laptop
 * (i5-8350U / UHD 620) it is genuinely fast — under 3.4 ms a frame at every
 * distance — so this file does not exist to make the game quicker. It exists
 * because that renderer cannot get BIGGER: every added triangle is more CPU
 * fill, and planets with real surfaces, weather and a lit limb are simply not
 * expressible as one gradient-filled circle.
 *
 * So this is a second canvas, sitting BEHIND the 2D one, that draws the
 * world. The cockpit, the MFDs, the HUD, every panel in screens.js and every
 * label stays exactly where it was, in 2D, on top. That split is the whole
 * architecture: pixels that want a GPU get one, text and instruments stay
 * somewhere text and instruments are easy.
 *
 * PLANETS ARE IMPOSTORS, not meshes.
 *
 * A sphere here can be four pixels across or wider than the screen, and it
 * sits anywhere from a hundred metres to several AU away. Tessellating that
 * means either a wastefully dense mesh or a visible silhouette polygon, and
 * putting it through a depth buffer across that range of distances means
 * fighting z-precision for the rest of the project's life.
 *
 * Instead each body is drawn as a single screen-space quad, and the sphere is
 * solved analytically in the fragment shader. This buys three things that all
 * matter more than they sound:
 *
 *   - The limb is exact at every zoom. No tessellation to choose, ever.
 *   - It reuses the EXISTING camera. Screen position and radius come from
 *     Camera.project() on the CPU, the same call the 2D layer uses, so the
 *     two layers cannot drift apart — a planet and the label pinned to it
 *     agree by construction rather than by two projections being kept in
 *     sync by hand.
 *   - No depth buffer and no projection matrix, so none of the precision
 *     problems either.
 *
 * The approximation being accepted is that the disc is orthographic: the
 * shader ignores the slight perspective foreshortening of a sphere's limb.
 * That error is invisible until a planet fills most of the view, and even
 * then it is smaller than the error in the flat gradient circle it replaces.
 */
(function (global) {
  'use strict';

  var GL = {};

  /* ---- shader sources --------------------------------------------------
   * Written inline rather than fetched: the game is served as plain files
   * with no build step, and a shader that arrives asynchronously is a first
   * frame that cannot draw. */

  var VERT_BODY = [
    '#version 300 es',
    'in vec2 aCorner;',                 // -1..1 unit quad
    'uniform vec2 uCenterPx;',          // disc centre, CSS pixels
    'uniform float uQuadPx;',           // half-size of the quad, CSS pixels
    'uniform vec2 uViewportPx;',
    'out vec2 vDisc;',                  // -1..1 across the quad
    'out vec2 vPx;',                    // this fragment, in CSS pixels
    'void main() {',
    '  vDisc = aCorner;',
    '  vec2 px = uCenterPx + aCorner * uQuadPx;',
    '  vPx = px;',
    /* Canvas pixels run y-down; clip space runs y-up. The flip lives here
     * so nothing downstream has to remember it. */
    '  vec2 ndc = vec2(px.x / uViewportPx.x * 2.0 - 1.0,',
    '                  1.0 - px.y / uViewportPx.y * 2.0);',
    '  gl_Position = vec4(ndc, 0.0, 1.0);',
    '}'
  ].join('\n');

  /* ---- THE GROUND SKY, in GLSL (2026-11-02, third round) ----------------
   * Shared by the sky pass (FRAG_SKY) and the planet pass's horizon haze,
   * and mirrored line for line by skyAt() in JS below, which is what the
   * test reads. Its own block so a change to the planet's own shading
   * merges round it. See the long note over skyAt for what it does. */
  var SKY_GLSL = [
    'uniform vec4 uSkyA;',        // tint rgb, air (0 = off)
    'uniform vec3 uSkyUp;',       // local vertical at the port
    'uniform vec3 uSkySun;',      // unit vector to the sun
    /* THE WEATHER OVERHEAD (2026-11-03) - see overcastFor. */
    'uniform vec4 uSkyC;',        // cover 0..1, storm 0..1, direct sun kept, overcast diffuse
    'uniform vec4 uSkyD;',        // deck base km, drift x, drift y, sky brightness kept
    'uniform float uSkyVeil;',    // how much of a body BEYOND the deck the deck hides (the sun, moons)
    /* A small 2-D value noise of the sky's own, for the deck's underside.
     * Its own names: SKY_GLSL is pasted into the planet pass, which has a
     * hash and an fbm of its own. */
    /* A hash with no sine in it: the deck is sampled hundreds of km out, and
     * fract(sin(big)) loses its precision there and draws stripes. */
    'float skyHash(vec2 p) {',
    '  vec3 p3 = fract(vec3(p.xyx) * 0.1031);',
    '  p3 += dot(p3, p3.yzx + 33.33);',
    '  return fract((p3.x + p3.y) * p3.z);',
    '}',
    'float skyNoise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), f.x),',
    '             mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), f.x), f.y);',
    '}',
    /* Each octave turned against the last (about 37 degrees), or the value
     * noise's own grid shows through as a field of squares. */
    'float skyFbm(vec2 p) {',
    '  float s = 0.0, a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 5; i++) { s += a * skyNoise(p); p = rot * p * 2.03 + 17.0; a *= 0.5; }',
    '  return s / 0.96875;',
    '}',
    'vec3 groundSkyAt(vec3 rd) {',
    '  float sunUp = dot(uSkySun, uSkyUp);',
    '  float air = uSkyA.w;',
    '  float dayT = clamp((sunUp + 0.10) / 0.36, 0.0, 1.0);',
    '  float day = dayT * dayT * (3.0 - 2.0 * dayT);',
    '  float lit = day * min(1.0, air / 0.25);',
    '  float bright = air > 0.0 ? 0.32 + 0.68 * min(1.0, air / 0.6) : 0.0;',
    '  vec3 sc = mix(uSkyA.rgb, vec3(0.70, 0.83, 1.0), 0.62);',
    '  vec3 zen = sc * 0.58 * bright;',
    '  vec3 hor = mix(sc, vec3(1.0), 0.38) * bright * 1.04;',
    '  float e = dot(rd, uSkyUp);',
    '  vec3 col = mix(hor, zen, pow(clamp(e, 0.0, 1.0), 0.55));',
    '  float low = 1.0 - clamp(sunUp / 0.26, 0.0, 1.0);',
    '  vec3 sunH = uSkySun - uSkyUp * sunUp;',
    '  float toward = 0.5 + 0.5 * dot(normalize(rd - uSkyUp * e + 1e-6), normalize(sunH + 1e-6));',
    '  col = mix(col, vec3(1.0, 0.52, 0.28) * bright * 0.92, low * 0.62 * (1.0 - clamp(e * 2.0, 0.0, 1.0)) * toward);',
    '  col += vec3(1.0, 0.94, 0.82) * pow(max(0.0, dot(rd, uSkySun)), 80.0) * 0.55 * lit;',
    /* THE DECK FROM UNDERNEATH (2026-11-03). The cover overhead is
     * Weather.overhead's - the field the planet is painted with, sampled
     * at the zenith - and the deck is drawn as a ceiling at its base
     * height, broken by a fine noise of its own whose threshold is set by
     * that cover, so a third of the sky in cloud is a third of the ceiling
     * (the planet's field varies over thousands of km; what is overhead is
     * its local value, and the texture under it is this).
     *
     * NOT THE SHELL SEEN EDGE-ON. The sea polish took the cloud film off
     * the ground below 3 km of eye height because, painted on the sphere,
     * it lay on the sea round a rig and streaked it white. That stays off.
     * This is in the sky pass, behind everything, and toward the horizon -
     * where a flat deck would be seen edge-on and its texture would crowd
     * into a hard line - it fades into its own mean: the far deck is a
     * grey of the cover's weight, which is what a far overcast is. The
     * haze takes the ground into the same grey, so there is no seam. */
    '  float cov = uSkyC.x;',
    '  if (cov > 0.002) {',
    '    vec3 ax = abs(uSkyUp.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);',
    '    vec3 dE = normalize(cross(uSkyUp, ax)), dN = cross(uSkyUp, dE);',
    /* Sampled no lower than 6 degrees: below that the deck is far and
     * edge-on, its texture is not drawn (op, below), and sampling it would
     * squeeze the noise into vertical streaks - which is exactly what the
     * first cut of this did, a curtain hanging from the deck to the
     * horizon. */
    '    float ee = max(e, 0.10);',
    '    vec2 P = vec2(dot(rd, dE), dot(rd, dN)) / ee * uSkyD.x + uSkyD.yz;',
    '    vec2 wq = P * 0.15;',
    '    wq += vec2(skyNoise(wq * 0.5 + 3.1), skyNoise(wq * 0.5 + 7.7)) * 1.6;',
    '    float nz = skyFbm(wq);',
    /* The fbm sits about 0.5 +- 0.12, so this threshold covers about
     * `cov` of the ceiling: 10% at 0.1, half at 0.5, 90% at 0.9; past
     * 0.88 it closes to a lid. */
    '    float thr = 0.5 + 0.19 * (1.0 - 2.0 * cov);',
    '    float m = smoothstep(thr - 0.06, thr + 0.06, nz);',
    '    m = max(m, smoothstep(0.88, 1.0, cov));',
    '    float hz = smoothstep(0.10, 0.40, e);',
    '    float op = mix(cov, m, hz) * 0.97;',
    /* The underside: grey, a little of the air's colour in it, darker
     * where it is thick and darker again in a storm; brighter round the
     * sun it is hiding, and warmed from the sun's side at dusk like the
     * sky it replaces. */
    '    vec3 grey = mix(vec3(0.74, 0.76, 0.80), sc, 0.15);',
    /* Its thickness fades to the mean with the texture, or the shading
     * of the edge-on deck draws the same streaks the cover would. */
    '    float thick = mix(0.35, smoothstep(thr, thr + 0.25, nz), hz);',
    /* sqrt of the gloom's dimming, not all of it: the deck's underside is
     * the bright thing in an overcast sky, and at the full figure a grey
     * noon at sea read as dusk. */
    '    vec3 under = grey * (0.95 - 0.35 * thick) * bright * (1.0 - 0.55 * uSkyC.y) * sqrt(uSkyD.w);',
    '    under += vec3(1.0, 0.95, 0.85) * pow(max(0.0, dot(rd, uSkySun)), 6.0) * 0.18 * (1.0 - 0.5 * cov) * bright;',
    '    under = mix(under, vec3(1.0, 0.52, 0.28) * bright * 0.50 * uSkyD.w, low * 0.45 * toward);',
    /* And the gaps are under the same weather: dimmer, not a clear day. */
    '    col *= mix(1.0, uSkyD.w, cov);',
    '    col = mix(col, under, op);',
    '  }',
    '  return mix(vec3(0.0157, 0.0235, 0.047), col, lit);',
    '}'
  ].join('\n');

  /* ---- THE PIT WALL, PER PIXEL (2026-11-02, fourth round) ----------------
   *
   * The wall round a ground port's cut used to be built in JS every time the
   * camera moved — about 10,000 quads from the cone, the strata traced
   * through them, the cells a bed's edge crossed split and blended — and it
   * cost 7 to 22 ms a frame while orbiting (measured in the probe, headless
   * Chrome, cloud box), on a CPU whose budget the trajectory predictor
   * already spends. A unit grid placed by a vertex shader was the first
   * answer; Astra pointed out that the orbital cutaway is already per pixel
   * (the keyhole discard in FRAG_MESH), and asked for the walls the same way.
   *
   * So there is no wall mesh at all. One full-screen pass casts each pixel's
   * view ray against the cone — narrow end round her, widening toward the
   * eye, held to a cylinder where main.js caps it — and where the ray leaves
   * the cone, that is the wall: shaded as rock, its depth written so the bay
   * and her composite against it. The eye sits on the cone's axis at its
   * wide end, so every ray that does not run out past her meets the wall
   * exactly once. Then, per pixel:
   *   - above the street, no wall: the pit's rim is the exact curve where the
   *     cone meets the ground;
   *   - in the bay's open air (the room and the shaft), no wall: the edge
   *     where the rock gives way to the room is a curve too. Those two were
   *     the cell-quantised sawtooth rim at Ashford from 0.2 and 0.6 km;
   *   - the beds come from the hit's depth under the street, dipped and
   *     folded, so their edges are curves rather than stair-steps.
   * The CPU's part is uniforms. GLWorld.wallHit and GLWorld.wallFrag are the
   * same arithmetic in JS, which is what the test reads. */
  /* LOOK B'S SCORCHED PLATE, one colour for every cut face that is not hot
   * (sixth round): the meshes' outer band, the street's, the lip's, and the
   * building's sliced wall filled in over the street (FRAG_WALL). Written
   * into each shader from here, so they cannot drift apart; GL.cutColour
   * hands the test the same numbers. */
  var CUT_SCORCHED = [0.16, 0.11, 0.085];
  var SCORCHED_GLSL = 'vec3(' + CUT_SCORCHED.join(', ') + ')';
  /* THE FOOTPRINT's two numbers, here because FRAG_WALL is written with
   * them: what stands a quarter of a metre over the street is standing on
   * it, and the mask holds each texel's tallest surface up to half a
   * kilometre, taller held at the top.
   *
   * FOOT_MIN WAS A METRE, and measuring said otherwise (seventh round,
   * 2026-11-03; doctrine 6). Over 20 ground ports of kawartha, beaverton
   * and driftwood the meshes' upward faces near the cut's edge run in an
   * unbroken spread from the street up: kerbs and plaza slabs at 0.05 to
   * 0.15 m, pad trims 0.1 to 0.35 m, landing pads 0.6 to 0.9 m (Terminus
   * Downport's is 0.8 m and 940 m^2), plazas 0.7 to 1.6 m (Groundside
   * Groundport) and 1.6 to 3 m (Kestrel Groundport), then sheds and decks
   * from 2.5 m and buildings, whose lowest roofs near an edge were 4.0 to
   * 4.6 m. There is no gap to put "an apron is not a building" in, and a
   * metre fell inside two plazas, so one apron's cut was one edge on one
   * side of the line and two on the other. Not counted, an apron is the
   * sixth round's double line again, its band and the street's a pad's
   * height apart — 0.8 m is two pixels at 1.4 km. Counted, it is one edge,
   * its own, as a building's is. So everything counts down to where the
   * lines would part by under a pixel there (0.42 m a pixel at 2560
   * wide), and above
   * what a slab laid flat on the port's frame stands over the curved
   * street by the curve alone: at most 0.18 m measured (half a kilometre
   * out on a 650 km world). The shaft and the hangar are metres under the
   * street and still mark nothing. */
  /* HEIGHT OVER THE WORLD'S SPHERE, EXACTLY (2026-11-03), of a point `xy`
   * km east and north of the mouth and `z` km up its flat frame, on a world
   * of radius R (0: flat). This was z + d^2/2R, the parabola, which is the
   * sphere only to second order: it reads low by d^4/8R^3. On a planet that
   * is nothing, but stage 2 put ports on small moons — Harrow Hold sits on
   * a 134 km one, and from a grazing 8 km boom the cut crosses the street
   * 3.9 km from the mouth, where the parabola had a 10 m building 11 mm
   * short (render.test.js) and is 0.2 m short at the mask's 8 km reach,
   * which is FOOT_MIN's own size. This form is exact and still stable in
   * single precision: |p - C| - R rewritten so nothing of size R is
   * subtracted from anything of size R. The mask (FRAG_FOOT), the wall's
   * test (FRAG_WALL) and both JS twins below use it, so they agree. */
  function overSphere(e, n, z, R) {
    if (!(R > 0)) return z;
    var d2 = e * e + n * n;
    return (d2 + z * (2 * R + z)) / (Math.sqrt(d2 + (R + z) * (R + z)) + R);
  }
  var OVER_SPHERE_GLSL =
    'float overSphere(vec2 xy, float z, float R) {' +
    '  if (!(R > 0.0)) return z;' +
    '  float d2 = dot(xy, xy);' +
    '  return (d2 + z * (2.0 * R + z)) / (sqrt(d2 + (R + z) * (R + z)) + R);' +
    '}';
  var FOOT_MIN = 0.00025; // km
  var FOOT_TOP = 0.5;     // km
  var FRAG_WALL = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vDisc;',
    'in vec2 vPx;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform vec2 uScreenPx;',
    'uniform float uFlen;',
    'uniform vec3 uWS;',          // her, relative to the eye, km
    'uniform vec3 uWR;',          // the cone's radius at her, at the eye, and its cap, km
    'uniform vec3 uWEnt;',        // the shaft mouth on the street, relative to the eye, km
    'uniform vec3 uWE, uWN, uWU;',// the ground frame: east, north, up
    'uniform vec4 uWRoomA;',      // room x0, x1, y0, y1, pad radii
    'uniform vec4 uWRoomB;',      // room z0, z1 (model z), lift, duct
    'uniform vec4 uWShip;',       // her x, y on the street, metres; pad radius km; seed
    'uniform vec4 uWFold;',       // dip x, dip y, fold phase 1, phase 2
    'uniform vec3 uWFill, uWRockA, uWRockB;', // the world's own loose fill and two beds (Render.groundRock)
    'uniform float uWPh3;',
    'uniform vec3 uSunDir;',
    'uniform float uNear, uInvLogRange;',
    /* ---- the burnt edge (2026-11-02, fifth round) --------------------- */
    'uniform vec4 uWPlanet;',     // the world's centre relative to the eye, km; its radius
    'uniform vec4 uWRim;',        // the cut-face band's colour, and its width as a fraction of the cone's radius
    /* ---- ONE EDGE WHERE A BUILDING STANDS (2026-11-02, sixth round) ---- */
    'uniform sampler2D uWMask;',  // the port's footprint on the street: sqrt(its tallest surface there / FOOT_TOP) (streetFootprint)
    'uniform vec4 uWMaskB;',      // its centre east, north of the mouth, km; half its side, km; w = 1 when there is one
    'out vec4 frag;',
    'float whash(float a, float b) { return fract(sin(a * 12.9898 + b * 78.233) * 43758.5453); }',
    OVER_SPHERE_GLSL,
    /* How tall the port's own cut meshes stand over a point (relative to
     * the eye, km) — a building, a shed, the city — in km, and 0 where
     * nothing does. The street's band and the lip's are left out where
     * something does: the building's own cut face is that place's edge.
     * See THE FOOTPRINT over FRAG_FOOT. */
    'float footH(vec3 rel) {',
    '  if (uWMaskB.w < 0.5) return 0.0;',
    '  vec3 q = rel - uWEnt;',
    '  vec2 uv = (vec2(dot(q, uWE), dot(q, uWN)) - uWMaskB.xy) / (2.0 * uWMaskB.z) + 0.5;',
    '  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) return 0.0;',
    /* The mask holds the square root of the height's fraction of FOOT_TOP
     * (FRAG_FOOT), so it is decoded by squaring. */
    '  float h = texture(uWMask, uv).r;',
    /* A CRACK IS NOT A STREET (seventh round). Two meshes that meet edge
     * to edge without sharing vertices can leave a one-texel line between
     * them where no triangle covers a texel's centre (two such texels at
     * Ashford from 1.4 km). A point there reads as no building and would
     * get the street's treatment in the middle of one. So an empty sample
     * whose texel has building on BOTH sides, across or along, is given
     * the lower of the two — which fills a crack and leaves an outer edge
     * exactly where it was, since past an edge one side is empty. */
    '  if (h * h * ' + FOOT_TOP.toFixed(4) + ' < ' + FOOT_MIN.toFixed(6) + ') {',
    '    ivec2 n = textureSize(uWMask, 0);',
    '    ivec2 c = clamp(ivec2(uv * vec2(n)), ivec2(1), n - 2);',
    '    float l = texelFetch(uWMask, c - ivec2(1, 0), 0).r, r = texelFetch(uWMask, c + ivec2(1, 0), 0).r;',
    '    float d = texelFetch(uWMask, c - ivec2(0, 1), 0).r, u = texelFetch(uWMask, c + ivec2(0, 1), 0).r;',
    '    h = max(h, max(min(l, r), min(d, u)));',
    '  }',
    '  h *= h * ' + FOOT_TOP.toFixed(4) + ';',
    '  return h >= ' + FOOT_MIN.toFixed(6) + ' ? h : 0.0;',
    '}',
    /* Where a view ray leaves the cone, km along it, or -1 when it does not
     * before her (seventh round: the wall's own ray cast, moved here so the
     * street's test below can ask it too). The eye sits on the axis, so a
     * ray starts inside and this is the one place it crosses the surface.
     * x is along the axis from the eye toward her, c the cosine between ray
     * and axis; the radius at x is rEye + k x, held to the cap. Near the eye
     * it is the cylinder (where the cone would be wider than the cap), then
     * the cone, out to her. */
    'float coneExit(vec3 rd, out bool cyl) {',
    '  float L = length(uWS);',
    '  float c = dot(rd, uWS / max(L, 1e-9));',
    '  cyl = false;',
    '  if (c <= 0.0) return -1.0;',
    '  float sn = sqrt(max(0.0, 1.0 - c * c));',
    '  float k = (uWR.x - uWR.y) / max(L, 1e-9);',
    '  float cap = min(uWR.z, uWR.y);',
    '  float xc = k < 0.0 ? max(0.0, (uWR.y - cap) / -k) : 0.0;',
    '  float t = sn > 1e-6 ? cap / sn : 1e30;',
    '  cyl = t * c <= xc;',
    '  if (!cyl) {',
    '    float den = sn - k * c;',
    '    if (den <= 1e-9) return -1.0;',
    '    t = uWR.y / den;',
    '  }',
    '  return t * c >= L ? -1.0 : t;',
    '}',
    'void main() {',
    '  vec3 rd = normalize(uRight * (vPx.x - uScreenPx.x) + uUp * (uScreenPx.y - vPx.y) + uFwd * uFlen);',
    '  float L = length(uWS);',
    /* ---- THE BURNT EDGE IN THE STREET (fifth round) -------------------
     * Astra: "why is the ground port cutaway not have the glowing edge
     * effect?" The port's own meshes get the keyhole's cut-face band
     * (FRAG_MESH, look B: the inner 35% hot and fed to the glow pass, the
     * rest scorched plate), but the planet's surface was only discarded
     * inside the cone — so where the cut broke the street there was no
     * edge at all, and the buildings' rim stopped dead at the ground.
     *
     * The band is the SAME test: the ray meets the world's sphere (the
     * very surface the planet pass draws, so the two agree), and a hit
     * just outside the cone, within the band's width of it, is painted
     * the way FRAG_MESH paints a cut wall — with that shader's width rule
     * (a fraction uWRim.w of the cone's radius there), its 35% split, its
     * colour and its glow, and its rule that a surface lying ALONG the
     * line of sight gets no band. Written a hair nearer than the ground so
     * it wins the depth test against the planet's own fragment there.
     * A ray that meets the street INSIDE the cone carries on to the wall
     * below; one that meets it anywhere else is the planet's to draw.
     *
     * Here and not in the planet pass, though that is where the street is
     * cut: drawBodies writes with the glow mask turned off (a world is lit,
     * it does not glow), and the hot edge's whole look is that it feeds
     * the glow. This pass writes alpha, and it meets the sphere with the
     * planet pass's own arithmetic from the same float uniforms, so its
     * rounding is the planet's rounding and 0.05% nearer is enough to win.
     *
     * The width is the mesh band's as it now is — a plain fraction of the
     * cone's radius. FRAG_MESH's "THE BAND IS CAPPED" note describes a
     * uCutBand.x ceiling that look B (1248a7b, 2026-10-30) took out; were
     * it ever put back, it must go in here and on the lip too, or the
     * street's edge and a building's will part company at the corner. */
    '  vec3 a0 = uWS / max(L, 1e-9);',
    '  float sdS = -1.0;',            // the street's depth on this ray, km along the view axis; -1 for none
    '  if (uWPlanet.w > 0.0) {',
    '    float pb = dot(rd, uWPlanet.xyz);',
    '    float pc = dot(uWPlanet.xyz, uWPlanet.xyz) - uWPlanet.w * uWPlanet.w;',
    '    float pdisc = pb * pb - pc;',
    '    if (pc > 0.0 && pdisc > 0.0) {',
    '      float ts = pb - sqrt(pdisc);',
    '      if (ts > 0.0) {',
    '        vec3 hs = rd * ts;',
    '        sdS = dot(hs, uFwd);',
    '        float tt = dot(hs, uWS) / max(L * L, 1e-12);',
    '        float rs = min(mix(uWR.y, uWR.x, tt), uWR.z);',
    '        vec3 offs = hs - uWS * tt;',
    '        float ds = length(offs);',
    '        bool inCone = tt > 0.0 && tt < 1.0 && ds < rs;',
    '        if (!inCone) {',
    '          vec3 ns = normalize(hs - uWPlanet.xyz);',
    /* UNDER A BUILDING (sixth round) the street's band is not drawn: the
     * building's is the edge, and the street's, seen through the cut-away
     * building just inside it, was a second orange line with a dark strip
     * between. What IS seen there, between the hole and the building's
     * band, is the building's own sliced wall from above — the cone's
     * surface running down through it from its roof to the street. Left as
     * street it read as a ledge (the coordinator, on the first cut of
     * this), so it is painted as what it is: look B's scorched plate,
     * glowing nothing. The hot third stays where the building has it, at
     * its top edge, on the roof's own cut; together they are one wider
     * burnt edge where a building stands.
     *
     * Which street points (seventh round): those whose line of sight LEFT
     * THE CONE INSIDE A BUILDING — the cone's surface there, where the ray
     * crosses it, is within the footprint and under the height the
     * building stands at that spot. That is what a sliced wall is, and it
     * asks the mask where the slice is, not where the street is. The sixth
     * round asked at the street point and then backed the ray up to the
     * roof's height, which is the same thing in the middle of a building
     * and wrong at its side: there the ray leaves the cone inside the
     * building but reaches the street just outside it (or the other way
     * round), and the street showed through as a hair-thin light diagonal
     * up the building's side wall at the corner. Asked at the crossing, the
     * scorched face meets the side wall's own cut band exactly, because
     * both are where the cone meets that wall.
     * The height is over the world's sphere, as the mask's is (FRAG_FOOT).
     * Everywhere else the street keeps its band, under a building or not.
     * The sixth round discarded it under any footprint, which was right
     * only while the footprint was asked at the street: a ray that reaches
     * the street under a building having left the cone in the air came in
     * through a wall the meshes draw, which hides the band by depth anyway,
     * and the mask's linear filter reaches half a texel past a wall's foot,
     * where the discard took the band out of open street and left the
     * plain street showing — that strip, a pixel wide, was most of the
     * light diagonal. GLWorld.streetBand is this in JS. */
    '          bool cylE;',
    '          float te = coneExit(rd, cylE);',
    '          if (te > 0.0 && te < ts) {',
    '            vec3 pe = rd * te;',
    '            vec3 qe = pe - uWEnt;',
    '            float ee = dot(qe, uWE), en = dot(qe, uWN);',
    '            float he = overSphere(vec2(ee, en), dot(qe, uWU), uWPlanet.w);',
    '            float fe = footH(pe);',
    '            if (fe > 0.0 && he < fe) {',
    '              frag = vec4(' + SCORCHED_GLSL + ', 0.0);',
    '              float sd2 = dot(hs, uFwd) * 0.9995;',
    '              gl_FragDepth = clamp(log2(max(uNear, sd2) / uNear) * uInvLogRange, 0.0, 1.0);',
    '              return;',
    '            }',
    '          }',
    '          if (tt > 0.0 && tt < 1.0 && ds < rs * (1.0 + uWRim.w) &&',
    '              abs(dot(ns, offs / max(ds, 1e-9))) < 0.8) {',
    '            float ru = (ds - rs) / (rs * uWRim.w);',
    '            frag = ru < 0.35 ? vec4(uWRim.rgb, 0.85) : vec4(' + SCORCHED_GLSL + ', 0.0);',
    '            float sd = dot(hs, uFwd) * 0.9995;',
    '            gl_FragDepth = clamp(log2(max(uNear, sd) / uNear) * uInvLogRange, 0.0, 1.0);',
    '            return;',
    '          }',
    '          discard;',
    '        }',
    '      }',
    '    }',
    '  }',
    /* The ray against the cone (coneExit, above). */
    '  vec3 a = a0;',
    '  float c = dot(rd, a);',
    '  float k = (uWR.x - uWR.y) / max(L, 1e-9);',
    '  float cap = min(uWR.z, uWR.y);',
    '  bool cyl;',
    '  float t = coneExit(rd, cyl);',
    '  if (t < 0.0) discard;',
    '  vec3 vRel = rd * t;',
    '  vec3 radial = vRel - a * (t * c);',
    '  radial /= max(length(radial), 1e-9);',
    '  vec3 vNrm = cyl ? radial : normalize(radial - a * k);',
    '  vec3 q = vRel - uWEnt;',
    '  float hm = dot(q, uWU) * 1000.0;',                 // metres above the street
    '  if (hm > 0.0) discard;',
    '  float r = uWShip.z;',
    '  float lx = dot(q, uWE) / r, ly = dot(q, uWN) / r, lz = hm * 0.001 / r;',
    '  float mz = lz - uWRoomB.z;',
    '  if (lx > uWRoomA.x && lx < uWRoomA.y && ly > uWRoomA.z && ly < uWRoomA.w &&',
    '      mz > uWRoomB.x && mz < uWRoomB.y) discard;',
    '  if (abs(lx) < uWRoomB.w && abs(ly) < uWRoomB.w && mz >= uWRoomB.y) discard;',
    /* The beds: dipped and folded together, eased in below the street. */
    '  float xm = lx * r * 1000.0, ym = ly * r * 1000.0;',
    '  float ease = min(1.0, -hm / 40.0);',
    '  float kw = 6.28318530718 / 140.0;',
    '  float fold = 0.6 * sin(xm * kw + uWFold.z) * cos(ym * kw * 0.83 + uWFold.w) +',
    '               0.4 * sin((xm * 0.61 - ym * 0.79) * kw * 1.7 + uWPh3);',
    '  float d = -(hm - ((xm - uWShip.x) * uWFold.x + (ym - uWShip.y) * uWFold.y + fold * 22.0) * ease);',
    '  vec3 base; float bed;',
    '  if (d < 0.35) { base = vec3(0.169, 0.176, 0.192); bed = 0.0; }',
    '  else if (d < 0.60) { base = vec3(0.553, 0.565, 0.588); bed = 1.0; }',
    '  else if (d < 1.80) { base = vec3(0.651, 0.635, 0.604); bed = 2.0; }',
    '  else if (d < 3.40) { base = vec3(0.247, 0.227, 0.208); bed = 3.0; }',
    '  else if (d < 6.40) { base = uWFill; bed = 4.0; }',
    '  else {',
    '    float dd = d - 6.4;',
    '    float B13 = 5.0 * (pow(1.22, 13.0) - 1.0) / 0.22;',
    '    float i = dd < B13 ? floor(log(1.0 + dd * 0.044) / log(1.22)) : 13.0 + floor((dd - B13) / 60.0);',
    '    base = mod(i, 2.0) < 0.5 ? uWRockA : uWRockB;',
    '    bed = 5.0 + i;',
    '  }',
    '  float light = 0.86 + 0.28 * whash(uWShip.w, bed);',
    '  float warm = (whash(uWShip.w + 7.0, bed) - 0.5) * 0.07;',
    '  base = clamp(base * light + vec3(warm, 0.0, -warm), 0.0, 1.0);',
    '  vec3 n = normalize(vNrm);',
    '  if (dot(n, -vRel) < 0.0) n = -n;',
    '  float lam = max(0.0, dot(n, uSunDir));',
    '  frag = vec4(base * (0.26 + 0.70 * lam), 0.0);',
    /* AND DOWN THE WALL'S LIP (fifth round): the same band, the same width
     * in metres as the street's beside it — the cone's radius here times
     * the band fraction — run down from the street, hot at the top where
     * it meets the street's hot edge, scorched below, then the beds. So
     * the rim reads as one burnt edge round the hole, street and rock. */
    '  float rh = cyl ? cap : (uWR.y + k * t * c);',
    '  float lipM = rh * uWRim.w * 1000.0;',
    /* (Sixth round.) Under a building there is no hot top: the street
     * above it is the building's sliced wall, scorched, and the lip carries
     * that on down the same width before the rock. Left as rock there, the
     * wall's top beds showed instead — the dark one 0.35 m deep, then a
     * pale one 0.25 m deep, a pixel or less from 1.4 km — and that pale bed
     * was the broken light line along the strip's inner seam. */
    '  if (-hm < lipM) {',
    '    float lu = -hm / max(lipM, 1e-6);',
    '    frag = (lu < 0.35 && footH(vRel) == 0.0) ? vec4(uWRim.rgb, 0.85) : vec4(' + SCORCHED_GLSL + ', 0.0);',
    '  }',
    '  float depth = dot(vRel, uFwd);',
    /* THE LIP WINS AT THE SEAM (seventh round). The planet pass and this
     * one each decide for themselves whether a street point is inside the
     * cone (the same test, but from different arithmetic, and the street is
     * the world's sphere while the cone's crossing is found from the ray),
     * and in the last centimetre either way they can disagree. Where the
     * planet kept a street pixel this pass sent down the wall, the lip's
     * top lay a hair beyond that street and lost the depth test to it, so
     * the plain street showed: the half-dozen light pixels strung along the
     * strip's inner seam under the building at Ashford from 1.4 km, and
     * fainter ones in the hot band in open street. The lip's band is never
     * behind anything real between it and the street a few metres above,
     * so it is written a hair nearer than the street on its ray, as the
     * street's own band is. */
    '  if (-hm < lipM && sdS > 0.0) depth = min(depth, sdS * 0.9995);',
    '  gl_FragDepth = clamp(log2(max(uNear, depth) / uNear) * uInvLogRange, 0.0, 1.0);',
    '}'
  ].join('\n');

  /* ---- THE FOOTPRINT (2026-11-02, sixth round) ----------------------------
   * What FRAG_WALL's footH reads: the port's cut meshes seen straight
   * down, into a small mask in the ground frame. Each mesh the cut was on
   * this frame is drawn again with its own buffers, flattened onto the
   * street, and a fragment survives only where the surface stands above
   * the street (FOOT_MIN) — so a roof marks its building, a wall that is
   * a line from above marks nothing on its own, and the shaft, the hangar
   * and anything else under the ground mark nothing at all. The height is
   * over the world's SPHERE (the street the planet pass draws), exactly —
   * overSphere, no longer the d^2/2R parabola — and each texel keeps the TALLEST
   * surface over it (MAX blending), which is how high the building's cut
   * face runs there. The vertex stage is built once the
   * mesh program has linked, at its aPos location, because these are the
   * mesh pass's own vertex arrays. */
  function vertFootSrc(loc) {
    return [
      '#version 300 es',
      'layout(location = ' + loc + ') in vec3 aPos;',
      'uniform vec3 uFOff;',     // the mesh's origin east, north, up of the mouth, km
      'uniform mat3 uFRot;',     // its axes in east, north, up
      'uniform float uFScale;',
      'uniform vec3 uFBox;',     // the mask's centre east, north, km; half its side, km
      'uniform float uFCurv;',   // 1 / 2R, per km
      'out float vH;',
      OVER_SPHERE_GLSL,
      'void main() {',
      '  vec3 g = uFOff + uFRot * (aPos * uFScale);',
      '  vH = overSphere(g.xy, g.z, uFCurv > 0.0 ? 0.5 / uFCurv : 0.0);',
      '  gl_Position = vec4((g.xy - uFBox.xy) / uFBox.z, 0.0, 1.0);',
      '}'
    ].join('\n');
  }
  var FRAG_FOOT = [
    '#version 300 es',
    'precision highp float;',
    'in float vH;',
    'uniform float uFMin;',
    'out vec4 frag;',
    'void main() {',
    '  if (vH < uFMin) discard;',
    /* Its height, kept by MAX blending: the texel holds its tallest
     * surface, the roof, which is where the cut face starts down from.
     * (Seventh round.) As the square root of its fraction of FOOT_TOP, so
     * the eight bits are fine where things are low — 10 cm steps at a
     * 0.3 m pad, 0.7 m at a 20 m roof, 4 m at the top — where plain
     * fractions were two-metre steps everywhere and a 0.3 m pad read as
     * 2 m or nothing. And rounded UP, by half a step before the store
     * rounds to nearest: a roof read a hair high only paints the sliced
     * wall where the roof itself is drawn in front of it, where one read
     * low left street showing in a sliver under the roof's band. */
    '  frag = vec4(min(1.0, sqrt(clamp(vH / ' + FOOT_TOP.toFixed(4) + ', 0.0, 1.0)) + 0.5 / 255.0));',
    '}'
  ].join('\n');

  var FRAG_SKY = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vDisc;',
    'in vec2 vPx;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform vec2 uScreenPx;',
    'uniform float uFlen;',
    SKY_GLSL,
    'out vec4 frag;',
    'void main() {',
    '  vec3 rd = normalize(uRight * (vPx.x - uScreenPx.x) + uUp * (uScreenPx.y - vPx.y) + uFwd * uFlen);',
    '  frag = vec4(groundSkyAt(rd), 0.0);',
    '}'
  ].join('\n');

  /* ---- GROUND DETAIL: what the surface looks like from a few km up -------
   * (2026-11-02)
   *
   * Astra, zoomed out over Downwell: the ground is "one flat colour". It
   * was. The terrain field below is looked up at 2.6 cycles per world
   * radius, so its finest octave is a couple of hundred kilometres across
   * — from eight kilometres up the whole view lies inside one cell of it,
   * and the screen was flat orange with a speck of port in it. That field
   * is right for what it is for (coastlines from orbit); nothing was
   * drawing the scales in between.
   *
   * WHAT THIS ADDS. A body-fixed fractal field from 8 km cells down to
   * 8 m, eleven octaves of value noise each half the last, used three
   * ways: brightness and a warm/cool hue drift (mottling — soil, rock,
   * dust), a nudge to the elevation the sea and the ice caps are cut from
   * (so a coast seen from low down is crinkled, not a blur), and RELIEF —
   * the field's own analytic gradient taken as slope and lit by the sun,
   * so the ground has hills that face toward the light and away from it.
   *
   * IT DOES NOT CHANGE THE PICTURE FROM ORBIT, by construction rather than
   * by tuning. Every term is zero-mean (a multiplier of 1 + something
   * centred on 0, a relief that is linear in a slope centred on 0), so
   * averaged over any patch the colour is exactly the colour without it;
   * and each octave fades out as its cells shrink below a few pixels, so
   * by the time the camera is high enough that a cell is sub-pixel there
   * is nothing left of it to alias. Above GD.altHi the whole block is
   * skipped. Descending, detail grows in octave by octave out of the
   * colour that was already there: no pop.
   *
   * PRECISION IS THE REASON FOR ITS SHAPE. A world here is thousands of km
   * across and a cell is 8 m; in single precision a body-fixed position on
   * the surface is good to about half a metre, and the hash would be
   * hashing rounding error. So the field is evaluated on an INTEGER
   * lattice: JS picks an anchor near the eye, snapped to a multiple of the
   * coarsest cell in the world's body-fixed frame, and hands over its
   * lattice index (uGdAnchorCell, exact) and its offset from the eye
   * (uGdAnchorRel, small, subtracted in double). The shader works in the
   * small offset from that anchor and adds the anchor's index back as an
   * integer — shifted left by the octave, since every finer cell size is
   * the coarsest halved. The anchor can therefore move wherever it likes:
   * the field it describes is the same absolute field, cell for cell, and
   * re-anchoring cannot make the ground swim. GL.groundDetailAt is the
   * same arithmetic in JS and test/render.test.js holds it to that.
   *
   * And the ray. `bq - sqrt(disc)` loses everything below about half a
   * metre to cancellation at these radii; uGdCq is |eye-centre|^2 - R^2
   * computed in double as (d - R)(d + R), and the near root is taken as
   * cq / (bq + sqrt(disc)), which has no cancellation in it at all.
   *
   * SEEDED. The hash is salted with the world's own uSeed (Weather.hashSeed
   * of the body id) and nothing else: no Math.random, no draw from any
   * stream, so the same world has the same hills every visit and adding
   * this changed no other seed.
   *
   * TWO DIMENSIONS, CUBE-MAPPED. The field is 2D value noise on whichever
   * body-fixed plane the ground faces (a cube-map projection), blended with
   * the next plane across the seams between faces. Half the lookups of 3D
   * noise, and the projection keeps the integer lattice intact — dropping
   * a coordinate drops it from the anchor's index too.
   *
   * COST. Only fragments of the ground pay: four cheap hashes and a
   * bilinear blend per octave, and octaves stop at the first one finer
   * than a few pixels, so a pixel far off pays for three or four and one
   * under the ship for at most eleven (twice that in the seam band). Off
   * entirely above GD.altHi. See CHANGELOG for what was measured. */
  var GD = {
    cmax: 8.0,          // km — the coarsest cell; every other is this halved
    oct: 11,            // 8 km .. 7.8 m
    fadeLo: 2.0,        // an octave is gone when its cell is under this many pixels...
    fadeHi: 6.0,        // ...and fully in above this many
    gain: 0.80,         // amplitude, octave to octave (brightness/hue)
    /* SLOPE IS WHAT STREAKED (2026-11-02, third pass), measured by
     * switching each term off at Downwell 0.6 km: relief off, the diagonal
     * smears were gone; brightness off, they stayed. A slope lit by one sun
     * is the field's derivative along the sun's azimuth, and the derivative
     * of isotropic noise along one axis is a pattern drawn out across that
     * axis: embossing, which foreshortening at an oblique view then lays
     * over into diagonal streaks. Two changes: the slope's spectrum falls
     * off fast (relief is the big hills, not the gravel), and a slope
     * octave fades out at `slopeFade` times the footprint a brightness
     * octave does, because a derivative carries its octave's energy at a
     * higher frequency and aliases sooner. */
    slopeGain: 0.78,    // slope, octave to octave
    slopeFade: 2.5,
    bright: 0.90,       // brightness mottle at full strength (x the normalised field)
    hue: 0.35,          // warm/cool drift, coarse octaves only
    hueOct: 4,          // ...the first this many
    elev: 0.020,        // nudge to the elevation field, for the coast and caps
    relief: 0.16,       // slope at the coarsest octave, per unit gradient
    /* Shading clamps, and a cap on the brightness swing, at every range.
     * Without them the ground read as a pattern laid over the planet
     * rather than as terrain (Astra's coordinator, of the Downwell Downport
     * ice and Low Deep's band at 8 km: "camouflage"). */
    reliefMin: 0.80,
    reliefMax: 1.22,
    swing: 0.25,        // |brightness multiplier - 1| never exceeds this
    /* BRIGHT GROUND IS SUBTLE. Snow, ice and salt vary as faint blue-grey
     * shading, not as dark blotches: above `snowLo` luminance the detail is
     * scaled down to `snowAmp` of itself by `snowHi`, and what is left of
     * the darkening is turned cool. */
    snowLo: 0.55, snowHi: 0.85, snowAmp: 0.30,
    /* The floor under the sun term the relief is divided by. Lambert says
     * divide by n.l, and at a low sun that is a large gain: at 0.25 the
     * relief on Ashford Undercroft's moon (sun 9 degrees up) was four times
     * its noon contrast and clamped at both ends, so the ground read as
     * black-and-cream camouflage. Physically a low sun does throw long
     * shadows; this field has no shadows to throw, only slope, and slope
     * alone exaggerated that far looks like a fault, not a sunset. */
    reliefSun: 0.5,
    altLo: 40,          // km above the surface: full strength below...
    altHi: 140,         // ...and none at all above
    seam: 0.04          // cube-face blend band, in |n| difference
  };
  /* The normaliser that keeps the mottle's range independent of how many
   * octaves happen to be in: the sum of every octave's amplitude. */
  GD.norm = (1 - Math.pow(GD.gain, GD.oct)) / (1 - GD.gain);
  /* EACH OCTAVE TURNED BY ITS OWN ANGLE. Every octave on the same axis-
   * aligned lattice adds its lattice's own directional bias to the last,
   * and on a cube-map face seen obliquely that summed into diagonal streaks
   * across the whole view — brushed metal, or rain, not ground (Downwell,
   * 0.6 to 8 km). Turning octave k by k golden angles (137.5 degrees,
   * irrational against the lattice) leaves no two sharing an axis. The
   * anchor still lands exactly: JS turns the anchor's position by the same
   * angle in double precision and splits it into an integer cell and a
   * fraction per face and octave (uGdCell, uGdFrac), so the rotated
   * lattice is still the same absolute lattice from any anchor. */
  GD.rot = [];
  for (var gk = 0; gk < GD.oct; gk++) {
    var ga = 0.31 + gk * 2.39996323;
    GD.rot.push([Math.cos(ga), Math.sin(ga)]);
  }

  function gdFloat(v) { return v.toFixed(6); }
  /* ---- THE SEA AT A SEA PLATFORM (2026-11-02) ---------------------------
   *
   * Astra wants domes over the pads "to protect ships and their cargo from
   * the waves" - so near a platform the sea has to visibly HAVE waves, and
   * they have to break on the columns. Kept to this block, GL.setSeaPort
   * and the three marked lines in the planet shader, so it stays out of
   * the way of the haze, sky and ground-detail work in this file.
   *
   * WHAT IT IS: a swell of four long-crested trains (64, 41, 23 and 13 m,
   * deep-water speeds, about 1.2 m of amplitude between them) in a disc
   * SEA_WAVE_KM round the port, evaluated per fragment on the planet's own
   * sphere. It tilts the normal the sun is shaded with and puts a sun
   * glint on the slopes; it lifts the DEPTH the sea writes by the wave
   * height, so the water line climbs and drops on every column and trestle
   * (the rig's meshes are depth-tested against it); and it paints foam in
   * a ring round each of them, thicker as a crest passes. Whitecaps on the
   * highest crests. Each train fades out by its own wavelength with
   * distance, so nothing shimmers at the edge of the disc or from 2 km up.
   *
   * WHAT IT IS NOT: an ocean simulation. Nothing is integrated and nothing
   * is stored; it is a closed function of where and of sim time, so the
   * same second is the same sea. And the rig does NOT move with it - see
   * render.js, the platform is a semi-submersible and is meant to be still.
   *
   * COST: on the CPU, a handful of uniforms per frame while a platform is
   * within SEA_UPLOAD_KM (setSeaPort; the post list is built once per
   * port). On the GPU, the four sines everywhere in the disc, and the post
   * loop (fifty-six at most; the rig has fifty-two) only within the rig's own reach. */
  var SEA_WAVE_KM = 2.5;      // radius of the swell round a platform
  var SEA_POSTS = 56;            // and literally 56 in SEA_GLSL and its uniform: GLSL wants a constant. The rig has 52.
  var SEA_GLSL = [
    /* Height (km) and slope of the swell at p (km, port frame), sea time t
     * (s), seen from `dist` km away. */
    'vec3 seaSwell(vec2 p, float t, float dist) {',
    '  vec3 acc = vec3(0.0);',
    '  vec4 lam = vec4(64.0, 41.0, 23.0, 13.0);',      // metres
    '  vec4 amp = vec4(0.55, 0.36, 0.20, 0.10);',      // metres
    '  vec4 ang = vec4(0.35, 1.25, -0.55, 2.30);',
    '  vec2 pm = p * 1000.0;',
    '  for (int i = 0; i < 4; i++) {',
    '    float L = lam[i], k = 6.2831853 / L, w = sqrt(9.81 * k);',
    '    vec2 d = vec2(cos(ang[i]), sin(ang[i]));',
    /* Gone by the time a crest is a few pixels: past that it is a moire. */
    '    float fade = 1.0 - smoothstep(L * 8.0, L * 30.0, dist * 1000.0);',
    '    float ph = k * dot(d, pm) - w * t + float(i) * 1.7;',
    '    float a = amp[i] * fade;',
    '    acc.x += a * sin(ph);',
    '    acc.yz += a * k * cos(ph) * d;',
    '  }',
    '  acc.x *= 0.001;',                               // metres -> km
    '  return acc;',
    '}',
    /* x: height (km), yz: slope along uSeaE, uSeaN, w: foam 0..1 - or all
     * zero away from a platform. `hit` is eye-relative, km. */
    'vec4 seaWaves(vec3 hit, float tHit) {',
    '  if (uSeaRel.w <= 0.0) return vec4(0.0);',
    '  vec3 q = hit - uSeaRel.xyz;',
    '  vec2 lp = vec2(dot(q, uSeaE), dot(q, uSeaN));',
    '  float r = length(lp);',
    '  if (r > uSeaRel.w) return vec4(0.0);',
    '  float edge = 1.0 - smoothstep(uSeaRel.w * 0.55, uSeaRel.w, r);',
    '  vec3 sw = seaSwell(lp, uSeaK.x, tHit) * edge * uSeaK.z;',
    '  float foam = 0.0;',
    '  if (r < uSeaK.w) {',
    '    for (int i = 0; i < 56; i++) {',
    '      vec4 po = uSeaPost[i];',
    '      if (po.z <= 0.0) break;',
    /* ROUND, not the column's square: a wash spreads from a column as a
     * ring, and a square halo read from mid-distance as an outline drawn
     * round each one (2026-11-02). Its edge is torn by `tear` below. */
    '      vec2 rel0 = lp - po.xy;',
    '      float e = (length(rel0) - po.z * 1.15) * 1000.0;',  // metres off the column, roughly
    '      float crest = sw.x * 1000.0;',
    '      if (e > 9.0) continue;',
    '      float ring = 1.0 - smoothstep(-1.0, 3.5 + 3.0 * max(0.0, crest), e);',
    /* Breaking: brightest as a crest arrives, ebbing between, and torn up
     * by a little noise round the column so it is spray, not a halo. */
    '      float wash = 0.45 + 0.55 * smoothstep(-0.2, 0.6, crest);',
    '      float az = atan(rel0.y, rel0.x);',
    '      float tear = clamp(0.5 + 0.5 * sin(az * 7.0 + e * 1.3 - uSeaK.x * 1.7 + po.x * 4000.0)',
    '                       * sin(az * 3.0 - uSeaK.x * 0.9 + po.y * 3000.0) + 0.25, 0.0, 1.0);',
    '      foam = max(foam, ring * wash * tear);',
    '    }',
    '  }',
    /* Whitecaps: the highest crests break on their own. */
    '  float cap = smoothstep(0.95, 1.25, sw.x * 1000.0) * (1.0 - smoothstep(0.4, 1.6, tHit));',
    '  foam = max(foam, cap * 0.6);',
    '  return vec4(sw.x, sw.y, sw.z, foam * edge);',
    '}',
    /* The sea's colour under the swell: the slope-tilted normal for the
     * sun, a glint, and the foam. `sea` is the shader's own sea mask, so
     * a coast in the disc keeps its land. */
    /* THE GLINT, TONED (2026-11-02, second round). Looking toward a low sun
     * it was a large white patch, blown out: a wide lobe (power 140, half
     * width ~6 degrees), at full strength whatever the sun's height, added
     * on top of the water and clipped. Now:
     *   - a tight lobe (power 900, ~2 degrees): the sun's image on the
     *     water, broken up by the swell's slopes into sparkle, not a sheet;
     *   - Fresnel: water reflects 2% looking straight down and most of the
     *     light at grazing, which is where a low sun's glitter path is;
     *   - the sun's light through the air: its path is about 1/sin(height)
     *     atmospheres long, so a low sun is dimmer and redder in its own
     *     reflection, and below the horizon it has none;
     *   - and screened onto the water, never added: it approaches white
     *     without ever passing it, so nothing clips.
     * THE GAIN, MEASURED (2026-11-03; doctrine 6). Astra saw it faint, and
     * at 2.2 it was: the lobe's peak, (0.15 + 0.85 fres) * tr, is 0.26 for
     * a sun 7 degrees up, 0.22 at 17 and 0.15 high, so the brightest pixel
     * of the sun's image never came near the 0.85 cap — 0.58, 0.48 and
     * 0.33 screened onto the water — and from 4 km off a sun low over the
     * swell it was a smudge (ui-shots glint2, g2.2). Swept at 2.2, 3.5,
     * 4.5, 6 and 9: 4.5 brings the peak to the cap for a low or middling
     * sun and to 0.67 under a high one, with the lobe over 0.25 about 1.6
     * degrees across, still broken by the swell into sparkle; 6 caps under
     * every sun and 9 turned the far glint into a second sun disc. The cap
     * itself is unchanged, so it still cannot blow out. */
    'vec3 seaShade(vec3 col, vec3 base, vec3 n, vec3 rd, float sea, vec4 sw) {',
    '  if (uSeaRel.w <= 0.0 || sea < 0.01) return col;',
    '  vec3 n2 = normalize(n - (sw.y * uSeaE + sw.z * uSeaN));',
    '  float l2 = smoothstep(-0.14, 0.30, dot(n2, uSunDir));',
    /* No sun on the water through an overcast, and no glint of it
     * (2026-11-03; the same terms the ground takes, groundSkyAt's uSkyC). */
    '  float ovK = uSkyA.w > 0.0 ? uSkyC.z : 1.0;',
    '  if (uSkyA.w > 0.0) l2 = l2 * uSkyC.z + uSkyC.w;',
    '  vec3 c2 = base * (0.055 + 0.95 * l2);',
    '  float mu = dot(n, uSunDir);',                       // sine of the sun's height over the flat sea
    '  float tr = mu > 0.0 ? exp(-0.10 / max(mu, 0.015)) : 0.0;',
    '  vec3 sunC = vec3(1.0, 0.96, 0.88) * mix(vec3(1.0, 0.62, 0.38), vec3(1.0), smoothstep(0.02, 0.45, mu));',
    '  float fres = 0.02 + 0.98 * pow(1.0 - max(0.0, -dot(rd, n2)), 5.0);',
    '  float g = pow(max(0.0, dot(reflect(rd, n2), uSunDir)), 900.0) * (0.15 + 0.85 * fres) * tr * ovK;',
    '  vec3 hl = sunC * min(g * 4.5, 0.85);',
    '  c2 = 1.0 - (1.0 - c2) * (1.0 - hl);',
    '  c2 = mix(c2, vec3(0.88, 0.93, 0.96) * (0.12 + 0.88 * l2), clamp(sw.w, 0.0, 1.0));',
    '  return mix(col, c2, sea);',
    '}'
  ].join('\n');

  var GROUND_DETAIL_GLSL = [
    'uniform float uGdOn;',         // 0..1 strength by altitude; 0 skips the block
    'uniform vec3 uGdAnchorRel;',   // eye -> lattice anchor, km
    'uniform ivec2 uGdCell[' + (3 * GD.oct) + '];', // per face and octave: the turned anchor's cell...
    'uniform vec2 uGdFrac[' + (3 * GD.oct) + '];',  // ...and its fraction of one
    'const vec2 GD_ROT[' + GD.oct + '] = vec2[' + GD.oct + '](' + GD.rot.map(function (r) {
      return 'vec2(' + r[0].toFixed(7) + ', ' + r[1].toFixed(7) + ')'; }).join(', ') + ');',
    'uniform float uGdCq;',         // |eye - centre|^2 - R^2, in double
    /* A lattice corner's value. The integer index is folded to 0..1023
     * first, which is exact in a float, and then hashed with the cheap
     * fract hash the rest of this shader uses: the field repeats every 1024
     * cells of an octave — 8 km for the finest, 8,000 km for the coarsest —
     * which, under ten coarser octaves that do not repeat with it, is not a
     * thing anyone can see. An integer-multiply hash was the first version
     * and cost several times as much on GCN, where a 32-bit multiply runs
     * at a quarter rate. */
    'float gdH(ivec2 c, float s) {',
    '  vec3 p = fract(vec3(vec2(c & 1023), s) * vec3(0.1031, 0.1030, 0.0973));',
    '  p += dot(p, p.yzx + 33.33);',
    '  return fract((p.x + p.y) * p.z);',
    '}',
    /* 2D value noise with its analytic gradient (per cell): the slope costs
     * no extra lookups. */
    'vec3 gdNoise(ivec2 i, vec2 f, float s) {',
    '  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);',
    '  float a = gdH(i, s), b = gdH(i + ivec2(1, 0), s), c = gdH(i + ivec2(0, 1), s), d = gdH(i + ivec2(1, 1), s);',
    '  float k1 = b - a, k2 = c - a, k3 = a - b - c + d;',
    '  return vec3(a + k1 * u.x + k2 * u.y + k3 * u.x * u.y,',
    '              du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));',
    '}',
    /* One plane of the field: brightness, hue, and the slope in the
     * plane's two axes. `ax` picks the plane (0: y,z  1: z,x  2: x,y), the
     * cube-map projection, so the lattice stays the body-fixed one and the
     * anchor's integer index carries straight over. */
    'vec4 gdPlane(vec2 q, int face, float foot, float seed) {',
    '  float c = ' + gdFloat(GD.cmax) + ', amp = 1.0, samp = ' + gdFloat(GD.relief) + ';',
    '  float br = 0.0, hu = 0.0;',
    '  vec2 sl = vec2(0.0);',
    '  for (int k = 0; k < ' + GD.oct + '; k++) {',
    '    float w = smoothstep(' + gdFloat(GD.fadeLo) + ' * foot, ' + gdFloat(GD.fadeHi) + ' * foot, c);',
    '    if (w <= 0.0) break;',
    '    vec2 cs = GD_ROT[k];',
    '    int ix = face * ' + GD.oct + ' + k;',
    '    vec2 x = vec2(cs.x * q.x - cs.y * q.y, cs.y * q.x + cs.x * q.y) / c + uGdFrac[ix];',
    '    vec2 fl = floor(x);',
    '    vec3 nz = gdNoise(uGdCell[ix] + ivec2(fl), x - fl, seed + float(k) * 7.31);',
    '    nz.yz = vec2(cs.x * nz.y + cs.y * nz.z, -cs.y * nz.y + cs.x * nz.z);',
    '    float v = (nz.x - 0.5) * w * amp;',
    '    br += v;',
    '    if (k < ' + GD.hueOct + ') hu += v;',
    '    float ws = smoothstep(' + gdFloat(GD.fadeLo * GD.slopeFade) + ' * foot, ' + gdFloat(GD.fadeHi * GD.slopeFade) + ' * foot, c);',
    '    sl += nz.yz * (ws * samp);',
    '    c *= 0.5; amp *= ' + gdFloat(GD.gain) + '; samp *= ' + gdFloat(GD.slopeGain) + ';',
    '  }',
    '  return vec4(br, hu, sl);',
    '}',
    'vec2 gdPick(vec3 v, int ax) { return ax == 0 ? v.yz : ax == 1 ? v.zx : v.xy; }',
    'vec3 gdLift(vec2 g, int ax) { return ax == 0 ? vec3(0.0, g) : ax == 1 ? vec3(g.y, 0.0, g.x) : vec3(g, 0.0); }',
    /* x: brightness (zero-mean), y: hue (zero-mean), z: elevation nudge,
     * w: relief (zero-mean, already divided by the sun term). All zero
     * when the block is off. */
    'vec4 groundDetail(vec3 rd, vec3 n, float bq, float disc) {',
    '  if (uGdOn <= 0.0) return vec4(0.0);',
    '  float t = uGdCq / (bq + sqrt(max(disc, 0.0)));',
    '  vec3 qb = spinAbout(rd * t - uGdAnchorRel, uSpinAxis, -uSpinPhase);',
    '  vec3 nb = spinAbout(n, uSpinAxis, -uSpinPhase);',
    '  vec3 lb = spinAbout(uSunDir, uSpinAxis, -uSpinPhase);',
    /* GROUND PER PIXEL, ALONG THE STEEPER SCREEN AXIS (2026-11-02, third
     * pass). The first estimate was isotropic, t / (flen * cos), with the
     * cosine floored at 0.12 — so within seven degrees of the horizon it
     * stopped growing, and everywhere it was only an approximation of the
     * footprint along the view-tilted axis. Fine octaves outlived the pixel
     * that way and aliased into horizontal smears in the upper half of the
     * frame (Downwell, 0.6 and 2 km). Now each pixel's footprint is taken
     * from ray differentials: how far the hit on the local tangent plane
     * moves for one pixel right and one pixel down, exactly, and the LARGER
     * of the two decides when an octave fades. Analytic rather than dFdx /
     * dFdy because main() has already returned early for some pixels of a
     * quad by here (the hole, the limb), and screen derivatives in non-
     * uniform control flow are undefined. GLWorld.groundFootprint is the
     * same arithmetic in JS. */
    '  float fz = dot(rd, uFwd) / uFlen;',
    '  vec3 dRx = (uRight - rd * dot(rd, uRight)) * fz;',
    '  vec3 dRy = -(uUp - rd * dot(rd, uUp)) * fz;',
    '  float rn = dot(rd, n);',
    '  rn = rn < 0.0 ? min(rn, -0.004) : max(rn, 0.004);',
    '  vec3 dPx = t * (dRx - rd * (dot(dRx, n) / rn));',
    '  vec3 dPy = t * (dRy - rd * (dot(dRy, n) / rn));',
    '  float foot = max(length(dPx), length(dPy));',
    '  float seed = fract(uSeed * 0.61803) * 89.0;',
    /* The cube face this ground faces, and the next one. Across the seam
     * between two faces the two projections are blended over a narrow
     * band, which is the only place a pixel pays for both. */
    '  vec3 an = abs(nb);',
    '  int a0 = an.x >= an.y && an.x >= an.z ? 0 : (an.y >= an.z ? 1 : 2);',
    '  float m0 = a0 == 0 ? an.x : a0 == 1 ? an.y : an.z;',
    '  int a1 = a0 == 0 ? (an.y >= an.z ? 1 : 2) : a0 == 1 ? (an.x >= an.z ? 0 : 2) : (an.x >= an.y ? 0 : 1);',
    '  float m1 = a1 == 0 ? an.x : a1 == 1 ? an.y : an.z;',
    '  float wb = smoothstep(0.0, ' + gdFloat(GD.seam) + ', m0 - m1);',
    '  vec4 p0 = gdPlane(gdPick(qb, a0), a0, foot, seed);',
    '  vec3 slope = gdLift(p0.zw, a0);',
    '  vec2 bh = p0.xy;',
    '  if (wb < 1.0) {',
    '    vec4 p1 = gdPlane(gdPick(qb, a1), a1, foot, seed);',
    '    bh = mix(p1.xy, bh, wb);',
    '    slope = mix(gdLift(p1.zw, a1), slope, wb);',
    '  }',
    '  bh /= ' + gdFloat(GD.norm) + ';',
    '  slope -= nb * dot(slope, nb);',
    '  float rel = -dot(slope, lb) / max(dot(nb, lb), ' + gdFloat(GD.reliefSun) + ');',
    '  return vec4(bh.x, bh.y, bh.x * ' + gdFloat(GD.elev) + ', rel) * uGdOn;',
    '}',
    /* The albedo multiplier, applied once the ground's colour is settled
     * (seas, ice, twilight zones) and before the cloud deck covers it. The
     * sea takes almost none of it: water is flat, and mottled water reads
     * as more land in a different colour (the terrain block says the same
     * about its own relief). */
    'vec3 groundDetailTint(vec4 gd, float sea, vec3 base) {',
    '  float snow = smoothstep(' + gdFloat(GD.snowLo) + ', ' + gdFloat(GD.snowHi) + ', dot(base, vec3(0.30, 0.50, 0.20)));',
    '  float k = (1.0 - 0.85 * sea) * mix(1.0, ' + gdFloat(GD.snowAmp) + ', snow);',
    /* SOFT limits, not clamps: a clamp turns every swing past it into a
     * flat plateau with a hard edge, which on screen was a field of
     * bright, sharp-edged flakes. x A / (A + |x|) approaches A smoothly. */
    '  float bx = ' + gdFloat(GD.bright) + ' * gd.x * k;',
    '  float m = 1.0 + bx * ' + gdFloat(GD.swing) + ' / (' + gdFloat(GD.swing) + ' + abs(bx));',
    '  vec3 tint = vec3(1.0) + vec3(0.55, 0.05, -0.50) * (' + gdFloat(GD.hue) + ' * gd.y * k * (1.0 - snow));',
    '  float rx = gd.w * k, ra = rx < 0.0 ? ' + gdFloat(1 - GD.reliefMin) + ' : ' + gdFloat(GD.reliefMax - 1) + ';',
    '  float r = 1.0 + rx * ra / (ra + abs(rx));',
    '  float mr = m * r;',
    /* Snow's shading is cool: where it darkens, it darkens toward blue. */
    '  vec3 cool = vec3(1.0) + vec3(-0.50, -0.20, 0.35) * ((1.0 - mr) * snow);',
    '  return tint * cool * mr;',
    '}'
  ].join('\n');

  /* ---- BIOMES, the GLSL half (2026-11-02) -------------------------------
   * Weather.BIOME and Weather.biomeAt are the reasoning and the numbers;
   * this is the same arithmetic, built FROM that table at load so a
   * constant cannot be nudged in one language and not the other
   * (test/biomes.test.js checks the built source against the table). gl.js
   * loaded on its own (the hull viewer) has no Weather, and gets a stub
   * that returns the world's own colour, which is what every world looked
   * like before. */
  var BIOME_GLSL = (function () {
    var W = global.Weather, B = W && W.BIOME;
    var f = function (v) { return (+v).toFixed(5); };
    var v3 = function (c) { return 'vec3(' + f(c[0]) + ', ' + f(c[1]) + ', ' + f(c[2]) + ')'; };
    var head = 'uniform vec4 uBio;';     // x: mix, y: moisture bias, z: warmth, w: marsh
    if (!B) return [head, 'vec3 biomeColour(vec3 sp, vec3 n, float elev, float ndl, float gdx, float cw) { return uColor; }'].join('\n');
    var cells = [];
    for (var i = 0; i < 4; i++) for (var j = 0; j < 3; j++) cells.push(v3(B.grid[i][j]));
    return [
      head,
      'const vec3 BIOME_GRID[12] = vec3[12](' + cells.join(', ') + ');',
      'vec3 biomeCell(int i, int j) { return BIOME_GRID[i * 3 + j]; }',
      'vec3 biomeGrid(float t, float m) {',
      '  float ti = clamp(t, 0.0, 1.0) * 3.0, mi = clamp(m, 0.0, 1.0) * 2.0;',
      '  int i0 = min(2, int(floor(ti))), j0 = min(1, int(floor(mi)));',
      '  float ft = ti - float(i0), fm = mi - float(j0);',
      '  vec3 a = mix(biomeCell(i0, j0), biomeCell(i0, j0 + 1), fm);',
      '  vec3 b = mix(biomeCell(i0 + 1, j0), biomeCell(i0 + 1, j0 + 1), fm);',
      '  return mix(a, b, ft);',
      '}',
      /* `sp` is the terrain block's body-fixed lookup (n * 2.6 + uSeed);
       * `gdx` the ground detail's brightness term, so biome edges are
       * ragged at ground scale too (zero from orbit). */
      /* `cw` (2026-11-22): the climate's year-round wetness here, or -1
       * on a world with no climate (the noise alone, as before). */
      'vec3 biomeColour(vec3 sp, vec3 n, float elev, float ndl, float gdx, float cw) {',
      '  float lat = abs(dot(n, uSpinAxis));',
      '  float h = elev - uOcean;',
      '  float hN = max(0.0, elev - ' + f(B.mountLo) + ') / ' + f(B.mountSpan) + ';',
      '  float t = (uBand > 0.5 && uBand < 1.5) ? ' + f(B.ringT) + ' + ' + f(B.ringSlope) + ' * (ndl - 0.15)',
      '          : uBio.z + ' + f(B.equator) + ' - ' + f(B.pole) + ' * lat * lat;',
      '  t -= ' + f(B.lapse) + ' * hN;',
      '  vec3 mp = (sp - uSeed) * ' + f(B.moistScale) + ' + uSeed + ' + f(B.moistOffset) + ';',
      '  float mn = clamp(0.5 + (fbm(mp) - 0.47) * 3.2, 0.0, 1.0);',
      '  float coastW = 1.0 - smoothstep(0.0, ' + f(B.coast) + ', h);',
      '  float cm = cw >= 0.0 ? ' + f(B.climMix) + ' : 0.0;',
      '  float mC = clamp((cw - 1.0) * ' + f(B.climGain) + ', -' + f(B.climCap) + ', ' + f(B.climCap) + ');',
      '  float coastK = cw >= 0.0 ? clamp(cw, ' + f(B.coastClim) + ', 1.0) : 1.0;',
      '  float m = clamp(' + f(B.coastWet) + ' * coastW * coastK + ' + f(B.noiseWet) + ' * ((1.0 - cm) * (mn - 0.5) + cm * mC) + 0.40 + uBio.y + gdx * 0.25',
      '    - ' + f(B.hotDry) + ' * smoothstep(' + f(B.hotLo) + ', ' + f(B.hotHi) + ', t), 0.0, 1.0);',
      '  vec3 rp = (sp - uSeed) * ' + f(B.ridgeScale) + ' + uSeed + 3.7;',
      '  float rn = 0.67 * vnoise(rp) + 0.33 * vnoise((sp - uSeed) * ' + f(B.ridgeScale * 2.1) + ' + uSeed + 3.7);',
      '  float hR = hN + ' + f(B.ridgeAmp) + ' * ((1.0 - abs(2.0 * rn - 1.0)) - ' + f(B.ridgeMid) + ');',
      '  vec3 col = biomeGrid(t, m);',
      '  float wetW = (1.0 - smoothstep(0.0, 0.02, h)) * smoothstep(0.55, 0.75, m) * smoothstep(0.20, 0.35, t) * uBio.w;',
      '  col = mix(col, ' + v3(B.wet) + ', wetW);',
      '  float rockW = smoothstep(0.35, 0.70, hR);',
      '  col = mix(col, mix(col * ' + f(B.rockDark) + ', ' + v3(B.rock) + ', ' + f(B.rockGrey) + '), rockW);',
      '  float snowW = max(smoothstep(0.95, 1.25, hR) * (1.0 - smoothstep(0.25, 0.45, t)),',
      '                    1.0 - smoothstep(' + f(B.snowT - 0.12) + ', ' + f(B.snowT) + ', t));',
      '  col = mix(col, ' + v3(B.snow) + ', snowW);',
      '  float wl = max(dot(uColor, vec3(1.0 / 3.0)), 0.05);',
      '  vec3 tinted = col * (vec3(1.0) + (uColor / wl - vec3(1.0)) * ' + f(B.tint) + ');',
      '  return mix(uColor, tinted, uBio.x);',
      '}'
    ].join('\n');
  })();

  var FRAG_BODY = [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    'in vec2 vDisc;',
    'in vec2 vPx;',
    /* A TRUE ray-sphere impostor, not an orthographic disc.
     *
     * The first version projected the body's centre and radius on the CPU
     * and shaded a flat disc of that size. That is exact enough from orbit
     * and completely wrong up close: standing a kilometre above a
     * seven-thousand-kilometre world, the planet should fill the view, but
     * a disc sized by projected radius covers a few hundred pixels and
     * everything else stays empty sky. It showed up the moment starports
     * became holes you descend into — the underground structure was
     * plainly visible against black, with no planet to hide behind.
     *
     * So each fragment now rebuilds its own view ray from the camera basis
     * and intersects the sphere analytically. Correct silhouette at every
     * range, correct depth, and no approximation left to break. */
    'uniform vec3 uCenterRel;',   // eye -> body centre, km, double-subtracted in JS
    'uniform vec3 uHoleRel;',     // eye -> a shaft mouth on this body, km
    'uniform float uHoleR;',      // its radius, km; 0 disables the cut
    'uniform float uHoleDepth;',  // km down to the pit floor; 0 = open to space
    /* The sea at a platform (SEA_GLSL, GL.setSeaPort). */
    'uniform vec4 uSeaRel;',      // eye -> the platform on the sea, km; w = swell radius, 0 = none
    'uniform vec3 uSeaE, uSeaN;', // the port frame along the sea
    'uniform vec4 uSeaK;',        // sea time s, lift the depth (1/0), amplitude scale, post reach km
    'uniform vec4 uSeaPost[56];',   // columns: x, y, half-width (km); z 0 ends the list
    'uniform float uHaloPush;',   // km behind the centre the halo sits; a ring's outer radius
    /* AURORAE AND THE ENVELOPE (2026-11-10). uMag = the world's magnetic
     * axis (world axes, unit) and the visible aurora strength; uAurA = the
     * main colour and the oval's colatitude (rad); uAurB = the fringe
     * colour and the star's activity; uAurT = real seconds mod an hour, so
     * time warp does not strobe the shimmer; uHaloH = the envelope's depth
     * in body radii, scaled by the real scale height. */
    'uniform vec4 uMag;',
    'uniform vec4 uAurA;',
    'uniform vec4 uAurB;',
    'uniform float uAurT;',
    'uniform float uHaloH;',
    /* The ground-port cone — see GL.setGroundCone. */
    'uniform vec4 uConeS;',       // eye -> ship, km; w = 1 when on
    'uniform vec3 uConeR;',       // radius at the ship, at the eye, and the most it may be, km
    /* The ground sky, for the horizon haze (groundHaze). */
    SKY_GLSL,
    /* AERIAL PERSPECTIVE (2026-11-02, third round): the ground fades into
     * the horizon's own sky colour with distance through the air. Only for
     * the world the ground sky is over (uSkyA.w > 0); the planet seen from
     * space is untouched. Its own function so a change to the ground's
     * shading above it merges round it.
     *
     * FIFTH ROUND, two fixes the coordinator found at Downwell:
     *   - THE SEAM. The haze went toward a colour a shade darker than the
     *     sky (0.86 of it) and never all the way (0.92), and the planet's
     *     limb halo laid a thin bright orange line on top, so the horizon
     *     was a hard line with a band on it. Now the haze goes all the way
     *     to groundSkyAt along the horizontal, which IS the sky's colour at
     *     the horizon, and the halo is left out for this world (the sky
     *     pass replaces it): ground and sky meet in one colour.
     *   - TOO MUCH HAZE FROM ABOVE. It grew with straight distance through
     *     air of the same thickness everywhere, so 8 km straight down was as
     *     hazy as 8 km along the ground and the frame washed pink. Now it is
     *     the optical depth of the path through an atmosphere that thins
     *     with height (scale height HAZE_H, 6 km): a path that starts high
     *     and runs down is mostly thin air, a path along the ground is all
     *     thick air. `h0` is the eye's height over the sphere. */
    'vec3 groundHaze(vec3 col, vec3 rd, float dist, float h0, float R) {',
    '  if (uSkyA.w <= 0.0) return col;',
    '  vec3 flat_ = normalize(rd - uSkyUp * dot(rd, uSkyUp) + 1e-6);',
    '  float H = 6.0;',
    '  float od = h0 > 0.01 ? dist * H * (1.0 - exp(-h0 / H)) / h0 : dist;',
    '  float f = 1.0 - exp(-od * uSkyA.w * 0.03);',
    /* And all the way at the horizon itself, however low the eye: a ray
     * that only just meets the ground is the horizon, and the horizon is
     * where ground and sky are one colour. Over the last five degrees
     * ABOVE THE TRUE HORIZON, which from height sits below the horizontal
     * by the dip (sine sqrt(h(2R+h))/(R+h): 0.4 degrees at 43 m, 2.9 at
     * 8 km). Measured from the horizontal, as the first cut of this was,
     * the forcing at the real horizon fell to 0.84 from 1.3 km up and the
     * optical depth had to make up the rest — 0.96, a faint line. From
     * the dip it is exactly 1 there at every height. */
    '  float dip = h0 > 0.0 ? sqrt(h0 * (2.0 * R + h0)) / (R + h0) : 0.0;',
    '  f = max(f, 1.0 - smoothstep(dip, dip + 0.08, -dot(rd, uSkyUp)));',
    '  return mix(col, groundSkyAt(flat_), f);',
    '}',
    /* The ground-port section box — see GL.setGroundCut. */
    'uniform vec4 uBoxO;',        // eye -> ship, km; w = 1 when on
    'uniform vec3 uBoxA, uBoxB, uBoxU;',
    'uniform vec4 uBoxD;',        // along min, along max, half width, floor
    'uniform float uBoxTop;',     // ceiling (1e9 = none)
    'uniform vec2 uScreenPx;',    // the camera's principal point (cx, cy)
    'uniform float uFlen;',
    'uniform float uPad;',        // quad half-size measured in body radii (>1)
    'uniform vec3 uRight;',       // camera basis, world space
    'uniform vec3 uUp;',
    'uniform vec3 uFwd;',
    'uniform vec3 uSunDir;',      // unit, body -> star
    'uniform vec3 uColor;',
    'uniform float uIsStar;',
    'uniform float uAtmo;',       // 0..1 how much air
    'uniform vec3 uAtmoColor;',
    'uniform float uCloud;',      // 0..1 coverage
    'uniform float uOcean;',      // sea level, 0 = no sea at all
    'uniform vec3 uClimate;',     // x: climate on; y: the world's mean wet (divisor); z: its sea is water
    'uniform vec3 uSeaColor;',
    'uniform float uIce;',        // how far the caps reach, 0 = none
    'uniform float uSeed;',
    'uniform float uBanded;',     // 1 = gas/ice giant: latitude bands, not terrain
    'uniform float uBand;',       // twilight world: 1 = terminator ring, 2 = equator band
    /* THE WORLD'S OWN SPIN, not a made-up one.
     *
     * This used to be a single `uSpin` that scrolled at a fixed rate about
     * world +y: clouds at one speed, terrain at 0.15 of it, ice caps pinned
     * to the y poles. All three were fictions. The generator gives every
     * planet a real rotation — a period between nine and ninety hours, an
     * axial tilt, a phase — and sim.js turns surface ports around it. So a
     * pad on the ground moved while the continents under it did not, and
     * the caps sat wherever world +y happened to point.
     *
     * uSpinAxis is that axis in world coordinates and uSpinPhase is how far
     * round the body has turned. Rotating the noise lookup BACKWARD by the
     * phase nails the field to the body, so the world turns at its own day
     * length and a port keeps the same coastline under it.
     *
     * uDeckPhase is the cloud deck's own angle — it super-rotates, so
     * weather slides over the ground instead of being painted on it — and
     * uWeather walks the noise field itself, which is what makes a cloud
     * bank build and break up rather than merely come round again. */
    'uniform vec3 uSpinAxis;',
    'uniform float uSpinPhase;',
    'uniform float uDeckPhase;',
    'uniform float uBandPhase;',
    'uniform float uShearPhase;',
    'uniform float uWeather;',
    /* The wind belts' clock (2026-11-22): x the flow phase, y the way the
     * world turns (+1 east-going). See Weather.flowLayers. */
    'uniform vec2 uFlow;',
    /* The cyclones (2026-11-22), from Weather.cyclones via spinOf: centre
     * (flow frame) and radius; then twist, wetter, stormier, eye. A radius
     * of 0 is an empty slot. Ten, which must equal Weather.K.CY_MAX. */
    'uniform vec4 uCy[10];',
    'uniform vec4 uCyB[10];',
    /* STORMS. The cloud field on its own is uniform — thicker or thinner,
     * but with nowhere in particular for anything to HAPPEN. A second,
     * much coarser field picks out cells, and a cell is an address: it is
     * where the tops are bright, where the base is dark, and where the
     * lightning is.
     *
     * The flash needs no state and no particles. A cell is a cube of the
     * coarse lookup; a bucket is a slice of time; hashing the two together
     * decides whether that cell fires in that bucket, and the fraction
     * through the bucket shapes the stroke. Pure function of place and
     * time, like everything else here, so a storm you fly back to is the
     * same storm.
     *
     * The bucket arrives as a SALT, not as a number. Feeding a bucket
     * index straight into the hash was the obvious version and it does
     * not survive single precision: the hash multiplies its input by
     * 0.318 and takes the fraction, so by a few thousand buckets the
     * input's own grid spacing swamps the fraction and every cell starts
     * agreeing with its neighbours. Hashed in JS, where doubles are free,
     * and handed over as three small numbers, it stays a hash forever.
     * The phase comes separately for the same reason — it is the shape of
     * the stroke and has to be exact. */
    'uniform vec3 uStormSalt;',
    /* The slot before this one, so a stroke that started late in it can
     * finish rather than being cut off at the boundary. */
    'uniform vec3 uStormSaltPrev;',
    /* Four slow co-prime rhythms: the storm's own waxing and waning. */
    'uniform vec4 uStormSlow;',
    'uniform float uStormPhase;',
    'uniform float uFlashGain;',
    /* Depth, so a ship can pass behind a planet. The impostor has no
     * geometry to rasterize a depth from, so it computes one: the disc's
     * centre distance minus how far the sphere bulges toward the camera at
     * this pixel. Same logarithmic encoding the mesh pass uses, or the two
     * would not compare. */
    'uniform float uCenterDepth;',
    'uniform float uWorldRadius;',
    'uniform float uNear, uInvLogRange;',
    'out vec4 frag;',
    'float encodeDepth(float d) {',
    '  return clamp(log2(max(uNear, d) / uNear) * uInvLogRange, 0.0, 1.0);',
    '}',

    /* Hash-based 3D value noise. Cheap, no texture, and stable for a given
     * seed — which matters, because a world's weather has to be the same
     * weather every time you visit it. */
    'float hash13(vec3 p) {',
    '  p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));',
    '  p += dot(p, p.yzx + 19.19);',
    '  return fract((p.x + p.y) * p.z);',
    '}',
    'float vnoise(vec3 x) {',
    '  vec3 i = floor(x), f = fract(x);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float n000 = hash13(i + vec3(0,0,0)), n100 = hash13(i + vec3(1,0,0));',
    '  float n010 = hash13(i + vec3(0,1,0)), n110 = hash13(i + vec3(1,1,0));',
    '  float n001 = hash13(i + vec3(0,0,1)), n101 = hash13(i + vec3(1,0,1));',
    '  float n011 = hash13(i + vec3(0,1,1)), n111 = hash13(i + vec3(1,1,1));',
    '  return mix(mix(mix(n000,n100,f.x), mix(n010,n110,f.x), f.y),',
    '             mix(mix(n001,n101,f.x), mix(n011,n111,f.x), f.y), f.z);',
    '}',
    'float fbm(vec3 p) {',
    '  float s = 0.0, a = 0.5;',
    '  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; }',
    '  return s;',
    '}',
    /* The same sum, handing back the first two octaves on the side (.y),
     * and those two on their own (2026-11-22): the cloud tops' sunward
     * look needs only the broad shape of the field, so it pays for two
     * octaves and borrows this point's own fine detail for the rest. */
    'vec2 fbmSplit(vec3 p) {',
    '  float s = 0.0, a = 0.5, s2 = 0.0;',
    '  for (int i = 0; i < 4; i++) { s += a * vnoise(p); if (i == 1) s2 = s; p *= 2.03; a *= 0.5; }',
    '  return vec2(s, s2);',
    '}',
    'float fbm2(vec3 p) { return 0.5 * vnoise(p) + 0.25 * vnoise(p * 2.03); }',
    /* Rotate about an arbitrary unit axis — Rodrigues, four lines. spinY
     * only ever turned about world +y, which is not where any of these
     * worlds actually keep their poles. */
    'vec3 spinAbout(vec3 v, vec3 k, float a) {',
    '  float c = cos(a), s = sin(a);',
    '  return v * c + cross(k, v) * s + k * (dot(k, v) * (1.0 - c));',
    '}',
    /* CLIMATE (2026-11-22): Weather.climateWet, line for line, and the
     * elevation field at a body-fixed point (Weather.elevationAt). */
    'float elevFixed(vec3 p) {',
    '  vec3 q = p * 2.6 + uSeed;',
    '  float e = fbm(q);',
    '  return mix(e, fbm(q * 0.55 + e * 1.4), 0.45);',
    '}',
    'float clBand(float x, float c, float w) { float d = (x - c) / w; return exp(-d * d); }',
    'vec2 climateWet(float lat, float sub, float sea, float elev, float elevUp, float ocean, float ice, float wetSea) {',
    '  float a = abs(lat - sub * @CL_BAND_FOLLOW@);',
    '  float itcz = clBand(lat, sub * @CL_ITCZ_FOLLOW@, @CL_ITCZ_W@);',
    '  float dry = clBand(a, @CL_DRY_LAT@, @CL_DRY_W@);',
    '  float stT = clBand(a, @CL_STORM_LAT@, @CL_STORM_W@);',
    '  float w = 1.0 + @CL_ITCZ_A@ * itcz - @CL_DRY_A@ * dry + @CL_STORM_A@ * stT;',
    '  w -= @CL_POLAR_A@ * smoothstep(1.15, 1.45, a);',
    '  if (wetSea > 0.5) {',
    '    w += @CL_SEA_A@ * sea;',
    '    w -= @CL_LAND_A@ * (1.0 - sea) * smoothstep(0.0, 0.18, elev - ocean);',
    '  }',
    '  w += clamp(@CL_ORO_A@ * (elev - elevUp) * (1.0 - sea), -@CL_ORO_MAX@, @CL_ORO_MAX@);',
    '  w *= 1.0 - 0.4 * ice;',
    '  w = clamp(w, @CL_MIN@, @CL_MAX@);',
    '  return vec2(w, itcz + 0.7 * stT - 0.6 * dry);',
    '}',
    /* THE WIND BELTS (2026-11-22): Weather.windF and Weather.vblend, line
     * for line. Speed by latitude as a fraction of the deck's rate, east
     * positive; and a blend of two layers that keeps the field's spread. */
    'float windF(float lat) {',
    '  float a = abs(lat);',
    '  return -@WIND_TRADE@ * clBand(a, @WIND_TRADE_LAT@, @WIND_TRADE_W@)',
    '         + @WIND_WEST@ * clBand(a, @WIND_WEST_LAT@, @WIND_WEST_W@)',
    '         - @WIND_POLAR@ * clBand(a, @WIND_POLAR_LAT@, @WIND_POLAR_W@);',
    '}',
    'float vblend(float a, float b, float wa, float wb, float m) {',
    '  return m + (wa * (a - m) + wb * (b - m)) * inversesqrt(wa * wa + wb * wb);',
    '}',
    /* Near-ground detail, in its own functions: see GD above. */
    GROUND_DETAIL_GLSL,
    SEA_GLSL,
    /* Biomes: see BIOME_GLSL above and Weather.BIOME. */
    BIOME_GLSL,
    /* The aurora: an oval of light round each magnetic pole, at a fixed
     * colatitude from it, pushed equatorward on the day side where the
     * solar wind squeezes the field. Curtains are noise over
     * the azimuth about the magnetic axis, drifting slowly. Returns
     * (colour, intensity). Skipped under the ground sky. */
    'vec4 auroraAt(vec3 p, float ndl, float pth) {',
    '  if (uMag.w <= 0.0 || uSkyA.w > 0.0) return vec4(0.0);',
    '  vec3 m = uMag.xyz;',
    '  float dm = dot(p, m);',
    '  float cola = acos(clamp(abs(dm), 0.0, 1.0));',
    '  float day = smoothstep(-0.2, 0.6, ndl);',
    '  float ocol = uAurA.w + 0.06 * day;',
    '  float wd = 0.05 + 0.03 * uAurB.w;',
    '  float oval = exp(-pow((cola - ocol) / wd, 2.0));',
    '  if (oval < 0.003) return vec4(0.0);',
    '  vec3 e1 = normalize(cross(m, abs(m.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));',
    '  vec3 e2 = cross(m, e1);',
    '  vec3 q = p - m * dm;',
    '  float az = atan(dot(q, e2), dot(q, e1));',
    '  float sg = dm >= 0.0 ? 1.0 : -1.0;',
    '  vec2 c2 = vec2(cos(az), sin(az));',
    '  float t = uAurT;',
    '  float rays = fbm(vec3(c2 * 5.0 + vec2(t * 0.02, -t * 0.015), t * 0.05 + sg * 7.0));',
    '  float fine = fbm(vec3(c2 * 14.0, cola * 30.0 + t * 0.2));',
    '  float curtain = 0.35 + 0.65 * smoothstep(0.25, 0.75, rays) * (0.6 + 0.8 * fine);',
    '  float pulse = 0.75 + 0.25 * sin(t * 0.07 + sg * 2.0 + az);',
    '  float night = 1.0 - smoothstep(-0.05, 0.20, ndl);',
    '  float I = oval * curtain * pulse * (0.25 + 0.75 * night) * uMag.w * pth;',
    '  vec3 cc = mix(uAurA.rgb, uAurB.rgb, smoothstep(0.0, 1.0, abs(cola - ocol) / (wd * 1.8)));',
    '  return vec4(cc, I);',
    '}',

    'void main() {',
    /* The view ray for this pixel, in world axes, from the eye. */
    '  vec3 rd = normalize(uRight * (vPx.x - uScreenPx.x)',
    '                    + uUp    * (uScreenPx.y - vPx.y)',
    '                    + uFwd   * uFlen);',
    '  vec3 oc = uCenterRel;',
    '  float bq = dot(rd, oc);',
    '  float cq = dot(oc, oc) - uWorldRadius * uWorldRadius;',
    '  float disc = bq * bq - cq;',
    /* How far off-axis this ray passes, in body radii — the perspective
     * replacement for the old flat disc coordinate. 1.0 is the silhouette. */
    '  float perp = sqrt(max(0.0, dot(oc, oc) - bq * bq));',
    '  float r = perp / uWorldRadius;',
    '  if (r > uPad) discard;',
    /* Behind us: nothing to draw. */
    '  if (bq <= 0.0 && cq > 0.0) discard;',
    /* INSIDE the body (cq < 0). The near root is behind the eye, so the
     * old code shaded the far side of the world as if it were the near
     * side and filled the screen with a grey slab — which is what you
     * saw from inside a starport hangar. A world you are inside is not a
     * sphere you can see; it is the rock around a room, and the room is
     * drawn by the port's own mesh. So draw nothing, and let the hangar
     * and the shaft's opening to the sky be the whole of the view. */
    '  if (cq < 0.0) discard;',
    '  vec2 d = vec2(0.0);',
    '  if (r > 0.0001) {',
    /* Direction of the off-axis offset, expressed in the same screen-ish
     * axes the old code used, so the cloud and terrain fields below carry
     * on working unchanged. */
    '    vec3 perpDir = normalize(rd * bq - oc);',
    '    d = vec2(dot(perpDir, uRight), -dot(perpDir, uUp)) * r;',
    '  }',

    /* ---- a star: emissive, no lighting, plus a corona in the padding ---- */
    '  if (uIsStar > 0.5) {',
    '    if (r <= 1.0) {',
    '      float lim = sqrt(max(0.0, 1.0 - r * r));',
    '      vec3 c = mix(uColor, vec3(1.0), pow(lim, 1.6) * 0.85);',
    '      gl_FragDepth = encodeDepth((bq - lim * uWorldRadius) * dot(rd, uFwd));',
    /* Behind an overcast the sun is not there (2026-11-03): uSkyVeil is
     * how much of the sky the deck over the eye covers, and the sun is
     * let through the rest - blended over the ground sky, not darkened,
     * or a hidden sun would be a black disc on grey. */
    '      frag = vec4(c, 1.0 - uSkyVeil);',
    '    } else {',
    '      float g = exp(-(r - 1.0) * 2.2) * 0.55;',
    '      gl_FragDepth = encodeDepth(bq * dot(rd, uFwd));',
    '      frag = vec4(uColor * g, g * (1.0 - uSkyVeil));',
    '    }',
    '    return;',
    '  }',

    /* ---- the lit limb, outside the disc -------------------------------- */
    '  if (r > 1.0) {',
    '    if (uAtmo <= 0.0) discard;',
    /* Not under the ground sky (fifth round): from the ground the sky
     * pass is the air, and the limb halo was a bright line on the horizon. */
    '    if (uSkyA.w > 0.0) discard;',
    /* Normal at the silhouette in this direction: z = 0, so the normal lies
     * in the screen plane. Whether the halo is bright here is decided by the
     * same sun term the surface uses, which is what makes the glow a
     * crescent on a half-lit world instead of a uniform ring. */
    '    vec3 nl = normalize(uRight * d.x - uUp * d.y);',
    '    float lam = max(0.0, dot(nl, uSunDir));',
    '    float hh = uHaloH > 0.0 ? uHaloH : (0.055 + 0.10 * uAtmo);',
    '    float fall = exp(-(r - 1.0) / hh) * (1.0 - smoothstep(0.55, 1.0, (r - 1.0) / max(uPad - 1.0, 1e-3)));',
    '    float a = fall * uAtmo * (0.16 + 0.84 * lam);',
    /* The halo sits at the body's own distance rather than at the limb it
     * surrounds — near enough, and it keeps the glow from being punched
     * through by anything at the same range.
     *
     * A RINGED world pushes it back by the ring's outer radius. The halo
     * reaches 1.22 radii and the ring starts at about 1.1, so a halo written
     * at the centre's depth hid the far side of the ring just past the limb
     * — a dark band between the disc and the ring behind it. Behind the
     * back of the ring, nothing of the ring can fail against it.
     *
     * ALONG THIS PIXEL'S OWN RAY, not at the centre's depth (2027-01-01).
     * From low orbit with the nose on the horizon the centre is behind the
     * eye's shoulder while the limb is still on the screen. Its depth there
     * is negative, encodeDepth clamps that to the near plane, and a halo you
     * cannot even see on the night side stood in front of the whole cockpit:
     * Astra's picture over Mirven II, console and scope gone and stars
     * through the hole. bq is where the ray passes nearest the centre, and
     * is ahead of the eye for every pixel that gets this far. */
    '    gl_FragDepth = encodeDepth((bq + uHaloPush) * dot(rd, uFwd));',
    '    float twl = exp(-pow((dot(nl, uSunDir) - 0.10) / 0.12, 2.0));',
    '    vec3 hcol = mix(uAtmoColor, vec3(1.0, 0.50, 0.24), 0.55 * twl);',
    '    vec4 au = auroraAt(nl, dot(nl, uSunDir), 3.0);',
    '    float aI = au.w * exp(-(r - 1.0) / max(0.010, 0.12 * hh));',
    '    float aT = min(1.0, a + aI);',
    '    frag = vec4((hcol * a * a + au.rgb * aI) / max(aT, 1e-4), aT);',
    '    return;',
    '  }',

    /* ---- the surface ---------------------------------------------------- */
    /* The real intersection. `z` survives only as the limb term the haze
     * and terminator want — the geometry itself now comes from the ray. */
    '  float z = sqrt(max(0.0, 1.0 - r * r));',
    '  float tHit = bq - sqrt(max(0.0, disc));',
    '  vec3 hit = rd * tHit;',
    /* THE HOLE UNDER A STARPORT.
     *
     * A shaft mouth is a hole in the ground, and the ground here is one
     * analytic sphere with no hole in it — so from outside, the planet's
     * own surface is drawn straight across the opening and the shaft you
     * are supposed to fly down is a painted-on circle. Cutting the sphere
     * where the mouth is costs one distance test: any fragment whose
     * surface hit lands inside the mouth is simply not ground.
     *
     * One hole at a time. You can only be at one port, and the moment two
     * would be on screen at once they are both far enough away that the
     * mouth is sub-pixel anyway. */
    /* AND THE HOLE HAS A BOTTOM (2026-11-02). Cut and left at that, a
     * ray through the mouth went on into nothing and the frame's clear
     * colour showed through — black, with stars in it: from above an open
     * pad on Astra's zoom-out sheet, a black disc in the ground round the
     * port with the sky visible through the planet. A sphere has no inside
     * to draw, so the pit is given a floor: the plane uHoleDepth below the
     * mouth, square to the local vertical, in the colour of the section's
     * own rock. The port's model stands in the pit in front of it and wins
     * the depth test; only the gaps between its walls see the floor. */
    /* AND WALLS (second round). A floor alone read from the air as a flat
     * grey disc round the port. So the ray goes on down the hole and stops
     * at whichever it meets first: the hole's own round wall — a cylinder
     * of the hole's radius on the local vertical — or the floor. The wall
     * is the section's rock, in the same beds as the cone's pit wall
     * (Render.sectionBands: a fill course, then beds thickening by 1.22
     * each from 5 m), lit by the sun on its inward face. */
    '  if (uHoleR > 0.0 && distance(hit, uHoleRel) < uHoleR) {',
    '    if (uHoleDepth <= 0.0) discard;',
    '    vec3 hn = normalize(uHoleRel - oc);',
    '    vec3 p0 = uHoleRel - hn * uHoleDepth;',
    '    float dn = dot(rd, hn);',
    '    float tp = dn < -1e-6 ? dot(p0, hn) / dn : 1e30;',
    '    vec3 rp = rd - hn * dn;',
    '    vec3 op = -uHoleRel - hn * dot(-uHoleRel, hn);',
    '    float ca = dot(rp, rp), cb = 2.0 * dot(rp, op), cc = dot(op, op) - uHoleR * uHoleR;',
    '    float cd = cb * cb - 4.0 * ca * cc;',
    '    float tw = (ca > 1e-12 && cd >= 0.0) ? (-cb + sqrt(cd)) / (2.0 * ca) : 1e30;',
    '    if (tw < tHit) tw = 1e30;',
    '    if (min(tw, tp) >= 1e29 || min(tw, tp) <= 0.0) discard;',
    '    vec3 pc;',
    '    if (tw < tp) {',
    '      pc = rd * tw;',
    '      vec3 q = pc - uHoleRel;',
    '      float dep = -dot(q, hn) * 1000.0;',      // metres down the wall
    '      vec3 wn = -normalize(q - hn * dot(q, hn));',
    '      float bed = floor(log(1.0 + max(0.0, dep - 6.4) * 0.044) / log(1.22));',
    '      vec3 rock = mod(bed, 2.0) < 0.5 ? vec3(0.31, 0.29, 0.267) : vec3(0.357, 0.337, 0.306);',
    '      if (dep < 6.4) rock = vec3(0.42, 0.325, 0.22);',
    '      frag = vec4(rock * (0.40 + 0.55 * max(0.0, dot(wn, uSunDir))), 1.0);',
    '    } else {',
    '      pc = rd * tp;',
    '      frag = vec4(0.20, 0.185, 0.17, 1.0);',
    '    }',
    '    gl_FragDepth = encodeDepth(dot(pc, uFwd));',
    '    return;',
    '  }',
    /* AND THE CONE (2026-11-02, second round). Astra: the pit walls
     * "should appear along the cone drawn from the center of the radial
     * camera out to the edge of the screen". The ground goes where the
     * cone between the eye and her crosses it, and only there: the same
     * keyhole the mesh shader cuts the port with, so the hole in the street
     * and the hole in the buildings are one hole. GLWorld.coneCuts is this
     * line in JS, for the test. */
    '  if (uConeS.w > 0.5) {',
    '    float cL2 = max(dot(uConeS.xyz, uConeS.xyz), 1e-12);',
    '    float ct = dot(hit, uConeS.xyz) / cL2;',
    '    if (ct > 0.0 && ct < 1.0 && length(hit - uConeS.xyz * ct) < min(mix(uConeR.y, uConeR.x, ct), uConeR.z)) discard;',
    '  }',
    /* And the section, when the camera has been pulled up out of a ground
     * port: the street over the hangar is not there. */
    '  if (uBoxO.w > 0.5) {',
    '    vec3 bq = hit - uBoxO.xyz;',
    '    float ba = dot(bq, uBoxA), bb = dot(bq, uBoxB), bz = dot(bq, uBoxU);',
    '    if (ba > uBoxD.x && ba < uBoxD.y && abs(bb) < uBoxD.z && bz > uBoxD.w && bz < uBoxTop) discard;',
    '  }',
    /* SEA: the swell, and its height lifting the depth the sea writes. */
    '  vec4 seaW = seaWaves(hit, tHit);',
    '  gl_FragDepth = encodeDepth(dot(hit + normalize(hit - oc) * seaW.x * uSeaK.y, uFwd));',
    '  vec3 n = normalize(hit - oc);',
    '  float ndl = dot(n, uSunDir);',
    /* A soft terminator. A hard max(0.0, ndl) gives a knife edge that reads
     * as a rendering artefact rather than as a sunrise. */
    '  float lam = smoothstep(-0.14, 0.30, ndl);',
    /* Ground detail (GD): computed once here, spent in two places below. */
    '  vec4 gd = uBanded > 0.5 ? vec4(0.0) : groundDetail(rd, n, bq, disc);',

    /* ---- gas / ice giants: latitude bands, not terrain ------------------
     * A gas giant has no surface and no coastline; what you see is zonal
     * banding — stripes of cloud parallel to the equator, each sheared at
     * its own speed, with the classic storm oval drifting against them. So
     * a banded world takes a completely different path from the terrain
     * below and returns early. Latitude is n.y (the world spins about +y
     * here, the same axis the ice caps use). Bands are fbm in latitude,
     * warped a little in longitude so edges waver instead of ruling
     * straight. Each band scrolls in longitude at a speed set by latitude
     * — fast at the equator, slow at the poles — real differential
     * rotation with no per-frame physics, just uSpin through a per-latitude
     * multiplier. One noise eval, same cost as the terrain it replaces. */
    '  if (uBanded > 0.5) {',
    /* Latitude off the world's REAL pole, and longitude measured in a
     * frame that turns with it — so a giant's bands are fixed to the giant
     * and its eight-hour day is the eight hours the generator gave it. */
    '    float lati = dot(n, uSpinAxis);',
    '    vec3 nb = spinAbout(n, uSpinAxis, -uSpinPhase);',
    '    vec3 ax = abs(uSpinAxis.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);',
    '    vec3 e1 = normalize(cross(ax, uSpinAxis));',
    '    vec3 e2 = cross(uSpinAxis, e1);',
    '    float lon = atan(dot(nb, e2), dot(nb, e1));',
    '    float shear = mix(1.6, 0.35, abs(lati));',
    /* Differential rotation on top of the body's own: each band slides
     * against the ground at its own rate, fast at the equator and slow at
     * the poles, which is the whole reason a giant reads as weather rather
     * than as a striped ball. */
    '    float ph = lon + uBandPhase * shear;',
    '    float band = fbm(vec3(lati * 7.0, sin(ph) * 0.5, uSeed + uWeather * 0.20));',
    '    band = mix(band, fbm(vec3(lati * 15.0, cos(ph) * 0.4, uSeed + 5.0 + uWeather * 0.13)), 0.4);',
    '    vec3 belt = uColor * 0.72;',
    '    vec3 zone = mix(uColor, vec3(1.0), 0.22);',
    '    vec3 gcol = mix(belt, zone, smoothstep(0.35, 0.65, band));',
    /* The storm oval: fixed seeded home, its own drift speed so it slides
     * against the bands over time; elliptical, wider in longitude. */
    '    float spotLat = -0.22 + 0.10 * (fract(uSeed * 0.13) - 0.5);',
    '    float spotLon = uBandPhase * 0.42 + uSeed;',
    '    float dLat = (lati - spotLat) * 3.4;',
    '    float dLon = sin((lon - spotLon) * 0.5) * 2.2;',
    '    float spot = 1.0 - smoothstep(0.4, 1.0, sqrt(dLat * dLat + dLon * dLon));',
    '    gcol = mix(gcol, mix(gcol, vec3(0.85, 0.42, 0.30), 0.75), spot);',
    '    vec3 gc = gcol * (0.06 + 0.94 * lam);',
    '    if (uAtmo > 0.0) {',
    '      float grim = pow(1.0 - z, 3.0);',
    '      gc += uAtmoColor * grim * uAtmo * (0.08 + 0.45 * lam);',
    '    }',
    '    if (uAtmo > 0.0 && uSkyA.w <= 0.0) {',
    '      gc += vec3(1.0, 0.42, 0.18) * exp(-pow((ndl - 0.06) / 0.11, 2.0)) * uAtmo * (0.14 + 0.40 * (1.0 - z));',
    '      vec4 aug = auroraAt(n, ndl, 1.0 + 1.5 * (1.0 - z));',
    '      gc += aug.rgb * aug.w * 0.9;',
    '    }',
    '    frag = vec4(gc, 1.0 - uSkyVeil);',
    '    return;',
    '  }',

    /* ---- terrain --------------------------------------------------------
     * An elevation field, thresholded against a sea level, plus ice at the
     * poles. Not a heightmap in any real sense — nothing is displaced, the
     * sphere stays a sphere — but shading the disc by where the land WOULD
     * be is the whole of what you can see from orbit anyway.
     *
     * The world's own colour stays the land colour, so a desert is still a
     * desert and a tundra still reads cold; what this adds is the coastline
     * between it and its sea, which is the single thing that makes a planet
     * look like a place rather than a ball.
     *
     * uOcean carries how much of the world is under water and uIce how far
     * the caps reach — both decided by the generator from the world type,
     * so a molten world gets lava seas and no ice, and an iceball is
     * almost all cap. */
    /* Body-fixed, so the continents belong to the world instead of to the
     * sky behind it. */
    '  vec3 sp = spinAbout(n, uSpinAxis, -uSpinPhase) * 2.6 + uSeed;',
    '  float elev = fbm(sp);',
    /* Warp the field with a second, coarser one before thresholding it.
     * Straight fbm thresholds into round blobs; distorting the lookup
     * first is what turns them into coastlines with inlets and peninsulas
     * for almost no extra cost. */
    '  elev = mix(elev, fbm(sp * 0.55 + elev * 1.4), 0.45);',
    /* GD: the coast and the cap edge, crinkled at ground scale. */
    /* The climate reads the field BEFORE the ground detail, as weather.js
     * does (it has no ground detail): a crinkle a few hundred metres
     * across has no business moving a rain belt. */
    '  float elevBase = elev;',
    '  elev += gd.z;',
    /* THE CLIMATE'S INPUTS, ONCE (2026-11-22). Hoisted out of the cloud
     * block so the biomes can read the climate too (Weather.biomeAt): the
     * upwind elevation is two fbm, too dear to take twice. The biome reads
     * the climate at equinox (`climY`, a place's biome does not change with
     * the season); the clouds below read it with this hour's sun. */
    '  float cLat = 0.0, cSea = 0.0, cIce = 0.0, cUp = elevBase;',
    '  vec3 cNbf = (sp - uSeed) / 2.6;',
    '  vec2 climY = vec2(1.0, 0.0);',
    '  if (uClimate.x > 0.5) {',
    '    float cSl = clamp(dot(cNbf, uSpinAxis), -1.0, 1.0);',
    '    cLat = asin(cSl);',
    '    cSea = uOcean > 0.001 ? 1.0 - smoothstep(uOcean - 0.035, uOcean + 0.035, elevBase) : 0.0;',
    '    if (uIce > 0.001) {',
    '      float edgeC = uIce * (0.85 + 0.30 * elevBase);',
    '      cIce = smoothstep(1.0 - edgeC - 0.06, 1.0 - edgeC + 0.06, abs(cSl));',
    '    }',
    '    vec3 ee = cross(uSpinAxis, cNbf);',
    '    float zs = (abs(cLat) < @CL_DRY_LAT@ || abs(cLat) > @CL_STORM_LAT@ + 0.17) ? -1.0 : 1.0;',
    '    cUp = elevFixed(normalize(cNbf + ee * (-zs * @CL_ORO_STEP@ / max(length(ee), 1e-6))));',
    '    climY = climateWet(cLat, 0.0, cSea, elevBase, cUp, uOcean, cIce, uClimate.z);',
    '    climY.x /= uClimate.y;',
    '  }',

    /* BIOMES: the land colour from temperature and moisture (Weather.
     * BIOME). A twilight world keeps its own colour outside its band and
     * takes the biome as the band's living colour below. */
    '  vec3 bio = uBio.x > 0.0 ? biomeColour(sp, n, elev, ndl, gd.x, uClimate.x > 0.5 ? climY.x : -1.0) : uColor;',
    '  vec3 base = uBand > 0.5 ? uColor : bio;',
    '  float sea = 0.0;',
    '  if (uOcean > 0.001) {',
    '    sea = 1.0 - smoothstep(uOcean - 0.035, uOcean + 0.035, elev);',
    '    base = mix(base, uSeaColor, sea);',
    '  }',
    /* Land relief only where there is land — mottling the sea as well
     * makes the water look like more ground in a different colour. */
    '  base *= mix(0.82 + 0.34 * elev, 1.0, sea);',

    /* TWILIGHT WORLDS. Painted before the caps so the caps can stand down.
     *
     * A locked world (uBand 1) is zoned by the REAL sun angle, not by a
     * body-fixed longitude: its day face is where ndl is high, by
     * construction, so this is the same thing and needs no phase. Baked
     * rock where the star stands overhead, ice where it never rises, and
     * the world's own colours — its seas, its land — only in the ring.
     *
     * A world on its side (uBand 2) is zoned by latitude: whichever pole
     * is turned to the star this season is scorched, the other frozen,
     * and the equator keeps the world's own colours. Which pole is which
     * swaps over the year, as it should. */
    /* Bleached salt-pan pale for the baked side, so it reads as burnt
     * even on a world whose own colour is already desert tan; and the
     * living strip carries a little green, so a desert ring world looks
     * like somewhere things grow rather than more of the same sand. */
    '  vec3 scorch = vec3(0.92, 0.82, 0.64) * (0.86 + 0.22 * elev);',
    '  vec3 frost = vec3(0.86, 0.91, 0.97);',
    '  vec3 verdure = uBio.x > 0.0 ? bio * (0.80 + 0.40 * elev)',
    '                               : vec3(0.30, 0.46, 0.24) * (0.80 + 0.40 * elev);',
    '  if (uBand > 0.5 && uBand < 1.5) {',
    '    float jag = (elev - 0.5) * 0.16;',
    /* The ring sits a little sunward of the geometric terminator — the
     * star low but up, which is where the warmth is and also where the
     * shading term below leaves it visible. Centred on ndl 0 it was
     * almost all in the dark and read as nothing at all. */
    '    float dayside = smoothstep(0.40, 0.64, ndl + jag);',
    '    float nightside = 1.0 - smoothstep(-0.34, -0.10, ndl + jag);',
    '    float living = (1.0 - dayside) * (1.0 - nightside);',
    '    base = mix(base, verdure, 0.55 * living * (1.0 - sea));',
    '    base = mix(base, scorch, dayside);',
    '    base = mix(base, frost, nightside);',
    '  } else if (uBand > 1.5) {',
    '    float blat = dot(n, uSpinAxis);',
    '    float jag2 = (elev - 0.5) * 0.12;',
    '    float polar = smoothstep(0.34, 0.58, abs(blat) + jag2);',
    '    float facing = smoothstep(-0.15, 0.15, sign(blat) * dot(uSpinAxis, uSunDir));',
    '    base = mix(base, verdure, 0.55 * (1.0 - polar) * (1.0 - sea));',
    '    base = mix(base, mix(frost, scorch, facing), polar);',
    '  }',
    /* Ice caps. Latitude comes off the world's spin axis, roughened
     * slightly by the elevation field so the cap edge is ragged rather
     * than a drawn circle. Not on a twilight world: a locked world's poles
     * sit IN the living ring, and a tipped world's poles are done above. */
    '  if (uIce > 0.001 && uBand < 0.5) {',
    /* On the real poles now, which is also where the generator has been
     * putting the cold all along. */
    '    float lat = abs(dot(n, uSpinAxis));',
    '    float edge = uIce * (0.85 + 0.30 * elev);',
    '    float cap = smoothstep(1.0 - edge - 0.06, 1.0 - edge + 0.06, lat);',
    '    base = mix(base, vec3(0.92, 0.95, 0.99), cap);',
    '  }',

    /* Clouds: opaque blobs of sky, the FE2 way. Not translucent volumetrics —
     * a threshold on noise, filled solid, and lit by the same sun term as the
     * ground. Coverage drives the threshold, so an ocean world is mostly
     * white and a thin-aired desert has a few wisps. */
    /* GD: mottling and relief, on the settled ground colour, under the
     * clouds. */
    '  base *= groundDetailTint(gd, sea, base);',
    /* What the storms put into this pixel on their own account, spent
     * after the sun term below. */
    '  float glow = 0.0;',
    '  float cloudA = 0.0;',
    '  if (uCloud > 0.001) {',
    /* THE DECK TURNS FASTER THAN THE GROUND, AND IT CHANGES WHILE IT DOES.
     *
     * Rotating a fixed noise field was the old behaviour and it is a decal:
     * the same bank of cloud comes past again, forever, in exactly the same
     * shape. Two things fix that. The deck gets its own phase, ahead of the
     * body's, so weather slides over the continents the way Venus's does.
     * And the field is walked along a fourth direction by uWeather, so a
     * bank builds, spreads and breaks up instead of merely travelling.
     *
     * The shear term is the third: mid-latitudes drag against the equator,
     * which is what stops the whole deck reading as one rigid shell. */
    /* SUPERSEDED 2026-11-22 by the wind belts: the deck no longer turns as
     * one shell (that was the turntable). Each latitude moves at its own
     * speed - Weather.flowLayers carries the argument - in two layers
     * that reset in turn and crossfade, so it never winds into streaks.
     * The comments below on the shear and the circuit are kept for why. */
    '    vec3 nbf0 = spinAbout(n, uSpinAxis, -uSpinPhase);',
    '    float flat0 = asin(clamp(dot(nbf0, uSpinAxis), -1.0, 1.0));',
    '    vec3 fRef = abs(uSpinAxis.x) < 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);',
    '    vec3 fE1 = normalize(fRef - uSpinAxis * dot(fRef, uSpinAxis));',
    '    float tA = fract(uFlow.x + 0.5 + 0.5 * @FLOW_SPREAD@ * dot(nbf0, fE1));',
    '    float tB = fract(tA + 0.5);',
    '    float wA = clamp((1.0 - abs(2.0 * tA - 1.0) - 0.5) / @FLOW_FADE@ + 0.5, 0.0, 1.0);',
    '    float wB = 1.0 - wA;',
    '    float fRate = windF(flat0) * @FLOW_SPAN@ * uFlow.y;',
    /* THE CYCLONES WIND THE POINT BEFORE THE WIND CARRIES IT -
     * Weather.cycloneAt, line for line (the argument is there). */
    '    vec3 nbT = nbf0;',
    '    float cyWet = 1.0, cyStorm = 0.0;',
    '    for (int ci = 0; ci < 10; ci++) {',
    '      vec4 cyP = uCy[ci];',
    '      if (cyP.w <= 0.0) continue;',
    '      float cd2 = 2.0 * (1.0 - dot(nbT, cyP.xyz)), cr2 = cyP.w * cyP.w;',
    '      if (cd2 > 9.0 * cr2) continue;',
    '      vec4 cyQ = uCyB[ci];',
    '      float cg = exp(-cd2 / cr2);',
    '      vec3 cN = normalize(uSpinAxis - cyP.xyz * dot(uSpinAxis, cyP.xyz));',
    '      vec3 cW = cross(cyP.xyz, cN);',
    '      float phi = atan(dot(nbT, cW), dot(nbT, cN));',
    '      float cu = max(0.05, sqrt(cd2) / cyP.w);',
    '      float arm = 0.5 + 0.5 * cos(@CY_ARMS@ * (phi + (cyQ.x < 0.0 ? -1.0 : 1.0) * @CY_SPIRAL@ * log(cu)));',
    '      nbT = spinAbout(nbT, cyP.xyz, -cyQ.x * cg);',
    '      float eyeG = cyQ.w > 0.0 ? cyQ.w * exp(-cd2 / (cr2 * @CY_EYE@ * @CY_EYE@)) : 0.0;',
    '      cyWet *= (1.0 + cyQ.y * cg * (arm - @CY_ARM_DRY@)) * (1.0 - 0.92 * eyeG);',
    '      cyStorm += cyQ.z * cg * arm * (1.0 - eyeG);',
    '    }',
    '    vec3 nbA = spinAbout(nbT, uSpinAxis, -fRate * tA);',
    '    vec3 nbB = spinAbout(nbT, uSpinAxis, -fRate * tB);',
    /* THE SHEAR HAS TO BE BOUNDED, and the first version was not.
     *
     * Differential rotation that grows without limit is physically honest
     * and visually fatal: a deck whose equator runs faster than its poles
     * winds the noise field into a spiral, and within one day of sim time
     * every cloud is a hairline streak drawn from pole to pole. It looked
     * like the planet had been combed. Real atmospheres escape this by
     * tearing and re-forming; a single noise lookup cannot, so the drag
     * between latitudes breathes instead of accumulating. Twelve degrees
     * at the equator, none at the poles, over about an hour. */
    '    vec3 cpDrift = uSeed * @SEED_SCALE@',
    '                 + vec3(cos(uWeather * @W1@), sin(uWeather * @W1@), 0.0) * @DRIFT1@',
    '                 + vec3(0.0, cos(uWeather * @W2@), sin(uWeather * @W2@)) * @DRIFT2@;',
    /* And the weather itself. The field is moved through, which is what
     * makes a bank build and break up rather than merely come round again
     * — but it is moved around a small CIRCUIT, not along a line.
     *
     * A straight walk was the obvious version and it is wrong for a
     * reason worth writing down: coverage here is a threshold on a noise
     * field, and the fraction of a field that clears a fixed threshold is
     * a property of the NEIGHBOURHOOD you are sampling. Walk far enough
     * and you arrive somewhere with no peaks above the cut. Measured on
     * the cloudiest world in the seed, an eight-hour drift took the disc
     * from 33% cloud to 0.1% and left it there for three hours — an ocean
     * world with a completely clear sky, which reads as a bug and not as
     * good weather.
     *
     * Two circuits at rates that do not divide into each other: the
     * pattern keeps changing and never repeats within anything like a
     * session, and the statistics stay exactly where they were tuned. */
    '    vec3 cpA = nbA * @CLOUD_SCALE@ + cpDrift;',
    '    vec3 cpB = nbB * @CLOUD_SCALE@ + cpDrift + vec3(@FLOW_OX@, @FLOW_OY@, @FLOW_OZ@);',
    /* EVERY LOOKUP A LAYER NEEDS, ONE LAYER AT A TIME, IN A LOOP THAT
     * STOPS AFTER ONE WHEN THE OTHER HAS NO WEIGHT. Written first as two
     * `if (w > 0)` blocks per lookup, which cost exactly as much as never
     * skipping (measured on the RX 540: 41.5 ms a frame whether layers
     * blended on 40% of pixels or 2%) - the compiler (ANGLE into D3D)
     * flattens a small `if` and runs both sides. A loop whose trip count
     * depends on the pixel cannot be flattened, so most pixels really do
     * pay for one layer. The sums below are Weather.vblend, spread out:
     * each layer adds w * (value - mean), and the total is scaled once by
     * 1 / sqrt(wA^2 + wB^2). */
    '    vec3 sbf = spinAbout(uSunDir, uSpinAxis, -uSpinPhase);',
    '    vec3 sT = sbf - nbf0 * dot(sbf, nbf0);',
    '    bool domA = wA >= wB;',
    '    float wD = domA ? wA : wB, wO = domA ? wB : wA;',
    '    int nLay = wO > 0.0 ? 2 : 1;',
    '    float sCl = 0.0, sCl2 = 0.0, sClS = 0.0, sSt = 0.0, sLow = 0.0;',
    '    vec3 cp = domA ? cpA : cpB;',
    '    vec3 nb = domA ? nbA : nbB;',
    '    for (int li = 0; li < 2; li++) {',
    '      if (li >= nLay) break;',
    '      bool useA = (li == 0) == domA;',
    '      float w = li == 0 ? wD : wO;',
    '      vec3 cpL = useA ? cpA : cpB;',
    '      float tL = useA ? tA : tB;',
    '      vec2 v = fbmSplit(cpL);',
    '      sCl += w * (v.x - @MEAN4@);',
    '      sCl2 += w * (v.y - @MEAN2@);',
    /* Two octaves sunward, plus the fine detail this point already has. */
    '      sClS += w * (fbm2(cpL + spinAbout(sT, uSpinAxis, -fRate * tL) * (@SUN_EPS@ * @CLOUD_SCALE@)) + (v.x - v.y) - @MEAN4@);',
    '      sSt += w * (fbm(cpL * @STORM_SCALE@) - @MEAN4@);',
    '      sLow += w * (fbm2(cpL * @LOW_SCALE@ + vec3(@LOW_OFF@)) * 1.25 - @MEAN2@ * 1.25);',
    '    }',
    '    float vNorm = inversesqrt(wA * wA + wB * wB);',
    '    float cl = @MEAN4@ + sCl * vNorm;',
    '    vec2 clv = vec2(cl, @MEAN2@ + sCl2 * vNorm);',
    '    float clS = @MEAN4@ + sClS * vNorm;',
    '    float stRaw = @MEAN4@ + sSt * vNorm;',
    '    float lowRaw = @MEAN2@ * 1.25 + sLow * vNorm;',
    /* COVERAGE-TO-THRESHOLD, AND THIS IS WHERE THE CLOUDS WENT.
     *
     * The mapping ran 0.95 down to 0.52. The field it cuts is four octaves
     * of value noise summed at halving amplitude, which — measured, 240,000
     * samples, the same arithmetic ported to JS — has mean 0.470, standard
     * deviation 0.105, and a MAXIMUM OF 0.829. So the top two thirds of
     * that mapping asked for a threshold the field can never reach:
     *
     *     iceball  0.02 -> 0.941 ->  0.0% of the sky
     *     desert   0.08 -> 0.916 ->  0.0%
     *     molten   0.35 -> 0.799 ->  0.0%
     *     tundra   0.40 -> 0.778 ->  0.1%
     *     terran   0.55 -> 0.714 ->  0.8%
     *     ocean    0.72 -> 0.640 ->  5.3%
     *
     * Every world in the game except the very wettest had no weather at
     * all, and the generator's `cloud` column — seeded per world, varied by
     * type, carefully written down — controlled nothing. The earlier pass
     * that raised the bottom from 0.30 to 0.52 was right about the bottom
     * (0.30 really is total overcast) and never looked at the top.
     *
     * Mapped onto the range the field actually occupies, the column means
     * something again, and the numbers below are measured the same way,
     * counting the smoothstep rather than a hard cut:
     *
     *     desert   0.08 ->  4% of the sky
     *     molten   0.35 -> 11%
     *     tundra   0.40 -> 13%
     *     terran   0.55 -> 24%
     *     ocean    0.72 -> 38%
     *
     * A terran world a quarter clouded still shows every coastline, which
     * is what the old note was protecting and is still true. */
    /* CLIMATE (2026-11-22): the cut moves with where you are - rain belt,
     * dry belts, storm tracks, poles, sea, slope and rain shadow - by the
     * same arithmetic as Weather.climateWet, from the same numbers. */
    '    vec2 clim = vec2(1.0, 0.0);',
    '    float seaL = 0.0, dayFog = 0.0;',
    '    if (uClimate.x > 0.5) {',
    /* The inputs were taken once above (cLat, cSea, cIce, cUp); here only
     * the season is added. */
    '      float sub = asin(clamp(dot(uSunDir, uSpinAxis), -1.0, 1.0));',
    '      clim = climateWet(cLat, sub, cSea, elevBase, cUp, uOcean, cIce, uClimate.z);',
    '      clim.x /= uClimate.y;',
    '      seaL = uClimate.z > 0.5 ? cSea : 0.0;',
    /* THE DAY (2026-11-22): Weather.dayCycle, line for line. The hour is
     * the angle from local noon round the axis, afternoon positive. */
    '      vec3 sE = uSunDir - uSpinAxis * dot(uSunDir, uSpinAxis);',
    '      vec3 nE = n - uSpinAxis * dot(n, uSpinAxis);',
    '      float hr = atan(dot(nE, cross(uSpinAxis, sE)), dot(nE, sE)) * uFlow.y;',
    '      float dcv = (hr - @DAY_CONV_H@) / @DAY_CONV_W@, dfg = (hr - @DAY_FOG_H@) / @DAY_FOG_W@;',
    '      float conv = (1.0 - seaL) * exp(-dcv * dcv) * smoothstep(0.6, 1.2, clim.x);',
    '      clim.x *= 1.0 + @DAY_CONV_WET@ * conv;',
    '      clim.y += @DAY_CONV_STORM@ * conv;',
    '      dayFog = seaL * exp(-dfg * dfg);',
    '    }',
    /* And the cyclones over it: Weather.sample does the same. */
    '    clim.x *= cyWet;',
    '    clim.y += cyStorm;',
    '    float thresh = mix(@THRESH_HI@, @THRESH_LO@, clamp(uCloud * clim.x, 0.0, 1.0));',
    '    float mask = smoothstep(thresh, thresh + @EDGE@, cl);',
    /* NOT ON THE GROUND UNDER YOU (2026-11-02, sea platform polish). The
     * deck is painted onto the surface - right from orbit, where it is a
     * film on the world - and so from under this world's own sky (uSkyA.w,
     * the ground sky is engaged) it was painted on the sea round your feet:
     * at a platform on a cloudy hour the swell turned white and streaked,
     * like a snowfield, from 28 m up and from 300 m. That was most of "the
     * sea toward a low sun is a white patch". Under the ground sky the deck
     * is taken off the ground below 3 km of eye height and back by 10 km,
     * where you are looking down on it. (The sky pass has no clouds in it,
     * so from under them an overcast day now reads clear; noted.)
     * drawBodies asks the same question once per draw (2026-12-22,
     * cloudsHiddenBelowDeck) and below 3 km skips this whole block by
     * sending uCloud 0: change the 3.0 here and change DECK_OFF_KM too. */
    '    float offG = uSkyA.w > 0.0 ? smoothstep(3.0, 10.0, sqrt(dot(oc, oc)) - uWorldRadius) : 1.0;',
    '    mask *= offG;',
    /* LIT FROM ABOVE (2026-11-22). Astra: "the sun properly lighting the
     * tops of them". A deck drawn as one flat colour is a decal; what makes
     * cloud look like a body is that the side facing the sun is bright and
     * the side away from it is in its own shadow. The cheap way to know
     * which side is which is ONE more look at the same field, a short step
     * toward the sun along the ground: where the field rises toward the
     * sun this point is on the far flank of a heap, shaded; where it falls
     * away this point is a top or a sunward face, lit. The step is the sun's
     * direction projected onto the ground, NOT normalised, so it shrinks to
     * nothing with the sun overhead - noon lights a deck evenly, a low sun
     * rakes it - which is what real cloud does and costs nothing extra.
     *
     * The same look gives the SHADOW ON THE GROUND for free: if there is
     * cloud a step sunward of a clear patch, the sun to this patch passes
     * through it. One fbm buys both. The second added lookup, the low layer
     * below, is skipped wherever the deck is solid, which is where most of
     * a cloudy world's cost would be. Measured on the RX 540: see the
     * changelog. */
    /* The sun's ground direction in the body frame; each layer is that
     * frame turned about the axis, so its own sunward step is this one
     * turned the same way (a rotation keeps the length, which is what
     * the lighting below reads). */
    /* (The sunward look itself, clS, is taken in the layer loop above:
     * measured, four full octaves there cost 3.6 ms a frame on the RX 540
     * with the disc filling the glass, so it is two.) */
    '    float maskS = smoothstep(thresh, thresh + @EDGE@, clS) * offG;',
    /* How deep into the cloud: a ragged edge is thin and lets the ground
     * show through; the body of it does not. */
    '    float thick = smoothstep(thresh, thresh + @THICK_SPAN@, cl);',
    '    float topLit = clamp(1.0 + (cl - clS) * @TOP_SHADE@, 0.55, 1.25);',
    /* The cloud's shadow, only on what is not itself cloud and only by day
     * (on the night side the sun term is already zero). */
    '    base *= 1.0 - 0.38 * maskS * (1.0 - mask) * step(0.0, dot(n, uSunDir));',
    /* THE LOW LAYER: stratus and sea fog, under the deck, its own finer
     * lookup cut lower over wet water - Weather.sample\'s `low`, same
     * numbers. Duller than the deck, because the deck above takes the
     * light first. */
    '    if (mask < 0.98) {',
    '      float wetL = clamp(uCloud * clim.x * (0.35 + 0.65 * seaL), 0.0, 1.0);',
    '      float cutL = mix(@LOW_CUT_HI@, @LOW_CUT_LO@, wetL) - @DAY_FOG_CUT@ * dayFog;',
    '      float lowF = lowRaw;',
    '      float lowM = smoothstep(cutL, cutL + @EDGE@, lowF) * offG;',
    '      base = mix(base, mix(vec3(0.80, 0.83, 0.87), uAtmoColor, 0.25), lowM * 0.72);',
    '    }',
    '    vec3 cloudCol = mix(vec3(0.90, 0.93, 0.97), uAtmoColor, 0.22);',

    /* ---- where the weather is actually happening -------------------- */
    /* A handful of cells per world: the upper tail of a field four times
     * coarser than the cloud itself, and only where there is cloud to
     * build in. A storm over clear air is not a storm. */
    /* SCALE MEASURED, NOT CHOSEN. The first version looked up the storm
     * field FOUR TIMES COARSER than the cloud, on the reasoning that a
     * storm is a big thing — which gets it exactly backwards. The cloud
     * lookup spans about five noise features across a whole sphere, so a
     * quarter of that is one or two cells per WORLD, and the planet I
     * measured had both of them on the far side: storms covered 0.9% of
     * the visible disc and the lightning, which only fires inside a cell,
     * never once fired at all.
     *
     * Storm cover on the visible disc, by lookup scale:
     *     cp * 0.42   0.9%        cp * 2.5   12.8%
     *     cp * 1.5    5.1%        cp * 3.5    8.2%
     *                             cp * 5.0    5.5%
     *
     * It peaks in the middle because too fine a field stops clearing the
     * threshold at all — cells smaller than the noise's own detail are
     * cells that are never strong enough to be cells. */
    '    vec3 sc = cp * @STORM_SCALE@;',
    '    float sLo = @STORM_LO@ - clim.y * @CL_STORM_SHIFT@;',
    '    float storm = smoothstep(sLo, sLo + (@STORM_HI@ - @STORM_LO@), stRaw) * mask;',
    /* Tops catch more light and the base loses it — the same cell read
     * twice, which is what gives a bank depth instead of a flat lid. */
    '    cloudCol = mix(cloudCol, vec3(1.0), storm * 0.35);',
    '    cloudCol = mix(cloudCol, vec3(0.42, 0.45, 0.55),',
    '                   storm * 0.55 * smoothstep(0.62, 0.30, cl));',
    /* A storm's towers stand far above the deck, so they are lit harder
     * on the sunward face and shade deeper behind: the slope term counts
     * double in a cell. Then the body: thin edges let the ground through. */
    '    float sunLit = mix(1.0, topLit, 0.8 + 0.6 * storm);',
    '    cloudCol *= mix(1.0, sunLit, smoothstep(0.0, 0.25, length(sT)));',
    '    base = mix(base, cloudCol, mask * (0.55 + 0.45 * thick));',
    '    cloudA = mask * thick;',

    /* ---- and the lightning ------------------------------------------- */
    /* Held aside rather than added here. `base` is about to be multiplied
     * by the sun term, and a flash is not lit by the sun — it IS a light.
     * Added before the multiply it survived at 5% on the night side,
     * which is the one side of a planet where lightning is the entire
     * point, and the storms were invisible. */
    /* THE PACE IS THE WHOLE POINT. Every stroke used to begin at the top of
     * its 0.9 s slot, so the sky kept a perfect beat no matter how the cells
     * were scattered — a strobe with a storm texture on it. Weather.js's
     * `stormClock` carries the argument in full; what the shader does with
     * it is three things: slide each stroke off the grid by a hashed
     * offset, evaluate the PREVIOUS slot as well so a late stroke is not
     * guillotined at the boundary, and modulate each cell's firing
     * threshold with four slow co-prime rhythms so storms burst and then go
     * quiet instead of ticking over at a flat rate.
     *
     * (Restored 2026-10-19: the 10-17 branch merge took the other side's
     * copy of this block and the old one-slot strobe came back with it.) */
    '    if (storm > 0.03 && uFlashGain > 0.0) {',
    /* The patch one stroke lights: about a twelfth of the world across,
     * which is enormous for a thunderstorm and the smallest thing worth
     * drawing from orbit. A physically-sized cell is a sub-pixel flash. */
    '      vec3 cid = floor(sc * 2.0);',
    /* A cell's own four phases, so neighbouring cells are busy and quiet at
     * different times. Without these the whole planet would breathe
     * together, which is a worse artefact than the beat it replaces. */
    '      vec4 cph = vec4(hash13(cid * 1.3), hash13(cid * 2.1 + 7.0),',
    '                      hash13(cid * 3.7 + 13.0), hash13(cid * 5.3 + 19.0)) * 6.2831853;',
    '      float act = 0.25 * (sin(uStormSlow.x + cph.x) + sin(uStormSlow.y + cph.y)',
    '                        + sin(uStormSlow.z + cph.z) + sin(uStormSlow.w + cph.w));',
    '      act = 0.5 + 0.5 * act;',
    /* In a lull almost nothing fires; at the peak of a spell about half the
     * cells do. The distance between those two numbers is the clustering,
     * and clustering a uniform draw is how the gaps come out roughly
     * exponential without a Poisson process per cell per frame. */
    '      float thr = mix(@FLASH_QUIET@, @FLASH_DUTY@, act);',
    '      float lit = 0.0;',
    /* Two slots: this one and the one before. A stroke that began late in
     * the previous slot is still burning in this one. */
    '      for (int k = 0; k < 2; k++) {',
    '        vec3 sl = (k == 0) ? uStormSalt : uStormSaltPrev;',
    '        float ph = uStormPhase + float(k);',
    '        float r = hash13(cid + sl * 37.0);',
    '        float fire = step(thr, r);',
    /* Off the grid. This one line is most of the fix. */
    '        float tt = ph - hash13(cid * 3.1 + sl.yzx * 29.0) * @FLASH_JITTER@;',
    '        float hard = 0.45 + 0.55 * hash13(cid * 1.7 + sl.zxy * 53.0);',
    /* A leader, a return, and sometimes a third, at hashed gaps rather than
     * a fixed fifth of a slot. The flicker is most of what the eye reads as
     * lightning rather than as a lamp being switched. */
    '        float env = 0.0;',
    '        if (tt > 0.0) {',
    '          float g1 = 0.04 + 0.16 * hash13(cid * 4.3 + sl * 11.0);',
    '          float g2 = g1 + 0.04 + 0.18 * hash13(cid * 6.1 + sl * 17.0);',
    '          env = exp(-tt * 7.0) + 0.75 * exp(-abs(tt - g1) * 24.0);',
    '          env += step(0.45, hash13(cid * 7.9 + sl * 23.0))',
    '                 * 0.55 * exp(-abs(tt - g2) * 28.0);',
    '        }',
    '        lit = max(lit, fire * hard * env);',
    '      }',
    /* SOFTEN THE CELL, or the cell is what you see. A stroke picked by
     * hashing a cube of the lookup lights that cube — corners, faces and
     * all — and from orbit the sky flashed in rectangles, which reads as a
     * rendering fault rather than as weather. A bump that peaks at the
     * cube's centre and falls to nothing at its faces leaves a soft ball
     * of light with no edge to notice. */
    '      vec3 fp = fract(sc * 2.0);',
    '      vec3 b3 = smoothstep(0.0, 0.50, fp) * (1.0 - smoothstep(0.50, 1.0, fp));',
    '      glow += lit * storm * (b3.x * b3.y * b3.z) * 7.0 * uFlashGain;',
    '    }',
    /* AT TIME WARP THE FLASHES BECOME A GLOW. The stroke is a tenth of a
     * second and the frames are seconds apart, so sampling it would give
     * uncorrelated noise — a strobe, which is both wrong and unpleasant.
     * What you would really see at a thousand times is the average, so
     * that is what is drawn. */
    '    glow += storm * 0.09 * (1.0 - uFlashGain);',
    '  }',

    /* UNDER AN OVERCAST (2026-11-03): the sun reaches the ground only
     * through the gaps, and what light there is comes off the whole deck,
     * so the shading flattens - less direct sun, a little diffuse that
     * does not care which way the ground faces. Only for the world the
     * ground sky is over; uSkyC.z is 1 and .w 0 on a clear day. */
    '  if (uSkyA.w > 0.0) lam = lam * uSkyC.z + uSkyC.w;',
    /* Cloud tops stand kilometres up, so they keep the sun a little past
     * the ground\'s terminator - the last light on a darkening world. */
    '  lam = mix(lam, smoothstep(-0.20, 0.26, ndl), cloudA);',
    '  vec3 col = base * (0.055 + 0.95 * lam);',
    /* SEA: shaded under the swell, with its glint and foam. */
    '  col = seaShade(col, base, n, rd, sea, seaW);',
    /* THE STORMS, LIT FROM INSIDE. Added after the sun, because that is
     * what a light source is — and weighted toward the dark side, which
     * is not artistic licence: a flash is lost in daylight and is the
     * brightest thing on a night hemisphere, which is exactly how a world
     * with weather looks from orbit. */
    '  col += vec3(0.82, 0.88, 1.0) * glow * (0.22 + 1.30 * (1.0 - lam));',

    /* Haze toward the limb on the day side: the air you are looking through
     * gets thicker as the surface turns away, which is what makes a world
     * with an atmosphere read as having one at a glance. */
    '  if (uAtmo > 0.0) {',
    /* Limb haze, pulled back from 0.75 to 0.45: at the old strength it
     * washed the day side toward white across most of the disc, which
     * fought the terrain for the same pixels. Haze should thicken toward
     * the edge, not bleach the middle. */
    '    float rim = pow(1.0 - z, 3.0);',
    /* Not from under this world's own sky (fifth round): seen from near
     * its surface EVERY ray is near the limb by this measure, so the rim
     * haze washed the whole ground pink from 8 km up. groundHaze is the
     * haze there, by the air the ray actually crosses. */
    '    if (uSkyA.w > 0.0) rim = 0.0;',
    '    col += uAtmoColor * rim * uAtmo * (0.08 + 0.45 * lam);',
    '  }',

    '  if (uAtmo > 0.0 && uSkyA.w <= 0.0) {',
    '    col += vec3(1.0, 0.42, 0.18) * exp(-pow((ndl - 0.06) / 0.11, 2.0)) * uAtmo * (0.14 + 0.40 * (1.0 - z));',
    '    vec4 aud = auroraAt(n, ndl, 1.0 + 1.5 * (1.0 - z));',
    '    col += aud.rgb * aud.w * 0.9;',
    '  }',
    '  col = groundHaze(col, rd, tHit, sqrt(dot(oc, oc)) - uWorldRadius, uWorldRadius);',
    '  frag = vec4(col, 1.0 - uSkyVeil);',
    '}'
  ].join('\n');

  /* ---- A STAR THAT DOES SOMETHING (2026-12-16, stellar.js) ----------------
   * Astra: "integrate the solar convective stuff ... the magnetic
   * protruberances are not chaotic enough, there should be more snapping of
   * lines of flux". The body pass draws a star as a limb-darkened disc and a
   * smooth glow; this is its own program (on the same quad, VERT_BODY) so
   * that the planet shader's uniform budget does not carry eight loops'
   * worth of points it never reads.
   *
   *   granulation  the convection, seen: cells whose size comes from the
   *                star's pressure scale height (Stellar uStarA.x, cells per
   *                radius), boiling, bright centres and dark lanes. Faded
   *                out when a cell is under a few pixels, or it would crawl.
   *   spots        in the active latitudes, as many as the dynamo makes
   *                (uStarA.y, the Sun ~1%, a saturated dwarf ~a third).
   *   rotation     surface features ride the star's own spin (uSpin*).
   *   loops        the prominences: up to LOOP_N arches as polylines, each
   *                writhing, swelling toward its snap, then torn open with
   *                a flash at the X-point and a plasmoid thrown clear. All
   *                of it decided in stellar.js; this only draws it.
   *   magnetar     no surface: a white spark of a core and the glow of its
   *                magnetosphere, at the drawn radius (Stellar.drawnRadius).
   *
   * The loop distance is taken in the plane through the star's centre
   * square to THIS fragment's ray, so it is right in perspective, close in;
   * a loop behind the disc is hidden by it. Loops are skipped outright for
   * a fragment further out than any loop reaches (uLoopExt). */
  var LOOP_N = 8, LOOP_S = 13;   // 11 showed corners on a magnetar's long petals
  var FRAG_STELLAR = [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    'in vec2 vDisc;',
    'in vec2 vPx;',
    'uniform vec2 uScreenPx;',
    'uniform float uFlen;',
    'uniform float uPad;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform vec3 uColor;',
    'uniform vec3 uCenterRel;',
    'uniform float uWorldRadius;',
    'uniform float uNear, uInvLogRange;',
    'uniform float uSkyVeil;',
    'uniform vec4 uStarA;',      // granule cells per radius, spot cover, activity, kind (0 main 1 magnetar 2 white dwarf 3 blue giant)
    'uniform vec4 uStarB;',      // core radius (radii), seconds, flare flash, corona gain
    'uniform vec3 uSpinE1, uSpinE2, uSpinA;',
    'uniform vec3 uLoopP[' + (LOOP_N * LOOP_S) + '];',
    'uniform vec4 uLoopA[' + LOOP_N + '];',   // brightness, flash, width (radii), pre-snap tension
    'uniform vec4 uLoopX[' + LOOP_N + '];',   // plasmoid xyz (radii), size (0 = none)
    'uniform int uLoopN;',
    'uniform float uLoopExt;',
    'out vec4 frag;',
    'float encodeDepth(float d) {',
    '  return clamp(log2(max(uNear, d) / uNear) * uInvLogRange, 0.0, 1.0);',
    '}',
    'vec3 hash33(vec3 p) {',
    '  p = fract(p * vec3(0.1031, 0.1030, 0.0973));',
    '  p += dot(p, p.yxz + 33.33);',
    '  return fract((p.xxy + p.yxx) * p.zyx);',
    '}',
    'float vnoise(vec3 p) {',
    '  vec3 i = floor(p), f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash33(i).x, b = hash33(i + vec3(1,0,0)).x, c = hash33(i + vec3(0,1,0)).x, d = hash33(i + vec3(1,1,0)).x;',
    '  float e = hash33(i + vec3(0,0,1)).x, g = hash33(i + vec3(1,0,1)).x, h = hash33(i + vec3(0,1,1)).x, k = hash33(i + vec3(1,1,1)).x;',
    '  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);',
    '}',
    'float fbm3(vec3 p) { return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.03) + 0.15 * vnoise(p * 4.1); }',
    /* Worley F1/F2 with jittered, slowly orbiting feature points: the
     * granules boil rather than slide. */
    'vec2 worley(vec3 p, float t) {',
    '  vec3 i = floor(p), f = fract(p);',
    '  float f1 = 9.0, f2 = 9.0;',
    '  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {',
    '    vec3 o = vec3(float(x), float(y), float(z));',
    '    vec3 h = hash33(i + o);',
    '    vec3 jp = o + 0.5 + 0.42 * sin(t * (0.35 + 0.4 * h) + 6.2831 * h) - f;',
    '    float dd = dot(jp, jp);',
    '    if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) { f2 = dd; }',
    '  }',
    '  return vec2(sqrt(f1), sqrt(f2));',
    '}',
    /* Distance from the fragment's offset q to a segment, both already in
     * the plane square to the ray; and how far along it the nearest point
     * is, for the depth test against the disc. */
    'vec2 segDist(vec3 q, vec3 a, vec3 b) {',
    '  vec3 ab = b - a;',
    '  float h = clamp(dot(q - a, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);',
    '  return vec2(length(q - a - ab * h), h);',
    '}',
    'void main() {',
    '  vec3 rd = normalize(uRight * (vPx.x - uScreenPx.x) + uUp * (uScreenPx.y - vPx.y) + uFwd * uFlen);',
    '  vec3 oc = uCenterRel;',
    '  float bq = dot(rd, oc);',
    '  float cq = dot(oc, oc) - uWorldRadius * uWorldRadius;',
    '  float perp = sqrt(max(0.0, dot(oc, oc) - bq * bq));',
    '  float r = perp / uWorldRadius;',
    '  if (r > uPad) discard;',
    '  if (bq <= 0.0 && cq > 0.0) discard;',
    '  if (cq < 0.0) discard;',
    /* This fragment's offset from the centre, square to the ray, in radii. */
    '  vec3 q = (rd * bq - oc) / uWorldRadius;',
    '  float rpx = uWorldRadius * uFlen / max(bq, 1e-6);',       // the disc's radius in pixels, here
    '  float kind = uStarA.w;',
    '  float tS = uStarB.y;',
    '  vec3 col = vec3(0.0);',
    '  float alpha = 0.0;',
    '  bool onDisc = r <= 1.0 && kind != 1.0;',
    '  if (onDisc) {',
    '    float lim = sqrt(max(0.0, 1.0 - r * r));',
    '    vec3 n = q - rd * lim;',                                   // the surface normal under this pixel
    '    vec3 sp = vec3(dot(n, uSpinE1), dot(n, uSpinE2), dot(n, uSpinA));',
    '    vec3 c = mix(uColor, vec3(1.0), pow(lim, 1.6) * 0.85);',
    /* Limb darkening, a touch stronger than the old disc's: the edge is
     * where you look through the cooler top of the atmosphere. */
    '    c *= 0.62 + 0.38 * pow(lim, 0.6);',
    '    float cells = uStarA.x;',
    '    if (cells > 0.5) {',
    '      float vis = smoothstep(2.0, 7.0, rpx / cells) * (0.35 + 0.65 * lim);',
    '      if (vis > 0.01) {',
    '        vec2 w = worley(sp * cells, tS);',
    /* Soft lanes and granules that differ one from the next: the first
     * cut's hard, even lanes read as cracked tiles. */
    '        float lane = smoothstep(0.02, 0.34, w.y - w.x);',          // 0 in the dark lanes
    '        float core = 1.0 - smoothstep(0.0, 0.6, w.x);',
    '        float each = vnoise(sp * cells * 1.7 + 11.0) - 0.5;',
    '        float gran = 0.80 + 0.15 * lane + 0.07 * core + 0.07 * each;',
    '        float sup = 0.94 + 0.12 * vnoise(sp * cells * 0.18 + tS * 0.01);',   // supergranules
    '        c *= mix(1.0, gran * sup, vis);',
    '      }',
    '    }',
    '    float spots = uStarA.y;',
    '    if (spots > 0.0005) {',
    '      float lat = asin(clamp(sp.z, -1.0, 1.0));',
    /* The Sun keeps its spots in two bands; a saturated dwarf has them
     * everywhere, the poles included. */
    '      float band = mix(exp(-pow((abs(lat) - 0.30) / 0.14, 2.0)), 1.0, smoothstep(0.08, 0.30, spots));',
    /* The cover is a quantile of the noise: fbm3 sits near 0.5 with a
     * spread of ~0.1, so a threshold at 0.73 - 0.55 x cover darkens about
     * that share of the band. The first cut set it straight off the cover
     * and blacked out a flare star's whole face. */
    '      float x = fbm3(sp * 5.0 + vec3(0.0, 0.0, tS * 0.0015)) - 0.3 * (1.0 - band);',
    '      float th = 0.73 - 0.55 * clamp(spots, 0.0, 0.4);',
    '      float s = smoothstep(th, th + 0.035, x);',
    '      float um = smoothstep(th + 0.05, th + 0.09, x);',
    '      c *= 1.0 - 0.32 * s - 0.33 * um;',
    /* Faculae: bright plage round the spots, brightest toward the limb. */
    '      c += uColor * 0.12 * smoothstep(th - 0.06, th, x) * (1.0 - s) * (1.0 - lim);',
    '    }',
    '    col = c;',
    '    alpha = 1.0 - uSkyVeil;',
    /* On this pixel's ray, both of them: see the halo in FRAG_BODY. */
    '    gl_FragDepth = encodeDepth((bq - lim * uWorldRadius) * dot(rd, uFwd));',
    '  } else {',
    '    gl_FragDepth = encodeDepth(bq * dot(rd, uFwd));',
    '    if (kind == 1.0) {',
    /* THE MAGNETAR: a spark and the glow of its field. */
    '      float core = exp(-pow(r / max(uStarB.x, 1.5 / max(rpx, 1.0)), 2.0));',
    '      float halo = exp(-r * 1.6) * 0.9 + exp(-r * 0.5) * 0.28;',  // the wide term carries it at a distance
    '      vec3 hc = mix(vec3(0.55, 0.62, 1.0), vec3(1.0), core);',
    '      col = hc * (core * 3.0 + halo);',
    '      alpha = clamp(core + halo, 0.0, 1.0) * (1.0 - uSkyVeil);',
    '    } else {',
    /* The corona, with streamers: brighter and more ragged the more active
     * the star, turning slowly with it. */
    '      vec3 qd = q / max(r, 1e-4);',
    '      vec3 sq = vec3(dot(qd, uSpinE1), dot(qd, uSpinE2), dot(qd, uSpinA));',
    '      float str = 0.75 + 0.5 * vnoise(sq * 3.0 + vec3(0.0, 0.0, tS * 0.002)) * (0.4 + uStarA.z);',
    '      float g = exp(-(r - 1.0) * (2.6 - 0.8 * str)) * 0.55 * uStarB.w * str;',
    '      col = uColor * g;',
    '      alpha = g * (1.0 - uSkyVeil);',
    '    }',
    '  }',
    /* THE LOOPS. */
    '  if (uLoopN > 0 && r < uLoopExt + 0.2) {',
    '    float minW = 1.2 / max(rpx, 1.0);',
    '    vec3 lc = kind == 1.0 ? vec3(0.62, 0.75, 1.0) : mix(uColor, vec3(1.0, 0.42, 0.30), 0.65);',
    '    vec3 acc = vec3(0.0);',
    '    for (int i = 0; i < ' + LOOP_N + '; i++) {',
    '      if (i >= uLoopN) break;',
    '      vec4 A = uLoopA[i];',
    '      if (A.x <= 0.0 && A.y <= 0.0) continue;',
    '      float w = max(A.z, minW);',
    '      float best = 1e9, bestDepth = 0.0;',
    '      for (int s = 0; s < ' + (LOOP_S - 1) + '; s++) {',
    '        vec3 a = uLoopP[i * ' + LOOP_S + ' + s], b = uLoopP[i * ' + LOOP_S + ' + s + 1];',
    '        vec3 ap = a - rd * dot(a, rd), bp = b - rd * dot(b, rd);',
    '        vec2 sd = segDist(q, ap, bp);',
    '        if (sd.x < best) { best = sd.x; bestDepth = mix(dot(a, rd), dot(b, rd), sd.y); }',
    '      }',
    /* Behind the disc and inside its edge: the star is in the way. */
    '      float hide = (bestDepth > 0.0 && r < 1.0 && kind != 1.0) ? 0.08 : 1.0;',
    '      float core = exp(-pow(best / w, 2.0));',
    '      float glow = exp(-best / (w * 4.0)) * 0.35;',
    '      vec3 hot = mix(lc, vec3(1.0), 0.5 * A.w);',
    '      acc += hot * A.x * (core + glow) * hide;',
    /* The X-point flash, at the apex, and the plasmoid thrown clear. */
    '      if (A.y > 0.0) {',
    '        vec3 apx = uLoopP[i * ' + LOOP_S + ' + ' + ((LOOP_S - 1) >> 1) + '];',
    '        float da = length(q - (apx - rd * dot(apx, rd)));',
    '        acc += vec3(1.0, 0.97, 0.92) * A.y * exp(-pow(da / (w * 5.0 + 0.04), 2.0)) * hide;',
    '      }',
    '      vec4 X = uLoopX[i];',
    '      if (X.w > 0.0) {',
    '        float dx = length(q - (X.xyz - rd * dot(X.xyz, rd)));',
    '        acc += hot * 0.9 * exp(-pow(dx / max(X.w, minW * 2.0), 2.0)) * A.x;',
    '      }',
    '    }',
    '    col += acc;',
    '    alpha = clamp(alpha + max(acc.r, max(acc.g, acc.b)), 0.0, 1.0 - uSkyVeil);',
    '  }',
    /* A flare's light, over the whole disc and its glow. */
    '  col += vec3(1.0) * uStarB.z * (onDisc ? 0.35 : exp(-max(r - 1.0, 0.0) * 3.0) * 0.5);',
    '  if (alpha <= 0.002) discard;',
    '  frag = vec4(col, alpha);',
    '}'
  ].join('\n');

  /* ---- ONE COPY OF EVERY NUMBER -----------------------------------------
   *
   * The shader above is written with @TOKENS@ where a weather constant
   * goes, and they are filled in from weather.js at load. That file
   * evaluates the same field on the CPU so a port can tell you what its
   * sky is doing, and the one duplication that would really have hurt is
   * not the noise functions — those are obviously two languages doing the
   * same arithmetic — it is a threshold nudged in one of them. Now a
   * threshold cannot be nudged in one of them.
   *
   * The fallbacks are what gl.js uses when it is loaded on its own, which
   * the hull viewer page does. */
  FRAG_BODY = (function (src) {
    var W = (global.Weather && global.Weather.K) || {};
    var D = { CLOUD_SCALE: 2.4, SEED_SCALE: 1.7, THRESH_HI: 0.655,
              THRESH_LO: 0.405, EDGE: 0.055, STORM_SCALE: 2.5,
              STORM_LO: 0.55, STORM_HI: 0.70, W1: 0.9, W2: 0.3703,
              DRIFT1: 0.42, DRIFT2: 0.28,
              FLASH_BUCKET: 0.9, FLASH_DUTY: 0.52, FLASH_QUIET: 0.94,
              FLASH_JITTER: 0.85,
              /* Climate, for gl.js loaded without weather.js (the hull
               * viewer): uClimate.x is 0 there, so these never run. */
              CL_ITCZ_A: 0.7, CL_ITCZ_W: 0.15, CL_ITCZ_FOLLOW: 0.65, CL_BAND_FOLLOW: 0.30, CL_DRY_LAT: 0.52,
              CL_DRY_W: 0.14, CL_DRY_A: 0.62, CL_STORM_LAT: 1.0, CL_STORM_W: 0.17,
              CL_STORM_A: 0.4, CL_POLAR_A: 0.45, CL_SEA_A: 0.22, CL_LAND_A: 0.28,
              CL_ORO_A: 9.0, CL_ORO_STEP: 0.05, CL_ORO_MAX: 0.45, CL_MIN: 0.12,
              CL_MAX: 2.2, CL_STORM_SHIFT: 0.06,
              THICK_SPAN: 0.09, LOW_SCALE: 1.9, LOW_OFF: 5.3, LOW_CUT_HI: 0.72,
              LOW_CUT_LO: 0.50, SUN_EPS: 0.045, TOP_SHADE: 6.0,
              WIND_TRADE: 0.35, WIND_TRADE_LAT: 0.20, WIND_TRADE_W: 0.30,
              WIND_WEST: 0.90, WIND_WEST_LAT: 0.85, WIND_WEST_W: 0.28,
              WIND_POLAR: 0.25, WIND_POLAR_LAT: 1.30, WIND_POLAR_W: 0.20,
              FLOW_SPAN: 0.70, FLOW_FADE: 0.25, FLOW_SPREAD: 0.5, FLOW_OX: 3.7, FLOW_OY: -2.1, FLOW_OZ: 5.3,
              MEAN4: 0.470, MEAN2: 0.375, CY_EYE: 0.20, CY_ARMS: 2.0, CY_SPIRAL: 1.6, CY_ARM_DRY: 0.35,
              DAY_CONV_H: 0.90, DAY_CONV_W: 0.55, DAY_CONV_WET: 0.45, DAY_CONV_STORM: 1.00,
              DAY_FOG_H: -1.35, DAY_FOG_W: 0.50, DAY_FOG_CUT: 0.12 };
    return src.replace(/@([A-Z0-9_]+)@/g, function (m, key) {
      var v = (W[key] !== undefined) ? W[key] : D[key];
      if (v === undefined) throw new Error('gl.js: no weather constant ' + key);
      /* GLSL will not take an integer where a float belongs. */
      return v.toFixed(5);
    });
  })(FRAG_BODY);

  /* ---- TORN SPACE BENDS LIGHT (2026-10-21) ------------------------------
   *
   * A slipspace tear is a hole punched through spacetime into whatever
   * holds it up, and the space around a hole like that is curved: what is
   * behind it is lensed. Astra chose this over a tachyon glow after seeing
   * a mockup — stars sliding round a point where nothing glows sells "space
   * is torn here" better than any brightness could, because it moves as
   * you fly.
   *
   * Up to four tears a frame (GL.setTears), each a direction from the eye
   * and an Einstein angle. The point-mass lens equation, beta = theta -
   * E^2/theta, in both directions:
   *   - tearBend takes a VIEW ray to the direction its light came from.
   *     Planets are ray-cast per pixel, so they bend for free this way.
   *   - stars are points with known directions, so they map forward: each
   *     star's primary image moves out, and a second pass draws the faint
   *     second image on the far side of the tear (VERT_STARS, uImage).
   * Render.lensImages is this arithmetic in JS, and test/tear.test.js pins
   * it; change one, change the other.
   *
   * And the shift: what is seen through the space round a departure is
   * reddened, round an arrival blued, strongest near the tear. Same
   * numbers as the mockup Astra signed off. Ships and stations have no
   * per-pixel ray, so they take the lens per VERTEX instead (tearPush in
   * VERT_MESH): each corner moves to where its image is seen. A coarse
   * hull bends as straight-edged facets, which at the size a tear is on
   * screen is not visible. */
  /* ONLY WHAT IS BEHIND A TEAR BENDS (2026-10-21, second pass). Each tear
   * carries its distance (uTearK.z, km), and everything here takes the
   * distance of the thing being drawn: a planet or a station nearer than
   * the tear is in front of it and is left alone, with a short blend
   * across the tear's own distance so nothing snaps. Stars pass a huge
   * distance: always behind. */
  var TEAR_GLSL = [
    'uniform vec4 uTear[4];',    // xyz: unit direction from the eye; w: Einstein angle, rad
    'uniform vec4 uTearK[4];',   // x: 0 departure, 1 arrival; y: how open; z: distance, km
    'uniform int uTearN;',
    'float tearBehind(int i, float dist) {',
    '  float z = uTearK[i].z;',
    '  return z <= 0.0 ? 1.0 : smoothstep(z * 0.97, z * 1.03, dist);',
    '}',
    /* A view ray to where its light came from (planets: per pixel). */
    'vec3 tearBend(vec3 d, float dist) {',
    '  for (int i = 0; i < 4; i++) {',
    '    if (i >= uTearN) break;',
    '    float E = uTear[i].w; if (E <= 0.0) continue;',
    '    float wb = tearBehind(i, dist); if (wb <= 0.0) continue;',
    '    vec3 T = uTear[i].xyz; float c = dot(d, T);',
    '    float th = acos(clamp(c, -1.0, 1.0));',
    '    if (th < 1e-7 || th > E * 40.0) continue;',
    '    vec3 p = normalize(d - T * c);',
    '    float b = mix(th, th - E * E / th, wb);',
    '    d = T * cos(b) + p * sin(b);',
    '  }',
    '  return d;',
    '}',
    /* A point to where its primary image is seen (stations and ships: per
     * vertex). The forward half of the same lens; see VERT_STARS. */
    'vec3 tearPush(vec3 d, float dist) {',
    '  for (int i = 0; i < 4; i++) {',
    '    if (i >= uTearN) break;',
    '    float E = uTear[i].w; if (E <= 0.0) continue;',
    '    float wb = tearBehind(i, dist); if (wb <= 0.0) continue;',
    '    vec3 T = uTear[i].xyz; float c = dot(d, T);',
    '    float b = acos(clamp(c, -1.0, 1.0));',
    '    if (b < 1e-7 || b > E * 40.0) continue;',
    '    vec3 p = normalize(d - T * c);',
    '    float th = mix(b, 0.5 * (b + sqrt(b * b + 4.0 * E * E)), wb);',
    '    d = T * cos(th) + p * sin(th);',
    '  }',
    '  return d;',
    '}',
    /* x: how red, y: how blue, for something seen in direction d */
    'vec2 tearShift(vec3 d, float dist) {',
    '  vec2 w = vec2(0.0);',
    '  for (int i = 0; i < 4; i++) {',
    '    if (i >= uTearN) break;',
    '    float E = uTear[i].w; if (E <= 0.0) continue;',
    '    float th = acos(clamp(dot(d, uTear[i].xyz), -1.0, 1.0));',
    '    float rr = th / (E * 2.4);',
    '    float k = exp(-rr * rr * 0.35) * min(1.0, uTearK[i].y * 1.5) * tearBehind(i, dist);',
    '    if (uTearK[i].x > 0.5) w.y = max(w.y, k); else w.x = max(w.x, k);',
    '  }',
    '  return w;',
    '}',
    'vec3 dopplerTint(vec3 c, vec2 w) {',
    '  vec3 red = vec3(c.r * 1.5 + c.g * 0.4, c.g * 0.45, c.b * 0.2);',
    '  vec3 blu = vec3(c.r * 0.25, c.g * 0.7 + c.r * 0.2, c.b * 1.7 + c.g * 0.5);',
    '  c = mix(c, red, w.x);',
    '  return mix(c, blu, w.y);',
    '}'
  ].join('\n');

  /* The planet shader takes the lens by bending its view ray before the
   * sphere test, and takes the shift on whatever it finally drew. Done to
   * the finished source so the body shader itself stays readable. */
  FRAG_BODY = (function (src) {
    var RAY = '+ uFwd   * uFlen);';
    if (src.indexOf(RAY) < 0 || src.indexOf('void main() {') < 0) {
      throw new Error('gl.js: body shader no longer has the hooks the tear lens needs');
    }
    src = src.replace('void main() {', TEAR_GLSL + '\nvoid shadeBody() {');
    src = src.replace(RAY, RAY + '\n  rd = tearBend(rd, length(uCenterRel));');
    return src + '\nvoid main() {\n' +
      '  vec3 rd0 = normalize(uRight * (vPx.x - uScreenPx.x) + uUp * (uScreenPx.y - vPx.y) + uFwd * uFlen);\n' +
      '  shadeBody();\n' +
      '  if (uTearN > 0) frag.rgb = dopplerTint(frag.rgb, tearShift(rd0, length(uCenterRel)));\n' +
      '}\n';
  })(FRAG_BODY);

  /* ---- BAKED TERRAIN (2026-12-22) ---------------------------------------
   *
   * Astra's call, for the Crawler (a Latitude 5424 with an RX 540): the
   * planet's continents are two fbm, and its climate's upwind elevation is
   * two more - 128 hashes a pixel, every pixel of every world, every frame,
   * for a field that never changes. Both belong to the world, not to the
   * hour: body-fixed, seeded, the same every visit. So they are drawn ONCE,
   * by the same lines of GLSL, into a cube map (RG16F, 512 a face: elevation
   * in r, the upwind elevation in g), and the planet reads them back with
   * one texture fetch.
   *
   * WHY IT LOOKS THE SAME. A texel is a sample; between samples the cube
   * map interpolates in straight lines, and everything the field drives is
   * a soft threshold of it. test/terrainbake.test.js measures what that
   * costs on the worlds the generator makes: at 512 a face, in half floats,
   * the field is out by 2e-4 at the 99th percentile (the rounding is most
   * of it; full floats would halve the median and not the tail, for twice
   * the memory), which moves the shore's blend from land to sea by about
   * one 255th and the marsh edge, the sharpest, by about four. Straight
   * lines between samples would show as corners in a coast drawn big, so
   * the bake is read only where a texel covers no more than BAKE_K = 2
   * pixels, and closer than that the shader works the field out live,
   * exactly as before. From orbit, and over the far ground to the horizon,
   * that is every pixel; standing on a world, the ground at your feet is
   * live.
   *
   * WHAT IT COSTS. 6.3 MB of video memory a world, BAKE_KEEP = 3 worlds at
   * once (the least recently drawn one goes), and one face per frame while
   * a world is baked: a sixth of a 512 cube is less work than drawing a
   * planet that fills the screen once. Only a world drawn at least
   * BAKE_MIN_PX across its radius is worth baking; a smaller one is cheap
   * live, and reads a bake it already has.
   *
   * WHAT IF IT CANNOT. No float render targets, a bake shader that will not
   * link, a framebuffer the driver will not take: the planet program is
   * linked without any of this and draws as it always has. */
  var BAKE_N = 512, BAKE_K = 2, BAKE_KEEP = 3, BAKE_MIN_PX = 120, BAKE_UNIT = 7;
  /* A texel's angle at the middle of a face (its largest), over the pixels
   * one may cover: the shader reads the bake where a pixel spans at least
   * this many radians of the world. */
  var BAKE_MIN_RAD = (2 / BAKE_N) / BAKE_K;

  function bakeSlice(src, from, to, label) {
    var a = src.indexOf(from), b = a < 0 ? -1 : src.indexOf(to, a + from.length);
    if (a < 0 || b < 0) throw new Error('gl.js: terrain bake cannot find ' + label + ' in the planet shader');
    return src.slice(a, b);
  }
  function bakeSwap(src, find, put, label) {
    var a = src.indexOf(find);
    if (a < 0 || src.indexOf(find, a + 1) >= 0) throw new Error('gl.js: terrain bake hook ' + label + ' is not in the planet shader exactly once');
    return src.slice(0, a) + put + src.slice(a + find.length);
  }

  /* The planet shader that reads the bake. Made from the finished planet
   * shader by three swaps, so the field it falls back to is the field, not
   * a copy that could drift. */
  var BAKE_ELEV_LIVE = '  float elev = fbm(sp);\n  elev = mix(elev, fbm(sp * 0.55 + elev * 1.4), 0.45);\n';
  var FRAG_BODY_BAKED = null, FRAG_TERRAIN_BAKE = null;
  try {
    FRAG_BODY_BAKED = (function (src) {
      src = bakeSwap(src, 'precision highp int;\n',
        'precision highp int;\n' +
        'uniform highp samplerCube uTerrain;\n' +
        'uniform vec2 uTerrK;\n', 'precision');
      src = bakeSwap(src, BAKE_ELEV_LIVE,
        /* A pixel's footprint on the world, in radians: the ray's length
         * over the focal length is its width in km, stretched by how
         * grazing the ground is, over the radius. */
        '  bool tBake = uTerrK.x > 0.5 && tHit > 0.0 &&\n' +
        '    tHit / (uFlen * max(abs(dot(n, rd)), 0.02) * uWorldRadius) >= uTerrK.y;\n' +
        '  vec2 tTab = vec2(0.0);\n' +
        '  float elev;\n' +
        '  if (tBake) { tTab = textureLod(uTerrain, (sp - uSeed) / 2.6, 0.0).rg; elev = tTab.x; }\n' +
        '  else {\n' + BAKE_ELEV_LIVE.replace('  float elev = ', '  elev = ') + '  }\n', 'elevation');
      src = bakeSwap(src, 'cUp = elevFixed(', 'cUp = tBake ? tTab.y : elevFixed(', 'upwind');
      return src;
    })(FRAG_BODY);

    /* The bake itself: one cube face a draw, every texel the planet
     * shader's own lines at that texel's direction. */
    FRAG_TERRAIN_BAKE = [
      '#version 300 es',
      'precision highp float;',
      'precision highp int;',
      'uniform float uSeed;',
      'uniform vec3 uSpinAxis;',
      'uniform int uFace;',
      'uniform float uSize;',
      'out vec4 frag;',
      bakeSlice(FRAG_BODY, 'float hash13(vec3 p) {', 'float clBand(', 'the noise'),
      /* A face and its (s, t) in -1..1 back to the direction it stands
       * for: the GL cube map's face table read backwards (GL._bakeFaceDir
       * is this function in JS, and the test reads it forwards again). */
      'vec3 bakeDir(int f, float s, float t) {',
      '  if (f == 0) return vec3(1.0, -t, -s);',
      '  if (f == 1) return vec3(-1.0, -t, s);',
      '  if (f == 2) return vec3(s, 1.0, t);',
      '  if (f == 3) return vec3(s, -1.0, -t);',
      '  if (f == 4) return vec3(s, -t, 1.0);',
      '  return vec3(-s, -t, -1.0);',
      '}',
      'void main() {',
      '  vec2 st = gl_FragCoord.xy / uSize * 2.0 - 1.0;',
      '  vec3 cNbf = normalize(bakeDir(uFace, st.x, st.y));',
      '  vec3 sp = cNbf * 2.6 + uSeed;',
      bakeSlice(FRAG_BODY, BAKE_ELEV_LIVE, '  float elevBase = elev;', 'the elevation'),
      '  float elevBase = elev;',
      '  float cLat = 0.0, cUp = elevBase;',
      bakeSlice(FRAG_BODY, '    float cSl = clamp(', '    cSea = ', 'the latitude'),
      bakeSlice(FRAG_BODY, '    vec3 ee = cross(', '    climY = climateWet(', 'the upwind step'),
      '  frag = vec4(elevBase, cUp, 0.0, 1.0);',
      '}'
    ].join('\n');
  } catch (e) {
    if (global.console) console.warn(e.message);
    FRAG_BODY_BAKED = null; FRAG_TERRAIN_BAKE = null;
  }
  /* One triangle that covers the face, made from the vertex number. */
  var VERT_TERRAIN_BAKE = [
    '#version 300 es',
    'void main() {',
    '  gl_Position = vec4(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1), 0.0, 1.0);',
    '}'
  ].join('\n');

  /* ---- THE TEAR ITSELF: cloud, veil and lips (2026-10-21) ---------------
   *
   * The mockup's look, in a screen-facing quad at the tear's own depth so a
   * planet in front of it hides it. Everything is in screen pixels round
   * the tear's centre, turned so y runs along the slit (main.js points it
   * along the system's pole).
   *   - a glow round the whole wound: red for a departure, blue for an
   *     arrival, brighter than the 2D cloud it replaces;
   *   - THE VEIL, a churning cloud filling the rip and the heart of the lens
   *     so whatever lies behind the tear is never seen: dark and smouldering
   *     for a departure, lit from inside — brighter than the space around
   *     it — for an arrival;
   *   - the lips of the rip, burning.
   * Premultiplied: the glow adds light, the veil covers what is behind.
   * The lightning is NOT here; it has its own program (VERT_BOLT). */
  var VERT_TEAR = [
    '#version 300 es',
    'in vec2 aCorner;',
    'uniform vec2 uCenterPx;',
    'uniform float uQuadPx;',
    'uniform vec2 uViewportPx;',
    'uniform float uDepth;',          // encoded, 0..1
    'out vec2 vLocal;',
    'void main() {',
    '  vLocal = aCorner * uQuadPx;',
    '  vec2 px = uCenterPx + vLocal;',
    '  gl_Position = vec4(px.x / uViewportPx.x * 2.0 - 1.0, 1.0 - px.y / uViewportPx.y * 2.0,',
    '                     uDepth * 2.0 - 1.0, 1.0);',
    '}'
  ].join('\n');

  var FRAG_TEAR = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vLocal;',
    'uniform vec2 uRoll;',            // the across-the-slit axis on screen
    'uniform float uE, uW, uH;',      // Einstein radius, rip half-width, half-height: px
    'uniform float uOpen, uGlow, uMode, uT;',
    'out vec4 frag;',
    'float h1(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }',
    'float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(mix(h1(i), h1(i + vec3(1,0,0)), f.x), mix(h1(i + vec3(0,1,0)), h1(i + vec3(1,1,0)), f.x), f.y),',
    '             mix(mix(h1(i + vec3(0,0,1)), h1(i + vec3(1,0,1)), f.x), mix(h1(i + vec3(0,1,1)), h1(i + vec3(1,1,1)), f.x), f.y), f.z); }',
    'void main() {',
    '  float x = dot(vLocal, uRoll), y = dot(vLocal, vec2(-uRoll.y, uRoll.x));',
    '  float th = length(vLocal);',
    '  float W = max(uW, 0.5), H = max(uH, 1.0);',
    /* the glow */
    '  float rr = th / (uE * 2.4 + 2.0);',
    '  vec3 cIn = mix(vec3(1.0, 0.22, 0.10), vec3(0.25, 0.45, 1.0), uMode);',
    '  vec3 cHot = mix(vec3(1.0, 0.55, 0.30), vec3(0.65, 0.85, 1.0), uMode);',
    '  vec3 glow = uGlow * (cIn * exp(-rr * rr) * (0.75 + 0.35 * uMode) + cHot * exp(-rr * rr * 4.0) * (0.5 + 0.25 * uMode));',
    /* THE GLOW ALONE, AWAY FROM THE RIP (2026-12-22). The quad is sized for
     * the glow, which for the jump's own tear covers the whole screen, but
     * the veil, the core and the lips can only be near the slit: jag is at
     * most 0.825 and billow 0.45, so past 3.6 half-widths across (lips under
     * 3e-7 there), past 1.2 half-heights along, and outside the core, all
     * three are zero and the pixel is its glow. Same picture; five noise
     * lookups a pixel skipped over most of the screen. */
    '  if ((abs(x) > 3.6 * W || abs(y) > 1.2 * H) && th > 0.75 * max(uE, 0.5)) { frag = vec4(glow, 0.0); return; }',
    '  float jag = (vn(vec3(y / H * 4.0, uT * 0.3, 1.7)) - 0.5) * 1.2 + (vn(vec3(y / H * 11.0, uT * 0.6, 8.3)) - 0.5) * 0.45;',
    '  float sx = (x - W * jag) / W, sy = y / H;',
    /* the veil */
    /* The churn is measured in a capped width, so a rip gaping wider than
     * the screen (the jump itself) still boils instead of streaking. */
    '  float Wq = min(W, H * 0.25);',
    '  vec3 q = vec3((x - Wq * jag) / Wq * 0.55, sy * 2.4, uT * 0.2);',
    '  float n = vn(q * 2.0 + vec3(0.0, -uT * 0.45, 0.0)) * 0.55 + vn(q * 4.5 + vec3(uT * 0.7, 0.0, 0.0)) * 0.3 + vn(q * 10.0) * 0.15;',
    '  float billow = (n - 0.5) * 0.9;',
    '  float inside = smoothstep(1.7 + billow, 0.7, abs(sx)) * smoothstep(1.05 + billow * 0.3, 0.75, abs(sy));',
    '  float core = smoothstep(0.75, 0.3, th / max(uE, 0.5));',
    '  float occ = clamp(max(inside, core), 0.0, 1.0) * 0.97 * smoothstep(0.0, 0.08, uOpen);',
    '  vec3 fogD = mix(vec3(0.22, 0.03, 0.05), vec3(1.25, 0.42, 0.18), smoothstep(0.3, 0.8, n)) + vec3(1.0, 0.75, 0.55) * pow(n, 6.0) * 1.6;',
    '  vec3 fogA = mix(vec3(0.25, 0.4, 0.95), vec3(0.95, 1.1, 1.5), smoothstep(0.3, 0.85, n)) + vec3(0.9, 1.0, 1.2) * pow(n, 5.0) * 1.2;',
    '  vec3 fog = mix(fogD, fogA, uMode);',
    /* the lips */
    '  vec3 lips = uGlow * mix(vec3(1.0, 0.6, 0.38), vec3(0.6, 0.8, 1.0), uMode) *',
    '              exp(-pow((abs(sx) - 1.15) * 2.4, 2.0)) * smoothstep(1.0, 0.5, abs(sy)) * 1.1;',
    '  vec3 rgb = glow * (1.0 - occ) + fog * occ + lips;',
    '  frag = vec4(rgb, occ);',
    '}'
  ].join('\n');

  /* ---- THE LIGHTNING (2026-10-21) ---------------------------------------
   * Its own program, as Astra asked: the bolts are real forked polylines
   * built on the CPU (Render.tearBolts), crossing the dark gap from the
   * cloud on one side to the cloud on the other, and drawn here as
   * feathered quads — a hot white core in a tinted halo — added on top of
   * the tear at its depth. */
  var VERT_BOLT = [
    '#version 300 es',
    'in vec2 aPx;',
    'in vec4 aW;',                    // x: px across the stroke, y: core px, z: halo px, w: intensity
    'uniform vec2 uViewportPx;',
    'uniform float uDepth;',
    'out vec4 vW;',
    'void main() {',
    '  vW = aW;',
    '  gl_Position = vec4(aPx.x / uViewportPx.x * 2.0 - 1.0, 1.0 - aPx.y / uViewportPx.y * 2.0,',
    '                     uDepth * 2.0 - 1.0, 1.0);',
    '}'
  ].join('\n');

  var FRAG_BOLT = [
    '#version 300 es',
    'precision mediump float;',
    'in vec4 vW;',
    'uniform vec3 uTint;',
    'out vec4 frag;',
    'void main() {',
    '  float d = abs(vW.x);',
    '  float core = exp(-d * d / (vW.y * vW.y));',
    '  float halo = exp(-d / vW.z) * (1.0 - smoothstep(vW.z * 2.2, vW.z * 3.0, d));',
    '  vec3 c = mix(uTint, vec3(1.0), core * 0.8) * (core * 1.9 + halo * 0.55) * vW.w;',
    '  frag = vec4(c, 0.0);',
    '}'
  ].join('\n');

  /* The starfield has to live down here too, and that is not an
   * optimisation — it is a correctness fix. The 2D canvas is now strictly an
   * overlay, so anything drawn on it appears IN FRONT of every planet. Left
   * in 2D, the starfield put stars across the face of a world you were
   * looking at, which reads instantly as broken. Anything that belongs to
   * the world has to be down here where a planet can cover it.
   *
   * Projected on the GPU from the same camera basis the CPU uses, so it
   * matches the 2D layer's framing exactly. Directions only: these are at
   * effective infinity and have no position. */
  /* THE SKY AT SPEED (2026-10-19, the TNG red-blue rule; it replaced the
   * 2026-10-17 relativistic sky). In cruise each star stays where it is
   * and is washed blue-white in the forward half, red in the rear, with
   * the flip in a narrow band at abeam; how strongly rides the speed on a
   * log scale, 0.02c to 2000c. This is Render.cruiseSky line for
   * line, and must stay so: change one, change the other. The JS one is
   * what test/cruisesky.test.js pins (node cannot run a shader). It lives
   * here because a star has to be BEHIND the planets, which only this
   * layer can do.
   * Below uBeta 0.02 nothing moves and every star is white, exactly as it
   * always was. aMag.z is the star's own temperature (Render.starTemp). */
  var VERT_STARS = [
    '#version 300 es',
    'in vec3 aDir;',
    'in vec3 aMag;',            // x = brightness, y = size in px, z = temperature K
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen;',
    'uniform vec2 uCenterPx;',
    'uniform vec2 uViewportPx;',
    'uniform vec3 uHead;',
    'uniform float uBeta;',
    'uniform float uSkyK;',      // the cockpit filter's lean on temperature (glassview.js skyK)
    'out float vB;',
    'out vec3 vCol;',
    'vec3 k2rgb(float T) {',
    '  float t = clamp(T, 1000.0, 40000.0) / 100.0; vec3 c;',
    '  if (t <= 66.0) { c.r = 255.0; c.g = 99.47 * log(t) - 161.12;',
    '    c.b = t <= 19.0 ? 0.0 : 138.52 * log(t - 10.0) - 305.04; }',
    '  else { c.r = 329.7 * pow(t - 60.0, -0.1332); c.g = 288.12 * pow(t - 60.0, -0.0755); c.b = 255.0; }',
    '  return clamp(c / 255.0, 0.0, 1.0);',
    '}',
    TEAR_GLSL,
    'uniform float uImage;',     // 0: each star's primary image; 1: its second image, if a tear makes one
    'void main() {',
    '  vec3 dir = aDir; float bright = aMag.x, size = aMag.y; vCol = vec3(1.0);',
    '  if (uSkyK != 0.0) bright *= min(3.0, exp(uSkyK * (1e-4 - 1.0 / max(aMag.z, 1000.0))));',
    '  if (uBeta >= 0.02) {',
    '    float ct = dot(aDir, uHead);',
    '    float f = clamp(log(uBeta / 0.02) / log(2000.0 / 0.02), 0.0, 1.0);',
    '    float s = clamp(f / 0.35, 0.0, 1.0); s = s * s * (3.0 - 2.0 * s);',
    '    float ah = clamp((ct + 0.10) / 0.20, 0.0, 1.0); ah = ah * ah * (3.0 - 2.0 * ah);',
    '    float lum = 1.0 + s * (0.6 * ah - 0.35 * (1.0 - ah));',
    '    vec3 tint = mix(vec3(255.0, 84.0, 58.0), vec3(178.0, 212.0, 255.0), ah) / 255.0;',
    '    vCol = mix(mix(vec3(1.0), k2rgb(aMag.z), s), tint, s * 0.8);',
    '    bright *= lum;',
    '    size *= 1.0 + 0.5 * s;',
    '  }',
    /* THE LENS, forward: a star at angle b from a tear is seen at
     * (b + sqrt(b^2 + 4E^2)) / 2 on its own side, magnified, and faintly
     * at (b - sqrt(b^2 + 4E^2)) / 2 — the far side. Render.lensImages. */
    '  if (uTearN > 0) {',
    '    if (uImage < 0.5) {',
    '      for (int i = 0; i < 4; i++) {',
    '        if (i >= uTearN) break;',
    '        float E = uTear[i].w; if (E <= 0.0) continue;',
    '        vec3 T = uTear[i].xyz; float c = dot(dir, T);',
    '        float b = acos(clamp(c, -1.0, 1.0));',
    '        if (b < 1e-7 || b > E * 40.0) continue;',
    '        vec3 p = normalize(dir - T * c);',
    '        float th = 0.5 * (b + sqrt(b * b + 4.0 * E * E));',
    '        float u = b / E;',
    '        float mu = (u * u + 2.0) / (2.0 * u * sqrt(u * u + 4.0)) + 0.5;',
    '        dir = T * cos(th) + p * sin(th);',
    '        bright *= min(mu, 4.0);',
    '      }',
    '    } else {',
    /* Only the strongest pull on this star makes a second image worth
     * drawing; past six Einstein angles it is far too faint to see. */
    '      float bu = 1e9; vec3 bT = vec3(0.0), bp = vec3(0.0); float bb = 0.0, bE = 0.0;',
    '      for (int i = 0; i < 4; i++) {',
    '        if (i >= uTearN) break;',
    '        float E = uTear[i].w; if (E <= 0.0) continue;',
    '        vec3 T = uTear[i].xyz; float c = dot(dir, T);',
    '        float b = acos(clamp(c, -1.0, 1.0));',
    '        if (b < 1e-7) continue;',
    '        float u = b / E;',
    '        if (u < bu) { bu = u; bT = T; bp = normalize(dir - T * c); bb = b; bE = E; }',
    '      }',
    '      if (bu > 6.0) { bright = 0.0; } else {',
    '        float th = 0.5 * (bb - sqrt(bb * bb + 4.0 * bE * bE));',
    '        float mu = (bu * bu + 2.0) / (2.0 * bu * sqrt(bu * bu + 4.0)) - 0.5;',
    '        dir = bT * cos(th) + bp * sin(th);',
    '        bright *= min(mu, 4.0);',
    '      }',
    '    }',
    '    vCol = dopplerTint(vCol, tearShift(dir, 1e30));',
    '  }',
    '  float depth = dot(dir, uFwd);',
    '  if (depth <= 1e-6 || bright < 0.03) {',   // behind the camera, or not seen: park it offscreen
    '    gl_Position = vec4(2.0, 2.0, 0.0, 1.0); gl_PointSize = 1.0; vB = 0.0; return;',
    '  }',
    '  float kk = uFlen / depth;',
    '  vec2 px = uCenterPx + vec2(dot(dir, uRight) * kk, -dot(dir, uUp) * kk);',
    '  gl_Position = vec4(px.x / uViewportPx.x * 2.0 - 1.0,',
    '                     1.0 - px.y / uViewportPx.y * 2.0, 0.0, 1.0);',
    '  gl_PointSize = size;',
    '  vB = min(1.0, bright);',
    '}'
  ].join('\n');

  var FRAG_STARS = [
    '#version 300 es',
    'precision mediump float;',
    'in float vB;',
    'in vec3 vCol;',
    'out vec4 frag;',
    'void main() { frag = vec4(vCol, vB); }'
  ].join('\n');

  /* THE STAR TRAILS IN CRUISE (2026-10-17). Astra: "we have to not have
   * them cross in front of planets, that breaks the immersion." So they
   * are drawn here, straight after the stars and before anything else in
   * the frame, where every planet drawn later covers them — exactly as the
   * stars themselves are. The geometry is Render.cruiseTrails', already in
   * screen pixels: each segment arrives as a thin quad, two triangles, with
   * its colour and fade per vertex (WebGL will not draw a line wider than
   * one pixel on most hardware, so a line primitive cannot carry a star's
   * size). */
  var VERT_TRAIL = [
    '#version 300 es',
    'in vec2 aPx;',
    'in vec4 aCol;',
    'in vec2 aUV;',
    'uniform vec2 uViewportPx;',
    'out vec4 vC;',
    'out vec2 vUV;',
    'void main() {',
    '  gl_Position = vec4(aPx.x / uViewportPx.x * 2.0 - 1.0, 1.0 - aPx.y / uViewportPx.y * 2.0, 0.0, 1.0);',
    '  vC = aCol; vUV = aUV;',
    '}'
  ].join('\n');

  var FRAG_TRAIL = [
    '#version 300 es',
    'precision mediump float;',
    'in vec4 vC;',
    'in vec2 vUV;',
    'out vec4 frag;',
    /* x across the quad (-1..1), y along it (0 at the star, 1 at the tail):
     * a flat core with a short antialiased edge, and a tail that fades out.
     * It was a gaussian over a quad 2.2 times the streak's width — a blur,
     * and most of its fragments were the faint skirt (2026-12-22, see
     * Render.cruiseTrails' NO CAMERA HISTORY). */
    'void main() {',
    '  float across = 1.0 - smoothstep(0.45, 1.0, abs(vUV.x));',
    '  float along = pow(1.0 - clamp(vUV.y, 0.0, 1.0), 1.4);',
    '  frag = vec4(vC.rgb, vC.a * across * along);',
    '}'
  ].join('\n');

  /* ---- ship and station meshes ------------------------------------------
   * The reason slice 2 was not optional. The imported hulls run 1,800 to
   * 4,456 triangles each, and the 2D rasterizer draws every one of them as
   * its own ctx.fill() plus ctx.stroke(): measured at 87 ms for a single
   * liner against a 16.6 ms frame. The same geometry on this laptop's UHD
   * 620, batched, is 0.00 ms — 80 ships at once is 0.34 ms. The models were
   * unusable until they got here, and are effectively free now they have.
   *
   * PROJECTION. Meshes cannot dodge it the way the planet impostors do, so
   * the vertex shader reproduces Camera.project() exactly — the same
   * flen/depth division the 2D layer uses — rather than introducing a
   * projection matrix that would have to be kept in agreement with it by
   * hand. The two layers stay aligned by construction, which is the same
   * bargain the impostors make.
   *
   * PRECISION. World coordinates here reach ~1e9 km, and float32 cannot
   * hold those to anything like the metre a docking approach needs. So the
   * subtraction that matters — vertex minus eye — never happens in float32:
   * JavaScript does it in double precision, hands the shader a model origin
   * ALREADY relative to the camera, and the shader only ever adds small
   * local offsets to a small number.
   *
   * DEPTH. Logarithmic, because a linear buffer cannot span a cockpit
   * fitting a metre away and a gas giant several AU off. Written from the
   * fragment shader so the planet impostors can take part in the same
   * scheme — which is what finally lets a ship pass correctly BEHIND a
   * planet instead of being painter-sorted against it. */

  var VERT_MESH = [
    '#version 300 es',
    'in vec3 aPos;',
    'in vec3 aNrm;',
    'in vec3 aCol;',
    'in float aEmis;',
    'in float aAlpha;',
    /* A face's material and where on its own quad a vertex is, in metres
     * (u, v, width, height): walk.js decks only (SURF_GLSL surfMat). A mesh
     * without them leaves the arrays off and reads 0 here. */
    'in float aMat;',
    'in vec4 aQuad;',
    'uniform vec3 uModelRel;',     // model origin, already relative to the eye
    'uniform mat3 uRot;',          // the frame's right/up/fwd, as a basis
    'uniform float uScale;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen;',
    'uniform vec2 uCenterPx, uViewportPx;',
    /* Shared with the fragment stage — one uniform, one upload. */
    'uniform float uNear;',
    'out vec3 vNrm; out vec3 vCol; out float vEmis; out vec3 vRel;',
    /* Where on the model this is, in its own frame (km from its origin),
     * and which way the face looks there: the station's surface detail is
     * laid out on these, so it is fixed to the metal and not the eye
     * (SURF_GLSL, 2026-11-10). Kept above vAlpha: tear.test looks for
     * vAlpha's line right before TEAR_GLSL. */
    'out vec3 vLoc; out vec3 vLN; flat out float vMat; out vec4 vQuad;',
    'out float vAlpha;',
    TEAR_GLSL,
    'void main() {',
    '  vec3 rel = uModelRel + uRot * (aPos * uScale);',
    '  vNrm = uRot * aNrm; vCol = aCol; vEmis = aEmis; vRel = rel;',
    '  vLoc = aPos * uScale; vLN = aNrm; vMat = aMat; vQuad = aQuad;',
    '  vAlpha = aAlpha;',
    /* A station or ship behind a tear is lensed like the planets are
     * (Astra, 2026-10-21: "I do want the thing to lens planets and stations
     * alike"): each vertex is moved to where its image is seen, and
     * coloured by the shift. Anything nearer than the tear — your own
     * cockpit, a ship between you and it — is untouched (tearBehind). */
    '  if (uTearN > 0) {',
    '    float L = length(rel);',
    '    if (L > 1e-9) {',
    '      vec3 dd = tearPush(rel / L, L);',
    '      rel = dd * L; vRel = rel;',
    '      vCol = dopplerTint(vCol, tearShift(dd, L));',
    '    }',
    '  }',
    /* ---- THE NEAR PLANE, AND WHY THE HARDWARE HAS TO OWN IT ------------
     *
     * This used to read:
     *
     *     if (depth <= 1e-7) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
     *
     * which is not clipping. It moves ONE VERTEX off screen and leaves the
     * triangle it belongs to be rasterized anyway, from its two surviving
     * corners to a made-up third — so a wall the eye is standing inside
     * comes out as an enormous flat wedge of colour with a hard straight
     * edge across the canopy. Astra, berthed, four times: "we still have a
     * camera bug". It was never the camera. Measured from her seat at
     * Waypoint Dock: every cream slab filling the glass was a `!#f2e3a7`
     * light panel whose own projection put all three corners 3,000 pixels
     * BELOW the screen — the picture could not be explained by the
     * geometry, because the picture was not being drawn from the geometry.
     * The same hack is why the MFDs skewed when you turned your head: a
     * console panel a foot from your face straddles the eye plane the
     * moment you look past it.
     *
     * A vertex shader cannot clip — clipping makes new vertices, and only
     * the fixed-function stage between the two shaders can do that. It
     * will do it for free, against -w <= z <= w, if we hand it clip
     * coordinates that are honest for points behind the eye. So:
     *
     *   - x and y are written WITHOUT the divide. Expanding ndc*depth by
     *     hand cancels the 1/depth, leaving a linear function of `rel`
     *     that is exactly the old value wherever the old value existed and
     *     is still finite where it did not. Nothing about the on-screen
     *     picture changes; the arithmetic is the same arithmetic.
     *   - z = depth - 2*uNear, w = depth. Then z >= -w is depth >= uNear:
     *     a real near plane at 10 cm, cut by the rasterizer, with the new
     *     corner vertices it needs. z <= w is always true, so there is
     *     still no far plane, which was the good half of the old comment.
     *
     * w = depth as before, so the varyings still interpolate with the
     * perspective divide, and depth is still written per fragment, so z
     * here is a clip test and nothing else. */
    '  float depth = dot(rel, uFwd);',
    '  vec2 c2 = uCenterPx * 2.0 / uViewportPx;',
    '  vec2 axis = vec2(dot(rel, uRight), dot(rel, uUp));',
    '  vec2 span = axis * (2.0 * uFlen) / uViewportPx;',
    '  vec2 clipXY = vec2((c2.x - 1.0) * depth + span.x,',
    '                     (1.0 - c2.y) * depth + span.y);',
    '  gl_Position = vec4(clipXY, depth - 2.0 * uNear, depth);',
    '}'
  ].join('\n');

  /* ---- A STATION'S SURFACE, PER PIXEL (2026-11-10) -------------------------
   * Astra: "texture the interior of the space ports, to make them feel more
   * alive, as well as the exterior", and of the two ways offered, "Option 1
   * is the right start; I can always edit the textures later".
   *
   * Option 1 is this: detail worked out here from where a pixel is on the
   * model and which way its face looks, with no UVs and no images, because
   * the station art carries neither (glb2hulls keeps one colour a face) and
   * five of the models cannot be re-exported to get them. Everything is
   * laid out in metres in the model's own frame (vLoc), on the plane the
   * face is most nearly in (z is up in a station model), so a panel is the
   * same size on every station and stays put on the metal as you move.
   *
   *   - PLATING: panels, smaller and closer indoors, their seams drawn
   *     dark; each panel a shade lighter or darker than its neighbours.
   *   - WEAR: grime in blotches, and streaks running down the walls; scuffs
   *     on the decks. The fleet keeps hers clean.
   *   - RIVETS at the panel corners, indoors and close to.
   *   - DECKS indoors: a fine grating, and painted lane lines every few
   *     panels.
   *   - WINDOWS outside: rows of them on the walls, a few lit, warm or cool.
   *     On a town's buildings only (2026-12-24). They used to be on every
   *     outside wall a station had: her hull, her tanks, the cargo hung on
   *     her, and the doors a ship flies in by. Astra saw windows pop into
   *     existence on a station's opening doors when coming close (they fade
   *     in at a third of a metre a pixel, a few hundred metres off), and
   *     wants the small glowing window panels only where windows would
   *     logically be. A pattern that knows only a wall's
   *     slope cannot know what is behind it. The art does: her galleries,
   *     lounges, cabins and control rooms have windows modelled into them,
   *     seen at any distance, and those are the ones a station shows.
   *   - LIFE indoors: status lamps on the walls, some steady, some blinking
   *     on the station's own clock.
   *
   * Seeded per station (uSurf.y, from her id), so a station looks the same
   * every visit and two stations of one model do not look stamped out.
   * Every feature fades out once it is smaller than a couple of pixels, so
   * a station far off is the clean silhouette it was and nothing shimmers.
   * Self-lit faces (the art's own lamps and strips) are left alone.
   *
   * Room for her images later: each feature is its own term below, so a
   * tileable texture for one surface class can replace that term without
   * touching the rest. */
  var SURF_GLSL = [
    'uniform vec4 uSurf;',        // on (0/1, 2 a town's buildings), seed, style (0 civil, 1 outlaw, 2 fleet), up (0 z, 1 y)
    'uniform float uSurfT;',      // seconds, for the lamps that blink
    'uniform vec2 uSurfK;',       // 1 on a ship's hull or rooms; how far her plating is shrunk to her size
    'float sh1(vec2 p) {',
    '  p = fract(p * vec2(0.1031, 0.1030));',
    '  p += dot(p, p.yx + 33.33);',
    '  return fract((p.x + p.y) * p.x);',
    '}',
    'float vnoise(vec2 p) {',
    '  vec2 i = floor(p), f = fract(p);',
    '  vec2 u = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(sh1(i), sh1(i + vec2(1.0, 0.0)), u.x),',
    '             mix(sh1(i + vec2(0.0, 1.0)), sh1(i + vec2(1.0, 1.0)), u.x), u.y);',
    '}',
    /* How much of a line of half-width w (m) covers a pixel d m from it,
     * smoothed over the pixel's own footprint fw (m). */
    'float lineAA(float d, float w, float fw) { return 1.0 - smoothstep(w - fw, w + fw, d); }',
    /* A HEX GRID, flat-to-flat 1 across: xy is where p is in its hex (from
     * the centre), zw which hex. hexR is 0.5 on the hex's edge. */
    'vec4 hexCell(vec2 p) {',
    '  const vec2 s = vec2(1.0, 1.7320508);',
    '  vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;',
    '  vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);',
    '  return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hc.xy) : vec4(h.zw, hc.zw + 0.5);',
    '}',
    'float hexR(vec2 h) { h = abs(h); return max(dot(h, vec2(0.5, 0.8660254)), h.x); }',
    /* `p` metres in the model frame, `n` its face normal turned to the eye,
     * `ind` indoors 0..1. Changes `base` in place and returns light the
     * surface gives off (windows, lamps). */
    'vec3 surfDetail(vec3 p, vec3 n, float ind, float seed, float style, float t, float ship, float town, inout vec3 base) {',
    '  vec3 em = vec3(0.0);',
    '  vec3 an = abs(n);',
    '  vec2 uv; float isFloor = 0.0, isWall = 0.0;',
    '  if (an.z >= an.x && an.z >= an.y) { uv = p.xy; isFloor = n.z > 0.0 ? 1.0 : 0.0; }',
    '  else if (an.x >= an.y) { uv = vec2(p.y, p.z); isWall = 1.0; }',
    '  else { uv = vec2(p.x, p.z); isWall = 1.0; }',
    '  float fw = max(length(fwidth(uv)), 1e-4);',        // metres a pixel
    /* PLATING: big modules, each split by its own hash into 1 to 3 plates
     * a side, so the metal reads as plating and not as tiles. A module's
     * joint is heavier than a plate's seam, and both go once they would be
     * fewer than a dozen pixels apart. */
    '  vec2 S = mix(vec2(8.0, 5.0), vec2(2.6, 1.8), ind);',
    '  if (isWall < 0.5) S = mix(vec2(9.0), vec2(2.2), ind);',
    '  vec2 B = S * 3.0;',
    '  vec2 qb = uv / B, cb = floor(qb), fb = fract(qb);',
    '  float hb = sh1(cb + seed * 0.37);',
    '  vec2 div = vec2(1.0 + floor(hb * 3.0), 1.0 + floor(fract(hb * 7.13) * 3.0));',
    /* A hull is all plates: never a whole module in one. */
    '  if (ship > 0.5) div = vec2(2.0 + floor(hb * 2.0), 2.0 + floor(fract(hb * 7.13) * 2.0));',
    '  vec2 Ss = B / div;',
    '  vec2 qs = fb * div, cs = floor(qs), f = fract(qs);',
    '  vec2 cell = cb * 4.0 + cs;',
    '  vec2 dE = min(f, 1.0 - f) * Ss, dB = min(fb, 1.0 - fb) * B;',
    '  float vSub = 1.0 - smoothstep(0.05, 0.12, fw / min(Ss.x, Ss.y));',
    '  float vBig = 1.0 - smoothstep(0.03, 0.08, fw / min(B.x, B.y));',
    '  float sw = mix(0.08, 0.03, ind);',
    /* Seams heavier indoors, where the halls are dim and a quarter off a
     * dark wall is nothing to see. */
    '  float seam = max(max(lineAA(dE.x, sw, fw), lineAA(dE.y, sw, fw)) * mix(0.26, 0.42, ind) * vSub,',
    '                   max(lineAA(dB.x, sw * 1.8, fw), lineAA(dB.y, sw * 1.8, fw)) * mix(0.45, 0.6, ind) * vBig);',
    /* And a lit lip on the upper side of each plate's lower seam, as a
     * plate's edge stood proud catches the light: it is what makes the
     * plating read in a dim hall. */
    '  float lip = isWall * ind * vSub * lineAA(abs(f.y * Ss.y - sw * 2.6), sw * 0.8, fw);',
    '  float h = sh1(cell + seed), h2 = sh1(cell * 1.7 + seed + 19.1);',
    /* Each plate a shade off its neighbours, and now and then one replaced
     * and a clear shade lighter or darker than the rest. */
    '  float tone = 1.0 + (h - 0.5) * mix(0.10, 0.08, ind) * vSub;',
    '  if (h2 > 0.94) tone *= mix(1.0, (h > 0.5 ? 1.13 : 0.87), vSub);',
    /* A hull is painted light and seen close: her seams and plate shades
     * a half again as strong, or the plating is lost in the paint. */
    '  if (ship > 0.5 && ind < 0.5) { seam = min(1.0, seam * 1.6); tone = 1.0 + (tone - 1.0) * 1.6; }',
    /* WEAR, in blotches and in streaks down the walls, faded once it is
     * finer than the pixels showing it */
    '  float gVis = 1.0 - smoothstep(0.6, 2.5, fw);',
    '  float g = vnoise(uv * 0.11 + seed) * 0.6 + vnoise(uv * 0.37 - seed) * 0.4;',
    '  float streak = isWall * vnoise(vec2(uv.x * 0.9, uv.y * 0.06) + seed * 1.7);',
    '  float grime = (smoothstep(0.48, 0.95, g) * 0.20 + smoothstep(0.58, 1.0, streak) * 0.14) * gVis;',
    '  if (isFloor > 0.5) grime += ind * 0.07 * vnoise(uv * 1.7 + seed) * vSub;',
    '  if (style > 1.5) grime *= 0.35;',
    '  float panelVis = vSub;',
    /* HEX DECK PLATES on the Syndicate's docks (Astra, 2026-11-10:
     * "hexagonal deck plates on syndicate stations"). Every deck that faces
     * up, inside and out, is laid in hexes instead of the rectangular
     * plates: each its own shade, the odd one replaced, a raised rim just
     * inside its edge and a bolt at its centre close to. Walls and
     * ceilings keep the plating. */
    '  float hexOn = (style > 0.5 && style < 1.5 && isFloor > 0.5 && ship < 0.5) ? 1.0 : 0.0;',
    '  float HS = mix(4.5, 1.5, ind);',                  // flat to flat, m
    '  vec4 hx = hexCell(uv / HS);',
    '  if (hexOn > 0.5) {',
    '    float vHex = 1.0 - smoothstep(0.05, 0.12, fw / HS);',
    '    float dH = (0.5 - hexR(hx.xy)) * HS;',          // m to the plate's edge
    '    seam = lineAA(dH, sw * 1.3, fw) * 0.45 * vHex;',
    '    float hh = sh1(hx.zw + seed), hh2 = sh1(hx.zw * 1.9 + seed + 7.3);',
    '    tone = 1.0 + (hh - 0.5) * 0.12 * vHex;',
    '    if (hh2 > 0.92) tone *= mix(1.0, hh > 0.5 ? 1.14 : 0.85, vHex);',
    '    float rimVis = 1.0 - smoothstep(0.01, 0.03, fw);',
    '    tone *= 1.0 + 0.10 * rimVis * lineAA(abs(dH - sw * 3.0), sw * 0.7, fw);',
    '    panelVis = vHex;',
    '  }',
    /* ARMOUR on the Navy's hulls (Astra, 2026-11-10: "Navy stations should
     * have armor plates on the exterior, and this should be textured").
     * Outside, every face is heavy plate in place of the light plating:
     * big plates laid in staggered courses, dark joints between them, a
     * chamfer round each that catches the light from above and falls into
     * shade below, a row of bolts a hand inside every edge, and cast-steel
     * mottle in the metal itself. Now and then a plate is newer than its
     * neighbours and a shade darker. Her halls inside are as they were. */
    '  float armOn = (style > 1.5 && ind < 0.5) ? 1.0 : 0.0;',
    '  float boltA = 0.0;',
    '  if (armOn > 0.5) {',
    '    vec2 A = isWall > 0.5 ? vec2(14.0, 7.0) : vec2(12.0);',
    '    vec2 qa = uv / A;',
    '    qa.x += 0.5 * mod(floor(qa.y), 2.0);',          // staggered courses
    '    vec2 ca = floor(qa), fa = fract(qa);',
    '    vec2 dA = min(fa, 1.0 - fa) * A;',
    '    float dMin = min(dA.x, dA.y);',
    '    float aVis = 1.0 - smoothstep(0.02, 0.06, fw / min(A.x, A.y));',
    /* The joint kept about a pixel wide out to where the plates go, so
     * the courses still read at 600 m, where 28 cm is under a pixel. */
    '    seam = lineAA(dMin, max(0.14, fw * 0.75), fw) * 0.60 * aVis;',
    '    float bevVis = 1.0 - smoothstep(0.15, 0.40, fw);',
    '    float bev = (1.0 - smoothstep(0.5 - fw, 0.5 + fw, dMin)) * bevVis;',
    /* Which way the chamfer faces: the top edge lit, the bottom in shade,
     * the sides between. On a deck "up" is the course direction. */
    '    float side = dA.y < dA.x ? (fa.y > 0.5 ? 1.0 : -1.0) : (fa.x > 0.5 ? 0.45 : -0.45);',
    '    float ah = sh1(ca + seed * 0.61), ah2 = sh1(ca * 2.3 + seed + 3.7);',
    '    tone = (1.0 + (ah - 0.5) * 0.09 * aVis) * (1.0 + side * 0.15 * bev);',
    '    if (ah2 > 0.93) tone *= mix(1.0, 0.86, aVis);',
    '    float mot = vnoise(uv * 1.9 + seed) * 0.5 + vnoise(uv * 5.3 - seed) * 0.5;',
    '    tone *= 1.0 + (mot - 0.5) * 0.09 * (1.0 - smoothstep(0.05, 0.30, fw));',
    '    float bVis = 1.0 - smoothstep(0.03, 0.08, fw);',
    '    if (bVis > 0.0) {',
    '      vec2 am = fa * A;',
    '      float bx = lineAA(abs(dA.x - 0.3), 0.08, fw) * lineAA(abs(fract(am.y) - 0.5), 0.08, fw);',
    '      float by = lineAA(abs(dA.y - 0.3), 0.08, fw) * lineAA(abs(fract(am.x) - 0.5), 0.08, fw);',
    '      boltA = max(bx, by) * bVis;',
    '    }',
    '    panelVis = aVis;',
    '  }',
    '  float mult = tone * (1.0 - grime) * (1.0 - seam) * (1.0 - boltA * 0.35) * (1.0 + 0.30 * lip * (1.0 - hexOn));',
    /* A HULL'S OWN DETAIL, outside (ships only): now and then a plate is
     * an access hatch, its outline inset from the plate's seams, and more
     * rarely a vent, a grille of slots across it. */
    '  if (ship > 0.5 && ind < 0.5 && armOn < 0.5) {',
    '    float hh3 = sh1(cell * 2.9 + seed + 41.0);',
    '    float inset = min(Ss.x, Ss.y) * 0.16;',
    '    float dIn = min(dE.x, dE.y);',
    '    if (hh3 < 0.14) mult *= 1.0 - 0.35 * lineAA(abs(dIn - inset), sw * 0.7, fw) * vSub;',
    '    else if (hh3 < 0.18 && dIn > inset) {',
    '      float sl = fract(f.x * Ss.x / 0.22);',
    '      mult *= 1.0 - 0.45 * lineAA(abs(sl - 0.5) * 0.22, 0.045, fw) * vSub;',
    '    }',
    '  }',
    /* RIVETS at the plate corners, indoors and close */
    '  float rivVis = ind * (1.0 - smoothstep(0.015, 0.05, fw));',
    '  if (rivVis > 0.0) {',
    '    float rr = hexOn > 0.5 ? length(hx.xy) * HS : length(dE - vec2(0.18));',
    '    mult *= 1.0 - 0.30 * rivVis * lineAA(rr, hexOn > 0.5 ? 0.06 : 0.04, fw);',
    '  }',
    /* DECKS (the grating is the rectangular decks' own; hex plates are
     * solid) */
    '  if (isFloor > 0.5 && ind > 0.5) {',
    '    float gv = (1.0 - hexOn) * (1.0 - smoothstep(0.02, 0.08, fw));',
    '    vec2 gq = fract(uv / 0.6) * 0.6, gd = min(gq, 0.6 - gq);',
    '    mult *= 1.0 - 0.22 * gv * max(lineAA(gd.x, 0.02, fw), lineAA(gd.y, 0.02, fw));',
    '    float lane = step(3.5, mod(cb.x + floor(seed), 4.0)) * lineAA(abs(fb.x - 0.5) * B.x, 0.16, fw);',
    '    vec3 paint = style > 0.5 && style < 1.5 ? vec3(0.78, 0.12, 0.10) : vec3(0.86, 0.66, 0.14);',
    '    base = mix(base, paint, lane * 0.55 * panelVis);',
    '  }',
    '  base *= mult;',
    /* WINDOWS, outside, in every third row of panels: a town's buildings
     * (GL.setSurface `town`), never a station or a door */
    '  if (town > 0.5 && ind < 0.5 && isWall > 0.5 && ship < 0.5) {',
    '    float winVis = 1.0 - smoothstep(0.12, 0.35, fw);',
    '    if (winVis > 0.0 && mod(floor(uv.y / S.y), 3.0) == 1.0 && hb > 0.25) {',
    '      vec2 wq = uv / vec2(1.6, 1.1), wc = floor(wq), wf = fract(wq);',
    '      float inWin = step(0.15, wf.x) * step(wf.x, 0.85) * step(0.22, wf.y) * step(wf.y, 0.78);',
    '      float dens = style > 1.5 ? 0.22 : (style > 0.5 ? 0.08 : 0.16);',
    '      float lit = step(sh1(wc + seed * 3.1), dens);',
    '      vec3 wc1 = style > 0.5 && style < 1.5 ? vec3(1.0, 0.45, 0.25)',
    '               : (sh1(wc + 7.7) < 0.5 ? vec3(1.0, 0.82, 0.55) : vec3(0.65, 0.85, 1.0));',
    '      base = mix(base, base * 0.35, inWin * winVis);',
    '      em += wc1 * 0.95 * lit * inWin * winVis;',
    '    }',
    '  }',
    /* TRIM LIGHT, indoors: now and then a module's lower joint carries a
     * strip of light along it, cyan or amber (the Syndicate's red), the
     * neon the halls are dressed in. */
    '  if (ind > 0.5 && isWall > 0.5 && vBig > 0.0) {',
    '    float hs = sh1(cb * 1.31 + seed * 2.9);',
    '    if (hs < 0.16) {',
    '      float strip = lineAA(abs(fb.y * B.y - 0.35), 0.06, fw) * vBig;',
    '      vec3 sc = style > 0.5 && style < 1.5 ? vec3(1.0, 0.18, 0.12) : (hs < 0.08 ? vec3(0.25, 0.85, 1.0) : vec3(1.0, 0.62, 0.22));',
    '      em += sc * 0.9 * strip;',
    '    }',
    '  }',
    /* STATUS LAMPS, indoors on the walls: a few to a hall, big enough to
     * be seen across it */
    '  if (ind > 0.5 && isWall > 0.5) {',
    '    float lv = 1.0 - smoothstep(0.08, 0.25, fw);',
    '    if (lv > 0.0 && h2 < 0.09) {',
    '      vec2 lp = vec2(0.82, 0.86) * Ss;',
    '      float led = lineAA(length(f * Ss - lp), 0.12, fw);',
    '      float k = sh1(cell + seed * 5.3);',
    '      vec3 lc = style > 0.5 && style < 1.5 ? vec3(1.0, 0.15, 0.1)',
    '              : (k < 0.5 ? vec3(0.25, 1.0, 0.45) : (k < 0.8 ? vec3(1.0, 0.72, 0.2) : vec3(1.0, 0.22, 0.18)));',
    '      float blink = k > 0.6 ? step(0.5, fract(t * (0.5 + k) + h)) : 1.0;',
    '      em += lc * 1.3 * led * lv * blink;',
    '    }',
    '  }',
    '  return em;',
    '}',
    /* A SELF-LIT FACE that is a floor or a ceiling panel (the art lights its
     * hangar decks and ceilings with great lit slabs) keeps its light but
     * shows its module joints and a plate's shade, so a lit deck reads as a
     * deck. Small lamps are left as they are: their joints fall outside. */
    'vec3 surfLit(vec3 p, vec3 n, float ind, float seed, float style, vec3 col) {',
    '  vec3 an = abs(n);',
    '  if (!(an.z >= an.x && an.z >= an.y)) return col;',
    '  vec2 uv = p.xy;',
    '  float fw = max(length(fwidth(uv)), 1e-4);',
    /* A Syndicate deck's lit slabs carry on the hexes of the deck round
     * them, on the same grid, so the light sits in the plates. */
    '  if (style > 0.5 && style < 1.5 && n.z > 0.0) {',
    '    float HS = mix(4.5, 1.5, ind);',
    '    vec4 hx = hexCell(uv / HS);',
    '    float vHex = 1.0 - smoothstep(0.05, 0.12, fw / HS);',
    '    float dH = (0.5 - hexR(hx.xy)) * HS;',
    '    float seamH = lineAA(dH, mix(0.08, 0.03, ind) * 1.3, fw) * 0.45 * vHex;',
    '    float toneH = 1.0 + (sh1(hx.zw + seed) - 0.5) * 0.10 * vHex;',
    '    return col * toneH * (1.0 - seamH);',
    '  }',
    '  vec2 B = mix(vec2(27.0), vec2(6.6), ind);',
    '  vec2 qb = uv / B, cb = floor(qb), fb = fract(qb);',
    '  vec2 dB = min(fb, 1.0 - fb) * B;',
    '  float vBig = 1.0 - smoothstep(0.03, 0.08, fw / min(B.x, B.y));',
    '  float seam = max(lineAA(dB.x, 0.06, fw), lineAA(dB.y, 0.06, fw)) * 0.5 * vBig;',
    '  float tone = 1.0 + (sh1(cb + seed) - 0.5) * 0.10 * vBig;',
    '  return col * tone * (1.0 - seam);',
    '}',
    /* MATERIALS, for the decks walked on foot (2026-11-10). Astra: the
     * finish is for "the general station interior decoration, with the
     * billboards and whatnot. Everything from disembarking from the ship
     * onward." The dressing (dressing.js) builds every prop from named
     * palettes - wood, vinyl, metal, rust, pipe, brass - and walk.js passes
     * which one each face is (aMat; the codes are walk.js SURF_MAT) and
     * where on its own quad each pixel is, in metres (aQuad: u, v, width,
     * height), so a plank's grain runs along the plank and a booth's
     * buttons sit square on it. Every term fades by the pixel's own size
     * in metres, finest first, as the plating does.
     *   1 tile       composite floor tiles, grout, scuffs in the walkways
     *   2 wood       planks, grain and rings, staggered butt joints, worn edges
     *   3 woodfloor  the same, wider and longer, scuffed underfoot
     *   4 vinyl      tufted upholstery: diamond creases, buttons, piping
     *   5 paint      painted metal: stamped ribs, chips to bare metal at the
     *                edges, scratches
     *   6 rust       mottle at three scales, and pitting
     *   7 pipe       clamp bands, streaks along it
     *   8 brass      brushed along its length, polished edges, tarnish
     *   9 board      a sign or ad board: bezel lit along its top, screws in
     *                its corners, scanlines and a dark screen's faint glow
     *  10 cloth      a banner: folds and weave
     *  11 plain      nothing (glass, bottles)
     *  12 laminate   smooth panels, fine seams (the Navy's "wood")
     * `gr` is how much grime the livery keeps: the fleet is clean. */
    'vec3 surfMat(float mat, vec4 q, float seed, float style, inout vec3 base) {',
    '  vec3 em = vec3(0.0);',
    '  int mi = int(mat + 0.5);',
    '  vec2 uv = q.xy; float W = q.z, H = q.w;',
    '  float fw = max(length(fwidth(uv)), 1e-5);',
    '  float edge = min(min(uv.x, W - uv.x), min(uv.y, H - uv.y));',
    '  float along = W >= H ? uv.x : uv.y, across = W >= H ? uv.y : uv.x;',
    '  float fine = 1.0 - smoothstep(0.003, 0.012, fw);',
    '  float mid = 1.0 - smoothstep(0.02, 0.08, fw);',
    '  float gr = style > 1.5 ? 0.3 : (style > 0.5 ? 1.0 : 0.8);',
    '  float m = 1.0;',
    '  if (mi == 1) {',
    '    vec2 tq = uv / 0.8, tc = floor(tq), tf = fract(tq);',
    '    vec2 td = min(tf, 1.0 - tf) * 0.8;',
    '    float grout = lineAA(min(td.x, td.y), 0.006, fw) * mid;',
    '    m *= (1.0 + (sh1(tc + seed) - 0.5) * 0.10 * mid) * (1.0 - 0.35 * grout);',
    '    m *= 1.0 - 0.12 * gr * smoothstep(0.55, 1.0, vnoise(uv * 0.7 + seed));',
    '    m *= 1.0 + 0.05 * (vnoise(uv * 9.0) - 0.5) * fine;',
    '  } else if (mi == 2 || mi == 3) {',
    '    float pw = mi == 3 ? 0.16 : 0.12, plen = mi == 3 ? 2.4 : 1.6;',
    '    float pk = floor(across / pw), pf = fract(across / pw);',
    '    float ph = sh1(vec2(pk, seed));',
    '    float aq = (along + ph * plen) / plen;',
    '    float id = sh1(vec2(pk, floor(aq)) + seed * 1.3), af = fract(aq);',
    '    float joint = max(lineAA(min(pf, 1.0 - pf) * pw, 0.002, fw), lineAA(min(af, 1.0 - af) * plen, 0.002, fw)) * mid;',
    '    float grain = vnoise(vec2(along * 1.2 + id * 37.0, across * 60.0));',
    '    float ring = 0.5 + 0.5 * sin(across * 90.0 + vnoise(vec2(along * 0.9, across * 8.0) + id * 11.0) * 9.0);',
    '    m *= mix(1.0, mix(0.92, 1.08, grain), mix(0.4, 1.0, fine)) * mix(1.0, 0.9 + 0.2 * ring, fine);',
    '    m *= (1.0 + (id - 0.5) * 0.16 * mid) * (1.0 - 0.45 * joint);',
    '    if (mi == 2) m *= 1.0 + 0.12 * (1.0 - smoothstep(0.0, 0.015, edge)) * mid;',
    '    else m *= 1.0 - 0.14 * gr * smoothstep(0.5, 1.0, vnoise(uv * 0.6 + seed));',
    '  } else if (mi == 4) {',
    '    vec2 d = vec2(uv.x + uv.y, uv.x - uv.y) / 0.22;',
    '    vec2 df = fract(d) - 0.5;',
    '    float crease = lineAA(min(abs(df.x), abs(df.y)) * 0.155, 0.004, fw) * mid;',
    '    float button = lineAA(length(0.5 - abs(df)) * 0.155, 0.012, fw) * mid;',
    '    float puff = 1.0 - 0.6 * dot(df, df);',
    '    m *= mix(1.0, 0.85 + 0.25 * puff, mid) * (1.0 - 0.35 * crease) * (1.0 - 0.45 * button);',
    '    m *= 1.0 + 0.06 * (vnoise(uv * 40.0) - 0.5) * fine;',
    '    m *= 1.0 + 0.15 * (1.0 - smoothstep(0.0, 0.02, edge)) * mid;',
    '  } else if (mi == 5) {',
    '    float rf = fract(along / 0.45);',
    '    float rib = lineAA(min(rf, 1.0 - rf) * 0.45, 0.012, fw) * mid * step(1.2, max(W, H));',
    '    float chipN = vnoise(uv * 14.0 + seed) * 0.6 + vnoise(uv * 41.0 - seed) * 0.4;',
    /* Chipped along the edges only: on a thin face (a table leg) every
     * pixel is near an edge, so the band narrows with the face. */
    '    float cb = min(0.07, 0.18 * min(W, H));',
    '    float chip = step(0.66, chipN) * (1.0 - smoothstep(cb * 0.3, cb, edge)) * mid * gr * step(0.08, min(W, H));',
    '    base = mix(base, vec3(0.55, 0.56, 0.58), chip * 0.8);',
    '    float scr = smoothstep(0.85, 1.0, vnoise(vec2(along * 3.0, across * 45.0) + seed)) * fine;',
    '    m *= (1.0 - 0.18 * rib) * (1.0 + 0.10 * scr) * (1.0 - 0.12 * gr * smoothstep(0.5, 1.0, vnoise(uv * 1.1 + seed)));',
    '  } else if (mi == 6) {',
    '    float r2 = vnoise(uv * 11.0 - seed);',
    '    float r = vnoise(uv * 3.0 + seed) * 0.55 + r2 * 0.3 + vnoise(uv * 37.0) * 0.15 * mix(0.3, 1.0, fine);',
    '    base = mix(base * vec3(0.75, 0.62, 0.55), base * vec3(1.35, 1.05, 0.8), r);',
    '    m *= 1.0 - 0.25 * step(0.82, r2) * mid;',
    '  } else if (mi == 7) {',
    '    float band = lineAA(abs(fract(along / 1.4) - 0.5) * 1.4, 0.035, fw) * mid;',
    '    m *= (1.0 + 0.25 * band) * (1.0 + 0.08 * (vnoise(vec2(along * 2.0, across * 20.0)) - 0.5));',
    '    m *= 1.0 - 0.15 * gr * smoothstep(0.6, 1.0, vnoise(vec2(along * 0.8, across * 3.0) + seed));',
    '  } else if (mi == 8) {',
    '    float br = vnoise(vec2(along * 4.0, across * 120.0));',
    '    m *= mix(1.0, 0.9 + 0.2 * br, mix(0.3, 1.0, fine)) * (1.0 + 0.2 * (1.0 - smoothstep(0.0, 0.03, edge)) * mid);',
    '    m *= 1.0 - 0.2 * smoothstep(0.55, 1.0, vnoise(uv * 4.0 + seed));',
    '  } else if (mi == 9) {',
    '    float inF = smoothstep(0.05 - fw, 0.05 + fw, edge);',
    '    float isTop = step(H - uv.y, edge + 1e-4), isBot = step(uv.y, edge + 1e-4);',
    '    vec3 frame = vec3(0.20, 0.21, 0.23) * (1.0 + 0.4 * isTop - 0.3 * isBot);',
    '    base = mix(base, frame, (1.0 - inF) * mid);',
    '    float scan = lineAA(abs(fract(uv.y / 0.008) - 0.5) * 0.008, 0.0015, fw) * fine;',
    '    float vig = smoothstep(0.0, 0.35, edge);',
    '    m *= (1.0 - 0.25 * scan * inF) * mix(1.0, mix(0.75, 1.0, vig), inF);',
    '    vec2 sc = vec2(min(uv.x, W - uv.x), min(uv.y, H - uv.y));',
    '    m *= 1.0 - 0.5 * lineAA(length(sc - vec2(0.025)), 0.008, fw) * fine;',
    '    em += vec3(0.010, 0.014, 0.020) * inF * vig * (1.0 - 0.5 * scan);',
    '  } else if (mi == 10) {',
    '    float fold = sin(uv.x * 9.0 + vnoise(vec2(uv.x * 2.0, uv.y * 0.5) + seed) * 3.0);',
    '    float wv = sin(uv.x * 1570.0) * sin(uv.y * 1570.0) * (1.0 - smoothstep(0.0008, 0.002, fw));',
    '    m *= (1.0 + 0.12 * fold * mid) * (1.0 + 0.05 * wv);',
    '  } else if (mi == 12) {',
    '    float lf = fract(along / 1.2);',
    '    m *= (1.0 - 0.3 * lineAA(min(lf, 1.0 - lf) * 1.2, 0.0015, fw) * mid) * (1.0 + 0.04 * (vnoise(uv * 2.0 + seed) - 0.5));',
    '  }',
    '  base *= m;',
    '  return em;',
    '}',
    /* CREW STATIONS (2026-12-24). Astra, of the consoles aboard: "both very
     * low quality in their textures ... These should have proper textures
     * for the room and the console." Each was a grey box with two flat lit
     * blocks on it. The same idea as surfMat, for what a console is made of:
     * consolekit.js says which material each face is (aMat, from 20 up) and
     * where on its own quad each pixel is, in metres, and it is drawn here,
     * with no image files. A screen's face colour is its INK; what it shows
     * moves on the wall clock, slowly, and is a picture of an instrument,
     * not a reading: the readings are in the window E opens.
     *  20 panel     console sheet: brushed, a bevel, seams, screws, wear
     *  21 keys      banks of keycaps, a few lit
     *  22 scope     a round scope: rings, a sweep, contacts
     *  23 plot      traces on a graticule
     *  24 table     rows of text and bars
     *  25 terrain   a survey map: contours, a scan line, sites
     *  26 sight     a gun sight: reticle, ladder, a bracket
     *  27 dials     round gauges, needles
     *  28 pad       a padded seat: channels, piping, a sheen of use
     *  29 grille    slots
     *  30 mat       studded rubber underfoot
     *  31 quilt     a wall's sound-proofing: stitched squares, a rail
     *  32 spectrum  bars of an emission spectrum
     * The fraction of the code is the face's own variation, so two scopes
     * side by side are not one scope twice (flat, so it cannot flicker).
     * Every fine term fades by the pixel's own size in metres, as the rest
     * of this file's do, so a console across a deck does not shimmer. */
    'float ckRow(vec2 p, vec2 cell, float fill, float s) {',        // words: runs of blocks along rows
    '  vec2 c = floor(p / cell), f = fract(p / cell);',
    '  float w = step(sh1(vec2(floor(c.x / 5.0), c.y) + s), fill) * step(0.12, sh1(c + s * 1.7));',
    '  return w * step(0.18, f.x) * step(f.x, 0.88) * step(0.28, f.y) * step(f.y, 0.78);',
    '}',
    'vec3 consMat(float mat, vec4 q, float seed, float style, float t, inout vec3 base) {',
    '  vec3 em = vec3(0.0);',
    '  int mi = int(mat + 0.5);',
    /* To the millimetre: these are the same at every corner, but a varying
     * comes back from the rasteriser a hair either side, and a face whose
     * width is just on the edge of fitting four gauges speckled between
     * three and four, pixel by pixel. */
    '  vec2 uv = q.xy; float W = floor(q.z * 1000.0 + 0.37) * 0.001, H = floor(q.w * 1000.0 + 0.37) * 0.001;',
    '  float fw = max(length(fwidth(uv)), 1e-5);',
    '  float edge = min(min(uv.x, W - uv.x), min(uv.y, H - uv.y));',
    '  float fine = 1.0 - smoothstep(0.0025, 0.009, fw);',
    '  float mid = 1.0 - smoothstep(0.012, 0.05, fw);',
    '  float gr = style > 1.5 ? 0.35 : (style > 0.5 ? 1.0 : 0.8);',
    '  if (mi == 20) {',
    '    float brush = vnoise(vec2(uv.x * 6.0 + seed, uv.y * 320.0));',
    '    float bev = 1.0 - smoothstep(0.0, 0.007, edge);',
    '    vec2 sp = vec2(max(W / max(1.0, floor(W / 0.34 + 0.5)), 0.05), max(H / max(1.0, floor(H / 0.30 + 0.5)), 0.05));',
    '    vec2 sf = fract(uv / sp), sd = min(sf, 1.0 - sf) * sp;',
    '    float seam = lineAA(min(sd.x, sd.y), 0.0022, fw) * mid * step(0.012, edge);',
    '    vec2 sc = abs(vec2(min(uv.x, W - uv.x), min(uv.y, H - uv.y)) - vec2(0.022));',
    '    float screw = lineAA(length(sc), 0.0055, fw) * fine * step(0.10, min(W, H));',
    '    float slot = lineAA(abs(sc.x - sc.y), 0.0012, fw) * screw;',
    '    float wear = smoothstep(0.62, 0.9, vnoise(uv * 18.0 + seed)) * (1.0 - smoothstep(0.0, 0.03, edge)) * mid * gr;',
    '    base *= mix(1.0, 0.93 + 0.14 * brush, fine) * (1.0 + 0.55 * bev * mid) * (1.0 - 0.55 * seam);',
    '    base = mix(base, vec3(0.52, 0.55, 0.58), wear * 0.55);',
    '    base = mix(base, base * 1.7 + 0.03, screw * 0.8); base *= 1.0 - 0.7 * slot;',
    '    base *= 1.0 - 0.18 * gr * smoothstep(0.45, 1.0, vnoise(uv * 2.6 + seed * 1.3));',
    '    return em;',
    '  }',
    '  if (mi == 28) {',
    '    float cw = 0.055, cf = fract(uv.y / cw), puff = 1.0 - pow(abs(cf - 0.5) * 2.0, 3.0);',
    '    float bolster = smoothstep(0.045, 0.06, min(uv.x, W - uv.x));',
    '    float pipe = lineAA(abs(min(uv.x, W - uv.x) - 0.05), 0.004, fw) * mid;',
    '    float stitch = lineAA(abs(min(uv.x, W - uv.x) - 0.062), 0.0012, fw) * step(0.45, fract(uv.y / 0.009)) * fine;',
    '    base *= mix(1.0, 0.68 + 0.42 * puff, mid * bolster) * (1.0 + 0.10 * (vnoise(uv * 60.0) - 0.5) * fine);',
    '    base *= 1.0 + 0.35 * pipe; base += vec3(0.16) * stitch;',
    '    base *= 1.0 + 0.18 * gr * smoothstep(0.35, 0.75, vnoise(uv * 5.0 + seed)) * mid;',
    '    return em;',
    '  }',
    '  if (mi == 29) {',
    '    float sl = abs(fract(uv.y / 0.016) - 0.5) * 0.016;',
    '    float in1 = step(0.012, edge);',
    '    base *= 1.0 - 0.75 * lineAA(sl, 0.0045, fw) * in1 * mid - 0.38 * in1 * (1.0 - mid);',
    '    return em;',
    '  }',
    '  if (mi == 30) {',
    '    vec2 g = uv / 0.045; g.x += 0.5 * mod(floor(g.y), 2.0); vec2 gf = fract(g) - 0.5;',
    '    float stud = lineAA(length(gf) * 0.045, 0.012, fw) * mid;',
    '    float hi = lineAA(length(gf + vec2(0.07, -0.09)) * 0.045, 0.006, fw) * fine;',
    '    base *= (1.0 + 0.45 * stud) * (1.0 + 0.35 * hi) * (1.0 - 0.3 * gr * smoothstep(0.4, 0.95, vnoise(uv * 1.7 + seed)));',
    '    base *= 1.0 - 0.45 * lineAA(abs(edge - 0.03), 0.004, fw) * mid;',
    '    return em;',
    '  }',
    '  if (mi == 31) {',
    '    vec2 n = max(vec2(1.0), floor(vec2(W, H) / 0.24 + 0.5)), cs = vec2(W, H) / n, cf = fract(uv / cs) - 0.5;',
    '    vec2 cd = (0.5 - abs(cf)) * cs;',
    '    float seam = lineAA(min(cd.x, cd.y), 0.004, fw) * mid;',
    '    float puff = (1.0 - 4.0 * cf.x * cf.x) * (1.0 - 4.0 * cf.y * cf.y);',
    '    float btn = lineAA(length(cf * cs), 0.007, fw) * mid;',
    '    float cid = sh1(floor(uv / cs) + seed);',
    '    base *= mix(1.0, 0.80 + 0.32 * sqrt(max(puff, 0.0)), mid) * (0.95 + 0.10 * cid) * (1.0 - 0.5 * seam) * (1.0 - 0.45 * btn);',
    '    base *= 1.0 + 0.10 * (vnoise(uv * 90.0) - 0.5) * fine;',
    '    base *= 1.0 - 0.15 * gr * smoothstep(0.5, 1.0, vnoise(uv * 1.3 + seed));',
    '    return em;',
    '  }',
    '  vec3 ink = base;',
    '  if (mi == 21) {',
    '    vec2 n = max(vec2(1.0), floor(vec2(W, H) / vec2(0.032, 0.026) + 0.5)), cs = vec2(W, H) / n;',
    '    vec2 id = floor(uv / cs), cf = (fract(uv / cs) - 0.5) * cs, d = abs(cf) - (cs * 0.5 - 0.0042);',
    '    float cap = 1.0 - smoothstep(-fw * 0.7, fw * 0.7, max(d.x, d.y));',
    '    float h1 = sh1(id + seed * 2.3), h2 = sh1(id * 1.7 + seed + 9.0);',
    '    float bank = step(0.16, sh1(vec2(floor(id.x / 4.0), id.y) + seed));',
    '    cap *= bank;',
    '    float top = smoothstep(-0.003, 0.002, cf.y);',
    '    float lit = step(h1, 0.17) * step(0.18, fract(t * (0.13 + 0.2 * h2) + h2));',
    '    float leg = lineAA(abs(cf.y), 0.0016, fw) * step(abs(cf.x), cs.x * (0.12 + 0.16 * h2)) * fine;',
    '    vec3 body = mix(vec3(0.17, 0.185, 0.20), vec3(0.24, 0.25, 0.26), step(0.8, h2)) * (0.85 + 0.35 * top);',
    '    base = mix(vec3(0.028, 0.032, 0.038), body, cap);',
    '    base = mix(base, vec3(0.62), leg * cap * 0.7);',
    '    vec3 lc = h2 < 0.55 ? ink : (h2 < 0.85 ? vec3(1.0, 0.72, 0.28) : vec3(0.85, 0.92, 1.0));',
    '    em += lc * lit * cap * 0.55;',
    '    return em;',
    '  }',
    '  if (mi == 27) {',
    '    float n = max(1.0, floor(W / H + 0.3)); vec2 cs = vec2(W / n, H);',
    '    float id = floor(uv.x / cs.x); vec2 c = vec2(fract(uv.x / cs.x) - 0.5, uv.y / H - 0.5) * cs;',
    '    float R = min(cs.x, cs.y) * 0.44, r = length(c), a = atan(c.x, c.y);',
    '    float face = 1.0 - smoothstep(R - fw, R + fw, r), rim = lineAA(abs(r - R), 0.004, fw);',
    '    float tick = lineAA(abs(fract(a / 0.5236) - 0.5) * 0.5236 * r, 0.0011, fw) * step(R * 0.76, r) * step(r, R * 0.93) * step(abs(a), 2.4) * fine;',
    '    float na = -2.1 + 4.2 * (0.25 + 0.55 * sh1(vec2(id, seed)) + 0.05 * sin(t * (0.7 + id * 0.31) + id * 2.0));',
    '    vec2 nd = vec2(sin(na), cos(na)); float al = dot(c, nd);',
    '    float ndl = lineAA(abs(c.x * nd.y - c.y * nd.x), 0.0016, fw) * step(-R * 0.12, al) * step(al, R * 0.8);',
    '    base = mix(vec3(0.10, 0.115, 0.13), vec3(0.016, 0.02, 0.024), face); base = mix(base, vec3(0.42, 0.45, 0.48), rim * mid);',
    '    em += face * (ink * 0.55 * tick + ink * 0.10 * step(1.35, a) * step(R * 0.80, r) * step(r, R * 0.9) + vec3(1.0, 0.85, 0.6) * 0.75 * ndl);',
    '    return em;',
    '  }',
    /* The rest are screens: a bezel, dark glass, the picture in ink. */
    '  float bz = 0.011, inn = smoothstep(bz - fw, bz + fw, edge);',
    '  vec3 fr = vec3(0.055, 0.062, 0.070) * (1.0 + 0.9 * step(H - uv.y, edge + 1e-4));',
    '  vec2 p = uv - bz, S = vec2(W, H) - 2.0 * bz;',
    '  float g = 0.0, dimG = 0.0; vec3 alt = vec3(1.0, 0.74, 0.32); float ga = 0.0;',
    '  float lw = 0.0013 + fw * 0.35;',
    '  if (mi == 22) {',
    '    vec2 c = p - S * 0.5; float R = min(S.x, S.y) * 0.46, r = length(c), a = atan(c.y, c.x);',
    '    float inR = step(r, R);',
    '    dimG = max(max(lineAA(abs(r - R), lw, fw), lineAA(abs(r - R * 0.66), lw * 0.7, fw)), lineAA(abs(r - R * 0.33), lw * 0.7, fw));',
    '    dimG = max(dimG, max(lineAA(abs(c.x), lw * 0.6, fw), lineAA(abs(c.y), lw * 0.6, fw)) * inR);',
    '    float sw = fract((a + t * 0.9) / 6.28318);',
    '    g += pow(sw, 5.0) * 0.42 * inR;',
    '    for (int i = 0; i < 4; i++) {',
    '      float fi = float(i); vec2 b = vec2(sh1(vec2(fi, seed)) - 0.5, sh1(vec2(fi + 7.0, seed)) - 0.5) * 1.3 * R;',
    '      float ba = fract((atan(b.y, b.x) + t * 0.9) / 6.28318);',
    '      ga = max(ga, lineAA(length(c - b), 0.0045, fw) * (0.25 + 0.75 * ba) * inR);',
    '    }',
    '    float sideT = ckRow(p, vec2(0.007, 0.014), 0.8, seed) * step(S.x * 0.5 + R * 1.12, p.x) * fine;',
    '    float sideL = ckRow(p, vec2(0.007, 0.014), 0.7, seed + 3.0) * step(p.x, S.x * 0.5 - R * 1.12) * fine;',
    '    g += 0.55 * max(sideT, sideL);',
    '  } else if (mi == 23) {',
    '    vec2 gd = abs(fract(p / 0.04) - 0.5) * 0.04; dimG = lineAA(0.02 - max(gd.x, gd.y), lw * 0.5, fw) * 0.6;',
    '    float x = p.x + t * 0.03, h1 = S.y * 0.68, h2 = S.y * 0.32;',
    '    float y1 = h1 + S.y * 0.11 * (sin(x * 46.0 + seed) * 0.6 + sin(x * 113.0) * 0.4 * vnoise(vec2(x * 9.0, seed)));',
    '    float y2 = h2 + S.y * 0.16 * (vnoise(vec2(x * 21.0, seed + 4.0)) - 0.5) * 2.0;',
    '    g += lineAA(abs(p.y - y1), lw * 1.6, fw) + 0.18 * step(p.y, y1) * step(h1 - S.y * 0.12, p.y);',
    '    ga += lineAA(abs(p.y - y2), lw * 1.6, fw);',
    '    g += 0.5 * ckRow(p, vec2(0.007, 0.013), 0.85, seed + 1.0) * step(S.y - 0.02, p.y) * fine;',
    '  } else if (mi == 24) {',
    '    float rh = 0.021, row = floor(p.y / rh), fy = fract(p.y / rh), hr = sh1(vec2(row, seed));',
    '    float words = ckRow(vec2(p.x, p.y), vec2(0.0075, rh), 0.75, seed) * step(p.x, S.x * 0.46);',
    '    float bx = (p.x - S.x * 0.52) / (S.x * 0.44);',
    '    float lvl = 0.3 + 0.6 * hr + 0.05 * sin(t * (0.4 + hr) + row);',
    '    float bar = step(0.0, bx) * step(bx, 1.0) * step(0.3, fy) * step(fy, 0.7);',
    '    dimG = bar * 0.7; g += mix(0.20, words * 0.7, fine) * step(p.x, S.x * 0.46);',
    '    if (hr > 0.8) ga += bar * step(bx, lvl) * 0.75; else g += bar * step(bx, lvl) * 0.55;',
    '    g *= step(p.y, S.y - 0.004);',
    '  } else if (mi == 25) {',
    '    float hgt = 0.72 * vnoise(p * 5.0 + seed) + 0.24 * vnoise(p * 13.0 - seed) + 0.04 * vnoise(p * 40.0);',
    '    float cl = abs(fract(hgt * 9.0) - 0.5) / 9.0, sl = max(fwidth(hgt), 1e-4);',
    '    float con = 1.0 - smoothstep(sl * 0.4, sl * 1.5, cl);',
    '    float sx = fract(t * 0.045) * S.x, done = mix(0.50, 1.0, step(p.x, sx));',
    /* Coloured by height, low ground dark, high ground towards amber:
     * bright where this pass has been, last pass's picture ahead of it. */
    '    float hh = smoothstep(0.25, 0.78, hgt), band = floor(hh * 7.0) / 7.0;',
    '    em += inn * done * mix(ink * 0.10, mix(ink * 0.55, vec3(1.0, 0.72, 0.34) * 0.62, smoothstep(0.55, 1.0, band)), band);',
    '    g += con * mix(0.16, 0.34, done) * mid;',
    '    g += 0.9 * lineAA(abs(p.x - sx), lw * 1.4, fw) + 0.35 * exp(-max(0.0, sx - p.x) * 26.0) * step(p.x, sx);',
    '    for (int i = 0; i < 5; i++) { float fi = float(i); vec2 b = S * vec2(0.1 + 0.8 * sh1(vec2(fi, seed + 2.0)), 0.12 + 0.76 * sh1(vec2(fi, seed + 5.0)));',
    '      vec2 e = abs(p - b); ga = max(ga, mix(0.4, 1.0, step(b.x, sx)) * lineAA(abs(max(e.x, e.y) - 0.008), lw, fw)); }',
    '    dimG = max(lineAA(abs(fract(p.x / 0.09) - 0.5) * 0.09, lw * 0.5, fw), lineAA(abs(fract(p.y / 0.09) - 0.5) * 0.09, lw * 0.5, fw)) * 0.5;',
    '  } else if (mi == 26) {',
    '    vec2 c = p - S * 0.5; float R = min(S.x, S.y) * 0.17, r = length(c);',
    '    g += lineAA(abs(r - R), lw * 1.3, fw);',
    '    g += (lineAA(abs(c.x), lw, fw) * step(R * 1.2, abs(c.y)) * step(abs(c.y), R * 1.9) + lineAA(abs(c.y), lw, fw) * step(R * 1.2, abs(c.x)) * step(abs(c.x), R * 1.9));',
    '    float ly = abs(fract(c.y / 0.03) - 0.5) * 0.03; dimG = lineAA(0.015 - ly, lw * 0.7, fw) * step(S.x * 0.30, abs(c.x)) * step(abs(c.x), S.x * 0.36);',
    '    vec2 b = c - vec2(0.05 * sin(t * 0.31), 0.03 * cos(t * 0.23)) * (S.x / 0.4), e = abs(b);',
    '    float bk = lineAA(abs(max(e.x, e.y) - 0.018), lw * 1.2, fw) * step(0.009, min(e.x, e.y));',
    '    ga += bk; g += 0.5 * lineAA(length(b), 0.003, fw);',
    '    g += 0.5 * ckRow(p, vec2(0.007, 0.013), 0.9, seed) * step(p.y, 0.03) * fine;',
    '    float ch = step(S.x * 0.41, c.x) * step(c.x, S.x * 0.45) * step(0.04, p.y) * step(p.y, 0.04 + (S.y - 0.06) * (0.3 + 0.7 * fract(t * 0.5)));',
    '    g += ch * 0.7;',
    '  } else {',
    '    float bw = 0.011, id = floor(p.x / bw), bf = fract(p.x / bw), x = p.x / S.x;',
    '    float pk = 0.0; for (int i = 0; i < 4; i++) { float fi = float(i), c0 = sh1(vec2(fi, seed + 11.0)); pk += exp(-pow((x - c0) * 30.0, 2.0)) * (0.4 + 0.6 * sh1(vec2(fi, seed + 17.0))); }',
    '    float lvl = 0.08 + 0.10 * sh1(vec2(id, seed)) + 0.04 * sin(t * 1.3 + id) + 0.75 * min(1.0, pk);',
    '    float on = step(0.15, bf) * step(p.y / S.y, lvl);',
    '    vec3 rb = clamp(abs(fract(vec3(0.78, 0.45, 0.12) + 0.72 * (1.0 - x)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);',
    '    em += rb * on * 0.55 * inn; dimG = lineAA(abs(fract(p.y / 0.03) - 0.5) * 0.03, lw * 0.5, fw) * 0.5;',
    '  }',
    '  float scan = 1.0 - 0.22 * fine * step(0.5, fract(uv.y / 0.004));',
    '  float vig = smoothstep(0.0, 0.09, edge);',
    '  base = mix(fr, vec3(0.010, 0.014, 0.018), inn);',
    '  em += inn * scan * (ink * (0.055 * vig + 0.20 * dimG + 0.80 * min(g, 1.3)) + alt * 0.85 * min(ga, 1.0));',
    '  return em;',
    '}'
  ].join('\n');

  /* How far over her deck still counts as it: a pad's plate, its kerb and
   * the clamps stand a little proud of the floor the berth is measured to. */
  var CUT_FLOOR_OVER = 0.002;   // km
  var FRAG_MESH = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vNrm; in vec3 vCol; in float vEmis; in vec3 vRel;',
    'in float vAlpha;',
    'in vec3 vLoc; in vec3 vLN; flat in float vMat; in vec4 vQuad;',
    SURF_GLSL,
    'uniform vec3 uSunDir;',
    'uniform vec3 uFwd;',
    'uniform float uNear, uInvLogRange;',
    /* 0 outdoors, 1 indoors. Set per queued mesh, so a station's own hull
     * shades one way seen from space and another from a berth inside it,
     * on the same frame. */
    'uniform float uIndoors;',
    'uniform vec3 uSkyFill;',     // the ground sky's light, as ambient; 0 off the ground
    'uniform float uSunK;',       // how much direct sun gets through the weather overhead; 1 off the ground
    'uniform vec3 uBay;',         // street height km, fill, sun left: GL.setBayLit
    'uniform float uSheen;',      // a sun highlight, 0..1 (GL.setSheen); 0 for everything that never asked
    /* Whole-mesh opacity, multiplied into the per-face alpha. 1.0 is the
     * default and the opaque path short-circuits on it, so a hull costs one
     * float compare and nothing else. */
    'uniform float uAlpha;',
    /* A shipyard's paint (Combat.PAINTS, 2026-10-19): rgb hull colour and
     * strength in uPaint, trim in uTrim. w = 0 is yard grey, and every hull
     * but the player's is queued at 0. Same remap as render.js paintFace. */
    'uniform vec4 uPaint;',
    /* A HULL'S OWN FLOOD LAMPS (2026-12-31, render.js hullKit). The owner:
     * a ship needs lighting on the surface of her hull. Away from the star
     * she was 0.26 of her colour all over, black on black, and her lamps
     * are faces that glow, which light nothing round them. Up to six
     * lamps, each xyz in the mesh's own frame in km (as vLoc is) and w how
     * far its light carries; w = 0 is an empty slot. uLampK is 0 for every
     * mesh that is not a hull, which is one branch never taken.
     * COSTED: a six-step loop per fragment of a hull, and a hull is a
     * small part of any frame; nothing is added for anything else. No
     * shadows: a lamp on her back does not light her belly because her
     * belly faces away from it, not because her hull is in the way. */
    'uniform vec4 uLamps[6];',
    'uniform float uLampK;',
    'uniform vec3 uTrim;',
    /* Re-entry plasma. uGlow is Sim.updateHeating's normalised flux and
     * uWind is the direction the air is arriving from, both already
     * computed by the flight model — the shader invents nothing, it only
     * decides where on the hull to put what physics already worked out. */
    'uniform float uGlow;',
    'uniform vec3 uWind;',
    /* THE CUTAWAY: a keyhole from the eye to the ship. xyz is the ship,
     * already relative to the eye, w is 1 when the cut is on. uCutR is
     * (radius at the ship, radius at the eye, rim as a fraction of radius).
     * See GL.setCutaway for why it is a cone and not a plane. */
    'uniform vec4 uCut;',
    'uniform vec3 uCutR;',
    'uniform float uCutCap;',     // the most the cone's radius may be, km (third round)
    'uniform vec3 uCutRim;',
    /* (widest the cut-face band may get in km, quiet zone as a fraction of
     * the local radius, how much colour the quiet zone drains, 0..1). */
    'uniform vec3 uCutBand;',
    /* Which way is up at the berth: the deck under the ship is kept, the
     * walls round it are not. Zero means "keep the whole bubble". */
    'uniform vec3 uCutUp;',
    'uniform float uCutFloor;',   // how far under the ship her deck is, km; 0 when nothing is spared
    'uniform vec4 uBoxO;',
    'uniform vec3 uBoxA, uBoxB, uBoxU;',
    'uniform vec4 uBoxD;',
    'uniform float uBoxTop;',
    'out vec4 frag;',

    /* ---- SCREEN-DOOR TRANSPARENCY, and why it is not alpha blending -----
     *
     * An 8x8 ordered dither: keep the fragment if its opacity beats this
     * pixel's threshold, throw it away otherwise. What survives is a fine
     * mesh of holes, and at the size these things occupy on screen the eye
     * reads that as glass.
     *
     * THE REASON IT IS THIS AND NOT BLENDING is depth. This pass draws
     * hulls in queue order with the depth buffer on and no sorting
     * whatsoever — which is the whole trick that lets a ship pass behind a
     * planet correctly. Real alpha blending needs back-to-front order per
     * triangle, so making one face translucent would have dragged a sort
     * into a pass deliberately built without one, and a merged mesh like a
     * port's dressing cannot be sorted as a unit anyway: the glass and the
     * crop it covers are in the same draw call. A discarded fragment writes
     * no depth and a kept one writes its own, so this needs no sort, no
     * blend state, and no separate pass. It composites correctly against
     * anything, including other dithered glass.
     *
     * What it costs: the pattern is locked to screen pixels, so it crawls
     * against a moving hull rather than sticking to it, and below a few
     * pixels across there are not enough samples left for the shape to
     * read. Both are acceptable for a greenhouse pane the size of a
     * thumbnail; neither would be for a full-screen canopy.
     *
     * The matrix is the standard recursive Bayer, built by interleaving the
     * bits of (x^y) and y. Verified in node before it was written here:
     * over an 8x8 tile it is a bijection onto 0..63, and at 50% every 2x2
     * block is exactly half lit, which is what makes it disperse instead of
     * clump. Get those bit positions wrong and it still compiles — it just
     * quietly turns into blotches. */
    'float bayer8(ivec2 p) {',
    '  int x = (p.x ^ p.y) & 7;',
    '  int y = p.y & 7;',
    '  int v = ((x >> 2) & 1)',
    '        | (((y >> 2) & 1) << 1)',
    '        | (((x >> 1) & 1) << 2)',
    '        | (((y >> 1) & 1) << 3)',
    '        | ((x & 1) << 4)',
    '        | ((y & 1) << 5);',
    /* +0.5 centres each level in its bucket, so alpha 1/64 keeps one pixel
     * in 64 rather than none, and alpha 1.0 never discards. */
    '  return (float(v) + 0.5) / 64.0;',
    '}',

    'void main() {',
    '  float a = vAlpha * uAlpha;',
    '  if (a < 0.999 && a < bayer8(ivec2(gl_FragCoord.xy))) discard;',
    /* THE KEYHOLE. Everything inside a cone running from the eye to the
     * ship goes, except a bubble round the ship itself — so the deck it
     * stands on and the cradle holding it survive as a little island at
     * the bottom of the hole. `t` is how far along the eye->ship axis this
     * fragment sits; nothing at or beyond the ship (t >= 1) is cut, which
     * keeps the far wall as the backdrop. Just outside the cone a thin
     * band is painted flat in uCutRim: the cut face of a wall, the way a
     * technical drawing hatches a section, so a wall that has been cut
     * reads as cut and not as a wall that was never there. */
    /* THE BAND IS CAPPED, AND THE METAL ROUND IT IS QUIETED (2026-10-11).
     * Astra, looking at the hole from a berth: "cleaner and less busy
     * without losing the whole cut-away-model thing". Two causes, both
     * here. The band was a FRACTION of the local radius, so at the eye end
     * of the cone — where the radius is largest — it was metres thick and
     * swallowed every pipe and strut that crossed it whole: the ring read
     * as a wreath of orange debris, not as a cut. Now it is that fraction
     * or uCutBand.x km, whichever is thinner, so it stays a drawn edge.
     * And the station's own interior, the many-coloured conduits, was
     * shown at full saturation right up against the edge, competing with
     * it. `near` is 1 at the cut face and falls to 0 over uCutBand.y of
     * the local radius; inside it colour is drained toward a dimmed grey
     * by uCutBand.z and lamp glow is turned off, so the cut is the loudest
     * thing at the hole and the far wall keeps its colour as the backdrop.
     * (Found 2026-11-02: look B, below, dropped both — the band is a plain
     * fraction uCutR.z again and `near` is never set. The uniforms are still
     * uploaded. The ground's band in FRAG_WALL matches what is drawn, not
     * this note.) */
    /* THE BUBBLE IS A FLOOR, NOT A SPHERE (from the trial line). Inside the
     * ground-port section box only what is at or below the deck survives. */
    '  if (uBoxO.w > 0.5) {',
    '    vec3 bq = vRel - uBoxO.xyz;',
    '    float ba = dot(bq, uBoxA), bb = dot(bq, uBoxB), bz = dot(bq, uBoxU);',
    '    if (ba > uBoxD.x && ba < uBoxD.y && abs(bb) < uBoxD.z && bz > uBoxD.w && bz < uBoxTop) discard;',
    '  }',
    '  bool rim = false;',
    '  float rimU = 0.0;',
    '  vec3 cutW = vec3(0.0);',
    '  float near = 0.0;',
    '  if (uCut.w > 0.5) {',
    '    float L2 = max(dot(uCut.xyz, uCut.xyz), 1e-12);',
    '    float t = dot(vRel, uCut.xyz) / L2;',
    '    vec3 q = vRel - uCut.xyz;',
    '    bool deck = length(q) < uCutR.x && dot(q, uCutUp) < uCutR.x * 0.15;',
    /* AND THE DECK SHE STANDS ON, ALL OF IT (2027-01-01). Only the bubble
     * above was spared, one hull length of it, so the cone took the rest of
     * the floor on the eye's side: "there's also a hole in the deck at spine
     * stations" (Astra), and the decks under it cut in rings down the hole.
     * The eye is kept above this deck (keepCameraAboveDeck), so nothing at
     * or under it can stand between the eye and her. */
    '    if (uCutFloor > 0.0 && dot(q, uCutUp) < ' + CUT_FLOOR_OVER.toFixed(4) + ' - uCutFloor) deck = true;',
    '    if (t > 0.0 && t < 1.0 && !deck) {',
    '      float r = min(mix(uCutR.y, uCutR.x, t), uCutCap);',
    '      vec3 off = vRel - uCut.xyz * t;',
    '      float d = length(off);',
    '      if (d < r) discard;',
    '      if (d < r * (1.0 + uCutR.z)) { rim = true; rimU = (d - r) / (r * uCutR.z); cutW = off / max(d, 1e-9); }',
    '    }',
    '  }',
    '  float depth = dot(vRel, uFwd);',
    '  float fd = log2(max(uNear, depth) / uNear) * uInvLogRange;',
    /* LIT FACES WIN TIES. Measured on the courier hull Astra flies: 66 of
     * its 208 self-lit faces — nav lamps, window strips — lie exactly flush
     * on a hull plate, at the same depth to the last bit, so as the camera
     * moves the two take turns being drawn and the red and green lamps
     * flicker. It always did; the glow pass made every swap a flash, which
     * is how it was noticed ("flickering of the red or green surfaces as
     * the ship moves"). A lamp is decoration laid ON a plate, never under
     * one, so it is pulled toward the eye by ~20 steps of the depth buffer:
     * in this log space that is a fixed fraction of distance — ~2 mm at
     * 30 m, ~1 m at 15 km — enough to win a tie and nowhere near enough to
     * show a lamp through a wall. */
    '  if (vEmis > 0.5) fd -= 1.2e-6;',
    '  gl_FragDepth = clamp(fd, 0.0, 1.0);',
    '  vec3 n = normalize(vNrm);',
    /* Winding-agnostic, exactly as the 2D renderer is and for the same
     * reason: every hull is several parts bolted together with no promise
     * of consistent winding, so nothing is culled and the normal is turned
     * to face the camera before it is lit. A mis-wound triangle shades
     * correctly instead of leaving a hole. */
    '  vec3 toCam = normalize(-vRel);',
    '  float nSign = 1.0;',
    '  if (dot(n, toCam) < 0.0) { n = -n; nSign = -1.0; }',
    '  float lam = max(0.0, dot(n, uSunDir));',
    /* The same two constants paintMesh uses, so a hull looks like itself
     * whichever renderer drew it: 1.15 flat for self-lit faces, and
     * 0.26 + 0.70*NdotL for everything else. */
    /* INDOORS THERE IS NO SUN, and that is the whole of this branch.
     *
     * Astra, from a berth: "the interior is just as grey as the exterior
     * and you cannot tell that you're flying into a thing instead of a
     * solid shape", and later "we have to solve this problem of the walls
     * clipping through themselves". Both are the same thing, and it is not
     * clipping: inside a station you are looking at enormous flat-shaded
     * triangles, every one of them turned to face you and lit by the SUN.
     * The inside of a hangar was being shaded exactly like the outside of
     * the station, so of course the two look identical.
     *
     * The obvious fixes are both dead, and the art says why. Culling what
     * should not be visible — by rays or by winding — needs the geometry to
     * have a consistent front, and measured from any viewpoint at all,
     * inside or out, these meshes are 50/50 front to back. They are open
     * plates bolted together with no promise of winding (36,698 of spine-s
     * edges belong to one triangle, 9,113 to two), so anything winding-
     * based deletes half a station at random.
     *
     * So: no cull, no rays, no normals to trust. Indoors the sun term is
     * replaced by a lamp at the eye, on abs(N·V) so winding cannot matter,
     * over a lower ambient. Surfaces fall off with angle — which is what
     * gives a flat plate its shape — the room reads dark, and the 864
     * self-lit faces the interior bucket already carries become the light
     * in it. */
    '  float lamp = abs(dot(n, toCam));',
    '  vec3 base = vCol;',
    '  if (uPaint.w > 0.0 && vEmis < 0.5) {',
    '    float pl = dot(vCol, vec3(0.299, 0.587, 0.114));',
    '    vec3 pc = (pl > 0.62 ? uTrim : uPaint.rgb) * (0.55 + 0.9 * pl);',
    '    base = mix(vCol, min(pc, vec3(1.0)), uPaint.w);',
    '  }',
    /* The station's surface (SURF_GLSL): plating, wear, decks, windows and
     * lamps, on her own metal, before it is lit. Off for everything that is
     * not a station (uSurf.x 0) and for the art's own lamps. */
    '  vec3 sEm = vec3(0.0);',
    /* Station models stand z up; the deck plans you walk on (walk.js)
     * stand y up, and uSurf.w says so: turned here so a floor is a floor
     * to SURF_GLSL either way. */
    '  vec3 sP = vLoc * 1000.0, sN = normalize(vLN) * nSign;',
    '  if (uSurf.w > 0.5) { sP = sP.xzy; sN = sN.xzy; }',
    /* A hull's plating at her size: everything laid out in metres is
     * shrunk by k, the seams, grime and bolts with it. */
    '  if (uSurfK.x > 0.5) sP *= uSurfK.y;',
    /* Not on glass: a canopy or a pane is not plated. */
    '  if (uSurf.x > 0.5 && vEmis < 0.5 && vAlpha * uAlpha > 0.98) {',
    '    if (vMat > 19.5) sEm = consMat(floor(vMat), vQuad, uSurf.y + fract(vMat) * 131.0, uSurf.z, uSurfT, base);',
    '    else if (vMat > 0.5 && vQuad.z > 0.0) sEm = surfMat(vMat, vQuad, uSurf.y, uSurf.z, base);',
    '    else sEm = surfDetail(sP, sN, min(uIndoors, 1.0), uSurf.y, uSurf.z, uSurfT, uSurfK.x, step(1.5, uSurf.x), base);',
    '  }',
    /* Under the street the bay's lamps, instead of the sky and the
     * weather and not on top of them: there is no sky down there. */
    '  bool bay = vLoc.z < uBay.x;',
    '  vec3 lit = base * (0.26 + 0.70 * lam * (bay ? uBay.z : uSunK));',
    /* SKY FILL (2026-11-02): under a daylit ground sky the shade side of a
     * structure is lit by the sky, not black - a sea platform's domes,
     * backlit against the sun, went near-black over a bright sea. Outdoors
     * only (the mix with `dim` below takes it away indoors). */
    '  lit += base * (bay ? vec3(uBay.y) : uSkyFill);',
    '  if (uLampK > 0.0) {',
    '    vec3 hn = normalize(vLN) * nSign;',
    '    float fl = 0.0;',
    '    for (int li = 0; li < 6; li++) {',
    '      vec3 dl = uLamps[li].xyz - vLoc;',
    '      float dd = max(length(dl), 1e-9);',
    '      float at = clamp(1.0 - dd / max(uLamps[li].w, 1e-9), 0.0, 1.0) * step(1e-9, uLamps[li].w);',
    /* A little wrap past the terminator, so a pool of light fades round a
     * curve of plating instead of ending on the edge of a facet. */
    /* Falling off in a straight line, not by its square: squared, a pool
     * was a disc a couple of plates across round the lamp head and the
     * hull between two lamps stayed black (looked at on a Peregrine). */
    '      fl += at * max(0.0, (dot(hn, dl / dd) + 0.18) / 1.18);',
    '    }',
    /* A warm white. Under a lamp she is about as bright as the sun makes
     * her (0.26 + 0.70), and no brighter where two pools overlap. */
    /* And a little that does not depend on her paint: a Peregrine's dark
     * livery times anything is still dark, and under her own lamps she
     * showed pools that a pale Talon wore plainly and she barely did. */
    '    lit += (base * 0.9 + vec3(0.04)) * vec3(1.0, 0.95, 0.84) * min(fl, 1.0) * uLampK;',
    '  }',
    /* SHEEN (2026-11-02): a sea platform's domes are painted sheet, and in
     * full sun they read as flat white blobs - diffuse alone, at an albedo
     * near white, says nothing about their curve. A Blinn highlight, only
     * on meshes that ask for it (GL.setSheen; every hull and station is 0
     * and unchanged), moves across the faceted petals as the eye does. */
    '  if (uSheen > 0.0 && lam > 0.0) {',
    '    float nh = max(0.0, dot(n, normalize(uSunDir + toCam)));',
    '    lit += vec3(1.0, 0.97, 0.92) * pow(nh, 40.0) * uSheen * uSunK;',
    '  }',
    /* uIndoors above 1 is the same indoor lamp, brighter (2026-11-01):
     * another ship's cabin seen through her windows (render.js,
     * CABIN_SEEN_GLOW). At exactly 1, every room is lit as it was. */
    '  float ind = min(uIndoors, 1.0);',
    '  vec3 dim = base * (0.10 + 0.55 * lamp) * max(1.0, uIndoors);',
    '  vec3 litCol = vCol;',
    '  if (uSurf.x > 0.5 && vEmis > 0.5 && vMat < 0.5) litCol = surfLit(sP, sN, ind, uSurf.y, uSurf.z, vCol);',
    '  vec3 c = vEmis > 0.5 ? litCol * 1.15 : mix(lit, dim, ind);',
    '  float glow = vEmis > 0.5 ? mix(1.0, 0.28, ind) : 0.0;',
    /* Its windows and lamps are its own light: added, and fed to the glow
     * pass a little, as the art's own lamps are. */
    '  c += sEm;',
    '  glow = max(glow, min(1.0, dot(sEm, vec3(0.33)) * mix(0.8, 0.35, ind)));',
    /* THE ROOM STEPS BACK WHILE YOU LOOK THROUGH IT (2026-10-11). With the
     * keyhole open the subject is the cut and the ship at the bottom of
     * it, and the hangar's neon strips — every one a full-strength lamp —
     * were the next loudest thing on screen. Only indoors, only with the
     * cut on, so a berth seen normally is lit exactly as it was. */


    /* Shock heating, on the faces actually meeting the air.
     *
     * Two terms, because a shock layer has two readable features. `front`
     * is how squarely a face is turned into the flow — that is the nose and
     * the leading edges of the stabilizers, and it is where the gas is
     * being compressed. `edge` is the silhouette: at a grazing angle you
     * are looking along the hot layer rather than through it, so the rim
     * lights up first, which is why re-entry footage shows a ship outlined
     * before it shows a ship glowing.
     *
     * The colour runs the right way round as it gets worse: dull orange
     * first, whitening as the load climbs, because that is the sequence a
     * pilot needs to read at a glance. Added rather than mixed, so the hull
     * underneath stays visible and this looks like heat on a ship instead
     * of a ship repainted. */
    '  if (uGlow > 0.001) {',
    '    float wind = max(0.0, dot(n, uWind));',
    '    float front = pow(wind, 2.2);',
    '    float edge = pow(1.0 - abs(dot(n, toCam)), 2.0);',
    '    float g = uGlow * (front * 0.9 + front * edge * 0.8);',
    /* Whitening is held back deliberately — squared, so the hot core only
     * appears near the top of the range instead of washing the whole face
     * out the moment the ship touches air. */
    '    float hot = clamp(uGlow * uGlow * front * 1.35, 0.0, 1.0);',
    '    vec3 plasma = mix(vec3(1.0, 0.34, 0.10), vec3(1.0, 0.94, 0.86), hot);',
    '    c += plasma * g * 1.15;',
    '    glow += g;',
    '  }',
    /* THE GLOW MASK RIDES IN ALPHA. The world is drawn into an offscreen
     * buffer whose alpha nobody else needs (the canvas is opaque), so the
     * one number the glow pass wants — how much of this pixel is its own
     * light — costs no second render target and no second pass. See
     * POST below. Indoors it is turned well down: the ceiling of a hangar
     * is one great self-lit panel, and at full strength it would halo the
     * whole room instead of the lamps in it. */
    /* The quiet zone round the cut — see THE BAND IS CAPPED above. Luma,
     * not an average, so a saturated red pipe and a grey plate of the same
     * apparent brightness come out the same grey. */
    '  if (near > 0.0) {',
    '    float luma = dot(c, vec3(0.299, 0.587, 0.114));',
    '    c = mix(c, vec3(luma) * 0.6, near * uCutBand.z);',
    '    glow *= 1.0 - near;',
    '  }',
    /* THE CUT FACE, LOOK B (Astra, 2026-10-30, choosing between the two
     * lines' versions side by side: "I want option B"). The inner third is
     * still hot from the beam - self-lit and fed to the glow pass - and the
     * rest is scorched plate, so the edge reads as burnt through rather
     * than drawn on. Replaces the double orange line of 2026-10-26. Not
     * painted where the cut runs ALONG a surface (a floor lying along the
     * line of sight), where a band would read as runway markings. */
    '  if (rim && abs(dot(n, cutW)) < 0.8) {',
    '    if (rimU < 0.35) { c = uCutRim; glow = max(glow, 0.85); }',
    '    else { c = ' + SCORCHED_GLSL + '; glow = 0.0; }',
    '  }',
    '  frag = vec4(c, clamp(glow, 0.0, 1.0));',
    '}'
  ].join('\n');

  /* ---- PANELS: a screen that is actually in the world --------------------
   *
   * THE BUG THIS EXISTS TO KILL. The MFDs were drawn on the 2D canvas by
   * mapping a flat pixel space onto the panel with `ctx.transform`. That
   * transform is built from three of the quad's corners and mathematically
   * cannot use the fourth, because an affine maps a rectangle to a
   * PARALLELOGRAM and nothing else. The panel's outline was clipped with all
   * four corners, so the frame was a true perspective quad while its
   * contents were a parallelogram — they agree only when you are looking
   * straight on, and diverge further the more you turn your head. That is
   * the "holographic-but-not" skew: the readout sliding out of its own
   * housing as the camera moves.
   *
   * Canvas 2D cannot fix it. A homography is not an affine, `ctx.transform`
   * takes six numbers, and the missing two are exactly the ones that carry
   * perspective. So the panel becomes what it always was in the fiction: a
   * lit rectangle bolted to the console, at a place in the world, drawn by
   * the same projection as everything else.
   *
   * Perspective correctness is then FREE and not approximated. `gl_Position`
   * carries w = depth, which is what makes the hardware interpolate the UVs
   * per fragment with the divide included. There is no subdivision here and
   * no seams, because there is nothing being approximated.
   *
   * THE STACKING, which is the part that needs explaining. #gl is z-index 0
   * and #view is z-index 1 with a transparent background, so the 2D cockpit
   * is painted OVER the GPU layer. A panel drawn here would therefore be
   * hidden behind the console it is mounted in — unless the console has a
   * hole where the screen goes. It does: render.js punches the glass out
   * with `destination-out` after drawing the housing, and this shows
   * through it. The housing, the bezel and the stalk stayed 2D, because they
   * are opaque furniture and were never the thing that skewed - until
   * 2026-12-23, when they moved down here too (FITTINGS, below): opaque
   * furniture on the top canvas is in front of everybody's head. */

  var VERT_PANEL = [
    '#version 300 es',
    'in vec3 aPos;',           // corner, already relative to the eye, in km
    'in vec2 aUV;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen;',
    'uniform vec2 uCenterPx, uViewportPx;',
    /* Shared with the fragment stage — one uniform, one upload. */
    'uniform float uNear;',
    'out vec2 vUV;',
    'out float vDepth;',
    'void main() {',
    '  vUV = aUV;',
    '  float depth = dot(aPos, uFwd);',
    '  vDepth = depth;',
    /* Clipped by the hardware against a real near plane, exactly as the
     * mesh pass is and for the same reason — see the long note on
     * VERT_MESH. A console panel sits a foot from the pilot's face, so it
     * is the FIRST thing to straddle the eye plane when you turn your
     * head, and parking one corner off screen is what made the readout
     * slide out of its housing. */
    '  vec2 c2 = uCenterPx * 2.0 / uViewportPx;',
    '  vec2 axis = vec2(dot(aPos, uRight), dot(aPos, uUp));',
    '  vec2 span = axis * (2.0 * uFlen) / uViewportPx;',
    '  vec2 clipXY = vec2((c2.x - 1.0) * depth + span.x,',
    '                     (1.0 - c2.y) * depth + span.y);',
    /* w = depth still: it is what makes vUV interpolate with the
     * perspective divide instead of linearly. */
    '  gl_Position = vec4(clipXY, depth - 2.0 * uNear, depth);',
    '}'
  ].join('\n');

  var FRAG_PANEL = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUV;',
    'in float vDepth;',
    'uniform sampler2D uTex;',
    'uniform float uNear, uInvLogRange;',
    'uniform float uAlpha;',
    'out vec4 frag;',
    'void main() {',
    '  gl_FragDepth = clamp(log2(max(uNear, vDepth) / uNear) * uInvLogRange, 0.0, 1.0);',
    '  vec4 c = texture(uTex, vUV);',
    /* OPAQUE-BACKED, not additive, and that is a correction to the obvious
     * first instinct. A lit screen in a dark cockpit reads as additive, and
     * the 2D path did use `lighter` — but the 2D path was drawing onto a
     * console that was already there. Here the console has a HOLE cut in it
     * so this can show through, and behind the hole is open space. Additive
     * over that would put the starfield through the middle of the readout.
     * So the panel is a surface: it covers what is behind it. */
    '  frag = vec4(c.rgb, c.a * uAlpha);',
    '}'
  ].join('\n');

  /* ---- FITTINGS: what is bolted to the console, in the room (2026-12-23) --
   *
   * Astra's playtest, walking round their own cockpit with a crew aboard:
   * the switch panels were painted over the pilot's helmet and across the
   * back of the chair. Every switch bank, lamp, seam, screen housing and
   * stalk was a flat polygon on the 2D canvas, and the 2D canvas is ON TOP
   * of this one. That was right while the whole interior was 2D and painted
   * in order; it stopped being right when the room (2026-10-24) and then
   * the people (2026-10-25) moved down here and the fittings did not, but
   * from the seat nobody is between you and your own console, so it took
   * getting up to see it.
   *
   * So the same polygons are drawn here, in the room's own depth buffer,
   * after the room and the people and before the screens' glass. The kit is
   * laid out in the ship's metres, and that is what is uploaded: the frame
   * goes in as three uniforms and the card does the arithmetic the 2D path
   * does by hand, a corner at a time.
   *
   * ONE BUFFER, REUSED. A busy bridge is about ten thousand corners, every
   * frame, for as long as you fly. They are written into one typed array
   * that grows and is never thrown away, and the runs and the colours are
   * kept too, so this pass allocates nothing from one frame to the next
   * (render.js still makes its corner lists and colour strings, as it did).
   *
   * FOUR LAYERS, because flat things lying on other flat things have to be
   * told apart by something:
   *   solid   the housings and stalks: opaque things standing clear of the
   *           dash. They write depth, so a near screen hides a far one, and
   *           stand a hair FURTHER off than they are, so the glass, in the
   *           same plane as its housing, wins.
   *   trim    their edges and bolts; drawn with them, in order.
   *   mark    what lies ON a slab: plates, seams, lamps. A few millimetres
   *           nearer than they are, so they do not fight the slab. They
   *           write no depth and are drawn in order, plate, seam, lamp,
   *           exactly as the painter had it.
   *   wide    lines and dots with a width in PIXELS, whose edges leave the
   *           slab they lie on: nearer still, or the slab eats the lower
   *           half of every one (and the Lance's dash the strip along its
   *           fold, which lies a centimetre under it). 2.5 cm in a metre.
   *
   * Colours go in premultiplied, so a wash that ADDS light (alpha nought)
   * and a plate that covers are one blend state and one draw. */
  var VERT_FIT = [
    '#version 300 es',
    'in vec3 aPos;',           // the ship's own metres
    'in vec2 aOff;',           // and then this many CSS px, right and down
    'in vec4 aCol;',
    'uniform vec3 uO, uX, uY, uZ;',   // her frame, km from the eye
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen;',
    'uniform vec2 uCenterPx, uViewportPx;',
    'uniform float uNear;',
    'out vec4 vCol;',
    'out float vDepth;',
    'void main() {',
    '  vCol = aCol;',
    '  vec3 p = uO + uX * aPos.x + uY * aPos.y + uZ * aPos.z;',
    '  float depth = dot(p, uFwd);',
    '  vDepth = depth;',
    '  vec2 c2 = (uCenterPx + aOff) * 2.0 / uViewportPx;',
    '  vec2 span = vec2(dot(p, uRight), dot(p, uUp)) * (2.0 * uFlen) / uViewportPx;',
    '  gl_Position = vec4((c2.x - 1.0) * depth + span.x, (1.0 - c2.y) * depth + span.y,',
    '                     depth - 2.0 * uNear, depth);',
    '}'
  ].join('\n');
  var FRAG_FIT = [
    '#version 300 es',
    'precision highp float;',
    'in vec4 vCol;',
    'in float vDepth;',
    'uniform float uNear, uInvLogRange, uBias;',
    'out vec4 frag;',
    'void main() {',
    '  gl_FragDepth = clamp(log2(max(uNear, vDepth * uBias) / uNear) * uInvLogRange, 0.0, 1.0);',
    '  frag = vCol;',
    '}'
  ].join('\n');

  /* ---- POST: the glow, kept in the spirit of FE2 and FFE ---------------
   *
   * WHAT GLOWS is decided by the hulls, not by brightness. Every mesh writes
   * into the alpha of the offscreen scene how much of each pixel is its OWN
   * light — a window, a nav lamp, a light panel, re-entry plasma — and
   * nothing else does. So a sunlit plate, however white, never blooms; a
   * dim red strobe in shadow does. Thresholding on brightness, which is how
   * bloom is usually done, would have haloed every lit hull and every
   * planet limb, and washed the picture into a modern haze.
   *
   * WHAT IT LOOKS LIKE is Astra's brief: "glow, but still in the spirit of
   * FE2 and FFE". Those games are crisp flat polygons, and a soft
   * photographic bloom fights that look rather than adding to it. So:
   *
   *   - TIGHT. One blur level at half resolution, a short kernel — a halo
   *     that hugs the light, not a wash across the screen. The usual wide
   *     quarter-resolution layer was left out on purpose (and is cheaper
   *     left out).
   *   - STEPPED. The halo is quantised into a few flat bands before it is
   *     added, so a lamp reads as a lit shape with a ring or two round it —
   *     closer to FFE's flat light flares than to a gradient.
   *   - THE POLYGONS STAY SHARP. The scene itself is never blurred; only
   *     the halo is added on top.
   *
   * BUDGET, because the RX 540 is a 4 GB entry-level card and Astra asked
   * not to overstress it: one multisampled scene buffer (which replaces the
   * canvas's own antialiasing rather than adding to it), one resolved copy,
   * two half-resolution halo buffers. About 75 MB at 1920×1080, and five
   * cheap full-screen passes. If any of it cannot be created the layer
   * draws straight to the canvas exactly as it always did. */
  var VERT_POST = [
    '#version 300 es',
    'out vec2 vUV;',
    /* One oversized triangle covers the screen; no vertex buffer at all. */
    'void main() {',
    '  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));',
    '  vUV = p;',
    '  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  /* Scene → half-resolution halo source: colour weighted by its own glow
   * mask, four taps so a one-pixel strobe is not lost in the downsample. */
  var FRAG_EXTRACT = [
    '#version 300 es',
    'precision mediump float;',
    'in vec2 vUV;',
    'uniform sampler2D uSrc;',
    'uniform vec2 uTexel;',
    'out vec4 frag;',
    'vec3 tap(vec2 o) { vec4 c = texture(uSrc, vUV + o * uTexel); return c.rgb * c.a; }',
    'void main() {',
    '  vec3 s = tap(vec2(-0.5, -0.5)) + tap(vec2(0.5, -0.5))',
    '         + tap(vec2(-0.5, 0.5)) + tap(vec2(0.5, 0.5));',
    /* max, not just the mean, so a single lit pixel survives at full
     * strength instead of being averaged to a quarter. */
    '  vec3 m = max(max(tap(vec2(-0.5,-0.5)), tap(vec2(0.5,-0.5))),',
    '               max(tap(vec2(-0.5, 0.5)), tap(vec2(0.5, 0.5))));',
    '  frag = vec4(mix(s * 0.25, m, 0.5), 1.0);',
    '}'
  ].join('\n');

  /* Separable blur, 9 taps folded into 5 bilinear fetches. Short on
   * purpose — see TIGHT above. */
  var FRAG_BLUR = [
    '#version 300 es',
    'precision mediump float;',
    'in vec2 vUV;',
    'uniform sampler2D uSrc;',
    'uniform vec2 uStep;',
    'out vec4 frag;',
    'void main() {',
    '  vec3 c = texture(uSrc, vUV).rgb * 0.2270;',
    '  c += texture(uSrc, vUV + uStep * 1.3846).rgb * 0.3162;',
    '  c += texture(uSrc, vUV - uStep * 1.3846).rgb * 0.3162;',
    '  c += texture(uSrc, vUV + uStep * 3.2308).rgb * 0.0703;',
    '  c += texture(uSrc, vUV - uStep * 3.2308).rgb * 0.0703;',
    '  frag = vec4(c, 1.0);',
    '}'
  ].join('\n');

  /* Scene + stepped halo, onto the canvas. */
  /* THE COCKPIT FILTER (2026-12-24, glassview.js): the world, through one
   * band of light. Drawn over the finished world and BEFORE the cockpit, so
   * the filter is on the glass and not on your eyes: the seat, the panels
   * and the crew keep their own light. It reads the resolved copy the glow
   * pass already owns, so it costs no new buffer. */
  var FRAG_GRADE = [
    '#version 300 es',
    'precision mediump float;',
    'in vec2 vUV;',
    'uniform sampler2D uScene;',
    'uniform vec3 uW, uTint, uFloor;',
    'uniform vec2 uGain;',          // x gain, y power
    'out vec4 frag;',
    'void main() {',
    '  float l = dot(texture(uScene, vUV).rgb, uW);',
    '  frag = vec4(uTint * (uGain.x * pow(max(l, 0.0), uGain.y)) + uFloor, 0.0);',
    '}'
  ].join('\n');

  /* The lights a filter adds: a drive, a flash, a star's dose, a world's
   * poles. One square each in screen pixels at its own depth, all in one
   * draw, so whatever stands in front hides it. */
  var VERT_GLOW = [
    '#version 300 es',
    'in vec4 aPos;',                // px x, y, depth 0..1, kind (0 glow, 1 disc, 2 glow with spikes, 3 a dipole's face)
    'in vec2 aUV;',
    'in vec3 aCol;',
    'uniform vec2 uViewportPx;',
    'out vec2 vP; out vec3 vCol; flat out float vKind;',
    'void main() {',
    '  vP = aUV; vCol = aCol; vKind = aPos.w;',
    '  gl_Position = vec4(aPos.x / uViewportPx.x * 2.0 - 1.0, 1.0 - aPos.y / uViewportPx.y * 2.0, aPos.z * 2.0 - 1.0, 1.0);',
    '}'
  ].join('\n');
  var FRAG_GLOW = [
    '#version 300 es',
    'precision mediump float;',
    'in vec2 vP; in vec3 vCol; flat in float vKind;',
    'out vec4 frag;',
    'void main() {',
    '  float r2 = dot(vP, vP); if (r2 >= 1.0) discard;',
    '  float r = sqrt(r2), edge = 1.0 - r, a;',
    '  if (vKind > 0.5 && vKind < 1.5) { a = smoothstep(0.0, 0.03, edge); frag = vec4(vCol * a, 0.0); return; }',
    /* A world's magnetogram: vCol is not a colour here but the magnetic axis
     * as the eye sees it (right, down, toward you), as long as the field is
     * strong. Gold where it comes out of the ground, blue where it goes in:
     * the star's own magnetogram's rule and colours (starsurface.js). */
    '  if (vKind > 2.5) {',
    '    float b = dot(vec3(vP, sqrt(1.0 - r2)), vCol);',
    '    frag = vec4((b > 0.0 ? vec3(1.0, 0.8, 0.3) : vec3(0.25, 0.6, 1.0)) * pow(abs(b), 0.8) * smoothstep(0.0, 0.03, edge), 0.0); return;',
    '  }',
    '  float core = exp(-r2 * 70.0), halo = edge * edge * edge * 0.6;',
    '  a = core + halo;',
    '  if (vKind > 1.5) {',
    '    vec2 d = abs(vec2(vP.x + vP.y, vP.x - vP.y)) * 0.7071;',
    '    a += 0.6 * edge * edge * (exp(-d.x * d.x * 900.0) + exp(-d.y * d.y * 900.0));',
    '  }',
    '  float top = max(vCol.r, max(vCol.g, vCol.b));',
    '  frag = vec4(mix(vCol, vec3(top), core * 0.6) * a, 0.0);',
    '}'
  ].join('\n');

  var FRAG_COMPOSITE = [
    '#version 300 es',
    'precision mediump float;',
    'in vec2 vUV;',
    'uniform sampler2D uScene;',
    'uniform sampler2D uHalo;',
    'uniform float uGain;',
    'uniform float uBands;',
    'out vec4 frag;',
    'void main() {',
    '  vec3 base = texture(uScene, vUV).rgb;',
    '  vec3 h = texture(uHalo, vUV).rgb * uGain;',
    /* THE STEPS. Quantise the halo's strength, keep its hue. The floor
     * after the scale is what makes rings rather than a ramp; the small
     * bias keeps the faintest band from vanishing entirely. uBands 0 turns
     * stepping off (a smooth halo), for comparison. */
    '  if (uBands > 0.5) {',
    '    float k = max(h.r, max(h.g, h.b));',
    '    float q = floor(k * uBands + 0.35) / uBands;',
    '    h = k > 1e-4 ? h * (q / k) : vec3(0.0);',
    '  }',
    '  frag = vec4(base + h, 1.0);',
    '}'
  ].join('\n');

  /* ---- RINGS: a giant's ring, as one flat quad in its equator ------------
   *
   * One quad per ring, 2*outer on a side, laid in the planet's equatorial
   * plane. The shader decides what is actually there: the radius from the
   * planet's centre, then the ring's optical depth at that radius by the
   * SAME function rings.js uses (Rings.ringDensity) — same profile, same
   * three octaves of ringlets, same gaps, same integer hash — so the ice a
   * scan or a laser finds is the ice on the screen.
   *
   * Three pieces of light, each one cheap and each one a thing a real ring
   * does:
   *   - the lit face and the unlit face differ. From the sunward side you
   *     see reflected light; from the other side only what scatters
   *     through, which is dim and brightest where the ring is thin;
   *   - the planet's shadow falls across the ring, tested per fragment as
   *     a ray from the ring point toward the sun against the planet's
   *     sphere — in planet-centred coordinates, so the numbers stay small;
   *   - the slant of the view thickens it: optical depth tau seen at angle
   *     mu is tau / mu, which is why a ring nearly edge-on reads as a thin
   *     hard line rather than fading away.
   *
   * Drawn AFTER the meshes and with depth writes off: it is translucent,
   * so it blends over whatever is behind it and is hidden by whatever is
   * in front. One quad, a few dozen ALU per pixel — the RX 540 does not
   * notice it, and a ring off screen or under a pixel is never queued. */
  var VERT_RING = [
    '#version 300 es',
    'in vec2 aCorner;',
    'uniform vec3 uCenterRel, uE1, uE2;',
    'uniform float uOuter;',
    'uniform vec3 uRight, uUp, uFwd;',
    'uniform float uFlen;',
    'uniform vec2 uCenterPx, uViewportPx;',
    'uniform float uNear;',
    'out vec2 vLocal; out vec3 vRel;',
    'void main() {',
    '  vLocal = aCorner;',
    '  vec3 rel = uCenterRel + (uE1 * aCorner.x + uE2 * aCorner.y) * uOuter;',
    '  vRel = rel;',
    '  float depth = dot(rel, uFwd);',
    '  vec2 c2 = uCenterPx * 2.0 / uViewportPx;',
    '  vec2 axis = vec2(dot(rel, uRight), dot(rel, uUp));',
    '  vec2 span = axis * (2.0 * uFlen) / uViewportPx;',
    '  vec2 clipXY = vec2((c2.x - 1.0) * depth + span.x,',
    '                     (1.0 - c2.y) * depth + span.y);',
    '  gl_Position = vec4(clipXY, depth - 2.0 * uNear, depth);',
    '}'
  ].join('\n');

  var FRAG_RING = [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    'in vec2 vLocal; in vec3 vRel;',
    'uniform vec3 uE1, uE2, uN, uSunDir, uFwd, uColor;',
    'uniform float uOuter, uInner, uOpacity, uPlanetR;',
    'uniform int uSeed, uGapN;',
    'uniform vec2 uGaps[8];',
    'uniform float uNear, uInvLogRange;',
    /* Where the sheet hands over to the rock (km from the eye): fully gone
     * inside x, fully there beyond y. */
    'uniform vec2 uFade;',
    'out vec4 frag;',
    /* Bit-identical to rings.js mix32/vhash — see the note there. */
    'uint mix32(uint h) {',
    '  h = (h ^ (h >> 16u)) * 0x7feb352du;',
    '  h = (h ^ (h >> 15u)) * 0x846ca68bu;',
    '  return h ^ (h >> 16u);',
    '}',
    'float vhash(int i, int s) {',
    '  return float(mix32(uint(i) ^ (uint(s) * 0x27d4eb2du))) / 4294967296.0;',
    '}',
    'float vnoise(float x, int s) {',
    '  float fi = floor(x); float f = x - fi; int i = int(fi);',
    '  float u = f * f * (3.0 - 2.0 * f);',
    '  return mix(vhash(i, s), vhash(i + 1, s), u);',
    '}',
    'void main() {',
    '  float r = length(vLocal) * uOuter;',
    '  if (r <= uInner || r >= uOuter) discard;',
    '  float x = (r - uInner) / (uOuter - uInner);',
    '  float d = smoothstep(0.0, 0.035, x) * (1.0 - smoothstep(0.955, 1.0, x));',
    '  float n = 0.52 + 0.30 * vnoise(x * 23.0, uSeed) + 0.14 * vnoise(x * 97.0, uSeed + 101)',
    '          + 0.10 * vnoise(x * 389.0, uSeed + 211);',
    '  d *= uOpacity * min(1.15, n);',
    '  for (int g = 0; g < 8; g++) {',
    '    if (g >= uGapN) break;',
    '    d *= smoothstep(uGaps[g].y * 0.55, uGaps[g].y, abs(x - uGaps[g].x));',
    '  }',
    '  d = clamp(d, 0.0, 0.999);',
    '  if (d < 0.003) discard;',
    '  float depth = dot(vRel, uFwd);',
    '  gl_FragDepth = clamp(log2(max(uNear, depth) / uNear) * uInvLogRange, 0.0, 1.0);',
    /* Seen through at a slant, tau / mu. */
    '  vec3 view = normalize(vRel);',
    '  float mu = max(0.03, abs(dot(view, uN)));',
    '  float a = 1.0 - pow(1.0 - d, 1.0 / mu);',
    /* UP CLOSE THE SHEET IS THE ROCK. From inside a ring every fragment
     * is seen nearly edge-on, so tau / mu drives the sheet opaque and it
     * paints straight over the chunks it stands for — measured, 160 rocks
     * queued and none of them visible. Within the radius main.js draws
     * real chunks in, the sheet steps aside for them. */
    '  a *= smoothstep(uFade.x, uFade.y, length(vRel));',
    '  if (a < 0.002) discard;',
    /* Which face you are looking at. */
    '  float sunN = dot(uSunDir, uN);',
    '  float elev = abs(sunN);',
    '  bool litFace = sunN * dot(-view, uN) > 0.0;',
    '  float lum = litFace ? (0.30 + 0.75 * sqrt(elev))',
    '                      : (0.06 + 0.55 * sqrt(elev) * (1.0 - d));',
    /* The planet\'s shadow, in planet-centred km. */
    '  vec3 P = (uE1 * vLocal.x + uE2 * vLocal.y) * uOuter;',
    '  float tt = dot(-P, uSunDir);',
    '  if (tt > 0.0) {',
    '    float miss = length(-P - uSunDir * tt);',
    '    lum *= mix(0.04, 1.0, smoothstep(uPlanetR * 0.985, uPlanetR * 1.02, miss));',
    '  }',
    '  frag = vec4(uColor * lum, a);',
    '}'
  ].join('\n');

  /* ---- plumbing --------------------------------------------------------- */

  function compile(gl, type, src, label) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      /* Shader errors are otherwise silent and the screen simply stays
       * black, which is a miserable thing to debug. Say which shader, and
       * hand back the driver's own message. */
      var log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error('gl.js: ' + label + ' shader failed to compile:\n' + log);
    }
    return s;
  }

  function link(gl, vsSrc, fsSrc, label) {
    var p = gl.createProgram();
    var vs = compile(gl, gl.VERTEX_SHADER, vsSrc, label + ' vertex');
    var fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc, label + ' fragment');
    gl.attachShader(p, vs); gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('gl.js: ' + label + ' failed to link:\n' + gl.getProgramInfoLog(p));
    }
    gl.deleteShader(vs); gl.deleteShader(fs);
    return p;
  }

  function uniforms(gl, program, names) {
    var u = {};
    for (var i = 0; i < names.length; i++) {
      u[names[i]] = gl.getUniformLocation(program, names[i]);
    }
    return u;
  }

  /* '#rrggbb' -> [r,g,b] in 0..1. The generator speaks CSS hex and there is
   * no reason to make it stop. */
  function rgb(hex, fallback) {
    if (typeof hex !== 'string' || hex.charAt(0) !== '#' || hex.length !== 7) {
      return fallback || [0.6, 0.65, 0.72];
    }
    var n = parseInt(hex.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  /* ---- the layer -------------------------------------------------------- */

  var gl = null, canvas = null, prog = null, uni = null, quad = null, vao = null;
  var skyProg = null, skyUni = null, groundSky = null;
  var stellarProg = null, stellarUni = null;
  var LOOP_PBUF = new Float32Array(LOOP_N * LOOP_S * 3), LOOP_ABUF = new Float32Array(LOOP_N * 4),
      LOOP_XBUF = new Float32Array(LOOP_N * 4);
  var wallProg = null, wallUni = null, wallQ = null;
  var footProg = null, footUni = null, foot = null;   // THE FOOTPRINT (sixth round)
  /* The glow pass's resources — see POST. `post` stays null when any of it
   * failed, and then every frame goes straight to the canvas as before. */
  var post = null;
  var glowOn = true;
  var queue = [], vw = 0, vh = 0;
  var terrainBake = null;   // BAKED TERRAIN: null when this card or build cannot
  var starProg = null, starUni = null, starVao = null, starCount = 0;
  /* A star up close (1.8.2): its own program, see starsurface.js. Null if
   * starsurface.js is missing or its shader would not build, and then
   * stars are drawn as the plain discs they always were. */
  var ssProg = null, ssUni = null, ssTex = null;
  /* Which light the surface is drawn in: 0 white light, the eye's view,
   * except in the star view (starviewer.js), which picks a filter for the
   * frame it draws. Put back to white by every GL.begin, so nothing else
   * ever inherits a filter. */
  var ssMode = 0;
  /* The cockpit filter this frame, and what glows in it (glassview.js). */
  var glass = null, glassProgs = null, glowQueue = [], glowData = null;
  var meshProg = null, meshUni = null, meshQueue = [], meshSeq = 0;
  var panelProg = null, panelUni = null, panelVao = null, panelBuf = null;
  var panelQueue = [], panelSlots = [];
  var ringProg = null, ringUni = null, ringVao = null, ringQueue = [];
  /* Tears (2026-10-21): the lens, the tear quads, and the lightning. */
  var tearN = 0, tearA = new Float32Array(16), tearK = new Float32Array(16);
  var tearProg = null, tearUni = null, tearVao = null, tearQueue = [];
  var boltProg = null, boltUni = null, boltVao = null, boltBuf = null, boltQueue = [];

  /* The logarithmic depth range. NEAR is ten centimetres, because the
   * cockpit view sits about a metre from its own console; FAR is far past
   * anything a system contains. Everything in between distributes evenly
   * across the buffer, which linear depth cannot begin to do over fourteen
   * orders of magnitude. */
  var ZERO3 = { x: 0, y: 0, z: 0 };
  var DEPTH_NEAR = 1e-4;                                  // km
  var DEPTH_FAR = 1e10;                                   // km
  var INV_LOG_RANGE = 1 / Math.log2(DEPTH_FAR / DEPTH_NEAR);

  /* Returns false rather than throwing when WebGL2 is missing. The 2D
   * renderer is still complete and still correct, so an old driver should
   * cost you weather, not the game. */
  GL.init = function (glCanvas) {
    canvas = glCanvas;
    /* 'high-performance', not 'low-power'. On a laptop with an integrated
     * and a discrete GPU this hint is what the browser reads to choose
     * between them, and 'low-power' meant the discrete card was never
     * picked even when it was there. Electron's own
     * force_high_performance_gpu switch (electron/main.js) is the
     * process-wide half of the same request; a context asking for
     * low-power can undercut it, so the two have to agree. It is a hint,
     * not a command: with one GPU it changes nothing. */
    try {
      gl = canvas.getContext('webgl2', {
        /* antialias OFF on the canvas: the world is drawn into a
         * multisampled offscreen buffer instead (see POST), and paying for
         * both would double the memory for nothing. The one cost: if the
         * offscreen buffer cannot be made, edges go unsmoothed. */
        alpha: false, antialias: false, depth: true,
        premultipliedAlpha: false, powerPreference: 'high-performance'
      });
    } catch (e) { gl = null; }
    if (!gl) { GL.available = false; return false; }

    /* WHICH CHIP WE ACTUALLY GOT. A frame time measured on a dual-GPU
     * laptop means nothing until you know which adapter produced it, and
     * the hint above is a request, not a guarantee. Recorded once, never
     * per frame. Null where the browser withholds it. */
    GL.adapter = null;
    try {
      var dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) GL.adapter = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
    } catch (e) { GL.adapter = null; }

    try {
      /* The planet program that reads the terrain bake, if it links and
       * the card can render to half floats; otherwise the one it was
       * made from, which never needs either (BAKED TERRAIN). */
      prog = null; terrainBake = null;
      if (FRAG_BODY_BAKED && FRAG_TERRAIN_BAKE && gl.getExtension('EXT_color_buffer_float')) {
        try {
          prog = link(gl, VERT_BODY, FRAG_BODY_BAKED, 'body (baked terrain)');
          var bp = link(gl, VERT_TERRAIN_BAKE, FRAG_TERRAIN_BAKE, 'terrain bake');
          terrainBake = { prog: bp, uni: uniforms(gl, bp, ['uSeed', 'uSpinAxis', 'uFace', 'uSize']),
                          vao: gl.createVertexArray(), fbo: gl.createFramebuffer(),
                          blank: null, worlds: {}, order: [], faces: 0, frame: 0, failed: false };
        } catch (e) {
          if (global.console) console.warn(e.message + '\n(planets work out their terrain live)');
          prog = null; terrainBake = null;
        }
      }
      if (!prog) prog = link(gl, VERT_BODY, FRAG_BODY, 'body');
      starProg = link(gl, VERT_STARS, FRAG_STARS, 'stars');
      starUni = uniforms(gl, starProg, ['uRight', 'uUp', 'uFwd', 'uFlen',
                                        'uCenterPx', 'uViewportPx', 'uHead', 'uBeta',
                                        'uTear', 'uTearK', 'uTearN', 'uImage', 'uSkyK']);
      meshProg = link(gl, VERT_MESH, FRAG_MESH, 'mesh');
      meshUni = uniforms(gl, meshProg, ['uModelRel', 'uRot', 'uScale',
                                        'uRight', 'uUp', 'uFwd', 'uFlen',
                                        'uCenterPx', 'uViewportPx', 'uSunDir',
                                        'uNear', 'uInvLogRange', 'uIndoors', 'uSkyFill', 'uSheen', 'uSunK', 'uBay',
                                        'uGlow', 'uWind',
                                        'uAlpha', 'uCut', 'uCutR', 'uCutRim',
                                        'uCutBand', 'uCutUp', 'uCutCap', 'uCutFloor',
                                        'uBoxO', 'uBoxA', 'uBoxB', 'uBoxU', 'uBoxD', 'uBoxTop',
                                        'uPaint', 'uTrim', 'uSurf', 'uSurfT', 'uSurfK',
                                        'uTear', 'uTearK', 'uTearN', 'uLamps', 'uLampK']);
    } catch (e) {
      if (global.console) console.error(e.message);
      GL.available = false; gl = null; return false;
    }

    initStarSurface();
    uni = uniforms(gl, prog, ['uCenterPx', 'uQuadPx', 'uViewportPx', 'uPad',
                              'uRight', 'uUp', 'uFwd', 'uSunDir', 'uColor',
                              'uIsStar', 'uAtmo', 'uAtmoColor', 'uCloud',
                              'uSeed', 'uSpinAxis', 'uSpinPhase', 'uDeckPhase',
                              'uBandPhase', 'uShearPhase',
                              'uStormSalt', 'uStormSaltPrev', 'uStormSlow',
                              'uStormPhase', 'uFlashGain',
                              'uWeather', 'uFlow', 'uCy', 'uCyB', 'uCenterDepth', 'uWorldRadius',
                              'uNear', 'uInvLogRange', 'uBanded', 'uBand',
                              'uOcean', 'uSeaColor', 'uIce', 'uClimate',
                              'uCenterRel', 'uScreenPx', 'uFlen',
                              'uHoleRel', 'uHoleR', 'uHoleDepth', 'uHaloPush',
                              'uSeaRel', 'uSeaE', 'uSeaN', 'uSeaK', 'uSeaPost',
                              'uConeS', 'uConeR', 'uSkyA', 'uSkyUp', 'uSkySun',
                              'uSkyC', 'uSkyD', 'uSkyVeil',
                              'uBoxO', 'uBoxA', 'uBoxB', 'uBoxU', 'uBoxD', 'uBoxTop',
                              'uGdOn', 'uGdAnchorRel', 'uGdCell', 'uGdFrac', 'uGdCq', 'uBio',
                              'uTear', 'uTearK', 'uTearN',
                              'uMag', 'uAurA', 'uAurB', 'uAurT', 'uHaloH',
                              'uTerrain', 'uTerrK']);
    if (terrainBake) {
      gl.useProgram(prog);
      gl.uniform1i(uni.uTerrain, BAKE_UNIT);
      /* A sampler with nothing on its unit draws, but warns; a 1x1 blank
       * stands in on the worlds with no bake (uTerrK.x = 0 never reads it). */
      terrainBake.blank = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + BAKE_UNIT);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, terrainBake.blank);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RG16F, 1, 1);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.activeTexture(gl.TEXTURE0);
    }

    /* The pit wall (GL.queueGroundWall): one full-screen pass. */
    try {
      wallProg = link(gl, VERT_BODY, FRAG_WALL, 'wall');
      wallUni = uniforms(gl, wallProg, ['uWS', 'uWR', 'uRight', 'uUp', 'uFwd', 'uScreenPx',
                                        'uFlen', 'uCenterPx', 'uQuadPx', 'uViewportPx', 'uNear', 'uInvLogRange',
                                        'uWEnt', 'uWE', 'uWN', 'uWU', 'uWRoomA', 'uWRoomB',
                                        'uWShip', 'uWFold', 'uWPh3', 'uSunDir', 'uWPlanet', 'uWRim', 'uWFill', 'uWRockA', 'uWRockB',
                                        'uWMask', 'uWMaskB']);
    } catch (e) { wallProg = null; if (global.console) console.error(e.message); }
    /* Its footprint pass (THE FOOTPRINT). Its own try: without it the
     * street keeps its band everywhere, as before the sixth round. */
    try {
      var aPosLoc = meshProg ? gl.getAttribLocation(meshProg, 'aPos') : -1;
      if (aPosLoc >= 0) {
        footProg = link(gl, vertFootSrc(aPosLoc), FRAG_FOOT, 'footprint');
        footUni = uniforms(gl, footProg, ['uFOff', 'uFRot', 'uFScale', 'uFBox', 'uFCurv', 'uFMin']);
      }
    } catch (e) { footProg = null; if (global.console) console.error(e.message); }

    /* The ground sky pass (GL.drawGroundSky). Its own try: a sky that
     * fails to compile costs the sky, not the world. */
    try {
      skyProg = link(gl, VERT_BODY, FRAG_SKY, 'sky');
      skyUni = uniforms(gl, skyProg, ['uCenterPx', 'uQuadPx', 'uViewportPx',
                                      'uRight', 'uUp', 'uFwd', 'uScreenPx', 'uFlen',
                                      'uSkyA', 'uSkyUp', 'uSkySun', 'uSkyC', 'uSkyD']);
    } catch (e) { skyProg = null; if (global.console) console.error(e.message); }
    /* The star that does something (FRAG_STELLAR). Its own try: a driver
     * that will not build it leaves stars to the body pass's plain disc,
     * which is what they were until now. */
    try {
      stellarProg = link(gl, VERT_BODY, FRAG_STELLAR, 'stellar');
      stellarUni = uniforms(gl, stellarProg, ['uCenterPx', 'uQuadPx', 'uViewportPx',
                                              'uScreenPx', 'uFlen', 'uPad', 'uRight', 'uUp', 'uFwd',
                                              'uColor', 'uCenterRel', 'uWorldRadius', 'uNear', 'uInvLogRange',
                                              'uSkyVeil', 'uStarA', 'uStarB', 'uSpinE1', 'uSpinE2', 'uSpinA',
                                              'uLoopP', 'uLoopA', 'uLoopX', 'uLoopN', 'uLoopExt']);
    } catch (e) { stellarProg = null; if (global.console) console.error(e.message); }

    quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER,
                  new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    var loc = gl.getAttribLocation(prog, 'aCorner');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    /* The panel pass. Six vertices per panel — two triangles — rebuilt every
     * frame into one dynamic buffer, because a console has a handful of
     * screens and they move with the ship every single frame. There is
     * nothing here worth caching. */
    try {
      panelProg = link(gl, VERT_PANEL, FRAG_PANEL, 'panel');
      panelUni = uniforms(gl, panelProg, ['uRight', 'uUp', 'uFwd', 'uFlen',
                                          'uCenterPx', 'uViewportPx',
                                          'uNear', 'uInvLogRange',
                                          'uTex', 'uAlpha']);
      panelBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, panelBuf);
      gl.bufferData(gl.ARRAY_BUFFER, 6 * 5 * 4, gl.DYNAMIC_DRAW);
      panelVao = gl.createVertexArray();
      gl.bindVertexArray(panelVao);
      var pPos = gl.getAttribLocation(panelProg, 'aPos');
      var pUV = gl.getAttribLocation(panelProg, 'aUV');
      if (pPos >= 0) {
        gl.enableVertexAttribArray(pPos);
        gl.vertexAttribPointer(pPos, 3, gl.FLOAT, false, 20, 0);
      }
      if (pUV >= 0) {
        gl.enableVertexAttribArray(pUV);
        gl.vertexAttribPointer(pUV, 2, gl.FLOAT, false, 20, 12);
      }
      gl.bindVertexArray(null);
    } catch (e2) {
      /* A panel program that will not compile must not cost the player the
       * world. The 2D MFD path is still there and still correct — skewed,
       * which is the bug this was meant to fix, but a skewed readout beats
       * a black screen. render.js asks `GL.panels` before using this. */
      if (global.console) console.error(e2.message);
      panelProg = null;
    }
    initFittings();

    try {
      post = {
        extract: link(gl, VERT_POST, FRAG_EXTRACT, 'glow-extract'),
        blur: link(gl, VERT_POST, FRAG_BLUR, 'glow-blur'),
        composite: link(gl, VERT_POST, FRAG_COMPOSITE, 'glow-composite'),
        vao: gl.createVertexArray(),
        w: 0, h: 0
      };
      post.uExtract = uniforms(gl, post.extract, ['uSrc', 'uTexel']);
      post.uBlur = uniforms(gl, post.blur, ['uSrc', 'uStep']);
      post.uComposite = uniforms(gl, post.composite, ['uScene', 'uHalo', 'uGain', 'uBands']);
      post.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
    } catch (e3) {
      if (global.console) console.error(e3.message);
      post = null;
    }

    /* The ring pass. Like panels, allowed to fail on its own: a driver that
     * will not build it costs you rings, not the world. */
    try {
      ringProg = link(gl, VERT_RING, FRAG_RING, 'ring');
      ringUni = uniforms(gl, ringProg, ['uCenterRel', 'uE1', 'uE2', 'uN', 'uOuter',
                                        'uInner', 'uOpacity', 'uPlanetR', 'uSeed',
                                        'uGapN', 'uGaps', 'uColor', 'uSunDir',
                                        'uRight', 'uUp', 'uFwd', 'uFlen',
                                        'uCenterPx', 'uViewportPx',
                                        'uNear', 'uInvLogRange', 'uFade']);
      ringVao = gl.createVertexArray();
      gl.bindVertexArray(ringVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      var rloc = gl.getAttribLocation(ringProg, 'aCorner');
      gl.enableVertexAttribArray(rloc);
      gl.vertexAttribPointer(rloc, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    } catch (e4) {
      if (global.console) console.error(e4.message);
      ringProg = null;
    }

    /* The tear and its lightning. Each allowed to fail alone: a driver that
     * will not build them costs you the look of a wake, and main.js falls
     * back to the 2D cloud (GL.tears false). */
    try {
      tearProg = link(gl, VERT_TEAR, FRAG_TEAR, 'tear');
      tearUni = uniforms(gl, tearProg, ['uCenterPx', 'uQuadPx', 'uViewportPx', 'uDepth',
                                        'uRoll', 'uE', 'uW', 'uH',
                                        'uOpen', 'uGlow', 'uMode', 'uT']);
      tearVao = gl.createVertexArray();
      gl.bindVertexArray(tearVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      var tloc = gl.getAttribLocation(tearProg, 'aCorner');
      gl.enableVertexAttribArray(tloc);
      gl.vertexAttribPointer(tloc, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
    } catch (e5) {
      if (global.console) console.error(e5.message);
      tearProg = null;
    }
    try {
      boltProg = link(gl, VERT_BOLT, FRAG_BOLT, 'bolt');
      boltUni = uniforms(gl, boltProg, ['uViewportPx', 'uDepth', 'uTint']);
      boltBuf = gl.createBuffer();
      boltVao = gl.createVertexArray();
      gl.bindVertexArray(boltVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf);
      var bp = gl.getAttribLocation(boltProg, 'aPx');
      var bw = gl.getAttribLocation(boltProg, 'aW');
      gl.enableVertexAttribArray(bp);
      gl.vertexAttribPointer(bp, 2, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(bw);
      gl.vertexAttribPointer(bw, 4, gl.FLOAT, false, 24, 8);
      gl.bindVertexArray(null);
    } catch (e6) {
      if (global.console) console.error(e6.message);
      boltProg = null;
    }

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    GL.available = true;
    GL.panels = !!panelProg;
    GL.rings = !!ringProg;
    GL.tears = !!(tearProg && boltProg);
    return true;
  };

  GL.available = false;
  /* Defaulted alongside `available`, so a caller can ask before init has run
   * or after it failed without a special case. The panel program is allowed
   * to fail on its own while the rest of the layer still works. */
  GL.panels = false;

  /* Upload the starfield once. It is generated by Render.makeStarfield from
   * the system seed and never changes, so it has no business being rebuilt
   * per frame. */
  GL.setStarfield = function (stars) {
    if (!gl || !stars || !stars.length) return;
    var dirs = new Float32Array(stars.length * 3);
    /* Brightness, size, and the star's own temperature — the last is only
     * read in cruise, where the shader shifts it (see VERT_STARS). */
    var mags = new Float32Array(stars.length * 3);
    var R = global.Render;
    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      dirs[i * 3] = s.d.x; dirs[i * 3 + 1] = s.d.y; dirs[i * 3 + 2] = s.d.z;
      mags[i * 3] = s.b; mags[i * 3 + 1] = Math.max(1, s.size);
      mags[i * 3 + 2] = (R && R.starTemp) ? R.starTemp(s) : 6500;
    }
    starVao = gl.createVertexArray();
    gl.bindVertexArray(starVao);

    var bd = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bd);
    gl.bufferData(gl.ARRAY_BUFFER, dirs, gl.STATIC_DRAW);
    var ld = gl.getAttribLocation(starProg, 'aDir');
    gl.enableVertexAttribArray(ld);
    gl.vertexAttribPointer(ld, 3, gl.FLOAT, false, 0, 0);

    var bm = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, bm);
    gl.bufferData(gl.ARRAY_BUFFER, mags, gl.STATIC_DRAW);
    var lm = gl.getAttribLocation(starProg, 'aMag');
    gl.enableVertexAttribArray(lm);
    gl.vertexAttribPointer(lm, 3, gl.FLOAT, false, 0, 0);

    gl.bindVertexArray(null);
    starCount = stars.length;
  };

  /* The cruise trails (see VERT_TRAIL), drawn now — call it straight after
   * drawStars, so everything later in the frame covers them. `segs` is
   * Render.cruiseTrails' flat list, nine numbers a segment: ax, ay, bx, by
   * in CSS pixels, r, g, b in 0-255, alpha, width in pixels. Compiled on
   * first use and on its own: a trail program that will not build costs the
   * trails, never the rest of the world layer. Returns whether it drew. */
  var trailProg = null, trailUni = null, trailVao = null, trailBuf = null;
  var trailBroken = false, trailData = null;
  /* Half-width of a trail quad: this times the streak's width, plus px. */
  var TRAIL_HW_K = 0.5, TRAIL_HW_PX = 0.75;
  GL.TRAIL_HW_K = TRAIL_HW_K; GL.TRAIL_HW_PX = TRAIL_HW_PX;
  /* One vertex into trailData, no array literal per segment. */
  function trailVert(o, x, y, u, v, r, g, b, a) {
    trailData[o] = x; trailData[o + 1] = y;
    trailData[o + 2] = r; trailData[o + 3] = g; trailData[o + 4] = b; trailData[o + 5] = a;
    trailData[o + 6] = u; trailData[o + 7] = v;
    return o + 8;
  }
  GL.drawTrails = function (segs) {
    if (!gl || trailBroken || !segs || !segs.length) return false;
    if (!trailProg) {
      try {
        trailProg = link(gl, VERT_TRAIL, FRAG_TRAIL, 'trails');
        trailUni = uniforms(gl, trailProg, ['uViewportPx']);
        trailVao = gl.createVertexArray();
        gl.bindVertexArray(trailVao);
        trailBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
        var lp = gl.getAttribLocation(trailProg, 'aPx');
        var lc = gl.getAttribLocation(trailProg, 'aCol');
        var lu = gl.getAttribLocation(trailProg, 'aUV');
        gl.enableVertexAttribArray(lp);
        gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 32, 0);
        gl.enableVertexAttribArray(lc);
        gl.vertexAttribPointer(lc, 4, gl.FLOAT, false, 32, 8);
        gl.enableVertexAttribArray(lu);
        gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 32, 24);
        gl.bindVertexArray(null);
      } catch (e) {
        trailBroken = true;
        if (global.console) console.error(e.message);
        return false;
      }
    }
    var n = Math.floor(segs.length / 9), need = n * 6 * 8;
    if (!trailData || trailData.length < need) trailData = new Float32Array(Math.max(need, 6 * 8 * 1024));
    var o = 0;
    for (var i = 0; i < n; i++) {
      var k = i * 9;
      var ax = segs[k], ay = segs[k + 1], bx = segs[k + 2], by = segs[k + 3];
      var dx = bx - ax, dy = by - ay, L = Math.sqrt(dx * dx + dy * dy);
      if (!(L > 1e-3)) continue;
      /* The quad is the streak's own width plus about a pixel of edge for
       * FRAG_TRAIL to antialias in: a track of light, not a smear. (It was
       * 2.2 times the width plus two pixels, for a gaussian blur.) */
      var hw = segs[k + 8] * TRAIL_HW_K + TRAIL_HW_PX;
      var nx = -dy / L * hw, ny = dx / L * hw;
      var r = segs[k + 4] / 255, g = segs[k + 5] / 255, b = segs[k + 6] / 255, a = segs[k + 7];
      o = trailVert(o, ax + nx, ay + ny, 1, 0, r, g, b, a);
      o = trailVert(o, ax - nx, ay - ny, -1, 0, r, g, b, a);
      o = trailVert(o, bx + nx, by + ny, 1, 1, r, g, b, a);
      o = trailVert(o, bx + nx, by + ny, 1, 1, r, g, b, a);
      o = trailVert(o, ax - nx, ay - ny, -1, 0, r, g, b, a);
      o = trailVert(o, bx - nx, by - ny, -1, 1, r, g, b, a);
    }
    if (!o) return true;
    gl.disable(gl.DEPTH_TEST);
    gl.colorMask(true, true, true, false);     // never the glow mask, as for stars
    gl.useProgram(trailProg);
    gl.bindVertexArray(trailVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, trailBuf);
    gl.bufferData(gl.ARRAY_BUFFER, trailData.subarray(0, o), gl.DYNAMIC_DRAW);
    gl.uniform2f(trailUni.uViewportPx, vw, vh);
    gl.drawArrays(gl.TRIANGLES, 0, o / 8);
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
    return true;
  };

  /* `head` and `beta` are cruise's: the direction of travel and speed over
   * c. Omitted (or beta under 0.02) the sky is the ordinary one. */
  GL.drawStars = function (cam, head, beta) {
    if (!gl || !starVao || !starCount) return;
    /* The backdrop, and nothing is ever behind it — so it neither tests
     * nor writes depth, and everything drawn afterwards simply covers it. */
    gl.disable(gl.DEPTH_TEST);
    /* Stars never touch the glow mask (alpha) — see POST. */
    gl.colorMask(true, true, true, false);
    gl.useProgram(starProg);
    gl.bindVertexArray(starVao);
    gl.uniform3f(starUni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(starUni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(starUni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(starUni.uFlen, cam.flen);
    gl.uniform2f(starUni.uCenterPx, cam.cx, cam.cy);
    gl.uniform2f(starUni.uViewportPx, vw, vh);
    var hd = head || { x: 0, y: 0, z: 1 };
    gl.uniform3f(starUni.uHead, hd.x, hd.y, hd.z);
    gl.uniform1f(starUni.uBeta, (head && beta > 0) ? beta : 0);
    setTearUniforms(starUni);
    gl.uniform1f(starUni.uSkyK, glass ? glass.skyK : 0);
    gl.uniform1f(starUni.uImage, 0);
    gl.drawArrays(gl.POINTS, 0, starCount);
    /* The second images, only when a tear is there to make them. */
    if (tearN) {
      gl.uniform1f(starUni.uImage, 1);
      gl.drawArrays(gl.POINTS, 0, starCount);
    }
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
  };

  /* ---- TEARS (2026-10-21) ------------------------------------------------
   * setTears: the lenses for this frame, set before drawStars. Each is
   * { dir: unit vector from the eye, E: Einstein angle in radians,
   *   arrival: bool, open: 0..1 }. The four strongest are kept.
   * queueTear / queueBolts: the tear's own quad and its lightning, in
   * screen pixels, drawn after the hulls at the tear's depth. */
  function setTearUniforms(u) {
    gl.uniform1i(u.uTearN, tearN);
    if (tearN) {
      gl.uniform4fv(u.uTear, tearA);
      gl.uniform4fv(u.uTearK, tearK);
    }
  }
  GL.setTears = function (list) {
    tearN = 0;
    if (!list || !list.length) return;
    var l = list.slice().sort(function (a, b) { return b.E - a.E; });
    for (var i = 0; i < l.length && tearN < 4; i++) {
      var t = l[i];
      if (!(t.E > 1e-6) || !t.dir) continue;
      var o = tearN * 4;
      tearA[o] = t.dir.x; tearA[o + 1] = t.dir.y; tearA[o + 2] = t.dir.z; tearA[o + 3] = t.E;
      tearK[o] = t.arrival ? 1 : 0; tearK[o + 1] = t.open; tearK[o + 2] = t.dist || 0; tearK[o + 3] = 0;
      tearN++;
    }
  };
  function depth01(km) {
    return Math.max(0, Math.min(1, Math.log2(Math.max(DEPTH_NEAR, km) / DEPTH_NEAR) * INV_LOG_RANGE));
  }
  /* t: { x, y (CSS px), depth (km), E, W, H (px), roll: [across.x, across.y],
   *      arrival, open, glow, time } */
  GL.queueTear = function (t) {
    if (!gl || !tearProg) return false;
    tearQueue.push(t);
    return true;
  };
  /* polys: [{ pts: [[x, y], ...] CSS px, core, halo (px), I, smooth }]; tint [r,g,b] */
  GL.queueBolts = function (polys, tint, depthKm) {
    if (!gl || !boltProg) return false;
    if (polys && polys.length) boltQueue.push({ polys: polys, tint: tint, depth: depthKm });
    return true;
  };

  function drawTears() {
    if (!tearQueue.length || !tearProg) return;
    tearQueue.sort(function (a, b) { return b.depth - a.depth; });
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    /* A tear is a light, not a surface, but it must not bloom the whole
     * frame: kept out of the glow mask like the stars. */
    gl.colorMask(true, true, true, false);
    gl.useProgram(tearProg);
    gl.bindVertexArray(tearVao);
    gl.uniform2f(tearUni.uViewportPx, vw, vh);
    for (var i = 0; i < tearQueue.length; i++) {
      var t = tearQueue[i];
      var quadPx = Math.max(t.E * 2.4 * 2.6 + 6, t.H * 1.3, t.W * 3.5) + 4;
      gl.uniform2f(tearUni.uCenterPx, t.x, t.y);
      gl.uniform1f(tearUni.uQuadPx, quadPx);
      gl.uniform1f(tearUni.uDepth, depth01(t.depth));
      gl.uniform2f(tearUni.uRoll, t.roll[0], t.roll[1]);
      gl.uniform1f(tearUni.uE, t.E);
      gl.uniform1f(tearUni.uW, t.W);
      gl.uniform1f(tearUni.uH, t.H);
      gl.uniform1f(tearUni.uOpen, t.open);
      gl.uniform1f(tearUni.uGlow, t.glow);
      gl.uniform1f(tearUni.uMode, t.arrival ? 1 : 0);
      gl.uniform1f(tearUni.uT, t.time % 1000);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  function drawBolts() {
    if (!boltQueue.length || !boltProg) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.colorMask(true, true, true, false);
    gl.useProgram(boltProg);
    gl.bindVertexArray(boltVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf);
    gl.uniform2f(boltUni.uViewportPx, vw, vh);
    for (var q = 0; q < boltQueue.length; q++) {
      var b = boltQueue[q], v = [];
      for (var i = 0; i < b.polys.length; i++) {
        var br = b.polys[i], pts = br.pts, half = br.halo * 3;
        for (var k = 0; k < pts.length - 1; k++) {
          var p0 = pts[k], p1 = pts[k + 1];
          var dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.sqrt(dx * dx + dy * dy) || 1e-6;
          /* stretched a core's width past each end so joints do not gap -
           * lightning's joints, which are sharp. A field line's are not
           * (`smooth`, fieldlines.js): there the overlap, added light on
           * added light, was a bright bead at every sample along it. */
          var over = br.smooth ? 0 : br.core, tx = dx / len * over, ty = dy / len * over;
          var nx = -dy / len * half, ny = dx / len * half;
          var ax = p0[0] - tx, ay = p0[1] - ty, bx = p1[0] + tx, by = p1[1] + ty;
          v.push(ax + nx, ay + ny, half, br.core, br.halo, br.I,
                 ax - nx, ay - ny, -half, br.core, br.halo, br.I,
                 bx + nx, by + ny, half, br.core, br.halo, br.I,
                 bx + nx, by + ny, half, br.core, br.halo, br.I,
                 ax - nx, ay - ny, -half, br.core, br.halo, br.I,
                 bx - nx, by - ny, -half, br.core, br.halo, br.I);
        }
      }
      if (!v.length) continue;
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW);
      gl.uniform1f(boltUni.uDepth, depth01(b.depth));
      gl.uniform3f(boltUni.uTint, b.tint[0], b.tint[1], b.tint[2]);
      gl.drawArrays(gl.TRIANGLES, 0, v.length / 6);
    }
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* Upload a hull once, expanded to flat triangles.
   *
   * The renderer's mesh format is indexed with ONE COLOUR PER FACE, which
   * an indexed draw cannot express — a shared vertex would have to carry
   * three different colours at once. So the mesh is expanded: three
   * vertices per triangle, each carrying that triangle's own normal and
   * colour. It costs memory (a liner is 11k vertices instead of 6.7k) and
   * buys flat shading that matches the 2D renderer exactly, which is the
   * whole point — a hull has to look like itself in both.
   *
   * Cached on the mesh object itself. Meshes are memoised upstream in
   * render.js (LIB_CACHE, SHIP_MESHES) so object identity is stable, which
   * makes the mesh its own cache key and saves inventing an id scheme for
   * something that already has one. */
  /* PACKED, NOT ELEVEN FLOATS A CORNER (2026-12-22). Every corner used to
   * carry its position, normal and colour as three floats each and its
   * glow and opacity as one more each: 44 bytes, 132 a triangle, and a
   * station of 94k triangles held 12 MB on the card for that alone. Only
   * the position needs a float. The rest is packed into one 12-byte
   * record per corner:
   *
   *   bytes 0-3   the normal, 10 bits a component (INT_2_10_10_10_REV,
   *               normalised): steps of 1/511, a fifth of a percent, which
   *               the lighting cannot show. The shaders normalise it.
   *   bytes 4-6   the colour, a byte a channel. Face colours are #rrggbb,
   *               so a byte is exactly what they were; per-corner colours
   *               (vcol, the pit wall's rock beds) are rounded to 1/255.
   *   byte 7      the opacity: glass is h/15, and h/15 is 17h/255 exactly.
   *   byte 8      glow, 0 or 1 - exact.
   *   bytes 9-11  padding, so each record starts on four bytes.
   *
   * 24 bytes a corner in all, 45% less on the card, and the same picture.
   * The shaders do not change: a normalised byte or 10-bit field arrives
   * in the vertex shader as the float it stands for. Astra, 2026-12-22,
   * of the RX 540's 4 GB: "anything that will speed up the game". */
  var CORNER_BYTES = 12;
  function packNormal(x, y, z) {
    function q(v) { return Math.round(Math.max(-1, Math.min(1, v)) * 511) & 0x3ff; }
    return (q(x) | (q(y) << 10) | (q(z) << 20)) >>> 0;
  }
  function packUnit(v) { return Math.round(Math.max(0, Math.min(1, v)) * 255); }
  GL._packNormal = packNormal;      // for test/meshpack.test.js
  GL._packUnit = packUnit;
  GL._CORNER_BYTES = CORNER_BYTES;
  /* The packing as plain arrays, with no GL: what uploadMesh puts on the
   * card, so a test can read it back. */
  function packMeshCorners(mesh) {
    var tris = mesh.f.length;
    var pos = new Float32Array(tris * 9);
    var rec = new ArrayBuffer(tris * 3 * CORNER_BYTES);
    var rw = new Uint32Array(rec), rb = new Uint8Array(rec);

    for (var i = 0; i < tris; i++) {
      var f = mesh.f[i];
      var a = mesh.v[f[0]], b = mesh.v[f[1]], c = mesh.v[f[2]];
      // Face normal, from the winding as authored. The shader turns it to
      // face the camera, so which way it points here does not matter.
      var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      var wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;

      /* The face-material prefixes. '!' is emissive, '~h' is glass at
       * opacity h/15 — see FACE_MATERIALS in render.js, which is where the
       * convention is documented and where paintMesh parses the identical
       * two characters for the 2D path. Parsed in both rather than shared,
       * because gl.js loads without render.js and should keep doing so. */
      var raw = String((mesh.c && mesh.c[i]) || '#b8c6d8');
      var lit = raw.charAt(0) === '!';
      var glass = raw.charAt(0) === '~';
      var fa = 1;
      if (glass) {
        var h = parseInt(raw.charAt(1), 16);
        fa = (h >= 0 && h <= 15) ? h / 15 : 1;
        raw = raw.slice(2);
      } else if (lit) {
        raw = raw.slice(1);
      }
      var rgbv = rgb(raw);
      var faceN = packNormal(nx, ny, nz);
      var faceR = packUnit(rgbv[0]), faceG = packUnit(rgbv[1]), faceB = packUnit(rgbv[2]);
      var alpha8 = packUnit(fa);

      var tri = [a, b, c];
      for (var k = 0; k < 3; k++) {
        var o = i * 9 + k * 3, corner = i * 3 + k, bo = corner * CORNER_BYTES;
        pos[o] = tri[k][0]; pos[o + 1] = tri[k][1]; pos[o + 2] = tri[k][2];
        /* A mesh may carry its own per-vertex normals (`vn`, parallel to
         * `v`) for a curved surface that should shade smoothly rather than
         * by facet — the ground-port pit wall, whose 48 flat facets read as
         * spokes radiating from the ship (2026-11-02, third round). */
        var vnk = mesh.vn ? mesh.vn[f[k]] : null;
        rw[bo >> 2] = vnk ? packNormal(vnk[0], vnk[1], vnk[2]) : faceN;
        /* And its own per-vertex colours (`vcol`, [r, g, b] 0..1 parallel
         * to `v`), so a colour can change across a face rather than at its
         * edge: the pit wall's rock beds, which coloured by face stepped
         * round the pit like a staircase. */
        var vck = mesh.vcol ? mesh.vcol[f[k]] : null;
        if (vck) { rb[bo + 4] = packUnit(vck[0]); rb[bo + 5] = packUnit(vck[1]); rb[bo + 6] = packUnit(vck[2]); }
        else { rb[bo + 4] = faceR; rb[bo + 5] = faceG; rb[bo + 6] = faceB; }
        rb[bo + 7] = alpha8;
        rb[bo + 8] = lit ? 255 : 0;
      }
    }
    return { pos: pos, rec: rec };
  }
  GL._packMeshCorners = packMeshCorners;

  function uploadMesh(mesh) {
    if (mesh._gl) return mesh._gl;
    var tris = mesh.f.length;
    var packed = packMeshCorners(mesh);

    var vaoM = gl.createVertexArray();
    var bufs = [];
    gl.bindVertexArray(vaoM);
    function attr(data, name, n) {
      var b = gl.createBuffer();
      bufs.push(b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      var l = gl.getAttribLocation(meshProg, name);
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); }
    }
    attr(packed.pos, 'aPos', 3);
    /* The packed record: one buffer, four attributes read out of it. */
    var rbuf = gl.createBuffer();
    bufs.push(rbuf);
    gl.bindBuffer(gl.ARRAY_BUFFER, rbuf);
    gl.bufferData(gl.ARRAY_BUFFER, packed.rec, gl.STATIC_DRAW);
    function field(name, n, type, offset) {
      var l = gl.getAttribLocation(meshProg, name);
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, type, true, CORNER_BYTES, offset); }
    }
    field('aNrm', 4, gl.INT_2_10_10_10_REV, 0);   // the shader reads .xyz of it
    field('aCol', 3, gl.UNSIGNED_BYTE, 4);
    field('aAlpha', 1, gl.UNSIGNED_BYTE, 7);
    field('aEmis', 1, gl.UNSIGNED_BYTE, 8);
    /* A face's material and its quad's own metres (walk.js meshFor), for
     * SURF_GLSL surfMat. Only meshes that carry them pay for them: with the
     * arrays left off, the shader reads 0 and plates the face as before. */
    if (mesh.mat) {
      var mat = new Float32Array(tris * 3), qd = new Float32Array(tris * 12);
      for (var mi = 0; mi < tris; mi++) {
        var mf = mesh.f[mi], mc = mesh.mat[mi] || 0;
        for (var mk = 0; mk < 3; mk++) {
          mat[mi * 3 + mk] = mc;
          var uq = mesh.uvq ? mesh.uvq[mf[mk]] : null;
          if (uq) { var qo = (mi * 3 + mk) * 4; qd[qo] = uq[0]; qd[qo + 1] = uq[1]; qd[qo + 2] = uq[2]; qd[qo + 3] = uq[3]; }
        }
      }
      attr(mat, 'aMat', 1); attr(qd, 'aQuad', 4);
    }
    gl.bindVertexArray(null);

    mesh._gl = { vao: vaoM, count: tris * 3, id: ++meshSeq, bufs: bufs };
    if (MESH_FREE) MESH_FREE.register(mesh, { ctx: gl, vao: vaoM, bufs: bufs }, mesh);
    return mesh._gl;
  }

  /* GIVEN BACK WHEN NOBODY HOLDS IT (2026-12-22). A mesh's buffers live on
   * the card for as long as the mesh object does - and longer: a WebGL
   * buffer is not freed when the object that named it is collected, so a
   * mesh dropped by any cache (ARMED_CACHE lets its oldest go at 96, the
   * station models go when you leave their system) left its five buffers on
   * the card for the session. Each upload is registered against its mesh,
   * and when the mesh is collected its buffers and vertex array are
   * deleted. releaseMesh, which frees them on purpose, takes the mesh off
   * the register first. Where the engine has no FinalizationRegistry,
   * nothing changes. */
  var MESH_FREE = (typeof FinalizationRegistry !== 'undefined')
    ? new FinalizationRegistry(function (h) {
        if (!gl || h.ctx !== gl) return;
        for (var i = 0; i < h.bufs.length; i++) gl.deleteBuffer(h.bufs[i]);
        gl.deleteVertexArray(h.vao);
        GL.meshesFreed = (GL.meshesFreed || 0) + 1;
      })
    : null;

  /* GIVE A MESH'S VIDEO MEMORY BACK. Every other mesh in the game is built
   * once and lives for the session, so nothing ever needed this. The cut
   * greebles are rebuilt whenever the camera moves far enough to move the
   * cut, and each rebuild is a fresh object — without this, every notch of
   * the wheel would leave five buffers behind on the card for good. */
  GL.releaseMesh = function (mesh) {
    if (!gl || !mesh || !mesh._gl) return;
    if (MESH_FREE) MESH_FREE.unregister(mesh);
    var g = mesh._gl;
    for (var i = 0; g.bufs && i < g.bufs.length; i++) gl.deleteBuffer(g.bufs[i]);
    gl.deleteVertexArray(g.vao);
    mesh._gl = null;
    mesh._bs = null;        // and its bounding sphere (meshSphere), with it
  };

  /* Queue one hull. `frame` is the renderer's own {pos, right, up, fwd} —
   * the same object paintMesh takes — and `scale` its length in km. */
  /* WHETHER THE EYE IS INDOORS, for everything queued until it is cleared.
   * A flag rather than an argument on queueMesh because the callers that
   * matter — every drawPortPart, every door leaf, the interior — would all
   * have to pass it through identically, and one that forgot would light a
   * wall by the sun in a room with no sun in it. main.js sets it around the
   * station it is inside and clears it after. */
  var indoorsFlag = 0;
  /* A sun highlight for the meshes queued while it is set (the sea
   * platform's domes, render.js drawSeaDomes); 0 for everything else. */
  var sheenFlag = 0;
  GL.setSheen = function (k) { sheenFlag = k > 0 ? k : 0; };

  /* LIT BY THE BAY, NOT THE SUN (2027-01-01), for the meshes queued while
   * it is set: what a ground port has under the street, seen down through
   * the cutaway from above it. The eye is out in the daylight, so the port
   * is lit as an outside, and a door hundreds of metres underground took
   * the sun's direction: one face of it bright and the back of the same
   * door 0.26 of its paint, which on dark plate is black. The bay has lamps.
   * So most of the light is theirs and comes from no side in particular
   * (BAY_FILL), and a little is left directional (BAY_SUN) or a door and
   * its edges run into one flat shape. Between them a face is 0.86 to
   * 1.03 of its paint whichever way it is turned, which is what the sun
   * gives the side it is on (0.96), so neither side reads as the back.
   *
   * A HEIGHT and not a yes or no: it was the doors alone for an hour, and
   * the walls round them stayed black. The walls are one mesh with the town
   * over them, which does stand in the sun, so the shader has to be told
   * where the street is: `z`, km up the port's own axis, null for off. */
  var BAY_FILL = 0.60, BAY_SUN = 0.25;
  /* Lower than anything is: the plain daylight every other mesh has. */
  var BAY_OFF = -1e9;
  var bayLitZ = null;
  GL.setBayLit = function (z) { bayLitZ = typeof z === 'number' && isFinite(z) ? z : null; };
  /* A hull's flood lamps, for the meshes queued while it is set: 24
   * floats, six of x, y, z and reach in the MESH'S OWN UNITS (render.js
   * hullLampUniform), or null. Scaled to km at the draw, where the mesh's
   * scale is known. Set and cleared round one ship, as the surface is. */
  var lampFlag = null, LAMP_KM = new Float32Array(24);
  GL.setLamps = function (u) { lampFlag = (u && u.length === 24) ? u : null; };
  /* A STATION'S SURFACE DETAIL (SURF_GLSL), for the meshes queued while it
   * is set: { seed, style } or null. Set and cleared by main.js round one
   * station's meshes, exactly as setIndoors and the accent are, so a ship
   * berthed in her and every other station keep their own look. */
  var surfFlag = null;
  var SURF_STYLE = { outlaw: 1, fleet: 2 };
  /* `ship` (2026-11-10): a hull, outside or in. Outside, `k` shrinks the
   * plating to her size (render.js shipSurface): a station's plate is 8 m,
   * a courier's 2. No windows and no hexes on a hull; hatches instead.
   * `town` (2026-12-24): buildings on the ground, whose walls have rooms
   * behind them. The only meshes that wear the window rows. */
  GL.setSurface = function (s) {
    surfFlag = s ? { seed: (s.seed || 0) % 1000, style: SURF_STYLE[s.style] || 0, up: s.up === 'y' ? 1 : 0,
                     ship: s.ship ? 1 : 0, k: s.k > 0 ? s.k : 1, town: s.town ? 1 : 0 } : null;
  };
  /* What is set, and putting it back: a ship drawn in the middle of a
   * station's meshes restores the station's surface after her. */
  GL.getSurface = function () { return surfFlag; };
  GL.putSurface = function (f) { surfFlag = f || null; };
  GL.setIndoors = function (on) { indoorsFlag = !on ? 0 : (typeof on === 'number' ? on : 1); };

  /* THE CUTAWAY, for everything queued until it is cleared — the same
   * set-and-clear shape as setIndoors, for the same reason.
   *
   * Astra: "a zoomout maybe creates a cutaway in the section containing
   * the ship, and the perspective from how far back you are determines how
   * much station gets cut away". So the boom is no longer stopped at the
   * wall; the wall is opened instead. The shape is a CONE from the ship to
   * the eye, narrow at the ship and widening toward the camera by however
   * far the boom has gone past the wall — pull back further and more of
   * the station opens. A cone rather than a slicing plane because a plane
   * takes away the deck the ship is standing on whenever the camera looks
   * down at it, and a cone only ever takes what is actually in the way.
   *
   * `cut` is { pos (world, km), rShip, rEye (km), rim (fraction), color
   * [r,g,b] } or null. main.js sets it around the station the ship is in
   * and clears it after, so the ship itself and everything outside that
   * station are never cut. */
  /* Safety orange, darkened: FE2's cutaway diagrams hatched a section in a
   * flat warm colour, and it has to read against grey plating, black
   * Syndicate hulls and pale fleet paint alike. */
  var CUT_RIM = [1.0, 0.48, 0.12];
  /* The band's ceiling, the quiet zone and how hard it drains — see THE
   * BAND IS CAPPED in FRAG_MESH. Three metres is about an eighth of a hull
   * length: a pen line at berth distance, not a sleeve over every pipe.
   * Starting values chosen by eye on one screenshot, NOT measured across
   * stations (doctrine 6) — if a port reads wrong, tune these first. */
  var CUT_BAND_MAX = 0.003;   // km
  var CUT_QUIET = 0.35;       // fraction of local cone radius
  var CUT_DRAIN = 0.8;        // 0 keeps the colour, 1 is fully grey
  var cutFlag = null;
  GL.setCutaway = function (cut) { cutFlag = cut || null; };

  /* `paint` is render.js's paintRGB result — { p: [r,g,b] | null, t: … }
   * in 0..255 — or absent for yard grey. */
  function paintVec(paint) {
    if (!paint || (!paint.p && !paint.t)) return null;
    var p = paint.p || paint.t, t = paint.t || paint.p;
    return { p: [p[0] / 255, p[1] / 255, p[2] / 255], t: [t[0] / 255, t[1] / 255, t[2] / 255] };
  }

  GL.queueMesh = function (cam, frame, mesh, scale, sunDir, glow, wind, alpha, paint) {
    if (!gl || !meshProg || !mesh || !mesh.f || !mesh.f.length) return false;
    /* The double-precision subtraction that keeps this usable. Everything
     * the shader sees is small; the big numbers never leave JavaScript. */
    var rel = {
      x: frame.pos.x - cam.eye.x,
      y: frame.pos.y - cam.eye.y,
      z: frame.pos.z - cam.eye.z
    };
    meshQueue.push({ mesh: mesh, rel: rel, scale: scale, sun: sunDir,
                     r: frame.right, u: frame.up, f: frame.fwd, cam: cam,
                     glow: (glow > 0 && wind) ? glow : 0,
                     wind: wind || ZERO3,
                     /* Undefined means opaque, not zero. A caller that has
                      * never heard of alpha must not get an invisible hull. */
                     alpha: (typeof alpha === 'number' && alpha >= 0 && alpha < 1)
                            ? alpha : 1,
                     paint: paintVec(paint),
                     /* Set by GL.setIndoors for the frames the eye spends
                      * inside something. Per-mesh rather than per-frame
                      * because a station's hull and the ship parked in it
                      * are both queued on the same frame and only one of
                      * them is being looked at from within. */
                     indoors: indoorsFlag,
                     sheen: sheenFlag,
                     bayZ: bayLitZ,
                     lamps: lampFlag,
                     surf: surfFlag,
                     /* Relative to the eye here, in doubles, for the same
                      * reason `rel` is. */
                     box: (cutFlag && cutFlag.box) ? cutFlag.box : null,
                     cut: (cutFlag && !cutFlag.box) ? {
                       x: cutFlag.pos.x - cam.eye.x,
                       y: cutFlag.pos.y - cam.eye.y,
                       z: cutFlag.pos.z - cam.eye.z,
                       rShip: cutFlag.rShip, rEye: cutFlag.rEye,
                       cap: cutFlag.cap > 0 ? cutFlag.cap : 1e9,
                       rim: cutFlag.rim || 0, color: cutFlag.color || CUT_RIM,
                       /* typeof, not ||, so a caller can ask for 0. */
                       bandMax: typeof cutFlag.bandMax === 'number'
                                ? cutFlag.bandMax : CUT_BAND_MAX,
                       quiet: typeof cutFlag.quiet === 'number'
                              ? cutFlag.quiet : CUT_QUIET,
                       drain: typeof cutFlag.drain === 'number'
                              ? cutFlag.drain : CUT_DRAIN,
                       up: cutFlag.up || ZERO3,
                       floor: cutFlag.up && cutFlag.floor > 0 ? cutFlag.floor : 0
                     } : null });
    return true;
  };

  GL.resize = function (cssW, cssH, dpr) {
    if (!gl) return;
    var pw = Math.max(1, Math.round(cssW * dpr));
    var ph = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw; canvas.height = ph;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
    }
    gl.viewport(0, 0, pw, ph);
    vw = cssW; vh = cssH;      // uniforms speak CSS px, same as Camera does
    if (post && (post.w !== pw || post.h !== ph)) allocatePost(pw, ph);
  };

  /* (Re)build the offscreen targets for a canvas of pw × ph device pixels.
   * Anything that fails drops the whole glow pass rather than half of it:
   * a world drawn into a buffer nobody resolves is a black screen. */
  function allocatePost(pw, ph) {
    freePost();
    try {
      var hw = Math.max(1, pw >> 1), hh = Math.max(1, ph >> 1);
      post.w = pw; post.h = ph; post.hw = hw; post.hh = hh;

      post.msColor = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, post.msColor);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, post.samples, gl.RGBA8, pw, ph);
      post.msDepth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, post.msDepth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, post.samples, gl.DEPTH_COMPONENT24, pw, ph);
      post.msFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, post.msFbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, post.msColor);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, post.msDepth);
      checkFbo('scene');

      post.scene = targetTexture(pw, ph);
      post.halo = [targetTexture(hw, hh), targetTexture(hw, hh)];
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    } catch (e) {
      if (global.console) console.error('glow pass disabled: ' + e.message);
      freePost();
      post = null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
  }

  function targetTexture(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    checkFbo('target');
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { tex: tex, fbo: fbo, w: w, h: h };
  }

  function checkFbo(what) {
    var st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error(what + ' framebuffer incomplete (' + st + ')');
  }

  function freePost() {
    if (!post || !gl) return;
    [post.scene, post.halo && post.halo[0], post.halo && post.halo[1]].forEach(function (t) {
      if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); }
    });
    if (post.msFbo) gl.deleteFramebuffer(post.msFbo);
    if (post.msColor) gl.deleteRenderbuffer(post.msColor);
    if (post.msDepth) gl.deleteRenderbuffer(post.msDepth);
    post.scene = post.halo = post.msFbo = post.msColor = post.msDepth = null;
    post.w = post.h = 0;
  }

  /* Whether the frame goes through the offscreen buffer at all. It does
   * whenever the buffer exists, glow or no glow, because that buffer is
   * also where the antialiasing now lives. */
  function postReady() { return !!(post && post.msFbo); }

  function fullscreen(prog, target, w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
    gl.bindVertexArray(post.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* Resolve the scene, build the halo, put both on the canvas. */
  function finishPost() {
    var pw = post.w, ph = post.h;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, post.msFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, post.scene.fbo);
    gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);

    gl.activeTexture(gl.TEXTURE0);
    if (glowOn) {
      var a = post.halo[0], b = post.halo[1];
      gl.useProgram(post.extract);
      gl.uniform1i(post.uExtract.uSrc, 0);
      gl.uniform2f(post.uExtract.uTexel, 1 / pw, 1 / ph);
      gl.bindTexture(gl.TEXTURE_2D, post.scene.tex);
      fullscreen(post.extract, a.fbo, a.w, a.h);

      gl.useProgram(post.blur);
      gl.uniform1i(post.uBlur.uSrc, 0);
      gl.uniform2f(post.uBlur.uStep, GL.glowSpread / a.w, 0);
      gl.bindTexture(gl.TEXTURE_2D, a.tex);
      fullscreen(post.blur, b.fbo, b.w, b.h);
      gl.useProgram(post.blur);
      gl.uniform2f(post.uBlur.uStep, 0, GL.glowSpread / a.h);
      gl.bindTexture(gl.TEXTURE_2D, b.tex);
      fullscreen(post.blur, a.fbo, a.w, a.h);
    }

    gl.useProgram(post.composite);
    gl.uniform1i(post.uComposite.uScene, 0);
    gl.uniform1i(post.uComposite.uHalo, 1);
    gl.uniform1f(post.uComposite.uGain, glowOn ? GL.glowGain : 0);
    gl.uniform1f(post.uComposite.uBands, GL.glowBands);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, post.halo[0].tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, post.scene.tex);
    fullscreen(post.composite, null, pw, ph);

    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.viewport(0, 0, pw, ph);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* Tuning, set by looking (see the CHANGELOG entry for the numbers it
   * started at and why they moved). Exposed so the options page and a
   * playtest console can both reach them. */
  GL.glowGain = 0.85;
  GL.glowBands = 4;
  GL.glowSpread = 1.0;
  GL.setGlow = function (on) { glowOn = !!on; };
  GL.glowEnabled = function () { return !!(glowOn && postReady()); };

  /* Clear to the same near-black the 2D layer used to paint, so the sky is
   * unchanged on any frame that queues nothing at all. */
  /* The one shaft mouth being cut out of its world this frame. Set by the
   * caller after begin() and cleared with it, so a port that stops being
   * relevant stops punching a hole in the planet on the very next frame
   * rather than leaving one behind. */
  var hole = null;

  /* THE GROUND-PORT SECTION (from the trial line). A box in the port's own
   * frame: everything inside it above the hangar floor is not drawn, so a
   * camera pulled up out of the bay looks down into it the way a cutaway
   * drawing of a building does. `box` is { origin (world km, the ship),
   * a, b, u (unit axes), aMin, aMax, bHalf, zMin (km, from the origin) }. */
  var groundCut = null;
  /* THE GROUND-PORT CONE (2026-11-02): { pos (world km, the ship), rShip,
   * rEye (km) }, the eye end being this frame's eye. Replaces the box for
   * the zoom-out view; the box stays for what else uses it. */
  var groundCone = null;
  GL.setGroundCone = function (bodyId, cone) {
    groundCone = (bodyId && cone) ? { bodyId: bodyId, cone: cone } : null;
  };
  /* The same test as the two shaders, in JS: is `p` (world km) inside the
   * cone between `eye` and `cone.pos`? For render.test, which cannot run
   * GLSL. */
  GL.coneCuts = function (p, eye, cone) {
    var cx = cone.pos.x - eye.x, cy = cone.pos.y - eye.y, cz = cone.pos.z - eye.z;
    var px = p.x - eye.x, py = p.y - eye.y, pz = p.z - eye.z;
    var L2 = Math.max(cx * cx + cy * cy + cz * cz, 1e-12);
    var t = (px * cx + py * cy + pz * cz) / L2;
    if (!(t > 0 && t < 1)) return false;
    var ox = px - cx * t, oy = py - cy * t, oz = pz - cz * t;
    var r = Math.min(cone.rEye + (cone.rShip - cone.rEye) * t, cone.cap > 0 ? cone.cap : 1e9);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) < r;
  };
  /* FRAG_MESH's keyhole band in JS, for the test that holds the street's
   * edge to it: at `p` (world km) seen from `eye`, with the cut flag main.js
   * hands GL.setCutaway, 'cut', 'hot', 'scorched' or null — the shader's
   * own lines, leaving out the deck bubble and the along-the-surface rule. */
  GL.meshBand = function (cut, eye, p) {
    var cx = cut.pos.x - eye.x, cy = cut.pos.y - eye.y, cz = cut.pos.z - eye.z;
    var px = p.x - eye.x, py = p.y - eye.y, pz = p.z - eye.z;
    var L2 = Math.max(cx * cx + cy * cy + cz * cz, 1e-12);
    var t = (px * cx + py * cy + pz * cz) / L2;
    if (!(t > 0 && t < 1)) return null;
    if (cut.up && cut.floor > 0 &&
        (px - cx) * cut.up.x + (py - cy) * cut.up.y + (pz - cz) * cut.up.z < CUT_FLOOR_OVER - cut.floor) return null;
    var r = Math.min(cut.rEye + (cut.rShip - cut.rEye) * t, cut.cap > 0 ? cut.cap : 1e9);
    var ox = px - cx * t, oy = py - cy * t, oz = pz - cz * t, d = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (d < r) return 'cut';
    if (!(d < r * (1 + (cut.rim || 0)))) return null;
    return (d - r) / (r * cut.rim) < 0.35 ? 'hot' : 'scorched';
  };
  GL.setGroundCut = function (bodyId, box) {
    groundCut = (bodyId && box) ? { bodyId: bodyId, box: box } : null;
  };
  function uploadBox(uni, bx, cam) {
    gl.uniform4f(uni.uBoxO, bx.origin.x - cam.eye.x, bx.origin.y - cam.eye.y,
                 bx.origin.z - cam.eye.z, 1);
    gl.uniform3f(uni.uBoxA, bx.a.x, bx.a.y, bx.a.z);
    gl.uniform3f(uni.uBoxB, bx.b.x, bx.b.y, bx.b.z);
    gl.uniform3f(uni.uBoxU, bx.u.x, bx.u.y, bx.u.z);
    gl.uniform4f(uni.uBoxD, bx.aMin, bx.aMax, bx.bHalf, bx.zMin);
    /* A lid, for a box that is a window well rather than a cutaway: unset
     * means open to the sky, as every box was before. */
    gl.uniform1f(uni.uBoxTop, typeof bx.zMax === 'number' ? bx.zMax : 1e9);
  }
  /* `depthKm`, optional, puts a floor in the hole that far down (see the
   * shader); without one the hole is open, as it always was. */
  /* THE SEA AT A PLATFORM: where it is and what stands in it, or null.
   * `port`: { bodyId, pos (world km, on the sea), east, north (unit),
   * posts: [[x, y, half], ...] km in that frame, reach (km round the
   * origin the posts lie within), disp (lift the depth), t (sim s) }.
   * main.js sets it while a platform is near and clears it otherwise. */
  var seaPort = null, seaPostBuf = new Float32Array(SEA_POSTS * 4);
  GL.setSeaPort = function (port) {
    seaPort = port || null;
    if (!seaPort) return;
    if (seaPort.posts !== seaPort._packedFrom) {
      seaPostBuf.fill(0);
      var n = Math.min(SEA_POSTS, seaPort.posts.length);
      for (var i = 0; i < n; i++) {
        seaPostBuf[i * 4] = seaPort.posts[i][0]; seaPostBuf[i * 4 + 1] = seaPort.posts[i][1];
        seaPostBuf[i * 4 + 2] = seaPort.posts[i][2];
      }
      seaPort._packedFrom = seaPort.posts;
    }
  };
  GL.SEA_WAVE_KM = SEA_WAVE_KM; GL.SEA_POSTS = SEA_POSTS;
  function uploadSeaPort(b, cam) {
    if (!seaPort || seaPort.bodyId !== b.id) { gl.uniform4f(uni.uSeaRel, 0, 0, 0, 0); return; }
    gl.uniform4f(uni.uSeaRel, seaPort.pos.x - cam.eye.x, seaPort.pos.y - cam.eye.y,
                 seaPort.pos.z - cam.eye.z, SEA_WAVE_KM);
    gl.uniform3f(uni.uSeaE, seaPort.east.x, seaPort.east.y, seaPort.east.z);
    gl.uniform3f(uni.uSeaN, seaPort.north.x, seaPort.north.y, seaPort.north.z);
    /* Sea time wrapped to an hour of the slowest train's whole periods, so
     * float32 keeps its precision a year into a career. 3200 s carries
     * 64 m waves (6.4 s) round exactly 500 times; the shorter trains do
     * not divide it, and at the wrap they step - once an hour, invisibly
     * small next to the swell itself. */
    var ts = ((seaPort.t % 3200) + 3200) % 3200;
    gl.uniform4f(uni.uSeaK, ts, seaPort.disp ? 1 : 0, 1, seaPort.reach || 0);
    gl.uniform4fv(uni.uSeaPost, seaPostBuf);
  }

  GL.setSurfaceHole = function (bodyId, worldPos, radiusKm, depthKm) {
    hole = (bodyId && worldPos && radiusKm > 0)
      ? { bodyId: bodyId, pos: worldPos, radius: radiusKm, depth: depthKm || 0 } : null;
  };

  /* `bg` is an optional [r,g,b] in 0..1. It exists for one case: the eye
   * inside a world, where the sky is not sky but the rock the room was cut
   * out of. Everything else takes the near-black the 2D layer used to
   * paint, so the sky is unchanged on any frame that queues nothing. */
  GL.begin = function (bg) {
    ssMode = 0;
    glass = null; glowQueue.length = 0;
    fit.cam = null; fit.n = 0; fit.nRuns = 0;
    queue.length = 0;
    meshQueue.length = 0;
    panelQueue.length = 0;
    ringQueue.length = 0;
    tearQueue.length = 0;
    boltQueue.length = 0;
    tearN = 0;
    hole = null;
    groundCut = null;
    groundCone = null;
    groundSky = null;
    wallQ = null;
    if (!gl) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, postReady() ? post.msFbo : null);
    /* Alpha cleared to ZERO, not one: in the offscreen buffer alpha is the
     * glow mask, and empty sky does not glow. */
    if (bg) gl.clearColor(bg[0], bg[1], bg[2], 0);
    else gl.clearColor(0x04 / 255, 0x06 / 255, 0x0c / 255, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  };


  /* Queue one body. `sp` is the projected centre and `rpx` the disc radius,
   * both already computed by the 2D layer's own camera — see the note at the
   * top about why they are passed in rather than recomputed. */
  /* The star view's filter for this frame (starviewer.js): call after
   * GL.begin. 0 white light, 1 near infrared, 2 Ca II K, 3 H-alpha,
   * 4 Doppler, 5 soft X-ray, 6 magnetogram (starsurface.js). */
  GL.setStarMode = function (m) { ssMode = (m >= 0 && m <= 8) ? (m | 0) : 0; };

  /* THE COCKPIT FILTER (2026-12-24): call after GL.begin and before
   * drawStars with GlassView.gradeFor's answer, or not at all. The stars
   * then draw in that filter, after the grade rather than under it, since
   * the surface shader's answer is already in the filter's light.
   * Compiled on first use: a pilot who never presses the key never pays. */
  GL.setGlass = function (g) {
    if (!gl || !g || !glassReady()) return false;
    glass = g;
    GL.setStarMode(g.mode);
    return true;
  };
  function glassReady() {
    if (glassProgs) return !glassProgs.broken;
    glassProgs = { broken: false };
    try {
      var p = glassProgs;
      p.grade = link(gl, VERT_POST, FRAG_GRADE, 'cockpit filter');
      p.uGrade = uniforms(gl, p.grade, ['uScene', 'uW', 'uTint', 'uFloor', 'uGain']);
      p.glow = link(gl, VERT_GLOW, FRAG_GLOW, 'filter glow');
      p.uGlow = uniforms(gl, p.glow, ['uViewportPx']);
      p.empty = gl.createVertexArray();
      p.vao = gl.createVertexArray();
      p.buf = gl.createBuffer();
      gl.bindVertexArray(p.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, p.buf);
      [['aPos', 4, 0], ['aUV', 2, 16], ['aCol', 3, 24]].forEach(function (a) {
        var loc = gl.getAttribLocation(p.glow, a[0]);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, a[1], gl.FLOAT, false, 36, a[2]);
      });
      gl.bindVertexArray(null);
    } catch (e) {
      if (global.console) console.warn('gl.js: cockpit filters off: ' + e.message);
      glassProgs.broken = true;
    }
    return !glassProgs.broken;
  }
  /* o: { x, y, r (CSS px), depth (km), col [r,g,b], I, disc, spikes, signed } */
  var GLOW_CAP = 256;
  GL.queueGlow = function (o) {
    if (!gl || !glass || !o || !(o.r > 0) || !(o.I > 0) || glowQueue.length >= GLOW_CAP) return false;
    glowQueue.push(o);
    return true;
  };
  function drawGrade() {
    var p = glassProgs, g = glass;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.colorMask(true, true, true, false);         // the glow mask is not the filter's
    if (postReady()) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, post.msFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, post.scene.fbo);
      gl.colorMask(true, true, true, true);
      gl.blitFramebuffer(0, 0, post.w, post.h, 0, 0, post.w, post.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.colorMask(true, true, true, false);
      gl.bindFramebuffer(gl.FRAMEBUFFER, post.msFbo);
      gl.disable(gl.BLEND);
      gl.useProgram(p.grade);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, post.scene.tex);
      gl.uniform1i(p.uGrade.uScene, 0);
      gl.uniform3f(p.uGrade.uW, g.w[0], g.w[1], g.w[2]);
      gl.uniform3f(p.uGrade.uTint, g.tint[0], g.tint[1], g.tint[2]);
      gl.uniform3f(p.uGrade.uFloor, g.floor[0], g.floor[1], g.floor[2]);
      gl.uniform2f(p.uGrade.uGain, g.gain, g.pow);
      gl.bindVertexArray(p.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, null);
    } else {
      /* No offscreen copy to read (its buffers were refused): the same
       * dimming by blending alone, colour by colour. The weights cannot be
       * mixed this way, so worlds keep a little of their own hue. */
      gl.enable(gl.BLEND);
      gl.blendColor(g.tint[0] * g.gain * 0.8, g.tint[1] * g.gain * 0.8, g.tint[2] * g.gain * 0.8, 1);
      gl.blendFunc(gl.ONE, gl.CONSTANT_COLOR);
      gl.useProgram(p.grade);
      gl.uniform3f(p.uGrade.uW, 0, 0, 0);
      gl.uniform3f(p.uGrade.uTint, 0, 0, 0);
      gl.uniform3f(p.uGrade.uFloor, g.floor[0], g.floor[1], g.floor[2]);
      gl.uniform2f(p.uGrade.uGain, 0, 1);
      gl.bindVertexArray(p.empty);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.colorMask(true, true, true, true);
  }
  var GLOW_UV = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
  function drawGlows() {
    var n = glowQueue.length;
    if (!n) return;
    if (!glowData) glowData = new Float32Array(GLOW_CAP * 54);
    for (var i = 0, o = 0; i < n; i++) {
      var q = glowQueue[i], z = depth01(q.depth), kind = q.signed ? 3 : q.disc ? 1 : q.spikes ? 2 : 0;
      for (var k = 0; k < 6; k++) {
        var ux = GLOW_UV[k * 2], uy = GLOW_UV[k * 2 + 1];
        glowData[o++] = q.x + ux * q.r; glowData[o++] = q.y + uy * q.r; glowData[o++] = z; glowData[o++] = kind;
        glowData[o++] = ux; glowData[o++] = uy;
        glowData[o++] = q.col[0] * q.I; glowData[o++] = q.col[1] * q.I; glowData[o++] = q.col[2] * q.I;
      }
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.colorMask(true, true, true, false);
    gl.useProgram(glassProgs.glow);
    gl.uniform2f(glassProgs.uGlow.uViewportPx, vw, vh);
    gl.bindVertexArray(glassProgs.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, glassProgs.buf);
    gl.bufferData(gl.ARRAY_BUFFER, glowData.subarray(0, n * 54), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, n * 6);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    glowQueue.length = 0;
  }
  GL.starSurfaceReady = function () { return !!ssProg; };

  GL.queueBody = function (body, sp, rpx, cam, sunDir, t, worldPos) {
    if (!gl || !(rpx > 0.5) || !worldPos) return false;
    /* Eye-to-centre, subtracted in double precision here so the shader
     * never sees an astronomical coordinate — the same discipline the mesh
     * pass uses for model origins. */
    queue.push({ body: body, x: sp.x, y: sp.y, r: rpx,
                 depth: sp.depth, cam: cam, sun: sunDir, t: t || 0,
                 rel: { x: worldPos.x - cam.eye.x, y: worldPos.y - cam.eye.y,
                        z: worldPos.z - cam.eye.z } });
    return true;
  };

  /* Queue one lit panel. `corners` are WORLD points in the order
   * [topLeft, topRight, bottomRight, bottomLeft] — the same order the 2D
   * path uses, so a caller can hand the same array to either. `source` is
   * anything texImage2D accepts; in practice the offscreen canvas render.js
   * drew the readout into.
   *
   * The eye subtraction happens HERE, in JavaScript doubles, for the same
   * reason queueMesh does it: a panel a metre away and a star ten billion
   * km away cannot both be expressed in a float. */
  GL.queuePanel = function (cam, corners, source, alpha, dirty) {
    if (!gl || !panelProg || !corners || corners.length !== 4 || !source) {
      return false;
    }
    var rel = [], i;
    for (i = 0; i < 4; i++) {
      rel.push({ x: corners[i].x - cam.eye.x,
                 y: corners[i].y - cam.eye.y,
                 z: corners[i].z - cam.eye.z });
    }
    panelQueue.push({ rel: rel, src: source, cam: cam,
                      alpha: (typeof alpha === 'number') ? alpha : 1,
                      dirty: dirty !== false });
    return true;
  };

  /* ---- FITTINGS, the JS half (2026-12-23): see VERT_FIT --------------- */
  var FIT_STRIDE = 24;                       // 3 floats, 2 floats, 4 bytes
  var FIT_BIAS = { solid: 1.001, trim: 0.9995, mark: 0.997, wide: 0.975 };
  var fit = { prog: null, uni: null, vao: null, buf: null, bytes: 0,
              f32: null, u32: null, n: 0, cap: 0, runs: [], nRuns: 0,
              cam: null, frame: null, scale: 1, layer: 'mark',
              ink: {}, light: {}, inks: 0 };

  function initFittings() {
    try {
      fit.prog = link(gl, VERT_FIT, FRAG_FIT, 'fittings');
      fit.uni = uniforms(gl, fit.prog, ['uO', 'uX', 'uY', 'uZ', 'uRight', 'uUp', 'uFwd', 'uFlen',
                                        'uCenterPx', 'uViewportPx', 'uNear', 'uInvLogRange', 'uBias']);
      fit.vao = gl.createVertexArray();
      fit.buf = gl.createBuffer();
      gl.bindVertexArray(fit.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, fit.buf);
      [['aPos', 3, gl.FLOAT, false, 0], ['aOff', 2, gl.FLOAT, false, 12], ['aCol', 4, gl.UNSIGNED_BYTE, true, 20]].forEach(function (a) {
        var loc = gl.getAttribLocation(fit.prog, a[0]);
        if (loc < 0) return;
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, a[1], a[2], a[3], FIT_STRIDE, a[4]);
      });
      gl.bindVertexArray(null);
      fit.bytes = 0;
    } catch (e) {
      /* The 2D path is still there: panels over heads beat no panels. */
      if (global.console) console.error(e.message);
      fit.prog = null;
    }
  }

  function fitRoom(k) {
    if (fit.n + k <= fit.cap) return;
    var cap = Math.max(4096, fit.cap * 2, fit.n + k), ab = new ArrayBuffer(cap * FIT_STRIDE), old = fit.f32;
    fit.f32 = new Float32Array(ab); fit.u32 = new Uint32Array(ab); fit.cap = cap;
    if (old) fit.f32.set(old.subarray(0, fit.n * 6));
  }
  /* The run these corners go on: the last one, if it is the same layer and
   * the same kind of thing, or the next record in the pool. */
  function fitRun(lines, k) {
    var r = fit.nRuns ? fit.runs[fit.nRuns - 1] : null;
    if (!r || r.lines !== lines || r.layer !== fit.layer) {
      r = fit.runs[fit.nRuns] || (fit.runs[fit.nRuns] = { lines: false, layer: '', at: 0, n: 0 });
      fit.nRuns++;
      r.lines = lines; r.layer = fit.layer; r.at = fit.n; r.n = 0;
    }
    fitRoom(k);
    r.n += k;
  }
  function fitV(p, ox, oy, ink) {
    var o = fit.n * 6, f = fit.f32;
    f[o] = p[0]; f[o + 1] = p[1]; f[o + 2] = p[2]; f[o + 3] = ox; f[o + 4] = oy;
    fit.u32[o + 5] = ink;
    fit.n++;
  }
  /* '#rrggbb' or 'rgba(...)' to premultiplied bytes, once per colour.
   * `light` adds instead of covering. A cooling capacitor asks for a new
   * colour every frame, so the table is emptied rather than let grow. */
  function fitInk(css, light) {
    var tab = light ? fit.light : fit.ink, v = tab[css];
    if (v !== undefined) return v;
    var r, g, b, a = 1;
    if (css.charAt(0) === '#') {
      var h = parseInt(css.slice(1), 16);
      r = (h >> 16) & 255; g = (h >> 8) & 255; b = h & 255;
    } else {
      var m = css.match(/[\d.]+/g) || [0, 0, 0, 0];
      r = +m[0]; g = +m[1]; b = +m[2]; if (m[3] !== undefined) a = +m[3];
    }
    v = ((light ? 0 : Math.round(a * 255) << 24) | (Math.round(b * a) << 16) | (Math.round(g * a) << 8) | Math.round(r * a)) >>> 0;
    if (++fit.inks > 4096) { fit.ink = {}; fit.light = {}; fit.inks = 0; tab = light ? fit.light : fit.ink; }
    tab[css] = v;
    return v;
  }

  /* A point's place in the camera, km: how far right, up and ahead. */
  var fitA = [0, 0, 0], fitB = [0, 0, 0];
  function fitCam(p, out) {
    var c = fit.cam, w = fit.frame, k = fit.scale;
    var x = w.pos.x - c.eye.x + (w.right.x * p[0] + w.up.x * p[1] + w.fwd.x * p[2]) * k;
    var y = w.pos.y - c.eye.y + (w.right.y * p[0] + w.up.y * p[1] + w.fwd.y * p[2]) * k;
    var z = w.pos.z - c.eye.z + (w.right.z * p[0] + w.up.z * p[1] + w.fwd.z * p[2]) * k;
    out[0] = x * c.r.x + y * c.r.y + z * c.r.z;
    out[1] = x * c.u.x + y * c.u.y + z * c.u.z;
    out[2] = x * c.f.x + y * c.f.y + z * c.f.z;
    return out;
  }

  var FIT = {
    layer: function (name) { fit.layer = name; },
    /* A flat convex polygon. */
    poly: function (pts, css) {
      var k = pts.length - 2, ink = fitInk(css, false);
      if (k < 1) return;
      fitRun(false, k * 3);
      for (var i = 1; i <= k; i++) { fitV(pts[0], 0, 0, ink); fitV(pts[i], 0, 0, ink); fitV(pts[i + 1], 0, 0, ink); }
    },
    /* A line `px` CSS pixels wide. The hardware draws one DEVICE pixel and
     * nothing else, whatever is asked, so that is used where it is what a
     * pixel is; anything wider - and every line on a high-density screen -
     * is a thin quad, its ends carried half a width past the points as a
     * round cap would be. */
    line: function (a, b, css, px, light) {
      var ink = fitInk(css, light), wide = (px || 1) * (vw ? canvas.width / vw : 1) > 1.25;
      if (!wide) { fitRun(true, 2); fitV(a, 0, 0, ink); fitV(b, 0, 0, ink); return; }
      var A = fitCam(a, fitA), B = fitCam(b, fitB), near = DEPTH_NEAR * 1.2, t;
      if (A[2] <= near && B[2] <= near) return;
      if (A[2] < near) {
        t = (near - A[2]) / (B[2] - A[2]);
        a = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; A = fitCam(a, fitA);
      } else if (B[2] < near) {
        t = (near - B[2]) / (A[2] - B[2]);
        b = [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t, b[2] + (a[2] - b[2]) * t]; B = fitCam(b, fitB);
      }
      var dx = B[0] / B[2] - A[0] / A[2], dy = A[1] / A[2] - B[1] / B[2], l = Math.sqrt(dx * dx + dy * dy);
      var h = (px || 1) / 2;
      if (l > 1e-9) { dx *= h / l; dy *= h / l; } else { dx = h; dy = 0; }
      fitRun(false, 6);
      fitV(a, -dx - dy, -dy + dx, ink); fitV(a, -dx + dy, -dy - dx, ink); fitV(b, dx + dy, dy - dx, ink);
      fitV(a, -dx - dy, -dy + dx, ink); fitV(b, dx + dy, dy - dx, ink); fitV(b, dx - dy, dy + dx, ink);
    },
    outline: function (pts, css, px) {
      for (var i = 0; i < pts.length; i++) FIT.line(pts[i], pts[(i + 1) % pts.length], css, px);
    },
    /* A dot `px` pixels in radius, facing you: a screw head. */
    dot: function (p, px, css) {
      var ink = fitInk(css, false);
      fitRun(false, 18);
      for (var i = 0; i < 6; i++) {
        fitV(p, 0, 0, ink);
        fitV(p, px * FIT_COS[i * 2], px * FIT_SIN[i * 2], ink);
        fitV(p, px * FIT_COS[i * 2 + 2], px * FIT_SIN[i * 2 + 2], ink);
      }
    },
    /* Light spilt on the panel round something lit: a disc lying in the
     * panel's own plane (`u` and `v` its two unit axes), `rad` metres,
     * fading to nothing at the rim. The 2D path's is a circle facing the
     * eye; in a room with depth in it that would stand half inside the
     * console. */
    glow: function (c, u, v, rad, css) {
      var ink = fitInk(css, true), i, k;
      fitRun(false, 36);
      for (i = 0; i < 12; i++) {
        fitV(c, 0, 0, ink);
        for (k = i; k < i + 2; k++) {
          var x = FIT_COS[k] * rad, y = FIT_SIN[k] * rad;
          FIT_P[0] = c[0] + u[0] * x + v[0] * y; FIT_P[1] = c[1] + u[1] * x + v[1] * y; FIT_P[2] = c[2] + u[2] * x + v[2] * y;
          fitV(FIT_P, 0, 0, 0);
        }
      }
    }
  };
  var FIT_COS = [], FIT_SIN = [], FIT_P = [0, 0, 0];
  for (var fi = 0; fi <= 12; fi++) { FIT_COS.push(Math.cos(fi * Math.PI / 6)); FIT_SIN.push(Math.sin(fi * Math.PI / 6)); }

  /* Start this frame's fittings for a ship at `frame`, her points `scale`
   * km to the unit. Null if they cannot be drawn here, and then the caller
   * paints them on its own canvas as it always did. */
  GL.fittings = function (cam, frame, scale) {
    if (!gl || !fit.prog || !cam || !frame) return null;
    fit.cam = cam; fit.frame = frame; fit.scale = scale;
    fit.n = 0; fit.nRuns = 0; fit.layer = 'mark';
    return FIT;
  };

  function drawFittings() {
    var cam = fit.cam, w = fit.frame, k = fit.scale, u = fit.uni, i, r, pass;
    fit.cam = null;
    if (!cam || !fit.n || !fit.prog) return;
    gl.useProgram(fit.prog);
    gl.bindVertexArray(fit.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, fit.buf);
    if (fit.bytes < fit.cap * FIT_STRIDE) {
      fit.bytes = fit.cap * FIT_STRIDE;
      gl.bufferData(gl.ARRAY_BUFFER, fit.bytes, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fit.f32, 0, fit.n * 6);
    gl.uniform3f(u.uO, w.pos.x - cam.eye.x, w.pos.y - cam.eye.y, w.pos.z - cam.eye.z);
    gl.uniform3f(u.uX, w.right.x * k, w.right.y * k, w.right.z * k);
    gl.uniform3f(u.uY, w.up.x * k, w.up.y * k, w.up.z * k);
    gl.uniform3f(u.uZ, w.fwd.x * k, w.fwd.y * k, w.fwd.z * k);
    gl.uniform2f(u.uViewportPx, vw, vh);
    gl.uniform2f(u.uCenterPx, cam.cx, cam.cy);
    gl.uniform1f(u.uFlen, cam.flen);
    gl.uniform3f(u.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(u.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(u.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(u.uNear, DEPTH_NEAR);
    gl.uniform1f(u.uInvLogRange, INV_LOG_RANGE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.BLEND);
    /* Alpha is the glow mask (POST): a fitting covers it, light spilt on a
     * panel leaves it alone, and neither blooms - they never did. */
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    /* What stands clear of the consoles first, writing its depth; then what
     * lies on them, which it can then be in front of. */
    for (pass = 0; pass < 2; pass++) {
      for (i = 0; i < fit.nRuns; i++) {
        r = fit.runs[i];
        if ((r.layer === 'solid' || r.layer === 'trim') !== (pass === 0)) continue;
        gl.depthMask(r.layer === 'solid');
        gl.uniform1f(u.uBias, FIT_BIAS[r.layer]);
        gl.drawArrays(r.lines ? gl.LINES : gl.TRIANGLES, r.at, r.n);
      }
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  /* For a probe or the console: how much of it there was last frame. */
  GL.fittingStats = function () { return { corners: fit.n, runs: fit.nRuns, cap: fit.cap }; };

  /* ONE TEXTURE PER SOURCE CANVAS, not per queue slot.
   *
   * Per-slot was wrong in a way that only cost pixels when the queue
   * changed shape: slot 2 is the right-hand screen on a frame with three
   * panels and the rear-left screen on a frame with five, so a panel could
   * be drawn holding the last frame's picture of a different panel. Keyed
   * on the canvas it came from, a screen owns its texture for as long as
   * that canvas exists.
   *
   * It is also what makes skipping an upload possible at all — see the
   * `dirty` flag below. A texture that might belong to a different panel
   * next frame has to be rewritten every frame by definition. */
  function panelSlot(src) {
    for (var i = 0; i < panelSlots.length; i++) {
      if (panelSlots[i].src === src) return panelSlots[i];
    }
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    /* CLAMP and LINEAR, no mips. A readout is viewed at roughly its own
     * size and wrapping would drag the far edge of the screen onto the
     * near one, which is the sort of artefact that reads as corruption. */
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    var slot = { src: src, tex: t, w: 0, h: 0 };
    panelSlots.push(slot);
    return slot;
  }

  function drawPanels() {
    if (!panelQueue.length || !panelProg) return;
    var cam = panelQueue[0].cam;

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    /* Ordinary alpha, because the panel is a surface that covers the hole it
     * shows through. Depth-WRITING stays off: panels are the last thing
     * drawn, so nothing needs to test against them, and two that overlap on
     * screen should not fight over the buffer. They are still depth-TESTED,
     * so a panel behind the hull is still hidden by it. */
    gl.enable(gl.BLEND);
    /* Colour blends as before; ALPHA — the glow mask — is scaled down by
     * the panel's own opacity, so a lamp behind an MFD stops haloing where
     * the screen covers it. See POST. */
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);

    gl.useProgram(panelProg);
    gl.bindVertexArray(panelVao);
    gl.uniform2f(panelUni.uViewportPx, vw, vh);
    gl.uniform2f(panelUni.uCenterPx, cam.cx, cam.cy);
    gl.uniform1f(panelUni.uFlen, cam.flen);
    gl.uniform3f(panelUni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(panelUni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(panelUni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(panelUni.uNear, DEPTH_NEAR);
    gl.uniform1f(panelUni.uInvLogRange, INV_LOG_RANGE);
    gl.uniform1i(panelUni.uTex, 0);
    gl.activeTexture(gl.TEXTURE0);

    var verts = new Float32Array(30);
    for (var i = 0; i < panelQueue.length; i++) {
      var p = panelQueue[i], q = p.rel;
      /* Two triangles: 0-1-2 and 0-2-3. UVs follow the corner order, so
       * (0,0) is the top-left of the readout. */
      var order = [0, 1, 2, 0, 2, 3];
      var uvs = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
      for (var k = 0; k < 6; k++) {
        var c = q[order[k]], o = k * 5;
        verts[o] = c.x; verts[o + 1] = c.y; verts[o + 2] = c.z;
        verts[o + 3] = uvs[k][0]; verts[o + 4] = uvs[k][1];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, panelBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, verts);
      var slot = panelSlot(p.src);
      var sw = p.src.width | 0, sh = p.src.height | 0;
      if (!sw || !sh) continue;                 // a zero-sized canvas, mid-resize
      gl.bindTexture(gl.TEXTURE_2D, slot.tex);
      /* ALLOCATE ONCE, THEN WRITE INTO IT, and only when the readout was
       * actually repainted. texImage2D reallocates the texture's storage
       * every call; five of those a frame, of a 460x178 canvas each, is
       * about a megabyte and a half of CPU-to-GPU traffic sixty times a
       * second for a screen whose content changes a dozen times a second
       * at most. This is the cockpit-only cost that made first person the
       * slow view on an integrated GPU. */
      if (slot.w !== sw || slot.h !== sh) {
        try {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.src);
        } catch (e) { continue; }
        slot.w = sw; slot.h = sh;
      } else if (p.dirty) {
        try {
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, p.src);
        } catch (e) { continue; }
      }
      gl.uniform1f(panelUni.uAlpha, p.alpha);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* Queue one planet's ring. `planet` carries `.ring` from rings.js and its
   * own rotation, from which the plane is read; `worldPos` is its centre.
   * The frame is passed in rather than recomputed so there is one source
   * of truth for the plane (Rings.ringFrame) and gl.js keeps loading on its
   * own. Returns false when there is nothing to draw. */
  /* `fade` is [near, far] in km: inside near the sheet is not drawn, because
   * the caller is drawing the chunks there instead. Omitted, no fade. */
  GL.queueRing = function (planet, frame, worldPos, cam, sunDir, fade) {
    if (!gl || !ringProg || !planet || !planet.ring || !frame || !worldPos) return false;
    ringQueue.push({ planet: planet, frame: frame, cam: cam, sun: sunDir,
                     fade: fade || [0, 0],
                     rel: { x: worldPos.x - cam.eye.x, y: worldPos.y - cam.eye.y,
                            z: worldPos.z - cam.eye.z } });
    return true;
  };

  var gapBuf = new Float32Array(16);
  function drawRings() {
    if (!ringQueue.length || !ringProg) return;
    /* Far to near, so two rings in one view composite in order. */
    ringQueue.sort(function (a, b) {
      return (b.rel.x * b.rel.x + b.rel.y * b.rel.y + b.rel.z * b.rel.z) -
             (a.rel.x * a.rel.x + a.rel.y * a.rel.y + a.rel.z * a.rel.z);
    });
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    /* Rings are lit by the sun like the planet they circle, so - as in
     * drawBodies - their blended alpha must stay out of the glow mask. */
    gl.colorMask(true, true, true, false);
    gl.useProgram(ringProg);
    gl.bindVertexArray(ringVao);
    var cam = ringQueue[0].cam;
    gl.uniform2f(ringUni.uViewportPx, vw, vh);
    gl.uniform2f(ringUni.uCenterPx, cam.cx, cam.cy);
    gl.uniform1f(ringUni.uFlen, cam.flen);
    gl.uniform3f(ringUni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(ringUni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(ringUni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(ringUni.uNear, DEPTH_NEAR);
    gl.uniform1f(ringUni.uInvLogRange, INV_LOG_RANGE);
    for (var i = 0; i < ringQueue.length; i++) {
      var q = ringQueue[i], p = q.planet, R = p.ring, f = q.frame;
      var span = R.outer - R.inner;
      gl.uniform3f(ringUni.uCenterRel, q.rel.x, q.rel.y, q.rel.z);
      gl.uniform3f(ringUni.uE1, f.e1.x, f.e1.y, f.e1.z);
      gl.uniform3f(ringUni.uE2, f.e2.x, f.e2.y, f.e2.z);
      gl.uniform3f(ringUni.uN, f.n.x, f.n.y, f.n.z);
      gl.uniform1f(ringUni.uOuter, R.outer);
      gl.uniform1f(ringUni.uInner, R.inner);
      gl.uniform1f(ringUni.uOpacity, R.opacity);
      gl.uniform1f(ringUni.uPlanetR, p.radius);
      gl.uniform1i(ringUni.uSeed, R.seed | 0);
      var ng = Math.min(8, R.gaps.length);
      for (var g = 0; g < 8; g++) {
        gapBuf[g * 2] = g < ng ? (R.gaps[g].r - R.inner) / span : -9;
        gapBuf[g * 2 + 1] = g < ng ? R.gaps[g].hw / span : 0;
      }
      gl.uniform1i(ringUni.uGapN, ng);
      gl.uniform2fv(ringUni.uGaps, gapBuf);
      var c = rgb(R.color);
      gl.uniform3f(ringUni.uColor, c[0], c[1], c[2]);
      gl.uniform3f(ringUni.uSunDir, q.sun.x, q.sun.y, q.sun.z);
      gl.uniform2f(ringUni.uFade, q.fade[0], Math.max(q.fade[1], q.fade[0] + 1e-6));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);
  }

  /* ---- PASSES OTHER FILES ADD (2026-10-25) -------------------------------
   * A pass is a function (gl, env) run after the cockpit room and before
   * the screens, into whatever framebuffer the frame is being drawn to.
   * `env` carries what a pass needs to agree with this file about the
   * picture — the viewport, the log-depth constants — and the shader
   * helpers, so a new kind of thing to draw can live in its own file
   * without this one learning about it. npcgl.js (the people) is the first.
   * A pass that throws is reported and skipped, never allowed to take the
   * rest of the frame with it. */
  /* A pass handed in with 'world' runs earlier: over the hulls, the worlds
   * and the rings, and under the cockpit, whose windows write depth. That is
   * where a light outside belongs (plasma.js, 2026-12-29). */
  var extraPasses = [], worldPasses = [];
  GL.addPass = function (fn, where) {
    var list = where === 'world' ? worldPasses : extraPasses;
    if (typeof fn === 'function' && list.indexOf(fn) < 0) list.push(fn);
  };
  function drawExtraPasses(extraPasses) {
    if (!extraPasses.length) return;
    var env = { vw: vw, vh: vh, near: DEPTH_NEAR, invLogRange: INV_LOG_RANGE, link: link, uniforms: uniforms };
    for (var i = 0; i < extraPasses.length; i++) {
      try { extraPasses[i](gl, env); } catch (e) { if (global.console) console.error(e); }
    }
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  GL.end = function () {
    if (!gl) return;
    drawBodies();
    drawMeshes();
    drawGroundWall();
    /* THE COCKPIT FILTER, over the world and under everything that makes its
     * own light. The rings first: they are lit by the sun like the rest. */
    if (glass) {
      drawRings();
      ringQueue.length = 0;
      drawGrade();
      drawBodies(true);
      drawGlows();
    }
    /* Tears after the hulls, so a ship in front of one covers it, and the
     * lightning after its tear, added on top. */
    drawTears();
    drawBolts();
    /* After the hulls, before the screens: translucent, so it blends over
     * what is behind it and is hidden by what is in front. */
    drawRings();
    drawExtraPasses(worldPasses);
    /* The cockpit after everything outside it, because its windows write
     * depth (see drawCockpit), and before the screens mounted in it. */
    drawCockpit();
    /* The people (npcgl.js), standing in the room just drawn. */
    drawExtraPasses(extraPasses);
    /* What is bolted to the consoles, behind whoever is in front of it. */
    drawFittings();
    /* Last, so the screens are lit over a finished world rather than
     * competing with it — and after the hull, so a panel is depth-tested
     * against the cockpit it is mounted in. */
    drawPanels();
    if (postReady()) finishPost();
  };

  /* ---- A STAR UP CLOSE (1.8.2) -------------------------------------------
   * Granulation, spots that shear as the star's equator laps its poles,
   * loops and prominences wound up by that shear and by the convection
   * under them, and the flares and mass ejections when they let go. The
   * model and the shader are starsurface.js (the same file the standalone
   * test page runs); this is only the glue. */
  var SS_UNI = ['uCenterPx', 'uQuadPx', 'uViewportPx', 'uFwd', 'uRight', 'uUp', 'uSpin',
    'uTeff', 'uGranN', 'uSupN', 'uAmp', 'uConv', 'uAct', 'uChromoH', 'uChromo', 'uPhase', 'uSupPhase',
    'uSpotPhase', 'uSeedOff', 'uSpotBand', 'uMode', 'uColMode', 'uGameCol', 'uEnhance', 'uCamAlt',
    'uSpotK', 'uFeh', 'uKind', 'uLensU', 'uMagAxis', 'uCapT', 'uDR', 'uFlare', 'uFlareN', 'uFlareW', 'uFlashAt', 'uFlashN',
    'uFlareSum', 'uLoops', 'uLoopN', 'uScreenPx', 'uFlen', 'uRelKm', 'uRkm', 'uPad', 'uColor', 'uVeil',
    'uNear', 'uInvLogRange'];
  function initStarSurface() {
    var SS = global.StarSurface;
    if (!SS || !SS.GLSL_CORE) return;
    try {
      ssProg = link(gl, VERT_BODY, SS.GLSL_CORE + SS.GLSL_GAME_MAIN, 'star surface');
      ssUni = uniforms(gl, ssProg, SS_UNI);
      ssTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, ssTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, SS.LOOP_W, SS.LOOP_MAX, 0, gl.RGBA, gl.FLOAT, null);
      gl.activeTexture(gl.TEXTURE0);
    } catch (e) {
      /* The plain disc is still there; say why, once, and carry on. */
      if (global.console) console.warn('gl.js: star surface off: ' + e.message);
      ssProg = null; ssUni = null;
    }
  }
  /* A star's own colour, or in a cockpit filter the filter's: a star seen
   * through one line of light has no colour but that line's. Mostly white
   * where the surface shader multiplies its own tint in. */
  function starRGB(b) {
    if (!glass) return rgb(b.color);
    var t = glass.tint, k = global.StarSurface && global.StarSurface.forBody(b) ? 0.35 : 1;
    return [1 - k + k * t[0], 1 - k + k * t[1], 1 - k + k * t[2]];
  }
  function drawStarSurface(q, b, ss, quadPx, pad, cam) {
    var SS = global.StarSurface, D = ss.D, u = ssUni;
    var f = SS.frameFor(ss, q.t);
    gl.useProgram(ssProg);
    gl.uniform2f(u.uCenterPx, q.x, q.y);
    gl.uniform1f(u.uQuadPx, quadPx);
    gl.uniform2f(u.uViewportPx, vw, vh);
    gl.uniform3f(u.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(u.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(u.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform2f(u.uScreenPx, cam.cx, cam.cy);
    gl.uniform1f(u.uFlen, cam.flen);
    gl.uniform3f(u.uRelKm, q.rel.x, q.rel.y, q.rel.z);
    gl.uniform1f(u.uRkm, D.R);
    gl.uniform1f(u.uPad, pad);
    var c = starRGB(b);
    gl.uniform3f(u.uColor, c[0], c[1], c[2]);
    gl.uniform1f(u.uVeil, (groundSky && groundSky.over && groundSky.bodyId !== b.id) ? groundSky.over.veil : 0);
    gl.uniform1f(u.uNear, DEPTH_NEAR);
    gl.uniform1f(u.uInvLogRange, INV_LOG_RANGE);
    gl.uniformMatrix3fv(u.uSpin, false, f.spinM);
    gl.uniform1f(u.uTeff, D.T);
    gl.uniform1f(u.uGranN, D.granN);
    gl.uniform1f(u.uSupN, D.supN);
    gl.uniform1f(u.uAmp, f.amp);
    gl.uniform1f(u.uConv, D.conv);
    gl.uniform1f(u.uAct, D.act);
    gl.uniform1f(u.uChromoH, D.chromoH);
    gl.uniform1f(u.uChromo, f.chromo);
    gl.uniform1f(u.uPhase, f.phase);
    gl.uniform1f(u.uSupPhase, f.supPhase);
    gl.uniform1f(u.uSpotPhase, f.spotPhase);
    gl.uniform3f(u.uSeedOff, ss.surf[0], ss.surf[1], ss.surf[2]);
    gl.uniform2f(u.uSpotBand, D.spotBand[0], D.spotBand[1]);
    gl.uniform1i(u.uMode, ssMode);               // white light, unless the star view chose a filter
    gl.uniform1i(u.uColMode, 0);
    gl.uniform3f(u.uGameCol, 1, 1, 1);           // relative to the disc centre; uColor tints it
    gl.uniform1f(u.uEnhance, 1);
    var rl = Math.sqrt(q.rel.x * q.rel.x + q.rel.y * q.rel.y + q.rel.z * q.rel.z);
    gl.uniform1f(u.uCamAlt, rl / D.R - 1);
    gl.uniform1f(u.uSpotK, D.spotK);
    gl.uniform1f(u.uFeh, ss.feh);
    gl.uniform1i(u.uKind, 0);
    gl.uniform1f(u.uLensU, 0);
    var ft = ss.fos.tilt, fa = ss.fos.az;
    gl.uniform3f(u.uMagAxis, Math.sin(ft) * Math.sin(fa), Math.cos(ft), Math.sin(ft) * Math.cos(fa));
    gl.uniform1f(u.uCapT, 0);
    gl.uniform4f(u.uDR, f.dr[0], f.dr[1], f.dr[2], f.dr[3]);
    gl.uniform1i(u.uFlareN, ss.fl.n);
    if (ss.fl.n) gl.uniform4fv(u.uFlare, ss.fl.k);
    gl.uniform1f(u.uFlareW, f.flareW);
    gl.uniform1f(u.uFlareSum, f.flareSum);
    /* The flash of each flaring region (starsurface.js flareFlash,
     * 2026-12-21): what makes a flare a flash from an orbit away. */
    var fN = ss.fl.fn || 0, fAt = ss.fl.f;
    /* And the snaps that throw storms (stellar.js flashesAt): the hazard
     * model's own, first, since those are the ones a pilot must not miss;
     * the surface model's small ones keep what room is left. Its light is
     * as old as the distance, the same as the scanner's STAR page shows
     * it, so the two never disagree about whether it has gone. The spin
     * matrix takes a world direction into the shader's frame, which the
     * shader then takes back out: the flash is where the storm leaves
     * from, whatever the drawn surface under it is doing. */
    var St = global.Stellar;
    if (St && St.flashesAt && St.profile) {
      var hz = St.flashesAt(St.profile(b), q.t - rl / 299792.458, SS.FLASH_MAX);
      if (hz.length) {
        var mg = ss.flMerged || (ss.flMerged = new Float32Array(4 * SS.FLASH_MAX)), M = f.spinM, n = 0, i;
        for (i = 0; i < hz.length && n < SS.FLASH_MAX; i++, n++) {
          var d = hz[i].dir;
          mg[4 * n] = M[0] * d.x + M[3] * d.y + M[6] * d.z;
          mg[4 * n + 1] = M[1] * d.x + M[4] * d.y + M[7] * d.z;
          mg[4 * n + 2] = M[2] * d.x + M[5] * d.y + M[8] * d.z;
          mg[4 * n + 3] = hz[i].w;
        }
        for (i = 0; i < fN && n < SS.FLASH_MAX; i++, n++) {
          mg[4 * n] = fAt[4 * i]; mg[4 * n + 1] = fAt[4 * i + 1]; mg[4 * n + 2] = fAt[4 * i + 2]; mg[4 * n + 3] = fAt[4 * i + 3];
        }
        fN = n; fAt = mg;
      }
    }
    gl.uniform1i(u.uFlashN, fN);
    if (fN) gl.uniform4fv(u.uFlashAt, fAt);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, ssTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SS.LOOP_W, SS.LOOP_MAX, gl.RGBA, gl.FLOAT, ss.buf);
    gl.uniform1i(u.uLoops, 3);
    gl.uniform1i(u.uLoopN, ss.loops.length);
    gl.activeTexture(gl.TEXTURE0);
    /* Premultiplied: the corona keeps the old blend's look (colour times
     * glow, over what is behind it times one minus glow), and a loop or
     * prominence off the limb ADDS its light rather than dimming the glow
     * behind it into a dark shape. */
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /* ---- BAKED TERRAIN: the bakes -----------------------------------------
   * One face a frame, for the first world on screen big enough to be worth
   * it, then that world reads its bake until it has gone unseen for a while
   * and a fourth one wants the room. A world is only thrown out when it has
   * not been drawn for BAKE_IDLE frames, so four big worlds in one view
   * share three bakes rather than each throwing out the next forever. */
  var BAKE_IDLE = 120;
  function bakeWants(q) {
    var b = q.body;
    return b.kind !== 'star' && b.type !== 'gasGiant' && b.type !== 'iceGiant' && q.r >= BAKE_MIN_PX;
  }
  function bakeTouch(tb, id) {
    var i = tb.order.indexOf(id);
    if (i >= 0) tb.order.splice(i, 1);
    tb.order.push(id);
    tb.worlds[id].used = tb.frame;
  }
  function bakeDrop(tb, id) {
    var w = tb.worlds[id];
    if (!w) return;
    gl.deleteTexture(w.tex);
    delete tb.worlds[id];
    var i = tb.order.indexOf(id);
    if (i >= 0) tb.order.splice(i, 1);
  }
  /* A bake is the world's seed (its id) and its pole, which the upwind
   * step turns on: two worlds that share an id but not a pole are two
   * bakes. */
  function bakeKey(b, ax) {
    return b.id + '|' + ax.x.toFixed(6) + ',' + ax.y.toFixed(6) + ',' + ax.z.toFixed(6);
  }
  /* The finished bake of a world, or null (drawn live). */
  function terrainBakeOf(b, ax) {
    var tb = terrainBake;
    if (!tb || tb.failed) return null;
    var key = bakeKey(b, ax), w = tb.worlds[key];
    if (!w || w.face < 6) return null;
    bakeTouch(tb, key);
    return w;
  }
  function bakeStep() {
    var tb = terrainBake;
    if (!tb || tb.failed) return;
    tb.frame++;
    var q = null, key = null, ax = null;
    for (var i = 0; i < queue.length && !q; i++) {
      if (!bakeWants(queue[i])) continue;
      ax = spinOf(queue[i].body, 0).ax;
      key = bakeKey(queue[i].body, ax);
      var have = tb.worlds[key];
      if (!have || have.face < 6) q = queue[i];
    }
    if (!q) return;
    var b = q.body, w = tb.worlds[key];
    if (!w) {
      if (tb.order.length >= BAKE_KEEP) {
        var old = tb.worlds[tb.order[0]];
        if (tb.frame - old.used < BAKE_IDLE) return;
        bakeDrop(tb, tb.order[0]);
      }
      w = { tex: gl.createTexture(), face: 0, used: tb.frame, seed: hashSeed(b.id), axis: ax };
      gl.activeTexture(gl.TEXTURE0 + BAKE_UNIT);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, w.tex);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RG16F, BAKE_N, BAKE_N);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, tb.blank);
      gl.activeTexture(gl.TEXTURE0);
      tb.worlds[key] = w;
    }
    bakeTouch(tb, key);

    var drawFb = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    var readFb = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    var vp = gl.getParameter(gl.VIEWPORT);
    var blend = gl.isEnabled(gl.BLEND), scis = gl.isEnabled(gl.SCISSOR_TEST), cull = gl.isEnabled(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, tb.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
                            gl.TEXTURE_CUBE_MAP_POSITIVE_X + w.face, w.tex, 0);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    if (ok) {
      gl.viewport(0, 0, BAKE_N, BAKE_N);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE);
      gl.colorMask(true, true, true, true);
      gl.useProgram(tb.prog);
      gl.bindVertexArray(tb.vao);
      gl.uniform1f(tb.uni.uSeed, w.seed);
      gl.uniform3f(tb.uni.uSpinAxis, w.axis.x, w.axis.y, w.axis.z);
      gl.uniform1i(tb.uni.uFace, w.face);
      gl.uniform1f(tb.uni.uSize, BAKE_N);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      w.face++;
      tb.faces++;
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFb);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFb);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    if (blend) gl.enable(gl.BLEND);
    if (scis) gl.enable(gl.SCISSOR_TEST);
    if (cull) gl.enable(gl.CULL_FACE);
    /* A driver that will not render to the format gets no more tries,
     * and every world goes back to working its terrain out live. */
    if (!ok) {
      tb.failed = true;
      for (var id in tb.worlds) bakeDrop(tb, id);
      if (global.console) console.warn('gl.js: terrain bake framebuffer incomplete; planets work out their terrain live');
    }
  }

  /* `suns`: only the stars, which a cockpit filter draws after its grade
   * (GL.end); without a filter there is one pass and it is all of them. */
  function drawBodies(suns) {
    /* Planets, atmospheres and stars blend over one another, and left alone
     * that blending would write their alpha into the glow mask. A world
     * is lit by the sun, not by itself, so it must not glow — see POST. */
    if (!queue.length) return;
    if (!suns) bakeStep();
    gl.colorMask(true, true, true, false);
    /* Still sorted far to near even though there is now a depth buffer:
     * the atmosphere halo is blended, and blended fragments have to arrive
     * in order to composite correctly against each other. Depth sorts the
     * SURFACES against the ships; this sorts the glows against themselves. */
    queue.sort(function (a, b) { return b.depth - a.depth; });

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.uniform2f(uni.uViewportPx, vw, vh);
    gl.uniform1f(uni.uNear, DEPTH_NEAR);
    gl.uniform1f(uni.uInvLogRange, INV_LOG_RANGE);
    setTearUniforms(uni);

    for (var i = 0; i < queue.length; i++) {
      var q = queue[i], b = q.body, cam = q.cam;
      var at = b.atmosphere;
      var isStar = b.kind === 'star' ? 1 : 0;
      if (glass && !!isStar !== !!suns) continue;
      /* A star with a 1.8.2 surface model draws through that (below);
       * one without - a white dwarf, a pulsar, a magnetar - goes to
       * FRAG_STELLAR, and so does every star if the surface program failed
       * to link. The body program is put back for whatever comes next.
       * The two were built side by side (2026-12-16/17) and the first
       * merge let FRAG_STELLAR take every star, hiding the released
       * surface; the surface is the finer drawing, so it keeps its stars. */
      var hasSurface = isStar && ssProg && global.StarSurface && global.StarSurface.forBody(b);
      if (isStar && stellarProg && !hasSurface && drawStellar(q)) { gl.useProgram(prog); gl.bindVertexArray(vao); continue; }

      /* How much wider than the body the quad has to be, to leave room for
       * whatever glows outside the silhouette. A star's corona is generous;
       * an airless rock needs no margin at all and should not pay for one. */
      var atmoStrength = airOf(b);
      /* The envelope is as deep as the air is tall (2026-11-10): a gas
       * giant's soft shell is far thicker than a thin world's hairline. */
      var haloH = (!isStar && at) ? haloThickness(b, atmoStrength) : 0;
      var pad = isStar ? 3.2 : (at ? Math.max(1.22, 1 + 2.4 * haloH) : 1.0);

      gl.uniform2f(uni.uCenterPx, q.x, q.y);
      /* The quad only has to CONTAIN the sphere's screen footprint — the
       * shader decides what is actually on it. Near the surface that
       * footprint is the whole viewport and then some, so the quad is
       * floored to cover the screen from wherever its centre happens to
       * be. Without this the planet stops at the edge of a disc and you
       * can see straight through the ground. */
      var quadPx = q.r * pad;
      var centreDist = Math.sqrt(q.rel.x * q.rel.x + q.rel.y * q.rel.y +
                                 q.rel.z * q.rel.z);
      if (centreDist < (b.radius || 1) * 4) {
        var reach = Math.max(Math.abs(q.x), Math.abs(vw - q.x)) +
                    Math.max(Math.abs(q.y), Math.abs(vh - q.y));
        quadPx = Math.max(quadPx, reach);
      }
      /* A tear can throw a planet's image up to one Einstein radius out
       * past its own silhouette; the square has to reach that far or the
       * bent edge is cut off flat. */
      if (tearN) {
        var maxE = 0;
        for (var te = 0; te < tearN; te++) maxE = Math.max(maxE, tearA[te * 4 + 3]);
        quadPx += maxE * cam.flen * 1.25;
      }
      /* A star with a surface model draws itself (1.8.2). */
      if (isStar && ssProg && q.r > 2) {
        var ssStar = hasSurface;
        if (ssStar) { drawStarSurface(q, b, ssStar, quadPx, pad, cam); gl.useProgram(prog); continue; }
      }
      gl.uniform1f(uni.uQuadPx, quadPx);
      gl.uniform1f(uni.uPad, pad);
      gl.uniform3f(uni.uRight, cam.r.x, cam.r.y, cam.r.z);
      gl.uniform3f(uni.uUp, cam.u.x, cam.u.y, cam.u.z);
      gl.uniform3f(uni.uFwd, cam.f.x, cam.f.y, cam.f.z);
      gl.uniform3f(uni.uSunDir, q.sun.x, q.sun.y, q.sun.z);

      var c = isStar ? starRGB(b) : rgb(b.color);
      gl.uniform3f(uni.uColor, c[0], c[1], c[2]);
      gl.uniform1f(uni.uIsStar, isStar);
      gl.uniform1f(uni.uAtmo, atmoStrength);

      /* Air colour by type rather than one blue for everything: a thick
       * molten world hazes orange, an ice giant hazes cyan. Cheap, and it
       * does more for telling worlds apart at a glance than the surface
       * colour does. */
      var ac = atmoTint(b);
      gl.uniform3f(uni.uAtmoColor, ac[0], ac[1], ac[2]);
      gl.uniform1f(uni.uHaloH, haloH);
      var au = isStar ? null : auroraUniforms(b, q.t, atmoStrength);
      gl.uniform4f(uni.uMag, au ? au.mag[0] : 0, au ? au.mag[1] : 0, au ? au.mag[2] : 0, au ? au.mag[3] : 0);
      gl.uniform4f(uni.uAurA, au ? au.a[0] : 0, au ? au.a[1] : 0, au ? au.a[2] : 0, au ? au.a[3] : 0);
      gl.uniform4f(uni.uAurB, au ? au.b[0] : 0, au ? au.b[1] : 0, au ? au.b[2] : 0, au ? au.b[3] : 0);
      gl.uniform1f(uni.uAurT, (Date.now() / 1000) % 3600);
      /* NO CLOUD WORK UNDER THE DECK (2026-12-22). Under this world's own
       * sky the shader takes the deck off the ground below 3 km of eye
       * height (offG, in the cloud block): every cloud term is multiplied
       * by it, so down there the whole block - four layers of fbm, the
       * cyclones, the climate, the storms - is worked out for every pixel
       * and then multiplied by zero. About 30% of a planet's cost from the
       * ground. The same test is made here, once per draw, and the block is
       * skipped by its own `uCloud > 0.001` gate instead. The picture is the
       * same to the bit: with offG at zero every term the block adds is
       * zero. Keep the two in step - if offG's 3 km ever moves, this moves
       * with it (cloudsHiddenBelowDeck). */
      gl.uniform1f(uni.uCloud, (at && !cloudsHiddenBelowDeck(b, q)) ? at.cloud : 0);
      var terr = terrainOf(b);
      var sc = rgb(terr.sea, [0, 0, 0]);
      /* Gas and ice giants render as latitude bands, not terrain. The
       * shader takes a separate path for these and returns before it
       * touches ocean/ice/cloud, so those are zeroed here only to keep the
       * uniform state honest. */
      var banded = (!isStar && (b.type === 'gasGiant' || b.type === 'iceGiant'));
      gl.uniform1f(uni.uBanded, banded ? 1 : 0);
      /* Twilight worlds: 1 = living ring at the terminator, 2 = living
       * band at the equator of a world on its side. */
      gl.uniform1f(uni.uBand, isStar ? 0 : b.habitableBand === 'terminator' ? 1
                                           : b.habitableBand === 'equator' ? 2 : 0);
      gl.uniform1f(uni.uOcean, (isStar || banded) ? 0 : terr.ocean);
      gl.uniform3f(uni.uSeaColor, sc[0], sc[1], sc[2]);
      gl.uniform1f(uni.uIce, (isStar || banded) ? 0 : terr.ice);
      /* Climate (2026-11-22): on, the world's own mean (Weather.climateNorm,
       * so the world keeps its cloud and climate only moves it), and
       * whether its sea is water that feeds cloud. */
      var WxC = global.Weather;
      var climOn = !isStar && !banded && WxC && WxC.climateOn && WxC.climateOn(b);
      gl.uniform3f(uni.uClimate, climOn ? 1 : 0, climOn ? WxC.climateNorm(b) : 1,
                   (!terr.lava && b.type !== 'desert') ? 1 : 0);
      var bpar = (!isStar && !banded && global.Weather && global.Weather.biomeParams)
                 ? global.Weather.biomeParams(b) : null;
      gl.uniform4f(uni.uBio, bpar ? bpar.mix : 0, bpar ? bpar.moist : 0, bpar ? bpar.warm : 0, bpar ? bpar.marsh : 0);
      gl.uniform1f(uni.uSeed, hashSeed(b.id));
      var sp2 = spinOf(b, q.t);
      /* BAKED TERRAIN: this world's bake, or the blank and live terrain. */
      if (terrainBake) {
        var tw = (isStar || banded) ? null : terrainBakeOf(b, sp2.ax);
        gl.activeTexture(gl.TEXTURE0 + BAKE_UNIT);
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, tw ? tw.tex : terrainBake.blank);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform2f(uni.uTerrK, tw ? 1 : 0, BAKE_MIN_RAD);
      }
      gl.uniform3f(uni.uSpinAxis, sp2.ax.x, sp2.ax.y, sp2.ax.z);
      gl.uniform1f(uni.uSpinPhase, sp2.phase);
      uploadGroundDetail(b, q, sp2, isStar || banded);
      gl.uniform1f(uni.uDeckPhase, sp2.deck);
      gl.uniform1f(uni.uBandPhase, sp2.band);
      gl.uniform1f(uni.uShearPhase, sp2.shear);
      gl.uniform1f(uni.uWeather, sp2.weather);
      gl.uniform2f(uni.uFlow, sp2.flow, sp2.windDir);
      if (uni.uCy) {
        CY_P.fill(0); CY_Q.fill(0);
        var cys = sp2.cyclones || [];
        for (var ci = 0; ci < cys.length && ci < 10; ci++) {
          var cy = cys[ci];
          CY_P[ci * 4] = cy.c.x; CY_P[ci * 4 + 1] = cy.c.y; CY_P[ci * 4 + 2] = cy.c.z; CY_P[ci * 4 + 3] = cy.r;
          CY_Q[ci * 4] = cy.twist; CY_Q[ci * 4 + 1] = cy.wet; CY_Q[ci * 4 + 2] = cy.storm; CY_Q[ci * 4 + 3] = cy.eye;
        }
        gl.uniform4fv(uni.uCy, CY_P);
        gl.uniform4fv(uni.uCyB, CY_Q);
      }
      gl.uniform3f(uni.uStormSalt, sp2.salt[0], sp2.salt[1], sp2.salt[2]);
      gl.uniform3f(uni.uStormSaltPrev, sp2.saltPrev[0], sp2.saltPrev[1], sp2.saltPrev[2]);
      gl.uniform4f(uni.uStormSlow, sp2.slow[0], sp2.slow[1], sp2.slow[2], sp2.slow[3]);
      gl.uniform1f(uni.uStormPhase, sp2.stormPhase);
      gl.uniform1f(uni.uFlashGain, flashGain);
      gl.uniform1f(uni.uCenterDepth, q.depth);
      gl.uniform1f(uni.uWorldRadius, b.radius || 1);
      gl.uniform1f(uni.uHaloPush, (b.ring && ringProg) ? b.ring.outer : 0);
      gl.uniform3f(uni.uCenterRel, q.rel.x, q.rel.y, q.rel.z);
      /* The shaft mouth, if the port we are cutting a hole for is on THIS
       * body. Recomputed against this frame's eye rather than stored as a
       * relative vector by the caller, for the same reason uCenterRel is:
       * the subtraction has to happen in double precision, once, here. */
      if (hole && hole.bodyId === b.id) {
        gl.uniform3f(uni.uHoleRel, hole.pos.x - cam.eye.x,
                     hole.pos.y - cam.eye.y, hole.pos.z - cam.eye.z);
        gl.uniform1f(uni.uHoleR, hole.radius);
        gl.uniform1f(uni.uHoleDepth, hole.depth || 0);
      } else {
        gl.uniform1f(uni.uHoleR, 0);
      }
      uploadSeaPort(b, cam);
      if (groundCone && groundCone.bodyId === b.id) {
        var gc = groundCone.cone;
        gl.uniform4f(uni.uConeS, gc.pos.x - cam.eye.x, gc.pos.y - cam.eye.y,
                     gc.pos.z - cam.eye.z, 1);
        gl.uniform3f(uni.uConeR, gc.rShip, gc.rEye, gc.cap > 0 ? gc.cap : 1e9);
      } else {
        gl.uniform4f(uni.uConeS, 0, 0, 0, 0);
      }
      /* The horizon haze, on the world the ground sky is over. */
      if (groundSky && groundSky.bodyId === b.id) setSkyUniforms(uni, groundSky);
      else { gl.uniform4f(uni.uSkyA, 0, 0, 0, 0); gl.uniform4f(uni.uSkyC, 0, 0, 1, 0); }
      /* Anything else in the sky - the sun, a moon, a neighbour - is
       * above the deck, and the deck hides it (overcastFor's veil). */
      gl.uniform1f(uni.uSkyVeil, (groundSky && groundSky.over && groundSky.bodyId !== b.id) ? groundSky.over.veil : 0);
      if (groundCut && groundCut.bodyId === b.id) {
        uploadBox(uni, groundCut.box, cam);
      } else {
        gl.uniform4f(uni.uBoxO, 0, 0, 0, 0);
      }
      gl.uniform2f(uni.uScreenPx, cam.cx, cam.cy);
      gl.uniform1f(uni.uFlen, cam.flen);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
  }

  /* One star through FRAG_STELLAR. Everything it shows is decided in
   * stellar.js (Stellar.visual); this is upload and nothing else. Returns
   * false - and the body pass draws the plain disc - if there is no
   * Stellar to ask. */
  /* A giant draws as the main sequence does (its granules are just few and
   * huge); a pulsar as a magnetar's spark with nothing coming off it. */
  var KIND_NUM = { main: 0, magnetar: 1, whitedwarf: 2, bluegiant: 3, giant: 0, pulsar: 1 };
  function drawStellar(q) {
    var St = global.Stellar;
    if (!St || !St.visual) return false;
    var b = q.body, cam = q.cam;
    var vis = St.visual(b, q.t, LOOP_N, LOOP_S);
    if (!vis) return false;
    var p = vis.p, u = stellarUni;
    var kind = KIND_NUM[p.kind] || 0;
    var R = St.drawnRadius(b);
    var ext = 0;
    LOOP_PBUF.fill(0); LOOP_ABUF.fill(0); LOOP_XBUF.fill(0);
    var n = Math.min(LOOP_N, vis.loops.length);
    for (var li = 0; li < n; li++) {
      var L = vis.loops[li];
      for (var s = 0; s < LOOP_S; s++) {
        var pt = L.pts[s] || L.pts[L.pts.length - 1];
        var o = (li * LOOP_S + s) * 3;
        LOOP_PBUF[o] = pt.x; LOOP_PBUF[o + 1] = pt.y; LOOP_PBUF[o + 2] = pt.z;
        ext = Math.max(ext, Math.sqrt(pt.x * pt.x + pt.y * pt.y + pt.z * pt.z));
      }
      /* Width: a magnetar's are field tubes the size of the system's
       * glow; a star's are threads on its face. */
      var w = (kind === 1 ? 0.035 : 0.017) * (1 + 0.6 * Math.min(2, L.e || 0)) * (L.big ? 1.6 : 1);
      LOOP_ABUF[li * 4] = Math.min(2.2, L.brightness);
      LOOP_ABUF[li * 4 + 1] = Math.min(3, L.flash || 0);
      LOOP_ABUF[li * 4 + 2] = w;
      LOOP_ABUF[li * 4 + 3] = L.pre || 0;
      if (L.plasmoid) {
        LOOP_XBUF[li * 4] = L.plasmoid.x; LOOP_XBUF[li * 4 + 1] = L.plasmoid.y; LOOP_XBUF[li * 4 + 2] = L.plasmoid.z;
        LOOP_XBUF[li * 4 + 3] = (kind === 1 ? 0.12 : 0.03) * L.fade;
        var pr = Math.sqrt(L.plasmoid.x * L.plasmoid.x + L.plasmoid.y * L.plasmoid.y + L.plasmoid.z * L.plasmoid.z);
        ext = Math.max(ext, pr);
      }
    }
    /* Room for the loops and the corona: a magnetar's field reaches far. */
    var pad = kind === 1 ? Math.max(4.5, Math.min(7, ext + 0.6)) : Math.max(3.2, Math.min(4.5, ext + 0.3));

    gl.useProgram(stellarProg);
    gl.bindVertexArray(vao);
    gl.uniform2f(u.uViewportPx, vw, vh);
    gl.uniform1f(u.uNear, DEPTH_NEAR);
    gl.uniform1f(u.uInvLogRange, INV_LOG_RANGE);
    gl.uniform2f(u.uCenterPx, q.x, q.y);
    var quadPx = q.r * pad;
    var centreDist = Math.sqrt(q.rel.x * q.rel.x + q.rel.y * q.rel.y + q.rel.z * q.rel.z);
    if (centreDist < R * 4) {
      quadPx = Math.max(quadPx, Math.max(Math.abs(q.x), Math.abs(vw - q.x)) + Math.max(Math.abs(q.y), Math.abs(vh - q.y)));
    }
    gl.uniform1f(u.uQuadPx, quadPx);
    gl.uniform1f(u.uPad, pad);
    gl.uniform3f(u.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(u.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(u.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform2f(u.uScreenPx, cam.cx, cam.cy);
    gl.uniform1f(u.uFlen, cam.flen);
    var c = starRGB(b);
    gl.uniform3f(u.uColor, c[0], c[1], c[2]);
    gl.uniform3f(u.uCenterRel, q.rel.x, q.rel.y, q.rel.z);
    gl.uniform1f(u.uWorldRadius, R);
    gl.uniform1f(u.uSkyVeil, (groundSky && groundSky.over && groundSky.bodyId !== b.id) ? groundSky.over.veil : 0);
    gl.uniform4f(u.uStarA, p.granCells || 0, p.spots || 0, p.activity || 0, kind);
    /* Seconds for the boil: the wall clock, folded, like the aurora's - a
     * granule's life is not something the time warp should race. */
    var flash = 0;
    for (var fi = 0; fi < n; fi++) flash = Math.max(flash, vis.loops[fi].big ? (vis.loops[fi].flash || 0) * 0.15 : 0);
    gl.uniform4f(u.uStarB, kind === 1 ? Math.max(1e-4, (b.radius || 12) / R) : 0,
                 (Date.now() / 1000) % 3600, Math.min(0.6, flash), 0.8 + 0.6 * (p.activity || 0));
    gl.uniform3f(u.uSpinE1, vis.e1.x, vis.e1.y, vis.e1.z);
    gl.uniform3f(u.uSpinE2, vis.e2.x, vis.e2.y, vis.e2.z);
    gl.uniform3f(u.uSpinA, vis.ax.x, vis.ax.y, vis.ax.z);
    gl.uniform3fv(u.uLoopP, LOOP_PBUF);
    gl.uniform4fv(u.uLoopA, LOOP_ABUF);
    gl.uniform4fv(u.uLoopX, LOOP_XBUF);
    gl.uniform1i(u.uLoopN, n);
    gl.uniform1f(u.uLoopExt, ext);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }

  /* ---- A MESH WHOLLY OFF THE SCREEN IS NOT DRAWN (2026-12-22) -----------
   * Astra, on the Crawler's RX 540: "anything that will speed up the
   * game". A station's model is up to 94k triangles, and when it stood
   * beside you or behind you every one of its corners still went through
   * the vertex shader to be clipped away. Now each mesh's bounding sphere
   * (worked out once, from its own vertices, and kept on it like _gl) is
   * tested against the four sides of the view, and one that is entirely
   * outside is skipped. The view is the pyramid through the eye and the
   * edges of the canvas (vw, vh), so its four planes together also say
   * "in front of the eye": a sphere wholly behind you fails them too.
   *
   * Lossless by construction - a skipped mesh has no corner that could
   * land on a pixel - with two places where that would not hold, which
   * keep drawing everything: a tear in the sky moves each corner to where
   * its image is seen (TEAR_GLSL), so an object off to the side can be
   * lensed onto the screen; and a depth-only pane belongs to a room, not
   * to the view. The sphere is padded by 2% and a pixel, for the edge
   * antialiasing. Only the world's mesh pass is culled: the cockpit has
   * its own pass and its own eye. */
  var CULL_PAD = 1.02;
  function meshSphere(mesh) {
    if (mesh._bs) return mesh._bs;
    var v = mesh.v, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], i, k;
    /* Only the corners a face uses: a vertex nobody draws cannot widen what
     * is seen, and must not shrink it either. */
    for (i = 0; i < mesh.f.length; i++) {
      for (k = 0; k < 3; k++) {
        var p = v[mesh.f[i][k]];
        if (p[0] < lo[0]) lo[0] = p[0]; if (p[0] > hi[0]) hi[0] = p[0];
        if (p[1] < lo[1]) lo[1] = p[1]; if (p[1] > hi[1]) hi[1] = p[1];
        if (p[2] < lo[2]) lo[2] = p[2]; if (p[2] > hi[2]) hi[2] = p[2];
      }
    }
    var c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], r2 = 0;
    for (i = 0; i < mesh.f.length; i++) {
      for (k = 0; k < 3; k++) {
        var q = v[mesh.f[i][k]], dx = q[0] - c[0], dy = q[1] - c[1], dz = q[2] - c[2];
        var d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > r2) r2 = d2;
      }
    }
    mesh._bs = { c: c, r: Math.sqrt(r2) };
    return mesh._bs;
  }
  /* `m` is a mesh-queue entry, `cam` the camera its pass is drawn through
   * (cx, cy, flen, r, u, f), `w` and `h` the viewport in CSS px. */
  function meshOffscreen(m, cam, w, h) {
    if (!m.mesh || !m.mesh.f || !m.mesh.f.length || !cam || !(cam.flen > 0)) return false;
    var bs = meshSphere(m.mesh), sc = m.scale || 0;
    /* The frame's axes, as long as they are (a frame is unit length in
     * practice; the longest is taken so a stretched one is never cut). */
    var lr = Math.sqrt(m.r.x * m.r.x + m.r.y * m.r.y + m.r.z * m.r.z);
    var lu = Math.sqrt(m.u.x * m.u.x + m.u.y * m.u.y + m.u.z * m.u.z);
    var lf = Math.sqrt(m.f.x * m.f.x + m.f.y * m.f.y + m.f.z * m.f.z);
    var cx = bs.c[0] * sc, cy = bs.c[1] * sc, cz = bs.c[2] * sc;
    var px = m.rel.x + m.r.x * cx + m.u.x * cy + m.f.x * cz;
    var py = m.rel.y + m.r.y * cx + m.u.y * cy + m.f.y * cz;
    var pz = m.rel.z + m.r.z * cx + m.u.z * cy + m.f.z * cz;
    var R = bs.r * sc * Math.max(lr, lu, lf) * CULL_PAD;
    /* Into the camera's own axes. */
    var X = px * cam.r.x + py * cam.r.y + pz * cam.r.z;
    var Y = px * cam.u.x + py * cam.u.y + pz * cam.u.z;
    var Z = px * cam.f.x + py * cam.f.y + pz * cam.f.z;
    var F = cam.flen, L = cam.cx + 1, Rt = (w - cam.cx) + 1, T = cam.cy + 1, B = (h - cam.cy) + 1;
    /* screen x = cx + F X / Z, screen y = cy - F Y / Z; each edge is a
     * plane through the eye, and a sphere further than R outside any one
     * of them is off the screen. */
    if ((F * X + L * Z) / Math.sqrt(F * F + L * L) < -R) return true;      // past the left edge
    if ((Rt * Z - F * X) / Math.sqrt(F * F + Rt * Rt) < -R) return true;   // past the right
    if ((T * Z - F * Y) / Math.sqrt(F * F + T * T) < -R) return true;      // above the top
    if ((F * Y + B * Z) / Math.sqrt(F * F + B * B) < -R) return true;      // below the bottom
    return false;
  }
  GL._meshOffscreen = meshOffscreen;    // for test/meshcull.test.js
  GL._meshSphere = meshSphere;
  GL.culledMeshes = 0;                  // last frame's count, for a probe

  function drawMeshes() {
    GL.culledMeshes = 0;
    if (!meshQueue.length) return;
    /* Depth-tested against the planets already in the buffer — which is
     * what lets a ship pass behind a world instead of being painter-sorted
     * in front of it.
     *
     * BLENDING STAYS OFF even now that some faces are translucent, and that
     * is the point of doing it with a dither: glass here is a pattern of
     * kept and discarded fragments, not a blend, so this pass still needs
     * no blend state and — more importantly — still needs no sort. Turning
     * blending on would cost fill rate for nothing and would not make the
     * glass any more correct. */
    meshPassBegin(meshQueue[0].cam);
    for (var i = 0; i < meshQueue.length; i++) {
      var mq = meshQueue[i];
      /* GL.queueWindows: the world so far is finished, its depth is
       * dropped, and the windows go in depth-only (see there). */
      if (mq.clearDepth) {
        /* THE REST OF THE WORLD FIRST (2026-11-03): the tears, the bolts
         * and the rings are passes of their own after this one, and once
         * the depth below is cleared and the deck drawn they would be
         * tested against the deck and the panes — so a planet's ring and a
         * storm's lightning were never seen through the tube's windows,
         * while the outside view drew both. Drawn here, while the depth
         * is still the world's, they are in the picture the panes show;
         * their queues are then emptied so GL.end does not draw them a
         * second time over the room. */
        drawTears(); drawBolts(); drawRings();
        tearQueue.length = 0; boltQueue.length = 0; ringQueue.length = 0;
        /* drawRings leaves alpha writes off (the glow mask), and the room
         * after this must write them as the mesh pass always has. */
        gl.colorMask(true, true, true, true);
        gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
        meshPassBegin(mq.cam);
        continue;
      }
      if (mq.depthOnly) {
        gl.colorMask(false, false, false, false);
        drawQueuedMesh(mq);
        gl.colorMask(true, true, true, true);
        continue;
      }
      if (!tearN && meshOffscreen(mq, mq.cam, vw, vh)) { GL.culledMeshes++; continue; }
      drawQueuedMesh(mq);
    }
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
  }

  /* ---- WINDOWS IN A ROOM DRAWN INTO THE WORLD (2026-11-02) ---------------
   * The sea platform's covered tube: the deck walk.js lays out stands on
   * the rig, and through its panes you see the rig, the sea and the sky.
   * It is the cockpit's trick (queueCockpit, below) moved into the mesh
   * pass, because the deck is a mesh-pass item there (her hangar shares
   * the pass with her hull, and her rooms take the cockpit pass after).
   *
   * Everything queued before this call is the world, drawn from the
   * walker's eye. Then the DEPTH is cleared - the rig's own shell, the hub
   * and the dome stand all round the deck and some of their faces are
   * nearer the eye than the deck's walls; left in the buffer they would be
   * drawn through the room. Then the panes, depth only. Everything queued
   * after (the deck, her hull) is depth-tested against the panes alone: a
   * wall behind a pane is further than the pane and is not drawn, so the
   * world's colour stays there. What the depth clear used to cost: the
   * passes after the mesh pass (rings, tears, lightning bolts) were tested
   * against the deck and the panes, so a planetary ring was not seen
   * through a pane. Since 2026-11-03 drawMeshes draws them at the depth
   * clear, before the room (see there). */
  GL.queueWindows = function (cam, frame, mesh, scale) {
    if (!gl || !meshProg || !mesh || !mesh.f || !mesh.f.length) return false;
    meshQueue.push({ clearDepth: true, cam: cam });
    if (!GL.queueMesh(cam, frame, mesh, scale, ZERO3, 0)) return false;
    meshQueue[meshQueue.length - 1].depthOnly = true;
    return true;
  };

  function meshPassBegin(cam) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.useProgram(meshProg);
    gl.uniform2f(meshUni.uViewportPx, vw, vh);
    gl.uniform2f(meshUni.uCenterPx, cam.cx, cam.cy);
    gl.uniform1f(meshUni.uFlen, cam.flen);
    gl.uniform3f(meshUni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(meshUni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(meshUni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(meshUni.uNear, DEPTH_NEAR);
    gl.uniform1f(meshUni.uInvLogRange, INV_LOG_RANGE);
    setTearUniforms(meshUni);
  }

  /* ---- THE COCKPIT, last of the world (2026-10-24) -----------------------
   * Astra: "a modeled interior for every ship … specifically the cockpit."
   * The room is a mesh like any other, in the ship's frame — but it is
   * cut by its windows, and the windows are not holes in it. Every pane is
   * drawn first with colour writes off: it puts its depth in the buffer
   * and nothing else. Then the room: any wall behind a pane is further than
   * the pane and fails the depth test, so whatever the world already drew
   * there — stars, a planet, the station you are parked in — is what you
   * see. That is why this pass comes after everything outside (bodies,
   * hulls, tears, lightning, rings) and before the screens: once a pane
   * has written its depth, nothing beyond it can be drawn.
   *
   * Indoors-lit always: a cockpit has no sun in it. Your own hull is never
   * queued in the seat view, so nothing of the ship's outside is in the
   * way of the glass. */
  var cockpitQ = null;
  GL.queueCockpit = function (cam, frame, portals, room, parts, scale) {
    if (!gl || !meshProg || !room || !room.f || !room.f.length) return false;
    function item(mesh, off) {
      off = off || ZERO_OFF;
      var p = {
        x: frame.pos.x + (frame.right.x * off[0] + frame.up.x * off[1] + frame.fwd.x * off[2]) * scale,
        y: frame.pos.y + (frame.right.y * off[0] + frame.up.y * off[1] + frame.fwd.y * off[2]) * scale,
        z: frame.pos.z + (frame.right.z * off[0] + frame.up.z * off[1] + frame.fwd.z * off[2]) * scale
      };
      return { mesh: mesh, rel: { x: p.x - cam.eye.x, y: p.y - cam.eye.y, z: p.z - cam.eye.z },
               scale: scale, sun: ZERO3, r: frame.right, u: frame.up, f: frame.fwd, cam: cam,
               glow: 0, wind: ZERO3, alpha: 1, paint: null, indoors: 1, cut: null,
               /* A station's rooms walked on foot come through here, and
                * wear her surface like the rest of her (2026-11-10); a
                * ship's cockpit is queued with none set. */
               surf: surfFlag };
    }
    cockpitQ = {
      cam: cam,
      portals: portals && portals.f && portals.f.length ? item(portals) : null,
      room: item(room),
      parts: (parts || []).filter(function (pt) { return pt && pt.mesh && pt.mesh.f && pt.mesh.f.length; })
                          .map(function (pt) { return item(pt.mesh, pt.off); })
    };
    return true;
  };
  var ZERO_OFF = [0, 0, 0];

  function drawCockpit() {
    var q = cockpitQ;
    cockpitQ = null;
    if (!q) return;
    meshPassBegin(q.cam);
    if (q.portals) {
      gl.colorMask(false, false, false, false);
      drawQueuedMesh(q.portals);
      gl.colorMask(true, true, true, true);
    }
    drawQueuedMesh(q.room);
    for (var i = 0; i < q.parts.length; i++) drawQueuedMesh(q.parts[i]);
    gl.bindVertexArray(null);
    gl.enable(gl.BLEND);
  }

  function drawQueuedMesh(m) {
      var up = uploadMesh(m.mesh);
      gl.bindVertexArray(up.vao);
      gl.uniform3f(meshUni.uModelRel, m.rel.x, m.rel.y, m.rel.z);
      gl.uniform1f(meshUni.uScale, m.scale);
      gl.uniform3f(meshUni.uSunDir, m.sun.x, m.sun.y, m.sun.z);
      gl.uniform1f(meshUni.uGlow, m.glow);
      gl.uniform3f(meshUni.uWind, m.wind.x, m.wind.y, m.wind.z);
      gl.uniform1f(meshUni.uAlpha, m.alpha);
      if (m.paint) {
        gl.uniform4f(meshUni.uPaint, m.paint.p[0], m.paint.p[1], m.paint.p[2], 0.72);
        gl.uniform3f(meshUni.uTrim, m.paint.t[0], m.paint.t[1], m.paint.t[2]);
      } else {
        gl.uniform4f(meshUni.uPaint, 0, 0, 0, 0);
      }
      gl.uniform1f(meshUni.uIndoors, m.indoors);
      gl.uniform1f(meshUni.uSheen, m.sheen || 0);
      if (m.lamps) {
        for (var li = 0; li < 24; li++) LAMP_KM[li] = m.lamps[li] * m.scale;
        gl.uniform4fv(meshUni.uLamps, LAMP_KM);
        gl.uniform1f(meshUni.uLampK, 1);
      } else gl.uniform1f(meshUni.uLampK, 0);
      if (m.surf) gl.uniform4f(meshUni.uSurf, m.surf.town ? 2 : 1, m.surf.seed, m.surf.style, m.surf.up || 0);
      else gl.uniform4f(meshUni.uSurf, 0, 0, 0, 0);
      gl.uniform2f(meshUni.uSurfK, m.surf ? m.surf.ship || 0 : 0, m.surf ? m.surf.k || 1 : 1);
      /* Wall-clock seconds, wrapped so float32 keeps them exact enough for
       * a lamp to blink on time. */
      gl.uniform1f(meshUni.uSurfT, ((typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000) % 3600);
      var fill = groundSky && groundSky.fill;
      gl.uniform3f(meshUni.uSkyFill, fill ? fill[0] : 0, fill ? fill[1] : 0, fill ? fill[2] : 0);
      gl.uniform1f(meshUni.uSunK, (groundSky && groundSky.over) ? groundSky.over.sunK : 1);
      gl.uniform3f(meshUni.uBay, typeof m.bayZ === 'number' ? m.bayZ : BAY_OFF, BAY_FILL, BAY_SUN);
      /* m.cam: this loop has no `cam` of its own, and until the canopy
       * wells (2026-10-31) nothing queued a mesh with a box to find out. */
      if (m.box) uploadBox(meshUni, m.box, m.cam);
      else gl.uniform4f(meshUni.uBoxO, 0, 0, 0, 0);
      if (m.cut) {
        gl.uniform4f(meshUni.uCut, m.cut.x, m.cut.y, m.cut.z, 1);
        gl.uniform3f(meshUni.uCutR, m.cut.rShip, m.cut.rEye, m.cut.rim);
        gl.uniform1f(meshUni.uCutCap, m.cut.cap);
        gl.uniform3f(meshUni.uCutRim, m.cut.color[0], m.cut.color[1], m.cut.color[2]);
        gl.uniform3f(meshUni.uCutBand, m.cut.bandMax, m.cut.quiet, m.cut.drain);
        gl.uniform3f(meshUni.uCutUp, m.cut.up.x, m.cut.up.y, m.cut.up.z);
        gl.uniform1f(meshUni.uCutFloor, m.cut.floor);
      } else {
        gl.uniform4f(meshUni.uCut, 0, 0, 0, 0);
      }
      /* Column-major, and the columns are the frame's own axes — so a
       * local +x lands along `right`, +y along `up`, +z along `fwd`,
       * matching localToWorld() in render.js exactly. */
      gl.uniformMatrix3fv(meshUni.uRot, false, [
        m.r.x, m.r.y, m.r.z,
        m.u.x, m.u.y, m.u.z,
        m.f.x, m.f.y, m.f.z
      ]);
      gl.drawArrays(gl.TRIANGLES, 0, up.count);
  }

  /* Terrain, per world type: how much of it is under something, what that
   * something looks like, and how far the ice reaches.
   *
   * `ocean` is a sea LEVEL against the elevation field, not a percentage —
   * fbm here sits around 0.5, so 0.5 is roughly half drowned and 0.72 is
   * mostly water. A gas or ice giant has no surface to flood and no pole to
   * freeze; what it has is banding, which the cloud layer already draws.
   *
   * Lives here rather than in the generator because it is appearance, not
   * simulation — nothing in the flight model or the economy asks where a
   * coastline is. If sea level ever starts mattering to gameplay it should
   * move to generate.js with the atmospheres. */
  var TERRAIN = {
    molten:   { ocean: 0.52, sea: '#ff7a2e', ice: 0.00 },   // lava, not water
    rocky:    { ocean: 0.00, sea: '#000000', ice: 0.04 },
    desert:   { ocean: 0.16, sea: '#8f6a3a', ice: 0.07 },   // dry basins
    terran:   { ocean: 0.55, sea: '#2a5c93', ice: 0.16 },
    ocean:    { ocean: 0.78, sea: '#1f5586', ice: 0.13 },
    tundra:   { ocean: 0.38, sea: '#3f6a86', ice: 0.34 },
    iceball:  { ocean: 0.10, sea: '#8fb8cc', ice: 0.62 },
    iceGiant: { ocean: 0.00, sea: '#000000', ice: 0.00 },
    gasGiant: { ocean: 0.00, sea: '#000000', ice: 0.00 }
  };
  /* THE TABLE LIVES IN WEATHER.JS now (2026-10-25): the survey reads the
   * same seas and caps on the CPU to put water where the picture shows it.
   * The copy above is the fallback for gl.js loaded on its own (the hull
   * viewer), and test/survey.test.js checks the two have not drifted. */
  function terrainOf(b) {
    var W = global.Weather;
    if (W && W.terrainOf) return W.terrainOf(b);
    return TERRAIN[b.type] || { ocean: 0, sea: '#000000', ice: 0 };
  }

  /* ---- AURORAE AND THE ENVELOPE, the JS half (2026-11-10) ----------------
   * The envelope is as deep as the air is tall: scale height against
   * Earth-ish 8.8 km, square-rooted and clamped so a gas giant gets a deep
   * soft shell and a thin world a hairline, never a different planet. */
  function haloThickness(b, airAmount) {
    var at = b.atmosphere, H = (at && at.scaleHeight) || 8.8;
    return (0.055 + 0.10 * airAmount) * Math.max(0.75, Math.min(1.7, Math.sqrt(H / 8.8)));
  }
  /* The magnetic axis in world axes: the spin axis leaned `tilt` toward
   * azimuth `az` in the body frame, carried round by the world's phase so
   * the field turns with the planet, exactly as the surface lookup is
   * turned. Pure, so the suite can check the geometry without a GPU. */
  function magAxisOf(mag, ax, phase) {
    var h = Math.abs(ax.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
    var e1 = { x: h.y * ax.z - h.z * ax.y, y: h.z * ax.x - h.x * ax.z, z: h.x * ax.y - h.y * ax.x };
    var l = Math.sqrt(e1.x * e1.x + e1.y * e1.y + e1.z * e1.z) || 1;
    e1 = { x: e1.x / l, y: e1.y / l, z: e1.z / l };
    var e2 = { x: ax.y * e1.z - ax.z * e1.y, y: ax.z * e1.x - ax.x * e1.z, z: ax.x * e1.y - ax.y * e1.x };
    var ct = Math.cos(mag.tilt), st = Math.sin(mag.tilt);
    var ca = Math.cos(mag.az + phase), sa = Math.sin(mag.az + phase);
    return { x: ax.x * ct + (e1.x * ca + e2.x * sa) * st,
             y: ax.y * ct + (e1.y * ca + e2.y * sa) * st,
             z: ax.z * ct + (e1.z * ca + e2.z * sa) * st };
  }
  GL.magAxis = magAxisOf;
  GL.haloThickness = haloThickness;
  /* main colour, fringe colour by world type. */
  var AURORA_COL = {
    terran:   ['#4dff9a', '#ff4f8a'], ocean:   ['#4dff9a', '#ff4f8a'],
    tundra:   ['#3ee8d0', '#4f8dff'], desert:  ['#aef0ff', '#5f8cff'],
    molten:   ['#ffb347', '#ff4a3a'], iceball: ['#3ee8d0', '#4f8dff'],
    iceGiant: ['#6f8bff', '#e04fff'], gasGiant: ['#b07bff', '#ff6fd0'],
    moon:     ['#a9d2ff', '#7f9bff']
  };
  function auroraUniforms(b, t, airAmount) {
    var mag = b.magnetosphere;
    if (!mag || !(airAmount > 0)) return null;
    var sp = spinOf(b, t);
    var ax = magAxisOf(mag, sp.ax, sp.phase);
    var cols = AURORA_COL[b.type] || AURORA_COL.moon;
    var c1 = rgb(cols[0], [0.3, 1, 0.6]), c2 = rgb(cols[1], [1, 0.3, 0.5]);
    var vis = mag.strength * Math.min(1, 0.3 + airAmount / 0.6 * 0.7);
    var colat = 0.36 + 0.10 * (mag.activity - 0.5) - 0.06 * (mag.strength - 0.5);
    /* A STORM ON THE WORLD (2026-12-22, fieldlines.js): a CME pressing on the
     * field drives the aurorae brighter and pushes the ovals toward the
     * equator, the way a big storm puts them over places that never see
     * them. Seen by everyone, magnetometer or not (Astra). */
    var FL = global.FieldLines, st = FL && FL.stormOf ? FL.stormOf(b) : 0;
    var act = mag.activity;
    if (st > 0) { vis *= 1 + 2.5 * st; colat += 0.10 * st; act = Math.min(1, act + 0.5 * st); }
    return { mag: [ax.x, ax.y, ax.z, vis],
             a: [c1[0], c1[1], c1[2], colat],
             b: [c2[0], c2[1], c2[2], act] };
  }
  GL.auroraUniforms = auroraUniforms;

  var ATMO_TINT = {
    molten:   '#ff9a5c', desert: '#e8c79a', terran: '#8fc4ff',
    ocean:    '#7fb8ff', tundra: '#b8d4e8', iceball: '#cfe8f5',
    iceGiant: '#7fe0f0', gasGiant: '#f0cd9a'
  };
  function atmoTint(b) {
    return rgb(ATMO_TINT[b.type] || '#9fc8ff', [0.62, 0.78, 1.0]);
  }
  /* Thicker air glows harder, but only up to a point — a gas giant should
   * not be a lamp. Anchored on Earth's 1.225 kg/m^3 reading as "a proper
   * atmosphere", i.e. about 0.6. (Lifted out of the body pass so the sky
   * below can ask the same question.) */
  function airOf(b) {
    var at = b && b.atmosphere;
    return at ? Math.min(1, Math.sqrt(at.rho0 / 1.225) * 0.6) : 0;
  }

  /* ---- the pit wall's API ------------------------------------------------
   * `w` is what the wall is, in world terms, and it is all the CPU does per
   * frame: main.js/render.js fill it from the cone and the port, and the
   * eye-relative subtraction happens here, in double precision, once.
   *   ship, entrance (world km), east, north, up (unit), p1, p2 (unit,
   *   square to the eye-ship line), rShip, rEye, cap (km), r (km per pad
   *   radius), room { x0, x1, y0, y1, z0, z1 } pad radii, lift, duct,
   *   shipXY [x, y] metres from the mouth, seed, dip [x, y], ph [3], sun. */
  /* ---- ONE EDGE WHERE A BUILDING STANDS (2026-11-02, sixth round) --------
   * Where a station building stood on the cut's edge there were two burnt
   * edges, one inside the other: the street's band, seen THROUGH the
   * cut-away building (its roof is nearer the eye, so the cone takes it
   * wider on screen than it takes the ground under it), a thin dark strip
   * that was the street's scorched half, then the building's own band. The
   * "double orange line" Astra rejected on 2026-10-26, back by another
   * road. Her call: the building's edge wins. So the street's band and the
   * lip's are left out wherever one of the port's cut meshes stands over
   * the street, and each place has exactly one edge. Left at that, the
   * plain street showed through the cut-away building between the hole
   * and its band, and read as a ledge — worse than the double line, the
   * coordinator said on the first shots — so that strip is the building's
   * sliced wall, scorched (UNDER A BUILDING, in FRAG_WALL).
   *
   * Which meshes: exactly those the cut was on this frame (meshQueue
   * entries carrying `cut`) — the port's model, its city and its dressing,
   * whatever art the port has, with no second list of what a building is to
   * fall out of step with. Their footprint is drawn once into a small mask
   * (THE FOOTPRINT over FRAG_FOOT) and kept until one of them moves in the
   * ground frame or the set changes — a door leaf on its run, a mesh
   * swapped in when its art arrives. The CPU's part per frame is a dozen
   * dot products a mesh, to make the key that says nothing moved. */
  var FOOT_N = 1024;      // texels a side (FOOT_MIN, FOOT_TOP: by FRAG_WALL, which reads them)
  /* WHERE THE MASK LIES. The edge exists only where the cone crosses the
   * street, so the mask is laid round that crossing, not round the port:
   * a square twice the cone's band there across, stretched by 1/sin of the
   * axis's elevation (a slanted cone meets the street in a long ellipse),
   * its side a power of two in km and its centre snapped to a quarter of
   * that, so an orbiting eye moves it — and redraws it — only now and then.
   * At Ashford from 1.4 km that is a 1 km square, a metre a texel. With
   * the eye under the street there is no crossing, and FOOT_REACH pad
   * radii round the mouth are covered. Off the mask the street keeps its
   * band, as it did before. */
  var FOOT_REACH = 3, FOOT_MAX = 8;   // pad radii; km
  /* A mesh's placement in the ground frame: its origin east, north, up of
   * the mouth (km) and its three axes in east, north, up — the numbers
   * FRAG_FOOT is given, and the key. `ent` is the mouth relative to the
   * same eye the mesh's `rel` was taken from. */
  /* What FRAG_WALL paints each kind of street point, as [r, g, b, glow]:
   * 'hot', 'scorched', and 'face', a building's sliced wall over the
   * street. The same constants the shaders are written from. */
  GL.cutColour = function (kind, rim) {
    var c = rim || CUT_RIM;
    if (kind === 'hot') return [c[0], c[1], c[2], 0.85];
    if (kind === 'scorched' || kind === 'face') return CUT_SCORCHED.concat([0]);
    return null;
  };
  GL.groundPlace = function (w, ent, m) {
    var E = w.east, N = w.north, U = w.up;
    var ox = m.rel.x - ent.x, oy = m.rel.y - ent.y, oz = m.rel.z - ent.z;
    function p(v) { return [v.x * E.x + v.y * E.y + v.z * E.z, v.x * N.x + v.y * N.y + v.z * N.z,
                            v.x * U.x + v.y * U.y + v.z * U.z]; }
    var r = p(m.r), u = p(m.u), f = p(m.f);
    return { off: p({ x: ox, y: oy, z: oz }), rot: [r[0], r[1], r[2], u[0], u[1], u[2], f[0], f[1], f[2]],
             scale: m.scale };
  };
  /* -> [centre east, centre north (km from the mouth), half the side (km)],
   * for the eye at `eye` (world km). */
  GL.footprintBox = function (w, eye) {
    var U = w.up, E = w.east, N = w.north;
    function d(a, b) { return (a.x - b.x) * U.x + (a.y - b.y) * U.y + (a.z - b.z) * U.z; }
    var hS = d(w.ship, w.entrance), hE = d(eye, w.entrance);
    var ax = { x: eye.x - w.ship.x, y: eye.y - w.ship.y, z: eye.z - w.ship.z };
    var L = Math.sqrt(ax.x * ax.x + ax.y * ax.y + ax.z * ax.z);
    if (!(hE > 0 && hS < hE && L > 1e-9 && w.cap > 0)) return [0, 0, FOOT_REACH * w.r];
    var s = -hS / (hE - hS);
    var X = { x: w.ship.x + ax.x * s - w.entrance.x, y: w.ship.y + ax.y * s - w.entrance.y,
              z: w.ship.z + ax.z * s - w.entrance.z };
    var xe = X.x * E.x + X.y * E.y + X.z * E.z, xn = X.x * N.x + X.y * N.y + X.z * N.z;
    var want = Math.min(FOOT_MAX, w.cap * (1 + (w.rim || 0)) * 2 / Math.max((hE - hS) / L, 0.05));
    var half = Math.pow(2, Math.ceil(Math.log(want) / Math.LN2)), q = half / 2;
    return [Math.round(xe / q) * q, Math.round(xn / q) * q, half];
  };
  /* FRAG_FOOT in JS, without the texels: how tall `items` ({ mesh, place }
   * from GL.groundPlace) stand over the point `p` (world km), in km — the
   * tallest face whose shadow straight down covers it, of those FOOT_MIN
   * or more over the street — and 0 where none does. What FRAG_WALL's
   * footH reads back, so the test can hold the band to it. */
  GL.footprintAt = function (w, items, p) {
    var q = { x: p.x - w.entrance.x, y: p.y - w.entrance.y, z: p.z - w.entrance.z };
    var pe = q.x * w.east.x + q.y * w.east.y + q.z * w.east.z;
    var pn = q.x * w.north.x + q.y * w.north.y + q.z * w.north.z;
    var pR = (w.planet && w.planet.radius > 0) ? w.planet.radius : 0, top = 0;
    for (var i = 0; i < items.length; i++) {
      var M = items[i].mesh, P = items[i].place, R = P.rot, o = P.off, s = P.scale;
      var g = function (v) {
        var x = v[0] * s, y = v[1] * s, z = v[2] * s;
        var gx = o[0] + R[0] * x + R[3] * y + R[6] * z, gy = o[1] + R[1] * x + R[4] * y + R[7] * z;
        var gz = o[2] + R[2] * x + R[5] * y + R[8] * z;
        return [gx, gy, overSphere(gx, gy, gz, pR)];
      };
      for (var k = 0; k < M.f.length; k++) {
        var a = g(M.v[M.f[k][0]]), b = g(M.v[M.f[k][1]]), c = g(M.v[M.f[k][2]]);
        var det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        if (Math.abs(det) < 1e-18) continue;
        var l1 = ((b[1] - c[1]) * (pe - c[0]) + (c[0] - b[0]) * (pn - c[1])) / det;
        var l2 = ((c[1] - a[1]) * (pe - c[0]) + (a[0] - c[0]) * (pn - c[1])) / det;
        var l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        var hz = l1 * a[2] + l2 * b[2] + l3 * c[2];
        if (hz >= FOOT_MIN && hz > top) top = Math.min(hz, FOOT_TOP);
      }
    }
    return top;
  };
  function streetFootprint(w, eye) {
    if (!footProg || !w || !(w.r > 0) || !w.east) return null;
    var items = [], key = [];
    for (var i = 0; i < meshQueue.length; i++) {
      var m = meshQueue[i];
      if (!m.cut || !m.mesh._gl) continue;
      var e = m.cam.eye;
      var pl = GL.groundPlace(w, { x: w.entrance.x - e.x, y: w.entrance.y - e.y, z: w.entrance.z - e.z }, m);
      items.push({ m: m, pl: pl });
      key.push(m.mesh._gl.id, Math.round(pl.off[0] * 1e4), Math.round(pl.off[1] * 1e4), Math.round(pl.off[2] * 1e4),
               pl.rot.map(function (v) { return Math.round(v * 1e5); }).join(':'), pl.scale);
    }
    if (!items.length) return null;
    var box = GL.footprintBox(w, eye);
    var curv = (w.planet && w.planet.radius > 0) ? 1 / (2 * w.planet.radius) : 0;
    key.push(box.join(':'), Math.round(curv * 1e9));
    key = key.join(',');
    if (foot && foot.key === key) return foot;
    if (!foot) {
      var tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, FOOT_N, FOOT_N, 0, gl.RED, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      var fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, postReady() ? post.msFbo : null);
      if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); footProg = null; return null; }
      foot = { tex: tex, fbo: fbo, key: null, box: null, builds: 0 };
    }
    /* Drawn now, between the hulls and the wall, into its own target; the
     * frame's target, viewport and clear colour are put back after. */
    var vp = gl.getParameter(gl.VIEWPORT), cc = gl.getParameter(gl.COLOR_CLEAR_VALUE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, foot.fbo);
    gl.viewport(0, 0, FOOT_N, FOOT_N);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(footProg);
    gl.uniform3f(footUni.uFBox, box[0], box[1], box[2]);
    gl.uniform1f(footUni.uFCurv, curv);
    gl.uniform1f(footUni.uFMin, FOOT_MIN);
    for (i = 0; i < items.length; i++) {
      var it = items[i], up = it.m.mesh._gl;
      gl.uniform3f(footUni.uFOff, it.pl.off[0], it.pl.off[1], it.pl.off[2]);
      gl.uniformMatrix3fv(footUni.uFRot, false, it.pl.rot);
      gl.uniform1f(footUni.uFScale, it.pl.scale);
      gl.bindVertexArray(up.vao);
      gl.drawArrays(gl.TRIANGLES, 0, up.count);
    }
    gl.bindVertexArray(null);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, postReady() ? post.msFbo : null);
    gl.viewport(vp[0], vp[1], vp[2], vp[3]);
    gl.clearColor(cc[0], cc[1], cc[2], cc[3]);
    foot.key = key; foot.box = box; foot.builds++;
    return foot;
  }
  /* For a probe: how often the footprint has been drawn, and over what. */
  GL.footprintInfo = function () { return foot ? { builds: foot.builds, box: foot.box } : null; };

  GL.queueGroundWall = function (cam, w) {
    if (!gl || !wallProg || !w) return false;
    wallQ = { cam: cam, w: w };
    return true;
  };
  function drawGroundWall() {
    var q = wallQ;
    if (!q || !wallProg) return;
    var cam = q.cam, w = q.w, u = wallUni, e = cam.eye;
    var fp = streetFootprint(w, e);       // before the wall's own state: it draws
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    /* Alpha on (fifth round): it is the glow mask, and the hot edge feeds
     * it as the port's own cut face does. Rock writes 0 there. */
    gl.colorMask(true, true, true, true);
    gl.useProgram(wallProg);
    gl.bindVertexArray(vao);
    gl.uniform2f(u.uViewportPx, vw, vh);
    gl.uniform2f(u.uCenterPx, vw / 2, vh / 2);
    gl.uniform1f(u.uQuadPx, vw + vh);
    gl.uniform2f(u.uScreenPx, cam.cx, cam.cy);
    gl.uniform1f(u.uFlen, cam.flen);
    gl.uniform3f(u.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(u.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(u.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform1f(u.uNear, DEPTH_NEAR);
    gl.uniform1f(u.uInvLogRange, INV_LOG_RANGE);
    gl.uniform3f(u.uWS, w.ship.x - e.x, w.ship.y - e.y, w.ship.z - e.z);
    gl.uniform3f(u.uWR, w.rShip, w.rEye, w.cap > 0 ? w.cap : 1e9);
    gl.uniform3f(u.uWEnt, w.entrance.x - e.x, w.entrance.y - e.y, w.entrance.z - e.z);
    gl.uniform3f(u.uWE, w.east.x, w.east.y, w.east.z);
    gl.uniform3f(u.uWN, w.north.x, w.north.y, w.north.z);
    gl.uniform3f(u.uWU, w.up.x, w.up.y, w.up.z);
    gl.uniform4f(u.uWRoomA, w.room.x0, w.room.x1, w.room.y0, w.room.y1);
    gl.uniform4f(u.uWRoomB, w.room.z0, w.room.z1, w.lift, w.duct);
    gl.uniform4f(u.uWShip, w.shipXY[0], w.shipXY[1], w.r, w.seed);
    gl.uniform4f(u.uWFold, w.dip[0], w.dip[1], w.ph[0], w.ph[1]);
    gl.uniform1f(u.uWPh3, w.ph[2]);
    /* The world's own ground (Render.groundRock); the old greys without. */
    var rk = w.rock || { fill: [0.420, 0.325, 0.220], a: [0.310, 0.290, 0.267], b: [0.357, 0.337, 0.306] };
    gl.uniform3f(u.uWFill, rk.fill[0], rk.fill[1], rk.fill[2]);
    gl.uniform3f(u.uWRockA, rk.a[0], rk.a[1], rk.a[2]);
    gl.uniform3f(u.uWRockB, rk.b[0], rk.b[1], rk.b[2]);
    gl.uniform3f(u.uSunDir, w.sun.x, w.sun.y, w.sun.z);
    if (w.planet) gl.uniform4f(u.uWPlanet, w.planet.pos.x - e.x, w.planet.pos.y - e.y,
                               w.planet.pos.z - e.z, w.planet.radius);
    else gl.uniform4f(u.uWPlanet, 0, 0, 0, 0);
    var rc = w.rimColor || CUT_RIM;
    gl.uniform4f(u.uWRim, rc[0], rc[1], rc[2], w.rim || 0);
    /* The footprint, on its own unit so nothing else's binding moves. */
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, fp ? fp.tex : null);
    gl.uniform1i(u.uWMask, 2);
    gl.activeTexture(gl.TEXTURE0);
    if (fp) gl.uniform4f(u.uWMaskB, fp.box[0], fp.box[1], fp.box[2], 1);
    else gl.uniform4f(u.uWMaskB, 0, 0, 1, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
    gl.enable(gl.BLEND);
  }
  /* FRAG_WALL's ray cast in JS: where the view ray `rd` (unit, world)
   * from `eye` meets the wall, as { t (km), p (world), cyl }, or null when
   * it runs out past her or points away. */
  GL.wallHit = function (w, eye, rd) {
    var Sx = w.ship.x - eye.x, Sy = w.ship.y - eye.y, Sz = w.ship.z - eye.z;
    var L = Math.sqrt(Sx * Sx + Sy * Sy + Sz * Sz);
    if (!(L > 1e-9)) return null;
    var c = (rd.x * Sx + rd.y * Sy + rd.z * Sz) / L;
    if (!(c > 0)) return null;
    var sn = Math.sqrt(Math.max(0, 1 - c * c));
    var k = (w.rShip - w.rEye) / L;
    var cap = Math.min(w.cap > 0 ? w.cap : 1e9, w.rEye);
    var xc = k < 0 ? Math.max(0, (w.rEye - cap) / -k) : 0;
    var t = sn > 1e-6 ? cap / sn : 1e30, cyl = t * c <= xc;
    if (!cyl) {
      var den = sn - k * c;
      if (!(den > 1e-9)) return null;
      t = w.rEye / den;
    }
    if (t * c >= L) return null;
    return { t: t, p: { x: eye.x + rd.x * t, y: eye.y + rd.y * t, z: eye.z + rd.z * t }, cyl: cyl };
  };
  /* The street's burnt edge in JS (FRAG_WALL's first block): at a point
   * `p` on the ground (world km) seen from `eye`, 'cut' inside the cone,
   * 'hot' or 'scorched' in the band just outside it, null beyond — the
   * same radius and the same fraction as FRAG_MESH's keyhole band. With
   * `items` (THE FOOTPRINT: { mesh, place } as GL.footprintAt takes),
   * 'face' where the line of sight left the cone inside a building — its
   * sliced wall, painted scorched — and the band as before everywhere else,
   * under a building or not (seventh round; see UNDER A BUILDING in
   * FRAG_WALL for why the sixth round's null under every footprint went). */
  GL.streetBand = function (w, eye, p, items) {
    var Sx = w.ship.x - eye.x, Sy = w.ship.y - eye.y, Sz = w.ship.z - eye.z;
    var px = p.x - eye.x, py = p.y - eye.y, pz = p.z - eye.z;
    var L2 = Math.max(Sx * Sx + Sy * Sy + Sz * Sz, 1e-12);
    var tt = (px * Sx + py * Sy + pz * Sz) / L2;
    if (!(tt > 0 && tt < 1)) return null;
    var rs = Math.min(w.rEye + (w.rShip - w.rEye) * tt, w.cap > 0 ? w.cap : 1e9);
    var ox = px - Sx * tt, oy = py - Sy * tt, oz = pz - Sz * tt, ds = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (ds < rs) return 'cut';
    if (items && items.length) {
      var rl = Math.sqrt(px * px + py * py + pz * pz);
      var hit = GL.wallHit(w, eye, { x: px / rl, y: py / rl, z: pz / rl });
      if (hit && hit.t < rl) {
        var qx = hit.p.x - w.entrance.x, qy = hit.p.y - w.entrance.y, qz = hit.p.z - w.entrance.z;
        var qe = qx * w.east.x + qy * w.east.y + qz * w.east.z, qn = qx * w.north.x + qy * w.north.y + qz * w.north.z;
        var he = overSphere(qe, qn, qx * w.up.x + qy * w.up.y + qz * w.up.z,
                            (w.planet && w.planet.radius > 0) ? w.planet.radius : 0);
        var fe = GL.footprintAt(w, items, hit.p);
        if (fe > 0 && he < fe) return 'face';
      }
    }
    if (ds >= rs * (1 + w.rim)) return null;
    return (ds - rs) / (rs * w.rim) < 0.35 ? 'hot' : 'scorched';
  };
  /* groundHaze's blend fraction in JS: `dist` km of path from an eye `h0`
   * km up over a world of radius `R` km (absent: flat ground, no dip), the
   * ray `down` (sine of its angle below the horizontal). */
  GL.hazeAt = function (air, dist, h0, down, R) {
    if (!(air > 0)) return 0;
    var H = 6, od = h0 > 0.01 ? dist * H * (1 - Math.exp(-h0 / H)) / h0 : dist;
    var f = 1 - Math.exp(-od * air * 0.03);
    var dip = GL.horizonDip(h0, R);
    var u = Math.max(0, Math.min(1, (down - dip) / 0.08));
    return Math.max(f, 1 - u * u * (3 - 2 * u));
  };
  /* The sine of the true horizon's angle below the horizontal, `h0` km
   * over a sphere of radius `R` km. */
  GL.horizonDip = function (h0, R) {
    return (R > 0 && h0 > 0) ? Math.sqrt(h0 * (2 * R + h0)) / (R + h0) : 0;
  };
  /* The pit wall's lip band (FRAG_WALL's last block) in JS: `depthM`
   * metres down the wall from the street where the cone's radius is `rh`
   * km — 'hot', 'scorched', or null for the rock below; and all
   * 'scorched' `under` a building (sixth round), carrying its sliced wall
   * down, where the building's own band is the hot edge. */
  GL.lipBand = function (w, rh, depthM, under) {
    var lipM = rh * w.rim * 1000;
    if (!(depthM < lipM)) return null;
    if (under) return 'scorched';
    return depthM / Math.max(lipM, 1e-6) < 0.35 ? 'hot' : 'scorched';
  };
  /* FRAG_WALL in JS, up to the bed: null where the wall is not drawn
   * (above the street, in the bay's air), else the bed index. */
  GL.wallFrag = function (w, p) {
    var qx = p.x - w.entrance.x, qy = p.y - w.entrance.y, qz = p.z - w.entrance.z;
    function d3(a) { return qx * a.x + qy * a.y + qz * a.z; }
    var hm = d3(w.up) * 1000;
    if (hm > 0) return null;
    var r = w.r, lx = d3(w.east) / r, ly = d3(w.north) / r, mz = hm * 0.001 / r - w.lift, R = w.room;
    if (lx > R.x0 && lx < R.x1 && ly > R.y0 && ly < R.y1 && mz > R.z0 && mz < R.z1) return null;
    if (Math.abs(lx) < w.duct && Math.abs(ly) < w.duct && mz >= R.z1) return null;
    var xm = lx * r * 1000, ym = ly * r * 1000, ease = Math.min(1, -hm / 40), k = Math.PI * 2 / 140;
    var fold = 0.6 * Math.sin(xm * k + w.ph[0]) * Math.cos(ym * k * 0.83 + w.ph[1]) +
               0.4 * Math.sin((xm * 0.61 - ym * 0.79) * k * 1.7 + w.ph[2]);
    var d = -(hm - ((xm - w.shipXY[0]) * w.dip[0] + (ym - w.shipXY[1]) * w.dip[1] + fold * 22) * ease);
    if (d < 0.35) return 0; if (d < 0.6) return 1; if (d < 1.8) return 2; if (d < 3.4) return 3; if (d < 6.4) return 4;
    var dd = d - 6.4, B13 = 5 * (Math.pow(1.22, 13) - 1) / 0.22;
    return 5 + (dd < B13 ? Math.floor(Math.log(1 + dd * 0.044) / Math.log(1.22)) : 13 + Math.floor((dd - B13) / 60));
  };

  /* ---- the sky from the ground (2026-11-02) ------------------------------
   *
   * Astra, looking up out of the cut at a ground port: "put daytime sky".
   * There was no sky from the ground to reuse: the planet pass draws the
   * world as a sphere seen from outside, its halo is the limb of that
   * sphere, and every ray that misses the ground fell through to the clear
   * colour — near-black space. So the sky is built from the SAME two
   * numbers the halo is: this world's air tint (atmoTint) and how much air
   * it has (airOf), lit by how high the sun stands over the place you are.
   * An airless world's sky is black at noon, a thin one a dim one.
   *
   * THE SECOND VERSION (third round, the same day). The first was the air
   * tint itself, flat, and on Oruun — where the air, the halo and the
   * ground are all the same orange — there was no horizon at all: the deck
   * ended and orange carried on. So the sky has its own colour now:
   *   - the tint carried 62% of the way to a scattered blue-white, the way
   *     a sky is paler and bluer than the air's colour seen edgewise;
   *   - a gradient, palest at the horizon (38% further toward white) and
   *     darkening to 58% toward the zenith;
   *   - dusk warms the low sky toward the sun's side only, over the last
   *     fifteen degrees of its height, and twilight fades it to the night
   *     clear over about six degrees below the horizon;
   *   - a soft glare round the sun itself.
   * And the planet pass hazes the ground into the horizon's colour with
   * distance (groundHaze), a shade darker than the sky so the horizon stays
   * a line. SKY_GLSL above is the shader copy; this is the one the test
   * reads. `e` is the sine of the view's elevation, `toward` 0..1 how far
   * round toward the sun's azimuth it looks. Returns [r, g, b] 0..1 with
   * `lit` 0..1, which says whether the stars show. */
  var SKY_NIGHT = [0x04 / 255, 0x06 / 255, 0x0c / 255];
  var SKY_DUSK = [1.0, 0.52, 0.28];
  var SKY_SCATTER = [0.70, 0.83, 1.0];
  function skyAt(tint, air, sunUp, e, toward, sunCos) {
    var dayT = Math.max(0, Math.min(1, (sunUp + 0.10) / 0.36));
    var day = dayT * dayT * (3 - 2 * dayT);
    var lit = day * Math.min(1, air / 0.25);
    var bright = air > 0 ? (0.32 + 0.68 * Math.min(1, air / 0.6)) : 0;
    var low = 1 - Math.max(0, Math.min(1, sunUp / 0.26));
    var k = Math.pow(Math.max(0, Math.min(1, e)), 0.55);
    var dusk = low * 0.62 * (1 - Math.max(0, Math.min(1, e * 2))) * (toward === undefined ? 0.5 : toward);
    var glare = Math.pow(Math.max(0, sunCos || 0), 80) * 0.55 * lit;
    var out = [];
    for (var i = 0; i < 3; i++) {
      var sc = tint[i] + (SKY_SCATTER[i] - tint[i]) * 0.62;
      var zen = sc * 0.58 * bright, hor = (sc + (1 - sc) * 0.38) * bright * 1.04;
      var c = hor + (zen - hor) * k;
      c = c + (SKY_DUSK[i] * bright * 0.92 - c) * dusk;
      c += [1.0, 0.94, 0.82][i] * glare;
      out.push(SKY_NIGHT[i] + (c - SKY_NIGHT[i]) * lit);
    }
    out.lit = lit;
    return out;
  }
  GL.skyAt = skyAt;

  /* ---- an overcast, from underneath (2026-11-03) --------------------------
   *
   * Astra's overcast day looked clear from the ground: the cloud film is
   * kept off the ground below 3 km of eye height (the sea polish, so it is
   * not laid on the sea round a rig), and the ground sky had no weather in
   * it. These are the shading inputs that weather turns into, from
   * Weather.overhead - the one source for the cover at a point and time -
   * and the sun's height there (sunUp, its sine). All 0..1:
   *   cover    how much of the ceiling is cloud (the shader breaks it up to
   *            this fraction; toward the horizon it is this, flat);
   *   sunK     how much DIRECT sun reaches the ground. The cover is the odds
   *            the sun is behind cloud, so 1 - 0.9 cover; a storm's cloud is
   *            thicker again;
   *   diffuse  the light the deck itself sheds, which does not care which way
   *            a surface faces: daylight only, 0.28 of full sun under a
   *            full overcast - so the shading flattens rather than going
   *            black (an overcast noon is dim, not night);
   *   skyK     how bright the sky still is, from Weather's gloom (the same
   *            number the canopy's wash is dimmed by);
   *   veil     how much of the sun, and anything else above the deck, it
   *            hides.
   * Null weather is a clear sky: every input at its clear value, so the
   * shaders do exactly what they did before this. */
  function overcastFor(wx, sunUp) {
    var cover = wx ? Math.max(0, Math.min(1, wx.cloud || 0)) : 0;
    var storm = wx ? Math.max(0, Math.min(1, wx.storm || 0)) : 0;
    var gloom = wx ? Math.max(0, Math.min(1, wx.gloom || 0)) : 0;
    var dayT = Math.max(0, Math.min(1, ((sunUp || 0) + 0.10) / 0.36));
    var day = dayT * dayT * (3 - 2 * dayT);
    return {
      cover: cover, storm: storm, gloom: gloom,
      sunK: (1 - 0.9 * cover) * (1 - 0.5 * storm),
      diffuse: 0.28 * cover * (1 - 0.5 * storm) * day,
      skyK: 1 - 0.45 * gloom,
      veil: Math.min(0.98, cover * (1 + 0.3 * storm)),
      deck: wx && wx.deck > 0 ? wx.deck : 8,
      drift: wx && isFinite(wx.phase) ? [Math.cos(wx.phase * 0.9) * 40, Math.sin(wx.phase * 0.37) * 40] : [0, 0]
    };
  }
  GL.overcastFor = overcastFor;
  /* The sky at the horizon under that weather: the ceiling at its mean, as
   * groundSkyAt draws it where the deck is seen edge-on, for the frame's
   * clear colour and the fill. `sk` is skyAt's clear answer. */
  function overcastSky(sk, ov, tint, air) {
    if (!ov || !(ov.cover > 0.002)) return sk;
    var bright = air > 0 ? (0.32 + 0.68 * Math.min(1, air / 0.6)) : 0;
    var out = [];
    for (var i = 0; i < 3; i++) {
      var sc = tint[i] + (SKY_SCATTER[i] - tint[i]) * 0.62;
      var grey = [0.74, 0.76, 0.80][i] * 0.85 + sc * 0.15;
      var under = grey * 0.83 * bright * (1 - 0.55 * ov.storm) * Math.sqrt(ov.skyK);
      var lit = sk.lit;
      var clear = (sk[i] - SKY_NIGHT[i] * (1 - lit)) / Math.max(lit, 1e-6);
      if (!(lit > 1e-6)) { out.push(sk[i]); continue; }
      var c = clear * (1 + (ov.skyK - 1) * ov.cover);
      c = c + (under - c) * ov.cover * 0.97;
      out.push(SKY_NIGHT[i] + (c - SKY_NIGHT[i]) * lit);
    }
    /* `lit` says whether the stars show: none through a deck. */
    out.lit = Math.max(sk.lit, ov.cover);
    return out;
  }
  GL.overcastSky = overcastSky;
  /* The flat version, for the frame's clear colour and the stars: the sky
   * a third of the way up, looking across the sun. */
  function skyFor(tint, air, sunUp) { return skyAt(tint, air, sunUp, 0.33, 0.5, 0); }
  GL.skyFor = skyFor;
  /* The sky over `body` at a place whose local vertical is `up`, with the
   * sun along `sunDir` (both unit, world). */
  /* `wx` (optional) is Weather.overhead there: the sky under its deck. */
  /* `thin` (optional, 2026-11-22): how much of the air is left at the eye,
   * 0..1, for a sky seen from partway up - sqrt(rho here / rho at the
   * ground), the same arithmetic airOf does at the surface. 1 or absent is
   * the ground's sky, as before. */
  GL.skyOver = function (body, up, sunDir, wx, thin) {
    var sunUp = up.x * sunDir.x + up.y * sunDir.y + up.z * sunDir.z;
    var tint = atmoTint(body), air = airOf(body) * (thin === undefined ? 1 : thin);
    var sk = skyFor(tint, air, sunUp);
    return wx ? overcastSky(sk, overcastFor(wx, sunUp), tint, air) : sk;
  };
  /* The body shader's offG, asked once per draw instead of per pixel: is
   * this world's cloud deck taken off the ground entirely? Only for the
   * world the ground sky is over and only with air in that sky (uSkyA.w,
   * which setSkyUniforms writes from sk.air), with the eye within 3 km of
   * the surface: the shader's smoothstep(3.0, 10.0, eye height) is zero
   * there. Strictly below 3, so a frame on the boundary keeps its clouds -
   * at 3 km the smoothstep is still zero, so nothing is lost either way. */
  var DECK_OFF_KM = 3.0;
  function cloudsHiddenBelowDeck(b, q) {
    if (!groundSky || groundSky.bodyId !== b.id || !(groundSky.air > 0)) return false;
    var r = q.rel;
    var eyeH = Math.sqrt(r.x * r.x + r.y * r.y + r.z * r.z) - (b.radius || 1);
    return eyeH < DECK_OFF_KM;
  }
  GL._cloudsHiddenBelowDeck = cloudsHiddenBelowDeck;   // for test/render.test.js
  function setSkyUniforms(u, sk) {
    gl.uniform4f(u.uSkyA, sk.tint[0], sk.tint[1], sk.tint[2], sk.air);
    gl.uniform3f(u.uSkyUp, sk.up.x, sk.up.y, sk.up.z);
    gl.uniform3f(u.uSkySun, sk.sun.x, sk.sun.y, sk.sun.z);
    var ov = sk.over || overcastFor(null, 0);
    gl.uniform4f(u.uSkyC, ov.cover, ov.storm, ov.sunK, ov.diffuse);
    gl.uniform4f(u.uSkyD, ov.deck, ov.drift[0], ov.drift[1], ov.skyK);
  }
  /* Set by main.js each frame the ground sky is wanted, cleared by begin;
   * it hazes that body's ground. */
  /* `wx` (optional, 2026-11-03) is Weather.overhead at that place and hour;
   * without it the sky is clear, as it always was. */
  GL.setGroundSky = function (body, up, sunDir, wx, thin) {
    groundSky = body ? { bodyId: body.id, tint: atmoTint(body),
                         air: airOf(body) * (thin === undefined ? 1 : thin),
                         up: up, sun: sunDir } : null;
    /* The sky's light on the shade side of whatever stands under it: the
     * sky half-way up, at about half strength - an overcast-ish fill, not
     * a second sun. */
    if (groundSky) {
      var su = up.x * sunDir.x + up.y * sunDir.y + up.z * sunDir.z;
      groundSky.over = overcastFor(wx || null, su);
      var sk = skyAt(groundSky.tint, groundSky.air, su, 0.5, 0.5, 0);
      sk = overcastSky(sk, groundSky.over, groundSky.tint, groundSky.air);
      /* Under a deck the fill is that grey sky, plus the deck's own
       * diffuse, which is what lights a shade side on an overcast day. */
      var dif = groundSky.over.diffuse;
      groundSky.fill = [sk[0] * 0.55 + dif * 0.85, sk[1] * 0.55 + dif * 0.87, sk[2] * 0.55 + dif * 0.90];
    }
  };
  /* What the ground sky was last handed, for the test: the shading inputs,
   * not the pixels. Null when no ground sky is engaged this frame. */
  GL.groundSkyInputs = function () {
    return groundSky ? { bodyId: groundSky.bodyId, over: groundSky.over, fill: groundSky.fill } : null;
  };
  /* The sky itself: one full-screen quad behind everything, no depth, no
   * glow. Called right after begin, before the stars, so at dusk the stars
   * come out over it. */
  GL.drawGroundSky = function (cam) {
    if (!gl || !skyProg || !groundSky || !(groundSky.air > 0)) return;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.colorMask(true, true, true, false);
    gl.useProgram(skyProg);
    gl.bindVertexArray(vao);
    gl.uniform2f(skyUni.uViewportPx, vw, vh);
    gl.uniform2f(skyUni.uCenterPx, vw / 2, vh / 2);
    gl.uniform1f(skyUni.uQuadPx, vw + vh);
    gl.uniform3f(skyUni.uRight, cam.r.x, cam.r.y, cam.r.z);
    gl.uniform3f(skyUni.uUp, cam.u.x, cam.u.y, cam.u.z);
    gl.uniform3f(skyUni.uFwd, cam.f.x, cam.f.y, cam.f.z);
    gl.uniform2f(skyUni.uScreenPx, cam.cx, cam.cy);
    gl.uniform1f(skyUni.uFlen, cam.flen);
    setSkyUniforms(skyUni, groundSky);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindVertexArray(null);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  };

  /* ---- how a world turns, for the shader --------------------------------
   *
   * The axis is read straight out of the same construction sim.js uses to
   * put a surface port on the ground: a body-fixed frame whose pole is +z,
   * tipped about x by the axial tilt. So the pole lands at
   * (0, -sin tilt, cos tilt) in world coordinates, and asking that question
   * HERE rather than inventing an axis is the whole reason the caps, the
   * bands and the continents now agree with where the pads actually are.
   *
   * DECK_SUPER and WEATHER_RATE are the two numbers that decide whether
   * anybody ever SEES this. The body's own rotation is physical and stays
   * physical — nine to ninety hours, so a world turns at somewhere between
   * four and forty degrees an hour and you notice it over a long orbit or
   * a short warp. Weather cannot afford to be that patient: a cloud deck
   * that only moves with the ground is a painted ball at every timescale a
   * player actually watches one. So the deck runs ahead of the ground, and
   * the field it is drawn from drifts on a clock of its own.
   *
   * Both are SIM time, not wall clock. Weather is a pure function of the
   * timetable like everything else here — pause the game and the clouds
   * stop, come back to the same world at the same hour and it has the same
   * sky, and the fast-forward that carries you across a system carries its
   * weather with it. */
  var DECK_SUPER = 2.6;              // deck turns this much faster than the ground
  var CY_P = new Float32Array(40), CY_Q = new Float32Array(40);   // the cyclone uniforms, reused
  /* 2400 until 2026-11-22. The walk moves the whole field through the
   * noise, and on the sphere that reads as motion: about 10 deg/h in no
   * particular direction, as much as the westerlies and more than the
   * trades, so it hid the wind belts (measured, tools/measure-wind.js:
   * with it, 50N ran WEST). The belts' two layers now do most of the
   * evolving, so the walk runs six times slower, under 2 deg/h. */
  var WEATHER_PERIOD = 14400;        // seconds of sim time per unit of drift
  var SHEAR_RATE = 0.09;             // how fast the latitude drag breathes
  /* The two circuits the weather field travels. Rationally related, as any
   * two finite decimals are, so the pattern DOES come round again — after
   * 2*pi*10000 units, which is 4.8 years of sim time (28.7 since the walk
   * slowed, 2026-11-22). That is the point of
   * choosing them this way rather than pretending otherwise: an exactly
   * periodic weather field can be wrapped exactly, which is what keeps it
   * inside single precision forever (see below). */
  var W1 = 0.9000, W2 = 0.3703;
  var WEATHER_CYCLE = 2 * Math.PI * 10000;
  /* How long a lightning bucket is. Short enough that a busy storm fires
   * several times while you watch it, long enough that a single stroke is
   * a stroke rather than a flicker. */
  /* One copy, like every other weather number — the fallback is for gl.js
   * loaded without weather.js, which the hull viewer does. */
  var STORM_BUCKET = ((global.Weather && global.Weather.K &&
                       global.Weather.K.FLASH_BUCKET) || 0.9);

  /* Three small numbers from one bucket index, done here because the
   * shader's hash cannot take a large input and stay a hash. Integer
   * arithmetic in doubles, so it is exact for any bucket a career will
   * ever reach. */
  function saltOf(n) {
    var a = (n * 374761393 + 668265263) % 2147483647;
    var b = (a * 1103515245 + 12345) % 2147483647;
    var c = (b * 1664525 + 1013904223) % 2147483647;
    return [Math.abs(a) / 2147483647, Math.abs(b) / 2147483647,
            Math.abs(c) / 2147483647];
  }

  var TAU = 2 * Math.PI;
  function wrap(a, m) { a = a % m; return a < 0 ? a + m : a; }

  /* WHY THESE ARE WRAPPED, AND WHY ONE OF THEM IS NOT.
   *
   * Every number here goes to the GPU as a uniform1f — single precision —
   * and every one of them grows without bound with the clock. A phase of
   * a hundred thousand radians lands on a float32 grid whose spacing is
   * 0.016 rad, and the world then turns in steps instead of turning:
   *
   *     career     spin (rad)   grain (rad)   slip on a 400 px disc
   *     1 month    5.4e2        6.1e-5        0.0 px
   *     1 year     6.6e3        4.9e-4        0.1 px
   *     5 years    3.4e4        3.9e-3        0.8 px
   *     20 years   1.3e5        1.6e-2        3.1 px   (deck: 6.3 px)
   *
   * Sub-pixel for a normal career and visible judder for a long one — and
   * nothing about it would look like a clock problem, which is how it
   * would have survived. Every angle below that is consumed by a rotation
   * or by a sin of multiplier one is periodic in 2*pi, so wrapping it in
   * double precision here is exact and the shader never sees a large
   * number again. `weather` wraps at its own exact common period.
   *
   * `band` is the exception and cannot be fixed this way. The gas giants
   * scroll each latitude at its OWN multiple of this phase — that is what
   * differential rotation is — and there is no single period you can wrap
   * a continuously varying multiplier by without the bands jumping when
   * it wraps. So it stays unwrapped, and the grain lands on the one
   * surface in the game where a pixel of slip on a low-contrast stripe is
   * the least visible thing there is. */
  function spinOf(body, t) {
    var rot = body.rotation;
    var tilt = rot ? rot.tilt : 0;
    var W = global.Weather;
    var clock = (W && W.stormClock) ? W.stormClock(t) : null;
    /* The axis, read out of the same construction sim.js uses to put a pad
     * on the ground: a body-fixed frame whose pole is +z, tipped about x by
     * the tilt. Asking that question HERE rather than inventing an axis is
     * the whole reason the caps, the bands, the continents and the pads
     * now agree. */
    var az = (rot && rot.az) || 0;   // a locked world's pole leans along its own orbit normal
    var ax = { x: Math.sin(tilt) * Math.sin(az), y: -Math.sin(tilt) * Math.cos(az), z: Math.cos(tilt) };
    /* A star, or anything the generator did not spin, still needs an axis
     * and a phase — it just gets a nominal day so its own noise field is
     * not frozen to the sky. */
    var period = (rot && rot.period) ? rot.period : 86400;
    var phase = (rot ? rot.phase : 0) + (TAU / period) * t;
    /* A TIDALLY LOCKED WORLD STILL HAS WEATHER (2026-10-19). Its day is
     * its year, and a deck turning at a multiple of THAT stands still —
     * the clouds over a ring world froze in place. Its air circulates
     * anyway (day side to night side, endlessly), so past four days the
     * deck runs on a nominal 30-hour circulation of its own. */
    var deckPeriod = Math.abs(period) > 4 * 86400 ? (period < 0 ? -1 : 1) * 30 * 3600 : period;
    var deck = ((rot ? rot.phase : 0) + (TAU / deckPeriod) * t) * DECK_SUPER;
    /* THE WIND BELTS' CLOCK (2026-11-22; Weather.flowLayers has the
     * argument). Winds are fractions of the deck's own rate, east being the
     * way the world turns. A layer is carried FLOW_SPAN radians at speed 1
     * and reset, so its cycle is that span over the rate - about three
     * hours on a day-long world. Wrapped in double here like everything
     * else. */
    var Kw = (W && W.K) || {};
    var flowT = (Kw.FLOW_SPAN || 0.70) / (TAU / Math.abs(deckPeriod));
    var out = {
      flow: wrap(t / flowT, 1),
      windDir: deckPeriod < 0 ? -1 : 1,
      windRate: TAU / deckPeriod,        // rad/s at speed 1, signed
      ax: ax,
      phase: wrap(phase, TAU),
      deck: wrap(deck, TAU),
      band: deck,                          // giants only; see above
      shear: wrap(deck * SHEAR_RATE, TAU),
      weather: wrap(t / WEATHER_PERIOD, WEATHER_CYCLE),
      /* Split, not one growing number: the shader needs the whole part
       * only to hash with, where losing a bit costs nothing but a
       * different flash, and needs the fraction to be exact, because it
       * is the shape of the stroke. */
      /* THE SCHEDULE LIVES IN WEATHER.JS, with every other weather number,
       * so the suite can check the pace without a GPU and the two languages
       * cannot drift. The fallback is for gl.js loaded on its own, which
       * the hull viewer does — one slot, no rhythms, the old flat rate. */
      salt: clock ? clock.salt : saltOf(Math.floor(t / STORM_BUCKET)),
      saltPrev: clock ? clock.saltPrev : [0, 0, 0],
      slow: clock ? clock.slow : [0, 0, 0, 0],
      stormPhase: clock ? clock.phase : wrap(t / STORM_BUCKET, 1),
      /* WHICH strike this is, not just how far into it we are (2026-11-10).
       * The thunder needs to know one flash from the next so it can queue
       * a rumble per strike rather than one per frame. */
      slot: clock ? clock.slot : Math.floor(t / STORM_BUCKET)
    };
    /* WHERE THE STORMS ARE (2026-11-22): worked out once here and read by
     * both the forecast (Weather.sample) and the shader (uCy), so the two
     * cannot disagree about a cyclone. */
    out.cyclones = (W && W.cyclones) ? W.cyclones(body, t, out) : [];
    return out;
  }

  /* ---- GROUND DETAIL, the JS half (see GD at the top) -------------------- */
  var groundDetailOn = true;
  /* For a probe or the options page: false draws the ground as it was. */
  GL.setGroundDetail = function (on) { groundDetailOn = !!on; };

  function rotAbout(v, k, a) {
    var c = Math.cos(a), s = Math.sin(a), kd = k.x * v.x + k.y * v.y + k.z * v.z;
    return { x: v.x * c + (k.y * v.z - k.z * v.y) * s + k.x * kd * (1 - c),
             y: v.y * c + (k.z * v.x - k.x * v.z) * s + k.y * kd * (1 - c),
             z: v.z * c + (k.x * v.y - k.y * v.x) * s + k.z * kd * (1 - c) };
  }
  /* The anchor, in double: the eye's own body-fixed position snapped to
   * the coarsest lattice, and the offsets the shader needs from it. Pure
   * function of where the eye is and how far the world has turned, so it
   * is exported for the suite. */
  function groundDetailFrame(b, rel, sp) {
    var R = b.radius || 1;
    var ex = -rel.x, ey = -rel.y, ez = -rel.z;           // centre -> eye, world
    var d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    var alt = d - R;
    var on = 1 - smooth(GD.altLo, GD.altHi, alt);
    var eb = rotAbout({ x: ex, y: ey, z: ez }, sp.ax, -sp.phase);
    var cell = [Math.round(eb.x / GD.cmax), Math.round(eb.y / GD.cmax), Math.round(eb.z / GD.cmax)];
    var aw = rotAbout({ x: cell[0] * GD.cmax, y: cell[1] * GD.cmax, z: cell[2] * GD.cmax }, sp.ax, sp.phase);
    /* Per face and octave, the anchor turned by that octave's angle, split
     * into its integer cell and fraction — in double, here, once. */
    var rotCell = new Int32Array(6 * GD.oct), rotFrac = new Float32Array(6 * GD.oct);
    for (var face = 0; face < 3; face++) {
      var ii = GD_PICK[face][0], jj = GD_PICK[face][1];
      var ax0 = cell[ii] * GD.cmax, ay0 = cell[jj] * GD.cmax, cc = GD.cmax;
      for (var k = 0; k < GD.oct; k++, cc *= 0.5) {
        var rr = GD.rot[k];
        var rx = (rr[0] * ax0 - rr[1] * ay0) / cc, ry = (rr[1] * ax0 + rr[0] * ay0) / cc;
        var fx = Math.floor(rx), fy = Math.floor(ry), o = (face * GD.oct + k) * 2;
        rotCell[o] = fx; rotCell[o + 1] = fy; rotFrac[o] = rx - fx; rotFrac[o + 1] = ry - fy;
      }
    }
    return {
      on: on, alt: alt, cell: cell, rotCell: rotCell, rotFrac: rotFrac,
      anchorRel: { x: rel.x + aw.x, y: rel.y + aw.y, z: rel.z + aw.z },
      cq: (d - R) * (d + R)
    };
  }
  function smooth(e0, e1, x) {
    var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }
  function uploadGroundDetail(b, q, sp, skip) {
    var f = (!skip && groundDetailOn && b.kind !== 'star') ? groundDetailFrame(b, q.rel, sp) : null;
    if (!f || !(f.on > 0)) { gl.uniform1f(uni.uGdOn, 0); return; }
    gl.uniform1f(uni.uGdOn, f.on);
    gl.uniform3f(uni.uGdAnchorRel, f.anchorRel.x, f.anchorRel.y, f.anchorRel.z);
    gl.uniform2iv(uni.uGdCell, f.rotCell);
    gl.uniform2fv(uni.uGdFrac, f.rotFrac);
    gl.uniform1f(uni.uGdCq, f.cq);
  }

  /* The shader's field, line for line, in JS: gdH/gdNoise/gdPlane/
   * groundDetail before the sun term, in doubles (so not bit-for-bit the
   * GPU's floats, but the same lattice, the same hash and the same sums —
   * which is what the suite asks of it: determinism, zero mean, real
   * variance, and the same ground whichever anchor it is read from). `pb`
   * is a BODY-FIXED point in km, `nb` the body-fixed normal there,
   * `anchor` a lattice index and `foot` km per pixel. */
  function fract(x) { return x - Math.floor(x); }
  function gdHJS(cx, cy, s) {
    var px = fract((cx & 1023) * 0.1031), py = fract((cy & 1023) * 0.1030), pz = fract(s * 0.0973);
    var dd = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
    px += dd; py += dd; pz += dd;
    return fract((px + py) * pz);
  }
  function gdNoiseJS(ix, iy, fx, fy, s) {
    var ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    var dx = 6 * fx * (1 - fx), dy = 6 * fy * (1 - fy);
    var a = gdHJS(ix, iy, s), b = gdHJS(ix + 1, iy, s), c = gdHJS(ix, iy + 1, s), d = gdHJS(ix + 1, iy + 1, s);
    var k1 = b - a, k2 = c - a, k3 = a - b - c + d;
    return [a + k1 * ux + k2 * uy + k3 * ux * uy, dx * (k1 + k3 * uy), dy * (k2 + k3 * ux)];
  }
  function gdPlaneJS(qx, qy, ax0, ay0, foot, seed) {
    var c = GD.cmax, amp = 1, samp = GD.relief, br = 0, hu = 0, sx = 0, sy = 0, used = 0;
    for (var k = 0; k < GD.oct; k++) {
      var w = smooth(GD.fadeLo * foot, GD.fadeHi * foot, c);
      if (w <= 0) break;
      var rr = GD.rot[k];
      /* The anchor's part, split as groundDetailFrame splits it... */
      var arx = (rr[0] * ax0 - rr[1] * ay0) / c, ary = (rr[1] * ax0 + rr[0] * ay0) / c;
      var acx = Math.floor(arx), acy = Math.floor(ary);
      /* ...and the offset's, as the shader adds it. */
      var x = (rr[0] * qx - rr[1] * qy) / c + (arx - acx), y = (rr[1] * qx + rr[0] * qy) / c + (ary - acy);
      var flx = Math.floor(x), fly = Math.floor(y);
      var nz = gdNoiseJS((acx + flx) | 0, (acy + fly) | 0, x - flx, y - fly, seed + k * 7.31);
      var g0 = nz[1], g1 = nz[2];
      nz[1] = rr[0] * g0 + rr[1] * g1; nz[2] = -rr[1] * g0 + rr[0] * g1;
      var v = (nz[0] - 0.5) * w * amp;
      br += v; if (k < GD.hueOct) hu += v;
      var ws = smooth(GD.fadeLo * GD.slopeFade * foot, GD.fadeHi * GD.slopeFade * foot, c);
      sx += nz[1] * ws * samp; sy += nz[2] * ws * samp;
      c *= 0.5; amp *= GD.gain; samp *= GD.slopeGain; used++;
    }
    return { br: br, hu: hu, sx: sx, sy: sy, used: used };
  }
  var GD_PICK = [[1, 2], [2, 0], [0, 1]];
  function groundDetailAt(seed, pb, nb, anchor, foot) {
    var sd = fract(seed * 0.61803) * 89;
    var P = [pb.x - anchor[0] * GD.cmax, pb.y - anchor[1] * GD.cmax, pb.z - anchor[2] * GD.cmax];
    var an = [Math.abs(nb.x), Math.abs(nb.y), Math.abs(nb.z)];
    var a0 = (an[0] >= an[1] && an[0] >= an[2]) ? 0 : (an[1] >= an[2] ? 1 : 2);
    var a1 = a0 === 0 ? (an[1] >= an[2] ? 1 : 2) : a0 === 1 ? (an[0] >= an[2] ? 0 : 2) : (an[0] >= an[1] ? 0 : 1);
    var wb = smooth(0, GD.seam, an[a0] - an[a1]);
    function plane(ax) {
      var i = GD_PICK[ax][0], j = GD_PICK[ax][1];
      var r = gdPlaneJS(P[i], P[j], anchor[i] * GD.cmax, anchor[j] * GD.cmax, foot, sd);
      var s3 = [0, 0, 0]; s3[i] = r.sx; s3[j] = r.sy;
      return { br: r.br, hu: r.hu, s: s3, used: r.used };
    }
    var p0 = plane(a0), br = p0.br, hu = p0.hu, sl = p0.s;
    if (wb < 1) {
      var p1 = plane(a1);
      br = p1.br + (br - p1.br) * wb; hu = p1.hu + (hu - p1.hu) * wb;
      sl = [p1.s[0] + (sl[0] - p1.s[0]) * wb, p1.s[1] + (sl[1] - p1.s[1]) * wb, p1.s[2] + (sl[2] - p1.s[2]) * wb];
    }
    br /= GD.norm; hu /= GD.norm;
    var sn = sl[0] * nb.x + sl[1] * nb.y + sl[2] * nb.z;
    sl = [sl[0] - nb.x * sn, sl[1] - nb.y * sn, sl[2] - nb.z * sn];
    return { bright: br, hue: hu, elev: br * GD.elev, slope: sl, octaves: p0.used };
  }
  /* The albedo multiplier the shader's groundDetailTint applies, for a
   * sun direction `lb` (body-fixed) — so the suite can average it. */
  function groundDetailTintAt(d, nb, lb, sea, base) {
    base = base || [0.5, 0.5, 0.5];
    var snow = smooth(GD.snowLo, GD.snowHi, base[0] * 0.30 + base[1] * 0.50 + base[2] * 0.20);
    var k = (1 - 0.85 * (sea || 0)) * (1 + (GD.snowAmp - 1) * snow);
    var bx = GD.bright * d.bright * k, m = 1 + bx * GD.swing / (GD.swing + Math.abs(bx));
    var ndl = Math.max(nb.x * lb.x + nb.y * lb.y + nb.z * lb.z, GD.reliefSun);
    var rel = -(d.slope[0] * lb.x + d.slope[1] * lb.y + d.slope[2] * lb.z) / ndl;
    var rx = rel * k, ra = rx < 0 ? 1 - GD.reliefMin : GD.reliefMax - 1, r = 1 + rx * ra / (ra + Math.abs(rx));
    var h = GD.hue * d.hue * k * (1 - snow), mr = m * r, cs = (1 - mr) * snow;
    return [(1 + 0.55 * h) * (1 - 0.50 * cs) * mr, (1 + 0.05 * h) * (1 - 0.20 * cs) * mr, (1 - 0.50 * h) * (1 + 0.35 * cs) * mr];
  }
  GL.groundDetailTintAt = groundDetailTintAt;
  /* The shader's footprint (groundDetail, "GROUND PER PIXEL"), in JS:
   * km of ground per pixel along the steeper screen axis, for a unit ray
   * `rd`, ground normal `n`, distance `t` and a camera basis. */
  function groundFootprint(rd, n, t, right, up, fwd, flen) {
    function d3(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
    var fz = d3(rd, fwd) / flen, rr = d3(rd, right), ru = d3(rd, up);
    var dRx = { x: (right.x - rd.x * rr) * fz, y: (right.y - rd.y * rr) * fz, z: (right.z - rd.z * rr) * fz };
    var dRy = { x: -(up.x - rd.x * ru) * fz, y: -(up.y - rd.y * ru) * fz, z: -(up.z - rd.z * ru) * fz };
    var rn = d3(rd, n); rn = rn < 0 ? Math.min(rn, -0.004) : Math.max(rn, 0.004);
    function dp(dR) {
      var k = d3(dR, n) / rn;
      return Math.hypot(t * (dR.x - rd.x * k), t * (dR.y - rd.y * k), t * (dR.z - rd.z * k));
    }
    return Math.max(dp(dRx), dp(dRy));
  }
  GL.groundFootprint = groundFootprint;
  GL.GROUND_DETAIL = GD;
  GL.groundDetailAt = groundDetailAt;
  GL.groundDetailFrame = groundDetailFrame;

  /* HOW MUCH OF THE LIGHTNING TO DRAW, set once a frame by main.js from
   * the time warp. At one times it is all of it; by a hundred times the
   * strokes are further apart than the frames and what is left is the
   * glow. See the cloud block for why. */
  var flashGain = 1;
  GL.setFlashGain = function (g) {
    flashGain = Math.max(0, Math.min(1, g));
  };

  /* A stable per-world number for the noise fields, from the body id. The id
   * is already seed-derived, so this inherits determinism for free. */
  function hashSeed(id) {
    /* ONE COPY. weather.js evaluates the same field on the CPU so a port
     * can say what its sky is doing, and a forecast seeded differently
     * from the picture is a forecast about a different planet. The
     * fallback is for gl.js loaded on its own, which the hull viewer
     * does. */
    var W = global.Weather;
    if (W && W.hashSeed) return W.hashSeed(id);
    var h = 2166136261, s = String(id || '');
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h * 16777619) >>> 0;
    }
    return (h % 10000) / 97.0;
  }

  /* The planet shader as it was actually built, tokens filled in. Exported
   * so the suite can check that every weather constant in the picture came
   * from weather.js — the drift that would matter is a threshold nudged in
   * one of the two languages and not the other. */
  GL.planetShaderSource = function () { return FRAG_BODY; };
  GL.planetBakedShaderSource = function () { return FRAG_BODY_BAKED; };
  GL.terrainBakeShaderSource = function () { return FRAG_TERRAIN_BAKE; };
  GL.terrainBakeVertexSource = function () { return VERT_TERRAIN_BAKE; };
  /* BAKED TERRAIN, for test/terrainbake.test.js: the numbers, the face
   * table backwards (the GLSL bakeDir), and what has been baked so far. */
  GL._terrainBake = {
    N: BAKE_N, K: BAKE_K, KEEP: BAKE_KEEP, MIN_PX: BAKE_MIN_PX, MIN_RAD: BAKE_MIN_RAD, IDLE: BAKE_IDLE,
    faceDir: function (f, s, t) {
      return f === 0 ? [1, -t, -s] : f === 1 ? [-1, -t, s] : f === 2 ? [s, 1, t]
           : f === 3 ? [s, -1, -t] : f === 4 ? [s, -t, 1] : [-s, -t, -1];
    },
    state: function () {
      if (!terrainBake) return null;
      var out = { failed: terrainBake.failed, faces: terrainBake.faces, worlds: {} };
      for (var id in terrainBake.worlds) out.worlds[id] = terrainBake.worlds[id].face;
      return out;
    },
    /* How many faces of this world are baked (undefined: none kept). */
    facesOf: function (b) {
      var w = terrainBake && terrainBake.worlds[bakeKey(b, spinOf(b, 0).ax)];
      return w ? w.face : undefined;
    }
  };
  /* Same reason, for the ring: test/rings.test.js checks every constant in
   * the ring's optical depth matches Rings.ringDensity, the CPU twin. */
  GL.ringShaderSource = function () { return FRAG_RING; };

  GL.rgb = rgb;              // exported for tests
  GL.hashSeed = hashSeed;
  /* Exported so the suite can ask the renderer which way a world turns and
   * compare it with the way sim.js actually turns the ports on it. The two
   * disagreed for as long as both existed and nothing could see it. */
  GL.spinOf = spinOf;
  /* The star program's source, for the suite to compile in a browser and
   * for a harness to draw a star alone (tools/look-stellar.cjs). */
  GL.STELLAR = { vert: VERT_BODY, frag: FRAG_STELLAR, LOOP_N: LOOP_N, LOOP_S: LOOP_S, KIND_NUM: KIND_NUM };
  GL.DECK_SUPER = DECK_SUPER;
  GL.WEATHER_CYCLE = WEATHER_CYCLE;
  GL.STORM_BUCKET = STORM_BUCKET;

  global.GLWorld = GL;
  if (typeof module !== 'undefined' && module.exports) module.exports = GL;
})(typeof window !== 'undefined' ? window : globalThis);
