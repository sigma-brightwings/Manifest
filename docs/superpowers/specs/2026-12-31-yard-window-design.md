# The yard in a window of its own (2026-12-31)

## What

The outfitter (the yard) leaves the lower right of the F5 SHIP page and
becomes an overlay window, as the market is: a list on the left of it in
13 px type, left-aligned in columns, with a cursor; and a card beside it
that shows the row under the cursor in full, with its model where it has
one. Every tab moves: FITTING, BUY, HULLS, CREW, FLEET, INDUSTRY, and
MODULES where it is shown.

## Why

Astra's decision of 2026-12-31. The list's text was too small to read, and
a row was one centred 11 px button whose label and figures were cut to the
panel by a character count, with nowhere to read the rest. The yard also
shared a column with the cargo hold, so each had less room than it needed.

## Approaches considered

1. **The whole yard in a window (chosen, by the owner).** One place for
   everything a yard does, opened by a key, a button and the concourse
   counters. The F5 page keeps the ship and gives the hold the freed room.
2. **Only FITTING and BUY in the window**, the other tabs left on F5. Less
   to move, but two places called the yard, two FLEET tabs still on F5, and
   the tabs left behind keep the small clipped text the change is about.

## Shape

- State `G.yard = { port, sel, ... }`: a screen, not world state. Not
  saved; cleared wherever `G.market` is cleared, and each frame the moment
  the ship is no longer docked at that port. Never up with the market or
  the analyser. The tab stays in `G.yardTab` and the scroll in
  `G.yardScroll`, as before, so the row builders are untouched.
- `src/screens.js` builds the rows (the old `drawYard` body, split into
  `yardModel`) and draws the window (`drawYardWindow`) and answers its keys
  (`yardKey`). `src/main.js` owns `openYard(tab)`, the key routing beside
  the market's, the overlay hook and the clears.
- Keys: Up/Down, PageUp/PageDown, Home/End move the cursor; Enter does what
  a click on the row does; Left/Right and Tab/Shift+Tab change tab; Esc
  closes an open card, then the window. With an item or crate card open,
  Enter presses its BUY or ORDER.
- The card stands to the right of the window when the screen has the room,
  and otherwise lies inside the window under the list.

### After the review (2026-12-31)

Two reviewers pressed keys at the built window and three parts of the
design above changed. What was there before is kept here because the
reasons are the useful part.

- **Enter presses only a row the player chose.** As designed, the window
  opened with the cursor on row 0 and Enter was a click. Row 0 on every
  tab is a one-press spend (repair, bounty, bribe), so B then Enter paid
  a bribe; and the cursor was an index, so a press that shortened the
  list left it on whatever slid under, live (TRADE ON, then STAND HER
  DOWN). The cursor now remembers its row by label, follows it when rows
  are added above, and is "at rest" (pale, not pressed by Enter) wherever
  the window or a changed list put it. The first Enter there names the
  row; the second presses it. A click acts at once, as before. Cost if
  wrong: one extra Enter after opening, turning a tab, or an action that
  changed the row under the cursor.
- **The yard's replies are drawn in the window.** They went to the HUD's
  message line, which the window, opaque and drawn later, covered at every
  size. The list gives up a band at its foot while a line is live.
- **The ship designer closes the window.** DESIGN YOUR OWN left `G.yard`
  set behind the board. It is put away as the board opens, and is not
  brought back when the board is left (B does that). Standing it aside and
  restoring it on HULLS would be kinder; it needs the designer to tell
  the game it has closed, which it does not do today.

### Headings, green and red numbers, your own ship, and the leftovers (2027-01-01)

The owner looked at the window on 2026-12-31 and 2027-01-01 and decided
four things. What she decided is stated here in plain prose; the calls
under each that are mine, and not hers, are listed at the end of the
section.

