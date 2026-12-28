/* launcher.js - the developer launcher's page (2026-12-19).
 *
 * Astra: "I need that to have an electron based launcher and developer
 * harness." Seed, start, the developer panel, Play; the four designers;
 * the plans folder; the tests and the crash log. Everything it does goes
 * through window.Launcher (launcher-preload.js); it remembers its choices
 * in userData/launcher.json (prefs.js).
 */
'use strict';
(function () {
  const $ = (id) => document.getElementById(id);
  const msg = (t) => { $('msg').textContent = t || ''; };
  function current() { return { seed: $('seed').value.trim() || 'kawartha', start: $('start').value, dev: $('dev').checked }; }
  function remember() { window.Launcher.setPrefs(current()); }

  window.Launcher.prefs().then(p => {
    $('seed').value = p.seed || 'kawartha';
    $('start').value = p.start || 'normal';
    $('dev').checked = p.dev !== false;
    $('folder').textContent = p.plansRoot || '(not set)';
  });
  ['seed', 'start', 'dev'].forEach(id => $(id).addEventListener('change', remember));

  $('play').addEventListener('click', () => {
    remember();
    window.Launcher.play(current()).then(r => msg(r.ok ? '' : r.why));
  });
  /* The test range (src/devlaunch.js, joined 2026-12-21): the form that
   * starts you in any ship, with any crew, fit and money, anywhere. */
  $('range').addEventListener('click', () => {
    remember();
    window.Launcher.play({ seed: current().seed, start: 'dev', dev: true }).then(r => msg(r.ok ? '' : r.why));
  });
  document.querySelectorAll('[data-design]').forEach(b => b.addEventListener('click', () => {
    remember();
    window.Launcher.design(b.dataset.design).then(r => msg(r.ok ? '' : r.why));
  }));
  $('pick').addEventListener('click', () => window.Launcher.pickPlansFolder().then(r => {
    if (r.ok) $('folder').textContent = r.folder; else if (r.why) msg(r.why);
  }));
  window.Launcher.version().then(v => {
    $('version').textContent = v.label + (v.commit ? '  \u00b7  ' + v.commit : '');
    document.title = v.label + ' - launcher';
  });

  /* Which card we were given (gpu-check.js, 2026-12-24), and which one it
   * is told to give (gpu-pref.js, 2026-12-26). The choice counts from the
   * next start, so once it is changed the button to start again is shown. */
  window.Launcher.gpu().then(g => {
    $('gpuLine').textContent = g.line;
    $('gpuAuto').textContent = 'let ' + g.system + ' choose';
    $('gpu').classList.toggle('wrong', g.wrong);
    $('gpuFix').hidden = !g.fixable;
    $('gpuChoice').value = g.choice || 'auto';
    $('gpuChoice').disabled = !g.canChoose;
    $('gpuNote').textContent = g.note;
    let had = g.choice || 'auto';
    const started = had;
    $('gpuChoice').addEventListener('change', () => {
      const want = $('gpuChoice').value;
      window.Launcher.setGpu(want).then(r => {
        if (!r.ok) { $('gpuChoice').value = had; $('gpuFix').hidden = false; msg(r.why); return; }
        had = want;
        const changed = want !== started;
        $('gpuRestart').hidden = !(changed && r.restarts);
        msg(!changed ? '' : r.restarts ? 'Saved. It counts from the next start.' : 'Saved. Close Manifest and start it again to use it.');
      });
    });
    $('gpuRestart').addEventListener('click', () => window.Launcher.restart());
    $('gpuFix').addEventListener('click', () => {
      window.Launcher.openGpuSettings();
      msg('Find or add ' + g.program + ' there, choose High performance, then start Manifest again.');
    });
  });
  const log = $('log');
  window.Launcher.onTestLine(line => {
    log.textContent += line + '\n';
    log.scrollTop = log.scrollHeight;
  });
  $('tests').addEventListener('click', () => {
    log.textContent = '';
    window.Launcher.runTests($('group').value).then(r => { if (!r.ok) msg(r.why); });
  });
  $('crash').addEventListener('click', () => window.Launcher.openCrashLog().then(r => msg(r.ok ? '' : r.why)));
})();
