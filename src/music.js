/* music.js - the score (2027-01-01).
 *
 * Astra: "take the musical score you wrote for the video and write a few
 * atmospheric kinda lonely spaceman tracks to use as background music for
 * Manifest". The score is the one under the 1.9.0-a trailer: A major and its
 * relative F sharp minor at about 118 beats a minute. What is taken from it,
 * and slowed to a third or less:
 *
 *   the theme          D5 C#5 B4 A4 F#4 A4 B4 C#5, over D  (76 s in)
 *   the motif          C#5 B4 A4                           (6 s)
 *   the turning figure C#5 E5 C#5 A4 F#4 A4, over F#m7     (17 s)
 *   D going to D minor, the one borrowed chord             (71 s)
 *   the raised fourth, D# over A                           (55 s)
 *
 * NO AUDIO FILES, for sound.js's reasons: the trailer's music is a 25 MB
 * recording, and this is a page of note names. Every voice is an oscillator
 * or two, played through one echo and one reverb that the whole score
 * shares, and the reverb's room is made here too, from noise.
 *
 * IT IS WRITTEN ON THE AUDIO CLOCK, a little ahead. tick() is called once a
 * frame and hands over whatever starts in the next AHEAD seconds; the notes
 * then play on the browser's audio thread, so a frame that takes 80 ms does
 * not make the music stumble. Most frames it compares two numbers and goes.
 *
 * AND IT STOPS. A tune that loops is a tune you come to hate by the third
 * hour, so a track is followed by a minute or two of nothing, and the next
 * is a different one. Math.random is allowed here: like the rest of the
 * sound it is no part of the universe, and nothing in a save hears it.
 *
 * With no AudioContext (node, or before the first keypress) Sound.bus() is
 * null and every call here does nothing. */
