/* view.js — the workshop's 3D view: plain WebGL, no engine (2026-12-19).
 *
 * Draws a port model part by part, each with its own matrix, so moving a
 * part is a uniform change and never a rebuild: spine-m is 3,084 parts over
 * 364 shared meshes, and one buffer per mesh is what keeps a drag smooth.
 * Flat-shaded the way the game shades ports (one colour per face, from the
 * material), lit from above plus a headlight so a wall facing away from
 * the sun is still readable from inside.
 *
 * Both sides of every face are drawn, and the far side darker: with the
 * section plane on, what you see through the cut is the inside of the
 * station, and dark faces are the backs of walls rather than holes.
 *
 * Asks for the high-performance GPU, like the game (src/gl.js): on the
 * Crawler a browser left to itself picks the integrated chip.
 */
(function (global) {
  'use strict';
  var G = global.WorkshopGlb;

  var VS = [
    'attribute vec3 aP; attribute vec3 aN; attribute vec4 aC;',
    'uniform mat4 uVP; uniform mat4 uM; uniform mat3 uNM;',
    'varying vec3 vW; varying vec3 vN; varying vec4 vC;',
    'void main() {',
    '  vec4 w = uM * vec4(aP, 1.0);',
    '  vW = w.xyz; vN = uNM * aN; vC = aC;',
    '  gl_Position = uVP * w;',
    '}'
  ].join('\n');
  var FS = [
    'precision highp float;',
    'varying vec3 vW; varying vec3 vN; varying vec4 vC;',
    'uniform vec4 uClip; uniform float uClipOn; uniform vec3 uEye; uniform vec4 uTint;',
    'void main() {',
    '  if (uClipOn > 0.5 && dot(vW, uClip.xyz) > uClip.w) discard;',
    '  vec3 n = normalize(vN);',
    '  float back = gl_FrontFacing ? 1.0 : 0.0;',
    '  if (!gl_FrontFacing) n = -n;',
    '  vec3 v = normalize(uEye - vW);',
    '  float sun = max(dot(n, normalize(vec3(0.35, 0.85, 0.4))), 0.0);',
    '  float head = max(dot(n, v), 0.0);',
    '  float l = 0.28 + 0.5 * sun + 0.35 * head;',
    '  vec3 c = vC.a > 0.5 ? vC.rgb : vC.rgb * l;',
    '  c *= mix(0.45, 1.0, back);',
    '  c = mix(c, uTint.rgb, uTint.a);',
    '  gl_FragColor = vec4(c, 1.0);',
    '}'
  ].join('\n');

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  /* ---- small matrix helpers (column-major, like the glTF) ---------------- */
  function perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
  }
  function lookAt(eye, at, up) {
    var z = norm([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
    var x = norm(cross(up, z));
    if (!(x[0] || x[1] || x[2])) x = [1, 0, 0];
    var y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
            -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function norm(a) { var l = Math.hypot(a[0], a[1], a[2]); return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; }
  /* The normal matrix: inverse transpose of the 3x3, so a part scaled long
   * on one axis (a resized slab) still lights correctly. */
  function normalMatrix(m) {
    var a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
    var A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    var det = a * A + b * B + c * C;
    if (!det) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    var s = 1 / det;
    return [A * s, B * s, C * s,
            -(b * i - c * h) * s, (a * i - c * g) * s, -(a * h - b * g) * s,
            (b * f - c * e) * s, -(a * f - c * d) * s, (a * e - b * d) * s];
  }

  function View(canvas) {
    var gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('this browser gave the workshop no WebGL');
    this.gl = gl;
    this.canvas = canvas;
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    this.prog = p;
    this.loc = {};
    var self = this;
    ['aP', 'aN', 'aC'].forEach(function (n) { self.loc[n] = gl.getAttribLocation(p, n); });
    ['uVP', 'uM', 'uNM', 'uClip', 'uClipOn', 'uEye', 'uTint'].forEach(function (n) { self.loc[n] = gl.getUniformLocation(p, n); });
    this.buffers = {};
    this.game = null;
    var info = gl.getExtension('WEBGL_debug_renderer_info');
    this.adapter = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }

  /* One interleaved buffer per mesh: position, flat normal, colour + lit. */
  function pack(pos, colAt, litAt, n) {
    var out = new Float32Array(n * 3 * 10);
    for (var t = 0; t < n; t++) {
      var i = t * 9;
      var ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
      var vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
      var nn = norm([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
      var c = colAt(t), lit = litAt(t);
      for (var v = 0; v < 3; v++) {
        var o = (t * 3 + v) * 10;
        out[o] = pos[i + v * 3]; out[o + 1] = pos[i + v * 3 + 1]; out[o + 2] = pos[i + v * 3 + 2];
        out[o + 3] = nn[0]; out[o + 4] = nn[1]; out[o + 5] = nn[2];
        out[o + 6] = c[0]; out[o + 7] = c[1]; out[o + 8] = c[2]; out[o + 9] = lit;
      }
    }
    return out;
  }
  View.prototype.meshBuffer = function (doc, mi) {
    var key = mi, b = this.buffers[key];
    if (b && b.doc === doc) return b;
    var gl = this.gl, mt = G.meshTris(doc, mi);
    var data = pack(mt.pos, function (t) { return [mt.col[t * 3], mt.col[t * 3 + 1], mt.col[t * 3 + 2]]; },
                    function (t) { return mt.lit[t]; }, mt.n);
    var buf = b ? b.buf : gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    b = this.buffers[key] = { doc: doc, buf: buf, count: mt.n * 3 };
    return b;
  };
  /* The game's own build of the model, from a check (gameread.js .bin). */
  View.prototype.setGame = function (ab) {
    var gl = this.gl;
    if (this.game) { gl.deleteBuffer(this.game.buf); this.game = null; }
    if (!ab) return;
    var dv = new DataView(ab), n = dv.getUint32(0, true);
    var pos = new Float32Array(ab, 4, n * 9), col = new Uint8Array(ab, 4 + n * 36, n * 4);
    var data = pack(pos, function (t) {
      return [Math.pow(col[t * 4] / 255, 1), Math.pow(col[t * 4 + 1] / 255, 1), Math.pow(col[t * 4 + 2] / 255, 1)];
    }, function (t) { return col[t * 4 + 3]; }, n);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.game = { buf: buf, count: n * 3, tris: n };
  };
  View.prototype.forget = function () {
    var gl = this.gl, self = this;
    Object.keys(this.buffers).forEach(function (k) { gl.deleteBuffer(self.buffers[k].buf); });
    this.buffers = {};
    this.setGame(null);
  };

  /* The camera: { eye, target, fov }, and the near plane pulled in with the
   * distance so the inside of a lift shaft is not clipped away. */
  View.prototype.camera = function (cam, span) {
    var c = this.canvas, w = c.clientWidth || c.width, h = c.clientHeight || c.height;
    var d = Math.hypot(cam.eye[0] - cam.target[0], cam.eye[1] - cam.target[1], cam.eye[2] - cam.target[2]);
    var near = Math.min(Math.max(d * 0.002, 0.02), 5), far = Math.max(span * 6, d * 4, 100);
    var P = perspective(cam.fov || 0.9, w / Math.max(1, h), near, far);
    var V = lookAt(cam.eye, cam.target, [0, 1, 0]);
    this.P = P; this.V = V; this.VP = G.mul(P, V); this.w = w; this.h = h; this.eye = cam.eye; this.near = near;
    return this.VP;
  };
  /* World point to CSS pixels, or null behind the eye. */
  View.prototype.project = function (p) {
    var m = this.VP, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    var w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (!(w > 1e-6)) return null;
    return [(x / w * 0.5 + 0.5) * this.w, (1 - (y / w * 0.5 + 0.5)) * this.h, w];
  };
  /* The ray under a CSS pixel: { o, d }. */
  View.prototype.ray = function (sx, sy) {
    var inv = G.invert(this.VP), nx = sx / this.w * 2 - 1, ny = 1 - sy / this.h * 2;
    function un(z) {
      var x = inv[0] * nx + inv[4] * ny + inv[8] * z + inv[12], y = inv[1] * nx + inv[5] * ny + inv[9] * z + inv[13];
      var zz = inv[2] * nx + inv[6] * ny + inv[10] * z + inv[14], w = inv[3] * nx + inv[7] * ny + inv[11] * z + inv[15];
      return [x / w, y / w, zz / w];
    }
    var a = un(-1), b = un(1);
    return { o: a, d: norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]) };
  };

  /* st: { doc, cam, span, clip: { on, n, d }, hidden: {k}, tint: {k: [r,g,b,a]}, game: bool } */
  View.prototype.draw = function (st) {
    var gl = this.gl, c = this.canvas, dpr = global.devicePixelRatio || 1;
    var W = Math.round((c.clientWidth || 300) * dpr), H = Math.round((c.clientHeight || 150) * dpr);
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    gl.viewport(0, 0, W, H);
    gl.clearColor(0.055, 0.07, 0.09, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    var L = this.loc, VP = this.camera(st.cam, st.span);
    gl.uniformMatrix4fv(L.uVP, false, new Float32Array(VP));
    gl.uniform3fv(L.uEye, new Float32Array(st.cam.eye));
    var clip = st.clip || {};
    gl.uniform1f(L.uClipOn, clip.on ? 1 : 0);
    gl.uniform4fv(L.uClip, new Float32Array([(clip.n || [1, 0, 0])[0], (clip.n || [1, 0, 0])[1], (clip.n || [1, 0, 0])[2], clip.d || 0]));
    var self = this;
    function bind(buf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(L.aP); gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 40, 0);
      gl.enableVertexAttribArray(L.aN); gl.vertexAttribPointer(L.aN, 3, gl.FLOAT, false, 40, 12);
      gl.enableVertexAttribArray(L.aC); gl.vertexAttribPointer(L.aC, 4, gl.FLOAT, false, 40, 24);
    }
    var I = new Float32Array(G.ident()), I3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]), none = new Float32Array([0, 0, 0, 0]);
    if (st.game && this.game) {
      bind(this.game.buf);
      gl.uniformMatrix4fv(L.uM, false, I);
      gl.uniformMatrix3fv(L.uNM, false, I3);
      gl.uniform4fv(L.uTint, none);
      gl.drawArrays(gl.TRIANGLES, 0, this.game.count);
      return;
    }
    var doc = st.doc;
    if (!doc) return;
    if (this._worldOf !== doc.world) {
      /* The matrices as uniforms, rebuilt when the model's worlds are (any
       * edit replaces doc.world). */
      this._worldOf = doc.world;
      this._m = doc.world.map(function (w) { return w ? new Float32Array(w) : null; });
      this._nm = doc.world.map(function (w) { return w ? new Float32Array(normalMatrix(w)) : null; });
    }
    var nodes = doc.json.nodes, order = [];
    for (var k = 0; k < nodes.length; k++) {
      if (nodes[k].mesh === undefined || !this._m[k] || (st.hidden && st.hidden[k])) continue;
      order.push(k);
    }
    order.sort(function (a, b) { return nodes[a].mesh - nodes[b].mesh; });
    var bound = -1;
    order.forEach(function (k) {
      var mi = nodes[k].mesh;
      if (mi !== bound) {
        var b = self.meshBuffer(doc, mi);
        if (!b.count) return;
        bind(b.buf);
        bound = mi;
      }
      gl.uniformMatrix4fv(L.uM, false, self._m[k]);
      gl.uniformMatrix3fv(L.uNM, false, self._nm[k]);
      var t = st.tint && st.tint[k];
      gl.uniform4fv(L.uTint, t ? new Float32Array(t) : none);
      gl.drawArrays(gl.TRIANGLES, 0, self.buffers[mi].count);
    });
  };

  View.util = { lookAt: lookAt, perspective: perspective, norm: norm, cross: cross, dot: dot };
  global.WorkshopView = View;
})(typeof window !== 'undefined' ? window : globalThis);
