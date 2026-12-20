# The launcher and the station designers

Date: 2026-12-19. Status: draft for Astra's approval.

## Why

Astra, 2026-12-19: "My local version needs to be the most recently built
version. I need that to have an electron based launcher and developer
harness." And: "I want a planetary station designer tool, one for in
orbit, and one for floating on water or high density atmospheric cloud
layers."

Who it is for (Astra, same day): "for me at the current time, but we
already have established that players will be able to set up their own
ports in the mid to late game. This is just a stepping stone to that
goal."

So the designers are Astra's authoring tool now. Stations she lays out are
the stations the game builds. The same plan format, pieces and checks are
what the player version will use later, when it adds costs and limits.

## What the stations are made of

Astra: "For station design, group elevator type components, L, M and S
size berths, concourses, and interstitial areas as they are typically
found. After the entryway and ship pathing, then crew elevators and
catwalks can be added."

Piece groups in the designer's palette:

| Group | Pieces |
|---|---|
| Entry | the L docking port (orbit), the pad shaft head (ground), the dome hangar or pad (floating) |
| Berths | L, M and S berths, at the sizes the game uses now (`walk.js` `BERTH_ROOM`: L 12x12x5 m, M 9x9x4, S 7x7x3.4) |
| Elevators | cargo lift, pad lift (ground), crew lift |
| Concourses | concourse hall, bar, market desk, yard counter, crew hall, cargo hall, freight office |
| Interstitial | spine corridor, junction, vestibule, service passage |
| Crew ways | crew elevators, catwalks |

"As they are typically found": each group also has stamps, the usual
arrangement placed as one unit and editable afterwards. Examples: a berth
row (L nearest the entry, then M, then S, off a spine, as stations are
laid out today); a concourse block (hall with bar, market and crew hall
round it); a lift core (cargo lift beside a crew lift).

The order Astra set is enforced: crew elevators and catwalks cannot be
placed until the entry and the ship paths pass their checks.

## Approaches considered

- **A. A designer mode inside the game.** Uses the game's own room pieces;
  you can walk the plan at once; plans are files the game builds from.
  Grows into the player version. Slower to build.
- **B. A separate flat editor window.** Quickest, but 3D only after
  loading into the game, and largely rebuilt for players later.
- **C. Rule settings only.** Edits the generator's rules; no particular
  station can be laid out, and it does not lead to players building.

Astra chose **A, "with a bit of rule settings"**: the designer places
pieces, and it also exposes a small set of generator rules (below).

## The design

### 1. The launcher

- An Electron window that opens before the game, on a developer's run
  (not packaged, or `--dev`). A packaged release still opens the game
  directly, so players never see it. *(my call: the launcher is part of
  the developer harness)*
- It has: seed; start mode (normal, mining, showcase, arrival); the dev
  panel on or off; Play; three designer buttons (Ground, Orbit, Floating);
  Run tests (runs `tools/run-tests.js` and shows its output in the
  launcher); and Open crash log. It remembers the last choices.
- Play and the designer buttons open the existing game window with the
  matching query string (`?dev=1`, `start=...`, `design=...`).
- The existing developer panel (`src/devharness.js`, the backtick key)
  stays as it is, and gains a link back to the launcher.

### 2. The designer mode

- `?design=ground|orbit|floating` (optionally `&plan=<name>`) opens the
  game in designer mode: a top-down grid editor over the deck, the palette
  of groups above, and a side panel for the selected piece and the rules.
- Grid: 1 m, axis-aligned, matching the deck plans in `walk.js` (rooms are
  boxes, doors are the only way between rooms).
- Decks: a plan has one or more decks. Lifts and crew elevators join
  decks; catwalks run inside a tall room above its floor. *(Station deck
  plans are single-deck today; multi-deck walking exists aboard ships, in
  `shipdeck.js`, and is what this builds on.)*
- Doors are placed on shared walls; the designer refuses a door where two
  rooms do not share a wall, and says so.
- **Walk it**: drops you on foot into the plan, through the game's own
  walking code, and back to the editor with Escape.
- **Fly in** *(orbit and floating)*: puts a ship outside the plan and lets
  you fly the path into a chosen berth.

### 3. The checks, each with its reason in words

- Every room can be reached from the entry through doors.
- Every berth has a ship path: a ship of that berth's size can get from
  outside to the berth without passing through anything. The path is drawn
  in the editor.
- No two rooms overlap; every lift joins at least two decks.
- Crew elevators and catwalks are locked until the two checks above pass.
- A plan that fails a check can be saved as a draft, but the game never
  builds from it.

### 4. The rule settings ("a bit")

Per station kind, editable in the designer's side panel:

- how many berths of each size (a range), and whether the largest sit
  nearest the entry;
- which concourse rooms a station has (bar, market, yard counter, crew
  hall);
- how often the game uses a hand-made plan instead of generating one.

The generator reads these rules for every station it builds without a
plan, so changing them changes the stations you have not drawn.

### 5. How the game uses plans

- A port of a matching kind picks one of the finished plans of its kind by
  seed, from a forked stream of its own (`'plans'`), so adding plans moves
  no star, port or market. With no plans of its kind, it generates as
  today, using the rules above.
- Your own ship and the ships moored there take berths of their size from
  the plan. A plan does not grow berths: a ship with no free berth of its
  size is not moored there. *(my call)*
- Plans are not save data. Save version stays 6.

### 6. Where plans are kept

- Files in the repo: `data/stations/<kind>/<name>.json`.
- The game has no file system and should not get one. On a developer's
  Electron run only, a narrow bridge lets the designer list, load and save
  plan files in that one folder and nothing else. A release has no bridge.
  *(my call; the shell's comment explains why the game has no Node)*
- A tool bakes the finished plans into a generated `src/station-plans.js`
  (as `tools/port-sites.cjs` does for port sites), so the browser build and
  the web demo carry them without a file system.
- In a plain browser, the designer can download and load a plan file.

### 7. Floating stations

- On water: the sea platform family (`walk.js` `seaLayout`, the hub with
  its pads) is what floating-on-water plans replace.
- On cloud layers: the game has no cloud stations, and gas and ice giants
  are kept free of surface ports (`generate.js`). This project adds them:
  floating stations at a dense cloud layer of some gas giants, from their
  own forked stream, built from floating plans whose medium is cloud.
  This is the last part built.

## Goals

- Astra can lay out ground, orbital and floating stations, walk them and
  fly into them, and see the game build them.
- The plan format and checks are the ones the player version will use.

## Non-goals

- Players building ports (later; this is the stepping stone).
- The outside of orbital stations, as you see them from space. Plans set
  the inside and the ship paths. *(see the open question below)*
- Boats on ocean worlds and railways on terrestrial worlds. They are their
  own designs, next.

## Anti-goals

- Anything that makes a released player see the launcher or the designer.
- A plan that can be saved as finished while a room is unreachable or a
  berth cannot be flown into.
- Changing any existing seed's stars, ports or markets.

## Constraints (from CLAUDE.md)

Same seed, same universe; new draws on forked streams; saves additive and
version 6; refusals carry reasons in words; plain JS modules on `window`;
every new test file in a group in `tools/run-tests.js`; visual things are
looked at before they are called done; never read `src/hulls.js`,
`src/ports.js` or `src/itemmodels.js`.

## Left to the builder

Editor controls and keys, palette art, the exact plan JSON fields, the
launcher's look, the order of work inside each part.