(function (global) {
  'use strict';

  var AHEAD = 1.5;              // s of notes handed over in advance
  var GAP = [50, 130];          // s of silence between tracks, in flight
  var TITLE_GAP = [8, 16];      // and on the title card, where there is nothing else
  var FIRST = [12, 30];         // s into a flight before the first one
  var LEVEL = 0.5;              // the Options row, 0 to 1

  /* ---- the tracks ------------------------------------------------------- */
  /* Beats, not seconds; `beat` is the seconds in one. A part is
   *   [voice, at, length, notes, loudness]
   * and a `line` is a phrase: 'D5:2' is that note for two beats, '-:1' a rest.
   * `len` is the whole track: the last notes ring on past it. */
  var TRACKS = [
    /* The theme at a third of its speed, over the trailer's own first chords. */
    { id: 'coasting', name: 'Coasting', beat: 1.4, len: 92, parts: [
      ['sub', 0, 16, 'A1', 0.8], ['pad', 0, 9, 'A2 E3 B3 C#4', 0.8], ['pad', 8, 9, 'A2 E3 A3 C#4', 0.9],
      ['line', 10, 0, 'C#5:1 B4:1 A4:3', 0.8],
      ['sub', 16, 16, 'F#1', 0.7], ['pad', 16, 9, 'F#2 C#3 E3 B3', 0.9], ['pad', 24, 9, 'F#2 C#3 E3 A3', 0.9],
      ['glass', 25, 1, 'C#5 E5 C#5 A4 F#4', 0.6],
      ['sub', 32, 8, 'D2', 0.8], ['pad', 32, 9, 'D3 A3 C#4 E4', 1],
      ['line', 32, 0, 'D5:1 C#5:1 B4:1 A4:1 F#4:1 A4:1 B4:1 C#5:4', 1],
      ['sub', 40, 8, 'A1', 0.8], ['pad', 40, 9, 'A2 E3 A3 C#4', 0.9], ['glass', 45, 1, 'E5 C#5 A4', 0.5],
      ['sub', 48, 8, 'F#1', 0.7], ['pad', 48, 9, 'F#2 C#3 E3 A3', 0.9], ['glass', 49, 1, 'A4 C#5 E5 C#5', 0.5],
      ['sub', 56, 8, 'D2', 0.8], ['pad', 56, 9, 'D3 A3 C#4 E4', 1],
      ['line', 56, 0, 'D5:1 C#5:1 B4:1 A4:1 E5:4', 1],
      ['pad', 64, 9, 'D3 A3 C4 F4', 0.9], ['line', 65, 0, 'C5:3 A4:3', 0.8],
      ['sub', 72, 18, 'A1', 0.8], ['pad', 72, 9, 'A2 E3 A3 C#4', 0.9], ['pad', 80, 12, 'A2 E3 B3 C#4', 0.8],
      ['line', 75, 0, 'C#5:1 B4:1 A4:5', 0.8], ['glass', 84, 2, 'E5 A4', 0.4]
    ] },

    /* A beacon calling twice, and the turning figure for company. Nothing
     * ever answers it: the figure loses notes each time round instead. */
    { id: 'callsign', name: 'Callsign', beat: 1, len: 128, parts: [
      ['air', 0, 128, '', 0.5],
      ['pad', 2, 13, 'F#2 C#3 E3 A3', 0.8], ['ping', 4, 0.5, 'E6 E6', 1],
      ['pad', 14, 13, 'F#2 C#3 E3 A3', 0.8], ['glass', 14, 1, 'C#5 E5 C#5 A4 F#4 A4 C#5 E5 C#5 A4 F#4 A4', 0.8],
      ['pad', 26, 13, 'D3 F#3 A3 C#4', 0.9], ['sub', 26, 12, 'D2', 0.7],
      ['glass', 26, 1, 'C#5 F#5 C#5 A4 F#4 A4 C#5 E5 C#5 A4 F#4 A4', 0.8],
      ['pad', 38, 13, 'E3 A3 C#4', 0.8], ['sub', 38, 12, 'A1', 0.6], ['ping', 42, 0.5, 'E6 E6', 0.9],
      ['pad', 50, 13, 'F#2 C#3 E3 A3', 0.9], ['sub', 50, 12, 'F#1', 0.7], ['glass', 50, 1, 'C#5 E5 C#5 A4 - A4 C#5 E5 - A4 F#4', 0.7],
      ['pad', 62, 13, 'C#3 F3 G#3 C#4', 0.8], ['glass', 62, 1, 'C#5 F5 C#5 G#4 - - C#5 - - G#4', 0.6],
      ['pad', 74, 13, 'D3 A3 C#4 E4', 0.9], ['sub', 74, 12, 'D2', 0.7], ['line', 75, 0, 'C#5:2 B4:2 A4:5', 0.7],
      ['ping', 86, 0.5, 'E6 E6', 0.8],
      ['pad', 87, 13, 'A2 E3 B3 C#4', 0.8], ['glass', 89, 1, 'C#5 E5 - - - - C#5 A4', 0.6],
      ['pad', 99, 15, 'F#2 C#3 E3 A3', 0.8], ['sub', 99, 14, 'F#1', 0.7], ['glass', 102, 1, 'C#5 - - - F#4', 0.5],
      ['ping', 116, 0.5, 'E6 E6', 0.6]
    ] },

    /* The borrowed chord, and very little else. D turning to D minor is the
     * trailer's one dark moment; here it is the whole piece. */
    { id: 'nobody', name: 'Nobody on This Channel', beat: 2, len: 68, parts: [
      ['air', 0, 68, '', 0.9],
      ['sub', 1, 15, 'D2', 0.8], ['pad', 1, 9, 'D3 A3 C#4 E4', 0.8], ['line', 4, 0, 'F#5:1 E5:3', 0.7],
      ['pad', 9, 9, 'D3 A3 C4 F4', 0.9], ['line', 11, 0, 'F5:1 E5:1 C5:3', 0.8],
      ['sub', 17, 15, 'A1', 0.8], ['pad', 17, 9, 'A2 E3 A3 C#4', 0.8], ['line', 20, 0, 'C#5:1 A4:4', 0.7],
      ['pad', 25, 9, 'F#2 C#3 E3 A3', 0.8], ['glass', 28, 1, 'C#5 - A4', 0.5],
      ['sub', 33, 15, 'D2', 0.8], ['pad', 33, 9, 'D3 A3 C#4 E4', 0.9],
      ['line', 34, 0, 'D5:0.75 C#5:0.75 B4:0.75 A4:0.75 F#4:3', 0.9],
      ['pad', 41, 9, 'D3 G#3 C4 F4', 0.9], ['line', 42, 0, 'E5:1 F5:1 E5:1 C5:3', 0.9],
      ['sub', 49, 17, 'A1', 0.8], ['pad', 49, 9, 'A2 E3 B3 C#4', 0.8], ['pad', 57, 11, 'A2 E3 A3 B3', 0.7],
      ['line', 52, 0, 'C#5:1 B4:1 A4:5', 0.7], ['ping', 62, 0.25, 'E6 E6', 0.5]
    ] },

    /* The raised fourth, held until it stops sounding like a question. The
     * trailer's last four notes are at the end, and only there. */
    { id: 'farside', name: 'Far Side', beat: 2, len: 72, parts: [
      ['sub', 0, 24, 'A1', 0.9], ['pad', 0, 11, 'A2 E3 B3 D#4', 0.8], ['pad', 9, 10, 'A2 F#3 B3 D#4', 0.9],
      ['glass', 6, 1.5, 'E5 - D#5 - B4', 0.5],
      ['pad', 18, 10, 'A2 E3 G#3 C#4', 0.9], ['glass', 21, 1.5, 'G#4 B4 E5', 0.5],
      ['sub', 26, 18, 'F#1', 0.8], ['pad', 27, 10, 'F#2 C#3 E3 B3', 0.9], ['line', 30, 0, 'B4:2 C#5:4', 0.6],
      ['pad', 36, 10, 'D3 A3 C#4 G#4', 0.9], ['glass', 39, 1.5, 'E5 G#4 C#5', 0.5],
      ['sub', 45, 24, 'A1', 0.9], ['pad', 45, 10, 'A2 E3 B3 D#4', 0.9], ['glass', 48, 1.5, 'D#5 - B4 - E5', 0.5],
      ['pad', 54, 9, 'A2 F#3 B3 D#4', 0.8], ['pad', 62, 10, 'A2 E3 A3 C#4', 0.9],
      ['line', 62, 0, 'E5:1 C#5:1 B4:1 A4:5', 0.8]
    ] }
  ];

  var SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  /* 'C#5' to Hz, A4 = 440. Null for a rest, NaN for a slip of the pen:
   * test/music.test.js puts every note of every track through here. */
  function hz(n) {
    if (n === '-') return null;
    var m = /^([A-G])(#?)(\d)$/.exec(n);
    return m ? 440 * Math.pow(2, (SEMI[m[1]] + (m[2] ? 1 : 0) - 9) / 12 + (+m[3] - 4)) : NaN;
  }
  function phrase(s) {
    return s.split(' ').map(function (w) { var p = w.split(':'); return { f: hz(p[0]), len: +p[1] }; });
  }
  function byId(id) { return TRACKS.filter(function (t) { return t.id === id; })[0] || null; }
  function seconds(t) { return t.len * t.beat; }
  function between(r) { return r[0] + Math.random() * (r[1] - r[0]); }

  /* ---- the room --------------------------------------------------------- */
  /* One echo and one reverb for everything. `inp` is heard dry, `echo` and
   * `hall` are what a voice sends to. */
  function buildRoom(c, out) {
    var r = { c: c, duck: c.createGain(), inp: c.createGain(), echo: c.createGain(), hall: c.createGain() };
    r.duck.gain.value = 0;
    r.duck.connect(out);
    r.inp.connect(r.duck);
    /* The hall: noise dying away over five seconds, each ear its own, and
     * duller as it goes, which is what distance does. */
    var n = Math.floor(c.sampleRate * 5), buf = c.createBuffer(2, n, c.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), low = 0;
      for (var i = 0; i < n; i++) {
        var u = i / n, k = 0.5 * Math.pow(1 - u, 3) + 0.03;
        low += k * ((Math.random() * 2 - 1) - low);
        d[i] = low * Math.pow(1 - u, 2.6) * Math.min(1, i / (c.sampleRate * 0.03));
      }
    }
    var conv = c.createConvolver(), wet = c.createGain();
    conv.buffer = buf; wet.gain.value = 1.6;
    r.hall.connect(conv); conv.connect(wet); wet.connect(r.duck);
    /* The echo: dotted against the slowest beat, so it never lands on one. */
    var dl = c.createDelay(2), fb = c.createGain(), lp = c.createBiquadFilter(), ew = c.createGain();
    dl.delayTime.value = 0.74; fb.gain.value = 0.46; ew.gain.value = 0.5;
    lp.type = 'lowpass'; lp.frequency.value = 1700;
    r.echo.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl);
    lp.connect(ew); ew.connect(r.duck); ew.connect(r.hall);
    return r;
  }

  /* ---- the voices ------------------------------------------------------- */
  /* Each puts its notes on the clock and returns; every source has a stop
   * time, so nothing is left running. `v` is the track's own way in to the
   * room, and `v.live` what to silence if it is cut short. */
  function osc(v, type, f, detune, t0, t1) {
    var o = v.c.createOscillator();
    o.type = type; o.frequency.value = f; o.detune.value = detune;
    o.start(t0); o.stop(t1);
    v.live.push({ node: o, end: t1 });
    return o;
  }
  function gainAt(v, points, to) {
    var g = v.c.createGain();
    g.gain.setValueAtTime(0, points[0][0]);
    points.forEach(function (p) { g.gain.linearRampToValueAtTime(p[1], p[0]); });
    (to || []).forEach(function (d) { g.connect(d); });
    return g;
  }
  function sent(v, amount, dest) { var g = v.c.createGain(); g.gain.value = amount; g.connect(dest); return g; }

  var VOICES = {
    /* A chord that is never heard to begin: two detuned saws a note, one to
     * each side, under a filter that opens and shuts over the whole of it. */
    pad: function (v, t, len, notes, amp) {
      var c = v.c, end = t + len * 1.25, lp = c.createBiquadFilter();
      var g = gainAt(v, [[t, 0], [t + len * 0.4, 0.036 * amp], [t + len * 0.8, 0.03 * amp], [end, 0]], [v.inp, v.hall]);
      lp.type = 'lowpass'; lp.Q.value = 0.4;
      lp.frequency.setValueAtTime(300, t);
      lp.frequency.linearRampToValueAtTime(1500, t + len * 0.5);
      lp.frequency.linearRampToValueAtTime(260, end);
      lp.connect(g);
      [-1, 1].forEach(function (side) {
        var p = c.createStereoPanner(); p.pan.value = side * 0.6; p.connect(lp);
        notes.split(' ').forEach(function (n, i) { osc(v, 'sawtooth', hz(n), side * (4 + i), t, end).connect(p); });
      });
    },
    sub: function (v, t, len, notes, amp) {
      var end = t + len * 1.1;
      var g = gainAt(v, [[t, 0], [t + len * 0.25, 0.07 * amp], [t + len * 0.7, 0.058 * amp], [end, 0]], [v.inp]);
      osc(v, 'sine', hz(notes), 0, t, end).connect(g);
      /* An octave up and quiet: a laptop cannot play 46 Hz, and would
       * otherwise have a hole where the bottom of the music is. */
      var up = sent(v, 0.45, g);
      osc(v, 'sine', hz(notes) * 2, 3, t, end).connect(up);
    },
    /* One voice, a long way off: a phrase sung on a single sine that slides
     * from note to note and only finds its vibrato when it is held. */
    line: function (v, t, beat, notes, amp) {
      var ph = phrase(notes), total = ph.reduce(function (a, p) { return a + p.len; }, 0) * beat;
      var end = t + total + 1.6, first = ph[0].f;
      var g = v.c.createGain(), a = osc(v, 'sine', first, 0, t, end), b = osc(v, 'triangle', first, 5, t, end);
      var wob = osc(v, 'sine', 4.6, 0, t, end), dep = v.c.createGain(), soft = sent(v, 0.22, g);
      g.gain.setValueAtTime(0, t); dep.gain.setValueAtTime(0, t);
      wob.connect(dep); dep.connect(a.detune); dep.connect(b.detune);
      var at = t, peak = 0.05 * amp;
      ph.forEach(function (p, i) {
        var d = p.len * beat;
        if (i) [a, b].forEach(function (o) { o.frequency.setTargetAtTime(p.f, at, 0.07); });
        g.gain.linearRampToValueAtTime(peak, at + Math.min(0.5, d * 0.4));
        g.gain.linearRampToValueAtTime(i === ph.length - 1 ? 0 : peak * 0.55, at + d + (i === ph.length - 1 ? 1.5 : 0));
        dep.gain.setTargetAtTime(d > 2 * beat || d > 3 ? 9 : 1.5, at + 0.6, 0.8);
        at += d;
      });
      a.connect(g); b.connect(soft);
      g.connect(sent(v, 0.7, v.inp)); g.connect(sent(v, 0.9, v.hall)); g.connect(sent(v, 0.5, v.echo));
    },
    /* Struck and left to ring: the turning figure. `len` is the step. */
    glass: function (v, t, step, notes, amp) {
      notes.split(' ').forEach(function (n, i) {
        var f = hz(n); if (!f) return;
        /* A hand, not a sequencer: a few hundredths either way. */
        var at = t + i * step + Math.random() * 0.05, p = v.c.createStereoPanner(), g = v.c.createGain();
        p.pan.value = (i % 2 ? 1 : -1) * 0.35;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(0.085 * amp * (0.8 + Math.random() * 0.2), at + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0002, at + 3);
        osc(v, 'sine', f, 0, at, at + 3.1).connect(g);
        var ov = sent(v, 0.2, g); osc(v, 'sine', f * 2, 4, at, at + 1.6).connect(ov);
        g.connect(p); p.connect(v.inp);
        p.connect(sent(v, 0.8, v.hall)); p.connect(sent(v, 0.7, v.echo));
      });
    },
    /* A beacon. Two pips, and the echo gives them back. */
    ping: function (v, t, step, notes, amp) {
      notes.split(' ').forEach(function (n, i) {
        var at = t + i * step;
        var g = gainAt(v, [[at, 0], [at + 0.01, 0.022 * amp], [at + 0.12, 0.019 * amp], [at + 0.16, 0]], [v.inp, v.echo, v.hall]);
        osc(v, 'sine', hz(n), 0, at, at + 0.2).connect(g);
      });
    },
    /* An open channel with nobody on it. */
    air: function (v, t, len, notes, amp) {
      var c = v.c, n = c.sampleRate * 4, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
      for (var i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      var s = c.createBufferSource(), bp = c.createBiquadFilter(), end = t + len;
      s.buffer = b; s.loop = true; s.start(t); s.stop(end); v.live.push({ node: s, end: end });
      bp.type = 'bandpass'; bp.frequency.value = 1100; bp.Q.value = 0.7;
      var drift = osc(v, 'sine', 0.05, 0, t, end), dg = c.createGain(); dg.gain.value = 500;
      drift.connect(dg); dg.connect(bp.frequency);
      var g = gainAt(v, [[t, 0], [t + 10, 0.016 * amp], [end - 10, 0.016 * amp], [end, 0]], [v.inp]);
      s.connect(bp); bp.connect(g);
    }
  };

  /* A track's own way in to the room, so it can be faded out by itself. */
  function voiceFor(r) {
    var v = { c: r.c, live: [], nodes: [] };
    ['inp', 'echo', 'hall'].forEach(function (k) {
      v[k] = r.c.createGain(); v[k].connect(r[k]); v.nodes.push(v[k]);
    });
    return v;
  }
  function play(v, trk, part, t0) {
    var kind = part[0], t = t0 + part[1] * trk.beat;
    VOICES[kind](v, t, kind === 'line' ? trk.beat : part[2] * trk.beat, part[3], part[4]);
  }
  function inOrder(trk) { return trk.parts.slice().sort(function (a, b) { return a[1] - b[1]; }); }

  /* ---- what is playing --------------------------------------------------- */
  var room = null, cur = null, last = null, nextAt = null, choice = 'shuffle', gainWas = null, wasTitle = null;

  function start(trk) {
    cur = { trk: trk, v: voiceFor(room), parts: inOrder(trk), i: 0, t0: room.c.currentTime + 0.1 };
    last = trk.id; nextAt = null;
  }
  /* Cut short: faded over a second and a half, then really stopped. */
  function stop() {
    if (!cur) return;
    var now = room.c.currentTime, v = cur.v;
    v.nodes.forEach(function (g) { g.gain.setTargetAtTime(0, now, 0.35); });
    v.live.forEach(function (l) { if (l.end > now) try { l.node.stop(now + 1.6); } catch (e) { /* never begun */ } });
    cur = null;
  }
  function pick() {
    var one = byId(choice);
    if (one) return one;
    var left = TRACKS.filter(function (t) { return t.id !== last; });
    /* The theme first, the first time: the others are variations on it. */
    return last === null ? TRACKS[0] : left[Math.floor(Math.random() * left.length)];
  }

  /* Once a frame. `st.title`: on the title card. `st.hush`: something else
   * has the floor (a fight, or a bar with a band of its own) - the track
   * plays on unheard rather than stopping, and comes back where it has got
   * to, as a radio would if you turned it down to listen to something. */
  function tick(st) {
    st = st || {};
    var bus = global.Sound && global.Sound.bus ? global.Sound.bus() : null;
    if (!bus || LEVEL <= 0) { if (cur) stop(); nextAt = null; gainWas = null; return; }
    if (!room || room.c !== bus.ctx) { room = buildRoom(bus.ctx, bus.out); cur = null; nextAt = null; gainWas = null; }
    var now = room.c.currentTime, want = st.hush ? 0 : LEVEL * 2;
    if (want !== gainWas) {
      /* Out quickly, back in slowly. */
      room.duck.gain.setTargetAtTime(want, now, gainWas === null ? 0.1 : want < gainWas ? 0.8 : st.title || gainWas > 0 ? 0.3 : 4);
      gainWas = want;
    }
    if (!cur) {
      /* Going out to the title, or in from it, does not wait out the other
       * one's silence. */
      if (nextAt === null || !!st.title !== wasTitle) {
        nextAt = now + (last === null || wasTitle === null ? (st.title ? 0.5 : between(FIRST)) : between(st.title ? TITLE_GAP : GAP));
        wasTitle = !!st.title;
      }
      if (now < nextAt) return;
      start(pick());
    }
    wasTitle = !!st.title;
    /* A window that was hidden had no frames while its audio clock ran on.
     * The track waits for it: otherwise everything missed would be played
     * at once, in one chord. */
    var beat = cur.trk.beat, p = cur.parts[cur.i];
    if (p && cur.t0 + p[1] * beat < now) cur.t0 = now + 0.05 - p[1] * beat;
    while (cur.i < cur.parts.length && cur.t0 + cur.parts[cur.i][1] * beat < now + AHEAD) play(cur.v, cur.trk, cur.parts[cur.i++], cur.t0);
    if (now > cur.t0 + seconds(cur.trk) + 12) {      // and its last echo gone
      cur.v.nodes.forEach(function (g) { g.disconnect(); });
      cur = null; nextAt = now + between(st.title ? TITLE_GAP : GAP);
    }
  }

  function setLevel(v) { LEVEL = Math.max(0, Math.min(1, v)); }
  /* 'shuffle', or a track's id. Choosing one plays it now: the row in
   * Options is how you find out which is which. */
  function choose(id) {
    id = byId(id) ? id : 'shuffle';
    if (id === choice) return;
    choice = id;
    if (!byId(id) || !room || (cur && cur.trk.id === id)) return;
    stop();
    nextAt = room.c.currentTime;
  }
  function playing() { return cur ? cur.trk.id : null; }

  /* The whole of one track on any context at once: how a track is rendered
   * to a file to be listened to or measured (tools/render-music.js). */
  function render(c, out, id) {
    var r = buildRoom(c, out), trk = byId(id), v = voiceFor(r);
    r.duck.gain.value = LEVEL * 2;
    inOrder(trk).forEach(function (p) { play(v, trk, p, 0.1); });
  }

  var Music = { TRACKS: TRACKS, tick: tick, setLevel: setLevel, choose: choose, playing: playing,
                render: render, hz: hz, phrase: phrase, seconds: seconds, VOICES: VOICES, AHEAD: AHEAD, GAP: GAP };
  global.Music = Music;
  if (typeof module !== 'undefined' && module.exports) module.exports = Music;
})(typeof window !== 'undefined' ? window : globalThis);
