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
