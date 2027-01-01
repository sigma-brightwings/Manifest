/* render-music.js - play src/music.js to files, to be listened to and
 * measured. The game never uses these: it plays the notes live.
 *
 *   node tools/render-music.js <folder> [track id ...]
 *
 * The same code as the game's, on an OfflineAudioContext in a headless
 * Chromium, so what is in the .wav is what the game plays at the Options
 * page's own default levels. Prints each track's loudness, its peak, and
 * how long it took to render: that last, over the track's length, is the
 * share of one core the score costs. Needs playwright. */
var fs = require('fs'), path = require('path');
var chromium = require('playwright').chromium;
var out = process.argv[2], only = process.argv.slice(3);
if (!out) { console.error('usage: node tools/render-music.js <folder> [track id ...]'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
(async function () {
  var b = await chromium.launch(), p = await b.newPage();
  await p.addScriptTag({ path: path.join(__dirname, '..', 'src', 'music.js') });
  var ids = await p.evaluate(function () { return Music.TRACKS.map(function (t) { return t.id; }); });
  for (var id of ids.filter(function (i) { return !only.length || only.indexOf(i) >= 0; })) {
    var r = await p.evaluate(async function (id) {
      var t = Music.TRACKS.filter(function (x) { return x.id === id; })[0], sr = 44100, secs = Music.seconds(t) + 12;
      var c = new OfflineAudioContext(2, Math.ceil(sr * secs), sr), m = c.createGain();
      m.gain.value = 0.5; m.connect(c.destination);                       // the Volume row's default
      Music.render(c, m, id);
      var w = performance.now(), buf = await c.startRendering(); w = performance.now() - w;
      var L = buf.getChannelData(0), R = buf.getChannelData(1), pcm = new Int16Array(L.length * 2), sum = 0, peak = 0, s = '';
      for (var i = 0; i < L.length; i++) {
        sum += (L[i] * L[i] + R[i] * R[i]) / 2; peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
        pcm[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767; pcm[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
      }
      var by = new Uint8Array(pcm.buffer);
      for (var k = 0; k < by.length; k += 32768) s += String.fromCharCode.apply(null, by.subarray(k, k + 32768));
      return { data: btoa(s), sr: sr, secs: secs, ms: w, rms: Math.sqrt(sum / L.length), peak: peak };
    }, id);
    var d = Buffer.from(r.data, 'base64'), h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20);
    h.writeUInt16LE(2, 22); h.writeUInt32LE(r.sr, 24); h.writeUInt32LE(r.sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
    h.write('data', 36); h.writeUInt32LE(d.length, 40);
    fs.writeFileSync(path.join(out, id + '.wav'), Buffer.concat([h, d]));
    console.log(id + ': ' + r.secs.toFixed(0) + ' s, rms ' + (20 * Math.log10(r.rms)).toFixed(1) + ' dB, peak ' +
                (20 * Math.log10(r.peak)).toFixed(1) + ' dB, ' + (r.ms / r.secs / 10).toFixed(1) + '% of a core');
  }
  await b.close();
})();
