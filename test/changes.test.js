/* changes.test.js -- the change notes fold into the changelog.
 *
 *     node test/changes.test.js
 *
 * Each change writes its changelog entry to a file of its own in changes/
 * (tools/changelog.js says why: every pull request editing the top of
 * CHANGELOG.md put every other one into conflict). The notes are only read
 * at release, which is the worst time to find one malformed, so this reads
 * them on every run, and proves the fold on a changelog of its own.
 */
var path = require('path');
var CL = require('../tools/changelog.js');
var pass = 0, fail = 0;
function check(name, ok, info) {
  if (ok) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (info !== undefined ? '   ' + info : '')); }
}

console.log('--- the notes waiting in changes/ ---');
var got = CL.readNotes(path.join(__dirname, '..', 'changes'));
check('every note is named and formed so that a release can fold it', got.problems.length === 0, got.problems.join('; '));

console.log('--- what a note may be ---');
check('a "###" block is a note', CL.problemsIn('### Fixed (2027-01-01, x)\n\n- y\n').length === 0);
check('several blocks are one note', CL.problemsIn('### Added (d, x)\n\n- y\n\n### Saves (d, x)\n\n- fine\n').length === 0);
check('an empty file is refused', CL.problemsIn('\n\n').length === 1);
check('loose text above the first heading is refused', CL.problemsIn('- y\n').length === 1);
check('a "##" heading is refused: it would end Unreleased', CL.problemsIn('### Fixed (d, x)\n\n## 2.0\n').length === 1);
check('but not one quoted in a code block', CL.problemsIn('### Fixed (d, x)\n\n```\n## Unreleased\n```\n').length === 0);
check('a conflict marker is refused', CL.problemsIn('### Fixed (d, x)\n<<<<<<< HEAD\n').length === 1);
check('a note is named by date and words', CL.NAME.test('2027-01-01-bay-doors-shut.md') && !CL.NAME.test('bay doors.md') && !CL.NAME.test('2027-01-01.md'));

console.log('--- the fold ---');
var log = '# Changelog\n\n## Unreleased\n\n### Fixed (old)\n\n- o\n\n## 1.0 "Cube" (d)\n\n### Added (first)\n';
var out = CL.fold(log, [{ file: 'b.md', text: '### Added (newer)\n\n- n\n' }, { file: 'a.md', text: '\n### Fixed (new)\n\n- m\n\n\n' }]);
check('notes go under Unreleased, in the order given, above what was there',
      out === '# Changelog\n\n## Unreleased\n\n### Added (newer)\n\n- n\n\n### Fixed (new)\n\n- m\n\n### Fixed (old)\n\n- o\n\n## 1.0 "Cube" (d)\n\n### Added (first)\n', JSON.stringify(out));
check('no notes, no change', CL.fold(log, []) === log);
check('a changelog with CRLF endings keeps them', CL.fold(log.replace(/\n/g, '\r\n'), [{ file: 'a.md', text: '### Fixed (new)\n' }]).indexOf('\n### Fixed (new)\r\n') > 0 &&
      !/[^\r]\n/.test(CL.fold(log.replace(/\n/g, '\r\n'), [{ file: 'a.md', text: '### Fixed (new)\n- a\n' }])));
var threw = false; try { CL.fold('# Changelog\n', [{ file: 'a.md', text: '### x\n' }]); } catch (e) { threw = /Unreleased/.test(e.message); }
check('a changelog with no Unreleased section says so, and is not written', threw);
check('the real changelog has the section the fold needs',
      require('fs').readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8').split(/\r?\n/).indexOf('## Unreleased') > 0);

console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