**A. The BUY list is sold under headings.** It was one run: the counters,
then everything in stock by slot and price, a hull scanner between a
gravimeter and a sounder. Decided: survey equipment has a heading of its
own, each family of instrument on its own line under it (surface and ore
survey, gravity for interiors, atmosphere, magnetic field), classes
ascending, each row carrying its class number; the rest of the list gets
headings too (weapons, defences, drives, fittings, stores), with ship
scanners and trade instruments set apart from survey gear. A heading with
nothing under it at this port is not shown. A heading cannot be chosen.

- The rule lives in `src/catalogue.js` (`EQ_GROUP`, `SURVEY`,
  `Catalogue.shelve`). The shop asks it how to lay the port's stock out
  and the catalogue page is sorted by the same table, so the two cannot
  disagree.
- A heading is a row of the list with `head` set (1 a group, 2 a family).
  It has no button and no hint; the pointer does not take the cursor to
  it; `yardStand`, the one place the cursor is put, steps over it in the
  direction of travel, so arrows, paging, Home and End, a rebuilt list and
  the wheel all land on a real row and Enter never finds a heading. The
  rule of the cursor from the review (chosen, or at rest) is unchanged.
- Inside a heading the port's stock order is kept (slot, then price).
  Survey rows are ordered by family, then class.

**B. Green and red numbers.** The row's card says what going through with
it would change on the ship: hull points, shield, jump reach, top speed in
cruise, free reactor power, free fit mass, acceleration and hold, each a
signed number, green for a gain and red for a loss, and no line for a
figure that would not change. On BUY it is buying the thing; on FITTING,
selling the fitted thing; on HULLS, trading in for the hull.

- Computed by making the purchase, on a copy (`Combat.fitPreview`). The
  row hands it the call its own button makes (`buyEquipment`, `sellFitted`,
  `buyHull`); the figures are read off the copy before and after by one
  function (`Combat.shipFigures`). Nothing is modelled beside the till.
  `drivePreview` and `corePreview` each rebuild one consequence of one
  kind of purchase by hand, and that is the shape that drifts.
- Nothing of the real game is touched: the game handed to the purchase
  inherits from the real one and carries a copy of the ship, and patronage
  (the one thing a purchase writes outside the ship) is stood down while
  one is being tried. The test holds the world to being unchanged.
- The test (`test/yardshelf.test.js` B2, B3, B5): every row of every shelf
  and every hull floor in the start system, previewed, then bought for
  real on the real ship, measured by the test's own readings, and put
  back. 706 equipment rows (642 that fit) and 132 hulls (105 that can be
  traded for) at the time of writing.

**C. Your own ship in view.** The window shows the ship being fitted out
from her side, from above and from ahead, by `Render.drawHullProfile`,
the drawing the showroom strip uses. It learned a third view and may be
given the ship, so she wears the guns on her own hardpoints; a ship of
your own design is a hull like any other to it.

- Where: beside the window (the card is there from 1056 px of width up,
  so at 1440 and 1280) she has the foot of the card, always. Inside a
  narrower window the card is a strip five lines high and is where a cut
  row is read in full, so it is not given up for good: a button on the
  budget bar, YOUR SHIP, turns the strip over to her and ROW DETAILS turns
  it back, and V does both. The window never opens on her there.
- 2D canvas only: it is the flat-shaded still the strip already drew.

**D. What the first review left.**

- *One thing, one row.* Threshold Dock listed the photon pulse laser
  three times. Cause: the equipment table keeps every id the game has
  shipped as a second name for the same entry (`LEGACY_GUN`), for old
  saves, and `stockAt` walked the table's names. They were the same
  object at the same price, so one row; and no count, because a port's
  stock of equipment has no quantity and three names are not three guns.
  Nine guns had two or three names each, twenty rows where there should
  have been nine.
- *Nothing under 12 px.* The foot, the tabs, the showroom strip and its
  buttons, the item card, the crate card, the stand-in's caption and the
  NAME field. The strip is 170 px (132), its lines cut by measure, and
  when a short window squeezes it the prose goes first and then the
  cockpit's description. This supersedes call 4 below, which kept the
  strip at 10 px.
