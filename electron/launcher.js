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
  /* Which card Windows gave us (gpu-check.js, 2026-12-24). The steps go in
   * the message line once the settings page is open, where they are needed. */
  window.Launcher.gpu().then(g => {
    $('gpuLine').textContent = g.line;
    $('gpu').classList.toggle('wrong', g.wrong);
    $('gpuFix').hidden = !g.fixable;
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
