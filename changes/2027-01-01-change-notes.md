### Changed (2027-01-01, changelog entries are written as notes of their own)

- **Nothing in the game changes; this is how its changes are written up.**
  Each change now puts its entry in a file of its own under `changes/`, and
  `npm run changelog` folds them in here at release. Every change used to
  write at the top of this file, so every pull request open at once edited
  the same lines and each merge put the rest into conflict.
- `test/changes.test.js` reads the waiting notes on every run, so one that a
  release could not fold is found when it is written.
- **Saves:** unaffected.