- *The wheel and the cursor.* The wheel still turns the list without
  being pulled back to the cursor. The cursor comes with the page instead,
  at rest on the nearest row in view, so Enter names it before it presses
  it and never presses a row that cannot be seen.
- *The wheel under a card.* With an item or crate card open the wheel is
  nobody's.
- *Esc held down.* One press shuts one thing. The window ignores a
  repeated Esc; main.js drops the repeats of the press that shut the
  window until the key comes up, so the pause menu does not open behind
  it.
- *The NAME field* is put away when the tab changes.
- *A dark port's refusal* already fitted the window whole at all five
  sizes. Nothing was changed; a test holds it.

Sizes swept by `test/textoverlap.test.js`: 1440x900, 1280x720, 1024x768,
900x600, 760x640, every tab, the cursor on every row, the cards, the
strip with every hull on the floor.

**Calls in this section that are mine, and what each costs if wrong**

1. *The catalogue page follows the split.* Its SENSORS group is now
   SURVEY EQUIPMENT, SHIP SCANNERS and TRADE INSTRUMENTS (eleven groups,
   nine before), so the page and the shop use one table. On the page the
   survey list is in family order but has no family lines of its own. If
   wrong: one table entry puts them back under one name.
2. *STORES is the first heading in the shop*, because the consumables
   (rockets, flak, coolant and the rest) were already the first rows of
   BUY and are bought most often; the other headings follow the
   catalogue's order. If wrong: move one block.
3. *The class is written on the row as "· CLASS II"*, after the name and
   before the price, in Roman numerals as the equipment's own names use.
   The magnetometer, the only one of its family, carries no class.
