# Change notes

One file per change, folded into `CHANGELOG.md` at release. This is here so
that pull requests stop conflicting with each other in the changelog: do
**not** edit `CHANGELOG.md` in a pull request.

## Writing one

Add a file named `<yyyy-mm-dd>-<a-few-words>.md`, for example
`2027-01-01-bay-doors-shut.md`. Put in it exactly what used to go at the top
of **Unreleased**: one or more `###` blocks, each **Added**, **Changed**,
**Fixed** or **Saves**, with the date and a title.

```
### Fixed (2027-01-01, ground port bays have doors that shut)

- **What the player sees, first.** Then the why, and any numbers measured.
- **Saves:** unaffected.
```

Say what happens to saves, every time. One change, one file: a later fix to
the same unmerged work goes in the same file.

## Checking and folding

```
npm run changelog -- --check    # are the notes well formed (the tests run this too)
npm run changelog -- --dry      # print what a release would add
npm run changelog               # release: fold them into CHANGELOG.md and delete them
```

At a release, fold first, then rename **Unreleased** to the version and name
and start a new empty **Unreleased** above it.
