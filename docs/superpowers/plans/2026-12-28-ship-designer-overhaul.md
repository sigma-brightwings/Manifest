# Ship designer overhaul: implementation plan

**Goal:** the design in `docs/superpowers/specs/2026-12-28-ship-designer-overhaul-design.md`.

**Architecture:** `src/stationplans.js` stays the plan format and its checks.
`src/planedit.js` (new) is editing, with no screen in it. `src/shipplans.js`
(new) turns a game ship into a plan. `src/designer.js` keeps the state,
actions and input; `src/designerui.js` (new) draws and lays out the screen.

**Constraints:** plain modules on `window`; format 1; no requests; untrusted
files; keys unchanged; new tests registered in the `design` group.

## Tasks

1. **Plan rules** (`stationplans.js`, `test/planedit.test.js`):
   `sizeOf(id, kind)`, `resizable(plan, id)`, `doorWidth(plan, kind)`;
   ladders (`axis: "y"`) and names through `clean`, `parse`, `check`.
2. **Editing** (`planedit.js`, same test): `blocker`, `snap`, `connect`,
   `move`, `resize`, `copy`, `span`, `addDeck`, `removeDeck`, `ladder`,
   `route`, `hallway`. Every refusal leaves the plan as it was.
3. **Game ships** (`shipplans.js`, `test/shipplans.test.js`): for every hull,
   the plan parses, no rooms overlap, every door in the game's layout is in
   the plan, every room can be walked to, and the hull is unchanged.
4. **Actions** (`designer.js`, `test/designer.test.js`): undo and redo, move
   and resize by dragging, hallway, door and ladder tools, open list, copy,
   asking before saving over another design.
5. **Screen** (`designerui.js`): bar, parts with pictures, decks, side view,
   selected part, clickable problems, open window, help. Checked in a real
   browser at 1366 x 768 and 1920 x 1080.

## Review focus

- A ladder or door left pointing at a room that was moved, resized or deleted.
- A hallway asked for where there is no way through: refused, nothing placed.
- A lift stretched to a deck where something is in the way: named, unchanged.
- A hand-edited file with a bad name, deck name or ladder: refused in words.
- Undo after opening another design: the old one comes back.
