/* changelog.js -- fold the note files in changes/ into CHANGELOG.md.
 *
 *     node tools/changelog.js            fold every note in, and delete them
 *     node tools/changelog.js --check    only say whether the notes are well formed
 *     node tools/changelog.js --dry      print what a fold would add, change nothing
 *
 * WHY NOTES, AND NOT THE CHANGELOG ITSELF (Astra, 2027-01-01). Every change
 * used to write its entry at the top of "## Unreleased". Every open pull
 * request therefore edited the same three lines of the same file, and each
 * merge to master put all the others into conflict there: not in code, in
 * prose nobody disagreed about. Each one was then re-merged by hand, and
 * with six open at a time that was most of a day's merging.
 *
 * So a change writes its entry to a file of its own, changes/<date>-<slug>.md,
 * holding exactly what it would have put in the changelog: one or more
 * "### Added (date, title)" blocks. Two pull requests never touch the same
 * file, so they never conflict. At release this tool puts the notes under
 * "## Unreleased", newest first, and removes them; the section is then given
 * its number and name as before (test/release.test.js still looks for it).
 *
 * CHANGELOG.md IS WRITTEN ONLY BY THIS TOOL AND BY A RELEASE. A pull request
 * that edits it by hand brings the conflicts back for everyone else.
 *
 * Nothing in the game reads either file, and neither is packaged (see
 * "files" in package.json), so this is paperwork and cannot break a build.
 */
'use strict';

var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var DIR = path.join(ROOT, 'changes');
var LOG = path.join(ROOT, 'CHANGELOG.md');
var HEAD = '## Unreleased';
/* The date leads the name so that sorting the names sorts the notes. */
var NAME = /^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*\.md$/;

/* Every note in changes/, newest first; two of one day go by name, which
 * is arbitrary but the same on every machine. README.md is the only other
 * file allowed there: a note saved under a name this does not recognise
 * would otherwise be left out of the release without a word. */
function readNotes(dir) {
  var out = { notes: [], problems: [] };
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir).sort().reverse().forEach(function (f) {
    if (f === 'README.md') return;
    if (!NAME.test(f)) { out.problems.push(f + ': not named <yyyy-mm-dd>-<a-few-words>.md'); return; }
    var text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r\n/g, '\n');
    problemsIn(text).forEach(function (p) { out.problems.push(f + ': ' + p); });
    out.notes.push({ file: f, text: text });
  });
  return out;
}

/* What is wrong with one note, in words (doctrine 5). A note is pasted
 * whole under "## Unreleased", so anything that would end that section or
 * sit loose above its first heading is refused here and not at release. */
function problemsIn(text) {
  var bad = [];
  var lines = text.split('\n');
  var first = lines.filter(function (l) { return l.trim() !== ''; })[0];
  if (first === undefined) return ['is empty'];
  if (!/^### \S/.test(first)) bad.push('must begin with a "### Added|Changed|Fixed|Saves (date, title)" heading');
  var fence = false;
  lines.forEach(function (l, i) {
    if (/^```/.test(l)) fence = !fence;
    if (!fence && /^##? /.test(l)) bad.push('line ' + (i + 1) + ' is a "' + l.split(' ')[0] + '" heading, which would end the Unreleased section');
    if (/^(<<<<<<<|>>>>>>>|=======$)/.test(l)) bad.push('line ' + (i + 1) + ' is a merge conflict marker');
  });
  return bad;
}

/* The changelog with the notes put in directly under "## Unreleased",
 * above what is already there (the notes are newer than anything folded
 * before them). Pure, so the test can run it on a changelog of its own. */
function fold(log, notes) {
  if (!notes.length) return log;
  var nl = /\r\n/.test(log) ? '\r\n' : '\n';
  var lines = log.split(/\r?\n/);
  var at = lines.indexOf(HEAD);
  if (at < 0) throw new Error('CHANGELOG.md has no "' + HEAD + '" section to fold the notes into');
  var body = [];
  notes.forEach(function (n) {
    body.push('');
    body = body.concat(n.text.replace(/^\n+|\s+$/g, '').split('\n'));
  });
  return lines.slice(0, at + 1).concat(body, lines.slice(at + 1)).join(nl);
}

if (require.main === module) {
  var arg = process.argv[2];
  var got = readNotes(DIR);
  if (got.problems.length) {
    got.problems.forEach(function (p) { console.log('  FAIL  changes/' + p); });
    process.exit(1);
  }
  if (arg === '--check') {
    console.log('  ok   ' + got.notes.length + ' note(s) in changes/, all well formed');
  } else if (arg === '--dry') {
    console.log(got.notes.map(function (n) { return n.text.trim(); }).join('\n\n'));
  } else if (arg === undefined) {
    fs.writeFileSync(LOG, fold(fs.readFileSync(LOG, 'utf8'), got.notes));
    got.notes.forEach(function (n) { fs.unlinkSync(path.join(DIR, n.file)); });
    console.log('folded ' + got.notes.length + ' note(s) into CHANGELOG.md under "' + HEAD + '"');
  } else {
    console.log('usage: node tools/changelog.js [--check | --dry]');
    process.exit(1);
  }
}

module.exports = { fold: fold, readNotes: readNotes, problemsIn: problemsIn, NAME: NAME };