4. *Jump reach is quoted on a full tank, as she is loaded.* The tank's
   level today is not a property of the ship. If wrong: it differs from
   the range the galaxy map shows with a part-empty tank.
   **It was wrong, and is changed (2027-01-01, the second review).** A
   hull trade carries the fuel aboard across, so a full Talon traded for
   a Longhaul was shown a green gain of 7.4 ly while the range she left
   the yard with fell from 24.3 ly to 15.6; and the card never said which
   tank it meant. The card now gives the reach **with the fuel aboard**,
   which is the range the galaxy map shows before and after the purchase,
   and the reach **on a full tank** beside it. Where the two change by
   the same printed amount there is one line, "Jump reach"; where they
   differ each line is named ("Jump reach, fuel aboard", "Jump reach,
   tank full") and coloured on its own. This is still a call of mine: the
   alternative was one line with the qualifier written on it. If wrong:
   drop one entry from `FIGURES` in `src/combat.js`.
5. *The figures do not depend on the purse.* A thing you cannot afford
   still says what it would do; the row already says how short you are.
   Every other refusal stands and a refused purchase shows no figures.
6. *A hull is previewed as the trade-in*, not as KEEP HER, which would
   park the old ship in the fleet; the hull you would be flying is the
   same either way, but traded in she carries your gear across and kept
   she leaves with standard kit, so KEEP HER's figures can differ and are
   not shown.
7. *A hull that cannot be traded for today* (built to order, or refused)
   is set against yours by her papers alone: hull points and bare hold,
   under a heading that says so. Her reach, speed and acceleration depend
   on the outfit she would leave with and are not guessed. The equality
   test does not cover these two figures beyond their being read straight
   off the hull table.
8. *Top speed is in c and acceleration in m/s²*, "as she is loaded";
   every one of the eight figures counts as better for being bigger.
9. *The cursor comes with the page at rest, not chosen.* The alternative
   was to leave it behind and have Enter turn the list back to it. If
   wrong: after wheeling, one extra Enter.
10. *Duplicates: one row and no count*, for the reason given above.
11. *YOUR SHIP on the budget bar, and V.* The bar's figures are cut short
    of the button. Below 420 px of window there is no room for it and no
    button.
12. *The item and crate cards are 40 px wider and taller* where the
    screen has it, for the same words in 12 px.

**What the second review found (2027-01-01)**, each reproduced first:

- *The jump reach on the card could have the opposite sign to what the
  purchase does.* Call 4 above; fixed in `shipFigures` and
  `figureDeltas`, which is where the card's words come from.
- *The check for a held Esc was empty.* It looked at the pause menu once,
  after six repeats; without the fix the menu opens and shuts on
  alternate repeats, so it was shut when looked at. The check now looks
  after every repeat, and fails with the fix taken out.
- *The printed figure was not held to the real change*, only the number
  behind it: a previewer that printed every figure doubled passed. The
  test now formats the real before and after itself and compares the
  text; and a new section (B6) reads every coloured line off every BUY
  and HULLS card as drawn, at a full tank and at two fifths, against the
  real purchase.

Seen while doing this and left as it is: a hull that changes nine
figures has more lines than the side card has room for above the drawing
of your ship at 1440x900 (the two reach lines make it one more), so the
last lines are below the fold of the card's scrolling frame, with its
scrollbar showing.

Not done, and not claimed: the window has been run under the headless
canvas the tests use, which records every piece of text, its size, place
and colour; it has not been looked at in the Electron window. The drawing
of the ship in three views is checked for scale, containment and overlap
of the views, not for how it reads to the eye.

### After the look in Electron (2027-01-01)

The cursor stood on one hull and the showroom strip, with TRADE IN on it,
was still another's. Having the strip follow the cursor outright was
rejected: the pointer moves the cursor, and it crosses other rows on its way
down to the button, so the ship would change under the hand. So the arrows
choose a hull on the floor as they stop on it, the pointer only previews,
and the card names the ship the buttons are for whenever the two differ.
While an order sheet is up the arrows leave it alone, because its rows are
reached by passing the other built hulls.

The coloured figures now come before the row's other words on the card,
which keeps acceleration and hold in view on most hulls.

## Calls that are mine, and what each costs if wrong

1. **A dark port opens the window on INDUSTRY only.** The brief names
   "port dark" as a refusal, but INDUSTRY is the one place a station of
   yours gone dark is fuelled or paid up, and the market's own refusal
   sends the player there. So the window opens, says why the other
   counters are shut, and each other tab refuses in words. If wrong: either
   the window should refuse outright (then nothing relights a dark station
   from her own desk: a lock-out), or the dark yard should trade as it did
   on F5 (one condition to remove in `openYard` and `yardTabRefusal`).
2. **The key is B, docked.** No letter is unbound in the cockpit. B's only
   answer on the clamps was the refusal "Not now"; it is already the
   file's context-split key (respawn when wrecked, a word on the ground,
   a missile in flight), Shift+B still cycles the rack, and a docked press
   can never be a slip in a fight. If wrong: one `case` to move and three
   lines of help text.
3. **Rows keep their label and sub as they were built**, drawn as two
   left-aligned columns (the thing and its price; its figures), each cut
   to its column by measured width, with the whole of both on the card.
   The alternative, price and figure fields on every one of about 95 row
   calls, is far more to get wrong. If wrong: the columns are less tidy
   than a real table, and the fix is additive (fields on `row()`).
4. **The hull showroom strip stays at the foot of the list on HULLS**, with
   its own buttons, and its type stays 10 px: it is an existing detail
   card. The side card shows the hull under the cursor as well. If wrong:
   the strip's text is still small; moving it to the card is a later step.
   *(It was wrong about the type: since 2027-01-01 the strip is in 12 px,
   by the owner's decision. See the section dated that day. The strip is
   still where it was.)*
5. **A hull is still bought with the mouse.** Enter on a hull row chooses
   her, as a click does; the strip's TRADE IN, KEEP HER, COMMISSION and
   cockpit buttons have no key. The two-step is deliberate in the old code
   (the click that chooses must not be the click that spends). If wrong:
   a keyboard-only player cannot buy a hull.
6. **A click outside the window does nothing**; it is closed by Esc, B or
   its close box. If wrong: one hotspot to change.
7. **The pointer moves the cursor only when it moves**, so a mouse at rest
   over the list does not fight the arrow keys.
8. **Repairs, the bounty, the bribe and held rewards stay above every
   tab's rows**, as before, including at a dark port.
